/**
 * Copy Tauri bundle installers into project-root `release/`.
 * Used after `tauri build` npm scripts.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDir = path.join(root, "release");
const nsisDir = path.join(
  root,
  "src-tauri",
  "target",
  "release",
  "bundle",
  "nsis",
);
const debDir = path.join(
  root,
  "src-tauri",
  "target",
  "release",
  "bundle",
  "deb",
);

function listFiles(dir, test) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => test(name))
    .map((name) => ({
      name,
      path: path.join(dir, name),
      mtime: fs.statSync(path.join(dir, name)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);
}

fs.mkdirSync(releaseDir, { recursive: true });
const copied = [];

for (const file of listFiles(nsisDir, (n) =>
  /-setup(?:-(?:light|full))?\.exe$/i.test(n),
)) {
  const dest = path.join(releaseDir, file.name);
  fs.copyFileSync(file.path, dest);
  copied.push(file.name);
}

for (const file of listFiles(debDir, (n) => n.toLowerCase().endsWith(".deb"))) {
  const dest = path.join(releaseDir, file.name);
  fs.copyFileSync(file.path, dest);
  copied.push(file.name);
}

if (copied.length === 0) {
  console.warn(
    "[copy-release] 未找到安装包（nsis *.exe / deb *.deb）。release/ 已创建。",
  );
} else {
  console.log(`[copy-release] 已同步到 release/：\n- ${copied.join("\n- ")}`);
}
