//! Registers `promptpro-host` with Chromium browsers and Firefox, so the PromptPro extension can reach
//! this library without a setup script. Runs on every start, so it follows the app if it moves.
use std::path::{Path, PathBuf};

pub const HOST_NAME: &str = "com.promptpro.host";
/// Fixed by the `key` in chrome-extension/manifest.json (checked by tests/unit/extensionId.test.ts).
pub const EXTENSION_ID: &str = "mihcngkohajpobianghmkjpecnmagkin";

/// The Firefox ID, from `browser_specific_settings.gecko.id` in chrome-extension/manifest.json.
pub const FIREFOX_EXTENSION_ID: &str = "promptpro@jacob-adm.github.io";

/// The native messaging manifest that points a Chromium browser at `host`.
pub fn manifest(host: &Path) -> String {
    serde_json::to_string_pretty(&serde_json::json!({
        "name": HOST_NAME,
        "description": "PromptPro library for the PromptPro browser extension",
        "path": host,
        "type": "stdio",
        "allowed_origins": [format!("chrome-extension://{EXTENSION_ID}/")],
    }))
    .expect("manifest is valid JSON")
}

/// The same manifest for Firefox, which names the extensions it allows by their ID.
pub fn firefox_manifest(host: &Path) -> String {
    serde_json::to_string_pretty(&serde_json::json!({
        "name": HOST_NAME,
        "description": "PromptPro library for the PromptPro browser extension",
        "path": host,
        "type": "stdio",
        "allowed_extensions": [FIREFOX_EXTENSION_ID],
    }))
    .expect("manifest is valid JSON")
}

/// Firefox, relative to the home folder: the folder that shows it is installed, and the folder it
/// reads native messaging manifests from.
fn firefox_dirs() -> (&'static str, &'static str) {
    if cfg!(target_os = "macos") {
        ("Library/Application Support/Firefox", "Library/Application Support/Mozilla/NativeMessagingHosts")
    } else {
        (".mozilla", ".mozilla/native-messaging-hosts")
    }
}

fn write_if_changed(file: &Path, body: &str) -> std::io::Result<()> {
    if std::fs::read_to_string(file).ok().as_deref() != Some(body) {
        std::fs::write(file, body)?;
    }
    Ok(())
}

/// Per-user browser folders, relative to the home folder, that hold `NativeMessagingHosts`.
fn browser_dirs() -> &'static [&'static str] {
    if cfg!(target_os = "macos") {
        &[
            "Library/Application Support/Google/Chrome",
            "Library/Application Support/Chromium",
            "Library/Application Support/BraveSoftware/Brave-Browser",
            "Library/Application Support/Microsoft Edge",
        ]
    } else {
        &[".config/google-chrome", ".config/chromium", ".config/BraveSoftware/Brave-Browser", ".config/microsoft-edge"]
    }
}

/// Writes the manifest into every installed browser's `NativeMessagingHosts` folder.
/// Browsers that are not installed are skipped. Returns the manifests written or already current.
pub fn register_files(home: &Path, host: &Path) -> std::io::Result<Vec<PathBuf>> {
    let body = manifest(host);
    let mut written = Vec::new();
    for dir in browser_dirs() {
        let browser = home.join(dir);
        if !browser.is_dir() {
            continue;
        }
        let hosts = browser.join("NativeMessagingHosts");
        std::fs::create_dir_all(&hosts)?;
        let file = hosts.join(format!("{HOST_NAME}.json"));
        write_if_changed(&file, &body)?;
        written.push(file);
    }
    let (installed, hosts) = firefox_dirs();
    if home.join(installed).is_dir() {
        let hosts = home.join(hosts);
        std::fs::create_dir_all(&hosts)?;
        let file = hosts.join(format!("{HOST_NAME}.json"));
        write_if_changed(&file, &firefox_manifest(host))?;
        written.push(file);
    }
    Ok(written)
}

/// Windows reads the manifest location from the registry, one key per browser.
#[cfg(windows)]
fn register_windows(data_dir: &Path, host: &Path) -> std::io::Result<Vec<PathBuf>> {
    std::fs::create_dir_all(data_dir)?;
    let file = data_dir.join(format!("{HOST_NAME}.json"));
    std::fs::write(&file, manifest(host))?;
    for browser in ["Google\\Chrome", "Chromium", "BraveSoftware\\Brave-Browser", "Microsoft\\Edge"] {
        let key = format!("HKCU\\Software\\{browser}\\NativeMessagingHosts\\{HOST_NAME}");
        let status = std::process::Command::new("reg")
            .args(["add", &key, "/ve", "/t", "REG_SZ", "/d"])
            .arg(&file)
            .arg("/f")
            .status()?;
        if !status.success() {
            return Err(std::io::Error::other(format!("reg add {key} failed")));
        }
    }
    // Firefox reads its own key, pointing at a manifest that allows the extension by its Firefox ID.
    let firefox = data_dir.join(format!("{HOST_NAME}.firefox.json"));
    std::fs::write(&firefox, firefox_manifest(host))?;
    let key = format!("HKCU\\Software\\Mozilla\\NativeMessagingHosts\\{HOST_NAME}");
    let status = std::process::Command::new("reg").args(["add", &key, "/ve", "/t", "REG_SZ", "/d"]).arg(&firefox).arg("/f").status()?;
    if !status.success() {
        return Err(std::io::Error::other(format!("reg add {key} failed")));
    }
    Ok(vec![file, firefox])
}

/// Registers the host that ships next to the running app binary.
pub fn register() -> anyhow::Result<Vec<PathBuf>> {
    let exe = std::env::current_exe()?;
    let name = if cfg!(windows) { "promptpro-host.exe" } else { "promptpro-host" };
    let host = exe.parent().map(|d| d.join(name)).filter(|h| h.is_file());
    let host = host.ok_or_else(|| anyhow::anyhow!("{name} is not installed next to {}", exe.display()))?;
    #[cfg(windows)]
    {
        let db = promptpro_lib::db::Database::default_db_path()?;
        return Ok(register_windows(db.parent().unwrap_or(Path::new(".")), &host)?);
    }
    #[cfg(not(windows))]
    {
        let home = dirs_next::home_dir().ok_or_else(|| anyhow::anyhow!("no home folder"))?;
        Ok(register_files(&home, &host)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_allows_only_the_extension_and_names_the_host() {
        let m: serde_json::Value = serde_json::from_str(&manifest(Path::new("/opt/pp/promptpro-host"))).unwrap();
        assert_eq!(m["name"], HOST_NAME);
        assert_eq!(m["path"], "/opt/pp/promptpro-host");
        assert_eq!(m["type"], "stdio");
        assert_eq!(m["allowed_origins"], serde_json::json!([format!("chrome-extension://{EXTENSION_ID}/")]));
    }

    #[test]
    fn writes_only_for_installed_browsers_and_keeps_current_files() {
        let home = tempfile::tempdir().unwrap();
        let chrome = home.path().join(browser_dirs()[0]);
        std::fs::create_dir_all(&chrome).unwrap();
        let host = Path::new("/opt/pp/promptpro-host");

        let written = register_files(home.path(), host).unwrap();
        let file = chrome.join("NativeMessagingHosts").join("com.promptpro.host.json");
        assert_eq!(written, vec![file.clone()]);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), manifest(host));
        assert!(!home.path().join(browser_dirs()[1]).exists(), "absent browsers are not created");

        // A moved app rewrites the manifest with the new host path.
        let moved = Path::new("/new/place/promptpro-host");
        register_files(home.path(), moved).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), manifest(moved));
    }

    #[test]
    fn firefox_gets_its_own_manifest_once_it_is_installed() {
        let home = tempfile::tempdir().unwrap();
        let host = Path::new("/opt/pp/promptpro-host");
        let (installed, hosts) = firefox_dirs();
        assert!(register_files(home.path(), host).unwrap().is_empty(), "no Firefox, no manifest");
        assert!(!home.path().join(hosts).exists());

        std::fs::create_dir_all(home.path().join(installed)).unwrap();
        let file = home.path().join(hosts).join("com.promptpro.host.json");
        assert_eq!(register_files(home.path(), host).unwrap(), vec![file.clone()]);
        let m: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(m["name"], HOST_NAME);
        assert_eq!(m["path"], "/opt/pp/promptpro-host");
        assert_eq!(m["allowed_extensions"], serde_json::json!([FIREFOX_EXTENSION_ID]));
        assert!(m.get("allowed_origins").is_none(), "Firefox rejects a manifest meant for Chromium");
    }
}
