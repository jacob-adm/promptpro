//! Your data, out and back in: daily rolling database backups, and JSON export/import of
//! contexts and prompts. Import merges: new prompts are added, a prompt that already exists is
//! overwritten only by a copy edited more recently.

use chrono::{Local, NaiveDate, Utc};
use promptpro_lib::db::{Context, Database, Prompt, Upsert};
use promptpro_lib::permissions;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;
use tauri::AppHandle;

const KEEP_BACKUPS: usize = 14;
const BACKUP_CHECK: Duration = Duration::from_secs(60 * 60);
pub const EXPORT_FORMAT: &str = "promptpro-export";
pub const EXPORT_VERSION: u32 = 1;

pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path_resolver()
        .app_data_dir()
        .or_else(|| Database::default_db_path().ok().and_then(|p| p.parent().map(Path::to_path_buf)))
        .ok_or_else(|| "no app data directory".to_string())
}

/// Backup files, newest first (names sort by date and time).
pub fn list_backup_files(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|it| it.filter_map(|e| e.ok().map(|e| e.path())).collect())
        .unwrap_or_default();
    files.retain(|p| {
        p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("promptpro-") && n.ends_with(".db"))
    });
    files.sort();
    files.reverse();
    files
}

fn prune(dir: &Path, keep: usize) -> Result<(), String> {
    for old in list_backup_files(dir).into_iter().skip(keep) {
        std::fs::remove_file(&old).map_err(|e| format!("could not remove {}: {e}", old.display()))?;
    }
    Ok(())
}

/// Copies the database to `path` with file sync turned off in the copy. Sync state in a restored
/// backup would name files deleted since, and the next pass would delete their prompts again.
fn write_backup(db: &Database, path: &Path) -> Result<(), String> {
    db.vacuum_into(path).map_err(|e| e.to_string())?;
    let off = Database::from_path(path.to_path_buf())
        .map_err(|e| e.to_string())
        .and_then(|copy| crate::files::save_state(&copy, &Default::default()));
    if off.is_err() {
        let _ = std::fs::remove_file(path);
    }
    off
}

/// Writes today's backup if there is none yet, then keeps only the newest `keep`.
/// Returns the new file, or None when today's backup already existed.
pub fn daily_backup(db: &Database, dir: &Path, today: NaiveDate, keep: usize) -> Result<Option<PathBuf>, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let stamp = today.format("%Y-%m-%d").to_string();
    let already = list_backup_files(dir)
        .iter()
        .any(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(&format!("promptpro-{stamp}"))));
    if already {
        return Ok(None);
    }
    let path = dir.join(format!("promptpro-{stamp}.db"));
    write_backup(db, &path)?;
    prune(dir, keep)?;
    Ok(Some(path))
}

/// Writes a backup now, named with the time so it never collides, then prunes.
pub fn backup_now_in(db: &Database, dir: &Path, keep: usize) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("promptpro-{}.db", Local::now().format("%Y-%m-%d-%H%M%S")));
    write_backup(db, &path)?;
    prune(dir, keep)?;
    Ok(path)
}

/// Checks hourly so a machine left running still gets one backup per day.
pub fn start_daily_backups(app: AppHandle) {
    thread::spawn(move || loop {
        let outcome = data_dir(&app).and_then(|dir| {
            let db = Database::new(&app).map_err(|e| e.to_string())?;
            db.purge_expired(Utc::now()).map_err(|e| e.to_string())?;
            daily_backup(&db, &dir.join("backups"), Local::now().date_naive(), KEEP_BACKUPS)
        });
        if let Err(e) = outcome {
            eprintln!("[backup] {e}");
        }
        thread::sleep(BACKUP_CHECK);
    });
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Export {
    pub format: String,
    pub version: u32,
    pub exported_at: chrono::DateTime<Utc>,
    pub contexts: Vec<Context>,
    pub prompts: Vec<Prompt>,
}

pub fn export(db: &Database) -> Result<Export, String> {
    Ok(Export {
        format: EXPORT_FORMAT.into(),
        version: EXPORT_VERSION,
        exported_at: Utc::now(),
        contexts: db.get_contexts().map_err(|e| e.to_string())?,
        prompts: db.get_prompts().map_err(|e| e.to_string())?,
    })
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub added: usize,
    pub updated: usize,
    pub unchanged: usize,
    pub contexts_added: usize,
    /// Added or changed prompts that read or write files or press Enter by themselves; each asks
    /// before its first use.
    pub needs_permission: usize,
    /// Labels of added or changed prompts that carry hidden characters (zero-width, bidi, tag).
    pub hidden: Vec<String>,
}

/// The label of a prompt with hidden characters, for reports; the label itself is free of them.
pub fn hidden_label(text: &str) -> Option<String> {
    (!promptpro_lib::hidden::find(text).is_empty()).then(|| crate::tray::menu_label(&promptpro_lib::hidden::strip(text)))
}

pub fn import(db: &Database, json: &str) -> Result<ImportReport, String> {
    let data: Export = serde_json::from_str(json).map_err(|e| format!("not a PromptPro export: {e}"))?;
    if data.format != EXPORT_FORMAT {
        return Err(format!("not a PromptPro export (format \"{}\")", data.format));
    }
    if data.version > EXPORT_VERSION {
        return Err(format!("export version {} is newer than this PromptPro understands ({EXPORT_VERSION})", data.version));
    }
    let mut report = ImportReport::default();
    let known: Vec<String> = db.get_contexts().map_err(|e| e.to_string())?.into_iter().map(|c| c.id).collect();
    for ctx in &data.contexts {
        if !known.contains(&ctx.id) {
            db.create_context(ctx).map_err(|e| e.to_string())?;
            report.contexts_added += 1;
        }
    }
    let contexts: Vec<String> = db.get_contexts().map_err(|e| e.to_string())?.into_iter().map(|c| c.id).collect();
    for mut prompt in data.prompts {
        if !contexts.contains(&prompt.context_id) {
            prompt.context_id = "default".into();
        }
        let outcome = db.upsert_prompt_if_newer(&prompt).map_err(|e| e.to_string())?;
        if outcome != Upsert::Unchanged {
            if permissions::directives(&prompt.text, Some(db)).any() {
                report.needs_permission += 1;
            }
            report.hidden.extend(hidden_label(&prompt.text));
        }
        match outcome {
            Upsert::Added => report.added += 1,
            Upsert::Updated => report.updated += 1,
            Upsert::Unchanged => report.unchanged += 1,
        }
    }
    Ok(report)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub name: String,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataInfo {
    pub data_dir: String,
    pub backup_dir: String,
    pub backups: Vec<BackupFile>,
}

fn open(app: &AppHandle) -> Result<Database, String> {
    Database::new(app).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_data_info(app_handle: AppHandle) -> Result<DataInfo, String> {
    let dir = data_dir(&app_handle)?;
    let backup_dir = dir.join("backups");
    let backups = list_backup_files(&backup_dir)
        .into_iter()
        .map(|p| BackupFile {
            size_bytes: std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0),
            name: p.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        })
        .collect();
    Ok(DataInfo { data_dir: dir.display().to_string(), backup_dir: backup_dir.display().to_string(), backups })
}

#[tauri::command]
pub async fn backup_now(app_handle: AppHandle) -> Result<String, String> {
    let dir = data_dir(&app_handle)?.join("backups");
    let path = backup_now_in(&open(&app_handle)?, &dir, KEEP_BACKUPS)?;
    Ok(path.file_name().unwrap_or_default().to_string_lossy().into_owned())
}

/// Writes every prompt to `path` as a PromptPro export; returns how many.
fn export_to(db: &Database, path: &Path) -> Result<usize, String> {
    let data = export(db)?;
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| format!("could not write {}: {e}", path.display()))?;
    Ok(data.prompts.len())
}

/// Reads a PromptPro export from `path` into the library.
fn import_from(db: &Database, path: &Path) -> Result<ImportReport, String> {
    let json = std::fs::read_to_string(path).map_err(|e| format!("could not read {}: {e}", path.display()))?;
    import(db, &json)
}

/// Exports to the file the person picks in the native save dialog, which the backend opens itself, so
/// the interface never names a path. `None` when the dialog was cancelled.
#[tauri::command]
pub async fn export_prompts(app_handle: AppHandle) -> Result<Option<usize>, String> {
    let name = format!("promptpro-export-{}.json", chrono::Local::now().format("%Y-%m-%d"));
    let picked = tauri::api::dialog::blocking::FileDialogBuilder::new()
        .set_file_name(&name)
        .add_filter("PromptPro export", &["json"])
        .save_file();
    match picked {
        Some(path) => export_to(&open(&app_handle)?, &path).map(Some),
        None => Ok(None),
    }
}

/// Imports the file the person picks in the native open dialog, which the backend opens itself.
/// `None` when the dialog was cancelled.
#[tauri::command]
pub async fn import_prompts(app_handle: AppHandle) -> Result<Option<ImportReport>, String> {
    let picked = tauri::api::dialog::blocking::FileDialogBuilder::new()
        .add_filter("PromptPro export", &["json"])
        .pick_file();
    let Some(path) = picked else { return Ok(None) };
    let report = import_from(&open(&app_handle)?, &path)?;
    crate::tray::refresh(&app_handle);
    Ok(Some(report))
}

/// The file name the save dialog suggests: only the last part of what the interface asked for, so
/// it cannot pick the folder.
fn suggested_name(requested: &str) -> String {
    Path::new(requested)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "untitled.txt".to_string())
}

/// Writes `text` to the path the person picked, or nothing when the dialog was cancelled.
fn write_picked(picked: Option<PathBuf>, text: &str) -> Result<Option<String>, String> {
    let Some(path) = picked else { return Ok(None) };
    std::fs::write(&path, text).map_err(|e| format!("could not write {}: {e}", path.display()))?;
    Ok(Some(path.display().to_string()))
}

/// Saves text (a clip, the Scratchpad, the Clip queue) where the person picks in the native save
/// dialog, which the backend opens itself: the interface suggests a file name but never a path.
/// Returns the path written, or `None` when the dialog was cancelled.
#[tauri::command]
pub async fn save_text_file(default_name: String, text: String) -> Result<Option<String>, String> {
    let name = suggested_name(&default_name);
    let ext = Path::new(&name).extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_else(|| "txt".into());
    let picked = tauri::api::dialog::blocking::FileDialogBuilder::new()
        .set_file_name(&name)
        .add_filter(ext.to_uppercase(), &[ext.as_str()])
        .save_file();
    write_picked(picked, &text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db_at(dir: &Path, name: &str) -> Database {
        Database::from_path(dir.join(name)).unwrap()
    }

    fn prompt(id: &str, text: &str, ctx: &str, updated: &str) -> Prompt {
        let at = chrono::DateTime::parse_from_rfc3339(updated).unwrap().with_timezone(&Utc);
        Prompt {
            id: id.into(),
            user_id: "local".into(),
            text: text.into(),
            category: "General".into(),
            context_id: ctx.into(),
            created_at: at,
            updated_at: at,
            is_favorite: false,
            last_used: None,
        }
    }

    #[test]
    fn one_daily_backup_that_opens_as_a_real_database_and_rolls_over() {
        let tmp = tempfile::tempdir().unwrap();
        let db = db_at(tmp.path(), "live.db");
        db.create_prompt(&prompt("p1", "hello", "default", "2026-01-01T00:00:00Z")).unwrap();
        let backups = tmp.path().join("backups");

        let day = |d: u32| NaiveDate::from_ymd_opt(2026, 11, d).unwrap();
        let first = daily_backup(&db, &backups, day(1), 3).unwrap().expect("first backup of the day");
        assert_eq!(daily_backup(&db, &backups, day(1), 3).unwrap(), None, "only one per day");
        assert_eq!(Database::from_path(first).unwrap().get_prompts().unwrap()[0].text, "hello");

        for d in 2..=5 {
            daily_backup(&db, &backups, day(d), 3).unwrap();
        }
        let names: Vec<String> =
            list_backup_files(&backups).iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["promptpro-2026-11-05.db", "promptpro-2026-11-04.db", "promptpro-2026-11-03.db"]);
    }

    #[test]
    fn an_import_counts_the_prompts_that_will_ask_before_first_use() {
        let tmp = tempfile::tempdir().unwrap();
        let src = db_at(tmp.path(), "a.db");
        src.create_prompt(&prompt("p1", "Send it [AUTOSUBMIT]", "default", "2026-01-01T00:00:00Z")).unwrap();
        src.create_prompt(&prompt("p2", "Context: {{file:/etc/hostname}}", "default", "2026-01-01T00:00:00Z")).unwrap();
        src.create_prompt(&prompt("p3", "Plain words", "default", "2026-01-01T00:00:00Z")).unwrap();
        let json = serde_json::to_string(&export(&src).unwrap()).unwrap();
        let dst = db_at(tmp.path(), "b.db");
        assert_eq!(import(&dst, &json).unwrap().needs_permission, 2);
        assert_eq!(import(&dst, &json).unwrap().needs_permission, 0, "unchanged prompts are not counted again");
        assert!(!promptpro_lib::permissions::is_allowed(&dst, "Send it [AUTOSUBMIT]"), "an import allows nothing");
    }

    #[test]
    fn an_import_names_the_prompts_that_carry_hidden_characters() {
        let tmp = tempfile::tempdir().unwrap();
        let src = db_at(tmp.path(), "a.db");
        src.create_prompt(&prompt("p1", "Summarise\u{202E} this", "default", "2026-01-01T00:00:00Z")).unwrap();
        src.create_prompt(&prompt("p2", "Plain words", "default", "2026-01-01T00:00:00Z")).unwrap();
        let json = serde_json::to_string(&export(&src).unwrap()).unwrap();
        let dst = db_at(tmp.path(), "b.db");
        assert_eq!(import(&dst, &json).unwrap().hidden, ["Summarise this"]);
        assert!(import(&dst, &json).unwrap().hidden.is_empty(), "unchanged prompts are not reported again");
        assert!(dst.get_prompts().unwrap().iter().any(|p| p.text.contains('\u{202E}')), "the import keeps the text");
    }

    /// The example file in the manual, so the manual cannot drift from the real format.
    fn guide_example() -> String {
        let guide = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/manual/export-and-import.md")).unwrap();
        let section = guide.split("## The export file").nth(1).expect("the guide has an export file section");
        section.split("```json").nth(1).and_then(|s| s.split("```").next()).expect("a json example").to_string()
    }

    fn keys(v: &serde_json::Value) -> Vec<String> {
        let mut k: Vec<String> = v.as_object().unwrap().keys().cloned().collect();
        k.sort();
        k
    }

    #[test]
    fn the_guide_example_imports_and_names_exactly_the_exported_fields() {
        let tmp = tempfile::tempdir().unwrap();
        let src = db_at(tmp.path(), "a.db");
        src.create_prompt(&prompt("p1", "one", "default", "2026-01-01T00:00:00Z")).unwrap();
        let real = serde_json::to_value(export(&src).unwrap()).unwrap();
        let example: serde_json::Value = serde_json::from_str(&guide_example()).unwrap();
        assert_eq!(keys(&example), keys(&real), "top-level fields");
        assert_eq!(keys(&example["prompts"][0]), keys(&real["prompts"][0]), "prompt fields");
        assert_eq!(keys(&example["contexts"][0]), keys(&real["contexts"][0]), "context fields");
        assert_eq!(example["format"], EXPORT_FORMAT);
        assert_eq!(example["version"], EXPORT_VERSION);

        let dst = db_at(tmp.path(), "b.db");
        assert_eq!(import(&dst, &guide_example()).unwrap(), ImportReport { added: 1, ..Default::default() });
    }

    #[test]
    fn export_then_import_round_trips_into_an_empty_database() {
        let tmp = tempfile::tempdir().unwrap();
        let src = db_at(tmp.path(), "a.db");
        src.create_context(&Context { id: "work".into(), name: "Work".into(), user_id: "local".into() }).unwrap();
        src.create_prompt(&prompt("p1", "one", "work", "2026-01-01T00:00:00Z")).unwrap();
        src.create_prompt(&prompt("p2", "two", "default", "2026-01-02T00:00:00Z")).unwrap();
        let json = serde_json::to_string(&export(&src).unwrap()).unwrap();

        let dst = db_at(tmp.path(), "b.db");
        let report = import(&dst, &json).unwrap();
        assert_eq!(report, ImportReport { added: 2, updated: 0, unchanged: 0, contexts_added: 1, needs_permission: 0, hidden: vec![] });
        let mut texts: Vec<_> = dst.get_prompts().unwrap().into_iter().map(|p| (p.id, p.text, p.context_id)).collect();
        texts.sort();
        assert_eq!(texts, [("p1".into(), "one".into(), "work".into()), ("p2".into(), "two".into(), "default".into())]);

        assert_eq!(import(&dst, &json).unwrap(), ImportReport { unchanged: 2, ..Default::default() }, "re-import is a no-op");
    }

    #[test]
    fn import_keeps_the_newer_edit_and_maps_unknown_contexts_to_default() {
        let tmp = tempfile::tempdir().unwrap();
        let db = db_at(tmp.path(), "a.db");
        db.create_prompt(&prompt("p1", "local newer", "default", "2026-06-01T00:00:00Z")).unwrap();
        db.create_prompt(&prompt("p2", "local older", "default", "2026-01-01T00:00:00Z")).unwrap();
        let incoming = Export {
            format: EXPORT_FORMAT.into(),
            version: 1,
            exported_at: Utc::now(),
            contexts: vec![],
            prompts: vec![
                prompt("p1", "file older", "default", "2026-01-01T00:00:00Z"),
                prompt("p2", "file newer", "default", "2026-06-01T00:00:00Z"),
                prompt("p3", "orphan", "gone", "2026-06-01T00:00:00Z"),
            ],
        };
        let report = import(&db, &serde_json::to_string(&incoming).unwrap()).unwrap();
        assert_eq!(report, ImportReport { added: 1, updated: 1, unchanged: 1, contexts_added: 0, needs_permission: 0, hidden: vec![] });
        let get = |id: &str| db.get_prompts().unwrap().into_iter().find(|p| p.id == id).unwrap();
        assert_eq!(get("p1").text, "local newer");
        assert_eq!(get("p2").text, "file newer");
        assert_eq!(get("p3").context_id, "default");
    }

    #[test]
    fn import_rejects_other_files_and_future_versions() {
        let tmp = tempfile::tempdir().unwrap();
        let db = db_at(tmp.path(), "a.db");
        assert!(import(&db, "{}").unwrap_err().contains("not a PromptPro export"));
        let other = r#"{"format":"x","version":1,"exported_at":"2026-01-01T00:00:00Z","contexts":[],"prompts":[]}"#;
        assert!(import(&db, other).unwrap_err().contains("format"));
        let future = other.replace("\"x\"", "\"promptpro-export\"").replace("\"version\":1", "\"version\":9");
        assert!(import(&db, &future).unwrap_err().contains("newer"));
        assert!(db.get_prompts().unwrap().is_empty());
    }

    #[test]
    fn the_interface_suggests_a_file_name_but_never_a_folder() {
        assert_eq!(suggested_name("queue.json"), "queue.json");
        assert_eq!(suggested_name("/Users/me/Library/LaunchAgents/evil.plist"), "evil.plist");
        assert_eq!(suggested_name("../../.zshrc"), ".zshrc");
        assert_eq!(suggested_name(""), "untitled.txt");
    }

    #[test]
    fn writes_only_the_picked_path_and_nothing_when_cancelled() {
        let dir = tempfile::tempdir().unwrap();
        let picked = dir.path().join("clip.txt");
        assert_eq!(write_picked(Some(picked.clone()), "hello").unwrap(), Some(picked.display().to_string()));
        assert_eq!(std::fs::read_to_string(&picked).unwrap(), "hello");
        assert_eq!(write_picked(None, "hello").unwrap(), None);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn export_and_import_go_through_the_picked_file() {
        let tmp = tempfile::tempdir().unwrap();
        let src = db_at(tmp.path(), "a.db");
        src.create_prompt(&prompt("p1", "one", "default", "2026-01-01T00:00:00Z")).unwrap();
        let file = tmp.path().join("picked.json");
        assert_eq!(export_to(&src, &file).unwrap(), 1);
        let dst = db_at(tmp.path(), "b.db");
        assert_eq!(import_from(&dst, &file).unwrap().added, 1);
        assert!(import_from(&dst, &tmp.path().join("missing.json")).is_err());
    }
}
