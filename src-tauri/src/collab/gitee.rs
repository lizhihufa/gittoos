use super::{
    http_agent, Collaborator, IssueComment, IssueInfo, LabelInfo, MilestoneInfo, PullRequestInfo,
    RepoMeta,
};
use serde_json::Value;

fn with_token(url: &str, token: &str) -> String {
    let sep = if url.contains('?') { '&' } else { '?' };
    format!("{url}{sep}access_token={token}")
}

/// Path-segment encode for owner/repo/username in Gitee URLs.
fn path_segment(s: &str) -> String {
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

fn summarize_http_body(status: u16, body: &str) -> String {
    let t = body.trim();
    if t.is_empty() {
        return format!("HTTP {status}");
    }
    let looks_html = t.contains('<')
        && (t.to_ascii_lowercase().contains("<html")
            || t.to_ascii_lowercase().contains("<title")
            || t.to_ascii_lowercase().contains("<!doctype"));
    if looks_html {
        return if status == 404 {
            "用户或仓库不存在（404），请确认登录用户名是否正确".into()
        } else {
            format!("请求失败（HTTP {status}）")
        };
    }
    if let Ok(v) = serde_json::from_str::<Value>(t) {
        if let Some(m) = v
            .get("message")
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty())
        {
            let lower = m.to_ascii_lowercase();
            if lower.contains("not found project") || lower.contains("not found") {
                return "Gitee 上找不到该仓库。请确认已创建远程库，且路径为 owner/仓库名（不要带 .git）"
                    .into();
            }
            return m.to_string();
        }
        if let Some(m) = v
            .get("error")
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty())
        {
            return m.to_string();
        }
    }
    let lower = t.to_ascii_lowercase();
    if lower.contains("not found project") {
        return "Gitee 上找不到该仓库。请确认已创建远程库，且路径为 owner/仓库名（不要带 .git）"
            .into();
    }
    if t.contains("未通过设置的审查")
        || (status == 405 && t.contains("审查"))
    {
        return "此 Pull Request 未通过审查。请先点「审查通过」，再合并。".into();
    }
    if t.contains("未通过设置的测试")
        || (status == 405 && t.contains("测试"))
    {
        return "此 Pull Request 未通过测试。请先点「测试通过」，再合并。".into();
    }
    t.chars().take(220).collect()
}

fn ge_post_form(
    token: &str,
    url: &str,
    form: &[(&str, &str)],
) -> Result<(u16, String), String> {
    let agent = http_agent(45);
    let full = with_token(url, token);
    match agent
        .post(&full)
        .set("User-Agent", "qingzhi")
        .send_form(form)
    {
        Ok(resp) => {
            let status = resp.status();
            let body = resp.into_string().unwrap_or_default();
            Ok((status, body))
        }
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            Err(format!(
                "Gitee HTTP {code}：{}",
                summarize_http_body(code, &body)
            ))
        }
        Err(e) => Err(format!("请求 Gitee 失败：{e}")),
    }
}

fn ge_get(token: &str, url: &str) -> Result<String, String> {
    let agent = http_agent(45);
    let full = with_token(url, token);
    match agent.get(&full).set("User-Agent", "qingzhi").call() {
        Ok(resp) => {
            let status = resp.status();
            let body = resp.into_string().map_err(|e| format!("读取响应失败：{e}"))?;
            if !(200..300).contains(&status) {
                return Err(format!(
                    "Gitee HTTP {status}：{}",
                    summarize_http_body(status, &body)
                ));
            }
            Ok(body)
        }
        Err(ureq::Error::Status(code, resp)) => {
            let body = resp.into_string().unwrap_or_default();
            Err(format!(
                "Gitee HTTP {code}：{}",
                summarize_http_body(code, &body)
            ))
        }
        Err(e) => Err(format!("请求 Gitee 失败：{e}")),
    }
}

fn ge_send_json(
    token: &str,
    method: &str,
    url: &str,
    payload: Option<Value>,
) -> Result<(u16, String), String> {
    let agent = http_agent(45);
    let full = with_token(url, token);
    let req = match method {
        "POST" => agent.post(&full),
        "PUT" => agent.request("PUT", &full),
        "PATCH" => agent.request("PATCH", &full),
        "DELETE" => agent.delete(&full),
        _ => return Err(format!("不支持的 HTTP 方法：{method}")),
    }
    .set("User-Agent", "qingzhi")
    .set("Content-Type", "application/json");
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
                "Gitee HTTP {code}：{}",
                summarize_http_body(code, &body)
            ))
        }
        Err(e) => Err(format!("请求 Gitee 失败：{e}")),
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

/// Gitee issue `number` is a string ident (e.g. I1A2B3); numeric JSON also accepted.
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
        .or_else(|| {
            v.get("author")
                .and_then(|u| u.get("login"))
                .and_then(|x| x.as_str())
        })
        .unwrap_or("")
        .to_string()
}

fn user_avatar(v: &Value) -> String {
    v.get("user")
        .and_then(|u| u.get("avatar_url"))
        .and_then(|x| x.as_str())
        .or_else(|| {
            v.get("author")
                .and_then(|u| u.get("avatar_url"))
                .and_then(|x| x.as_str())
        })
        .unwrap_or("")
        .to_string()
}

fn map_gitee_perm(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "admin" | "master" => "admin".into(),
        "developer" | "push" | "write" => "push".into(),
        "reporter" | "pull" | "read" | "guest" => "pull".into(),
        other if !other.is_empty() => other.into(),
        _ => "push".into(),
    }
}

fn gitee_perm_for_api(permission: &str) -> &'static str {
    match permission {
        "admin" => "admin",
        "pull" => "pull",
        _ => "push",
    }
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
        draft: false,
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
        merged: json_bool(v, "merged") || json_str(v, "state") == "merged",
        comments: json_u64(v, "comments"),
        commits: json_u64(v, "commits"),
        additions: json_u64(v, "additions"),
        deletions: json_u64(v, "deletions"),
        changed_files: json_u64(v, "changed_files"),
        labels: label_names(v),
        reviewers: logins_from(v, "assignees"),
        testers: logins_from(v, "testers"),
        requested_reviewers: Vec::new(),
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

fn issue_assignees(v: &Value) -> Vec<String> {
    let mut out = logins_from(v, "assignees");
    if let Some(login) = v
        .get("assignee")
        .and_then(|a| a.get("login"))
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty())
    {
        if !out.iter().any(|x| x == login) {
            out.insert(0, login.to_string());
        }
    }
    for login in logins_from(v, "collaborators") {
        if !out.iter().any(|x| x == &login) {
            out.push(login);
        }
    }
    out
}

fn parse_issue(v: &Value) -> IssueInfo {
    let labels = label_names(v);
    let mut priority = v
        .get("priority")
        .and_then(|p| {
            p.as_str()
                .map(|s| s.to_string())
                .or_else(|| p.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                .or_else(|| p.get("value").and_then(|n| n.as_str()).map(|s| s.to_string()))
        })
        .unwrap_or_default();
    if priority.trim().is_empty() || priority == "不指定" {
        priority = priority_from_labels(&labels);
    }
    IssueInfo {
        number: json_issue_number(v),
        title: json_str(v, "title"),
        body: json_str(v, "body"),
        state: json_str(v, "state"),
        html_url: json_str(v, "html_url"),
        user_login: user_login(v),
        user_avatar: user_avatar(v),
        labels,
        assignees: issue_assignees(v),
        comments: json_u64(v, "comments"),
        created_at: json_str(v, "created_at"),
        updated_at: json_str(v, "updated_at"),
        is_pull_request: false,
        milestone: milestone_title(v),
        priority,
    }
}

pub fn list_collaborators(
    token: &str,
    owner: &str,
    repo: &str,
) -> Result<Vec<Collaborator>, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/collaborators?per_page=100");
    let body = ge_get(token, &url)?;
    let arr: Vec<Value> = serde_json::from_str(&body).map_err(|e| format!("解析协作者失败：{e}"))?;
    Ok(arr
        .iter()
        .filter_map(|u| {
            let login = json_str(u, "login");
            if login.is_empty() {
                return None;
            }
            let permissions = u.get("permissions");
            let permission = permissions
                .and_then(|p| {
                    if p.get("admin").and_then(|x| x.as_bool()) == Some(true) {
                        Some("admin")
                    } else if p.get("push").and_then(|x| x.as_bool()) == Some(true) {
                        Some("push")
                    } else {
                        Some("pull")
                    }
                })
                .map(|s| s.to_string())
                .unwrap_or_else(|| map_gitee_perm(&json_str(u, "role")));
            Some(Collaborator {
                login,
                name: json_str(u, "name"),
                avatar_url: json_str(u, "avatar_url"),
                permission,
                html_url: json_str(u, "html_url"),
            })
        })
        .collect())
}

pub fn add_collaborator(
    token: &str,
    owner: &str,
    repo: &str,
    username: &str,
    permission: &str,
) -> Result<String, String> {
    // Gitee expects `permission` as a query/form field, not a JSON body.
    let url = format!(
        "https://gitee.com/api/v5/repos/{}/{}/collaborators/{}?permission={}",
        path_segment(owner),
        path_segment(repo),
        path_segment(username),
        gitee_perm_for_api(permission),
    );
    let (status, body) = ge_send_json(token, "PUT", &url, None)?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "邀请失败：{}",
            summarize_http_body(status, &body)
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
    let url = format!(
        "https://gitee.com/api/v5/repos/{}/{}/collaborators/{}",
        path_segment(owner),
        path_segment(repo),
        path_segment(username),
    );
    let (status, body) = ge_send_json(token, "DELETE", &url, None)?;
    if status != 204 && !(200..300).contains(&status) {
        return Err(format!(
            "移除失败：{}",
            summarize_http_body(status, &body)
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
        "https://gitee.com/api/v5/repos/{owner}/{repo}/pulls?state={state}&per_page=50&sort=updated"
    );
    let body = ge_get(token, &url)?;
    let arr: Vec<Value> = serde_json::from_str(&body).map_err(|e| format!("解析 PR 失败：{e}"))?;
    Ok(arr.iter().map(parse_pr).collect())
}

pub fn get_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<PullRequestInfo, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}");
    let body = ge_get(token, &url)?;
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
) -> Result<PullRequestInfo, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls");
    let (status, resp) = ge_send_json(
        token,
        "POST",
        &url,
        Some(serde_json::json!({
            "title": title,
            "body": body,
            "head": head,
            "base": base,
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
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}/merge");
    // Gitee: merge_method optional; squash supported on some plans
    let payload = if method == "squash" {
        serde_json::json!({ "merge_method": "squash" })
    } else {
        serde_json::json!({})
    };
    let (status, resp) = ge_send_json(token, "PUT", &url, Some(payload))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "合并失败：{}",
            summarize_http_body(status, &resp)
        ));
    }
    Ok(format!("已合并 PR #{number}"))
}

/// Approve a Gitee PR review (`POST …/pulls/{number}/review`).
/// `force` is admin-only and bypasses remaining required reviewers.
pub fn review_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    force: bool,
) -> Result<String, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}/review");
    let form: Vec<(&str, &str)> = if force {
        vec![("force", "true")]
    } else {
        vec![]
    };
    let (status, body) = ge_post_form(token, &url, &form)?;
    // Gitee often returns 201/204 with empty body.
    if !(200..300).contains(&status) {
        return Err(format!(
            "审查失败：{}",
            summarize_http_body(status, &body)
        ));
    }
    if force {
        Ok(format!("已强制审查通过 PR #{number}"))
    } else {
        Ok(format!("已审查通过 PR #{number}"))
    }
}

/// Pass Gitee PR testing (`POST …/pulls/{number}/test`).
/// `force` is admin-only.
pub fn test_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    force: bool,
) -> Result<String, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}/test");
    let form: Vec<(&str, &str)> = if force {
        vec![("force", "true")]
    } else {
        vec![]
    };
    let (status, body) = ge_post_form(token, &url, &form)?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "测试确认失败：{}",
            summarize_http_body(status, &body)
        ));
    }
    if force {
        Ok(format!("已强制测试通过 PR #{number}"))
    } else {
        Ok(format!("已测试通过 PR #{number}"))
    }
}

pub fn close_pull_request(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<PullRequestInfo, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}");
    let (status, resp) = ge_send_json(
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
        "https://gitee.com/api/v5/repos/{owner}/{repo}/issues?state={state}&per_page=50&sort=updated"
    );
    let body = ge_get(token, &url)?;
    let arr: Vec<Value> = serde_json::from_str(&body).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(arr.iter().map(parse_issue).collect())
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
    let url = format!("https://gitee.com/api/v5/repos/{owner}/issues");
    let joined_labels = labels
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(",");
    let assignee = assignees
        .iter()
        .map(|s| s.trim())
        .find(|s| !s.is_empty())
        .unwrap_or("");
    let mut payload = serde_json::json!({
        "repo": repo,
        "title": title,
        "body": body,
    });
    if !joined_labels.is_empty() {
        payload["labels"] = Value::String(joined_labels);
    }
    if !assignee.is_empty() {
        payload["assignee"] = Value::String(assignee.to_string());
    }
    if let Some(n) = milestone_number {
        payload["milestone"] = Value::from(n);
    }
    let (status, resp) = ge_send_json(token, "POST", &url, Some(payload))?;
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
    // Gitee: PATCH /repos/{owner}/issues/{number} with body {repo, title, state}.
    // `number` is a string ident; title must be echoed or Gitee may blank it.
    let get_url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/issues/{number}");
    let cur_body = ge_get(token, &get_url)?;
    let cur: Value =
        serde_json::from_str(&cur_body).map_err(|e| format!("读取 Issue 失败：{e}"))?;
    let title = json_str(&cur, "title");
    let url = format!("https://gitee.com/api/v5/repos/{owner}/issues/{number}");
    let (status, resp) = ge_send_json(
        token,
        "PATCH",
        &url,
        Some(serde_json::json!({
            "repo": repo,
            "title": title,
            "state": state,
        })),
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
        "https://gitee.com/api/v5/repos/{owner}/{repo}/issues/{number}/comments?per_page=100"
    );
    let body = ge_get(token, &url)?;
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
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/issues/{number}/comments");
    let (status, resp) = ge_send_json(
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

pub fn list_pr_comments(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
) -> Result<Vec<IssueComment>, String> {
    let url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}/comments?per_page=100"
    );
    let body = ge_get(token, &url)?;
    let arr: Vec<Value> =
        serde_json::from_str(&body).map_err(|e| format!("解析 PR 评论失败：{e}"))?;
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

pub fn add_pr_comment(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    body: &str,
) -> Result<IssueComment, String> {
    // Gitee conversation-style comment on a pull request.
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}/comments");
    let (status, resp) = ge_send_json(
        token,
        "POST",
        &url,
        Some(serde_json::json!({ "body": body })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "发表 PR 评论失败 HTTP {status}：{}",
            resp.chars().take(220).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 PR 评论失败：{e}"))?;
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
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}");
    let body = ge_get(token, &url)?;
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
            .unwrap_or("master")
            .to_string(),
    })
}

fn join_logins(logins: &[String]) -> Result<String, String> {
    let joined = logins
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(",");
    if joined.is_empty() {
        return Err("请指定至少一个用户名".into());
    }
    Ok(joined)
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
        number: json_u64(v, "number").max(json_u64(v, "id")),
        title: json_str(v, "title"),
        state: json_str(v, "state"),
        description: json_str(v, "description"),
        open_issues: json_u64(v, "open_issues"),
        closed_issues: json_u64(v, "closed_issues"),
        due_on: json_str(v, "due_on"),
    }
}

/// Add Gitee PR reviewers (`assignees`) or testers (`testers`).
pub fn add_pr_members(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    kind: &str,
    logins: &[String],
) -> Result<PullRequestInfo, String> {
    let field = match kind {
        "testers" | "tester" => "testers",
        _ => "assignees",
    };
    let joined = join_logins(logins)?;
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}/{field}");
    let (status, resp) = ge_post_form(token, &url, &[(field, joined.as_str())])?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "指派失败：{}",
            summarize_http_body(status, &resp)
        ));
    }
    get_pull_request(token, owner, repo, number)
}

/// Remove Gitee PR reviewers or testers.
pub fn remove_pr_members(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    kind: &str,
    logins: &[String],
) -> Result<PullRequestInfo, String> {
    let field = match kind {
        "testers" | "tester" => "testers",
        _ => "assignees",
    };
    let _ = join_logins(logins)?;
    let encoded = logins
        .iter()
        .map(|s| path_segment(s.trim()))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(",");
    let url = format!(
        "https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}/{field}?{field}={encoded}"
    );
    let (status, resp) = ge_send_json(token, "DELETE", &url, None)?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "取消指派失败：{}",
            summarize_http_body(status, &resp)
        ));
    }
    get_pull_request(token, owner, repo, number)
}

pub fn list_labels(token: &str, owner: &str, repo: &str) -> Result<Vec<LabelInfo>, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/labels?per_page=100");
    let body = ge_get(token, &url)?;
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
        "https://gitee.com/api/v5/repos/{owner}/{repo}/milestones?state={state}&per_page=100"
    );
    let body = ge_get(token, &url)?;
    let arr: Vec<Value> =
        serde_json::from_str(&body).map_err(|e| format!("解析里程碑失败：{e}"))?;
    Ok(arr
        .iter()
        .map(parse_milestone)
        .filter(|m| !m.title.is_empty())
        .collect())
}

/// Shared Gitee issue PATCH: `/repos/{owner}/issues/{number}` (+ `repo` in body).
fn patch_issue_fields(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    mut fields: serde_json::Map<String, Value>,
) -> Result<IssueInfo, String> {
    let cur = get_issue(token, owner, repo, number)?;
    if !fields.contains_key("repo") {
        fields.insert("repo".to_string(), Value::String(repo.to_string()));
    }
    if !fields.contains_key("title") {
        fields.insert("title".to_string(), Value::String(cur.title.clone()));
    }
    let url = format!("https://gitee.com/api/v5/repos/{owner}/issues/{number}");
    let (status, resp) = ge_send_json(token, "PATCH", &url, Some(Value::Object(fields)))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新 Issue 失败：{}",
            summarize_http_body(status, &resp)
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(parse_issue(&v))
}

/// Replace labels on a Gitee issue (comma-separated names).
pub fn set_issue_labels(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    labels: &[String],
) -> Result<IssueInfo, String> {
    let joined = labels
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(",");
    let mut fields = serde_json::Map::new();
    fields.insert("labels".into(), Value::String(joined));
    patch_issue_fields(token, owner, repo, number, fields)
}

/// Set or clear milestone on a Gitee issue (`milestone` number; `None` clears).
pub fn set_issue_milestone(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    milestone_number: Option<u64>,
) -> Result<IssueInfo, String> {
    let mut fields = serde_json::Map::new();
    fields.insert(
        "milestone".into(),
        match milestone_number {
            Some(n) => Value::from(n),
            None => Value::from(0),
        },
    );
    patch_issue_fields(token, owner, repo, number, fields)
}

/// Replace labels on a Gitee PR.
pub fn set_pr_labels(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    labels: &[String],
) -> Result<PullRequestInfo, String> {
    let joined = labels
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(",");
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}");
    let (status, resp) = ge_send_json(
        token,
        "PATCH",
        &url,
        Some(serde_json::json!({ "labels": joined })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新标签失败：{}",
            summarize_http_body(status, &resp)
        ));
    }
    get_pull_request(token, owner, repo, number)
}

/// Set or clear milestone on a Gitee PR.
pub fn set_pr_milestone(
    token: &str,
    owner: &str,
    repo: &str,
    number: u64,
    milestone_number: Option<u64>,
) -> Result<PullRequestInfo, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/pulls/{number}");
    let payload = match milestone_number {
        Some(n) => serde_json::json!({ "milestone_number": n }),
        None => serde_json::json!({ "milestone_number": 0 }),
    };
    let (status, resp) = ge_send_json(token, "PATCH", &url, Some(payload))?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新里程碑失败：{}",
            summarize_http_body(status, &resp)
        ));
    }
    get_pull_request(token, owner, repo, number)
}

pub fn get_issue(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
) -> Result<IssueInfo, String> {
    let url = format!("https://gitee.com/api/v5/repos/{owner}/{repo}/issues/{number}");
    let body = ge_get(token, &url)?;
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

/// Set priority via P0–P3 labels (clears other P* labels). Empty clears.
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

/// Set Gitee issue primary assignee (empty clears).
pub fn set_issue_assignees(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    logins: &[String],
) -> Result<IssueInfo, String> {
    let cur = get_issue(token, owner, repo, number)?;
    let assignee = logins
        .iter()
        .map(|s| s.trim())
        .find(|s| !s.is_empty())
        .unwrap_or("");
    let url = format!("https://gitee.com/api/v5/repos/{owner}/issues/{number}");
    let (status, resp) = ge_send_json(
        token,
        "PATCH",
        &url,
        Some(serde_json::json!({
            "repo": repo,
            "title": cur.title,
            "assignee": assignee,
        })),
    )?;
    if !(200..300).contains(&status) {
        return Err(format!(
            "更新负责人失败：{}",
            summarize_http_body(status, &resp)
        ));
    }
    let v: Value = serde_json::from_str(&resp).map_err(|e| format!("解析 Issue 失败：{e}"))?;
    Ok(parse_issue(&v))
}

pub fn add_issue_assignees(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    logins: &[String],
) -> Result<IssueInfo, String> {
    let cur = get_issue(token, owner, repo, number)?;
    let mut next = cur.assignees;
    for login in logins {
        let t = login.trim();
        if t.is_empty() {
            continue;
        }
        if !next.iter().any(|x| x.eq_ignore_ascii_case(t)) {
            next.push(t.to_string());
        }
    }
    set_issue_assignees(token, owner, repo, number, &next)
}

pub fn remove_issue_assignees(
    token: &str,
    owner: &str,
    repo: &str,
    number: &str,
    logins: &[String],
) -> Result<IssueInfo, String> {
    let cur = get_issue(token, owner, repo, number)?;
    let remove: Vec<String> = logins
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    let next: Vec<String> = cur
        .assignees
        .into_iter()
        .filter(|a| !remove.iter().any(|r| r == &a.to_ascii_lowercase()))
        .collect();
    set_issue_assignees(token, owner, repo, number, &next)
}
