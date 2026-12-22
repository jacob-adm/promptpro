//! Comparing two prompts by picking answers blind: what the picks show, and the comparisons saved in
//! the library. The command line asks the model (`cli/compare.rs`); nothing here opens a connection.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Below this many inputs no result can be told from chance: 5 out of 5 still comes up 1 time in 16.
pub const FEWEST_INPUTS: usize = 6;
/// How often chance alone gives a split at least this uneven, when neither prompt is better (the exact
/// two-sided sign test).
pub fn chance_of(a: usize, b: usize) -> f64 {
    let n = a + b;
    // log2 of each binomial term, so that many inputs do not overflow.
    let mut log = -(n as f64);
    let mut tail = 0.0;
    for k in 0..=a.min(b) {
        tail += log.exp2();
        log += ((n - k) as f64 / (k + 1) as f64).log2();
    }
    (2.0 * tail).min(1.0)
}

/// Whether the picks show a difference: one prompt was picked so much more often that chance alone
/// would do it less than 1 time in 20.
pub fn shows_a_difference(a: usize, b: usize) -> bool {
    a != b && chance_of(a, b) < 0.05
}

/// What a person said about one input.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub enum Pick {
    First,
    Second,
    Same,
}

/// Text from a model, safe to print: no escape sequences, no hidden or direction-changing characters.
pub fn printable(text: &str) -> String {
    crate::hidden::strip(text).chars().filter(|c| !c.is_control() || matches!(c, '\n' | '\t')).collect()
}

/// What so many picks for the first and the second prompt show.
pub fn conclusion(first: usize, second: usize) -> String {
    let percent = chance_of(first, second) * 100.0;
    let percent = if percent < 0.1 { "less than 0.1".to_string() } else { format!("{:.1}", percent).trim_end_matches(".0").to_string() };
    if shows_a_difference(first, second) {
        let better = if first > second { "A" } else { "B" };
        return format!("{} is better on these inputs. If neither were, a split this uneven would come up {}% of the time.", better, percent);
    }
    if first + second == 0 {
        return "No winner: you saw no difference on any input.".into();
    }
    let mut said = format!("No clear winner. If neither were better, a split at least this uneven would come up {}% of the time.", percent);
    if first + second < FEWEST_INPUTS {
        said += &format!(" It takes at least {} inputs with a preference to show a difference.", FEWEST_INPUTS);
    }
    said
}

/// The result in words, for prompts named `a` and `b`.
pub fn verdict(picks: &[Pick], a: &str, b: &str) -> String {
    let (first, second, same) = count(picks);
    let mut said = format!("A  picked {} of {}  {}\nB  picked {} of {}  {}\n", first, picks.len(), a, second, picks.len(), b);
    if same > 0 {
        said += &format!("No difference: {}\n", same);
    }
    said + "\n" + &conclusion(first, second)
}

fn count(picks: &[Pick]) -> (usize, usize, usize) {
    let of = |p: Pick| picks.iter().filter(|x| **x == p).count();
    (of(Pick::First), of(Pick::Second), of(Pick::Same))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Side {
    pub title: String,
    pub text: String,
}

/// One input's two answers, in the order of the prompts. `swapped` shows the second one on top.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Round {
    pub input: String,
    pub answers: [String; 2],
    pub swapped: bool,
    pub pick: Option<Pick>,
}

/// A saved comparison, as the library keeps it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Comparison {
    pub model: String,
    pub sides: [Side; 2],
    pub rounds: Vec<Round>,
}

/// What the app's page may know of a round: the answers as shown, and what was chosen.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoundView {
    pub input: String,
    pub top: String,
    pub below: String,
    pub chosen: Option<char>,
    /// The prompt that wrote the answer on top, A or B. None until every round has a pick.
    pub top_by: Option<char>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub picked: [usize; 2],
    pub same: usize,
    pub conclusion: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComparisonView {
    pub id: String,
    pub created_at: DateTime<Utc>,
    pub model: String,
    pub prompts: [String; 2],
    pub rounds: Vec<RoundView>,
    /// None until every round has a pick.
    pub outcome: Option<Outcome>,
}

impl Comparison {
    pub fn finished(&self) -> bool {
        self.rounds.iter().all(|r| r.pick.is_some())
    }

    /// Records a choice as it was made: `1` the answer on top, `2` the one below, `=` no difference.
    pub fn choose(&mut self, round: usize, choice: &str) -> Result<(), String> {
        // Once the prompts have been named, a pick is no longer blind.
        if self.finished() {
            return Err("this comparison is finished, so its picks can no longer change".into());
        }
        let r = self.rounds.get_mut(round).ok_or("there is no such input")?;
        r.pick = Some(match (choice, r.swapped) {
            ("1", false) | ("2", true) => Pick::First,
            ("2", false) | ("1", true) => Pick::Second,
            ("=", _) => Pick::Same,
            _ => return Err("pick 1, 2 or =".into()),
        });
        Ok(())
    }

    pub fn view(self, id: String, created_at: DateTime<Utc>) -> ComparisonView {
        let finished = self.finished();
        let picks: Vec<Pick> = self.rounds.iter().filter_map(|r| r.pick).collect();
        let (first, second, same) = count(&picks);
        let rounds = self
            .rounds
            .into_iter()
            .map(|r| {
                let [a, b] = r.answers.map(|t| printable(&t).trim().to_string());
                let (top, below) = if r.swapped { (b, a) } else { (a, b) };
                let chosen = r.pick.map(|p| match (p, r.swapped) {
                    (Pick::Same, _) => '=',
                    (Pick::First, false) | (Pick::Second, true) => '1',
                    _ => '2',
                });
                RoundView { input: printable(&r.input), top, below, chosen, top_by: finished.then_some(if r.swapped { 'B' } else { 'A' }) }
            })
            .collect();
        let outcome = finished.then(|| Outcome { picked: [first, second], same, conclusion: conclusion(first, second) });
        ComparisonView { id, created_at, model: self.model, prompts: self.sides.map(|s| s.title), rounds, outcome }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::Rng;

    #[test]
    fn a_saved_comparison_says_who_wrote_what_only_after_the_last_pick() {
        let round = |swapped| Round { input: "one".into(), answers: ["from-first".into(), "from-second".into()], swapped, pick: None };
        let side = |t: &str| Side { title: t.into(), text: format!("full text of {t}") };
        let mut c = Comparison { model: "ollama:tiny".into(), sides: [side("P"), side("Q")], rounds: vec![round(false), round(true)] };
        let seen = |c: &Comparison| serde_json::to_value(c.clone().view("id".into(), Utc::now())).unwrap();
        c.choose(1, "1").unwrap();
        let v = seen(&c);
        assert_eq!((&v["outcome"], &v["rounds"][0]["topBy"], &v["rounds"][1]["topBy"]), (&serde_json::Value::Null, &serde_json::Value::Null, &serde_json::Value::Null));
        assert_eq!((v["rounds"][1]["top"].as_str(), v["rounds"][1]["chosen"].as_str()), (Some("from-second"), Some("1")));
        assert!(!v.to_string().contains("swapped") && !v.to_string().contains("full text"), "{v}");
        assert!(c.choose(1, "2").is_ok() && c.choose(1, "1").is_ok(), "a pick can change until the last one");
        assert!(c.choose(0, "3").is_err() && c.choose(9, "1").is_err());
        c.choose(0, "2").unwrap();
        let v = seen(&c);
        assert_eq!(v["outcome"]["picked"], serde_json::json!([0, 2]));
        assert_eq!((v["rounds"][0]["topBy"].as_str(), v["rounds"][1]["topBy"].as_str()), (Some("A"), Some("B")));
        assert!(c.choose(0, "1").is_err(), "no pick changes once the prompts are named");
    }

    #[test]
    fn the_chance_of_a_split_is_the_exact_sign_test() {
        for (a, b, want) in [(5, 0, 0.0625), (6, 0, 0.03125), (0, 6, 0.03125), (7, 1, 0.0703125), (8, 1, 0.0390625), (3, 3, 1.0), (0, 0, 1.0), (4, 2, 0.6875)] {
            assert!((chance_of(a, b) - want).abs() < 1e-9, "{a} to {b}: {}", chance_of(a, b));
        }
        assert!(chance_of(1500, 1500) > 0.99 && chance_of(2000, 1000) < 1e-9);
        assert!(!shows_a_difference(5, 0) && shows_a_difference(6, 0));
    }

    #[test]
    fn equal_prompts_are_called_different_at_most_1_time_in_20() {
        let mut rng = rand::thread_rng();
        for n in [6, 9, 12, 20, 40] {
            let wrong = (0..10_000).filter(|_| {
                let a = (0..n).filter(|_| rng.gen_bool(0.5)).count();
                shows_a_difference(a, n - a)
            }).count();
            // The true rate is below 5% for every n; 5.7% allows for the luck of 10,000 draws.
            assert!(wrong <= 570, "{n} inputs: {wrong} of 10000");
        }
    }

    #[test]
    fn the_verdict_says_better_only_when_chance_is_unlikely() {
        use Pick::*;
        let v = verdict(&[Second; 6], "one", "two");
        assert!(v.contains("B is better on these inputs") && v.contains("3.1%"), "{v}");
        let v = verdict(&[First, First, First, First, First], "one", "two");
        assert!(v.contains("No clear winner") && v.contains("6.2%") && v.contains("at least 6"), "{v}");
        let v = verdict(&[First, Second, First, First, Second, First, Same], "one", "two");
        assert!(v.contains("No clear winner") && v.contains("68.8%") && v.contains("No difference: 1") && !v.contains("at least 6 inputs"), "{v}");
        assert!(verdict(&[Same, Same], "one", "two").contains("no difference on any input"));
        assert!(verdict(&[First; 40], "one", "two").contains("less than 0.1%"));
    }
}
