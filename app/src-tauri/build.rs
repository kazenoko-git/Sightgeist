fn main() {
    // Info.plist (microphone permission text) is embedded into the dev binary;
    // rebuild when it changes, or macOS keeps seeing the old one.
    println!("cargo:rerun-if-changed=Info.plist");
    tauri_build::build()
}
