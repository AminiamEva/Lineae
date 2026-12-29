use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
#[cfg(desktop)]
use tauri::Emitter;
use tauri_plugin_dialog::DialogExt;
#[cfg(target_os = "windows")]
mod project;
#[cfg(any(target_os = "macos", target_os = "linux"))]
#[path = "project_unix.rs"]
mod project;
#[cfg(target_os = "windows")]
mod project_checkpoints;
#[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
mod project_file_open;
mod project_storage;
mod project_state;
mod project_owners;
mod recent_files;
mod sibling_images;
#[cfg(target_os = "macos")]
mod desktop_menu;
#[cfg(desktop)]
mod window_layout;
mod tex_session;
#[cfg(all(debug_assertions, target_os = "windows"))]
mod hybrid_typing_check;

/// Paths authorized by the user's native document actions in this session.
/// Write commands only accept paths from this set, so the webview cannot touch
/// arbitrary files on disk.
#[derive(Default)]
struct AllowedFiles(Mutex<HashSet<PathBuf>>);

#[derive(Default)]
struct FinderFiles(Mutex<VecDeque<PathBuf>>);

fn is_tex_document(path: &Path) -> bool {
    path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("tex"))
}

#[derive(Default)]
struct WindowLifecycle {
    close_confirmation_ready: AtomicBool,
    allow_close: AtomicBool,
    stay_alive: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedFile {
    path: String,
    name: String,
    contents: String,
}

fn normalize(path: &Path) -> Result<PathBuf, String> {
    if path.exists() {
        return path.canonicalize().map_err(|error| error.to_string());
    }
    let parent = path
        .parent()
        .ok_or_else(|| "The selected file has no parent directory".to_string())?;
    let name = path
        .file_name()
        .ok_or_else(|| "The selected file has no name".to_string())?;
    Ok(parent
        .canonicalize()
        .map_err(|error| error.to_string())?
        .join(name))
}

async fn pick_file(
    app: &AppHandle,
    filters: &[(&str, &[&str])],
) -> Result<Option<PathBuf>, String> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let mut dialog = app.dialog().file();
    for (name, extensions) in filters {
        dialog = dialog.add_filter(*name, *extensions);
    }
    dialog.pick_file(move |path| {
        let _ = sender.send(path);
    });
    receiver
        .await
        .map_err(|error| error.to_string())?
        .map(|file| file.into_path().map_err(|error| error.to_string()))
        .transpose()
}

async fn pick_save(
    app: &AppHandle,
    suggested_name: &str,
    filters: &[(&str, &[&str])],
) -> Result<Option<PathBuf>, String> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let mut dialog = app.dialog().file().set_file_name(suggested_name);
    for (name, extensions) in filters {
        dialog = dialog.add_filter(*name, *extensions);
    }
    dialog.save_file(move |path| {
        let _ = sender.send(path);
    });
    receiver
        .await
        .map_err(|error| error.to_string())?
        .map(|file| file.into_path().map_err(|error| error.to_string()))
        .transpose()
}

#[tauri::command]
async fn open_tex(
    app: AppHandle,
    allowed: State<'_, AllowedFiles>,
) -> Result<Option<OpenedFile>, String> {
    const TEX_FILTER: (&str, &[&str]) = ("LaTeX", &["tex"]);
    let Some(selected) = pick_file(&app, &[TEX_FILTER]).await? else {
        return Ok(None);
    };
    let opened = read_selected_tex(selected, &allowed)?;
    remember_recent_tex(&app, Path::new(&opened.path));
    Ok(Some(opened))
}

fn remember_recent_tex(app: &AppHandle, path: &Path) {
    let _ = recent_files::storage(app).and_then(|store| recent_files::remember(&store, path));
}

#[tauri::command]
async fn open_recent_tex(
    app: AppHandle,
    window: WebviewWindow,
    allowed: State<'_, AllowedFiles>,
    path: String,
    english: bool,
) -> Result<Option<OpenedFile>, String> {
    use tauri_plugin_dialog::MessageDialogButtons;
    let path = PathBuf::from(path);
    if !path.is_absolute() || !is_tex_document(&path) {
        return Err("Invalid recent document path".into());
    }
    let selected = allowed.0.lock()
        .map_err(|_| "The file scope is unavailable".to_string())?
        .contains(&path);
    if !selected && !recent_files::contains(&recent_files::storage(&app)?, &path)? {
        // Older releases only kept the row in the webview. Let the user
        // authorize that exact path once before reading any bytes from it.
        let (title, question) = if english {
            ("Open Recent Document", "Allow Lineae to reopen this document?")
        } else {
            ("打开最近文档", "允许 Lineae 重新打开这个文档吗？")
        };
        let (sender, receiver) = tokio::sync::oneshot::channel();
        app.dialog().message(format!("{question}\n\n{}", path.display()))
            .title(title).parent(&window).buttons(MessageDialogButtons::YesNo)
            .show(move |confirmed| { let _ = sender.send(confirmed); });
        if !receiver.await.map_err(|error| error.to_string())? { return Ok(None); }
    }
    if normalize(&path)? != path {
        return Err("The recent document's location has changed".into());
    }
    let opened = read_scoped_tex(path.clone(), &allowed)?;
    remember_recent_tex(&app, &path);
    Ok(Some(opened))
}

fn read_selected_tex(selected: PathBuf, allowed: &AllowedFiles) -> Result<OpenedFile, String> {
    read_scoped_tex(normalize(&selected)?, allowed)
}

fn read_scoped_tex(path: PathBuf, allowed: &AllowedFiles) -> Result<OpenedFile, String> {
    if !path.is_file() {
        return Err("The selected file is unavailable".to_string());
    }
    let bytes = std::fs::read(&path).map_err(|error| error.to_string())?;
    let opened = decode_tex(&path, bytes)?;
    allowed
        .0
        .lock()
        .map_err(|_| "The file scope is unavailable".to_string())?
        .insert(path);
    Ok(opened)
}

fn decode_tex(path: &Path, bytes: Vec<u8>) -> Result<OpenedFile, String> {
    let contents = String::from_utf8(bytes)
        .map_err(|_| "The selected file is not UTF-8 text".to_string())?;
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("document.tex")
        .to_string();
    Ok(OpenedFile {
        path: path.to_string_lossy().into_owned(),
        name,
        contents,
    })
}

#[tauri::command]
async fn read_tex(allowed: State<'_, AllowedFiles>, path: String) -> Result<Option<OpenedFile>, String> {
    let target = authorized_file(&path, &allowed)?;
    match std::fs::read(&target) {
        Ok(bytes) => decode_tex(&target, bytes).map(Some),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
async fn take_finder_document(
    app: AppHandle,
    pending: State<'_, FinderFiles>,
    allowed: State<'_, AllowedFiles>,
) -> Result<Option<OpenedFile>, String> {
    let next = pending.0.lock().map_err(|error| error.to_string())?.pop_front();
    let opened = next.map(|selected| read_selected_tex(selected, &allowed)).transpose()?;
    if let Some(file) = &opened { remember_recent_tex(&app, Path::new(&file.path)); }
    Ok(opened)
}

#[tauri::command]
fn set_document_title(
    window: WebviewWindow, filename: String, dirty: bool, owner_path: Option<String>,
    allowed: State<'_, AllowedFiles>, owners: State<'_, project_owners::ProjectOwners>,
) -> Result<(), String> {
    let name: String = filename.chars().filter(|ch| !ch.is_control()).collect();
    let suffix = if dirty { "*" } else { "" };
    let title = if name.is_empty() {
        "Lineae".to_owned()
    } else {
        format!("Lineae - {name}{suffix}")
    };
    window.set_title(&title).map_err(|error| error.to_string())?;
    let path = owner_path.as_deref().map(|path| authorized_file(path, &allowed)).transpose()?;
    owners.set_document(window.label(), path.as_deref())
}

#[cfg(desktop)]
#[tauri::command]
fn enable_close_confirmation(lifecycle: State<'_, WindowLifecycle>) {
    lifecycle.close_confirmation_ready.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn close_main_window(
    window: WebviewWindow,
    lifecycle: State<'_, WindowLifecycle>,
) -> Result<(), String> {
    lifecycle.allow_close.store(true, Ordering::SeqCst);
    lifecycle.stay_alive.store(true, Ordering::SeqCst);
    if let Err(error) = window.close() {
        lifecycle.allow_close.store(false, Ordering::SeqCst);
        lifecycle.stay_alive.store(false, Ordering::SeqCst);
        return Err(error.to_string());
    }
    Ok(())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
async fn pick_save_tex(
    app: AppHandle,
    allowed: State<'_, AllowedFiles>,
    suggested_name: Option<String>,
) -> Result<Option<String>, String> {
    let name = suggested_name
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "lineae.tex".to_string());
    let filter: (&str, &[&str]) = if name.to_ascii_lowercase().ends_with(".bib") {
        ("BibTeX", &["bib"])
    } else {
        ("LaTeX", &["tex"])
    };
    let Some(selected) = pick_save(&app, &name, &[filter]).await? else {
        return Ok(None);
    };
    let path = normalize(&selected)?;
    allowed
        .0
        .lock()
        .map_err(|_| "The file scope is unavailable".to_string())?
        .insert(path.clone());
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn write_tex(
    app: AppHandle,
    allowed: State<'_, AllowedFiles>,
    path: String,
    contents: String,
    expected: Option<String>,
    expect_missing: Option<bool>,
) -> Result<(), String> {
    let target = authorized_file(&path, &allowed)?;
    let recovery = project_storage::data_root(&app)?;
    project::write_standalone(
        &target, contents.as_bytes(), expected.as_deref().map(str::as_bytes), expect_missing.unwrap_or(false), &recovery,
    )?;
    remember_recent_tex(&app, &target);
    Ok(())
}

fn authorized_file(path: &str, allowed: &AllowedFiles) -> Result<PathBuf, String> {
    let requested = Path::new(path);
    let permitted = allowed
        .0
        .lock()
        .map_err(|_| "The file scope is unavailable".to_string())?
        .contains(requested);
    if !permitted {
        return Err("The file was not selected through a native dialog".to_string());
    }
    let target = normalize(requested)?;
    if target.as_path() != requested {
        return Err("File changed on disk".into());
    }
    Ok(target)
}

#[tauri::command]
async fn save_bytes(
    app: AppHandle,
    suggested_name: String,
    bytes: Vec<u8>,
) -> Result<Option<String>, String> {
    let name = if suggested_name.trim().is_empty() {
        "lineae.bin".to_string()
    } else {
        suggested_name
    };
    let extension = Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("bin")
        .to_string();
    let Some(selected) = pick_save(&app, &name, &[]).await? else {
        return Ok(None);
    };
    let mut path = normalize(&selected)?;
    if path.extension().is_none() {
        path.set_extension(&extension);
    }
    std::fs::write(&path, &bytes).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

// Keep template assets on the application origin without embedding them in the binary.
fn template_resource(root: &Path, uri: &str) -> Option<(&'static str, Vec<u8>)> {
    let (folder, relative) = if let Some(path) = uri.strip_prefix("/assets/templates/") {
        ("covers", path)
    } else {
        ("", uri.strip_prefix("/templates/")?)
    };
    if !relative.split('/').all(|part| {
        !part.is_empty() && !part.starts_with('.') &&
            part.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    }) {
        return None;
    }
    let mime = match relative.rsplit_once('.')?.1 {
        "json" => "application/json",
        "tex" | "bib" => "text/plain; charset=utf-8",
        "png" => "image/png",
        "webp" => "image/webp",
        _ => return None,
    };
    let path = root.join(folder).join(relative).canonicalize().ok()?;
    if !path.starts_with(root.canonicalize().ok()?) {
        return None;
    }
    Some((mime, std::fs::read(path).ok()?))
}

fn desktop_resources(app: &AppHandle) -> tauri::Result<PathBuf> {
    // A directly launched .app can lack a resolved bundle path under sandbox-exec.
    let executable = std::env::current_exe()?;
    if let Some(dir) = executable.parent() {
        #[cfg(target_os = "macos")]
        if dir.ends_with("Contents/MacOS") {
            return Ok(dir.parent().unwrap().join("Resources"));
        }
        if cfg!(any(debug_assertions, target_os = "windows")) && dir.join("templates").is_dir() {
            return Ok(dir.to_path_buf());
        }
    }
    app.path().resource_dir()
}

fn create_main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    app.state::<WindowLifecycle>().close_confirmation_ready.store(false, Ordering::SeqCst);
    let legacy_smoke = std::env::args_os().any(|arg| arg == "--lineae-smoke-test");
    let native_smoke = cfg!(debug_assertions)
        && std::env::args_os().any(|arg| arg == "--lineae-native-workspace-smoke");
    let native_input_review = cfg!(debug_assertions)
        && std::env::args_os().any(|arg| arg == "--lineae-native-workspace");
    let typing_check = cfg!(all(debug_assertions, target_os = "windows"))
        && std::env::args_os().any(|arg| arg == "--lineae-typing-check");
    let hybrid_typing = cfg!(all(debug_assertions, target_os = "windows"))
        && std::env::args_os().any(|arg| arg == "--lineae-hybrid-typing-check");
    let entry = if native_smoke {
        "index.html?native-only-acceptance=1"
    } else if legacy_smoke {
        "index.html?native-workspace=0"
    } else if native_input_review || typing_check {
        "index.html?native-workspace=1"
    } else if hybrid_typing {
        "index.html?native-workspace=1&lua-surface=hybrid"
    } else if std::env::args_os().any(|arg| arg == "--lua-surface=hybrid") {
        "index.html?native-workspace=1&lua-surface=hybrid"
    } else {
        "index.html"
    };
    #[cfg(target_os = "macos")]
    let window = {
        use tauri::utils::config::{LogicalPosition, WindowConfig};
        // The window and WebView must share the inset. Tao restores it when
        // changing the native title, and Wry applies it while drawing.
        WebviewWindowBuilder::from_config(app, &WindowConfig {
            label: "main".into(),
            url: WebviewUrl::App(entry.into()),
            title_bar_style: tauri::TitleBarStyle::Overlay,
            hidden_title: true,
            traffic_light_position: Some(LogicalPosition { x: 16.0, y: 19.0 }),
            ..Default::default()
        })?
    };
    #[cfg(not(target_os = "macos"))]
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(entry.into()));
    let sessions = app.state::<tex_session::NativeTexSessions>();
    let owner = sessions.attach_window()?;
    let templates = desktop_resources(app).ok().map(|dir| dir.join("templates"));
    let window = window
        .on_web_resource_request(move |request, response| {
            let uri = request.uri().path();
            if !uri.starts_with("/templates/") && !uri.starts_with("/assets/templates/") {
                return;
            }
            use tauri::http::{header, HeaderValue, StatusCode};
            let (mime, bytes) = match templates.as_ref().and_then(|root| template_resource(root, uri)) {
                Some(asset) => asset,
                None => {
                    *response.status_mut() = StatusCode::NOT_FOUND;
                    ("text/plain", Vec::new())
                }
            };
            response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
            response.headers_mut().remove(header::CONTENT_LENGTH);
            *response.body_mut() = bytes.into();
        })
        .initialization_script(format!(
            "window.__LINEAE_TEX_WINDOW__ = '{owner}';window.__LINEAE_ACCOUNT_TEST__ = {};",
            cfg!(feature = "account-test")
        ))
        .title("Lineae")
        .inner_size(1280.0, 900.0)
        .min_inner_size(960.0, 640.0)
        .center()
        // WebView2 drops ctrl+wheel and trackpad pinch gestures unless
        // zoom control is enabled, so the page would never receive the
        // wheel events that drive the document zoom.
        .zoom_hotkeys_enabled(true)
        .initialization_script(if cfg!(any(target_os = "windows", target_os = "macos", target_os = "linux")) {
            include_str!("bridge.js")
        } else {
            concat!(
                "window.__LINEAE_DESKTOP_NATIVE_PROJECTS__ = false;\n",
                include_str!("bridge.js")
            )
        });
    #[cfg(target_os = "macos")]
    let window = if native_smoke || legacy_smoke {
        // Start below the available screen size on small CI displays.
        window.min_inner_size(640.0, 440.0).inner_size(800.0, 540.0)
    } else {
        window
    };
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    let window = window.decorations(false);
    #[cfg(all(debug_assertions, target_os = "windows"))]
    let window = if typing_check {
        window.initialization_script(include_str!("desktop-typing-check.js"))
            .on_document_title_changed(|window, title| {
                if title == "Lineae typing ready" || title == "Lineae typing equation" {
                    eprintln!("{title}");
                } else if let Some(result) = title.strip_prefix("Lineae typing result: ") {
                    eprintln!("Lineae typing result: {result}");
                    window.app_handle().exit(if result == "ok" { 0 } else { 1 });
                }
            })
    } else {
        window
    };
    #[cfg(all(debug_assertions, target_os = "windows"))]
    let window = if hybrid_typing {
        window.initialization_script(concat!(
            include_str!("../../../../tests/native-hybrid-typing-scenario.cjs"), "\n",
            include_str!("hybrid-typing-check.js")
        )).on_document_title_changed(hybrid_typing_check::on_title)
    } else { window };
    let window = if !native_smoke && !native_input_review && !legacy_smoke {
        window.initialization_script("window.__LINEAE_DESKTOP_ENGINE_TOGGLE__ = true;")
    } else { window };
    let window = if native_smoke || legacy_smoke {
        window
            .initialization_script(format!("window.__LINEAE_SMOKE_UNAUTHORIZED_PATH__={};",
                serde_json::to_string(&std::env::temp_dir().join("lineae-smoke-not-authorized.tex").to_string_lossy()).unwrap()))
            .initialization_script(include_str!("macos-smoke.js"))
            .on_document_title_changed(|window, title| {
                if let Some(result) = title.strip_prefix("Lineae smoke: ") {
                    eprintln!("Lineae smoke: {result}");
                    window.app_handle().exit(if result == "ok" { 0 } else { 1 });
                }
            })
    } else {
        window
    };
    let window = match window.build() {
        Ok(window) => window,
        Err(error) => { sessions.retire_window(owner); return Err(error); }
    };
    let handle = app.clone();
    let label = window.label().to_owned();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            handle.state::<tex_session::NativeTexSessions>().retire_window(owner);
            handle.state::<project_owners::ProjectOwners>().close_window(&label);
            if let Some(dialog) = handle.get_webview_window("tex-trust") {
                let _ = dialog.close();
            }
        }
    });
    Ok(window)
}

#[cfg(target_os = "macos")]
#[derive(Serialize)]
struct ClipboardContent {
    text: String,
    html: String,
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn read_clipboard(window: WebviewWindow) -> Result<ClipboardContent, String> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeHTML, NSPasteboardTypeString};

    if window.label() != "main" {
        return Err("Paste is only available in the editor".into());
    }
    let board = NSPasteboard::generalPasteboard();
    let read = |kind| board.stringForType(kind).map(|value| value.to_string()).unwrap_or_default();
    // AppKit exports these immutable pasteboard type identifiers as extern statics.
    Ok(ClipboardContent {
        text: read(unsafe { NSPasteboardTypeString }),
        html: read(unsafe { NSPasteboardTypeHTML }),
    })
}

// The webview may request a guide section, never an arbitrary URL or command.
#[cfg(desktop)]
#[tauri::command(async)]
fn open_guide(window: WebviewWindow, english: bool, section: String) -> Result<(), String> {
    if window.label() != "main"
        || section.is_empty()
        || section.len() > 96
        || !section.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("Invalid documentation section".into());
    }
    let language = if english { "en/" } else { "" };
    open_in_browser(format!("https://lineae.aminiam.com/{language}docs/#{section}"))
}

#[cfg(all(desktop, feature = "account-test"))]
#[tauri::command(async)]
fn open_account_login(window: WebviewWindow, state: String) -> Result<(), String> {
    if window.label() != "main"
        || state.len() != 64
        || !state.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("Invalid sign-in request".into());
    }
    open_in_browser(format!(
        "http://127.0.0.1:18743/api/v1/account/github/authorize/{state}"
    ))
}

#[cfg(desktop)]
fn open_in_browser(url: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut opener = {
        use std::os::windows::process::CommandExt;
        let mut command = std::process::Command::new("rundll32.exe");
        command.arg("url.dll,FileProtocolHandler").creation_flags(0x0800_0000);
        command
    };
    #[cfg(target_os = "macos")]
    let mut opener = std::process::Command::new("/usr/bin/open");
    #[cfg(target_os = "linux")]
    let mut opener = std::process::Command::new("xdg-open");
    let status = opener.arg(url).status().map_err(|error| error.to_string())?;
    if !status.success() {
        return Err("Cannot open the browser".into());
    }
    Ok(())
}

pub fn run() {
    #[cfg(target_os = "macos")]
    let documents = FinderFiles::default();
    #[cfg(not(target_os = "macos"))]
    let documents = FinderFiles(Mutex::new(
        std::env::args_os()
            .skip(1)
            .map(PathBuf::from)
            .filter(|path| is_tex_document(path))
            .collect(),
    ));
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AllowedFiles::default())
        .manage(documents)
        .manage(WindowLifecycle::default())
        .manage(tex_session::NativeTexSessions::default());
    #[cfg(desktop)]
    let builder = builder.manage(window_layout::WindowLayout::default());
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(desktop_menu::build)
        .on_menu_event(desktop_menu::dispatch);
    #[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
    let builder = builder
        .manage(project::ProjectRoots::default())
        .manage(project_owners::ProjectOwners::default())
        .invoke_handler(tauri::generate_handler![
            open_guide,
            #[cfg(feature = "account-test")]
            open_account_login,
            open_tex,
            open_recent_tex,
            read_tex,
            sibling_images::attach_sibling_images,
            take_finder_document,
            set_document_title,
            enable_close_confirmation,
            close_main_window,
            quit_app,
            #[cfg(target_os = "macos")]
            read_clipboard,
            #[cfg(target_os = "macos")]
            window_layout::macos_titlebar_height,
            #[cfg(target_os = "macos")]
            window_layout::macos_window_motion_pending,
            window_layout::window_action,
            pick_save_tex,
            write_tex,
            save_bytes,
            tex_session::native_tex_open,
            tex_session::native_tex_update,
            tex_session::native_tex_poll,
            tex_session::native_tex_layout_chunk,
            tex_session::native_tex_release_layout,
            tex_session::native_tex_font,
            tex_session::native_tex_type_one_font,
            tex_session::native_tex_export,
            tex_session::native_tex_render_pdf,
            tex_session::native_tex_xe_cancel,
            tex_session::native_tex_xe_page,
            tex_session::native_tex_pdf,
            tex_session::native_tex_observe_formula,
            tex_session::native_tex_close,
            project::open_project,
            project_file_open::open_project_file,
            project_owners::project_owner,
            project::project_operation
        ]);
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        open_tex,
        read_tex,
        sibling_images::attach_sibling_images,
        pick_save_tex,
        write_tex,
        save_bytes,
        tex_session::native_tex_open,
        tex_session::native_tex_update,
        tex_session::native_tex_poll,
        tex_session::native_tex_layout_chunk,
        tex_session::native_tex_release_layout,
        tex_session::native_tex_font,
        tex_session::native_tex_type_one_font,
        tex_session::native_tex_export,
        tex_session::native_tex_render_pdf,
        tex_session::native_tex_xe_cancel,
        tex_session::native_tex_xe_page,
        tex_session::native_tex_pdf,
        tex_session::native_tex_observe_formula,
        tex_session::native_tex_close
    ]);
    let app = builder
        .on_window_event(|window, event| {
            if window.label() != "main" { return; }
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    #[cfg(desktop)]
                    {
                        let lifecycle = window.state::<WindowLifecycle>();
                        if lifecycle.close_confirmation_ready.load(Ordering::SeqCst)
                            && !lifecycle.allow_close.swap(false, Ordering::SeqCst)
                        {
                            api.prevent_close();
                            let _ = window.emit_to("main", "lineae-close-requested", ());
                        }
                    }
                    #[cfg(not(desktop))]
                    let _ = api;
                }
                _ => {}
            }
        })
        .setup(|app| {
            if let Ok(resources) = desktop_resources(app.handle()) {
                tex_session::set_bundled_rtex(resources.join("rtex"));
            }
            create_main_window(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build Lineae");

    app.run(|handle, event| {
        #[cfg(not(target_os = "macos"))]
        let _ = &handle;
        match event {
            tauri::RunEvent::Exit => {
                handle.state::<project_owners::ProjectOwners>().close_all();
                handle.state::<tex_session::NativeTexSessions>().close_all();
            }
            tauri::RunEvent::ExitRequested { code, api, .. } => {
                #[cfg(target_os = "macos")]
                if code.is_none()
                    && handle
                        .state::<WindowLifecycle>()
                        .stay_alive
                        .swap(false, Ordering::SeqCst)
                {
                    api.prevent_exit();
                }
                #[cfg(not(target_os = "macos"))]
                {
                    let _ = (code, api);
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => {
                if handle.get_webview_window("main").is_none() {
                    if let Err(error) = create_main_window(handle) {
                        eprintln!("failed to reopen Lineae: {error}");
                    }
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                let files = urls.into_iter().filter_map(|url| url.to_file_path().ok())
                    .filter(|path| is_tex_document(path));
                if let Ok(mut pending) = handle.state::<FinderFiles>().0.lock() {
                    pending.extend(files);
                    if pending.is_empty() {
                        return;
                    }
                }
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                } else if let Err(error) = create_main_window(handle) {
                    eprintln!("failed to open Lineae: {error}");
                    return;
                }
                let _ = handle.emit_to("main", "lineae-finder-open", ());
            }
            _ => {}
        }
    });
}

#[cfg(test)]
mod standalone_save_tests {
    use super::project;
    use std::fs;

    #[test]
    fn open_with_recognizes_tex_paths_only() {
        use std::path::Path;
        assert!(super::is_tex_document(Path::new("论文 文件/main.TeX")));
        assert!(!super::is_tex_document(Path::new("main.tex.bak")));
        assert!(!super::is_tex_document(Path::new("--lineae-smoke-test")));
    }

    #[test]
    fn protects_existing_bytes_and_atomically_creates_a_new_file() {
        let directory = std::env::temp_dir().join(format!(
            "lineae-standalone-save-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir(&directory).unwrap();
        let target = directory.join("file.tex");
        let original = b"\xef\xbb\xbfOriginal\r\n";
        project::write_standalone(&target, original, None, true, &directory.join("recovery")).unwrap();
        assert_eq!(fs::read(&target).unwrap(), original);

        fs::write(&target, b"External edit\n").unwrap();
        assert_eq!(
            project::write_standalone(&target, b"New file", None, true, &directory.join("recovery")).unwrap_err(),
            "File changed on disk"
        );
        assert_eq!(
            project::write_standalone(&target, b"New draft", Some(original), false, &directory.join("recovery")).unwrap_err(),
            "File changed on disk"
        );
        assert_eq!(fs::read(&target).unwrap(), b"External edit\n");
        project::write_standalone(&target, b"New draft\r\n", Some(b"External edit\n"), false, &directory.join("recovery")).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"New draft\r\n");

        fs::remove_file(&target).unwrap();
        assert_eq!(
            project::write_standalone(&target, b"New draft", Some(original), false, &directory.join("recovery")).unwrap_err(),
            "File changed on disk"
        );
        assert!(!target.exists());
        fs::remove_dir_all(&directory).unwrap();
    }
}
