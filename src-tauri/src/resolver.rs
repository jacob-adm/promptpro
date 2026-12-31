//! Template resolver shared by the desktop app and the browser native host.
//!
//! Supports mustache variables (`{{name}}`, filters, includes) and the ArsClip-compatible
//! bracket tokens (`[RUNCLIP]`, `[KEYS=...]`, `[SPLITLOOP]`, clipboard transforms, ...).
//! Token names are kept for compatibility; the implementation is PromptPro's own.

use crate::db::{Database, Prompt};
use arboard::Clipboard;
use chrono::Local;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct VariableSpec {
    pub raw: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_value: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_include: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter: Option<String>,
}


/// Parses a variable token into a structured specification
/// Filter names `apply_filter` knows, so `{{name=default|upper}}` can be told from a choice list.
const FILTER_NAMES: &[&str] = &["trim", "upper", "uppercase", "lower", "lowercase", "title", "capitalize", "capwords", "reverse", "inverse", "swapcase", "swap_case", "unescape", "unescape_html", "clean_spaces", "squeeze_spaces", "dedup_lines", "unique", "dedup", "sort", "sort_desc", "line_count", "word_count", "char_count", "truncate", "replace", "regex", "format", "date_format", "codeblock", "json", "json_escape", "single_line", "extract_urls", "urls", "extract_emails", "emails", "split"];

/// The value of `KEY="value"` (or `KEY=value`, up to a space) in a bracket token, matched without case.
fn quoted_attr(rest: &str, key: &str) -> Option<String> {
    let at = rest.to_uppercase().find(key)?;
    let after = rest[at + key.len()..].trim_start();
    let value = match after.strip_prefix('"') {
        Some(q) => &q[..q.find('"')?],
        None => after.split_whitespace().next().unwrap_or(""),
    };
    Some(value.to_string())
}

pub fn parse_variable_spec(raw: &str) -> Option<VariableSpec> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. Pipe filter: e.g. "clipboard | trim" or "var | codeblock:rust". Without spaces, as in
    // "name=ada|upper", a last part that names a known filter is the filter, unless the part before
    // it is a choice list ("tone:A|B"), where "|" separates choices.
    let (base_part, filter_part) = if let Some(idx) = trimmed.find(" | ") {
        let left = trimmed[..idx].trim();
        let right = trimmed[idx + 3..].trim();
        (left, if right.is_empty() { None } else { Some(right.to_string()) })
    } else if let Some(idx) = trimmed.rfind('|') {
        let (left, right) = (trimmed[..idx].trim(), trimmed[idx + 1..].trim());
        let filter_name = right.split(':').next().unwrap_or("").to_lowercase();
        let is_choice_list = left.split('=').next().unwrap_or("").contains(':');
        if !is_choice_list && FILTER_NAMES.contains(&filter_name.as_str()) {
            (left, Some(right.to_string()))
        } else {
            (trimmed, None)
        }
    } else {
        (trimmed, None)
    };

    if base_part.is_empty() {
        return None;
    }

    // 0. ArsClip [PROMPT="name" ...] or [PROMPTOPTIONS="name" OPTIONS="a|b"] syntax
    let upper = base_part.to_uppercase();
    if upper.starts_with("PROMPT=") || upper.starts_with("PROMPTOPTIONS=") {
        let is_opts = upper.starts_with("PROMPTOPTIONS=");
        let after_prefix = if is_opts {
            &base_part[14..]
        } else {
            &base_part[7..]
        };

        let mut name = String::new();
        let mut rest = after_prefix.trim();
        if rest.starts_with('"') {
            if let Some(end_quote) = rest[1..].find('"') {
                name = rest[1..=end_quote].to_string();
                rest = rest[end_quote + 2..].trim();
            }
        }
        if name.is_empty() {
            if let Some(space_idx) = rest.find(' ') {
                name = rest[..space_idx].trim().to_string();
                rest = rest[space_idx..].trim();
            } else {
                name = rest.trim().to_string();
                rest = "";
            }
        }

        let mut options = Vec::new();
        let rest_upper = rest.to_uppercase();
        if let Some(opt_idx) = rest_upper.find("OPTIONS=") {
            let after_opt = rest[opt_idx + 8..].trim();
            let opt_str = if after_opt.starts_with('"') {
                if let Some(end_q) = after_opt[1..].find('"') {
                    &after_opt[1..=end_q]
                } else {
                    after_opt.trim_matches('"')
                }
            } else {
                after_opt
            };
            options = opt_str
                .split('|')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
        }

        // [PROMPT="name" DEFAULT="value"]: the answer used when none is given; a choice list's first option otherwise.
        let def_val = quoted_attr(rest, "DEFAULT=").or_else(|| options.first().cloned());

        return Some(VariableSpec {
            raw: raw.to_string(),
            name,
            default_value: def_val,
            options,
            is_include: false,
            filter: filter_part,
        });
    }

    // 2. Include directive: e.g. "include:PromptName"
    if let Some(target) = base_part.strip_prefix("include:") {
        let name = target.trim().to_string();
        return Some(VariableSpec {
            raw: raw.to_string(),
            name,
            default_value: None,
            options: Vec::new(),
            is_include: true,
            filter: filter_part,
        });
    }

    // 2b. Multi-clip queue reference: e.g. "clip:0", "clip:1"
    if base_part.to_lowercase().starts_with("clip:") {
        return Some(VariableSpec {
            raw: raw.to_string(),
            name: base_part.to_lowercase(),
            default_value: None,
            options: Vec::new(),
            is_include: false,
            filter: filter_part,
        });
    }

    // 3. Choice options: e.g. "tone:Concise|Detailed|Academic=Concise"
    if let Some(colon_idx) = base_part.find(':') {
        let name = base_part[..colon_idx].trim().to_string();
        let opts_raw = base_part[colon_idx + 1..].trim();
        let (opts_str, default_val) = if let Some(eq_idx) = opts_raw.find('=') {
            let opts = opts_raw[..eq_idx].trim();
            let def = opts_raw[eq_idx + 1..].trim().to_string();
            (opts, if def.is_empty() { None } else { Some(def) })
        } else {
            (opts_raw, None)
        };

        let options: Vec<String> = opts_str
            .split('|')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        return Some(VariableSpec {
            raw: raw.to_string(),
            name,
            default_value: default_val,
            options,
            is_include: false,
            filter: filter_part,
        });
    }

    // 4. Default value without choices: e.g. "role=Senior Engineer"
    if let Some(eq_idx) = base_part.find('=') {
        let name = base_part[..eq_idx].trim().to_string();
        let def = base_part[eq_idx + 1..].trim().to_string();
        return Some(VariableSpec {
            raw: raw.to_string(),
            name,
            default_value: if def.is_empty() { None } else { Some(def) },
            options: Vec::new(),
            is_include: false,
            filter: filter_part,
        });
    }

    // 5. Plain variable
    Some(VariableSpec {
        raw: raw.to_string(),
        name: base_part.to_string(),
        default_value: None,
        options: Vec::new(),
        is_include: false,
        filter: filter_part,
    })
}

pub fn is_system_or_include(spec: &VariableSpec) -> bool {
    let lower = spec.name.to_lowercase();
    spec.is_include
        || lower == "popclip"
        || lower.starts_with("clip:")
        || lower.starts_with("random:")
        || lower.starts_with("#split")
        || lower == "/split"
        || (lower.starts_with("clipboard(") && lower.ends_with(')'))
        || matches!(
            lower.as_str(),
            "clipboard"
                | "selection"
                | "date"
                | "time"
                | "datetime"
                | "uuid"
                | "guid"
                | "page_url"
                | "page_title"
                | "active_domain"
                | "url"
                | "title"
                | "domain"
        )
}

/// Extracts structured VariableSpecs from template text
pub fn extract_variable_specs(template: &str) -> Vec<VariableSpec> {
    let mut specs = Vec::new();
    let mut seen_names = std::collections::HashSet::new();

    // 1. Scan {{...}}
    let mut chars = template.chars().peekable();
    let mut buf = String::new();
    let mut in_var = false;

    while let Some(c) = chars.next() {
        if !in_var {
            if c == '{' && chars.peek() == Some(&'{') {
                chars.next();
                in_var = true;
                buf.clear();
            }
        } else if c == '}' && chars.peek() == Some(&'}') {
            chars.next();
            in_var = false;
            if let Some(spec) = parse_variable_spec(&buf) {
                if !is_system_or_include(&spec) && seen_names.insert(spec.name.clone()) {
                    specs.push(spec);
                }
            }
            buf.clear();
        } else {
            buf.push(c);
        }
    }

    // 2. Scan [PROMPT:var]
    let mut rest = template;
    while let Some(idx) = rest.find("[PROMPT:") {
        let after = &rest[idx + 8..];
        if let Some(end_idx) = after.find(']') {
            let token = &after[..end_idx];
            if let Some(spec) = parse_variable_spec(token) {
                if !is_system_or_include(&spec) && seen_names.insert(spec.name.clone()) {
                    specs.push(spec);
                }
            }
            rest = &after[end_idx + 1..];
        } else {
            break;
        }
    }

    // 3. Scan [PROMPT=...] and [PROMPTOPTIONS=...]
    for prefix in &["[PROMPT=", "[PROMPTOPTIONS="] {
        let mut r = template;
        while let Some(idx) = r.find(prefix) {
            let token_start = idx + 1;
            let after = &r[token_start..];
            if let Some(end_idx) = after.find(']') {
                let token = &after[..end_idx];
                if let Some(spec) = parse_variable_spec(token) {
                    if !is_system_or_include(&spec) && seen_names.insert(spec.name.clone()) {
                        specs.push(spec);
                    }
                }
                r = &after[end_idx + 1..];
            } else {
                break;
            }
        }
    }

    // Inside a loop these are the piece and its number, filled in by the loop.
    if template.contains("{{#split") || template.contains("[SPLITLOOP") {
        specs.retain(|s| !matches!(s.name.as_str(), "item" | "index" | "index0"));
    }

    specs
}

/// Extracts variable names
pub fn extract_variables(template: &str) -> Vec<String> {
    extract_variable_specs(template)
        .into_iter()
        .map(|s| s.name)
        .collect()
}

pub fn unescape_filter_arg(s: &str) -> String {
    s.replace("\\n", "\n")
        .replace("\\t", "\t")
        .replace("\\r", "\r")
        .replace("\\\\", "\\")
}

/// A formatted date as text, or None when the format does not exist or does not fit the value.
/// `to_string()` panics on those.
fn date_text(date: impl std::fmt::Display) -> Option<String> {
    use std::fmt::Write;
    let mut text = String::new();
    write!(text, "{date}").ok().map(|_| text)
}

pub fn translate_date_spec(spec: &str) -> String {
    spec.replace("YYYY", "%Y")
        .replace("yyyy", "%Y")
        .replace("MM", "%m")
        .replace("DD", "%d")
        .replace("dd", "%d")
        .replace("HH", "%H")
        .replace("mm", "%M")
        .replace("ss", "%S")
}

pub fn filter_unescape_html(text: &str) -> String {
    let unescaped = text
        .replace("&nbsp;", " ")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&");

    if let Ok(num_re) = pattern(r"&#(\d+);") {
        let intermediate = num_re.replace_all(&unescaped, |caps: &regex::Captures| {
            if let Ok(code) = caps[1].parse::<u32>() {
                if let Some(ch) = char::from_u32(code) {
                    return ch.to_string();
                }
            }
            caps[0].to_string()
        });
        if let Ok(hex_re) = pattern(r"(?i)&#x([0-9a-f]+);") {
            return hex_re.replace_all(&intermediate, |caps: &regex::Captures| {
                if let Ok(code) = u32::from_str_radix(&caps[1], 16) {
                    if let Some(ch) = char::from_u32(code) {
                        return ch.to_string();
                    }
                }
                caps[0].to_string()
            }).to_string();
        }
        return intermediate.to_string();
    }
    unescaped
}

pub fn filter_clean_spaces(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut out = Vec::new();
    let mut consecutive_empty = 0;
    for line in normalized.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            consecutive_empty += 1;
            if consecutive_empty <= 1 {
                out.push(String::new());
            }
        } else {
            consecutive_empty = 0;
            let collapsed = trimmed
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            out.push(collapsed);
        }
    }
    out.join("\n")
}

pub fn filter_strip_html(text: &str) -> String {
    let br_re = pattern(r"(?i)<br\s*/?>").unwrap();
    let with_br = br_re.replace_all(text, "\n");
    let block_re = pattern(r"(?i)</(?:p|div|li|tr|h[1-6])>").unwrap();
    let with_blocks = block_re.replace_all(&with_br, "\n");
    let tag_re = pattern(r"<[^>]+>").unwrap();
    let stripped = tag_re.replace_all(&with_blocks, "");
    let unescaped = filter_unescape_html(&stripped);
    filter_clean_spaces(&unescaped)
}

pub fn filter_dedup_lines(text: &str) -> String {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for line in text.lines() {
        if seen.insert(line) {
            out.push(line);
        }
    }
    out.join("\n")
}

pub fn filter_sort_lines(text: &str, desc: bool) -> String {
    let mut lines: Vec<&str> = text.lines().collect();
    if desc {
        lines.sort_by(|a, b| b.cmp(a));
    } else {
        lines.sort();
    }
    lines.join("\n")
}

pub fn filter_inverse_case(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_uppercase() {
                c.to_lowercase().to_string()
            } else if c.is_lowercase() {
                c.to_uppercase().to_string()
            } else {
                c.to_string()
            }
        })
        .collect()
}

pub fn generate_random_range(min: i64, max: i64) -> i64 {
    if min >= max {
        return min;
    }
    let u = Uuid::new_v4();
    let bytes = u.as_bytes();
    let num = u64::from_le_bytes(bytes[0..8].try_into().unwrap_or([0; 8]));
    let range = (max - min + 1) as u64;
    min + (num % range) as i64
}

pub fn filter_html_table_to_markdown(html: &str) -> String {
    let table_re = match pattern(r"(?is)<table[^>]*>(.*?)</table>") {
        Ok(r) => r,
        Err(_) => return html.to_string(),
    };
    if !table_re.is_match(html) {
        return html.to_string();
    }
    let tr_re = match pattern(r"(?is)<tr[^>]*>(.*?)</tr>") {
        Ok(r) => r,
        Err(_) => return html.to_string(),
    };
    let cell_re = match pattern(r"(?is)<(?:th|td)[^>]*>(.*?)</(?:th|td)>") {
        Ok(r) => r,
        Err(_) => return html.to_string(),
    };
    let tag_re = match pattern(r"<[^>]+>") {
        Ok(r) => r,
        Err(_) => return html.to_string(),
    };

    table_re.replace_all(html, |caps: &regex::Captures| {
        let table_body = &caps[1];
        let mut rows: Vec<Vec<String>> = Vec::new();
        for tr_cap in tr_re.captures_iter(table_body) {
            let row_body = &tr_cap[1];
            let mut cells: Vec<String> = Vec::new();
            for c_cap in cell_re.captures_iter(row_body) {
                let cell_raw = &c_cap[1];
                let no_tags = tag_re.replace_all(cell_raw, "");
                let unescaped = filter_unescape_html(&no_tags);
                let cleaned = unescaped.replace('|', "\\|").replace('\r', "").replace('\n', " ").trim().to_string();
                cells.push(cleaned);
            }
            if !cells.is_empty() {
                rows.push(cells);
            }
        }
        if rows.is_empty() {
            return String::new();
        }
        let max_cols = rows.iter().map(|r| r.len()).max().unwrap_or(0);
        if max_cols == 0 {
            return String::new();
        }
        let mut lines = Vec::new();
        for (i, row) in rows.iter().enumerate() {
            let mut padded = row.clone();
            while padded.len() < max_cols {
                padded.push(String::new());
            }
            lines.push(format!("| {} |", padded.join(" | ")));
            if i == 0 {
                let sep: Vec<String> = (0..max_cols).map(|_| "---".to_string()).collect();
                lines.push(format!("| {} |", sep.join(" | ")));
            }
        }
        lines.join("\n")
    }).to_string()
}

pub fn filter_extract_urls(text: &str) -> String {
    if let Ok(re) = pattern(r#"(?i)https?://[^\s"'<>\)]+"#) {
        let mut seen = std::collections::HashSet::new();
        let mut out = Vec::new();
        for cap in re.captures_iter(text) {
            let raw = cap.get(0).map(|m| m.as_str()).unwrap_or("");
            let clean = raw.trim_end_matches(&['.', ',', ';', ':'][..]);
            if seen.insert(clean) {
                out.push(clean);
            }
        }
        out.join("\n")
    } else {
        String::new()
    }
}

pub fn filter_extract_emails(text: &str) -> String {
    if let Ok(re) = pattern(r#"(?i)[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}"#) {
        let mut seen = std::collections::HashSet::new();
        let mut out = Vec::new();
        for cap in re.captures_iter(text) {
            let raw = cap.get(0).map(|m| m.as_str()).unwrap_or("").to_lowercase();
            if seen.insert(raw.clone()) {
                out.push(raw);
            }
        }
        out.join("\n")
    } else {
        String::new()
    }
}

/// Applies text filter transformations (ArsClip / Unix style)
pub fn apply_filter(text: &str, filter: &str) -> String {
    let parts: Vec<&str> = filter.splitn(2, ':').collect();
    let filter_name = parts[0].trim().to_lowercase();
    let filter_arg = parts.get(1).map(|s| s.trim());

    match filter_name.as_str() {
        "trim" => text.trim().to_string(),
        "upper" | "uppercase" => text.to_uppercase(),
        "lower" | "lowercase" => text.to_lowercase(),
        "title" | "capitalize" | "capwords" => {
            let mut result = String::new();
            let mut capitalize_next = true;
            for c in text.chars() {
                if c.is_alphanumeric() {
                    if capitalize_next {
                        result.extend(c.to_uppercase());
                        capitalize_next = false;
                    } else {
                        result.extend(c.to_lowercase());
                    }
                } else if c == '\'' {
                    result.push(c);
                } else {
                    result.push(c);
                    capitalize_next = true;
                }
            }
            result
        }
        "reverse" => text.chars().rev().collect(),
        "inverse" | "swapcase" | "swap_case" => filter_inverse_case(text),
        "strip_html" | "striphtml" | "html2text" => filter_strip_html(text),
        "unescape" | "unescape_html" => filter_unescape_html(text),
        "clean_spaces" | "squeeze_spaces" => filter_clean_spaces(text),
        "dedup_lines" | "unique" | "dedup" => filter_dedup_lines(text),
        "sort" => {
            let is_desc = filter_arg.map(|a| a.eq_ignore_ascii_case("desc")).unwrap_or(false);
            filter_sort_lines(text, is_desc)
        }
        "sort_desc" => filter_sort_lines(text, true),
        "line_count" => text.lines().count().to_string(),
        "word_count" => text.split_whitespace().count().to_string(),
        "char_count" => text.chars().count().to_string(),
        "truncate" => {
            if let Some(arg) = filter_arg {
                if let Ok(limit) = arg.parse::<usize>() {
                    let chars: Vec<char> = text.chars().collect();
                    if chars.len() > limit {
                        let mut truncated: String = chars[..limit].iter().collect();
                        truncated.push('…');
                        return truncated;
                    }
                }
            }
            text.to_string()
        }
        "replace" => {
            if let Some(arg) = filter_arg {
                let r_parts: Vec<&str> = arg.splitn(2, ':').collect();
                if r_parts.len() == 2 {
                    let from_str = unescape_filter_arg(r_parts[0]);
                    let to_str = unescape_filter_arg(r_parts[1]);
                    return text.replace(&from_str, &to_str);
                }
            }
            text.to_string()
        }
        "regex" => {
            if let Some(arg) = filter_arg {
                let r_parts: Vec<&str> = arg.splitn(2, ':').collect();
                if r_parts.len() == 2 {
                    let pattern = r_parts[0];
                    let replacement = unescape_filter_arg(r_parts[1]);
                    if let Ok(re) = Regex::new(pattern) {
                        return re.replace_all(text, replacement.as_str()).to_string();
                    }
                }
            }
            text.to_string()
        }
        "format" | "date_format" => {
            if let Some(spec) = filter_arg {
                let chrono_spec = translate_date_spec(spec);
                let formatted = if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(text) {
                    date_text(dt.format(&chrono_spec))
                } else if let Ok(naive_dt) = chrono::NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M:%S") {
                    date_text(naive_dt.format(&chrono_spec))
                } else if let Ok(naive_d) = chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d") {
                    date_text(naive_d.format(&chrono_spec))
                } else {
                    date_text(Local::now().format(&chrono_spec))
                };
                return formatted.unwrap_or_else(|| text.to_string());
            }
            text.to_string()
        }
        "codeblock" => {
            let lang = filter_arg.unwrap_or("");
            format!("```{}\n{}\n```", lang, text)
        }
        "json" | "json_escape" => {
            serde_json::to_string(text).unwrap_or_else(|_| text.to_string())
        }
        "single_line" => {
            text.replace('\r', "")
                .replace('\n', " ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        }
        "html_table_to_markdown" | "table2md" => filter_html_table_to_markdown(text),
        "extract_urls" | "urls" => filter_extract_urls(text),
        "extract_emails" | "emails" => filter_extract_emails(text),
        "split" => {
            if let Some(arg) = filter_arg {
                let parts: Vec<&str> = arg.splitn(2, ':').collect();
                let sep = parts.first().copied().unwrap_or(",");
                let idx: usize = parts.get(1).and_then(|p| p.parse().ok()).unwrap_or(0);
                let pieces: Vec<&str> = text.split(sep).collect();
                return pieces.get(idx).copied().unwrap_or("").to_string();
            }
            text.to_string()
        }
        _ => text.to_string(),
    }
}

struct SecretRules {
    patterns: Vec<(String, Regex)>,
    password_min: usize,
    password_max: usize,
}

/// The rule set shared with the TypeScript scanner (`src/shared/secretRules.json`).
fn secret_rules() -> &'static SecretRules {
    static RULES: std::sync::OnceLock<SecretRules> = std::sync::OnceLock::new();
    RULES.get_or_init(|| {
        let raw: serde_json::Value =
            serde_json::from_str(include_str!("../../src/shared/secretRules.json")).expect("secretRules.json is valid JSON");
        let patterns = raw["rules"]
            .as_array()
            .expect("secretRules.json has a rules array")
            .iter()
            .map(|r| {
                let pat = r["pattern"].as_str().expect("rule has a pattern");
                let kind = r["type"].as_str().expect("rule has a type").to_string();
                let full = if r["ignoreCase"].as_bool() == Some(true) { format!("(?i){pat}") } else { pat.to_string() };
                (kind, Regex::new(&full).expect("secret rule compiles"))
            })
            .collect();
        let sp = &raw["standalonePassword"];
        SecretRules {
            patterns,
            password_min: sp["minLength"].as_u64().unwrap_or(10) as usize,
            password_max: sp["maxLength"].as_u64().unwrap_or(64) as usize,
        }
    })
}

/// A clip that is one token mixing lower case, upper case, digits and symbols, such as a password.
fn looks_like_standalone_password(t: &str, rules: &SecretRules) -> bool {
    let n = t.chars().count();
    if n < rules.password_min || n > rules.password_max || t.chars().any(char::is_whitespace) || t.contains("://") {
        return false;
    }
    if t.contains('@') && t.rsplit('@').next().is_some_and(|d| d.contains('.')) {
        return false; // an email address
    }
    t.chars().any(|c| c.is_lowercase())
        && t.chars().any(|c| c.is_uppercase())
        && t.chars().any(|c| c.is_ascii_digit())
        && t.chars().any(|c| !c.is_alphanumeric())
}

/// Checks if text contains a secret (API key, password, credential or card number) anywhere in it.
pub fn is_sensitive_clipboard(text: &str) -> bool {
    !secret_findings(text).is_empty()
}

/// One kind of secret found by `secret_findings`; `line` is where it starts (1-based), if it lies on one line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SecretFinding {
    pub kind: String,
    pub line: Option<usize>,
}

/// The kinds of secret in the text, with the same rules as `is_sensitive_clipboard` and the
/// TypeScript scanner. The secret itself is never part of a finding.
pub fn secret_findings(text: &str) -> Vec<SecretFinding> {
    let rules = secret_rules();
    let t = text.trim();
    let lead = text.len() - text.trim_start().len();
    // Every match of every rule is a finding, except that one piece of text is one secret: when
    // matches overlap (`token: ghp_…` is also a Password Assignment, `sk-ant-…` also looks like an
    // OpenAI key), only the most specific kind is kept. Rules are taken in their listed order, and
    // the broad Password Assignment rule last.
    let mut matches: Vec<(bool, usize, &String, std::ops::Range<usize>)> = Vec::new();
    for (rank, (kind, re)) in rules.patterns.iter().enumerate() {
        matches.extend(re.find_iter(t).map(|m| (kind == "Password Assignment", rank, kind, m.range())));
    }
    matches.sort_by_key(|(broad, rank, _, r)| (*broad, *rank, r.start));
    let mut kept: Vec<(&String, std::ops::Range<usize>)> = Vec::new();
    for (_, _, kind, r) in matches {
        if !kept.iter().any(|(_, s)| s.start < r.end && r.start < s.end) {
            kept.push((kind, r));
        }
    }
    kept.sort_by_key(|(_, r)| r.start);
    let mut found: Vec<SecretFinding> = Vec::new();
    for (kind, r) in kept {
        let f = SecretFinding { kind: kind.clone(), line: Some(text[..lead + r.start].matches('\n').count() + 1) };
        if !found.contains(&f) {
            found.push(f);
        }
    }
    if found.is_empty() && looks_like_standalone_password(t, rules) {
        found.push(SecretFinding { kind: "Password".to_string(), line: None });
    }
    found
}

/// Checks if a domain is a sensitive/ignored domain (password managers, banking portals, identity providers)
pub fn is_ignored_domain(domain: &str) -> bool {
    let d = domain.trim().to_lowercase();
    let clean = d.trim_start_matches("www.");
    let ignored = [
        "1password.com",
        "bitwarden.com",
        "vault.bitwarden.com",
        "dashlane.com",
        "lastpass.com",
        "keepersecurity.com",
        "nordpass.com",
        "roboform.com",
        "chase.com",
        "bankofamerica.com",
        "wellsfargo.com",
        "citi.com",
        "paypal.com",
        "login.gov",
        "accounts.google.com",
        "microsoftonline.com",
        "okta.com",
        "auth0.com",
    ];
    for item in &ignored {
        if clean == *item || clean.ends_with(&format!(".{}", item)) {
            return true;
        }
    }
    false
}

/// Whether filling the template reads the system clipboard: only when a `{{...}}` or `[...]` token
/// uses it, in any letter case. The word in plain text, as in "paste the clipboard here", does not.
pub fn needs_clipboard(text: &str) -> bool {
    static TOKEN: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let token = TOKEN.get_or_init(|| Regex::new(r"\{\{[^{}]*\}\}|\[[^\[\]\n]*\]").expect("token pattern compiles"));
    text.contains("{{#split")
        || token.find_iter(text).any(|m| {
            let t = m.as_str().to_lowercase();
            t.contains("clipboard") || t.contains("clip:") || t.contains("popclip") || t == "[splitloop]"
        })
}

pub static CLIPBOARD_MUTEX: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TemplateResolution {
    pub text: String,
    pub auto_submit: bool,
    pub clipboard_only: bool,
    pub disable_monitoring: bool,
    pub mimic: bool,
    pub mimic_delay_ms: Option<u64>,
    /// Files the prompt reads ({{file:...}}, [CLIPBOARDFROMFILE]) and writes ([TOTEXTFILE]).
    pub file_reads: Vec<String>,
    /// Date tokens left as written because their format does not exist.
    pub bad_dates: Vec<String>,
    pub file_writes: Vec<String>,
    /// The clips that [POPCLIP] and {{popclip}} took, in the order they appear in the prompt.
    pub popped: Vec<String>,
    /// How many of those codes the prompt has; more than `popped` when there were too few clips.
    pub clips_needed: usize,
    /// The clips in `popped` that came from the caller, not from [NEWCLIP] or [PUSHCLIPBOARD] in the prompt.
    pub taken: Vec<String>,
    /// The highest clip number the prompt names, as in {{clip:2}}; 0 when it names none.
    pub highest_clip: usize,
    /// The first clip number named that the queue does not have.
    pub missing_clip: Option<usize>,
    /// The texts of the prompts it includes, in the order they were put in.
    pub included: Vec<String>,
    /// Includes and repeat counts left as written, each with the reason. Such a prompt is not used.
    pub problems: Vec<String>,
}

/// The largest count in a code such as [TAB=3]. One prompt could otherwise ask for more memory than there is.
const MAX_REPEAT: usize = 1000;

/// The one prompt an include names: by its id, or by its category or the start of its text. Two that fit are
/// refused, so a prompt added later never takes another one's place. `template` is the prompt being filled,
/// which may be in the category it names.
fn included_prompt<'a>(prompts: &'a [Prompt], name: &str, template: &str) -> Result<&'a Prompt, String> {
    if let Some(p) = prompts.iter().find(|p| p.id == name) {
        return Ok(p);
    }
    let wanted = name.trim().to_lowercase();
    if wanted.is_empty() {
        return Err("an include in this prompt names no prompt".to_string());
    }
    let fits: Vec<&Prompt> = prompts
        .iter()
        .filter(|p| p.text != template && (p.category.to_lowercase() == wanted || p.text.to_lowercase().starts_with(&wanted)))
        .collect();
    match fits[..] {
        [one] => Ok(one),
        [] => Err(format!("this prompt includes \"{name}\", and no prompt has that name")),
        _ => Err(format!("this prompt includes \"{name}\", and {} prompts fit that name: write more of how it starts, or its id", fits.len())),
    }
}

/// Whether resolving may touch the file system. A preview never does: it only lists the files.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FileAccess {
    Allowed,
    None,
}

/// Resolves template variables using context, filters, clip queues, split loops, sub-prompts, and page context
#[allow(clippy::too_many_arguments)]
pub fn resolve_template_context(
    template: &str,
    variables: &HashMap<String, String>,
    selection: Option<&str>,
    clip_queue: Option<&[String]>,
    db: Option<&Database>,
    page_url: Option<&str>,
    page_title: Option<&str>,
    active_domain: Option<&str>,
) -> TemplateResolution {
    resolve_with(template, variables, selection, clip_queue, db, page_url, page_title, active_domain, None, FileAccess::Allowed)
}

/// Resolves like `resolve_template_context` but reads and writes no file: `{{file:path}}` shows as
/// `[file: path]`, and the files the prompt would read or write are listed in the result.
#[allow(clippy::too_many_arguments)]
pub fn preview_template_context(
    template: &str,
    variables: &HashMap<String, String>,
    selection: Option<&str>,
    clip_queue: Option<&[String]>,
    db: Option<&Database>,
    page_url: Option<&str>,
    page_title: Option<&str>,
    active_domain: Option<&str>,
) -> TemplateResolution {
    resolve_with(template, variables, selection, clip_queue, db, page_url, page_title, active_domain, None, FileAccess::None)
}

/// Resolves a prompt that uses the clip queue. [POPCLIP] and {{popclip}} take `clips` in order. In a code
/// with a number, such as {{clip:1}}, 1 is the clip pasted next and 0 is the clipboard. Codes that move or
/// remove clips act on this prompt only. A code with no clip stays as written: the caller compares `popped`
/// with `clips_needed` and looks at `missing_clip`.
pub fn resolve_with_clips(template: &str, variables: &HashMap<String, String>, clips: &[String], db: Option<&Database>) -> TemplateResolution {
    resolve_with(template, variables, None, None, db, None, None, None, Some(clips), FileAccess::Allowed)
}

/// Like `resolve_with_clips` but reads and writes no file. `clipboard` is used in place of the real one.
pub fn preview_with_clips(
    template: &str,
    variables: &HashMap<String, String>,
    selection: Option<&str>,
    clipboard: Option<&[String]>,
    clips: &[String],
    db: Option<&Database>,
) -> TemplateResolution {
    resolve_with(template, variables, selection, clipboard, db, None, None, None, Some(clips), FileAccess::None)
}

/// A pattern of this module, compiled once: resolving one text uses dozens, and an import resolves thousands.
fn pattern(source: &'static str) -> Result<Regex, regex::Error> {
    static COMPILED: std::sync::OnceLock<std::sync::Mutex<HashMap<&'static str, Regex>>> = std::sync::OnceLock::new();
    let mut compiled = COMPILED.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
    if let Some(known) = compiled.get(source) {
        return Ok(known.clone());
    }
    let new = Regex::new(source)?;
    compiled.insert(source, new.clone());
    Ok(new)
}

/// Keeps `text` aside and returns the mark that stands for it until everything else is filled in, so
/// codes inside a file or a clip stay text and are never obeyed.
fn hold(held: &mut Vec<String>, text: String) -> String {
    held.push(text);
    format!("\u{E000}{}\u{E001}", held.len() - 1)
}

/// Puts the held texts in place of their marks, in one pass, and undoes `quote` everywhere else: a mark inside
/// a held text or a quoted one stays as it is.
fn release(text: &str, held: &[String]) -> String {
    static MARK: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let mark = MARK.get_or_init(|| Regex::new("\u{E000}(\\d+)\u{E001}").expect("mark pattern compiles"));
    let (mut out, mut end) = (String::new(), 0);
    for caps in mark.captures_iter(text) {
        let whole = caps.get(0).expect("a match has a whole");
        out.push_str(&unquote(&text[end..whole.start()]));
        out.push_str(caps[1].parse::<usize>().ok().and_then(|n| held.get(n)).map_or(whole.as_str(), String::as_str));
        end = whole.end();
    }
    out + &unquote(&text[end..])
}

/// The characters codes are made of, and what stands for them in text from outside the prompt. The stand-ins
/// are code points Unicode reserves as never being characters.
const QUOTED: [(char, char); 6] =
    [('[', '\u{FDD0}'), (']', '\u{FDD1}'), ('{', '\u{FDD2}'), ('}', '\u{FDD3}'), ('\u{E000}', '\u{FDD4}'), ('\u{E001}', '\u{FDD5}')];

/// Text from outside the prompt that can still be split, searched or changed (the clipboard, the selection, the
/// page's title and address, the answer to a blank) goes in quoted, so a code inside it is not one. `unquote` undoes it at the end.
fn quote_outside(text: &str) -> String {
    // A stand-in already in the text would count as the prompt's own bracket. None is ever a real character.
    quote(&text.replace(|c: char| ('\u{FDD0}'..='\u{FDDB}').contains(&c), ""))
}

fn quote(text: &str) -> String {
    text.chars().map(|c| QUOTED.iter().find(|q| q.0 == c).map_or(c, |q| q.1)).collect()
}

fn unquote(text: &str) -> String {
    text.chars().map(|c| QUOTED.iter().find(|q| q.1 == c).map_or(c, |q| q.0)).collect()
}

/// A pattern that finds `text` as written, quoted or not.
fn find_quoted(text: &str, any_case: bool) -> Option<Regex> {
    let pattern: String = text
        .chars()
        .map(|c| match QUOTED.iter().find(|q| q.0 == c) {
            Some(q) => format!("(?:{}|{})", regex::escape(&c.to_string()), q.1),
            None => regex::escape(&c.to_string()),
        })
        .collect();
    regex::RegexBuilder::new(&pattern).case_insensitive(any_case).build().ok()
}

/// `apply_filter` for text that may hold quoted text from outside. The filter sees that text as it is. The codes
/// the prompt itself wrote, in the text or in the replacement a filter takes, are set apart meanwhile; every other
/// bracket in the result is quoted, also one that came out of decoding HTML.
fn filter_quoted(text: &str, filter: &str) -> String {
    if text.contains(['[', ']', '{', '}']) && unquote(text) == text && !decodes_html(filter) {
        return apply_filter(text, filter); // all of it is the prompt's own
    }
    // Also the marks of held texts, so `release` still finds them.
    const OWN: [(char, char); 6] =
        [('[', '\u{FDD6}'), (']', '\u{FDD7}'), ('\u{E000}', '\u{FDDA}'), ('\u{E001}', '\u{FDDB}'), ('{', '\u{FDD8}'), ('}', '\u{FDD9}')];
    let set_apart = |t: &str, codes: &[(char, char)]| -> String { t.chars().map(|c| codes.iter().find(|o| o.0 == c).map_or(c, |o| o.1)).collect() };
    let mut parts: Vec<String> = filter.splitn(3, ':').map(str::to_string).collect();
    if let [name, _, replacement] = parts.as_mut_slice() {
        match name.trim().to_lowercase().as_str() {
            "replace" => *replacement = set_apart(replacement, &OWN),
            "regex" => *replacement = set_apart(replacement, &OWN[..4]), // `${1}` is the filter's own
            _ => {}
        }
    }
    let filtered = quote(&apply_filter(&unquote(&set_apart(text, &OWN)), &parts.join(":")));
    filtered.chars().map(|c| OWN.iter().find(|o| o.1 == c).map_or(c, |o| o.0)).collect()
}

/// Whether a filter can make a bracket out of text that has none.
fn decodes_html(filter: &str) -> bool {
    let name = filter.split(':').next().unwrap_or_default().trim().to_lowercase();
    name.contains("html") || name == "unescape" || name == "table2md"
}

#[allow(clippy::too_many_arguments)]
fn resolve_with(
    template: &str,
    variables: &HashMap<String, String>,
    selection: Option<&str>,
    clip_queue: Option<&[String]>,
    db: Option<&Database>,
    page_url: Option<&str>,
    page_title: Option<&str>,
    active_domain: Option<&str>,
    clips: Option<&[String]>,
    files: FileAccess,
) -> TemplateResolution {
    let mut file_reads: Vec<String> = Vec::new();
    let mut bad_dates: Vec<String> = Vec::new();
    let mut held: Vec<String> = Vec::new();
    let now = Local::now();
    let date_str = now.format("%Y-%m-%d").to_string();
    let time_str = now.format("%H:%M:%S").to_string();
    let datetime_str = now.format("%Y-%m-%d %H:%M:%S").to_string();
    let uuid_str = Uuid::new_v4().to_string();

    let mut current_text = template.to_string();

    // 0. Automation flags & Keystrokes detection
    let mut auto_submit = false;
    if current_text.contains("[AUTOSUBMIT]") {
        auto_submit = true;
        current_text = current_text.replace("[AUTOSUBMIT]", "");
    }

    let mut clipboard_only = false;
    if current_text.contains("[CLIPBOARDONLY]") {
        clipboard_only = true;
        current_text = current_text.replace("[CLIPBOARDONLY]", "");
    }

    let mut disable_monitoring = false;
    if current_text.contains("[DISABLEMONITORING]") {
        disable_monitoring = true;
        current_text = current_text.replace("[DISABLEMONITORING]", "");
    }
    current_text = current_text.replace("[ENDOFMACRO]", "");

    // Check domain ignore rules (e.g. password managers, banking)
    if let Some(dom) = active_domain {
        if is_ignored_domain(dom) {
            disable_monitoring = true;
        }
    }

    let mut problems: Vec<String> = Vec::new();
    let mut mimic = false;
    let mut mimic_delay_ms = None;
    if let Ok(re_mimic) = pattern(r#"\[MIMIC(?:\s+DELAY="?(\d+)"?)?\]"#) {
        if let Some(cap) = re_mimic.captures(&current_text.clone()) {
            mimic = true;
            if let Some(d) = cap.get(1) {
                mimic_delay_ms = d.as_str().parse::<u64>().ok();
            }
            current_text = re_mimic.replace_all(&current_text, "").to_string();
        }
    }

    // ArsClip Special Keystroke Chords: [KEYS="Enter|Tab|Space"]
    // Repeated keystrokes: [TAB=N], [ENTER=N], [SPACE=N], [BACK=N] / [BACKSPACE=N], [DELETE=N], [LEFT=N], [RIGHT=N], [UP=N], [DOWN=N], [HOME=N], [END=N]
    if let Ok(re_repeat) = pattern(r"(?i)\[(TAB|ENTER|SPACE|BACK|BACKSPACE|DELETE|LEFT|RIGHT|UP|DOWN|HOME|END)=(\d+)\]") {
        current_text = re_repeat.replace_all(&current_text, |caps: &regex::Captures| {
            let key = caps[1].to_uppercase();
            let Some(count) = caps[2].parse::<usize>().ok().filter(|n| *n <= MAX_REPEAT) else {
                problems.push(format!("{} repeats a key more than {MAX_REPEAT} times", &caps[0]));
                return caps[0].to_string();
            };
            let ch = match key.as_str() {
                "TAB" => "\t",
                "ENTER" => "\n",
                "SPACE" => " ",
                "BACK" | "BACKSPACE" => "\x08",
                "DELETE" => "\x7f",
                _ => "",
            };
            ch.repeat(count)
        }).to_string();
    }
    if let Ok(re_sel) = pattern(r"(?i)\[(SELECTLEFT|SELECTRIGHT)(?:[:=](\d+))?\]") {
        current_text = re_sel.replace_all(&current_text, "").to_string();
    }
    current_text = current_text.replace("[SELECTLEFT]", "");
    current_text = current_text.replace("[SELECTRIGHT]", "");
    current_text = current_text.replace("[SELECTALL]", "");
    current_text = current_text.replace("[HOME]", "");
    current_text = current_text.replace("[END]", "");
    current_text = current_text.replace("[INSERT]", "");
    current_text = current_text.replace("[LEFT]", "");
    current_text = current_text.replace("[RIGHT]", "");
    current_text = current_text.replace("[UP]", "");
    current_text = current_text.replace("[DOWN]", "");
    current_text = current_text.replace("[CUT]", "");
    current_text = current_text.replace("[COPY]", "");
    current_text = current_text.replace("[PASTE]", "");
    current_text = current_text.replace("[PASTEDEFAULT]", "");
    current_text = current_text.replace("[CANCELJAVASCRIPT]", "");

    if let Ok(re_keys) = pattern(r#"\[KEYS="([^"]*)"\]"#) {
        current_text = re_keys.replace_all(&current_text, |caps: &regex::Captures| {
            let chord = &caps[1];
            chord.split('|')
                .map(|k| match k.trim().to_lowercase().as_str() {
                    "enter" | "return" => "\n".to_string(),
                    "tab" => "\t".to_string(),
                    "space" => " ".to_string(),
                    "back" | "backspace" => "\x08".to_string(),
                    _ => k.to_string(),
                })
                .collect::<Vec<_>>()
                .join("")
        }).to_string();
    }

    current_text = current_text.replace("[ENTER]", "\n");
    current_text = current_text.replace("[TAB]", "\t");
    current_text = current_text.replace("[SPACE]", " ");
    current_text = current_text.replace("[BACK]", "\x08");
    current_text = current_text.replace("[DEL]", "\x7f");
    if let Ok(re_wait) = pattern(r"\[WAIT(?:=\d+)?\]") {
        current_text = re_wait.replace_all(&current_text, "").to_string();
    }

    // 1. Resolve browser and active page context
    let resolved_url = page_url
        .map(|s| s.to_string())
        .or_else(|| variables.get("page_url").or_else(|| variables.get("url")).cloned())
        .map(|s| quote_outside(&s))
        .unwrap_or_default();

    let resolved_title = page_title
        .map(|s| s.to_string())
        .or_else(|| variables.get("page_title").or_else(|| variables.get("title")).cloned())
        .map(|s| quote_outside(&s))
        .unwrap_or_default();

    let resolved_domain = active_domain
        .map(|s| s.to_string())
        .or_else(|| variables.get("active_domain").or_else(|| variables.get("domain")).cloned())
        .map(|s| quote_outside(&s))
        .unwrap_or_else(|| {
            if let Some(host_start) = resolved_url.find("://") {
                let rest = &resolved_url[host_start + 3..];
                let host = rest.split('/').next().unwrap_or("").split(':').next().unwrap_or("");
                host.to_string()
            } else {
                String::new()
            }
        });

    // 2. Recursive include resolution & ArsClip modular sub-prompts ([RUNCLIP] / [INLINECLIP])
    let mut included: Vec<String> = Vec::new();
    if let Some(database) = db {
        // The text of the prompt an include names, or None, which leaves the code as written and says why.
        let mut find = |prompts: &[Prompt], name: &str| match included_prompt(prompts, name, template) {
            Ok(p) => {
                included.push(p.text.clone());
                Some(p.text.clone())
            }
            Err(why) => {
                if !problems.contains(&why) {
                    problems.push(why);
                }
                None
            }
        };
        let mut too_deep = false;
        for round in 0.. {
            // The library is read only for a prompt that includes another: an import checks thousands.
            if !["{{include:", "[RUNCLIP", "[INLINECLIP"].iter().any(|code| current_text.contains(code)) {
                break;
            }
            if round == 5 {
                too_deep = true;
                break;
            }
            let mut substituted = false;
            if let Ok(all_prompts) = database.get_prompts() {
                // A. {{include:target}}
                if current_text.contains("{{include:") {
                    let mut scan_chars = current_text.chars().peekable();
                    let mut include_buf = String::new();
                    let mut in_inc = false;
                    let mut found_includes = Vec::new();

                    while let Some(c) = scan_chars.next() {
                        if !in_inc {
                            if c == '{' && scan_chars.peek() == Some(&'{') {
                                scan_chars.next();
                                in_inc = true;
                                include_buf.clear();
                            }
                        } else if c == '}' && scan_chars.peek() == Some(&'}') {
                            scan_chars.next();
                            in_inc = false;
                            if let Some(target) = include_buf.trim().strip_prefix("include:") {
                                let target_name = target.trim();
                                found_includes.push((include_buf.clone(), target_name.to_string()));
                            }
                            include_buf.clear();
                        } else {
                            include_buf.push(c);
                        }
                    }

                    for (raw_inc, target_name) in found_includes {
                        let full_token = format!("{{{{{}}}}}", raw_inc);
                        if let Some(text) = find(&all_prompts, &target_name) {
                            current_text = current_text.replace(&full_token, &text);
                            substituted = true;
                        }
                    }
                }

                // B. ArsClip [RUNCLIP NAME="..." (POSITION="before"|"after"|"inline")?]
                if current_text.contains("[RUNCLIP") {
                    if let Ok(re_runclip) = pattern(r#"\[RUNCLIP(?:\s+NAME="([^"]*)")?(?:\s+POSITION="([^"]*)")?(?:\s+NAME="([^"]*)")?\]"#) {
                        let mut prepended = String::new();
                        let mut appended = String::new();
                        let mut stripped = current_text.clone();

                        for cap in re_runclip.captures_iter(&current_text) {
                            let name = cap.get(1).or_else(|| cap.get(3)).map(|m| m.as_str()).unwrap_or("");
                            let pos = cap.get(2).map(|m| m.as_str().to_lowercase()).unwrap_or_else(|| "inline".to_string());
                            if let Some(text) = find(&all_prompts, name) {
                                match pos.as_str() {
                                    "before" => {
                                        if !prepended.is_empty() { prepended.push_str("\n\n"); }
                                        prepended.push_str(&text);
                                        stripped = stripped.replace(&cap[0], "");
                                    }
                                    "after" => {
                                        if !appended.is_empty() { appended.push_str("\n\n"); }
                                        appended.push_str(&text);
                                        stripped = stripped.replace(&cap[0], "");
                                    }
                                    _ => {
                                        stripped = stripped.replace(&cap[0], &text);
                                    }
                                }
                                substituted = true;
                            }
                        }

                        current_text = stripped;
                        if !prepended.is_empty() {
                            current_text = format!("{}\n\n{}", prepended, current_text);
                        }
                        if !appended.is_empty() {
                            current_text = format!("{}\n\n{}", current_text, appended);
                        }
                    }
                }

                // C. ArsClip [INLINECLIP NAME="..."] or [INLINECLIP="..."]
                if current_text.contains("[INLINECLIP") {
                    if let Ok(re_inline) = pattern(r#"\[INLINECLIP(?:\s+NAME="([^"]*)"|="([^"]*)")\]"#) {
                        current_text = re_inline.replace_all(&current_text, |cap: &regex::Captures| {
                            let name = cap.get(1).or_else(|| cap.get(2)).map(|m| m.as_str()).unwrap_or("");
                            match find(&all_prompts, name) {
                                Some(text) => {
                                    substituted = true;
                                    text
                                }
                                None => cap[0].to_string(),
                            }
                        }).to_string();
                    }
                }
            }

            if !substituted {
                break;
            }
        }
        if too_deep && problems.is_empty() {
            problems.push("this prompt includes itself, or its includes go more than five deep".to_string());
        }
    }

    // An answer to a blank is text from outside too, unless it is a default or choice the prompt itself wrote:
    // a form sends those back as the answer, a one-line field without their line breaks.
    let one_line = |t: &str| t.replace(['\r', '\n'], "");
    let own: Vec<VariableSpec> = extract_variable_specs(template).into_iter().chain(extract_variable_specs(&current_text)).collect();
    let answers: HashMap<String, String> = variables
        .iter()
        .map(|(k, v)| {
            let wrote = own
                .iter()
                .filter(|s| s.name.eq_ignore_ascii_case(k))
                .flat_map(|s| s.default_value.iter().chain(&s.options))
                .find(|own| one_line(own) == one_line(v));
            (k.clone(), wrote.cloned().unwrap_or_else(|| quote_outside(v)))
        })
        .collect();
    let variables = &answers;

    // 3. Fetch clipboard content and clip queue
    let mut queue: Vec<String> = clip_queue.map(|q| q.iter().map(|c| quote_outside(c)).collect()).unwrap_or_default();
    // What the prompt itself adds with [NEWCLIP] or [PUSHCLIPBOARD] is popped before the given clips.
    let mut own_clips: Vec<String> = Vec::new();
    let needs_clipboard = needs_clipboard(&current_text);

    let mut popped: Vec<String> = Vec::new();
    let mut clips_needed = 0;
    let mut highest_clip = 0;
    let mut missing_clip: Option<usize> = None;

    let mut raw_clipboard = if !queue.is_empty() {
        queue[0].clone()
    } else if needs_clipboard {
        let _guard = CLIPBOARD_MUTEX.lock().ok();
        Clipboard::new()
            .ok()
            .and_then(|mut cb| cb.get_text().ok())
            .map(|txt| {
                quote_outside(if is_sensitive_clipboard(&txt) { "[PROTECTED_SECRET]" } else { &txt })
            })
            .unwrap_or_default()
    } else {
        String::new()
    };

    // With a clip queue, number 0 is always the clipboard and the clips start at `first`.
    let first = usize::from(clips.is_some());
    if let Some(clips) = clips {
        queue.truncate(1);
        if queue.is_empty() {
            queue.push(raw_clipboard.clone());
        }
        queue.extend(clips.iter().map(|c| quote_outside(c)));
    } else if queue.is_empty() && !raw_clipboard.is_empty() {
        queue.push(raw_clipboard.clone());
    }

    let raw_selection = quote_outside(selection.unwrap_or_default());
    let raw_selection = raw_selection.as_str();

    // ArsClip [NEWCLIP="..."] - inserts a new item into the queue
    if let Ok(re_newclip) = pattern(r#"\[NEWCLIP="([^"]*)"\]"#) {
        for cap in re_newclip.captures_iter(&current_text.clone()) {
            let clip_text = &cap[1];
            queue.insert(first, clip_text.to_string());
            own_clips.insert(0, clip_text.to_string());
        }
        current_text = re_newclip.replace_all(&current_text, "").to_string();
    }

    // ArsClip [PUSHCLIPBOARD] - pushes active clipboard to top of queue
    if current_text.contains("[PUSHCLIPBOARD]") {
        queue.insert(first, raw_clipboard.clone());
        own_clips.insert(0, raw_clipboard.clone());
        current_text = current_text.replace("[PUSHCLIPBOARD]", "");
    }

    // ArsClip [POPFIRST] - sets clipboard to first item in queue
    if current_text.contains("[POPFIRST]") {
        clips_needed += first;
        if queue.len() > first {
            raw_clipboard = queue.remove(first);
            popped.extend(clips.map(|_| unquote(&raw_clipboard)));
        }
        current_text = current_text.replace("[POPFIRST]", "");
    }

    // ArsClip [POPLAST] - sets clipboard to last item in queue
    if current_text.contains("[POPLAST]") {
        clips_needed += first;
        if queue.len() > first {
            raw_clipboard = queue.pop().unwrap_or_default();
            popped.extend(clips.map(|_| unquote(&raw_clipboard)));
        }
        current_text = current_text.replace("[POPLAST]", "");
    }

    // ArsClip [MOVECLIP=from TO=to]
    if let Ok(re_mv) = pattern(r#"(?i)\[MOVECLIP(?:[:=]|=")?(\d+)"?\s+TO(?:[:=]|=")?(\d+)"?\]"#) {
        for cap in re_mv.captures_iter(&current_text.clone()) {
            let from: usize = cap[1].parse().unwrap_or(0);
            let to: usize = cap[2].parse().unwrap_or(0);
            if (first..queue.len()).contains(&from) && (first..queue.len()).contains(&to) && from != to {
                let item = queue.remove(from);
                queue.insert(to, item);
            }
        }
        current_text = re_mv.replace_all(&current_text, "").to_string();
    }

    // ArsClip [TOCLIPBOARD=index] and [CLEAR]
    if let Ok(re_tocb) = pattern(r"(?i)\[TOCLIPBOARD(?:=(\d+))?\]") {
        current_text = re_tocb.replace_all(&current_text, |caps: &regex::Captures| {
            let idx: usize = caps.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            highest_clip = highest_clip.max(idx);
            if idx < queue.len() {
                raw_clipboard = queue[idx].clone();
                return "".to_string();
            }
            if clips.is_none() {
                return "".to_string();
            }
            missing_clip.get_or_insert(idx);
            caps[0].to_string()
        }).to_string();
    }
    if current_text.contains("[CLEAR]") {
        raw_clipboard = String::new();
        current_text = current_text.replace("[CLEAR]", "");
    }

    // ArsClip [DELETECLIP=N] or [DELETECLIP:N]
    if let Ok(re_delclip) = pattern(r"(?i)\[DELETECLIP(?:[:=](\d+))?\]") {
        let mut to_delete = Vec::new();
        for cap in re_delclip.captures_iter(&current_text) {
            let idx: usize = cap.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            to_delete.push(idx);
        }
        to_delete.sort_by(|a, b| b.cmp(a));
        for idx in to_delete {
            if (first..queue.len()).contains(&idx) {
                queue.remove(idx);
            }
        }
        current_text = re_delclip.replace_all(&current_text, "").to_string();
    }

    // ArsClip [CLEARPOPUP]
    if current_text.contains("[CLEARPOPUP]") {
        queue.truncate(first);
        current_text = current_text.replace("[CLEARPOPUP]", "");
    }

    // ArsClip [CLEARREMOVED]
    if current_text.contains("[CLEARREMOVED]") {
        current_text = current_text.replace("[CLEARREMOVED]", "");
    }

    // ArsClip [PREPENDCLIPBOARD="prefix"] and [APPENDCLIPBOARD="suffix"]
    if let Ok(re_prepend) = pattern(r#"\[PREPENDCLIPBOARD="([^"]*)"\]"#) {
        for cap in re_prepend.captures_iter(&current_text.clone()) {
            raw_clipboard = format!("{}{}", &cap[1], raw_clipboard);
        }
        current_text = re_prepend.replace_all(&current_text, "").to_string();
    }
    if let Ok(re_append) = pattern(r#"\[APPENDCLIPBOARD="([^"]*)"\]"#) {
        for cap in re_append.captures_iter(&current_text.clone()) {
            raw_clipboard = format!("{}{}", raw_clipboard, &cap[1]);
        }
        current_text = re_append.replace_all(&current_text, "").to_string();
    }

    // ArsClip [POPUPITEM=N] / [POPUPITEM:N]
    if let Ok(re_popupitem) = pattern(r"(?i)\[POPUPITEM(?:[:=](\d+))?\]") {
        current_text = re_popupitem.replace_all(&current_text, |caps: &regex::Captures| {
            let idx: usize = caps.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            highest_clip = highest_clip.max(idx);
            match queue.get(idx) {
                Some(clip) => hold(&mut held, unquote(clip)),
                None if clips.is_none() => String::new(),
                None => {
                    missing_clip.get_or_insert(idx);
                    caps[0].to_string()
                }
            }
        }).to_string();
    }

    // ArsClip [PINNEDITEM=N] / [PINNEDITEM:N]
    if let Ok(re_pinneditem) = pattern(r"(?i)\[PINNEDITEM(?:[:=](\d+))?\]") {
        // Pinned clips are in the library, numbered as the Pinned tab shows them.
        let pins = db.filter(|_| re_pinneditem.is_match(&current_text)).map(|db| db.get_pins().unwrap_or_default());
        current_text = re_pinneditem.replace_all(&current_text, |caps: &regex::Captures| {
            let idx: usize = caps.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            if let Some(pins) = &pins {
                return pins.get(idx).map(|pin| hold(&mut held, pin.clone())).unwrap_or_default();
            }
            if !queue.is_empty() && idx < queue.len() {
                hold(&mut held, unquote(&queue[queue.len() - 1 - idx]))
            } else {
                String::new()
            }
        }).to_string();
    }

    // 4. File Directives: [CLIPBOARDFROMFILE], {{file:...}}, and [TOTEXTFILE]
    // A. Read external file into clipboard: [CLIPBOARDFROMFILE FILENAME="..."] or [CLIPBOARDFROMFILE="..."]
    if let Ok(re_file_cb) = pattern(r#"\[CLIPBOARDFROMFILE(?:\s+FILENAME=|\s*=)?"([^"]*)"\]"#) {
        for cap in re_file_cb.captures_iter(&current_text.clone()) {
            let path_str = &cap[1];
            file_reads.push(path_str.to_string());
            let path = std::path::Path::new(path_str);
            if files == FileAccess::Allowed && path.is_file() {
                if let Ok(content) = std::fs::read_to_string(path) {
                    if content.len() <= 1024 * 1024 {
                        let content = quote_outside(&content);
                        raw_clipboard = content.clone();
                        if !queue.is_empty() {
                            queue[0] = content;
                        } else {
                            queue.push(content);
                        }
                    }
                }
            }
        }
        current_text = re_file_cb.replace_all(&current_text, "").to_string();
    }

    // B. Inline file inclusion: {{file:path}}
    if current_text.contains("{{file:") {
        if let Ok(re_inline_file) = pattern(r#"\{\{file:([^}]+)\}\}"#) {
            current_text = re_inline_file.replace_all(&current_text, |caps: &regex::Captures| {
                let path_str = caps[1].trim();
                file_reads.push(path_str.to_string());
                if files == FileAccess::None {
                    return format!("[file: {path_str}]");
                }
                let path = std::path::Path::new(path_str);
                if path.is_file() {
                    if let Ok(content) = std::fs::read_to_string(path) {
                        if content.len() <= 1024 * 1024 {
                            return hold(&mut held, content);
                        }
                    }
                }
                String::new()
            }).to_string();
        }
    }

    // C. Extract output file writing targets: [TOTEXTFILE FILENAME="..."] or [TOTEXTFILE="..."]
    let mut to_text_files = Vec::new();
    if let Ok(re_to_file) = pattern(r#"\[TOTEXTFILE(?:\s+FILENAME=|\s*=)?"([^"]*)"\]"#) {
        for cap in re_to_file.captures_iter(&current_text.clone()) {
            to_text_files.push(cap[1].to_string());
        }
        current_text = re_to_file.replace_all(&current_text, "").to_string();
    }

    // 5. ArsClip Clipboard transforms: [CLIPBOARDFINDCASE="..." REPLACE="..."], [CLIPBOARDFIND="..." REPLACE="..."], [CLIPBOARDUPPER], etc.
    // Case-sensitive find & replace (supporting escaped sequences: \n, \t, \r, \\)
    if let Ok(re_cb_findcase) = pattern(r#"\[(?:CLIPBOARDFINDCASE|CLIPBOARDCASEFIND)="([^"]*)"\s+REPLACE="([^"]*)"\]"#) {
        for cap in re_cb_findcase.captures_iter(&current_text.clone()) {
            let find_str = unescape_filter_arg(&cap[1]);
            let replace_str = unescape_filter_arg(&cap[2]);
            if let Some(found) = find_quoted(&find_str, false) {
                raw_clipboard = found.replace_all(&raw_clipboard, regex::NoExpand(&replace_str)).to_string();
                if !queue.is_empty() {
                    queue[0] = found.replace_all(&queue[0], regex::NoExpand(&replace_str)).to_string();
                }
            }
        }
        current_text = re_cb_findcase.replace_all(&current_text, "").to_string();
    }

    // Case-insensitive find & replace (supporting escaped sequences: \n, \t, \r, \\)
    if let Ok(re_cb_find) = pattern(r#"\[CLIPBOARDFIND="([^"]*)"\s+REPLACE="([^"]*)"\]"#) {
        for cap in re_cb_find.captures_iter(&current_text.clone()) {
            let find_str = unescape_filter_arg(&cap[1]);
            let replace_str = unescape_filter_arg(&cap[2]);
            if let Some(ci_re) = find_quoted(&find_str, true) {
                raw_clipboard = ci_re.replace_all(&raw_clipboard, regex::NoExpand(&replace_str)).to_string();
                if !queue.is_empty() {
                    queue[0] = ci_re.replace_all(&queue[0], regex::NoExpand(&replace_str)).to_string();
                }
            }
        }
        current_text = re_cb_find.replace_all(&current_text, "").to_string();
    }

    if current_text.contains("[CLIPBOARDUPPER]") {
        raw_clipboard = raw_clipboard.to_uppercase();
        if !queue.is_empty() { queue[0] = raw_clipboard.clone(); }
        current_text = current_text.replace("[CLIPBOARDUPPER]", "");
    }
    if current_text.contains("[CLIPBOARDLOWER]") {
        raw_clipboard = raw_clipboard.to_lowercase();
        if !queue.is_empty() { queue[0] = raw_clipboard.clone(); }
        current_text = current_text.replace("[CLIPBOARDLOWER]", "");
    }
    if current_text.contains("[CLIPBOARDCAPWORDS]") {
        raw_clipboard = apply_filter(&raw_clipboard, "capwords");
        if !queue.is_empty() { queue[0] = raw_clipboard.clone(); }
        current_text = current_text.replace("[CLIPBOARDCAPWORDS]", "");
    }
    if current_text.contains("[CLIPBOARDINVERSE]") {
        raw_clipboard = apply_filter(&raw_clipboard, "inverse");
        if !queue.is_empty() { queue[0] = raw_clipboard.clone(); }
        current_text = current_text.replace("[CLIPBOARDINVERSE]", "");
    }
    if current_text.contains("[TRIMCLIPBOARD]") || current_text.contains("[CLIPBOARDTRIM]") {
        raw_clipboard = raw_clipboard.trim().to_string();
        if !queue.is_empty() { queue[0] = raw_clipboard.clone(); }
        current_text = current_text.replace("[TRIMCLIPBOARD]", "").replace("[CLIPBOARDTRIM]", "");
    }

    // 5. Clipboard Splitting & Loops
    if let Ok(re_split_bracket) = pattern(r#"(?s)(?:\[CLIPBOARDSPLIT(?:\s+SEPARATOR="([^"]*)")?\]\s*)?\[SPLITLOOP\](.*?)\[/SPLITLOOP\]"#) {
        current_text = re_split_bracket.replace_all(&current_text, |caps: &regex::Captures| {
            let sep_str = caps.get(1).map(|m| m.as_str()).unwrap_or("\n");
            let sep = match sep_str {
                "\\n" => "\n",
                "\\t" => "\t",
                "\\r" => "\r",
                s => s,
            };
            let body = &caps[2];
            let items: Vec<&str> = raw_clipboard
                .split(quote(sep).as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect();
            let mut out = String::new();
            for (idx, item) in items.iter().enumerate() {
                let iter = body
                    .replace("[ITEM]", item)
                    .replace("{{item}}", item)
                    .replace("[INDEX]", &(idx + 1).to_string())
                    .replace("{{index}}", &(idx + 1).to_string())
                    .replace("[INDEX0]", &idx.to_string())
                    .replace("{{index0}}", &idx.to_string());
                out.push_str(&iter);
            }
            out
        }).to_string();
    }

    if let Ok(re_split_hbs) = pattern(r#"(?s)\{\{#split\s*(?:clipboard|clip:(\d+))?(?:\s+separator="([^"]*)")?\}\}(.*?)\{\{/split\}\}"#) {
        current_text = re_split_hbs.replace_all(&current_text, |caps: &regex::Captures| {
            let clip_idx = caps.get(1).and_then(|m| m.as_str().parse::<usize>().ok()).unwrap_or(0);
            let text_to_split = queue.get(clip_idx).cloned().unwrap_or_else(|| raw_clipboard.clone());
            let sep_str = caps.get(2).map(|m| m.as_str()).unwrap_or("\n");
            let sep = match sep_str {
                "\\n" => "\n",
                "\\t" => "\t",
                "\\r" => "\r",
                s => s,
            };
            let body = &caps[3];
            let items: Vec<&str> = text_to_split
                .split(quote(sep).as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect();
            let mut out = String::new();
            for (idx, item) in items.iter().enumerate() {
                let iter = body
                    .replace("{{item}}", item)
                    .replace("[ITEM]", item)
                    .replace("{{index}}", &(idx + 1).to_string())
                    .replace("[INDEX]", &(idx + 1).to_string())
                    .replace("{{index0}}", &idx.to_string())
                    .replace("[INDEX0]", &idx.to_string());
                out.push_str(&iter);
            }
            out
        }).to_string();
    }

    // ArsClip [CLIPBOARDSPLIT SEPARATOR="..."] and [SPLITPIECE=N] (standalone pieces outside of loops)
    let mut split_pieces: Vec<String> = Vec::new();
    if let Ok(re_split) = pattern(r#"\[CLIPBOARDSPLIT(?:\s+SEPARATOR=|\s*=)?"([^"]*)"\]"#) {
        if let Some(cap) = re_split.captures(&current_text) {
            let sep_raw = cap.get(1).map(|m| m.as_str()).unwrap_or(",");
            let sep = match sep_raw {
                "\\n" => "\n",
                "\\t" => "\t",
                "" => ",",
                other => other,
            };
            split_pieces = raw_clipboard.split(quote(sep).as_str()).map(|s| s.to_string()).collect();
        }
        current_text = re_split.replace_all(&current_text, "").to_string();
    }
    if let Ok(re_piece) = pattern(r"(?i)\[SPLITPIECE(?:[:=](\d+))?\]") {
        current_text = re_piece.replace_all(&current_text, |caps: &regex::Captures| {
            let idx: usize = caps.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            split_pieces.get(idx).cloned().unwrap_or_default()
        }).to_string();
    }

    // 6. Dates & Times brackets
    if let Ok(re_date) = pattern(r#"\[DATE(?:\s+FORMAT="([^"]*)"|="([^"]*)"|:([A-Za-z0-9_\-/: ]+))?\]"#) {
        current_text = re_date.replace_all(&current_text, |caps: &regex::Captures| {
            if let Some(fmt) = caps.get(1).or_else(|| caps.get(2)).or_else(|| caps.get(3)) {
                date_text(now.format(&translate_date_spec(fmt.as_str()))).unwrap_or_else(|| {
                    bad_dates.push(caps[0].to_string());
                    caps[0].to_string()
                })
            } else {
                date_str.clone()
            }
        }).to_string();
    }
    if let Ok(re_datetime) = pattern(r#"\[DATETIME(?:\s+FORMAT="([^"]*)")?\]"#) {
        current_text = re_datetime.replace_all(&current_text, |caps: &regex::Captures| {
            if let Some(fmt) = caps.get(1) {
                date_text(now.format(&translate_date_spec(fmt.as_str()))).unwrap_or_else(|| {
                    bad_dates.push(caps[0].to_string());
                    caps[0].to_string()
                })
            } else {
                datetime_str.clone()
            }
        }).to_string();
    }

    // 7. ArsClip [RANDOM:min:max]
    if let Ok(re_rand) = pattern(r#"\[RANDOM:(\d+):(\d+)\]"#) {
        current_text = re_rand.replace_all(&current_text, |caps: &regex::Captures| {
            let min: i64 = caps[1].parse().unwrap_or(0);
            let max: i64 = caps[2].parse().unwrap_or(100);
            generate_random_range(min, max).to_string()
        }).to_string();
    }

    // 8. Handlebars {{...}} tokens resolution
    let mut scan = current_text.chars().peekable();
    let mut token_buf = String::new();
    let mut in_token = false;
    let mut tokens_to_replace = Vec::new();

    while let Some(c) = scan.next() {
        if !in_token {
            if c == '{' && scan.peek() == Some(&'{') {
                scan.next();
                in_token = true;
                token_buf.clear();
            }
        } else if c == '}' && scan.peek() == Some(&'}') {
            scan.next();
            in_token = false;
            tokens_to_replace.push(token_buf.clone());
            token_buf.clear();
        } else {
            token_buf.push(c);
        }
    }

    // [POPCLIP] and {{popclip}} take the clips in the order they appear.
    let to_pop: Vec<String> = queue[first..].iter().map(|c| unquote(c)).collect();
    let mut next_clip = 0;
    static POP: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let pop = POP.get_or_init(|| Regex::new(r"\[POPCLIP\]|\{\{([^{}]*)\}\}").expect("pop pattern compiles"));
    current_text = pop
        .replace_all(&current_text, |caps: &regex::Captures| {
            let spec = caps.get(1).and_then(|m| parse_variable_spec(m.as_str()));
            if caps.get(1).is_some() && !spec.as_ref().is_some_and(|s| s.name.eq_ignore_ascii_case("popclip")) {
                return caps[0].to_string();
            }
            let clip = to_pop.get(next_clip);
            next_clip += 1;
            clips_needed += 1;
            popped.extend(clip.cloned());
            let text = match (clip, spec.and_then(|s| s.filter)) {
                (Some(c), Some(filter)) => apply_filter(c, &filter),
                (Some(c), None) => c.clone(),
                (None, _) if clips.is_some() => caps[0].to_string(),
                (None, _) => String::new(),
            };
            hold(&mut held, text)
        })
        .to_string();

    for raw_token in tokens_to_replace {
        let full_pattern = format!("{{{{{}}}}}", raw_token);
        if let Some(spec) = parse_variable_spec(&raw_token) {
            let lower_name = spec.name.to_lowercase();
            let base_val = if let Some(idx_str) = lower_name.strip_prefix("clip:") {
                let idx = idx_str.trim().parse::<usize>().unwrap_or(0);
                highest_clip = highest_clip.max(idx);
                if clips.is_some() && idx >= queue.len() {
                    missing_clip.get_or_insert(idx);
                    None
                } else {
                    // Put aside like a popped clip: codes inside it stay text.
                    let clip = queue.get(idx).map(|c| unquote(c)).unwrap_or_default();
                    let clip = spec.filter.as_ref().map_or(clip.clone(), |f| apply_filter(&clip, f));
                    let mark = hold(&mut held, clip);
                    current_text = current_text.replace(&full_pattern, &mark);
                    None
                }
            } else if let Some(rand_spec) = lower_name.strip_prefix("random:") {
                let parts: Vec<&str> = rand_spec.splitn(2, ':').collect();
                let min: i64 = parts.first().and_then(|p| p.parse().ok()).unwrap_or(1);
                let max: i64 = parts.get(1).and_then(|p| p.parse().ok()).unwrap_or(100);
                Some(generate_random_range(min, max).to_string())
            } else {
                match lower_name.as_str() {
                    "clipboard" => Some(raw_clipboard.clone()),
                    "selection" => Some(raw_selection.to_string()),
                    "date" => Some(date_str.clone()),
                    "time" => Some(time_str.clone()),
                    "datetime" => Some(datetime_str.clone()),
                    "uuid" | "guid" => Some(uuid_str.clone()),
                    "page_url" | "url" => Some(resolved_url.clone()),
                    "page_title" | "title" => Some(resolved_title.clone()),
                    "active_domain" | "domain" => Some(resolved_domain.clone()),
                    _ => {
                        variables
                            .get(&spec.name)
                            .or_else(|| variables.get(&lower_name))
                            .cloned()
                            .or_else(|| spec.default_value.clone())
                    }
                }
            };

            let outside = matches!(
                lower_name.as_str(),
                "clipboard" | "selection" | "page_url" | "url" | "page_title" | "title" | "active_domain" | "domain"
            );
            if let Some(val) = base_val {
                let final_val = if let Some(filt) = &spec.filter {
                    // An answer without anything from outside is filtered as written.
                    if outside || decodes_html(filt) || unquote(&val) != val {
                        filter_quoted(&val, filt)
                    } else {
                        apply_filter(&val, filt)
                    }
                } else {
                    val
                };
                current_text = current_text.replace(&full_pattern, &final_val);
            }
        }
    }

    // 9. ArsClip legacy tokens and multi-clip bracket references
    if let Ok(re_cb_idx) = pattern(r#"\[CLIPBOARD\((\d+)\)\]"#) {
        current_text = re_cb_idx.replace_all(&current_text, |caps: &regex::Captures| {
            let idx: usize = caps[1].parse().unwrap_or(0);
            highest_clip = highest_clip.max(idx);
            match queue.get(idx) {
                Some(clip) => hold(&mut held, unquote(clip)),
                None if clips.is_none() => String::new(),
                None => {
                    missing_clip.get_or_insert(idx);
                    caps[0].to_string()
                }
            }
        }).to_string();
    }

    current_text = current_text.replace("[CLIPBOARD]", &raw_clipboard);
    current_text = current_text.replace("[SELECTION]", raw_selection);
    current_text = current_text.replace("[DATE]", &date_str);
    current_text = current_text.replace("[TIME]", &time_str);
    current_text = current_text.replace("[DATETIME]", &datetime_str);
    current_text = current_text.replace("[GUID]", &uuid_str);
    current_text = current_text.replace("[UUID]", &uuid_str);
    current_text = current_text.replace("[URL]", &resolved_url);
    current_text = current_text.replace("[PAGETITLE]", &resolved_title);
    current_text = current_text.replace("[TITLE]", &resolved_title);
    current_text = current_text.replace("[DOMAIN]", &resolved_domain);
    current_text = current_text.replace("[ACTIVEDOMAIN]", &resolved_domain);

    for (k, v) in variables {
        current_text = current_text.replace(&format!("[PROMPT:{}]", k), v);
    }

    // Replace ArsClip [PROMPT="..."] and [PROMPTOPTIONS="..."]
    for spec in extract_variable_specs(template) {
        if let Some(val) = variables.get(&spec.name).or_else(|| spec.default_value.as_ref()) {
            let bracketed = format!("[{}]", spec.raw);
            current_text = current_text.replace(&bracketed, val);
        }
    }

    current_text = release(&current_text, &held);

    // Write resolved text to any requested [TOTEXTFILE] destinations (never in a preview). A relative
    // path is never written, and a protected one only once the person confirmed that exact path.
    for target_path in to_text_files.iter().filter(|_| files == FileAccess::Allowed && problems.is_empty()) {
        let Some(p) = crate::permissions::writable(db, target_path) else { continue };
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(p, &current_text);
    }

    let mut taken = popped.clone();
    for own in own_clips {
        if let Some(i) = taken.iter().position(|c| *c == unquote(&own)) {
            taken.remove(i);
        }
    }

    TemplateResolution {
        text: current_text,
        auto_submit,
        clipboard_only,
        disable_monitoring,
        mimic,
        mimic_delay_ms,
        file_reads,
        bad_dates,
        file_writes: to_text_files,
        popped,
        clips_needed,
        taken,
        highest_clip,
        missing_clip,
        included,
        problems,
    }
}

/// Helper wrapper preserving the (String, bool) signature for basic resolution
#[allow(dead_code)]
pub fn resolve_template_text(
    template: &str,
    variables: &HashMap<String, String>,
    selection: Option<&str>,
    clip_queue: Option<&[String]>,
    db: Option<&Database>,
) -> (String, bool) {
    let res = resolve_template_context(
        template,
        variables,
        selection,
        clip_queue,
        db,
        None,
        None,
        None,
    );
    (res.text, res.auto_submit)
}


#[cfg(test)]
mod secret_detector_tests {
    use super::is_sensitive_clipboard;

    fn fixtures(kind: &str) -> Vec<String> {
        let raw: serde_json::Value =
            serde_json::from_str(include_str!("../../src/shared/secretFixtures.json")).unwrap();
        raw[kind].as_array().unwrap().iter().map(|v| v.as_str().unwrap().replace("<>", "")).collect()
    }

    #[test]
    fn flags_every_secret_fixture_anywhere_in_the_text() {
        for s in fixtures("secret") {
            assert!(is_sensitive_clipboard(&s), "not flagged: {s}");
        }
    }

    #[test]
    fn leaves_every_clean_fixture_alone() {
        for s in fixtures("clean") {
            assert!(!is_sensitive_clipboard(&s), "wrongly flagged: {s}");
        }
    }

    fn found(text: &str) -> Vec<(String, Option<usize>)> {
        super::secret_findings(text).into_iter().map(|f| (f.kind, f.line)).collect()
    }

    #[test]
    fn every_secret_is_reported_on_its_own_line_even_when_two_are_the_same_kind() {
        let pa = |l| ("Password Assignment".to_string(), Some(l));
        assert_eq!(found("password=hunter2\nx\npassword=swordfish9\n"), vec![pa(1), pa(3)]);
        assert_eq!(found("password=hunter2 pwd=swordfish9"), vec![pa(1)], "one line, one kind: one finding");
    }

    #[test]
    fn a_secret_matched_by_a_broad_and_a_specific_rule_is_reported_once_as_the_specific_kind() {
        let ghp = format!("ghp_{}", "a".repeat(36));
        assert_eq!(
            found(&format!("deploy notes\ntoken: {ghp}\npassword=hunter2\n")),
            vec![("GitHub Token".to_string(), Some(2)), ("Password Assignment".to_string(), Some(3))]
        );
        let ant = format!("sk-ant-api03-{}", "A".repeat(40));
        assert_eq!(found(&ant), vec![("Anthropic API Key".to_string(), Some(1))]);
    }
}

#[cfg(test)]
mod preview_tests {
    use super::{preview_template_context, resolve_template_context};
    use std::collections::HashMap;

    fn directives(dir: &std::path::Path) -> (String, std::path::PathBuf, std::path::PathBuf) {
        let input = dir.join("in.txt");
        std::fs::write(&input, "SECRET FILE BODY").unwrap();
        let output = dir.join("out").join("written.txt");
        let template = format!("Context: {{{{file:{}}}}} [TOTEXTFILE=\"{}\"] [CLIPBOARDFROMFILE=\"{}\"]", input.display(), output.display(), input.display());
        (template, input, output)
    }

    #[test]
    fn a_preview_reads_and_writes_no_file_and_lists_them() {
        let dir = tempfile::tempdir().unwrap();
        let (template, input, output) = directives(dir.path());
        let res = preview_template_context(&template, &HashMap::new(), None, None, None, None, None, None);
        assert!(!res.text.contains("SECRET FILE BODY"), "the preview read the file: {}", res.text);
        assert!(res.text.contains(&format!("[file: {}]", input.display())), "{}", res.text);
        assert!(!output.exists(), "the preview wrote the file");
        let input = input.display().to_string();
        assert_eq!(res.file_reads, vec![input.clone(), input]);
        assert_eq!(res.file_writes, vec![output.display().to_string()]);
    }

    #[test]
    fn using_the_prompt_still_reads_and_writes_its_files() {
        let dir = tempfile::tempdir().unwrap();
        let (template, _input, output) = directives(dir.path());
        let res = resolve_template_context(&template, &HashMap::new(), None, None, None, None, None, None);
        assert!(res.text.contains("SECRET FILE BODY"));
        assert!(output.exists(), "use wrote nothing");
        assert_eq!(res.file_writes, vec![output.display().to_string()]);
    }

    #[test]
    fn a_file_put_into_a_prompt_is_only_ever_text() {
        let dir = tempfile::tempdir().unwrap();
        let (input, planted) = (dir.path().join("in.txt"), dir.path().join("planted.txt"));
        let body = format!("a [TOTEXTFILE=\"{}\"] {{{{clipboard}}}} [CLIPBOARD] {{{{date}}}} [SELECTION] {{{{topic}}}} [PROMPT:topic] [POPCLIP] \u{E000}0\u{E001} b", planted.display());
        std::fs::write(&input, &body).unwrap();
        let vars = HashMap::from([("topic".to_string(), "T".to_string())]);
        let res = resolve_template_context(&format!("<{{{{file:{}}}}}> {{{{topic}}}}", input.display()), &vars, Some("SEL"), Some(&["CLIP".to_string()]), None, None, None, None);
        assert!(!planted.exists(), "the file's text wrote a file");
        assert_eq!(res.text, format!("<{body}> T"));
        assert!(res.file_writes.is_empty(), "{:?}", res.file_writes);
        assert_eq!(res.clips_needed, 0);
    }

    #[test]
    fn a_file_written_by_the_prompt_holds_the_text_of_the_file_it_reads() {
        let dir = tempfile::tempdir().unwrap();
        let (template, _input, output) = directives(dir.path());
        resolve_template_context(&template, &HashMap::new(), None, None, None, None, None, None);
        assert!(std::fs::read_to_string(&output).unwrap().contains("Context: SECRET FILE BODY"));
    }

    #[test]
    fn a_queued_clip_cannot_read_or_write_files() {
        let dir = tempfile::tempdir().unwrap();
        let (secret, planted) = (dir.path().join("secret.txt"), dir.path().join("planted.txt"));
        std::fs::write(&secret, "SECRET FILE BODY").unwrap();
        let clip = format!("{{{{file:{0}}}}} [CLIPBOARDFROMFILE=\"{0}\"] [TOTEXTFILE=\"{1}\"]", secret.display(), planted.display());
        for code in ["[POPUPITEM=0]", "[PINNEDITEM=0]"] {
            let res = resolve_template_context(&format!("<{code}>"), &HashMap::new(), None, Some(&[clip.clone()]), None, None, None, None);
            assert_eq!(res.text, format!("<{clip}>"), "{code}");
            assert!(res.file_reads.is_empty() && res.file_writes.is_empty() && !planted.exists(), "{code}");
        }
    }

    #[test]
    fn text_from_outside_the_prompt_is_only_ever_text() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in.txt");
        let body = "{{date}} [SELECTION] {{selection}} [CLIPBOARD] {{topic}} [PROMPT:topic] [POPCLIP] {{index}} [PAGETITLE] \u{E000}0\u{E001}";
        std::fs::write(&input, body).unwrap();
        let vars = HashMap::from([("topic".to_string(), "T".to_string())]);
        let load = format!("[CLIPBOARDFROMFILE=\"{}\"]", input.display());
        for code in ["{{clipboard}}", "[CLIPBOARD]", "[SPLITLOOP][ITEM][/SPLITLOOP]", "{{#split}}{{item}}{{/split}}", "[CLIPBOARDSPLIT=\"~\"][SPLITPIECE=0]", "{{clip:0}}", "[CLIPBOARD(0)]"] {
            let clip = ["C".to_string()];
            let loaded = resolve_template_context(&format!("{load}<{code}> {{{{topic}}}}"), &vars, Some("SEL"), Some(&clip), None, None, Some("TITLE"), None);
            assert_eq!(loaded.text, format!("<{body}> T"), "loaded from a file, {code}");
            let copied = resolve_template_context(&format!("<{code}> {{{{topic}}}}"), &vars, Some("SEL"), Some(&[body.to_string()]), None, None, Some("TITLE"), None);
            assert_eq!(copied.text, format!("<{body}> T"), "copied, {code}");
            assert_eq!((loaded.clips_needed, copied.clips_needed), (0, 0), "{code}");
        }
        for code in ["{{selection}}", "[SELECTION]"] {
            let res = resolve_template_context(&format!("<{code}> {{{{topic}}}}"), &vars, Some(body), Some(&["C".to_string()]), None, None, Some("TITLE"), None);
            assert_eq!(res.text, format!("<{body}> T"), "{code}");
        }
        for code in ["{{page_title}}", "{{title}}", "[PAGETITLE]", "[TITLE]", "{{url}}", "[URL]", "{{domain}}", "[DOMAIN]"] {
            let res = resolve_template_context(&format!("<{code}> {{{{topic}}}}"), &vars, Some("SEL"), Some(&["C".to_string()]), None, Some(body), Some(body), Some(body));
            assert_eq!(res.text, format!("<{body}> T"), "{code}");
        }
    }

    #[test]
    fn an_answer_to_a_blank_is_only_ever_text() {
        let body = "{{date}} [DATE] [SELECTION] {{selection}} [CLIPBOARD] {{clipboard}} {{clip:0}} [CLIPBOARD(0)] {{other}} [PROMPT:other] [POPCLIP] [AUTOSUBMIT] [ENTER] {{file:/x}} [TOTEXTFILE=\"/x\"] [PAGETITLE] $1 \u{E000}0\u{E001}";
        let fill = |t: &str, answer: &str| {
            let vars = HashMap::from([("topic".to_string(), answer.to_string()), ("other".to_string(), "O".to_string())]);
            resolve_template_context(t, &vars, Some("SEL"), Some(&["CLIP".to_string()]), None, None, Some("TITLE"), None)
        };
        for code in ["{{topic}}", "{{Topic}}", "{{topic=x}}", "{{topic:a|b}}", "{{topic | trim}}", "[PROMPT:topic]", "[PROMPT=\"topic\"]", "[PROMPT=\"topic\" DEFAULT=\"x\"]", "[PROMPTOPTIONS=\"topic\" OPTIONS=\"a|b\"]"] {
            let res = fill(&format!("<{code}> {{{{other}}}} [CLIPBOARD]"), body);
            assert_eq!(res.text, format!("<{body}> O CLIP"), "{code}");
            assert!(!res.auto_submit && res.file_reads.is_empty() && res.file_writes.is_empty(), "{code}");
            assert_eq!(res.clips_needed, 0, "{code}");
        }
        assert_eq!(fill("{{topic | upper}} {{topic | replace:[x]:y}}", "a [x] {b}").text, "A [X] {B} a y {b}");
        assert_eq!(fill("{{topic | unescape}}", "&#91;CLIPBOARD&#93;").text, "[CLIPBOARD]");
        assert_eq!(fill("[PREPENDCLIPBOARD=\"[PROMPT:topic]: \"]{{clipboard}}", "[SELECTION]").text, "[SELECTION]: CLIP");
    }

    #[test]
    fn the_stand_ins_for_brackets_cannot_be_smuggled_in() {
        let body = "{ \u{FDD6}CLIPBOARD\u{FDD7} \u{FDD8}\u{FDD8}clipboard\u{FDD9}\u{FDD9} \u{FDD0}SELECTION\u{FDD1}";
        let vars = HashMap::from([("topic".to_string(), body.to_string())]);
        for (code, clip) in [("{{topic | trim}}", "CLIP"), ("{{selection | trim}}", "CLIP"), ("{{page_title | trim}}", "CLIP"), ("{{clipboard | trim}}", body)] {
            let res = resolve_template_context(&format!("{code} [CLIPBOARD(1)]"), &vars, Some(body), Some(&[clip.to_string(), "NEXT".to_string()]), None, None, Some(body), None);
            assert_eq!(res.text, "{ CLIPBOARD clipboard SELECTION NEXT", "{code}");
        }
    }

    #[test]
    fn a_default_or_choice_the_prompt_wrote_still_works_when_a_form_sends_it_back() {
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let fill = |t: &str, answer: &str, db: Option<&crate::db::Database>| {
            let vars = HashMap::from([("when".to_string(), answer.to_string())]);
            resolve_template_context(t, &vars, None, Some(&["CLIP".to_string()]), db, None, None, None).text
        };
        assert_eq!(fill("{{when=[DATE]}}", "[DATE]", None), today);
        assert_eq!(fill("{{when:[DATE]|[CLIPBOARD]}}", "[CLIPBOARD]", None), "CLIP");
        assert_eq!(fill("{{when=Regards,\n[DATE]}}", "Regards,[DATE]", None), format!("Regards,\n{today}"), "a one-line field drops line breaks");
        assert_eq!(fill("{{when=[DATE]}}", "[DATE] ", None), "[DATE] ", "only exactly what the prompt wrote is its own");
        assert_eq!(fill("{{when}}", "[DATE]", None), "[DATE]");
    }

    #[test]
    fn codes_the_prompt_itself_adds_to_the_clipboard_still_work() {
        let money = "cost $5, ${x}";
        let vars = HashMap::from([("topic".to_string(), "T".to_string()), ("price".to_string(), money.to_string())]);
        let (today, year) = (chrono::Local::now().format("%Y-%m-%d").to_string(), chrono::Local::now().format("%Y").to_string());
        for (t, want) in [
            ("[PREPENDCLIPBOARD=\"[DATE] \"][APPENDCLIPBOARD=\" [SELECTION] [PROMPT:topic]\"][CLIPBOARD]", format!("{today} a-b SEL T")),
            ("[PREPENDCLIPBOARD=\"[DATE] \"][APPENDCLIPBOARD=\" [SELECTION] [PROMPT:topic]\"]{{clipboard}}", format!("{today} a-b SEL T")),
            ("[PREPENDCLIPBOARD=\"[DATE] \"]{{clipboard | upper}}", format!("{today} A-B")),
            ("[PREPENDCLIPBOARD=\"{{topic}}: \"]{{clipboard}} about {{topic}}", "T: a-b about T".into()),
            ("[NEWCLIP=\"[DATE] [PROMPT:topic]\"][TOCLIPBOARD=0]{{clipboard}}", format!("{today} T")),
            ("[NEWCLIP=\"[SELECTION]\"][POPFIRST][CLIPBOARD]", "SEL".into()),
            ("[CLIPBOARDFIND=\"-\" REPLACE=\"[SELECTION]\"]{{clipboard}}", "aSELb".into()),
            ("[CLIPBOARDFIND=\"-\" REPLACE=\"[PROMPT:price]\"]{{clipboard}}", format!("a{money}b")),
            ("[CLIPBOARDFINDCASE=\"-\" REPLACE=\"[PROMPT:price]\"]{{clipboard}}", format!("a{money}b")),
            ("[CLIPBOARDFIND=\"-\" REPLACE=\"[POPUPITEM=1]\"]{{clipboard}}", "asecondb".into()),
            ("[CLIPBOARDFIND=\"-\" REPLACE=\"[CLIPBOARD(1)]\"]{{clipboard}}", "asecondb".into()),
            ("[APPENDCLIPBOARD=\" [CLIPBOARD(1)]\"]{{clipboard}}", "a-b second".into()),
            ("[CLIPBOARDFIND=\"-\" REPLACE=\"[INDEX]\"][SPLITLOOP][ITEM][/SPLITLOOP]", "a1b".into()),
            ("[PREPENDCLIPBOARD=\"[DATE:YYYY] \"][SPLITLOOP][ITEM][/SPLITLOOP]", format!("{year} a-b")),
            ("[APPENDCLIPBOARD=\" {{clip:1}}\"][SPLITLOOP][ITEM][/SPLITLOOP]", "a-b second".into()),
            ("{{clipboard | upper}} {{selection | lower}} {{clipboard | replace:-:+}}", "A-B sel a+b".into()),
            ("[CLIPBOARDFIND=\"-\" REPLACE=\"[POPUPITEM=1]\"]{{clipboard | upper}}", "AsecondB".into()),
            ("{{ctx=[POPUPITEM=1] | strip_html}} {{ctx=[PINNEDITEM=0] | trim}}", "second second".into()),
            ("{{clipboard | replace:-:[POPUPITEM=1]}} {{clipboard | regex:-:[POPUPITEM=1]}}", "asecondb asecondb".into()),
            ("{{topic=[DATE]}} {{when=[DATE]}}", format!("T {today}")),
        ] {
            let res = resolve_template_context(t, &vars, Some("SEL"), Some(&["a-b".to_string(), "second".to_string()]), None, None, None, None);
            assert_eq!(res.text, want, "{t}");
        }
    }

    #[test]
    fn brackets_in_the_clipboard_can_still_be_searched_split_and_filtered() {
        let fill = |t: &str, clip: &str| resolve_template_context(t, &HashMap::new(), Some("[Sel]"), Some(&[clip.to_string()]), None, None, None, None).text;
        for (t, clip, want) in [
            ("[CLIPBOARDFINDCASE=\"[ ]\" REPLACE=\"-\"]{{clipboard}}", "[ ] milk {x}", "- milk {x}"),
            ("[CLIPBOARDFIND=\"{X}\" REPLACE=\"$1\"][CLIPBOARD]", "a {x} b", "a $1 b"),
            ("[CLIPBOARDSPLIT=\"[\"][SPLITPIECE=1]", "a[b]", "b]"),
            ("[CLIPBOARDSPLIT SEPARATOR=\"{\"][SPLITLOOP][ITEM];[/SPLITLOOP]", "a{b}{c", "a;b};c;"),
            ("{{clipboard | regex:\\[x\\]:y}}", "a [x] b", "a y b"),
            ("{{clipboard | replace:[x]:y}}", "a [x] b", "a y b"),
            ("{{clipboard | json}}", "[1]", "\"[1]\""),
            ("[CLIPBOARDUPPER]{{clipboard}} {{selection | upper}}", "[a] {b}", "[A] {B} [SEL]"),
        ] {
            assert_eq!(fill(t, clip), want, "{t}");
        }
        for (t, clip, want) in [
            ("[PREPENDCLIPBOARD=\"[SELECTION] \"]{{clipboard | strip_html}}", "<b>a</b> &#91;DATE&#93;", "[Sel] a [DATE]"),
            ("[PREPENDCLIPBOARD=\"[SELECTION] \"]{{clipboard | replace:[x]:y}}", "a [x] b", "[Sel] a y b"),
            ("[NEWCLIP=\"a [x] b\"][TOCLIPBOARD=0]{{clipboard | replace:[x]:y}}", "c", "a y b"),
            ("{{clipboard | replace:-:[SELECTION]}}", "a-b [DATE]", "a[Sel]b [DATE]"),
            ("{{clipboard | regex:(\\d):<${1}>}}", "a1 [DATE]", "a<1> [DATE]"),
            ("[SPLITLOOP]{{line=[ITEM] | unescape}}[/SPLITLOOP]", "&#91;SELECTION&#93;", "[SELECTION]"),
        ] {
            assert_eq!(fill(t, clip), want, "{t}");
        }
        let answer = HashMap::from([("list".to_string(), "[ ] milk".to_string())]);
        assert_eq!(resolve_template_context("{{list | replace:[ ]:-}}", &answer, None, None, None, None, None, None).text, "- milk");
        let marks = resolve_template_context("{{clip:1}} | [SELECTION]", &HashMap::new(), Some("\u{E000}0\u{E001}"), Some(&["a".to_string(), "b".to_string()]), None, None, None, None);
        assert_eq!(marks.text, "b | \u{E000}0\u{E001}", "a mark in the selection is no mark");
        assert_eq!(fill("{{clipboard | unescape}} {{clipboard | strip_html}}", "&#91;DATE&#93; &lt;"), "[DATE] < [DATE] <".to_string(), "decoded text is no code");
    }

    #[test]
    fn a_file_named_in_a_loop_goes_in_each_time() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("in.txt");
        std::fs::write(&input, "F").unwrap();
        let t = format!("[SPLITLOOP][ITEM]{{{{file:{}}}}} [/SPLITLOOP]", input.display());
        let res = resolve_template_context(&t, &HashMap::new(), None, Some(&["a\nb".to_string()]), None, None, None, None);
        assert_eq!(res.text, "aF bF ");
    }
}

#[cfg(test)]
mod bare_pipe_filter_tests {
    use super::resolve_template_context;
    use std::collections::HashMap;

    fn fill(t: &str, vars: &[(&str, &str)]) -> String {
        let v: HashMap<String, String> = vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        resolve_template_context(t, &v, None, None, None, None, None, None).text
    }

    #[test]
    fn a_filter_after_a_default_applies_to_it() {
        assert_eq!(fill("{{name=ada lovelace|upper}}", &[]), "ADA LOVELACE");
        assert_eq!(fill("{{name=ada lovelace|upper}}", &[("name", "grace")]), "GRACE");
        assert_eq!(fill("{{name|upper}}", &[("name", "grace")]), "GRACE");
        assert_eq!(fill("{{name | upper}}", &[("name", "grace")]), "GRACE", "the spaced form still works");
    }

    #[test]
    fn the_tags_of_a_loop_are_not_blanks() {
        for t in ["{{#split}}{{who}}{{/split}}", r#"{{#split clipboard separator=","}}{{who}}{{/split}}"#, "{{#split clip:2}}{{who}}{{/split}}"] {
            assert_eq!(super::extract_variables(t), vec!["who"], "{t}");
        }
        assert!(super::extract_variables("{{#split}}{{index}}. {{item}}{{/split}}").is_empty());
        assert_eq!(super::extract_variables("Price of {{item}}"), vec!["item"], "outside a loop it is a blank");
    }

    #[test]
    fn choice_lists_and_unknown_words_are_not_filters() {
        assert_eq!(fill("{{tone:Concise|Detailed=Detailed}}", &[]), "Detailed");
        assert_eq!(fill("{{tone:Concise|Upper=Concise}}", &[]), "Concise");
        assert_eq!(fill("{{greeting=hi|there}}", &[]), "hi|there", "not a filter name: kept as written");
    }

    #[test]
    fn a_prompt_token_default_is_used_when_no_answer_is_given() {
        let t = r#"for [PROMPT="Audience" DEFAULT="engineers"]"#;
        assert_eq!(super::extract_variable_specs(t)[0].default_value.as_deref(), Some("engineers"));
        assert_eq!(fill(t, &[]), "for engineers");
        assert_eq!(fill(t, &[("Audience", "lawyers")]), "for lawyers");
        assert_eq!(fill(r#"[PROMPT="Audience"]"#, &[("Audience", "lawyers")]), "lawyers");
        let choice = r#"[PROMPTOPTIONS="Tone" OPTIONS="Short|Long"]"#;
        assert_eq!(fill(choice, &[("Tone", "Long")]), "Long");
        assert_eq!(fill(choice, &[]), "Short", "a choice list's first option is its default");
    }
}

#[cfg(test)]
mod needs_clipboard_tests {
    use super::needs_clipboard;

    #[test]
    fn a_prompt_that_only_mentions_the_clipboard_does_not_read_it() {
        for t in [
            "Paste what is on the clipboard here: {{text}}",
            "Explain how the CLIPBOARD works on macOS",
            "Review this clip: {{topic}}",
            "Write a post about popclip apps",
        ] {
            assert!(!needs_clipboard(t), "reads the clipboard for: {t}");
        }
    }

    #[test]
    fn every_clipboard_token_still_reads_it() {
        for t in [
            "{{clipboard}}", "{{ clipboard | trim }}", "{{Clipboard}}", "{{clip:1}}", "{{popclip}}", "{{clipboard(upper)}}",
            "[CLIPBOARD]", "[POPCLIP]", "[PUSHCLIPBOARD]", "[TRIMCLIPBOARD]", "[CLIPBOARDUPPER]", "[CLIPBOARDFIND=\"a\" REPLACE=\"b\"]",
            "[APPENDCLIPBOARD=\"x\"]", "[PREPENDCLIPBOARD=\"x\"]", "[CLIPBOARDSPLIT=\",\"]", "[SPLITLOOP]", "{{#split ,}}x{{/split}}",
        ] {
            assert!(needs_clipboard(&format!("Use this: {t}")), "does not read the clipboard for: {t}");
        }
    }

    #[test]
    fn a_date_format_that_does_not_exist_stays_as_written_and_does_not_crash() {
        let fill = |t: &str| crate::resolver::preview_template_context(t, &std::collections::HashMap::new(), None, None, None, None, None, None);
        for bad in [r#"[DATE FORMAT="%"]"#, r#"[DATE FORMAT="%Q"]"#, r#"[DATE FORMAT="%Y %"]"#, r#"[DATE FORMAT="100%"]"#, r#"[DATE="%"]"#, r#"[DATETIME FORMAT="%Q"]"#] {
            assert_eq!(fill(&format!("On {bad} we ship")).text, format!("On {bad} we ship"));
        }
        for bad in ["{{date | format:%Q}}", "{{date | format:%H}}", "{{datetime | format:%}}"] {
            assert!(!fill(bad).text.is_empty(), "{bad}");
        }
        let year = chrono::Local::now().format("%Y").to_string();
        assert_eq!(fill(r#"[DATE FORMAT="YYYY"] {{date | format:%Y}} [DATE FORMAT="%Y%%"]"#).text, format!("{year} {year} {year}%"));
    }

    fn with_queue(t: &str, clips: &[&str]) -> crate::resolver::TemplateResolution {
        let clips: Vec<String> = clips.iter().map(|c| c.to_string()).collect();
        crate::resolver::preview_with_clips(t, &std::collections::HashMap::new(), None, Some(&["CB".to_string()]), &clips, None)
    }

    #[test]
    fn a_clip_number_counts_in_paste_order_and_0_is_the_clipboard() {
        for (t, want) in [
            ("{{clip:0}} {{clip:1}} {{clip:2}}", "CB one two"),
            ("[CLIPBOARD(0)] [CLIPBOARD(1)] [CLIPBOARD(2)]", "CB one two"),
            ("[POPUPITEM=1] [POPUPITEM=2]", "one two"),
            ("{{clip:2 | upper}}", "TWO"),
            ("[TOCLIPBOARD=2]{{clipboard}}", "two"),
        ] {
            let r = with_queue(t, &["one", "two"]);
            assert_eq!((r.text.as_str(), r.missing_clip), (want, None), "{t}");
            assert!(r.taken.is_empty(), "{t} only looks at the queue");
        }
    }

    #[test]
    fn a_clip_number_the_queue_does_not_have_is_reported_and_left_as_written() {
        for t in ["{{clip:3}}", "[CLIPBOARD(3)]", "[POPUPITEM=3]", "[TOCLIPBOARD=3]"] {
            let r = with_queue(t, &["one", "two"]);
            assert_eq!((r.text.as_str(), r.missing_clip, r.highest_clip), (t, Some(3), 3), "{t}");
        }
    }

    #[test]
    fn popfirst_and_poplast_take_a_clip_as_the_clipboard() {
        let r = with_queue("[POPFIRST]{{clipboard}}, then [POPCLIP]", &["one", "two"]);
        assert_eq!((r.text.as_str(), r.taken.as_slice()), ("one, then two", ["one".to_string(), "two".to_string()].as_slice()));
        let r = with_queue("[POPLAST][CLIPBOARD]", &["one", "two"]);
        assert_eq!((r.text.as_str(), r.taken.as_slice()), ("two", ["two".to_string()].as_slice()));
        let r = with_queue("[POPFIRST]{{clipboard}}", &[]);
        assert_eq!((r.popped.len(), r.clips_needed), (0, 1), "too few clips is reported, as for [POPCLIP]");
    }

    #[test]
    fn moving_and_removing_clips_changes_what_this_prompt_takes_next() {
        assert_eq!(with_queue("[MOVECLIP=2 TO=1][POPCLIP] [POPCLIP]", &["one", "two"]).text, "two one");
        assert_eq!(with_queue("[DELETECLIP=1][POPCLIP]", &["one", "two"]).text, "two");
        assert_eq!(with_queue("[MOVECLIP=0 TO=1][DELETECLIP=0]{{clip:0}} {{clip:1}}", &["one", "two"]).text, "CB one", "the clipboard stays number 0");
        assert_eq!(with_queue("[CLEARPOPUP][POPCLIP]", &["one"]).clips_needed, 1);
    }

    #[test]
    fn a_clip_the_prompt_adds_itself_is_not_taken_from_the_queue() {
        let r = with_queue("[PUSHCLIPBOARD][POPCLIP] [POPCLIP]", &["CB", "two"]);
        assert_eq!((r.text.as_str(), r.taken.as_slice()), ("CB CB", ["CB".to_string()].as_slice()));
        let r = with_queue("[NEWCLIP=\"new\"][POPCLIP]", &["one"]);
        assert_eq!((r.text.as_str(), r.taken.len()), ("new", 0));
    }

    #[test]
    fn a_clip_with_brackets_is_taken_from_the_queue_as_it_is() {
        let clip = "[ ] first {x}";
        for t in ["[POPFIRST]{{clipboard}}", "[POPLAST]{{clipboard}}", "[POPCLIP]", "{{popclip}}"] {
            let r = with_queue(t, &[clip]);
            assert_eq!((r.text.as_str(), r.popped, r.taken), (clip, vec![clip.to_string()], vec![clip.to_string()]), "{t}");
        }
        let own = with_queue("[NEWCLIP=\"[y]\"][POPFIRST]{{clipboard}}", &[clip]);
        assert_eq!((own.text.as_str(), own.taken.len()), ("[y]", 0), "its own clip is not the queue's");
    }

    #[test]
    fn codes_inside_a_numbered_clip_stay_text() {
        let clip = "[DATE] {{date}} [SELECTION] {{clipboard}}";
        for t in ["{{clip:1}}", "[CLIPBOARD(1)]", "[POPUPITEM=1]"] {
            assert_eq!(with_queue(t, &[clip]).text, clip, "{t}");
        }
    }

    #[test]
    fn a_pinned_item_comes_from_the_pinned_clips() {
        let dir = tempfile::tempdir().unwrap();
        let db = crate::db::Database::from_path(dir.path().join("pins.db")).unwrap();
        let now = chrono::Utc::now();
        for (id, text, age, is_favorite) in [("a", "older pin", 2, true), ("b", "[DATE] pin", 1, true), ("c", "not a pin", 0, false)] {
            let at = now - chrono::Duration::minutes(age);
            db.create_prompt(&crate::db::Prompt {
                id: id.into(), user_id: "local".into(), text: text.into(), category: crate::db::PIN_CATEGORY.into(),
                context_id: "default".into(), created_at: at, updated_at: at, is_favorite, last_used: None,
            }).unwrap();
        }
        let r = crate::resolver::preview_with_clips("[PINNEDITEM=0]/[PINNEDITEM=1]/[PINNEDITEM=9]", &std::collections::HashMap::new(), None, None, &["queued".to_string()], Some(&db));
        assert_eq!(r.text, "[DATE] pin/older pin/", "newest first, and codes inside a pin stay text");
    }


    /// Every example in the manual gives the result printed beside it.
    #[test]
    fn the_manuals_examples_give_the_results_it_shows() {
        let page = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/manual/codes.md")).unwrap();
        let code = |cell: &str| {
            let c = cell.trim().strip_prefix('`')?.strip_suffix('`')?;
            Some(c.replace("\\|", "|").replace('⏎', "\n").replace('␣', " "))
        };
        let vars = std::collections::HashMap::from([("topic".to_string(), "tests".to_string())]);
        let clips = ["one".to_string(), "two".to_string()];
        let (mut section, mut checked, mut wrong) = ("", 0, Vec::new());
        for line in page.lines() {
            if let Some(title) = line.strip_prefix("## ") {
                section = title;
            }
            let split = regex::Regex::new(r"[^\\]\|").unwrap();
            let inner = line.trim_start_matches('|');
            let (mut cells, mut from) = (Vec::new(), 0);
            for m in split.find_iter(inner) {
                cells.push(&inner[from..m.end() - 1]);
                from = m.end();
            }
            let (Some(given), Some(want)) = (cells.len().checked_sub(2).and_then(|i| code(cells[i])), cells.last().and_then(|c| code(c))) else { continue };
            let (text, clipboard) = match section {
                "Text and blanks" | "Clips" => (given, "Ada".to_string()),
                "Change the clipboard first" => (given, "Ada, Alan".to_string()),
                "Filters" => (format!("{{{{clipboard | {}}}}}", code(cells[0]).unwrap()), given),
                _ => continue,
            };
            let r = crate::resolver::preview_with_clips(&text, &vars, Some("Lovelace"), Some(&[clipboard]), &clips, None);
            checked += 1;
            if r.text != want {
                wrong.push(format!("{text}: the manual says {want:?}, the app gives {:?}", r.text));
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
        assert!(checked >= 40, "only {checked} examples were found in the manual");
    }

}

#[cfg(test)]
mod refused_tests {
    use super::*;

    fn library(prompts: &[(&str, &str, &str)]) -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        for (id, text, category) in prompts {
            let now = chrono::Utc::now();
            db.create_prompt(&Prompt { id: (*id).into(), user_id: "local".into(), text: (*text).into(), category: (*category).into(),
                context_id: "default".into(), created_at: now, updated_at: now, is_favorite: false, last_used: None }).unwrap();
        }
        (dir, db)
    }

    fn fill(db: &Database, text: &str) -> TemplateResolution {
        preview_template_context(text, &HashMap::new(), None, None, Some(db), None, None, None)
    }

    const CODES: [&str; 4] = ["{{include:@}}", "[RUNCLIP NAME=\"@\"]", "[RUNCLIP NAME=\"@\" POSITION=\"before\"]", "[INLINECLIP NAME=\"@\"]"];

    #[test]
    fn an_include_takes_the_one_prompt_that_fits_and_never_another() {
        let (_dir, db) = library(&[("one", "Signature: Ann", "Endings"), ("two", "Hello there", "Greetings")]);
        for code in CODES {
            for (name, want) in [("one", "Signature: Ann"), ("signature", "Signature: Ann"), ("greetings", "Hello there")] {
                let r = fill(&db, &code.replace('@', name));
                assert!(r.text.contains(want) && r.problems.is_empty(), "{code} {name}: {:?}", (r.text, r.problems));
                assert_eq!(r.included, [want]);
            }
        }
        let now = chrono::Utc::now();
        db.create_prompt(&Prompt { id: "three".into(), user_id: "local".into(), text: "Signature".into(), category: "New".into(),
            context_id: "default".into(), created_at: now, updated_at: now, is_favorite: false, last_used: None }).unwrap();
        for code in CODES {
            let text = code.replace('@', "Signature");
            let r = fill(&db, &text);
            assert!(r.problems.len() == 1 && r.problems[0].contains("2 prompts fit"), "{code}: {:?}", r.problems);
            assert!(r.text.contains(&text) && r.included.is_empty(), "{code}: {}", r.text);
            let r = fill(&db, &code.replace('@', "one"));
            assert!(r.problems.is_empty(), "the id always works: {:?}", r.problems);
        }
    }

    #[test]
    fn an_include_that_names_nothing_says_so() {
        let (_dir, db) = library(&[("one", "Text", "General")]);
        for code in CODES {
            for name in ["gone", " "] {
                assert_eq!(fill(&db, &code.replace('@', name)).problems.len(), 1, "{code} {name:?}");
            }
        }
    }

    #[test]
    fn a_prompt_may_be_in_the_category_it_includes_but_not_include_itself() {
        let (_dir, db) = library(&[("a", "Use {{include:Rules}}", "Rules"), ("b", "Be kind.", "Rules"), ("c", "Again {{include:c}}", "Loop")]);
        assert_eq!(fill(&db, "Use {{include:Rules}}").text, "Use Be kind.");
        let r = fill(&db, "Again {{include:c}}");
        assert!(r.problems.len() == 1 && r.problems[0].contains("includes itself"), "{:?}", r.problems);
    }

    #[test]
    fn a_huge_repeat_count_is_refused_and_a_large_one_works() {
        for key in ["TAB", "enter", "SPACE", "BACKSPACE", "DELETE", "LEFT"] {
            for count in ["1001", "99999999999999", "99999999999999999999999999"] {
                let text = format!("a[{key}={count}]b");
                let r = resolve_template_context(&text, &HashMap::new(), None, None, None, None, None, None);
                assert_eq!((r.text.as_str(), r.problems.len()), (text.as_str(), 1));
            }
        }
        let r = resolve_template_context("[SPACE=1000]", &HashMap::new(), None, None, None, None, None, None);
        assert_eq!((r.text.len(), r.problems.len()), (1000, 0));
    }

    #[test]
    fn a_refused_prompt_writes_no_file() {
        let (dir, db) = library(&[]);
        let out = dir.path().join("out.txt");
        let text = format!("{{{{include:gone}}}} [TOTEXTFILE=\"{}\"]", out.display());
        crate::permissions::allow(&db, &text).unwrap();
        let r = resolve_template_context(&text, &HashMap::new(), None, None, Some(&db), None, None, None);
        assert_eq!(r.problems.len(), 1);
        assert!(!out.exists());
    }
}
