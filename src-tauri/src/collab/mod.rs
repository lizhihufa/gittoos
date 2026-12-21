//! Collaboration APIs for GitHub / Gitee: members, PRs, issues.

mod gitee;
mod github;

use crate::git::{
    ensure_git, local_proxy, provider_access_token, run_git, run_git_timeout, Provider,
};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collaborator {
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    /// pull | triage | push | maintain | admin
    pub permission: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestInfo {
    pub number: u64,
    pub title: String,
    pub body: String,
    pub state: String,
    pub draft: bool,
    pub html_url: String,
    pub user_login: String,
    pub user_avatar: String,
    pub head_ref: String,
    pub head_sha: String,
    pub base_ref: String,
    pub created_at: String,
    pub updated_at: String,
    pub mergeable: Option<bool>,
    pub merged: bool,
    pub comments: u64,
    pub commits: u64,
    pub additions: u64,
    pub deletions: u64,
    pub changed_files: u64,
    /// Labels on the PR.
    #[serde(default)]
    pub labels: Vec<String>,
    /// Gitee: 审查人; GitHub: unused (see requested_reviewers).
    #[serde(default)]
    pub reviewers: Vec<String>,
    /// Gitee: 测试人.
    #[serde(default)]
    pub testers: Vec<String>,
    /// GitHub: pending review requests.
    #[serde(default)]
    pub requested_reviewers: Vec<String>,
    #[serde(default)]
    pub milestone: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueInfo {
    /// GitHub: decimal id. Gitee: string ident (e.g. I1A2B3) — not always numeric.
    pub number: String,
    pub title: String,
    pub body: String,
    pub state: String,
    pub html_url: String,
    pub user_login: String,
    pub user_avatar: String,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
    pub comments: u64,
    pub created_at: String,
    pub updated_at: String,
    pub is_pull_request: bool,
    #[serde(default)]
    pub milestone: String,
    /// Gitee priority when present; else empty (use labels on GitHub).
    #[serde(default)]
    pub priority: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelInfo {
    pub name: String,
    pub color: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MilestoneInfo {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub description: String,
    pub open_issues: u64,
    pub closed_issues: u64,
    pub due_on: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueComment {
    pub id: u64,
    pub body: String,
    pub user_login: String,
    pub user_avatar: String,
    pub created_at: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoMeta {
    pub full_name: String,
    pub html_url: String,
    pub default_branch: String,
    pub private: bool,
    pub fork: bool,
    pub parent_full_name: String,
    pub parent_html_url: String,
    pub parent_default_branch: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchPushStatus {
    pub branch: String,
    pub remote: String,
    pub local_sha: String,
    pub remote_sha: String,
    pub exists_on_remote: bool,
    pub needs_push: bool,
}

fn parse_provider(raw: &str) -> Result<Provider, String> {
    Provider::parse(raw).map_err(|e| e.to_string())
}

fn require_token(provider: Provider) -> Result<String, String> {
    provider_access_token(provider)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| {
            format!(
                "尚未登录 {}，请先在设置 → 账号登录",
                match provider {
                    Provider::Github => "GitHub",
                    Provider::Gitee => "Gitee",
                }
            )
        })
}

pub(crate) fn http_agent(timeout_secs: u64) -> ureq::Agent {
    let mut builder = ureq::AgentBuilder::new().timeout(Duration::from_secs(timeout_secs));
    if let Some(proxy) = local_proxy() {
        if let Ok(p) = ureq::Proxy::new(&proxy) {
            builder = builder.proxy(p);
        }
    }
    builder.build()
}

pub(crate) fn normalize_perm(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "admin" | "manage" | "owner" => "admin".into(),
        "maintain" => "maintain".into(),
        "triage" => "triage".into(),
        "pull" | "read" | "guest" => "pull".into(),
        _ => "push".into(),
    }
}

/// API owner/repo never include a trailing `.git` (common in remote URLs).
fn normalize_owner_repo(owner: &str, repo: &str) -> Result<(String, String), String> {
    let owner = owner.trim().to_string();
    let mut repo = repo.trim().to_string();
    while repo.to_ascii_lowercase().ends_with(".git") {
        repo.truncate(repo.len().saturating_sub(4));
    }
    if owner.is_empty() || repo.is_empty() {
        return Err("仓库 owner/repo 无效".into());
    }
    Ok((owner, repo))
}

pub fn list_collaborators(
    provider_raw: &str,
    owner: &str,
    repo: &str,
) -> Result<Vec<Collaborator>, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    match provider {
        Provider::Github => github::list_collaborators(&token, &owner, &repo),
        Provider::Gitee => gitee::list_collaborators(&token, &owner, &repo),
    }
}

pub fn add_collaborator(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    username: &str,
    permission: &str,
) -> Result<String, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let username = username.trim();
    if username.is_empty() {
        return Err("请填写要邀请的用户名".into());
    }
    if username.chars().any(|c| c.is_whitespace()) {
        return Err(
            "请填写对方的登录用户名（不能含空格）。昵称无效，请用 Gitee/GitHub 账号名。"
                .into(),
        );
    }
    let perm = normalize_perm(permission);
    match provider {
        Provider::Github => github::add_collaborator(&token, &owner, &repo, username, &perm),
        Provider::Gitee => gitee::add_collaborator(&token, &owner, &repo, username, &perm),
    }
}

pub fn remove_collaborator(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    username: &str,
) -> Result<String, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let username = username.trim();
    if username.is_empty() {
        return Err("用户名不能为空".into());
    }
    match provider {
        Provider::Github => github::remove_collaborator(&token, owner, repo, username),
        Provider::Gitee => gitee::remove_collaborator(&token, owner, repo, username),
    }
}

pub fn list_pull_requests(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    state: &str,
) -> Result<Vec<PullRequestInfo>, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let raw = state.trim().to_ascii_lowercase();
    let merged_only = raw == "merged";
    let state = match raw.as_str() {
        "closed" | "merged" => "closed",
        "all" => "all",
        _ => "open",
    };
    let mut list = match provider {
        Provider::Github => github::list_pull_requests(&token, &owner, &repo, state)?,
        Provider::Gitee => gitee::list_pull_requests(&token, &owner, &repo, state)?,
    };
    if merged_only {
        list.retain(|p| p.merged);
        list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    }
    Ok(list)
}

pub fn get_pull_request(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    match provider {
        Provider::Github => github::get_pull_request(&token, owner, repo, number),
        Provider::Gitee => gitee::get_pull_request(&token, owner, repo, number),
    }
}

pub fn create_pull_request(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    title: &str,
    body: &str,
    head: &str,
    base: &str,
    draft: bool,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let title = title.trim();
    let head = head.trim();
    let base = base.trim();
    if title.is_empty() || head.is_empty() || base.is_empty() {
        return Err("请填写标题、源分支和目标分支".into());
    }
    match provider {
        Provider::Github => {
            github::create_pull_request(&token, owner, repo, title, body, head, base, draft)
        }
        Provider::Gitee => {
            gitee::create_pull_request(&token, owner, repo, title, body, head, base)
        }
    }
}

pub fn merge_pull_request(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
    method: &str,
) -> Result<String, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let method = match method.trim().to_ascii_lowercase().as_str() {
        "squash" => "squash",
        "rebase" => "rebase",
        _ => "merge",
    };
    match provider {
        Provider::Github => github::merge_pull_request(&token, &owner, &repo, number, method),
        Provider::Gitee => gitee::merge_pull_request(&token, &owner, &repo, number, method),
    }
}

/// Review / test a PR.
/// - GitHub: `action` = approve | request_changes | comment; `body` optional for approve.
/// - Gitee: `approve` (审查) or `test` (测试); `force` lets admins force-pass.
pub fn review_pull_request(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
    action: &str,
    body: &str,
    force: bool,
) -> Result<String, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    match provider {
        Provider::Github => {
            let act = action.trim().to_ascii_lowercase();
            if act == "test" {
                return Err("GitHub 无独立「测试通过」步骤，请直接合并或处理 Checks。".into());
            }
            github::review_pull_request(&token, &owner, &repo, number, action, body)
        }
        Provider::Gitee => {
            let act = action.trim().to_ascii_lowercase();
            match act.as_str() {
                "test" => gitee::test_pull_request(&token, &owner, &repo, number, force),
                "request_changes" | "changes" | "comment" => Err(
                    "Gitee 审查仅支持「通过」。请求修改请用评论，或到网页操作。".into(),
                ),
                _ => gitee::review_pull_request(&token, &owner, &repo, number, force),
            }
        }
    }
}

pub fn close_pull_request(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    match provider {
        Provider::Github => github::close_pull_request(&token, owner, repo, number),
        Provider::Gitee => gitee::close_pull_request(&token, owner, repo, number),
    }
}

pub fn list_issues(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    state: &str,
) -> Result<Vec<IssueInfo>, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let state = match state.trim().to_ascii_lowercase().as_str() {
        "closed" => "closed",
        "all" => "all",
        _ => "open",
    };
    match provider {
        Provider::Github => github::list_issues(&token, owner, repo, state),
        Provider::Gitee => gitee::list_issues(&token, owner, repo, state),
    }
}

pub fn create_issue(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    title: &str,
    body: &str,
    labels: Vec<String>,
    assignees: Vec<String>,
    milestone_number: Option<u64>,
    priority: &str,
) -> Result<IssueInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let title = title.trim();
    if title.is_empty() {
        return Err("请填写 Issue 标题".into());
    }
    let mut issue = match provider {
        Provider::Github => github::create_issue(
            &token,
            &owner,
            &repo,
            title,
            body,
            &labels,
            &assignees,
            milestone_number,
        )?,
        Provider::Gitee => gitee::create_issue(
            &token,
            &owner,
            &repo,
            title,
            body,
            &labels,
            &assignees,
            milestone_number,
        )?,
    };
    let p = priority.trim();
    if !p.is_empty() {
        issue = match provider {
            Provider::Github => {
                github::set_issue_priority(&token, &owner, &repo, &issue.number, p)?
            }
            Provider::Gitee => {
                gitee::set_issue_priority(&token, &owner, &repo, &issue.number, p)?
            }
        };
    }
    Ok(issue)
}

pub fn set_issue_state(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
    state: &str,
) -> Result<IssueInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    let raw = state.trim().to_ascii_lowercase();
    match provider {
        Provider::Github => {
            // GitHub has no "progressing"; treat it as open (board uses a label).
            let state = if raw == "closed" { "closed" } else { "open" };
            github::set_issue_state(&token, owner, repo, number, state)
        }
        Provider::Gitee => {
            let state = match raw.as_str() {
                "closed" => "closed",
                "progressing" | "progress" => "progressing",
                _ => "open",
            };
            gitee::set_issue_state(&token, owner, repo, number, state)
        }
    }
}

pub fn list_issue_comments(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
) -> Result<Vec<IssueComment>, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    match provider {
        Provider::Github => github::list_issue_comments(&token, owner, repo, number),
        Provider::Gitee => gitee::list_issue_comments(&token, owner, repo, number),
    }
}

pub fn add_issue_comment(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
    body: &str,
) -> Result<IssueComment, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    let body = body.trim();
    if body.is_empty() {
        return Err("评论内容不能为空".into());
    }
    match provider {
        Provider::Github => github::add_issue_comment(&token, owner, repo, number, body),
        Provider::Gitee => gitee::add_issue_comment(&token, owner, repo, number, body),
    }
}

/// PR conversation comments (GitHub shares issue comment API; Gitee uses pulls comments).
pub fn list_pr_comments(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<Vec<IssueComment>, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let n = number.to_string();
    match provider {
        Provider::Github => github::list_issue_comments(&token, owner, repo, &n),
        Provider::Gitee => gitee::list_pr_comments(&token, owner, repo, number),
    }
}

pub fn add_pr_comment(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
    body: &str,
) -> Result<IssueComment, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let body = body.trim();
    if body.is_empty() {
        return Err("评论内容不能为空".into());
    }
    let n = number.to_string();
    match provider {
        Provider::Github => github::add_issue_comment(&token, owner, repo, &n, body),
        Provider::Gitee => gitee::add_pr_comment(&token, owner, repo, number, body),
    }
}

/// Whether local branch tip is missing or behind on the given remote.
pub fn branch_push_status(
    repo_path: &str,
    remote: &str,
    branch: &str,
) -> Result<BranchPushStatus, String> {
    let remote = remote.trim();
    let branch = branch.trim();
    if remote.is_empty() || branch.is_empty() {
        return Err("请指定远程与分支".into());
    }
    let git = ensure_git().map_err(|e| e.to_string())?;
    let repo = Path::new(repo_path);
    if !repo.is_dir() {
        return Err("本地仓库路径无效".into());
    }
    let local = run_git(
        &git,
        repo,
        &["rev-parse", "--verify", &format!("refs/heads/{branch}")],
    )
    .map_err(|e| e.to_string())?;
    let local_sha = local.stdout.trim().to_string();
    if local_sha.is_empty() {
        return Err(format!("本地没有分支「{branch}」"));
    }
    let ls = run_git_timeout(
        &git,
        repo,
        &[
            "ls-remote",
            "--heads",
            remote,
            &format!("refs/heads/{branch}"),
        ],
        30,
    )
    .map_err(|e| e.to_string())?;
    let remote_sha = ls
        .stdout
        .lines()
        .find_map(|line| {
            let mut parts = line.split_whitespace();
            let hash = parts.next()?.trim();
            let refr = parts.next()?.trim();
            if refr.ends_with(&format!("refs/heads/{branch}")) || refr.ends_with(branch) {
                Some(hash.to_string())
            } else {
                None
            }
        })
        .unwrap_or_default();
    let exists_on_remote = !remote_sha.is_empty();
    let needs_push = !exists_on_remote || remote_sha != local_sha;
    Ok(BranchPushStatus {
        branch: branch.to_string(),
        remote: remote.to_string(),
        local_sha: local_sha.chars().take(7).collect(),
        remote_sha: remote_sha.chars().take(7).collect(),
        exists_on_remote,
        needs_push,
    })
}

/// Push a local branch to `remote` (sets upstream). Used before creating a PR.
pub fn push_branch(repo_path: &str, remote: &str, branch: &str) -> Result<String, String> {
    let remote = remote.trim();
    let branch = branch.trim();
    if remote.is_empty() || branch.is_empty() {
        return Err("请指定远程与分支".into());
    }
    let git = ensure_git().map_err(|e| e.to_string())?;
    let repo = Path::new(repo_path);
    if !repo.is_dir() {
        return Err("本地仓库路径无效".into());
    }
    let out = run_git_timeout(
        &git,
        repo,
        &["push", "--progress", "-u", remote, branch],
        180,
    )
    .map_err(|e| e.to_string())?;
    let text = format!("{}\n{}", out.stdout.trim(), out.stderr.trim())
        .trim()
        .to_string();
    if text.is_empty() {
        Ok(format!("已推送 {branch} → {remote}"))
    } else {
        Ok(text)
    }
}

pub fn get_repo_meta(
    provider_raw: &str,
    owner: &str,
    repo: &str,
) -> Result<RepoMeta, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    match provider {
        Provider::Github => github::get_repo_meta(&token, &owner, &repo),
        Provider::Gitee => gitee::get_repo_meta(&token, &owner, &repo),
    }
}

fn clean_login_list(logins: &[String]) -> Result<Vec<String>, String> {
    let out: Vec<String> = logins
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if out.is_empty() {
        Err("请指定至少一个用户名".into())
    } else {
        Ok(out)
    }
}

/// Add PR reviewers (Gitee assignees / GitHub requested_reviewers) or Gitee testers.
/// `kind`: `reviewers` | `testers` (testers = Gitee only).
pub fn add_pr_assignees(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
    kind: &str,
    logins: Vec<String>,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let logins = clean_login_list(&logins)?;
    let kind = kind.trim().to_ascii_lowercase();
    match provider {
        Provider::Github => {
            if kind == "testers" || kind == "tester" {
                return Err("GitHub 无独立测试人，请使用审查人".into());
            }
            github::request_reviewers(&token, &owner, &repo, number, &logins)
        }
        Provider::Gitee => {
            let field = if kind == "testers" || kind == "tester" {
                "testers"
            } else {
                "assignees"
            };
            gitee::add_pr_members(&token, &owner, &repo, number, field, &logins)
        }
    }
}

/// Remove PR reviewers / testers.
pub fn remove_pr_assignees(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
    kind: &str,
    logins: Vec<String>,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let logins = clean_login_list(&logins)?;
    let kind = kind.trim().to_ascii_lowercase();
    match provider {
        Provider::Github => {
            if kind == "testers" || kind == "tester" {
                return Err("GitHub 无独立测试人".into());
            }
            github::remove_requested_reviewers(&token, &owner, &repo, number, &logins)
        }
        Provider::Gitee => {
            let field = if kind == "testers" || kind == "tester" {
                "testers"
            } else {
                "assignees"
            };
            gitee::remove_pr_members(&token, &owner, &repo, number, field, &logins)
        }
    }
}

pub fn list_labels(
    provider_raw: &str,
    owner: &str,
    repo: &str,
) -> Result<Vec<LabelInfo>, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    match provider {
        Provider::Github => github::list_labels(&token, &owner, &repo),
        Provider::Gitee => gitee::list_labels(&token, &owner, &repo),
    }
}

pub fn list_milestones(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    state: &str,
) -> Result<Vec<MilestoneInfo>, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    match provider {
        Provider::Github => github::list_milestones(&token, &owner, &repo, state),
        Provider::Gitee => gitee::list_milestones(&token, &owner, &repo, state),
    }
}

pub fn set_issue_labels(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
    labels: Vec<String>,
) -> Result<IssueInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    match provider {
        Provider::Github => github::set_issue_labels(&token, &owner, &repo, number, &labels),
        Provider::Gitee => gitee::set_issue_labels(&token, &owner, &repo, number, &labels),
    }
}

pub fn set_issue_milestone(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
    milestone_number: Option<u64>,
) -> Result<IssueInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    match provider {
        Provider::Github => {
            github::set_issue_milestone(&token, &owner, &repo, number, milestone_number)
        }
        Provider::Gitee => {
            gitee::set_issue_milestone(&token, &owner, &repo, number, milestone_number)
        }
    }
}

pub fn set_pr_labels(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
    labels: Vec<String>,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    match provider {
        Provider::Github => github::set_pr_labels(&token, &owner, &repo, number, &labels),
        Provider::Gitee => gitee::set_pr_labels(&token, &owner, &repo, number, &labels),
    }
}

pub fn set_pr_milestone(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: u64,
    milestone_number: Option<u64>,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    match provider {
        Provider::Github => {
            github::set_pr_milestone(&token, &owner, &repo, number, milestone_number)
        }
        Provider::Gitee => {
            gitee::set_pr_milestone(&token, &owner, &repo, number, milestone_number)
        }
    }
}

pub fn set_issue_priority(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
    priority: &str,
) -> Result<IssueInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    match provider {
        Provider::Github => {
            github::set_issue_priority(&token, &owner, &repo, number, priority)
        }
        Provider::Gitee => gitee::set_issue_priority(&token, &owner, &repo, number, priority),
    }
}

pub fn add_issue_assignees(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
    logins: Vec<String>,
) -> Result<IssueInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    let logins = clean_login_list(&logins)?;
    match provider {
        Provider::Github => {
            github::add_issue_assignees(&token, &owner, &repo, number, &logins)
        }
        Provider::Gitee => gitee::add_issue_assignees(&token, &owner, &repo, number, &logins),
    }
}

pub fn remove_issue_assignees(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    number: &str,
    logins: Vec<String>,
) -> Result<IssueInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let (owner, repo) = normalize_owner_repo(owner, repo)?;
    let number = number.trim();
    if number.is_empty() {
        return Err("Issue 编号无效".into());
    }
    let logins = clean_login_list(&logins)?;
    match provider {
        Provider::Github => {
            github::remove_issue_assignees(&token, &owner, &repo, number, &logins)
        }
        Provider::Gitee => {
            gitee::remove_issue_assignees(&token, &owner, &repo, number, &logins)
        }
    }
}

/// Fetch PR head into a local branch and check it out.
pub fn checkout_pull_request(
    repo_path: &str,
    provider_raw: &str,
    remote: &str,
    number: u64,
    local_branch: &str,
) -> Result<String, String> {
    let provider = parse_provider(provider_raw)?;
    let remote = remote.trim();
    if remote.is_empty() {
        return Err("请指定远程名（如 origin / gitee）".into());
    }
    let branch = {
        let t = local_branch.trim();
        if t.is_empty() {
            format!("pr-{number}")
        } else {
            t.to_string()
        }
    };
    let git = ensure_git().map_err(|e| e.to_string())?;
    let repo = Path::new(repo_path);
    if !repo.is_dir() {
        return Err("本地仓库路径无效".into());
    }
    let refspec = match provider {
        Provider::Github => format!("pull/{number}/head:{branch}"),
        Provider::Gitee => format!("pull/{number}/HEAD:{branch}"),
    };
    run_git_timeout(
        &git,
        repo,
        &["fetch", remote, &refspec],
        120,
    )
    .map_err(|e| e.to_string())?;
    run_git(&git, repo, &["checkout", &branch]).map_err(|e| e.to_string())?;
    Ok(format!("已检出 PR #{number} 到本地分支 {branch}"))
}

/// Create a PR from this fork toward its upstream parent.
pub fn create_upstream_pull_request(
    provider_raw: &str,
    owner: &str,
    repo: &str,
    title: &str,
    body: &str,
    head_branch: &str,
    base_branch: &str,
) -> Result<PullRequestInfo, String> {
    let provider = parse_provider(provider_raw)?;
    let token = require_token(provider)?;
    let meta = get_repo_meta(provider_raw, owner, repo)?;
    if !meta.fork || meta.parent_full_name.is_empty() {
        return Err("当前仓库不是 fork，无法向上游开 PR".into());
    }
    let (parent_owner, parent_repo) = {
        let mut parts = meta.parent_full_name.splitn(2, '/');
        let o = parts.next().unwrap_or("").trim();
        let r = parts.next().unwrap_or("").trim();
        if o.is_empty() || r.is_empty() {
            return Err(format!("无法解析上游仓库：{}", meta.parent_full_name));
        }
        (o.to_string(), r.to_string())
    };
    let head_branch = head_branch.trim();
    let base = if base_branch.trim().is_empty() {
        meta.parent_default_branch.clone()
    } else {
        base_branch.trim().to_string()
    };
    if head_branch.is_empty() {
        return Err("请填写源分支".into());
    }
    let title = if title.trim().is_empty() {
        format!("Update from {owner}/{repo}")
    } else {
        title.trim().to_string()
    };
    // head for upstream PR: forkOwner:branch
    let head = format!("{owner}:{head_branch}");
    match provider {
        Provider::Github => github::create_pull_request(
            &token,
            &parent_owner,
            &parent_repo,
            &title,
            body,
            &head,
            &base,
            false,
        ),
        Provider::Gitee => gitee::create_pull_request(
            &token,
            &parent_owner,
            &parent_repo,
            &title,
            body,
            &head,
            &base,
        ),
    }
}
