//! Unix project capabilities. Wire this file as `project`, not as a second
//! project module. All ambient access ends at the native folder selection.
//!
//! These hosts have no rename-by-verified-file-handle or mandatory Windows sharing
//! locks. `flock` serializes Lineae processes, not unrelated editors. Saves use
//! atomic exchange and retain the displaced inode; a late external change therefore
//! produces an explicit conflict with a recovery location, never lost bytes.
//! Removal is an archival rename, never recursive unlink. Recovery material is
//! kept in application storage with the transaction journal.
use cap_std::fs::Dir;
use rustix::fs::{self, FlockOperation, Mode, OFlags, RenameFlags};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicU64, Ordering}, Mutex},
};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct ProjectRoots(Mutex<HashMap<PathBuf, Dir>>);

pub(super) struct OwnerFile {
    root: Dir,
    name: String,
    file: File,
}

pub(super) fn open_owner(roots: &ProjectRoots, root: &Path) -> Result<Option<OwnerFile>, String> {
    let roots = roots.0.lock().map_err(error)?;
    let root = roots.get(root).ok_or("Project was not selected through a native dialog")?;
    claim_owner(&information_directory(root)?, super::project_owners::NAME)
}

pub(super) fn open_directory_owner(root: &Path, name: &str) -> Result<Option<OwnerFile>, String> {
    claim_owner(&open_project_root(root)?, name)
}

fn claim_owner(root: &Dir, name: &str) -> Result<Option<OwnerFile>, String> {
    use super::project_owners::CONTENT;
    let _lock = ProjectLock::acquire(root)?;
    let read = || fs::openat(root, name, OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC, Mode::empty());
    for _ in 0..2 {
        let mut file = File::from(match read() {
            Ok(file) => file,
            Err(rustix::io::Errno::NOENT) => {
                let fd = match fs::openat(root, name, OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW
                    | OFlags::CLOEXEC, Mode::RUSR | Mode::WUSR | Mode::RGRP | Mode::ROTH) {
                    Ok(fd) => fd,
                    Err(rustix::io::Errno::ACCESS | rustix::io::Errno::PERM | rustix::io::Errno::ROFS) => return Ok(None),
                    Err(e) => return Err(error(e)),
                };
                let mut marker = File::from(fd);
                marker.write_all(CONTENT).and_then(|_| marker.sync_all()).map_err(error)?;
                drop(marker);
                read().map_err(error)?
            }
            Err(rustix::io::Errno::ACCESS | rustix::io::Errno::LOOP) => return Ok(None),
            Err(e) => return Err(error(e)),
        });
        let meta = file.metadata().map_err(error)?;
        let mut raw = vec![0; CONTENT.len()];
        if !meta.is_file() || meta.len() != CONTENT.len() as u64 || file.read_exact(&mut raw).is_err() || raw != CONTENT {
            return Ok(None);
        }
        if fs::flock(&file, FlockOperation::NonBlockingLockShared).is_err() { continue; }
        let held = fs::fstat(&file).map_err(error)?;
        match fs::statat(root, name, fs::AtFlags::SYMLINK_NOFOLLOW) {
            Ok(current) if (held.st_dev, held.st_ino) == (current.st_dev, current.st_ino) => {
                return Ok(Some(OwnerFile { root: root.try_clone().map_err(error)?, name: name.to_owned(), file }));
            }
            Ok(_) | Err(rustix::io::Errno::NOENT) => continue,
            Err(e) => return Err(error(e)),
        }
    }
    Ok(None)
}

impl Drop for OwnerFile {
    fn drop(&mut self) {
        if fs::flock(&self.file, FlockOperation::NonBlockingLockExclusive).is_err() { return; }
        let Ok(held) = fs::fstat(&self.file) else { return; };
        let Ok(current) = fs::statat(&self.root, &self.name, fs::AtFlags::SYMLINK_NOFOLLOW) else { return; };
        if (held.st_dev, held.st_ino) == (current.st_dev, current.st_ino) {
            let _ = fs::unlinkat(&self.root, &self.name, fs::AtFlags::empty());
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Entry {
    path: String,
    kind: String,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    entries: Vec<Entry>,
    bytes: Vec<u8>,
    reconciliation_required: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    warning: Option<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct MoveEntry {
    path: String,
    kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    bytes: Option<Vec<u8>>,
}

fn error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn reserved_metadata(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name == ".lineae" || name.starts_with(".lineae-") || super::project_owners::is_owner_file(&name)
}

fn valid_component(name: &str) -> bool {
    if name.is_empty()
        || name == "."
        || name == ".."
        || reserved_metadata(name)
        || name.ends_with(['.', ' '])
        || name.chars().any(|ch| ch < ' ' || "\\:<>\"|?*/".contains(ch))
    {
        return false;
    }
    let stem = name.split('.').next().unwrap().to_ascii_uppercase();
    if ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) {
        return false;
    }
    !["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|suffix| {
            ["1", "2", "3", "4", "5", "6", "7", "8", "9", "¹", "²", "³"].contains(&suffix)
        })
    })
}

fn validate(path: &str) -> Result<(), String> {
    if path.split('/').all(valid_component) {
        Ok(())
    } else {
        Err("Invalid relative path".into())
    }
}

// Every rustix pathname below is exactly one checked component. NOFOLLOW is
// applied at every traversal step, not a racy canonicalize/starts_with check.
fn child_dir(parent: &Dir, name: &str) -> Result<Dir, String> {
    fs::openat(
        parent,
        name,
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
        Mode::empty(),
    )
    .map(Dir::from)
    .map_err(error)
}

fn open_project_root(path: &Path) -> Result<Dir, String> {
    let selected = Dir::open_ambient_dir(path, cap_std::ambient_authority()).map_err(error)?;
    // cap-std can keep an O_PATH handle on Linux. Open the directory itself
    // relative to that authority so flock and fsync use a readable descriptor.
    child_dir(&selected, ".")
}

fn parent(root: &Dir, path: &str) -> Result<(Dir, String), String> {
    validate(path)?;
    let mut components = path.split('/').collect::<Vec<_>>();
    let name = components.pop().ok_or("Missing filename")?.to_owned();
    let mut directory = root.try_clone().map_err(error)?;
    for component in components {
        directory = child_dir(&directory, component)?;
    }
    Ok((directory, name))
}

fn open_regular_file(directory: &Dir, name: &str) -> Result<File, String> {
    let fd = fs::openat(
        directory,
        name,
        OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
        Mode::empty(),
    )
    .map_err(error)?;
    let file = File::from(fd);
    if !file.metadata().map_err(error)?.is_file() {
        return Err("Not a regular project file".into());
    }
    Ok(file)
}

fn read_file(directory: &Dir, name: &str) -> Result<(File, Vec<u8>), String> {
    let mut file = open_regular_file(directory, name)?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(error)?;
    Ok((file, bytes))
}

fn create_file(directory: &Dir, name: &str, bytes: &[u8]) -> Result<File, String> {
    let fd = fs::openat(
        directory,
        name,
        OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC,
        Mode::RUSR | Mode::WUSR,
    )
    .map_err(error)?;
    let mut file = File::from(fd);
    file.write_all(bytes).and_then(|_| file.sync_all()).map_err(error)?;
    Ok(file)
}

fn nonce() -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    format!(
        "{}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}

struct ProjectLock<'a>(&'a Dir);
impl<'a> ProjectLock<'a> {
    fn acquire(directory: &'a Dir) -> Result<Self, String> {
        fs::flock(directory, FlockOperation::NonBlockingLockExclusive)
            .map_err(|e| format!("Project is busy; retry later: {e}"))?;
        Ok(Self(directory))
    }
}
impl Drop for ProjectLock<'_> {
    fn drop(&mut self) {
        let _ = fs::flock(self.0, FlockOperation::Unlock);
    }
}

fn list(directory: &Dir, prefix: &str, entries: &mut Vec<Entry>) -> Result<(), String> {
    for item in directory.entries().map_err(error)? {
        let item = item.map_err(error)?;
        let name = item.file_name().into_string().map_err(|_| "Non-UTF-8 project path")?;
        if reserved_metadata(&name) {
            continue;
        }
        if !valid_component(&name) {
            return Err(format!("Unsupported project filename: {name}"));
        }
        let kind = item.file_type().map_err(error)?;
        if kind.is_symlink() {
            continue;
        }
        let path = format!("{prefix}{name}");
        if kind.is_dir() {
            let child = child_dir(directory, &name)?;
            entries.push(Entry { path: path.clone(), kind: "directory".into() });
            list(&child, &(path + "/"), entries)?;
        } else if kind.is_file() {
            entries.push(Entry { path, kind: "file".into() });
        } else {
            return Err(format!("Unsupported project entry: {path}"));
        }
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(())
}

fn snapshot(directory: &Dir, name: &str, relative: &str) -> Result<Vec<MoveEntry>, String> {
    fn visit(
        directory: &Dir,
        name: &str,
        relative: &str,
        result: &mut Vec<MoveEntry>,
    ) -> Result<(), String> {
        let metadata = directory.symlink_metadata(name).map_err(error)?;
        if metadata.is_dir() {
            let child = child_dir(directory, name)?;
            result.push(MoveEntry { path: relative.into(), kind: "directory".into(), bytes: None });
            for entry in child.entries().map_err(error)? {
                let name = entry.map_err(error)?.file_name().into_string()
                    .map_err(|_| "Non-UTF-8 project path")?;
                if !valid_component(&name) {
                    return Err("Directory contains a reserved or unsupported path; mutation refused".into());
                }
                visit(&child, &name, &format!("{relative}/{name}"), result)?;
            }
        } else {
            // NOFOLLOW also rejects a symlink substituted after metadata().
            let (_, bytes) = read_file(directory, name)?;
            result.push(MoveEntry { path: relative.into(), kind: "file".into(), bytes: Some(bytes) });
        }
        Ok(())
    }
    let mut result = Vec::new();
    visit(directory, name, relative, &mut result)?;
    result.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(result)
}

fn baseline(
    directory: &Dir,
    name: &str,
    path: &str,
    manifest: Option<&[u8]>,
    expected: Option<&[u8]>,
) -> Result<Vec<MoveEntry>, String> {
    let actual = snapshot(directory, name, path)?;
    let mut requested = if actual.first().is_some_and(|entry| entry.kind == "directory") {
        serde_json::from_slice::<Vec<MoveEntry>>(manifest.ok_or("Directory mutation requires a manifest")?)
            .map_err(|e| format!("Invalid directory manifest: {e}"))?
    } else {
        if manifest.is_some() {
            return Err("Directory changed on disk; mutation refused".into());
        }
        vec![MoveEntry {
            path: path.into(),
            kind: "file".into(),
            bytes: Some(expected.ok_or("File mutation requires expected bytes")?.to_vec()),
        }]
    };
    requested.sort_by(|a, b| a.path.cmp(&b.path));
    if actual != requested {
        return Err("File or directory changed on disk; mutation refused".into());
    }
    Ok(requested)
}

fn journal(recovery: &Dir, id: &str, value: Value) -> Result<(), String> {
    create_file(recovery, &format!(".lineae-journal-{id}.json"), &serde_json::to_vec(&value).map_err(error)?)?;
    fs::fsync(recovery).map_err(error)
}

// Atomic publication requires staging on the destination volume. The app
// store is preferred, including for the displaced contents after a swap.
fn recovery_staging<'a>(directory: &'a Dir, recovery: &'a Dir) -> Result<&'a Dir, String> {
    Ok(if fs::fstat(directory).map_err(error)?.st_dev == fs::fstat(recovery).map_err(error)?.st_dev {
        recovery
    } else {
        directory
    })
}

fn archive_displaced(staging: &Dir, recovery: &Dir, name: &str) -> Result<(), String> {
    if std::ptr::eq(staging, recovery) { return Ok(()); }
    let (file, bytes) = read_file(staging, name)?;
    let archived = create_file(recovery, name, &bytes)?;
    archived.set_permissions(file.metadata().map_err(error)?.permissions()).map_err(error)?;
    archived.sync_all().map_err(error)?;
    fs::fsync(recovery).map_err(error)?;
    unlink_checked(staging, name, &file, &bytes)
}

fn unlink_checked(directory: &Dir, name: &str, file: &File, bytes: &[u8]) -> Result<(), String> {
    let held = fs::fstat(file).map_err(error)?;
    let current = fs::statat(directory, name, fs::AtFlags::SYMLINK_NOFOLLOW).map_err(error)?;
    if (held.st_dev, held.st_ino) != (current.st_dev, current.st_ino) || read_file(directory, name)?.1 != bytes {
        return Err("Displaced file changed; retained for recovery".into());
    }
    fs::unlinkat(directory, name, fs::AtFlags::empty()).map_err(error)?;
    fs::fsync(directory).map_err(error)
}

fn write(
    root: &Dir,
    recovery: &Dir,
    directory: &Dir,
    name: &str,
    path: &str,
    bytes: &[u8],
    expected: &[u8],
) -> Result<(), String> {
    // Standalone saves lock the file's parent. A nested project file must
    // participate in that same lock as well as the project root lock.
    let root_stat = fs::fstat(root).map_err(error)?;
    let parent_stat = fs::fstat(directory).map_err(error)?;
    let _parent_guard = if (root_stat.st_dev, root_stat.st_ino) != (parent_stat.st_dev, parent_stat.st_ino)
    {
        Some(ProjectLock::acquire(directory)?)
    } else {
        None
    };
    let (original, current) = read_file(directory, name)?;
    if current != expected {
        return Err("File changed on disk".into());
    }
    let metadata = original.metadata().map_err(error)?;
    if metadata.permissions().readonly() {
        return Err("File is read-only".into());
    }
    // Replacing a directory entry can otherwise bypass a file-level write ACL.
    // Check write access without truncating or writing the original inode.
    let writable = File::from(fs::openat(
        directory, name,
        OFlags::RDWR | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
        Mode::empty(),
    ).map_err(error)?);
    {
        use std::os::unix::fs::MetadataExt;
        let writable = writable.metadata().map_err(error)?;
        if writable.dev() != metadata.dev() || writable.ino() != metadata.ino() {
            return Err("File changed before save".into());
        }
    }
    let id = nonce();
    let backup = format!(".lineae-save-{id}");
    let staging = recovery_staging(directory, recovery)?;
    let staged = create_file(staging, &backup, bytes)?;
    staged.set_permissions(metadata.permissions()).map_err(error)?;
    staged.sync_all().map_err(error)?;
    journal(recovery, &id, json!({
        "operation":"write", "path":path, "backup":backup,
        "localStaging": !std::ptr::eq(staging, recovery),
        "note":"Before commit backup contains proposed bytes; after commit it contains displaced bytes"
    }))?;
    fs::fsync(staging).map_err(error)?;
    if let Err(e) = fs::renameat_with(staging, &backup, directory, name, RenameFlags::EXCHANGE) {
        archive_displaced(staging, recovery, &backup).map_err(|archive_error| format!("Save failed: {e}; staging retained as {backup}: {archive_error}"))?;
        return Err(error(e));
    }
    // Do not attempt rollback: another editor may already have replaced target.
    // Returning an error keeps the frontend's old baseline/draft intact.
    let checked = (|| {
        let (displaced, actual) = read_file(staging, &backup)?;
        use std::os::unix::fs::MetadataExt;
        let displaced = displaced.metadata().map_err(error)?;
        if displaced.dev() != metadata.dev() || displaced.ino() != metadata.ino() || actual != expected {
            return Err("File changed during atomic save".to_string());
        }
        let (published, actual) = read_file(directory, name)?;
        let published = published.metadata().map_err(error)?;
        let staged = staged.metadata().map_err(error)?;
        if published.dev() != staged.dev() || published.ino() != staged.ino() || actual != bytes {
            return Err("File changed immediately after atomic save".into());
        }
        fs::fsync(staging).and_then(|_| fs::fsync(directory)).map_err(error)
    })();
    match checked.and_then(|()| unlink_checked(staging, &backup, &original, expected)) {
        Ok(()) => {
            recovery.remove_file(&format!(".lineae-journal-{id}.json")).map_err(error)?;
            fs::fsync(recovery).map_err(error)
        }
        Err(e) => match archive_displaced(staging, recovery, &backup) {
            Ok(()) => Err(format!("Save committed but requires review: {e}; displaced entry retained in app recovery as {backup}. Reload {path} before saving again")),
            Err(archival) => Err(format!("Save committed but recovery needs review: {e}; {archival}; displaced entry retained as {backup}. Reload {path} before saving again")),
        }
    }
}

pub(super) fn write_standalone(path: &Path, bytes: &[u8], expected: Option<&[u8]>, expect_missing: bool, data: &Path) -> Result<(), String> {
    let directory = open_project_root(path.parent().ok_or("The selected file has no parent directory")?)?;
    let name = path.file_name().and_then(|name| name.to_str()).ok_or("Invalid filename")?;
    let _guard = ProjectLock::acquire(&directory)?;
    let recovery = open_project_root(&super::project_storage::directory(data, path)?)?;
    match directory.symlink_metadata(name) {
        Ok(_) if expect_missing => Err("File changed on disk".into()),
        Ok(_) => {
            let current;
            let expected = match expected {
                Some(bytes) => bytes,
                None => {
                    current = read_file(&directory, name)?.1;
                    &current
                }
            };
            write(&directory, &recovery, &directory, name, name, bytes, expected)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && expected.is_some() => {
            Err("File changed on disk".into())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let stage = format!(".lineae-save-{}", nonce());
            let staging = recovery_staging(&directory, &recovery)?;
            let staged = create_file(staging, &stage, bytes)?;
            drop(staged);
            let publish = fs::renameat_with(staging, &stage, &directory, name, RenameFlags::NOREPLACE);
            if publish.is_err() {
                let _ = staging.remove_file(&stage);
            }
            publish.map_err(|err| if err==rustix::io::Errno::EXIST {"File changed on disk".into()} else {error(err)})?;
            fs::fsync(&directory).map_err(error)
        }
        Err(e) => Err(error(e)),
    }
}

fn remove(
    recovery: &Dir,
    directory: &Dir,
    name: &str,
    path: &str,
    manifest: Option<&[u8]>,
    expected: Option<&[u8]>,
) -> Result<(), String> {
    let requested = baseline(directory, name, path, manifest, expected)?;
    let id = nonce();
    let archive = format!(".lineae-trash-{id}");
    let staging = recovery_staging(directory, recovery)?;
    journal(recovery, &id, json!({"operation":"remove","path":path,"backup":archive,
        "localStaging": !std::ptr::eq(staging, recovery)}))?;
    fs::renameat_with(directory, name, staging, &archive, RenameFlags::NOREPLACE).map_err(error)?;
    if snapshot(staging, &archive, path).as_ref().ok() != Some(&requested) {
        // Restoration is also exclusive: never clobber an external replacement.
        let restored = fs::renameat_with(staging, &archive, directory, name, RenameFlags::NOREPLACE).is_ok();
        return Err(if restored {
            "Entry changed during removal; restored without deleting bytes".into()
        } else {
            format!("Entry changed during removal; retained as {archive}; refresh {path} before continuing")
        });
    }
    if !std::ptr::eq(staging, recovery) {
        archive_removal(staging, recovery, &archive, path, &requested)
            .map_err(|e| format!("Removal needs review: {e}; original retained as {archive}"))?;
    }
    fs::fsync(recovery).and_then(|_| fs::fsync(directory))
        .map_err(|e| format!("Removal archived at {archive}, but directory sync failed: {e}"))
}

// On another volume, copy the verified tree before removing the reserved
// staging entry. A file that appears later is never recursively unlinked.
fn archive_removal(staging: &Dir, recovery: &Dir, archive: &str, path: &str, entries: &[MoveEntry]) -> Result<(), String> {
    if entries[0].kind == "file" { return archive_displaced(staging, recovery, archive); }
    recovery.create_dir(archive).map_err(error)?;
    let output = child_dir(recovery, archive)?;
    let original = child_dir(staging, archive)?;
    let relative = |entry: &MoveEntry| entry.path[path.len() + 1..].to_owned();
    for entry in &entries[1..] {
        let (directory, name) = parent(&output, &relative(entry))?;
        if let Some(bytes) = &entry.bytes {
            create_file(&directory, &name, bytes)?;
        } else {
            directory.create_dir(&name).map_err(error)?;
        }
        fs::fsync(&directory).map_err(error)?;
    }
    fs::fsync(&output).and_then(|_| fs::fsync(recovery)).map_err(error)?;
    if snapshot(staging, archive, path)?.as_slice() != entries {
        return Err("Archived tree changed while copying".into());
    }
    for entry in entries[1..].iter().rev() {
        let (directory, name) = parent(&original, &relative(entry))?;
        if let Some(bytes) = &entry.bytes {
            if read_file(&directory, &name)?.1 != *bytes {
                return Err("Archived file changed while copying".into());
            }
            directory.remove_file(&name).map_err(error)?;
        } else {
            directory.remove_dir(&name).map_err(error)?;
        }
    }
    staging.remove_dir(archive).map_err(error)?;
    fs::fsync(staging).map_err(error)
}

fn move_entry(
    source: &Dir,
    name: &str,
    destination: &Dir,
    target_name: &str,
    path: &str,
    target: &str,
    manifest: Option<&[u8]>,
    expected: Option<&[u8]>,
) -> Result<Reply, String> {
    if target == path || target.starts_with(&(path.to_owned() + "/")) {
        return Err("Target exists or is inside source".into());
    }
    let requested = baseline(source, name, path, manifest, expected)?;
    fs::renameat_with(source, name, destination, target_name, RenameFlags::NOREPLACE).map_err(error)?;
    let mut reply = Reply {
        reconciliation_required: requested[0].kind == "directory",
        ..Default::default()
    };
    match snapshot(destination, target_name, path) {
        Ok(actual) => {
            if actual != requested {
                reply.reconciliation_required = true;
                reply.warning = Some("Move committed, but external changes were detected; refresh before saving".into());
            }
            reply.entries = actual.into_iter().map(|entry| Entry {
                path: target.to_owned() + &entry.path[path.len()..],
                kind: entry.kind,
            }).collect();
        }
        Err(e) => {
            reply.reconciliation_required = true;
            reply.warning = Some(format!("Move committed; reconciliation failed: {e}"));
        }
    }
    if let Err(e) = fs::fsync(source).and_then(|_| fs::fsync(destination)) {
        reply.reconciliation_required = true;
        reply.warning = Some(format!("Move committed; directory sync failed: {e}; refresh before saving"));
    }
    Ok(reply)
}

struct Checkpoint {
    id: String,
    revision: u64,
    raw: Vec<u8>,
    state: Value,
    modified: std::time::SystemTime,
}

fn checkpoint_state(raw: &[u8]) -> Result<Value, String> {
    let state: Value = serde_json::from_slice(raw).map_err(error)?;
    if !state["files"].is_object() || !state["drafts"].is_array() {
        return Err("Invalid checkpoint payload; retained".into());
    }
    Ok(state)
}

// Immutable revisions avoid both overwrite races and acknowledgement races.
// Older revisions are retained but never resurrected after a newer clean state.
// Existing Windows/legacy state files are imported read-only as revision zero.
fn checkpoints(root: &Dir) -> Result<(HashMap<String, Checkpoint>, u64), String> {
    let mut names: HashMap<String, (String, u64)> = HashMap::new();
    let mut maximum = 0;
    for entry in root.entries().map_err(error)? {
        let name = entry.map_err(error)?.file_name().into_string()
            .map_err(|_| "Non-UTF-8 project path")?;
        let Some((id, revision)) = super::project_storage::legacy_revision(&name)? else { continue; };
        maximum = maximum.max(revision);
        if names.get(id).map_or(true, |(_, old)| revision > *old) {
            names.insert(id.to_owned(), (name, revision));
        }
    }
    // Do not deserialize every historical draft on every keystroke. Only the
    // newest committed revision of each session participates in recovery.
    let mut latest = HashMap::new();
    for (id, (name, revision)) in names {
        let (file, raw) = read_file(root, &name)
            .map_err(|e| format!("Checkpoint {name} retained: {e}"))?;
        let state = checkpoint_state(&raw)?;
        let checkpoint = Checkpoint {
            id: id.clone(), revision, raw, state,
            modified: file.metadata().map_err(error)?.modified().map_err(error)?,
        };
        latest.insert(id, checkpoint);
    }
    Ok((latest, maximum))
}

fn information_directory(root: &Dir) -> Result<Dir, String> {
    match fs::mkdirat(root, ".lineae", Mode::RUSR | Mode::WUSR | Mode::XUSR) {
        Ok(()) | Err(rustix::io::Errno::EXIST) => child_dir(root, ".lineae"),
        Err(e) => Err(error(e)),
    }
}

fn load_legacy_state(root: &Dir) -> Result<super::project_state::ProjectState, String> {
    let (latest, _) = checkpoints(root)?;
    let mut state = latest.values().max_by_key(|v| (v.modified, v.revision))
        .map(|v| v.state.clone()).unwrap_or(json!({"files":{},"main":null}));
    match root.symlink_metadata(".lineae-engine.json") {
        Ok(_) => {
            let (_, raw) = read_file(root, ".lineae-engine.json")?;
            let preference: Value = serde_json::from_slice(&raw).map_err(error)?;
            if preference["engineRevision"].as_u64().unwrap_or(0) > state["engineRevision"].as_u64().unwrap_or(0) {
                state["engineChoice"] = preference["engineChoice"].clone();
                state["engineRevision"] = preference["engineRevision"].clone();
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {},
        Err(e) => return Err(error(e)),
    }
    state["recoveryVersions"] = json!(latest.values()
        .filter(|v| !v.state["drafts"].as_array().unwrap().is_empty())
        .map(|v| json!({"id":v.id,"expected":v.raw})).collect::<Vec<_>>());
    super::project_state::ProjectState::import(state)
}

fn publish_information(directory: &Dir, bytes: &[u8]) -> Result<(), String> {
    let stage = format!("state-stage-{}", nonce());
    create_file(directory, &stage, bytes)?;
    if let Err(e) = fs::renameat(directory, &stage, directory, "project.json") {
        let _ = directory.remove_file(&stage);
        return Err(error(e));
    }
    fs::fsync(directory).map_err(error)
}

fn import_project_checkpoints(root: &Dir, storage: &Path) -> Result<(), String> {
    let names = root.entries().map_err(error)?.map(|entry| entry.map(|e| e.file_name()))
        .collect::<std::io::Result<Vec<_>>>().map_err(error)?;
    for name in names {
        let Ok(name) = name.into_string() else { continue; };
        if !super::project_storage::legacy_checkpoint(&name) { continue; }
        let (file, raw) = read_file(root, &name).map_err(|e| format!("Checkpoint {name} retained: {e}"))?;
        let opened = fs::fstat(&file).map_err(error)?;
        super::project_storage::import_checkpoint(storage, &name, &raw, file.metadata().map_err(error)?.modified().map_err(error)?)?;
        let current = fs::statat(root, &name, fs::AtFlags::SYMLINK_NOFOLLOW).map_err(error)?;
        if (opened.st_dev, opened.st_ino) != (current.st_dev, current.st_ino) || read_file(root, &name)?.1 != raw {
            return Err(format!("Checkpoint {name} changed; newer data retained"));
        }
        fs::unlinkat(root, &name, fs::AtFlags::empty()).map_err(error)?;
        fs::fsync(root).map_err(error)?;
    }
    Ok(())
}

fn import_transaction_logs(root: &Dir, recovery: &Dir, storage: &Path) -> Result<(), String> {
    let names = root.entries().map_err(error)?.map(|entry| entry.map(|e| e.file_name()))
        .collect::<std::io::Result<Vec<_>>>().map_err(error)?;
    for name in names {
        let Ok(name) = name.into_string() else { continue; };
        let Some(id) = name.strip_prefix(".lineae-journal-").and_then(|tail| tail.strip_suffix(".json")) else { continue; };
        if !super::project_storage::numbered_transaction(id, 3) { continue; }
        let (file, raw) = read_file(root, &name)?;
        let value: Value = serde_json::from_slice(&raw).map_err(error)?;
        let kind = match value["operation"].as_str() { Some("write") => "save", Some("remove") => "trash", _ => continue };
        let backup = format!(".lineae-{kind}-{id}");
        let Some(path) = value["path"].as_str() else { continue; };
        if value["backup"].as_str() != Some(backup.as_str()) || validate(path).is_err() { continue; }
        match root.symlink_metadata(&backup) {
            Ok(metadata) if metadata.is_file() => archive_displaced(root, recovery, &backup)?,
            Ok(metadata) if metadata.is_dir() && kind == "trash" => {
                let entries = snapshot(root, &backup, path)?;
                archive_removal(root, recovery, &backup, path, &entries)?;
            }
            Ok(_) => return Err(format!("Unrecognized legacy backup {backup}; retained")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {},
            Err(e) => return Err(error(e)),
        }
        super::project_storage::import_recovery_file(storage, &name, &raw, file.metadata().map_err(error)?.modified().map_err(error)?)?;
        let held = fs::fstat(&file).map_err(error)?;
        let current = fs::statat(root, &name, fs::AtFlags::SYMLINK_NOFOLLOW).map_err(error)?;
        if (held.st_dev, held.st_ino) != (current.st_dev, current.st_ino) || read_file(root, &name)?.1 != raw {
            return Err(format!("Journal {name} changed; newer data retained"));
        }
        fs::unlinkat(root, &name, fs::AtFlags::empty()).map_err(error)?;
        fs::fsync(root).map_err(error)?;
    }
    Ok(())
}

fn checkpoint_operation(
    root: &Dir, project: &Path, data: &Path, operation: &str, id: Option<&str>,
    bytes: Option<Vec<u8>>, expected: Option<Vec<u8>>,
) -> Result<Vec<u8>, String> {
    use super::{project_state::ProjectState, project_storage};
    let directory = information_directory(root)?;
    let existing = match directory.symlink_metadata("project.json") {
        Ok(_) => Some(read_file(&directory, "project.json")?.1),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(error(e)),
    };
    let mut current = if let Some(raw) = &existing {
        ProjectState::decode(raw)?
    } else {
        let mut legacy = false;
        for entry in root.entries().map_err(error)? {
            let name = entry.map_err(error)?.file_name();
            let name = name.to_string_lossy();
            if project_storage::legacy_checkpoint(&name) || name.starts_with(".lineae-journal-") {
                legacy = true;
                break;
            }
        }
        if legacy || project_storage::location(data, project).is_dir() {
            let storage = project_storage::directory(data, project)?;
            import_project_checkpoints(root, &storage)?;
            let archive = open_project_root(&storage)?;
            import_transaction_logs(root, &archive, &storage)?;
            load_legacy_state(&archive)?
        } else {
            ProjectState::default()
        }
    };
    if operation == "load_state" {
        for entry in directory.entries().map_err(error)? {
            let name = entry.map_err(error)?.file_name();
            let Ok(name) = name.into_string() else { continue; };
            let Some(id) = name.strip_prefix("state-stage-") else { continue; };
            if !project_storage::numbered_transaction(id, 3) { continue; }
            let (file, raw) = read_file(&directory, &name)?;
            let storage = project_storage::directory(data, project)?;
            project_storage::import_recovery_file(&storage, &name, &raw, file.metadata().map_err(error)?.modified().map_err(error)?)?;
            unlink_checked(&directory, &name, &file, &raw)?;
        }
    } else {
        current.update(operation, id, bytes, expected)?;
    }
    if operation != "load_state" || existing.is_none() { publish_information(&directory, &current.bytes()?)?; }
    if operation == "load_state" { current.response() } else { Ok(Vec::new()) }
}

#[tauri::command]
pub async fn open_project(
    app: AppHandle,
    window: tauri::Window,
    roots: State<'_, ProjectRoots>,
) -> Result<Option<String>, String> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.dialog().file().set_parent(&window).pick_folder(move |folder| {
        let _ = sender.send(folder);
    });
    let Some(folder) = receiver.await.map_err(error)? else { return Ok(None); };
    let path = folder.into_path().map_err(error)?.canonicalize().map_err(error)?;
    let key = path.to_str().ok_or("Non-UTF-8 project root")?.to_owned();
    // The canonical string is an IPC lookup key only; never reopen it later.
    let directory = open_project_root(&path)?;
    roots.0.lock().map_err(error)?.entry(path).or_insert(directory);
    Ok(Some(key))
}

pub(super) fn external_file(roots: &ProjectRoots, root: &str, path: &str) -> Result<PathBuf, String> {
    use std::os::unix::fs::MetadataExt as _;
    let project = Path::new(root);
    let roots = roots.0.lock().map_err(error)?;
    let root = roots.get(project).ok_or("Project was not selected through a native dialog")?;
    let (directory, name) = parent(root, path)?;
    let held = open_regular_file(&directory, &name)?.metadata().map_err(error)?;
    let target = project.join(path);
    let named = std::fs::symlink_metadata(&target).map_err(error)?;
    // Document handlers take a pathname. Confirm it names the regular file
    // reached through the directory capability when preparing the handoff.
    if !named.is_file() || (held.dev(), held.ino()) != (named.dev(), named.ino())
        || target.canonicalize().map_err(error)? != target {
        return Err("Cannot open a linked project file".into());
    }
    Ok(target)
}

#[tauri::command]
pub fn project_operation(
    app: AppHandle,
    roots: State<'_, ProjectRoots>,
    root: String,
    operation: String,
    path: Option<String>,
    target: Option<String>,
    bytes: Option<Vec<u8>>,
    expected: Option<Vec<u8>>,
) -> Result<Reply, String> {
    let data = super::project_storage::data_root(&app)?;
    operate_checked(&roots, &data, root, operation, path, target, bytes, expected)
}

fn operate_checked(
    roots: &ProjectRoots,
    data: &Path,
    root: String,
    operation: String,
    path: Option<String>,
    target: Option<String>,
    bytes: Option<Vec<u8>>,
    expected: Option<Vec<u8>>,
) -> Result<Reply, String> {
    let roots = roots.0.lock().map_err(error)?;
    let project = Path::new(&root);
    let root = roots.get(project).ok_or("Project was not selected through a native dialog")?;
    let _guard = ProjectLock::acquire(root)?;
    let mut reply = Reply::default();
    if matches!(operation.as_str(), "load_state" | "checkpoint" | "ack_checkpoint" | "skip_checkpoint") {
        reply.bytes = checkpoint_operation(root, project, data, &operation, target.as_deref(), bytes, expected)?;
        return Ok(reply);
    }
    if operation == "list" {
        list(root, "", &mut reply.entries)?;
        return Ok(reply);
    }
    let path = path.ok_or("Missing path")?;
    let (directory, name) = parent(root, &path)?;
    match operation.as_str() {
        "read" => reply.bytes = read_file(&directory, &name)?.1,
        "write" => {
            let recovery = open_project_root(&super::project_storage::directory(data, project)?)?;
            write(root, &recovery, &directory, &name, &path,
                &bytes.ok_or("Missing bytes")?, expected.as_deref().ok_or("Save requires expected bytes")?)?;
        }
        "create" => {
            create_file(&directory, &name, &bytes.ok_or("Missing bytes")?)?;
            fs::fsync(&directory).map_err(error)?;
        }
        "mkdir" => {
            directory.create_dir(&name).map_err(error)?;
            fs::fsync(&directory).map_err(error)?;
        }
        "remove" => {
            let recovery = open_project_root(&super::project_storage::directory(data, project)?)?;
            remove(&recovery, &directory, &name, &path, bytes.as_deref(), expected.as_deref())?;
        }
        "move" => {
            let target = target.ok_or("Missing target")?;
            let (destination, target_name) = parent(root, &target)?;
            return move_entry(
                &directory, &name, &destination, &target_name, &path, &target,
                bytes.as_deref(), expected.as_deref(),
            );
        }
        _ => return Err("Unknown project operation".into()),
    }
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (ProjectRoots, PathBuf) {
        let path = std::env::temp_dir().join(format!("lineae-unix-原生 {}", nonce()));
        std::fs::create_dir(&path).unwrap();
        let path = path.canonicalize().unwrap();
        let roots = ProjectRoots::default();
        roots.0.lock().unwrap().insert(
            path.clone(), open_project_root(&path).unwrap(),
        );
        (roots, path)
    }

    fn call(
        roots: &ProjectRoots, root: &Path, operation: &str, path: Option<&str>,
        target: Option<&str>, bytes: Option<&[u8]>, expected: Option<&[u8]>,
    ) -> Result<Reply, String> {
        operate_checked(
            roots, &root.with_extension("private-recovery"), root.to_str().unwrap().into(), operation.into(),
            path.map(str::to_owned), target.map(str::to_owned),
            bytes.map(<[u8]>::to_vec), expected.map(<[u8]>::to_vec),
        )
    }

    #[test]
    fn native_open_checks_project_scope_and_regular_files() {
        let (roots, root) = fixture();
        let nested = root.join("drafts");
        std::fs::create_dir(&nested).unwrap();
        let doc = nested.join("报告.DOCX");
        std::fs::write(&doc, b"word fixture").unwrap();
        let link = nested.join("linked.docx");
        std::os::unix::fs::symlink(&doc, &link).unwrap();
        let selected = root.to_str().unwrap();
        assert_eq!(external_file(&roots, selected, "drafts/报告.DOCX").unwrap(), doc);
        for path in ["drafts", "../escape.docx", ".lineae/file.pdf", "drafts/linked.docx"] {
            assert!(external_file(&roots, selected, path).is_err(), "{path}");
        }
        assert!(external_file(&ProjectRoots::default(), selected, "drafts/报告.DOCX").is_err());
        std::fs::remove_file(link).unwrap();
        std::fs::remove_file(doc).unwrap();
        std::fs::remove_dir(nested).unwrap();
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn rejects_unscoped_roots_paths_and_metadata() {
        let (roots, root) = fixture();
        for path in ["", "../x", "/tmp/x", "a//b", "a/./b", "a\\b", "a:b", ".LINEAE-state.json",
            ".lineae/x", "x/.lineae-save-a", "CON.tex", "a.", "a ", "bad?.tex", "a\0b"] {
            assert!(call(&roots, &root, "read", Some(path), None, None, None).is_err(), "{path}");
        }
        assert!(call(&ProjectRoots::default(), &root, "list", None, None, None, None).is_err());
        assert!(validate("章节 空格/正文.tex").is_ok());
    }

    #[test]
    fn binary_roundtrip_stale_writes_and_create_new() {
        let (roots, root) = fixture();
        let original = b"\xef\xbb\xbfTeX\r\n\0\xff";
        call(&roots, &root, "create", Some("main.tex"), None, Some(original), None).unwrap();
        assert!(call(&roots, &root, "create", Some("main.tex"), None, Some(b"clobber"), None).is_err());
        assert!(call(&roots, &root, "write", Some("main.tex"), None, Some(b"new"), Some(b"stale")).is_err());
        assert_eq!(std::fs::read(root.join("main.tex")).unwrap(), original);
        call(&roots, &root, "write", Some("main.tex"), None, Some(b"new"), Some(original)).unwrap();
        assert_eq!(call(&roots, &root, "read", Some("main.tex"), None, None, None).unwrap().bytes, b"new");
        let listing = call(&roots, &root, "list", None, None, None, None).unwrap();
        assert_eq!(listing.entries.len(), 1);
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 1);
        let storage = super::super::project_storage::directory(&root.with_extension("private-recovery"), &root).unwrap();
        assert!(std::fs::read_dir(&storage).unwrap().all(|entry| entry.unwrap().file_name() == "project-path"));
    }

    #[test]
    fn nested_project_write_respects_the_standalone_parent_lock() {
        let (roots, root) = fixture();
        let chapter = root.join("chapter");
        std::fs::create_dir(&chapter).unwrap();
        let target = chapter.join("draft.tex");
        std::fs::write(&target, b"original").unwrap();
        let directory = open_project_root(&chapter).unwrap();
        let parent_lock = ProjectLock::acquire(&directory).unwrap();
        let refused = call(&roots, &root, "write", Some("chapter/draft.tex"), None, Some(b"project"), Some(b"original"));
        assert!(refused.unwrap_err().contains("Project is busy"));
        assert_eq!(std::fs::read(&target).unwrap(), b"original");
        drop(parent_lock);
        call(&roots, &root, "write", Some("chapter/draft.tex"), None, Some(b"project"), Some(b"original")).unwrap();
        assert_eq!(write_standalone(&target, b"standalone", Some(b"original"), false, &root.with_extension("private-recovery")).unwrap_err(), "File changed on disk");
        assert_eq!(std::fs::read(&target).unwrap(), b"project");
    }

    #[test]
    fn outside_and_metadata_symlinks_are_never_followed() {
        use std::os::unix::fs::symlink;
        let (roots, root) = fixture();
        let (_, outside) = fixture();
        std::fs::write(outside.join("secret.tex"), b"outside").unwrap();
        symlink(&outside, root.join("linked")).unwrap();
        symlink(outside.join("secret.tex"), root.join("secret.tex")).unwrap();
        std::fs::write(root.join(".lineae-state-private.json"), b"private").unwrap();
        symlink(".lineae-state-private.json", root.join("alias.tex")).unwrap();
        for path in ["linked/secret.tex", "secret.tex", "alias.tex"] {
            for op in ["read", "write", "remove", "move"] {
                assert!(call(&roots, &root, op, Some(path), Some("moved.tex"), Some(b"x"), Some(b"outside")).is_err());
            }
        }
        assert!(call(&roots, &root, "create", Some("linked/new.tex"), None, Some(b"x"), None).is_err());
        assert!(call(&roots, &root, "list", None, None, None, None).unwrap().entries.is_empty());
        assert_eq!(std::fs::read(outside.join("secret.tex")).unwrap(), b"outside");
        assert!(!outside.join("new.tex").exists());
    }

    #[test]
    fn remove_and_move_require_exact_baselines_and_never_overwrite() {
        let (roots, root) = fixture();
        std::fs::create_dir(root.join("source")).unwrap();
        std::fs::write(root.join("source/a.tex"), b"old").unwrap();
        std::fs::write(root.join("occupied.tex"), b"unrelated").unwrap();
        call(&roots, &root, "write", Some("source/a.tex"), None, Some(b"saved"), Some(b"old")).unwrap();
        assert_eq!(std::fs::read_dir(root.join("source")).unwrap().count(), 1);
        assert!(call(&roots, &root, "move", Some("source/a.tex"), Some("occupied.tex"), None, Some(b"saved")).is_err());
        assert!(call(&roots, &root, "remove", Some("source/a.tex"), None, None, Some(b"stale")).is_err());
        let dir = open_project_root(&root).unwrap();
        let manifest = serde_json::to_vec(&snapshot(&dir, "source", "source").unwrap()).unwrap();
        std::fs::write(root.join("source/late.tex"), b"unrelated").unwrap();
        assert!(call(&roots, &root, "remove", Some("source"), None, Some(&manifest), None).is_err());
        assert!(call(&roots, &root, "move", Some("source"), Some("destination"), Some(&manifest), None).is_err());
        assert!(root.join("source/late.tex").exists());
        let manifest = serde_json::to_vec(&snapshot(&dir, "source", "source").unwrap()).unwrap();
        let reply = call(&roots, &root, "move", Some("source"), Some("destination"), Some(&manifest), None).unwrap();
        assert!(reply.reconciliation_required);
        assert_eq!(std::fs::read(root.join("occupied.tex")).unwrap(), b"unrelated");
        let manifest = serde_json::to_vec(&snapshot(&dir, "destination", "destination").unwrap()).unwrap();
        call(&roots, &root, "remove", Some("destination"), None, Some(&manifest), None).unwrap();
        assert!(!root.join("destination").exists());
        let storage = super::super::project_storage::directory(&root.with_extension("private-recovery"), &root).unwrap();
        let archived = std::fs::read_dir(&storage).unwrap().map(Result::unwrap)
            .find(|e| e.file_name().to_string_lossy().starts_with(".lineae-trash-")).unwrap();
        assert_eq!(std::fs::read(archived.path().join("late.tex")).unwrap(), b"unrelated");
    }

    #[test]
    fn one_owner_file_remains_until_the_last_editor_closes() {
        let (roots, root) = fixture();
        let name = super::super::project_owners::NAME;
        let owner_path = root.join(".lineae").join(name);
        let one = open_owner(&roots, &root).unwrap().unwrap();
        let two = open_owner(&roots, &root).unwrap().unwrap();
        assert!(owner_path.is_file());
        assert_eq!(std::fs::read(&owner_path).unwrap(), super::super::project_owners::CONTENT);
        drop(one);
        assert!(owner_path.is_file());
        drop(two);
        assert!(!owner_path.exists());
        std::fs::write(&owner_path, b"not a Lineae owner").unwrap();
        assert!(open_owner(&roots, &root).unwrap().is_none());
        assert_eq!(std::fs::read(&owner_path).unwrap(), b"not a Lineae owner");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copying_a_displaced_tree_cleans_the_staging_directory() {
        let (_, root) = fixture();
        let (_, recovery) = fixture();
        let staging = open_project_root(&root).unwrap();
        let private = open_project_root(&recovery).unwrap();
        std::fs::create_dir_all(root.join("staged/chapter")).unwrap();
        std::fs::write(root.join("staged/chapter/part.tex"), b"referenced text").unwrap();
        let before = snapshot(&staging, "staged", "project").unwrap();
        archive_removal(&staging, &private, "staged", "project", &before).unwrap();
        assert!(!root.join("staged").exists());
        assert_eq!(std::fs::read(recovery.join("staged/chapter/part.tex")).unwrap(), b"referenced text");
        std::fs::remove_dir_all(root).unwrap();
        std::fs::remove_dir_all(recovery).unwrap();
    }

    #[test]
    fn legacy_save_journal_and_displaced_bytes_move_to_app_storage() {
        let (roots, root) = fixture();
        let backup = ".lineae-save-123-456-0";
        let journal = ".lineae-journal-123-456-0.json";
        std::fs::write(root.join("main.tex"), b"published").unwrap();
        std::fs::write(root.join(backup), b"original").unwrap();
        let raw=serde_json::to_vec(&json!({"operation":"write","path":"main.tex","backup":backup})).unwrap();
        std::fs::write(root.join(journal), &raw).unwrap();
        call(&roots, &root, "load_state", None, None, None, None).unwrap();
        let data=root.with_extension("private-recovery");
        let storage=super::super::project_storage::directory(&data, &root).unwrap();
        assert_eq!(std::fs::read(storage.join(backup)).unwrap(), b"original");
        assert_eq!(std::fs::read(storage.join(journal)).unwrap(), raw);
        assert_eq!(std::fs::read(root.join("main.tex")).unwrap(), b"published");
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 2);
        assert!(root.join(".lineae/project.json").is_file());
        std::fs::remove_dir_all(data).unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn journal_restart_preserves_versions_rejects_stale_ack_and_never_resurrects() {
        let (roots, root) = fixture();
        let dirty = br#"{"files":{"main.tex":"id"},"main":"main.tex","drafts":[{"path":"main.tex","saved":"base","draft":"draft\r\n"}]}"#;
        let clean = br#"{"files":{},"drafts":[]}"#;
        for id in ["one", "two"] {
            call(&roots, &root, "checkpoint", None, Some(id), Some(dirty), None).unwrap();
        }
        // An interrupted publication leaves the last committed state available.
        let storage = root.join(".lineae");
        let names = std::fs::read_dir(&storage).unwrap().map(|e| e.unwrap().file_name()).collect::<Vec<_>>();
        assert_eq!(names, vec![std::ffi::OsString::from("project.json")]);
        // A partially staged edit cannot replace the committed current file.
        let interrupted = "state-stage-123-456-0";
        std::fs::write(storage.join(interrupted), b"{partial").unwrap();
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 1);
        let load = || {
            serde_json::from_slice::<Value>(&call(&roots, &root, "load_state", None, None, None, None).unwrap().bytes).unwrap()
        };
        assert_eq!(load()["recoveryVersions"].as_array().unwrap().len(), 2);
        assert!(!storage.join(interrupted).exists());
        let recovery = super::super::project_storage::directory(&root.with_extension("private-recovery"), &root).unwrap();
        assert_eq!(std::fs::read(recovery.join(interrupted)).unwrap(), b"{partial");
        call(&roots, &root, "checkpoint", None, Some("one"), Some(clean), None).unwrap();
        assert!(call(&roots, &root, "ack_checkpoint", None, Some("one"), None, Some(dirty)).is_err());
        call(&roots, &root, "ack_checkpoint", None, Some("two"), None, Some(dirty)).unwrap();
        assert!(load()["recoveryVersions"].as_array().unwrap().is_empty());
        drop(roots);
        let reopened = ProjectRoots::default();
        reopened.0.lock().unwrap().insert(root.clone(), open_project_root(&root).unwrap());
        let state: Value = serde_json::from_slice(&call(&reopened, &root, "load_state", None, None, None, None).unwrap().bytes).unwrap();
        assert!(state["recoveryVersions"].as_array().unwrap().is_empty());
    }

    #[test]
    fn legacy_recovery_is_imported_without_following_linked_checkpoints() {
        let (roots, root) = fixture();
        let raw = br#"{"files":{},"drafts":[{"path":"main.tex","saved":"a","draft":"b"}]}"#;
        std::fs::write(root.join(".lineae-state.json"), raw).unwrap();
        let loaded: Value = serde_json::from_slice(
            &call(&roots, &root, "load_state", None, None, None, None).unwrap().bytes,
        ).unwrap();
        assert_eq!(loaded["recoveryVersions"][0]["id"], "legacy");
        call(&roots, &root, "ack_checkpoint", None, Some("legacy"), None, Some(raw)).unwrap();
        // Original journal bytes are archived by retention, not destroyed.
        let storage = super::super::project_storage::directory(&root.with_extension("private-recovery"), &root).unwrap();
        assert_eq!(std::fs::read(storage.join(".lineae-state.json")).unwrap(), raw);
        assert!(!root.join(".lineae-state.json").exists());
        let loaded: Value = serde_json::from_slice(
            &call(&roots, &root, "load_state", None, None, None, None).unwrap().bytes,
        ).unwrap();
        assert!(loaded["recoveryVersions"].as_array().unwrap().is_empty());
        let (first_open, linked_root) = fixture();
        let (_, outside) = fixture();
        std::fs::write(outside.join("private.json"), raw).unwrap();
        std::os::unix::fs::symlink(
            outside.join("private.json"), linked_root.join(".lineae-state-linked.json"),
        ).unwrap();
        assert!(call(&first_open, &linked_root, "load_state", None, None, None, None).is_err());
        assert_eq!(std::fs::read(outside.join("private.json")).unwrap(), raw);
    }
}
