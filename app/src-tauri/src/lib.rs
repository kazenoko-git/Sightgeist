use tauri::{Manager, PhysicalPosition};

/// Place the bar at the bottom-centre of the primary screen, like a dock-level command bar.
fn place_bar(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    if let Some(monitor) = window.primary_monitor()? {
        let screen = monitor.size();
        let origin = monitor.position();
        let size = window.outer_size()?;
        let x = origin.x + (screen.width as i32 - size.width as i32) / 2;
        let y = origin.y + screen.height as i32 - size.height as i32 - (120.0 * monitor.scale_factor()) as i32;
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    window.show()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Some(bar) = app.get_webview_window("bar") {
                place_bar(&bar)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Sightgeist");
}
