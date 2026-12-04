fn main() {
    // Comandos que a página do YouTube pode chamar (liberados em capabilities/youtube.json).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["mini_enter", "mini_exit", "mini_drag"]),
    ))
    .expect("falha no build do Tauri")
}
