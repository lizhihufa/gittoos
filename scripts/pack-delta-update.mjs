/**
 * Build channel-B delta assets from two NSIS installers.
 *
 * Usage:
 *   node scripts/pack-delta-update.mjs --from old.exe --to new.exe \
 *     --from-version 0.1.0 --to-version 0.1.1
 *
 * Prefer light installers (without WebView2 offline blob) for smaller patches.
 * Upload release/delta/qingzhi-delta.json + *.qbsdiff (+ full setup.exe) to the Release.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TAURI = path.join(ROOT, "src-tauri");

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return "";
}

function requireArg(flag) {
  const v = argValue(flag);
  if (!v) {
    console.error(`missing ${flag}`);
    process.exit(1);
  }
  return v;
}

const fromPath = path.resolve(requireArg("--from"));
const toPath = path.resolve(requireArg("--to"));
const fromVersion = requireArg("--from-version").replace(/^v/i, "");
const toVersion = requireArg("--to-version").replace(/^v/i, "");
const fullAssetName =
  argValue("--full-asset-name") || path.basename(toPath);
const outDir = path.resolve(
  argValue("--out-dir") || path.join(ROOT, "release", "delta"),
);

for (const p of [fromPath, toPath]) {
  if (!fs.existsSync(p)) {
    console.error(`file not found: ${p}`);
    process.exit(1);
  }
}

fs.mkdirSync(outDir, { recursive: true });

const args = [
  "run",
  "--bin",
  "qingzhi-delta",
  "--",
  "--from",
  fromPath,
  "--to",
  toPath,
  "--from-version",
  fromVersion,
  "--to-version",
  toVersion,
  "--full-asset-name",
  fullAssetName,
  "--out-dir",
  outDir,
];

console.log("cargo", args.join(" "));
const r = spawnSync("cargo", args, {
  cwd: TAURI,
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(r.status ?? 1);
