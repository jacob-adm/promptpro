//! Shell completion for the command line. The shells ask the program what fits at the cursor
//! (`promptpro __complete`), so the scripts are short and what fits is decided, and tested, here and
//! in the program. Nothing typed is ever evaluated: a half-typed `$(…)` is text.

/// Exit status of `__complete` when a file name fits, which the shell completes itself.
pub const FILES: i32 = 3;

const ZSH: &str = r#"#compdef promptpro promptpro-cli
# PromptPro completion for zsh. In ~/.zshrc, after compinit: source <(promptpro completion zsh)
_promptpro() {
  local -a lines values shown
  local line
  integer files
  lines=("${(@f)$("${(Q)words[1]}" __complete zsh "${(@Q)words[2,CURRENT-1]}" "${(Q)PREFIX}" 2>/dev/null)}")
  files=$?
  if (( files == 3 )); then
    _files
    return
  fi
  # A blank's name ends in = and its value follows at once, so no space is added after it.
  local -a more shown_more
  for line in $lines; do
    if [[ ${line%%$'\t'*} == *= ]]; then
      more+=("${line%%$'\t'*}")
      shown_more+=("${line/$'\t'/  -- }")
    else
      values+=("${line%%$'\t'*}")
      shown+=("${line/$'\t'/  -- }")
    fi
  done
  # Any part of the text, in upper or lower case, finds it.
  local match='m:{[:lower:][:upper:]}={[:upper:][:lower:]} l:|=* r:|=*'
  (( $#more )) && compadd -V promptpro-names -l -S '' -M $match -d shown_more -a more
  (( $#values )) && compadd -V promptpro -l -M $match -d shown -a values
  (( $#more + $#values ))
}
if [[ $funcstack[1] == _promptpro ]]; then
  _promptpro "$@"
else
  compdef _promptpro promptpro promptpro-cli
fi
"#;

const BASH: &str = r#"# PromptPro completion for bash. In ~/.bashrc: source <(promptpro completion bash)
# macOS's own bash 3.2 cannot read that form; there: eval "$(promptpro completion bash)"
_promptpro() {
  local reply
  COMPREPLY=()
  while IFS= read -r reply; do
    COMPREPLY+=("$reply")
  done < <("$1" __complete bash "$COMP_POINT" "$COMP_LINE" 2>/dev/null)
  # A blank's value follows its = at once. bash 3.2 has no compopt, but adds no space either while
  # there seems to be more than one answer.
  if [[ ${#COMPREPLY[@]} -eq 1 && ${COMPREPLY[0]} == *= ]]; then
    compopt -o nospace 2>/dev/null || COMPREPLY+=("${COMPREPLY[0]}...")
  fi
}
complete -o default -F _promptpro promptpro promptpro-cli
"#;

const FISH: &str = r#"# PromptPro completion for fish. In ~/.config/fish/config.fish: promptpro completion fish | source
function __promptpro_complete
    set -l words (commandline -opc)
    set -l program $words[1]
    set -e words[1]
    $program __complete fish $words (commandline -ct | string collect) 2>/dev/null
end
function __promptpro_wants_file
    __promptpro_complete >/dev/null
    test $status -eq 3
end
complete -c promptpro -c promptpro-cli -f -k -a '(__promptpro_complete)'
complete -c promptpro -c promptpro-cli -n __promptpro_wants_file -F
"#;

pub const SHELLS: [&str; 3] = ["zsh", "bash", "fish"];

pub fn script(shell: &str) -> Option<&'static str> {
    match shell {
        "zsh" => Some(ZSH),
        "bash" => Some(BASH),
        "fish" => Some(FISH),
        _ => None,
    }
}

/// A bash command line up to the cursor. bash hands over what was typed, quotes and all, and replaces
/// only the text after the last break in the word.
#[derive(Debug, PartialEq)]
pub struct BashLine {
    /// The words, unquoted; the last is the one at the cursor.
    pub words: Vec<String>,
    /// The part of the last word that bash keeps.
    kept: String,
    /// The quote still open at the cursor.
    quote: Option<char>,
}

pub fn bash_line(line: &str) -> BashLine {
    let mut words = Vec::new();
    let (mut word, mut kept, mut quote) = (String::new(), String::new(), None);
    let mut started = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match quote {
            Some(q) if c == q => quote = None,
            Some('"') if c == '\\' => match chars.peek() {
                Some('"' | '\\' | '$' | '`') => word.extend(chars.next()),
                _ => word.push('\\'),
            },
            Some(_) => word.push(c),
            None if c.is_whitespace() => {
                if started {
                    words.push(std::mem::take(&mut word));
                    kept.clear();
                    started = false;
                }
                continue;
            }
            None if c == '\\' => word.extend(chars.next()),
            None if c == '"' || c == '\'' => {
                quote = Some(c);
                kept = word.clone();
            }
            None => {
                word.push(c);
                if ":=<>|&;(".contains(c) {
                    kept = word.clone();
                }
            }
        }
        started = true;
    }
    words.push(word);
    BashLine { words, kept, quote }
}

/// `text` as it is typed in bash, inside `quote` when one is open. None when it cannot be written there.
fn bash_quoted(text: &str, quote: Option<char>) -> Option<String> {
    let escaped = |special: &dyn Fn(char) -> bool| {
        text.chars().flat_map(|c| special(c).then_some('\\').into_iter().chain([c])).collect::<String>()
    };
    match quote {
        None => Some(escaped(&|c| c.is_ascii() && !c.is_ascii_alphanumeric() && !"_@%+,./-:=".contains(c))),
        Some('\'') => (!text.contains(['\'', '!'])).then(|| text.to_string()),
        // Inside double quotes ! starts a history lookup and a backslash before it stays.
        Some(_) => (!text.contains('!')).then(|| escaped(&|c| "\"\\$`".contains(c))),
    }
}

/// What bash is given for `values`. bash replaces what was typed by the start all answers share, so
/// several are offered only when they begin as typed; one alone may match in any part or case.
pub fn bash_reply(line: &BashLine, values: &[String]) -> Vec<String> {
    let typed = line.words.last().map(String::as_str).unwrap_or("");
    let mut fit: Vec<&String> = values.iter().filter(|v| v.starts_with(typed)).collect();
    if fit.is_empty() {
        let lower = typed.to_lowercase();
        fit = values.iter().filter(|v| v.to_lowercase().contains(&lower)).collect();
        if fit.len() != 1 {
            return Vec::new();
        }
    }
    fit.into_iter().filter_map(|v| bash_quoted(v.strip_prefix(line.kept.as_str())?, line.quote)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(line: &str, values: &[&str]) -> Vec<String> {
        bash_reply(&bash_line(line), &values.iter().map(|v| v.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn a_bash_line_is_split_as_bash_reads_it_and_nothing_is_run() {
        let words = |l: &str| bash_line(l).words;
        assert_eq!(words("promptpro show "), ["promptpro", "show", ""]);
        assert_eq!(words(r"promptpro show Review\ this\ pu"), ["promptpro", "show", "Review this pu"]);
        assert_eq!(words(r#"promptpro show "Say \"hi\" to"#), ["promptpro", "show", "Say \"hi\" to"]);
        assert_eq!(words("promptpro show '' x"), ["promptpro", "show", "", "x"]);
        assert_eq!(words("promptpro show \"$(touch /tmp/no)"), ["promptpro", "show", "$(touch /tmp/no)"]);
        assert_eq!(words("promptpro show a\\"), ["promptpro", "show", "a"]);
    }

    #[test]
    fn an_answer_is_quoted_for_where_it_is_typed() {
        let v = ["Don't use $HOME (yet)"];
        assert_eq!(reply("promptpro show Don", &v), [r"Don\'t\ use\ \$HOME\ \(yet\)"]);
        assert_eq!(reply("promptpro show \"Don", &v), [r"Don't use \$HOME (yet)"]);
        assert!(reply("promptpro show 'Don", &v).is_empty(), "cannot be written in single quotes");
        assert_eq!(reply("promptpro show Résu", &["Résumé: one"]), [r"Résumé:\ one"]);
    }

    #[test]
    fn only_the_part_after_a_break_is_given() {
        assert_eq!(reply("promptpro use x --set focus=", &["focus=security", "focus=style"]), ["security", "style"]);
        assert_eq!(reply("promptpro show Fix:", &["Fix: the bug"]), [r"\ the\ bug"]);
        assert_eq!(reply("promptpro use x --set \"focus=s", &["focus=style"]), ["focus=style"]);
    }

    #[test]
    fn a_middle_or_other_case_match_is_given_only_when_it_is_the_only_one() {
        assert_eq!(reply("promptpro show pull", &["Review this pull request", "Other"]), [r"Review\ this\ pull\ request"]);
        assert_eq!(reply("promptpro show review", &["Review a", "Review b"]), [""; 0]);
        assert_eq!(reply("promptpro show Rev", &["Review a", "Review b", "Not Review"]), [r"Review\ a", r"Review\ b"]);
    }
}
