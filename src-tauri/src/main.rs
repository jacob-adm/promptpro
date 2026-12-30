#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

mod app_contexts;
mod capture;
mod data;
mod deck;
mod dock;
mod files;
mod focus;
mod prompt_file;
mod instance;
mod live;
mod native_host;
mod services;
mod terminator;
mod tray;
mod workspace;
mod window;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use serde::Deserialize;
use chrono::Utc;
use uuid::Uuid;
use anyhow::Result;
use std::collections::HashMap;

use promptpro_lib::db::{
    self, Database, DeletedPrompt, Prompt, PromptVersion, Context, Library,
    Experiment, ExperimentVariant, ExperimentLog,
};
#[allow(unused_imports)]
use promptpro_lib::encryption;
use crate::window::{WindowManager, setup_window_events};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreatePromptInput {
    text: String,
    category: String,
    context_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdatePromptInput {
    id: String,
    text: Option<String>,
    category: Option<String>,
    context_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreatePromptVersionInput {
    prompt_id: String,
    content: String,
    notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateContextInput {
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateLibraryInput {
    name: String,
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShareLibraryInput {
    library_id: String,
    email: String,
    permission: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RevokeAccessInput {
    library_id: String,
    shared_with: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateExperimentInput {
    name: String,
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LogResultInput {
    variant_id: String,
    result: String,
}

#[tauri::command]
async fn get_contexts(
    app_handle: tauri::AppHandle,
) -> Result<Vec<Context>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_contexts().map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_context(
    app_handle: tauri::AppHandle,
    input: CreateContextInput,
) -> Result<Context, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let name = context_name(&db, &input.name, None)?;

    let context = Context {
        id: Uuid::new_v4().to_string(),
        name,
        user_id: "default".to_string(), // TODO: Replace with actual user ID
    };

    db.create_context(&context).map_err(|e| e.to_string())?;
    Ok(context)
}

/// A context name trimmed, not empty, and not already used by another context (case ignored).
fn context_name(db: &Database, name: &str, except_id: Option<&str>) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A context needs a name".into());
    }
    if db.context_name_taken(name, except_id).map_err(|e| e.to_string())? {
        return Err(format!("A context named \"{}\" already exists", name));
    }
    Ok(name.to_string())
}

#[tauri::command]
async fn rename_context(app_handle: tauri::AppHandle, id: String, name: String) -> Result<String, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let name = context_name(&db, &name, Some(&id))?;
    if !db.rename_context(&id, &name).map_err(|e| e.to_string())? {
        return Err("That context no longer exists".into());
    }
    Ok(name)
}

/// Deletes a context; its prompts move to Default Context. Returns how many moved.
#[tauri::command]
async fn delete_context(app_handle: tauri::AppHandle, id: String) -> Result<usize, String> {
    let mut db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.delete_context(&id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_prompts_by_context(
    app_handle: tauri::AppHandle,
    context_id: String,
) -> Result<Vec<Prompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_prompts_by_context(&context_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_prompt(app_handle: tauri::AppHandle, id: String) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.delete_prompt(&id).map_err(|e| e.to_string())?;
    deck::prompts_deleted(&app_handle);
    Ok(())
}

/// Prompts that can still be restored, the newest deletion first.
#[tauri::command]
async fn get_deleted_prompts(app_handle: tauri::AppHandle) -> Result<Vec<DeletedPrompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.purge_expired(Utc::now()).map_err(|e| e.to_string())?;
    db.list_deleted().map_err(|e| e.to_string())
}

#[tauri::command]
async fn restore_deleted_prompt(app_handle: tauri::AppHandle, id: String) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.restore_deleted(&id).map_err(|e| e.to_string())?;
    deck::prompts_deleted(&app_handle); // its hotkey and menu entry come back too
    Ok(())
}

/// Removes one deleted prompt for good, or all of them when no id is given.
#[tauri::command]
async fn purge_deleted_prompts(app_handle: tauri::AppHandle, id: Option<String>) -> Result<usize, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.purge_deleted(id.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_prompts(app_handle: tauri::AppHandle, query: String) -> Result<Vec<Prompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let needle = query.trim().to_lowercase();
    let prompts = db.get_prompts().map_err(|e| e.to_string())?;
    Ok(prompts
        .into_iter()
        .filter(|p| {
            needle.is_empty()
                || p.text.to_lowercase().contains(&needle)
                || p.category.to_lowercase().contains(&needle)
        })
        .collect())
}

#[tauri::command]
async fn get_prompts(
    app_handle: tauri::AppHandle,
) -> Result<Vec<Prompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_prompts().map_err(|e| e.to_string())
}

/// The context a prompt is saved in: a blank choice means the built-in "default" context.
fn context_or_default(id: String) -> String {
    let id = id.trim();
    if id.is_empty() { "default".to_string() } else { id.to_string() }
}

/// Turns SQLite's foreign key failure into a message that names the missing context.
fn save_error(e: impl ToString, context_id: &str) -> String {
    let e = e.to_string();
    if e.contains("FOREIGN KEY") { format!("There is no context with id \"{context_id}\"") } else { e }
}

#[tauri::command]
async fn create_prompt(
    app_handle: tauri::AppHandle,
    input: CreatePromptInput,
) -> Result<Prompt, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    
    let prompt = Prompt {
        id: Uuid::new_v4().to_string(),
        user_id: "default".to_string(), // TODO: Replace with actual user ID
        text: input.text,
        category: input.category,
        context_id: context_or_default(input.context_id),
        created_at: Utc::now(),
        updated_at: Utc::now(),
        is_favorite: false,
        last_used: None,
    };

    db.create_prompt(&prompt).map_err(|e| save_error(e, &prompt.context_id))?;
    Ok(prompt)
}

#[tauri::command]
async fn update_prompt(
    app_handle: tauri::AppHandle,
    input: UpdatePromptInput,
) -> Result<Prompt, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    
    // Get existing prompt
    let mut prompts = db.get_prompts().map_err(|e| e.to_string())?;
    let prompt = prompts
        .iter_mut()
        .find(|p| p.id == input.id)
        .ok_or_else(|| "Prompt not found".to_string())?;

    // Update fields
    if let Some(text) = input.text {
        prompt.text = text;
    }
    if let Some(category) = input.category {
        prompt.category = category;
    }
    if let Some(context_id) = input.context_id {
        prompt.context_id = context_or_default(context_id);
    }
    prompt.updated_at = Utc::now();

    let context_id = prompt.context_id.clone();
    db.update_prompt(prompt).map_err(|e| save_error(e, &context_id))?;
    Ok(prompt.clone())
}

#[tauri::command]
async fn get_prompt_versions(
    app_handle: tauri::AppHandle,
    prompt_id: String,
) -> Result<Vec<PromptVersion>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_prompt_versions(&prompt_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_prompt_version(
    app_handle: tauri::AppHandle,
    input: CreatePromptVersionInput,
) -> Result<PromptVersion, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    
    // Get the next version number
    let version_number = db.get_latest_version_number(&input.prompt_id)
        .map_err(|e| e.to_string())? + 1;

    let version = PromptVersion {
        id: Uuid::new_v4().to_string(),
        prompt_id: input.prompt_id,
        version_number,
        content: input.content,
        notes: input.notes,
        timestamp: Utc::now(),
    };

    db.create_prompt_version(&version).map_err(|e| e.to_string())?;
    Ok(version)
}

#[tauri::command]
async fn get_version_comparison(
    app_handle: tauri::AppHandle,
    prompt_id: String,
    old_version_id: String,
    new_version_id: String,
) -> Result<db::VersionComparison, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_version_comparison(&prompt_id, &old_version_id, &new_version_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_libraries(
    app_handle: tauri::AppHandle,
) -> Result<Vec<Library>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_libraries().map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_library(
    app_handle: tauri::AppHandle,
    input: CreateLibraryInput,
) -> Result<Library, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    
    let library = Library {
        id: Uuid::new_v4().to_string(),
        name: input.name,
        owner_id: "default".to_string(), // TODO: Replace with actual user ID
        description: input.description,
    };

    db.create_library(&library).map_err(|e| e.to_string())?;
    Ok(library)
}

#[tauri::command]
async fn get_library_prompts(
    app_handle: tauri::AppHandle,
    library_id: String,
) -> Result<Vec<Prompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_library_prompts(&library_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_prompt_to_library(
    app_handle: tauri::AppHandle,
    library_id: String,
    prompt_id: String,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.add_prompt_to_library(&library_id, &prompt_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn remove_prompt_from_library(
    app_handle: tauri::AppHandle,
    library_id: String,
    prompt_id: String,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.remove_prompt_from_library(&library_id, &prompt_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn share_library(
    app_handle: tauri::AppHandle,
    input: ShareLibraryInput,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let shared_with = input.email;
    
    db.share_library(&input.library_id, &shared_with, &input.permission)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn revoke_library_access(
    app_handle: tauri::AppHandle,
    input: RevokeAccessInput,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.revoke_library_access(&input.library_id, &input.shared_with)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_last_used_prompt(
    app_handle: tauri::AppHandle,
) -> Result<Option<Prompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_last_used_prompt().map_err(|e| e.to_string())
}

#[tauri::command]
async fn copy_to_clipboard(text: String, app_handle: tauri::AppHandle) -> Result<(), String> {
    deck::set_clipboard(&text)?;
    
    // Show notification
    let _ = tauri::api::notification::Notification::new(&app_handle.config().tauri.bundle.identifier)
        .title("PromptPro")
        .body("Prompt copied to clipboard")
        .show();
    
    Ok(())
}

#[tauri::command]
async fn create_experiment(
    app_handle: tauri::AppHandle,
    input: CreateExperimentInput,
) -> Result<Experiment, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    
    let experiment = Experiment {
        id: Uuid::new_v4().to_string(),
        name: input.name,
        description: input.description,
        created_at: Utc::now(),
    };

    db.create_experiment(&experiment).map_err(|e| e.to_string())?;
    Ok(experiment)
}

#[tauri::command]
async fn get_experiments(
    app_handle: tauri::AppHandle,
) -> Result<Vec<Experiment>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_experiments().map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_variant_to_experiment(
    app_handle: tauri::AppHandle,
    experiment_id: String,
    text: String,
) -> Result<ExperimentVariant, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.add_variant_to_experiment(&experiment_id, &text)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_experiment_variants(
    app_handle: tauri::AppHandle,
    experiment_id: String,
) -> Result<Vec<ExperimentVariant>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_experiment_variants(&experiment_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn log_experiment_result(
    app_handle: tauri::AppHandle,
    input: LogResultInput,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    
    let log = ExperimentLog {
        id: Uuid::new_v4().to_string(),
        variant_id: input.variant_id,
        result: input.result,
        timestamp: Utc::now(),
    };

    db.log_experiment_result(&log).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_experiment_results(
    app_handle: tauri::AppHandle,
    experiment_id: String,
) -> Result<Vec<ExperimentLog>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_experiment_results(&experiment_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_comparisons(app_handle: tauri::AppHandle) -> Result<Vec<promptpro_lib::comparison::ComparisonView>, String> {
    Database::new(&app_handle).and_then(|db| db.get_comparisons()).map_err(|e| e.to_string())
}

#[tauri::command]
async fn choose_comparison_answer(app_handle: tauri::AppHandle, id: String, round: usize, choice: String) -> Result<(), String> {
    Database::new(&app_handle).and_then(|db| db.choose_answer(&id, round, &choice)).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_comparison(app_handle: tauri::AppHandle, id: String) -> Result<(), String> {
    Database::new(&app_handle).and_then(|db| db.delete_comparison(&id)).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_experiment_stats(
    app_handle: tauri::AppHandle,
    experiment_id: String,
) -> Result<Vec<(String, String, i32)>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_experiment_stats(&experiment_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_library_permissions(
    app_handle: tauri::AppHandle,
) -> Result<HashMap<String, String>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_library_permissions().map_err(|e| e.to_string())
}

#[tauri::command]
async fn generate_library_encryption_key(_app_handle: tauri::AppHandle) -> Result<String, String> {
    let key = encryption::EncryptionKey::new().map_err(|e| e.to_string())?;
    let key_bytes = key.to_bytes();
    let key_str = BASE64.encode(&key_bytes);
    Ok(key_str)
}

#[tauri::command]
async fn store_library_encryption_key(
    app_handle: tauri::AppHandle,
    library_id: String,
    key: String,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let key_bytes = BASE64.decode(key).map_err(|e| e.to_string())?;
    db.store_library_encryption_key(&library_id, &key_bytes)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_library_encryption_key(
    app_handle: tauri::AppHandle,
    library_id: String,
) -> Result<Option<String>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    let key_bytes = db
        .get_library_encryption_key(&library_id)
        .map_err(|e| e.to_string())?;
    Ok(key_bytes.map(|bytes| BASE64.encode(bytes)))
}

#[tauri::command]
async fn encrypt_library_data(
    _app_handle: tauri::AppHandle,
    key: String,
    data: String,
) -> Result<String, String> {
    let key_bytes = BASE64.decode(key).map_err(|e| e.to_string())?;
    let encryption_key = encryption::EncryptionKey::from_bytes(&key_bytes)
        .map_err(|e| e.to_string())?;
    let encrypted = encryption::encrypt_data(&encryption_key, &data)
        .map_err(|e| e.to_string())?;
    Ok(encrypted.to_string())
}

#[tauri::command]
async fn decrypt_library_data(
    _app_handle: tauri::AppHandle,
    key: String,
    encrypted_data: String,
) -> Result<String, String> {
    let key_bytes = BASE64.decode(key).map_err(|e| e.to_string())?;
    let encryption_key = encryption::EncryptionKey::from_bytes(&key_bytes)
        .map_err(|e| e.to_string())?;
    let encrypted = encryption::EncryptedData::from_string(&encrypted_data)
        .map_err(|e| e.to_string())?;
    encryption::decrypt_data(&encryption_key, &encrypted).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_recent_prompts(
    app_handle: tauri::AppHandle,
) -> Result<Vec<Prompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_recent_prompts(10).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_favorite_prompts(
    app_handle: tauri::AppHandle,
) -> Result<Vec<Prompt>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_favorite_prompts().map_err(|e| e.to_string())
}

#[tauri::command]
async fn toggle_favorite(
    app_handle: tauri::AppHandle,
    prompt_id: String,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.toggle_favorite(&prompt_id).map_err(|e| e.to_string())?;
    tray::refresh(&app_handle);
    Ok(())
}

#[tauri::command]
async fn get_categories(app_handle: tauri::AppHandle) -> Result<Vec<db::CategoryWithPrompts>, String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.get_categories().map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_prompt(
    app_handle: tauri::AppHandle,
    prompt_id: String,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    
    // Update last used timestamp
    db.update_last_used(&prompt_id).map_err(|e| e.to_string())?;

    // Open main window and navigate to prompt
    let window = tray::main_window(&app_handle).map_err(|e| e.to_string())?;
    window.show().unwrap();
    focus::take(&window).unwrap();

    // Emit event to navigate to prompt
    window.emit("navigate-to-prompt", prompt_id).map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
async fn update_last_used(
    app_handle: tauri::AppHandle,
    prompt_id: String,
) -> Result<(), String> {
    let db = Database::new(&app_handle).map_err(|e| e.to_string())?;
    db.update_last_used(&prompt_id).map_err(|e| e.to_string())
}

fn main() {
    let command = match instance::parse_args(std::env::args().skip(1)) {
        instance::Cli::Run(c) => c,
        instance::Cli::Help => {
            println!("{}", instance::USAGE);
            return;
        }
        instance::Cli::Error(e) => {
            eprintln!("{e}");
            std::process::exit(2);
        }
    };
    let socket = Database::default_db_path().ok().and_then(|p| p.parent().map(instance::socket_path));
    if let Some(socket) = &socket {
        match instance::hand_off(socket, command) {
            Ok(true) => return, // the running copy took it
            Ok(false) => {}
            Err(e) => eprintln!("[instance] could not reach the running copy: {e}"),
        }
    }

    tauri::Builder::default()
        .manage(WindowManager::new())
        .setup(move |app| {
            deck::remember_app(&app.handle());
            setup_window_events(&app.handle())?;
            if let Some(socket) = &socket {
                let handle = app.handle();
                if let Err(e) = instance::listen(socket, move |c| instance::run(&handle, c)) {
                    eprintln!("[instance] {e}");
                }
            }
            // A plain launch is someone opening PromptPro: show the window (it starts hidden).
            instance::run(&app.handle(), command);
            if let Err(e) = dock::install(&app.handle()) {
                eprintln!("[dock] {e}");
            }
            if let Err(e) = services::install(&app.handle()) {
                eprintln!("[services] {e}");
            }
            if let Err(e) = deck::register_shortcut(&app.handle()) {
                eprintln!("[deck] {e}");
            }
            if let Err(e) = native_host::register() {
                eprintln!("[native host] {e}");
            }
            if let Err(e) = terminator::register() {
                eprintln!("[terminator] {e}");
            }
            capture::start(app.handle());
            data::start_daily_backups(app.handle());
            files::start(app.handle());
            live::start(app.handle());
            tray::refresh(&app.handle());
            for e in deck::register_prompt_hotkeys(&app.handle()) {
                eprintln!("[hotkey] {e}");
            }
            Ok(())
        })
        .system_tray(tray::create_tray())
        .on_system_tray_event(tray::handle_tray_event)
        .invoke_handler(tauri::generate_handler![
            get_contexts,
            create_context,
            rename_context,
            delete_context,
            get_prompts_by_context,
            get_prompts,
            create_prompt,
            update_prompt,
            delete_prompt,
            get_deleted_prompts,
            restore_deleted_prompt,
            purge_deleted_prompts,
            search_prompts,
            deck::preview_prompt,
            deck::preview_template,
            deck::copy_prompt,
            deck::set_clip_queue,
            deck::get_clip_queue,
            deck::take_clips_to_add,
            deck::show_notice,
            deck::get_always_strip,
            deck::set_always_strip,
            deck::prompt_permission,
            deck::allow_prompt,
            deck::inject_prompt,
            deck::prompt_variables,
            deck::deck_fill,
            deck::hide_deck,
            deck::get_prompt_hotkeys,
            deck::set_prompt_hotkey,
            capture::get_inbox,
            deck::paste_inbox_item,
            deck::copy_text,
            deck::read_text,
            dock::take_new_prompt_request,
            capture::delete_inbox_item,
            capture::restore_inbox_item,
            capture::empty_inbox_trash,
            capture::promote_inbox_item,
            capture::get_theme,
            capture::set_theme,
            capture::get_capture_settings,
            capture::set_capture_settings,
            capture::get_inbox_image,
            app_contexts::get_deck_target,
            app_contexts::get_app_contexts,
            app_contexts::set_app_context,
            app_contexts::delete_app_context,
            workspace::get_scratchpad,
            workspace::set_scratchpad,
            workspace::get_pins,
            workspace::pin_text,
            workspace::unpin_text,
            data::get_data_info,
            data::backup_now,
            data::export_prompts,
            data::save_text_file,
            data::import_prompts,
            files::get_prompts_folder,
            files::set_prompts_folder,
            files::open_prompt_in_editor,
            files::reveal_path,
            get_prompt_versions,
            create_prompt_version,
            get_version_comparison,
            get_libraries,
            create_library,
            get_library_prompts,
            add_prompt_to_library,
            remove_prompt_from_library,
            share_library,
            revoke_library_access,
            get_last_used_prompt,
            copy_to_clipboard,
            create_experiment,
            get_experiments,
            add_variant_to_experiment,
            get_experiment_variants,
            log_experiment_result,
            get_experiment_results,
            get_experiment_stats,
            get_comparisons,
            choose_comparison_answer,
            delete_comparison,
            get_library_permissions,
            generate_library_encryption_key,
            store_library_encryption_key,
            get_library_encryption_key,
            encrypt_library_data,
            decrypt_library_data,
            get_recent_prompts,
            get_favorite_prompts,
            toggle_favorite,
            get_categories,
            open_prompt,
            update_last_used,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_, event| {
            // Sent when the last window closes. On macOS the hotkeys, capture and the menu bar go on without one, and
            // Command+Q or the menu quits. Elsewhere the tray is the only way to quit, and some Linux desktops show none.
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if cfg!(target_os = "macos") {
                    api.prevent_exit();
                }
            }
        });
} 
#[cfg(test)]
mod contract_tests {
    #[test]
    fn blank_context_means_default() {
        assert_eq!(super::context_or_default(String::new()), "default");
        assert_eq!(super::context_or_default("  ".into()), "default");
        assert_eq!(super::context_or_default(" work ".into()), "work");
    }

    #[test]
    fn foreign_key_failure_names_the_context() {
        assert_eq!(super::save_error("FOREIGN KEY constraint failed", "nope"), "There is no context with id \"nope\"");
        assert_eq!(super::save_error("disk full", "nope"), "disk full");
    }

    use super::*;

    #[test]
    fn input_structs_take_camel_case_fields() {
        let input: CreatePromptInput =
            serde_json::from_str(r#"{"text":"t","category":"c","contextId":"ctx"}"#).unwrap();
        assert_eq!(input.context_id, "ctx");
    }

    #[test]
    fn input_structs_reject_unknown_fields() {
        let err = serde_json::from_str::<UpdatePromptInput>(r#"{"id":"p","tags":["x"]}"#);
        assert!(err.is_err(), "unknown fields must fail loudly, not be dropped");
    }
}
