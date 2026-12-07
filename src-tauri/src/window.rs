use tauri::{AppHandle, Manager, Window, WindowBuilder, WindowUrl};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use anyhow::Result;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WindowState {
    pub position: Option<(i32, i32)>,
    pub size: Option<(u32, u32)>,
    pub is_maximized: bool,
    pub is_minimized: bool,
}

pub struct WindowManager {
    states: Mutex<HashMap<String, WindowState>>,
}

impl WindowManager {
    pub fn new() -> Self {
        Self {
            states: Mutex::new(HashMap::new()),
        }
    }

    pub fn save_window_state(&self, window: &Window) -> Result<()> {
        let label = window.label().to_string();
        let position = window.outer_position().ok().map(|p| (p.x, p.y));
        let size = window.outer_size().ok().map(|s| (s.width, s.height));
        let is_maximized = window.is_maximized()?;
        let is_minimized = window.is_minimized()?;

        let state = WindowState {
            position,
            size,
            is_maximized,
            is_minimized,
        };

        let mut states = self.states.lock().unwrap();
        states.insert(label, state);
        Ok(())
    }

    #[allow(dead_code)]
    pub fn restore_window_state(&self, window: &Window) -> Result<()> {
        let label = window.label().to_string();
        let states = self.states.lock().unwrap();
        
        if let Some(state) = states.get(&label) {
            if let Some((x, y)) = state.position {
                window.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }))?;
            }
            
            if let Some((width, height)) = state.size {
                window.set_size(tauri::Size::Physical(tauri::PhysicalSize { width, height }))?;
            }

            if state.is_maximized {
                window.maximize()?;
            } else if state.is_minimized {
                window.minimize()?;
            }
        }
        
        Ok(())
    }
}

pub fn setup_window_events(app: &AppHandle) -> Result<()> {
    for (_label, window) in app.windows() {
        let app_handle = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::Resized(..) | tauri::WindowEvent::Moved(..) | tauri::WindowEvent::CloseRequested { .. } = event {
                let wm = app_handle.state::<WindowManager>();
                if let Some(w) = app_handle.get_window("main") {
                    let _ = wm.save_window_state(&w);
                }
            }
        });
    }

    Ok(())
}

#[allow(dead_code)]
pub fn create_window(app: &AppHandle, label: &str, url: WindowUrl) -> Result<Window> {
    let window_manager = app.state::<WindowManager>();
    
    let window = WindowBuilder::new(app, label, url)
        .title("PromptPro")
        .center()
        .build()?;

    // Restore previous window state if available
    window_manager.restore_window_state(&window)?;

    Ok(window)
} 