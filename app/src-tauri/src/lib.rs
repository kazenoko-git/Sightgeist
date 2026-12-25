use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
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
            win.set_position(p)?;
        }
        win.emit("edge", if edge == Edge::Top { "top" } else { "bottom" })?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let Some(bar) = app.get_webview_window("bar") else { return Ok(()) };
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
                overlay.show()?;
                bar.set_focus()?;
            }

            // Debounced snap: every move bumps a counter; a move that is still the
            // latest after SETTLE_MS means the drag ended.
            let generation = Arc::new(AtomicU64::new(0));
            let win = bar.clone();
            bar.on_window_event(move |event| {
                if let WindowEvent::Moved(_) = event {
                    let mine = generation.fetch_add(1, Ordering::SeqCst) + 1;
                    let (generation, win) = (generation.clone(), win.clone());
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(SETTLE_MS));
                        if generation.load(Ordering::SeqCst) == mine {
                            let _ = snap(&win);
                        }
                    });
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Sightgeist");
}
