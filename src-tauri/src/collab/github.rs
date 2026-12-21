use super::{
    http_agent, Collaborator, IssueComment, IssueInfo, LabelInfo, MilestoneInfo, PullRequestInfo,
    RepoMeta,
};
use serde_json::Value;

fn gh_headers(req: ureq::Request, token: &str) -> ureq::Request {
    req.set("Accept", "application/vnd.github+json")
        .set("User-Agent", "qingzhi")
        .set("X-GitHub-Api-Version", "2022-11-28")
        .set("Authorization", &format!("Bearer {token}"))
}

fn gh_get(token: &str, url: &str) -> Result<String, String> {
    let agent = http_agent(45);
    let req = gh_headers(agent.get(url), token);
    match req.call() {
        Ok(resp) => {
            let status = resp.status();
            let body = resp.into_string().map_err(|e| format!("读取响应失败：{e}"))?;
            if !(200..300).contains(&status) {
                return Err(format!(
                    "GitHub HTTP {status}：{}",
                    body.chars().take(220).collect::<String>()
                ));
            }
            Ok(body)
        }
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            Err(format!(
                "GitHub HTTP {code}：{}",
                body.chars().take(220).collect::<String>()
            ))
        }
        Err(e) => Err(format!("请求 GitHub 失败：{e}")),
    }
}

fn gh_send_json(
    token: &str,
    method: &str,
    url: &str,
    payload: Option<Value>,
) -> Result<(u16, String), String> {
    let agent = http_agent(45);
    let req = match method {
        "POST" => gh_headers(agent.post(url), token),
        "PUT" => gh_headers(agent.request("PUT", url), token),
        "PATCH" => gh_headers(agent.request("PATCH", url), token),
        "DELETE" => gh_headers(agent.delete(url), token),
        _ => return Err(format!("不支持的 HTTP 方法：{method}")),
    };
    let result = match payload {
        Some(p) => req.send_json(p),
        None => req.call().map_err(Into::into),
    };
    match result {
        Ok(resp) => {
            let status = resp.status();
            let body = resp.into_string().unwrap_or_default();
            Ok((status, body))
        }
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            Err(format!(
                "GitHub HTTP {code}：{}",
                body.chars().take(220).collect::<String>()
            ))
        }
        Err(e) => Err(format!("请求 GitHub 失败：{e}")),
    }
}

fn json_str(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn json_u64(v: &Value, key: &str) -> u64 {
    v.get(key)
        .and_then(|x| x.as_u64())
        .or_else(|| v.get(key).and_then(|x| x.as_i64()).map(|n| n as u64))
        .unwrap_or(0)
}

fn json_issue_number(v: &Value) -> String {
    if let Some(s) = v.get("number").and_then(|x| x.as_str()) {
        return s.trim().to_string();
    }
    if let Some(n) = v
        .get("number")
        .and_then(|x| x.as_u64())
        .or_else(|| v.get("number").and_then(|x| x.as_i64()).map(|n| n as u64))
    {
        return n.to_string();
    }
    String::new()
}

fn json_bool(v: &Value, key: &str) -> bool {
    v.get(key).and_then(|x| x.as_bool()).unwrap_or(false)
}

fn user_login(v: &Value) -> String {
    v.get("user")
        .and_then(|u| u.get("login"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn user_avatar(v: &Value) -> String {
    v.get("user")
        .and_then(|u| u.get("avatar_url"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn logins_from(v: &Value, key: &str) -> Vec<String> {
    v.get(key)
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| {
                    a.get("login")
                        .and_then(|n| n.as_str())
                        .map(|s| s.to_string())
                })
                .collect()
        })
        .unwrap_or_default()
}

fn label_names(v: &Value) -> Vec<String> {
    v.get("labels")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|l| {
                    l.get("name")
                        .and_then(|n| n.as_str())
                        .map(|s| s.to_string())
                })
                .collect()
        })
        .unwrap_or_default()
}

fn milestone_title(v: &Value) -> String {
    v.get("milestone")
        .and_then(|m| m.get("title"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn parse_pr(v: &Value) -> PullRequestInfo {
    PullRequestInfo {
        number: json_u64(v, "number"),
        title: json_str(v, "title"),
        body: json_str(v, "body"),
        state: json_str(v, "state"),
        draft: json_bool(v, "draft"),
        html_url: json_str(v, "html_url"),
        user_login: user_login(v),
        user_avatar: user_avatar(v),
        head_ref: v
            .get("head")
            .and_then(|h| h.get("ref"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        head_sha: v
            .get("head")
            .and_then(|h| h.get("sha"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .chars()
            .take(7)
            .collect(),
        base_ref: v
            .get("base")
            .and_then(|h| h.get("ref"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        created_at: json_str(v, "created_at"),
        updated_at: json_str(v, "updated_at"),
        mergeable: v.get("mergeable").and_then(|x| x.as_bool()),
        merged: json_bool(v, "merged"),
        comments: json_u64(v, "comments"),
        commits: json_u64(v, "commits"),
        additions: json_u64(v, "additions"),
        deletions: json_u64(v, "deletions"),
        changed_files: json_u64(v, "changed_files"),
        labels: label_names(v),
        reviewers: Vec::new(),
        testers: Vec::new(),
        requested_reviewers: logins_from(v, "requested_reviewers"),
        milestone: milestone_title(v),
    }
}

fn priority_from_labels(labels: &[String]) -> String {
    for p in ["P0", "P1", "P2", "P3"] {
        if labels.iter().any(|l| l.eq_ignore_ascii_case(p)) {
            return p.to_string();
        }
    }
    String::new()
}

fn parse_issue(v: &Value) -> IssueInfo {
    let labels = label_names(v);
    let priority = priority_from_labels(&labels);
    IssueInfo {
        number: json_issue_number(v),
        title: json_str(v, "title"),
        body: json_str(v, "body"),
        state: json_str(v, "state"),
        html_url: json_str(v, "html_url"),
        user_login: user_login(v),
        user_avatar: user_avatar(v),
        labels,
        assignees: logins_from(v, "assignees"),
        comments: json_u64(v, "comments"),
        created_at: json_str(v, "created_at"),
        updated_at: json_str(v, "updated_at"),
        is_pull_request: v.get("pull_request").is_some(),
        milestone: milestone_title(v),
        priority,
    }
}

pub fn list_collaborators(
    token: &str,
    owner: &str,
    repo: &str,
) -> Result<Vec<Collaborator>, String> {
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/collaborators?per_page=100"
    );
    let body = gh_get(token, &url)?;
    let arr: Vec<Value> = serde_json::from_str(&body).map_err(|e| format!("解析协作者失败：{e}"))?;
    let mut out = Vec::new();
    for u in arr {
        let login = json_str(&u, "login");
        if login.is_empty() {
            continue;
        }
        let perm_url = format!(
            "https://api.github.com/repos/{owner}/{repo}/collaborators/{login}/permission"
        );
        let permission = match gh_get(token, &perm_url) {
            Ok(pbody) => serde_json::from_str::<Value>(&pbody)
                .ok()
                .map(|v| json_str(&v, "permission"))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "push".into()),
            Err(_) => "push".into(),
        };
        out.push(Collaborator {
            login: login.clone(),
            name: json_str(&u, "name"),
            avatar_url: json_str(&u, "avatar_url"),
            permission,
            html_url: json_str(&u, "html_url"),
        });
    }
    Ok(out)
}

pub fn add_collaborator(
    token: &str,
    owner: &str,
    repo: &str,
    username: &str,
    permission: &str,
) -> Result<String, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/collaborators/{username}");
    let (status, body) = gh_send_json(
        token,
        "PUT",
        &url,
        Some(serde_json::json!({ "permission": permission })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "邀请失败 HTTP {status}：{}",
            body.chars().take(220).collect::<String>()
        ));
    }
    Ok(format!("已邀请 {username}（{permission}）"))
}

pub fn remove_collaborator(
    token: &str,
    owner: &str,
    repo: &str,
    username: &str,
) -> Result<String, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/collaborators/{username}");
    let (status, body) = gh_send_json(token, "DELETE", &url, None)?;
    if status != 204 && !(200..300).contains(&status) {
        return Err(format!(
            "移除失败 HTTP {status}：{}",
            body.chars().take(220).collect::<String>()
        ));
    }
    Ok(format!("已移除协作者 {username}"))
}

pub fn list_pull_requests(
    token: &str,
    owner: &str,
    repo: &str,
    state: &str,
) -> Result<Vec<PullRequestInfo>, String> {
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/pulls?state={state}&per_page=50&sort=updated"
    );
    let body = gh_get(token, &url)?;
    let arr: Vec<Value> = serde_json::from_str(&body).map_err(|e| format!("解析 PR 失败：{e}"))?;
    Ok(arr.iter().map(parse_pr).collect())
}

pub fn get_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<PullRequestInfo, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pulls/{number}");
    let body = gh_get(token, &url)?;
    let v: Value = serde_json::from_str(&body).map_err(|e| format!("解析 PR 失败：{e}"))?;
    Ok(parse_pr(&v))
}

pub fn create_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    title: &str,
    body: &str,
    head: &str,
    base: &str,
    draft: bool,
) -> Result<PullRequestInfo, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pulls");
    let (status, resp) = gh_send_json(
        token,
        "POST",
        &url,
        Some(serde_json::json!({
            "title": title,
            "body": body,
            "head": head,
            "base": base,
            "draft": draft,
        })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "创建 PR 失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 PR 失败：{e}"))?;
    Ok(parse_pr(&v))
}

pub fn merge_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    method: &str,
) -> Result<String, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pulls/{number}/merge");
    let (status, resp) = gh_send_json(
        token,
        "PUT",
        &url,
        Some(serde_json::json!({ "merge_method": method })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "合并失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    Ok(format!("已合并 PR #{number}（{method}）"))
}

/// Submit a GitHub PR review: approve | request_changes | comment.
pub fn review_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    action: &str,
    body: &str,
) -> Result<String, String> {
    let event = match action.trim().to_ascii_lowercase().as_str() {
        "request_changes" | "changes" => "REQUEST_CHANGES",
        "comment" => "COMMENT",
        _ => "APPROVE",
    };
    if event != "APPROVE" && body.trim().is_empty() {
        return Err("请求修改或评论时请填写说明".into());
    }
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pulls/{number}/reviews");
    let mut payload = serde_json::json!({ "event": event });
    if !body.trim().is_empty() {
        payload["body"] = Value::String(body.trim().to_string());
    }
    let (status, resp) = gh_send_json(token, "POST", &url, Some(payload))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "审查失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let label = match event {
        "REQUEST_CHANGES" => "已请求修改",
        "COMMENT" => "已发表审查评论",
        _ => "已审查通过",
    };
    Ok(format!("{label} PR #{number}"))
}

pub fn close_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<PullRequestInfo, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/pulls/{number}");
    let (status, resp) = gh_send_json(
        token,
        "PATCH",
        &url,
        Some(serde_json::json!({ "state": "closed" })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "关闭失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 PR 失败：{e}"))?;
    Ok(parse_pr(&v))
}

pub fn list_issues(
    token: &str,
    owner: &str,
    repo: &str,
    state: &str,
) -> Result<Vec<IssueInfo>, String> {
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/issues?state={state}&per_page=50&sort=updated"
    );
    let body = gh_get(token, &url)?;
    let arr: Vec<Value> = serde_json::from_str(&body).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(arr
        .iter()
        .map(parse_issue)
        .filter(|i| !i.is_pull_request)
        .collect())
}

pub fn create_issue(
    token: &str,
    owner: &str,
    repo: &str,
    title: &str,
    body: &str,
    labels: &[String],
    assignees: &[String],
    milestone_number: Option<u64>,
) -> Result<IssueInfo, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues");
    let mut payload = serde_json::json!({ "title": title, "body": body });
    let label_names: Vec<String> = labels
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if !label_names.is_empty() {
        payload["labels"] = Value::from(label_names);
    }
    let assignee_names: Vec<String> = assignees
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if !assignee_names.is_empty() {
        payload["assignees"] = Value::from(assignee_names);
    }
    if let Some(n) = milestone_number {
        payload["milestone"] = Value::from(n);
    }
    let (status, resp) = gh_send_json(token, "POST", &url, Some(payload))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "创建 Issue 失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(parse_issue(&v))
}

pub fn set_issue_state(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    state: &str,
) -> Result<IssueInfo, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}");
    let (status, resp) = gh_send_json(
        token,
        "PATCH",
        &url,
        Some(serde_json::json!({ "state": state })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新 Issue 失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(parse_issue(&v))
}

pub fn list_issue_comments(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
) -> Result<Vec<IssueComment>, String> {
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/issues/{number}/comments?per_page=100"
    );
    let body = gh_get(token, &url)?;
    let arr: Vec<Value> =
        serde_json::from_str(&body).map_err(|e| format!("解析评论失败：{e}"))?;
    Ok(arr
        .iter()
        .map(|v| IssueComment {
            id: json_u64(v, "id"),
            body: json_str(v, "body"),
            user_login: user_login(v),
            user_avatar: user_avatar(v),
            created_at: json_str(v, "created_at"),
            html_url: json_str(v, "html_url"),
        })
        .collect())
}

pub fn add_issue_comment(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    body: &str,
) -> Result<IssueComment, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}/comments");
    let (status, resp) = gh_send_json(
        token,
        "POST",
        &url,
        Some(serde_json::json!({ "body": body })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "发表评论失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析评论失败：{e}"))?;
    Ok(IssueComment {
        id: json_u64(&v, "id"),
        body: json_str(&v, "body"),
        user_login: user_login(&v),
        user_avatar: user_avatar(&v),
        created_at: json_str(&v, "created_at"),
        html_url: json_str(&v, "html_url"),
    })
}

pub fn get_repo_meta(token: &str, owner: &str, repo: &str) -> Result<RepoMeta, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}");
    let body = gh_get(token, &url)?;
    let v: Value = serde_json::from_str(&body).map_err(|e| format!("解析仓库失败：{e}"))?;
    let parent = v.get("parent");
    Ok(RepoMeta {
        full_name: json_str(&v, "full_name"),
        html_url: json_str(&v, "html_url"),
        default_branch: json_str(&v, "default_branch"),
        private: json_bool(&v, "private"),
        fork: json_bool(&v, "fork"),
        parent_full_name: parent
            .and_then(|p| p.get("full_name"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        parent_html_url: parent
            .and_then(|p| p.get("html_url"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string(),
        parent_default_branch: parent
            .and_then(|p| p.get("default_branch"))
            .and_then(|x| x.as_str())
            .unwrap_or("main")
            .to_string(),
    })
}

fn clean_logins(logins: &[String]) -> Result<Vec<String>, String> {
    let out: Vec<String> = logins
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if out.is_empty() {
        return Err("请指定至少一个用户名".into());
    }
    Ok(out)
}

fn parse_label(v: &Value) -> LabelInfo {
    LabelInfo {
        name: json_str(v, "name"),
        color: json_str(v, "color"),
        description: json_str(v, "description"),
    }
}

fn parse_milestone(v: &Value) -> MilestoneInfo {
    MilestoneInfo {
        number: json_u64(v, "number"),
        title: json_str(v, "title"),
        state: json_str(v, "state"),
        description: json_str(v, "description"),
        open_issues: json_u64(v, "open_issues"),
        closed_issues: json_u64(v, "closed_issues"),
        due_on: json_str(v, "due_on"),
    }
}

/// Request reviewers on a GitHub PR.
pub fn request_reviewers(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    logins: &[String],
) -> Result<PullRequestInfo, String> {
    let reviewers = clean_logins(logins)?;
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/requested_reviewers"
    );
    let (status, resp) = gh_send_json(
        token,
        "POST",
        &url,
        Some(serde_json::json!({ "reviewers": reviewers })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "请求审查失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    get_pull_request(token, owner, repo, number)
}

/// Cancel requested reviewers on a GitHub PR.
pub fn remove_requested_reviewers(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    logins: &[String],
) -> Result<PullRequestInfo, String> {
    let reviewers = clean_logins(logins)?;
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/requested_reviewers"
    );
    let (status, resp) = gh_send_json(
        token,
        "DELETE",
        &url,
        Some(serde_json::json!({ "reviewers": reviewers })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "取消审查请求失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    get_pull_request(token, owner, repo, number)
}

pub fn list_labels(token: &str, owner: &str, repo: &str) -> Result<Vec<LabelInfo>, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/labels?per_page=100");
    let body = gh_get(token, &url)?;
    let arr: Vec<Value> =
        serde_json::from_str(&body).map_err(|e| format!("解析标签失败：{e}"))?;
    Ok(arr.iter().map(parse_label).filter(|l| !l.name.is_empty()).collect())
}

pub fn list_milestones(
    token: &str,
    owner: &str,
    repo: &str,
    state: &str,
) -> Result<Vec<MilestoneInfo>, String> {
    let state = match state {
        "closed" => "closed",
        "all" => "all",
        _ => "open",
    };
    let url = format!(
        "https://api.github.com/repos/{owner}/{repo}/milestones?state={state}&per_page=100"
    );
    let body = gh_get(token, &url)?;
    let arr: Vec<Value> =
        serde_json::from_str(&body).map_err(|e| format!("解析里程碑失败：{e}"))?;
    Ok(arr
        .iter()
        .map(parse_milestone)
        .filter(|m| !m.title.is_empty())
        .collect())
}

/// Replace all labels on a GitHub issue/PR (same number space).
pub fn set_issue_labels(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    labels: &[String],
) -> Result<IssueInfo, String> {
    let names: Vec<String> = labels
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}/labels");
    let (status, resp) = gh_send_json(
        token,
        "PUT",
        &url,
        Some(serde_json::json!({ "labels": names })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新标签失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    // Re-fetch issue for full IssueInfo.
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}");
    let body = gh_get(token, &url)?;
    let v: Value = serde_json::from_str(&body).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(parse_issue(&v))
}

pub fn set_issue_milestone(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    milestone_number: Option<u64>,
) -> Result<IssueInfo, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}");
    let payload = match milestone_number {
        Some(n) => serde_json::json!({ "milestone": n }),
        None => serde_json::json!({ "milestone": Value::Null }),
    };
    let (status, resp) = gh_send_json(token, "PATCH", &url, Some(payload))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新里程碑失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(parse_issue(&v))
}

pub fn set_pr_labels(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    labels: &[String],
) -> Result<PullRequestInfo, String> {
    let n = number.to_string();
    let _ = set_issue_labels(token, owner, repo, &n, labels)?;
    get_pull_request(token, owner, repo, number)
}

pub fn set_pr_milestone(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    milestone_number: Option<u64>,
) -> Result<PullRequestInfo, String> {
    let n = number.to_string();
    let _ = set_issue_milestone(token, owner, repo, &n, milestone_number)?;
    get_pull_request(token, owner, repo, number)
}

pub fn get_issue(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
) -> Result<IssueInfo, String> {
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}");
    let body = gh_get(token, &url)?;
    let v: Value = serde_json::from_str(&body).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(parse_issue(&v))
}

fn strip_priority_labels(labels: &[String]) -> Vec<String> {
    labels
        .iter()
        .filter(|l| {
            !matches!(
                l.to_ascii_uppercase().as_str(),
                "P0" | "P1" | "P2" | "P3"
            )
        })
        .cloned()
        .collect()
}

pub fn set_issue_priority(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    priority: &str,
) -> Result<IssueInfo, String> {
    let cur = get_issue(token, owner, repo, number)?;
    let mut labels = strip_priority_labels(&cur.labels);
    let p = priority.trim().to_ascii_uppercase();
    if matches!(p.as_str(), "P0" | "P1" | "P2" | "P3") {
        labels.push(p);
    } else if !priority.trim().is_empty() {
        return Err("优先级仅支持 P0 / P1 / P2 / P3，或留空清除".into());
    }
    set_issue_labels(token, owner, repo, number, &labels)
}

pub fn add_issue_assignees(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    logins: &[String],
) -> Result<IssueInfo, String> {
    let reviewers = clean_logins(logins)?;
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}/assignees");
    let (status, resp) = gh_send_json(
        token,
        "POST",
        &url,
        Some(serde_json::json!({ "assignees": reviewers })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "添加负责人失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    get_issue(token, owner, repo, number)
}

pub fn remove_issue_assignees(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    logins: &[String],
) -> Result<IssueInfo, String> {
    let reviewers = clean_logins(logins)?;
    let url = format!("https://api.github.com/repos/{owner}/{repo}/issues/{number}/assignees");
    let (status, resp) = gh_send_json(
        token,
        "DELETE",
        &url,
        Some(serde_json::json!({ "assignees": reviewers })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "移除负责人失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    get_issue(token, owner, repo, number)
}
