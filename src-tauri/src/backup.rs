//! Backups: whole copies of the library in the `backups` folder next to it, written by the app once a
//! day and by the person from Settings or the command line.

use crate::db::Database;
use chrono::{Local, NaiveDate};
use std::path::{Path, PathBuf};

/// How many daily backups are kept, and how many made by hand or by a program.
pub const KEEP_BACKUPS: usize = 14;
/// The setting that holds the state of Prompts as files.
pub const FILE_SYNC_KEY: &str = "prompt_files";

/// The date, or date and time, in the name of a backup; None for any other file.
fn stamp(path: &Path) -> Option<&str> {
    let stamp = path.file_name()?.to_str()?.strip_prefix("promptpro-")?.strip_suffix(".db")?;
    let shape: String = stamp.chars().map(|c| if c.is_ascii_digit() { '0' } else { c }).collect();
    ["0000-00-00", "0000-00-00-000000"].contains(&shape.as_str()).then_some(stamp)
}

fn files_in(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir).map(|it| it.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.is_file()).collect()).unwrap_or_default()
}

/// Backup files, newest first.
pub fn list_backup_files(dir: &Path) -> Vec<PathBuf> {
    let mut files = files_in(dir);
    files.retain(|p| stamp(p).is_some());
    files.sort_by(|a, b| stamp(b).cmp(&stamp(a)));
    files
}

/// Whether the app made it as its daily backup: such a name holds only the date.
fn is_daily(path: &Path) -> bool {
    stamp(path).is_some_and(|s| s.len() == 10)
}

/// Keeps the newest `keep` of the kind `made` is, and always `made`, so many backups made by a script never
/// push out the daily ones. The new backup is good whether or not an old one can go, so a failure is told and no more.
fn prune(dir: &Path, keep: usize, made: &Path) {
    for old in list_backup_files(dir).into_iter().filter(|p| is_daily(p) == is_daily(made)).skip(keep).filter(|p| p != made) {
        match std::fs::remove_file(&old) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => eprintln!("promptpro: the backup was made, but an old one could not be removed: {}: {e}", old.display()),
            _ => {}
        }
    }
}

const UNFINISHED: &str = "unfinished-promptpro-";

/// What was left of a backup that was cut off, once no program can still be writing it.
fn remove_unfinished(dir: &Path) {
    let old = |p: &PathBuf| std::fs::metadata(p).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|e| e.as_secs() > 24 * 60 * 60));
    let ours = |p: &PathBuf| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(UNFINISHED));
    for p in files_in(dir).into_iter().filter(|p| ours(p) && old(p)) {
        let _ = std::fs::remove_file(p);
    }
}

/// Copies the database into `dir` under the name `name` gives, asking again while that is taken. The copy
/// is written under another name first, so one that fails or is cut off is never taken for a backup.
fn write_backup(db: &Database, dir: &Path, name: impl Fn() -> String) -> Result<PathBuf, String> {
    if !dir.exists() {
        crate::db::create_private_dir(dir).map_err(|e| e.to_string())?;
    }
    remove_unfinished(dir);
    let part = dir.join(format!("{UNFINISHED}{}", uuid::Uuid::new_v4()));
    let made = copy(db, &part).and_then(|_| {
        let begun = std::time::Instant::now();
        loop {
            let path = dir.join(name());
            match std::fs::hard_link(&part, &path) {
                Ok(()) => return Ok(path),
                Err(_) if path.exists() && begun.elapsed().as_secs() > 60 => return Err(format!("{} is there already", path.display())),
                Err(_) if path.exists() => std::thread::sleep(std::time::Duration::from_millis(100)),
                // A disk without hard links, such as a USB stick.
                Err(_) => return std::fs::rename(&part, &path).map(|_| path).map_err(|e| e.to_string()),
            }
        }
    });
    let _ = std::fs::remove_file(&part);
    if made.is_err() {
        let _ = std::fs::remove_file(dir.join(format!("{}-journal", part.file_name().unwrap_or_default().to_string_lossy())));
    }
    made
}

/// Copies the database to `part` with file sync turned off in the copy. Sync state in a restored
/// backup would name files deleted since, and the next pass would delete their prompts again.
fn copy(db: &Database, part: &Path) -> Result<(), String> {
    db.vacuum_into(part).and_then(|_| Database::from_path(part.to_path_buf())).and_then(|copy| copy.remove_setting(FILE_SYNC_KEY)).map_err(|e| e.to_string())
}

/// Writes today's backup if there is none yet, then keeps only the newest `keep` daily ones.
/// Returns the new file, or None when today's backup already existed.
pub fn daily_backup(db: &Database, dir: &Path, today: NaiveDate, keep: usize) -> Result<Option<PathBuf>, String> {
    let today = today.format("%Y-%m-%d").to_string();
    if list_backup_files(dir).iter().any(|p| stamp(p) == Some(&today)) {
        return Ok(None);
    }
    let path = write_backup(db, dir, || format!("promptpro-{today}.db"))?;
    prune(dir, keep, &path);
    Ok(Some(path))
}

/// Writes a backup now, named with the time, then prunes. A second one in the same second gets the next.
pub fn backup_now_in(db: &Database, dir: &Path, keep: usize) -> Result<PathBuf, String> {
    let path = write_backup(db, dir, || format!("promptpro-{}.db", Local::now().format("%Y-%m-%d-%H%M%S")))?;
    prune(dir, keep, &path);
    Ok(path)
}
