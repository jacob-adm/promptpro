//! `promptpro wait` and the MCP tool `wait_for_prompt`: agents hand work to each other by moving a
//! prompt to a category, and the next agent waits for it here instead of polling with a script.

use super::*;
use std::time::{Duration, Instant};

/// How often the library is looked at. That reads one number until something has changed.
const POLL: Duration = Duration::from_millis(500);
/// How many looks later the library file is opened again, in case it was replaced by another.
const REOPEN: usize = 60;
/// How long one look waits for another program that has the library locked. The MCP server has other calls
/// to answer meanwhile.
const PATIENCE: Duration = Duration::from_secs(5);
pub const TOOL_PATIENCE: Duration = Duration::from_millis(50);
/// Exit status when nothing arrived in the time given with --timeout.
const EXIT_NOTHING_CAME: i32 = 4;
/// How long the MCP tool waits: many clients give up on a tool after 60 seconds.
pub const TOOL_SECONDS: u64 = 25;
pub const TOOL_MAX_SECONDS: u64 = 50;

#[derive(Debug, Default, PartialEq)]
pub struct Wanted {
    pub category: Option<String>,
    pub context: Option<String>,
    /// Move the prompt to this category, so only one of those waiting gets it.
    pub take: Option<String>,
    pub timeout: Option<Duration>,
}

impl Wanted {
    fn check(&mut self) -> Result<(), CliError> {
        self.category = self.category.as_deref().map(checked_category).transpose()?;
        self.take = self.take.as_deref().map(checked_category).transpose()?;
        match (&self.category, &self.take) {
            (None, Some(_)) => err("to take a prompt, name the category it is taken from"),
            (None, None) if self.context.is_none() => err("name the category or the context to wait for"),
            (Some(from), Some(to)) if from.to_lowercase() == to.to_lowercase() => err("the category to take the prompt to is the one it is taken from"),
            _ => Ok(()),
        }
    }

    fn fits(&self, p: &Prompt, context: Option<&str>) -> bool {
        self.category.as_ref().map_or(true, |c| p.category.to_lowercase() == c.to_lowercase()) && context.map_or(true, |id| p.context_id == id)
    }
}

/// What a look came to.
pub enum Look {
    /// The prompt, as `show` shows it.
    Found(Value),
    /// Nothing yet, and there is time left.
    GoOn,
    /// Nothing came in the time given.
    Over,
}

/// A wait that is under way. It looks at the library when it is told to, so the MCP server can answer
/// other calls between two looks, and does all its work with the library on one thread.
pub struct Waiting {
    wanted: Wanted,
    patience: Duration,
    begun: Instant,
    db: Option<Database>,
    seen: Option<i64>,
    looks: usize,
    /// When to look next.
    pub due: Instant,
}

impl Waiting {
    pub fn new(mut wanted: Wanted, patience: Duration) -> Result<Self, CliError> {
        wanted.check()?;
        let now = Instant::now();
        Ok(Waiting { wanted, patience, begun: now, db: None, seen: None, looks: 0, due: now })
    }

    /// Looks for a prompt that fits. Of several, the one unchanged for longest comes first, so each gets its
    /// turn. While the library is locked the wait goes on; if it still is when the time is over, that is an
    /// error, because nobody knows then whether a prompt came.
    pub fn look(&mut self) -> Result<Look, CliError> {
        let found = self.look_now();
        let over = self.wanted.timeout.map_or(false, |t| self.waited() >= t);
        self.due = Instant::now() + self.wanted.timeout.map_or(POLL, |t| t.saturating_sub(self.waited()).min(POLL));
        match found {
            Ok(Some(v)) => Ok(Look::Found(v)),
            Ok(None) if over => Ok(Look::Over),
            Err(CliError(why)) if !over && why.contains("database is locked") => {
                self.seen = None;
                Ok(Look::GoOn)
            }
            Ok(None) => Ok(Look::GoOn),
            Err(e) => Err(e),
        }
    }

    fn open(&self) -> Result<Database, CliError> {
        let db = open_library()?; // says what to do when there is none
        if self.wanted.take.is_none() {
            db.set_patience(self.patience)?;
            return Ok(db);
        }
        let path = library_path()?;
        Database::from_path_within(path.clone(), self.patience).map_err(|e| CliError(format!("cannot write to the library at {}: {}", path.display(), e)))
    }

    fn look_now(&mut self) -> Result<Option<Value>, CliError> {
        self.looks += 1;
        if self.db.is_none() || self.looks % REOPEN == 0 {
            (self.db, self.seen) = (Some(self.open()?), None);
        }
        let Some(db) = &self.db else { return Ok(None) };
        // Read before the prompts, so a change made in between is looked at next time.
        let version = db.data_version()?;
        if self.seen == Some(version) {
            return Ok(None);
        }
        self.seen = Some(version);
        let wanted = &self.wanted;
        let context = wanted.context.as_ref().map(|c| organize::named(organize::contexts(db)?, "context", c)).transpose()?.map(|(id, _)| id);
        for p in db.get_prompts()?.iter().rev().filter(|p| wanted.fits(p, context.as_deref())) {
            let got = match &wanted.take {
                Some(to) => take(db, &p.id, wanted, to, context.as_deref())?,
                None => Some(op_show(db, &p.id)?),
            };
            if got.is_some() {
                return Ok(got);
            }
        }
        Ok(None)
    }

    pub fn waited(&self) -> Duration {
        self.begun.elapsed()
    }
}

/// Moves the prompt to the category `to`, if it still fits, and shows it; None when another was faster.
/// An error leaves it where it was.
fn take(db: &Database, id: &str, wanted: &Wanted, to: &str, context: Option<&str>) -> Result<Option<Value>, CliError> {
    db.write_alone(|| {
        let Some(old) = db.get_prompts()?.into_iter().find(|p| p.id == id && wanted.fits(p, context)) else { return Ok(None) };
        db.update_prompt(&Prompt { category: to.to_string(), updated_at: chrono::Utc::now(), ..old })?;
        op_show(db, id).map(Some)
    })
}

pub fn cmd_wait(args: &[String]) -> Result<i32, CliError> {
    let a = split_json_flag(args);
    let mut wanted = Wanted::default();
    let mut i = 0;
    while i < a.rest.len() {
        match a.rest[i].as_str() {
            "--category" => wanted.category = Some(take_value(&a.rest, &mut i, "--category")?),
            "--context" => wanted.context = Some(take_value(&a.rest, &mut i, "--context")?),
            "--take" => wanted.take = Some(take_value(&a.rest, &mut i, "--take")?),
            "--timeout" => {
                let n = take_value(&a.rest, &mut i, "--timeout")?;
                wanted.timeout = Some(Duration::from_secs(n.parse().map_err(|_| CliError(format!("--timeout needs a whole number of seconds, not '{}'", n)))?));
            }
            other => return err(format!("wait does not take {}", other)),
        }
        i += 1;
    }
    let seconds = wanted.timeout.map_or(0, |t| t.as_secs());
    let mut waiting = Waiting::new(wanted, PATIENCE)?;
    let v = loop {
        match waiting.look()? {
            Look::Found(v) => break v,
            Look::GoOn => std::thread::sleep(waiting.due.saturating_duration_since(Instant::now())),
            Look::Over => {
                eprintln!("promptpro: no prompt came in {} second{}", seconds, if seconds == 1 { "" } else { "s" });
                return Ok(EXIT_NOTHING_CAME);
            }
        }
    };
    if a.json {
        emit(&v)?;
    } else {
        print_prompt(&v);
    }
    Ok(0)
}
