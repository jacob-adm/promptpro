//! Shows changes made outside the app's window: `promptpro-cli`, an agent over MCP and the browser
//! extension's helper write to the same library, and nothing tells the app when they do.
//!
//! SQLite counts the changes made by other connections, and reading that count does not read the
//! library. The prompts, contexts and libraries are compared only when the count moved, because a
//! captured clip or a changed setting moves it too.

use promptpro_lib::db::{Context, Database, Library, Prompt};
use std::collections::BTreeSet;
use std::path::Path;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const POLL: Duration = Duration::from_secs(1);

/// What the window shows of the library.
#[derive(PartialEq)]
struct Shown {
    prompts: Vec<Prompt>,
    contexts: Vec<Context>,
    libraries: Vec<(Library, BTreeSet<String>)>,
}

impl Shown {
    fn read(db: &Database) -> anyhow::Result<Self> {
        let libraries = db.get_libraries()?.into_iter().map(|l| Ok((l.clone(), db.library_prompt_ids(&l.id)?))).collect::<anyhow::Result<_>>()?;
        Ok(Self { prompts: db.get_prompts()?, contexts: db.get_contexts()?, libraries })
    }
}

pub struct Watch {
    db: Database,
    version: i64,
    shown: Shown,
}

impl Watch {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let db = Database::open_read_only(path)?;
        let version = db.data_version()?;
        let shown = Shown::read(&db)?;
        Ok(Self { db, version, shown })
    }

    /// Whether any prompt, context or library was added, changed or removed since the last call.
    pub fn changed(&mut self) -> anyhow::Result<bool> {
        let version = self.db.data_version()?;
        if version == self.version {
            return Ok(false);
        }
        let shown = Shown::read(&self.db)?;
        self.version = version;
        let changed = shown != self.shown;
        self.shown = shown;
        Ok(changed)
    }
}

pub fn start(app: AppHandle) {
    let Some(path) = app.path_resolver().app_data_dir().map(|d| d.join("promptpro.db")) else { return };
    thread::spawn(move || {
        let mut watch: Option<Watch> = None;
        let mut last_error: Option<String> = None;
        loop {
            let step = match watch.as_mut() {
                Some(w) => w.changed(),
                None => Watch::open(&path).map(|w| {
                    watch = Some(w);
                    // After a failure a change may have been missed.
                    last_error.is_some()
                }),
            };
            match step {
                Ok(changed) => {
                    last_error = None;
                    if changed {
                        let _ = app.emit_all("library://changed", ());
                        // Also releases the hotkey of a prompt that is gone, and refreshes the tray menu.
                        crate::deck::prompts_deleted(&app);
                    }
                }
                Err(e) => {
                    watch = None;
                    let e = e.to_string();
                    if last_error.as_deref() != Some(e.as_str()) {
                        eprintln!("[live] {e}");
                    }
                    last_error = Some(e);
                }
            }
            thread::sleep(POLL);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library() -> (tempfile::TempDir, std::path::PathBuf, Database) {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("promptpro.db");
        let db = Database::from_path(path.clone()).unwrap();
        (tmp, path, db)
    }

    fn prompt(text: &str, category: &str) -> Prompt {
        let now = chrono::Utc::now();
        Prompt {
            id: "p1".into(), user_id: "u".into(), text: text.into(), category: category.into(), context_id: "default".into(),
            created_at: now, updated_at: now, is_favorite: false, last_used: None,
        }
    }

    #[test]
    fn a_prompt_added_moved_or_removed_by_another_connection_is_seen_once() {
        let (_tmp, path, other) = library();
        let mut watch = Watch::open(&path).unwrap();
        assert!(!watch.changed().unwrap());

        other.upsert_prompt_if_newer(&prompt("Pay does nothing", "To fix")).unwrap();
        assert!(watch.changed().unwrap());
        assert!(!watch.changed().unwrap(), "the same change is reported once");

        other.upsert_prompt_if_newer(&prompt("Pay does nothing", "Done")).unwrap();
        assert!(watch.changed().unwrap());

        other.delete_prompt("p1").unwrap();
        assert!(watch.changed().unwrap());
    }

    #[test]
    fn a_context_a_library_or_what_is_in_it_changed_by_another_connection_is_seen() {
        let (_tmp, path, other) = library();
        other.upsert_prompt_if_newer(&prompt("Pay does nothing", "To fix")).unwrap();
        let mut watch = Watch::open(&path).unwrap();
        other.create_context(&Context { id: "c1".into(), name: "Client".into(), user_id: "u".into() }).unwrap();
        assert!(watch.changed().unwrap());
        other.rename_context("c1", "Customer").unwrap();
        assert!(watch.changed().unwrap());
        other.create_library(&Library { id: "l1".into(), name: "Kit".into(), owner_id: "u".into(), description: None }).unwrap();
        assert!(watch.changed().unwrap());
        assert!(other.add_prompt_to_library("l1", "p1").unwrap());
        assert!(watch.changed().unwrap());
        assert!(!other.add_prompt_to_library("l1", "p1").unwrap(), "a prompt is in a library once");
        other.remove_prompt_from_library("l1", "p1").unwrap();
        assert!(watch.changed().unwrap());
        assert!(!watch.changed().unwrap());
    }

    #[test]
    fn a_captured_clip_or_a_setting_is_not_a_changed_prompt() {
        let (_tmp, path, other) = library();
        other.upsert_prompt_if_newer(&prompt("Pay does nothing", "To fix")).unwrap();
        let mut watch = Watch::open(&path).unwrap();
        let before = watch.version;
        other.capture_inbox("copied text", None).unwrap();
        other.set_setting("theme", "light").unwrap();
        assert!(!watch.changed().unwrap());
        assert_ne!(watch.version, before, "the writes were noticed, and compared");
    }

    #[test]
    fn a_library_that_is_not_there_yet_is_an_error_and_is_not_created() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("promptpro.db");
        assert!(Watch::open(&path).is_err());
        assert!(!path.exists());
    }
}
