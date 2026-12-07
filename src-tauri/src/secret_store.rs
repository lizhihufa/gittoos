//! OS credential store for OAuth tokens / client secrets.
//! Falls back silently when the platform keyring is unavailable.

use keyring::Entry;

const SERVICE: &str = "com.qingzhi.app";

fn entry(key: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

pub fn set_secret(key: &str, value: &str) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("secret key empty".into());
    }
    if value.is_empty() {
        let _ = delete_secret(key);
        return Ok(());
    }
    entry(key)?
        .set_password(value)
        .map_err(|e| e.to_string())
}

pub fn get_secret(key: &str) -> Option<String> {
    let key = key.trim();
    if key.is_empty() {
        return None;
    }
    entry(key).ok()?.get_password().ok().filter(|s| !s.is_empty())
}

pub fn delete_secret(key: &str) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return Ok(());
    }
    match entry(key)?.delete_credential() {
        Ok(()) => Ok(()),
        // Missing entry is fine.
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

pub fn account_token_key(provider: &str, account_id: &str) -> String {
    format!("{provider}:{account_id}:token")
}

pub fn account_refresh_key(provider: &str, account_id: &str) -> String {
    format!("{provider}:{account_id}:refresh")
}

pub fn client_secret_key(provider: &str) -> String {
    format!("{provider}:client_secret")
}
