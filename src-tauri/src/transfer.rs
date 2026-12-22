//! The export file: every context and prompt as JSON, read and written by the app and the command line
//! alike. Import merges: new prompts are added, a prompt that already exists is overwritten only by a
//! copy edited more recently.

use crate::db::{Context, Database, Prompt, Upsert};
use crate::{hidden, permissions};
use chrono::Utc;
use serde::{Deserialize, Serialize};

pub const EXPORT_FORMAT: &str = "promptpro-export";
pub const EXPORT_VERSION: u32 = 1;
pub const LABEL_CHARS: usize = 48;

/// One-line label: first non-blank line, whitespace collapsed, truncated with an ellipsis.
pub fn menu_label(text: &str) -> String {
    let line = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() > LABEL_CHARS {
        format!("{}…", line.chars().take(LABEL_CHARS - 1).collect::<String>())
    } else if line.is_empty() {
        "(blank)".to_string()
    } else {
        line
    }
}

/// The label of a prompt with hidden characters, for reports; the label itself is free of them.
pub fn hidden_label(text: &str) -> Option<String> {
    (!hidden::find(text).is_empty()).then(|| menu_label(&hidden::strip(text)))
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

/// A prompt an import added or updated.
#[derive(Debug)]
pub struct Change {
    pub id: String,
    pub label: String,
    pub outcome: Upsert,
}

pub fn import(db: &Database, json: &str) -> Result<ImportReport, String> {
    import_changes(db, json, false).map(|(report, _)| report)
}

/// Imports all of the file or, when any part of it fails, nothing. With `dry_run` it does the same
/// work and then undoes it, so what it reports is what an import would do.
pub fn import_changes(db: &Database, json: &str, dry_run: bool) -> Result<(ImportReport, Vec<Change>), String> {
    let data: Export = serde_json::from_str(json).map_err(|e| format!("not a PromptPro export: {e}"))?;
    if data.format != EXPORT_FORMAT {
        return Err(format!("not a PromptPro export (format \"{}\")", data.format));
    }
    if data.version > EXPORT_VERSION {
        return Err(format!("export version {} is newer than this PromptPro understands ({EXPORT_VERSION})", data.version));
    }
    db.in_transaction(!dry_run, || merge(db, data)).map_err(|e| e.to_string())
}

fn merge(db: &Database, data: Export) -> anyhow::Result<(ImportReport, Vec<Change>)> {
    let mut report = ImportReport::default();
    let mut changes = Vec::new();
    let known: Vec<String> = db.get_contexts()?.into_iter().map(|c| c.id).collect();
    for ctx in &data.contexts {
        if !known.contains(&ctx.id) {
            db.create_context(ctx)?;
            report.contexts_added += 1;
        }
    }
    let contexts: Vec<String> = db.get_contexts()?.into_iter().map(|c| c.id).collect();
    for mut prompt in data.prompts {
        if !contexts.contains(&prompt.context_id) {
            prompt.context_id = "default".into();
        }
        let outcome = db.upsert_prompt_if_newer(&prompt)?;
        match outcome {
            Upsert::Added => report.added += 1,
            Upsert::Updated => report.updated += 1,
            Upsert::Unchanged => {
                report.unchanged += 1;
                continue;
            }
        }
        if permissions::directives(&prompt.text, Some(db)).any() {
            report.needs_permission += 1;
        }
        report.hidden.extend(hidden_label(&prompt.text));
        changes.push(Change { label: menu_label(&hidden::strip(&prompt.text)), id: prompt.id, outcome });
    }
    Ok((report, changes))
}
