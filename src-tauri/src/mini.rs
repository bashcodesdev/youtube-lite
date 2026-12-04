//! Mini player: a própria janela do app vira uma janela pequena, sem bordas, por cima
//! de tudo e em todos os Spaces (inclusive apps em tela cheia), só com o vídeo.
//! Pode ser arrastada para qualquer monitor e redimensionada pelas bordas, sempre em 16:9.
//! Ao voltar, a janela retoma o tamanho e a posição exatos de antes. Onde o mini player
//! estava fica salvo para a próxima vez.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{
    AppHandle, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, Runtime,
    WebviewWindow,
};

/// Tamanho inicial e limites do mini player, em pontos.
const START: (f64, f64) = (400.0, 225.0);
const LEAST: (f64, f64) = (288.0, 162.0);
const MOST: (f64, f64) = (1280.0, 720.0);
/// Distância das bordas da área útil da tela (fora do Dock e da barra de menus).
const MARGIN: f64 = 24.0;
/// Tamanho mínimo da janela normal (o mesmo de `create_main_window`).
pub const NORMAL_MIN: (f64, f64) = (480.0, 320.0);
const SAVED_FILE: &str = "mini-player.txt";

/// Como a janela estava antes de virar mini player.
#[derive(Clone, Copy)]
struct Normal {
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    maximized: bool,
}

#[derive(Default)]
pub struct MiniState(Mutex<Option<Normal>>);

pub fn is_active<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.state::<MiniState>().0.lock().unwrap().is_some()
}

// ---------- Comandos chamados pela página ----------

#[tauri::command]
pub fn mini_enter<R: Runtime>(window: WebviewWindow<R>) {
    enter(&window);
}

#[tauri::command]
pub fn mini_exit<R: Runtime>(window: WebviewWindow<R>) {
    exit(&window);
}

#[tauri::command]
pub fn mini_drag<R: Runtime>(window: WebviewWindow<R>) {
    if is_active(window.app_handle()) {
        let _ = window.start_dragging();
    }
}

// ---------- Entrar e sair ----------

/// Pede o mini player à página: ela confere se há vídeo, liga o modo "só o vídeo" e
/// chama `mini_enter`.
pub fn toggle<R: Runtime>(window: &WebviewWindow<R>) {
    if is_active(window.app_handle()) {
        exit(window);
    } else {
        let _ = window.eval("window.__ytLite && window.__ytLite.requestMini()");
    }
}

pub fn enter<R: Runtime>(window: &WebviewWindow<R>) {
    if is_active(window.app_handle()) {
        return;
    }
    // Saindo da tela cheia do macOS: a animação precisa terminar antes de mexer na janela.
    if window.is_fullscreen().unwrap_or(false) {
        let _ = window.set_fullscreen(false);
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(900));
            enter_now(&window);
        });
        return;
    }
    enter_now(window);
}

fn enter_now<R: Runtime>(window: &WebviewWindow<R>) {
    let state = window.app_handle().state::<MiniState>();
    let mut guard = state.0.lock().unwrap();
    if guard.is_some() {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    if maximized {
        let _ = window.unmaximize();
    }
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    *guard = Some(Normal {
        position,
        size,
        maximized,
    });
    drop(guard);

    let (position, size) = saved_frame(window).unwrap_or_else(|| default_frame(window));

    let _ = window.set_decorations(false);
    let _ = window.set_min_size(Some(LogicalSize::new(LEAST.0, LEAST.1)));
    let _ = window.set_max_size(Some(LogicalSize::new(MOST.0, MOST.1)));
    let _ = window.set_size(size);
    let _ = window.set_position(position);
    let _ = window.set_always_on_top(true);
    native::float(window, true);
    let _ = window.eval("window.__ytLite && window.__ytLite.mini(true)");
}

pub fn exit<R: Runtime>(window: &WebviewWindow<R>) {
    let Some(normal) = window
        .app_handle()
        .state::<MiniState>()
        .0
        .lock()
        .unwrap()
        .take()
    else {
        return;
    };
    save_frame(window);
    let _ = window.eval("window.__ytLite && window.__ytLite.mini(false)");

    native::float(window, false);
    let _ = window.set_always_on_top(false);
    let _ = window.set_max_size(None::<LogicalSize<f64>>);
    let _ = window.set_decorations(true);
    let _ = window.set_min_size(Some(LogicalSize::new(NORMAL_MIN.0, NORMAL_MIN.1)));
    let _ = window.set_size(normal.size);
    let _ = window.set_position(normal.position);
    if normal.maximized {
        let _ = window.maximize();
    }
    let _ = window.set_focus();
}

// ---------- Onde o mini player fica ----------

/// Canto inferior direito da área útil do monitor onde a janela está.
fn default_frame<R: Runtime>(
    window: &WebviewWindow<R>,
) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return (
            PhysicalPosition::new(40, 40),
            PhysicalSize::new(START.0 as u32, START.1 as u32),
        );
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let width = (START.0 * scale).round();
    let height = (START.1 * scale).round();
    let margin = MARGIN * scale;
    let x = area.position.x as f64 + area.size.width as f64 - width - margin;
    let y = area.position.y as f64 + area.size.height as f64 - height - margin;
    (
        PhysicalPosition::new(x.round() as i32, y.round() as i32),
        PhysicalSize::new(width as u32, height as u32),
    )
}

fn saved_path<R: Runtime>(window: &WebviewWindow<R>) -> Option<std::path::PathBuf> {
    window
        .app_handle()
        .path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(SAVED_FILE))
}

fn save_frame<R: Runtime>(window: &WebviewWindow<R>) {
    let (Ok(p), Ok(s), Some(path)) = (
        window.outer_position(),
        window.inner_size(),
        saved_path(window),
    ) else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(path, format!("{} {} {} {}", p.x, p.y, s.width, s.height));
}

/// A última posição do mini player, se ainda estiver numa tela conectada.
fn saved_frame<R: Runtime>(
    window: &WebviewWindow<R>,
) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>)> {
    let text = std::fs::read_to_string(saved_path(window)?).ok()?;
    let n: Vec<i64> = text
        .split_whitespace()
        .filter_map(|v| v.parse().ok())
        .collect();
    let [x, y, w, h] = n[..] else { return None };
    if w <= 0 || h <= 0 {
        return None;
    }
    let (cx, cy) = (x + w / 2, y + h / 2);
    let on_screen = window.available_monitors().ok()?.iter().any(|m: &Monitor| {
        let (p, s) = (m.position(), m.size());
        cx >= p.x as i64
            && cx < p.x as i64 + s.width as i64
            && cy >= p.y as i64
            && cy < p.y as i64 + s.height as i64
    });
    on_screen.then(|| {
        (
            PhysicalPosition::new(x as i32, y as i32),
            PhysicalSize::new(w as u32, h as u32),
        )
    })
}

// ---------- AppKit ----------

#[cfg(target_os = "macos")]
mod native {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSColor, NSWindow, NSWindowCollectionBehavior};
    use objc2_foundation::NSSize;
    use tauri::{Runtime, WebviewWindow};

    const RADIUS: f64 = 12.0;
    /// O comportamento da janela normal, para voltar a ele.
    static NORMAL_BEHAVIOR: AtomicUsize = AtomicUsize::new(usize::MAX);

    /// Liga ou desliga o jeito de janela flutuante: em todos os Spaces e por cima de apps
    /// em tela cheia, fora do ⌘` e do menu Janela, com cantos arredondados e proporção 16:9.
    pub fn float<R: Runtime>(window: &WebviewWindow<R>, on: bool) {
        let w = window.clone();
        let _ = window.run_on_main_thread(move || {
            let Ok(ptr) = w.ns_window() else { return };
            // SAFETY: o ponteiro é o NSWindow vivo da janela, usado na thread principal.
            let ns: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
            unsafe {
                if on {
                    NORMAL_BEHAVIOR.store(ns.collectionBehavior().0, Ordering::Relaxed);
                    ns.setCollectionBehavior(
                        NSWindowCollectionBehavior::CanJoinAllSpaces
                            | NSWindowCollectionBehavior::FullScreenAuxiliary
                            | NSWindowCollectionBehavior::IgnoresCycle,
                    );
                    ns.setExcludedFromWindowsMenu(true);
                    ns.setContentAspectRatio(NSSize::new(16.0, 9.0));
                    ns.setOpaque(false);
                    ns.setBackgroundColor(Some(&NSColor::clearColor()));
                    round(ns, RADIUS);
                    ns.setHasShadow(true);
                    ns.invalidateShadow();
                } else {
                    let behavior = NORMAL_BEHAVIOR.load(Ordering::Relaxed);
                    if behavior != usize::MAX {
                        ns.setCollectionBehavior(NSWindowCollectionBehavior(behavior));
                    }
                    ns.setExcludedFromWindowsMenu(false);
                    // Definir incrementos desfaz a proporção travada.
                    ns.setContentResizeIncrements(NSSize::new(1.0, 1.0));
                    round(ns, 0.0);
                    ns.setOpaque(true);
                    ns.setBackgroundColor(Some(&NSColor::windowBackgroundColor()));
                    ns.invalidateShadow();
                }
            }
        });
    }

    unsafe fn round(ns: &NSWindow, radius: f64) {
        let Some(view) = ns.contentView() else { return };
        view.setWantsLayer(true);
        let layer: *mut AnyObject = msg_send![&*view, layer];
        if !layer.is_null() {
            let _: () = msg_send![layer, setCornerRadius: radius];
            let _: () = msg_send![layer, setMasksToBounds: radius > 0.0];
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod native {
    use tauri::{Runtime, WebviewWindow};

    pub fn float<R: Runtime>(window: &WebviewWindow<R>, on: bool) {
        let _ = window.set_visible_on_all_workspaces(on);
        let _ = window.set_skip_taskbar(on);
    }
}
