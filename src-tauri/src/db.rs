use crate::comparison::{Comparison, ComparisonView};
use anyhow::Result;
use chrono::{DateTime, Utc};
use rusqlite::{Connection, params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use uuid::Uuid;
use std::collections::HashMap;
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct Prompt {
    pub id: String,
    pub user_id: String,
    pub text: String,
    pub category: String,
    pub context_id: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub is_favorite: bool,
    pub last_used: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PromptVersion {
    pub id: String,
    pub prompt_id: String,
    pub version_number: i32,
    pub content: String,
    pub notes: Option<String>,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct VersionComparison {
    pub old_version: PromptVersion,
    pub new_version: PromptVersion,
    pub diff: Vec<DiffLine>,
}

#[derive(Debug, Serialize)]
pub struct DiffLine {
    pub line_type: DiffLineType,
    pub content: String,
}

#[derive(Debug, Serialize)]
pub enum DiffLineType {
    Added,
    Removed,
    Unchanged,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Context {
    pub id: String,
    pub name: String,
    pub user_id: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Upsert {
    Added,
    Updated,
    Unchanged,
}

/// How long a deleted prompt can be restored.
pub const KEEP_DELETED_DAYS: i64 = 30;

/// Everything a deleted prompt needs to come back as it was; stored as JSON in `deleted_prompts`.
#[derive(Debug, Serialize, Deserialize)]
struct DeletedRecord {
    prompt: Prompt,
    versions: Vec<PromptVersion>,
    libraries: Vec<String>,
    hotkey: Option<String>,
}

/// A deleted prompt as the "Recently deleted" list shows it.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DeletedPrompt {
    pub id: String,
    pub text: String,
    pub category: String,
    pub is_favorite: bool,
    pub versions: usize,
    pub deleted_at: DateTime<Utc>,
}

/// Switches context and inject method while `app` is the frontmost application.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppContext {
    pub app: String,
    pub context_id: String,
    /// "paste", "type" or "clipboard"; validated by the desktop app.
    pub method: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Library {
    pub id: String,
    pub name: String,
    pub owner_id: String,
    pub description: Option<String>,
}

/// A snippet captured from the system clipboard.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InboxItem {
    pub id: String,
    pub text: String,
    pub source_app: Option<String>,
    pub created_at: String,
    pub last_seen: String,
    pub deleted_at: Option<String>,
    /// PNG file name (in the Inbox images folder) when the clip is a picture; `text` is then its label.
    pub image: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[allow(dead_code)]
pub struct LibraryPrompt {
    pub id: String,
    pub library_id: String,
    pub prompt_id: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Experiment {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ExperimentVariant {
    pub id: String,
    pub experiment_id: String,
    pub text: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ExperimentLog {
    pub id: String,
    pub variant_id: String,
    pub result: String,
    pub timestamp: DateTime<Utc>,
}

/// The category of a pinned clip, which is a favourite prompt.
pub const PIN_CATEGORY: &str = "Pinned";

/// A prompt made now, in Default Context.
fn new_prompt(text: String, category: &str, is_favorite: bool) -> Prompt {
    let now = Utc::now();
    Prompt {
        id: uuid::Uuid::new_v4().to_string(),
        user_id: "local".into(),
        text,
        category: category.into(),
        context_id: "default".into(),
        created_at: now,
        updated_at: now,
        is_favorite,
        last_used: None,
    }
}

pub fn is_pin(p: &Prompt) -> bool {
    p.category == PIN_CATEGORY && p.is_favorite
}

/// Creates `dir` if needed; on macOS and Linux only its owner may open it (mode 0700), even if it existed before.
pub fn create_private_dir(dir: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    restrict(dir, 0o700)
}

/// Creates `file` empty if it is missing, without truncating it; on macOS and Linux only its owner may read or
/// write it (mode 0600). Done before SQLite opens the file, so it is never readable by others, not even briefly.
fn create_private_file(file: &std::path::Path) -> std::io::Result<()> {
    match std::fs::metadata(file) {
        // A file that is there is not opened: closing it again would drop the locks that SQLite holds on it
        // for another connection of this process, and two processes could then write at once.
        Ok(m) if m.permissions().readonly() => return Err(std::io::ErrorKind::PermissionDenied.into()),
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let mut options = std::fs::OpenOptions::new();
            options.create(true).append(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
            options.open(file)?;
        }
        Err(e) => return Err(e),
    }
    restrict(file, 0o600)
}

#[cfg(unix)]
fn restrict(path: &std::path::Path, mode: u32) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
}

/// Windows keeps the default access list of the user's AppData folder.
#[cfg(not(unix))]
fn restrict(_path: &std::path::Path, _mode: u32) -> std::io::Result<()> {
    Ok(())
}

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn default_db_path() -> Result<std::path::PathBuf> {
        // The same folder as Tauri's app_data_dir: data_dir() is Roaming AppData on Windows,
        // ~/Library/Application Support on macOS and ~/.local/share on Linux.
        let app_dir = dirs_next::data_dir()
            .map(|p| p.join("com.promptpro.dev"))
            .ok_or_else(|| anyhow::anyhow!("Failed to determine app data directory"))?;

        create_private_dir(&app_dir)?;
        Ok(app_dir.join("promptpro.db"))
    }

    /// Where the app keeps its library, without creating anything: the folder may not exist yet.
    pub fn default_db_location() -> Result<std::path::PathBuf> {
        dirs_next::data_dir()
            .map(|p| p.join("com.promptpro.dev").join("promptpro.db"))
            .ok_or_else(|| anyhow::anyhow!("Failed to determine app data directory"))
    }

    /// Opens an existing library for reading only. Nothing is created, no table is added and
    /// SQLite refuses every write, so the file is left exactly as it was. While the app is
    /// writing, a read waits up to five seconds for it.
    pub fn open_read_only(db_path: &std::path::Path) -> Result<Self> {
        use rusqlite::OpenFlags;
        if !db_path.is_file() {
            return Err(anyhow::anyhow!("no library at {}", db_path.display()));
        }
        let conn = Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        Ok(Self { conn })
    }

    /// How long this connection waits for another program that has the library locked.
    pub fn set_patience(&self, time: std::time::Duration) -> Result<()> {
        Ok(self.conn.busy_timeout(time)?)
    }

    /// A number that moves when another connection, in this program or another, changes the library.
    pub fn data_version(&self) -> Result<i64> {
        Ok(self.conn.query_row("PRAGMA data_version", [], |row| row.get(0))?)
    }

    pub fn init_tables(conn: &Connection) -> Result<()> {
        // Create tables if they don't exist
        conn.execute(
            "CREATE TABLE IF NOT EXISTS contexts (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                user_id TEXT NOT NULL
            )",
            [],
        )?;

        conn.execute(
            "INSERT OR IGNORE INTO contexts (id, name, user_id) VALUES ('default', 'Default Context', 'local')",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS prompts (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                text TEXT NOT NULL,
                category TEXT NOT NULL,
                context_id TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                is_favorite BOOLEAN DEFAULT 0,
                last_used DATETIME,
                FOREIGN KEY (context_id) REFERENCES contexts(id)
            )",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS prompt_versions (
                id TEXT PRIMARY KEY,
                prompt_id TEXT NOT NULL,
                version_number INTEGER NOT NULL,
                content TEXT NOT NULL,
                notes TEXT,
                timestamp DATETIME NOT NULL,
                FOREIGN KEY (prompt_id) REFERENCES prompts(id)
            )",
            [],
        )?;

        // The app, the extension helper, file sync and import all overwrite prompts, so the database itself
        // keeps the text they replace: 50 per prompt, besides the checkpoints made by hand. Of more than 50, the
        // one that was in use for the shortest time goes, never the first or the newest 10. So many edits made in
        // a row by a program thin out among themselves and leave the texts from before.
        const KEEP_TEXT: &str = "CREATE TRIGGER keep_replaced_text BEFORE UPDATE OF text ON prompts
             WHEN OLD.text IS NOT NEW.text AND OLD.text IS NOT (
                SELECT content FROM prompt_versions WHERE prompt_id = OLD.id ORDER BY version_number DESC LIMIT 1)
             BEGIN
                INSERT INTO prompt_versions (id, prompt_id, version_number, content, notes, timestamp)
                VALUES ('auto-' || lower(hex(randomblob(16))), OLD.id,
                    (SELECT COALESCE(MAX(version_number), 0) + 1 FROM prompt_versions WHERE prompt_id = OLD.id),
                    OLD.text, 'Saved automatically', strftime('%Y-%m-%d %H:%M:%f+00:00', 'now'));
                DELETE FROM prompt_versions WHERE id IN (
                    SELECT id FROM (
                        SELECT id, version_number,
                            julianday(timestamp) - LAG(julianday(timestamp)) OVER (ORDER BY version_number) AS in_use,
                            ROW_NUMBER() OVER (ORDER BY version_number DESC) AS place, COUNT(*) OVER () AS kept
                        FROM prompt_versions WHERE prompt_id = OLD.id AND id LIKE 'auto-%')
                    WHERE kept > 50 AND place > 10 AND in_use IS NOT NULL
                    ORDER BY in_use, version_number LIMIT 1);
             END";
        let current: Option<String> = conn
            .query_row("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'keep_replaced_text'", [], |row| row.get(0))
            .optional()?;
        // An older version drops the oldest text instead. It leaves this trigger alone when it finds it.
        if current.as_deref() != Some(KEEP_TEXT) {
            conn.execute_batch(&format!("BEGIN IMMEDIATE; DROP TRIGGER IF EXISTS keep_replaced_text; {KEEP_TEXT}; COMMIT;"))?;
        }

        conn.execute(
            "CREATE TABLE IF NOT EXISTS libraries (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                owner_id TEXT NOT NULL,
                description TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                encryption_key TEXT
            )",
            [],
        )?;
        let has_description: bool = conn
            .prepare("SELECT 1 FROM pragma_table_info('libraries') WHERE name = 'description'")?
            .exists([])?;
        if !has_description {
            conn.execute("ALTER TABLE libraries ADD COLUMN description TEXT", [])?;
        }

        conn.execute(
            "CREATE TABLE IF NOT EXISTS shared_libraries (
                library_id TEXT NOT NULL,
                shared_with TEXT NOT NULL,
                permission TEXT NOT NULL,
                encryption_key TEXT,
                PRIMARY KEY (library_id, shared_with),
                FOREIGN KEY (library_id) REFERENCES libraries(id)
            )",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS library_prompts (
                id TEXT PRIMARY KEY,
                library_id TEXT NOT NULL,
                prompt_id TEXT NOT NULL,
                FOREIGN KEY (library_id) REFERENCES libraries(id),
                FOREIGN KEY (prompt_id) REFERENCES prompts(id)
            )",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS inbox (
                id TEXT PRIMARY KEY,
                text TEXT NOT NULL UNIQUE,
                source_app TEXT,
                created_at TEXT NOT NULL,
                last_seen TEXT NOT NULL,
                deleted_at TEXT
            )",
            [],
        )?;
        let has_image: bool = conn
            .prepare("SELECT 1 FROM pragma_table_info('inbox') WHERE name = 'image'")?
            .exists([])?;
        if !has_image {
            conn.execute("ALTER TABLE inbox ADD COLUMN image TEXT", [])?;
        }

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS experiments (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS experiment_variants (
                id TEXT PRIMARY KEY,
                experiment_id TEXT NOT NULL REFERENCES experiments(id),
                text TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS experiment_logs (
                id TEXT PRIMARY KEY,
                variant_id TEXT NOT NULL REFERENCES experiment_variants(id),
                result TEXT NOT NULL,
                timestamp TEXT NOT NULL
            );",
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS comparisons (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, data TEXT NOT NULL)",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS prompt_hotkeys (
                prompt_id TEXT PRIMARY KEY,
                accelerator TEXT NOT NULL UNIQUE,
                FOREIGN KEY (prompt_id) REFERENCES prompts(id)
            )",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS deleted_prompts (id TEXT PRIMARY KEY, deleted_at TEXT NOT NULL, data TEXT NOT NULL)",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS app_contexts (
                app TEXT PRIMARY KEY COLLATE NOCASE,
                context_id TEXT NOT NULL,
                method TEXT NOT NULL,
                FOREIGN KEY (context_id) REFERENCES contexts(id)
            )",
            [],
        )?;

        Ok(())
    }

    /// Records a captured snippet. Copying the same text again moves it back to the top
    /// (and out of the trash) instead of adding a duplicate.
    pub fn capture_inbox(&self, text: &str, source_app: Option<&str>) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO inbox (id, text, source_app, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?4)
             ON CONFLICT(text) DO UPDATE SET last_seen = excluded.last_seen,
                 source_app = excluded.source_app, deleted_at = NULL",
            params![uuid::Uuid::new_v4().to_string(), text, source_app, now],
        )?;
        Ok(())
    }

    /// Records a captured picture: `label` is its unique, readable text; `image` the PNG file name.
    pub fn capture_inbox_image(&self, label: &str, image: &str, source_app: Option<&str>) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO inbox (id, text, source_app, created_at, last_seen, image) VALUES (?1, ?2, ?3, ?4, ?4, ?5)
             ON CONFLICT(text) DO UPDATE SET last_seen = excluded.last_seen,
                 source_app = excluded.source_app, deleted_at = NULL, image = excluded.image",
            params![uuid::Uuid::new_v4().to_string(), label, source_app, now, image],
        )?;
        Ok(())
    }

    /// Image files still referenced by an Inbox item (live or in the trash).
    pub fn inbox_image_files(&self) -> Result<std::collections::HashSet<String>> {
        let mut stmt = self.conn.prepare("SELECT image FROM inbox WHERE image IS NOT NULL")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.collect::<Result<_, _>>().map_err(Into::into)
    }

    /// Live items (newest first), or the trash (most recently deleted first).
    pub fn list_inbox(&self, trash: bool, limit: i64) -> Result<Vec<InboxItem>> {
        let sql = if trash {
            "SELECT id, text, source_app, created_at, last_seen, deleted_at, image FROM inbox
             WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, rowid DESC LIMIT ?1"
        } else {
            "SELECT id, text, source_app, created_at, last_seen, deleted_at, image FROM inbox
             WHERE deleted_at IS NULL ORDER BY last_seen DESC, rowid DESC LIMIT ?1"
        };
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map(params![limit], |row| {
            Ok(InboxItem {
                id: row.get(0)?,
                text: row.get(1)?,
                source_app: row.get(2)?,
                created_at: row.get(3)?,
                last_seen: row.get(4)?,
                deleted_at: row.get(5)?,
                image: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn get_inbox_item(&self, id: &str) -> Result<Option<InboxItem>> {
        let mut items = self.list_inbox(false, i64::MAX)?;
        items.extend(self.list_inbox(true, i64::MAX)?);
        Ok(items.into_iter().find(|i| i.id == id))
    }

    /// Saves a text item as a new prompt, in the category Inbox if `category` is blank. The item stays where it is.
    pub fn save_inbox_item(&self, id: &str, category: &str) -> Result<Prompt> {
        let item = self.get_inbox_item(id)?.ok_or_else(|| anyhow::anyhow!("inbox item {id} not found"))?;
        anyhow::ensure!(item.image.is_none(), "Pictures can't be saved as prompts yet; paste them from the Inbox or the Command Deck.");
        let category = Some(category.trim()).filter(|c| !c.is_empty()).unwrap_or("Inbox");
        let prompt = new_prompt(item.text, category, false);
        self.create_prompt(&prompt)?;
        Ok(prompt)
    }

    /// Moves an item to the trash (`true`) or restores it (`false`). Errors if the id is unknown.
    pub fn set_inbox_deleted(&self, id: &str, deleted: bool) -> Result<()> {
        let at = deleted.then(|| chrono::Utc::now().to_rfc3339());
        let n = self.conn.execute("UPDATE inbox SET deleted_at = ?1 WHERE id = ?2", params![at, id])?;
        anyhow::ensure!(n == 1, "inbox item {id} not found");
        Ok(())
    }

    pub fn empty_inbox_trash(&self) -> Result<usize> {
        Ok(self.conn.execute("DELETE FROM inbox WHERE deleted_at IS NOT NULL", [])?)
    }

    /// Keeps at most `max_live` live items (overflow goes to the trash, oldest first) and
    /// `max_trash` trashed items (overflow is deleted).
    pub fn trim_inbox(&self, max_live: i64, max_trash: i64) -> Result<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "UPDATE inbox SET deleted_at = ?1 WHERE deleted_at IS NULL AND id NOT IN
             (SELECT id FROM inbox WHERE deleted_at IS NULL ORDER BY last_seen DESC, rowid DESC LIMIT ?2)",
            params![now, max_live],
        )?;
        self.conn.execute(
            "DELETE FROM inbox WHERE deleted_at IS NOT NULL AND id NOT IN
             (SELECT id FROM inbox WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, rowid DESC LIMIT ?1)",
            params![max_trash],
        )?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let mut stmt = self.conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        Ok(match rows.next()? {
            Some(row) => Some(row.get(0)?),
            None => None,
        })
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn remove_setting(&self, key: &str) -> Result<()> {
        self.conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
        Ok(())
    }

    /// The theme shared by the app, the extension's side panel and its DevTools tab; none until one is chosen.
    pub fn get_theme(&self) -> Result<Option<String>> {
        self.get_setting("theme")
    }

    pub fn set_theme(&self, theme: &str) -> Result<()> {
        anyhow::ensure!(matches!(theme, "system" | "light" | "dark"), "The theme is system, light or dark");
        self.set_setting("theme", theme)
    }

    /// The setting that holds the hotkey adding the clipboard to the clip queue; empty when it is off.
    pub const CLIP_QUEUE_HOTKEY: &'static str = "clip_queue_hotkey";

    /// All per-prompt global hotkeys as (prompt_id, accelerator).
    pub fn get_prompt_hotkeys(&self) -> Result<Vec<(String, String)>> {
        let mut stmt = self.conn.prepare("SELECT prompt_id, accelerator FROM prompt_hotkeys ORDER BY accelerator")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    /// Sets or clears (None) a prompt's hotkey. Fails if another prompt already uses the accelerator.
    pub fn set_prompt_hotkey(&self, prompt_id: &str, accelerator: Option<&str>) -> Result<()> {
        match accelerator {
            Some(acc) => self.conn.execute(
                "INSERT INTO prompt_hotkeys (prompt_id, accelerator) VALUES (?1, ?2)
                 ON CONFLICT(prompt_id) DO UPDATE SET accelerator = excluded.accelerator",
                params![prompt_id, acc],
            )?,
            None => self.conn.execute("DELETE FROM prompt_hotkeys WHERE prompt_id = ?", params![prompt_id])?,
        };
        Ok(())
    }

    pub fn get_app_contexts(&self) -> Result<Vec<AppContext>> {
        let mut stmt = self.conn.prepare("SELECT app, context_id, method FROM app_contexts ORDER BY app COLLATE NOCASE")?;
        let rows = stmt.query_map([], |r| Ok(AppContext { app: r.get(0)?, context_id: r.get(1)?, method: r.get(2)? }))?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    /// The rule for an app, matched case-insensitively and ignoring surrounding spaces.
    pub fn find_app_context(&self, app: &str) -> Result<Option<AppContext>> {
        self.conn
            .query_row(
                "SELECT app, context_id, method FROM app_contexts WHERE app = ?1 COLLATE NOCASE",
                params![app.trim()],
                |r| Ok(AppContext { app: r.get(0)?, context_id: r.get(1)?, method: r.get(2)? }),
            )
            .optional()
            .map_err(Into::into)
    }

    /// Adds or replaces the rule for `rule.app` (one rule per app, case-insensitive).
    pub fn set_app_context(&self, rule: &AppContext) -> Result<()> {
        self.conn.execute(
            "INSERT INTO app_contexts (app, context_id, method) VALUES (?1, ?2, ?3)
             ON CONFLICT(app) DO UPDATE SET app = excluded.app, context_id = excluded.context_id, method = excluded.method",
            params![rule.app.trim(), rule.context_id, rule.method],
        )?;
        Ok(())
    }

    pub fn delete_app_context(&self, app: &str) -> Result<bool> {
        Ok(self.conn.execute("DELETE FROM app_contexts WHERE app = ?1 COLLATE NOCASE", params![app.trim()])? > 0)
    }

    /// Opens (or creates) the database at `db_path`; on macOS and Linux only its owner may read or write the file.
    pub fn from_path(db_path: std::path::PathBuf) -> Result<Self> {
        Self::from_path_within(db_path, std::time::Duration::from_secs(5))
    }

    /// Like `from_path`, for a caller that waits at most `patience` for a program that has the library locked.
    pub fn from_path_within(db_path: std::path::PathBuf, patience: std::time::Duration) -> Result<Self> {
        create_private_file(&db_path)?;
        let conn = Connection::open(db_path)?;
        conn.busy_timeout(patience)?;
        Self::init_tables(&conn)?;
        Ok(Self { conn })
    }

    pub fn open_default() -> Result<Self> {
        let db_path = Self::default_db_path()?;
        Self::from_path(db_path)
    }

    pub fn new(app_handle: &AppHandle) -> Result<Self> {
        let app_dir = app_handle
            .path_resolver()
            .app_data_dir()
            .or_else(|| Self::default_db_path().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())))
            .ok_or_else(|| anyhow::anyhow!("Failed to get app data directory"))?;
        create_private_dir(&app_dir)?;

        let db_path = app_dir.join("promptpro.db");
        Self::from_path(db_path)
    }

    /// Writes a consistent copy of the whole database to `path`, which must not exist yet.
    /// Like the database itself, the copy is readable only by its owner on macOS and Linux, from its first byte.
    pub fn vacuum_into(&self, path: &std::path::Path) -> Result<()> {
        anyhow::ensure!(!path.exists(), "{} already exists", path.display());
        create_private_file(path)?; // SQLite accepts an empty file
        self.conn.execute("VACUUM INTO ?1", params![path.to_string_lossy()])?;
        Ok(())
    }

    pub fn add_comparison(&self, comparison: &Comparison) -> Result<String> {
        let id = uuid::Uuid::new_v4().to_string();
        self.conn.execute(
            "INSERT INTO comparisons (id, created_at, data) VALUES (?1, ?2, ?3)",
            params![id, chrono::Utc::now(), serde_json::to_string(comparison)?],
        )?;
        Ok(id)
    }

    /// Saved comparisons, newest first, as a page may see them.
    pub fn get_comparisons(&self) -> Result<Vec<ComparisonView>> {
        let mut stmt = self.conn.prepare("SELECT id, created_at, data FROM comparisons ORDER BY created_at DESC")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, DateTime<Utc>>(1)?, r.get::<_, String>(2)?)))?;
        rows.map(|row| {
            let (id, at, data) = row?;
            Ok(serde_json::from_str::<Comparison>(&data)?.view(id, at))
        })
        .collect()
    }

    pub fn choose_answer(&self, id: &str, round: usize, choice: &str) -> Result<()> {
        self.in_transaction(true, || {
            let data: Option<String> = self.conn.query_row("SELECT data FROM comparisons WHERE id = ?1", params![id], |r| r.get(0)).optional()?;
            let mut comparison: Comparison = serde_json::from_str(&data.ok_or_else(|| anyhow::anyhow!("this comparison was deleted"))?)?;
            comparison.choose(round, choice).map_err(anyhow::Error::msg)?;
            self.conn.execute("UPDATE comparisons SET data = ?2 WHERE id = ?1", params![id, serde_json::to_string(&comparison)?])?;
            Ok(())
        })
    }

    pub fn delete_comparison(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM comparisons WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// Runs `work` as one step: when it fails, or `keep` is false, the library is as it was before.
    pub fn in_transaction<T>(&self, keep: bool, work: impl FnOnce() -> Result<T>) -> Result<T> {
        let tx = self.conn.unchecked_transaction()?;
        let done = work()?;
        if keep {
            tx.commit()?;
        } else {
            tx.rollback()?;
        }
        Ok(done)
    }

    /// Runs `work` while no other program can write, so what it reads is still true when it writes.
    /// It waits up to five seconds for another writer. An error undoes everything `work` wrote.
    pub fn write_alone<T, E: From<rusqlite::Error>>(&self, work: impl FnOnce() -> std::result::Result<T, E>) -> std::result::Result<T, E> {
        let tx = rusqlite::Transaction::new_unchecked(&self.conn, rusqlite::TransactionBehavior::Immediate)?;
        let done = work()?;
        tx.commit()?;
        Ok(done)
    }

    /// Inserts `prompt`, or overwrites the stored one only if `prompt` was edited more recently.
    pub fn upsert_prompt_if_newer(&self, prompt: &Prompt) -> Result<Upsert> {
        let stored: Option<DateTime<Utc>> = self
            .conn
            .query_row("SELECT updated_at FROM prompts WHERE id = ?1", params![prompt.id], |r| r.get(0))
            .optional()?;
        match stored {
            None => {
                self.create_prompt(prompt)?;
                Ok(Upsert::Added)
            }
            Some(at) if prompt.updated_at > at => {
                self.conn.execute(
                    "UPDATE prompts SET text = ?2, category = ?3, context_id = ?4, updated_at = ?5, is_favorite = ?6 WHERE id = ?1",
                    params![prompt.id, prompt.text, prompt.category, prompt.context_id, prompt.updated_at, prompt.is_favorite],
                )?;
                Ok(Upsert::Updated)
            }
            Some(_) => Ok(Upsert::Unchanged),
        }
    }

    pub fn get_contexts(&self) -> Result<Vec<Context>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, user_id FROM contexts ORDER BY name",
        )?;

        let contexts = stmt.query_map([], |row| {
            Ok(Context {
                id: row.get(0)?,
                name: row.get(1)?,
                user_id: row.get(2)?,
            })
        })?;

        contexts.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn create_context(&self, context: &Context) -> Result<()> {
        self.conn.execute(
            "INSERT INTO contexts (id, name, user_id) VALUES (?1, ?2, ?3)",
            params![context.id, context.name, context.user_id],
        )?;
        Ok(())
    }

    /// Whether another context already has this name, ignoring case and surrounding spaces.
    pub fn context_name_taken(&self, name: &str, except_id: Option<&str>) -> Result<bool> {
        let n: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM contexts WHERE lower(trim(name)) = lower(trim(?1)) AND id != ?2",
            params![name, except_id.unwrap_or("")],
            |r| r.get(0),
        )?;
        Ok(n > 0)
    }

    /// Renames a context; false when no context has this id.
    pub fn rename_context(&self, id: &str, name: &str) -> Result<bool> {
        Ok(self.conn.execute("UPDATE contexts SET name = ?1 WHERE id = ?2", params![name, id])? > 0)
    }

    /// Deletes a context. Its prompts and app rules move to the default context first, so nothing is
    /// lost. Returns how many prompts moved; the default context itself is never deleted.
    pub fn delete_context(&mut self, id: &str) -> Result<usize> {
        self.write_alone(|| self.delete_context_rows(id))
    }

    /// `delete_context` for a caller that is in `write_alone` already.
    pub fn delete_context_rows(&self, id: &str) -> Result<usize> {
        if id == "default" {
            return Err(anyhow::anyhow!("Default Context cannot be deleted"));
        }
        let moved = self.conn.execute("UPDATE prompts SET context_id = 'default' WHERE context_id = ?1", params![id])?;
        self.conn.execute("UPDATE app_contexts SET context_id = 'default' WHERE context_id = ?1", params![id])?;
        if self.conn.execute("DELETE FROM contexts WHERE id = ?1", params![id])? == 0 {
            return Err(anyhow::anyhow!("no context with id {}", id));
        }
        Ok(moved)
    }

    pub fn get_prompts_by_context(&self, context_id: &str) -> Result<Vec<Prompt>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, user_id, text, category, context_id, created_at, updated_at, is_favorite, last_used 
             FROM prompts 
             WHERE context_id = ?1 
             ORDER BY updated_at DESC",
        )?;

        let prompts = stmt.query_map(params![context_id], |row| {
            Ok(Prompt {
                id: row.get(0)?,
                user_id: row.get(1)?,
                text: row.get(2)?,
                category: row.get(3)?,
                context_id: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                is_favorite: row.get(7)?,
                last_used: row.get(8)?,
            })
        })?;

        prompts.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    /// Pinned clips, newest first: the order of the Pinned tab and of [PINNEDITEM=n].
    pub fn get_pins(&self) -> Result<Vec<String>> {
        let mut pinned: Vec<Prompt> = self.get_prompts()?.into_iter().filter(is_pin).collect();
        pinned.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(pinned.into_iter().map(|p| p.text).collect())
    }

    /// Pins `text` unless it is blank or already pinned. Returns whether a pin was added.
    pub fn pin(&self, text: &str) -> Result<bool> {
        if text.trim().is_empty() || self.get_pins()?.iter().any(|t| t == text) {
            return Ok(false);
        }
        self.create_prompt(&new_prompt(text.to_string(), PIN_CATEGORY, true))?;
        Ok(true)
    }

    /// Removes every pin with exactly this text, for good. Returns how many were removed.
    pub fn unpin(&self, text: &str) -> Result<usize> {
        let doomed: Vec<Prompt> = self.get_prompts()?.into_iter().filter(|p| is_pin(p) && p.text == text).collect();
        for p in &doomed {
            self.remove_prompt(&p.id)?;
        }
        Ok(doomed.len())
    }

    pub fn get_prompts(&self) -> Result<Vec<Prompt>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, user_id, text, category, context_id, created_at, updated_at, is_favorite, last_used 
             FROM prompts 
             ORDER BY updated_at DESC",
        )?;

        let prompts = stmt.query_map([], |row| {
            Ok(Prompt {
                id: row.get(0)?,
                user_id: row.get(1)?,
                text: row.get(2)?,
                category: row.get(3)?,
                context_id: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                is_favorite: row.get(7)?,
                last_used: row.get(8)?,
            })
        })?;

        prompts.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    /// Deletes a prompt, keeping a copy that can be restored for `KEEP_DELETED_DAYS`.
    pub fn delete_prompt(&self, prompt_id: &str) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        if let Some(prompt) = self.get_prompts()?.into_iter().find(|p| p.id == prompt_id) {
            let libraries = self
                .conn
                .prepare("SELECT library_id FROM library_prompts WHERE prompt_id = ?1")?
                .query_map(params![prompt_id], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            let hotkey = self.get_prompt_hotkeys()?.into_iter().find(|(id, _)| id == prompt_id).map(|(_, key)| key);
            let record = DeletedRecord { versions: self.get_prompt_versions(prompt_id)?, prompt, libraries, hotkey };
            self.conn.execute(
                "INSERT OR REPLACE INTO deleted_prompts (id, deleted_at, data) VALUES (?1, ?2, ?3)",
                params![prompt_id, Utc::now(), serde_json::to_string(&record)?],
            )?;
        }
        self.remove_rows(prompt_id)?;
        tx.commit()?;
        Ok(())
    }

    /// Deletes a prompt for good, with no copy to restore (an unpinned clip).
    pub fn remove_prompt(&self, prompt_id: &str) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        self.remove_rows(prompt_id)?;
        tx.commit()?;
        Ok(())
    }

    fn remove_rows(&self, prompt_id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM prompt_versions WHERE prompt_id = ?", params![prompt_id])?;
        self.conn.execute("DELETE FROM library_prompts WHERE prompt_id = ?", params![prompt_id])?;
        self.conn.execute("DELETE FROM prompt_hotkeys WHERE prompt_id = ?", params![prompt_id])?;
        self.conn.execute("DELETE FROM prompts WHERE id = ?", params![prompt_id])?;
        Ok(())
    }

    /// Deleted prompts that can be restored, the newest deletion first.
    pub fn list_deleted(&self) -> Result<Vec<DeletedPrompt>> {
        let mut stmt = self.conn.prepare("SELECT deleted_at, data FROM deleted_prompts ORDER BY deleted_at DESC")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, DateTime<Utc>>(0)?, r.get::<_, String>(1)?)))?;
        rows.map(|row| {
            let (deleted_at, data) = row?;
            let DeletedRecord { prompt: p, versions, .. } = serde_json::from_str(&data)?;
            Ok(DeletedPrompt { id: p.id, text: p.text, category: p.category, is_favorite: p.is_favorite, versions: versions.len(), deleted_at })
        })
        .collect()
    }

    /// Puts a deleted prompt back with its versions, libraries and hotkey. What no longer exists is
    /// left out: a deleted context becomes the default one, and a hotkey in use stays where it is.
    pub fn restore_deleted(&self, id: &str) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let data: Option<String> =
            self.conn.query_row("SELECT data FROM deleted_prompts WHERE id = ?1", params![id], |r| r.get(0)).optional()?;
        let data = data.ok_or_else(|| anyhow::anyhow!("This prompt can no longer be restored"))?;
        let DeletedRecord { mut prompt, versions, libraries, hotkey } = serde_json::from_str(&data)?;
        let clip_queue_hotkey = self.get_setting(Self::CLIP_QUEUE_HOTKEY)?;
        if self.get_prompts()?.iter().any(|p| p.id == id) {
            return Err(anyhow::anyhow!("This prompt is already in your library"));
        }
        if !self.get_contexts()?.iter().any(|c| c.id == prompt.context_id) {
            prompt.context_id = "default".into();
        }
        self.create_prompt(&prompt)?;
        for version in &versions {
            self.create_prompt_version(version)?;
        }
        let known: Vec<String> = self.get_libraries()?.into_iter().map(|l| l.id).collect();
        for library in libraries.iter().filter(|l| known.contains(l)) {
            self.add_prompt_to_library(library, id)?;
        }
        if let Some(key) = hotkey.filter(|k| clip_queue_hotkey.as_ref() != Some(k)) {
            self.conn.execute("INSERT OR IGNORE INTO prompt_hotkeys (prompt_id, accelerator) VALUES (?1, ?2)", params![id, key])?;
        }
        self.conn.execute("DELETE FROM deleted_prompts WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(())
    }

    /// Removes one deleted prompt for good, or all of them. Returns how many were removed.
    pub fn purge_deleted(&self, id: Option<&str>) -> Result<usize> {
        Ok(self.conn.execute("DELETE FROM deleted_prompts WHERE ?1 IS NULL OR id = ?1", params![id])?)
    }

    /// Removes prompts deleted more than `KEEP_DELETED_DAYS` before `now`.
    pub fn purge_expired(&self, now: DateTime<Utc>) -> Result<usize> {
        let limit = now - chrono::Duration::days(KEEP_DELETED_DAYS);
        Ok(self.conn.execute("DELETE FROM deleted_prompts WHERE deleted_at < ?1", params![limit])?)
    }

    pub fn create_prompt(&self, prompt: &Prompt) -> Result<()> {
        self.conn.execute(
            "INSERT INTO prompts (id, user_id, text, category, context_id, created_at, updated_at, is_favorite, last_used)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                prompt.id,
                prompt.user_id,
                prompt.text,
                prompt.category,
                prompt.context_id,
                prompt.created_at,
                prompt.updated_at,
                prompt.is_favorite,
                prompt.last_used,
            ],
        )?;
        Ok(())
    }

    pub fn update_prompt(&self, prompt: &Prompt) -> Result<()> {
        self.conn.execute(
            "UPDATE prompts 
             SET text = ?1, category = ?2, context_id = ?3, updated_at = ?4 
             WHERE id = ?5",
            params![
                prompt.text,
                prompt.category,
                prompt.context_id,
                prompt.updated_at,
                prompt.id,
            ],
        )?;
        Ok(())
    }

    pub fn get_prompt_versions(&self, prompt_id: &str) -> Result<Vec<PromptVersion>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, prompt_id, version_number, content, notes, timestamp 
             FROM prompt_versions 
             WHERE prompt_id = ?1 
             ORDER BY version_number DESC",
        )?;

        let versions = stmt.query_map(params![prompt_id], |row| {
            Ok(PromptVersion {
                id: row.get(0)?,
                prompt_id: row.get(1)?,
                version_number: row.get(2)?,
                content: row.get(3)?,
                notes: row.get(4)?,
                timestamp: row.get(5)?,
            })
        })?;

        versions.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn create_prompt_version(&self, version: &PromptVersion) -> Result<()> {
        self.conn.execute(
            "INSERT INTO prompt_versions (id, prompt_id, version_number, content, notes, timestamp) 
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                version.id,
                version.prompt_id,
                version.version_number,
                version.content,
                version.notes,
                version.timestamp,
            ],
        )?;
        Ok(())
    }

    /// Saves `content` as a version of the prompt that is never dropped, with an optional note.
    pub fn checkpoint(&self, prompt_id: &str, content: &str, notes: Option<String>) -> Result<PromptVersion> {
        let version = PromptVersion {
            id: uuid::Uuid::new_v4().to_string(),
            prompt_id: prompt_id.to_string(),
            version_number: self.get_latest_version_number(prompt_id)? + 1,
            content: content.to_string(),
            notes,
            timestamp: Utc::now(),
        };
        self.create_prompt_version(&version)?;
        Ok(version)
    }

    pub fn get_latest_version_number(&self, prompt_id: &str) -> Result<i32> {
        let mut stmt = self.conn.prepare(
            "SELECT MAX(version_number) FROM prompt_versions WHERE prompt_id = ?1",
        )?;
        // MAX over no rows is NULL: a prompt without checkpoints is at version 0.
        let version_number: Option<i32> = stmt.query_row(params![prompt_id], |row| row.get(0))?;
        Ok(version_number.unwrap_or(0))
    }

    pub fn get_version_comparison(
        &self,
        prompt_id: &str,
        old_version_id: &str,
        new_version_id: &str,
    ) -> Result<VersionComparison> {
        let mut stmt = self.conn.prepare(
            "SELECT id, prompt_id, version_number, content, notes, timestamp 
             FROM prompt_versions 
             WHERE prompt_id = ?1 AND id IN (?2, ?3)",
        )?;

        let versions = stmt.query_map(params![prompt_id, old_version_id, new_version_id], |row| {
            Ok(PromptVersion {
                id: row.get(0)?,
                prompt_id: row.get(1)?,
                version_number: row.get(2)?,
                content: row.get(3)?,
                notes: row.get(4)?,
                timestamp: row.get(5)?,
            })
        })?;

        let versions: Vec<PromptVersion> = versions.collect::<Result<Vec<_>, _>>()?;
        if versions.len() != 2 {
            return Err(anyhow::anyhow!("Failed to find both versions"));
        }

        let (old_version, new_version) = if versions[0].version_number < versions[1].version_number {
            (&versions[0], &versions[1])
        } else {
            (&versions[1], &versions[0])
        };

        let diff = compute_diff(&old_version.content, &new_version.content);

        Ok(VersionComparison {
            old_version: old_version.clone(),
            new_version: new_version.clone(),
            diff,
        })
    }

    pub fn get_libraries(&self) -> Result<Vec<Library>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, owner_id, description FROM libraries ORDER BY name",
        )?;

        let libraries = stmt.query_map([], |row| {
            Ok(Library {
                id: row.get(0)?,
                name: row.get(1)?,
                owner_id: row.get(2)?,
                description: row.get(3)?,
            })
        })?;

        libraries.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn create_library(&self, library: &Library) -> Result<()> {
        self.conn.execute(
            "INSERT INTO libraries (id, name, owner_id, description) VALUES (?1, ?2, ?3, ?4)",
            params![library.id, library.name, library.owner_id, library.description],
        )?;
        Ok(())
    }

    pub fn get_library_prompts(&self, library_id: &str) -> Result<Vec<Prompt>> {
        let mut stmt = self.conn.prepare(
            "SELECT p.id, p.user_id, p.text, p.category, p.context_id, p.created_at, p.updated_at, p.is_favorite, p.last_used 
             FROM prompts p
             INNER JOIN library_prompts lp ON p.id = lp.prompt_id
             WHERE lp.library_id = ?1
             ORDER BY p.updated_at DESC",
        )?;

        let prompts = stmt.query_map(params![library_id], |row| {
            Ok(Prompt {
                id: row.get(0)?,
                user_id: row.get(1)?,
                text: row.get(2)?,
                category: row.get(3)?,
                context_id: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                is_favorite: row.get(7)?,
                last_used: row.get(8)?,
            })
        })?;

        prompts.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    /// Puts a prompt in a library; false when it already was there.
    pub fn add_prompt_to_library(&self, library_id: &str, prompt_id: &str) -> Result<bool> {
        let added = self.conn.execute(
            "INSERT INTO library_prompts (id, library_id, prompt_id) SELECT ?1, ?2, ?3
             WHERE NOT EXISTS (SELECT 1 FROM library_prompts WHERE library_id = ?2 AND prompt_id = ?3)",
            params![Uuid::new_v4().to_string(), library_id, prompt_id],
        )?;
        Ok(added > 0)
    }

    /// The ids of the prompts in a library.
    pub fn library_prompt_ids(&self, library_id: &str) -> Result<std::collections::BTreeSet<String>> {
        let mut stmt = self.conn.prepare("SELECT prompt_id FROM library_prompts WHERE library_id = ?1")?;
        let ids = stmt.query_map(params![library_id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
        Ok(ids)
    }

    pub fn remove_prompt_from_library(&self, library_id: &str, prompt_id: &str) -> Result<()> {
        self.conn.execute(
            "DELETE FROM library_prompts WHERE library_id = ?1 AND prompt_id = ?2",
            params![library_id, prompt_id],
        )?;
        Ok(())
    }

    pub fn share_library(
        &self,
        library_id: &str,
        shared_with: &str,
        permission: &str,
    ) -> Result<()> {
        let conn = &self.conn;
        conn.execute(
            "INSERT INTO shared_libraries (id, library_id, shared_with, permission) VALUES (?, ?, ?, ?)",
            params![
                Uuid::new_v4().to_string(),
                library_id,
                shared_with,
                permission
            ],
        )?;
        Ok(())
    }

    pub fn revoke_library_access(
        &self,
        library_id: &str,
        shared_with: &str,
    ) -> Result<()> {
        let conn = &self.conn;
        conn.execute(
            "DELETE FROM shared_libraries WHERE library_id = ? AND shared_with = ?",
            params![library_id, shared_with],
        )?;
        Ok(())
    }

    pub fn get_shared_libraries(&self, user_id: &str) -> Result<Vec<Library>> {
        let conn = &self.conn;
        let mut stmt = conn.prepare(
            "SELECT l.* FROM libraries l
            INNER JOIN shared_libraries sl ON l.id = sl.library_id
            WHERE sl.shared_with = ?"
        )?;
        
        let libraries = stmt.query_map(params![user_id], |row| {
            Ok(Library {
                id: row.get(0)?,
                name: row.get(1)?,
                owner_id: row.get(2)?,
                description: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

        Ok(libraries)
    }

    pub fn get_library_permission(
        &self,
        library_id: &str,
        user_id: &str,
    ) -> Result<Option<String>> {
        let conn = &self.conn;
        let mut stmt = conn.prepare(
            "SELECT permission FROM shared_libraries
            WHERE library_id = ? AND shared_with = ?"
        )?;
        
        let permission = stmt.query_row(params![library_id, user_id], |row| {
            row.get::<_, String>(0)
        }).optional()?;

        Ok(permission)
    }

    pub fn get_last_used_prompt(&self) -> Result<Option<Prompt>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, user_id, text, category, context_id, created_at, updated_at, is_favorite, last_used 
             FROM prompts 
             ORDER BY COALESCE(last_used, updated_at) DESC 
             LIMIT 1"
        )?;

        let prompt = stmt.query_row([], |row| {
            Ok(Prompt {
                id: row.get(0)?,
                user_id: row.get(1)?,
                text: row.get(2)?,
                category: row.get(3)?,
                context_id: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                is_favorite: row.get(7)?,
                last_used: row.get(8)?,
            })
        }).optional()?;

        Ok(prompt)
    }

    pub fn create_experiment(&self, experiment: &Experiment) -> Result<()> {
        self.conn.execute(
            "INSERT INTO experiments (id, name, description, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                experiment.id,
                experiment.name,
                experiment.description,
                experiment.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_experiments(&self) -> Result<Vec<Experiment>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, description, created_at FROM experiments ORDER BY created_at DESC",
        )?;

        let experiments = stmt.query_map([], |row| {
            Ok(Experiment {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?;

        experiments.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn add_variant_to_experiment(
        &self,
        experiment_id: &str,
        text: &str,
    ) -> Result<ExperimentVariant> {
        let variant = ExperimentVariant {
            id: Uuid::new_v4().to_string(),
            experiment_id: experiment_id.to_string(),
            text: text.to_string(),
            created_at: Utc::now(),
        };
        self.conn.execute(
            "INSERT INTO experiment_variants (id, experiment_id, text, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![variant.id, variant.experiment_id, variant.text, variant.created_at],
        )?;
        Ok(variant)
    }

    pub fn get_experiment_variants(&self, experiment_id: &str) -> Result<Vec<ExperimentVariant>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, experiment_id, text, created_at FROM experiment_variants WHERE experiment_id = ?1 ORDER BY created_at",
        )?;

        let variants = stmt.query_map(params![experiment_id], |row| {
            Ok(ExperimentVariant {
                id: row.get(0)?,
                experiment_id: row.get(1)?,
                text: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?;

        variants.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn log_experiment_result(&self, log: &ExperimentLog) -> Result<()> {
        self.conn.execute(
            "INSERT INTO experiment_logs (id, variant_id, result, timestamp) VALUES (?1, ?2, ?3, ?4)",
            params![log.id, log.variant_id, log.result, log.timestamp],
        )?;
        Ok(())
    }

    pub fn get_experiment_results(&self, experiment_id: &str) -> Result<Vec<ExperimentLog>> {
        let mut stmt = self.conn.prepare(
            "SELECT l.id, l.variant_id, l.result, l.timestamp 
             FROM experiment_logs l
             INNER JOIN experiment_variants v ON l.variant_id = v.id
             WHERE v.experiment_id = ?1
             ORDER BY l.timestamp DESC",
        )?;

        let logs = stmt.query_map(params![experiment_id], |row| {
            Ok(ExperimentLog {
                id: row.get(0)?,
                variant_id: row.get(1)?,
                result: row.get(2)?,
                timestamp: row.get(3)?,
            })
        })?;

        logs.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    /// Result counts per variant: (variant_id, result, count), variants in creation order.
    pub fn get_experiment_stats(&self, experiment_id: &str) -> Result<Vec<(String, String, i32)>> {
        let mut stmt = self.conn.prepare(
            "SELECT v.id, l.result, COUNT(*) as count
             FROM experiment_logs l
             INNER JOIN experiment_variants v ON l.variant_id = v.id
             WHERE v.experiment_id = ?1
             GROUP BY v.id, l.result
             ORDER BY v.created_at, v.id, count DESC, l.result",
        )?;

        let stats = stmt.query_map(params![experiment_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, i32>(2)?))
        })?;

        stats.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn get_library_permissions(&self) -> Result<HashMap<String, String>> {
        let conn = &self.conn;
        let mut permissions = HashMap::new();

        // Get all libraries
        let mut stmt = conn.prepare("SELECT id, owner_id FROM libraries")?;
        let libraries = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;

        for library in libraries {
            let (id, _owner_id) = library?;
            permissions.insert(id.clone(), "owner".to_string());

            // Get shared permissions
            let mut shared_stmt = conn.prepare(
                "SELECT shared_with, permission FROM shared_libraries WHERE library_id = ?"
            )?;
            let shared = shared_stmt.query_map(params![id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?;

            for shared_result in shared {
                let (shared_with, permission) = shared_result?;
                permissions.insert(format!("{}:{}", id, shared_with), permission);
            }
        }

        Ok(permissions)
    }

    pub fn store_library_encryption_key(&self, library_id: &str, key: &[u8]) -> Result<()> {
        let key_str = BASE64.encode(key);
        self.conn.execute(
            "UPDATE libraries SET encryption_key = ? WHERE id = ?",
            params![key_str, library_id],
        )?;
        Ok(())
    }

    pub fn get_library_encryption_key(&self, library_id: &str) -> Result<Option<Vec<u8>>> {
        let key_str: Option<String> = self.conn.query_row(
            "SELECT encryption_key FROM libraries WHERE id = ?",
            params![library_id],
            |row| row.get(0),
        ).optional()?;

        Ok(key_str.map(|s| BASE64.decode(s).unwrap()))
    }

    pub fn store_shared_library_encryption_key(
        &self,
        library_id: &str,
        shared_with: &str,
        key: &[u8],
    ) -> Result<()> {
        let key_str = BASE64.encode(key);
        self.conn.execute(
            "UPDATE shared_libraries SET encryption_key = ? WHERE library_id = ? AND shared_with = ?",
            params![key_str, library_id, shared_with],
        )?;
        Ok(())
    }

    pub fn get_shared_library_encryption_key(
        &self,
        library_id: &str,
        shared_with: &str,
    ) -> Result<Option<Vec<u8>>> {
        let key_str: Option<String> = self.conn.query_row(
            "SELECT encryption_key FROM shared_libraries WHERE library_id = ? AND shared_with = ?",
            params![library_id, shared_with],
            |row| row.get(0),
        ).optional()?;

        Ok(key_str.map(|s| BASE64.decode(s).unwrap()))
    }

    pub fn update_last_used(&self, prompt_id: &str) -> Result<()> {
        let conn = &self.conn;
        conn.execute(
            "UPDATE prompts SET last_used = CURRENT_TIMESTAMP WHERE id = ?",
            params![prompt_id],
        )?;
        Ok(())
    }

    pub fn get_recent_prompts(&self, limit: i64) -> Result<Vec<Prompt>> {
        let conn = &self.conn;
        let mut stmt = conn.prepare(
            "SELECT id, user_id, text, category, context_id, created_at, updated_at, is_favorite, last_used
            FROM prompts
            WHERE last_used IS NOT NULL
            ORDER BY last_used DESC
            LIMIT ?"
        )?;
        
        let prompts = stmt.query_map(params![limit], |row| {
            Ok(Prompt {
                id: row.get(0)?,
                user_id: row.get(1)?,
                text: row.get(2)?,
                category: row.get(3)?,
                context_id: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                is_favorite: row.get(7)?,
                last_used: row.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

        Ok(prompts)
    }

    pub fn get_favorite_prompts(&self) -> Result<Vec<Prompt>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, user_id, text, category, context_id, created_at, updated_at, is_favorite, last_used 
             FROM prompts 
             WHERE is_favorite = 1 
             ORDER BY updated_at DESC"
        )?;
        
        let prompts = stmt.query_map([], |row| {
            Ok(Prompt {
                id: row.get(0)?,
                user_id: row.get(1)?,
                text: row.get(2)?,
                category: row.get(3)?,
                context_id: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
                is_favorite: row.get(7)?,
                last_used: row.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

        Ok(prompts)
    }

    pub fn toggle_favorite(&self, prompt_id: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE prompts 
             SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ?",
            params![prompt_id],
        )?;
        Ok(())
    }

    pub fn get_categories(&self) -> Result<Vec<CategoryWithPrompts>> {
        let mut stmt = self.conn.prepare(
            "SELECT DISTINCT category FROM prompts ORDER BY category"
        )?;
        
        let categories = stmt.query_map([], |row| {
            let category: String = row.get(0)?;
            Ok(category)
        })?
        .collect::<Result<Vec<_>, _>>()?;

        let mut result = Vec::new();
        for category in categories {
            let mut prompt_stmt = self.conn.prepare(
                "SELECT id, user_id, text, category, context_id, created_at, updated_at, is_favorite, last_used 
                 FROM prompts 
                 WHERE category = ? 
                 ORDER BY updated_at DESC"
            )?;

            let prompts = prompt_stmt.query_map(params![&category], |row| {
                Ok(Prompt {
                    id: row.get(0)?,
                    user_id: row.get(1)?,
                    text: row.get(2)?,
                    category: row.get(3)?,
                    context_id: row.get(4)?,
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                    is_favorite: row.get(7)?,
                    last_used: row.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

            result.push(CategoryWithPrompts {
                category,
                prompts,
            });
        }

        Ok(result)
    }
}

#[derive(Debug, Serialize)]
pub struct CategoryWithPrompts {
    pub category: String,
    pub prompts: Vec<Prompt>,
}

/// Most cells the comparison table may have; it holds 4 bytes for each.
const MAX_DIFF_CELLS: usize = 16_000_000;

/// The lines two texts share, in order, and the ones only one of them has. The longest common run of
/// lines is kept, so a line added at the top marks that line alone. Between a shared start and end,
/// texts too long to compare this way are shown as replaced.
pub fn compute_diff(old_content: &str, new_content: &str) -> Vec<DiffLine> {
    let old: Vec<&str> = old_content.split('\n').collect();
    let new: Vec<&str> = new_content.split('\n').collect();
    let old = if old_content.is_empty() { &[][..] } else { &old[..] };
    let new = if new_content.is_empty() { &[][..] } else { &new[..] };
    let line = |line_type, content: &str| DiffLine { line_type, content: content.to_string() };

    let start = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let end = old[start..].iter().rev().zip(new[start..].iter().rev()).take_while(|(a, b)| a == b).count();
    let (a, b) = (&old[start..old.len() - end], &new[start..new.len() - end]);

    let mut diff: Vec<DiffLine> = old[..start].iter().map(|l| line(DiffLineType::Unchanged, l)).collect();
    let (mut i, mut j) = (0, 0);
    let width = b.len() + 1;
    if (a.len() + 1).saturating_mul(width) <= MAX_DIFF_CELLS {
        // common[i * width + j]: how many lines a[i..] and b[j..] have in common.
        let mut common = vec![0u32; (a.len() + 1) * width];
        for i in (0..a.len()).rev() {
            for j in (0..b.len()).rev() {
                common[i * width + j] = if a[i] == b[j] {
                    common[(i + 1) * width + j + 1] + 1
                } else {
                    common[(i + 1) * width + j].max(common[i * width + j + 1])
                };
            }
        }
        while i < a.len() && j < b.len() {
            if a[i] == b[j] {
                diff.push(line(DiffLineType::Unchanged, a[i]));
                i += 1;
                j += 1;
            } else if common[(i + 1) * width + j] >= common[i * width + j + 1] {
                diff.push(line(DiffLineType::Removed, a[i]));
                i += 1;
            } else {
                diff.push(line(DiffLineType::Added, b[j]));
                j += 1;
            }
        }
    }
    diff.extend(a[i..].iter().map(|l| line(DiffLineType::Removed, l)));
    diff.extend(b[j..].iter().map(|l| line(DiffLineType::Added, l)));
    diff.extend(old[old.len() - end..].iter().map(|l| line(DiffLineType::Unchanged, l)));
    diff
}

#[cfg(test)]
mod diff_tests {
    use super::*;

    fn marks(old: &str, new: &str) -> Vec<String> {
        compute_diff(old, new)
            .into_iter()
            .map(|l| {
                let mark = match l.line_type {
                    DiffLineType::Added => '+',
                    DiffLineType::Removed => '-',
                    DiffLineType::Unchanged => ' ',
                };
                format!("{mark}{}", l.content)
            })
            .collect()
    }

    #[test]
    fn only_the_lines_that_changed_are_marked() {
        assert_eq!(marks("a\nb\nc", "b\nc"), ["-a", " b", " c"]);
        assert_eq!(marks("b\nc", "a\nb\nc"), ["+a", " b", " c"]);
        assert_eq!(marks("a\nb\nc", "a\nx\nc"), [" a", "-b", "+x", " c"]);
        assert_eq!(marks("a\nb\nc\nd", "c\nd\na"), ["-a", "-b", " c", " d", "+a"]);
        assert_eq!(marks("", "a"), ["+a"]);
        assert_eq!(marks("a", "a"), [" a"]);
    }

    #[test]
    fn a_very_long_text_is_compared_without_running_out_of_memory() {
        let old: String = (0..60_000).map(|i| format!("old {i}\n")).collect();
        let new: String = (0..60_000).map(|i| format!("new {i}\n")).collect();
        let diff = marks(&format!("same\n{old}end"), &format!("same\n{new}end"));
        assert_eq!((diff[0].as_str(), diff[diff.len() - 1].as_str(), diff.len()), (" same", " end", 120_002));
    }
}

#[cfg(test)]
mod experiment_tests {
    use super::*;

    #[test]
    fn an_experiment_keeps_its_variants_and_counts_results() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        let exp = Experiment { id: "e1".into(), name: "Greeting".into(), description: None, created_at: Utc::now() };
        db.create_experiment(&exp).unwrap();
        assert_eq!(db.get_experiments().unwrap()[0].name, "Greeting");

        let hello = db.add_variant_to_experiment("e1", "Say hello").unwrap();
        let hi = db.add_variant_to_experiment("e1", "Say hi").unwrap();
        let texts: Vec<String> = db.get_experiment_variants("e1").unwrap().into_iter().map(|v| v.text).collect();
        assert_eq!(texts, vec!["Say hello", "Say hi"]);

        for (variant, result) in [(&hello, "win"), (&hi, "loss"), (&hello, "win")] {
            let log = ExperimentLog { id: Uuid::new_v4().to_string(), variant_id: variant.id.clone(), result: result.into(), timestamp: Utc::now() };
            db.log_experiment_result(&log).unwrap();
        }
        assert_eq!(db.get_experiment_results("e1").unwrap().len(), 3);
        let stat = |v: &ExperimentVariant, r: &str, n: i32| (v.id.clone(), r.to_string(), n);
        assert_eq!(db.get_experiment_stats("e1").unwrap(), vec![stat(&hello, "win", 2), stat(&hi, "loss", 1)]);
    }
}

#[cfg(test)]
mod library_tests {
    use super::*;

    fn library(name: &str) -> Library {
        Library { id: Uuid::new_v4().to_string(), name: name.into(), owner_id: "default".into(), description: Some("notes".into()) }
    }

    #[cfg(unix)]
    #[test]
    fn a_read_only_library_stays_read_only_and_one_behind_a_link_is_created() {
        use std::os::unix::fs::PermissionsExt;
        let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        let dir = tempfile::tempdir().unwrap();
        let (kept, link, target) = (dir.path().join("kept.db"), dir.path().join("link.db"), dir.path().join("target.db"));
        std::fs::write(&kept, "").unwrap();
        std::fs::set_permissions(&kept, std::fs::Permissions::from_mode(0o400)).unwrap();
        assert!(Database::from_path(kept.clone()).is_err());
        assert_eq!(mode(&kept), 0o400);
        std::os::unix::fs::symlink(&target, &link).unwrap();
        Database::from_path(link).unwrap();
        assert_eq!(mode(&target), 0o600);
    }

    #[test]
    fn a_created_library_is_listed_with_its_description() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        db.create_library(&library("Writing")).unwrap();
        let all = db.get_libraries().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].name, "Writing");
        assert_eq!(all[0].description.as_deref(), Some("notes"));
    }

    #[test]
    fn a_database_from_before_descriptions_gets_the_column() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        Connection::open(&path).unwrap().execute_batch(
            "CREATE TABLE libraries (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL,
             created_at DATETIME DEFAULT CURRENT_TIMESTAMP, encryption_key TEXT);
             INSERT INTO libraries (id, name, owner_id) VALUES ('old', 'Old', 'default');").unwrap();
        let db = Database::from_path(path).unwrap();
        db.create_library(&library("New")).unwrap();
        let names: Vec<String> = db.get_libraries().unwrap().into_iter().map(|l| l.name).collect();
        assert_eq!(names, vec!["New", "Old"]);
    }

    #[cfg(unix)]
    fn mode(path: &std::path::Path) -> u32 {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[cfg(unix)]
    #[test]
    fn the_database_and_its_folder_are_readable_only_by_their_owner() {
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("com.promptpro.dev");
        create_private_dir(&folder).unwrap();
        let path = folder.join("promptpro.db");
        let db = Database::from_path(path.clone()).unwrap();
        db.create_library(&library("Private")).unwrap();
        assert_eq!(mode(&folder), 0o700, "data folder");
        assert_eq!(mode(&path), 0o600, "database file");
        let backup = folder.join("copy.db");
        db.vacuum_into(&backup).unwrap();
        assert_eq!(mode(&backup), 0o600, "backup file");
    }

    #[cfg(unix)]
    #[test]
    fn opening_a_database_others_could_read_makes_it_private() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let folder = tmp.path().join("com.promptpro.dev");
        std::fs::create_dir(&folder).unwrap();
        std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = folder.join("promptpro.db");
        Database::from_path(path.clone()).unwrap().create_library(&library("Old")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        create_private_dir(&folder).unwrap();
        let db = Database::from_path(path.clone()).unwrap();
        assert_eq!(mode(&folder), 0o700, "data folder");
        assert_eq!(mode(&path), 0o600, "database file");
        assert_eq!(db.get_libraries().unwrap()[0].name, "Old", "the existing data is kept");
    }
}

#[cfg(test)]
mod inbox_tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    fn texts(items: Vec<InboxItem>) -> Vec<String> {
        items.into_iter().map(|i| i.text).collect()
    }

    #[test]
    fn recopying_moves_to_top_without_duplicating() {
        let (_d, db) = db();
        db.capture_inbox("one", Some("Safari")).unwrap();
        db.capture_inbox("two", None).unwrap();
        db.capture_inbox("one", Some("Notes")).unwrap();
        let live = db.list_inbox(false, 10).unwrap();
        assert_eq!(texts(live.clone()), vec!["one", "two"]);
        assert_eq!(live[0].source_app.as_deref(), Some("Notes"));
    }

    #[test]
    fn trash_restore_and_recopy_from_trash() {
        let (_d, db) = db();
        db.capture_inbox("a", None).unwrap();
        let id = db.list_inbox(false, 10).unwrap()[0].id.clone();
        db.set_inbox_deleted(&id, true).unwrap();
        assert!(db.list_inbox(false, 10).unwrap().is_empty());
        assert_eq!(texts(db.list_inbox(true, 10).unwrap()), vec!["a"]);
        db.set_inbox_deleted(&id, false).unwrap();
        assert_eq!(texts(db.list_inbox(false, 10).unwrap()), vec!["a"]);
        db.set_inbox_deleted(&id, true).unwrap();
        db.capture_inbox("a", None).unwrap();
        assert_eq!(texts(db.list_inbox(false, 10).unwrap()), vec!["a"], "copying it again brings it back");
        assert!(db.set_inbox_deleted("nope", true).is_err());
    }

    #[test]
    fn trim_moves_overflow_to_trash_then_drops_old_trash() {
        let (_d, db) = db();
        for t in ["1", "2", "3", "4"] {
            db.capture_inbox(t, None).unwrap();
        }
        db.trim_inbox(2, 1).unwrap();
        assert_eq!(texts(db.list_inbox(false, 10).unwrap()), vec!["4", "3"]);
        assert_eq!(db.list_inbox(true, 10).unwrap().len(), 1);
        assert_eq!(db.empty_inbox_trash().unwrap(), 1);
    }

    #[test]
    fn settings_round_trip() {
        let (_d, db) = db();
        assert_eq!(db.get_setting("k").unwrap(), None);
        db.set_setting("k", "v1").unwrap();
        db.set_setting("k", "v2").unwrap();
        assert_eq!(db.get_setting("k").unwrap().as_deref(), Some("v2"));
    }
}

#[cfg(test)]
mod hotkey_tests {
    use super::*;

    fn db_with_prompts(ids: &[&str]) -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        for id in ids {
            let now = chrono::Utc::now();
            db.create_prompt(&Prompt {
                id: id.to_string(),
                user_id: "local".into(),
                text: "t".into(),
                category: "c".into(),
                context_id: "default".into(),
                created_at: now,
                updated_at: now,
                is_favorite: false,
                last_used: None,
            })
            .unwrap();
        }
        (dir, db)
    }

    #[test]
    fn set_replace_clear_and_uniqueness() {
        let (_dir, db) = db_with_prompts(&["a", "b"]);
        db.set_prompt_hotkey("a", Some("Alt+1")).unwrap();
        db.set_prompt_hotkey("a", Some("Alt+2")).unwrap();
        assert_eq!(db.get_prompt_hotkeys().unwrap(), vec![("a".into(), "Alt+2".into())]);
        assert!(db.set_prompt_hotkey("b", Some("Alt+2")).is_err(), "one accelerator, one prompt");
        db.set_prompt_hotkey("a", None).unwrap();
        assert!(db.get_prompt_hotkeys().unwrap().is_empty());
    }

    #[test]
    fn deleting_a_prompt_drops_its_hotkey() {
        let (_dir, db) = db_with_prompts(&["a"]);
        db.set_prompt_hotkey("a", Some("Alt+1")).unwrap();
        db.delete_prompt("a").unwrap();
        assert!(db.get_prompt_hotkeys().unwrap().is_empty());
    }
}

#[cfg(test)]
mod app_context_tests {
    use super::*;

    fn rule(app: &str, ctx: &str, method: &str) -> AppContext {
        AppContext { app: app.into(), context_id: ctx.into(), method: method.into() }
    }

    #[test]
    fn rules_match_case_insensitively_and_replace_per_app() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        db.set_app_context(&rule(" Visual Studio Code ", "default", "type")).unwrap();
        assert_eq!(db.find_app_context("visual studio code").unwrap(), Some(rule("Visual Studio Code", "default", "type")));
        assert_eq!(db.find_app_context("Safari").unwrap(), None);

        db.set_app_context(&rule("VISUAL STUDIO CODE", "default", "paste")).unwrap();
        assert_eq!(db.get_app_contexts().unwrap(), vec![rule("VISUAL STUDIO CODE", "default", "paste")], "one rule per app");

        assert!(db.delete_app_context("visual studio code").unwrap());
        assert!(!db.delete_app_context("visual studio code").unwrap());
        assert!(db.get_app_contexts().unwrap().is_empty());
    }
}

#[cfg(test)]
mod version_tests {
    use super::*;

    #[test]
    fn a_prompt_without_checkpoints_is_at_version_zero() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        assert_eq!(db.get_latest_version_number("no-checkpoints-yet").unwrap(), 0);
    }
}

#[cfg(test)]
mod kept_text_tests {
    use super::*;

    fn db_with(text: &str) -> (tempfile::TempDir, Database, Prompt) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        let now = Utc::now();
        let prompt = Prompt { id: "p".into(), user_id: "local".into(), text: text.into(), category: "General".into(),
            context_id: "default".into(), created_at: now, updated_at: now, is_favorite: false, last_used: None };
        db.create_prompt(&prompt).unwrap();
        (dir, db, prompt)
    }

    fn edit(db: &Database, prompt: &Prompt, text: &str) {
        db.update_prompt(&Prompt { text: text.into(), updated_at: Utc::now(), ..prompt.clone() }).unwrap();
    }

    fn kept(db: &Database) -> Vec<(i32, String)> {
        db.get_prompt_versions("p").unwrap().into_iter().map(|v| (v.version_number, v.content)).collect()
    }

    fn checkpoint(db: &Database, content: &str) {
        db.create_prompt_version(&PromptVersion { id: Uuid::new_v4().to_string(), prompt_id: "p".into(),
            version_number: db.get_latest_version_number("p").unwrap() + 1, content: content.into(),
            notes: Some("mine".into()), timestamp: Utc::now() }).unwrap();
    }

    #[test]
    fn an_edit_keeps_the_text_it_replaces() {
        let (_dir, db, p) = db_with("A");
        edit(&db, &p, "B");
        edit(&db, &p, "C");
        assert_eq!(kept(&db), [(2, "B".to_string()), (1, "A".to_string())]);
        let newest = &db.get_prompt_versions("p").unwrap()[0];
        assert_eq!(newest.notes.as_deref(), Some("Saved automatically"));
        assert!((Utc::now() - newest.timestamp).num_seconds().abs() < 60, "dated when it was replaced: {}", newest.timestamp);
    }

    #[test]
    fn file_sync_and_import_keep_the_text_they_replace() {
        let (_dir, db, p) = db_with("A");
        let newer = Prompt { text: "B".into(), updated_at: p.updated_at + chrono::Duration::seconds(1), ..p.clone() };
        assert!(matches!(db.upsert_prompt_if_newer(&newer).unwrap(), Upsert::Updated));
        assert_eq!(kept(&db), [(1, "A".to_string())]);
    }

    #[test]
    fn a_change_that_leaves_the_text_alone_adds_no_version() {
        let (_dir, db, p) = db_with("A");
        db.update_prompt(&Prompt { category: "Writing".into(), ..p }).unwrap();
        db.toggle_favorite("p").unwrap();
        db.update_last_used("p").unwrap();
        assert_eq!(kept(&db), []);
    }

    #[test]
    fn text_already_in_the_newest_version_is_not_saved_again() {
        let (_dir, db, p) = db_with("A");
        checkpoint(&db, "A");
        edit(&db, &p, "B");
        assert_eq!(kept(&db), [(1, "A".to_string())]);
    }

    /// Texts by hand, each in use for an hour, the last one until now.
    fn worked_on_by_hand(db: &Database) {
        for n in 1..=5 {
            db.conn.execute(
                "INSERT INTO prompt_versions (id, prompt_id, version_number, content, notes, timestamp)
                 VALUES (?1, 'p', ?2, ?3, 'Saved automatically', strftime('%Y-%m-%d %H:%M:%f+00:00', 'now', ?4))",
                rusqlite::params![format!("auto-{n}"), n, format!("by hand {n}"), format!("-{} hours", 7 - n)],
            ).unwrap();
        }
    }

    #[test]
    fn many_quick_edits_leave_the_texts_from_before() {
        let (_dir, db, p) = db_with("by hand 6");
        worked_on_by_hand(&db);
        for n in 1..=200 {
            edit(&db, &p, &format!("quick {n}"));
        }
        let all: Vec<String> = kept(&db).into_iter().map(|v| v.1).collect();
        assert_eq!(all.len(), 50);
        for n in 1..=6 {
            assert!(all.contains(&format!("by hand {n}")), "by hand {n} is gone: {all:?}");
        }
        let newest: Vec<String> = (190..=199).rev().map(|n| format!("quick {n}")).collect();
        assert_eq!(all[..10], newest[..], "the newest 10 are always there");
    }

    #[test]
    fn a_checkpoint_is_never_dropped_and_does_not_count() {
        let (_dir, db, p) = db_with("text 0");
        checkpoint(&db, "by hand");
        for n in 1..=60 {
            edit(&db, &p, &format!("text {n}"));
        }
        let all = kept(&db);
        assert_eq!(all.len(), 51, "50 automatic versions and the checkpoint");
        assert_eq!(all[0].1, "text 59");
        assert_eq!(all[49].1, "text 0", "the first text is kept");
        assert_eq!(all[50], (1, "by hand".to_string()));
    }

    #[test]
    fn a_library_from_an_older_version_gets_the_new_rule_once() {
        let (dir, db, p) = db_with("by hand 6");
        let old = "CREATE TRIGGER IF NOT EXISTS keep_replaced_text BEFORE UPDATE OF text ON prompts BEGIN
            DELETE FROM prompt_versions WHERE prompt_id = OLD.id; END";
        db.conn.execute_batch(&format!("DROP TRIGGER keep_replaced_text; {old};")).unwrap();
        worked_on_by_hand(&db);
        let again = Database::from_path(dir.path().join("t.db")).unwrap();
        again.conn.execute_batch(old).unwrap(); // the older version opens it once more
        edit(&again, &p, "B");
        assert_eq!(kept(&again).len(), 6);
        let schema = |db: &Database| db.conn.query_row("PRAGMA schema_version", [], |r| r.get::<_, i64>(0)).unwrap();
        let before = schema(&again);
        let third = Database::from_path(dir.path().join("t.db")).unwrap();
        assert_eq!(schema(&third), before, "opening it again changes nothing");
    }

    #[test]
    fn deleting_an_edited_prompt_still_works() {
        let (_dir, db, p) = db_with("A");
        edit(&db, &p, "B");
        db.delete_prompt("p").unwrap();
        assert_eq!(kept(&db), []);
    }
}

#[cfg(test)]
mod deleted_tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    fn add(db: &Database, id: &str, context: &str) -> Prompt {
        let now = Utc::now();
        let p = Prompt { id: id.into(), user_id: "local".into(), text: format!("text of {id}"), category: "Writing/Email".into(),
            context_id: context.into(), created_at: now, updated_at: now, is_favorite: true, last_used: Some(now) };
        db.create_prompt(&p).unwrap();
        p
    }

    fn context(db: &Database, id: &str) {
        db.create_context(&Context { id: id.into(), name: id.into(), user_id: "local".into() }).unwrap();
    }

    #[test]
    fn a_deleted_prompt_comes_back_with_everything_it_had() {
        let (_dir, db) = db();
        context(&db, "work");
        let before = add(&db, "p", "work");
        db.update_prompt(&Prompt { text: "second text".into(), ..before.clone() }).unwrap();
        db.create_library(&Library { id: "lib".into(), name: "L".into(), owner_id: "default".into(), description: None }).unwrap();
        db.add_prompt_to_library("lib", "p").unwrap();
        db.set_prompt_hotkey("p", Some("Ctrl+Alt+J")).unwrap();
        let versions = |db: &Database| -> Vec<_> {
            db.get_prompt_versions("p").unwrap().into_iter().map(|v| (v.id, v.version_number, v.content, v.notes, v.timestamp)).collect()
        };
        let (stored, history) = (db.get_prompts().unwrap(), versions(&db));
        assert_eq!(history.len(), 1);

        db.delete_prompt("p").unwrap();
        assert!(db.get_prompts().unwrap().is_empty());
        assert!(db.get_library_prompts("lib").unwrap().is_empty());
        assert!(db.get_prompt_hotkeys().unwrap().is_empty());
        let deleted = db.list_deleted().unwrap();
        assert_eq!(deleted.len(), 1);
        assert_eq!((deleted[0].id.as_str(), deleted[0].text.as_str(), deleted[0].versions), ("p", "second text", 1));

        db.restore_deleted("p").unwrap();
        assert_eq!(db.get_prompts().unwrap(), stored);
        assert_eq!(versions(&db), history);
        assert_eq!(db.get_library_prompts("lib").unwrap().len(), 1);
        assert_eq!(db.get_prompt_hotkeys().unwrap(), [("p".to_string(), "Ctrl+Alt+J".to_string())]);
        assert!(db.list_deleted().unwrap().is_empty());
    }

    #[test]
    fn a_prompt_comes_back_when_its_context_library_and_hotkey_are_gone() {
        let (_dir, mut db) = db();
        context(&db, "work");
        add(&db, "p", "work");
        db.set_prompt_hotkey("p", Some("Ctrl+Alt+J")).unwrap();
        db.delete_prompt("p").unwrap();
        db.delete_context("work").unwrap();
        add(&db, "other", "default");
        db.set_prompt_hotkey("other", Some("Ctrl+Alt+J")).unwrap();

        db.restore_deleted("p").unwrap();
        let back = db.get_prompts().unwrap().into_iter().find(|p| p.id == "p").unwrap();
        assert_eq!(back.context_id, "default");
        assert_eq!(db.get_prompt_hotkeys().unwrap(), [("other".to_string(), "Ctrl+Alt+J".to_string())], "the hotkey stays with its new prompt");
    }

    #[test]
    fn a_restored_prompt_does_not_take_the_clip_queues_hotkey() {
        let (_dir, mut db) = db();
        add(&db, "p", "default");
        db.set_prompt_hotkey("p", Some("Ctrl+Alt+J")).unwrap();
        db.delete_prompt("p").unwrap();
        db.set_setting(Database::CLIP_QUEUE_HOTKEY, "Ctrl+Alt+J").unwrap();

        db.restore_deleted("p").unwrap();
        assert_eq!(db.get_prompts().unwrap().len(), 1);
        assert!(db.get_prompt_hotkeys().unwrap().is_empty());
    }

    #[test]
    fn restoring_never_overwrites_a_prompt_in_the_library() {
        let (_dir, db) = db();
        let p = add(&db, "p", "default");
        db.delete_prompt("p").unwrap();
        db.create_prompt(&Prompt { text: "imported again".into(), ..p }).unwrap();
        let err = db.restore_deleted("p").unwrap_err().to_string();
        assert!(err.contains("already in your library"), "{err}");
        assert_eq!(db.get_prompts().unwrap()[0].text, "imported again");
        assert_eq!(db.list_deleted().unwrap().len(), 1, "the deleted copy is still there");
        assert!(db.restore_deleted("unknown").is_err());
    }

    #[test]
    fn the_newest_deletion_is_listed_first_and_deleting_nothing_lists_nothing() {
        let (_dir, db) = db();
        add(&db, "a", "default");
        add(&db, "b", "default");
        db.delete_prompt("a").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        db.delete_prompt("b").unwrap();
        db.delete_prompt("not there").unwrap();
        assert_eq!(db.list_deleted().unwrap().into_iter().map(|d| d.id).collect::<Vec<_>>(), ["b", "a"]);
    }

    #[test]
    fn deleted_prompts_can_be_removed_for_good_one_or_all() {
        let (_dir, db) = db();
        for id in ["a", "b", "c"] {
            add(&db, id, "default");
            db.delete_prompt(id).unwrap();
        }
        assert_eq!(db.purge_deleted(Some("b")).unwrap(), 1);
        assert!(db.restore_deleted("b").is_err());
        assert_eq!(db.purge_deleted(None).unwrap(), 2);
        assert!(db.list_deleted().unwrap().is_empty());
    }

    #[test]
    fn a_deleted_prompt_is_kept_for_thirty_days() {
        let (_dir, db) = db();
        add(&db, "p", "default");
        db.delete_prompt("p").unwrap();
        assert_eq!(db.purge_expired(Utc::now() + chrono::Duration::days(29)).unwrap(), 0);
        assert_eq!(db.purge_expired(Utc::now() + chrono::Duration::days(31)).unwrap(), 1);
        assert!(db.list_deleted().unwrap().is_empty());
    }

    #[test]
    fn removing_a_pin_keeps_no_copy() {
        let (_dir, db) = db();
        add(&db, "pin", "default");
        db.remove_prompt("pin").unwrap();
        assert!(db.get_prompts().unwrap().is_empty());
        assert!(db.list_deleted().unwrap().is_empty());
    }
}

#[cfg(test)]
mod upgrade_tests {
    // A database written before the SQLite upgrade still opens, reads back and takes new writes.
    //
    // tests/fixtures/pre-upgrade.db was written by the build that used rusqlite 0.29 (bundled SQLite),
    // through that build's own `Database` code: two prompts (one favourite, with a context, a version,
    // a last-used time and non-ASCII text), a context, a library holding one prompt, a clip and a setting.
    use super::*;
    use chrono::TimeZone;

    fn open_copy() -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("promptpro.db");
        std::fs::copy(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/pre-upgrade.db"), &path).unwrap();
        let db = Database::from_path(path).unwrap();
        (dir, db)
    }

    #[test]
    fn every_record_written_before_the_upgrade_reads_back_unchanged() {
        let (_dir, db) = open_copy();
        let t = |d: u32| Utc.with_ymd_and_hms(2026, 11, d, 9, 30, 0).unwrap();

        let mut prompts = db.get_prompts().unwrap();
        prompts.sort_by(|a, b| a.id.cmp(&b.id));
        assert_eq!(prompts.len(), 2);
        let review = &prompts[1];
        assert_eq!(review.id, "p-review");
        assert_eq!(review.text, "Review this diff:\n{{clipboard}} — café 👩‍💻");
        assert_eq!((review.category.as_str(), review.context_id.as_str()), ("Coding", "ctx-work"));
        assert_eq!((review.created_at, review.updated_at, review.last_used), (t(1), t(2), Some(t(3))));
        assert!(review.is_favorite);
        assert_eq!((prompts[0].id.as_str(), prompts[0].text.as_str(), prompts[0].last_used), ("p-plain", "Summarise in three bullets", None));

        assert!(db.get_contexts().unwrap().iter().any(|c| c.id == "ctx-work" && c.name == "Work"));
        let versions = db.get_prompt_versions("p-review").unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!((versions[0].content.as_str(), versions[0].notes.as_deref(), versions[0].timestamp), ("Review this diff", Some("first"), t(1)));
        let library: Vec<String> = db.get_library_prompts("lib-1").unwrap().into_iter().map(|p| p.id).collect();
        assert_eq!(library, ["p-plain"]);
        let clips = db.list_inbox(false, 10).unwrap();
        assert_eq!(clips.len(), 1);
        assert_eq!((clips[0].text.as_str(), clips[0].source_app.as_deref()), ("Copied text from a page", Some("Firefox")));
        assert_eq!(db.get_setting("theme").unwrap().as_deref(), Some("dark"));
    }

    #[test]
    fn the_upgraded_build_writes_to_a_database_from_before_the_upgrade() {
        let (_dir, db) = open_copy();
        let now = Utc::now();
        db.create_prompt(&Prompt { id: "p-new".into(), user_id: "local".into(), text: "Written after the upgrade".into(),
            category: "General".into(), context_id: "ctx-work".into(), created_at: now, updated_at: now, is_favorite: false, last_used: None }).unwrap();
        db.capture_inbox("A clip after the upgrade", None).unwrap();
        db.set_setting("theme", "light").unwrap();
        db.update_last_used("p-plain").unwrap();

        assert_eq!(db.get_prompts().unwrap().len(), 3);
        assert_eq!(db.list_inbox(false, 10).unwrap().len(), 2);
        assert_eq!(db.get_setting("theme").unwrap().as_deref(), Some("light"));
        assert!(db.get_prompts().unwrap().iter().find(|p| p.id == "p-plain").unwrap().last_used.is_some());
    }
}

#[cfg(test)]
mod context_tests {
    use super::*;

    fn ctx(id: &str, name: &str) -> Context {
        Context { id: id.into(), name: name.into(), user_id: "local".into() }
    }

    fn prompt_in(id: &str, context_id: &str) -> Prompt {
        let now = Utc::now();
        Prompt {
            id: id.into(), user_id: "local".into(), text: "t".into(), category: "c".into(),
            context_id: context_id.into(), created_at: now, updated_at: now, is_favorite: false, last_used: None,
        }
    }

    fn names(db: &Database) -> Vec<String> {
        db.get_contexts().unwrap().into_iter().map(|c| c.name).collect()
    }

    #[test]
    fn a_renamed_context_keeps_its_prompts() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        db.create_context(&ctx("c1", "Test")).unwrap();
        db.create_prompt(&prompt_in("p1", "c1")).unwrap();
        assert!(db.rename_context("c1", "Research").unwrap());
        assert_eq!(names(&db), vec!["Default Context", "Research"]);
        assert_eq!(db.get_prompts_by_context("c1").unwrap().len(), 1);
        assert!(!db.rename_context("gone", "X").unwrap(), "an unknown id renames nothing");
    }

    #[test]
    fn deleting_a_context_moves_its_prompts_and_app_rules_to_default() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Database::from_path(dir.path().join("t.db")).unwrap();
        db.create_context(&ctx("c1", "Test")).unwrap();
        db.create_prompt(&prompt_in("p1", "c1")).unwrap();
        db.create_prompt(&prompt_in("p2", "c1")).unwrap();
        db.set_app_context(&AppContext { app: "Notes".into(), context_id: "c1".into(), method: "paste".into() }).unwrap();
        assert_eq!(db.delete_context("c1").unwrap(), 2);
        assert_eq!(names(&db), vec!["Default Context"]);
        assert_eq!(db.get_prompts_by_context("default").unwrap().len(), 2);
        assert_eq!(db.get_app_contexts().unwrap()[0].context_id, "default");
        assert!(db.delete_context("c1").is_err(), "a second delete finds nothing");
    }

    #[test]
    fn default_context_cannot_be_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let mut db = Database::from_path(dir.path().join("t.db")).unwrap();
        assert!(db.delete_context("default").is_err());
        assert_eq!(names(&db), vec!["Default Context"]);
    }

    #[test]
    fn a_name_is_taken_whatever_its_case_except_by_the_context_itself() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        db.create_context(&ctx("c1", "Test")).unwrap();
        assert!(db.context_name_taken(" test ", None).unwrap());
        assert!(!db.context_name_taken("Test", Some("c1")).unwrap(), "renaming to its own name is fine");
        assert!(!db.context_name_taken("Other", None).unwrap());
    }
}
