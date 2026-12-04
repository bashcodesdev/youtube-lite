mod mini;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

const MAIN: &str = "main";
const HOME_URL: &str = "https://www.youtube.com/";

/// Script injetado na página do YouTube: mini player e PiP nativo.
const PAGE_SCRIPT: &str = include_str!("page.js");

/// O que o estado salvo da janela guarda: as bordas e a visibilidade ficam de fora,
/// porque o mini player mexe nelas.
fn state_flags() -> StateFlags {
    StateFlags::all() & !StateFlags::VISIBLE & !StateFlags::DECORATIONS
}

/// User-agent do Safari instalado, para o Google aceitar o login como se fosse o Safari.
#[cfg(target_os = "macos")]
fn user_agent() -> Option<String> {
    let version = plist::Value::from_file("/Applications/Safari.app/Contents/Info.plist")
        .ok()
        .and_then(|v| {
            v.as_dictionary()?
                .get("CFBundleShortVersionString")?
                .as_string()
                .map(str::to_owned)
        })
        .unwrap_or_else(|| "18.0".into());
    Some(format!(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 \
         (KHTML, like Gecko) Version/{version} Safari/605.1.15"
    ))
}

/// No Windows o WebView2 já se identifica como Edge, aceito pelo Google.
#[cfg(not(target_os = "macos"))]
fn user_agent() -> Option<String> {
    None
}

fn create_main_window(app: &AppHandle) -> tauri::Result<()> {
    // Só em builds de depuração: abrir num endereço e entrar no mini player sozinho (testes).
    let start = if cfg!(debug_assertions) {
        std::env::var("YTLITE_URL").unwrap_or_else(|_| HOME_URL.into())
    } else {
        HOME_URL.into()
    };
    let url = WebviewUrl::External(start.parse().expect("URL válida"));
    let mut builder = WebviewWindowBuilder::new(app, MAIN, url)
        .title("YouTube Lite")
        .inner_size(1280.0, 800.0)
        .min_inner_size(mini::NORMAL_MIN.0, mini::NORMAL_MIN.1)
        .center()
        // Um clique numa janela de fundo (o mini player) já age, sem precisar de outro.
        .accept_first_mouse(true)
        // Nasce oculta para restaurar tamanho/posição antes de aparecer (sem "pulo").
        .visible(false)
        .initialization_script(PAGE_SCRIPT);

    if let Some(ua) = user_agent() {
        builder = builder.user_agent(&ua);
    }

    let window = builder.build()?;
    let _ = window.restore_state(state_flags());

    // ⌘W no mini player volta para a janela, em vez de fechar o app.
    let handle = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            if mini::is_active(handle.app_handle()) {
                api.prevent_close();
                mini::exit(&handle);
            }
        }
    });

    window.show()?;
    window.set_focus()?;

    // Só em depuração: roda um trecho de JS na página depois de alguns segundos e
    // imprime o resultado no terminal (YTLITE_PROBE="expressão", YTLITE_PROBE_AFTER=s).
    if cfg!(debug_assertions) {
        if let Ok(js) = std::env::var("YTLITE_PROBE") {
            let secs = std::env::var("YTLITE_PROBE_AFTER")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(10);
            let window = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(secs));
                let _ = window.eval_with_callback(js, |out| eprintln!("[probe] {out}"));
                if let Ok(js) = std::env::var("YTLITE_PROBE2") {
                    std::thread::sleep(std::time::Duration::from_secs(4));
                    let _ = window.eval_with_callback(js, |out| eprintln!("[probe2] {out}"));
                }
            });
        }
    }

    if cfg!(debug_assertions) {
        if let Ok(secs) = std::env::var("YTLITE_MINI_AFTER").map(|v| v.parse().unwrap_or(8)) {
            let window = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(secs));
                mini::toggle(&window);
                if let Ok(back) = std::env::var("YTLITE_MINI_BACK") {
                    std::thread::sleep(std::time::Duration::from_secs(back.parse().unwrap_or(5)));
                    mini::toggle(&window);
                }
            });
        }
    }
    Ok(())
}

fn eval_in_main(app: &AppHandle, js: &str) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.eval(js);
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(mini::MiniState::default())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(state_flags())
                // Restauramos manualmente em create_main_window.
                .skip_initial_state(MAIN)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            mini::mini_enter,
            mini::mini_exit,
            mini::mini_drag
        ])
        .menu(|handle| {
            let menu = Menu::default(handle)?;
            let nav = Submenu::with_items(
                handle,
                "Navegar",
                true,
                &[
                    &MenuItem::with_id(handle, "home", "Início", true, Some("CmdOrCtrl+Shift+H"))?,
                    &PredefinedMenuItem::separator(handle)?,
                    &MenuItem::with_id(handle, "back", "Voltar", true, Some("CmdOrCtrl+["))?,
                    &MenuItem::with_id(handle, "forward", "Avançar", true, Some("CmdOrCtrl+]"))?,
                    &MenuItem::with_id(handle, "reload", "Recarregar", true, Some("CmdOrCtrl+R"))?,
                    &PredefinedMenuItem::separator(handle)?,
                    &MenuItem::with_id(
                        handle,
                        "mini",
                        "Mini player",
                        true,
                        Some("CmdOrCtrl+Shift+P"),
                    )?,
                ],
            )?;
            // Menu padrão do macOS: App, File, Edit, View, Window, Help → entra antes de Window.
            let index = menu.items()?.len().saturating_sub(2);
            menu.insert(&nav, index)?;
            Ok(menu)
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "home" => eval_in_main(app, &format!("location.href = {HOME_URL:?}")),
            "back" => eval_in_main(app, "history.back()"),
            "forward" => eval_in_main(app, "history.forward()"),
            "reload" => eval_in_main(app, "location.reload()"),
            "mini" => {
                if let Some(window) = app.get_webview_window(MAIN) {
                    mini::toggle(&window);
                }
            }
            _ => {}
        })
        .setup(|app| {
            create_main_window(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o YouTube Lite")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                // Sai do mini player antes, para salvar a janela normal e não a pequena.
                if let Some(window) = app.get_webview_window(MAIN) {
                    mini::exit(&window);
                }
                let _ = app.save_window_state(state_flags());
            }
        });
}
