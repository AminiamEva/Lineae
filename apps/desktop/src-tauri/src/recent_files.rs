use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::{AppHandle, Manager};

const LIMIT: usize = 12;

pub(super) fn storage(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir()
        .map(|dir| dir.join("recent-tex.json"))
        .map_err(|error| error.to_string())
}

fn load(store: &Path) -> Result<Vec<PathBuf>, String> {
    match fs::read(store) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|error| error.to_string()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error.to_string()),
    }
}

pub(super) fn contains(store: &Path, path: &Path) -> Result<bool, String> {
    Ok(load(store)?.iter().any(|item| item == path))
}

pub(super) fn remember(store: &Path, path: &Path) -> Result<(), String> {
    if !super::is_tex_document(path) { return Ok(()); }
    let parent = store.parent().ok_or("Missing recent-files directory")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    #[cfg(target_os = "windows")]
    let _lock = super::project::ProcessSaveLock::acquire(store)?;
    #[cfg(unix)]
    let _lock = {
        let directory = fs::File::open(parent).map_err(|error| error.to_string())?;
        rustix::fs::flock(&directory, rustix::fs::FlockOperation::LockExclusive)
            .map_err(|error| error.to_string())?;
        directory
    };
    let mut paths = load(store)?;
    if paths.first().is_some_and(|first| first == path) { return Ok(()); }
    paths.retain(|previous| previous != path);
    paths.insert(0, path.to_owned());
    paths.truncate(LIMIT);

    static NEXT: AtomicU64 = AtomicU64::new(0);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| error.to_string())?.as_nanos();
    let staged = parent.join(format!(
        ".recent-tex-{}-{}-{}", std::process::id(), now, NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let bytes = serde_json::to_vec(&paths).map_err(|error| error.to_string())?;
    let mut file = options.open(&staged).map_err(|error| error.to_string())?;
    let written = file.write_all(&bytes).and_then(|()| file.sync_all());
    drop(file);
    let published = written.and_then(|()| fs::rename(&staged, store));
    if published.is_err() { let _ = fs::remove_file(&staged); }
    published.map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recently_selected_tex_paths_persist_without_granting_other_paths() {
        let dir = std::env::temp_dir().join(format!(
            "lineae-recent-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        ));
        let store = dir.join("recent-tex.json");
        let newest = dir.join("newest.tex");
        assert!(!contains(&store, &newest).unwrap());
        for i in 0..LIMIT {
            remember(&store, &dir.join(format!("paper-{i}.tex"))).unwrap();
        }
        remember(&store, &newest).unwrap();
        remember(&store, &newest).unwrap();
        remember(&store, &dir.join("private.txt")).unwrap();
        assert!(contains(&store, &newest).unwrap());
        assert!(!contains(&store, &dir.join("other/newest.tex")).unwrap());
        assert!(!contains(&store, &dir.join("private.txt")).unwrap());
        assert!(!contains(&store, &dir.join("paper-0.tex")).unwrap());
        assert_eq!(load(&store).unwrap().len(), LIMIT);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_file(store).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
