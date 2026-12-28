//! Cache downloaded installers for optional future tooling.
use crate::hotweb::sha256_file;
use crate::paths::qingzhi_data_dir;
use std::fs;
use std::path::{Path, PathBuf};

fn bases_dir() -> Result<PathBuf, String> {
    let dir = qingzhi_data_dir()?.join("updates").join("bases");
    fs::create_dir_all(&dir).map_err(|e| format!("创建安装包缓存目录失败：{e}"))?;
    Ok(dir)
}

fn base_exe_path(version: &str) -> Result<PathBuf, String> {
    let v = crate::update::normalize_version_pub(version);
    Ok(bases_dir()?.join(format!("{v}.exe")))
}

fn base_meta_path(version: &str) -> Result<PathBuf, String> {
    let v = crate::update::normalize_version_pub(version);
    Ok(bases_dir()?.join(format!("{v}.sha256")))
}

/// Keep a copy of a successfully downloaded installer.
pub fn cache_installer_base(installer_path: &Path, version: &str) -> Result<(), String> {
    let v = crate::update::normalize_version_pub(version);
    if v.is_empty() || !installer_path.is_file() {
        return Ok(());
    }
    let dest = base_exe_path(&v)?;
    let meta = base_meta_path(&v)?;
    if dest.exists() {
        let _ = fs::remove_file(&dest);
    }
    fs::copy(installer_path, &dest).map_err(|e| format!("缓存安装包失败：{e}"))?;
    let hash = sha256_file(&dest)?;
    fs::write(&meta, format!("{hash}\n")).map_err(|e| format!("写入校验失败：{e}"))?;
    Ok(())
}
