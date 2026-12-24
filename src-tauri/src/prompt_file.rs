//! Reads one prompt file: a small front-matter block and the prompt's text. Shared by the desktop app's
//! folder sync and the iPhone app, so both read a file the same way.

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
