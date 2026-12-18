use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize, Serialize)]
pub(super) struct ProjectState {
    metadata: Value,
    drafts: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    skipped: BTreeSet<String>,
}

impl Default for ProjectState {
    fn default() -> Self {
        Self { metadata: json!({"files":{},"main":null}), drafts: BTreeMap::new(), skipped: BTreeSet::new() }
    }
}

impl ProjectState {
    pub(super) fn decode(bytes: &[u8]) -> Result<Self, String> {
        let state: Self = serde_json::from_slice(bytes).map_err(|err| err.to_string())?;
        if !state.metadata["files"].is_object() {
            return Err("Invalid current project information; retained".into());
        }
        for (id, draft) in &state.drafts {
            session(Some(id))?;
            let current = payload(draft.as_bytes())?;
            if current["drafts"].as_array().is_some_and(Vec::is_empty) {
                return Err("Invalid empty recovery version; retained".into());
            }
        }
        if !state.skipped.iter().all(|id| state.drafts.contains_key(id)) {
            return Err("Invalid skipped recovery version; retained".into());
        }
        Ok(state)
    }

    pub(super) fn import(mut legacy: Value) -> Result<Self, String> {
        let mut state = Self::default();
        let map = legacy.as_object_mut().ok_or("Invalid previous project information")?;
        if let Some(versions) = map.remove("recoveryVersions") {
            for version in versions.as_array().ok_or("Invalid previous recovery list")? {
                let id = session(version["id"].as_str())?;
                let bytes: Vec<u8> = serde_json::from_value(version["expected"].clone()).map_err(|e| e.to_string())?;
                let draft = payload(&bytes)?;
                if draft["drafts"].as_array().is_some_and(|drafts| !drafts.is_empty()) {
                    state.drafts.insert(id.to_owned(), String::from_utf8(bytes).map_err(|e| e.to_string())?);
                }
            }
        }
        map.remove("drafts");
        if !legacy["files"].is_object() { return Err("Invalid previous project information".into()); }
        state.metadata = legacy;
        Ok(state)
    }

    pub(super) fn bytes(&self) -> Result<Vec<u8>, String> {
        serde_json::to_vec(self).map_err(|err| err.to_string())
    }

    pub(super) fn response(&self) -> Result<Vec<u8>, String> {
        let mut state = self.metadata.clone();
        state["drafts"] = json!([]);
        let versions = self.drafts.iter().map(|(id, raw)| {
            let decoded = payload(raw.as_bytes())?;
            Ok(json!({"id":id,"drafts":decoded["drafts"],"expected":raw.as_bytes(),"skipped":self.skipped.contains(id)}))
        }).collect::<Result<Vec<_>, String>>()?;
        state["recoveryVersions"] = json!(versions);
        serde_json::to_vec(&state).map_err(|err| err.to_string())
    }

    pub(super) fn update(
        &mut self, operation: &str, id: Option<&str>, bytes: Option<Vec<u8>>, expected: Option<Vec<u8>>,
    ) -> Result<(), String> {
        let id = session(id)?;
        match operation {
            "checkpoint" => {
                let raw = bytes.ok_or("Missing checkpoint bytes")?;
                let mut state = payload(&raw)?;
                let old_revision = self.metadata["engineRevision"].as_u64().unwrap_or(0);
                let revision = state["engineRevision"].as_u64().unwrap_or(0);
                if revision > old_revision && !matches!(state["engineChoice"].as_str(), Some("auto" | "xelatex" | "lualatex")) {
                    return Err("Invalid engine choice".into());
                }
                if revision <= old_revision && self.metadata["engineChoice"].is_string() {
                    state["engineChoice"] = self.metadata["engineChoice"].clone();
                    state["engineRevision"] = self.metadata["engineRevision"].clone();
                }
                let metadata = state.as_object_mut().ok_or("Invalid checkpoint payload")?;
                let drafts = metadata.remove("drafts").ok_or("Missing drafts")?;
                metadata.remove("recoveryVersions");
                if let Some(previous) = self.drafts.get(id).filter(|_| self.skipped.contains(id)) {
                    if payload(previous.as_bytes())?["drafts"] != drafts { self.skipped.remove(id); }
                }
                if drafts.as_array().is_some_and(Vec::is_empty) {
                    self.drafts.remove(id);
                } else {
                    self.drafts.insert(id.to_owned(), String::from_utf8(raw).map_err(|err| err.to_string())?);
                }
                self.metadata = state;
            }
            "ack_checkpoint" | "skip_checkpoint" => {
                if self.drafts.get(id).map(|raw| raw.as_bytes()) != expected.as_deref() || expected.is_none() {
                    return Err("Checkpoint changed; the newer version was retained".into());
                }
                if operation == "skip_checkpoint" {
                    self.skipped.insert(id.to_owned());
                } else {
                    self.drafts.remove(id);
                    self.skipped.remove(id);
                }
            }
            _ => return Err("Unknown checkpoint operation".into()),
        }
        Ok(())
    }
}

fn session(id: Option<&str>) -> Result<&str, String> {
    let id = id.ok_or("Missing checkpoint session")?;
    if id.is_empty() || id.len() > 80 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err("Invalid checkpoint session".into());
    }
    Ok(id)
}

fn payload(bytes: &[u8]) -> Result<Value, String> {
    let state: Value = serde_json::from_slice(bytes).map_err(|err| err.to_string())?;
    if !state["files"].is_object() || !state["drafts"].is_array() {
        return Err("Invalid checkpoint payload; retained".into());
    }
    Ok(state)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn checkpoint(name: &str, revision: u64, choice: &str, dirty: bool) -> Vec<u8> {
        serde_json::to_vec(&json!({"files":{}, "main":"main.tex", "engineChoice":choice,
            "engineRevision":revision, "drafts": if dirty {json!([{"path":"main.tex","draft":name}])} else {json!([])}})).unwrap()
    }

    #[test]
    fn skipping_is_durable_only_while_the_draft_is_current() {
        let mut state = ProjectState::default();
        let original = checkpoint("draft", 1, "xelatex", true);
        state.update("checkpoint", Some("one"), Some(original.clone()), None).unwrap();
        state.update("skip_checkpoint", Some("one"), None, Some(original.clone())).unwrap();

        let mut state = ProjectState::decode(&state.bytes().unwrap()).unwrap();
        let unchanged_draft = checkpoint("draft", 2, "lualatex", true);
        state.update("checkpoint", Some("one"), Some(unchanged_draft), None).unwrap();
        let decoded: Value = serde_json::from_slice(&state.response().unwrap()).unwrap();
        assert_eq!(decoded["recoveryVersions"][0]["skipped"], true);

        let changed = checkpoint("new draft", 2, "lualatex", true);
        state.update("checkpoint", Some("one"), Some(changed.clone()), None).unwrap();
        assert!(state.update("skip_checkpoint", Some("one"), None, Some(original)).is_err());
        assert!(state.skipped.is_empty());
        state.update("skip_checkpoint", Some("one"), None, Some(changed.clone())).unwrap();
        state.update("ack_checkpoint", Some("one"), None, Some(changed)).unwrap();
        assert!(state.skipped.is_empty());
        assert!(state.drafts.is_empty());
    }

    #[test]
    fn keeps_current_drafts_only_and_acknowledges_the_matching_version() {
        let mut state=ProjectState::default();
        let old=checkpoint("earlier",1,"xelatex",true);
        let latest=checkpoint("current",2,"lualatex",true);
        state.update("checkpoint",Some("a"),Some(old.clone()),None).unwrap();
        state.update("checkpoint",Some("a"),Some(latest.clone()),None).unwrap();
        state.update("checkpoint",Some("b"),Some(checkpoint("other",1,"xelatex",true)),None).unwrap();
        let mut reopened=ProjectState::decode(&state.bytes().unwrap()).unwrap();
        let response: Value=serde_json::from_slice(&reopened.response().unwrap()).unwrap();
        assert_eq!(response["engineChoice"],"lualatex");
        assert_eq!(response["recoveryVersions"].as_array().unwrap().len(),2);
        assert_eq!(response["recoveryVersions"][0]["drafts"][0]["draft"],"current");
        assert!(!String::from_utf8(state.bytes().unwrap()).unwrap().contains("earlier"));
        assert!(reopened.update("ack_checkpoint",Some("a"),None,Some(old)).is_err());
        reopened.update("ack_checkpoint",Some("a"),None,Some(latest)).unwrap();
        reopened.update("checkpoint",Some("b"),Some(checkpoint("",1,"xelatex",false)),None).unwrap();
        assert!(reopened.drafts.is_empty());
    }
}
