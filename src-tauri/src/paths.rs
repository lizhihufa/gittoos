//! Cross-platform app data paths for 青枝 (qingzhi).

use std::path::PathBuf;

/// Root data directory: `%LOCALAPPDATA%/qingzhi` on Windows,
/// `$XDG_DATA_HOME/qingzhi` or `~/.local/share/qingzhi` elsewhere.
pub fn qingzhi_data_dir() -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        let local = std::env::var("LOCALAPPDATA").map_err(|_| {
            "找不到本机数据目录（LOCALAPPDATA）".to_string()
        })?;
        Ok(PathBuf::from(local).join("qingzhi"))
    }
    #[cfg(not(windows))]
    {
        if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
            let trimmed = xdg.trim();
            if !trimmed.is_empty() {
                return Ok(PathBuf::from(trimmed).join("qingzhi"));
            }
        }
        let home = std::env::var("HOME").map_err(|_| {
            "找不到本机数据目录（HOME / XDG_DATA_HOME）".to_string()
        })?;
        Ok(PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("qingzhi"))
    }
}

/// Restrict a secrets file to the current user when the OS supports it.
pub fn restrict_secret_file(path: &std::path::Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o600);
            let _ = std::fs::set_permissions(path, perms);
        }
    }
    let _ = path;
}
