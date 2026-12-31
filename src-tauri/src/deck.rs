//! Command Deck: a global hotkey summons a small window near the cursor; the chosen prompt is
//! resolved and delivered into whichever app had focus (paste, type out, or clipboard only).

use enigo::{Direction, Enigo, Key, Keyboard, Mouse, Settings};
use promptpro_lib::db::Database;
use promptpro_lib::permissions;
use promptpro_lib::resolver::{extract_variable_specs, preview_with_clips, resolve_with_clips, TemplateResolution, VariableSpec, CLIPBOARD_MUTEX};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, GlobalShortcutManager, Manager, PhysicalPosition, WindowBuilder, WindowUrl};

pub const DECK_LABEL: &str = "deck";
pub const DECK_SHORTCUT: &str = "CmdOrCtrl+Shift+Space";
/// Time between one key event and the next, as enigo leaves on macOS.
#[cfg(target_os = "macos")]
const KEY_GAP: Duration = Duration::from_millis(20);
const DECK_SIZE: (f64, f64) = (560.0, 400.0);
/// Time for the OS to hand focus back to the previous app before keystrokes are sent.
const FOCUS_RETURN: Duration = Duration::from_millis(180);
/// Time for the user to let go of a per-prompt hotkey's modifiers before keystrokes are sent.
const HOTKEY_SETTLE: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum InjectMethod {
    Paste,
    Type,
    Clipboard,
}

impl InjectMethod {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Paste => "paste",
            Self::Type => "type",
            Self::Clipboard => "clipboard",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        [Self::Paste, Self::Type, Self::Clipboard].into_iter().find(|m| m.as_str() == s)
    }
}

const ACCESSIBILITY_HINT: &str = "PromptPro needs keyboard control to insert text. Allow it in \
System Settings › Privacy & Security › Accessibility, then try again. The prompt is on the clipboard.";

pub fn register_shortcut(app: &AppHandle) -> Result<(), String> {
    let handle = app.clone();
    app.global_shortcut_manager()
        .register(DECK_SHORTCUT, move || {
            if let Err(e) = show_deck(&handle) {
                eprintln!("[deck] could not open: {e}");
            }
        })
        .map_err(|e| format!("could not register {DECK_SHORTCUT}: {e}"))
}

/// Top-left corner for a `size` window opened at `cursor`, kept inside `screen` (x, y, w, h).
/// Opens below-right of the cursor and flips to the other side when it would not fit.
pub fn place_near(cursor: (f64, f64), size: (f64, f64), screen: (f64, f64, f64, f64)) -> (f64, f64) {
    const GAP: f64 = 12.0;
    let (sx, sy, sw, sh) = screen;
    let mut x = cursor.0 + GAP;
    let mut y = cursor.1 + GAP;
    if x + size.0 > sx + sw {
        x = cursor.0 - GAP - size.0;
    }
    if y + size.1 > sy + sh {
        y = cursor.1 - GAP - size.1;
    }
    (x.clamp(sx, (sx + sw - size.0).max(sx)), y.clamp(sy, (sy + sh - size.1).max(sy)))
}

/// Cursor position in physical pixels, if the platform reports it.
fn cursor_physical(scale: f64) -> Option<(f64, f64)> {
    let enigo = Enigo::new(&Settings::default()).ok()?;
    let (x, y) = enigo.location().ok()?;
    // macOS reports points; X11 reports pixels.
    let factor = if cfg!(target_os = "macos") { scale } else { 1.0 };
    Some((x as f64 * factor, y as f64 * factor))
}

/// Where the person last dragged the Deck (physical pixels), and where PromptPro last placed it.
/// A move to anywhere but the placed position is the person's.
static DRAGGED_TO: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
static PLACED_AT: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);

/// The dragged-to position, if the Deck's top-left corner is still on one of `screens` (x, y, w, h).
pub fn dragged_place(dragged: Option<(i32, i32)>, screens: &[(f64, f64, f64, f64)]) -> Option<(f64, f64)> {
    let (x, y) = dragged?;
    let (x, y) = (x as f64, y as f64);
    screens.iter().any(|&(sx, sy, sw, sh)| x >= sx && x < sx + sw && y >= sy && y < sy + sh).then_some((x, y))
}

/// A move counts as the person's when it lands more than a few pixels from where PromptPro placed
/// the Deck; the OS may report a placed position a pixel off after scaling.
pub fn moved_by_person(at: (i32, i32), placed: Option<(i32, i32)>) -> bool {
    placed.is_none_or(|(px, py)| (at.0 - px).abs() > 4 || (at.1 - py).abs() > 4)
}

fn on_deck_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    match event {
        tauri::WindowEvent::Moved(p) => {
            if moved_by_person((p.x, p.y), PLACED_AT.lock().ok().and_then(|g| *g)) {
                if let Ok(mut d) = DRAGGED_TO.lock() {
                    *d = Some((p.x, p.y));
                }
            }
        }
        // Clicking into another app or window puts the Deck away, as Escape does. Only the Deck
        // hides: the person may have clicked into PromptPro's own main window. Windows also reports this when the
        // Deck's own page takes the keyboard, so there `focus::hide_when_left` watches instead.
        tauri::WindowEvent::Focused(false) if !cfg!(windows) => {
            if window.is_visible().unwrap_or(false) {
                let _ = window.hide();
            }
        }
        _ => {}
    }
}

/// What the Deck opens onto when a hotkey or the tray uses a prompt with blanks: that prompt's form,
/// to insert with the method the hotkey or the app's rule picked.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FillRequest {
    pub prompt_id: String,
    pub method: InjectMethod,
}

pub fn show_deck(app: &AppHandle) -> tauri::Result<()> {
    show_deck_onto(app, None)
}

/// The form the Deck was last opened onto, if any. Kept here, not only sent with `deck://opened`: the
/// first time the Deck opens, its page loads after that event, and reads this instead.
static DECK_FILL: std::sync::Mutex<Option<FillRequest>> = std::sync::Mutex::new(None);

#[tauri::command]
pub async fn deck_fill() -> Option<FillRequest> {
    DECK_FILL.lock().ok().and_then(|f| f.clone())
}

fn show_deck_onto(app: &AppHandle, fill: Option<FillRequest>) -> tauri::Result<()> {
    if let Ok(mut f) = DECK_FILL.lock() {
        *f = fill;
    }
    crate::app_contexts::remember_deck_target();
    let window = match app.get_window(DECK_LABEL) {
        Some(w) => w,
        None => WindowBuilder::new(app, DECK_LABEL, WindowUrl::App("index.html?deck".into()))
            .title("PromptPro Command Deck")
            .inner_size(DECK_SIZE.0, DECK_SIZE.1)
            .resizable(false)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()
            .inspect(|w| {
                let handle = w.clone();
                w.on_window_event(move |e| on_deck_event(&handle, e));
            })?,
    };

    let scale = window.scale_factor()?;
    let size = (DECK_SIZE.0 * scale, DECK_SIZE.1 * scale);
    let screens: Vec<(f64, f64, f64, f64)> = window
        .available_monitors()
        .map(|ms| ms.iter().map(|m| (m.position().x as f64, m.position().y as f64, m.size().width as f64, m.size().height as f64)).collect())
        .unwrap_or_default();
    let dragged = dragged_place(DRAGGED_TO.lock().ok().and_then(|g| *g), &screens);
    let placed = dragged.or_else(|| cursor_physical(scale).and_then(|cursor| {
        let monitors = window.available_monitors().ok()?;
        let screen = monitors.iter().find_map(|m| {
            let (p, s) = (m.position(), m.size());
            let rect = (p.x as f64, p.y as f64, s.width as f64, s.height as f64);
            let inside = cursor.0 >= rect.0 && cursor.0 < rect.0 + rect.2 && cursor.1 >= rect.1 && cursor.1 < rect.1 + rect.3;
            inside.then_some(rect)
        })?;
        Some(place_near(cursor, size, screen))
    }));
    match placed {
        Some((x, y)) => {
            if let Ok(mut p) = PLACED_AT.lock() {
                *p = Some((x.round() as i32, y.round() as i32));
            }
            window.set_position(PhysicalPosition::new(x, y))?
        }
        None => {
            window.center()?;
            if let (Ok(pos), Ok(mut p)) = (window.outer_position(), PLACED_AT.lock()) {
                *p = Some((pos.x, pos.y));
            }
        }
    }
    window.show()?;
    crate::focus::take(&window)?;
    #[cfg(windows)]
    crate::focus::hide_when_left(&window)?;
    window.emit("deck://opened", ())?;
    Ok(())
}

fn hide_deck_window(app: &AppHandle) {
    if let Some(w) = app.get_window(DECK_LABEL) {
        let _ = w.hide();
    }
    // On macOS focus returns to the previous app only once PromptPro itself is hidden.
    #[cfg(target_os = "macos")]
    let _ = app.hide();
}

fn prompt_text(db: &Database, prompt_id: &str) -> Result<String, String> {
    db.get_prompts()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|p| p.id == prompt_id)
        .map(|p| p.text)
        .ok_or_else(|| format!("prompt {prompt_id} not found"))
}

fn sentence(why: &str) -> String {
    let mut chars = why.chars();
    chars.next().map_or_else(String::new, |c| c.to_uppercase().chain(chars).chain(['.']).collect())
}

fn resolve(db: &Database, prompt_id: &str, answers: &HashMap<String, String>) -> Result<TemplateResolution, String> {
    let text = prompt_text(db, prompt_id)?;
    let clips = queued_clips();
    // Counted before anything runs, so a prompt that is refused writes no file.
    let plan = preview_with_clips(&text, answers, None, None, &clips, Some(db));
    if plan.popped.len() < plan.clips_needed {
        return Err(too_few_clips(plan.clips_needed, plan.popped.len()));
    }
    if let Some(n) = plan.missing_clip {
        return Err(no_such_clip(n, clips.len()));
    }
    if let Some(why) = plan.problems.first() {
        return Err(sentence(why));
    }
    Ok(resolve_with_clips(&text, answers, &clips, Some(db)))
}

/// The clip queue as the main window last sent it, the clip pasted next first. The window keeps the queue;
/// the Deck, a hotkey and the tray insert from here.
static CLIPS: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

fn queued_clips() -> Vec<String> {
    CLIPS.lock().unwrap_or_else(|p| p.into_inner()).clone()
}

/// Not async: such commands run one after the other, so an older queue never replaces a newer one.
#[tauri::command]
pub fn set_clip_queue(clips: Vec<String>) {
    *CLIPS.lock().unwrap_or_else(|p| p.into_inner()) = clips;
}

/// The queue as last sent, for a main window that was closed and opened again.
#[tauri::command]
pub fn get_clip_queue() -> Vec<String> {
    queued_clips()
}

/// Clips from the clip queue hotkey that the main window has not taken yet. They wait here because the
/// window may still be loading; the window checks each for secrets and adds it, as Add clipboard does.
static TO_ADD: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// Not async, like `set_clip_queue`: clips are handed over in the order the key was pressed.
#[tauri::command]
pub fn take_clips_to_add() -> Vec<String> {
    std::mem::take(&mut *TO_ADD.lock().unwrap_or_else(|p| p.into_inner()))
}

/// A system notification, for a hotkey pressed in another app.
#[tauri::command]
pub fn show_notice(app_handle: AppHandle, body: String) {
    let shown = tauri::api::notification::Notification::new(&app_handle.config().tauri.bundle.identifier).title("PromptPro").body(body).show();
    if let Err(e) = shown {
        eprintln!("[notice] {e}");
    }
}

fn fire_clip_queue_hotkey(app: AppHandle) {
    // Read here, on the main thread, so that a clip is what the clipboard held at the press.
    let clip = crate::capture::read_clipboard().filter(|t| !t.trim().is_empty());
    let Some(clip) = clip else {
        let _ = app.emit_all("hotkey://failed", "there is no text on the clipboard");
        show_notice(app, "Not added to the clip queue: there is no text on the clipboard.".into());
        return;
    };
    TO_ADD.lock().unwrap_or_else(|p| p.into_inner()).push(clip);
    thread::spawn(move || match crate::tray::main_window(&app) {
        Ok(_) => {
            let _ = app.emit_all("clips://add", ());
        }
        Err(e) => eprintln!("[hotkey] could not open the main window: {e}"),
    });
}

/// Takes clips that were inserted off the queue, here and in the main window.
fn take_clips(used: &[String]) {
    if used.is_empty() {
        return;
    }
    let mut clips = CLIPS.lock().unwrap_or_else(|p| p.into_inner());
    for clip in used {
        if let Some(i) = clips.iter().position(|c| c == clip) {
            clips.remove(i);
        }
    }
    drop(clips);
    if let Some(app) = APP.get() {
        let _ = app.emit_all("clips://used", used);
    }
}

fn no_such_clip(n: usize, has: usize) -> String {
    let which = if has == 0 { "is empty".to_string() } else { format!("has {has}") };
    format!("This prompt uses clip {n} of the clip queue, which {which}. Add clips on the Clip queue page.")
}

fn too_few_clips(needed: usize, has: usize) -> String {
    let clips = if needed == 1 { "a clip".to_string() } else { format!("{needed} clips") };
    let which = if has == 0 { "is empty".to_string() } else { format!("has {has}") };
    format!("This prompt takes {clips} from the clip queue, which {which}. Add clips on the Clip queue page.")
}

/// The blanks a prompt has for the person to fill in, with their defaults and choices: what the Deck asks for.
#[tauri::command]
pub async fn prompt_variables(app_handle: AppHandle, prompt_id: String) -> Result<Vec<VariableSpec>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    Ok(extract_variable_specs(&prompt_text(&db, &prompt_id)?))
}

/// The blanks in `text` with no answer in `answers` and no default.
pub fn unfilled(text: &str, answers: &HashMap<String, String>) -> Vec<String> {
    extract_variable_specs(text)
        .into_iter()
        .filter(|s| s.default_value.is_none() && answers.get(&s.name).map_or(true, |a| a.trim().is_empty()))
        .map(|s| s.name)
        .collect()
}

/// What the Deck shows for a highlighted prompt: resolved without reading or writing any file.
fn preview(db: &Database, prompt_id: &str) -> Result<TemplateResolution, String> {
    Ok(preview_with_clips(&prompt_text(db, prompt_id)?, &HashMap::new(), None, None, &queued_clips(), Some(db)))
}

pub fn set_clipboard(text: &str) -> Result<(), String> {
    crate::capture::note_self_write(text);
    let _guard = CLIPBOARD_MUTEX.lock().ok();
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_text(text.to_owned()))
        .map_err(|e| format!("clipboard unavailable: {e}"))
}

/// Whether macOS lets PromptPro send keystrokes to other apps. Without Accessibility, macOS drops
/// synthetic keys silently (enigo reports no error), so this is asked before any key is sent.
#[cfg(target_os = "macos")]
fn may_send_keys() -> bool {
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrusted() -> bool;
    }
    unsafe { AXIsProcessTrusted() }
}

#[cfg(not(target_os = "macos"))]
fn may_send_keys() -> bool {
    true
}

fn keyboard() -> Result<Enigo, String> {
    if !may_send_keys() {
        return Err(ACCESSIBILITY_HINT.to_string());
    }
    Enigo::new(&Settings::default()).map_err(|_| ACCESSIBILITY_HINT.to_string())
}

/// A key going down or up that says itself which modifiers are held. Left to macOS, the event takes
/// them from what it has registered so far, which can miss a Command pressed a moment earlier: the
/// app in front then gets the letter v instead of a paste.
#[cfg(target_os = "macos")]
fn key_event(keycode: u16, down: bool, held: core_graphics::event::CGEventFlags) -> Result<core_graphics::event::CGEvent, String> {
    use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
    let event = CGEventSource::new(CGEventSourceStateID::CombinedSessionState)
        .and_then(|source| core_graphics::event::CGEvent::new_keyboard_event(source, keycode, down))
        .map_err(|_| ACCESSIBILITY_HINT.to_string())?;
    event.set_flags(held);
    Ok(event)
}

/// Presses and releases one key, with ⌘ (Ctrl elsewhere) or with no modifier.
#[cfg(target_os = "macos")]
fn tap_key(kb: &mut Enigo, key: Key, with_modifier: bool) -> Result<(), String> {
    use core_graphics::event::{CGEventFlags, CGEventTapLocation};
    let tap = |held| {
        let keycode = u16::try_from(key).map_err(|_| "this keyboard layout has no such key".to_string())?;
        for down in [true, false] {
            thread::sleep(KEY_GAP);
            key_event(keycode, down, held)?.post(CGEventTapLocation::HID);
        }
        Ok(())
    };
    if !with_modifier {
        return tap(CGEventFlags::CGEventFlagNull);
    }
    kb.key(Key::Meta, Direction::Press).map_err(|_| ACCESSIBILITY_HINT.to_string())?;
    let tapped = tap(CGEventFlags::CGEventFlagCommand);
    kb.key(Key::Meta, Direction::Release).map_err(|_| ACCESSIBILITY_HINT.to_string())?;
    tapped
}

#[cfg(not(target_os = "macos"))]
fn tap_key(kb: &mut Enigo, key: Key, with_modifier: bool) -> Result<(), String> {
    if with_modifier {
        kb.key(Key::Control, Direction::Press).map_err(|_| ACCESSIBILITY_HINT.to_string())?;
    }
    let tapped = kb.key(key, Direction::Click);
    if with_modifier {
        kb.key(Key::Control, Direction::Release).map_err(|_| ACCESSIBILITY_HINT.to_string())?;
    }
    tapped.map_err(|_| ACCESSIBILITY_HINT.to_string())
}

/// The running app, so key presses can be sent from its main thread.
static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

/// Called once at startup.
pub fn remember_app(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

#[cfg(target_os = "macos")]
fn on_main_thread_now() -> bool {
    extern "C" {
        fn pthread_main_np() -> i32;
    }
    unsafe { pthread_main_np() != 0 }
}

/// Runs `job` on the main thread and waits for its result. On macOS, finding the key that types a
/// character reads the keyboard layout, which the system allows only on the main thread: called from
/// any other thread it stops the app.
fn on_main(job: impl FnOnce() -> Result<(), String> + Send + 'static) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    if let Some(app) = APP.get() {
        if !on_main_thread_now() {
            let (tx, rx) = std::sync::mpsc::channel();
            app.run_on_main_thread(move || {
                let _ = tx.send(job());
            })
            .map_err(|e| e.to_string())?;
            return rx.recv().map_err(|_| "the key presses were not sent".to_string())?;
        }
    }
    job()
}

fn deliver(res: &TemplateResolution, method: InjectMethod) -> Result<(), String> {
    // Always leave the text on the clipboard so a failed keystroke never loses the prompt.
    set_clipboard(&res.text)?;
    if method == InjectMethod::Clipboard {
        return Ok(());
    }
    let (text, delay, submit) = (res.text.clone(), res.mimic_delay_ms, res.auto_submit);
    on_main(move || {
        match method {
            InjectMethod::Paste => send_paste_keys()?,
            InjectMethod::Type => {
                let mut kb = keyboard()?;
                match delay {
                    Some(ms) if ms > 0 => {
                        for ch in text.chars() {
                            kb.text(&ch.to_string()).map_err(|_| ACCESSIBILITY_HINT.to_string())?;
                            thread::sleep(Duration::from_millis(ms));
                        }
                    }
                    _ => kb.text(&text).map_err(|_| ACCESSIBILITY_HINT.to_string())?,
                }
            }
            InjectMethod::Clipboard => {}
        }
        if submit {
            tap_key(&mut keyboard()?, Key::Return, false)?;
        }
        Ok(())
    })
}

/// The method a resolved prompt asks for overrides the one picked in the deck.
pub fn effective_method(res: &TemplateResolution, picked: InjectMethod) -> InjectMethod {
    if res.clipboard_only {
        InjectMethod::Clipboard
    } else if res.mimic {
        InjectMethod::Type
    } else {
        picked
    }
}

#[tauri::command]
pub async fn preview_prompt(app_handle: AppHandle, prompt_id: String) -> Result<String, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    preview(&db, &prompt_id).map(|r| r.text)
}

/// What the Deck asks before a prompt's first use: its directives and a preview that touches no file.
/// `None` when the prompt has no directives or this exact text was allowed before.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionRequest {
    directives: permissions::Directives,
    /// Each file write with its resolved path, and whether it needs its own confirmation.
    writes: Vec<permissions::WriteTarget>,
    preview: String,
}

#[tauri::command]
pub async fn prompt_permission(app_handle: AppHandle, prompt_id: String) -> Result<Option<PermissionRequest>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let text = prompt_text(&db, &prompt_id)?;
    if permissions::is_allowed(&db, &text) {
        return Ok(None);
    }
    let directives = permissions::directives(&text, Some(&db));
    let writes = permissions::write_targets(&directives);
    Ok(Some(PermissionRequest { directives, writes, preview: preview(&db, &prompt_id)?.text }))
}

/// Allows the prompt, and the protected write targets the person ticked. Only this prompt's own
/// targets can be confirmed here.
pub fn allow_with_paths(db: &Database, text: &str, protected_paths: &[String]) -> Result<(), String> {
    let own = permissions::directives(text, Some(db)).file_writes;
    for p in protected_paths.iter().filter(|p| own.contains(p)) {
        permissions::allow_protected(db, p)?;
    }
    permissions::allow(db, text)
}

#[tauri::command]
pub async fn allow_prompt(app_handle: AppHandle, prompt_id: String, protected_paths: Option<Vec<String>>) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    allow_with_paths(&db, &prompt_text(&db, &prompt_id)?, &protected_paths.unwrap_or_default())
}

/// The editor's live preview: the same engine as the Deck, hotkeys and the extension, with no file
/// access. It uses the real clipboard unless `clipboard` gives a test value; a test value, or the
/// test `selection`, is a sample, and the result says which samples it used.
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplatePreview {
    pub text: String,
    pub sample_clipboard: bool,
    pub sample_selection: bool,
}

pub fn preview_text(
    text: &str,
    variables: &HashMap<String, String>,
    selection: Option<&str>,
    clipboard: Option<&str>,
    clips: &[String],
    db: Option<&Database>,
) -> TemplatePreview {
    let lower = text.to_lowercase();
    let uses = |token: &str| lower.contains(&format!("{{{{{token}")) || lower.contains(&format!("[{token}"));
    let test_clip: Vec<String> = clipboard.filter(|c| !c.is_empty()).map(|c| vec![c.to_string()]).unwrap_or_default();
    let queue = (!test_clip.is_empty()).then_some(test_clip.as_slice());
    let r = preview_with_clips(text, variables, selection, queue, clips, db);
    TemplatePreview {
        text: r.text,
        sample_clipboard: queue.is_some() && uses("clipboard"),
        sample_selection: selection.is_some() && uses("selection"),
    }
}

#[tauri::command]
pub async fn preview_template(
    app_handle: AppHandle,
    text: String,
    variables: HashMap<String, String>,
    selection: Option<String>,
    clipboard: Option<String>,
) -> Result<TemplatePreview, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    Ok(preview_text(&text, &variables, selection.as_deref(), clipboard.as_deref(), &queued_clips(), Some(&db)))
}

/// A prompt card's Copy: fills the prompt exactly as the Deck's Alt+Enter copy does.
#[tauri::command]
pub async fn copy_prompt(app_handle: AppHandle, prompt_id: String) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    // Only copies, so nothing is sent: blanks are left as written for the person to fill in.
    let hidden = hidden_for(&db, "copy", HiddenChoice::Ask);
    plain_hidden(deliver_prompt(&db, &prompt_id, InjectMethod::Clipboard, &HashMap::new(), hidden, || {}))
}

#[tauri::command]
pub async fn hide_deck(app_handle: AppHandle) {
    hide_deck_window(&app_handle);
}

/// Shown when a hotkey or the tray uses a prompt whose directives have not been allowed yet.
pub const NEEDS_PERMISSION: &str =
    "This prompt reads or writes files, presses Enter by itself or types its text. Use it once from the Command Deck to allow it.";

/// What to do with hidden characters (zero-width, bidi, tag) in the text about to be inserted.
#[derive(serde::Deserialize, Debug, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum HiddenChoice {
    /// Insert nothing and say what was found, so the person can choose.
    #[default]
    Ask,
    Strip,
    Asis,
}

/// The start of the error `inject_prompt` returns for `HiddenChoice::Ask`, followed by JSON
/// `{"count": n, "marked": text}` that the Deck shows before asking again with a choice.
pub const HIDDEN_PREFIX: &str = "hidden-characters:";

/// Shown when a hotkey, the tray or a card's Copy meets hidden characters: there is no window to ask in.
pub const HIDDEN_FOUND: &str =
    "This text has hidden characters a model would read. Use it from the Command Deck to see them and choose, or set this route to always strip them in Settings.";

/// The text to insert after the person's choice about hidden characters; for `Ask`, an error that
/// carries what was found, when there is any.
pub fn apply_hidden(text: String, hidden: HiddenChoice) -> Result<String, String> {
    let found = promptpro_lib::hidden::find(&text).len();
    match hidden {
        _ if found == 0 => Ok(text),
        HiddenChoice::Ask => {
            let marked = promptpro_lib::hidden::mark(&text);
            Err(format!("{HIDDEN_PREFIX}{}", serde_json::json!({ "count": found, "marked": marked })))
        }
        HiddenChoice::Strip => Ok(promptpro_lib::hidden::strip(&text)),
        HiddenChoice::Asis => Ok(text),
    }
}

/// Where text is inserted from; each can be set to strip hidden characters without asking.
pub const HIDDEN_SOURCES: [&str; 4] = ["deck", "hotkey", "tray", "copy"];
const ALWAYS_STRIP_KEY: &str = "always_strip_hidden";

/// The sources set to strip hidden characters without asking.
pub fn always_strip(db: &Database) -> Vec<String> {
    db.get_setting(ALWAYS_STRIP_KEY).ok().flatten().and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

/// `Ask` becomes `Strip` for a source the person set to always strip; a choice made is kept.
pub fn hidden_for(db: &Database, source: &str, asked: HiddenChoice) -> HiddenChoice {
    if asked == HiddenChoice::Ask && always_strip(db).iter().any(|s| s == source) { HiddenChoice::Strip } else { asked }
}

pub fn set_always_strip_in(db: &Database, source: &str, on: bool) -> Result<Vec<String>, String> {
    if !HIDDEN_SOURCES.contains(&source) {
        return Err(format!("unknown source \"{source}\""));
    }
    let mut list: Vec<String> = always_strip(db).into_iter().filter(|s| s != source).collect();
    if on {
        list.push(source.to_string());
    }
    list.sort();
    db.set_setting(ALWAYS_STRIP_KEY, &serde_json::to_string(&list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(list)
}

#[tauri::command]
pub async fn get_always_strip(app_handle: AppHandle) -> Result<Vec<String>, String> {
    Ok(always_strip(&Database::new(&app_handle).map_err(|e| e.to_string())?))
}

#[tauri::command]
pub async fn set_always_strip(app_handle: AppHandle, source: String, on: bool) -> Result<Vec<String>, String> {
    set_always_strip_in(&Database::new(&app_handle).map_err(|e| e.to_string())?, &source, on)
}

/// Turns the Deck's hidden-character error into the plain message for places that cannot ask.
fn plain_hidden(outcome: Result<(), String>) -> Result<(), String> {
    outcome.map_err(|e| if e.starts_with(HIDDEN_PREFIX) { HIDDEN_FOUND.to_string() } else { e })
}

/// The form to open for a prompt used from a hotkey or the tray, when it has a blank with no default.
pub fn fill_request(db: &Database, prompt_id: &str, method: InjectMethod) -> Result<Option<FillRequest>, String> {
    let needs_answers = !unfilled(&prompt_text(db, prompt_id)?, &HashMap::new()).is_empty();
    Ok(needs_answers.then(|| FillRequest { prompt_id: prompt_id.to_string(), method }))
}

/// A hotkey's or the tray's use of a prompt. It is inserted at once, unless it has a blank to fill in:
/// then the Command Deck opens on its form (there is no other window to ask in) and inserts from there.
pub fn use_in_background(app: &AppHandle, db: &Database, prompt_id: &str, method: InjectMethod, source: &str, before: impl FnOnce()) -> Result<(), String> {
    if let Some(fill) = fill_request(db, prompt_id, method)? {
        let handle = app.clone();
        return app
            .run_on_main_thread(move || {
                if let Err(e) = show_deck_onto(&handle, Some(fill)) {
                    eprintln!("[deck] could not open the form: {e}");
                }
            })
            .map_err(|e| e.to_string());
    }
    plain_hidden(inject(db, prompt_id, method, &HashMap::new(), hidden_for(db, source, HiddenChoice::Ask), before))
}

/// Inserts a prompt into the app that had focus, filled with `answers`. A blank with no answer and no
/// default is never inserted (or sent by [AUTOSUBMIT]) as raw text: the prompt is refused instead.
pub fn inject(db: &Database, prompt_id: &str, method: InjectMethod, answers: &HashMap<String, String>, hidden: HiddenChoice, before: impl FnOnce()) -> Result<(), String> {
    let missing = unfilled(&prompt_text(db, prompt_id)?, answers);
    if !missing.is_empty() {
        return Err(format!("This prompt has blanks to fill in ({}). Use it from the Command Deck, which asks for them.", missing.join(", ")));
    }
    deliver_prompt(db, prompt_id, method, answers, hidden, before)
}

fn deliver_prompt(db: &Database, prompt_id: &str, method: InjectMethod, answers: &HashMap<String, String>, hidden: HiddenChoice, before: impl FnOnce()) -> Result<(), String> {
    if !permissions::is_allowed(db, &prompt_text(db, prompt_id)?) {
        return Err(NEEDS_PERMISSION.to_string());
    }
    let mut res = resolve(db, prompt_id, answers)?;
    res.text = apply_hidden(res.text, hidden)?;
    let method = effective_method(&res, method);
    before();
    deliver(&res, method)?;
    take_clips(&res.taken);
    db.update_last_used(prompt_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn inject_prompt(
    app_handle: AppHandle,
    prompt_id: String,
    method: InjectMethod,
    variables: Option<HashMap<String, String>>,
    hidden: Option<HiddenChoice>,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let hidden = hidden_for(&db, "deck", hidden.unwrap_or_default());
    let outcome = inject(&db, &prompt_id, method, &variables.unwrap_or_default(), hidden, || {
        hide_deck_window(&app_handle);
        thread::sleep(FOCUS_RETURN);
    });
    reshow_on_error(&app_handle, outcome)
}

/// The Deck hides itself before inserting; bring it back so the error it shows is seen.
/// No `deck://opened` is sent, so the Deck keeps its error and selection.
fn reshow_on_error(app: &AppHandle, outcome: Result<(), String>) -> Result<(), String> {
    if outcome.is_err() {
        if let Some(w) = app.get_window(DECK_LABEL) {
            let _ = w.show();
            let _ = crate::focus::take(&w);
            #[cfg(windows)]
            let _ = crate::focus::hide_when_left(&w);
        }
    }
    outcome
}

/// Copies text for the app's own Copy buttons; the Inbox does not capture it.
#[tauri::command]
pub async fn copy_text(text: String) -> Result<(), String> {
    set_clipboard(&text)
}

/// The text on the clipboard, for the app's own paste buttons ("" when it holds no text).
/// Read here rather than in the webview: WebKit on macOS lets a page read the clipboard
/// only after a real click and a second click on its own Paste button.
#[tauri::command]
pub async fn read_text() -> Result<String, String> {
    let _guard = CLIPBOARD_MUTEX.lock().ok();
    let mut clipboard = arboard::Clipboard::new().map_err(|e| format!("clipboard unavailable: {e}"))?;
    Ok(clipboard.get_text().unwrap_or_default())
}

/// Delivers text as-is (no template resolution), e.g. an Inbox clip.
/// Presses ⌘V (Ctrl+V elsewhere) in the frontmost app.
fn send_paste_keys() -> Result<(), String> {
    let mut kb = keyboard()?;
    thread::sleep(Duration::from_millis(40));
    tap_key(&mut kb, Key::Unicode('v'), true)
}

/// Puts a picture on the clipboard and, for Paste, pastes it. Pictures cannot be typed out.
pub fn deliver_image(image: arboard::ImageData<'static>, method: InjectMethod) -> Result<(), String> {
    if method == InjectMethod::Type {
        return Err("A picture can't be typed out. Use Enter to paste it, or Alt+Enter to copy it.".into());
    }
    crate::capture::note_self_image_write();
    {
        let _guard = CLIPBOARD_MUTEX.lock().ok();
        arboard::Clipboard::new()
            .and_then(|mut c| c.set_image(image))
            .map_err(|e| format!("clipboard unavailable: {e}"))?;
    }
    if method == InjectMethod::Paste {
        on_main(send_paste_keys)?;
    }
    Ok(())
}

/// Delivers an Inbox clip, text or picture.
pub fn deliver_clip(app: &AppHandle, item: &promptpro_lib::db::InboxItem, method: InjectMethod) -> Result<(), String> {
    match &item.image {
        // A picture can't be typed; an app rule of "type" still pastes it.
        Some(file) => {
            let method = if method == InjectMethod::Type { InjectMethod::Paste } else { method };
            deliver_image(crate::capture::load_image(app, file)?, method)
        }
        None => deliver_raw(&item.text, method),
    }
}

pub fn deliver_raw(text: &str, method: InjectMethod) -> Result<(), String> {
    let res = TemplateResolution { text: text.to_string(), ..Default::default() };
    deliver(&res, method)
}

/// Pastes an Inbox item, exactly as captured, into the app that had focus before the deck.
#[tauri::command]
pub async fn paste_inbox_item(app_handle: AppHandle, id: String, method: InjectMethod) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let item = db.get_inbox_item(&id).map_err(|e| e.to_string())?.ok_or_else(|| format!("inbox item {id} not found"))?;
    hide_deck_window(&app_handle);
    thread::sleep(FOCUS_RETURN);
    let outcome = deliver_clip(&app_handle, &item, method);
    reshow_on_error(&app_handle, outcome)
}

// ---- Global hotkeys: one per prompt, and one for the clip queue ----------------------------

/// Stands in for a prompt id: this hotkey adds the clipboard to the clip queue. Prompt ids are UUIDs.
const CLIP_QUEUE_ID: &str = "clip-queue";

/// Every stored hotkey: (prompt id or `CLIP_QUEUE_ID`, accelerator).
fn stored_hotkeys(db: &Database) -> anyhow::Result<Vec<(String, String)>> {
    let mut all = db.get_prompt_hotkeys()?;
    if let Some(acc) = db.get_setting(Database::CLIP_QUEUE_HOTKEY)?.filter(|a| !a.is_empty()) {
        all.push((CLIP_QUEUE_ID.into(), acc));
    }
    Ok(all)
}

fn store_hotkey(db: &Database, id: &str, accelerator: Option<&str>) -> anyhow::Result<()> {
    if id == CLIP_QUEUE_ID {
        db.set_setting(Database::CLIP_QUEUE_HOTKEY, accelerator.unwrap_or_default())?;
    } else {
        db.set_prompt_hotkey(id, accelerator)?;
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptHotkey {
    pub prompt_id: String,
    pub accelerator: String,
}

/// Canonical form used for comparisons: modifiers and key, upper-cased, `CmdOrCtrl` spelled out.
pub fn normalize_accelerator(acc: &str) -> String {
    acc.split('+').map(|p| p.trim().to_uppercase()).collect::<Vec<_>>().join("+")
}

/// Why `accelerator` cannot be bound to `prompt_id`, given the existing bindings.
pub fn hotkey_conflict(prompt_id: &str, accelerator: &str, existing: &[(String, String)]) -> Option<String> {
    let wanted = normalize_accelerator(accelerator);
    if !wanted.split('+').any(|p| ["CMD", "CTRL", "CMDORCTRL", "COMMANDORCONTROL", "ALT", "OPTION", "SUPER", "COMMAND", "CONTROL"].contains(&p)) {
        return Some(format!("{accelerator} needs a modifier (Cmd, Ctrl or Alt) so it does not block normal typing"));
    }
    if wanted == normalize_accelerator(DECK_SHORTCUT) {
        return Some(format!("{accelerator} opens the Command Deck"));
    }
    existing
        .iter()
        .find(|(id, acc)| id != prompt_id && normalize_accelerator(acc) == wanted)
        .map(|(id, _)| match id.as_str() {
            CLIP_QUEUE_ID => format!("{accelerator} adds the clipboard to the clip queue"),
            _ => format!("{accelerator} is already assigned to another prompt"),
        })
}

fn fire_prompt_hotkey(app: AppHandle, prompt_id: String) {
    // Global-shortcut callbacks run on the main thread; never block it with keystroke timing.
    thread::spawn(move || {
        let outcome = Database::new(&app)
            .map_err(|e| e.to_string())
            .and_then(|db| {
                let method = crate::app_contexts::method_for(&db, crate::app_contexts::frontmost_app().as_deref());
                use_in_background(&app, &db, &prompt_id, method, "hotkey", || thread::sleep(HOTKEY_SETTLE))
            });
        if let Err(e) = outcome {
            eprintln!("[hotkey] {prompt_id}: {e}");
            let _ = app.emit_all("hotkey://failed", e);
        }
    });
}

/// Per-prompt shortcuts currently registered with the OS: accelerator → prompt id.
static REGISTERED: std::sync::Mutex<Option<HashMap<String, String>>> = std::sync::Mutex::new(None);

fn with_registered<T>(f: impl FnOnce(&mut HashMap<String, String>) -> T) -> T {
    let mut guard = REGISTERED.lock().unwrap_or_else(|p| p.into_inner());
    f(guard.get_or_insert_with(HashMap::new))
}

/// Runs `f` on the main thread and returns what it returns. Commands run on worker threads, and on
/// Linux a global shortcut registered from one is accepted but never fires (until the app restarts).
fn on_main_thread<T: Send + 'static>(app: &AppHandle, f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    if thread::current().name() == Some("main") {
        return Ok(f());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(f());
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())
}

fn bind(app: &AppHandle, prompt_id: &str, accelerator: &str) -> Result<(), String> {
    let (handle, id, acc) = (app.clone(), prompt_id.to_string(), accelerator.to_string());
    on_main_thread(app, move || {
        let fire = handle.clone();
        handle
            .global_shortcut_manager()
            .register(&acc, move || match id.as_str() {
                CLIP_QUEUE_ID => fire_clip_queue_hotkey(fire.clone()),
                _ => fire_prompt_hotkey(fire.clone(), id.clone()),
            })
            .map_err(|e| format!("could not register {acc}: {e}"))
    })??;
    with_registered(|r| r.insert(accelerator.to_string(), prompt_id.to_string()));
    Ok(())
}

fn unbind(app: &AppHandle, accelerator: &str) {
    let (handle, acc) = (app.clone(), accelerator.to_string());
    let _ = on_main_thread(app, move || handle.global_shortcut_manager().unregister(&acc));
    with_registered(|r| r.remove(accelerator));
}

/// What to change so the OS shortcuts match the stored hotkeys: (unregister, register).
pub fn hotkey_changes(registered: &HashMap<String, String>, stored: &[(String, String)]) -> (Vec<String>, Vec<(String, String)>) {
    let wanted: HashMap<&str, &str> = stored.iter().map(|(id, acc)| (acc.as_str(), id.as_str())).collect();
    let mut drop: Vec<String> =
        registered.iter().filter(|(acc, id)| wanted.get(acc.as_str()) != Some(&id.as_str())).map(|(acc, _)| acc.clone()).collect();
    drop.sort();
    let add = stored.iter().filter(|(id, acc)| registered.get(acc) != Some(id)).cloned().collect();
    (drop, add)
}

/// After prompts are deleted anywhere: release their hotkeys and drop them from the menu.
pub fn prompts_deleted(app: &AppHandle) {
    for e in register_prompt_hotkeys(app) {
        eprintln!("[hotkey] {e}");
    }
    crate::tray::refresh(app);
}

/// Makes the OS shortcuts match the database (after a prompt is deleted anywhere, and at
/// startup); returns the hotkeys the OS refused.
pub fn register_prompt_hotkeys(app: &AppHandle) -> Vec<String> {
    let Ok(db) = Database::new(app) else { return vec!["database unavailable".into()] };
    let Ok(stored) = stored_hotkeys(&db) else { return vec!["could not read hotkeys".into()] };
    let (drop, add) = with_registered(|r| hotkey_changes(r, &stored));
    for acc in drop {
        unbind(app, &acc);
    }
    add.iter().filter_map(|(id, acc)| bind(app, id, acc).err()).collect()
}

#[tauri::command]
pub async fn get_prompt_hotkeys(app_handle: AppHandle) -> Result<Vec<PromptHotkey>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    Ok(stored_hotkeys(&db)
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|(prompt_id, accelerator)| PromptHotkey { prompt_id, accelerator })
        .collect())
}

/// Binds (or with `None`, clears) the global hotkey of a prompt or of the clip queue. The OS registration and the stored
/// value change together: if either step fails, the previous binding is restored.
#[tauri::command]
pub async fn set_prompt_hotkey(app_handle: AppHandle, prompt_id: String, accelerator: Option<String>) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let existing = stored_hotkeys(&db).map_err(|e| e.to_string())?;
    let previous = existing.iter().find(|(id, _)| *id == prompt_id).map(|(_, acc)| acc.clone());
    let accelerator = accelerator.map(|a| a.trim().to_string()).filter(|a| !a.is_empty());
    if let Some(acc) = &accelerator {
        if let Some(reason) = hotkey_conflict(&prompt_id, acc, &existing) {
            return Err(reason);
        }
    }

    if let Some(old) = &previous {
        unbind(&app_handle, old);
    }
    let restore = |app: &AppHandle| {
        if let Some(old) = &previous {
            let _ = bind(app, &prompt_id, old);
        }
    };
    if let Some(acc) = &accelerator {
        if let Err(e) = bind(&app_handle, &prompt_id, acc) {
            restore(&app_handle);
            return Err(e);
        }
    }
    if let Err(e) = store_hotkey(&db, &prompt_id, accelerator.as_deref()) {
        if let Some(acc) = &accelerator {
            unbind(&app_handle, acc);
        }
        restore(&app_handle);
        return Err(e.to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Built, never sent. Without its own flags the event takes whatever macOS has registered: here, no Command.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_key_event_carries_its_modifiers_itself() {
        use core_graphics::event::CGEventFlags;
        for down in [true, false] {
            let paste = key_event(9, down, CGEventFlags::CGEventFlagCommand).unwrap();
            assert!(paste.get_flags().contains(CGEventFlags::CGEventFlagCommand), "down {down}");
            let enter = key_event(36, down, CGEventFlags::CGEventFlagNull).unwrap();
            assert!(enter.get_flags().is_empty(), "down {down}: {:?}", enter.get_flags());
        }
    }

    #[test]
    fn hotkeys_of_deleted_or_moved_prompts_are_released_and_new_ones_bound() {
        let registered = HashMap::from([
            ("Alt+1".to_string(), "kept".to_string()),
            ("Alt+2".to_string(), "deleted".to_string()),
            ("Alt+3".to_string(), "moved".to_string()),
        ]);
        let stored = vec![("kept".into(), "Alt+1".into()), ("moved".into(), "Alt+4".into()), ("new".into(), "Alt+3".into())];
        let (drop, add) = hotkey_changes(&registered, &stored);
        assert_eq!(drop, ["Alt+2", "Alt+3"]);
        assert_eq!(add, [("moved".to_string(), "Alt+4".to_string()), ("new".to_string(), "Alt+3".to_string())]);
        assert_eq!(hotkey_changes(&registered, &[("kept".into(), "Alt+1".into())]).0, ["Alt+2", "Alt+3"]);
    }

    const SCREEN: (f64, f64, f64, f64) = (0.0, 0.0, 1920.0, 1080.0);

    #[test]
    fn opens_below_right_of_the_cursor() {
        assert_eq!(place_near((100.0, 100.0), (560.0, 400.0), SCREEN), (112.0, 112.0));
    }

    #[test]
    fn flips_left_and_up_near_the_bottom_right_corner() {
        assert_eq!(place_near((1900.0, 1070.0), (560.0, 400.0), SCREEN), (1328.0, 658.0));
    }

    #[test]
    fn stays_on_a_secondary_monitor() {
        let second = (1920.0, 0.0, 1280.0, 800.0);
        let (x, y) = place_near((1925.0, 5.0), (560.0, 400.0), second);
        assert!(x >= 1920.0 && x + 560.0 <= 3200.0 && y >= 0.0 && y + 400.0 <= 800.0);
    }

    #[test]
    fn prompt_tokens_override_the_picked_method() {
        let base = TemplateResolution { text: "x".into(), ..Default::default() };
        assert_eq!(effective_method(&base, InjectMethod::Paste), InjectMethod::Paste);
        let mimic = TemplateResolution { mimic: true, ..base.clone() };
        assert_eq!(effective_method(&mimic, InjectMethod::Paste), InjectMethod::Type);
        let clip = TemplateResolution { clipboard_only: true, mimic: true, ..base };
        assert_eq!(effective_method(&clip, InjectMethod::Type), InjectMethod::Clipboard);
    }

    #[test]
    fn hotkeys_need_a_modifier_and_must_be_free() {
        let existing = vec![("a".to_string(), "CmdOrCtrl+Alt+1".to_string())];
        assert!(hotkey_conflict("b", "F5", &existing).unwrap().contains("modifier"));
        assert!(hotkey_conflict("b", "cmdorctrl+shift+space", &existing).unwrap().contains("Command Deck"));
        assert!(hotkey_conflict("b", "CmdOrCtrl+Alt+1", &existing).unwrap().contains("another prompt"));
        assert_eq!(hotkey_conflict("a", "CmdOrCtrl+Alt+1", &existing), None, "re-saving your own key is fine");
        assert_eq!(hotkey_conflict("b", "CmdOrCtrl+Alt+2", &existing), None);
    }

    #[test]
    fn the_clip_queue_hotkey_is_stored_beside_the_prompts_and_blocks_their_use_of_it() {
        let (_dir, db) = prompt_db("text");
        store_hotkey(&db, "p1", Some("Ctrl+Alt+J")).unwrap();
        store_hotkey(&db, CLIP_QUEUE_ID, Some("Ctrl+Alt+K")).unwrap();
        let stored = stored_hotkeys(&db).unwrap();
        assert_eq!(stored, [("p1".to_string(), "Ctrl+Alt+J".to_string()), (CLIP_QUEUE_ID.to_string(), "Ctrl+Alt+K".to_string())]);
        assert!(hotkey_conflict("p1", "ctrl+alt+k", &stored).unwrap().contains("clip queue"));
        assert!(hotkey_conflict(CLIP_QUEUE_ID, "Ctrl+Alt+J", &stored).unwrap().contains("another prompt"));
        store_hotkey(&db, CLIP_QUEUE_ID, None).unwrap();
        assert_eq!(stored_hotkeys(&db).unwrap().len(), 1, "switched off");
    }

    #[test]
    fn method_names_match_the_frontend() {
        let m: InjectMethod = serde_json::from_str(r#""clipboard""#).unwrap();
        assert_eq!(m, InjectMethod::Clipboard);
    }

    #[test]
    fn the_deck_opens_where_it_was_dragged_while_that_is_on_a_screen() {
        let screens = [(0.0, 0.0, 1920.0, 1080.0), (1920.0, 0.0, 1280.0, 1024.0)];
        assert_eq!(dragged_place(Some((2000, 300)), &screens), Some((2000.0, 300.0)), "on the second screen");
        assert_eq!(dragged_place(Some((3300, 300)), &screens), None, "that screen was unplugged");
        assert_eq!(dragged_place(Some((-5, 10)), &screens), None);
        assert_eq!(dragged_place(None, &screens), None, "never dragged: open near the pointer");
    }

    #[test]
    fn only_a_move_away_from_where_promptpro_placed_it_counts_as_a_drag() {
        assert!(!moved_by_person((100, 200), Some((100, 200))));
        assert!(!moved_by_person((101, 199), Some((100, 200))), "rounding after scaling");
        assert!(moved_by_person((140, 200), Some((100, 200))));
        assert!(moved_by_person((100, 260), Some((100, 200))));
        assert!(moved_by_person((100, 200), None));
    }

    #[test]
    fn a_hotkey_or_the_tray_never_runs_directives_that_were_not_allowed() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        let out = dir.path().join("written.txt");
        let now = chrono::Utc::now();
        db.create_prompt(&promptpro_lib::db::Prompt {
            id: "p1".into(), user_id: "local".into(), text: format!("x [TOTEXTFILE=\"{}\"]", out.display()),
            category: "General".into(), context_id: "default".into(), created_at: now, updated_at: now,
            is_favorite: false, last_used: None,
        }).unwrap();
        let mut ran = false;
        assert_eq!(inject(&db, "p1", InjectMethod::Clipboard, &HashMap::new(), HiddenChoice::Ask, || ran = true), Err(NEEDS_PERMISSION.to_string()));
        assert!(!ran && !out.exists(), "nothing happens before the prompt is allowed");
    }

    #[test]
    fn a_prompt_takes_clips_off_the_queue_only_when_it_was_filled() {
        let _queue = CLIP_TESTS.lock().unwrap_or_else(|p| p.into_inner());
        let clips = |c: &[&str]| c.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let (dir, db) = prompt_db("");
        let out = dir.path().join("written.txt");
        let now = chrono::Utc::now();
        db.create_prompt(&promptpro_lib::db::Prompt {
            id: "pops".into(), user_id: "local".into(), text: format!("[POPCLIP] and {{{{popclip}}}} [TOTEXTFILE=\"{}\"]", out.display()),
            category: "General".into(), context_id: "default".into(), created_at: now, updated_at: now,
            is_favorite: false, last_used: None,
        }).unwrap();
        set_clip_queue(clips(&["one"]));
        assert_eq!(resolve(&db, "pops", &HashMap::new()).unwrap_err(), "This prompt takes 2 clips from the clip queue, which has 1. Add clips on the Clip queue page.");
        assert!(!out.exists(), "a refused prompt writes no file");
        assert_eq!(queued_clips(), clips(&["one"]));
        set_clip_queue(clips(&["one", "two", "three", "two"]));
        let res = resolve(&db, "pops", &HashMap::new()).unwrap();
        assert_eq!(res.text.trim(), "one and two");
        assert_eq!(queued_clips().len(), 4, "filling alone takes nothing");
        take_clips(&res.taken);
        assert_eq!(queued_clips(), clips(&["three", "two"]));
        set_clip_queue(Vec::new());
        assert_eq!(too_few_clips(1, 0), "This prompt takes a clip from the clip queue, which is empty. Add clips on the Clip queue page.");
    }

    #[test]
    fn a_clip_named_by_number_is_read_and_stays_in_the_queue() {
        let _queue = CLIP_TESTS.lock().unwrap_or_else(|p| p.into_inner());
        let clips = |c: &[&str]| c.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let (_d, db) = prompt_db("{{clip:2}} before [CLIPBOARD(1)]");
        set_clip_queue(clips(&["one"]));
        assert_eq!(resolve(&db, "p1", &HashMap::new()).unwrap_err(), "This prompt uses clip 2 of the clip queue, which has 1. Add clips on the Clip queue page.");
        set_clip_queue(clips(&["one", "two"]));
        let res = resolve(&db, "p1", &HashMap::new()).unwrap();
        assert_eq!((res.text.as_str(), res.taken.len()), ("two before one", 0));
        take_clips(&res.taken);
        assert_eq!(queued_clips(), clips(&["one", "two"]));
        set_clip_queue(Vec::new());
    }

    /// The queue is one per app, so the tests that fill it take turns.
    static CLIP_TESTS: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn prompt_db(text: &str) -> (tempfile::TempDir, Database) {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        let now = chrono::Utc::now();
        db.create_prompt(&promptpro_lib::db::Prompt {
            id: "p1".into(), user_id: "local".into(), text: text.into(),
            category: "General".into(), context_id: "default".into(), created_at: now, updated_at: now,
            is_favorite: false, last_used: None,
        }).unwrap();
        (dir, db)
    }

    #[test]
    fn a_blank_with_no_answer_and_no_default_is_never_inserted_raw() {
        let text = r#"write about {{topic}} for [PROMPT="Audience"] at {{tone=formal}} [AUTOSUBMIT]"#;
        let (_dir, db) = prompt_db(text);
        permissions::allow(&db, text).unwrap();
        assert_eq!(unfilled(text, &HashMap::new()), vec!["topic", "Audience"], "tone has a default");
        let mut ran = false;
        let refused = inject(&db, "p1", InjectMethod::Paste, &HashMap::new(), HiddenChoice::Ask, || ran = true).unwrap_err();
        assert!(refused.contains("topic, Audience") && refused.contains("Command Deck"), "{refused}");
        assert!(!ran, "nothing is inserted or sent");
        let blank_answer: HashMap<String, String> = [("topic", "  "), ("Audience", "SREs")].iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        assert_eq!(unfilled(text, &blank_answer), vec!["topic"], "a blank answer is no answer");
    }

    #[test]
    fn a_hotkey_or_the_tray_opens_the_form_only_for_a_prompt_with_a_blank_to_fill() {
        let (_d1, db) = prompt_db("write about {{topic}} at {{tone=formal}}");
        assert_eq!(fill_request(&db, "p1", InjectMethod::Type), Ok(Some(FillRequest { prompt_id: "p1".into(), method: InjectMethod::Type })));
        let (_d2, db) = prompt_db("at {{tone=formal}} for [PROMPT=\"Audience\" DEFAULT=\"SREs\"]");
        assert_eq!(fill_request(&db, "p1", InjectMethod::Paste), Ok(None), "every blank has a default: inserted at once");
        let (_d3, db) = prompt_db("no blanks [DATE]");
        assert_eq!(fill_request(&db, "p1", InjectMethod::Paste), Ok(None));
        let request = serde_json::to_value(FillRequest { prompt_id: "p1".into(), method: InjectMethod::Clipboard }).unwrap();
        assert_eq!(request, serde_json::json!({ "promptId": "p1", "method": "clipboard" }), "the shape the Deck reads");
    }

    #[test]
    fn the_answers_fill_the_prompt_that_is_inserted() {
        let text = r#"write about {{topic}} for [PROMPT="Audience"] at {{tone=formal}}"#;
        let (_dir, db) = prompt_db(text);
        let answers: HashMap<String, String> = [("topic", "caching"), ("Audience", "SREs")].iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        assert!(unfilled(text, &answers).is_empty());
        assert_eq!(resolve(&db, "p1", &answers).unwrap().text, "write about caching for SREs at formal");
    }

    #[test]
    fn the_editor_preview_uses_test_values_only_when_given_and_says_so() {
        let vars = HashMap::new();
        let p = preview_text("Summarise: {{clipboard}}", &vars, None, Some("test clip"), &[], None);
        assert_eq!(p.text, "Summarise: test clip");
        assert!(p.sample_clipboard && !p.sample_selection);
        let p = preview_text("Fix: [SELECTION]", &vars, Some("fn main() {}"), None, &[], None);
        assert_eq!(p.text, "Fix: fn main() {}");
        assert!(p.sample_selection && !p.sample_clipboard);
        let p = preview_text("No tokens", &vars, Some("x"), Some("y"), &[], None);
        assert!(!p.sample_clipboard && !p.sample_selection, "unused samples are not mentioned");
    }

    #[test]
    fn the_editor_preview_matches_what_is_inserted() {
        let mut vars = HashMap::new();
        vars.insert("who".to_string(), "Ada".to_string());
        for t in ["Hi {{who|upper}}", "{{name=ada lovelace|upper}}", "[DATE FORMAT=\"yyyy\"]", "Hello {{who}} and {{missing}}"] {
            let inserted = resolve_with_clips(t, &vars, &[], None).text;
            assert_eq!(preview_text(t, &vars, None, None, &[], None).text, inserted, "{t}");
        }
    }

    #[test]
    fn the_deck_confirms_only_the_prompts_own_protected_targets() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        let home = dirs_next::home_dir().unwrap();
        let own = home.join(".promptpro-own").display().to_string();
        let other = home.join(".zshrc").display().to_string();
        let text = format!("Note [TOTEXTFILE=\"{own}\"]");
        allow_with_paths(&db, &text, &[own.clone(), other.clone()]).unwrap();
        assert!(permissions::writable(Some(&db), &own).is_some(), "the ticked target of this prompt");
        assert!(permissions::writable(Some(&db), &other).is_none(), "a path the prompt does not write was confirmed");
        assert!(permissions::is_allowed(&db, &text));
    }

    #[test]
    fn hidden_characters_are_asked_about_stripped_or_kept_as_chosen() {
        let text = "Summarise\u{200B} this.\u{E0041}".to_string();
        let asked = apply_hidden(text.clone(), HiddenChoice::Ask).unwrap_err();
        let found: serde_json::Value = serde_json::from_str(asked.strip_prefix(HIDDEN_PREFIX).unwrap()).unwrap();
        assert_eq!(found["count"], 2);
        assert_eq!(found["marked"], "Summarise\u{27E6}U+200B\u{27E7} this.\u{27E6}U+E0041\u{27E7}");
        assert_eq!(apply_hidden(text.clone(), HiddenChoice::Strip).unwrap(), "Summarise this.");
        assert_eq!(apply_hidden(text.clone(), HiddenChoice::Asis).unwrap(), text);
        assert_eq!(apply_hidden("Plain".into(), HiddenChoice::Ask).unwrap(), "Plain");
        assert_eq!(plain_hidden(Err(asked)), Err(HIDDEN_FOUND.to_string()), "a hotkey or the tray gets a plain message");
    }

    #[test]
    fn a_hotkey_or_the_tray_never_inserts_text_with_hidden_characters() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        let now = chrono::Utc::now();
        db.create_prompt(&promptpro_lib::db::Prompt { id: "p1".into(), user_id: "u".into(), text: "Hi\u{200B}".into(), category: "General".into(),
            context_id: "default".into(), created_at: now, updated_at: now, is_favorite: false, last_used: None }).unwrap();
        let mut ran = false;
        let refused = inject(&db, "p1", InjectMethod::Paste, &HashMap::new(), HiddenChoice::Ask, || ran = true).unwrap_err();
        assert!(refused.starts_with(HIDDEN_PREFIX), "{refused}");
        assert!(!ran, "got as far as inserting");
    }

    #[test]
    fn a_source_set_to_always_strip_strips_without_asking_and_others_still_ask() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::from_path(dir.path().join("t.db")).unwrap();
        assert_eq!(hidden_for(&db, "hotkey", HiddenChoice::Ask), HiddenChoice::Ask, "asks by default");
        assert_eq!(set_always_strip_in(&db, "hotkey", true).unwrap(), ["hotkey"]);
        assert_eq!(set_always_strip_in(&db, "hotkey", true).unwrap(), ["hotkey"], "set once");
        assert_eq!(hidden_for(&db, "hotkey", HiddenChoice::Ask), HiddenChoice::Strip);
        assert_eq!(hidden_for(&db, "hotkey", HiddenChoice::Asis), HiddenChoice::Asis, "a choice made in the Deck is kept");
        assert_eq!(hidden_for(&db, "tray", HiddenChoice::Ask), HiddenChoice::Ask, "only the chosen source");
        assert!(set_always_strip_in(&db, "anywhere", true).is_err());
        assert!(set_always_strip_in(&db, "hotkey", false).unwrap().is_empty());
        assert_eq!(hidden_for(&db, "hotkey", HiddenChoice::Ask), HiddenChoice::Ask);
    }
}
