use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager, PhysicalPosition, WebviewWindow, WindowEvent};

/// Gap between the bar and the screen edge, in logical pixels.
const MARGIN: f64 = 24.0;
/// Extra gap above the bottom edge so the bar clears the Dock.
const DOCK_GAP: f64 = 90.0;
/// How long the window must stay still before we treat a drag as finished.
const SETTLE_MS: u64 = 180;

#[derive(Clone, Copy, PartialEq)]
enum Edge { Top, Bottom }

/// The six snap spots: top/bottom x left/middle/right.
fn anchors(win: &WebviewWindow) -> tauri::Result<Vec<(Edge, PhysicalPosition<i32>)>> {
    let Some(m) = win.current_monitor()?.or(win.primary_monitor()?) else { return Ok(vec![]) };
    let (s, o, k) = (m.size(), m.position(), m.scale_factor());
    let w = win.outer_size()?;
    let margin = (MARGIN * k) as i32;
    let xs = [
        o.x + margin,
        o.x + (s.width as i32 - w.width as i32) / 2,
        o.x + s.width as i32 - w.width as i32 - margin,
    ];
    let top = o.y + (40.0 * k) as i32; // below the menu bar
    let bottom = o.y + s.height as i32 - w.height as i32 - (DOCK_GAP * k) as i32;
    let mut out = vec![];
    for x in xs {
        out.push((Edge::Top, PhysicalPosition::new(x, top)));
        out.push((Edge::Bottom, PhysicalPosition::new(x, bottom)));
    }
    Ok(out)
}

/// Is the left mouse button held right now? Lets us snap the instant a drag ends, instead of
/// waiting for the window to sit still. None where we can't ask (then the timer is used).
fn mouse_down() -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        #[link(name = "CoreGraphics", kind = "framework")]
        unsafe extern "C" {
            fn CGEventSourceButtonState(state: i32, button: u32) -> bool;
        }
        // combined session state, left button
        return Some(unsafe { CGEventSourceButtonState(0, 0) });
    }
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetAsyncKeyState(key: i32) -> i16;
        }
        return Some(unsafe { GetAsyncKeyState(0x01) } < 0); // VK_LBUTTON, high bit = held
    }
    #[allow(unreachable_code)]
    None
}

/// True while a thread is waiting for the user to let go of the pill.
static WATCHING: AtomicBool = AtomicBool::new(false);

/// True while glide() moves the window, so those moves don't count as the user dragging.
static GLIDING: AtomicBool = AtomicBool::new(false);

/// Slide the window to its snap spot (ease-out, 180 ms) instead of teleporting. Driven by
/// elapsed time, not a step count, so a slow frame never stretches the slide into hitches.
fn glide(win: &WebviewWindow, from: PhysicalPosition<i32>, to: PhysicalPosition<i32>) {
    const MS: f64 = 180.0;
    GLIDING.store(true, Ordering::SeqCst);
    let start = std::time::Instant::now();
    loop {
        let t = (start.elapsed().as_secs_f64() * 1000.0 / MS).min(1.0);
        let e = 1.0 - (1.0 - t).powi(3);
        let x = from.x + ((to.x - from.x) as f64 * e).round() as i32;
        let y = from.y + ((to.y - from.y) as f64 * e).round() as i32;
        let _ = win.set_position(PhysicalPosition::new(x, y));
        if t >= 1.0 { break; }
        std::thread::sleep(Duration::from_millis(8)); // ~120 updates a second
    }
    GLIDING.store(false, Ordering::SeqCst);
}

/// Move the window to the snap spot nearest its centre and tell the UI which edge it is on.
fn snap(win: &WebviewWindow) -> tauri::Result<()> {
    let pos = win.outer_position()?;
    let size = win.outer_size()?;
    let (cx, cy) = (pos.x + size.width as i32 / 2, pos.y + size.height as i32 / 2);
    let best = anchors(win)?.into_iter().min_by_key(|(_, p)| {
        let dx = (p.x + size.width as i32 / 2 - cx) as i64;
        let dy = (p.y + size.height as i32 / 2 - cy) as i64;
        dx * dx + dy * dy
    });
    if let Some((edge, p)) = best {
        if (p.x - pos.x).abs() > 1 || (p.y - pos.y).abs() > 1 {
            glide(win, pos, p);
        }
        win.emit("edge", if edge == Edge::Top { "top" } else { "bottom" })?;
    }
    Ok(())
}

/// Persistent mode: a normal resizable window (no snapping) and computer mode fully
/// paused, so the notes overlay is hidden until the user comes back to the pill.
static PERSISTENT: AtomicBool = AtomicBool::new(false);

/// The overlay shows something (a note or Sightgeist's cursor). It is only on screen then:
/// an empty full-screen window still catches macOS's window picker (⌘⇧5).
static OVERLAY_BUSY: AtomicBool = AtomicBool::new(false);

fn overlay_visibility(app: &tauri::AppHandle) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let show = OVERLAY_BUSY.load(Ordering::SeqCst) && !PERSISTENT.load(Ordering::SeqCst);
        let _ = if show { overlay.show() } else { overlay.hide() };
    }
}

/// Where the mouse is on screen (physical pixels): the ghost's eyes follow it.
#[tauri::command]
fn cursor_pos(app: tauri::AppHandle) -> Option<(f64, f64)> {
    app.cursor_position().ok().map(|p| (p.x, p.y))
}

#[tauri::command]
fn set_overlay_busy(on: bool, app: tauri::AppHandle) {
    OVERLAY_BUSY.store(on, Ordering::SeqCst);
    overlay_visibility(&app);
}

#[tauri::command]
fn set_persistent(on: bool, app: tauri::AppHandle) {
    PERSISTENT.store(on, Ordering::SeqCst);
    overlay_visibility(&app);
    if !on {
        if let Some(bar) = app.get_webview_window("bar") {
            let _ = snap(&bar);
        }
    }
}

/// A note's area on the overlay, in logical (CSS) pixels relative to the overlay.
#[derive(serde::Deserialize, Clone, Copy)]
struct Rect { x: f64, y: f64, w: f64, h: f64 }

/// Where the notes are, so we know when the cursor is over one.
#[derive(Default)]
struct HitAreas(Mutex<Vec<Rect>>);

/// Open the exact Settings pane for a permission (Get started screen).
#[tauri::command]
fn open_privacy(pane: String) {
    #[cfg(target_os = "macos")]
    {
        let anchor = match pane.as_str() {
            "accessibility" => "Privacy_Accessibility",
            "screen" => "Privacy_ScreenCapture",
            "microphone" => "Privacy_Microphone",
            "calendar" => "Privacy_Calendars",
            _ => "General",
        };
        let _ = std::process::Command::new("open")
            .arg(format!("x-apple.systempreferences:com.apple.preference.security?{anchor}"))
            .spawn();
    }
    #[cfg(windows)]
    {
        let uri = if pane == "microphone" { "ms-settings:privacy-microphone" } else { "ms-settings:privacy" };
        let _ = std::process::Command::new("cmd").args(["/C", "start", "", uri]).spawn();
    }
}

/// Restart Sightgeist (macOS applies a new Screen Recording or Accessibility grant only then).
#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    if let Some(mut child) = app.state::<Core>().0.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    // The frozen core runs as two processes (launcher + Python); give the second a moment to
    // let go of the port, so the new launch starts its own core.
    let started = std::time::Instant::now();
    while std::net::TcpStream::connect("127.0.0.1:8765").is_ok() && started.elapsed() < Duration::from_secs(4) {
        std::thread::sleep(Duration::from_millis(150));
    }
    app.restart();
}

#[tauri::command]
fn set_hit_areas(rects: Vec<Rect>, state: tauri::State<HitAreas>) {
    *state.0.lock().unwrap() = rects;
}

/// The overlay ignores the mouse except while the cursor is over a note.
/// Poll the cursor ~60x/s and flip click-through only when that changes.
fn watch_cursor(app: tauri::AppHandle, overlay: WebviewWindow) {
    std::thread::spawn(move || {
        let mut catching = false;
        let mut last = (f64::NAN, f64::NAN);
        loop {
            std::thread::sleep(Duration::from_millis(16));
            let (Ok(cursor), Ok(origin), Ok(scale)) =
                (app.cursor_position(), overlay.outer_position(), overlay.scale_factor()) else { continue };
            // The ghost's eyes follow the mouse: tell the bar each time it moves (~60 a second at most).
            if (cursor.x, cursor.y) != last {
                last = (cursor.x, cursor.y);
                let _ = app.emit_to("bar", "mouse", (cursor.x, cursor.y));
            }
            let (cx, cy) = ((cursor.x - origin.x as f64) / scale, (cursor.y - origin.y as f64) / scale);
            let over = app.state::<HitAreas>().0.lock().unwrap()
                .iter().any(|r| cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);
            if over != catching {
                catching = over;
                let _ = overlay.set_ignore_cursor_events(!over);
            }
        }
    });
}

/// The Python core, started by the app so one launch runs everything. macOS
/// permissions (Accessibility) then belong to whatever launched the app.
#[derive(Default)]
struct Core(Mutex<Option<Child>>);

/// A random secret made fresh each launch. The core this app starts gets it, and only a socket
/// that sends it back may connect, so no web page or other program can drive the computer.
struct Token(String);

fn new_token() -> String {
    use std::hash::{BuildHasher, Hasher};
    // RandomState is seeded from the OS's random source; four of them make 256 bits.
    (0..4).map(|i| {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u64(i);
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        format!("{:016x}", h.finish())
    }).collect()
}

#[tauri::command]
fn core_token(token: tauri::State<Token>) -> String {
    token.0.clone()
}

fn start_core(token: &str) -> Option<Child> {
    // Something on the port: either a core started by hand (leave it alone), or the last
    // launch's core, still shutting down after a quit or restart (it notices the app is gone
    // within ~2 s). Wait for that one to go, or we'd end up with no core at all.
    let busy = || std::net::TcpStream::connect("127.0.0.1:8765").is_ok();
    if busy() {
        let started = std::time::Instant::now();
        while busy() && started.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(200));
        }
        if busy() {
            return None;
        }
    }
    // A packaged app ships the frozen core next to its own executable (Tauri "externalBin").
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let bundled = exe_dir.as_ref().map(|d| d.join(if cfg!(windows) { "sightgeist-core.exe" } else { "sightgeist-core" }));
    if let Some(core) = bundled.filter(|p| p.exists()) {
        let mut cmd = Command::new(&core);
        // the core exits by itself when this pid is gone (quit or crash)
        cmd.env("SIGHTGEIST_PARENT", std::process::id().to_string());
        cmd.env("SIGHTGEIST_TOKEN", token);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashing up
        }
        return cmd.spawn().map_err(|e| eprintln!("could not start the bundled core: {e}")).ok();
    }
    // From source (npm run tauri dev): the repo's core folder.
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../core");
    // Run the venv's script directly (one process, so kill() really stops it);
    // fall back to `uv run` if the venv isn't there yet.
    #[cfg(windows)]
    let script = dir.join(".venv/Scripts/sightgeist-core.exe");
    #[cfg(not(windows))]
    let script = dir.join(".venv/bin/sightgeist-core");
    let mut cmd = if script.exists() { Command::new(script) } else {
        let mut c = Command::new("uv");
        c.args(["run", "sightgeist-core"]);
        c
    };
    match cmd.current_dir(&dir).env("SIGHTGEIST_TOKEN", token).spawn() {
        Ok(child) => Some(child),
        Err(e) => {
            eprintln!("could not start the core in {}: {e}", dir.display());
            None
        }
    }
}

/// WebView2 refuses getUserMedia (NotAllowedError) unless the app answers its permission
/// request. Allow the microphone, and only the microphone, for our own page: the same
/// thing wry already does on macOS.
#[cfg(windows)]
fn allow_microphone(win: &tauri::WebviewWindow) {
    let _ = win.with_webview(|wv| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use webview2_com::PermissionRequestedEventHandler;
        let Ok(core) = wv.controller().CoreWebView2() else { return };
        let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                args.PermissionKind(&mut kind)?;
                if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                }
            }
            Ok(())
        }));
        let mut token = Default::default();
        let _ = core.add_PermissionRequested(&handler, &mut token);
    });
}

/// Bring the pill back (after ✕ hid it) and give it the keyboard.
#[cfg(windows)]
fn show_bar(app: &tauri::AppHandle) {
    if let Some(bar) = app.get_webview_window("bar") {
        let _ = bar.unminimize();
        let _ = bar.show();
        let _ = bar.set_focus();
    }
}

/// Windows has no Dock and both windows skip the taskbar, so a tray icon is the way back:
/// clicking it shows the pill, its menu has Show and Quit.
#[cfg(windows)]
fn tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let show = MenuItem::with_id(app, "show", "Show Sightgeist", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Sightgeist", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let mut tray = TrayIconBuilder::with_id("sightgeist")
        .tooltip("Sightgeist")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "show" => show_bar(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_bar(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(HitAreas::default())
        .manage(Core::default())
        .manage(Token(new_token()))
        .invoke_handler(tauri::generate_handler![set_hit_areas, set_persistent, set_overlay_busy, cursor_pos, open_privacy, restart_app, core_token])
        .setup(|app| {
            // Start the core beside the window, not before it: the window shows at once even
            // while the last launch's core is still letting go of the port.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let child = start_core(&handle.state::<Token>().0);
                *handle.state::<Core>().0.lock().unwrap() = child;
            });
            let Some(bar) = app.get_webview_window("bar") else { return Ok(()) };
            #[cfg(windows)]
            allow_microphone(&bar);
            #[cfg(windows)]
            if let Err(err) = tray(app) {
                eprintln!("tray icon unavailable: {err}");
            }
            // Start at bottom-middle.
            if let Some((_, p)) = anchors(&bar)?.get(3).copied() {
                bar.set_position(p)?;
            }
            bar.show()?;

            // Full-screen, click-through canvas the assistant draws notes on.
            if let Some(overlay) = app.get_webview_window("overlay") {
                if let Some(m) = overlay.primary_monitor()? {
                    overlay.set_position(*m.position())?;
                    overlay.set_size(*m.size())?;
                }
                overlay.set_ignore_cursor_events(true)?;
                // Never the key window: showing it again (a new note) must not take the keyboard
                // from the app the user is typing in. It shows only while it has something on it.
                overlay.set_focusable(false)?;
                overlay.show()?; // once, so its page loads; it hides itself until there's a note
                overlay.hide()?;
                watch_cursor(app.handle().clone(), overlay.clone());
                bar.set_focus()?;
            }

            // Debounced snap: every move bumps a counter; a move that is still the
            // latest after SETTLE_MS means the drag ended.
            let generation = Arc::new(AtomicU64::new(0));
            let win = bar.clone();
            bar.on_window_event(move |event| {
                if let WindowEvent::Moved(_) = event {
                    if GLIDING.load(Ordering::SeqCst) {
                        return; // our own slide, not the user dragging
                    }
                    if PERSISTENT.load(Ordering::SeqCst) {
                        return; // a normal window: no snapping
                    }
                    if mouse_down().is_some() {
                        // Snap the moment the button is released.
                        if WATCHING.swap(true, Ordering::SeqCst) {
                            return; // already waiting for this drag to end
                        }
                        let win = win.clone();
                        std::thread::spawn(move || {
                            while mouse_down() == Some(true) {
                                std::thread::sleep(Duration::from_millis(10));
                            }
                            WATCHING.store(false, Ordering::SeqCst);
                            if !PERSISTENT.load(Ordering::SeqCst) {
                                let _ = snap(&win);
                            }
                        });
                        return;
                    }
                    // No way to read the mouse here: treat a short stillness as the drag's end.
                    let mine = generation.fetch_add(1, Ordering::SeqCst) + 1;
                    let (generation, win) = (generation.clone(), win.clone());
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(SETTLE_MS));
                        if generation.load(Ordering::SeqCst) == mine && !PERSISTENT.load(Ordering::SeqCst) {
                            let _ = snap(&win);
                        }
                    });
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Sightgeist")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(mut child) = app.state::<Core>().0.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
            // Clicking the Dock icon again brings the pill back after ✕ hid it.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if let Some(bar) = app.get_webview_window("bar") {
                    let _ = bar.show();
                    let _ = bar.set_focus();
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
