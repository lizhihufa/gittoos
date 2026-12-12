import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PACKAGER_PORT || 3920);
const WSL_DISTRO = process.env.PACKAGER_WSL_DISTRO || "Ubuntu";

const FILES = {
  packageJson: path.join(ROOT, "package.json"),
  tauriConf: path.join(ROOT, "src-tauri", "tauri.conf.json"),
  cargoToml: path.join(ROOT, "src-tauri", "Cargo.toml"),
  webview2: path.join(
    ROOT,
    "src-tauri",
    "resources",
    "MicrosoftEdgeWebView2RuntimeInstallerX64.exe",
  ),
};

/** Same release repo as in-app updater (src/hooks/useAuthBootstrap.ts). */
const UPDATE_OWNER = process.env.PACKAGER_UPDATE_OWNER || "lizhihufa";
const UPDATE_REPO = process.env.PACKAGER_UPDATE_REPO || "gittoos";

const WEBVIEW2_MIN_BYTES = 80 * 1024 * 1024;

let buildProc = null;
let cleanProc = null;
const sseClients = new Set();

const TARGET_DIR = path.join(ROOT, "src-tauri", "target");
const NSIS_DIR = path.join(TARGET_DIR, "release", "bundle", "nsis");
const DIST_DIR = path.join(ROOT, "dist");
const NODE_MODULES = path.join(ROOT, "node_modules");

function dirSizeBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      try {
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile()) total += fs.statSync(full).size;
      } catch {
        /* locked / deleted mid-scan */
      }
    }
  }
  return total;
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function diskUsage() {
  const target = dirSizeBytes(TARGET_DIR);
  const dist = dirSizeBytes(DIST_DIR);
  return {
    target,
    dist,
    total: target + dist,
    targetLabel: formatBytes(target),
    distLabel: formatBytes(dist),
    totalLabel: formatBytes(target + dist),
  };
}

function busy() {
  return Boolean(buildProc || cleanProc);
}

function readVersions() {
  const pkg = JSON.parse(fs.readFileSync(FILES.packageJson, "utf8"));
  const tauri = JSON.parse(fs.readFileSync(FILES.tauriConf, "utf8"));
  const cargo = fs.readFileSync(FILES.cargoToml, "utf8");
  const cargoMatch = cargo.match(/^version\s*=\s*"([^"]+)"/m);
  return {
    packageJson: pkg.version,
    tauriConf: tauri.version,
    cargoToml: cargoMatch?.[1] ?? "",
    productName: tauri.productName ?? "",
  };
}

function currentVersion() {
  const v = readVersions();
  return v.packageJson || v.tauriConf || v.cargoToml || "0.0.0";
}

function parseSemver(v) {
  const m = String(v)
    .trim()
    .match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3] };
}

function bump(v, kind) {
  const p = parseSemver(v);
  if (!p) return v;
  if (kind === "major") return `${p.major + 1}.0.0`;
  if (kind === "minor") return `${p.major}.${p.minor + 1}.0`;
  return `${p.major}.${p.minor}.${p.patch + 1}`;
}

function proposeNext(v) {
  return {
    patch: bump(v, "patch"),
    minor: bump(v, "minor"),
    major: bump(v, "major"),
  };
}

function normalizeVersionTag(tag) {
  const m = String(tag || "")
    .trim()
    .replace(/^v/i, "")
    .match(/^(\d+\.\d+\.\d+)/);
  return m?.[1] || "";
}

function versionCmp(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

function pickNewerVersion(...versions) {
  let best = "";
  for (const raw of versions) {
    const v = normalizeVersionTag(raw);
    if (!v) continue;
    if (!best || versionCmp(v, best) > 0) best = v;
  }
  return best;
}

async function fetchLatestReleaseVersion(url) {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "qingzhi-packager",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { version: "", error: `HTTP ${res.status}` };
    const json = await res.json();
    const version = normalizeVersionTag(json.tag_name || json.name || "");
    return {
      version,
      tag: String(json.tag_name || ""),
      name: String(json.name || ""),
      htmlUrl: String(json.html_url || json.htmlUrl || ""),
    };
  } catch (e) {
    return { version: "", error: String(e.message || e) };
  }
}

async function fetchRemoteVersions() {
  const [github, gitee] = await Promise.all([
    fetchLatestReleaseVersion(
      `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`,
    ),
    fetchLatestReleaseVersion(
      `https://gitee.com/api/v5/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`,
    ),
  ]);
  const preferred = pickNewerVersion(github.version, gitee.version);
  return {
    owner: UPDATE_OWNER,
    repo: UPDATE_REPO,
    github,
    gitee,
    preferred,
  };
}

function writeVersions(next) {
  if (!/^\d+\.\d+\.\d+$/.test(next)) {
    throw new Error(`版本号格式无效：${next}`);
  }

  // Same as already written — skip to avoid churn when re-packing.
  if (next === currentVersion()) return false;

  const pkg = JSON.parse(fs.readFileSync(FILES.packageJson, "utf8"));
  pkg.version = next;
  fs.writeFileSync(FILES.packageJson, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

  const tauri = JSON.parse(fs.readFileSync(FILES.tauriConf, "utf8"));
  tauri.version = next;
  fs.writeFileSync(FILES.tauriConf, `${JSON.stringify(tauri, null, 2)}\n`, "utf8");

  let cargo = fs.readFileSync(FILES.cargoToml, "utf8");
  cargo = cargo.replace(/^version\s*=\s*"[^"]+"/m, `version = "${next}"`);
  fs.writeFileSync(FILES.cargoToml, cargo, "utf8");
  return true;
}

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    res.write(payload);
  }
}

function estimateProgress(line, prev) {
  let next = prev;
  const text = line.replace(/\u001b\[[0-9;]*m/g, "");

  if (/Running beforeBuildCommand|npm run build|vite build/i.test(text)) {
    next = Math.max(next, 8);
  }
  if (/✓ built|built in/i.test(text)) {
    next = Math.max(next, 22);
  }
  if (/Compiling|Building/i.test(text)) {
    next = Math.max(next, 28);
  }
  const cargoPct = text.match(/\[([=>\- ]+)\]\s*(\d+)\/(\d+)/);
  if (cargoPct) {
    const cur = Number(cargoPct[2]);
    const total = Number(cargoPct[3]) || 1;
    next = Math.max(next, 28 + Math.floor((cur / total) * 45));
  }
  if (/Finished .*release|Finished `release`/i.test(text)) {
    next = Math.max(next, 78);
  }
  if (/Built application|Patching|Target: x64|Bundling/i.test(text)) {
    next = Math.max(next, 84);
  }
  if (/Running makensis|produce .*setup\.exe|debian|\.deb|qingzhi_/i.test(text)) {
    next = Math.max(next, 90);
  }
  if (/Finished \d+ bundle/i.test(text)) {
    next = Math.max(next, 100);
  }
  return Math.min(100, next);
}

function listBundleFiles(dir, pred) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(pred)
    .map((f) => ({
      name: f,
      path: path.join(dir, f),
      mtime: fs.statSync(path.join(dir, f)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);
}

function isTaggedSetup(name, variant) {
  const lower = name.toLowerCase();
  return lower.endsWith(`-setup-${variant}.exe`);
}

function isUntaggedSetup(name) {
  const lower = name.toLowerCase();
  if (!lower.endsWith("-setup.exe")) return false;
  return !/-setup-(light|full)\.exe$/i.test(name);
}

function pickNsisArtifact(files, version, predicate) {
  const matched = files.filter((f) => predicate(f.name));
  return (
    matched.find(
      (f) =>
        f.name.toLowerCase().includes("qingzhi") && f.name.includes(version),
    ) ||
    matched.find((f) => f.name.toLowerCase().includes("qingzhi")) ||
    matched.find((f) => f.name.includes(version)) ||
    matched[0] ||
    null
  );
}

function findArtifacts(version, target) {
  const bundleRoot = path.join(ROOT, "src-tauri", "target", "release", "bundle");
  const items = [];

  if (target === "win" || target === "both") {
    const nsis = listBundleFiles(path.join(bundleRoot, "nsis"), (f) =>
      /-setup(?:-(?:light|full))?\.exe$/i.test(f),
    );
    const light = pickNsisArtifact(nsis, version, (n) => isTaggedSetup(n, "light"));
    const full = pickNsisArtifact(nsis, version, (n) => isTaggedSetup(n, "full"));
    const plain = pickNsisArtifact(nsis, version, isUntaggedSetup);
    if (light) items.push({ ...light, kind: "windows-nsis-light" });
    if (full) items.push({ ...full, kind: "windows-nsis-full" });
    if (plain && !light && !full) {
      items.push({ ...plain, kind: "windows-nsis" });
    }
  }

  if (target === "linux" || target === "both") {
    const deb = listBundleFiles(path.join(bundleRoot, "deb"), (f) =>
      f.toLowerCase().endsWith(".deb"),
    );
    const preferred = deb.find((f) => f.name.toLowerCase().includes("qingzhi"));
    const byVersion = deb.find((f) => f.name.includes(version));
    if (preferred) items.push({ ...preferred, kind: "linux-deb" });
    else if (byVersion) items.push({ ...byVersion, kind: "linux-deb" });
    else if (deb[0]) items.push({ ...deb[0], kind: "linux-deb" });
  }

  return items;
}

function ensureWebView2OfflineInstaller() {
  const dest = FILES.webview2;
  if (fs.existsSync(dest) && fs.statSync(dest).size >= WEBVIEW2_MIN_BYTES) {
    return dest;
  }

  const cacheRoot = path.join(process.env.LOCALAPPDATA || "", "tauri", "x64");
  if (!cacheRoot || !fs.existsSync(cacheRoot)) {
    throw new Error(
      "完整包需要 WebView2 离线安装包，但未找到 src-tauri/resources/MicrosoftEdgeWebView2RuntimeInstallerX64.exe，也没有 Local\\tauri\\x64 缓存可复制。请先放入该文件后再打完整包。",
    );
  }

  /** @type {{ path: string, size: number, mtime: number }[]} */
  const candidates = [];
  const stack = [cacheRoot];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (
        entry.isFile() &&
        entry.name === "MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
      ) {
        try {
          const st = fs.statSync(full);
          if (st.size >= WEBVIEW2_MIN_BYTES) {
            candidates.push({ path: full, size: st.size, mtime: st.mtimeMs });
          }
        } catch {
          /* ignore */
        }
      }
    }
  }

  candidates.sort((a, b) => b.mtime - a.mtime || b.size - a.size);
  const best = candidates[0];
  if (!best) {
    throw new Error(
      "完整包需要 WebView2 离线安装包，缓存中也没有可用文件。请将 MicrosoftEdgeWebView2RuntimeInstallerX64.exe 放到 src-tauri/resources/。",
    );
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(best.path, dest);
  return dest;
}

function promoteWinArtifact(variant, version) {
  if (!fs.existsSync(NSIS_DIR)) {
    throw new Error("未找到 NSIS 产物目录");
  }
  const files = listBundleFiles(NSIS_DIR, isUntaggedSetup);
  const preferred =
    pickNsisArtifact(files, version, () => true) ||
    files[0] ||
    null;
  if (!preferred) {
    throw new Error(`Windows ${variant} 打包完成，但未找到 *-setup.exe`);
  }

  const taggedName = preferred.name.replace(
    /-setup\.exe$/i,
    `-setup-${variant}.exe`,
  );
  const taggedPath = path.join(NSIS_DIR, taggedName);
  if (path.resolve(preferred.path) !== path.resolve(taggedPath)) {
    if (fs.existsSync(taggedPath)) fs.rmSync(taggedPath, { force: true });
    fs.renameSync(preferred.path, taggedPath);
  }
  return {
    name: taggedName,
    path: taggedPath,
    kind: variant === "light" ? "windows-nsis-light" : "windows-nsis-full",
    mtime: Date.now(),
  };
}

function toWslPath(winPath) {
  const resolved = path.resolve(winPath);
  const m = resolved.match(/^([A-Za-z]):\\(.*)$/);
  if (!m) return resolved.replace(/\\/g, "/");
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}`;
}

function normalizeTarget(raw) {
  const t = String(raw || "win").toLowerCase();
  if (t === "linux" || t === "both" || t === "win") return t;
  throw new Error(`未知打包目标：${raw}（可选 win / linux / both）`);
}

function normalizeWinVariant(raw) {
  const t = String(raw || "both").toLowerCase();
  if (t === "light" || t === "full" || t === "both") return t;
  throw new Error(`未知 Windows 包类型：${raw}（可选 light / full / both）`);
}

function startClean() {
  if (busy()) {
    throw new Error("已有任务在进行中，请稍后再清理");
  }

  const before = diskUsage();
  broadcast("status", {
    running: true,
    kind: "clean",
    progress: 5,
    message: `正在清理构建缓存（当前 ${before.totalLabel}）…`,
  });
  broadcast("log", {
    text: `$ cargo clean\n# 并删除 dist/\n# 清理前：target ${before.targetLabel} · dist ${before.distLabel}\n`,
  });

  cleanProc = spawn("cargo clean", {
    cwd: path.join(ROOT, "src-tauri"),
    env: { ...process.env, FORCE_COLOR: "0" },
    shell: true,
    windowsHide: true,
  });

  const onChunk = (buf) => {
    const text = buf.toString("utf8");
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      broadcast("log", { text: `${line}\n` });
      broadcast("status", {
        running: true,
        kind: "clean",
        progress: 45,
        message: line.slice(0, 160),
      });
    }
  };

  cleanProc.stdout.on("data", onChunk);
  cleanProc.stderr.on("data", onChunk);

  cleanProc.on("error", (err) => {
    cleanProc = null;
    broadcast("log", { text: `${err.message}\n` });
    broadcast("status", {
      running: false,
      kind: "clean",
      progress: 0,
      ok: false,
      message: `清理失败：${err.message}`,
      disk: diskUsage(),
    });
  });

  cleanProc.on("close", (code) => {
    cleanProc = null;
    broadcast("status", {
      running: true,
      kind: "clean",
      progress: 80,
      message: "正在删除前端 dist…",
    });

    try {
      if (fs.existsSync(DIST_DIR)) {
        fs.rmSync(DIST_DIR, { recursive: true, force: true });
        broadcast("log", { text: "已删除 dist/\n" });
      } else {
        broadcast("log", { text: "dist/ 不存在，跳过\n" });
      }
    } catch (e) {
      broadcast("log", { text: `删除 dist 失败：${e.message}\n` });
    }

    const after = diskUsage();
    const freed = Math.max(0, before.total - after.total);
    if (code === 0) {
      broadcast("log", {
        text: `# 清理完成：释放约 ${formatBytes(freed)}，当前 ${after.totalLabel}\n`,
      });
      broadcast("status", {
        running: false,
        kind: "clean",
        progress: 100,
        ok: true,
        message: `清理完成，约释放 ${formatBytes(freed)}（当前 ${after.totalLabel}）`,
        disk: after,
      });
    } else {
      broadcast("status", {
        running: false,
        kind: "clean",
        progress: after.total ? 60 : 100,
        ok: false,
        message: `cargo clean 退出码 ${code}（当前 ${after.totalLabel}）`,
        disk: after,
      });
    }
  });
}

function spawnLogged(step, opts, onLine) {
  return new Promise((resolve) => {
    const env = { ...process.env, FORCE_COLOR: "0", ...(opts.env || {}) };
    /** @type {import("node:child_process").ChildProcessWithoutNullStreams} */
    let child;
    if (step.argv) {
      // 避免 Windows cmd 二次解析引号（中文路径 / WSL 必走这条）
      child = spawn(step.argv[0], step.argv.slice(1), {
        cwd: opts.cwd || ROOT,
        env,
        shell: false,
        windowsHide: true,
      });
    } else {
      child = spawn(step.command, {
        cwd: opts.cwd || ROOT,
        env,
        shell: true,
        windowsHide: true,
      });
    }
    buildProc = child;

    const onChunk = (buf) => {
      const text = buf.toString("utf8");
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        onLine(line);
      }
    };

    child.stdout.on("data", onChunk);
    child.stderr.on("data", onChunk);

    child.on("error", (err) => {
      buildProc = null;
      onLine(err.message);
      resolve({ code: 1, error: err.message });
    });

    child.on("close", (code) => {
      buildProc = null;
      resolve({ code: code ?? 1 });
    });
  });
}

function winBuildStep(variant) {
  if (variant === "light") {
    return {
      name: "Windows 轻量包",
      variant: "light",
      command: "npm run tauri:build:win:light",
      display: "npm run tauri:build:win:light",
    };
  }
  return {
    name: "Windows 完整包",
    variant: "full",
    command: "npm run tauri:build:win:full",
    display: "npm run tauri:build:win:full",
  };
}

function linuxBuildStep() {
  // 写成脚本再交给 WSL，避开 cmd/bash 多层引号（中文目录名会炸）
  const scriptWin = path.join(ROOT, "packager", "_linux-build.sh");
  const wslRoot = toWslPath(ROOT);
  const scriptBody = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    // 只保留 Linux 工具链，避免继承到 Windows 的残缺 npm
    'export PATH="$HOME/.local/node/bin:$HOME/.cargo/bin:/usr/local/bin:/usr/bin:/bin"',
    '[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"',
    // 若没有 Linux 版 node，自动下载官方二进制到 ~/.local/node
    "if ! command -v node >/dev/null 2>&1; then",
    '  echo "# 正在为 WSL 安装 Node.js …"',
    '  NODE_VER="v22.14.0"',
    '  PREFIX="$HOME/.local/node"',
    '  mkdir -p "$HOME/.local" /tmp',
    '  curl -fsSL "https://nodejs.org/dist/${NODE_VER}/node-${NODE_VER}-linux-x64.tar.xz" -o /tmp/node-qingzhi.tar.xz',
    '  rm -rf "$PREFIX"',
    '  tar -xJf /tmp/node-qingzhi.tar.xz -C "$HOME/.local"',
    '  mv "$HOME/.local/node-${NODE_VER}-linux-x64" "$PREFIX"',
    '  rm -f /tmp/node-qingzhi.tar.xz',
    '  export PATH="$PREFIX/bin:$PATH"',
    "fi",
    `cd ${JSON.stringify(wslRoot)}`,
    'echo "# cwd=$(pwd)"',
    'command -v node >/dev/null || { echo "WSL 未找到 node"; exit 127; }',
    'command -v cargo >/dev/null || { echo "WSL 未找到 cargo，请先安装 Rust (rustup)"; exit 127; }',
    'command -v rustc >/dev/null || { echo "WSL 未找到 rustc"; exit 127; }',
    'pkg-config --exists webkit2gtk-4.1 || { echo "WSL 缺少 libwebkit2gtk-4.1-dev。请在 Ubuntu 执行："; echo "  sudo apt update && sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev patchelf build-essential"; exit 127; }',
    "node -v",
    "npm -v",
    "rustc -V",
    // Windows 装的 node_modules 没有 Linux 原生绑定，构建前补上
    "CLI_VER=$(node -p \"require('./node_modules/@tauri-apps/cli/package.json').version\")",
    'if [ ! -d node_modules/@tauri-apps/cli-linux-x64-gnu ]; then',
    '  echo "# 安装 @tauri-apps/cli-linux-x64-gnu@$CLI_VER …"',
    '  npm install --no-save --no-fund --no-audit "@tauri-apps/cli-linux-x64-gnu@$CLI_VER"',
    "fi",
    // 优先 cargo-tauri；Linux 会自动合并 tauri.linux.conf.json，无需再传 --config
    'if command -v cargo-tauri >/dev/null 2>&1; then',
    '  echo "# 使用 cargo tauri build …"',
    "  npm run build",
    "  (cd src-tauri && cargo tauri build --bundles deb)",
    "else",
    '  echo "# 使用 npm run tauri:build:linux …"',
    "  npm run tauri:build:linux",
    "fi",
    "",
  ].join("\n");
  fs.writeFileSync(scriptWin, scriptBody, "utf8");

  const scriptWsl = toWslPath(scriptWin);
  return {
    name: "Linux (WSL)",
    // --cd 用 Windows 路径；脚本路径用 /mnt/...，整条用 argv，不经 cmd 解析
    argv: ["wsl.exe", "-d", WSL_DISTRO, "--cd", ROOT, "-e", "bash", scriptWsl],
    display: `wsl -d ${WSL_DISTRO} -- bash ${scriptWsl}`,
  };
}

async function startBuild(target, winVariantRaw) {
  if (busy()) {
    throw new Error("已有任务在进行中");
  }

  const platform = normalizeTarget(target);
  const winVariant =
    platform === "linux" ? "both" : normalizeWinVariant(winVariantRaw);
  let progress = 2;
  const winLabel =
    winVariant === "light"
      ? "Windows 轻量"
      : winVariant === "full"
        ? "Windows 完整"
        : "Windows 轻量+完整";
  const label =
    platform === "both"
      ? `${winLabel} + Linux`
      : platform === "linux"
        ? "Linux"
        : winLabel;

  broadcast("status", {
    running: true,
    kind: "build",
    target: platform,
    winVariant,
    progress,
    message: `开始打包（${label}）…`,
  });

  const steps = [];
  if (platform === "win" || platform === "both") {
    if (winVariant === "light" || winVariant === "both") {
      steps.push(winBuildStep("light"));
    }
    if (winVariant === "full" || winVariant === "both") {
      steps.push(winBuildStep("full"));
    }
  }
  if (platform === "linux" || platform === "both") {
    steps.push(linuxBuildStep());
  }

  const version = currentVersion();

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const base = Math.floor((i / steps.length) * 100);
    progress = Math.max(progress, base + 2);

    if (step.variant === "full") {
      try {
        const wv = ensureWebView2OfflineInstaller();
        broadcast("log", {
          text: `# WebView2 离线安装包就绪：${wv}\n`,
        });
      } catch (e) {
        broadcast("status", {
          running: false,
          kind: "build",
          target: platform,
          winVariant,
          progress,
          ok: false,
          message: String(e.message || e),
        });
        return;
      }
    }

    broadcast("log", {
      text: `\n$ ${step.display || step.command}\n# —— ${step.name} ——\n`,
    });
    broadcast("status", {
      running: true,
      kind: "build",
      target: platform,
      winVariant,
      progress,
      message: `正在打包 ${step.name}…`,
    });

    const result = await spawnLogged(step, { cwd: ROOT }, (line) => {
      progress = Math.max(
        progress,
        base + Math.floor(estimateProgress(line, 0) / steps.length),
      );
      broadcast("log", { text: `${line}\n` });
      broadcast("status", {
        running: true,
        kind: "build",
        target: platform,
        winVariant,
        progress,
        message: `[${step.name}] ${line.slice(0, 140)}`,
      });
    });

    if (result.code !== 0) {
      broadcast("status", {
        running: false,
        kind: "build",
        target: platform,
        winVariant,
        progress,
        ok: false,
        message: `${step.name} 打包失败（退出码 ${result.code}）`,
      });
      return;
    }

    if (step.variant === "light" || step.variant === "full") {
      try {
        const promoted = promoteWinArtifact(step.variant, version);
        broadcast("log", {
          text: `# 已生成 ${promoted.name}\n`,
        });
      } catch (e) {
        broadcast("status", {
          running: false,
          kind: "build",
          target: platform,
          winVariant,
          progress,
          ok: false,
          message: String(e.message || e),
        });
        return;
      }
    }
  }

  const artifacts = findArtifacts(version, platform);
  const installer =
    artifacts.find((a) => a.kind === "windows-nsis-light") ||
    artifacts.find((a) => a.kind === "windows-nsis-full") ||
    artifacts.find((a) => a.kind === "windows-nsis") ||
    artifacts[0] ||
    null;

  broadcast("status", {
    running: false,
    kind: "build",
    target: platform,
    winVariant,
    progress: 100,
    ok: true,
    message: `打包完成（${label}）`,
    installer: installer ? { name: installer.name, path: installer.path } : null,
    artifacts: artifacts.map((a) => ({
      kind: a.kind,
      name: a.name,
      path: a.path,
    })),
    disk: diskUsage(),
  });
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const htmlPath = path.join(__dirname, "index.html");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(fs.readFileSync(htmlPath));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/version") {
    const current = currentVersion();
    const remote = await fetchRemoteVersions();
    // Propose bumps from the newer of local / remote, so chips stay sensible.
    const bumpBase = pickNewerVersion(current, remote.preferred) || current;
    sendJson(res, 200, {
      current,
      files: readVersions(),
      propose: proposeNext(bumpBase),
      remote,
      building: busy(),
      disk: diskUsage(),
      targets: ["win", "linux", "both"],
      winVariants: ["light", "full", "both"],
      webview2Ready:
        fs.existsSync(FILES.webview2) &&
        fs.statSync(FILES.webview2).size >= WEBVIEW2_MIN_BYTES,
      wslDistro: WSL_DISTRO,
      nodeModulesPresent: fs.existsSync(NODE_MODULES),
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/build") {
    try {
      const body = await readBody(req);
      if (body.version) {
        writeVersions(String(body.version).trim());
      }
      const target = normalizeTarget(body.target || "both");
      const winVariant = normalizeWinVariant(body.winVariant || "both");
      void startBuild(target, winVariant);
      sendJson(res, 200, {
        ok: true,
        current: currentVersion(),
        target,
        winVariant,
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/clean") {
    try {
      startClean();
      sendJson(res, 200, { ok: true });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    });
    res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/open-folder") {
    try {
      const body = await readBody(req);
      let target;
      if (body.path) {
        target = path.dirname(String(body.path));
      } else if (body.kind === "linux") {
        target = path.join(ROOT, "src-tauri", "target", "release", "bundle");
      } else {
        target = path.join(ROOT, "src-tauri", "target", "release", "bundle", "nsis");
      }
      if (!fs.existsSync(target)) {
        target = path.join(ROOT, "src-tauri", "target", "release", "bundle");
      }
      if (process.platform === "win32") {
        spawn("explorer", [target], { detached: true, stdio: "ignore" }).unref();
      }
      sendJson(res, 200, { ok: true, path: target });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
    return;
  }

  sendJson(res, 404, { error: "not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${PORT}/`;
  console.log(`青枝打包工具已启动：${url}`);
  console.log(
    "功能：Windows 轻量/完整包、Linux 打包、清理构建缓存、版本号同步",
  );
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], {
      detached: true,
      stdio: "ignore",
    }).unref();
  }
});
