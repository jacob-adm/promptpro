//! Clipboard capture: a background watcher feeds text the user copies into the Inbox, after
//! privacy filters (paused, ignored apps, likely secrets, size limits, PromptPro's own writes).

use promptpro_lib::db::{Database, InboxItem, Prompt};
use promptpro_lib::resolver::is_sensitive_clipboard;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const POLL: Duration = Duration::from_millis(400);
pub const SETTINGS_KEY: &str = "capture";
const MAX_TRASH: i64 = 200;
pub const IMAGE_DIR: &str = "inbox-images";
const MAX_IMAGE_PIXELS: usize = 25_000_000;
/// Without a cheap change counter (non-macOS), pictures are checked every Nth poll.
const IMAGE_POLL_EVERY: u32 = 5;
/// A picture PromptPro itself put on the clipboard within this window is not captured.
const SELF_IMAGE_GRACE: Duration = Duration::from_secs(2);
static SELF_IMAGE_AT: Mutex<Option<Instant>> = Mutex::new(None);

pub fn note_self_image_write() {
    if let Ok(mut t) = SELF_IMAGE_AT.lock() {
        *t = Some(Instant::now());
    }
}

fn recent_self_image() -> bool {
    SELF_IMAGE_AT.lock().ok().and_then(|t| *t).is_some_and(|t| t.elapsed() < SELF_IMAGE_GRACE)
}

fn yes() -> bool {
    true
}

/// Text PromptPro itself last put on the clipboard (deck, hotkeys); never captured.
static SELF_WRITE: Mutex<Option<String>> = Mutex::new(None);

pub fn note_self_write(text: &str) {
    if let Ok(mut w) = SELF_WRITE.lock() {
        *w = Some(text.to_string());
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CaptureSettings {
    pub paused: bool,
    /// Case-insensitive app names; copying while one is frontmost is ignored.
    pub ignored_apps: Vec<String>,
    pub min_chars: usize,
    pub max_bytes: usize,
    pub max_items: usize,
    /// Capture copied pictures too (screenshots, images from the web).
    #[serde(default = "yes")]
    pub capture_images: bool,
    /// A quiet sound when something is captured.
    #[serde(default)]
    pub sound: bool,
    /// Whether the first-run card has asked about capture. Settings saved before the card existed
    /// count as asked, so an existing setup is left as it was.
    #[serde(default = "yes")]
    pub asked: bool,
}

impl Default for CaptureSettings {
    fn default() -> Self {
        Self {
            paused: false,
            ignored_apps: [
                "1Password", "Bitwarden", "KeePassXC", "KeePass", "LastPass", "Dashlane",
                "Keychain Access", "Passwords", "Enpass", "RoboForm",
            ]
            .map(String::from)
            .to_vec(),
            min_chars: 2,
            max_bytes: 100_000,
            max_items: 500,
            capture_images: true,
            sound: false,
            asked: true,
        }
    }
}

impl CaptureSettings {
    /// A new install: nothing is captured, pictures included, until the first-run card is answered.
    pub fn first_run() -> Self {
        Self { paused: true, capture_images: false, asked: false, ..Self::default() }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Skip {
    Paused,
    TooShort,
    TooLarge,
    IgnoredApp,
    LikelySecret,
    OwnWrite,
    ImagesOff,
    MarkedPrivate,
}

/// Clipboard formats a password manager adds to say "do not keep this": the macOS
/// convention from nspasteboard.org and the KDE hint KeePassXC sets on Linux.
const PRIVATE_MARKERS: [&str; 3] = ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType", "x-kde-passwordManagerHint"];

/// Whether the clipboard's formats include a marker asking clipboard tools not to keep it.
pub fn marked_private(formats: &[String]) -> bool {
    formats.iter().any(|f| PRIVATE_MARKERS.contains(&f.trim()))
}

/// Whether `text`, copied while `app` was frontmost with clipboard `formats`, belongs in the Inbox.
pub fn should_capture(
    text: &str,
    app: Option<&str>,
    formats: &[String],
    settings: &CaptureSettings,
    own_write: Option<&str>,
) -> Result<(), Skip> {
    if settings.paused {
        return Err(Skip::Paused);
    }
    if marked_private(formats) {
        return Err(Skip::MarkedPrivate);
    }
    if own_write == Some(text) {
        return Err(Skip::OwnWrite);
    }
    if let Some(app) = app {
        if settings.ignored_apps.iter().any(|i| i.eq_ignore_ascii_case(app.trim())) {
            return Err(Skip::IgnoredApp);
        }
    }
    if text.trim().chars().count() < settings.min_chars {
        return Err(Skip::TooShort);
    }
    if text.len() > settings.max_bytes {
        return Err(Skip::TooLarge);
    }
    if is_sensitive_clipboard(text) {
        return Err(Skip::LikelySecret);
    }
    Ok(())
}

/// Whether a picture of `pixels` pixels, copied while `app` was frontmost, belongs in the Inbox.
pub fn should_capture_image(
    pixels: usize,
    app: Option<&str>,
    formats: &[String],
    settings: &CaptureSettings,
    own_write: bool,
) -> Result<(), Skip> {
    if settings.paused {
        return Err(Skip::Paused);
    }
    if marked_private(formats) {
        return Err(Skip::MarkedPrivate);
    }
    if !settings.capture_images {
        return Err(Skip::ImagesOff);
    }
    if own_write {
        return Err(Skip::OwnWrite);
    }
    if let Some(app) = app {
        if settings.ignored_apps.iter().any(|i| i.eq_ignore_ascii_case(app.trim())) {
            return Err(Skip::IgnoredApp);
        }
    }
    if pixels == 0 || pixels > MAX_IMAGE_PIXELS {
        return Err(Skip::TooLarge);
    }
    Ok(())
}

/// Unique, readable Inbox text for a picture, e.g. "Image 1440×900 · 3f2a9c1e7b10".
pub fn image_label(width: usize, height: usize, hash: u64) -> String {
    format!("Image {width}×{height} · {:012x}", hash >> 16)
}

pub fn encode_png(width: usize, height: usize, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, width as u32, height as u32);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header().and_then(|mut w| w.write_image_data(rgba)).map_err(|e| e.to_string())?;
    Ok(out)
}

pub fn decode_png(bytes: &[u8]) -> Result<arboard::ImageData<'static>, String> {
    let mut dec = png::Decoder::new(bytes);
    dec.set_transformations(png::Transformations::EXPAND);
    let mut reader = dec.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf,
        png::ColorType::Rgb => buf.chunks(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect(),
        other => return Err(format!("unsupported PNG colour type {other:?}")),
    };
    Ok(arboard::ImageData { width: info.width as usize, height: info.height as usize, bytes: rgba.into() })
}

pub fn image_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::data::data_dir(app)?.join(IMAGE_DIR))
}

pub fn load_image(app: &AppHandle, file: &str) -> Result<arboard::ImageData<'static>, String> {
    let path = image_dir(app)?.join(file);
    decode_png(&std::fs::read(&path).map_err(|e| format!("picture missing ({}): {e}", path.display()))?)
}

/// Deletes picture files no Inbox item refers to any more.
pub fn remove_unused_images(db: &Database, dir: &std::path::Path) -> Result<usize, String> {
    let used = db.inbox_image_files().map_err(|e| e.to_string())?;
    let mut removed = 0;
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with(".png") && !used.contains(&name) && std::fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

fn read_image() -> Option<arboard::ImageData<'static>> {
    let _guard = promptpro_lib::resolver::CLIPBOARD_MUTEX.lock().ok();
    arboard::Clipboard::new().ok()?.get_image().ok()
}

/// macOS bumps a counter on every copy; reading it is cheap, decoding a picture is not.
#[cfg(target_os = "macos")]
#[allow(unexpected_cfgs)] // objc 0.2 macros test a `cargo-clippy` cfg that newer rustc flags
fn clipboard_generation() -> Option<i64> {
    use objc::{class, msg_send, sel, sel_impl};
    unsafe {
        let pasteboard: *mut objc::runtime::Object = msg_send![class!(NSPasteboard), generalPasteboard];
        Some(msg_send![pasteboard, changeCount])
    }
}

#[cfg(not(target_os = "macos"))]
fn clipboard_generation() -> Option<i64> {
    None
}

/// The formats (pasteboard types) currently on the clipboard.
#[cfg(target_os = "macos")]
#[allow(unexpected_cfgs)]
fn clipboard_formats() -> Vec<String> {
    use objc::{class, msg_send, sel, sel_impl};
    let mut out = Vec::new();
    unsafe {
        let pasteboard: *mut objc::runtime::Object = msg_send![class!(NSPasteboard), generalPasteboard];
        let types: *mut objc::runtime::Object = msg_send![pasteboard, types];
        if types.is_null() {
            return out;
        }
        let count: usize = msg_send![types, count];
        for i in 0..count {
            let t: *mut objc::runtime::Object = msg_send![types, objectAtIndex: i];
            let utf8: *const std::os::raw::c_char = msg_send![t, UTF8String];
            if !utf8.is_null() {
                out.push(std::ffi::CStr::from_ptr(utf8).to_string_lossy().into_owned());
            }
        }
    }
    out
}

/// The formats (targets or MIME types) currently on the clipboard, from wl-paste on Wayland or
/// xclip on X11. Empty when neither tool is installed.
#[cfg(target_os = "linux")]
fn clipboard_formats() -> Vec<String> {
    let run = |cmd: &str, args: &[&str]| {
        std::process::Command::new(cmd)
            .args(args)
            .stderr(std::process::Stdio::null())
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).lines().map(str::to_string).collect::<Vec<_>>())
    };
    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    let listed = if wayland { run("wl-paste", &["--list-types"]) } else { None };
    listed.or_else(|| run("xclip", &["-selection", "clipboard", "-t", "TARGETS", "-o"])).unwrap_or_default()
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn clipboard_formats() -> Vec<String> {
    Vec::new()
}

fn store_image(app: &AppHandle, db: &Database, image: &arboard::ImageData, hash: u64, source: Option<&str>) -> Result<(), String> {
    let dir = image_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = format!("{hash:016x}.png");
    let path = dir.join(&file);
    if !path.exists() {
        std::fs::write(&path, encode_png(image.width, image.height, &image.bytes)?).map_err(|e| e.to_string())?;
    }
    db.capture_inbox_image(&image_label(image.width, image.height, hash), &file, source).map_err(|e| e.to_string())
}

pub fn load_settings(db: &Database) -> CaptureSettings {
    db.get_setting(SETTINGS_KEY)
        .ok()
        .flatten()
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or_else(CaptureSettings::first_run)
}

pub fn read_clipboard() -> Option<String> {
    let _guard = promptpro_lib::resolver::CLIPBOARD_MUTEX.lock().ok();
    arboard::Clipboard::new().ok()?.get_text().ok()
}

/// Starts the watcher. Whatever is on the clipboard at launch is not captured.
pub fn start(app: AppHandle) {
    thread::spawn(move || {
        let mut last = read_clipboard();
        let mut last_generation = clipboard_generation();
        let mut last_image: Option<u64> = None;
        let mut tick: u32 = 0;
        if last.is_none() && last_generation.is_none() {
            last_image = read_image().map(|i| crate::files::fnv_bytes(&i.bytes));
        }
        loop {
            thread::sleep(POLL);
            tick = tick.wrapping_add(1);
            let generation = clipboard_generation();
            let changed = generation != last_generation;
            last_generation = generation;
            let Some(text) = read_clipboard() else {
                let due = if generation.is_some() { changed } else { tick % IMAGE_POLL_EVERY == 0 };
                if due {
                    capture_image(&app, &mut last_image);
                }
                continue;
            };
            if last.as_deref() == Some(text.as_str()) {
                continue;
            }
            last = Some(text.clone());
            let Ok(db) = Database::new(&app) else { continue };
            let settings = load_settings(&db);
            let source = crate::app_contexts::frontmost_app();
            let own = SELF_WRITE.lock().ok().and_then(|w| w.clone());
            if should_capture(&text, source.as_deref(), &clipboard_formats(), &settings, own.as_deref()).is_err() {
                continue;
            }
            let stored = db
                .capture_inbox(&text, source.as_deref())
                .and_then(|_| db.trim_inbox(settings.max_items as i64, MAX_TRASH));
            announce(&app, &settings, stored.map_err(|e| e.to_string()));
        }
    });
}

fn announce(app: &AppHandle, settings: &CaptureSettings, stored: Result<(), String>) {
    match stored {
        Ok(()) => {
            let _ = app.emit_all("inbox://changed", ());
            let _ = app.emit_all("inbox://captured", settings.sound);
            crate::tray::refresh(app);
        }
        Err(e) => eprintln!("[capture] could not store clip: {e}"),
    }
}

fn capture_image(app: &AppHandle, last_image: &mut Option<u64>) {
    let Some(image) = read_image() else { return };
    let hash = crate::files::fnv_bytes(&image.bytes);
    if *last_image == Some(hash) {
        return;
    }
    *last_image = Some(hash);
    let Ok(db) = Database::new(app) else { return };
    let settings = load_settings(&db);
    let source = crate::app_contexts::frontmost_app();
    if should_capture_image(image.width * image.height, source.as_deref(), &clipboard_formats(), &settings, recent_self_image()).is_err() {
        return;
    }
    let stored = store_image(app, &db, &image, hash, source.as_deref()).and_then(|_| {
        db.trim_inbox(settings.max_items as i64, MAX_TRASH).map_err(|e| e.to_string())?;
        remove_unused_images(&db, &image_dir(app)?).map(|_| ())
    });
    announce(app, &settings, stored);
}

fn open(app: &AppHandle) -> Result<Database, String> {
    Database::new(app).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_inbox(app_handle: AppHandle, trash: bool) -> Result<Vec<InboxItem>, String> {
    open(&app_handle)?.list_inbox(trash, 1000).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_inbox_item(app_handle: AppHandle, id: String) -> Result<(), String> {
    open(&app_handle)?.set_inbox_deleted(&id, true).map_err(|e| e.to_string())?;
    crate::tray::refresh(&app_handle);
    Ok(())
}

#[tauri::command]
pub async fn restore_inbox_item(app_handle: AppHandle, id: String) -> Result<(), String> {
    open(&app_handle)?.set_inbox_deleted(&id, false).map_err(|e| e.to_string())?;
    crate::tray::refresh(&app_handle);
    Ok(())
}

#[tauri::command]
pub async fn empty_inbox_trash(app_handle: AppHandle) -> Result<usize, String> {
    let db = open(&app_handle)?;
    let n = db.empty_inbox_trash().map_err(|e| e.to_string())?;
    remove_unused_images(&db, &image_dir(&app_handle)?)?;
    Ok(n)
}

/// A picture clip as a data URL, for showing it in the Inbox and the Command Deck.
#[tauri::command]
pub async fn get_inbox_image(app_handle: AppHandle, id: String) -> Result<String, String> {
    use base64::Engine as _;
    let item = open(&app_handle)?.get_inbox_item(&id).map_err(|e| e.to_string())?.ok_or_else(|| format!("inbox item {id} not found"))?;
    let file = item.image.ok_or("this clip is text, not a picture")?;
    let bytes = std::fs::read(image_dir(&app_handle)?.join(file)).map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// Saves an Inbox item as a new prompt. The Inbox item stays where it is.
#[tauri::command]
pub async fn promote_inbox_item(app_handle: AppHandle, id: String, category: String) -> Result<Prompt, String> {
    let db = open(&app_handle)?;
    let item = db.get_inbox_item(&id).map_err(|e| e.to_string())?.ok_or_else(|| format!("inbox item {id} not found"))?;
    if item.image.is_some() {
        return Err("Pictures can't be saved as prompts yet; paste them from the Inbox or the Command Deck.".into());
    }
    let now = chrono::Utc::now();
    let prompt = Prompt {
        id: uuid::Uuid::new_v4().to_string(),
        user_id: "local".into(),
        text: item.text,
        category: Some(category.trim()).filter(|c| !c.is_empty()).unwrap_or("Inbox").to_string(),
        context_id: "default".into(),
        created_at: now,
        updated_at: now,
        is_favorite: false,
        last_used: None,
    };
    db.create_prompt(&prompt).map_err(|e| e.to_string())?;
    Ok(prompt)
}

/// The theme the app shares with the browser extension; none until one is chosen.
#[tauri::command]
pub async fn get_theme(app_handle: AppHandle) -> Result<Option<String>, String> {
    open(&app_handle)?.get_theme().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_theme(app_handle: AppHandle, theme: String) -> Result<(), String> {
    open(&app_handle)?.set_theme(&theme).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_capture_settings(app_handle: AppHandle) -> Result<CaptureSettings, String> {
    Ok(load_settings(&open(&app_handle)?))
}

#[tauri::command]
pub async fn set_capture_settings(app_handle: AppHandle, settings: CaptureSettings) -> Result<(), String> {
    let json = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
    open(&app_handle)?.set_setting(SETTINGS_KEY, &json).map_err(|e| e.to_string())?;
    crate::tray::refresh(&app_handle);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s() -> CaptureSettings {
        CaptureSettings::default()
    }

    #[test]
    fn ordinary_text_is_captured() {
        assert_eq!(should_capture("Summarise this thread", Some("Safari"), &[], &s(), None), Ok(()));
        assert_eq!(should_capture("hi", None, &[], &s(), None), Ok(()), "unknown app is not a reason to skip");
    }

    #[test]
    fn password_managers_are_ignored_case_insensitively() {
        assert_eq!(should_capture("hunter2!", Some("1password"), &[], &s(), None), Err(Skip::IgnoredApp));
        assert_eq!(should_capture("hunter2!", Some("Bitwarden "), &[], &s(), None), Err(Skip::IgnoredApp));
    }

    #[test]
    fn likely_secrets_are_never_captured() {
        let key = "sk-ant-api03-0123456789abcdefghijklmnop";
        assert_eq!(should_capture(key, Some("Terminal"), &[], &s(), None), Err(Skip::LikelySecret));
        assert_eq!(should_capture("-----BEGIN OPENSSH PRIVATE KEY-----", None, &[], &s(), None), Err(Skip::LikelySecret));
    }

    #[test]
    fn pause_size_limits_and_own_writes() {
        let paused = CaptureSettings { paused: true, ..s() };
        assert_eq!(should_capture("anything", None, &[], &paused, None), Err(Skip::Paused));
        assert_eq!(should_capture(" a ", None, &[], &s(), None), Err(Skip::TooShort));
        let small = CaptureSettings { max_bytes: 5, ..s() };
        assert_eq!(should_capture("123456", None, &[], &small, None), Err(Skip::TooLarge));
        assert_eq!(should_capture("from the deck", None, &[], &s(), Some("from the deck")), Err(Skip::OwnWrite));
    }

    #[test]
    fn picture_rules_follow_the_text_rules_plus_their_own_switch() {
        assert_eq!(should_capture_image(1000, Some("Preview"), &[], &s(), false), Ok(()));
        assert_eq!(should_capture_image(1000, Some("1Password"), &[], &s(), false), Err(Skip::IgnoredApp));
        assert_eq!(should_capture_image(1000, None, &[], &CaptureSettings { capture_images: false, ..s() }, false), Err(Skip::ImagesOff));
        assert_eq!(should_capture_image(1000, None, &[], &CaptureSettings { paused: true, ..s() }, false), Err(Skip::Paused));
        assert_eq!(should_capture_image(1000, None, &[], &s(), true), Err(Skip::OwnWrite), "a picture PromptPro just pasted");
        assert_eq!(should_capture_image(MAX_IMAGE_PIXELS + 1, None, &[], &s(), false), Err(Skip::TooLarge));
        assert_eq!(should_capture_image(0, None, &[], &s(), false), Err(Skip::TooLarge));
    }

    #[test]
    fn pictures_survive_a_png_round_trip_and_get_readable_labels() {
        let rgba: Vec<u8> = (0..2 * 3 * 4).map(|i| (i * 11) as u8).collect();
        let back = decode_png(&encode_png(2, 3, &rgba).unwrap()).unwrap();
        assert_eq!((back.width, back.height), (2, 3));
        assert_eq!(back.bytes.as_ref(), rgba.as_slice());
        assert_eq!(image_label(1440, 900, 0x0123_4567_89ab_cdef), "Image 1440×900 · 0123456789ab");
    }

    #[test]
    fn older_settings_without_the_new_switches_keep_their_choices() {
        let old = r#"{"paused":true,"ignoredApps":["Signal"],"minChars":2,"maxBytes":100000,"maxItems":500}"#;
        let parsed: CaptureSettings = serde_json::from_str(old).unwrap();
        assert!(parsed.paused && parsed.capture_images && !parsed.sound);
        assert_eq!(parsed.ignored_apps, ["Signal"]);
    }

    #[test]
    fn unused_picture_files_are_removed_and_used_ones_kept() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::from_path(tmp.path().join("t.db")).unwrap();
        let dir = tmp.path().join(IMAGE_DIR);
        std::fs::create_dir_all(&dir).unwrap();
        for f in ["keep.png", "orphan.png", "notes.txt"] {
            std::fs::write(dir.join(f), b"x").unwrap();
        }
        db.capture_inbox_image("Image 1×1 · a", "keep.png", Some("Preview")).unwrap();
        assert_eq!(remove_unused_images(&db, &dir).unwrap(), 1);
        assert!(dir.join("keep.png").exists() && !dir.join("orphan.png").exists() && dir.join("notes.txt").exists());

        let item = &db.list_inbox(false, 10).unwrap()[0];
        assert_eq!(item.image.as_deref(), Some("keep.png"));
        db.capture_inbox_image("Image 1×1 · a", "keep.png", None).unwrap();
        assert_eq!(db.list_inbox(false, 10).unwrap().len(), 1, "the same picture copied again is not duplicated");
    }

    #[test]
    fn an_existing_inbox_without_the_picture_column_is_upgraded() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("old.db");
        let conn = rusqlite::Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE inbox (id TEXT PRIMARY KEY, text TEXT NOT NULL UNIQUE, source_app TEXT,
               created_at TEXT NOT NULL, last_seen TEXT NOT NULL, deleted_at TEXT);
             INSERT INTO inbox VALUES ('1','old clip',NULL,'2026-01-01','2026-01-01',NULL);",
        )
        .unwrap();
        drop(conn);
        let db = Database::from_path(path).unwrap();
        let items = db.list_inbox(false, 10).unwrap();
        assert_eq!((items[0].text.as_str(), items[0].image.as_deref()), ("old clip", None));
    }

    #[test]
    fn settings_reject_unknown_fields_and_start_as_first_run_when_missing() {
        assert!(serde_json::from_str::<CaptureSettings>(r#"{"paused":true}"#).is_err());
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        assert_eq!(load_settings(&db), CaptureSettings::first_run(), "a new install has not been asked yet");
    }

    fn formats(list: &[&str]) -> Vec<String> {
        list.iter().map(|f| f.to_string()).collect()
    }

    #[test]
    fn clips_a_password_manager_marks_private_are_never_captured() {
        for marker in ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType", "x-kde-passwordManagerHint"] {
            let f = formats(&["public.utf8-plain-text", marker]);
            assert_eq!(should_capture("plain words", Some("Unknown app"), &f, &s(), None), Err(Skip::MarkedPrivate), "{marker}");
            assert_eq!(should_capture_image(1000, None, &f, &s(), false), Err(Skip::MarkedPrivate), "{marker}");
        }
    }

    #[test]
    fn ordinary_formats_do_not_block_capture() {
        let f = formats(&["UTF8_STRING", "TARGETS", "text/plain;charset=utf-8", "public.utf8-plain-text", "org.nspasteboard.source"]);
        assert_eq!(should_capture("plain words", None, &f, &s(), None), Ok(()));
        assert_eq!(should_capture_image(1000, None, &f, &s(), false), Ok(()));
    }

    #[test]
    fn a_new_install_captures_nothing_until_asked() {
        let f = CaptureSettings::first_run();
        assert!(!f.asked);
        assert_eq!(should_capture("Notes from the design review", Some("Notes"), &[], &f, None), Err(Skip::Paused));
        assert_eq!(should_capture_image(1000, Some("Preview"), &[], &f, false), Err(Skip::Paused));
        assert!(!f.capture_images, "pictures start off");
    }

    #[test]
    fn settings_saved_before_the_card_count_as_asked() {
        let old = r#"{"paused":false,"ignoredApps":[],"minChars":2,"maxBytes":100000,"maxItems":500,"captureImages":true,"sound":false}"#;
        let s: CaptureSettings = serde_json::from_str(old).unwrap();
        assert!(s.asked && !s.paused, "an existing setup keeps capturing without the card");
    }
}
