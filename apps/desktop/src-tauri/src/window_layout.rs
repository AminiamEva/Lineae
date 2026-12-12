#[cfg(not(target_os = "macos"))]
use std::sync::Mutex;
#[cfg(not(target_os = "macos"))]
use tauri::{PhysicalPosition, PhysicalSize};
use tauri::{State, WebviewWindow};

#[cfg(not(target_os = "macos"))]
#[derive(Clone, Copy)]
struct Frame {
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
}

#[derive(Default)]
pub struct WindowLayout(#[cfg(not(target_os = "macos"))] Mutex<Option<Frame>>);

#[derive(Clone, Copy)]
#[repr(u32)]
enum Action {
    Fill,
    Left,
    Right,
    Top,
    Bottom,
    Center,
    Restore,
}

fn window_error(error: tauri::Error) -> String {
    error.to_string()
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn macos_titlebar_height(window: WebviewWindow) -> Result<f64, String> {
    extern "C" {
        fn lineae_macos_titlebar_height(webview: *mut std::ffi::c_void) -> f64;
    }
    let (send, height) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |webview| {
            // AppKit points match the editor's CSS pixels, including on Retina.
            let _ = send.send(unsafe { lineae_macos_titlebar_height(webview.inner()) });
        })
        .map_err(window_error)?;
    height.await.map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn macos_window_motion_pending(window: WebviewWindow) -> Result<bool, String> {
    extern "C" {
        fn lineae_window_motion_pending(window: *mut std::ffi::c_void) -> bool;
    }
    let (send, pending) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |webview| {
            let _ = send.send(unsafe { lineae_window_motion_pending(webview.ns_window()) });
        })
        .map_err(window_error)?;
    pending.await.map_err(|error| error.to_string())
}

#[cfg(not(target_os = "macos"))]
fn frame(window: &WebviewWindow) -> Result<Frame, String> {
    Ok(Frame {
        position: window.outer_position().map_err(window_error)?,
        size: window.outer_size().map_err(window_error)?,
    })
}

#[cfg(not(target_os = "macos"))]
fn decorations(window: &WebviewWindow) -> Result<(u32, u32), String> {
    let outer = window.outer_size().map_err(window_error)?;
    let inner = window.inner_size().map_err(window_error)?;
    Ok((
        outer.width.saturating_sub(inner.width),
        outer.height.saturating_sub(inner.height),
    ))
}

#[cfg(not(target_os = "macos"))]
fn apply_outer(window: &WebviewWindow, target: Frame) -> Result<(), String> {
    let (extra_width, extra_height) = decorations(window)?;
    let inner = PhysicalSize::new(
        target.size.width.saturating_sub(extra_width).max(1),
        target.size.height.saturating_sub(extra_height).max(1),
    );
    window.set_size(inner).map_err(window_error)?;
    window.set_position(target.position).map_err(window_error)?;
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn leave_maximized(window: &WebviewWindow) -> Result<(), String> {
    if window.is_fullscreen().unwrap_or(false) {
        window.set_fullscreen(false).map_err(window_error)?;
    }
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(window_error)?;
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn place(window: &WebviewWindow, layout: &WindowLayout, placement: Action) -> Result<(), String> {
    leave_maximized(window)?;
    let current = frame(window)?;
    {
        let mut previous = layout
            .0
            .lock()
            .map_err(|_| "Window layout state is unavailable".to_string())?;
        if previous.is_none() {
            *previous = Some(current);
        }
    }
    let monitor = window
        .current_monitor()
        .map_err(window_error)?
        .or(window.primary_monitor().map_err(window_error)?)
        .ok_or_else(|| "The window is not on a monitor".to_string())?;
    let area = *monitor.work_area();
    let half_width = area.size.width / 2;
    let half_height = area.size.height / 2;
    let (position, size) = match placement {
        Action::Fill => (area.position, area.size),
        Action::Left => (
            area.position,
            PhysicalSize::new(half_width, area.size.height),
        ),
        Action::Right => (
            PhysicalPosition::new(area.position.x + half_width as i32, area.position.y),
            PhysicalSize::new(area.size.width - half_width, area.size.height),
        ),
        Action::Top => (
            area.position,
            PhysicalSize::new(area.size.width, half_height),
        ),
        Action::Bottom => (
            PhysicalPosition::new(area.position.x, area.position.y + half_height as i32),
            PhysicalSize::new(area.size.width, area.size.height - half_height),
        ),
        Action::Center | Action::Restore => unreachable!("Not a tiling action"),
    };
    apply_outer(
        window,
        Frame {
            position,
            size,
        },
    )
}

#[cfg(not(target_os = "macos"))]
fn center(window: &WebviewWindow) -> Result<(), String> {
    leave_maximized(window)?;
    let monitor = window
        .current_monitor()
        .map_err(window_error)?
        .or(window.primary_monitor().map_err(window_error)?)
        .ok_or_else(|| "The window is not on a monitor".to_string())?;
    let area = *monitor.work_area();
    let size = window.outer_size().map_err(window_error)?;
    window
        .set_position(PhysicalPosition::new(
            area.position.x + area.size.width.saturating_sub(size.width) as i32 / 2,
            area.position.y + area.size.height.saturating_sub(size.height) as i32 / 2,
        ))
        .map_err(window_error)
}

#[cfg(not(target_os = "macos"))]
fn restore(window: &WebviewWindow, layout: &WindowLayout) -> Result<(), String> {
    let previous = layout
        .0
        .lock()
        .map_err(|_| "Window layout state is unavailable".to_string())?
        .take();
    if let Some(target) = previous {
        leave_maximized(window)?;
        apply_outer(window, target)?;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn apply(window: &WebviewWindow, _layout: &WindowLayout, action: Action) -> Result<(), String> {
    extern "C" {
        fn lineae_arrange_window(window: *mut std::ffi::c_void, action: u32, animate_for_smoke: bool);
    }
    // Hosted macOS runners enable Reduce Motion. Exercise motion in the opt-in smoke app.
    let animate_for_smoke = std::env::args_os().any(|arg| {
        arg == "--lineae-smoke-test"
            || (cfg!(debug_assertions) && arg == "--lineae-native-workspace-smoke")
    });
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            if let Ok(handle) = target.ns_window() {
                // The live NSWindow and its frame history are owned by AppKit's main thread.
                unsafe { lineae_arrange_window(handle, action as u32, animate_for_smoke) };
            }
        })
        .map_err(window_error)
}

#[cfg(not(target_os = "macos"))]
fn apply(window: &WebviewWindow, layout: &WindowLayout, action: Action) -> Result<(), String> {
    match action {
        Action::Center => center(window),
        Action::Restore => restore(window, layout),
        placement => place(window, layout, placement),
    }
}

#[tauri::command]
pub fn window_action(
    window: WebviewWindow,
    layout: State<'_, WindowLayout>,
    action: String,
) -> Result<(), String> {
    let action = match action.as_str() {
        "fill" => Action::Fill,
        "left" => Action::Left,
        "right" => Action::Right,
        "top" => Action::Top,
        "bottom" => Action::Bottom,
        "center" => Action::Center,
        "restore" => Action::Restore,
        _ => return Err(format!("Unknown window action: {action}")),
    };
    apply(&window, &layout, action)
}
