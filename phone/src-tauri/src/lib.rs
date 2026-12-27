// Sightgeist on the phone: the same chat as sightgeist.wingit.tech/app, packaged as an app.
// Persistent mode only: no Computer mode on phones.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running Sightgeist");
}
