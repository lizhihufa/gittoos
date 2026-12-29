use super::runner::{emit_terminal, ensure_git, local_proxy, GitBinary};
use super::types::GitError;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    Github,
    Gitee,
}

impl Provider {
    pub fn parse(raw: &str) -> Result<Self, GitError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "github" => Ok(Self::Github),
            "gitee" => Ok(Self::Gitee),
            _ => Err(GitError::InvalidInput(format!("未知登录平台：{raw}"))),
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Github => "github",
            Self::Gitee => "gitee",
        }
    }

    fn host(self) -> &'static str {
        match self {
            Self::Github => "github.com",
            Self::Gitee => "gitee.com",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Github => "GitHub",
            Self::Gitee => "Gitee",
        }
    }

    fn ssh_host(self) -> &'static str {
        match self {
            Self::Github => "git@github.com",
            Self::Gitee => "git@gitee.com",
        }
    }
}

/// Optional compile-time OAuth defaults (set via env at build time).
fn builtin_client_id(provider: Provider) -> &'static str {
    match provider {
        Provider::Github => option_env!("QINGZHI_GITHUB_CLIENT_ID").unwrap_or(""),
        Provider::Gitee => option_env!("QINGZHI_GITEE_CLIENT_ID").unwrap_or(""),
    }
}

fn builtin_client_secret(provider: Provider) -> &'static str {
    match provider {
        Provider::Github => option_env!("QINGZHI_GITHUB_CLIENT_SECRET").unwrap_or(""),
        Provider::Gitee => option_env!("QINGZHI_GITEE_CLIENT_SECRET").unwrap_or(""),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AccountEntry {
    #[serde(default)]
    id: String,
    #[serde(default)]
    login: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    avatar_url: String,
    #[serde(default)]
    token: String,
    #[serde(default)]
    refresh_token: String,
    /// Unix seconds; 0 means unknown / no expiry tracked.
    #[serde(default)]
    token_expires_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ProviderStore {
    #[serde(default)]
    client_id: String,
    #[serde(default)]
    client_secret: String,
    /// Legacy single-session fields (migrated into `accounts`).
    #[serde(default)]
    token: String,
    #[serde(default)]
    login: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    avatar_url: String,
    #[serde(default)]
    accounts: Vec<AccountEntry>,
    #[serde(default)]
    active_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AuthStore {
    #[serde(default)]
    github: ProviderStore,
    #[serde(default)]
    gitee: ProviderStore,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountSummary {
    pub id: String,
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub provider: String,
    pub logged_in: bool,
    pub login: String,
    pub name: String,
    pub avatar_url: String,
    pub client_id: String,
    pub has_client_id: bool,
    pub has_client_secret: bool,
    /// True when a saved token existed but failed validation (cleared).
    #[serde(default)]
    pub session_expired: bool,
    #[serde(default)]
    pub accounts: Vec<AccountSummary>,
    /// Effective Client ID is available (saved or built-in).
    #[serde(default)]
    pub oauth_ready: bool,
    #[serde(default)]
    pub using_builtin_oauth: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthAccounts {
    pub github: ProviderStatus,
    pub gitee: ProviderStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OauthBegin {
    pub provider: String,
    pub auth_url: String,
    pub redirect_uri: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubDeviceStart {
    pub user_code: String,
    pub verification_uri: String,
    pub device_code: String,
    pub interval: u64,
    pub expires_in: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubDevicePollResult {
    pub status: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account: Option<ProviderStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyInfo {
    pub path: String,
    pub public_key: String,
    pub fingerprint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshStatus {
    pub ssh_dir: String,
    pub keys: Vec<SshKeyInfo>,
    pub has_agent: bool,
    pub tip: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshTestResult {
    pub ok: bool,
    pub message: String,
}

#[derive(Deserialize)]
struct ApiUser {
    login: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    avatar_url: String,
}

#[derive(Deserialize)]
struct DeviceCodeResponse {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    interval: u64,
}

#[derive(Deserialize)]
struct TokenResponse {
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: Option<u64>,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
}

struct PendingOauth {
    provider: Provider,
    expected_state: String,
    redirect_uri: String,
    listener: TcpListener,
}

enum ApiFailKind {
    Auth,
    Network,
    Other,
}

static PENDING: Mutex<Option<PendingOauth>> = Mutex::new(None);

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn new_account_id() -> String {
    format!("a{:x}", now_secs().saturating_mul(1000) ^ (std::process::id() as u64))
}

fn auth_store_path() -> Result<PathBuf, GitError> {
    let dir = crate::paths::qingzhi_data_dir()
        .map_err(GitError::InvalidInput)?;
    Ok(dir.join("auth.json"))
}

fn legacy_github_path() -> Result<PathBuf, GitError> {
    let dir = crate::paths::qingzhi_data_dir()
        .map_err(GitError::InvalidInput)?;
    Ok(dir.join("github.json"))
}

fn migrate_provider(slot: &mut ProviderStore) {
    if slot.accounts.is_empty() && !slot.token.trim().is_empty() && !slot.login.trim().is_empty() {
        let id = new_account_id();
        slot.accounts.push(AccountEntry {
            id: id.clone(),
            login: slot.login.clone(),
            name: slot.name.clone(),
            avatar_url: slot.avatar_url.clone(),
            token: slot.token.clone(),
            refresh_token: String::new(),
            token_expires_at: 0,
        });
        slot.active_id = id;
    }
    if !slot.accounts.is_empty()
        && (slot.active_id.is_empty()
            || !slot.accounts.iter().any(|a| a.id == slot.active_id))
    {
        slot.active_id = slot.accounts[0].id.clone();
    }
    // Keep legacy mirror of active account for older readers.
    if let Some(active) = active_account(slot).cloned() {
        slot.token = active.token;
        slot.login = active.login;
        slot.name = active.name;
        slot.avatar_url = active.avatar_url;
    } else {
        slot.token.clear();
        slot.login.clear();
        slot.name.clear();
        slot.avatar_url.clear();
    }
}

fn normalize_store(store: &mut AuthStore) {
    migrate_provider(&mut store.github);
    migrate_provider(&mut store.gitee);
}

fn hydrate_provider_secrets(provider: Provider, slot: &mut ProviderStore) {
    let pname = provider.as_str();
    if slot.client_secret.trim().is_empty() {
        if let Some(secret) =
            crate::secret_store::get_secret(&crate::secret_store::client_secret_key(pname))
        {
            slot.client_secret = secret;
        }
    }
    for acc in &mut slot.accounts {
        if acc.id.trim().is_empty() {
            continue;
        }
        if acc.token.trim().is_empty() {
            if let Some(token) = crate::secret_store::get_secret(
                &crate::secret_store::account_token_key(pname, &acc.id),
            ) {
                acc.token = token;
            }
        }
        // Keyring may have been wiped after a false-success write; recover from
        // git credential (GCM / Windows Credential Manager) when possible.
        if acc.token.trim().is_empty() && !acc.login.trim().is_empty() {
            if let Some(token) = fill_credential_password(provider, acc.login.trim()) {
                acc.token = token;
            }
        }
        if acc.refresh_token.trim().is_empty() {
            if let Some(refresh) = crate::secret_store::get_secret(
                &crate::secret_store::account_refresh_key(pname, &acc.id),
            ) {
                acc.refresh_token = refresh;
            }
        }
    }
}

fn hydrate_secrets_from_keyring(store: &mut AuthStore) {
    hydrate_provider_secrets(Provider::Github, &mut store.github);
    hydrate_provider_secrets(Provider::Gitee, &mut store.gitee);
}

fn set_secret_verified(key: &str, value: &str) -> Result<(), String> {
    let value = value.trim();
    crate::secret_store::set_secret(key, value)?;
    if value.is_empty() {
        return Ok(());
    }
    // Round-trip: some Windows keyring backends report success but store nothing.
    match crate::secret_store::get_secret(key) {
        Some(got) if got == value => Ok(()),
        Some(_) => Err("钥匙串回读内容不匹配".into()),
        None => Err("钥匙串回读为空".into()),
    }
}

fn sync_provider_secrets(provider: Provider, slot: &ProviderStore) -> bool {
    let pname = provider.as_str();
    let mut ok = true;
    if set_secret_verified(
        &crate::secret_store::client_secret_key(pname),
        slot.client_secret.trim(),
    )
    .is_err()
    {
        ok = false;
    }
    for acc in &slot.accounts {
        if acc.id.trim().is_empty() {
            continue;
        }
        if set_secret_verified(
            &crate::secret_store::account_token_key(pname, &acc.id),
            acc.token.trim(),
        )
        .is_err()
        {
            ok = false;
        }
        if set_secret_verified(
            &crate::secret_store::account_refresh_key(pname, &acc.id),
            acc.refresh_token.trim(),
        )
        .is_err()
        {
            ok = false;
        }
    }
    ok
}

fn sync_secrets_to_keyring(store: &AuthStore) -> bool {
    use std::sync::atomic::{AtomicBool, Ordering};
    // After one failure this session, skip keyring and keep tokens in auth.json.
    static KEYRING_DISABLED: AtomicBool = AtomicBool::new(false);
    if KEYRING_DISABLED.load(Ordering::Relaxed) {
        return false;
    }
    let a = sync_provider_secrets(Provider::Github, &store.github);
    let b = sync_provider_secrets(Provider::Gitee, &store.gitee);
    let ok = a && b;
    if !ok {
        KEYRING_DISABLED.store(true, Ordering::Relaxed);
    }
    ok
}

fn redact_for_disk(store: &AuthStore) -> AuthStore {
    let mut disk = store.clone();
    for slot in [&mut disk.github, &mut disk.gitee] {
        slot.client_secret.clear();
        slot.token.clear();
        for acc in &mut slot.accounts {
            acc.token.clear();
            acc.refresh_token.clear();
        }
    }
    disk
}

fn delete_account_secrets(provider: Provider, account_id: &str) {
    let pname = provider.as_str();
    let id = account_id.trim();
    if id.is_empty() {
        return;
    }
    let _ = crate::secret_store::delete_secret(&crate::secret_store::account_token_key(pname, id));
    let _ =
        crate::secret_store::delete_secret(&crate::secret_store::account_refresh_key(pname, id));
}

fn load_store() -> Result<AuthStore, GitError> {
    let path = auth_store_path()?;
    let mut store = if path.exists() {
        let text = std::fs::read_to_string(&path).map_err(|e| GitError::Io {
            path: path.display().to_string(),
            message: e.to_string(),
        })?;
        serde_json::from_str(&text)
            .map_err(|e| GitError::InvalidInput(format!("读取登录配置失败：{e}")))?
    } else {
        // Migrate old github.json if present.
        let legacy = legacy_github_path()?;
        if legacy.exists() {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Legacy {
                #[serde(default)]
                client_id: String,
                #[serde(default)]
                token: String,
                #[serde(default)]
                login: String,
                #[serde(default)]
                name: String,
                #[serde(default)]
                avatar_url: String,
            }
            if let Ok(text) = std::fs::read_to_string(&legacy) {
                if let Ok(old) = serde_json::from_str::<Legacy>(&text) {
                    AuthStore {
                        github: ProviderStore {
                            client_id: old.client_id,
                            client_secret: String::new(),
                            token: old.token,
                            login: old.login,
                            name: old.name,
                            avatar_url: old.avatar_url,
                            accounts: Vec::new(),
                            active_id: String::new(),
                        },
                        gitee: ProviderStore::default(),
                    }
                } else {
                    AuthStore::default()
                }
            } else {
                AuthStore::default()
            }
        } else {
            AuthStore::default()
        }
    };
    normalize_store(&mut store);
    hydrate_secrets_from_keyring(&mut store);
    // Keep legacy mirror fields in sync after keyring hydrate.
    normalize_store(&mut store);
    Ok(store)
}

fn save_store(store: &AuthStore) -> Result<(), GitError> {
    let path = auth_store_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| GitError::Io {
            path: parent.display().to_string(),
            message: e.to_string(),
        })?;
    }
    let keyring_ok = sync_secrets_to_keyring(store);
    let to_write = if keyring_ok {
        redact_for_disk(store)
    } else {
        static WARNED: std::sync::atomic::AtomicBool =
            std::sync::atomic::AtomicBool::new(false);
        if !WARNED.swap(true, std::sync::atomic::Ordering::Relaxed) {
            emit_terminal(
                "info",
                "系统钥匙串不可用，登录凭据仍保存在本地 auth.json（已限制文件权限）。",
            );
        }
        store.clone()
    };
    let text = serde_json::to_string_pretty(&to_write)
        .map_err(|e| GitError::InvalidInput(e.to_string()))?;
    std::fs::write(&path, text).map_err(|e| GitError::Io {
        path: path.display().to_string(),
        message: e.to_string(),
    })?;
    crate::paths::restrict_secret_file(&path);
    Ok(())
}

fn provider_slot(store: &AuthStore, provider: Provider) -> &ProviderStore {
    match provider {
        Provider::Github => &store.github,
        Provider::Gitee => &store.gitee,
    }
}

fn provider_slot_mut(store: &mut AuthStore, provider: Provider) -> &mut ProviderStore {
    match provider {
        Provider::Github => &mut store.github,
        Provider::Gitee => &mut store.gitee,
    }
}

fn active_account(slot: &ProviderStore) -> Option<&AccountEntry> {
    if slot.active_id.is_empty() {
        return slot.accounts.first();
    }
    slot.accounts
        .iter()
        .find(|a| a.id == slot.active_id)
        .or_else(|| slot.accounts.first())
}

fn active_account_mut(slot: &mut ProviderStore) -> Option<&mut AccountEntry> {
    let id = if slot.active_id.is_empty() {
        slot.accounts.first().map(|a| a.id.clone())
    } else if slot.accounts.iter().any(|a| a.id == slot.active_id) {
        Some(slot.active_id.clone())
    } else {
        slot.accounts.first().map(|a| a.id.clone())
    }?;
    slot.accounts.iter_mut().find(|a| a.id == id)
}

fn effective_client_id(provider: Provider, slot: &ProviderStore) -> String {
    let saved = slot.client_id.trim();
    if !saved.is_empty() {
        return saved.to_string();
    }
    builtin_client_id(provider).trim().to_string()
}

fn effective_client_secret(provider: Provider, slot: &ProviderStore) -> String {
    let saved = slot.client_secret.trim();
    if !saved.is_empty() {
        return saved.to_string();
    }
    builtin_client_secret(provider).trim().to_string()
}

fn using_builtin(provider: Provider, slot: &ProviderStore) -> bool {
    slot.client_id.trim().is_empty() && !builtin_client_id(provider).trim().is_empty()
}

fn status_of_with_flag(
    provider: Provider,
    slot: &ProviderStore,
    session_expired: bool,
) -> ProviderStatus {
    let active = active_account(slot);
    let has_login = active.map(|a| !a.login.trim().is_empty()).unwrap_or(false);
    let has_token = active.map(|a| !a.token.trim().is_empty()).unwrap_or(false);
    let logged_in = has_login && has_token;
    // Account row exists but token missing from keyring/disk → force re-login UI.
    let session_expired = session_expired || (has_login && !has_token);
    let cid = effective_client_id(provider, slot);
    let csec = effective_client_secret(provider, slot);
    let accounts = slot
        .accounts
        .iter()
        .map(|a| AccountSummary {
            id: a.id.clone(),
            login: a.login.clone(),
            name: a.name.clone(),
            avatar_url: a.avatar_url.clone(),
            active: active.map(|x| x.id == a.id).unwrap_or(false),
        })
        .collect();
    ProviderStatus {
        provider: provider.as_str().to_string(),
        logged_in,
        login: active.map(|a| a.login.clone()).unwrap_or_default(),
        name: active.map(|a| a.name.clone()).unwrap_or_default(),
        avatar_url: active.map(|a| a.avatar_url.clone()).unwrap_or_default(),
        client_id: if slot.client_id.trim().is_empty() {
            String::new()
        } else {
            slot.client_id.clone()
        },
        has_client_id: !cid.is_empty(),
        has_client_secret: !csec.is_empty(),
        session_expired,
        accounts,
        oauth_ready: !cid.is_empty(),
        using_builtin_oauth: using_builtin(provider, slot),
    }
}

fn status_of(provider: Provider, slot: &ProviderStore) -> ProviderStatus {
    status_of_with_flag(provider, slot, false)
}

fn http_agent() -> ureq::Agent {
    let mut builder = ureq::AgentBuilder::new().timeout(Duration::from_secs(45));
    if let Some(proxy) = local_proxy() {
        // Log once per process — every API call used to spam the terminal.
        static PROXY_LOGGED: std::sync::atomic::AtomicBool =
            std::sync::atomic::AtomicBool::new(false);
        if !PROXY_LOGGED.swap(true, std::sync::atomic::Ordering::Relaxed) {
            emit_terminal("info", &format!("登录请求使用代理 {proxy}"));
        }
        if let Ok(p) = ureq::Proxy::new(&proxy) {
            builder = builder.proxy(p);
        }
    }
    builder.build()
}

fn classify_ureq_error(err: &ureq::Error) -> ApiFailKind {
    match err {
        ureq::Error::Status(401 | 403, _) => ApiFailKind::Auth,
        ureq::Error::Status(_, _) => ApiFailKind::Other,
        ureq::Error::Transport(_) => ApiFailKind::Network,
    }
}

fn fetch_user(provider: Provider, token: &str) -> Result<ApiUser, GitError> {
    fetch_user_detailed(provider, token).map(|(u, _)| u)
}

fn fetch_user_detailed(
    provider: Provider,
    token: &str,
) -> Result<(ApiUser, Option<ApiFailKind>), GitError> {
    let agent = http_agent();
    let response = match provider {
        Provider::Github => agent
            .get("https://api.github.com/user")
            .set("Accept", "application/vnd.github+json")
            .set("Authorization", &format!("Bearer {token}"))
            .set("User-Agent", "qingzhi")
            .set("X-GitHub-Api-Version", "2022-11-28")
            .call(),
        Provider::Gitee => agent
            .get("https://gitee.com/api/v5/user")
            .set("User-Agent", "qingzhi")
            .query("access_token", token)
            .call(),
    };

    match response {
        Ok(resp) => {
            if !(200..300).contains(&resp.status()) {
                let kind = if matches!(resp.status(), 401 | 403) {
                    ApiFailKind::Auth
                } else {
                    ApiFailKind::Other
                };
                let tag = match kind {
                    ApiFailKind::Auth => "auth",
                    ApiFailKind::Network => "network",
                    ApiFailKind::Other => "other",
                };
                return Err(GitError::InvalidInput(format!(
                    "{} 登录无效（HTTP {}）|kind={tag}",
                    provider.label(),
                    resp.status(),
                )));
            }
            let user = resp
                .into_json::<ApiUser>()
                .map_err(|e| GitError::InvalidInput(format!("解析用户信息失败：{e}")))?;
            Ok((user, None))
        }
        Err(e) => {
            let kind = classify_ureq_error(&e);
            let tag = match kind {
                ApiFailKind::Auth => "auth",
                ApiFailKind::Network => "network",
                ApiFailKind::Other => "other",
            };
            Err(GitError::InvalidInput(format!(
                "{} API 请求失败：{e}|kind={tag}",
                provider.label()
            )))
        }
    }
}

fn fail_kind_from_msg(msg: &str) -> ApiFailKind {
    if msg.contains("|kind=network")
        || msg.contains("timed out")
        || msg.contains("Timeout")
        || msg.contains("Connection")
        || msg.contains("connection")
        || msg.contains("dns")
        || msg.contains("Failed to connect")
        || msg.contains("proxy")
    {
        ApiFailKind::Network
    } else if msg.contains("|kind=auth")
        || msg.contains("HTTP 401")
        || msg.contains("HTTP 403")
        || msg.contains("登录无效")
    {
        ApiFailKind::Auth
    } else {
        ApiFailKind::Other
    }
}

fn strip_kind_tag(msg: &str) -> String {
    msg.split("|kind=").next().unwrap_or(msg).trim().to_string()
}

fn credential_payload(host: &str, login: &str, token: Option<&str>) -> String {
    let mut body = format!("protocol=https\nhost={host}\nusername={login}\n");
    if let Some(token) = token {
        body.push_str(&format!("password={token}\n"));
    }
    body.push('\n');
    body
}

fn run_credential(git: &GitBinary, action: &str, payload: &str) -> Result<(), GitError> {
    let mut command = Command::new(&git.path);
    command
        .args(["credential", action])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    crate::process_win::hide_console(&mut command);
    let mut child = command.spawn().map_err(|e| GitError::Io {
        path: git.path.display().to_string(),
        message: e.to_string(),
    })?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(payload.as_bytes());
    }
    let output = child.wait_with_output().map_err(|e| GitError::Io {
        path: git.path.display().to_string(),
        message: e.to_string(),
    })?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(GitError::InvalidInput(format!(
            "git credential {action} 失败：{err}"
        )));
    }
    Ok(())
}

/// Read password back from git credential helper (best-effort recovery).
fn fill_credential_password(provider: Provider, login: &str) -> Option<String> {
    let git = ensure_git().ok()?;
    let host = provider.host();
    let candidates: Vec<(String, Option<&str>)> = {
        let mut list = vec![(login.to_string(), Some(login))];
        if provider == Provider::Gitee {
            list.push(("oauth2".into(), Some("oauth2")));
        }
        if provider == Provider::Github {
            list.push(("x-access-token".into(), Some("x-access-token")));
        }
        list.push((String::new(), None));
        list
    };
    for (_label, user) in candidates {
        let payload = match user {
            Some(u) => format!("protocol=https\nhost={host}\nusername={u}\n\n"),
            None => format!("protocol=https\nhost={host}\n\n"),
        };
        let mut command = Command::new(&git.path);
        command
            .args(["credential", "fill"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        crate::process_win::hide_console(&mut command);
        let mut child = match command.spawn() {
            Ok(c) => c,
            Err(_) => continue,
        };
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(payload.as_bytes());
        }
        let output = match child.wait_with_output() {
            Ok(o) => o,
            Err(_) => continue,
        };
        if !output.status.success() {
            continue;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            if let Some(rest) = line.strip_prefix("password=") {
                let token = rest.trim();
                if !token.is_empty() {
                    return Some(token.to_string());
                }
            }
        }
    }
    None
}

fn approve_credential(provider: Provider, login: &str, token: &str) -> Result<(), GitError> {
    let git = ensure_git()?;
    run_credential(
        &git,
        "approve",
        &credential_payload(provider.host(), login, Some(token)),
    )
}

/// Best-effort clear of system credentials. Must not hang the logout UI.
fn clear_system_credentials(provider: Provider, login: &str) {
    let login = login.trim();
    if login.is_empty() {
        return;
    }
    let _ = erase_system_credential_entry(provider, login);
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemCredentialEntry {
    pub provider: String,
    pub account: String,
    pub source: String,
    pub preferred: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemCredentials {
    pub entries: Vec<SystemCredentialEntry>,
    pub preferred_github: String,
    pub tip: String,
}

fn preferred_github_username() -> String {
    let git = match ensure_git() {
        Ok(g) => g,
        Err(_) => return String::new(),
    };
    let mut cmd = Command::new(&git.path);
    cmd.args([
        "config",
        "--global",
        "--get",
        "credential.https://github.com.username",
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::null());
    crate::process_win::hide_console(&mut cmd);
    let output = match cmd.output() {
        Ok(o) => o,
        Err(_) => return String::new(),
    };
    if !output.status.success() {
        return String::new();
    }
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

fn list_gcm_github_accounts(git: &GitBinary) -> Vec<String> {
    let mut cmd = Command::new(&git.path);
    cmd.args(["credential-manager", "github", "list", "--no-ui"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    crate::process_win::hide_console(&mut cmd);
    let output = match cmd.output() {
        Ok(o) => o,
        Err(_) => return Vec::new(),
    };
    if !output.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect()
}

#[cfg(windows)]
fn list_cmdkey_accounts_for_host(host: &str) -> Vec<String> {
    let mut cmd = Command::new("cmdkey");
    cmd.arg("/list")
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    crate::process_win::hide_console(&mut cmd);
    let output = match cmd.output() {
        Ok(o) => o,
        Err(_) => return Vec::new(),
    };
    if !output.status.success() {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let host_lc = host.to_ascii_lowercase();
    let mut accounts = Vec::new();
    let mut current_target = String::new();
    for line in text.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("目标:") || lower.starts_with("target:") {
            current_target = trimmed
                .split_once(':')
                .map(|(_, rest)| rest.trim().to_string())
                .unwrap_or_default();
            continue;
        }
        if !(lower.starts_with("用户:") || lower.starts_with("user:")) {
            continue;
        }
        if !current_target.to_ascii_lowercase().contains(&host_lc) {
            continue;
        }
        let user = trimmed
            .split_once(':')
            .map(|(_, rest)| rest.trim())
            .unwrap_or("")
            .to_string();
        if user.is_empty() {
            continue;
        }
        // Targets like git:https://x-access-token@github.com also encode the account.
        if let Some(at) = current_target.find('@') {
            let before = &current_target[..at];
            if let Some(idx) = before.rfind("://") {
                let embedded = before[idx + 3..].trim();
                if !embedded.is_empty()
                    && !accounts.iter().any(|a: &String| a.eq_ignore_ascii_case(embedded))
                {
                    accounts.push(embedded.to_string());
                }
            }
        }
        if !accounts.iter().any(|a: &String| a.eq_ignore_ascii_case(&user)) {
            accounts.push(user);
        }
    }
    accounts
}

#[cfg(not(windows))]
fn list_cmdkey_accounts_for_host(_host: &str) -> Vec<String> {
    Vec::new()
}

fn erase_system_credential_entry(provider: Provider, account: &str) -> Result<(), GitError> {
    let account = account.trim();
    if account.is_empty() {
        return Err(GitError::InvalidInput("账号名不能为空".to_string()));
    }
    if provider == Provider::Github {
        let git = ensure_git()?;
        let mut logout = Command::new(&git.path);
        logout
            .args([
                "credential-manager",
                "github",
                "logout",
                account,
                "--no-ui",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        crate::process_win::hide_console(&mut logout);
        let _ = logout.status();
    }
    let targets = [
        format!("git:https://{}", provider.host()),
        format!("git:https://{account}@{}", provider.host()),
        format!("LegacyGeneric:target=git:https://{}", provider.host()),
        format!(
            "LegacyGeneric:target=git:https://{account}@{}",
            provider.host()
        ),
    ];
    for target in targets {
        let mut cmdkey = Command::new("cmdkey");
        cmdkey
            .args(["/delete", &target])
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        crate::process_win::hide_console(&mut cmdkey);
        let _ = cmdkey.status();
    }
    Ok(())
}

pub fn auth_list_system_credentials() -> Result<SystemCredentials, GitError> {
    let preferred = preferred_github_username();
    let mut entries: Vec<SystemCredentialEntry> = Vec::new();

    if let Ok(git) = ensure_git() {
        for account in list_gcm_github_accounts(&git) {
            let preferred_flag = !preferred.is_empty()
                && account.eq_ignore_ascii_case(&preferred);
            entries.push(SystemCredentialEntry {
                provider: "github".into(),
                account,
                source: "Git Credential Manager".into(),
                preferred: preferred_flag,
            });
        }
    }

    for account in list_cmdkey_accounts_for_host("github.com") {
        if entries
            .iter()
            .any(|e| e.provider == "github" && e.account.eq_ignore_ascii_case(&account))
        {
            continue;
        }
        let preferred_flag =
            !preferred.is_empty() && account.eq_ignore_ascii_case(&preferred);
        entries.push(SystemCredentialEntry {
            provider: "github".into(),
            account,
            source: "Windows 凭证".into(),
            preferred: preferred_flag,
        });
    }

    for account in list_cmdkey_accounts_for_host("gitee.com") {
        entries.push(SystemCredentialEntry {
            provider: "gitee".into(),
            account,
            source: "Windows 凭证".into(),
            preferred: false,
        });
    }

    let github_count = entries.iter().filter(|e| e.provider == "github").count();
    let tip = if github_count > 1 {
        "检测到多个 GitHub 系统凭据（例如 lizhihufa 与 x-access-token）。推拉时可能弹出「选择账号」——删除多余项，或设为默认即可。".to_string()
    } else if entries.is_empty() {
        "暂无系统级 Git 凭据。可用上方「用 Git 登录」写入。".to_string()
    } else {
        "这些是本机 Git Credential Manager / Windows 凭证里的条目，与青枝「已保存账号」互补。".to_string()
    };

    Ok(SystemCredentials {
        entries,
        preferred_github: preferred,
        tip,
    })
}

pub fn auth_erase_system_credential(
    provider_raw: &str,
    account: &str,
) -> Result<SystemCredentials, GitError> {
    let provider = Provider::parse(provider_raw)?;
    erase_system_credential_entry(provider, account)?;
    // If we deleted the preferred account, clear the preference.
    if provider == Provider::Github {
        let preferred = preferred_github_username();
        if !preferred.is_empty() && preferred.eq_ignore_ascii_case(account.trim()) {
            let _ = auth_clear_preferred_github();
        }
    }
    auth_list_system_credentials()
}

pub fn auth_prefer_system_credential(
    provider_raw: &str,
    account: &str,
) -> Result<SystemCredentials, GitError> {
    let provider = Provider::parse(provider_raw)?;
    if provider != Provider::Github {
        return Err(GitError::InvalidInput(
            "目前仅支持将 GitHub 账号设为默认".to_string(),
        ));
    }
    let account = account.trim();
    if account.is_empty() {
        return Err(GitError::InvalidInput("账号名不能为空".to_string()));
    }
    let git = ensure_git()?;
    let mut cmd = Command::new(&git.path);
    cmd.args([
        "config",
        "--global",
        "credential.https://github.com.username",
        account,
    ])
    .stdout(Stdio::null())
    .stderr(Stdio::piped());
    crate::process_win::hide_console(&mut cmd);
    let output = cmd.output().map_err(|e| GitError::Io {
        path: git.path.display().to_string(),
        message: e.to_string(),
    })?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(GitError::InvalidInput(format!(
            "设置默认账号失败：{err}"
        )));
    }
    auth_list_system_credentials()
}

fn auth_clear_preferred_github() -> Result<(), GitError> {
    let git = ensure_git()?;
    let mut cmd = Command::new(&git.path);
    cmd.args([
        "config",
        "--global",
        "--unset",
        "credential.https://github.com.username",
    ])
    .stdout(Stdio::null())
    .stderr(Stdio::null());
    crate::process_win::hide_console(&mut cmd);
    let _ = cmd.status();
    Ok(())
}

pub fn auth_open_system_credential_manager() -> Result<String, GitError> {
    #[cfg(windows)]
    {
        let mut cmd = Command::new("control");
        cmd.args(["/name", "Microsoft.CredentialManager"]);
        crate::process_win::hide_console(&mut cmd);
        match cmd.spawn() {
            Ok(_) => Ok("已打开 Windows 凭证管理器".to_string()),
            Err(e) => Err(GitError::Io {
                path: "control".into(),
                message: e.to_string(),
            }),
        }
    }
    #[cfg(not(windows))]
    {
        Ok("当前系统请在系统设置中管理 Git 凭据".to_string())
    }
}

/// Drain all accounts for `provider` from the in-memory store; returns logins to clear from system creds.
fn drain_provider_accounts(store: &mut AuthStore, provider: Provider) -> Vec<String> {
    let mut logins_to_clear: Vec<String> = Vec::new();
    let slot = provider_slot_mut(store, provider);
    for acc in slot.accounts.drain(..) {
        delete_account_secrets(provider, &acc.id);
        if !acc.login.trim().is_empty() {
            logins_to_clear.push(acc.login);
        }
    }
    slot.active_id.clear();
    slot.token.clear();
    slot.login.clear();
    slot.name.clear();
    slot.avatar_url.clear();
    migrate_provider(slot);
    logins_to_clear
}

fn clear_system_logins(provider: Provider, logins: &[String]) {
    for login in logins {
        clear_system_credentials(provider, login);
    }
    if provider == Provider::Github {
        let mut cmdkey = Command::new("cmdkey");
        cmdkey
            .args(["/delete", "git:https://github.com"])
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        crate::process_win::hide_console(&mut cmdkey);
        let _ = cmdkey.status();
    }
}

fn provider_has_session(store: &AuthStore, provider: Provider) -> bool {
    active_account(provider_slot(store, provider))
        .map(|a| !a.token.trim().is_empty())
        .unwrap_or(false)
}

/// GitHub 与 Gitee 同时只能保留一个登录；登录 A 时清掉 B。
fn logout_other_provider(keep: Provider) -> Result<(), GitError> {
    let other = match keep {
        Provider::Github => Provider::Gitee,
        Provider::Gitee => Provider::Github,
    };
    let mut store = load_store()?;
    if !provider_has_session(&store, other) {
        return Ok(());
    }
    let logins = drain_provider_accounts(&mut store, other);
    save_store(&store)?;
    clear_system_logins(other, &logins);
    emit_terminal(
        "info",
        &format!(
            "已自动退出 {}（GitHub 与 Gitee 同一时间只能登录一个）",
            other.label()
        ),
    );
    Ok(())
}

/// 启动迁移：若两侧都已登录，保留 GitHub、退出 Gitee。
fn enforce_exclusive_login_on_store(store: &mut AuthStore) -> Option<(Provider, Vec<String>)> {
    let gh = provider_has_session(store, Provider::Github);
    let ge = provider_has_session(store, Provider::Gitee);
    if gh && ge {
        let logins = drain_provider_accounts(store, Provider::Gitee);
        Some((Provider::Gitee, logins))
    } else {
        None
    }
}

fn persist_session(
    provider: Provider,
    token: &str,
    user: &ApiUser,
    refresh_token: Option<&str>,
    expires_in: Option<u64>,
) -> Result<ProviderStatus, GitError> {
    persist_session_inner(provider, token, user, refresh_token, expires_in, false)
}

/// `exclusive`: 登录成功后清掉另一平台会话（刷新 Token 时不要开）。
fn persist_session_inner(
    provider: Provider,
    token: &str,
    user: &ApiUser,
    refresh_token: Option<&str>,
    expires_in: Option<u64>,
    exclusive: bool,
) -> Result<ProviderStatus, GitError> {
    let mut store = load_store()?;
    {
        let slot = provider_slot_mut(&mut store, provider);
        let expires_at = expires_in
            .filter(|s| *s > 0)
            .map(|s| now_secs().saturating_add(s.saturating_sub(60)))
            .unwrap_or(0);
        if let Some(existing) = slot
            .accounts
            .iter_mut()
            .find(|a| a.login.eq_ignore_ascii_case(&user.login))
        {
            existing.token = token.to_string();
            existing.name = user.name.clone().unwrap_or_default();
            existing.avatar_url = user.avatar_url.clone();
            if let Some(rt) = refresh_token.filter(|t| !t.is_empty()) {
                existing.refresh_token = rt.to_string();
            }
            if expires_at > 0 {
                existing.token_expires_at = expires_at;
            }
            slot.active_id = existing.id.clone();
        } else {
            let id = new_account_id();
            slot.accounts.push(AccountEntry {
                id: id.clone(),
                login: user.login.clone(),
                name: user.name.clone().unwrap_or_default(),
                avatar_url: user.avatar_url.clone(),
                token: token.to_string(),
                refresh_token: refresh_token.unwrap_or("").to_string(),
                token_expires_at: expires_at,
            });
            slot.active_id = id;
        }
        migrate_provider(slot);
    }
    save_store(&store)?;
    approve_credential(provider, &user.login, token)?;
    emit_terminal(
        "info",
        &format!(
            "已登录 {}：{}，凭据已写入 git credential（{}）",
            provider.label(),
            user.login,
            provider.host()
        ),
    );
    if exclusive {
        let _ = logout_other_provider(provider);
    }
    // Re-load so status reflects exclusive clear of the other side if needed.
    let store = load_store()?;
    Ok(status_of(provider, provider_slot(&store, provider)))
}

fn persist_login_session(
    provider: Provider,
    token: &str,
    user: &ApiUser,
    refresh_token: Option<&str>,
    expires_in: Option<u64>,
) -> Result<ProviderStatus, GitError> {
    persist_session_inner(provider, token, user, refresh_token, expires_in, true)
}

fn try_refresh_access_token(
    provider: Provider,
    slot: &ProviderStore,
    account: &AccountEntry,
) -> Result<Option<(String, Option<String>, Option<u64>)>, GitError> {
    let refresh = account.refresh_token.trim();
    if refresh.is_empty() {
        return Ok(None);
    }
    let client_id = effective_client_id(provider, slot);
    let client_secret = effective_client_secret(provider, slot);
    if client_id.is_empty() {
        return Ok(None);
    }
    let agent = http_agent();
    let response = match provider {
        Provider::Github => {
            // GitHub OAuth Apps rarely issue refresh tokens; keep a best-effort path.
            if client_secret.is_empty() {
                return Ok(None);
            }
            agent
                .post("https://github.com/login/oauth/access_token")
                .set("Accept", "application/json")
                .set("User-Agent", "qingzhi")
                .send_form(&[
                    ("client_id", client_id.as_str()),
                    ("client_secret", client_secret.as_str()),
                    ("grant_type", "refresh_token"),
                    ("refresh_token", refresh),
                ])
        }
        Provider::Gitee => agent
            .post("https://gitee.com/oauth/token")
            .set("User-Agent", "qingzhi")
            .send_form(&[
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh),
                ("client_id", client_id.as_str()),
                ("client_secret", client_secret.as_str()),
            ]),
    }
    .map_err(|e| GitError::InvalidInput(format!("刷新 Token 失败：{e}")))?;

    let body = response
        .into_json::<TokenResponse>()
        .map_err(|e| GitError::InvalidInput(format!("解析刷新结果失败：{e}")))?;
    if let Some(err) = body.error {
        let desc = body.error_description.unwrap_or(err);
        return Err(GitError::InvalidInput(format!("刷新 Token 失败：{desc}")));
    }
    let access = match body.access_token.filter(|t| !t.is_empty()) {
        Some(t) => t,
        None => return Ok(None),
    };
    Ok(Some((access, body.refresh_token, body.expires_in)))
}

fn remove_account_tokens(
    provider: Provider,
    slot: &mut ProviderStore,
    account_id: &str,
) -> Option<String> {
    if let Some(pos) = slot.accounts.iter().position(|a| a.id == account_id) {
        let login = slot.accounts[pos].login.clone();
        slot.accounts.remove(pos);
        delete_account_secrets(provider, account_id);
        if slot.active_id == account_id {
            slot.active_id = slot
                .accounts
                .first()
                .map(|a| a.id.clone())
                .unwrap_or_default();
        }
        migrate_provider(slot);
        if login.is_empty() {
            None
        } else {
            Some(login)
        }
    } else {
        None
    }
}

fn refresh_provider(provider: Provider) -> Result<ProviderStatus, GitError> {
    let mut store = load_store()?;
    let active = match active_account(provider_slot(&store, provider)).cloned() {
        Some(a) if !a.token.is_empty() => a,
        _ => return Ok(status_of(provider, provider_slot(&store, provider))),
    };

    // Proactively refresh if we know expiry is near.
    if active.token_expires_at > 0 && now_secs() + 120 >= active.token_expires_at {
        if let Ok(Some((token, new_rt, expires))) =
            try_refresh_access_token(provider, provider_slot(&store, provider), &active)
        {
            let user = fetch_user(provider, &token)?;
            return persist_session(
                provider,
                &token,
                &user,
                new_rt.as_deref().or(Some(active.refresh_token.as_str())),
                expires,
            );
        }
    }

    match fetch_user_detailed(provider, &active.token) {
        Ok((user, _)) => {
            {
                let slot = provider_slot_mut(&mut store, provider);
                if let Some(acc) = active_account_mut(slot) {
                    acc.login = user.login;
                    acc.name = user.name.unwrap_or_default();
                    acc.avatar_url = user.avatar_url;
                }
                migrate_provider(slot);
            }
            save_store(&store)?;
            // Soft: re-inject credentials while validating.
            let _ = approve_credential(provider, &active.login, &active.token);
            Ok(status_of(provider, provider_slot(&store, provider)))
        }
        Err(err) => {
            let msg = err.to_string();
            let kind = fail_kind_from_msg(&msg);
            match kind {
                ApiFailKind::Network | ApiFailKind::Other => {
                    emit_terminal(
                        "info",
                        &format!(
                            "{} 健康检查未确认（网络/临时错误），保留本地登录：{}",
                            provider.label(),
                            strip_kind_tag(&msg)
                        ),
                    );
                    // Still try to keep system credentials in sync.
                    let _ = approve_credential(provider, &active.login, &active.token);
                    Ok(status_of(provider, provider_slot(&store, provider)))
                }
                ApiFailKind::Auth => {
                    // Try OAuth refresh before clearing.
                    match try_refresh_access_token(
                        provider,
                        provider_slot(&store, provider),
                        &active,
                    ) {
                        Ok(Some((token, new_rt, expires))) => {
                            match fetch_user(provider, &token) {
                                Ok(user) => {
                                    return persist_session(
                                        provider,
                                        &token,
                                        &user,
                                        new_rt.as_deref(),
                                        expires,
                                    );
                                }
                                Err(e2) if matches!(fail_kind_from_msg(&e2.to_string()), ApiFailKind::Network) => {
                                    emit_terminal(
                                        "info",
                                        &format!(
                                            "{} Token 已刷新但校验遇网络问题，保留会话",
                                            provider.label()
                                        ),
                                    );
                                    {
                                        let slot = provider_slot_mut(&mut store, provider);
                                        if let Some(acc) = active_account_mut(slot) {
                                            acc.token = token.clone();
                                            if let Some(rt) = new_rt {
                                                acc.refresh_token = rt;
                                            }
                                            if let Some(exp) = expires {
                                                acc.token_expires_at =
                                                    now_secs().saturating_add(exp.saturating_sub(60));
                                            }
                                        }
                                        migrate_provider(slot);
                                    }
                                    save_store(&store)?;
                                    let login = active.login.clone();
                                    let _ = approve_credential(provider, &login, &token);
                                    return Ok(status_of(
                                        provider,
                                        provider_slot(&store, provider),
                                    ));
                                }
                                Err(_) => {}
                            }
                        }
                        _ => {}
                    }

                    emit_terminal(
                        "err",
                        &format!(
                            "{} 会话失效：{}",
                            provider.label(),
                            strip_kind_tag(&msg)
                        ),
                    );
                    let cleared_login = {
                        let slot = provider_slot_mut(&mut store, provider);
                        remove_account_tokens(provider, slot, &active.id)
                    };
                    save_store(&store)?;
                    if let Some(login) = cleared_login {
                        clear_system_credentials(provider, &login);
                    }
                    Ok(status_of_with_flag(
                        provider,
                        provider_slot(&store, provider),
                        true,
                    ))
                }
            }
        }
    }
}

/// Active GitHub token for Releases API (upload). Empty if not logged in.
pub fn github_access_token() -> Result<Option<String>, GitError> {
    provider_access_token(Provider::Github)
}

pub fn provider_access_token(provider: Provider) -> Result<Option<String>, GitError> {
    let store = load_store()?;
    Ok(active_account(provider_slot(&store, provider))
        .map(|a| a.token.trim().to_string())
        .filter(|t| !t.is_empty()))
}

pub fn provider_login_name(provider: Provider) -> Result<Option<String>, GitError> {
    let store = load_store()?;
    Ok(active_account(provider_slot(&store, provider))
        .map(|a| a.login.trim().to_string())
        .filter(|t| !t.is_empty()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostingRepo {
    pub provider: String,
    pub name: String,
    pub full_name: String,
    pub html_url: String,
    pub clone_url: String,
    /// false = 仓库已存在，仅返回地址
    pub created: bool,
}

/// Ensure exactly one trailing `.git` (avoids `…/repo.git.git` when html_url already ends with it).
fn ensure_clone_url(html_or_clone: &str) -> String {
    let mut u = html_or_clone.trim().trim_end_matches('/').to_string();
    while u.to_ascii_lowercase().ends_with(".git") {
        u.truncate(u.len().saturating_sub(4));
    }
    if u.is_empty() {
        return u;
    }
    u.push_str(".git");
    u
}

/// 在 GitHub / Gitee 上创建空仓库；若已存在则直接返回地址。
pub fn create_or_get_hosting_repo(
    provider_raw: &str,
    name: &str,
    private: bool,
    description: &str,
) -> Result<HostingRepo, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let name = name.trim();
    if name.is_empty() {
        return Err(GitError::InvalidInput("请填写仓库名称".to_string()));
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err(GitError::InvalidInput(
            "仓库名仅支持字母、数字、短横线、下划线和点".to_string(),
        ));
    }
    let token = provider_access_token(provider)?.ok_or_else(|| {
        GitError::InvalidInput(format!(
            "尚未登录 {}，请先在设置里登录后再创建远程仓库",
            provider.label()
        ))
    })?;
    let login = provider_login_name(provider)?.unwrap_or_default();
    let agent = http_agent();
    let desc = description.trim();

    // 先查是否已存在
    let existing = match provider {
        Provider::Github => {
            if login.is_empty() {
                None
            } else {
                let url = format!("https://api.github.com/repos/{login}/{name}");
                match agent
                    .get(&url)
                    .set("Accept", "application/vnd.github+json")
                    .set("Authorization", &format!("Bearer {token}"))
                    .set("User-Agent", "qingzhi")
                    .set("X-GitHub-Api-Version", "2022-11-28")
                    .call()
                {
                    Ok(resp) if (200..300).contains(&resp.status()) => {
                        let body: serde_json::Value = resp
                            .into_json()
                            .map_err(|e| GitError::InvalidInput(e.to_string()))?;
                        Some(HostingRepo {
                            provider: provider.as_str().to_string(),
                            name: name.to_string(),
                            full_name: body
                                .get("full_name")
                                .and_then(|v| v.as_str())
                                .unwrap_or(&format!("{login}/{name}"))
                                .to_string(),
                            html_url: body
                                .get("html_url")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string(),
                            clone_url: body
                                .get("clone_url")
                                .and_then(|v| v.as_str())
                                .unwrap_or(&format!(
                                    "https://github.com/{login}/{name}.git"
                                ))
                                .to_string(),
                            created: false,
                        })
                    }
                    _ => None,
                }
            }
        }
        Provider::Gitee => {
            if login.is_empty() {
                None
            } else {
                let url = format!("https://gitee.com/api/v5/repos/{login}/{name}");
                match agent
                    .get(&url)
                    .set("User-Agent", "qingzhi")
                    .query("access_token", &token)
                    .call()
                {
                    Ok(resp) if (200..300).contains(&resp.status()) => {
                        let body: serde_json::Value = resp
                            .into_json()
                            .map_err(|e| GitError::InvalidInput(e.to_string()))?;
                        Some(HostingRepo {
                            provider: provider.as_str().to_string(),
                            name: name.to_string(),
                            full_name: body
                                .get("full_name")
                                .and_then(|v| v.as_str())
                                .unwrap_or(&format!("{login}/{name}"))
                                .to_string(),
                            html_url: body
                                .get("html_url")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string(),
                            clone_url: body
                                .get("html_url")
                                .and_then(|v| v.as_str())
                                .map(ensure_clone_url)
                                .filter(|u| !u.is_empty())
                                .unwrap_or_else(|| {
                                    format!("https://gitee.com/{login}/{name}.git")
                                }),
                            created: false,
                        })
                    }
                    _ => None,
                }
            }
        }
    };
    if let Some(repo) = existing {
        emit_terminal(
            "info",
            &format!("{} 仓库已存在：{}", provider.label(), repo.full_name),
        );
        return Ok(repo);
    }

    emit_terminal(
        "info",
        &format!(
            "正在 {} 创建仓库 {}（{}）…",
            provider.label(),
            name,
            if private { "私有" } else { "公开" }
        ),
    );

    match provider {
        Provider::Github => {
            let mut body = serde_json::json!({
                "name": name,
                "private": private,
                "auto_init": false,
            });
            if !desc.is_empty() {
                body["description"] = serde_json::Value::String(desc.to_string());
            }
            let resp = agent
                .post("https://api.github.com/user/repos")
                .set("Accept", "application/vnd.github+json")
                .set("Authorization", &format!("Bearer {token}"))
                .set("User-Agent", "qingzhi")
                .set("X-GitHub-Api-Version", "2022-11-28")
                .send_json(&body)
                .map_err(|e| GitError::InvalidInput(format!("创建 GitHub 仓库失败：{e}")))?;
            if !(200..300).contains(&resp.status()) {
                let status = resp.status();
                let text = resp.into_string().unwrap_or_default();
                return Err(GitError::InvalidInput(format!(
                    "创建 GitHub 仓库失败（HTTP {status}）：{text}"
                )));
            }
            let body: serde_json::Value = resp
                .into_json()
                .map_err(|e| GitError::InvalidInput(e.to_string()))?;
            let full_name = body
                .get("full_name")
                .and_then(|v| v.as_str())
                .unwrap_or(name)
                .to_string();
            Ok(HostingRepo {
                provider: "github".into(),
                name: name.to_string(),
                full_name: full_name.clone(),
                html_url: body
                    .get("html_url")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                clone_url: body
                    .get("clone_url")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&format!("https://github.com/{full_name}.git"))
                    .to_string(),
                created: true,
            })
        }
        Provider::Gitee => {
            let mut form: Vec<(&str, &str)> = vec![
                ("access_token", token.as_str()),
                ("name", name),
                ("private", if private { "true" } else { "false" }),
                ("auto_init", "false"),
            ];
            if !desc.is_empty() {
                form.push(("description", desc));
            }
            let resp = agent
                .post("https://gitee.com/api/v5/user/repos")
                .set("User-Agent", "qingzhi")
                .send_form(&form)
                .map_err(|e| GitError::InvalidInput(format!("创建 Gitee 仓库失败：{e}")))?;
            if !(200..300).contains(&resp.status()) {
                let status = resp.status();
                let text = resp.into_string().unwrap_or_default();
                return Err(GitError::InvalidInput(format!(
                    "创建 Gitee 仓库失败（HTTP {status}）：{text}"
                )));
            }
            let body: serde_json::Value = resp
                .into_json()
                .map_err(|e| GitError::InvalidInput(e.to_string()))?;
            let full_name = body
                .get("full_name")
                .and_then(|v| v.as_str())
                .unwrap_or(name)
                .to_string();
            let html_url = body
                .get("html_url")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            Ok(HostingRepo {
                provider: "gitee".into(),
                name: name.to_string(),
                full_name: full_name.clone(),
                html_url: html_url.clone(),
                clone_url: if html_url.is_empty() {
                    format!("https://gitee.com/{full_name}.git")
                } else {
                    ensure_clone_url(&html_url)
                },
                created: true,
            })
        }
    }
}

pub fn auth_accounts() -> Result<AuthAccounts, GitError> {
    Ok(AuthAccounts {
        github: refresh_provider(Provider::Github)?,
        gitee: refresh_provider(Provider::Gitee)?,
    })
}

/// Re-write active tokens into git credential (startup / auth-fail retry).
pub fn auth_ensure_credentials() -> Result<AuthAccounts, GitError> {
    use std::sync::atomic::{AtomicBool, Ordering};
    static GITHUB_CRED_LOGGED: AtomicBool = AtomicBool::new(false);
    static GITEE_CRED_LOGGED: AtomicBool = AtomicBool::new(false);
    static EXCLUSIVE_MIGRATED: AtomicBool = AtomicBool::new(false);

    let mut store = load_store()?;
    if !EXCLUSIVE_MIGRATED.swap(true, Ordering::Relaxed) {
        if let Some((cleared, logins)) = enforce_exclusive_login_on_store(&mut store) {
            save_store(&store)?;
            clear_system_logins(cleared, &logins);
            emit_terminal(
                "info",
                &format!(
                    "已退出 {}（GitHub 与 Gitee 同一时间只能登录一个；冲突时保留 GitHub）",
                    cleared.label()
                ),
            );
        }
    }
    for provider in [Provider::Github, Provider::Gitee] {
        if let Some(acc) = active_account(provider_slot(&store, provider)) {
            if !acc.token.is_empty() && !acc.login.is_empty() {
                match approve_credential(provider, &acc.login, &acc.token) {
                    Ok(()) => {
                        let flag = match provider {
                            Provider::Github => &GITHUB_CRED_LOGGED,
                            Provider::Gitee => &GITEE_CRED_LOGGED,
                        };
                        if !flag.swap(true, Ordering::Relaxed) {
                            emit_terminal(
                                "info",
                                &format!(
                                    "已同步 {} 凭据到 git credential（{}）",
                                    provider.label(),
                                    acc.login
                                ),
                            );
                        }
                    }
                    Err(e) => emit_terminal(
                        "err",
                        &format!("同步 {} 凭据失败：{e}", provider.label()),
                    ),
                }
            }
        }
    }
    Ok(AuthAccounts {
        github: status_of(Provider::Github, provider_slot(&store, Provider::Github)),
        gitee: status_of(Provider::Gitee, provider_slot(&store, Provider::Gitee)),
    })
}

pub fn auth_switch_account(provider_raw: &str, account_id: &str) -> Result<ProviderStatus, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let mut store = load_store()?;
    {
        let slot = provider_slot_mut(&mut store, provider);
        let acc = slot
            .accounts
            .iter()
            .find(|a| a.id == account_id)
            .ok_or_else(|| GitError::InvalidInput("找不到该账号".to_string()))?
            .clone();
        slot.active_id = acc.id.clone();
        migrate_provider(slot);
        approve_credential(provider, &acc.login, &acc.token)?;
        emit_terminal(
            "info",
            &format!("已切换到 {} 账号：{}", provider.label(), acc.login),
        );
    }
    save_store(&store)?;
    Ok(status_of(provider, provider_slot(&store, provider)))
}

pub fn auth_save_config(
    provider_raw: &str,
    client_id: &str,
    client_secret: &str,
) -> Result<ProviderStatus, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let mut store = load_store()?;
    {
        let slot = provider_slot_mut(&mut store, provider);
        slot.client_id = client_id.trim().to_string();
        slot.client_secret = client_secret.trim().to_string();
    }
    save_store(&store)?;
    emit_terminal(
        "info",
        &format!("已保存 {} OAuth 配置", provider.label()),
    );
    Ok(status_of(provider, provider_slot(&store, provider)))
}

fn url_encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() * 2);
    for b in raw.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn random_state() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("lg{nanos:x}")
}

fn parse_query(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(
                k.to_string(),
                urlencoding_decode(v).unwrap_or_else(|| v.to_string()),
            );
        }
    }
    map
}

fn urlencoding_decode(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok()?;
                out.push(u8::from_str_radix(hex, 16).ok()?);
                i += 3;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).ok()
}

fn wait_for_oauth_code(listener: &TcpListener, expected_state: &str) -> Result<String, GitError> {
    use std::io::ErrorKind;
    use std::time::Instant;

    listener
        .set_nonblocking(true)
        .map_err(|e| GitError::InvalidInput(e.to_string()))?;

    let deadline = Instant::now() + Duration::from_secs(180);
    let (mut stream, _) = loop {
        if Instant::now() >= deadline {
            return Err(GitError::InvalidInput(
                "等待浏览器授权超时（3 分钟）".to_string(),
            ));
        }
        match listener.accept() {
            Ok(conn) => break conn,
            Err(err) if err.kind() == ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(200));
            }
            Err(err) => {
                return Err(GitError::InvalidInput(format!(
                    "等待浏览器回调失败：{err}"
                )));
            }
        }
    };

    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let mut buf = [0_u8; 4096];
    let n = stream
        .read(&mut buf)
        .map_err(|e| GitError::InvalidInput(format!("读取回调失败：{e}")))?;
    let req = String::from_utf8_lossy(&buf[..n]);
    let first_line = req.lines().next().unwrap_or("");
    let path = first_line.split_whitespace().nth(1).unwrap_or("");
    let query = path.split_once('?').map(|(_, q)| q).unwrap_or("");
    let params = parse_query(query);

    let body = if params.get("error").is_some() {
        let desc = params
            .get("error_description")
            .cloned()
            .or_else(|| params.get("error").cloned())
            .unwrap_or_else(|| "授权被拒绝".to_string());
        format!(
            "<html><body style='font-family:sans-serif;padding:2rem'><h2>登录失败</h2><p>{desc}</p><p>可以关闭此窗口。</p></body></html>"
        )
    } else {
        "<html><body style='font-family:sans-serif;padding:2rem'><h2>登录成功</h2><p>可以关闭此窗口，返回青枝。</p></body></html>"
            .to_string()
    };
    let resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    let _ = stream.write_all(resp.as_bytes());

    if let Some(err) = params.get("error") {
        let desc = params
            .get("error_description")
            .cloned()
            .unwrap_or_else(|| err.clone());
        return Err(GitError::InvalidInput(format!("授权失败：{desc}")));
    }
    let state = params.get("state").cloned().unwrap_or_default();
    if state != expected_state {
        return Err(GitError::InvalidInput("OAuth state 不匹配，请重试".to_string()));
    }
    params
        .get("code")
        .cloned()
        .filter(|c| !c.is_empty())
        .ok_or_else(|| GitError::InvalidInput("回调缺少授权码".to_string()))
}

struct ExchangedToken {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
}

fn exchange_code(
    provider: Provider,
    code: &str,
    redirect_uri: &str,
    client_id: &str,
    client_secret: &str,
) -> Result<ExchangedToken, GitError> {
    let agent = http_agent();
    let body = match provider {
        Provider::Github => {
            let response = agent
                .post("https://github.com/login/oauth/access_token")
                .set("Accept", "application/json")
                .set("User-Agent", "qingzhi")
                .send_form(&[
                    ("client_id", client_id),
                    ("client_secret", client_secret),
                    ("code", code),
                    ("redirect_uri", redirect_uri),
                ])
                .map_err(|e| GitError::InvalidInput(format!("换取 GitHub Token 失败：{e}")))?;
            response
                .into_json::<TokenResponse>()
                .map_err(|e| GitError::InvalidInput(format!("解析 GitHub Token 失败：{e}")))?
        }
        Provider::Gitee => {
            let response = agent
                .post("https://gitee.com/oauth/token")
                .set("User-Agent", "qingzhi")
                .send_form(&[
                    ("grant_type", "authorization_code"),
                    ("code", code),
                    ("client_id", client_id),
                    ("client_secret", client_secret),
                    ("redirect_uri", redirect_uri),
                ])
                .map_err(|e| GitError::InvalidInput(format!("换取 Gitee Token 失败：{e}")))?;
            response
                .into_json::<TokenResponse>()
                .map_err(|e| GitError::InvalidInput(format!("解析 Gitee Token 失败：{e}")))?
        }
    };
    if let Some(err) = body.error {
        let desc = body.error_description.unwrap_or(err);
        return Err(GitError::InvalidInput(format!(
            "{} Token 错误：{desc}",
            provider.label()
        )));
    }
    let access_token = body
        .access_token
        .filter(|t| !t.is_empty())
        .ok_or_else(|| {
            GitError::InvalidInput(format!("{} 未返回 access_token", provider.label()))
        })?;
    Ok(ExchangedToken {
        access_token,
        refresh_token: body.refresh_token.filter(|t| !t.is_empty()),
        expires_in: body.expires_in,
    })
}

pub fn auth_browser_begin(provider_raw: &str) -> Result<OauthBegin, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let store = load_store()?;
    let slot = provider_slot(&store, provider);
    let client_id = effective_client_id(provider, slot);
    let client_secret = effective_client_secret(provider, slot);
    if client_id.is_empty() || client_secret.is_empty() {
        return Err(GitError::InvalidInput(format!(
            "网站登录需要 {} 的 Client ID 和 Client Secret（可在「配置 OAuth」中填写一次，或使用设备码登录）",
            provider.label()
        )));
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| GitError::InvalidInput(format!("无法启动本地回调：{e}")))?;
    let port = listener
        .local_addr()
        .map_err(|e| GitError::InvalidInput(e.to_string()))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let state = random_state();

    let auth_url = match provider {
        Provider::Github => format!(
            "https://github.com/login/oauth/authorize?client_id={}&redirect_uri={}&scope={}&state={}",
            url_encode(&client_id),
            url_encode(&redirect_uri),
            url_encode("repo workflow"),
            url_encode(&state),
        ),
        Provider::Gitee => format!(
            "https://gitee.com/oauth/authorize?client_id={}&redirect_uri={}&response_type=code&scope={}&state={}",
            url_encode(&client_id),
            url_encode(&redirect_uri),
            url_encode("user_info projects"),
            url_encode(&state),
        ),
    };

    let mut guard = PENDING
        .lock()
        .map_err(|_| GitError::InvalidInput("登录状态锁失败".to_string()))?;
    *guard = Some(PendingOauth {
        provider,
        expected_state: state.clone(),
        redirect_uri: redirect_uri.clone(),
        listener,
    });

    emit_terminal(
        "info",
        &format!(
            "请在浏览器完成 {} 授权（回调 {}）",
            provider.label(),
            redirect_uri
        ),
    );

    Ok(OauthBegin {
        provider: provider.as_str().to_string(),
        auth_url,
        redirect_uri,
        state,
    })
}

pub fn auth_browser_finish(provider_raw: &str) -> Result<ProviderStatus, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let pending = {
        let mut guard = PENDING
            .lock()
            .map_err(|_| GitError::InvalidInput("登录状态锁失败".to_string()))?;
        guard.take()
    }
    .ok_or_else(|| GitError::InvalidInput("没有进行中的网站登录，请先点击网站登录".to_string()))?;

    if pending.provider != provider {
        return Err(GitError::InvalidInput("登录平台与进行中的授权不一致".to_string()));
    }

    let code = wait_for_oauth_code(&pending.listener, &pending.expected_state)?;
    let store = load_store()?;
    let slot = provider_slot(&store, provider);
    let exchanged = exchange_code(
        provider,
        &code,
        &pending.redirect_uri,
        &effective_client_id(provider, slot),
        &effective_client_secret(provider, slot),
    )?;
    let user = fetch_user(provider, &exchanged.access_token)?;
    persist_login_session(
        provider,
        &exchanged.access_token,
        &user,
        exchanged.refresh_token.as_deref(),
        exchanged.expires_in,
    )
}

pub fn auth_device_start() -> Result<GithubDeviceStart, GitError> {
    let store = load_store()?;
    let client_id = effective_client_id(Provider::Github, &store.github);
    if client_id.is_empty() {
        return Err(GitError::InvalidInput(
            "设备码登录需要一次填写 GitHub Client ID（在「配置 OAuth」中保存即可，之后可复用）".to_string(),
        ));
    }
    emit_terminal("info", "正在申请 GitHub 设备码…");
    let agent = http_agent();
    let response = agent
        .post("https://github.com/login/device/code")
        .set("Accept", "application/json")
        .set("User-Agent", "qingzhi")
        .send_form(&[("client_id", client_id.as_str()), ("scope", "repo workflow")])
        .map_err(|e| GitError::InvalidInput(format!("申请设备码失败：{e}")))?;
    if !(200..300).contains(&response.status()) {
        return Err(GitError::InvalidInput(format!(
            "申请设备码失败（HTTP {}）",
            response.status()
        )));
    }
    let body = response
        .into_json::<DeviceCodeResponse>()
        .map_err(|e| GitError::InvalidInput(format!("解析设备码失败：{e}")))?;
    Ok(GithubDeviceStart {
        user_code: body.user_code,
        verification_uri: body.verification_uri,
        device_code: body.device_code,
        interval: body.interval.max(5),
        expires_in: body.expires_in,
    })
}

pub fn auth_device_poll(device_code: &str) -> Result<GithubDevicePollResult, GitError> {
    let store = load_store()?;
    let client_id = effective_client_id(Provider::Github, &store.github);
    if client_id.is_empty() {
        return Err(GitError::InvalidInput("缺少 GitHub Client ID".to_string()));
    }
    let agent = http_agent();
    let response = agent
        .post("https://github.com/login/oauth/access_token")
        .set("Accept", "application/json")
        .set("User-Agent", "qingzhi")
        .send_form(&[
            ("client_id", client_id.as_str()),
            ("device_code", device_code.trim()),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .map_err(|e| GitError::InvalidInput(format!("轮询登录失败：{e}")))?;
    let body = response
        .into_json::<TokenResponse>()
        .map_err(|e| GitError::InvalidInput(format!("解析登录结果失败：{e}")))?;

    if let Some(token) = body.access_token.filter(|t| !t.is_empty()) {
        let user = fetch_user(Provider::Github, &token)?;
        let account = persist_login_session(
            Provider::Github,
            &token,
            &user,
            body.refresh_token.as_deref(),
            body.expires_in,
        )?;
        return Ok(GithubDevicePollResult {
            status: "success".to_string(),
            message: format!("已登录为 {}", account.login),
            account: Some(account),
        });
    }

    let error = body.error.unwrap_or_else(|| "unknown".to_string());
    let message = body.error_description.unwrap_or_else(|| error.clone());
    let status = match error.as_str() {
        "authorization_pending" => "pending",
        "slow_down" => "slow_down",
        "expired_token" => "expired",
        "access_denied" => "denied",
        other => other,
    };
    if matches!(status, "pending" | "slow_down") {
        Ok(GithubDevicePollResult {
            status: status.to_string(),
            message,
            account: None,
        })
    } else {
        Err(GitError::InvalidInput(format!("GitHub 登录失败：{message}")))
    }
}

/// Open Git Credential Manager / fill stored credentials for GitHub or Gitee.
pub fn auth_manager_login(provider_raw: &str) -> Result<ProviderStatus, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let git = ensure_git()?;
    match provider {
        Provider::Github => {
            emit_terminal("info", "正在打开 Git 凭据管理器登录 GitHub…");
            let mut login_cmd = Command::new(&git.path);
            login_cmd.args(["credential-manager", "github", "login"]);
            crate::process_win::hide_console(&mut login_cmd);
            let output = login_cmd.output().map_err(|e| {
                GitError::InvalidInput(format!(
                    "无法启动 Git 凭据管理器：{e}。请确认已安装完整版 Git for Windows。"
                ))
            })?;
            if !output.status.success() {
                let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
                let detail = if err.is_empty() {
                    format!("退出码 {}", output.status.code().unwrap_or(1))
                } else {
                    err
                };
                return Err(GitError::InvalidInput(format!(
                    "Git 凭据管理器登录未完成：{detail}"
                )));
            }
        }
        Provider::Gitee => {
            emit_terminal(
                "info",
                "正在通过 Git 凭据管理器读取 Gitee 凭据（若未保存过，会弹出输入框；密码处填私人令牌）…",
            );
        }
    }

    let filled = fill_host_credential(&git, provider.host())?;
    let token = filled
        .password
        .filter(|p| !p.is_empty())
        .ok_or_else(|| {
            GitError::InvalidInput(format!(
                "凭据管理器没有返回 {} 凭据。可改用 Token 或浏览器登录。",
                provider.label()
            ))
        })?;
    let user = fetch_user(provider, &token)?;
    persist_login_session(provider, &token, &user, None, None)
}

struct FilledCredential {
    password: Option<String>,
}

fn fill_host_credential(git: &GitBinary, host: &str) -> Result<FilledCredential, GitError> {
    let mut command = Command::new(&git.path);
    command
        .args(["credential", "fill"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    crate::process_win::hide_console(&mut command);
    let mut child = command.spawn().map_err(|e| GitError::Io {
        path: git.path.display().to_string(),
        message: e.to_string(),
    })?;
    if let Some(mut stdin) = child.stdin.take() {
        let payload = format!("protocol=https\nhost={host}\n\n");
        let _ = stdin.write_all(payload.as_bytes());
    }
    let output = child.wait_with_output().map_err(|e| GitError::Io {
        path: git.path.display().to_string(),
        message: e.to_string(),
    })?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(GitError::InvalidInput(format!(
            "读取 {host} 凭据失败：{err}"
        )));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut password = None;
    for line in text.lines() {
        if let Some(value) = line.strip_prefix("password=") {
            password = Some(value.to_string());
        }
    }
    Ok(FilledCredential { password })
}

pub fn auth_login_token(provider_raw: &str, token: &str) -> Result<ProviderStatus, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let token = token.trim();
    if token.is_empty() {
        return Err(GitError::InvalidInput("请填写 Access Token".to_string()));
    }
    emit_terminal(
        "info",
        &format!("正在用 Token 验证 {} 账号…", provider.label()),
    );
    let user = fetch_user(provider, token)?;
    persist_login_session(provider, token, &user, None, None)
}

pub fn auth_logout(provider_raw: &str) -> Result<ProviderStatus, GitError> {
    let provider = Provider::parse(provider_raw)?;
    let mut store = load_store()?;
    // Always clear every saved account for this provider so「退出」真正退出。
    let logins_to_clear = drain_provider_accounts(&mut store, provider);
    // Persist local session first — never block logout on credential helpers.
    save_store(&store)?;
    clear_system_logins(provider, &logins_to_clear);
    emit_terminal("info", &format!("已退出 {} 登录", provider.label()));
    Ok(status_of(provider, provider_slot(&store, provider)))
}

fn home_dir() -> Result<PathBuf, GitError> {
    if let Ok(p) = std::env::var("USERPROFILE") {
        return Ok(PathBuf::from(p));
    }
    if let Ok(p) = std::env::var("HOME") {
        return Ok(PathBuf::from(p));
    }
    Err(GitError::InvalidInput("找不到用户主目录".to_string()))
}

fn ssh_dir() -> Result<PathBuf, GitError> {
    Ok(home_dir()?.join(".ssh"))
}

fn fingerprint_of(pub_key: &str) -> String {
    // Lightweight display fingerprint (not OpenSSH md5/sha256).
    let trimmed = pub_key.trim();
    let parts: Vec<&str> = trimmed.split_whitespace().collect();
    let body = parts.get(1).copied().unwrap_or(trimmed);
    let take = body.chars().take(20).collect::<String>();
    let tail = body
        .chars()
        .rev()
        .take(8)
        .collect::<String>()
        .chars()
        .rev()
        .collect::<String>();
    format!("{take}…{tail}")
}

fn read_pub_key(path: &Path) -> Option<SshKeyInfo> {
    let text = std::fs::read_to_string(path).ok()?;
    let line = text
        .lines()
        .find(|l| {
            let t = l.trim();
            t.starts_with("ssh-") || t.starts_with("ecdsa-")
        })?
        .trim()
        .to_string();
    Some(SshKeyInfo {
        path: path.display().to_string(),
        public_key: line.clone(),
        fingerprint: fingerprint_of(&line),
    })
}

pub fn auth_ssh_status() -> Result<SshStatus, GitError> {
    let dir = ssh_dir()?;
    let mut keys = Vec::new();
    if dir.is_dir() {
        for name in ["id_ed25519.pub", "id_rsa.pub", "id_ecdsa.pub"] {
            let path = dir.join(name);
            if path.exists() {
                if let Some(info) = read_pub_key(&path) {
                    keys.push(info);
                }
            }
        }
    }
    let mut ssh_add = Command::new("ssh-add");
    ssh_add
        .arg("-l")
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    crate::process_win::hide_console(&mut ssh_add);
    let has_agent = ssh_add
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    let tip = if keys.is_empty() {
        "尚未检测到 SSH 公钥。可生成 ed25519 密钥，再把公钥添加到 GitHub。".to_string()
    } else {
        "已有本地公钥。复制后到 GitHub → Settings → SSH keys 添加一次，之后可用 git@ 地址推拉。".to_string()
    };
    Ok(SshStatus {
        ssh_dir: dir.display().to_string(),
        keys,
        has_agent,
        tip,
    })
}

pub fn auth_ssh_generate() -> Result<SshStatus, GitError> {
    let dir = ssh_dir()?;
    std::fs::create_dir_all(&dir).map_err(|e| GitError::Io {
        path: dir.display().to_string(),
        message: e.to_string(),
    })?;
    let key_path = dir.join("id_ed25519");
    if key_path.exists() || dir.join("id_ed25519.pub").exists() {
        return Err(GitError::InvalidInput(
            "已存在 id_ed25519，未覆盖。可直接复制公钥到 GitHub。".to_string(),
        ));
    }
    let comment = format!("qingzhi@{}", whoami_simple());
    emit_terminal("info", "正在生成 ed25519 SSH 密钥…");
    let mut keygen = Command::new("ssh-keygen");
    keygen.args([
        "-t",
        "ed25519",
        "-f",
        &key_path.display().to_string(),
        "-N",
        "",
        "-C",
        &comment,
    ]);
    crate::process_win::hide_console(&mut keygen);
    let output = keygen.output().map_err(|e| {
        GitError::InvalidInput(format!(
            "无法运行 ssh-keygen：{e}。请确认已安装 OpenSSH 客户端。"
        ))
    })?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(GitError::InvalidInput(format!("生成密钥失败：{err}")));
    }
    emit_terminal("info", &format!("已生成 {}", key_path.display()));
    auth_ssh_status()
}

fn whoami_simple() -> String {
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "user".to_string())
}

pub fn auth_ssh_test(provider_raw: &str) -> Result<SshTestResult, GitError> {
    use std::sync::mpsc;
    use std::thread;

    let provider = Provider::parse(provider_raw)?;
    let target = provider.ssh_host();
    emit_terminal("info", &format!("正在测试 SSH：ssh -T {target} …"));

    let mut ssh_cmd = Command::new("ssh");
    ssh_cmd
        .args([
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=accept-new",
            "-o",
            "ConnectTimeout=12",
            "-o",
            "ConnectionAttempts=1",
            "-o",
            "PreferredAuthentications=publickey",
            "-T",
            target,
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    crate::process_win::hide_console(&mut ssh_cmd);
    let child = ssh_cmd.spawn().map_err(|e| {
        GitError::InvalidInput(format!(
            "无法运行 ssh：{e}。请确认已安装 OpenSSH 客户端（Windows 可选功能）。"
        ))
    })?;

    let pid = child.id();
    let (tx, rx) = mpsc::channel();
    // Move child into worker so pipes are drained via wait_with_output.
    thread::spawn(move || {
        let result = child.wait_with_output();
        let _ = tx.send(result);
    });

    let output = match rx.recv_timeout(Duration::from_secs(20)) {
        Ok(Ok(output)) => output,
        Ok(Err(e)) => {
            return Err(GitError::InvalidInput(format!("等待 ssh 结束失败：{e}")));
        }
        Err(_) => {
            #[cfg(windows)]
            {
                let mut kill = Command::new("taskkill");
                kill.args(["/PID", &pid.to_string(), "/F", "/T"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                crate::process_win::hide_console(&mut kill);
                let _ = kill.status();
            }
            #[cfg(not(windows))]
            {
                let _ = Command::new("kill")
                    .args(["-9", &pid.to_string()])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
            }
            let message = format!(
                "SSH 测试超时（20 秒）。请检查网络，或确认已把本机公钥添加到 {}。",
                provider.label()
            );
            emit_terminal("err", &message);
            return Ok(SshTestResult {
                ok: false,
                message,
            });
        }
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = format!("{stdout}{stderr}");
    let lower = combined.to_ascii_lowercase();
    // GitHub/Gitee return non-zero even on success, with a greeting line.
    let ok = lower.contains("successfully authenticated")
        || combined.contains("认证成功")
        || lower.contains("you've successfully authenticated")
        || (combined.contains("Hi ") && lower.contains("authenticated"))
        || (provider == Provider::Gitee && combined.contains("Hi "));

    let message = if ok {
        let brief = combined
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .unwrap_or("SSH 认证成功")
            .to_string();
        emit_terminal("info", &brief);
        brief
    } else {
        let brief = if combined.trim().is_empty() {
            format!(
                "SSH 未通过（退出码 {}）。请先生成/复制公钥，并添加到 {}。",
                output.status.code().unwrap_or(-1),
                provider.label()
            )
        } else {
            combined
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .take(4)
                .collect::<Vec<_>>()
                .join(" ")
        };
        emit_terminal("err", &brief);
        brief
    };
    Ok(SshTestResult { ok, message })
}
