//! A pretend ComfyUI on a local port.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use super::*;

#[derive(Clone, Copy, PartialEq)]
enum Mood {
    /// Draws the picture.
    Works,
    /// Refuses the job.
    Refuses,
    /// Runs out of memory.
    Fails,
    /// Goes away in the middle of the job.
    Dies,
    /// Never finishes.
    Hangs,
    /// Keeps the job as running and says nothing more.
    Silent,
}

fn reply(stream: &mut TcpStream, status: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
}

fn serve(mut stream: TcpStream, mood: Mood, dead: Arc<AtomicBool>, interrupted: Arc<AtomicBool>) {
    let mut peek = [0u8; 8];
    if stream.peek(&mut peek).is_err() || dead.load(Ordering::SeqCst) {
        return;
    }
    let mut first = [0u8; 64];
    let n = stream.peek(&mut first).unwrap_or(0);
    if String::from_utf8_lossy(&first[..n]).starts_with("GET /ws") {
        let Ok(mut socket) = tungstenite::accept(stream) else {
            return;
        };
        thread::sleep(Duration::from_millis(150));
        let send = |socket: &mut WebSocket<TcpStream>, value: Value| {
            let _ = socket.send(Message::text(value.to_string()));
        };
        send(
            &mut socket,
            json!({"type":"executing","data":{"prompt_id":"job-1","node":"sample"}}),
        );
        send(
            &mut socket,
            json!({"type":"progress","data":{"prompt_id":"job-1","node":"sample","value":2,"max":4}}),
        );
        send(
            &mut socket,
            json!({"type":"progress","data":{"prompt_id":"other","value":9,"max":9}}),
        );
        thread::sleep(Duration::from_millis(150));
        match mood {
            Mood::Dies => dead.store(true, Ordering::SeqCst),
            Mood::Hangs | Mood::Silent => thread::sleep(Duration::from_secs(5)),
            _ => send(
                &mut socket,
                json!({"type":"execution_success","data":{"prompt_id":"job-1"}}),
            ),
        }
        return;
    }
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    let mut length = 0;
    loop {
        let mut header = String::new();
        reader.read_line(&mut header).unwrap();
        if header.trim().is_empty() {
            break;
        }
        if let Some(value) = header.to_ascii_lowercase().strip_prefix("content-length:") {
            length = value.trim().parse().unwrap();
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    let stopped = interrupted.load(Ordering::SeqCst);
    match line.split_whitespace().nth(1).unwrap_or("") {
        "/prompt" if mood == Mood::Refuses => reply(
            &mut stream,
            "400 Bad Request",
            br#"{"error":{"type":"prompt_outputs_failed_validation"},"node_errors":{"unet":{"errors":[{"type":"value_not_in_list"}]}}}"#,
        ),
        "/prompt" => reply(&mut stream, "200 OK", br#"{"prompt_id":"job-1"}"#),
        "/history/job-1" if mood == Mood::Fails => reply(
            &mut stream,
            "200 OK",
            br#"{"job-1":{"status":{"status_str":"error","messages":[["execution_error",{"exception_message":"CUDA out of memory "}]]},"outputs":{}}}"#,
        ),
        "/history/job-1" if mood == Mood::Works => reply(
            &mut stream,
            "200 OK",
            br#"{"job-1":{"status":{"status_str":"success"},"outputs":{"save":{"images":[{"filename":"a b.png","subfolder":"alisketra","type":"output"}]}}}}"#,
        ),
        "/history/job-1" => reply(&mut stream, "200 OK", b"{}"),
        "/queue" if !stopped && matches!(mood, Mood::Hangs | Mood::Silent) => {
            reply(&mut stream, "200 OK", br#"{"queue_running":[[1,"job-1"]],"queue_pending":[]}"#)
        }
        "/queue" => reply(&mut stream, "200 OK", br#"{"queue_running":[],"queue_pending":[]}"#),
        "/interrupt" => {
            interrupted.store(true, Ordering::SeqCst);
            reply(&mut stream, "200 OK", b"")
        }
        path if path.starts_with("/view?") => {
            reply(&mut stream, "200 OK", path.as_bytes())
        }
        "/upload/image" => reply(&mut stream, "200 OK", br#"{"name":"stored.png","subfolder":""}"#),
        "/system_stats" => reply(&mut stream, "200 OK", br#"{"system":{}}"#),
        _ => reply(&mut stream, "404 Not Found", b"{}"),
    }
}

fn pretend(mood: Mood) -> Address {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let address = Address {
        socket: listener.local_addr().unwrap(),
    };
    let dead = Arc::new(AtomicBool::new(false));
    let interrupted = Arc::new(AtomicBool::new(false));
    thread::spawn(move || {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(20) {
            if dead.load(Ordering::SeqCst) {
                return; // the listener closes: connections are refused from now on
            }
            match listener.accept() {
                Ok((stream, _)) => {
                    stream.set_nonblocking(false).unwrap();
                    let (dead, interrupted) = (dead.clone(), interrupted.clone());
                    thread::spawn(move || serve(stream, mood, dead, interrupted));
                }
                Err(_) => thread::sleep(Duration::from_millis(10)),
            }
        }
    });
    address
}

fn attempt(mood: Mood) -> (Result<Vec<Output>>, Vec<Event>) {
    let events = Mutex::new(Vec::new());
    let result = run(
        &pretend(mood),
        &json!({}),
        "job-1",
        &Cancels::default(),
        |e| events.lock().unwrap().push(e),
    );
    (result, events.into_inner().unwrap())
}

#[test]
fn only_this_computer_can_be_addressed() {
    for good in [
        "127.0.0.1:8188",
        "localhost",
        " http://127.0.0.1:8188/ ",
        "[::1]:9000",
        "::1",
    ] {
        assert!(Address::parse(good).is_ok(), "{good}");
    }
    assert_eq!(Address::parse("127.0.0.1").unwrap().socket.port(), 8188);
    for bad in [
        "",
        "192.168.1.20:8188",
        "8.8.8.8",
        "example.com:80",
        "0.0.0.0:8188",
        "https://127.0.0.1:8188",
        "127.0.0.1:8188/api",
        "user@127.0.0.1",
        "127.0.0.1:0",
        "127.0.0.1:99999",
    ] {
        assert_eq!(Address::parse(bad).unwrap_err().kind, "setup", "{bad}");
    }
}

#[test]
fn only_the_apps_own_requests_pass() {
    let address = pretend(Mood::Works);
    assert!(get(&address, "/system_stats").is_ok());
    for path in [
        "/view?filename=x",
        "/object_info/../x",
        "/history/a/b",
        "/userdata",
        "/prompt",
    ] {
        assert!(get(&address, path).is_err(), "{path}");
    }
    assert!(post(&address, "/upload/image", &json!({})).is_err());
}

#[test]
fn a_job_reports_progress_and_returns_its_pictures() {
    let (result, events) = attempt(Mood::Works);
    let outputs = result.unwrap();
    assert_eq!(outputs[0].filename, "a b.png");
    assert!(events
        .iter()
        .any(|e| e.kind == "progress" && e.value == Some(2) && e.max == Some(4)));
    assert!(
        events.iter().all(|e| e.value != Some(9)),
        "other jobs are not reported"
    );
}

#[test]
fn a_refused_job_says_why() {
    let failure = attempt(Mood::Refuses).0.unwrap_err();
    assert_eq!(failure.kind, "rejected");
    assert!(failure.detail.to_string().contains("value_not_in_list"));
}

#[test]
fn a_failed_job_carries_comfyuis_words() {
    let failure = attempt(Mood::Fails).0.unwrap_err();
    assert_eq!(
        (failure.kind, failure.message.as_str()),
        ("failed", "CUDA out of memory")
    );
}

#[test]
fn comfyui_stopping_in_the_middle_is_reported() {
    let started = Instant::now();
    assert_eq!(attempt(Mood::Dies).0.unwrap_err().kind, "unreachable");
    assert!(started.elapsed() < Duration::from_secs(15));
}

#[test]
fn a_comfyui_that_goes_silent_counts_as_hung() {
    let address = pretend(Mood::Silent);
    let started = Instant::now();
    let result = follow(
        &address,
        &json!({}),
        "job-1",
        &Cancels::default(),
        Duration::from_secs(1),
        |_| {},
    );
    assert_eq!(result.unwrap_err().kind, "unreachable");
    assert!(started.elapsed() < Duration::from_secs(4));
}

#[test]
fn nobody_listening_is_unreachable() {
    let free = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let address = Address { socket: free };
    let result = run(&address, &json!({}), "job-1", &Cancels::default(), |_| {});
    assert_eq!(result.unwrap_err().kind, "unreachable");
}

#[test]
fn a_running_job_can_be_cancelled() {
    let address = pretend(Mood::Hangs);
    let cancels = Arc::new(Cancels::default());
    let (other, there) = (cancels.clone(), address.clone());
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(500));
        other.cancel(&there, "job-1");
    });
    let started = Instant::now();
    let result = run(&address, &json!({}), "job-1", &cancels, |_| {});
    assert_eq!(result.unwrap_err().kind, "cancelled");
    assert!(started.elapsed() < Duration::from_secs(10));
    assert!(!cancels.wanted("job-1"), "forgotten once the job has ended");
}

#[test]
fn pictures_are_uploaded_and_fetched() {
    let address = pretend(Mood::Works);
    assert_eq!(
        upload(&address, "alisketra_a.png", b"png").unwrap(),
        "stored.png"
    );
    assert!(upload(&address, "../a.png", b"png").is_err());
    let path = view(
        &address,
        &Output {
            filename: "a b&c.png".into(),
            subfolder: "".into(),
            kind: "output".into(),
        },
    )
    .unwrap();
    assert_eq!(
        String::from_utf8(path).unwrap(),
        "/view?filename=a%20b%26c%2Epng&subfolder=&type=output"
    );
}
