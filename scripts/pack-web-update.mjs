/**
 * Pack Vite `dist/` into a channel-C hot-update zip + manifest for GitHub Releases.
 *
 * Usage:
 *   node scripts/pack-web-update.mjs
 *   node scripts/pack-web-update.mjs --version 0.1.2 --min-native 0.1.0
 *
 * Outputs (under release/web/):
 *   qingzhi-web-<version>.zip
 *   qingzhi-web.json
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const OUT_DIR = path.join(ROOT, "release", "web");

function argValue(flag, fallback = "") {
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

function readVersion() {
  const fromArg = argValue("--version");
  if (fromArg) return fromArg.replace(/^v/i, "");
  const tauri = JSON.parse(
    fs.readFileSync(path.join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"),
  );
  return String(tauri.version || "0.0.0").replace(/^v/i, "");
}

function zipDist(zipPath) {
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

  if (process.platform === "win32") {
    const ps = `
$ErrorActionPreference = 'Stop'
Compress-Archive -Path '${DIST.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force
`;
    execFileSync(
      "powershell",
      ["-NoProfile", "-Command", ps],
      { stdio: "inherit" },
    );
    return;
  }

  execFileSync("zip", ["-r", "-q", zipPath, "."], {
    cwd: DIST,
    stdio: "inherit",
  });
}

function main() {
  if (!fs.existsSync(path.join(DIST, "index.html"))) {
    console.error("dist/index.html missing. Run `npm run build` first.");
    process.exit(1);
  }

  const version = readVersion();
  const minNative = (argValue("--min-native") || version).replace(/^v/i, "");
  const assetName = `qingzhi-web-${version}.zip`;
  const zipPath = path.join(OUT_DIR, assetName);

  console.log(`Packing ${DIST} → ${zipPath}`);
  zipDist(zipPath);

  const sha256 = crypto
    .createHash("sha256")
    .update(fs.readFileSync(zipPath))
    .digest("hex");

  const manifest = {
    channel: "web",
    version,
    minNativeVersion: minNative,
    sha256,
    assetName,
  };
  const manifestPath = path.join(OUT_DIR, "qingzhi-web.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  console.log(`Wrote ${manifestPath}`);
  console.log(`sha256 ${sha256}`);
  console.log(`Upload both files to the GitHub Release for v${version}.`);
}

main();
