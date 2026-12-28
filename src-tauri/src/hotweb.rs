//! Frontend hot-update (channel C): serve downloaded `dist` over embedded assets.
use crate::paths::qingzhi_data_dir;
use crate::update::{normalize_version_pub as normalize_version, version_cmp_pub as version_cmp};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, OnceLock, RwLock};
use tauri::utils::assets::{AssetKey, AssetsIter, CspHash};
use tauri::Assets;
use zip::ZipArchive;

static ACTIVE_ROOT: OnceLock<Arc<RwLock<Option<PathBuf>>>> = OnceLock::new();

fn active_root() -> Arc<RwLock<Option<PathBuf>>> {
    ACTIVE_ROOT
        .get_or_init(|| Arc::new(RwLock::new(None)))
        .clone()
}

fn hotweb_dir() -> Result<PathBuf, String> {
    let dir = qingzhi_data_dir()?.join("hotweb");
    fs::create_dir_all(&dir).map_err(|e| format!("创建热更新目录失败：{e}"))?;
    Ok(dir)
}

fn state_path() -> Result<PathBuf, String> {
    Ok(hotweb_dir()?.join("active.json"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // retained for legacy overlay state / possible re-enable
pub struct WebManifest {
    pub channel: String,
    pub version: String,
    #[serde(default)]
    pub min_native_version: String,
    #[serde(default)]
    pub sha256: String,
    #[serde(default)]
    pub asset_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotwebStatus {
    pub active: bool,
    pub version: String,
    pub min_native_version: String,
    pub root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ActiveState {
    version: String,
    min_native_version: String,
    root: String,
    sha256: String,
}

pub fn load_active_for_native(native_version: &str) -> Option<PathBuf> {
    let path = state_path().ok()?;
    let raw = fs::read_to_string(&path).ok()?;
    let state: ActiveState = serde_json::from_str(&raw).ok()?;
    let root = PathBuf::from(&state.root);
    if !root.join("index.html").is_file() {
        let _ = clear_active();
        return None;
    }
    let native = normalize_version(native_version);
    let web_ver = normalize_version(&state.version);
    let min_native = normalize_version(&state.min_native_version);

    // Shell caught up with or passed this web bundle → prefer embedded.
    if matches!(
        version_cmp(&native, &web_ver),
        Some(std::cmp::Ordering::Greater) | Some(std::cmp::Ordering::Equal)
    ) {
        let _ = clear_active();
        return None;
    }
    // Native too old for this bundle.
    if !min_native.is_empty()
        && matches!(
            version_cmp(&native, &min_native),
            Some(std::cmp::Ordering::Less)
        )
    {
        let _ = clear_active();
        return None;
    }

    if let Ok(mut guard) = active_root().write() {
        *guard = Some(root.clone());
    }
    Some(root)
}

pub fn init_from_disk(native_version: &str) {
    let _ = load_active_for_native(native_version);
}

pub fn status(native_version: &str) -> HotwebStatus {
    let _ = load_active_for_native(native_version);
    let root = active_root()
        .read()
        .ok()
        .and_then(|guard| guard.clone());
    if let Some(root) = root {
        let state = state_path()
            .ok()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str::<ActiveState>(&s).ok());
        return HotwebStatus {
            active: true,
            version: state
                .as_ref()
                .map(|s| normalize_version(&s.version))
                .unwrap_or_default(),
            min_native_version: state
                .as_ref()
                .map(|s| normalize_version(&s.min_native_version))
                .unwrap_or_default(),
            root: root.display().to_string(),
        };
    }
    HotwebStatus {
        active: false,
        version: String::new(),
        min_native_version: String::new(),
        root: String::new(),
    }
}

pub fn effective_frontend_version(native_version: &str) -> String {
    let st = status(native_version);
    if st.active && !st.version.is_empty() {
        st.version
    } else {
        normalize_version(native_version)
    }
}

pub fn clear_active() -> Result<(), String> {
    if let Ok(mut guard) = active_root().write() {
        *guard = None;
    }
    if let Ok(p) = state_path() {
        let _ = fs::remove_file(p);
    }
    Ok(())
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("无法读取文件：{e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| format!("读取失败：{e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

#[allow(dead_code)] // channel C disabled; kept for clear/status compatibility
pub fn install_zip(zip_path: &Path, manifest: &WebManifest) -> Result<HotwebStatus, String> {
    let version = normalize_version(&manifest.version);
    if version.is_empty() {
        return Err("热更新清单缺少 version".to_string());
    }
    if !manifest.sha256.is_empty() {
        let got = sha256_file(zip_path)?;
        if !got.eq_ignore_ascii_case(manifest.sha256.trim()) {
            return Err(format!(
                "热更新包校验失败（期望 {}，实际 {}）",
                manifest.sha256.trim(),
                got
            ));
        }
    }

    let dest = hotweb_dir()?.join("bundles").join(&version);
    if dest.exists() {
        fs::remove_dir_all(&dest).map_err(|e| format!("清理旧热更新失败：{e}"))?;
    }
    fs::create_dir_all(&dest).map_err(|e| format!("创建热更新目录失败：{e}"))?;
    extract_zip(zip_path, &dest)?;
    if !dest.join("index.html").is_file() {
        let _ = fs::remove_dir_all(&dest);
        return Err("热更新包无效：缺少 index.html".to_string());
    }

    let state = ActiveState {
        version: version.clone(),
        min_native_version: normalize_version(&manifest.min_native_version),
        root: dest.display().to_string(),
        sha256: manifest.sha256.trim().to_string(),
    };
    let sp = state_path()?;
    let tmp = sp.with_extension("json.tmp");
    {
        let mut f = File::create(&tmp).map_err(|e| format!("写入状态失败：{e}"))?;
        let body = serde_json::to_vec_pretty(&state).map_err(|e| e.to_string())?;
        f.write_all(&body).map_err(|e| format!("写入状态失败：{e}"))?;
        f.flush().ok();
    }
    fs::rename(&tmp, &sp).map_err(|e| format!("激活热更新失败：{e}"))?;

    if let Ok(mut guard) = active_root().write() {
        *guard = Some(dest.clone());
    }

    Ok(HotwebStatus {
        active: true,
        version,
        min_native_version: state.min_native_version,
        root: dest.display().to_string(),
    })
}

#[allow(dead_code)]
fn extract_zip(zip_path: &Path, dest: &Path) -> Result<(), String> {
    let file = File::open(zip_path).map_err(|e| format!("无法打开热更新包：{e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("无法解析 zip：{e}"))?;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("读取 zip 条目失败：{e}"))?;
        let name = entry
            .enclosed_name()
            .ok_or_else(|| format!("拒绝不安全的 zip 路径：{}", entry.name()))?
            .to_path_buf();
        if name.components().any(|c| matches!(c, Component::ParentDir)) {
            return Err(format!("拒绝不安全的 zip 路径：{}", entry.name()));
        }
        let out = dest.join(&name);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|e| format!("解压目录失败：{e}"))?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("解压目录失败：{e}"))?;
        }
        let mut outfile = File::create(&out).map_err(|e| format!("解压写入失败：{e}"))?;
        std::io::copy(&mut entry, &mut outfile).map_err(|e| format!("解压写入失败：{e}"))?;
    }
    Ok(())
}

/// Assets provider: disk hotweb first, then embedded frontendDist.
pub struct HotwebAssets {
    embedded: Box<dyn Assets<tauri::Wry>>,
    root: Arc<RwLock<Option<PathBuf>>>,
}

impl HotwebAssets {
    pub fn wrap(embedded: Box<dyn Assets<tauri::Wry>>) -> Self {
        Self {
            embedded,
            root: active_root(),
        }
    }
}

struct EmptyAssets;

impl Assets<tauri::Wry> for EmptyAssets {
    fn get(&self, _key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        None
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(std::iter::empty())
    }

    fn csp_hashes(&self, _html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

/// Swap context assets so hotweb files override embedded ones.
pub fn install_into_context(context: &mut tauri::Context<tauri::Wry>, native_version: &str) {
    init_from_disk(native_version);
    let embedded = context.set_assets(Box::new(EmptyAssets));
    let _ = context.set_assets(Box::new(HotwebAssets::wrap(embedded)));
}

impl Assets<tauri::Wry> for HotwebAssets {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        if let Ok(guard) = self.root.read() {
            if let Some(root) = guard.as_ref() {
                if let Some(bytes) = read_from_root(root, key.as_ref()) {
                    return Some(Cow::Owned(bytes));
                }
            }
        }
        self.embedded.get(key).map(|c| Cow::Owned(c.into_owned()))
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.embedded.iter()
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.embedded.csp_hashes(html_path)
    }
}

fn read_from_root(root: &Path, key: &str) -> Option<Vec<u8>> {
    let rel = key.trim_start_matches('/');
    if rel.is_empty() {
        return fs::read(root.join("index.html")).ok();
    }
    let candidate = root.join(rel);
    let canon_root = root.canonicalize().ok()?;
    let canon_file = candidate.canonicalize().ok()?;
    if !canon_file.starts_with(&canon_root) {
        return None;
    }
    fs::read(canon_file).ok()
}

