//! GitHub Pages management via REST API.
//!
//! Docs: https://docs.github.com/en/rest/pages

use crate::git::{github_access_token, local_proxy};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubPagesStatus {
    pub enabled: bool,
    pub url: String,
    pub html_url: String,
    pub status: String,
    pub cname: String,
    pub build_type: String,
    pub source_branch: String,
    pub source_path: String,
    pub public: bool,
    pub https_enforced: bool,
    pub latest_build_status: String,
    pub latest_build_url: String,
    pub has_token: bool,
}

impl Default for GithubPagesStatus {
    fn default() -> Self {
        Self {
            enabled: false,
            url: String::new(),
            html_url: String::new(),
            status: String::new(),
            cname: String::new(),
            build_type: String::new(),
            source_branch: String::new(),
            source_path: "/docs".to_string(),
            public: true,
            https_enforced: false,
            latest_build_status: String::new(),
            latest_build_url: String::new(),
            has_token: false,
        }
    }
}

/// GitHub often returns explicit `null` for unset string fields; `#[serde(default)]`
/// alone only covers missing keys, not null.
fn null_as_empty<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<String>::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

#[derive(Debug, Deserialize)]
struct PagesApiSource {
    #[serde(default, deserialize_with = "null_as_empty")]
    branch: String,
    #[serde(default, deserialize_with = "null_as_empty")]
    path: String,
}

#[derive(Debug, Deserialize)]
struct PagesApiResponse {
    #[serde(default, deserialize_with = "null_as_empty")]
    url: String,
    #[serde(default, deserialize_with = "null_as_empty")]
    html_url: String,
    #[serde(default, deserialize_with = "null_as_empty")]
    status: String,
    #[serde(default)]
    cname: Option<String>,
    #[serde(default)]
    build_type: Option<String>,
    #[serde(default)]
    source: Option<PagesApiSource>,
    #[serde(default)]
    public: Option<bool>,
    #[serde(default)]
    https_enforced: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct PagesBuildApi {
    #[serde(default, deserialize_with = "null_as_empty")]
    status: String,
    #[serde(default, deserialize_with = "null_as_empty")]
    url: String,
}

fn http_agent() -> ureq::Agent {
    let mut builder = ureq::AgentBuilder::new().timeout(Duration::from_secs(45));
    if let Some(proxy) = local_proxy() {
        if let Ok(p) = ureq::Proxy::new(&proxy) {
            builder = builder.proxy(p);
        }
    }
    builder.build()
}

fn require_token() -> Result<String, String> {
    github_access_token()
        .map_err(|e| e.to_string())?
        .filter(|t| !t.trim().is_empty())
        .ok_or_else(|| "请先登录 GitHub".to_string())
}

fn normalize_owner_repo(owner: &str, repo: &str) -> Result<(String, String), String> {
    let owner = owner.trim().trim_matches('/').to_string();
    let repo = repo
        .trim()
        .trim_matches('/')
        .trim_end_matches(".git")
        .to_string();
    if owner.is_empty() || repo.is_empty() {
        return Err("请指定 GitHub 仓库 owner/repo".to_string());
    }
    Ok((owner, repo))
}

fn normalize_path(path: &str) -> String {
    let p = path.trim();
    if p.is_empty() || p == "/" {
        "/".to_string()
    } else if p == "/docs" || p.eq_ignore_ascii_case("docs") {
        "/docs".to_string()
    } else {
        // GitHub only accepts "/" or "/docs" for legacy branch builds.
        "/".to_string()
    }
}

fn github_request(
    method: &str,
    url: &str,
    token: &str,
    body: Option<serde_json::Value>,
) -> Result<(u16, String), String> {
    let agent = http_agent();
    let mut req = match method {
        "GET" => agent.get(url),
        "POST" => agent.post(url),
        "PUT" => agent.put(url),
        "DELETE" => agent.delete(url),
        other => return Err(format!("不支持的 HTTP 方法：{other}")),
    };
    req = req
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "qingzhi")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .set("Authorization", &format!("Bearer {token}"));

    let result = if let Some(json) = body {
        req.send_json(json)
    } else {
        req.call()
    };

    match result {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.into_string().unwrap_or_default();
            Ok((status, text))
        }
        Err(ureq::Error::Status(code, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            Ok((code, text))
        }
        Err(e) => Err(format!("请求 GitHub Pages 失败：{e}")),
    }
}

fn short_err_body(body: &str) -> String {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return "无详情".to_string();
    }
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if let Some(msg) = v.get("message").and_then(|m| m.as_str()) {
            let mut out = msg.to_string();
            if let Some(errors) = v.get("errors").and_then(|e| e.as_array()) {
                let details: Vec<String> = errors
                    .iter()
                    .filter_map(|e| {
                        e.get("message")
                            .and_then(|m| m.as_str())
                            .map(|s| s.to_string())
                    })
                    .collect();
                if !details.is_empty() {
                    out.push_str("（");
                    out.push_str(&details.join("；"));
                    out.push('）');
                }
            }
            return out;
        }
    }
    trimmed.chars().take(220).collect()
}

fn parse_pages_status(body: &str, has_token: bool) -> Result<GithubPagesStatus, String> {
    let api: PagesApiResponse = serde_json::from_str(body)
        .map_err(|e| format!("解析 Pages 状态失败：{e}"))?;
    let source = api.source.unwrap_or(PagesApiSource {
        branch: String::new(),
        path: "/".to_string(),
    });
    Ok(GithubPagesStatus {
        enabled: true,
        url: api.url,
        html_url: api.html_url,
        status: api.status,
        cname: api.cname.unwrap_or_default(),
        build_type: api.build_type.unwrap_or_default(),
        source_branch: source.branch,
        source_path: if source.path.is_empty() {
            "/".to_string()
        } else {
            source.path
        },
        public: api.public.unwrap_or(true),
        https_enforced: api.https_enforced.unwrap_or(false),
        latest_build_status: String::new(),
        latest_build_url: String::new(),
        has_token,
    })
}

fn attach_latest_build(status: &mut GithubPagesStatus, owner: &str, repo: &str, token: &str) {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pages/builds/latest");
    if let Ok((code, body)) = github_request("GET", &url, token, None) {
        if (200..300).contains(&code) {
            if let Ok(build) = serde_json::from_str::<PagesBuildApi>(&body) {
                status.latest_build_status = build.status;
                status.latest_build_url = build.url;
            }
        }
    }
}

pub fn github_pages_status(owner: &str, repo: &str) -> Result<GithubPagesStatus, String> {
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let token = require_token()?;
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pages");
    let (code, body) = github_request("GET", &url, &token, None)?;
    if code == 404 {
        return Ok(GithubPagesStatus {
            has_token: true,
            ..GithubPagesStatus::default()
        });
    }
    if !(200..300).contains(&code) {
        return Err(format!(
            "读取 GitHub Pages 失败（HTTP {code}）：{}",
            short_err_body(&body)
        ));
    }
    let mut status = parse_pages_status(&body, true)?;
    attach_latest_build(&mut status, &owner, &repo, &token);
    Ok(status)
}

/// Enable or update Pages from a branch (`/` or `/docs`).
pub fn github_pages_enable(
    owner: &str,
    repo: &str,
    branch: &str,
    path: &str,
) -> Result<GithubPagesStatus, String> {
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let branch = branch.trim();
    if branch.is_empty() {
        return Err("请指定 Pages 源分支".to_string());
    }
    let path = normalize_path(path);
    let token = require_token()?;
    let pages_url = format!("https://api.github.com/repos/{owner}/{repo}/pages");

    let source = serde_json::json!({
        "branch": branch,
        "path": path,
    });

    // Prefer update when already enabled; otherwise create.
    let existing = github_request("GET", &pages_url, &token, None)?;
    let (code, body) = if existing.0 == 404 {
        github_request(
            "POST",
            &pages_url,
            &token,
            Some(serde_json::json!({
                "build_type": "legacy",
                "source": source,
            })),
        )?
    } else if (200..300).contains(&existing.0) {
        github_request(
            "PUT",
            &pages_url,
            &token,
            Some(serde_json::json!({
                "build_type": "legacy",
                "source": source,
            })),
        )?
    } else {
        return Err(format!(
            "读取 GitHub Pages 失败（HTTP {}）：{}",
            existing.0,
            short_err_body(&existing.1)
        ));
    };

    if !(200..300).contains(&code) {
        return Err(format!(
            "启用 / 更新 GitHub Pages 失败（HTTP {code}）：{}",
            short_err_body(&body)
        ));
    }

    // POST may return empty body; re-fetch status.
    github_pages_status(&owner, &repo)
}

pub fn github_pages_disable(owner: &str, repo: &str) -> Result<GithubPagesStatus, String> {
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let token = require_token()?;
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pages");
    let (code, body) = github_request("DELETE", &url, &token, None)?;
    if code == 404 {
        return Ok(GithubPagesStatus {
            has_token: true,
            ..GithubPagesStatus::default()
        });
    }
    if !(200..300).contains(&code) {
        return Err(format!(
            "关闭 GitHub Pages 失败（HTTP {code}）：{}",
            short_err_body(&body)
        ));
    }
    Ok(GithubPagesStatus {
        has_token: true,
        ..GithubPagesStatus::default()
    })
}

pub fn github_pages_set_cname(
    owner: &str,
    repo: &str,
    cname: &str,
) -> Result<GithubPagesStatus, String> {
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let token = require_token()?;
    let current = github_pages_status(&owner, &repo)?;
    if !current.enabled {
        return Err("请先启用 GitHub Pages".to_string());
    }
    let cname = cname.trim();
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pages");
    let mut payload = serde_json::json!({
        "build_type": if current.build_type.is_empty() {
            "legacy".to_string()
        } else {
            current.build_type.clone()
        },
    });
    if !cname.is_empty() {
        payload["cname"] = serde_json::Value::String(cname.to_string());
    } else {
        payload["cname"] = serde_json::Value::Null;
    }
    if !current.source_branch.is_empty() {
        payload["source"] = serde_json::json!({
            "branch": current.source_branch,
            "path": normalize_path(&current.source_path),
        });
    }
    let (code, body) = github_request("PUT", &url, &token, Some(payload))?;
    if !(200..300).contains(&code) {
        return Err(format!(
            "设置自定义域名失败（HTTP {code}）：{}",
            short_err_body(&body)
        ));
    }
    github_pages_status(&owner, &repo)
}

pub fn github_pages_request_build(owner: &str, repo: &str) -> Result<GithubPagesStatus, String> {
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let token = require_token()?;
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pages/builds");
    let (code, body) = github_request("POST", &url, &token, None)?;
    if !(200..300).contains(&code) {
        return Err(format!(
            "触发 Pages 构建失败（HTTP {code}）：{}",
            short_err_body(&body)
        ));
    }
    github_pages_status(&owner, &repo)
}

pub fn github_pages_web_url(owner: &str, repo: &str) -> Result<String, String> {
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    Ok(format!("https://github.com/{owner}/{repo}/settings/pages"))
}
