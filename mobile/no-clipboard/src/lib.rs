//! The desktop resolver reads the system clipboard when it is given no clipboard text. On the phone the app
//! always passes the text, so this stand-in only has to say that there is no clipboard to read.
pub struct Clipboard;

impl Clipboard {
    pub fn new() -> Result<Self, &'static str> {
        Err("no clipboard here")
    }

    pub fn get_text(&mut self) -> Result<String, &'static str> {
        Err("no clipboard here")
    }
}
