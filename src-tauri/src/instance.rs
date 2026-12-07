//! Command line and single instance. `promptpro --deck` (or `--new-prompt`, `--toggle-capture`)
//! asks the running PromptPro to do it, through a Unix socket in the data folder, then exits.
//! With no copy running, PromptPro starts and does it once ready. Only these fixed commands are
//! accepted on the socket, and the socket lives in the user's own data folder.

use crate::dock::{self, DockAction};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Command {
    Show,
    Do(DockAction),
}

impl Command {
    pub fn wire(self) -> &'static str {
        match self {
            Command::Show => "show",
            Command::Do(DockAction::CommandDeck) => "deck",
            Command::Do(DockAction::NewPrompt) => "new-prompt",
            Command::Do(DockAction::ToggleCapture) => "toggle-capture",
        }
    }

    pub fn from_wire(s: &str) -> Option<Self> {
        [Command::Show, Command::Do(DockAction::CommandDeck), Command::Do(DockAction::NewPrompt), Command::Do(DockAction::ToggleCapture)]
            .into_iter()
            .find(|c| c.wire() == s.trim())
    }
}

pub const USAGE: &str = "Usage: promptpro [--deck | --new-prompt | --toggle-capture]
  --deck            open the Command Deck
  --new-prompt      open PromptPro on a blank prompt
  --toggle-capture  pause or resume clipboard capture
  --help            show this help
With PromptPro already running, the running copy does it and this one exits.";

#[derive(Debug, PartialEq, Eq)]
pub enum Cli {
    Run(Command),
    Help,
    Error(String),
}

/// Parses arguments after the program name. macOS adds `-psn_…` when launched from Finder; it is ignored.
pub fn parse_args<I: IntoIterator<Item = String>>(args: I) -> Cli {
    let mut command = Command::Show;
    for arg in args {
        match arg.as_str() {
            "--deck" | "-deck" | "-popup" => command = Command::Do(DockAction::CommandDeck),
            "--new-prompt" => command = Command::Do(DockAction::NewPrompt),
            "--toggle-capture" => command = Command::Do(DockAction::ToggleCapture),
            "--help" | "-h" => return Cli::Help,
            a if a.starts_with("-psn_") => {}
            other => return Cli::Error(format!("unknown option {other}\n\n{USAGE}")),
        }
    }
    Cli::Run(command)
}

pub fn socket_path(data_dir: &Path) -> PathBuf {
    data_dir.join("promptpro.sock")
}

pub fn run(app: &AppHandle, command: Command) {
    match command {
        Command::Show => crate::tray::open_main(app),
        Command::Do(action) => dock::run(app, action),
    }
}

#[cfg(unix)]
mod imp {
    use super::*;
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::time::Duration;

    /// Sends `command` to a running copy. Ok(true) if one took it.
    pub fn hand_off(socket: &Path, command: Command) -> std::io::Result<bool> {
        let mut stream = match UnixStream::connect(socket) {
            Ok(s) => s,
            Err(_) => return Ok(false),
        };
        stream.set_read_timeout(Some(Duration::from_secs(2)))?;
        writeln!(stream, "{}", command.wire())?;
        let mut reply = String::new();
        BufReader::new(&stream).read_line(&mut reply)?;
        Ok(reply.trim() == "ok")
    }

    /// Becomes the running copy: listens for commands from later launches.
    pub fn listen(socket: &Path, on_command: impl Fn(Command) + Send + 'static) -> std::io::Result<()> {
        if socket.exists() {
            std::fs::remove_file(socket)?; // left behind by a copy that crashed; hand_off already failed
        }
        let listener = UnixListener::bind(socket)?;
        // Only this user may send commands, whatever the data folder's own permissions are.
        std::fs::set_permissions(socket, std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut line = String::new();
                let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                if BufReader::new(&stream).read_line(&mut line).is_err() {
                    continue;
                }
                let mut stream = stream;
                match Command::from_wire(&line) {
                    Some(c) => {
                        let _ = writeln!(stream, "ok");
                        on_command(c);
                    }
                    None => {
                        let _ = writeln!(stream, "unknown command");
                    }
                }
            }
        });
        Ok(())
    }
}

#[cfg(not(unix))]
mod imp {
    use super::*;
    pub fn hand_off(_socket: &Path, _command: Command) -> std::io::Result<bool> {
        Ok(false)
    }
    pub fn listen(_socket: &Path, _on_command: impl Fn(Command) + Send + 'static) -> std::io::Result<()> {
        Ok(())
    }
}

pub use imp::{hand_off, listen};

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn args(a: &[&str]) -> Cli {
        parse_args(a.iter().map(|s| s.to_string()))
    }

    #[test]
    fn parses_the_documented_options() {
        assert_eq!(args(&[]), Cli::Run(Command::Show));
        assert_eq!(args(&["--deck"]), Cli::Run(Command::Do(DockAction::CommandDeck)));
        assert_eq!(args(&["-popup"]), Cli::Run(Command::Do(DockAction::CommandDeck)), "ArsClip habit");
        assert_eq!(args(&["-psn_0_12345", "--new-prompt"]), Cli::Run(Command::Do(DockAction::NewPrompt)));
        assert_eq!(args(&["--help"]), Cli::Help);
        assert!(matches!(args(&["--rm-rf"]), Cli::Error(e) if e.contains("unknown option --rm-rf")));
    }

    #[test]
    fn wire_names_round_trip_and_nothing_else_is_accepted() {
        for c in [Command::Show, Command::Do(DockAction::CommandDeck), Command::Do(DockAction::NewPrompt), Command::Do(DockAction::ToggleCapture)] {
            assert_eq!(Command::from_wire(&format!("{}\n", c.wire())), Some(c));
        }
        assert_eq!(Command::from_wire("rm -rf /"), None);
        assert_eq!(Command::from_wire(""), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_second_launch_hands_its_command_to_the_first() {
        let dir = tempfile::tempdir().unwrap();
        let socket = socket_path(dir.path());
        assert!(!hand_off(&socket, Command::Show).unwrap(), "no copy running yet");

        let (tx, rx) = mpsc::channel();
        listen(&socket, move |c| tx.send(c).unwrap()).unwrap();
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&socket).unwrap().permissions().mode() & 0o777, 0o600, "owner only");
        assert!(hand_off(&socket, Command::Do(DockAction::CommandDeck)).unwrap());
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap(), Command::Do(DockAction::CommandDeck));
    }

    #[cfg(unix)]
    #[test]
    fn a_stale_socket_from_a_crash_is_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let socket = socket_path(dir.path());
        drop(std::os::unix::net::UnixListener::bind(&socket).unwrap()); // file stays, nobody listening
        assert!(!hand_off(&socket, Command::Show).unwrap());
        let (tx, rx) = mpsc::channel();
        listen(&socket, move |c| tx.send(c).unwrap()).unwrap();
        assert!(hand_off(&socket, Command::Show).unwrap());
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap(), Command::Show);
    }
}
