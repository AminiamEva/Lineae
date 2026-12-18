use std::{collections::HashMap, path::{Path, PathBuf}, sync::Mutex};
use tauri::{State, Window};

use super::project::{self, OwnerFile, ProjectRoots};

pub(super) const NAME: &str = "~$Lineae.lock";
pub(super) const CONTENT: &[u8] = b"Lineae owner\n";

#[derive(Default)]
struct ActiveOwners {
    projects: HashMap<String, (String, OwnerFile)>,
    documents: HashMap<String, (PathBuf, OwnerFile)>,
}

#[derive(Default)]
pub(super) struct ProjectOwners(Mutex<ActiveOwners>);

impl ProjectOwners {
    pub(super) fn set_document(&self, window: &str, path: Option<&Path>) -> Result<(), String> {
        let mut active = self.0.lock().map_err(|error| error.to_string())?;
        if let Some(directory) = path.and_then(Path::parent) {
            if active.documents.get(window).is_some_and(|(open, _)| open == directory) { return Ok(()); }
            let owner = project::open_directory_owner(directory);
            active.documents.remove(window);
            if let Some(owner) = owner? {
                active.documents.insert(window.to_owned(), (directory.to_owned(), owner));
            }
        } else {
            active.documents.remove(window);
        }
        Ok(())
    }

    pub(super) fn close_window(&self, label: &str) {
        if let Ok(mut owners) = self.0.lock() {
            owners.projects.remove(label);
            owners.documents.remove(label);
        }
    }

    pub(super) fn close_all(&self) {
        if let Ok(mut owners) = self.0.lock() {
            owners.projects.clear();
            owners.documents.clear();
        }
    }
}

#[tauri::command]
pub fn project_owner(
    window: Window, roots: State<'_, ProjectRoots>, owners: State<'_, ProjectOwners>,
    root: String, session: String, open: bool,
) -> Result<(), String> {
    if session.len() != 36 || !session.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
        return Err("Invalid project session".into());
    }
    let label = window.label();
    let mut active = owners.0.lock().map_err(|e| e.to_string())?;
    let same = active.projects.get(label).is_some_and(|(current, _)| current == &session);
    if open && !same {
        let owner = project::open_owner(&roots, Path::new(&root))?;
        active.projects.remove(label);
        if let Some(owner) = owner { active.projects.insert(label.to_owned(), (session, owner)); }
    } else if !open && same {
        active.projects.remove(label);
    }
    Ok(())
}
