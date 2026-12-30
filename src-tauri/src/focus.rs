//! Gives a PromptPro window the keyboard.
use tauri::Window;

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn take(window: &Window) -> tauri::Result<()> {
    window.set_focus()
}

/// Coming to the front, macOS gives the keyboard to the window that had it last. With the main window on another
/// screen that happens after `set_focus`, and the Deck shows without the keyboard. So ask again while another window
/// of PromptPro has it, for a third of a second. If another app has it by then, the person went there: leave it.
#[cfg(target_os = "macos")]
pub fn take(window: &Window) -> tauri::Result<()> {
    use tauri::Manager;
    window.set_focus()?;
    let window = window.clone();
    std::thread::spawn(move || {
        for _ in 0..10 {
            std::thread::sleep(std::time::Duration::from_millis(33));
            if !window.is_visible().unwrap_or(false) {
                return; // put away already
            }
            let other = window.windows().into_values().any(|w| w.label() != window.label() && w.is_focused().unwrap_or(false));
            if other && window.set_focus().is_err() {
                return;
            }
        }
    });
    Ok(())
}

/// `set_focus` asks without a current time. On X11 a window manager compares that time with the last key press in the
/// other app and may leave the keyboard there, because a global hotkey never counts as input to PromptPro. So ask
/// again with the X server's own time. Wayland has no such time; there the first request is all there is.
#[cfg(target_os = "linux")]
pub fn take(window: &Window) -> tauri::Result<()> {
    use gtk::prelude::*;
    window.set_focus()?;
    let window = window.clone();
    window.clone().run_on_main_thread(move || {
        // Idle: after the queued requests that show and place the window.
        gtk::glib::idle_add_local_once(move || {
            let Ok(gtk_window) = window.gtk_window() else { return };
            let Some(surface) = gtk_window.window().filter(|_| gtk_window.is_visible()) else { return };
            if surface.type_().name() == "GdkX11Window" {
                // SAFETY: the surface is alive and an X11 window (checked above), and this is the GTK thread.
                let now = unsafe { gdk_x11_sys::gdk_x11_get_server_time(surface.as_ptr() as *mut _) };
                gtk_window.present_with_time(now);
            }
        });
    })
}
