//! Terminator (Linux) loads Python plugins from `plugins/` in its config folder. PromptPro writes one
//! there, `terminator/promptpro.py`, that adds "PromptPro: Save Selection as Prompt" to a terminal's
//! right-click menu. Like the browser helper's manifest, it is written each time the app starts.
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use std::path::{Path, PathBuf};

pub const PLUGIN: &str = include_str!("../terminator/promptpro.py");

/// Terminator's config folder, found as Terminator finds it: `$XDG_CONFIG_HOME/terminator`, else `~/.config/terminator`.
fn config_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME").filter(|v| !v.is_empty()).map(PathBuf::from);
    Some(base.or_else(|| dirs_next::home_dir().map(|h| h.join(".config")))?.join("terminator"))
}

/// True when a `terminator` program is on the PATH.
fn on_path(program: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(program).is_file()))
}

/// Writes the plugin into `dir/plugins` when Terminator is installed or `dir` exists; returns the file.
/// The file is rewritten only when its text differs, so a running Terminator sees no change.
pub fn install_plugin(dir: &Path, installed: bool) -> std::io::Result<Option<PathBuf>> {
    if !installed && !dir.is_dir() {
        return Ok(None);
    }
    let plugins = dir.join("plugins");
    std::fs::create_dir_all(&plugins)?;
    let path = plugins.join("promptpro.py");
    if std::fs::read_to_string(&path).ok().as_deref() != Some(PLUGIN) {
        std::fs::write(&path, PLUGIN)?;
    }
    Ok(Some(path))
}

#[cfg(not(target_os = "linux"))]
pub fn register() -> Result<(), String> {
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn register() -> Result<(), String> {
    let Some(dir) = config_dir() else { return Ok(()) };
    install_plugin(&dir, on_path("terminator"))
        .map(|_| ())
        .map_err(|e| format!("could not write the Terminator plugin into {}: {e}", dir.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_is_written_without_terminator() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join("terminator");
        assert_eq!(install_plugin(&dir, false).unwrap(), None);
        assert!(!dir.exists(), "no Terminator folder is made for someone without Terminator");
    }

    #[test]
    fn the_plugin_is_written_when_terminator_is_installed_or_configured() {
        for (made, installed) in [(true, false), (false, true)] {
            let home = tempfile::tempdir().unwrap();
            let dir = home.path().join("terminator");
            if made {
                std::fs::create_dir(&dir).unwrap();
            }
            let path = install_plugin(&dir, installed).unwrap().expect("plugin written");
            assert_eq!(path, dir.join("plugins/promptpro.py"));
            assert_eq!(std::fs::read_to_string(&path).unwrap(), PLUGIN);
        }
    }

    #[test]
    fn an_old_plugin_is_replaced() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join("terminator");
        std::fs::create_dir_all(dir.join("plugins")).unwrap();
        std::fs::write(dir.join("plugins/promptpro.py"), "AVAILABLE = []\n").unwrap();
        install_plugin(&dir, false).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("plugins/promptpro.py")).unwrap(), PLUGIN);
    }
}
