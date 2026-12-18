use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};

// The path identifies a project within this installation. Keeping its exact
// spelling beside the hash prevents a collision from mixing two recovery stores.
pub(super) fn path_hash(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf29ce484222325u64, |hash, byte|
        (hash ^ u64::from(*byte)).wrapping_mul(0x100000001b3))
}

pub(super) fn location(base: &Path, project: &Path) -> PathBuf {
    base.join(format!("{:016x}", path_hash(project.as_os_str().as_encoded_bytes())))
}

pub(super) fn directory(base: &Path, project: &Path) -> Result<PathBuf, String> {
    let directory = location(base, project);
    let project = project.to_str().ok_or("Non-UTF-8 project root")?;
    let mut builder=fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    { use std::os::unix::fs::DirBuilderExt; builder.mode(0o700); }
    builder.create(&directory).map_err(|error| error.to_string())?;
    let identity = directory.join("project-path");
    match new_private_file(&identity) {
        Ok(mut file) => file
            .write_all(project.as_bytes())
            .and_then(|_| file.sync_all())
            .map_err(|error| error.to_string())?,
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            if fs::read(&identity).map_err(|error| error.to_string())? != project.as_bytes() {
                return Err("Project recovery directory belongs to a different path".into());
            }
        }
        Err(error) => return Err(error.to_string()),
    }
    Ok(directory)
}

pub(super) fn numbered_transaction(id: &str, parts: usize) -> bool {
    id.split('-').count() == parts
        && id.split('-').all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

pub(super) fn legacy_revision(name: &str) -> Result<Option<(&str, u64)>, String> {
    let (id, revision) = if let Some(tail) = name.strip_prefix(".lineae-macos-state-").and_then(|tail| tail.strip_suffix(".json")) {
        let (id, revision) = tail.rsplit_once('-').ok_or("Invalid checkpoint filename; retained")?;
        (id, revision.parse::<u64>().map_err(|error| error.to_string())?)
    } else if name == ".lineae-state.json" {
        ("legacy", 0)
    } else if let Some(id) = name.strip_prefix(".lineae-state-").and_then(|tail| tail.strip_suffix(".json")) {
        (id, 0)
    } else {
        return Ok(None);
    };
    if id.is_empty() || id.len() > 80 || !id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-') {
        return Err("Invalid checkpoint session".into());
    }
    Ok(Some((id, revision)))
}

pub(super) fn legacy_checkpoint(name: &str) -> bool {
    if matches!(name, ".lineae-state.json" | ".lineae-engine.json") {
        return true;
    }
    [".lineae-state-", ".lineae-macos-state-", ".lineae-archive-"]
        .into_iter()
        .any(|prefix| name.strip_prefix(prefix).and_then(|tail| tail.strip_suffix(".json"))
            .is_some_and(|id| !id.is_empty() && id.len() <= 128 &&
                id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')))
}

fn new_private_file(path: &Path) -> std::io::Result<fs::File> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    { use std::os::unix::fs::OpenOptionsExt; options.mode(0o600); }
    options.open(path)
}

pub(super) fn import_checkpoint(
    directory: &Path, name: &str, bytes: &[u8], modified: std::time::SystemTime,
) -> Result<(), String> {
    let state: serde_json::Value = serde_json::from_slice(bytes)
        .map_err(|error| format!("Checkpoint {name} retained: {error}"))?;
    if name != ".lineae-engine.json" && (!state["files"].is_object() || !state["drafts"].is_array()) {
        return Err(format!("Invalid checkpoint {name}; retained"));
    }
    import_recovery_file(directory, name, bytes, modified)
}

pub(super) fn import_recovery_file(
    directory: &Path, name: &str, bytes: &[u8], modified: std::time::SystemTime,
) -> Result<(), String> {
    let target = directory.join(name);
    match new_private_file(&target) {
        Ok(mut file) => {
            let result = file.write_all(bytes)
                .and_then(|_| file.set_times(fs::FileTimes::new().set_modified(modified)))
                .and_then(|_| file.sync_all());
            if let Err(error) = result {
                drop(file);
                let _ = fs::remove_file(&target);
                return Err(error.to_string());
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            if fs::read(&target).map_err(|error| error.to_string())? != bytes {
                return Err(format!("A different recovery copy of {name} exists; original retained"));
            }
        }
        Err(error) => return Err(error.to_string()),
    }
    #[cfg(unix)]
    fs::File::open(directory).and_then(|file| file.sync_all()).map_err(|error| error.to_string())?;
    Ok(())
}

pub(super) fn data_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|path| path.join("project-recovery"))
        .map_err(|error| error.to_string())
}
