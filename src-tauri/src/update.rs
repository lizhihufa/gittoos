//! Check / download / publish GitHub & Gitee Releases for 青枝.
use crate::git::{
    github_access_token, local_proxy, provider_access_token, set_app_handle, Provider,
};
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const DEFAULT_OWNER: &str = "lizhihufa";
pub const DEFAULT_REPO: &str = "gittoos";

static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn init_update_handle(app: AppHandle) {
    let _ = APP.set(app.clone());
    // Re-use git terminal handle if already set; update progress uses its own event.
    set_app_handle(app);
}

#[derive(Clone, Copy)]
enum ProgressChannel {
    /// App self-update download / install.
    Update,
    /// Publishing or editing GitHub/Gitee Releases (must not drive the update banner).
    Release,
}

fn emit_channel_progress(channel: ProgressChannel, percent: u32, label: &str) {
    if let Some(app) = APP.get() {
        let event = match channel {
            ProgressChannel::Update => "update-progress",
            ProgressChannel::Release => "release-progress",
        };
        let _ = app.emit(
            event,
            UpdateProgressEvent {
                percent: percent.min(100),
                label: label.to_string(),
            },
        );
    }
}

fn emit_update_progress(percent: u32, label: &str) {
    emit_channel_progress(ProgressChannel::Update, percent, label);
}

fn emit_release_progress(percent: u32, label: &str) {
    emit_channel_progress(ProgressChannel::Release, percent, label);
}

/// Streams bytes while emitting upload/download progress.
struct ProgressReader<R> {
    inner: R,
    total: u64,
    done: u64,
    last_pct: u32,
    last_emit_at: u64,
    /// Map reader 0..=100 into this range (e.g. upload 20..=95).
    pct_from: u32,
    pct_to: u32,
    label_prefix: String,
    channel: ProgressChannel,
}

impl<R: Read> ProgressReader<R> {
    fn new(
        inner: R,
        total: u64,
        pct_from: u32,
        pct_to: u32,
        label_prefix: impl Into<String>,
        channel: ProgressChannel,
    ) -> Self {
        Self {
            inner,
            total,
            done: 0,
            last_pct: pct_from.saturating_sub(1),
            last_emit_at: 0,
            pct_from,
            pct_to: pct_to.max(pct_from),
            label_prefix: label_prefix.into(),
            channel,
        }
    }

    fn emit_if_needed(&mut self, force: bool) {
        let span = (self.pct_to - self.pct_from) as u64;
        let pct = if self.total > 0 {
            self.pct_from + ((self.done.min(self.total) * span) / self.total) as u32
        } else {
            // Unknown size: nudge within range every ~512KB.
            let step = (self.done / (512 * 1024)) as u32;
            (self.pct_from + (step % (span.max(1) as u32 + 1))).min(self.pct_to.saturating_sub(1))
        };
        let should = force
            || pct >= self.last_pct + 1
            || self.done.saturating_sub(self.last_emit_at) >= 256 * 1024;
        if !should {
            return;
        }
        self.last_pct = pct;
        self.last_emit_at = self.done;
        let label = if self.total > 0 {
            format!(
                "{} {} / {}",
                self.label_prefix,
                format_bytes(self.done),
                format_bytes(self.total)
            )
        } else {
            format!("{} {}", self.label_prefix, format_bytes(self.done))
        };
        emit_channel_progress(self.channel, pct.min(self.pct_to), &label);
    }
}

impl<R: Read> Read for ProgressReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = self.inner.read(buf)?;
        if n == 0 {
            self.emit_if_needed(true);
            return Ok(0);
        }
        self.done += n as u64;
        self.emit_if_needed(false);
        Ok(n)
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub percent: u32,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub update_available: bool,
    pub current_version: String,
    pub latest_version: String,
    pub tag_name: String,
    pub name: String,
    pub body: String,
    pub html_url: String,
    pub asset_name: String,
    pub asset_url: String,
    pub asset_size: u64,
    pub owner: String,
    pub repo: String,
    /// `"web"` | `"delta"` | `"installer"` (C / B / A).
    pub channel: String,
    pub min_native_version: String,
    pub sha256: String,
    /// Frontend version currently running (hotweb overlay or native).
    pub frontend_version: String,
    /// Delta (B): base installer version this patch applies to.
    pub from_version: String,
    pub base_sha256: String,
    pub result_sha256: String,
    /// Delta failure fallback → full installer (A).
    pub fallback_asset_name: String,
    pub fallback_asset_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishResult {
    pub tag_name: String,
    pub html_url: String,
    pub asset_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertReleaseNotesResult {
    pub tag_name: String,
    pub html_url: String,
    pub created: bool,
}

fn normalize_release_tag(tag: &str) -> Result<String, String> {
    let tag = tag.trim();
    if tag.is_empty() {
        return Err("请填写版本 Tag（例如 v1.6.9）".to_string());
    }
    Ok(if tag.starts_with('v') || tag.starts_with('V') {
        tag.to_string()
    } else {
        format!("v{tag}")
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAssetInfo {
    pub id: u64,
    pub name: String,
    pub size: u64,
    pub size_label: String,
    pub download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseItem {
    pub id: u64,
    pub tag_name: String,
    pub name: String,
    pub body: String,
    pub html_url: String,
    pub published_at: String,
    pub assets: Vec<ReleaseAssetInfo>,
}

#[derive(Deserialize)]
struct GhRelease {
    id: Option<u64>,
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Deserialize)]
struct GhAsset {
    #[serde(default)]
    id: u64,
    name: String,
    size: u64,
    browser_download_url: String,
}

fn http_agent(timeout_secs: u64) -> ureq::Agent {
    let mut builder = ureq::AgentBuilder::new().timeout(Duration::from_secs(timeout_secs));
    if let Some(proxy) = local_proxy() {
        if let Ok(p) = ureq::Proxy::new(&proxy) {
            builder = builder.proxy(p);
        }
    }
    builder.build()
}

pub fn normalize_version_pub(raw: &str) -> String {
    normalize_version(raw)
}

pub fn version_cmp_pub(a: &str, b: &str) -> Option<std::cmp::Ordering> {
    version_cmp(a, b)
}

fn normalize_version(raw: &str) -> String {
    raw.trim().trim_start_matches(['v', 'V']).trim().to_string()
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let v = normalize_version(raw);
    let mut parts = v.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().unwrap_or(0);
    let patch = parts
        .next()
        .unwrap_or("0")
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .parse()
        .unwrap_or(0);
    Some((major, minor, patch))
}

fn version_cmp(a: &str, b: &str) -> Option<std::cmp::Ordering> {
    let a = parse_semver(a)?;
    let b = parse_semver(b)?;
    Some(a.cmp(&b))
}

fn is_setup_exe(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    (n.ends_with(".exe") && n.contains("setup")) || n.ends_with("-setup.exe")
}

fn is_setup_light(name: &str) -> bool {
    name.to_ascii_lowercase().contains("-setup-light.exe")
}

fn is_setup_full(name: &str) -> bool {
    name.to_ascii_lowercase().contains("-setup-full.exe")
}

/// Extract `x.y.z` from installer names like `青枝_0.1.4_x64-setup-light.exe`.
fn version_in_asset_name(name: &str) -> Option<String> {
    let bytes = name.as_bytes();
    let mut i = 0;
    while i + 4 < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            let mut dots = 0;
            let mut j = i;
            while j < bytes.len() {
                let c = bytes[j];
                if c.is_ascii_digit() {
                    j += 1;
                    continue;
                }
                if c == b'.' {
                    dots += 1;
                    j += 1;
                    continue;
                }
                break;
            }
            if dots >= 2 {
                let raw = &name[start..j];
                let ver = normalize_version(raw);
                if !ver.is_empty() && ver.chars().filter(|c| *c == '.').count() >= 2 {
                    return Some(ver);
                }
            }
            i = j.max(i + 1);
        } else {
            i += 1;
        }
    }
    None
}

fn is_installer_candidate(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    if n.contains("webview") {
        return false;
    }
    is_setup_light(name)
        || is_setup_full(name)
        || is_setup_exe(name)
        || (n.ends_with(".exe") && (n.contains("setup") || n.contains("青枝") || n.contains("qingzhi")))
}

fn installer_rank(name: &str) -> u8 {
    if is_setup_light(name) {
        0
    } else if is_setup_exe(name) && !is_setup_full(name) {
        1
    } else if is_setup_full(name) {
        2
    } else {
        3
    }
}

/// Prefer light installer whose filename version matches the Release tag.
fn pick_installer_asset<'a>(
    assets: &'a [GhAsset],
    release_ver: &str,
) -> Result<&'a GhAsset, String> {
    let candidates: Vec<&GhAsset> = assets
        .iter()
        .filter(|a| is_installer_candidate(&a.name))
        .collect();
    if candidates.is_empty() {
        return Err(
            "最新 Release 里没有安装包（.exe，优先 *-setup-light.exe）".to_string(),
        );
    }

    let matching: Vec<&GhAsset> = candidates
        .iter()
        .copied()
        .filter(|a| {
            version_in_asset_name(&a.name)
                .map(|v| v == release_ver)
                .unwrap_or(false)
        })
        .collect();

    let pool = if !matching.is_empty() {
        matching
    } else {
        // Hard fail when filenames carry a different version — avoids installing the wrong build.
        let found: Vec<String> = candidates
            .iter()
            .map(|a| {
                let v = version_in_asset_name(&a.name).unwrap_or_else(|| "?".into());
                format!("{}（文件内版本 {v}）", a.name)
            })
            .collect();
        return Err(format!(
            "Gitee 标签是 v{release_ver}，但附件安装包版本不一致：{}。请重新打包并上传对应版本的安装包（例如 青枝_{release_ver}_x64-setup-light.exe）。",
            found.join("；")
        ));
    };

    pool.into_iter()
        .min_by_key(|a| installer_rank(&a.name))
        .ok_or_else(|| "未找到可用安装包".to_string())
}

fn github_get_json(url: &str, token: Option<&str>) -> Result<String, String> {
    let agent = http_agent(45);
    let mut req = agent
        .get(url)
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "qingzhi")
        .set("X-GitHub-Api-Version", "2022-11-28");
    if let Some(t) = token.filter(|t| !t.is_empty()) {
        req = req.set("Authorization", &format!("Bearer {t}"));
    }
    // ureq returns Err(Status) for non-2xx; normalize so callers can match "HTTP 404".
    let resp = match req.call() {
        Ok(r) => r,
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            return Err(format!(
                "GitHub HTTP {code}：{}",
                body.chars().take(200).collect::<String>()
            ));
        }
        Err(e) => return Err(format!("请求 GitHub 失败：{e}")),
    };
    let status = resp.status();
    let body = resp.into_string().map_err(|e| format!("读取响应失败：{e}"))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "GitHub HTTP {status}：{}",
            body.chars().take(200).collect::<String>()
        ));
    }
    Ok(body)
}

/// Latest Gitee Release for update checks (public OK; token enriches attach_files).
fn fetch_gitee_latest_release(
    owner: &str,
    repo: &str,
    token: Option<&str>,
) -> Result<GiteeRelease, String> {
    let latest_url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/releases/latest");
    if let Ok(body) = gitee_get_json(&latest_url, token) {
        let trimmed = body.trim();
        if !trimmed.is_empty() && trimmed != "null" {
            if let Ok(rel) = serde_json::from_str::<GiteeRelease>(trimmed) {
                if rel.id.is_some() || !rel.tag_name.trim().is_empty() {
                    return Ok(rel);
                }
            }
        }
    }
    let list_url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/releases?page=1&per_page=1"
    );
    let body = gitee_get_json(&list_url, token)?;
    let releases: Vec<GiteeRelease> =
        serde_json::from_str(&body).map_err(|e| format!("解析 Gitee Release 失败：{e}"))?;
    releases
        .into_iter()
        .find(|r| r.id.is_some() || !r.tag_name.trim().is_empty())
        .ok_or_else(|| "Gitee 仓库还没有 Release".to_string())
}

fn gitee_assets_as_gh(assets: &[GiteeAsset]) -> Vec<GhAsset> {
    assets
        .iter()
        .filter(|a| !a.name.trim().is_empty())
        .map(|a| GhAsset {
            id: a.id,
            name: a.name.clone(),
            size: a.size,
            browser_download_url: a.browser_download_url.clone(),
        })
        .collect()
}

fn build_update_info(
    current_version: &str,
    owner: &str,
    repo: &str,
    tag_name: &str,
    name: String,
    body: String,
    html_url: String,
    assets: &[GhAsset],
) -> Result<UpdateInfo, String> {
    let native = normalize_version(current_version);
    let frontend = crate::hotweb::effective_frontend_version(&native);
    let release_ver = normalize_version(tag_name);
    let asset = pick_installer_asset(assets, &release_ver)?;
    let shell_newer = match version_cmp(&release_ver, &native) {
        Some(std::cmp::Ordering::Greater) => true,
        Some(_) => false,
        None => release_ver != native && !release_ver.is_empty(),
    };

    Ok(UpdateInfo {
        update_available: shell_newer,
        current_version: native,
        latest_version: release_ver,
        tag_name: tag_name.to_string(),
        name,
        body,
        html_url,
        asset_name: asset.name.clone(),
        asset_url: asset.browser_download_url.clone(),
        asset_size: asset.size,
        owner: owner.to_string(),
        repo: repo.to_string(),
        channel: "installer".to_string(),
        min_native_version: String::new(),
        sha256: String::new(),
        frontend_version: frontend,
        from_version: String::new(),
        base_sha256: String::new(),
        result_sha256: String::new(),
        fallback_asset_name: String::new(),
        fallback_asset_url: String::new(),
    })
}

fn check_update_via_gitee(
    current_version: &str,
    owner: &str,
    repo: &str,
) -> Result<UpdateInfo, String> {
    let token = optional_gitee_token();
    let mut release = fetch_gitee_latest_release(owner, repo, token.as_deref())?;

    // Enrich attach_files when list has no real installer (or is empty).
    let needs_attach = release.assets.is_empty()
        || !release
            .assets
            .iter()
            .any(|a| is_installer_candidate(&a.name));
    if needs_attach {
        if let (Some(id), Some(tok)) = (release.id, token.as_deref()) {
            if let Ok(files) = gitee_list_attach_files(owner, repo, tok, id) {
                if !files.is_empty() {
                    release.assets = files
                        .into_iter()
                        .map(|a| GiteeAsset {
                            id: a.id,
                            name: a.name,
                            size: a.size,
                            browser_download_url: a.download_url,
                        })
                        .collect();
                }
            }
        }
    }

    let html_url = release.html_url.clone().unwrap_or_else(|| {
        release
            .id
            .map(|id| format!("https://gitee.com/{owner}/{repo}/releases/{id}"))
            .unwrap_or_else(|| format!("https://gitee.com/{owner}/{repo}/releases"))
    });
    let assets = gitee_assets_as_gh(&release.assets);
    build_update_info(
        current_version,
        owner,
        repo,
        &release.tag_name,
        release.name.unwrap_or_default(),
        release.body.unwrap_or_default(),
        html_url,
        &assets,
    )
}

fn fetch_github_latest_release(
    owner: &str,
    repo: &str,
    token: Option<&str>,
) -> Result<GhRelease, String> {
    let latest_url = format!("https://api.github.com/repos/{owner}/{repo}/releases/latest");
    if let Ok(body) = github_get_json(&latest_url, token) {
        let trimmed = body.trim();
        if !trimmed.is_empty() && trimmed != "null" {
            if let Ok(rel) = serde_json::from_str::<GhRelease>(trimmed) {
                if rel.id.is_some() || !rel.tag_name.trim().is_empty() {
                    return Ok(rel);
                }
            }
        }
    }
    let list_url = format!("https://api.github.com/repos/{owner}/{repo}/releases?per_page=1");
    let body = github_get_json(&list_url, token)?;
    let releases: Vec<GhRelease> =
        serde_json::from_str(&body).map_err(|e| format!("解析 GitHub Release 失败：{e}"))?;
    releases
        .into_iter()
        .find(|r| r.id.is_some() || !r.tag_name.trim().is_empty())
        .ok_or_else(|| "GitHub 仓库还没有 Release".to_string())
}

fn check_update_via_github(
    current_version: &str,
    owner: &str,
    repo: &str,
) -> Result<UpdateInfo, String> {
    let token = optional_github_token();
    let release = fetch_github_latest_release(owner, repo, token.as_deref())?;
    let html_url = if release.html_url.trim().is_empty() {
        format!("https://github.com/{owner}/{repo}/releases")
    } else {
        release.html_url.clone()
    };
    build_update_info(
        current_version,
        owner,
        repo,
        &release.tag_name,
        release.name.unwrap_or_default(),
        release.body.unwrap_or_default(),
        html_url,
        &release.assets,
    )
}

/// Prefer Gitee; fall back to GitHub for the same owner/repo when Gitee fails.
pub fn check_for_update(
    current_version: &str,
    owner: Option<String>,
    repo: Option<String>,
) -> Result<UpdateInfo, String> {
    let owner = owner
        .unwrap_or_else(|| DEFAULT_OWNER.to_string())
        .trim()
        .to_string();
    let repo = repo
        .unwrap_or_else(|| DEFAULT_REPO.to_string())
        .trim()
        .to_string();
    if owner.is_empty() || repo.is_empty() {
        return Err("请填写更新仓库 owner/repo".to_string());
    }

    match check_update_via_gitee(current_version, &owner, &repo) {
        Ok(info) => Ok(info),
        Err(gitee_err) => match check_update_via_github(current_version, &owner, &repo) {
            Ok(info) => Ok(info),
            Err(github_err) => Err(format!(
                "无法检查更新。\nGitee：{gitee_err}\nGitHub：{github_err}"
            )),
        },
    }
}

fn downloads_dir() -> Result<PathBuf, String> {
    let dir = crate::paths::qingzhi_data_dir()?.join("updates");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建下载目录失败：{e}"))?;
    Ok(dir)
}

pub fn download_update(asset_url: &str, asset_name: &str) -> Result<String, String> {
    download_update_range(asset_url, asset_name, 1, 99, true)
}

fn is_transient_download_err(err: &str) -> bool {
    let e = err.to_ascii_lowercase();
    e.contains("close_notify")
        || e.contains("connection reset")
        || e.contains("connection refused")
        || e.contains("broken pipe")
        || e.contains("timed out")
        || e.contains("timeout")
        || e.contains("unexpected eof")
        || e.contains("connection closed")
        || e.contains("software caused connection abort")
        || e.contains("wsasend")
        || e.contains("wsarecv")
        || e.contains("tls")
        || e.contains("reset by peer")
        || e.contains("failed to lookup")
        || e.contains("temporary failure")
}

/// Candidate URLs: original + common GitHub release mirrors (CN flaky GitHub).
fn download_url_candidates(asset_url: &str) -> Vec<String> {
    let mut out = vec![asset_url.to_string()];
    let u = asset_url.trim();
    if u.contains("github.com/") || u.contains("githubusercontent.com/") {
        for prefix in [
            "https://ghproxy.net/",
            "https://mirror.ghproxy.com/",
            "https://gh.ddlc.top/",
        ] {
            let mirrored = format!("{prefix}{u}");
            if !out.iter().any(|x| x == &mirrored) {
                out.push(mirrored);
            }
        }
    }
    out
}

fn download_update_range(
    asset_url: &str,
    asset_name: &str,
    pct_from: u32,
    pct_to: u32,
    finish_100: bool,
) -> Result<String, String> {
    let name = Path::new(asset_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("qingzhi-setup.exe");
    let dest = downloads_dir()?.join(name);
    // Keep partial file for resume across attempts.
    if dest.exists() {
        // Fresh start only when file looks complete and tiny placeholder — always resume-capable.
    }

    emit_update_progress(pct_from, "开始下载…");
    let agent = http_agent(600);
    let urls = download_url_candidates(asset_url);
    let mut last_err = String::new();
    const MAX_ATTEMPTS: u32 = 8;

    for attempt in 1..=MAX_ATTEMPTS {
        let url = &urls[((attempt as usize) - 1) % urls.len()];
        let existing = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
        if attempt > 1 {
            emit_update_progress(
                pct_from.saturating_add(1).min(pct_to),
                &format!("网络不稳，重试 {attempt}/{MAX_ATTEMPTS}…"),
            );
            std::thread::sleep(Duration::from_millis(400 + u64::from(attempt) * 350));
        }

        let mut req = agent
            .get(url)
            .set("User-Agent", "qingzhi")
            .set("Accept", "application/octet-stream");
        if existing > 0 {
            req = req.set("Range", &format!("bytes={existing}-"));
        }

        let resp = match req.call() {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("下载失败：{e}");
                if is_transient_download_err(&last_err) {
                    continue;
                }
                return Err(last_err);
            }
        };

        let status = resp.status();
        // 200 = full body; 206 = partial content (resume).
        if status == 200 && existing > 0 {
            // Server ignored Range — restart from scratch.
            let _ = std::fs::remove_file(&dest);
        } else if !(200..300).contains(&status) {
            last_err = format!("下载失败：HTTP {status}");
            if status == 416 {
                // Range not satisfiable — file may already be complete; restart.
                let _ = std::fs::remove_file(&dest);
                continue;
            }
            if is_transient_download_err(&last_err) || status >= 500 {
                continue;
            }
            return Err(last_err);
        }

        let resume_from = if status == 206 {
            existing
        } else {
            0
        };
        if status != 206 && dest.exists() && resume_from == 0 && existing > 0 {
            let _ = std::fs::remove_file(&dest);
        }

        let content_len = resp
            .header("Content-Length")
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0);
        let expected_final = if status == 206 && content_len > 0 {
            resume_from + content_len
        } else if status == 200 && content_len > 0 {
            content_len
        } else {
            0
        };

        let open = if resume_from > 0 {
            std::fs::OpenOptions::new().append(true).open(&dest)
        } else {
            File::create(&dest)
        };
        let mut file = match open {
            Ok(f) => f,
            Err(e) => return Err(format!("无法写入下载文件：{e}")),
        };

        if resume_from > 0 {
            emit_update_progress(
                pct_from.saturating_add(1).min(pct_to),
                &format!("继续下载（已有 {}）…", format_bytes(resume_from)),
            );
        }

        let mut reader = ProgressReader::new(
            resp.into_reader(),
            content_len,
            pct_from.saturating_add(1).min(pct_to),
            pct_to,
            "下载中",
            ProgressChannel::Update,
        );

        let mut buf = [0u8; 64 * 1024];
        let mut stream_err: Option<String> = None;
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if let Err(e) = file.write_all(&buf[..n]) {
                        return Err(format!("写入失败：{e}"));
                    }
                }
                Err(e) => {
                    stream_err = Some(format!("下载中断：{e}"));
                    break;
                }
            }
        }
        let _ = file.flush();

        if let Some(err) = stream_err {
            last_err = err;
            if is_transient_download_err(&last_err) {
                continue;
            }
            return Err(last_err);
        }

        let final_len = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
        if expected_final > 0 && final_len < expected_final {
            last_err = format!("下载不完整（{final_len}/{expected_final}），将续传重试");
            continue;
        }
        if final_len == 0 {
            last_err = "下载结果为空".to_string();
            continue;
        }

        if finish_100 {
            emit_update_progress(100, "下载完成");
        }
        return Ok(dest.display().to_string());
    }

    Err(format!(
        "{last_err}\n可在设置 → 网络开启代理/镜像后重试；或手动打开 Release 下载安装包。"
    ))
}

fn format_bytes(n: u64) -> String {
    if n >= 1024 * 1024 * 1024 {
        format!("{:.2} GB", n as f64 / (1024.0 * 1024.0 * 1024.0))
    } else if n >= 1024 * 1024 {
        format!("{:.1} MB", n as f64 / (1024.0 * 1024.0))
    } else if n >= 1024 {
        format!("{:.1} KB", n as f64 / 1024.0)
    } else {
        format!("{n} B")
    }
}

pub fn launch_installer(path: &str, exit_app: bool) -> Result<(), String> {
    launch_installer_versioned(path, "", exit_app)
}

pub fn launch_installer_versioned(
    path: &str,
    version: &str,
    exit_app: bool,
) -> Result<(), String> {
    let p = PathBuf::from(path);
    if !p.is_file() {
        return Err("安装包不存在".to_string());
    }
    if !version.trim().is_empty() {
        let _ = crate::delta_update::cache_installer_base(&p, version);
    }
    // Tauri NSIS flags:
    // /S silent, /P passive (skip pages even if Silent handling is incomplete),
    // /UPDATE in-place update, /R relaunch after install.
    // Do NOT use CREATE_NO_WINDOW on the installer — it can break NSIS/UAC handoff.
    let mut cmd = Command::new(&p);
    cmd.args(["/S", "/P", "/UPDATE", "/R"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Detach so exiting the app does not kill the installer.
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    cmd.spawn().map_err(|e| format!("无法启动安装程序：{e}"))?;
    // Give the installer a moment to start before we tear down the app.
    if exit_app {
        std::thread::sleep(Duration::from_millis(600));
        if let Some(app) = APP.get() {
            app.exit(0);
        }
    }
    Ok(())
}

fn optional_github_token() -> Option<String> {
    github_access_token().ok().flatten()
}

fn require_github_token() -> Result<String, String> {
    optional_github_token()
        .ok_or_else(|| "请先在「账号登录」里登录 GitHub（需要有仓库写入权限的 Token）".to_string())
}

fn owner_repo(owner: Option<String>, repo: Option<String>) -> Result<(String, String), String> {
    let owner = owner
        .unwrap_or_else(|| DEFAULT_OWNER.to_string())
        .trim()
        .to_string();
    let repo = repo
        .unwrap_or_else(|| DEFAULT_REPO.to_string())
        .trim()
        .to_string();
    if owner.is_empty() || repo.is_empty() {
        return Err("请填写 GitHub 仓库 owner/repo".to_string());
    }
    Ok((owner, repo))
}

fn release_to_item(rel: GhRelease) -> Option<ReleaseItem> {
    let id = rel.id?;
    Some(ReleaseItem {
        id,
        tag_name: rel.tag_name,
        name: rel.name.unwrap_or_default(),
        body: rel.body.unwrap_or_default(),
        html_url: rel.html_url,
        published_at: rel.published_at.unwrap_or_default(),
        assets: rel
            .assets
            .into_iter()
            .map(|a| ReleaseAssetInfo {
                id: a.id,
                name: a.name,
                size: a.size,
                size_label: format_bytes(a.size),
                download_url: a.browser_download_url,
            })
            .collect(),
    })
}

/// List recent GitHub Releases (public OK; token used when logged in).
pub fn list_github_releases(
    owner: Option<String>,
    repo: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<ReleaseItem>, String> {
    let (owner, repo) = owner_repo(owner, repo)?;
    let per_page = limit.unwrap_or(20).clamp(1, 50);
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/releases?per_page={per_page}"
    );
    let token = optional_github_token();
    let body = github_get_json(&url, token.as_deref())?;
    let releases: Vec<GhRelease> =
        serde_json::from_str(&body).map_err(|e| format!("解析 Release 列表失败：{e}"))?;
    Ok(releases.into_iter().filter_map(release_to_item).collect())
}

pub fn delete_github_release_asset(
    asset_id: u64,
    owner: Option<String>,
    repo: Option<String>,
) -> Result<(), String> {
    let token = require_github_token()?;
    let (owner, repo) = owner_repo(owner, repo)?;
    let agent = http_agent(45);
    let resp = agent
        .delete(&format!(
            "https://api.github.com/repos/{owner}/{repo}/releases/assets/{asset_id}"
        ))
        .set("Accept", "application/vnd.github+json")
        .set("Authorization", &format!("Bearer {token}"))
        .set("User-Agent", "qingzhi")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .call()
        .map_err(|e| format!("删除附件失败：{e}"))?;
    let status = resp.status();
    if status != 204 && !(200..300).contains(&status) {
        let text = resp.into_string().unwrap_or_default();
        return Err(format!(
            "删除附件失败 HTTP {status}：{}",
            text.chars().take(200).collect::<String>()
        ));
    }
    Ok(())
}

pub fn delete_github_release(
    release_id: u64,
    owner: Option<String>,
    repo: Option<String>,
) -> Result<(), String> {
    let token = require_github_token()?;
    let (owner, repo) = owner_repo(owner, repo)?;
    let agent = http_agent(45);
    let resp = agent
        .delete(&format!(
            "https://api.github.com/repos/{owner}/{repo}/releases/{release_id}"
        ))
        .set("Accept", "application/vnd.github+json")
        .set("Authorization", &format!("Bearer {token}"))
        .set("User-Agent", "qingzhi")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .call()
        .map_err(|e| format!("删除 Release 失败：{e}"))?;
    let status = resp.status();
    if status != 204 && !(200..300).contains(&status) {
        let text = resp.into_string().unwrap_or_default();
        return Err(format!(
            "删除 Release 失败 HTTP {status}：{}",
            text.chars().take(200).collect::<String>()
        ));
    }
    Ok(())
}

pub fn publish_github_release(
    file_path: &str,
    tag: &str,
    title: Option<String>,
    notes: Option<String>,
    owner: Option<String>,
    repo: Option<String>,
) -> Result<PublishResult, String> {
    let token = require_github_token()?;
    let (owner, repo) = owner_repo(owner, repo)?;
    let tag = tag.trim();
    if tag.is_empty() {
        return Err("请填写版本 Tag（例如 v1.4.2）".to_string());
    }
    let tag_name = if tag.starts_with('v') || tag.starts_with('V') {
        tag.to_string()
    } else {
        format!("v{tag}")
    };

    let path = PathBuf::from(file_path);
    if !path.is_file() {
        return Err("安装包文件不存在".to_string());
    }
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无效的文件名".to_string())?
        .to_string();
    let file_len = path
        .metadata()
        .map_err(|e| format!("读取文件大小失败：{e}"))?
        .len();

    emit_release_progress(5, "检查 GitHub Release…");
    let release = ensure_release(
        &owner,
        &repo,
        &token,
        &tag_name,
        title.as_deref().unwrap_or(&tag_name),
        notes.as_deref().unwrap_or(""),
    )?;

    let release_id = release
        .id
        .ok_or_else(|| "Release 缺少 id".to_string())?;

    // Delete existing asset with same name if re-uploading.
    emit_release_progress(15, "准备上传…");
    delete_asset_if_exists(&owner, &repo, &token, release_id, &file_name)?;

    emit_release_progress(20, &format!("上传 {}（{}）…", file_name, format_bytes(file_len)));
    upload_asset(&owner, &repo, &token, release_id, &path, &file_name, file_len)?;

    emit_release_progress(100, "发布完成");
    Ok(PublishResult {
        tag_name: tag_name.clone(),
        html_url: release.html_url,
        asset_name: file_name,
    })
}

fn ensure_release(
    owner: &str,
    repo: &str,
    token: &str,
    tag: &str,
    name: &str,
    body: &str,
) -> Result<GhRelease, String> {
    let get_url = format!("https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}");
    match github_get_json(&get_url, Some(token)) {
        Ok(text) => {
            let rel: GhRelease =
                serde_json::from_str(&text).map_err(|e| format!("解析已有 Release 失败：{e}"))?;
            return Ok(rel);
        }
        // Tag 尚无 Release 时 GitHub 返回 404，随后自动创建。
        Err(e) if e.contains("HTTP 404") || e.contains("status code 404") => {}
        Err(e) => return Err(e),
    }

    let agent = http_agent(60);
    let payload = serde_json::json!({
        "tag_name": tag,
        "name": name,
        "body": body,
        "draft": false,
        "prerelease": false,
    });
    let resp = agent
        .post(&format!(
            "https://api.github.com/repos/{owner}/{repo}/releases"
        ))
        .set("Accept", "application/vnd.github+json")
        .set("Authorization", &format!("Bearer {token}"))
        .set("User-Agent", "qingzhi")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .send_json(payload)
        .map_err(|e| format!("创建 Release 失败：{e}"))?;
    let status = resp.status();
    let text = resp.into_string().unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(format!(
            "创建 Release 失败 HTTP {status}：{}",
            text.chars().take(240).collect::<String>()
        ));
    }
    serde_json::from_str(&text).map_err(|e| format!("解析新建 Release 失败：{e}"))
}

fn list_release_assets(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
) -> Result<Vec<(u64, String)>, String> {
    #[derive(Deserialize)]
    struct Asset {
        id: u64,
        name: String,
    }
    let url = format!("https://api.github.com/repos/{owner}/{repo}/releases/{release_id}/assets");
    let text = github_get_json(&url, Some(token))?;
    let assets: Vec<Asset> =
        serde_json::from_str(&text).map_err(|e| format!("解析资源列表失败：{e}"))?;
    Ok(assets.into_iter().map(|a| (a.id, a.name)).collect())
}

fn delete_asset_if_exists(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
    file_name: &str,
) -> Result<(), String> {
    let assets = list_release_assets(owner, repo, token, release_id)?;
    for (id, name) in assets {
        if name == file_name {
            let agent = http_agent(45);
            let _ = agent
                .delete(&format!(
                    "https://api.github.com/repos/{owner}/{repo}/releases/assets/{id}"
                ))
                .set("Accept", "application/vnd.github+json")
                .set("Authorization", &format!("Bearer {token}"))
                .set("User-Agent", "qingzhi")
                .set("X-GitHub-Api-Version", "2022-11-28")
                .call();
        }
    }
    Ok(())
}

fn upload_asset(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
    path: &Path,
    file_name: &str,
    file_len: u64,
) -> Result<(), String> {
    let encoded = urlencoding_simple(file_name);
    let url = format!(
        "https://uploads.github.com/repos/{owner}/{repo}/releases/{release_id}/assets?name={encoded}"
    );
    let file = File::open(path).map_err(|e| format!("打开安装包失败：{e}"))?;
    let reader = ProgressReader::new(file, file_len, 20, 95, "上传中", ProgressChannel::Release);
    // ureq sends the reader; for large files this streams.
    let agent = http_agent(1800);
    let resp = agent
        .post(&url)
        .set("Accept", "application/vnd.github+json")
        .set("Authorization", &format!("Bearer {token}"))
        .set("User-Agent", "qingzhi")
        .set("Content-Type", "application/octet-stream")
        .set("Content-Length", &file_len.to_string())
        .set("X-GitHub-Api-Version", "2022-11-28")
        .send(reader)
        .map_err(|e| format!("上传失败：{e}"))?;
    let status = resp.status();
    let text = resp.into_string().unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(format!(
            "上传失败 HTTP {status}：{}",
            text.chars().take(240).collect::<String>()
        ));
    }
    emit_release_progress(98, "上传完成，确认中…");
    Ok(())
}

fn urlencoding_simple(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

// ─── Gitee Releases ───────────────────────────────────────────────

fn optional_gitee_token() -> Option<String> {
    provider_access_token(Provider::Gitee).ok().flatten()
}

fn require_gitee_token() -> Result<String, String> {
    optional_gitee_token()
        .ok_or_else(|| "请先在「账号登录」里登录 Gitee（需要有仓库写入权限的 Token）".to_string())
}

fn gitee_owner_repo(owner: Option<String>, repo: Option<String>) -> Result<(String, String), String> {
    let owner = owner.unwrap_or_default().trim().to_string();
    let repo = repo.unwrap_or_default().trim().to_string();
    if owner.is_empty() || repo.is_empty() {
        return Err("请填写 Gitee 仓库 owner/repo".to_string());
    }
    Ok((owner, repo))
}

fn gitee_get_json(url: &str, token: Option<&str>) -> Result<String, String> {
    let agent = http_agent(45);
    let sep = if url.contains('?') { '&' } else { '?' };
    let full = match token.filter(|t| !t.is_empty()) {
        Some(t) => format!("{url}{sep}access_token={t}"),
        None => url.to_string(),
    };
    let resp = match agent.get(&full).set("User-Agent", "qingzhi").call() {
        Ok(r) => r,
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            return Err(format!(
                "Gitee HTTP {code}：{}",
                body.chars().take(200).collect::<String>()
            ));
        }
        Err(e) => return Err(format!("请求 Gitee 失败：{e}")),
    };
    let status = resp.status();
    let body = resp.into_string().map_err(|e| format!("读取响应失败：{e}"))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "Gitee HTTP {status}：{}",
            body.chars().take(200).collect::<String>()
        ));
    }
    Ok(body)
}

/// Gitee quirk: missing release-by-tag often returns HTTP 200 + JSON `null` (not 404).
fn gitee_get_release_by_tag(
    owner: &str,
    repo: &str,
    token: &str,
    tag: &str,
) -> Result<Option<GiteeRelease>, String> {
    let get_url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/releases/tags/{tag}");
    match gitee_get_json(&get_url, Some(token)) {
        Ok(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() || trimmed == "null" {
                return Ok(None);
            }
            match serde_json::from_str::<GiteeRelease>(trimmed) {
                Ok(rel) if rel.id.is_some() => Ok(Some(rel)),
                Ok(_) => Ok(None),
                Err(e) => Err(format!(
                    "解析 Gitee Release 失败：{e}；响应：{}",
                    trimmed.chars().take(160).collect::<String>()
                )),
            }
        }
        Err(e) if e.contains("HTTP 404") => Ok(None),
        Err(e) => Err(e),
    }
}

/// Gitee requires non-empty `body` on create/PATCH (empty → HTTP 400).
fn gitee_nonempty_body(notes: &str, fallback: &str) -> String {
    let t = notes.trim();
    if !t.is_empty() {
        return t.to_string();
    }
    let f = fallback.trim();
    if !f.is_empty() {
        return f.to_string();
    }
    "-".to_string()
}

fn deserialize_opt_u64<'de, D>(deserializer: D) -> Result<Option<u64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(match v {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::Number(n)) => n.as_u64().or_else(|| n.as_i64().map(|i| i as u64)),
        Some(serde_json::Value::String(s)) => s.trim().parse().ok(),
        Some(_) => None,
    })
}

#[derive(Deserialize)]
struct GiteeRelease {
    #[serde(default, deserialize_with = "deserialize_opt_u64")]
    id: Option<u64>,
    #[serde(default)]
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    assets: Vec<GiteeAsset>,
}

#[derive(Deserialize)]
struct GiteeAsset {
    #[serde(default)]
    id: u64,
    #[serde(default)]
    name: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    browser_download_url: String,
}

fn gitee_release_to_item(rel: GiteeRelease, owner: &str, repo: &str) -> Option<ReleaseItem> {
    let id = rel.id?;
    let html_url = rel.html_url.unwrap_or_else(|| {
        format!("https://gitee.com/{owner}/{repo}/releases/{id}")
    });
    Some(ReleaseItem {
        id,
        tag_name: rel.tag_name,
        name: rel.name.unwrap_or_default(),
        body: rel.body.unwrap_or_default(),
        html_url,
        published_at: rel.created_at.unwrap_or_default(),
        // List API often omits attach_file id; still show downloadable assets (id=0 → UI disables delete).
        assets: rel
            .assets
            .into_iter()
            .filter(|a| !a.name.is_empty() && !a.browser_download_url.is_empty())
            .map(|a| ReleaseAssetInfo {
                id: a.id,
                name: a.name,
                size: a.size,
                size_label: format_bytes(a.size),
                download_url: a.browser_download_url,
            })
            .collect(),
    })
}

fn gitee_list_attach_files(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
) -> Result<Vec<ReleaseAssetInfo>, String> {
    let url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/releases/{release_id}/attach_files"
    );
    let text = gitee_get_json(&url, Some(token))?;
    let assets: Vec<GiteeAsset> =
        serde_json::from_str(&text).map_err(|e| format!("解析 Gitee 附件失败：{e}"))?;
    Ok(assets
        .into_iter()
        .filter(|a| a.id > 0 && !a.name.is_empty())
        .map(|a| ReleaseAssetInfo {
            id: a.id,
            name: a.name,
            size: a.size,
            size_label: format_bytes(a.size),
            download_url: a.browser_download_url,
        })
        .collect())
}

pub fn list_gitee_releases(
    owner: Option<String>,
    repo: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<ReleaseItem>, String> {
    let (owner, repo) = gitee_owner_repo(owner, repo)?;
    let per_page = limit.unwrap_or(20).clamp(1, 50);
    let token = optional_gitee_token();
    let url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/releases?page=1&per_page={per_page}"
    );
    let body = gitee_get_json(&url, token.as_deref())?;
    let releases: Vec<GiteeRelease> =
        serde_json::from_str(&body).map_err(|e| format!("解析 Gitee Release 列表失败：{e}"))?;
    let mut items: Vec<ReleaseItem> = releases
        .into_iter()
        .filter_map(|r| gitee_release_to_item(r, &owner, &repo))
        .collect();
    // List payload often lacks attach_file ids; enrich when logged in.
    if let Some(tok) = token.as_deref() {
        for item in &mut items {
            let needs_enrich =
                item.assets.is_empty() || item.assets.iter().any(|a| a.id == 0);
            if needs_enrich {
                if let Ok(assets) = gitee_list_attach_files(&owner, &repo, tok, item.id) {
                    if !assets.is_empty() {
                        item.assets = assets;
                    }
                }
            }
        }
    }
    Ok(items)
}

pub fn delete_gitee_release_asset(
    release_id: u64,
    asset_id: u64,
    owner: Option<String>,
    repo: Option<String>,
) -> Result<(), String> {
    let token = require_gitee_token()?;
    let (owner, repo) = gitee_owner_repo(owner, repo)?;
    let agent = http_agent(45);
    let url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/releases/{release_id}/attach_files/{asset_id}?access_token={token}"
    );
    let (status, text) = match agent.delete(&url).set("User-Agent", "qingzhi").call() {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.into_string().unwrap_or_default();
            (status, text)
        }
        Err(ureq::Error::Status(code, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            (code, text)
        }
        Err(e) => return Err(format!("删除 Gitee 附件失败：{e}")),
    };
    if status != 204 && !(200..300).contains(&status) {
        return Err(format!(
            "删除 Gitee 附件失败 HTTP {status}：{}",
            text.chars().take(200).collect::<String>()
        ));
    }
    Ok(())
}

pub fn delete_gitee_release(
    release_id: u64,
    owner: Option<String>,
    repo: Option<String>,
) -> Result<(), String> {
    let token = require_gitee_token()?;
    let (owner, repo) = gitee_owner_repo(owner, repo)?;
    let agent = http_agent(45);
    let url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/releases/{release_id}?access_token={token}"
    );
    // ureq yields Err(Status) for non-2xx — capture body instead of losing it.
    let (status, text) = match agent.delete(&url).set("User-Agent", "qingzhi").call() {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.into_string().unwrap_or_default();
            (status, text)
        }
        Err(ureq::Error::Status(code, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            (code, text)
        }
        Err(e) => return Err(format!("删除 Gitee Release 失败：{e}")),
    };
    if status != 204 && !(200..300).contains(&status) {
        return Err(format!(
            "删除 Gitee Release 失败 HTTP {status}：{}",
            text.chars().take(200).collect::<String>()
        ));
    }
    Ok(())
}

fn gitee_default_branch(owner: &str, repo: &str, token: &str) -> Result<String, String> {
    #[derive(Deserialize)]
    struct RepoInfo {
        #[serde(default)]
        default_branch: Option<String>,
    }
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}");
    let text = gitee_get_json(&url, Some(token)).map_err(|e| {
        if e.contains("HTTP 404") {
            format!(
                "Gitee 上找不到仓库 {owner}/{repo}。请确认已在 Gitee 创建该仓库，且当前登录账号有写权限。"
            )
        } else if e.contains("HTTP 401") || e.contains("HTTP 403") {
            format!("没有访问 Gitee 仓库 {owner}/{repo} 的权限，请重新登录 Gitee 或检查 Token 权限。")
        } else {
            e
        }
    })?;
    let info: RepoInfo =
        serde_json::from_str(&text).map_err(|e| format!("解析 Gitee 仓库信息失败：{e}"))?;
    Ok(info
        .default_branch
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "master".to_string()))
}

/// If the git tag already exists on Gitee, return its commit SHA (best target_commitish).
fn gitee_existing_tag_sha(owner: &str, repo: &str, token: &str, tag: &str) -> Option<String> {
    #[derive(Deserialize)]
    struct TagCommit {
        #[serde(default)]
        sha: Option<String>,
    }
    #[derive(Deserialize)]
    struct TagItem {
        #[serde(default)]
        name: String,
        #[serde(default)]
        commit: Option<TagCommit>,
    }
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/tags?page=1&per_page=100");
    let text = gitee_get_json(&url, Some(token)).ok()?;
    let tags: Vec<TagItem> = serde_json::from_str(&text).ok()?;
    tags.into_iter().find_map(|t| {
        if t.name == tag {
            t.commit.and_then(|c| c.sha).filter(|s| !s.is_empty())
        } else {
            None
        }
    })
}

fn gitee_send_json(
    method: &str,
    url: &str,
    token: &str,
    payload: serde_json::Value,
) -> Result<(u16, String), String> {
    let sep = if url.contains('?') { '&' } else { '?' };
    let full = format!("{url}{sep}access_token={token}");
    let agent = http_agent(60);
    let req = agent
        .request(method, &full)
        .set("User-Agent", "qingzhi")
        .set("Content-Type", "application/json;charset=UTF-8");
    match req.send_json(payload) {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.into_string().unwrap_or_default();
            Ok((status, text))
        }
        Err(ureq::Error::Status(code, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            Ok((code, text))
        }
        Err(e) => Err(format!("请求 Gitee 失败：{e}")),
    }
}

/// Gitee create/update Release is most reliable as x-www-form-urlencoded (not JSON).
fn gitee_send_form(
    method: &str,
    url: &str,
    fields: &[(&str, &str)],
) -> Result<(u16, String), String> {
    let body = fields
        .iter()
        .map(|(k, v)| format!("{}={}", urlencoding_simple(k), urlencoding_simple(v)))
        .collect::<Vec<_>>()
        .join("&");
    let agent = http_agent(60);
    let req = agent
        .request(method, url)
        .set("User-Agent", "qingzhi")
        .set("Content-Type", "application/x-www-form-urlencoded");
    match req.send_string(&body) {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.into_string().unwrap_or_default();
            Ok((status, text))
        }
        Err(ureq::Error::Status(code, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            Ok((code, text))
        }
        Err(e) => Err(format!("请求 Gitee 失败：{e}")),
    }
}

fn gitee_parse_release_response(text: &str, tag: &str, token: &str, owner: &str, repo: &str) -> Result<GiteeRelease, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed == "null" {
        return Err("Gitee 创建 Release 返回空响应".into());
    }
    let created: GiteeRelease = serde_json::from_str(trimmed).map_err(|e| {
        format!(
            "解析 Gitee Release 失败：{e}；响应：{}",
            trimmed.chars().take(200).collect::<String>()
        )
    })?;
    if created.id.is_some() {
        return Ok(created);
    }
    if let Ok(Some(rel)) = gitee_get_release_by_tag(owner, repo, token, tag) {
        return Ok(rel);
    }
    Err(format!(
        "Gitee 返回了 Release 但缺少 id，可能未真正创建。响应：{}",
        trimmed.chars().take(200).collect::<String>()
    ))
}

fn gitee_create_release_on(
    owner: &str,
    repo: &str,
    token: &str,
    tag: &str,
    name: &str,
    body: &str,
    target_commitish: &str,
) -> Result<GiteeRelease, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/releases");
    let body = gitee_nonempty_body(body, name);
    let name = if name.trim().is_empty() { tag } else { name };
    // 1) form-urlencoded — matches working community scripts / gitee-cli-rs
    let (status, text) = gitee_send_form(
        "POST",
        &url,
        &[
            ("access_token", token),
            ("tag_name", tag),
            ("name", name),
            ("body", body.as_str()),
            ("target_commitish", target_commitish),
            ("prerelease", "false"),
        ],
    )?;
    if (200..300).contains(&status) {
        return gitee_parse_release_response(&text, tag, token, owner, repo);
    }
    let form_err = format!(
        "form HTTP {status}（target={target_commitish}）：{}",
        text.chars().take(220).collect::<String>()
    );

    // 2) JSON + query token fallback
    let payload = serde_json::json!({
        "tag_name": tag,
        "name": name,
        "body": body,
        "target_commitish": target_commitish,
        "prerelease": false,
        "access_token": token,
    });
    let (status2, text2) = gitee_send_json("POST", &url, token, payload)?;
    if (200..300).contains(&status2) {
        return gitee_parse_release_response(&text2, tag, token, owner, repo);
    }

    Err(format!(
        "创建 Gitee Release 失败。{form_err}；json HTTP {status2}：{}",
        text2.chars().take(180).collect::<String>()
    ))
}

fn gitee_ensure_release(
    owner: &str,
    repo: &str,
    token: &str,
    tag: &str,
    name: &str,
    body: &str,
) -> Result<GiteeRelease, String> {
    if let Some(existing) = gitee_get_release_by_tag(owner, repo, token, tag)? {
        return Ok(existing);
    }

    let body = gitee_nonempty_body(body, name);
    let default_branch = gitee_default_branch(owner, repo, token)?;
    // Prefer existing git tag's commit (repo already has 标签) — avoids branch mismatch.
    let mut candidates: Vec<String> = Vec::new();
    if let Some(sha) = gitee_existing_tag_sha(owner, repo, token, tag) {
        candidates.push(sha);
    }
    candidates.push(default_branch.clone());
    for fallback in ["main", "master"] {
        if !candidates.iter().any(|c| c == fallback) {
            candidates.push(fallback.to_string());
        }
    }

    let mut errors: Vec<String> = Vec::new();
    for target in &candidates {
        match gitee_create_release_on(owner, repo, token, tag, name, &body, target) {
            Ok(rel) => return Ok(rel),
            Err(e) => {
                // Tag already bound to a release — re-fetch.
                if e.contains("已存在")
                    || e.to_lowercase().contains("already")
                    || e.contains("422")
                {
                    if let Ok(Some(rel)) = gitee_get_release_by_tag(owner, repo, token, tag) {
                        return Ok(rel);
                    }
                }
                errors.push(e);
            }
        }
    }

    Err(format!(
        "{}\n已尝试 target：{}。请确认 Gitee 登录账号对 {owner}/{repo} 有写权限（OAuth 需 projects 权限）。",
        errors.first().cloned().unwrap_or_else(|| "创建失败".into()),
        candidates.join(", ")
    ))
}

fn gitee_delete_asset_if_exists(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
    file_name: &str,
) -> Result<(), String> {
    let assets = gitee_list_attach_files(owner, repo, token, release_id)?;
    for a in assets {
        if a.name == file_name {
            let _ = delete_gitee_release_asset(
                release_id,
                a.id,
                Some(owner.to_string()),
                Some(repo.to_string()),
            );
        }
    }
    Ok(())
}

fn gitee_upload_attach(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
    path: &Path,
    file_name: &str,
) -> Result<(), String> {
    let file_len = path
        .metadata()
        .map(|m| m.len())
        .unwrap_or(0);
    let file = File::open(path).map_err(|e| format!("读取上传文件失败：{e}"))?;
    let mut reader = ProgressReader::new(file, file_len, 20, 55, "读取安装包", ProgressChannel::Release);
    let mut file_bytes = Vec::with_capacity(file_len as usize);
    reader
        .read_to_end(&mut file_bytes)
        .map_err(|e| format!("读取上传文件失败：{e}"))?;

    let boundary = format!(
        "----QingzhiBoundary{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    let mut body: Vec<u8> = Vec::new();
    // access_token
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        b"Content-Disposition: form-data; name=\"access_token\"\r\n\r\n",
    );
    body.extend_from_slice(token.as_bytes());
    body.extend_from_slice(b"\r\n");
    // file
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"file\"; filename=\"{file_name}\"\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(b"Content-Type: application/octet-stream\r\n\r\n");
    body.extend_from_slice(&file_bytes);
    body.extend_from_slice(b"\r\n");
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());

    emit_release_progress(60, &format!("上传到 Gitee（{}）…", format_bytes(file_len)));
    let url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/releases/{release_id}/attach_files"
    );
    let agent = http_agent(1800);
    let resp = agent
        .post(&url)
        .set("User-Agent", "qingzhi")
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        )
        .send_bytes(&body)
        .map_err(|e| format!("上传到 Gitee 失败：{e}"))?;
    let status = resp.status();
    let text = resp.into_string().unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(format!(
            "上传到 Gitee 失败 HTTP {status}：{}",
            text.chars().take(240).collect::<String>()
        ));
    }
    emit_release_progress(98, "上传完成，确认中…");
    Ok(())
}

pub fn publish_gitee_release(
    file_path: &str,
    tag: &str,
    title: Option<String>,
    notes: Option<String>,
    owner: Option<String>,
    repo: Option<String>,
) -> Result<PublishResult, String> {
    let token = require_gitee_token()?;
    let (owner, repo) = gitee_owner_repo(owner, repo)?;
    let tag = tag.trim();
    if tag.is_empty() {
        return Err("请填写版本 Tag（例如 v1.4.2）".to_string());
    }
    let tag_name = if tag.starts_with('v') || tag.starts_with('V') {
        tag.to_string()
    } else {
        format!("v{tag}")
    };

    let path = PathBuf::from(file_path);
    if !path.is_file() {
        return Err("安装包文件不存在".to_string());
    }
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无效的文件名".to_string())?
        .to_string();
    let file_len = path
        .metadata()
        .map_err(|e| format!("读取文件大小失败：{e}"))?
        .len();

    emit_release_progress(5, "检查 Gitee Release…");
    let release = gitee_ensure_release(
        &owner,
        &repo,
        &token,
        &tag_name,
        title.as_deref().unwrap_or(&tag_name),
        notes.as_deref().unwrap_or(""),
    )?;
    let release_id = release
        .id
        .ok_or_else(|| "Gitee Release 缺少 id".to_string())?;

    emit_release_progress(15, "准备上传…");
    gitee_delete_asset_if_exists(&owner, &repo, &token, release_id, &file_name)?;

    emit_release_progress(
        20,
        &format!("上传到 Gitee {}（{}）…", file_name, format_bytes(file_len)),
    );
    gitee_upload_attach(&owner, &repo, &token, release_id, &path, &file_name)?;

    let html_url = release.html_url.unwrap_or_else(|| {
        format!("https://gitee.com/{owner}/{repo}/releases")
    });
    emit_release_progress(100, "发布完成");
    Ok(PublishResult {
        tag_name,
        html_url,
        asset_name: file_name,
    })
}

fn github_patch_release_notes(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
    name: &str,
    body: &str,
) -> Result<GhRelease, String> {
    let agent = http_agent(60);
    let payload = serde_json::json!({
        "name": name,
        "body": body,
    });
    let resp = agent
        .request(
            "PATCH",
            &format!("https://api.github.com/repos/{owner}/{repo}/releases/{release_id}"),
        )
        .set("Accept", "application/vnd.github+json")
        .set("Authorization", &format!("Bearer {token}"))
        .set("User-Agent", "qingzhi")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .send_json(payload)
        .map_err(|e| format!("更新 Release 说明失败：{e}"))?;
    let status = resp.status();
    let text = resp.into_string().unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新 Release 说明失败 HTTP {status}：{}",
            text.chars().take(240).collect::<String>()
        ));
    }
    serde_json::from_str(&text).map_err(|e| format!("解析更新后的 Release 失败：{e}"))
}

/// Create or update a GitHub Release description (Markdown body) without uploading assets.
/// Prefer `release_id` when updating an already-known Release (avoids accidental creates).
pub fn upsert_github_release_notes(
    tag: &str,
    title: Option<String>,
    notes: Option<String>,
    owner: Option<String>,
    repo: Option<String>,
    release_id: Option<u64>,
) -> Result<UpsertReleaseNotesResult, String> {
    let token = require_github_token()?;
    let (owner, repo) = owner_repo(owner, repo)?;
    let tag_name = normalize_release_tag(tag)?;
    let name = title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(tag_name.as_str())
        .to_string();
    let body = notes.unwrap_or_default();

    emit_release_progress(10, "检查 GitHub Release…");

    // Explicit update-by-id path (selected Release in UI).
    if let Some(id) = release_id.filter(|v| *v > 0) {
        emit_release_progress(45, "更新 Release 说明…");
        let updated = github_patch_release_notes(&owner, &repo, &token, id, &name, &body)?;
        emit_release_progress(100, "说明已更新");
        return Ok(UpsertReleaseNotesResult {
            tag_name: if updated.tag_name.is_empty() {
                tag_name
            } else {
                updated.tag_name
            },
            html_url: updated.html_url,
            created: false,
        });
    }

    let get_url =
        format!("https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag_name}");
    match github_get_json(&get_url, Some(&token)) {
        Ok(text) => {
            let existing: GhRelease = serde_json::from_str(&text)
                .map_err(|e| format!("解析已有 Release 失败：{e}"))?;
            let release_id = existing
                .id
                .ok_or_else(|| "Release 缺少 id".to_string())?;
            emit_release_progress(45, "更新 Release 说明…");
            let updated =
                github_patch_release_notes(&owner, &repo, &token, release_id, &name, &body)?;
            emit_release_progress(100, "说明已更新");
            Ok(UpsertReleaseNotesResult {
                tag_name,
                html_url: if updated.html_url.is_empty() {
                    existing.html_url
                } else {
                    updated.html_url
                },
                created: false,
            })
        }
        Err(e) if e.contains("HTTP 404") || e.contains("status code 404") => {
            emit_release_progress(40, "创建 Release（仅说明）…");
            let created = ensure_release(&owner, &repo, &token, &tag_name, &name, &body)?;
            emit_release_progress(100, "Release 已创建");
            Ok(UpsertReleaseNotesResult {
                tag_name,
                html_url: created.html_url,
                created: true,
            })
        }
        Err(e) => Err(e),
    }
}

fn gitee_patch_release_notes(
    owner: &str,
    repo: &str,
    token: &str,
    release_id: u64,
    tag_name: &str,
    name: &str,
    body: &str,
) -> Result<GiteeRelease, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/releases/{release_id}");
    // PATCH requires tag_name + name + body every time (Gitee swagger quirk).
    let (status, text) = gitee_send_form(
        "PATCH",
        &url,
        &[
            ("access_token", token),
            ("tag_name", tag_name),
            ("name", name),
            ("body", body),
        ],
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新 Gitee Release 说明失败 HTTP {status}：{}",
            text.chars().take(240).collect::<String>()
        ));
    }
    serde_json::from_str(&text).map_err(|e| format!("解析更新后的 Gitee Release 失败：{e}"))
}

/// Create or update a Gitee Release description without uploading attach files.
/// Prefer `release_id` when updating an already-known Release (avoids accidental creates).
pub fn upsert_gitee_release_notes(
    tag: &str,
    title: Option<String>,
    notes: Option<String>,
    owner: Option<String>,
    repo: Option<String>,
    release_id: Option<u64>,
) -> Result<UpsertReleaseNotesResult, String> {
    let token = require_gitee_token()?;
    let (owner, repo) = gitee_owner_repo(owner, repo)?;
    let tag_name = normalize_release_tag(tag)?;
    let name = title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(tag_name.as_str())
        .to_string();
    // Gitee rejects empty body on create/PATCH.
    let body = gitee_nonempty_body(&notes.unwrap_or_default(), &name);

    emit_release_progress(10, "检查 Gitee Release…");

    if let Some(id) = release_id.filter(|v| *v > 0) {
        emit_release_progress(45, "更新 Gitee Release 说明…");
        let updated =
            gitee_patch_release_notes(&owner, &repo, &token, id, &tag_name, &name, &body)?;
        emit_release_progress(100, "说明已更新");
        return Ok(UpsertReleaseNotesResult {
            tag_name: if updated.tag_name.is_empty() {
                tag_name
            } else {
                updated.tag_name
            },
            html_url: updated.html_url.unwrap_or_else(|| {
                format!("https://gitee.com/{owner}/{repo}/releases/{id}")
            }),
            created: false,
        });
    }

    match gitee_get_release_by_tag(&owner, &repo, &token, &tag_name)? {
        Some(existing) => {
            let release_id = existing
                .id
                .ok_or_else(|| "Gitee Release 缺少 id".to_string())?;
            emit_release_progress(45, "更新 Gitee Release 说明…");
            let updated = gitee_patch_release_notes(
                &owner,
                &repo,
                &token,
                release_id,
                &tag_name,
                &name,
                &body,
            )?;
            emit_release_progress(100, "说明已更新");
            Ok(UpsertReleaseNotesResult {
                tag_name,
                html_url: updated.html_url.unwrap_or_else(|| {
                    existing.html_url.unwrap_or_else(|| {
                        format!("https://gitee.com/{owner}/{repo}/releases")
                    })
                }),
                created: false,
            })
        }
        None => {
            emit_release_progress(40, "创建 Gitee Release（仅说明）…");
            let created =
                gitee_ensure_release(&owner, &repo, &token, &tag_name, &name, &body)?;
            emit_release_progress(100, "Release 已创建");
            Ok(UpsertReleaseNotesResult {
                tag_name,
                html_url: created.html_url.unwrap_or_else(|| {
                    format!("https://gitee.com/{owner}/{repo}/releases")
                }),
                created: true,
            })
        }
    }
}
