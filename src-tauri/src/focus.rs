//! Gives a PromptPro window the keyboard.
use tauri::Window;

#[cfg(not(target_os = "linux"))]
pub fn take(window: &Window) -> tauri::Result<()> {
    window.set_focus()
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
