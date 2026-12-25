//! Notes: a folder of text files the person chose, whose notes a prompt can use by name.
//! PromptPro only ever reads it. Nothing outside the folder is read, whatever a name or a link says,
//! and when a name fits more than one note none is chosen.

use crate::db::Database;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

const SETTINGS_KEY: &str = "notes_folder";
const EXTENSIONS: [&str; 3] = ["md", "txt", "org"];
/// The largest note that is read.
const MAX_BYTES: u64 = 1024 * 1024;
/// The most files and folders looked at, so choosing a whole disk by mistake cannot hang the app.
const MAX_ENTRIES: usize = 100_000;

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum NoteError {
    #[error("Choose a notes folder in Settings first.")]
    NoFolder,
    #[error("The notes folder {0} cannot be read: {1}")]
    FolderUnreadable(String, String),
    #[error("The notes folder holds more than {MAX_ENTRIES} files and folders. Choose a smaller one.")]
    TooManyFiles,
    #[error("\"{0}\" is not the name of a note in the notes folder. Give a name such as Brief or Clients/Brief.")]
    BadName(String),
    #[error("No note is named \"{name}\".{}", if *.unreadable == 0 { String::new() } else { format!(" Folders that could not be read: {}.", .unreadable) })]
    NotFound { name: String, unreadable: usize },
    #[error("More than one note is named \"{name}\": {}.", .choices.join(", "))]
    Ambiguous { name: String, choices: Vec<String> },
    #[error("The note {0} is a link to a place outside the notes folder.")]
    Outside(String),
    #[error("The note {0} is larger than 1 MB.")]
    TooLarge(String),
    #[error("The note {0} is not plain text.")]
    NotText(String),
    #[error("The note {0} cannot be read: {1}")]
    Unreadable(String, String),
}

/// One note. `name` is its place in the folder with its extension and `./` in front, which names it
/// and no other note.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Note {
    pub name: String,
    path: PathBuf,
}

/// The notes found, and how many folders inside could not be read.
#[derive(Debug, Default)]
pub struct Listing {
    pub notes: Vec<Note>,
    pub unreadable: usize,
}

/// The chosen notes folder; none until the person chooses one.
pub fn folder(db: &Database) -> Result<PathBuf, NoteError> {
    let saved = db.get_setting(SETTINGS_KEY).ok().flatten().filter(|f| !f.is_empty());
    saved.map(PathBuf::from).ok_or(NoteError::NoFolder)
}

/// Sets the notes folder, or turns notes off with None.
pub fn set_folder(db: &Database, folder: Option<&Path>) -> Result<(), String> {
    if let Some(f) = folder {
        if !f.is_absolute() || !f.is_dir() {
            return Err(format!("{} is not a folder", f.display()));
        }
    }
    let value = folder.map(|f| f.to_str().ok_or("the folder's name is not valid text")).transpose()?;
    db.set_setting(SETTINGS_KEY, value.unwrap_or_default()).map_err(|e| e.to_string())
}

/// Every note in the folder and its subfolders, by name. Hidden files and folders are left out, and
/// links to folders are not followed.
pub fn list(root: &Path) -> Result<Listing, NoteError> {
    let mut found = Listing::default();
    let mut seen = 0;
    let mut folders = vec![(root.to_path_buf(), String::from("./"))];
    while let Some((dir, prefix)) = folders.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if dir == root => return Err(NoteError::FolderUnreadable(root.display().to_string(), e.to_string())),
            Err(_) => {
                found.unreadable += 1;
                continue;
            }
        };
        for entry in entries.flatten() {
            seen += 1;
            if seen > MAX_ENTRIES {
                return Err(NoteError::TooManyFiles);
            }
            let Ok(name) = entry.file_name().into_string() else { continue };
            let Ok(kind) = entry.file_type() else { continue };
            if name.starts_with('.') {
                continue;
            }
            if kind.is_dir() {
                folders.push((entry.path(), format!("{prefix}{name}/")));
            } else if stem(&name).is_some() && entry.path().is_file() {
                found.notes.push(Note { name: format!("{prefix}{name}"), path: entry.path() });
            }
        }
    }
    found.notes.sort_by_cached_key(|n| (plain(&n.name), n.name.clone()));
    Ok(found)
}

/// The note called `name`: its file name, with or without the extension and the folders above it.
/// Capitals do not matter. `./` in front means the place counted from the notes folder itself.
pub fn find(root: &Path, name: &str) -> Result<Note, NoteError> {
    let name = name.trim();
    let slashed = if cfg!(windows) { name.replace('\\', "/") } else { name.to_string() };
    let from_root = slashed.starts_with("./");
    let wanted = slashed.strip_prefix("./").unwrap_or(&slashed);
    let normal = Path::new(wanted).components().all(|c| matches!(c, Component::Normal(_)));
    if wanted.is_empty() || wanted.starts_with("~/") || !normal {
        return Err(NoteError::BadName(name.to_string()));
    }
    let listing = list(root)?;
    let key = plain(wanted);
    let fits = |n: &&Note| {
        let place = plain(n.name.trim_start_matches("./"));
        let named = |p: &str| p == key || (!from_root && p.strip_suffix(key.as_str()).is_some_and(|above| above.ends_with('/')));
        named(&place) || stem(&place).is_some_and(named)
    };
    let fitting: Vec<&Note> = listing.notes.iter().filter(fits).collect();
    // Two files whose names differ only in capitals are told apart by the full name as it is written.
    if let Some(exact) = fitting.iter().find(|n| from_root && n.name == slashed) {
        return Ok((*exact).clone());
    }
    match fitting.as_slice() {
        [] => Err(NoteError::NotFound { name: name.to_string(), unreadable: listing.unreadable }),
        [one] => Ok((*one).clone()),
        many => Err(NoteError::Ambiguous { name: name.to_string(), choices: many.iter().map(|n| n.name.clone()).collect() }),
    }
}

/// The text of a note, if it really lies in the folder, is text and is not too large.
pub fn read(root: &Path, note: &Note) -> Result<String, NoteError> {
    let failed = |e: std::io::Error| NoteError::Unreadable(note.name.clone(), e.to_string());
    let root = root.canonicalize().map_err(|e| NoteError::FolderUnreadable(root.display().to_string(), e.to_string()))?;
    let path = note.path.canonicalize().map_err(failed)?;
    if !path.starts_with(&root) {
        return Err(NoteError::Outside(note.name.clone()));
    }
    let mut bytes = Vec::new();
    std::fs::File::open(&path).and_then(|f| f.take(MAX_BYTES + 1).read_to_end(&mut bytes)).map_err(failed)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(NoteError::TooLarge(note.name.clone()));
    }
    let text = String::from_utf8(bytes).ok().filter(|t| !t.contains('\0')).ok_or(NoteError::NotText(note.name.clone()))?;
    Ok(text.strip_prefix('\u{FEFF}').map(str::to_string).unwrap_or(text))
}

/// `name` without a note's extension; None if it does not have one.
fn stem(name: &str) -> Option<&str> {
    let (stem, extension) = name.rsplit_once('.')?;
    EXTENSIONS.iter().any(|e| extension.eq_ignore_ascii_case(e)).then_some(stem)
}

/// The form names are compared in: no capitals, and one way of writing an accented letter.
fn plain(name: &str) -> String {
    name.nfc().collect::<String>().to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault(files: &[&str]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for f in files {
            let p = dir.path().join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, format!("text of {f}")).unwrap();
        }
        dir
    }

    fn found(dir: &tempfile::TempDir, name: &str) -> Result<String, NoteError> {
        find(dir.path(), name).and_then(|n| read(dir.path(), &n))
    }

    fn choices(dir: &tempfile::TempDir, name: &str) -> Vec<String> {
        match find(dir.path(), name) {
            Err(NoteError::Ambiguous { choices, .. }) => choices,
            other => panic!("{name}: {other:?}"),
        }
    }

    #[test]
    fn notes_are_off_until_a_folder_is_chosen() {
        let dir = vault(&["a.md"]);
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        assert_eq!(folder(&db), Err(NoteError::NoFolder));
        assert!(set_folder(&db, Some(Path::new("notes"))).is_err());
        assert!(set_folder(&db, Some(&dir.path().join("a.md"))).is_err());
        assert_eq!(folder(&db), Err(NoteError::NoFolder));
        set_folder(&db, Some(dir.path())).unwrap();
        assert_eq!(folder(&db).unwrap(), dir.path());
        set_folder(&db, None).unwrap();
        assert_eq!(folder(&db), Err(NoteError::NoFolder));
    }

    #[test]
    fn a_note_is_found_by_name_in_any_subfolder() {
        let dir = vault(&["Clients/Project brief.md", "Deep/er/still/Voice.TXT", "log.org", "v1.2 plan.md", "Caf\u{65}\u{301}.md"]);
        for name in ["project brief", "Project Brief.md", " clients/project brief ", "./Clients/Project brief"] {
            assert_eq!(found(&dir, name).unwrap(), "text of Clients/Project brief.md", "{name}");
        }
        assert_eq!(found(&dir, "voice").unwrap(), "text of Deep/er/still/Voice.TXT");
        assert_eq!(found(&dir, "log").unwrap(), "text of log.org");
        assert_eq!(found(&dir, "v1.2 plan").unwrap(), "text of v1.2 plan.md");
        assert!(found(&dir, "caf\u{e9}").is_ok());
    }

    #[test]
    fn part_of_a_name_hidden_files_and_other_kinds_of_file_are_not_found() {
        let dir = vault(&["Project brief.md", ".obsidian/hidden.md", ".secret.md", "photo.png"]);
        for name in ["brief", "Project", "hidden", ".secret", "photo", "photo.png"] {
            assert!(matches!(find(dir.path(), name), Err(NoteError::NotFound { .. })), "{name}");
        }
        assert_eq!(list(dir.path()).unwrap().notes.len(), 1);
    }

    #[test]
    fn a_name_that_leads_out_of_the_folder_is_refused() {
        let dir = vault(&["Notes/a.md", "private.md"]);
        let root = dir.path().join("Notes");
        let full = dir.path().join("private.md").display().to_string();
        for name in ["../private", "x/../../private", "~/private", "..", ".", "", "./", full.as_str()] {
            assert!(matches!(find(&root, name), Err(NoteError::BadName(_))), "{name}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_that_leads_out_of_the_folder_is_not_read() {
        use std::os::unix::fs::symlink;
        let dir = vault(&["Notes/a.md", "private.md", "Other/b.md"]);
        let root = dir.path().join("Notes");
        symlink(dir.path().join("private.md"), root.join("link.md")).unwrap();
        symlink(dir.path().join("Other"), root.join("Linked")).unwrap();
        symlink(&root, root.join("Round")).unwrap();
        symlink(root.join("a.md"), root.join("inside.md")).unwrap();
        let link = find(&root, "link").unwrap();
        assert_eq!(read(&root, &link), Err(NoteError::Outside("./link.md".into())));
        assert!(matches!(find(&root, "b"), Err(NoteError::NotFound { .. })));
        assert_eq!(read(&root, &find(&root, "inside").unwrap()).unwrap(), "text of Notes/a.md");
        // The notes folder may itself be reached through a link.
        let through = dir.path().join("Shortcut");
        symlink(&root, &through).unwrap();
        assert_eq!(read(&through, &find(&through, "a").unwrap()).unwrap(), "text of Notes/a.md");
    }

    #[test]
    fn a_name_that_fits_two_notes_chooses_neither() {
        let dir = vault(&["Brief.md", "Clients/Brief.md", "Old/Clients/Brief.md", "Clients/Plan.md", "Plan.txt"]);
        assert_eq!(choices(&dir, "brief"), ["./Brief.md", "./Clients/Brief.md", "./Old/Clients/Brief.md"]);
        assert_eq!(choices(&dir, "Clients/Brief"), ["./Clients/Brief.md", "./Old/Clients/Brief.md"]);
        assert_eq!(found(&dir, "Old/Clients/Brief").unwrap(), "text of Old/Clients/Brief.md");
        assert_eq!(found(&dir, "Clients/Plan").unwrap(), "text of Clients/Plan.md");
        // Every name in the list finds its own note.
        for name in choices(&dir, "brief") {
            assert_eq!(find(dir.path(), &name).unwrap().name, name);
        }
    }

    #[test]
    fn a_missing_large_or_binary_note_says_why() {
        let dir = vault(&["a.md"]);
        std::fs::write(dir.path().join("full.md"), vec![b'x'; MAX_BYTES as usize]).unwrap();
        std::fs::write(dir.path().join("large.md"), vec![b'x'; MAX_BYTES as usize + 1]).unwrap();
        std::fs::write(dir.path().join("latin.md"), [b'c', 0xE9]).unwrap();
        std::fs::write(dir.path().join("binary.md"), [b'c', 0]).unwrap();
        std::fs::write(dir.path().join("marked.md"), "\u{FEFF}hello").unwrap();
        assert_eq!(found(&dir, "gone").unwrap_err().to_string(), "No note is named \"gone\".");
        assert_eq!(found(&dir, "full").unwrap().len() as u64, MAX_BYTES);
        assert_eq!(found(&dir, "large"), Err(NoteError::TooLarge("./large.md".into())));
        assert_eq!(found(&dir, "latin"), Err(NoteError::NotText("./latin.md".into())));
        assert_eq!(found(&dir, "binary"), Err(NoteError::NotText("./binary.md".into())));
        assert_eq!(found(&dir, "marked").unwrap(), "hello");
        let gone = dir.path().join("no such folder");
        assert!(matches!(find(&gone, "a"), Err(NoteError::FolderUnreadable(..))));
    }

    #[test]
    fn looking_up_and_reading_change_nothing_in_the_folder() {
        let dir = vault(&["a.md", "Sub/b.txt"]);
        let state = || {
            let mut all: Vec<_> = ["", "a.md", "Sub", "Sub/b.txt"].iter().map(|f| std::fs::metadata(dir.path().join(f)).unwrap().modified().unwrap()).collect();
            all.push(std::time::UNIX_EPOCH + std::time::Duration::from_secs(std::fs::read_dir(dir.path()).unwrap().count() as u64));
            all
        };
        let before = state();
        found(&dir, "a").unwrap();
        found(&dir, "b").unwrap();
        let _ = found(&dir, "gone");
        assert_eq!(state(), before);
    }
}
