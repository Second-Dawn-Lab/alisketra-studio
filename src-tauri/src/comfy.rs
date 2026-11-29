//! Talking to ComfyUI. This is the app's only network traffic, and it never leaves the computer: the address must be
//! a loopback address (127.x.x.x, ::1 or localhost). The web view cannot reach ComfyUI itself.

use std::collections::HashSet;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tungstenite::{Message, WebSocket};

const CONNECT: Duration = Duration::from_secs(3);
/// ComfyUI can be slow to answer while it loads a model.
const ANSWER: Duration = Duration::from_secs(20);
/// One picture takes a minute or two here; slower machines need much longer, a dead job must still end.
const JOB_LIMIT: Duration = Duration::from_secs(45 * 60);
/// How long a running job may say nothing at all before ComfyUI counts as hung. Loading the models takes minutes.
const SILENCE: Duration = Duration::from_secs(10 * 60);
/// How often in a row a ComfyUI that still accepts connections may fail to answer before it counts as hung.
const MISSES: u32 = 4;
/// The largest picture the app takes from ComfyUI.
const MAX_PICTURE: u64 = 100 * 1024 * 1024;

/// What went wrong, for the front end to turn into a sentence (see `TransportFailure` in src/data/engines/comfy).
#[derive(Debug, Clone, Serialize)]
pub struct Failure {
    pub kind: &'static str,
    pub message: String,
    pub detail: Value,
}

impl Failure {
    fn new(kind: &'static str, message: impl Into<String>) -> Self {
        Failure {
            kind,
            message: message.into(),
            detail: Value::Null,
        }
    }
    pub fn setup(message: impl Into<String>) -> Self {
        Self::new("setup", message)
    }
    pub fn failed(message: impl Into<String>) -> Self {
        Self::new("failed", message)
    }
    fn unreachable(error: impl std::fmt::Display) -> Self {
        Self::new("unreachable", error.to_string())
    }
    fn cancelled() -> Self {
        Self::new("cancelled", "cancelled")
    }
}

pub type Result<T> = std::result::Result<T, Failure>;

/// A checked local address.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Address {
    pub socket: SocketAddr,
}

impl Address {
    /// Accepts "127.0.0.1:8188", "localhost", "http://[::1]:8188/" and the like; refuses everything else.
    pub fn parse(text: &str) -> Result<Address> {
        let text = text.trim();
        let refused = || {
            Failure::setup(
                "Only a ComfyUI on this computer can be used, with an address like 127.0.0.1:8188.",
            )
        };
        let rest = text.strip_prefix("http://").unwrap_or(text);
        let rest = rest.trim_end_matches('/');
        if rest.is_empty() || rest.contains(['/', '?', '#', '@', ' ']) {
            return Err(refused());
        }
        let (host, port) = match rest.rsplit_once(':') {
            // "::1" alone is an address without a port.
            Some((host, port)) if !host.contains(':') || host.ends_with(']') => {
                (host, port.parse::<u16>().map_err(|_| refused())?)
            }
            _ => (rest, 8188),
        };
        let host = host.trim_start_matches('[').trim_end_matches(']');
        if port == 0 {
            return Err(refused());
        }
        let mut found = (host, port).to_socket_addrs().map_err(|_| refused())?;
        // Every address the name stands for must be this computer; IPv4 is what ComfyUI listens on by default.
        let all: Vec<SocketAddr> = found.by_ref().collect();
        if all.is_empty() || all.iter().any(|a| !a.ip().is_loopback()) {
            return Err(refused());
        }
        let socket = *all.iter().find(|a| a.is_ipv4()).unwrap_or(&all[0]);
        Ok(Address { socket })
    }

    fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.socket)
    }

    /// Whether anything accepts connections there.
    pub fn answers(&self) -> bool {
        TcpStream::connect_timeout(&self.socket, Duration::from_millis(700)).is_ok()
    }
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(CONNECT))
        .timeout_global(Some(ANSWER))
        .http_status_as_error(false)
        // A proxy set for the rest of the computer has no business here.
        .proxy(None)
        .max_redirects(0)
        .build()
        .into()
}

fn read(
    response: std::result::Result<ureq::http::Response<ureq::Body>, ureq::Error>,
) -> Result<(u16, Vec<u8>)> {
    let mut response = response.map_err(Failure::unreachable)?;
    let status = response.status().as_u16();
    let body = response
        .body_mut()
        .with_config()
        .limit(MAX_PICTURE)
        .read_to_vec()
        .map_err(Failure::unreachable)?;
    Ok((status, body))
}

fn checked((status, body): (u16, Vec<u8>)) -> Result<Vec<u8>> {
    if (200..300).contains(&status) {
        return Ok(body);
    }
    let detail: Value = serde_json::from_slice(&body)
        .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&body).into_owned()));
    Err(Failure {
        kind: "rejected",
        message: format!("ComfyUI answered {status}"),
        detail,
    })
}

fn get_bytes(address: &Address, path: &str) -> Result<Vec<u8>> {
    checked(read(agent().get(address.url(path)).call())?)
}

fn post_bytes(address: &Address, path: &str, kind: &str, body: &[u8]) -> Result<Vec<u8>> {
    let request = agent().post(address.url(path)).header("Content-Type", kind);
    checked(read(request.send(body))?)
}

fn parse(body: &[u8]) -> Result<Value> {
    if body.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(body)
        .map_err(|_| Failure::failed("The answer was not what ComfyUI sends."))
}

/// A name that may be put into a request path: a node class or a job id.
fn plain(text: &str) -> bool {
    !text.is_empty()
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// The few things the front end may read.
pub fn get(address: &Address, path: &str) -> Result<Value> {
    let allowed = path == "/system_stats"
        || path == "/queue"
        || ["/object_info/", "/history/"]
            .iter()
            .any(|prefix| path.strip_prefix(prefix).is_some_and(plain));
    if !allowed {
        return Err(Failure::failed("That request is not one the app makes."));
    }
    parse(&get_bytes(address, path)?)
}

/// The few things the front end may send.
pub fn post(address: &Address, path: &str, body: &Value) -> Result<Value> {
    if !["/queue", "/interrupt", "/free"].contains(&path) {
        return Err(Failure::failed("That request is not one the app makes."));
    }
    parse(&post_bytes(
        address,
        path,
        "application/json",
        body.to_string().as_bytes(),
    )?)
}

/// Puts a picture into ComfyUI's input folder and returns the name to load it by.
pub fn upload(address: &Address, name: &str, bytes: &[u8]) -> Result<String> {
    if !crate::paths::is_plain_name(name) {
        return Err(Failure::failed("That picture name cannot be used."));
    }
    let boundary = format!("alisketra-{:x}-{:x}", std::process::id(), bytes.len());
    let mut body = Vec::with_capacity(bytes.len() + 400);
    let head = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue\r\n\
         --{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{name}\"\r\n\
         Content-Type: application/octet-stream\r\n\r\n"
    );
    body.extend_from_slice(head.as_bytes());
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let kind = format!("multipart/form-data; boundary={boundary}");
    let answer = parse(&post_bytes(address, "/upload/image", &kind, &body)?)?;
    let stored = answer["name"]
        .as_str()
        .ok_or_else(|| Failure::failed("ComfyUI did not say where it put the picture."))?;
    Ok(match answer["subfolder"].as_str() {
        Some(folder) if !folder.is_empty() => format!("{folder}/{stored}"),
        _ => stored.to_string(),
    })
}

#[derive(Debug, Clone, Serialize, serde::Deserialize, PartialEq, Eq)]
pub struct Output {
    pub filename: String,
    #[serde(default)]
    pub subfolder: String,
    #[serde(rename = "type", default)]
    pub kind: String,
}

/// The bytes of a finished picture.
pub fn view(address: &Address, output: &Output) -> Result<Vec<u8>> {
    let encode = |text: &str| {
        percent_encoding::utf8_percent_encode(text, percent_encoding::NON_ALPHANUMERIC).to_string()
    };
    get_bytes(
        address,
        &format!(
            "/view?filename={}&subfolder={}&type={}",
            encode(&output.filename),
            encode(&output.subfolder),
            encode(&output.kind)
        ),
    )
}

/// A progress message passed on to the front end.
#[derive(Debug, Clone, Serialize)]
pub struct Event {
    #[serde(rename = "type")]
    pub kind: String,
    pub node: Option<String>,
    pub value: Option<u64>,
    pub max: Option<u64>,
}

/// Jobs the user has cancelled while they run.
#[derive(Default)]
pub struct Cancels(Mutex<HashSet<String>>);

impl Cancels {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashSet<String>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
    fn wanted(&self, id: &str) -> bool {
        self.lock().contains(id)
    }
    fn forget(&self, id: &str) {
        self.lock().remove(id);
    }

    /// Stops a job: out of ComfyUI's queue if it waits there, interrupted if it runs. Other jobs are left alone.
    pub fn cancel(&self, address: &Address, id: &str) {
        self.lock().insert(id.to_string());
        let _ = post(address, "/queue", &json!({ "delete": [id] }));
        let _ = post(address, "/interrupt", &json!({ "prompt_id": id }));
    }
}

/// The finished job in ComfyUI's history, `None` while it has not finished.
fn finished(address: &Address, id: &str) -> Result<Option<Result<Vec<Output>>>> {
    let history = parse(&get_bytes(address, &format!("/history/{id}"))?)?;
    let Some(entry) = history.get(id) else {
        return Ok(None);
    };
    if entry["status"]["status_str"] == "error" {
        let messages = entry["status"]["messages"].as_array();
        let find = |kind: &str| {
            messages.and_then(|m| m.iter().find(|m| m[0] == kind).map(|m| m[1].clone()))
        };
        if find("execution_interrupted").is_some() {
            return Ok(Some(Err(Failure::cancelled())));
        }
        let detail = find("execution_error").unwrap_or_else(|| entry["status"].clone());
        return Ok(Some(Err(Failure {
            kind: "failed",
            message: detail["exception_message"]
                .as_str()
                .unwrap_or("The job failed.")
                .trim()
                .to_string(),
            detail,
        })));
    }
    let mut outputs = Vec::new();
    if let Some(nodes) = entry["outputs"].as_object() {
        for node in nodes.values() {
            for image in node["images"].as_array().into_iter().flatten() {
                if let Ok(output) = serde_json::from_value::<Output>(image.clone()) {
                    outputs.push(output);
                }
            }
        }
    }
    Ok(Some(Ok(outputs)))
}

/// Whether ComfyUI still has the job waiting or running.
fn queued(address: &Address, id: &str) -> Result<bool> {
    let queue = parse(&get_bytes(address, "/queue")?)?;
    Ok(["queue_running", "queue_pending"].iter().any(|list| {
        queue[list]
            .as_array()
            .is_some_and(|jobs| jobs.iter().any(|job| job[1] == id))
    }))
}

fn listen(address: &Address, client: &str) -> Result<WebSocket<TcpStream>> {
    let stream =
        TcpStream::connect_timeout(&address.socket, CONNECT).map_err(Failure::unreachable)?;
    stream
        .set_read_timeout(Some(ANSWER))
        .map_err(Failure::unreachable)?;
    let url = format!("ws://{}/ws?clientId={client}", address.socket);
    let (socket, _) = tungstenite::client(url, stream).map_err(Failure::unreachable)?;
    // From now on a quiet moment returns control, to look for a cancel.
    socket
        .get_ref()
        .set_read_timeout(Some(Duration::from_millis(250)))
        .map_err(Failure::unreachable)?;
    Ok(socket)
}

/// Queues one job and follows it to its end. Returns the pictures it saved.
pub fn run(
    address: &Address,
    graph: &Value,
    id: &str,
    cancels: &Cancels,
    emit: impl Fn(Event),
) -> Result<Vec<Output>> {
    if !plain(id) {
        return Err(Failure::failed("That job id cannot be used."));
    }
    let result = follow(address, graph, id, cancels, SILENCE, emit);
    cancels.forget(id);
    result
}

/// An answer that did not come: a ComfyUI that is gone ends the job at once, one that is only busy gets a few tries.
fn patiently<T>(address: &Address, misses: &mut u32, answer: Result<T>) -> Result<Option<T>> {
    match answer {
        Ok(value) => {
            *misses = 0;
            Ok(Some(value))
        }
        Err(failure)
            if failure.kind == "unreachable" && *misses + 1 < MISSES && address.answers() =>
        {
            *misses += 1;
            Ok(None)
        }
        Err(failure) => Err(failure),
    }
}

fn follow(
    address: &Address,
    graph: &Value,
    id: &str,
    cancels: &Cancels,
    silence: Duration,
    emit: impl Fn(Event),
) -> Result<Vec<Output>> {
    // Listening starts before the job does, so no message is missed.
    let mut socket = listen(address, id)?;
    if cancels.wanted(id) {
        return Err(Failure::cancelled());
    }
    let body = json!({ "prompt": graph, "client_id": id, "prompt_id": id });
    let answer = parse(&post_bytes(
        address,
        "/prompt",
        "application/json",
        body.to_string().as_bytes(),
    )?)?;
    // Older versions choose the id themselves.
    let prompt = answer["prompt_id"].as_str().unwrap_or(id).to_string();

    let started = Instant::now();
    let mut looked = Instant::now();
    let mut gone = 0;
    let mut misses = 0;
    // When ComfyUI last said anything.
    let mut heard = Instant::now();
    let mut listening = true;
    let mut cancel_sent: Option<Instant> = None;
    loop {
        if cancels.wanted(id) {
            let since = *cancel_sent.get_or_insert_with(|| {
                cancels.cancel(address, &prompt);
                Instant::now()
            });
            // ComfyUI stops at the next step; if it cannot say so, the app moves on anyway.
            if since.elapsed() > Duration::from_secs(15) || !queued(address, &prompt)? {
                return Err(Failure::cancelled());
            }
        }

        let mut look = false;
        if listening {
            let message = socket.read();
            if message.is_ok() {
                heard = Instant::now();
            }
            match message {
                Ok(Message::Text(text)) => {
                    let message: Value = serde_json::from_str(text.as_str()).unwrap_or(Value::Null);
                    let data = &message["data"];
                    if data["prompt_id"].as_str() == Some(prompt.as_str()) {
                        let kind = message["type"].as_str().unwrap_or_default();
                        emit(Event {
                            kind: kind.to_string(),
                            node: data["node"].as_str().map(String::from),
                            value: data["value"].as_u64(),
                            max: data["max"].as_u64(),
                        });
                        look = matches!(
                            kind,
                            "execution_success" | "execution_error" | "execution_interrupted"
                        ) || (kind == "executing" && data["node"].is_null());
                    }
                }
                Ok(Message::Close(_)) => listening = false,
                Ok(_) => {}
                Err(tungstenite::Error::Io(e))
                    if matches!(
                        e.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) => {}
                // The connection is gone: the next look tells whether ComfyUI is.
                Err(_) => {
                    listening = false;
                    look = true;
                }
            }
        } else {
            thread::sleep(Duration::from_millis(250));
        }

        if look || looked.elapsed() > Duration::from_secs(2) {
            looked = Instant::now();
            // An error here means ComfyUI stopped answering: the job is over.
            let Some(done) = patiently(address, &mut misses, finished(address, &prompt))? else {
                continue;
            };
            if let Some(result) = done {
                return result;
            }
            let Some(waiting) = patiently(address, &mut misses, queued(address, &prompt))? else {
                continue;
            };
            if waiting {
                gone = 0;
                if !listening {
                    // Without messages the job can still be followed through the history.
                    if let Ok(again) = listen(address, id) {
                        socket = again;
                        listening = true;
                    }
                }
            } else {
                // Neither waiting nor finished: removed by someone else, or ComfyUI was restarted.
                gone += 1;
                if gone >= 3 {
                    return finished(address, &prompt)?.unwrap_or_else(|| {
                        Err(Failure::unreachable("ComfyUI no longer knows the job."))
                    });
                }
                thread::sleep(Duration::from_millis(300));
                looked = Instant::now() - Duration::from_secs(3);
            }
        }
        if heard.elapsed() > silence {
            return Err(Failure::unreachable("ComfyUI stopped responding."));
        }
        if started.elapsed() > JOB_LIMIT {
            cancels.cancel(address, &prompt);
            return Err(Failure::failed("The picture took too long."));
        }
    }
}

#[cfg(test)]
mod tests;
