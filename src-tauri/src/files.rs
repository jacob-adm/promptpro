//! Prompts as files: a folder of Markdown files kept in sync with the database, both ways.
//! Each file carries the prompt's id in a small front-matter block; the body is the prompt.
//!
//! Sync remembers a content hash per prompt from the last pass, so it can tell which side
//! changed: an edit on one side is copied to the other; if both changed, the newer edit wins.
//! A deletion on one side is applied to the other only for prompts synced before, and a pass
//! that would delete more than half the prompts is refused (a wrong or emptied folder).

use chrono::{DateTime, Utc};
use promptpro_lib::db::{Database, Prompt, Upsert};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Manager};

pub const SETTINGS_KEY: &str = "prompt_files";
const POLL: Duration = Duration::from_secs(2);
const NEW_FILE_CATEGORY: &str = "Files";

/// 64-bit FNV-1a: stable across Rust versions, unlike `DefaultHasher`.
pub fn fnv(text: &str) -> u64 {
    fnv_bytes(text.as_bytes())
}

pub fn fnv_bytes(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf29ce484222325, |h, &b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}

pub fn render(p: &Prompt) -> String {
    format!(
        "---\nid: {}\ncategory: {}\ncontext: {}\nfavorite: {}\n---\n{}\n",
        p.id, p.category, p.context_id, p.is_favorite, p.text
    )
}

const KNOWN_KEYS: [&str; 4] = ["id", "category", "context", "favorite"];

/// Splits a file into its front-matter lines and the rest, or None when it has no front matter.
fn split_front(content: &str) -> Option<(&str, &str)> {
    let rest = content.strip_prefix("---\n")?;
    rest.split_once("\n---\n").map(|(h, _)| (h, &rest[h.len() + 1..]))
        .or_else(|| rest.split_once("\n---").filter(|(_, b)| b.is_empty()).map(|(h, _)| (h, &rest[h.len() + 1..])))
}

/// Front-matter lines sync does not use (a title, a model, a description, comments), kept verbatim and
/// in order. Indented and list lines belong to the key above them.
pub fn extras(content: &str) -> Vec<String> {
    let content = content.replace("\r\n", "\n");
    let Some((head, _)) = split_front(&content) else { return Vec::new() };
    let mut out = Vec::new();
    let mut keep = false;
    for line in head.lines() {
        let continues = line.starts_with([' ', '\t']) || line.starts_with("- ") || line == "-" || line.is_empty();
        if !continues {
            let key = line.split_once(':').map(|(k, _)| k.trim()).unwrap_or("");
            keep = !KNOWN_KEYS.contains(&key);
        }
        if keep {
            out.push(line.to_string());
        }
    }
    while out.last().is_some_and(|l| l.trim().is_empty()) {
        out.pop();
    }
    out
}

/// The file as sync would write it for `p`, keeping `existing`'s front-matter lines sync does not use.
pub fn render_keeping(p: &Prompt, existing: Option<&str>) -> String {
    let kept = existing.map(extras).unwrap_or_default();
    let canonical = render(p);
    if kept.is_empty() {
        return canonical;
    }
    let head_end = canonical[4..].find("\n---\n").map(|i| i + 4 + 1).expect("render writes front matter");
    format!("{}{}\n{}", &canonical[..head_end], kept.join("\n"), &canonical[head_end..])
}

/// The file without the front-matter lines sync does not use: what sync compares and hashes, so a
/// hand-written key never makes a file look changed.
pub fn without_extras(content: &str) -> String {
    let content = content.replace("\r\n", "\n");
    let kept = extras(&content);
    if kept.is_empty() {
        return content;
    }
    let Some((head, _)) = split_front(&content) else { return content };
    let body = &content[4 + head.len()..];
    let mut known = Vec::new();
    let mut keep = false;
    for line in head.lines() {
        let continues = line.starts_with([' ', '\t']) || line.starts_with("- ") || line == "-" || line.is_empty();
        if !continues {
            let key = line.split_once(':').map(|(k, _)| k.trim()).unwrap_or("");
            keep = KNOWN_KEYS.contains(&key);
        }
        if keep {
            known.push(line);
        }
    }
    format!("---\n{}{}", known.iter().map(|l| format!("{l}\n")).collect::<String>().trim_end_matches('\n'), body)
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Parsed {
    pub id: Option<String>,
    pub category: Option<String>,
    pub context: Option<String>,
    pub favorite: Option<bool>,
    pub text: String,
}

/// Reads front matter if present; a file without it is all prompt text.
pub fn parse(content: &str) -> Parsed {
    let content = content.replace("\r\n", "\n");
    let mut parsed = Parsed::default();
    let body = match content.strip_prefix("---\n").and_then(|rest| rest.split_once("\n---\n").or_else(|| rest.split_once("\n---").filter(|(_, b)| b.is_empty()))) {
        Some((head, body)) => {
            for line in head.lines() {
                let Some((k, v)) = line.split_once(':') else { continue };
                let v = v.trim().to_string();
                match k.trim() {
                    "id" if !v.is_empty() => parsed.id = Some(v),
                    "category" if !v.is_empty() => parsed.category = Some(v),
                    "context" if !v.is_empty() => parsed.context = Some(v),
                    "favorite" => parsed.favorite = v.parse().ok(),
                    _ => {}
                }
            }
            body.to_string()
        }
        None => content,
    };
    parsed.text = body.strip_suffix('\n').unwrap_or(&body).to_string();
    parsed
}

/// File name for a new file: a slug of the first line plus the id's first 8 characters.
pub fn file_name(p: &Prompt) -> String {
    let first = p.text.lines().find(|l| !l.trim().is_empty()).unwrap_or("prompt");
    let mut slug = String::new();
    for c in first.chars().flat_map(char::to_lowercase) {
        if c.is_alphanumeric() {
            slug.push(c);
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-');
        }
        if slug.chars().count() >= 40 {
            break;
        }
    }
    let slug = slug.trim_end_matches('-');
    let short: String = p.id.chars().take(8).collect();
    format!("{}-{short}.md", if slug.is_empty() { "prompt" } else { slug })
}

pub struct FileEntry {
    pub path: PathBuf,
    pub content: String,
    pub modified: DateTime<Utc>,
}

#[derive(Debug, PartialEq)]
pub enum Action {
    /// Write the prompt's rendered form to this path (new file, or the app's edit wins).
    WriteFile(PathBuf, Prompt),
    /// The file's edit wins (or it is a new prompt); store it and normalise the file.
    /// `true` when the file had no id yet: the file is rewritten first, so a file that
    /// cannot take its id never becomes a prompt (it would be re-imported every pass).
    SavePrompt(PathBuf, Prompt, bool),
    DeletePrompt(String),
    DeleteFile(PathBuf),
}

/// Decides one sync pass. `index` maps prompt id → hash of its rendered form at the last pass.
pub fn plan(prompts: &[Prompt], files: &[FileEntry], index: &HashMap<String, u64>, folder: &Path) -> Vec<Action> {
    let mut actions = Vec::new();
    let by_id: HashMap<&str, &Prompt> = prompts.iter().map(|p| (p.id.as_str(), p)).collect();
    let mut seen = HashSet::new();

    for f in files {
        let parsed = parse(&f.content);
        let known = parsed.id.as_deref().and_then(|id| by_id.get(id).copied());
        let id = match (&parsed.id, known) {
            (Some(id), _) if seen.contains(id) => continue, // a copied file: the first one wins
            (Some(id), _) => id.clone(),
            (None, _) => uuid::Uuid::new_v4().to_string(),
        };
        seen.insert(id.clone());
        let from_file = |base: Option<&Prompt>| Prompt {
            id: id.clone(),
            user_id: "local".into(),
            text: parsed.text.clone(),
            category: parsed.category.clone().or(base.map(|b| b.category.clone())).unwrap_or(NEW_FILE_CATEGORY.into()),
            context_id: parsed.context.clone().or(base.map(|b| b.context_id.clone())).unwrap_or("default".into()),
            created_at: base.map(|b| b.created_at).unwrap_or(f.modified),
            // Never older than the stored copy, so the file's edit is kept even if its mtime is old.
            updated_at: base.map(|b| f.modified.max(b.updated_at + chrono::Duration::milliseconds(1))).unwrap_or(f.modified),
            is_favorite: parsed.favorite.or(base.map(|b| b.is_favorite)).unwrap_or(false),
            last_used: base.and_then(|b| b.last_used),
        };
        match known {
            None if index.contains_key(&id) => actions.push(Action::DeleteFile(f.path.clone())),
            None => actions.push(Action::SavePrompt(f.path.clone(), from_file(None), parsed.id.is_none())),
            Some(p) => {
                let last = index.get(&id).copied();
                let synced = without_extras(&f.content);
                let file_changed = last != Some(fnv(&synced));
                let db_changed = last != Some(fnv(&render(p)));
                let same = parse(&render(p)) == Parsed { id: Some(id.clone()), ..parse(&f.content) }
                    && parsed.category.is_some() && parsed.context.is_some() && parsed.favorite.is_some();
                if same {
                    if synced != render(p) || last != Some(fnv(&render(p))) {
                        actions.push(Action::WriteFile(f.path.clone(), p.clone()));
                    }
                } else if file_changed && (!db_changed || f.modified > p.updated_at) {
                    actions.push(Action::SavePrompt(f.path.clone(), from_file(Some(p)), false));
                } else {
                    actions.push(Action::WriteFile(f.path.clone(), p.clone()));
                }
            }
        }
    }

    for p in prompts.iter().filter(|p| !seen.contains(&p.id)) {
        if index.contains_key(&p.id) {
            actions.push(Action::DeletePrompt(p.id.clone()));
        } else {
            actions.push(Action::WriteFile(folder.join(file_name(p)), p.clone()));
        }
    }
    actions
}

#[derive(Debug, Default, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncState {
    pub folder: Option<String>,
    /// Folder the index belongs to; a different folder starts a fresh index.
    pub indexed_folder: Option<String>,
    pub index: HashMap<String, u64>,
    /// Prompts whose file was missing on the last pass; deleted only if still missing now,
    /// so an editor's save-by-rename caught mid-way is not a deletion.
    #[serde(default)]
    pub pending_deletes: HashSet<String>,
}

#[derive(Debug, Default, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub files_written: usize,
    pub prompts_saved: usize,
    pub prompts_deleted: usize,
    pub files_deleted: usize,
    /// Saved prompts that read or write files or press Enter by themselves; each asks before its first use.
    pub needs_permission: usize,
    /// Labels of saved prompts that carry hidden characters (zero-width, bidi, tag).
    pub hidden: Vec<String>,
}

impl SyncReport {
    pub fn changed_prompts(&self) -> bool {
        self.prompts_saved + self.prompts_deleted > 0
    }
}

pub fn load_state(db: &Database) -> SyncState {
    db.get_setting(SETTINGS_KEY).ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

pub fn save_state(db: &Database, state: &SyncState) -> Result<(), String> {
    db.set_setting(SETTINGS_KEY, &serde_json::to_string(state).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// Readable `.md` files, plus a message per file that exists but cannot be read as UTF-8 text.
fn read_folder(folder: &Path) -> Result<(Vec<FileEntry>, Vec<String>), String> {
    let mut out = Vec::new();
    let mut unreadable = Vec::new();
    for entry in std::fs::read_dir(folder).map_err(|e| format!("cannot read {}: {e}", folder.display()))? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") || !path.is_file() {
            continue;
        }
        let content = match std::fs::read_to_string(&path) {
            Ok(c) => c,
            Err(e) => {
                unreadable.push(format!("cannot read {}: {e}", path.display()));
                continue;
            }
        };
        let modified = std::fs::metadata(&path).and_then(|m| m.modified()).map(DateTime::<Utc>::from).unwrap_or_else(|_| Utc::now());
        out.push(FileEntry { path, content, modified });
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok((out, unreadable))
}

/// One pass at a time: the background loop, folder changes and "open in editor" all sync.
static SYNC_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn sync_lock() -> std::sync::MutexGuard<'static, ()> {
    SYNC_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Runs one pass for the configured folder. Ok(None) when syncing is off.
pub fn sync_once(db: &Database) -> Result<Option<SyncReport>, String> {
    let _one_at_a_time = sync_lock();
    sync_locked(db)
}

fn sync_locked(db: &Database) -> Result<Option<SyncReport>, String> {
    let mut state = load_state(db);
    let Some(folder) = state.folder.clone() else { return Ok(None) };
    let folder_path = PathBuf::from(&folder);
    std::fs::create_dir_all(&folder_path).map_err(|e| format!("cannot create {folder}: {e}"))?;
    if state.indexed_folder.as_deref() != Some(folder.as_str()) {
        state.index.clear();
        state.indexed_folder = Some(folder.clone());
    }
    let prompts = db.get_prompts().map_err(|e| e.to_string())?;
    let (files, unreadable) = read_folder(&folder_path)?;
    let mut actions = plan(&prompts, &files, &state.index, &folder_path);
    if !unreadable.is_empty() {
        // An unreadable file may be the one that holds a prompt: delete nothing this pass.
        actions.retain(|a| !matches!(a, Action::DeletePrompt(_)));
    }

    let deletions = actions.iter().filter(|a| matches!(a, Action::DeletePrompt(_))).count();
    if deletions > 3 && deletions * 2 > prompts.len() {
        return Err(format!(
            "stopped: syncing would delete {deletions} of {} prompts because their files are missing from {folder}. \
             Restore the files, or turn file sync off and on again to start fresh.",
            prompts.len()
        ));
    }

    let mut report = SyncReport::default();
    let pending = std::mem::take(&mut state.pending_deletes);
    let applied = apply(db, actions, &pending, &mut state, &mut report);
    save_state(db, &state)?;
    applied?;
    if !unreadable.is_empty() {
        return Err(format!("{} (nothing was deleted this pass)", unreadable.join("; ")));
    }
    Ok(Some(report))
}

fn apply(db: &Database, actions: Vec<Action>, pending: &HashSet<String>, state: &mut SyncState, report: &mut SyncReport) -> Result<(), String> {
    let write = |path: &Path, text: &str| std::fs::write(path, text).map_err(|e| format!("cannot write {}: {e}", path.display()));
    for action in actions {
        match action {
            Action::WriteFile(path, p) => {
                let existing = std::fs::read_to_string(&path).ok();
                write(&path, &render_keeping(&p, existing.as_deref()))?;
                state.index.insert(p.id.clone(), fnv(&render(&p)));
                report.files_written += 1;
            }
            Action::SavePrompt(path, p, new_id) => {
                let canonical = render(&p);
                let normalise = || -> Result<(), String> {
                    let existing = std::fs::read_to_string(&path).ok();
                    let wanted = render_keeping(&p, existing.as_deref());
                    if existing.as_deref() != Some(wanted.as_str()) {
                        write(&path, &wanted)?;
                    }
                    Ok(())
                };
                if new_id {
                    normalise()?; // the id must be in the file before the prompt exists
                }
                if db.upsert_prompt_if_newer(&p).map_err(|e| e.to_string())? != Upsert::Unchanged {
                    report.prompts_saved += 1;
                    if promptpro_lib::permissions::directives(&p.text, Some(db)).any() {
                        report.needs_permission += 1;
                    }
                    report.hidden.extend(crate::data::hidden_label(&p.text));
                }
                if !new_id {
                    normalise()?;
                }
                state.index.insert(p.id.clone(), fnv(&canonical));
            }
            Action::DeletePrompt(id) if pending.contains(&id) => {
                db.delete_prompt(&id).map_err(|e| e.to_string())?;
                state.index.remove(&id);
                report.prompts_deleted += 1;
            }
            Action::DeletePrompt(id) => {
                state.pending_deletes.insert(id); // missing once: confirm on the next pass
            }
            Action::DeleteFile(path) => {
                if let Some(id) = std::fs::read_to_string(&path).ok().and_then(|c| parse(&c).id) {
                    state.index.remove(&id);
                }
                std::fs::remove_file(&path).map_err(|e| format!("cannot delete {}: {e}", path.display()))?;
                report.files_deleted += 1;
            }
        }
    }
    Ok(())
}

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        let mut last_error: Option<String> = None;
        loop {
            thread::sleep(POLL);
            let Ok(db) = Database::new(&app) else { continue };
            match sync_once(&db) {
                Ok(Some(report)) => {
                    last_error = None;
                    if report.prompts_deleted > 0 {
                        crate::deck::prompts_deleted(&app);
                    }
                    if !report.hidden.is_empty() {
                        let _ = app.emit_all("files://hidden", report.hidden.clone());
                    }
                    if report.changed_prompts() {
                        let _ = app.emit_all("prompts://changed", ());
                        crate::tray::refresh(&app);
                    }
                }
                Ok(None) => last_error = None,
                Err(e) if last_error.as_deref() != Some(e.as_str()) => {
                    eprintln!("[files] {e}");
                    let _ = app.emit_all("files://failed", e.clone());
                    last_error = Some(e);
                }
                Err(_) => {}
            }
        }
    });
}

fn open(app: &AppHandle) -> Result<Database, String> {
    Database::new(app).map_err(|e| e.to_string())
}

/// Opens a file or folder with the system's default app (Finder, the Markdown editor, …).
pub fn open_path(path: &Path) -> Result<(), String> {
    let program = if cfg!(target_os = "macos") { "open" } else if cfg!(windows) { "explorer" } else { "xdg-open" };
    std::process::Command::new(program).arg(path).spawn().map(|_| ()).map_err(|e| format!("could not open {}: {e}", path.display()))
}

#[tauri::command]
pub async fn get_prompts_folder(app_handle: AppHandle) -> Result<Option<String>, String> {
    Ok(load_state(&open(&app_handle)?).folder)
}

/// Turns file sync on for `folder`, or off with None. Returns the first pass's report.
#[tauri::command]
pub async fn set_prompts_folder(app_handle: AppHandle, folder: Option<String>) -> Result<Option<SyncReport>, String> {
    let db = open(&app_handle)?;
    let folder = folder.map(|f| f.trim().to_string()).filter(|f| !f.is_empty());
    if let Some(f) = &folder {
        if !Path::new(f).is_absolute() {
            return Err("choose a full folder path".into());
        }
    }
    let _one_at_a_time = sync_lock();
    save_state(&db, &SyncState { folder, ..SyncState::default() })?;
    let report = sync_locked(&db)?;
    if report.as_ref().is_some_and(SyncReport::changed_prompts) {
        let _ = app_handle.emit_all("prompts://changed", ());
    }
    Ok(report)
}

/// Opens the prompt's file in the default Markdown editor; edits sync back within seconds.
#[tauri::command]
pub async fn open_prompt_in_editor(app_handle: AppHandle, prompt_id: String) -> Result<(), String> {
    let db = open(&app_handle)?;
    let folder = load_state(&db).folder.ok_or("Choose a prompts folder in Settings first, so the file has somewhere to live.")?;
    sync_once(&db)?;
    let path = read_folder(Path::new(&folder))?
        .0
        .into_iter()
        .find(|f| parse(&f.content).id.as_deref() == Some(prompt_id.as_str()))
        .map(|f| f.path)
        .ok_or("this prompt has no file yet; try again in a moment")?;
    open_path(&path)
}

/// `path` resolved, if it is a folder inside one of `roots` (symlinks and `..` resolved first).
pub fn revealable(path: &Path, roots: &[PathBuf]) -> Result<PathBuf, String> {
    let resolved = path.canonicalize().map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let inside = roots.iter().filter_map(|r| r.canonicalize().ok()).any(|r| resolved.starts_with(&r));
    if !inside || !resolved.is_dir() {
        return Err(format!("{} is not one of PromptPro's folders", path.display()));
    }
    Ok(resolved)
}

/// Shows one of PromptPro's own folders (data, backups, prompts) in the file manager.
#[tauri::command]
pub async fn reveal_path(app_handle: AppHandle, path: String) -> Result<(), String> {
    let mut roots = vec![crate::data::data_dir(&app_handle)?];
    roots.extend(load_state(&open(&app_handle)?).folder.map(PathBuf::from));
    open_path(&revealable(Path::new(&path), &roots)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }

    fn prompt(id: &str, text: &str, updated: &str) -> Prompt {
        Prompt {
            id: id.into(),
            user_id: "local".into(),
            text: text.into(),
            category: "General".into(),
            context_id: "default".into(),
            created_at: at(updated),
            updated_at: at(updated),
            is_favorite: false,
            last_used: None,
        }
    }

    fn file(name: &str, content: &str, modified: &str) -> FileEntry {
        FileEntry { path: PathBuf::from("/f").join(name), content: content.into(), modified: at(modified) }
    }

    const T1: &str = "2026-01-01T00:00:00Z";
    const T2: &str = "2026-02-01T00:00:00Z";

    #[test]
    fn only_folders_inside_promptpros_own_folders_can_be_revealed() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join("data");
        std::fs::create_dir_all(data.join("backups")).unwrap();
        std::fs::write(data.join("run.command"), "#!/bin/sh").unwrap();
        let roots = [data.clone()];
        assert!(revealable(&data, &roots).is_ok());
        assert!(revealable(&data.join("backups"), &roots).is_ok());
        assert!(revealable(&data.join("run.command"), &roots).is_err(), "files are never opened");
        assert!(revealable(tmp.path(), &roots).is_err(), "outside the data folder");
        assert!(revealable(&data.join("backups/../.."), &roots).is_err(), "`..` is resolved first");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/", data.join("escape")).unwrap();
            assert!(revealable(&data.join("escape"), &roots).is_err(), "symlinks are resolved first");
        }
    }

    #[test]
    fn render_and_parse_round_trip_and_plain_files_are_all_text() {
        let p = prompt("abc", "line 1\n\nline 3", T1);
        let parsed = parse(&render(&p));
        assert_eq!(parsed.id.as_deref(), Some("abc"));
        assert_eq!(parsed.text, "line 1\n\nline 3");
        assert_eq!(parsed.favorite, Some(false));
        assert_eq!(parse("just text\n"), Parsed { text: "just text".into(), ..Parsed::default() });
        assert_eq!(parse("---\nid: x\n---\r\nbody\r\n").text, "body", "Windows line endings");
    }

    #[test]
    fn file_names_are_slugs_with_a_short_id() {
        assert_eq!(file_name(&prompt("1234567890", "  Review this PR: carefully!", T1)), "review-this-pr-carefully-12345678.md");
        assert_eq!(file_name(&prompt("ab", "???", T1)), "prompt-ab.md");
    }

    #[test]
    fn first_pass_writes_every_prompt_and_adopts_plain_files() {
        let prompts = [prompt("a", "alpha", T1)];
        let files = [file("note.md", "a new idea\n", T2)];
        let actions = plan(&prompts, &files, &HashMap::new(), Path::new("/f"));
        assert!(matches!(&actions[0], Action::SavePrompt(path, p, true) if path.ends_with("note.md") && p.text == "a new idea" && p.category == "Files"));
        assert!(matches!(&actions[1], Action::WriteFile(path, p) if path.ends_with("alpha-a.md") && p.id == "a"));
    }

    #[test]
    fn an_edit_on_one_side_is_copied_to_the_other() {
        let p = prompt("a", "old", T1);
        let index = HashMap::from([("a".to_string(), fnv(&render(&p)))]);

        let edited_file = render(&prompt("a", "edited in file", T1));
        let actions = plan(&[p.clone()], &[file("a.md", &edited_file, T2)], &index, Path::new("/f"));
        assert!(matches!(&actions[..], [Action::SavePrompt(_, s, false)] if s.text == "edited in file" && s.updated_at == at(T2)));

        let edited_app = prompt("a", "edited in app", T2);
        let actions = plan(&[edited_app], &[file("a.md", &render(&p), T1)], &index, Path::new("/f"));
        assert!(matches!(&actions[..], [Action::WriteFile(_, w)] if w.text == "edited in app"));

        assert!(plan(&[p.clone()], &[file("a.md", &render(&p), T1)], &index, Path::new("/f")).is_empty(), "in sync: nothing to do");
    }

    #[test]
    fn when_both_sides_changed_the_newer_edit_wins() {
        let base = prompt("a", "base", T1);
        let index = HashMap::from([("a".to_string(), fnv(&render(&base)))]);
        let app_newer = prompt("a", "app", "2026-03-01T00:00:00Z");
        let file_older = file("a.md", &render(&prompt("a", "file", T1)), T2);
        assert!(matches!(&plan(&[app_newer], &[file_older], &index, Path::new("/f"))[..], [Action::WriteFile(_, w)] if w.text == "app"));

        let app_older = prompt("a", "app", T2);
        let file_newer = file("a.md", &render(&prompt("a", "file", T1)), "2026-03-01T00:00:00Z");
        assert!(matches!(&plan(&[app_older], &[file_newer], &index, Path::new("/f"))[..], [Action::SavePrompt(_, s, false)] if s.text == "file"));
    }

    #[test]
    fn deletions_follow_only_for_prompts_synced_before() {
        let p = prompt("a", "x", T1);
        let synced = HashMap::from([("a".to_string(), fnv(&render(&p)))]);
        assert_eq!(plan(&[p.clone()], &[], &synced, Path::new("/f")), [Action::DeletePrompt("a".into())], "file deleted → prompt deleted");
        assert!(matches!(&plan(&[p.clone()], &[], &HashMap::new(), Path::new("/f"))[..], [Action::WriteFile(..)]), "never synced → write it");
        let orphan = file("a.md", &render(&p), T1);
        assert_eq!(plan(&[], &[orphan], &synced, Path::new("/f")), [Action::DeleteFile(PathBuf::from("/f/a.md"))], "prompt deleted → file deleted");
    }

    #[test]
    fn a_copied_file_with_the_same_id_is_ignored() {
        let p = prompt("a", "x", T1);
        let index = HashMap::from([("a".to_string(), fnv(&render(&p)))]);
        let files = [file("a.md", &render(&p), T1), file("a copy.md", &render(&p), T1)];
        assert!(plan(&[p], &files, &index, Path::new("/f")).is_empty());
    }

    fn real_db(dir: &Path) -> Database {
        Database::from_path(dir.join("t.db")).unwrap()
    }

    fn turn_on(db: &Database, folder: &Path) {
        save_state(db, &SyncState { folder: Some(folder.display().to_string()), ..SyncState::default() }).unwrap();
    }

    #[test]
    fn end_to_end_on_disk_edit_file_then_delete_file() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("prompts");
        let db = real_db(tmp.path());
        db.create_prompt(&prompt("a", "hello", T1)).unwrap();
        turn_on(&db, &folder);

        assert_eq!(sync_once(&db).unwrap().unwrap().files_written, 1);
        let path = folder.join("hello-a.md");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), render(&prompt("a", "hello", T1)));
        assert_eq!(sync_once(&db).unwrap().unwrap(), SyncReport::default(), "second pass is quiet");

        std::fs::write(&path, render(&prompt("a", "edited outside", T1))).unwrap();
        let r = sync_once(&db).unwrap().unwrap();
        assert_eq!(r.prompts_saved, 1);
        assert_eq!(db.get_prompts().unwrap()[0].text, "edited outside");

        std::fs::remove_file(&path).unwrap();
        assert_eq!(sync_once(&db).unwrap().unwrap().prompts_deleted, 0, "missing once: not yet");
        assert_eq!(sync_once(&db).unwrap().unwrap().prompts_deleted, 1, "still missing: deleted");
        assert!(db.get_prompts().unwrap().is_empty());
    }

    #[test]
    fn a_prompt_deleted_by_removing_its_file_can_be_restored_and_stays() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("prompts");
        let db = real_db(tmp.path());
        db.create_prompt(&prompt("a", "hello", T1)).unwrap();
        turn_on(&db, &folder);
        sync_once(&db).unwrap();
        let path = folder.join("hello-a.md");
        std::fs::remove_file(&path).unwrap();
        sync_once(&db).unwrap();
        sync_once(&db).unwrap();
        assert!(db.get_prompts().unwrap().is_empty());

        db.restore_deleted("a").unwrap();
        for _ in 0..3 {
            sync_once(&db).unwrap();
        }
        assert_eq!(db.get_prompts().unwrap()[0].text, "hello");
        assert!(path.exists(), "its file is written again");
    }

    #[test]
    fn a_synced_file_with_hidden_characters_is_reported_by_its_label() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("prompts");
        let db = real_db(tmp.path());
        db.create_prompt(&prompt("a", "hello", T1)).unwrap();
        turn_on(&db, &folder);
        sync_once(&db).unwrap();

        let text = "Review\u{200B} this\u{E0041}";
        std::fs::write(folder.join("hello-a.md"), render(&prompt("a", text, T1))).unwrap();
        let r = sync_once(&db).unwrap().unwrap();
        assert_eq!(r.hidden, ["Review this"], "named without the hidden characters");
        assert_eq!(db.get_prompts().unwrap()[0].text, text, "the text itself is kept");
        assert!(sync_once(&db).unwrap().unwrap().hidden.is_empty(), "reported once, not on every pass");
    }

    const HAND_WRITTEN: &str = "---\ntitle: Release notes\nmodel: gpt-4o\n# kept for the docs site\ndescription: >\n  Turns a changelog\n  into notes.\ntags:\n  - writing\n  - release\n---\nSummarise {{clipboard}}\n";

    #[test]
    fn keys_sync_does_not_use_are_kept_when_it_rewrites_the_file() {
        let p = prompt("a", "Summarise {{clipboard}}", T1);
        let out = render_keeping(&p, Some(HAND_WRITTEN));
        for line in ["title: Release notes", "model: gpt-4o", "# kept for the docs site", "description: >", "  Turns a changelog", "  into notes.", "tags:", "  - writing", "  - release", "id: a"] {
            assert!(out.lines().any(|l| l == line), "{line:?} missing from:\n{out}");
        }
        assert_eq!(parse(&out), parse(&render(&p)), "the prompt reads the same");
        assert_eq!(without_extras(&out), render(&p), "the extras are all that differs");
        assert_eq!(render_keeping(&p, Some(&out)), out, "rewriting again changes nothing");
        assert_eq!(render_keeping(&p, None), render(&p));
        assert_eq!(extras("no front matter\n"), Vec::<String>::new());
    }

    #[test]
    fn hand_written_front_matter_survives_every_sync_and_does_not_cause_rewrites() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("prompts");
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("release-notes.md");
        std::fs::write(&path, HAND_WRITTEN).unwrap();
        let db = real_db(tmp.path());
        turn_on(&db, &folder);

        // The file is adopted: it gains an id, and the user's keys stay.
        assert_eq!(sync_once(&db).unwrap().unwrap().prompts_saved, 1);
        let adopted = std::fs::read_to_string(&path).unwrap();
        for key in ["title: Release notes", "model: gpt-4o", "description: >", "  - release"] {
            assert!(adopted.contains(key), "{key:?} lost on adopt:\n{adopted}");
        }
        assert_eq!(sync_once(&db).unwrap().unwrap(), SyncReport::default(), "the kept keys do not make it look changed");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), adopted);

        // An edit in the app is written to the file, keeping the keys.
        let mut p = db.get_prompts().unwrap().remove(0);
        p.text = "Summarise {{clipboard}} in three bullets".into();
        p.updated_at = Utc::now() + chrono::Duration::seconds(5);
        db.upsert_prompt_if_newer(&p).unwrap();
        assert_eq!(sync_once(&db).unwrap().unwrap().files_written, 1);
        let written = std::fs::read_to_string(&path).unwrap();
        assert!(written.ends_with("Summarise {{clipboard}} in three bullets\n"), "{written}");
        for key in ["title: Release notes", "model: gpt-4o", "# kept for the docs site", "  into notes.", "  - writing"] {
            assert!(written.contains(key), "{key:?} lost on app edit:\n{written}");
        }

        // An edit to a kept key alone is not a prompt change, and sync leaves the file as it is.
        let retitled = written.replace("title: Release notes", "title: Changelog notes");
        std::fs::write(&path, &retitled).unwrap();
        assert_eq!(sync_once(&db).unwrap().unwrap(), SyncReport::default());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), retitled);
    }

    fn synced_one(tmp: &Path) -> (Database, PathBuf) {
        let folder = tmp.join("prompts");
        let db = real_db(tmp);
        db.create_prompt(&prompt("a", "hello", T1)).unwrap();
        turn_on(&db, &folder);
        sync_once(&db).unwrap();
        (db, folder.join("hello-a.md"))
    }

    /// Deletes the synced prompt after a backup, then starts from that backup as a restore does.
    #[test]
    fn a_restored_backup_does_not_lose_its_prompts_to_sync_again() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, path) = synced_one(tmp.path());
        let backup = crate::data::backup_now_in(&db, &tmp.path().join("backups"), 14).unwrap();
        assert!(load_state(&db).folder.is_some(), "a backup leaves sync on in the live database");
        db.delete_prompt("a").unwrap();
        sync_once(&db).unwrap();
        assert!(!path.exists(), "the deletion reached the folder");

        let restored = Database::from_path(backup).unwrap();
        for _ in 0..3 {
            sync_once(&restored).unwrap();
        }
        assert_eq!(restored.get_prompts().unwrap().len(), 1, "sync deleted the restored prompt");

        // Choosing the same folder again writes the prompt back to it.
        turn_on(&restored, path.parent().unwrap());
        for _ in 0..3 {
            sync_once(&restored).unwrap();
        }
        assert_eq!(restored.get_prompts().unwrap().len(), 1);
        assert!(path.exists());
    }

    #[test]
    fn an_unreadable_file_never_deletes_its_prompt() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, path) = synced_one(tmp.path());
        std::fs::write(&path, b"---\nid: a\n---\nLatin-1 caf\xe9\n").unwrap();
        let err = sync_once(&db).unwrap_err();
        assert!(err.contains("hello-a.md"), "{err}");
        assert_eq!(db.get_prompts().unwrap().len(), 1);
    }

    #[test]
    fn a_file_missing_for_one_pass_is_not_a_deletion() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, path) = synced_one(tmp.path());
        let saved = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap(); // an editor's save-by-rename, caught mid-way
        sync_once(&db).unwrap();
        assert_eq!(db.get_prompts().unwrap().len(), 1);
        std::fs::write(&path, saved).unwrap();
        sync_once(&db).unwrap();
        std::fs::remove_file(&path).unwrap();
        sync_once(&db).unwrap();
        assert_eq!(db.get_prompts().unwrap().len(), 1, "the earlier absence does not count");
    }

    #[test]
    fn a_file_edit_with_an_older_timestamp_is_kept() {
        let tmp = tempfile::tempdir().unwrap();
        let (db, path) = synced_one(tmp.path());
        std::fs::write(&path, render(&prompt("a", "restored from backup", T1))).unwrap();
        let old = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_500_000_000);
        std::fs::File::options().write(true).open(&path).unwrap().set_modified(old).unwrap();
        sync_once(&db).unwrap();
        assert_eq!(db.get_prompts().unwrap()[0].text, "restored from backup");
        assert!(std::fs::read_to_string(&path).unwrap().contains("restored from backup"));
    }

    #[cfg(unix)]
    #[test]
    fn a_read_only_file_without_an_id_is_not_imported_over_and_over() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("prompts");
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("plain.md");
        std::fs::write(&path, "a plain note\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o444)).unwrap();
        let db = real_db(tmp.path());
        turn_on(&db, &folder);
        let first = { let _ = sync_once(&db); db.get_prompts().unwrap().len() };
        for _ in 0..3 {
            let _ = sync_once(&db);
        }
        assert!(first <= 1);
        assert_eq!(db.get_prompts().unwrap().len(), first, "no new copy per pass");
    }

    #[test]
    fn passes_running_at_once_do_not_duplicate_prompts() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("prompts");
        std::fs::create_dir_all(&folder).unwrap();
        let db = real_db(tmp.path());
        turn_on(&db, &folder);
        for i in 0..20 {
            std::fs::write(folder.join(format!("note-{i}.md")), format!("note {i}\n")).unwrap();
            let handles: Vec<_> = (0..2)
                .map(|_| {
                    let path = tmp.path().join("t.db");
                    std::thread::spawn(move || {
                        let db = Database::from_path(path).unwrap();
                        let _ = sync_once(&db);
                    })
                })
                .collect();
            handles.into_iter().for_each(|h| h.join().unwrap());
            assert_eq!(db.get_prompts().unwrap().len(), i + 1, "round {i}");
        }
    }

    #[test]
    fn an_emptied_folder_does_not_wipe_the_library_and_a_new_folder_starts_fresh() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("prompts");
        let db = real_db(tmp.path());
        for i in 0..6 {
            db.create_prompt(&prompt(&format!("p{i}"), &format!("prompt {i}"), T1)).unwrap();
        }
        turn_on(&db, &folder);
        sync_once(&db).unwrap();
        for f in std::fs::read_dir(&folder).unwrap() {
            std::fs::remove_file(f.unwrap().path()).unwrap();
        }
        assert!(sync_once(&db).unwrap_err().contains("would delete 6 of 6"));
        assert_eq!(db.get_prompts().unwrap().len(), 6);

        let other = tmp.path().join("elsewhere");
        let mut state = load_state(&db);
        state.folder = Some(other.display().to_string());
        save_state(&db, &state).unwrap();
        assert_eq!(sync_once(&db).unwrap().unwrap().files_written, 6, "a different folder is filled, not used to delete");
    }
}
