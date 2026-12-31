//! Keeping things: backups of the library, checkpoints of a prompt, pinned clips and the Inbox.
//! No MCP tool offers the Inbox, because it holds whatever the person copied.

use super::*;
use promptpro_lib::backup::{backup_now_in, list_backup_files, KEEP_BACKUPS};
use promptpro_lib::db::{is_pin, InboxItem};

pub fn cmd_backup(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let list = match a.rest.as_slice() {
        [] => false,
        [l] if l == "--list" => true,
        more => return err(format!("backup does not take {}", more.join(" "))),
    };
    let db = open_library()?;
    let path = library_path()?;
    // The app's library has its backups in `backups`. Another one gets a folder of its own, so that two
    // libraries in one folder do not push out each other's.
    let own = path.file_name().filter(|n| *n != "promptpro.db").map_or("backups".into(), |n| format!("{}-backups", n.to_string_lossy()));
    let dir = path.with_file_name(own);
    if !list {
        let path = backup_now_in(&db, &dir, KEEP_BACKUPS).map_err(|e| CliError(format!("no backup was made: {}", e)))?;
        if a.json { emit(&json!({ "file": path.display().to_string() }))? } else { println!("{}", path.display()) }
        return Ok(0);
    }
    let rows: Vec<Value> = list_backup_files(&dir)
        .iter()
        .map(|p| json!({ "file": p.display().to_string(), "bytes": std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) }))
        .collect();
    if a.json {
        emit(&json!({ "count": rows.len(), "backups": rows }))?;
    } else if rows.is_empty() {
        println!("There are no backups yet. `promptpro backup` makes one.");
    } else {
        for r in &rows {
            println!("{:>8.1} MB  {}", r["bytes"].as_u64().unwrap_or(0) as f64 / 1e6, r["file"].as_str().unwrap_or(""));
        }
    }
    Ok(0)
}

pub fn cmd_checkpoint(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let reference = one_reference(&a.rest, "checkpoint")?;
    let mut note = None;
    let mut i = 1;
    while i < a.rest.len() {
        match a.rest[i].as_str() {
            "--note" => note = Some(take_value(&a.rest, &mut i, "--note")?),
            other => return err(format!("checkpoint does not take {}; put words with spaces in quotes", other)),
        }
        i += 1;
    }
    let note = note.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
    let db = open_library_to_write()?;
    let (p, version) = db.write_alone(|| -> Result<_, CliError> {
        let prompts = db.get_prompts()?;
        let p = find_prompt(&prompts, &reference)?.clone();
        let version = db.checkpoint(&p.id, &p.text, note)?;
        Ok((p, version))
    })?;
    if a.json {
        emit(&json!({ "id": p.id, "title": title(&p), "version": version.version_number, "note": version.notes }))?;
    } else {
        println!("Saved version {}: {}", version.version_number, one_line(&title(&p), 60));
    }
    Ok(0)
}

pub fn cmd_pin(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (verb, rest) = a.rest.split_first().map_or(("list", &[][..]), |(v, r)| (v.as_str(), r));
    if let Some(option) = rest.iter().find(|r| r.starts_with("--")) {
        return err(format!("pin {} does not take {}", verb, option));
    }
    match (verb, rest) {
        ("list", []) => {
            let pins = open_library()?.get_pins()?;
            if a.json {
                emit(&json!({ "count": pins.len(), "pins": pins }))?;
            } else if pins.is_empty() {
                println!("There are no pinned clips.");
            } else {
                for (n, text) in pins.iter().enumerate() {
                    println!("{:>4}  {}", n, one_line(&transfer::menu_label(text), usize::MAX));
                }
            }
        }
        ("add", [] | [_]) => {
            let db = open_library_to_write()?;
            let text = checked_text(read_to_store(rest.first().map(String::as_str))?)?;
            let added = db.write_alone(|| db.pin(&text))?;
            let pin = db.get_prompts()?.into_iter().find(|p| is_pin(p) && p.text == text).map(|p| written(&db, &p));
            let secrets = pin.as_ref().map_or(json!([]), |p| p["secret_kinds"].clone());
            let v = json!({ "changed": added, "text": text, "secret_kinds": secrets });
            if a.json {
                emit(&v)?;
            } else {
                println!("{}: {}", if added { "Pinned" } else { "Pinned already" }, one_line(&transfer::menu_label(&text), usize::MAX));
            }
            if let Some(pin) = pin {
                note_written(&pin);
            }
        }
        ("remove", [n]) => {
            let db = open_library_to_write()?;
            let pins = db.get_pins()?;
            let text = n.parse::<usize>().ok().and_then(|n| pins.get(n)).ok_or_else(|| CliError(format!("there is no pinned clip {}; `promptpro pin list` numbers them", n)))?;
            db.unpin(text)?;
            if a.json {
                emit(&json!({ "changed": true, "text": text }))?;
            } else {
                println!("Unpinned: {}", one_line(&transfer::menu_label(text), usize::MAX));
            }
        }
        ("remove", _) => return err("pin remove takes one number; `promptpro pin list` numbers the pinned clips"),
        ("list" | "add", _) => return err(format!("pin {} does not take that. See `promptpro pin --help`.", verb)),
        _ => return err(format!("pin takes list, add or remove, not {}", verb)),
    }
    Ok(0)
}

fn item_json(i: &InboxItem) -> Value {
    json!({ "id": i.id, "text": i.text, "picture": i.image.is_some(), "from": i.source_app, "copied": i.last_seen, "in_trash": i.deleted_at.is_some() })
}

/// Finds an Inbox item by its id, the start of its id, or words from its first line.
fn find_item<'a>(items: &'a [InboxItem], given: &str) -> Result<&'a InboxItem, CliError> {
    let lower = given.trim().to_lowercase();
    if lower.is_empty() {
        return err("name an Inbox item: the start of its id, or words from its first line");
    }
    if let Some(item) = items.iter().find(|i| i.id == given) {
        return Ok(item);
    }
    let by_id: Vec<&InboxItem> = items.iter().filter(|i| lower.chars().count() >= 4 && i.id.to_lowercase().starts_with(&lower)).collect();
    let found = if by_id.is_empty() { items.iter().filter(|i| first_line(&i.text).to_lowercase().contains(&lower)).collect() } else { by_id };
    match found.as_slice() {
        [one] => Ok(one),
        [] => err(format!("no Inbox item matches '{}'. Run `promptpro inbox` to see them; --trash shows the trash.", given)),
        many => err(format!("'{}' matches {} Inbox items; use more words or the id", given, many.len())),
    }
}

/// The items of the Inbox or its trash, for finding one or offering them to Tab.
pub fn items(db: &Database, trash: bool) -> Result<Vec<InboxItem>, CliError> {
    match db.list_inbox(trash, i64::MAX) {
        // A library that no version with an Inbox has opened.
        Err(e) if e.to_string().contains("no such table") => Ok(Vec::new()),
        Err(e) if e.to_string().contains("no such column") => err("an older PromptPro made this library. Open PromptPro once to bring it up to date; one chosen with PROMPTPRO_DB_PATH is brought up to date by any command that changes it, such as add."),
        other => Ok(other?),
    }
}

pub fn cmd_inbox(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (verb, rest) = match a.rest.split_first() {
        Some((v, r)) if !v.starts_with("--") => (v.as_str(), r),
        _ => ("list", a.rest.as_slice()),
    };
    let (mut trash, mut limit, mut category, mut names) = (false, None, None, Vec::new());
    let mut i = 0;
    while i < rest.len() {
        match (verb, rest[i].as_str()) {
            ("list", "--trash") => trash = true,
            ("list", "--limit") => {
                let n = take_value(rest, &mut i, "--limit")?;
                limit = Some(n.parse::<usize>().ok().filter(|n| *n > 0).ok_or_else(|| CliError(format!("--limit needs a whole number above 0, not '{}'", n)))?);
            }
            ("save", "--category") => category = Some(checked_category(&take_value(rest, &mut i, "--category")?)?),
            (_, other) if other.starts_with("--") => return err(format!("inbox {} does not take {}", verb, other)),
            (_, name) => names.push(name),
        }
        i += 1;
    }
    match (verb, names.as_slice()) {
        ("list", []) => {
            let all = items(&open_library()?, trash)?;
            let shown = &all[..limit.unwrap_or(all.len()).min(all.len())];
            if a.json {
                emit(&json!({ "count": all.len(), "items": shown.iter().map(item_json).collect::<Vec<_>>() }))?;
            } else if all.is_empty() {
                println!("{}", if trash { "The Inbox trash is empty." } else { "The Inbox is empty." });
            } else {
                for i in shown {
                    let id = i.id.chars().take(8).collect::<String>();
                    println!("{:<8}  {:<16}  {}", one_line(&id, 8), one_line(i.source_app.as_deref().unwrap_or(""), 16), one_line(&transfer::menu_label(&i.text), usize::MAX));
                }
                if shown.len() < all.len() {
                    println!("{} of {} shown", shown.len(), all.len());
                }
            }
        }
        ("show", [name]) => {
            let db = open_library()?;
            let mut all = items(&db, false)?;
            all.extend(items(&db, true)?);
            let item = find_item(&all, name)?;
            if a.json { emit(&item_json(item))? } else { println!("{}", visible(&item.text)) }
        }
        ("save", [name]) => {
            let db = open_library_to_write()?;
            let p = db.write_alone(|| -> Result<_, CliError> {
                let all = items(&db, false)?;
                Ok(db.save_inbox_item(&find_item(&all, name)?.id, category.as_deref().unwrap_or(""))?)
            })?;
            let v = written(&db, &p);
            if a.json { emit(&v)? } else { println!("{}", p.id) }
            note_written(&v);
        }
        ("delete" | "restore", [name]) => {
            let db = open_library_to_write()?;
            let away = verb == "delete";
            let item = db.write_alone(|| -> Result<_, CliError> {
                let all = items(&db, !away)?;
                let item = find_item(&all, name)?.clone();
                db.set_inbox_deleted(&item.id, away)?;
                Ok(item)
            })?;
            if a.json {
                emit(&json!({ "id": item.id, "changed": true, "in_trash": away }))?;
            } else {
                println!("{}: {}", if away { "Moved to the Inbox trash" } else { "Back in the Inbox" }, one_line(&transfer::menu_label(&item.text), usize::MAX));
            }
        }
        ("show" | "save" | "delete" | "restore", _) => return err(format!("inbox {} takes one item; put words with spaces in quotes", verb)),
        ("list", _) => return err("inbox list takes no item. See `promptpro inbox --help`."),
        _ => return err(format!("inbox takes list, show, save, delete or restore, not {}", verb)),
    }
    Ok(0)
}
