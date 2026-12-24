//! Build a qbsdiff installer patch + `qingzhi-delta.json` for channel B.
//!
//! ```text
//! cargo run --bin qingzhi-delta -- \
//!   --from old-setup.exe --to new-setup.exe \
//!   --from-version 0.1.0 --to-version 0.1.1 \
//!   --full-asset-name "青枝_0.1.1_x64-setup.exe" \
//!   --out-dir ../release/delta
//! ```
use qbsdiff::Bsdiff;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeltaManifest {
    channel: String,
    from_version: String,
    to_version: String,
    algorithm: String,
    base_sha256: String,
    patch_sha256: String,
    result_sha256: String,
    patch_asset_name: String,
    full_asset_name: String,
}

fn arg_value(args: &[String], flag: &str) -> Option<String> {
    args.iter()
        .position(|a| a == flag)
        .and_then(|i| args.get(i + 1).cloned())
}

fn normalize_version(raw: &str) -> String {
    raw.trim().trim_start_matches(['v', 'V']).trim().to_string()
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let data = fs::read(path).map_err(|e| format!("read {}: {e}", path.display()))?;
    let mut hasher = Sha256::new();
    hasher.update(&data);
    Ok(format!("{:x}", hasher.finalize()))
}

fn usage() -> String {
    "usage: qingzhi-delta --from <old.exe> --to <new.exe> --from-version <ver> --to-version <ver> [--full-asset-name <name>] [--out-dir <dir>]".into()
}

fn run() -> Result<(), String> {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|a| a == "-h" || a == "--help") {
        println!("{}", usage());
        return Ok(());
    }
    let from_path = PathBuf::from(arg_value(&args, "--from").ok_or_else(usage)?);
    let to_path = PathBuf::from(arg_value(&args, "--to").ok_or_else(usage)?);
    let from_version = normalize_version(&arg_value(&args, "--from-version").ok_or_else(usage)?);
    let to_version = normalize_version(&arg_value(&args, "--to-version").ok_or_else(usage)?);
    let full_asset_name = arg_value(&args, "--full-asset-name").unwrap_or_else(|| {
        to_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("qingzhi-setup.exe")
            .to_string()
    });
    let out_dir = PathBuf::from(
        arg_value(&args, "--out-dir").unwrap_or_else(|| "release/delta".to_string()),
    );

    if !from_path.is_file() {
        return Err(format!("missing --from file: {}", from_path.display()));
    }
    if !to_path.is_file() {
        return Err(format!("missing --to file: {}", to_path.display()));
    }

    fs::create_dir_all(&out_dir).map_err(|e| format!("mkdir: {e}"))?;
    let patch_name = format!("qingzhi-{from_version}-to-{to_version}.qbsdiff");
    let patch_path = out_dir.join(&patch_name);

    eprintln!("hashing base…");
    let base_sha256 = sha256_file(&from_path)?;
    eprintln!("hashing result…");
    let result_sha256 = sha256_file(&to_path)?;

    eprintln!("diffing (may use a lot of RAM on large installers)…");
    let old = fs::read(&from_path).map_err(|e| e.to_string())?;
    let new = fs::read(&to_path).map_err(|e| e.to_string())?;
    let mut patch = Vec::new();
    Bsdiff::new(&old, &new)
        .compare(Cursor::new(&mut patch))
        .map_err(|e| format!("bsdiff: {e}"))?;
    fs::write(&patch_path, &patch).map_err(|e| format!("write patch: {e}"))?;
    let patch_sha256 = sha256_file(&patch_path)?;

    let manifest = DeltaManifest {
        channel: "delta".into(),
        from_version,
        to_version,
        algorithm: "qbsdiff".into(),
        base_sha256,
        patch_sha256: patch_sha256.clone(),
        result_sha256,
        patch_asset_name: patch_name.clone(),
        full_asset_name,
    };
    let manifest_path = out_dir.join("qingzhi-delta.json");
    let body = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
    fs::write(&manifest_path, body).map_err(|e| e.to_string())?;

    eprintln!("wrote {}", patch_path.display());
    eprintln!("wrote {}", manifest_path.display());
    eprintln!(
        "patch {} bytes, sha256 {}",
        patch.len(),
        patch_sha256
    );
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}
