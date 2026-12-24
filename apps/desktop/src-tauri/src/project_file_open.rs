use std::path::Path;
use tauri::{State, WebviewWindow};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Handler {
    Word(&'static str),
    Default,
}

fn handler(path: &Path) -> Option<Handler> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match extension.as_str() {
        "docx" => Handler::Word("Word.Document.12"),
        "doc" => Handler::Word("Word.Document.8"),
        "docm" => Handler::Word("Word.DocumentMacroEnabled.12"),
        "dotx" => Handler::Word("Word.Template.12"),
        "pdf" | "ai" | "ps" | "eps" | "psd" | "psb" | "indd" | "idml" | "xcf" | "kra"
        | "heic" | "heif" | "tif" | "tiff" | "dng" | "raw" | "cr2" | "nef" | "svgz"
        | "avif" | "bmp" | "gif" | "ico" | "jpg" | "jpeg" | "png" | "svg" | "webp"
        | "rtf" | "odt" | "ods" | "odp" | "xls" | "xlsx" | "xlsm" | "ppt" | "pptx" | "pptm"
        | "pages" | "numbers" | "key" | "epub" | "mobi" | "djvu" | "xps" | "vsdx"
        | "dwg" | "dxf" | "stl" | "step" | "stp" | "obj" | "blend" | "3mf" | "sketch"
        | "zip" | "7z" | "tar" | "gz" | "bz2" | "xz" | "rar" | "ttf" | "otf"
        | "mp4" | "mov" | "mkv" | "webm" | "wav" | "mp3" | "flac" | "ogg" => Handler::Default,
        _ => return None,
    })
}

#[tauri::command(async)]
pub fn open_project_file(
    window: WebviewWindow,
    roots: State<'_, super::project::ProjectRoots>,
    root: String,
    path: String,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Project files can only be opened from the editor window".into());
    }
    let path = super::project::external_file(&roots, &root, &path)?;
    let handler = handler(&path).ok_or("No native opener for this project file type")?;
    launch(&path, handler)
}

#[cfg(target_os = "windows")]
fn launch(path: &Path, handler: Handler) -> Result<(), String> {
    use std::{ffi::c_void, mem::size_of, os::windows::ffi::OsStrExt, ptr::null};

    #[repr(C)]
    struct ShellExecuteInfo {
        size: u32,
        mask: u32,
        hwnd: usize,
        verb: *const u16,
        file: *const u16,
        parameters: *const u16,
        directory: *const u16,
        show: i32,
        instance: usize,
        item_id_list: usize,
        class: *const u16,
        class_key: usize,
        hotkey: u32,
        icon_or_monitor: usize,
        process: usize,
    }
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteExW(info: *mut ShellExecuteInfo) -> i32;
    }
    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserved: *const c_void, mode: u32) -> i32;
        fn CoUninitialize();
    }
    const NO_UI: u32 = 0x400;
    const NO_ASYNC: u32 = 0x100;
    const CLASS_NAME: u32 = 1;

    let filename: Vec<u16> = dunce::simplified(path).as_os_str().encode_wide().chain([0]).collect();
    let verb: Vec<u16> = "open".encode_utf16().chain([0]).collect();
    let shell = |class: Option<&str>| {
        let class_name = class.map(|name| name.encode_utf16().chain([0]).collect::<Vec<_>>());
        let mut info = ShellExecuteInfo {
            size: size_of::<ShellExecuteInfo>() as u32,
            mask: NO_UI | NO_ASYNC | if class.is_some() { CLASS_NAME } else { 0 },
            hwnd: 0,
            verb: verb.as_ptr(),
            file: filename.as_ptr(),
            parameters: null(),
            directory: null(),
            show: 1, // SW_SHOWNORMAL
            instance: 0,
            item_id_list: 0,
            class: class_name.as_ref().map_or(null(), |name| name.as_ptr()),
            class_key: 0,
            hotkey: 0,
            icon_or_monitor: 0,
            process: 0,
        };
        if unsafe { ShellExecuteExW(&mut info) } != 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    };
    // App activation may use COM or DDE. The buffers stay live until activation returns.
    let com = unsafe { CoInitializeEx(null(), 0x2 | 0x4) };
    let result = match handler {
        Handler::Word(class) => match shell(Some(class)) {
            Err(error) if matches!(error.raw_os_error(), Some(2 | 3 | 31 | 1155)) => shell(None),
            result => result,
        },
        Handler::Default => shell(None),
    };
    if com >= 0 {
        unsafe { CoUninitialize() };
    }
    result.map_err(|error| format!("Cannot open this project file: {error}"))
}

#[cfg(target_os = "macos")]
fn launch(path: &Path, handler: Handler) -> Result<(), String> {
    use std::process::Command;
    if matches!(handler, Handler::Word(_))
        && Command::new("/usr/bin/open")
            .args(["-b", "com.microsoft.Word"])
            .arg(path)
            .output()
            .is_ok_and(|output| output.status.success())
    {
        return Ok(());
    }
    let result = Command::new("/usr/bin/open").arg(path).output().map_err(|e| e.to_string())?;
    if result.status.success() { Ok(()) }
    else { Err("No system application could open this project file".into()) }
}

#[cfg(target_os = "linux")]
fn launch(path: &Path, _handler: Handler) -> Result<(), String> {
    use std::process::{Command, Stdio};
    // gio reports launch errors promptly. Some xdg-open backends wait for
    // the application to exit, so reap that fallback outside the IPC command.
    match Command::new("gio").arg("open").arg(path).output() {
        Ok(output) if output.status.success() => return Ok(()),
        Ok(_) => return Err("No system application could open this project file".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.to_string()),
    }
    let mut child = Command::new("xdg-open")
        .arg(path).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .spawn().map_err(|e| e.to_string())?;
    std::thread::spawn(move || { let _ = child.wait(); });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_project_document_formats_with_the_intended_handler() {
        assert_eq!(handler(Path::new("report.DOCX")), Some(Handler::Word("Word.Document.12")));
        for path in ["design.ai", "drawing.ps", "cover.psd", "print.pdf", "sheet.xlsx"] {
            assert_eq!(handler(Path::new(path)), Some(Handler::Default));
        }
        for path in ["program.exe", "script.command", "shortcut.lnk", "website.url", "launcher.desktop"] {
            assert_eq!(handler(Path::new(path)), None);
        }
    }
}
