import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import process from "node:process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcRoot = join(root, "node_modules", "vditor", "dist");
const destRoot = join(root, "public", "vditor", "dist");

if (!existsSync(srcRoot)) {
  console.warn("[copy-vditor] vditor not installed, skip");
  process.exit(0);
}

/** Only assets needed for offline IR editing. */
const parts = [
  ["js", "lute"],
  ["js", "i18n"],
  ["js", "icons"],
  ["js", "highlight.js"],
  ["css", "content-theme"],
];

rmSync(join(root, "public", "vditor"), { recursive: true, force: true });

function copyTree(from, to) {
  mkdirSync(to, { recursive: true });
  if (process.platform === "win32") {
    // Node fs.cpSync crashes on some Windows setups with this tree; use xcopy.
    execFileSync(
      "cmd.exe",
      ["/c", "xcopy", "/E", "/I", "/Y", "/Q", from, to],
      { stdio: "inherit" },
    );
    return;
  }
  execFileSync("cp", ["-R", `${from}/.`, to], { stdio: "inherit" });
}

for (const segs of parts) {
  const from = join(srcRoot, ...segs);
  if (!existsSync(from)) continue;
  const to = join(destRoot, ...segs);
  copyTree(from, to);
}

console.log("[copy-vditor] synced essential public/vditor/dist assets");
