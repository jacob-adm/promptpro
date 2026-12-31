//! Prompts that read or write files, or press Enter on their own, run only once the person has
//! allowed that exact prompt text. Editing the prompt, a sync or import that changes it, or any change to a
//! prompt it includes asks again.

use crate::db::Database;
use crate::resolver::preview_template_context;
use serde::Serialize;
use std::collections::HashMap;

const SETTINGS_KEY: &str = "allowed_directives";

/// What a prompt would do beyond inserting text.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Directives {
    pub file_reads: Vec<String>,
    pub file_writes: Vec<String>,
    pub auto_submit: bool,
    /// It types its text key by key, so each line break in it is a press of Enter.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub types_text: bool,
    /// The texts of the prompts it includes. Left out when empty, as `types_text` is when false, so what
    /// the person allowed in an older version stays allowed.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub included: Vec<String>,
}

impl Directives {
    pub fn any(&self) -> bool {
        !self.file_reads.is_empty() || !self.file_writes.is_empty() || self.auto_submit || self.types_text
    }
}

/// The directives in `text`, found without reading or writing any file (includes are followed).
pub fn directives(text: &str, db: Option<&Database>) -> Directives {
    let r = preview_template_context(text, &HashMap::new(), None, None, db, None, None, None);
    Directives { file_reads: r.file_reads, file_writes: r.file_writes, auto_submit: r.auto_submit, types_text: r.mimic, included: r.included }
}

/// SHA-256 of the prompt text together with everything it would do, so any change to a prompt
/// it includes asks again.
fn fingerprint(text: &str, d: &Directives) -> String {
    use sha2::{Digest, Sha256};
    let body = serde_json::to_string(&(text, d)).expect("directives serialize");
    Sha256::digest(body.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

fn allowed_list(db: &Database) -> Vec<String> {
    db.get_setting(SETTINGS_KEY).ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

/// Whether `text` may run its directives: it has none, or the person allowed this exact text with
/// these exact directives.
pub fn is_allowed(db: &Database, text: &str) -> bool {
    let d = directives(text, Some(db));
    !d.any() || allowed_list(db).contains(&fingerprint(text, &d))
}

/// Records that the person allowed this exact prompt text, with its current directives.
pub fn allow(db: &Database, text: &str) -> Result<(), String> {
    let mut list = allowed_list(db);
    let f = fingerprint(text, &directives(text, Some(db)));
    if !list.contains(&f) {
        list.push(f);
        db.set_setting(SETTINGS_KEY, &serde_json::to_string(&list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    }
    Ok(())
}

const PROTECTED_KEY: &str = "allowed_protected_writes";

/// The absolute path a `[TOTEXTFILE]` target names, with `~` expanded and `..` and symlinks in the
/// part that exists resolved. `None` for a relative path, which is never written.
pub fn write_target(raw: &str) -> Option<std::path::PathBuf> {
    use std::path::{Path, PathBuf};
    let raw = raw.trim();
    let p = match raw.strip_prefix("~/") {
        Some(rest) => dirs_next::home_dir()?.join(rest),
        None => PathBuf::from(raw),
    };
    if !p.is_absolute() {
        return None;
    }
    // Resolve the longest part that exists, then append the rest; a `..` in the rest is refused.
    let mut base: &Path = &p;
    while !base.exists() {
        base = base.parent()?;
    }
    let rest = p.strip_prefix(base).ok()?;
    if rest.components().any(|c| !matches!(c, std::path::Component::Normal(_))) {
        return None;
    }
    Some(base.canonicalize().ok()?.join(rest))
}

/// Whether writing `path` (from `write_target`) needs its own confirmation: anything outside the home
/// and temp folders, a hidden file or folder in the home folder (shell profiles, `.ssh`, `.config`),
/// and the places that start programs at login.
pub fn is_protected(path: &std::path::Path) -> bool {
    let roots = |p: Option<std::path::PathBuf>| p.and_then(|p| p.canonicalize().ok());
    let Some(home) = roots(dirs_next::home_dir()) else { return true };
    if let Some(tmp) = roots(Some(std::env::temp_dir())) {
        if path.starts_with(&tmp) {
            return false;
        }
    }
    let Ok(rel) = path.strip_prefix(&home) else { return true };
    let parts: Vec<String> = rel.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).collect();
    parts.iter().any(|p| p.starts_with('.'))
        || parts.starts_with(&["library".into(), "launchagents".into()])
        || parts.windows(3).any(|w| w == ["start menu", "programs", "startup"])
}

fn protected_list(db: &Database) -> Vec<String> {
    db.get_setting(PROTECTED_KEY).ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

/// The path a `[TOTEXTFILE]` may write to now: resolved, and either not protected or confirmed by the
/// person as that exact path.
pub fn writable(db: Option<&Database>, raw: &str) -> Option<std::path::PathBuf> {
    let p = write_target(raw)?;
    if !is_protected(&p) {
        return Some(p);
    }
    let s = p.to_string_lossy().to_string();
    db.filter(|db| protected_list(db).contains(&s)).map(|_| p)
}

/// Records that the person confirmed `raw`'s exact resolved path as a protected write target.
pub fn allow_protected(db: &Database, raw: &str) -> Result<(), String> {
    let p = write_target(raw).ok_or_else(|| format!("{raw} is not an absolute path"))?;
    let mut list = protected_list(db);
    let s = p.to_string_lossy().to_string();
    if !list.contains(&s) {
        list.push(s);
        db.set_setting(PROTECTED_KEY, &serde_json::to_string(&list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// How the Deck shows one write target: the resolved path, and whether it needs its own confirmation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteTarget {
    pub path: String,
    pub resolved: Option<String>,
    pub protected: bool,
}

pub fn write_targets(d: &Directives) -> Vec<WriteTarget> {
    d.file_writes.iter().map(|raw| {
        let resolved = write_target(raw);
        WriteTarget {
            path: raw.clone(),
            protected: resolved.as_deref().map_or(true, is_protected),
            resolved: resolved.map(|p| p.to_string_lossy().to_string()),
        }
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    #[test]
    fn finds_file_and_submit_directives_without_touching_files() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("out.txt");
        let d = directives(&format!("{{{{file:/etc/hostname}}}} [TOTEXTFILE=\"{}\"] [AUTOSUBMIT]", out.display()), None);
        assert_eq!(d.file_reads, vec!["/etc/hostname".to_string()]);
        assert_eq!(d.file_writes, vec![out.display().to_string()]);
        assert!(d.auto_submit && d.any());
        assert!(!out.exists());
        assert!(!directives("Summarise: {{clipboard}}", None).any());
    }

    #[test]
    fn a_prompt_with_directives_runs_only_once_that_exact_text_is_allowed() {
        let (_dir, db) = db();
        let text = "Send it [AUTOSUBMIT]";
        assert!(!is_allowed(&db, text));
        allow(&db, text).unwrap();
        assert!(is_allowed(&db, text));
        assert!(!is_allowed(&db, "Send it now [AUTOSUBMIT]"), "an edited prompt asks again");
        assert!(is_allowed(&db, "Plain text"), "no directives, nothing to allow");
    }

    #[test]
    fn startup_hidden_and_outside_home_targets_are_protected() {
        let home = dirs_next::home_dir().unwrap().canonicalize().unwrap();
        assert!(is_protected(&home.join("Library/LaunchAgents/x.plist")));
        assert!(is_protected(&home.join(".zshrc")));
        assert!(is_protected(&home.join(".config/autostart/x.desktop")));
        assert!(is_protected(&home.join("AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup/x.bat")));
        assert!(is_protected(std::path::Path::new("/etc/x")));
        assert!(!is_protected(&home.join("Documents/out.txt")));
        assert!(!is_protected(&std::env::temp_dir().canonicalize().unwrap().join("out.txt")));
    }

    fn add(db: &Database, id: &str, text: &str) -> crate::db::Prompt {
        let now = chrono::Utc::now();
        let p = crate::db::Prompt { id: id.into(), user_id: "local".into(), text: text.into(), category: "General".into(),
            context_id: "default".into(), created_at: now, updated_at: now, is_favorite: false, last_used: None };
        db.create_prompt(&p).unwrap();
        p
    }

    #[test]
    fn a_prompt_that_types_its_text_asks_because_a_line_break_presses_enter() {
        let (_dir, db) = db();
        let text = "[MIMIC DELAY=\"1\"]first line\nsecond line";
        assert!(!is_allowed(&db, text));
        allow(&db, text).unwrap();
        assert!(is_allowed(&db, text));
        assert!(is_allowed(&db, "first line\nsecond line"), "a pasted one asks nothing");
    }

    #[test]
    fn any_change_to_an_included_prompt_asks_again() {
        let (_dir, db) = db();
        let part = add(&db, "part", "Be brief.");
        let text = "{{include:part}} [AUTOSUBMIT]";
        allow(&db, text).unwrap();
        assert!(is_allowed(&db, text));
        db.update_prompt(&crate::db::Prompt { text: "Be long.".into(), ..part }).unwrap();
        assert!(!is_allowed(&db, text));
    }

    #[test]
    fn what_was_allowed_before_this_version_stays_allowed_when_nothing_is_included_or_typed() {
        let json = serde_json::to_string(&directives("Send it [AUTOSUBMIT]", None)).unwrap();
        assert!(!json.contains("types") && !json.contains("included"), "{json}");
    }

    #[test]
    fn relative_dotdot_and_symlinked_targets_are_resolved_before_the_check() {
        assert_eq!(write_target("notes/out.txt"), None, "a relative path is never written");
        assert_eq!(writable(None, "~/Documents/../.zshrc"), None);
        let dir = tempfile::tempdir().unwrap();
        #[cfg(unix)]
        {
            let link = dir.path().join("link");
            std::os::unix::fs::symlink("/etc", &link).unwrap();
            assert_eq!(writable(None, &link.join("x").display().to_string()), None, "a symlink out of the temp folder");
        }
        let plain = dir.path().join("out.txt");
        assert!(writable(None, &plain.display().to_string()).is_some());
    }

    #[test]
    fn an_allowed_prompt_writes_a_protected_path_only_once_that_exact_path_is_confirmed() {
        let (_dir, db) = db();
        let hidden = dirs_next::home_dir().unwrap().join(format!(".promptpro-write-test-{}", std::process::id()));
        let target = hidden.join("out.txt");
        let text = format!("Note [TOTEXTFILE=\"{}\"]", target.display());
        allow(&db, &text).unwrap();
        let run = || crate::resolver::resolve_template_context(&text, &HashMap::new(), None, None, Some(&db), None, None, None);

        run();
        let written_early = target.exists();
        allow_protected(&db, &target.display().to_string()).unwrap();
        run();
        let written = std::fs::read_to_string(&target).ok();
        let _ = std::fs::remove_dir_all(&hidden);
        assert!(!written_early, "wrote a protected path nobody confirmed");
        assert_eq!(written.as_deref(), Some("Note "));
    }
}
