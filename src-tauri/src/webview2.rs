use crate::process_win::hide_console;
use std::io::copy;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

const INSTALLER_NAME: &str = "MicrosoftEdgeWebView2RuntimeInstallerX64.exe";
const BOOTSTRAPPER_NAME: &str = "MicrosoftEdgeWebview2Setup.exe";
const BOOTSTRAPPER_URL: &str = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
const CLIENT_GUID: &str = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";

/// Ensure WebView2 exists before the app window is created.
/// Prefer silent local/offline install; if missing, download bootstrapper and install
/// without asking the user to run anything manually.
pub fn ensure_webview2() {
    if webview2_available() {
        return;
    }

    if let Some(installer) = find_installer() {
        if run_installer(&installer) {
            return;
        }
    }

    if let Some(bootstrapper) = download_bootstrapper() {
        if run_installer(&bootstrapper) {
            return;
        }
    }
}

fn run_installer(path: &Path) -> bool {
    let mut cmd = Command::new(path);
    // Evergreen bootstrapper / offline installer both accept these flags.
    cmd.args(["/silent", "/install"])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hide_console(&mut cmd);
    let status = cmd.status();
    matches!(status, Ok(s) if s.success()) || webview2_available()
}

fn download_bootstrapper() -> Option<PathBuf> {
    let dest = std::env::temp_dir().join(BOOTSTRAPPER_NAME);
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(180))
        .build();
    let response = agent.get(BOOTSTRAPPER_URL).call().ok()?;
    let mut reader = response.into_reader();
    let mut file = std::fs::File::create(&dest).ok()?;
    copy(&mut reader, &mut file).ok()?;
    drop(file);
    if dest.is_file() {
        Some(dest)
    } else {
        None
    }
}

fn webview2_available() -> bool {
    let keys = [
        format!(r"HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{CLIENT_GUID}"),
        format!(r"HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\{CLIENT_GUID}"),
        format!(r"HKCU\SOFTWARE\Microsoft\EdgeUpdate\Clients\{CLIENT_GUID}"),
    ];
    for key in keys {
        let mut cmd = Command::new("reg");
        cmd.args(["query", &key, "/v", "pv"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        hide_console(&mut cmd);
        let Ok(output) = cmd.output() else {
            continue;
        };
        if !output.status.success() {
            continue;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            if !line.contains("pv") {
                continue;
            }
            if let Some(version) = line.split_whitespace().last() {
                if !version.is_empty() && version != "0.0.0.0" && version.contains('.') {
                    return true;
                }
            }
        }
    }
    false
}

fn find_installer() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for candidate in [
                dir.join(INSTALLER_NAME),
                dir.join("resources").join(INSTALLER_NAME),
            ] {
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_file()
                        && path
                            .file_name()
                            .is_some_and(|n| n == INSTALLER_NAME)
                    {
                        return Some(path);
                    }
                    let nested = path.join(INSTALLER_NAME);
                    if nested.is_file() {
                        return Some(nested);
                    }
                }
            }
        }
    }

    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join(INSTALLER_NAME);
    if dev.is_file() {
        return Some(dev);
    }
    None
}
