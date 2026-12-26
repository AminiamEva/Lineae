use std::io::Read;
use std::path::{Path, PathBuf};

const LIMIT: u64 = 32 * 1024 * 1024;

fn sibling(root: &Path, name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.len() > 255 || name.chars().any(|c| c.is_control()
        || matches!(c, '/' | '\\' | ':' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')) {
        return None;
    }
    let path = root.join(name);
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif") {
        return None;
    }
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > LIMIT || path.canonicalize().ok()? != path {
        return None;
    }
    Some(path)
}

#[tauri::command]
pub async fn attach_sibling_images(
    app: tauri::AppHandle, window: tauri::WebviewWindow,
    allowed: tauri::State<'_, super::AllowedFiles>, path: String, names: Vec<String>, english: bool,
) -> Result<Vec<(String, Vec<u8>)>, String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    let doc = PathBuf::from(path);
    if window.label() != "main" || !super::is_tex_document(&doc)
        || !allowed.0.lock().map_err(|_| "File scope unavailable")?.contains(&doc)
        || super::normalize(&doc)? != doc {
        return Err("Document is outside the selected scope".into());
    }
    let root = doc.parent().ok_or("Missing document directory")?;
    let names: Vec<_> = names.into_iter().take(64)
        .filter(|name| sibling(root, name).is_some()).collect();
    if names.is_empty() { return Ok(vec![]); }
    // Opening TeX does not authorize a directory. Show the exact attachments
    // before reading any image content or making it available for export.
    let question = if english {
        "Attach these images for preview, compilation and project export?"
    } else {
        "是否关联以下图片，用于预览、编译和工程导出？"
    };
    let (send, receive) = tokio::sync::oneshot::channel();
    app.dialog().message(format!("{question}\n\n{}\n{}", root.display(), names.join("\n")))
        .title("Lineae").parent(&window).buttons(MessageDialogButtons::YesNo)
        .show(move |yes| { let _ = send.send(yes); });
    if !receive.await.unwrap_or(false) { return Ok(vec![]); }
    let mut remaining = LIMIT;
    let mut images = Vec::new();
    for name in names {
        let Some(path) = sibling(root, &name) else { continue };
        let Ok(file) = std::fs::File::open(&path) else { continue };
        if sibling(root, &name).is_none() { continue; }
        let mut data = Vec::new();
        if file.take(remaining + 1).read_to_end(&mut data).is_ok() && data.len() as u64 <= remaining {
            remaining -= data.len() as u64;
            images.push((name, data));
        }
    }
    Ok(images)
}
