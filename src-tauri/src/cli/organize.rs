//! Contexts, libraries and categories: `promptpro context`, `library` and `category`. The rules are the
//! app's own: a context name is used once, a deleted context's prompts move to Default Context, and
//! renaming a category takes its subcategories (`Coding/Rust`) with it.

use super::*;
use promptpro_lib::db::{Context, Library, PIN_CATEGORY};

/// Every context, or every library, as its id and name.
type Named = Vec<(String, String)>;

pub fn contexts(db: &Database) -> Result<Named, CliError> {
    Ok(db.get_contexts()?.into_iter().map(|c| (c.id, c.name)).collect())
}

pub fn libraries(db: &Database) -> Result<Named, CliError> {
    Ok(db.get_libraries()?.into_iter().map(|l| (l.id, l.name)).collect())
}

/// Finds a context or a library by its id or its name; capitals make no difference in a name.
pub fn named(all: Named, what: &str, given: &str) -> Result<(String, String), CliError> {
    if let Some(found) = all.iter().find(|(id, _)| id == given) {
        return Ok(found.clone());
    }
    let wanted = given.trim().to_lowercase();
    let mut found: Named = all.iter().filter(|(_, name)| name.trim().to_lowercase() == wanted).cloned().collect();
    match found.len() {
        1 => Ok(found.remove(0)),
        0 => {
            let names: Vec<String> = all.iter().take(10).map(|(_, name)| one_line(name, 40)).collect();
            let more = if all.len() > 10 { format!(" and {} more", all.len() - 10) } else { String::new() };
            let have = if names.is_empty() { "there are none yet".into() } else { format!("there are: {}{}", names.join(", "), more) };
            err(format!("no {} is named '{}'; {}", what, given.trim(), have))
        }
        n => {
            let ids: Vec<String> = found.iter().map(|(id, name)| format!("  {}  {}", one_line(id, usize::MAX), one_line(name, 40))).collect();
            err(format!("{} {} names fit '{}'; use the id:\n{}", n, what, given.trim(), ids.join("\n")))
        }
    }
}

/// A name for a new context or library: on one line, and not in use.
fn new_name(all: &Named, what: &str, given: &str, own_id: &str) -> Result<String, CliError> {
    let name = given.trim();
    if name.is_empty() || name.chars().any(char::is_control) {
        return err(format!("the {} needs a name on one line", what));
    }
    match all.iter().find(|(id, n)| id != own_id && n.trim().to_lowercase() == name.to_lowercase()) {
        Some((_, taken)) => err(format!("a {} named '{}' already exists: nothing was changed", what, taken)),
        None => Ok(name.to_string()),
    }
}

fn prompts(n: usize) -> String {
    format!("{} prompt{}", n, if n == 1 { "" } else { "s" })
}

/// Prints what a command did: `v` as JSON, or `said` as a line.
fn tell(json: bool, v: Value, said: String) -> Result<i32, CliError> {
    if json {
        emit(&v)?;
    } else {
        println!("{}", said);
    }
    Ok(0)
}

/// A table of names with how many prompts each holds.
fn table(json: bool, key: &str, rows: Vec<Value>, none: &str) -> Result<i32, CliError> {
    if json {
        emit(&json!({ "count": rows.len(), key: rows }))?;
        return Ok(0);
    }
    if rows.is_empty() {
        println!("{}", none);
        return Ok(0);
    }
    println!("{:>7}  NAME", "PROMPTS");
    for r in &rows {
        println!("{:>7}  {}", r["prompts"].as_u64().unwrap_or(0), one_line(r["name"].as_str().unwrap_or(""), usize::MAX));
    }
    Ok(0)
}

/// The words after a subcommand, without `flag`, and whether `flag` was given.
fn words<'a>(rest: &'a [String], cmd: &str, flag: &str) -> Result<(Vec<&'a str>, bool), CliError> {
    let mut given = false;
    let mut words = Vec::new();
    for a in rest {
        match a.as_str() {
            a if !flag.is_empty() && a == flag => given = true,
            a if a.starts_with("--") => return err(format!("{} does not take {}", cmd, a)),
            a => words.push(a),
        }
    }
    Ok((words, given))
}

pub fn cmd_context(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (verb, rest) = a.rest.split_first().map_or(("list", &[][..]), |(v, r)| (v.as_str(), r));
    let (given, yes) = words(rest, &format!("context {}", verb), if verb == "delete" { "--yes" } else { "" })?;
    match (verb, given.as_slice()) {
        ("list", []) => {
            let db = open_library()?;
            let all = db.get_prompts()?;
            let rows = contexts(&db)?
                .into_iter()
                .map(|(id, name)| json!({ "prompts": all.iter().filter(|p| p.context_id == id).count(), "id": id, "name": name }))
                .collect();
            table(a.json, "contexts", rows, "There are no contexts yet.")
        }
        ("create", [name]) => {
            let db = open_library_to_write()?;
            let made = db.write_alone(|| -> Result<_, CliError> {
                let c = Context { id: uuid::Uuid::new_v4().to_string(), name: new_name(&contexts(&db)?, "context", name, "")?, user_id: "default".into() };
                db.create_context(&c)?;
                Ok(c)
            })?;
            tell(a.json, json!({ "id": made.id, "name": made.name, "changed": true }), format!("Created the context {}", one_line(&made.name, 60)))
        }
        ("rename", [context, name]) => {
            let db = open_library_to_write()?;
            let (id, old, new) = db.write_alone(|| -> Result<_, CliError> {
                let all = contexts(&db)?;
                let (id, old) = named(all.clone(), "context", context)?;
                if id == "default" {
                    return err(format!("{} cannot be renamed", one_line(&old, 60)));
                }
                let new = new_name(&all, "context", name, &id)?;
                db.rename_context(&id, &new)?;
                Ok((id, old, new))
            })?;
            tell(a.json, json!({ "id": id, "name": new, "changed": old != new }), format!("Renamed the context {} to {}", one_line(&old, 60), one_line(&new, 60)))
        }
        ("delete", [context]) => {
            let db = open_library_to_write()?;
            let (id, name, moved) = db.write_alone(|| -> Result<_, CliError> {
                let (id, name) = named(contexts(&db)?, "context", context)?;
                if id == "default" {
                    return err(format!("{} cannot be deleted", one_line(&name, 60)));
                }
                let holds = db.get_prompts_by_context(&id)?.len();
                if holds > 0 && !yes {
                    return err(format!("{} holds {}, which would move to Default Context, and nothing remembers which they were. To do that, add --yes. Nothing was changed.", one_line(&name, 60), prompts(holds)));
                }
                let moved = db.delete_context_rows(&id)?;
                Ok((id, name, moved))
            })?;
            let also = if moved > 0 { format!("; {} moved to Default Context", prompts(moved)) } else { String::new() };
            tell(a.json, json!({ "id": id, "name": name, "deleted": true, "moved": moved }), format!("Deleted the context {}{}", one_line(&name, 60), also))
        }
        ("list" | "create" | "rename" | "delete", _) => err(format!("context {} does not take that; put names with spaces in quotes. See `promptpro context --help`.", verb)),
        _ => err(format!("context takes list, create, rename or delete, not {}", verb)),
    }
}

pub fn cmd_library(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (verb, rest) = a.rest.split_first().map_or(("list", &[][..]), |(v, r)| (v.as_str(), r));
    let mut rest = rest.to_vec();
    let mut description = None;
    if let (true, Some(mut i)) = (verb == "create", rest.iter().position(|x| x == "--description")) {
        let at = i;
        description = Some(take_value(&rest, &mut i, "--description")?);
        rest.drain(at..=i);
    }
    let (given, _) = words(&rest, &format!("library {}", verb), "")?;
    match (verb, given.as_slice()) {
        ("list", []) => {
            let db = open_library()?;
            let mut rows = Vec::new();
            for l in db.get_libraries()? {
                rows.push(json!({ "prompts": db.library_prompt_ids(&l.id)?.len(), "id": l.id, "name": l.name, "description": l.description }));
            }
            table(a.json, "libraries", rows, "There are no libraries yet.")
        }
        ("create", [name]) => {
            let db = open_library_to_write()?;
            let made = db.write_alone(|| -> Result<_, CliError> {
                let name = new_name(&libraries(&db)?, "library", name, "")?;
                let description = description.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
                let l = Library { id: uuid::Uuid::new_v4().to_string(), name, owner_id: "default".into(), description };
                db.create_library(&l)?;
                Ok(l)
            })?;
            tell(a.json, json!({ "id": made.id, "name": made.name, "changed": true }), format!("Created the library {}", one_line(&made.name, 60)))
        }
        ("add" | "remove", [library, prompt]) => {
            let db = open_library_to_write()?;
            let adds = verb == "add";
            let (id, name, p, changed) = db.write_alone(|| -> Result<_, CliError> {
                let (id, name) = named(libraries(&db)?, "library", library)?;
                let mut all = db.get_prompts()?;
                if !adds {
                    let inside = db.library_prompt_ids(&id)?;
                    all.retain(|p| inside.contains(&p.id));
                    if all.is_empty() {
                        return err(format!("{} holds no prompts", one_line(&name, 60)));
                    }
                }
                let p = find_prompt(&all, prompt)?.clone();
                let changed = if adds { db.add_prompt_to_library(&id, &p.id)? } else { db.remove_prompt_from_library(&id, &p.id)?; true };
                Ok((id, name, p, changed))
            })?;
            let (prompt, library) = (one_line(&title(&p), 60), one_line(&name, 60));
            let said = match (adds, changed) {
                (true, true) => format!("Added to {}: {}", library, prompt),
                (true, false) => format!("Already in {}: {}", library, prompt),
                _ => format!("Removed from {}: {}", library, prompt),
            };
            tell(a.json, json!({ "id": id, "name": name, "prompt": p.id, "title": title(&p), "in_library": adds, "changed": changed }), said)
        }
        ("list" | "create" | "add" | "remove", _) => err(format!("library {} does not take that; put names with spaces in quotes. See `promptpro library --help`.", verb)),
        _ => err(format!("library takes list, create, add or remove, not {}", verb)),
    }
}

/// `category` after a rename of `old` to `new`; None when the rename does not touch it.
fn renamed(category: &str, old: &str, new: &str) -> Option<String> {
    let rest = category.strip_prefix(old)?;
    (rest.is_empty() || rest.starts_with('/')).then(|| format!("{}{}", new, rest))
}

pub fn cmd_category(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let (verb, rest) = a.rest.split_first().map_or(("list", &[][..]), |(v, r)| (v.as_str(), r));
    let (given, merge) = words(rest, &format!("category {}", verb), if verb == "rename" { "--merge" } else { "" })?;
    match (verb, given.as_slice()) {
        ("list", []) => {
            let mut counts: std::collections::BTreeMap<String, usize> = Default::default();
            for p in open_library()?.get_prompts()? {
                *counts.entry(p.category).or_default() += 1;
            }
            let rows = counts.into_iter().map(|(name, n)| json!({ "name": name, "prompts": n })).collect();
            table(a.json, "categories", rows, "There are no categories yet.")
        }
        ("rename", [old, new]) => {
            let db = open_library_to_write()?;
            let (old, new, moved) = db.write_alone(|| -> Result<_, CliError> {
                let mut new = checked_category(new)?;
                let all = db.get_prompts()?;
                let old = existing(&all, old)?;
                let others: Vec<Prompt> = all.iter().filter(|p| renamed(&p.category, &old, "").is_none()).cloned().collect();
                if others.iter().any(|p| renamed(&p.category.to_lowercase(), &new.to_lowercase(), "").is_some()) {
                    new = existing(&others, &new)?; // spelled as it is there, or there would be two
                    if !merge {
                        return err(format!("{} already holds prompts, and after a rename nothing tells the two apart. To put them together, add --merge. Nothing was changed.", one_line(&new, 60)));
                    }
                }
                // A favourite in Pinned is a pinned clip, and unpinning a clip deletes it for good.
                if old == PIN_CATEGORY || new == PIN_CATEGORY {
                    return err("Pinned holds the pinned clips: it cannot be renamed, and no category can become it");
                }
                let mut moved = 0;
                if old != new {
                    // The oldest first, each a moment later, so the app's newest-first order stays.
                    for p in all.iter().rev() {
                        if let Some(category) = renamed(&p.category, &old, &new) {
                            db.update_prompt(&Prompt { category, updated_at: chrono::Utc::now(), ..p.clone() })?;
                            moved += 1;
                        }
                    }
                }
                Ok((old, new, moved))
            })?;
            let said = format!("Renamed {} to {}: {} moved", one_line(&old, 60), one_line(&new, 60), prompts(moved));
            tell(a.json, json!({ "from": old, "name": new, "moved": moved, "changed": moved > 0 }), said)
        }
        ("list" | "rename", _) => err(format!("category {} does not take that; put names with spaces in quotes. See `promptpro category --help`.", verb)),
        _ => err(format!("category takes list or rename, not {}", verb)),
    }
}

/// The category, or the parent of categories, that `given` names: as written, or else in other capitals.
fn existing(all: &[Prompt], given: &str) -> Result<String, CliError> {
    let given = checked_category(given)?;
    let mut found: Vec<String> = Vec::new();
    for p in all {
        // `Coding/Rust/Async` is in three categories: itself, `Coding/Rust` and `Coding`.
        let ends = p.category.match_indices('/').map(|(i, _)| i).chain([p.category.len()]);
        for name in ends.map(|end| &p.category[..end]) {
            if name == given {
                return Ok(given);
            }
            if name.to_lowercase() == given.to_lowercase() && !found.iter().any(|f| f == name) {
                found.push(name.to_string());
            }
        }
    }
    match found.len() {
        1 => Ok(found.remove(0)),
        0 => err(format!("no prompt is in the category '{}'. `promptpro category list` shows them.", given)),
        _ => err(format!("'{}' fits {}; write one of them exactly", given, found.join(" and "))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rename_takes_subcategories_and_nothing_that_only_starts_alike() {
        assert_eq!(renamed("Coding", "Coding", "Dev").as_deref(), Some("Dev"));
        assert_eq!(renamed("Coding/Rust", "Coding", "Dev").as_deref(), Some("Dev/Rust"));
        assert_eq!(renamed("Coding tips", "Coding", "Dev"), None);
        assert_eq!(renamed("Work/Coding", "Coding", "Dev"), None);
    }

    #[test]
    fn a_name_is_found_by_id_or_in_any_capitals_and_an_unclear_one_is_refused() {
        let all: Named = [("1", "Été"), ("2", "Work"), ("3", "work ")].map(|(i, n)| (i.into(), n.into())).to_vec();
        assert_eq!(named(all.clone(), "library", "éTÉ").unwrap().0, "1");
        assert_eq!(named(all.clone(), "library", "3").unwrap().0, "3");
        assert!(named(all.clone(), "library", "WORK").unwrap_err().0.contains("use the id"));
        assert!(named(all, "library", "Home").unwrap_err().0.contains("no library is named 'Home'; there are: Été, Work"));
        assert!(named(Vec::new(), "library", "Home").unwrap_err().0.contains("none yet"));
    }
}
