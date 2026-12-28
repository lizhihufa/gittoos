//! Channel B: reconstruct the next NSIS installer from a cached base + qbsdiff patch.
use crate::hotweb::sha256_file;
use crate::paths::qingzhi_data_dir;
use qbsdiff::Bspatch;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
/// Kept for tooling / future re-enable of channel B.
#[allow(dead_code)]
pub struct DeltaManifest {
    pub channel: String,
    pub from_version: String,
    pub to_version: String,
    #[serde(default)]
    pub algorithm: String,
    pub base_sha256: String,
    pub patch_sha256: String,
    pub result_sha256: String,
    pub patch_asset_name: String,
    #[serde(default)]
    pub full_asset_name: String,
}

fn bases_dir() -> Result<PathBuf, String> {
    let dir = qingzhi_data_dir()?.join("updates").join("bases");
    fs::create_dir_all(&dir).map_err(|e| format!("创建差分基线目录失败：{e}"))?;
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

/// Keep a copy of a successfully downloaded installer for the next delta.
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
    fs::write(&meta, format!("{hash}\n")).map_err(|e| format!("写入基线校验失败：{e}"))?;
    Ok(())
}

pub fn find_local_base(version: &str, expected_sha256: &str) -> Option<PathBuf> {
    let path = base_exe_path(version).ok()?;
    if !path.is_file() {
        return None;
    }
    let got = sha256_file(&path).ok()?;
    let expect = expected_sha256.trim();
    if !expect.is_empty() && !got.eq_ignore_ascii_case(expect) {
        return None;
    }
    Some(path)
}

pub fn apply_patch_to_file(
    base_path: &Path,
    patch_path: &Path,
    out_path: &Path,
    result_sha256: &str,
) -> Result<(), String> {
    let base = fs::read(base_path).map_err(|e| format!("读取差分基线失败：{e}"))?;
    let patch = fs::read(patch_path).map_err(|e| format!("读取差分补丁失败：{e}"))?;
    let patcher = Bspatch::new(&patch).map_err(|e| format!("差分补丁无效：{e}"))?;
    if out_path.exists() {
        let _ = fs::remove_file(out_path);
    }
    let mut out = File::create(out_path).map_err(|e| format!("无法写入重建安装包：{e}"))?;
    patcher
        .apply(&base, &mut out)
        .map_err(|e| format!("应用差分失败：{e}"))?;
    out.flush().ok();
    drop(out);

    if !result_sha256.trim().is_empty() {
        let got = sha256_file(out_path)?;
        if !got.eq_ignore_ascii_case(result_sha256.trim()) {
            let _ = fs::remove_file(out_path);
            return Err(format!(
                "差分重建校验失败（期望 {}，实际 {}）",
                result_sha256.trim(),
                got
            ));
        }
    }
    Ok(())
}

