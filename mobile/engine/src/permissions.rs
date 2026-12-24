//! On the phone a prompt may write no file at all.
use crate::db::Database;
use std::path::PathBuf;

pub fn writable(_db: Option<&Database>, _path: &str) -> Option<PathBuf> {
    None
}
