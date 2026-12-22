//! `promptpro compare`: two prompts, the same inputs, one model, and a person who picks the better
//! answer without being told which prompt wrote it. This is the only part of PromptPro that
//! opens a network connection, and it is part of the command line program, not of the app.

use promptpro_lib::comparison::{printable, Pick};
use serde_json::{json, Value};
use std::io::{BufRead, Read, Write};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const LONGEST_ANSWER: u64 = 4 * 1024 * 1024;

/// The two answers to one input. `swapped` puts the second prompt's answer on top.
#[derive(Debug)]
pub struct Pair {
    pub input: String,
    pub answers: [String; 2],
    pub swapped: bool,
}

/// Shows each pair without saying which prompt wrote what, and asks. None when the person stops.
pub fn ask(pairs: &[Pair], input: &mut impl BufRead, out: &mut impl Write) -> std::io::Result<Option<Vec<Pick>>> {
    let mut picks = Vec::new();
    for (i, pair) in pairs.iter().enumerate() {
        let [a, b] = &pair.answers;
        let (top, below) = if pair.swapped { (b, a) } else { (a, b) };
        writeln!(out, "\n=== Input {} of {}: {}", i + 1, pairs.len(), printable(&pair.input))?;
        writeln!(out, "\n--- Answer 1\n\n{}\n\n--- Answer 2\n\n{}\n", printable(top).trim(), printable(below).trim())?;
        let pick = loop {
            write!(out, "Which is better? 1, 2, = for no difference, q to stop: ")?;
            out.flush()?;
            let mut line = String::new();
            if input.read_line(&mut line)? == 0 {
                return Ok(None);
            }
            match line.trim() {
                "1" => break if pair.swapped { Pick::Second } else { Pick::First },
                "2" => break if pair.swapped { Pick::First } else { Pick::Second },
                "=" => break Pick::Same,
                "q" | "Q" => return Ok(None),
                _ => {}
            }
        };
        picks.push(pick);
    }
    Ok(Some(picks))
}

/// Apps that offer the OpenAI-style chat API on this computer: the name `--model` takes, what the app
/// is called, its usual address, and how to start it.
pub const APPS: [(&str, &str, &str, &str); 4] = [
    ("lmstudio", "LM Studio", "127.0.0.1:1234/v1", "start its server with `lms server start`"),
    ("llamacpp", "llama.cpp", "127.0.0.1:8080/v1", "start it with `llama-server -m FILE`"),
    ("jan", "Jan", "127.0.0.1:1337/v1", "start the local API server in its settings"),
    ("vllm", "vLLM", "127.0.0.1:8000/v1", "start it with `vllm serve NAME`"),
];

/// A paid service: the name `--model` takes, what it is called, its address, and the environment
/// variable its own tools read a key from.
pub struct Service {
    pub kind: &'static str,
    pub called: &'static str,
    pub url: &'static str,
    pub variable: &'static str,
}

const fn service(kind: &'static str, called: &'static str, url: &'static str, variable: &'static str) -> Service {
    Service { kind, called, url, variable }
}

/// All but Claude are asked through the OpenAI-style chat API, which each of them offers.
pub const SERVICES: [Service; 14] = [
    service("claude", "Claude", "https://api.anthropic.com/v1", "ANTHROPIC_API_KEY"),
    service("openai", "OpenAI", "https://api.openai.com/v1", "OPENAI_API_KEY"),
    service("gemini", "Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "GEMINI_API_KEY"),
    service("mistral", "Mistral", "https://api.mistral.ai/v1", "MISTRAL_API_KEY"),
    service("xai", "xAI", "https://api.x.ai/v1", "XAI_API_KEY"),
    service("groq", "Groq", "https://api.groq.com/openai/v1", "GROQ_API_KEY"),
    service("deepseek", "DeepSeek", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY"),
    service("openrouter", "OpenRouter", "https://openrouter.ai/api/v1", "OPENROUTER_API_KEY"),
    service("together", "Together", "https://api.together.xyz/v1", "TOGETHER_API_KEY"),
    service("fireworks", "Fireworks", "https://api.fireworks.ai/inference/v1", "FIREWORKS_API_KEY"),
    service("cerebras", "Cerebras", "https://api.cerebras.ai/v1", "CEREBRAS_API_KEY"),
    service("perplexity", "Perplexity", "https://api.perplexity.ai", "PERPLEXITY_API_KEY"),
    service("cohere", "Cohere", "https://api.cohere.ai/compatibility/v1", "COHERE_API_KEY"),
    service("huggingface", "Hugging Face", "https://router.huggingface.co/v1", "HF_TOKEN"),
];

/// A key that no message can print by accident.
#[derive(PartialEq)]
pub struct Key(String);

impl std::fmt::Debug for Key {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("Key")
    }
}

/// What answers the prompts.
#[derive(Debug, PartialEq)]
pub enum Model {
    Ollama { url: String, name: String },
    /// Anything with the OpenAI-style chat API.
    Api { kind: String, called: String, start: String, url: String, name: String, key: Option<Key>, paid: bool },
    /// A program that reads the prompt on standard input and prints its answer.
    Program(Vec<String>),
}

impl Model {
    /// Reads `--model` and `--url`.
    pub fn parse(given: &str, url: Option<&str>, ollama_host: Option<&str>) -> Result<Model, String> {
        let (kind, name) = given.split_once(':').unwrap_or((given, ""));
        if kind == "program" {
            let words: Vec<String> = name.split_whitespace().map(String::from).collect();
            return match (words.is_empty(), url) {
                (true, _) => Err("--model program: needs a program, for example \"program:llm -m NAME\"".into()),
                (_, Some(_)) => Err("--url does not go with a program".into()),
                _ => Ok(Model::Program(words)),
            };
        }
        let app = APPS.iter().find(|a| a.0 == kind);
        let paid = SERVICES.iter().find(|s| s.kind == kind);
        if !["ollama", "api"].contains(&kind) && app.is_none() && paid.is_none() || name.is_empty() || name.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err(format!("--model takes {}, api:NAME with --url, or \"program:COMMAND\"", kinds().map(|k| format!("{}:NAME", k)).collect::<Vec<_>>().join(", ")));
        }
        let name = name.to_string();
        if kind == "ollama" {
            return match url {
                Some(_) => Err("--url does not go with ollama; set OLLAMA_HOST".into()),
                None => Ok(Model::Ollama { url: address("OLLAMA_HOST", ollama_host.unwrap_or(""), "11434", false)?, name }),
            };
        }
        if let Some(s) = paid {
            // A key goes to the service it was saved for and to no other address.
            return match url {
                Some(_) => Err(format!("--url does not go with {}; for another address use api:NAME", kind)),
                None => Ok(Model::Api { kind: kind.into(), called: s.called.into(), start: "check your connection".into(), url: s.url.into(), name, key: None, paid: true }),
            };
        }
        let at = url.or(app.map(|a| a.2)).ok_or("--model api:NAME needs --url, for example --url http://127.0.0.1:1234/v1")?;
        let (called, start) = app.map(|a| (a.1, a.3)).unwrap_or(("the server", "check the address and that it is started"));
        Ok(Model::Api { kind: kind.into(), called: called.into(), start: start.into(), url: address("--url", at, "80", true)?, name, key: None, paid: false })
    }

    /// The name shown and kept. A program's options are left out: they can hold a key.
    pub fn label(&self) -> String {
        match self {
            Model::Ollama { name, .. } => format!("ollama:{}", name),
            Model::Api { kind, name, .. } => format!("{}:{}", kind, name),
            Model::Program(words) => format!("program:{}", std::path::Path::new(&words[0]).file_name().map(|f| f.to_string_lossy()).unwrap_or_default()),
        }
    }

    /// Puts in the key saved for this service or this server's address, or for a service the one in its
    /// environment variable, and says where it came from.
    pub fn unlock(&mut self, saved: impl Fn(&str) -> Result<Option<String>, String>, variable: impl Fn(&str) -> Option<String>) -> Result<Option<String>, String> {
        let Model::Api { kind, called, url, key, paid, .. } = self else { return Ok(None) };
        let service = SERVICES.iter().find(|s| *paid && s.kind == kind);
        let found = saved(service.map(|s| s.kind).unwrap_or(place(url)));
        if let Ok(Some(k)) = &found {
            *key = Some(Key(super::keys::sound(k)?.into()));
            return Ok(Some("the key in the system keychain".into()));
        }
        let Some(s) = service else { return Ok(None) }; // most servers of one's own need no key
        if let Some(k) = variable(s.variable).filter(|k| !k.trim().is_empty()) {
            *key = Some(Key(super::keys::sound(&k)?.into()));
            return Ok(Some(format!("the key in {}", s.variable)));
        }
        found?;
        Err(format!("there is no key for {}; save one with `promptpro-cli key set {}`", called, kind))
    }

    /// The service and its host, if this is a paid one.
    pub fn paid(&self) -> Option<(&str, &str)> {
        match self {
            Model::Api { called, url, paid: true, .. } => Some((called, place(url))),
            _ => None,
        }
    }

    /// Fails if the text would leave this computer and the person has not allowed it. Only the model's
    /// name is sent to find out.
    pub fn check(&self, allow_remote: bool) -> Result<(), String> {
        if self.paid().is_some() {
            return Ok(()); // the person is asked instead, see cmd_compare
        }
        if let Model::Ollama { url, .. } | Model::Api { url, .. } = self {
            let open = !url.starts_with("https://");
            if !allow_remote && !is_this_computer(url) {
                return Err(format!("nothing was sent: {} is another computer; --allow-remote sends the text there{}", url, if open { ", unencrypted" } else { "" }));
            }
            if open && !is_this_computer(url) && matches!(self, Model::Api { key: Some(_), .. }) {
                return Err(format!("nothing was sent: the key for {} would go there unencrypted; use an https address", place(url)));
            }
        }
        if let Model::Ollama { url, name } = self {
            // Ollama also offers models that it passes on to a server, and names that server.
            let about = self.call(url, "/api/show", Some(json!({ "model": name })))?;
            if !allow_remote && ["remote_host", "remote_model"].iter().any(|k| about[k].as_str().is_some_and(|s| !s.is_empty())) {
                return Err(format!("nothing was sent: {} does not run on this computer; Ollama passes what it gets on to a server. --allow-remote allows that", name));
            }
        }
        if let Model::Api { url, name, called, .. } = self {
            // Some servers answer with whichever model is loaded when they do not know the name, and
            // the result would then speak for the wrong model. One that lists no models is taken at its word.
            let list = self.call(url, "/models", None).unwrap_or(Value::Null);
            let has: Vec<&str> = list["data"].as_array().into_iter().flatten().filter_map(|m| m["id"].as_str()).collect();
            if !has.is_empty() && !has.contains(&name.as_str()) {
                return Err(format!("nothing was sent: {} does not have the model {}; it has {}", called, name, printable(&has.join(", ")).chars().take(600).collect::<String>()));
            }
        }
        Ok(())
    }

    /// Gives the model one prompt and returns its whole answer; anything less is an error in words.
    pub fn answer(&self, prompt: &str) -> Result<String, String> {
        let messages = json!([{ "role": "user", "content": prompt }]);
        let (text, ended) = match self {
            Model::Program(words) => (run(words, prompt, LONGEST_WAIT)?, String::new()),
            Model::Ollama { url, name } => {
                let v = self.call(url, "/api/chat", Some(json!({ "model": name, "stream": false, "messages": messages })))?;
                let text = v["message"]["content"].as_str().ok_or_else(|| format!("what answers at {} is not Ollama", url))?;
                (text.to_string(), v["done_reason"].as_str().unwrap_or("").to_string())
            }
            Model::Api { url, name, kind, paid: true, .. } if kind == "claude" => {
                let v = self.call(url, "/messages", Some(json!({ "model": name, "max_tokens": 16000, "messages": messages })))?;
                let parts = v["content"].as_array().ok_or_else(|| format!("what answers at {} is not Claude", url))?;
                let text = parts.iter().filter(|p| p["type"] == "text").filter_map(|p| p["text"].as_str()).collect::<String>();
                let ended = match v["stop_reason"].as_str() {
                    Some("refusal") => return Err(format!("{} refused to answer one of the prompts, so nothing can be compared", self.label())),
                    Some("max_tokens" | "model_context_window_exceeded") => "length",
                    _ => "",
                };
                (text, ended.to_string())
            }
            Model::Api { url, name, .. } => {
                let v = self.call(url, "/chat/completions", Some(json!({ "model": name, "stream": false, "messages": messages })))?;
                let choice = &v["choices"][0];
                if let Some(no) = choice["message"]["refusal"].as_str().filter(|s| !s.is_empty()) {
                    return Err(format!("{} refused: {}", self.label(), printable(no)));
                }
                // Broken off on the way: what there is of the answer comes with the reason next to it.
                if !choice["error"].is_null() || choice["finish_reason"] == "error" {
                    let why = reason(choice, 200).map(|w| format!(": {}", self.clean(w))).unwrap_or_default();
                    return Err(format!("{} broke off an answer, so nothing can be compared{}", self.label(), why));
                }
                if !choice["message"].is_object() {
                    return Err(format!("what answers at {} does not have the OpenAI-style chat API", url));
                }
                (choice["message"]["content"].as_str().unwrap_or("").to_string(), choice["finish_reason"].as_str().unwrap_or("").to_string())
            }
        };
        match ended.as_str() {
            "length" => Err(format!("{} stopped at its length limit, so an answer is cut off and nothing can be compared", self.label())),
            "content_filter" => Err(format!("{} held back an answer (content filter)", self.label())),
            _ if text.trim().is_empty() => Err(format!("{} gave an empty answer", self.label())),
            _ => Ok(text),
        }
    }

    /// A service that echoes the key in a complaint must not get it onto the screen.
    fn clean(&self, said: String) -> String {
        let said = match self {
            Model::Api { key: Some(Key(key)), .. } => said.replace(key.as_str(), "(your key)"),
            _ => said,
        };
        printable(&said).chars().take(600).collect()
    }

    /// Asks a server for one thing, with a body or without; any answer but success is an error in words.
    fn call(&self, url: &str, path: &str, body: Option<Value>) -> Result<Value, String> {
        let (called, start, model) = match self {
            Model::Api { called, start, name, .. } => (called.as_str(), start.as_str(), name),
            Model::Ollama { name, .. } => ("Ollama", "start it with `ollama serve`", name),
            Model::Program(_) => return Err("a program has no address".into()),
        };
        let tls = ureq::tls::TlsConfig::builder()
            .provider(ureq::tls::TlsProvider::Rustls)
            .root_certs(ureq::tls::RootCerts::PlatformVerifier)
            .unversioned_rustls_crypto_provider(std::sync::Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
            .build();
        // No redirects, and a proxy only where it cannot read along: the text goes to the address given and
        // nowhere else.
        let secure = url.starts_with("https://");
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .tls_config(tls)
            .max_redirects(0)
            .proxy(if secure { ureq::Proxy::try_from_env() } else { None })
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(if secure { 20 } else { 5 })))
            .timeout_global(Some(LONGEST_WAIT))
            .build()
            .into();
        let key = match self {
            Model::Api { key: Some(Key(key)), .. } => Some(key.as_str()),
            _ => None,
        };
        let mut headers: Vec<(&str, String)> = Vec::new();
        match (key, self) {
            (Some(key), Model::Api { kind, paid: true, .. }) if kind == "claude" => headers.extend([("x-api-key", key.to_string()), ("anthropic-version", "2026-10-21".to_string())]),
            (Some(key), _) => headers.push(("authorization", format!("Bearer {}", key))),
            _ => {}
        }
        let not_running = || format!("{} is not running at {}; {}", called, url, start);
        let at = format!("{}{}", url, path);
        let mut again = if self.paid().is_some() { [2, 10].iter() } else { [].iter() };
        let (status, v) = loop {
            let sent = match &body {
                Some(body) => headers.iter().fold(agent.post(&at), |r, (k, v)| r.header(*k, v)).content_type("application/json").send(&body.to_string()),
                None => headers.iter().fold(agent.get(&at), |r, (k, v)| r.header(*k, v)).call(),
            };
            let mut reply = match sent {
                Ok(r) => r,
                Err(ureq::Error::ConnectionFailed) if !secure => return Err(not_running()),
                Err(ureq::Error::Io(e)) if !secure && e.kind() == std::io::ErrorKind::ConnectionRefused => return Err(not_running()),
                Err(e) => return Err(format!("{} did not answer at {}: {}", called, url, self.clean(e.to_string()))),
            };
            let status = reply.status().as_u16();
            let asked = reply.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok());
            let text = reply.body_mut().with_config().limit(LONGEST_ANSWER).read_to_string().map_err(|e| format!("the answer could not be read: {}", e))?;
            let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
            // Busy or out of order for a moment: the answers already paid for are worth a short wait. A
            // service that passes requests on can say so in the text of a reply that was a success.
            let code = if status == 200 { v["error"]["code"].as_u64().unwrap_or(200) } else { status.into() };
            match again.next() {
                Some(wait) if [429, 500, 502, 503, 504, 529].contains(&code) => std::thread::sleep(Duration::from_secs(asked.unwrap_or(*wait).min(60))),
                _ => break (status, v),
            }
        };
        match (status, reason(&v, status)) {
            (200, None) if v.is_object() => Ok(v),
            (404, Some(_)) if matches!(self, Model::Ollama { .. }) => Err(format!("Ollama does not have the model {0}; get it with `ollama pull {0}`", model)),
            (401, why) if key.is_some() => Err(format!("{} did not accept the key: {}", called, self.clean(why.unwrap_or_else(|| format!("status {}", status))))),
            (_, Some(why)) => Err(format!("{} refused: {}", called, self.clean(why))),
            _ => Err(format!("what answers at {} is not {} (status {})", url, called, status)),
        }
    }
}

const LONGEST_WAIT: Duration = Duration::from_secs(900);

/// The first words `--model` takes for a model app.
pub fn kinds() -> impl Iterator<Item = &'static str> {
    std::iter::once("ollama").chain(APPS.iter().map(|a| a.0))
}

/// Why a server said no: `error` as words, or as an object with a `message`; some put the words
/// elsewhere, or the whole reply in a list. A service that passes requests on may say in `metadata`
/// what went wrong behind it, where the message is only "Provider returned error".
fn reason(v: &Value, status: u16) -> Option<String> {
    let v = if v.is_array() { &v[0] } else { v };
    let e = &v["error"];
    let words = e.as_str().or(e["message"].as_str()).map(String::from).or_else(|| (!e.is_null()).then(|| e.to_string()));
    let behind = [("provider_name", "from "), ("error_type", ""), ("raw", "")]
        .iter()
        .filter_map(|(part, before)| e["metadata"][part].as_str().filter(|s| !s.trim().is_empty()).map(|s| format!("{}{}", before, s)))
        .chain(e["code"].as_u64().map(|c| format!("status {}", c)))
        .collect::<Vec<_>>();
    let words = words.map(|w| if e["metadata"].is_object() && !behind.is_empty() { format!("{} ({})", w, behind.join("; ")) } else { w });
    words.or_else(|| (status != 200).then(|| v["message"].as_str().or(v["detail"].as_str()).map(String::from)).flatten())
}

/// The host and port in an address, which is also the name its key is saved under.
pub fn place(url: &str) -> &str {
    url.trim_start_matches("https://").trim_start_matches("http://").split('/').next().unwrap_or("")
}

/// An address in the forms Ollama takes for OLLAMA_HOST, with a path if one is allowed.
pub fn address(from: &str, given: &str, usual_port: &str, path_allowed: bool) -> Result<String, String> {
    let given = Some(given.trim()).filter(|h| !h.is_empty()).unwrap_or("127.0.0.1");
    let (scheme, given, usual_port) = match given.strip_prefix("https://") {
        Some(rest) => ("https", rest, "443"),
        None => ("http", given.strip_prefix("http://").unwrap_or(given), usual_port),
    };
    let given = given.trim_end_matches('/');
    let (place, path) = given.find('/').map(|i| given.split_at(i)).unwrap_or((given, ""));
    let (host, port) = match place.rsplit_once(':') {
        Some((h, p)) if !p.contains(']') => (h, p),
        _ => (place, usual_port),
    };
    // The address a server listens on for everyone is reached on this computer at the loopback address.
    let host = if ["", "0.0.0.0", "[::]"].contains(&host) { "127.0.0.1" } else { host };
    let sound = |c: char| c.is_ascii_alphanumeric() || ".-[]:".contains(c);
    let sound_path = path.is_empty() || path_allowed && path.chars().all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c));
    if port.parse::<u16>().is_err() || !host.chars().all(sound) || !sound_path {
        return Err(format!("{} is not an address: {}", from, printable(given)));
    }
    Ok(format!("{}://{}:{}{}", scheme, host, port, path))
}

pub fn is_this_computer(url: &str) -> bool {
    let host = place(url).rsplit_once(':').map(|(h, _)| h).unwrap_or("");
    host == "localhost" || host.trim_matches(['[', ']']).parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

/// Starts a program without a shell, writes the prompt to it, and returns what it prints.
fn run(words: &[String], prompt: &str, wait: Duration) -> Result<String, String> {
    let name = printable(&words[0]);
    let mut child = Command::new(&words[0]).args(&words[1..]).env("NO_COLOR", "1").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => format!("there is no program called {}", name),
        _ => format!("{} could not be started: {}", name, e),
    })?;
    // Written and read at the same time: a program may print before it has read everything.
    let (mut to, text) = (child.stdin.take(), prompt.to_string());
    std::thread::spawn(move || to.as_mut().map(|to| to.write_all(text.as_bytes())));
    let (said, heard) = std::sync::mpsc::channel();
    let (out, complaints) = (child.stdout.take(), child.stderr.take());
    let also = said.clone();
    std::thread::spawn(move || said.send((true, read_all(out))));
    std::thread::spawn(move || also.send((false, read_all(complaints))));
    let until = Instant::now() + wait;
    let (mut answer, mut complaint) = (Vec::new(), Vec::new());
    for _ in 0..2 {
        match heard.recv_timeout(until.saturating_duration_since(Instant::now())) {
            Ok((true, bytes)) => answer = bytes,
            Ok((false, bytes)) => complaint = bytes,
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{} did not finish within {} seconds", name, wait.as_secs()));
            }
        }
    }
    let ended = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => break status,
            None if Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
            None => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{} did not finish within {} seconds", name, wait.as_secs()));
            }
        }
    };
    if !ended.success() {
        let complaint = String::from_utf8_lossy(&complaint);
        let last = complaint.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("it gave no reason");
        return Err(format!("{} failed: {}", name, printable(last.trim()).chars().take(300).collect::<String>()));
    }
    if answer.len() as u64 > LONGEST_ANSWER {
        return Err(format!("the answer from {} is too long", name));
    }
    String::from_utf8(answer).map(|text| as_shown(&text)).map_err(|_| format!("the answer from {} is not text", name))
}

/// The text a terminal would end up showing. Some programs move the cursor back and write over a word
/// to wrap it, even when what they print is not going to a terminal.
fn as_shown(text: &str) -> String {
    let (mut shown, mut at, mut line): (Vec<char>, usize, usize) = (Vec::new(), 0, 0);
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\u{1b}' if chars.peek() == Some(&'[') => {
                chars.next();
                let mut count = String::new();
                let what = loop {
                    match chars.next() {
                        Some(end @ '@'..='~') => break end,
                        Some(c) => count.push(c),
                        None => break ' ',
                    }
                };
                match what {
                    'D' => at = at.saturating_sub(count.parse().unwrap_or(1)).max(line),
                    'G' => at = line,
                    'K' if count == "2" => { shown.truncate(line); at = line; }
                    'K' => shown.truncate(at),
                    _ => {}
                }
            }
            '\r' => at = line,
            '\n' => {
                shown.push(c);
                line = shown.len();
                at = line;
            }
            _ if at < shown.len() => { shown[at] = c; at += 1; }
            _ => { shown.push(c); at += 1; }
        }
    }
    shown.into_iter().collect()
}

/// Reads to the end, so that the program is never held up, and keeps a little more than the limit.
fn read_all(from: Option<impl Read>) -> Vec<u8> {
    let mut kept = Vec::new();
    if let Some(mut from) = from {
        let _ = from.by_ref().take(LONGEST_ANSWER + 1).read_to_end(&mut kept);
        let _ = std::io::copy(&mut from, &mut std::io::sink());
    }
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(a: &str, b: &str, swapped: bool) -> Pair {
        Pair { input: "note.txt".into(), answers: [a.into(), b.into()], swapped }
    }

    #[test]
    fn a_pick_counts_for_the_prompt_that_wrote_the_answer_and_nothing_tells_which_it_was() {
        let pairs = [pair("alpha", "beta", false), pair("alpha", "beta", true), pair("alpha", "beta", true)];
        let mut out = Vec::new();
        let picks = ask(&pairs, &mut "1\nwhat\n1\n=\n".as_bytes(), &mut out).unwrap().unwrap();
        assert_eq!(picks, [Pick::First, Pick::Second, Pick::Same]);
        let shown = String::from_utf8(out).unwrap();
        let rounds: Vec<&str> = shown.split("=== Input").skip(1).collect();
        assert!(rounds[0].find("alpha") < rounds[0].find("beta") && rounds[1].find("beta") < rounds[1].find("alpha"));
        for word in ["swapped", "prompt", "version", " A ", " B "] {
            assert!(!shown.contains(word), "{word}: {shown}");
        }
    }

    #[test]
    fn stopping_early_gives_no_picks() {
        let pairs = [pair("a", "b", false), pair("a", "b", false)];
        assert_eq!(ask(&pairs, &mut "1\nq\n".as_bytes(), &mut Vec::new()).unwrap(), None);
        assert_eq!(ask(&pairs, &mut "1\n".as_bytes(), &mut Vec::new()).unwrap(), None);
    }

    #[test]
    fn an_answer_cannot_write_to_the_terminal() {
        assert_eq!(printable("a\u{1b}[2Jb\r\u{7}\u{202e}c\n\td"), "a[2Jbc\n\td");
    }

    #[test]
    fn ollama_is_on_this_computer_unless_its_own_setting_says_otherwise() {
        let url = |h| address("OLLAMA_HOST", h, "11434", false).unwrap();
        assert_eq!(url(""), "http://127.0.0.1:11434");
        assert_eq!(url("0.0.0.0"), "http://127.0.0.1:11434");
        assert_eq!(url("0.0.0.0:8080"), "http://127.0.0.1:8080");
        assert_eq!(url("http://box.local:1234/"), "http://box.local:1234");
        assert_eq!(url("[::1]:11434"), "http://[::1]:11434");
        assert_eq!(url("https://box.example"), "https://box.example:443");
        for bad in ["ftp://box", "a b", "user@host:1", "box:port", "box/path"] {
            assert!(address("OLLAMA_HOST", bad, "11434", false).is_err(), "{bad}");
        }
        for here in ["http://127.0.0.1:11434", "http://[::1]:1", "http://localhost:1/v1"] {
            assert!(is_this_computer(here), "{here}");
        }
        for away in ["http://box.local:1234", "http://127.0.0.1.evil.com:1", "http://box:1/127.0.0.1", "http://192.168.1.5:1234/v1"] {
            assert!(!is_this_computer(away), "{away}");
        }
    }

    #[test]
    fn a_model_is_named_by_its_app_its_address_or_a_program() {
        let at = |m, u| match Model::parse(m, u, None) {
            Ok(Model::Api { url, .. } | Model::Ollama { url, .. }) => url,
            other => panic!("{m}: {other:?}"),
        };
        assert_eq!(at("ollama:llama3.2:1b", None), "http://127.0.0.1:11434");
        assert_eq!(at("lmstudio:qwen/qwen3-4b", None), "http://127.0.0.1:1234/v1");
        assert_eq!(at("llamacpp:x", None), "http://127.0.0.1:8080/v1");
        assert_eq!(at("jan:x", Some("127.0.0.1:9999/v1/")), "http://127.0.0.1:9999/v1");
        assert_eq!(at("vllm:x", None), "http://127.0.0.1:8000/v1");
        assert_eq!(at("api:x", Some("http://localhost:5001/v1")), "http://localhost:5001/v1");
        for (m, u) in [("gpt", None), ("ollama:", None), ("ollama:a b", None), ("other:x", None), ("api:x", None), ("ollama:x", Some("http://a")), ("program:", None), ("program:cat", Some("http://a")), ("api:x", Some("http://a/v1?k=1")), ("api:x", Some("http://me@a/v1"))] {
            assert!(Model::parse(m, u, None).is_err(), "{m} {u:?}");
        }
        assert_eq!(Model::parse("program:/usr/bin/llm --key abc", None, None).unwrap().label(), "program:llm");
    }

    /// Answers every request with the next reply, and the last one from then on; keeps what it got.
    fn stand_in(replies: &'static [(&'static str, &'static str)]) -> (String, std::sync::Arc<std::sync::Mutex<Vec<String>>>) {
        use std::io::BufReader;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let got = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let kept = got.clone();
        std::thread::spawn(move || {
            for (n, stream) in listener.incoming().enumerate() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let (mut all, mut length) = (String::new(), 0);
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    if let Some(l) = line.to_lowercase().strip_prefix("content-length:") {
                        length = l.trim().parse().unwrap();
                    }
                    all += &line;
                }
                let mut body = vec![0; length];
                let _ = reader.read_exact(&mut body);
                kept.lock().unwrap().push(all + &String::from_utf8_lossy(&body));
                let (status, reply) = replies[n.min(replies.len() - 1)];
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
            }
        });
        (url, got)
    }

    #[test]
    fn what_a_server_does_instead_of_answering_is_told_in_words() {
        let ask = |replies| {
            let (url, got) = stand_in(replies);
            let model = Model::parse("lmstudio:tiny", Some(&format!("{url}/v1")), None).unwrap();
            (model.check(false).and_then(|_| model.answer("the prompt")), got)
        };
        for (reply, says) in [
            (("200 OK", r#"{"choices":[{"message":{"content":"half an ans"},"finish_reason":"length"}]}"#), "cut off"),
            (("200 OK", r#"{"choices":[{"message":{"content":null},"finish_reason":"content_filter"}]}"#), "content filter"),
            (("200 OK", r#"{"choices":[{"message":{"content":null,"refusal":"I will not"},"finish_reason":"stop"}]}"#), "refused: I will not"),
            (("200 OK", r#"{"choices":[{"message":{"content":""},"finish_reason":"stop"}]}"#), "empty answer"),
            (("200 OK", r#"{"hello":1}"#), "does not have the OpenAI-style chat API"),
            (("404 Not Found", r#"{"error":{"message":"no model tiny"}}"#), "no model tiny"),
            (("502 Bad Gateway", "<html>"), "status 502"),
        ] {
            let (said, got) = ask(Box::leak(Box::new([reply])));
            assert!(said.clone().unwrap_err().contains(says), "{says}: {said:?}");
            assert_eq!(got.lock().unwrap().len(), 2, "the list of models, then the prompt");
        }
    }

    /// The service as it is, but at the stand-in's address.
    fn ask_service(kind: &str, replies: &'static [(&'static str, &'static str)]) -> (Result<String, String>, Vec<String>) {
        let (at, got) = stand_in(replies);
        let mut model = Model::parse(&format!("{kind}:big"), None, None).unwrap();
        model.unlock(|_| Ok(Some("sk-planted-key".into())), |_| None).unwrap();
        if let Model::Api { url, .. } = &mut model {
            *url = at;
        }
        let said = model.answer("the prompt");
        let got = got.lock().unwrap().clone();
        (said, got)
    }

    #[test]
    fn every_service_gets_the_prompt_and_the_key_in_the_form_it_takes() {
        for s in &SERVICES {
            assert!(s.url.starts_with("https://") && !s.url.ends_with('/'));
            let claude = s.kind == "claude";
            let (said, got) = if claude {
                ask_service(s.kind, &[("200 OK", r#"{"content":[{"type":"thinking","thinking":""},{"type":"text","text":"An "},{"type":"text","text":"answer"}],"stop_reason":"end_turn"}"#)])
            } else {
                ask_service(s.kind, &[("200 OK", r#"{"choices":[{"message":{"content":"An answer"},"finish_reason":"stop"}]}"#)])
            };
            assert_eq!(said.as_deref(), Ok("An answer"), "{}", s.kind);
            let (head, sent) = (got[0].to_lowercase(), &got[0]);
            assert!(got.len() == 1 && sent.contains("the prompt") && sent.contains(r#""model":"big""#), "{sent}");
            let (path, key) = if claude { ("post /messages ", "x-api-key: sk-planted-key") } else { ("post /chat/completions ", "authorization: bearer sk-planted-key") };
            assert!(head.starts_with(path) && head.contains(key) && head.contains("anthropic-version: 2026-10-21") == claude, "{head}");
            assert!(!sent.contains("temperature"));
        }
    }

    #[test]
    fn what_a_service_does_instead_of_answering_is_told_in_words_and_never_shows_the_key() {
        let says = |kind, replies, words: &str, requests| {
            let (said, got) = ask_service(kind, replies);
            let said = said.unwrap_err();
            assert!(said.contains(words) && !said.contains("sk-planted-key") && got.len() == requests, "{kind}: {said} ({})", got.len());
        };
        says("claude", &[("200 OK", r#"{"content":[],"stop_reason":"refusal"}"#)], "refused to answer", 1);
        says("claude", &[("200 OK", r#"{"content":[{"type":"text","text":"half"}],"stop_reason":"max_tokens"}"#)], "cut off", 1);
        says("claude", &[("404 Not Found", r#"{"type":"error","error":{"type":"not_found_error","message":"model: big"}}"#)], "Claude refused: model: big", 1);
        says("openai", &[("401 Unauthorized", r#"{"error":{"message":"Incorrect API key provided: sk-planted-key."}}"#)], "did not accept the key", 1);
        says("mistral", &[("401 Unauthorized", r#"{"detail":"Unauthorized"}"#)], "did not accept the key: Unauthorized", 1);
        says("gemini", &[("400 Bad Request", r#"[{"error":{"code":400,"message":"bad model"}}]"#)], "bad model", 1);
        says("openai", &[("403 Forbidden", r#"{"error":{"message":"the budget is spent"}}"#)], "OpenAI refused: the budget is spent", 1);
        // A service that passes requests on: the reason behind its own words, and half an answer.
        let behind = r#"{"error":{"message":"Provider returned error","code":400,"metadata":{"raw":"bad size for sk-planted-key","provider_name":"Some Host"}}}"#;
        says("openrouter", Box::leak(Box::new([("400 Bad Request", behind)])), "Provider returned error (from Some Host; bad size for (your key); status 400)", 1);
        let half = r#"{"choices":[{"message":{"content":"half an ans"},"finish_reason":"error","error":{"code":502,"message":"gone","metadata":{"error_type":"provider_unavailable"}}}]}"#;
        says("openrouter", Box::leak(Box::new([("200 OK", half)])), "broke off an answer, so nothing can be compared: gone (provider_unavailable; status 502)", 1);
        says("openrouter", &[("200 OK", r#"{"choices":[{"message":{"content":"half an ans"},"finish_reason":"error"}]}"#)], "broke off an answer", 1);
        says("groq", &[("302 Found\r\nLocation: http://127.0.0.1:1/", "")], "status 302", 1);
        // Busy for a moment is waited out; busy for longer is said.
        let (busy, good) = (("429 Too Many Requests\r\nRetry-After: 0", r#"{"error":{"message":"slow down"}}"#), ("200 OK", r#"{"choices":[{"message":{"content":"An answer"}}]}"#));
        says("xai", Box::leak(Box::new([busy])), "slow down", 3);
        let (said, got) = ask_service("xai", Box::leak(Box::new([busy, good])));
        assert_eq!((said.as_deref(), got.len()), (Ok("An answer"), 2));
        let busy_behind = ("200 OK\r\nRetry-After: 0", r#"{"error":{"code":429,"message":"Provider returned error"}}"#);
        let (said, got) = ask_service("openrouter", Box::leak(Box::new([busy_behind, good])));
        assert_eq!((said.as_deref(), got.len()), (Ok("An answer"), 2));
    }

    #[test]
    fn a_key_goes_only_where_it_was_saved_for() {
        let asked = std::cell::RefCell::new(Vec::new());
        let unlock = |given: &str, url, saved: Result<Option<String>, String>, variable: Option<&str>| {
            let mut m = Model::parse(given, url, None).unwrap();
            let from = m.unlock(|n| { asked.borrow_mut().push(n.to_string()); saved.clone() }, |_| variable.map(String::from));
            (m, from)
        };
        assert_eq!(unlock("claude:x", None, Ok(Some("k".into())), Some("other")).1, Ok(Some("the key in the system keychain".into())));
        assert_eq!(unlock("openai:x", None, Ok(None), Some("k")).1, Ok(Some("the key in OPENAI_API_KEY".into())));
        assert_eq!(unlock("openai:x", None, Err("no keychain".into()), Some("k")).1, Ok(Some("the key in OPENAI_API_KEY".into())));
        assert!(unlock("openai:x", None, Ok(None), None).1.unwrap_err().contains("key set openai"));
        assert_eq!(unlock("openai:x", None, Err("no keychain".into()), None).1, Err("no keychain".into()));
        assert_eq!(unlock("api:x", Some("https://box.example/v1"), Ok(None), Some("k")).1, Ok(None));
        assert_eq!(asked.borrow().last().unwrap(), "box.example:443");
        let (m, _) = unlock("api:x", Some("http://box.example/v1"), Ok(Some("sk-secret".into())), None);
        assert!(m.check(true).unwrap_err().contains("unencrypted") && !format!("{m:?}").contains("sk-secret"));
        assert!(Model::parse("claude:x", Some("https://box.example"), None).is_err());
    }

    #[test]
    fn an_answer_is_kept_as_a_terminal_would_show_it() {
        for (given, shown) in [
            ("due to a double b\u{1b}[1D\u{1b}[K\nbooking", "due to a double \nbooking"),
            ("schedule\u{1b}[8D\u{1b}[K\nschedule.\r\nend", "\nschedule.\nend"),
            ("loading 10%\rloading 90%\r\u{1b}[2KDone \u{1b}[1;32mok\u{1b}[0m", "Done ok"),
            ("a\n\u{1b}[9Db é\u{1b}[", "a\nb é"),
            ("plain\ttext [1D stays", "plain\ttext [1D stays"),
        ] {
            assert_eq!(as_shown(given), shown);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_program_gets_the_prompt_as_it_is_and_every_failure_is_told_in_words() {
        let words = |w: &[&str]| w.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let sh = |script: &str, wait| run(&words(&["sh", "-c", script]), "$(id) `id` \"q\" é\n", Duration::from_millis(wait));
        assert_eq!(run(&words(&["cat"]), "$(id) `id` \"q\" é\n", LONGEST_WAIT).unwrap(), "$(id) `id` \"q\" é\n");
        assert_eq!(run(&words(&["echo", "$HOME;", "id"]), "", LONGEST_WAIT).unwrap(), "$HOME; id\n");
        // More than a pipe holds, both ways, from a program that prints first.
        let long = "x".repeat(300_000);
        assert_eq!(run(&words(&["cat"]), &long, LONGEST_WAIT).unwrap(), long);
        assert_eq!(sh("head -c 300000 /dev/zero | tr '\\0' y; cat >/dev/null", 20_000).unwrap().len(), 300_000);
        assert_eq!(sh("echo ok", 20_000).unwrap(), "ok\n", "a program may leave the prompt unread");
        assert!(sh("echo first >&2; echo 'no such model' >&2; exit 3", 20_000).unwrap_err().ends_with("failed: no such model"));
        assert!(sh("printf '\\377'", 20_000).unwrap_err().contains("not text"));
        assert!(sh("head -c 5000000 /dev/zero", 20_000).unwrap_err().contains("too long"));
        assert!(run(&words(&["no-such-program-here"]), "", LONGEST_WAIT).unwrap_err().contains("no program called"));
        let began = Instant::now();
        assert!(sh("sleep 20", 300).unwrap_err().contains("did not finish"));
        assert!(began.elapsed() < Duration::from_secs(5));
        assert!(Model::Program(words(&["true"])).answer("p").unwrap_err().contains("empty answer"));
    }
}
