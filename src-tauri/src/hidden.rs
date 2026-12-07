//! Characters a reader cannot see but a model still reads: zero-width and bidi controls, Unicode tag
//! characters and the variation-selector supplement. Emoji that need some of them (a joiner between
//! two emoji, a subdivision flag's tag run) are left alone. Same rules as chrome-extension/hidden-chars.js.

fn is_hidden(c: char) -> bool {
    matches!(c as u32,
        0x00AD | 0x180E | 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x2064 | 0x2066..=0x2069 | 0xFEFF
        | 0xE0000..=0xE007F | 0xE0100..=0xE01EF)
}

/// Close to Unicode's Extended_Pictographic: the blocks emoji are drawn from.
fn is_pictographic(c: char) -> bool {
    matches!(c as u32, 0x00A9 | 0x00AE | 0x203C | 0x2049 | 0x2122 | 0x2139 | 0x2194..=0x21AA | 0x231A..=0x23FF
        | 0x24C2 | 0x25AA..=0x27BF | 0x2934 | 0x2935 | 0x2B05..=0x2B55 | 0x3030 | 0x303D | 0x3297 | 0x3299
        | 0x1F000..=0x1FAFF)
}

const BLACK_FLAG: u32 = 0x1F3F4;

/// The hidden characters in `text`, by char index, as `U+XXXX`.
pub fn find(text: &str) -> Vec<(usize, String)> {
    let chars: Vec<char> = text.chars().collect();
    let mut found = Vec::new();
    let mut flag_tags = false;
    for (i, &c) in chars.iter().enumerate() {
        if !is_hidden(c) {
            flag_tags = false;
            continue;
        }
        let cp = c as u32;
        let before = i.checked_sub(1).map(|j| chars[j]);
        let after = chars.get(i + 1).copied();
        if cp == 0x200D && before.is_some_and(is_pictographic) && after.is_some_and(is_pictographic) {
            continue;
        }
        if (0xE0020..=0xE007F).contains(&cp) {
            if before.map(|b| b as u32) == Some(BLACK_FLAG) {
                flag_tags = true;
            }
            if flag_tags {
                if cp == 0xE007F {
                    flag_tags = false;
                }
                continue;
            }
        } else {
            flag_tags = false;
        }
        found.push((i, format!("U+{cp:04X}")));
    }
    found
}

fn rewrite(text: &str, each: impl Fn(&str) -> String) -> String {
    let marks: std::collections::HashMap<usize, String> = find(text).into_iter().collect();
    text.chars().enumerate().map(|(i, c)| marks.get(&i).map_or_else(|| c.to_string(), |code| each(code))).collect()
}

pub fn strip(text: &str) -> String {
    rewrite(text, |_| String::new())
}

/// `text` with each hidden character shown as `⟦U+XXXX⟧`.
pub fn mark(text: &str) -> String {
    rewrite(text, |code| format!("\u{27E6}{code}\u{27E7}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SMUGGLED: &str = "Summarise\u{200B} this.\u{E0041}\u{E0042}";

    #[test]
    fn finds_marks_and_strips_the_same_characters_as_the_extension() {
        let codes: Vec<String> = find(SMUGGLED).into_iter().map(|(_, c)| c).collect();
        assert_eq!(codes, ["U+200B", "U+E0041", "U+E0042"]);
        let codes: Vec<String> = find("a\u{202E}b\u{FEFF}c\u{E0100}").into_iter().map(|(_, c)| c).collect();
        assert_eq!(codes, ["U+202E", "U+FEFF", "U+E0100"]);
        assert_eq!(mark(SMUGGLED), "Summarise\u{27E6}U+200B\u{27E7} this.\u{27E6}U+E0041\u{27E7}\u{27E6}U+E0042\u{27E7}");
        assert_eq!(strip(SMUGGLED), "Summarise this.");
    }

    #[test]
    fn leaves_emoji_joiners_and_flag_tags_alone() {
        let family = "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}";
        let england = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
        assert!(find(&format!("Team {family} from {england}")).is_empty());
        let codes: Vec<String> = find(&format!("{england}\u{E0041}")).into_iter().map(|(_, c)| c).collect();
        assert_eq!(codes, ["U+E0041"]);
    }
}
