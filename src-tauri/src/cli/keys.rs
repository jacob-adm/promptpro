//! Keys for the services and servers `promptpro compare` can ask. They are kept in the system's own
//! store (Keychain on macOS, Credential Manager on Windows, Secret Service on Linux) and nowhere else.

use keyring::{Entry, Error};

const STORE: &str = "PromptPro compare";
const LONGEST_KEY: usize = 2000; // Windows keeps no more than 2560 bytes

pub fn save(name: &str, key: &str) -> Result<(), String> {
    let key = sound(key)?;
    Entry::new(STORE, name).and_then(|e| e.set_password(key)).map_err(in_words)
}

/// The key saved under this name, if there is one.
pub fn find(name: &str) -> Result<Option<String>, String> {
    match Entry::new(STORE, name).and_then(|e| e.get_password()) {
        Ok(key) => Ok(Some(key)),
        Err(Error::NoEntry) => Ok(None),
        Err(e) => Err(in_words(e)),
    }
}

/// True if there was a key to remove.
pub fn remove(name: &str) -> Result<bool, String> {
    match Entry::new(STORE, name).and_then(|e| e.delete_credential()) {
        Ok(()) => Ok(true),
        Err(Error::NoEntry) => Ok(false),
        Err(e) => Err(in_words(e)),
    }
}

/// The key without the space around it, if it can be sent at all.
pub fn sound(key: &str) -> Result<&str, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("no key was given".into());
    }
    if key.len() > LONGEST_KEY || !key.chars().all(|c| c.is_ascii_graphic()) {
        return Err("that is not a key: it is too long, or holds spaces or special characters".into());
    }
    Ok(key)
}

/// Some of these errors hold the key itself, so only the harmless ones are passed on.
fn in_words(e: Error) -> String {
    match e {
        Error::NoStorageAccess(why) | Error::PlatformFailure(why) => format!("the system keychain could not be used: {}", why),
        Error::NoDefaultStore => "this system has no keychain that can be used".into(),
        _ => "the system keychain could not be used".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_something_that_can_be_a_key_is_taken() {
        assert_eq!(sound(" sk-abc_123\n"), Ok("sk-abc_123"));
        for bad in ["", "  \n", "two words", "line\nline", "clé", &"x".repeat(LONGEST_KEY + 1)] {
            let said = sound(bad).unwrap_err();
            assert!(bad.trim().is_empty() || !said.contains(bad.trim()), "{said}");
        }
    }

    /// Uses the real store of the account it runs in, under a name of its own, and leaves nothing there.
    /// Run by hand: `cargo test --bin promptpro-cli -- --ignored a_key_is_kept`
    #[test]
    #[ignore]
    fn a_key_is_kept_replaced_and_removed_in_the_system_keychain() {
        let name = format!("test-{}", std::process::id());
        assert_eq!(find(&name), Ok(None));
        save(&name, "first").unwrap();
        save(&name, "second").unwrap();
        assert_eq!(find(&name), Ok(Some("second".into())));
        assert_eq!((remove(&name), remove(&name), find(&name)), (Ok(true), Ok(false), Ok(None)));
    }
}
