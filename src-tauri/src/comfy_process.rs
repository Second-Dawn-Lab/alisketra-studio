//! What runs on this computer, as far as the app needs to know: who listens on a port, what a process is, and ending
//! it. Done with the system's own tools, so that no further library is needed.

use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

/// A running program.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Process {
    /// The path of its program file; may be empty where the system does not say.
    pub program: String,
    /// Its command line.
    pub command: String,
}

/// A helper program, run without a console window flashing up.
pub fn quiet(program: &str) -> Command {
    let mut command = Command::new(program);
    command.stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn output(command: &mut Command) -> Option<String> {
    let output = command.output().ok()?;
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// The process listening on `port`, from the lines of `netstat -ano`. A listening socket is told by its empty other
/// side, because the word for its state differs between languages. `ip` is preferred over other local addresses.
pub fn listener_in_netstat(text: &str, ip: &str, port: u16) -> Option<u32> {
    let mut other = None;
    for line in text.lines() {
        let fields: Vec<&str> = line.split_whitespace().collect();
        let [protocol, local, remote, .., pid] = fields[..] else {
            continue;
        };
        if protocol != "TCP" || (remote != "0.0.0.0:0" && remote != "[::]:0") {
            continue;
        }
        let Some((host, found)) = local.rsplit_once(':') else {
            continue;
        };
        let Ok(pid) = pid.parse::<u32>() else {
            continue;
        };
        if found.parse() != Ok(port) || pid == 0 {
            continue;
        }
        let host = host.trim_start_matches('[').trim_end_matches(']');
        if host == ip {
            return Some(pid);
        }
        // Listening on every address takes in ours.
        if host == "0.0.0.0" || host == "::" {
            other = Some(pid);
        }
    }
    other
}

/// The process listening on this computer's `port`.
pub fn listener(ip: &str, port: u16) -> Option<u32> {
    #[cfg(windows)]
    {
        let text = output(quiet("netstat").arg("-ano"))?;
        listener_in_netstat(&text, ip, port)
    }
    #[cfg(not(windows))]
    {
        let _ = ip;
        let text =
            output(quiet("lsof").args(["-nP", &format!("-iTCP:{port}"), "-sTCP:LISTEN", "-t"]))?;
        text.lines().find_map(|line| line.trim().parse().ok())
    }
}

/// What the process with this number is; `None` if there is none (or the system will not say).
pub fn process(pid: u32) -> Option<Process> {
    #[cfg(windows)]
    {
        let script = format!(
            "[Console]::OutputEncoding = [Text.Encoding]::UTF8; \
             $p = Get-CimInstance Win32_Process -Filter 'ProcessId={pid}'; \
             if ($p) {{ '>' + $p.ExecutablePath; '>' + $p.CommandLine }}"
        );
        let text = output(quiet("powershell").args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &script,
        ]))?;
        let mut lines = text.lines().filter_map(|line| line.strip_prefix('>'));
        let program = lines.next()?.to_string();
        let command = lines.next().unwrap_or_default().to_string();
        Some(Process { program, command })
    }
    #[cfg(not(windows))]
    {
        let ask = |field: &str| {
            output(quiet("ps").args(["-ww", "-p", &pid.to_string(), "-o", field]))
                .map(|text| text.trim().to_string())
                .filter(|text| !text.is_empty())
        };
        Some(Process {
            command: ask("command=")?,
            program: ask("comm=").unwrap_or_default(),
        })
    }
}

/// Whether a process with this number is running.
pub fn running(pid: u32) -> bool {
    #[cfg(windows)]
    {
        output(quiet("tasklist").args(["/FI", &format!("PID eq {pid}"), "/FO", "CSV", "/NH"]))
            .is_some_and(|text| text.contains(&format!("\"{pid}\"")))
    }
    #[cfg(not(windows))]
    {
        quiet("kill")
            .args(["-0", &pid.to_string()])
            .output()
            .is_ok_and(|o| o.status.success())
    }
}

/// Ends a process and what it started. `firmly`: without letting it object.
pub fn end(pid: u32, firmly: bool) {
    #[cfg(windows)]
    {
        // Windows has no gentle way for a program without a window.
        let _ = firmly;
        let _ = quiet("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output();
    }
    #[cfg(not(windows))]
    {
        let signal = if firmly { "-KILL" } else { "-TERM" };
        // The negative number is the whole process group (ComfyUI is started as the leader of one); the plain one
        // covers a ComfyUI that someone else started.
        let _ = quiet("kill")
            .args([signal, "--", &format!("-{pid}")])
            .output();
        let _ = quiet("kill").args([signal, &pid.to_string()]).output();
    }
}

/// Ends processes and waits until they are gone. Freeing the models' memory can take a while. Returns whether they
/// all are.
pub fn end_all(pids: &[u32], mut gone: impl FnMut(u32) -> bool) -> bool {
    for &pid in pids {
        end(pid, false);
    }
    let started = Instant::now();
    let mut firmly = false;
    loop {
        if pids.iter().all(|&pid| gone(pid)) {
            return true;
        }
        let waited = started.elapsed();
        if !firmly && waited > Duration::from_secs(8) {
            firmly = true;
            for &pid in pids {
                end(pid, true);
            }
        }
        if waited > Duration::from_secs(60) {
            return false;
        }
        thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NETSTAT: &str = "
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1184
  TCP    127.0.0.1:8188         127.0.0.1:50112        ESTABLISHED     4000
  TCP    127.0.0.1:8188         0.0.0.0:0              ABHÖREN         30600
  TCP    127.0.0.1:50112        127.0.0.1:8188         ESTABLISHED     500
  TCP    0.0.0.0:9000           0.0.0.0:0              LISTENING       77
  TCP    [::1]:9100             [::]:0                 LISTENING       88
  UDP    127.0.0.1:8189         *:*                                    9
";

    #[test]
    fn the_listener_of_a_port_is_read_from_netstat() {
        let find = |ip, port| listener_in_netstat(NETSTAT, ip, port);
        assert_eq!(find("127.0.0.1", 8188), Some(30600));
        assert_eq!(find("127.0.0.1", 9000), Some(77));
        assert_eq!(find("::1", 9100), Some(88));
        assert_eq!(find("127.0.0.1", 9100), None);
        assert_eq!(find("127.0.0.1", 8189), None);
        assert_eq!(find("127.0.0.1", 50112), None);
    }

    #[test]
    fn this_computers_processes_can_be_asked_about() {
        let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = socket.local_addr().unwrap().port();
        let me = std::process::id();
        assert_eq!(listener("127.0.0.1", port), Some(me));
        assert!(running(me));
        let found = process(me).unwrap();
        assert!(found.command.contains("alisketra"), "{found:?}");
        drop(socket);
        assert_eq!(listener("127.0.0.1", port), None);
    }

    #[test]
    fn a_process_is_ended_and_gone() {
        let mut child = if cfg!(windows) {
            quiet("ping")
                .args(["-n", "30", "127.0.0.1"])
                .stdout(Stdio::null())
                .spawn()
        } else {
            quiet("sleep").arg("30").spawn()
        }
        .unwrap();
        let pid = child.id();
        assert!(running(pid));
        assert!(end_all(&[pid], |_| !matches!(child.try_wait(), Ok(None))));
    }
}
