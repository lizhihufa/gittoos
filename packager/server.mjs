import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { Worker } from "node:worker_threads";
import { authStatusPublic } from "./github-auth.mjs";
import { giteeAuthStatusPublic } from "./gitee-auth.mjs";
import {
  DEFAULT_OWNER,
  DEFAULT_REPO,
  normalizeTag,
  uploadReleaseAssets,
} from "./github-upload.mjs";
import { uploadGiteeReleaseAssets } from "./gitee-upload.mjs";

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

/** @type {string | null} */
let currentEmitJobId = null;
let jobSeq = 0;
/** @type {Map<string, any>} */
const jobsById = new Map();
/** @type {string[]} newest-first */
const jobOrder = [];
/** @type {string | null} */
let activeJobId = null;
let pumpActive = false;

const TARGET_DIR = path.join(ROOT, "src-tauri", "target");
const NSIS_DIR = path.join(TARGET_DIR, "release", "bundle", "nsis");
const DIST_DIR = path.join(ROOT, "dist");
const NODE_MODULES = path.join(ROOT, "node_modules");
const WEB_OUT_DIR = path.join(ROOT, "release", "web");
const DELTA_OUT_DIR = path.join(ROOT, "release", "delta");
const HISTORY_DIR = path.join(ROOT, "历史版本");
/** Authoring source for release notes / in-app 更新公告 (synced into public/ on build). */
const CHANGELOG_MD = path.join(ROOT, "更新公告.md");
const CHANGELOG_PUBLIC = path.join(ROOT, "public", "更新公告.md");

function readChangelogNotes() {
  try {
    if (!fs.existsSync(CHANGELOG_MD)) return "";
    return fs.readFileSync(CHANGELOG_MD, "utf8").trim();
  } catch {
    return "";
  }
}

/** Keep packaged frontend copy in sync with root 更新公告.md. */
function syncChangelogToPublic() {
  try {
    if (!fs.existsSync(CHANGELOG_MD)) return false;
    fs.mkdirSync(path.dirname(CHANGELOG_PUBLIC), { recursive: true });
    fs.copyFileSync(CHANGELOG_MD, CHANGELOG_PUBLIC);
    return true;
  } catch (e) {
    console.warn("[packager] sync 更新公告.md failed:", e.message || e);
    return false;
  }
}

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

/** Avoid blocking /api/version: target/ can have tens of thousands of files. */
let diskCache = { at: 0, value: null, scanning: false };
const DISK_TTL_MS = 30_000;

function emptyDiskPending() {
  return {
    target: 0,
    dist: 0,
    total: 0,
    targetLabel: "…",
    distLabel: "…",
    totalLabel: "计算中…",
    pending: true,
  };
}

function computeDiskUsageSync() {
  const target = dirSizeBytes(TARGET_DIR);
  const dist = dirSizeBytes(DIST_DIR);
  return {
    target,
    dist,
    total: target + dist,
    targetLabel: formatBytes(target),
    distLabel: formatBytes(dist),
    totalLabel: formatBytes(target + dist),
    pending: false,
  };
}

function scheduleDiskScan(force = false) {
  if (diskCache.scanning) return;
  if (
    !force &&
    diskCache.value &&
    Date.now() - diskCache.at < DISK_TTL_MS
  ) {
    return;
  }
  diskCache.scanning = true;
  // Walk target/ on a worker so /api/version is never blocked by ~20k files.
  const workerCode = `
    const fs = require("node:fs");
    const path = require("node:path");
    const { parentPort, workerData } = require("node:worker_threads");
    function dirSizeBytes(dir) {
      if (!fs.existsSync(dir)) return 0;
      let total = 0;
      const stack = [dir];
      while (stack.length) {
        const cur = stack.pop();
        let entries;
        try { entries = fs.readdirSync(cur, { withFileTypes: true }); }
        catch { continue; }
        for (const entry of entries) {
          const full = path.join(cur, entry.name);
          try {
            if (entry.isDirectory()) stack.push(full);
            else if (entry.isFile()) total += fs.statSync(full).size;
          } catch { /* ignore */ }
        }
      }
      return total;
    }
    function formatBytes(n) {
      if (n < 1024) return n + " B";
      if (n < 1024 ** 2) return (n / 1024).toFixed(1) + " KB";
      if (n < 1024 ** 3) return (n / 1024 ** 2).toFixed(1) + " MB";
      return (n / 1024 ** 3).toFixed(2) + " GB";
    }
    const target = dirSizeBytes(workerData.targetDir);
    const dist = dirSizeBytes(workerData.distDir);
    parentPort.postMessage({
      target, dist, total: target + dist,
      targetLabel: formatBytes(target),
      distLabel: formatBytes(dist),
      totalLabel: formatBytes(target + dist),
      pending: false,
    });
  `;
  try {
    const worker = new Worker(workerCode, {
      eval: true,
      workerData: { targetDir: TARGET_DIR, distDir: DIST_DIR },
    });
    const finish = (value) => {
      if (value) {
        diskCache = { at: Date.now(), value, scanning: false };
        broadcast("disk", value);
      } else {
        diskCache.scanning = false;
      }
    };
    worker.on("message", (value) => finish(value));
    worker.on("error", () => finish(null));
    worker.on("exit", (code) => {
      if (code !== 0 && diskCache.scanning) finish(null);
    });
  } catch {
    // Fallback: yield once then sync (still better than request-path scan).
    setImmediate(() => {
      try {
        const value = computeDiskUsageSync();
        diskCache = { at: Date.now(), value, scanning: false };
        broadcast("disk", value);
      } catch {
        diskCache.scanning = false;
      }
    });
  }
}

/** Fast path for HTTP: return cache / pending, scan in background. */
function diskUsage(opts = {}) {
  const force = opts.force === true;
  if (force) {
    scheduleDiskScan(true);
    return diskCache.value
      ? { ...diskCache.value, pending: false, stale: true }
      : emptyDiskPending();
  }
  if (diskCache.value && Date.now() - diskCache.at < DISK_TTL_MS) {
    return { ...diskCache.value, pending: false, cached: true };
  }
  scheduleDiskScan(false);
  return diskCache.value
    ? { ...diskCache.value, pending: false, stale: true }
    : emptyDiskPending();
}

/** Sync read after clean/build when we already paid the wait cost. */
function diskUsageSync() {
  const value = computeDiskUsageSync();
  diskCache = { at: Date.now(), value, scanning: false };
  return value;
}

let authCache = { at: 0, value: null, refreshing: false };
const AUTH_TTL_MS = 45_000;

function authPending() {
  return {
    ok: false,
    login: "",
    source: "",
    dataDir: "",
    message: "正在检测 GitHub 登录…",
    pending: true,
  };
}

function scheduleAuthRefresh(force = false) {
  if (authCache.refreshing) return;
  if (
    !force &&
    authCache.value &&
    !authCache.value.pending &&
    Date.now() - authCache.at < AUTH_TTL_MS
  ) {
    return;
  }
  authCache.refreshing = true;
  setImmediate(() => {
    try {
      authCache = {
        at: Date.now(),
        value: authStatusPublic(),
        refreshing: false,
      };
    } catch (e) {
      authCache = {
        at: Date.now(),
        value: {
          ok: false,
          login: "",
          source: "",
          dataDir: "",
          message: String(e.message || e),
        },
        refreshing: false,
      };
    }
  });
}

/** Never block HTTP on WinCred / git credential (can take seconds). */
function githubAuthCached(force = false) {
  if (
    !force &&
    authCache.value &&
    !authCache.value.pending &&
    Date.now() - authCache.at < AUTH_TTL_MS
  ) {
    return authCache.value;
  }
  scheduleAuthRefresh(force);
  return authCache.value || authPending();
}

function busy() {
  return Boolean(
    activeJobId ||
      [...jobsById.values()].some((j) => j.status === "queued" || j.status === "running"),
  );
}

function formatDurationMs(ms) {
  const n = Math.max(0, Math.round(Number(ms) || 0));
  if (n < 1000) return `${n} 毫秒`;
  const s = Math.floor(n / 1000);
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return r ? `${m} 分 ${r} 秒` : `${m} 分`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm ? `${h} 小时 ${rm} 分` : `${h} 小时`;
}

function jobDurationMs(job) {
  if (!job?.startedAt) return null;
  const end = job.finishedAt || Date.now();
  return Math.max(0, end - job.startedAt);
}

function publicJob(job) {
  if (!job) return null;
  const durationMs = job.finishedAt ? jobDurationMs(job) : null;
  return {
    id: job.id,
    type: job.type,
    title: job.title,
    status: job.status,
    progress: job.progress,
    message: job.message,
    createdAt: job.createdAt,
    startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    durationMs,
    durationLabel: durationMs != null ? formatDurationMs(durationMs) : null,
    ok: job.status === "done",
    artifacts: job.artifacts || null,
    installer: job.installer || null,
    releaseUrl: job.releaseUrl || null,
    logTail: (job.logs || []).slice(-60).join(""),
  };
}

function snapshotJobs() {
  return {
    jobs: jobOrder.map((id) => publicJob(jobsById.get(id))).filter(Boolean),
    activeJobId,
    busy: busy(),
  };
}

function broadcastJobs() {
  broadcast("jobs", snapshotJobs());
}

function appendJobLog(jobId, text) {
  const job = jobsById.get(jobId);
  if (!job) return;
  const line = text.endsWith("\n") ? text : `${text}\n`;
  job.logs.push(line);
  if (job.logs.length > 2500) job.logs.splice(0, job.logs.length - 2000);
}

function emitStatus(data) {
  const jobId = data.jobId || currentEmitJobId;
  if (jobId && jobsById.has(jobId)) {
    const job = jobsById.get(jobId);
    if (data.progress != null) job.progress = data.progress;
    if (data.message != null) job.message = data.message;
    if (data.artifacts) job.artifacts = data.artifacts;
    if (data.installer) job.installer = data.installer;
    if (data.releaseUrl) job.releaseUrl = data.releaseUrl;
    if (data.disk) job.disk = data.disk;
    if (data.running === false) {
      if (data.ok) {
        job.status = "done";
        job.progress = data.progress != null ? data.progress : 100;
      } else if (job.status === "running" || job.status === "queued") {
        job.status = "error";
      }
      job.finishedAt = Date.now();
      if (data.message) job.message = data.message;
    } else if (data.running === true && job.status === "queued") {
      job.status = "running";
    }
    broadcast("job", publicJob(job));
    broadcastJobs();
  }
  broadcast("status", { ...data, jobId: jobId || data.jobId || null });
}

function emitLog(text) {
  const line = text.endsWith("\n") ? text : `${text}\n`;
  if (currentEmitJobId) appendJobLog(currentEmitJobId, line);
  broadcast("log", { text: line, jobId: currentEmitJobId });
}

function enqueueJob({ type, title, payload }) {
  const id = `job-${++jobSeq}-${Date.now().toString(36)}`;
  const job = {
    id,
    type,
    title,
    payload: payload || {},
    status: "queued",
    progress: 0,
    message: "排队中…",
    createdAt: Date.now(),
    logs: [],
  };
  jobsById.set(id, job);
  jobOrder.unshift(id);
  while (jobOrder.length > 50) {
    const oldId = jobOrder[jobOrder.length - 1];
    const old = jobsById.get(oldId);
    if (old && (old.status === "done" || old.status === "error" || old.status === "cancelled")) {
      jobOrder.pop();
      jobsById.delete(oldId);
    } else {
      break;
    }
  }
  broadcastJobs();
  void pumpJobs();
  return publicJob(job);
}

function cancelQueuedJob(jobId) {
  const job = jobsById.get(jobId);
  if (!job) throw new Error("任务不存在");
  if (job.status !== "queued") throw new Error("只能取消排队中的任务");
  job.status = "cancelled";
  job.message = "已取消";
  job.finishedAt = Date.now();
  broadcast("job", publicJob(job));
  broadcastJobs();
  return publicJob(job);
}

async function pumpJobs() {
  if (pumpActive) return;
  pumpActive = true;
  try {
    for (;;) {
      const nextId = [...jobOrder]
        .reverse()
        .find((id) => jobsById.get(id)?.status === "queued");
      if (!nextId) break;
      const job = jobsById.get(nextId);
      activeJobId = nextId;
      currentEmitJobId = nextId;
      job.status = "running";
      job.startedAt = Date.now();
      job.progress = 1;
      job.message = "开始执行…";
      broadcast("job", publicJob(job));
      broadcastJobs();
      try {
        await executeJob(job);
        if (job.status === "running") {
          job.status = "done";
          job.progress = 100;
          job.finishedAt = Date.now();
          const dur = formatDurationMs(jobDurationMs(job));
          if (!job.message || job.message === "开始执行…") {
            job.message = `完成 · 用时 ${dur}`;
          } else if (!/用时/.test(job.message)) {
            job.message = `${job.message} · 用时 ${dur}`;
          }
        }
      } catch (e) {
        job.status = "error";
        job.finishedAt = Date.now();
        const dur = formatDurationMs(jobDurationMs(job));
        job.message = `${String(e.message || e)} · 用时 ${dur}`;
        emitLog(`# 失败：${job.message}\n`);
      }
      currentEmitJobId = null;
      activeJobId = null;
      broadcast("job", publicJob(job));
      broadcastJobs();
      emitStatus({
        jobId: job.id,
        kind: job.type,
        running: false,
        progress: job.progress,
        message: job.message,
        ok: job.status === "done",
        artifacts: job.artifacts || null,
        installer: job.installer || null,
        releaseUrl: job.releaseUrl || null,
        disk: job.disk || diskUsage(),
      });
    }
  } finally {
    pumpActive = false;
    currentEmitJobId = null;
    activeJobId = null;
  }
}

async function executeJob(job) {
  switch (job.type) {
    case "build":
      await startBuild(job.payload.target, job.payload.winVariant);
      break;
    case "clean":
      await startCleanAsync();
      break;
    case "pack-web":
    case "pack-delta":
      throw new Error("热更新 / 差分已停用，请打包安装包");
    case "upload":
      await startUploadRelease(job.payload);
      break;
    default:
      throw new Error(`未知任务类型：${job.type}`);
  }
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

async function fetchWithTimeout(url, ms = 5000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "qingzhi-packager",
      },
      signal: ac.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestReleaseVersion(url) {
  try {
    const res = await fetchWithTimeout(url, 5000);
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

const REMOTE_TTL_MS = 60_000;
/** @type {{ at: number, value: any } | null} */
let remoteCache = null;

async function fetchRemoteVersions() {
  const now = Date.now();
  if (remoteCache && now - remoteCache.at < REMOTE_TTL_MS) {
    return remoteCache.value;
  }
  const [github, gitee] = await Promise.all([
    fetchLatestReleaseVersion(
      `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`,
    ),
    fetchLatestReleaseVersion(
      `https://gitee.com/api/v5/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`,
    ),
  ]);
  const preferred = pickNewerVersion(github.version, gitee.version);
  const value = {
    owner: UPDATE_OWNER,
    repo: UPDATE_REPO,
    github,
    gitee,
    preferred,
  };
  remoteCache = { at: Date.now(), value };
  return value;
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
    `-setup-${variant}.exe`);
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

function startCleanAsync() {
  return new Promise((resolve) => {
    const before = diskUsage();
    emitStatus({
      running: true,
      kind: "clean",
      progress: 5,
      message: `正在清理构建缓存（当前 ${before.totalLabel}）…`,
    });
    emitLog(
      `$ cargo clean\n# 并删除 dist/\n# 清理前：target ${before.targetLabel} · dist ${before.distLabel}\n`,
    );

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
        emitLog(`${line}\n`);
        emitStatus({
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
      emitLog(`${err.message}\n`);
      emitStatus({
        running: false,
        kind: "clean",
        progress: 0,
        ok: false,
        message: `清理失败：${err.message}`,
        disk: diskUsage(),
      });
      resolve();
    });

    cleanProc.on("close", (code) => {
      cleanProc = null;
      emitStatus({
        running: true,
        kind: "clean",
        progress: 80,
        message: "正在删除前端 dist…",
      });

      try {
        if (fs.existsSync(DIST_DIR)) {
          fs.rmSync(DIST_DIR, { recursive: true, force: true });
          emitLog("已删除 dist/\n");
        } else {
          emitLog("dist/ 不存在，跳过\n");
        }
      } catch (e) {
        emitLog(`删除 dist 失败：${e.message}\n`);
      }

      const after = diskUsage();
      const freed = Math.max(0, before.total - after.total);
      if (code === 0) {
        emitLog(
          `# 清理完成：释放约 ${formatBytes(freed)}，当前 ${after.totalLabel}\n`,
        );
        emitStatus({
          running: false,
          kind: "clean",
          progress: 100,
          ok: true,
          message: `清理完成，约释放 ${formatBytes(freed)}（当前 ${after.totalLabel}）`,
          disk: after,
        });
      } else {
        emitStatus({
          running: false,
          kind: "clean",
          progress: after.total ? 60 : 100,
          ok: false,
          message: `cargo clean 退出码 ${code}（当前 ${after.totalLabel}）`,
          disk: after,
        });
      }
      resolve();
    });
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

  if (syncChangelogToPublic()) {
    emitLog("# 已同步根目录 更新公告.md → public/\n");
  }

  emitStatus( {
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
        emitLog(`# WebView2 离线安装包就绪：${wv}\n`);
      } catch (e) {
        emitStatus( {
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

    emitLog(`\n$ ${step.display || step.command}\n# —— ${step.name} ——\n`);
    emitStatus( {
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
      emitLog(`${line}\n`);
      emitStatus( {
        running: true,
        kind: "build",
        target: platform,
        winVariant,
        progress,
        message: `[${step.name}] ${line.slice(0, 140)}`,
      });
    });

    if (result.code !== 0) {
      emitStatus( {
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
        emitLog(`# 已生成 ${promoted.name}\n`);
      } catch (e) {
        emitStatus( {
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

  const job = currentEmitJobId ? jobsById.get(currentEmitJobId) : null;
  const dur =
    job?.startedAt != null
      ? formatDurationMs(Date.now() - job.startedAt)
      : "";

  emitStatus( {
    running: false,
    kind: "build",
    target: platform,
    winVariant,
    progress: 100,
    ok: true,
    message: dur
      ? `打包完成（${label}）· 用时 ${dur}`
      : `打包完成（${label}）`,
    installer: installer
      ? { name: installer.name, path: installer.path, kind: installer.kind }
      : null,
    artifacts: artifacts.map((a) => ({
      kind: a.kind,
      name: a.name,
      path: a.path,
      label: packageLabel(a.kind),
    })),
    disk: diskUsage(),
  });
}

function listSetupCandidates() {
  /** @type {{ name: string, path: string, mtime: number, size: number, sizeLabel: string }[]} */
  const items = [];
  const dirs = [NSIS_DIR, WEB_OUT_DIR, DELTA_OUT_DIR, HISTORY_DIR];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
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
        if (entry.isDirectory()) {
          stack.push(full);
          continue;
        }
        if (
          entry.isFile() &&
          /-setup(?:-(?:light|full))?\.exe$/i.test(entry.name)
        ) {
          try {
            const st = fs.statSync(full);
            items.push({
              name: entry.name,
              path: full,
              mtime: st.mtimeMs,
              size: st.size,
              sizeLabel: formatBytes(st.size),
            });
          } catch {
            /* ignore */
          }
        }
      }
    }
  }
  items.sort((a, b) => b.mtime - a.mtime);
  // Dedupe by path
  const seen = new Set();
  return items.filter((it) => {
    const key = path.resolve(it.path).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function listDirArtifacts(dir, pred) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(pred)
    .map((name) => {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      return {
        name,
        path: full,
        mtime: st.mtimeMs,
        size: st.size,
        sizeLabel: formatBytes(st.size),
      };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

function packageLabel(kind) {
  if (kind === "windows-nsis-light") return "青枝便携版";
  if (kind === "windows-nsis-full") return "青枝完整版";
  if (kind === "linux-deb") return "青枝 Linux 版";
  if (kind === "windows-nsis") return "青枝 Windows 安装包";
  return "安装包";
}

function guessKindFromName(name) {
  const n = String(name || "").toLowerCase();
  if (n.endsWith(".deb")) return "linux-deb";
  if (/-setup-light\.exe$/i.test(n)) return "windows-nsis-light";
  if (/-setup-full\.exe$/i.test(n)) return "windows-nsis-full";
  if (/-setup\.exe$/i.test(n)) return "windows-nsis";
  return "installer";
}

/** Collect installer artifacts ready to publish for a version. */
function collectPublishables(versionRaw) {
  const version = normalizeVersionTag(versionRaw || currentVersion());
  /** @type {{ label: string, kind: string, name: string, path: string, sizeLabel: string, version: string }[]} */
  const items = [];

  if (fs.existsSync(NSIS_DIR)) {
    for (const f of listBundleFiles(NSIS_DIR, (n) =>
      /-setup(?:-(?:light|full))?\.exe$/i.test(n),
    )) {
      const kind = guessKindFromName(f.name);
      const prefer =
        !version ||
        f.name.includes(version) ||
        /青枝|qingzhi/i.test(f.name);
      if (!prefer && version) continue;
      items.push({
        label: packageLabel(kind),
        kind,
        name: f.name,
        path: f.path,
        sizeLabel: formatBytes(fs.statSync(f.path).size),
        version,
      });
    }
  }

  const debDir = path.join(ROOT, "src-tauri", "target", "release", "bundle", "deb");
  if (fs.existsSync(debDir)) {
    for (const f of listBundleFiles(debDir, (n) => n.toLowerCase().endsWith(".deb"))) {
      const prefer =
        !version ||
        f.name.includes(version) ||
        /qingzhi|青枝/i.test(f.name);
      if (!prefer && version) continue;
      items.push({
        label: packageLabel("linux-deb"),
        kind: "linux-deb",
        name: f.name,
        path: f.path,
        sizeLabel: formatBytes(fs.statSync(f.path).size),
        version,
      });
    }
  }

  let picked = items;
  if (version) {
    const matched = items.filter((i) => i.name.includes(version));
    if (matched.length) picked = matched;
  }
  const seen = new Set();
  const out = [];
  for (const it of picked) {
    if (seen.has(it.name)) continue;
    seen.add(it.name);
    out.push(it);
  }
  // Prefer light / full / linux order
  const order = {
    "windows-nsis-light": 0,
    "windows-nsis-full": 1,
    "windows-nsis": 2,
    "linux-deb": 3,
  };
  out.sort(
    (a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.name.localeCompare(b.name),
  );
  return { version, owner: DEFAULT_OWNER, repo: DEFAULT_REPO, items: out };
}

async function startUploadRelease(body) {
  const version = normalizeVersionTag(body.version || currentVersion());
  const tag = normalizeTag(body.tag || `v${version}`);
  const files = Array.isArray(body.files)
    ? body.files.map((f) => String(f))
    : [];
  if (!files.length) throw new Error("请至少选择一个要上传的文件");

  const platformsRaw = String(body.platforms || body.platform || "gitee")
    .toLowerCase()
    .split(/[,+\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const platforms = [...new Set(platformsRaw)].filter((plat) =>
    ["gitee", "github", "both"].includes(plat),
  );
  /** @type {string[]} */
  let targets = [];
  if (
    platforms.includes("both") ||
    (platforms.includes("gitee") && platforms.includes("github"))
  ) {
    targets = ["gitee", "github"];
  } else if (platforms.includes("github")) {
    targets = ["github"];
  } else {
    targets = ["gitee"];
  }

  const title = String(body.title || "").trim() || tag;
  const notes = String(body.notes || "").trim() || readChangelogNotes();
  if (String(body.notes || "").trim()) {
    try {
      fs.writeFileSync(CHANGELOG_MD, `${String(body.notes).trim()}\n`, "utf8");
      syncChangelogToPublic();
      emitLog("# 已写回根目录 更新公告.md\n");
    } catch (e) {
      emitLog(`# 写回 更新公告.md 失败：${e.message || e}\n`);
    }
  }

  let progress = 2;
  const urls = [];
  const uploadedAll = [];

  emitStatus({
    running: true,
    kind: "upload",
    progress,
    message: `正在上传 ${tag} → ${targets.join(" + ")}…`,
  });
  emitLog(
    `\n# —— 上传 Release ${tag}（${title}）→ ${targets.join(" + ")} ——\n`,
  );

  try {
    for (let ti = 0; ti < targets.length; ti++) {
      const platform = targets[ti];
      const base = Math.round((ti / targets.length) * 90);
      const span = Math.round(90 / targets.length);
      const onProgress = (pct, message) => {
        progress = Math.max(progress, base + Math.floor((pct / 100) * span));
        emitStatus({
          running: true,
          kind: "upload",
          progress,
          message: `[${platform}] ${message}`,
        });
      };
      const onLog = (line) => emitLog(`[${platform}] ${line}\n`);

      const result =
        platform === "gitee"
          ? await uploadGiteeReleaseAssets({
              tag,
              title,
              notes,
              files,
              owner: body.owner || DEFAULT_OWNER,
              repo: body.repo || DEFAULT_REPO,
              onLog,
              onProgress,
            })
          : await uploadReleaseAssets({
              tag,
              title,
              notes,
              files,
              owner: body.owner || DEFAULT_OWNER,
              repo: body.repo || DEFAULT_REPO,
              onLog,
              onProgress,
            });

      urls.push(result.htmlUrl);
      uploadedAll.push(...result.uploaded.map((n) => `${platform}:${n}`));
      emitLog(`# ${platform} 完成：${result.htmlUrl}\n`);
    }

    const job = currentEmitJobId ? jobsById.get(currentEmitJobId) : null;
    const dur =
      job?.startedAt != null
        ? formatDurationMs(Date.now() - job.startedAt)
        : "";
    const msg = dur
      ? `已上传到 ${urls.join(" · ")} · 用时 ${dur}`
      : `已上传到 ${urls.join(" · ")}`;
    emitStatus({
      running: false,
      kind: "upload",
      progress: 100,
      ok: true,
      message: msg,
      releaseUrl: urls[0] || null,
      artifacts: uploadedAll.map((name) => ({
        kind: "release-asset",
        name,
        path: urls[0] || "",
      })),
    });
  } catch (e) {
    emitLog(`# 上传失败：${e.message || e}\n`);
    emitStatus({
      running: false,
      kind: "upload",
      progress,
      ok: false,
      message: String(e.message || e),
    });
  }
}

async function startPackWeb(versionRaw, minNativeRaw) {
  const version = normalizeVersionTag(versionRaw || currentVersion());
  if (!version) throw new Error("版本号无效");
  const minNative = normalizeVersionTag(minNativeRaw || version) || version;

  if (version !== currentVersion()) {
    writeVersions(version);
  }

  let progress = 2;
  emitStatus( {
    running: true,
    kind: "pack-web",
    progress,
    message: `开始打包前端热更新 C（v${version}）…`,
  });
  emitLog(`\n# —— 通道 C：前端热更新 ——\n# version=${version} minNative=${minNative}\n`);

  const steps = [
    {
      name: "前端构建",
      command: "npm run build",
      display: "npm run build",
    },
    {
      name: "打包热更资源",
      argv: [
        process.execPath,
        path.join(ROOT, "scripts", "pack-web-update.mjs"),
        "--version",
        version,
        "--min-native",
        minNative,
      ],
      display: `node scripts/pack-web-update.mjs --version ${version} --min-native ${minNative}`,
    },
  ];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const base = Math.floor((i / steps.length) * 90);
    progress = Math.max(progress, base + 2);
    emitLog(`\n$ ${step.display || step.command}\n# —— ${step.name} ——\n`);
    emitStatus( {
      running: true,
      kind: "pack-web",
      progress,
      message: `正在 ${step.name}…`,
    });

    const result = await spawnLogged(step, { cwd: ROOT }, (line) => {
      progress = Math.min(95, Math.max(progress, base + 10));
      emitLog(`${line}\n`);
      emitStatus( {
        running: true,
        kind: "pack-web",
        progress,
        message: `[${step.name}] ${line.slice(0, 140)}`,
      });
    });

    if (result.code !== 0) {
      emitStatus( {
        running: false,
        kind: "pack-web",
        progress,
        ok: false,
        message: `${step.name} 失败（退出码 ${result.code}）`,
      });
      return;
    }
  }

  const artifacts = listDirArtifacts(
    WEB_OUT_DIR,
    (f) =>
      f.toLowerCase() === "qingzhi-web.json" ||
      (f.toLowerCase().startsWith("qingzhi-web") && f.toLowerCase().endsWith(".zip")),
  ).map((a) => ({
    kind: a.name.toLowerCase().endsWith(".json")
      ? "web-manifest"
      : "web-zip",
    name: a.name,
    path: a.path,
  }));

  emitStatus( {
    running: false,
    kind: "pack-web",
    progress: 100,
    ok: true,
    message: `前端热更新 C 完成 → release/web/（上传 zip + json 到 Release）`,
    installer: artifacts[0]
      ? { name: artifacts[0].name, path: artifacts[0].path }
      : null,
    artifacts,
    disk: diskUsage(),
  });
}

async function startPackDelta(body) {
  const fromPath = path.resolve(String(body.fromPath || ""));
  const toPath = path.resolve(String(body.toPath || ""));
  const fromVersion = normalizeVersionTag(body.fromVersion);
  const toVersion = normalizeVersionTag(body.toVersion || currentVersion());
  if (!fromVersion || !toVersion) {
    throw new Error("请填写有效的 from/to 版本号");
  }
  if (!fs.existsSync(fromPath)) {
    throw new Error(`找不到旧安装包：${fromPath}`);
  }
  if (!fs.existsSync(toPath)) {
    throw new Error(`找不到新安装包：${toPath}`);
  }

  const fullAssetName =
    String(body.fullAssetName || "").trim() || path.basename(toPath);
  fs.mkdirSync(DELTA_OUT_DIR, { recursive: true });

  let progress = 2;
  emitStatus( {
    running: true,
    kind: "pack-delta",
    progress,
    message: `开始打包差分 B（${fromVersion} → ${toVersion}）…`,
  });
  emitLog(`\n# —— 通道 B：差分安装包 ——\n# from=${fromPath}\n# to=${toPath}\n`);

  const step = {
    name: "生成差分",
    argv: [
      "cargo",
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
      DELTA_OUT_DIR,
    ],
    display: `cargo run --bin qingzhi-delta -- ${fromVersion} → ${toVersion}`,
  };

  emitLog(`\n$ ${step.display}\n`);
  emitStatus( {
    running: true,
    kind: "pack-delta",
    progress: 10,
    message: "正在生成 qbsdiff 差分（大安装包会较慢、占内存）…",
  });

  const result = await spawnLogged(
    step,
    { cwd: path.join(ROOT, "src-tauri") },
    (line) => {
      progress = Math.min(95, Math.max(progress + 1, 15));
      emitLog(`${line}\n`);
      emitStatus( {
        running: true,
        kind: "pack-delta",
        progress,
        message: line.slice(0, 160),
      });
    },
  );

  if (result.code !== 0) {
    emitStatus( {
      running: false,
      kind: "pack-delta",
      progress,
      ok: false,
      message: `差分打包失败（退出码 ${result.code}）`,
    });
    return;
  }

  const artifacts = listDirArtifacts(
    DELTA_OUT_DIR,
    (f) =>
      f.toLowerCase() === "qingzhi-delta.json" ||
      f.toLowerCase().endsWith(".qbsdiff"),
  ).map((a) => ({
    kind: a.name.toLowerCase().endsWith(".json")
      ? "delta-manifest"
      : "delta-patch",
    name: a.name,
    path: a.path,
  }));

  emitStatus( {
    running: false,
    kind: "pack-delta",
    progress: 100,
    ok: true,
    message: `差分 B 完成 → release/delta/（与全量 setup 一并上传 Release；失败时应用会回退 A）`,
    installer: artifacts[0]
      ? { name: artifacts[0].name, path: artifacts[0].path }
      : null,
    artifacts,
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
    try {
      const current = currentVersion();
      // Disk walk of src-tauri/target can take tens of seconds — never await it here.
      const disk = diskUsage();
      // Don't stall version UI on slow GitHub/Gitee; fill remote in ≤1.2s or use cache/empty.
      let remote =
        remoteCache && Date.now() - remoteCache.at < REMOTE_TTL_MS
          ? remoteCache.value
          : null;
      if (!remote) {
        const emptyRemote = {
          owner: UPDATE_OWNER,
          repo: UPDATE_REPO,
          github: { version: "" },
          gitee: { version: "" },
          preferred: "",
        };
        const pendingRemote = fetchRemoteVersions();
        remote = await Promise.race([
          pendingRemote,
          new Promise((resolve) => setTimeout(() => resolve(emptyRemote), 1200)),
        ]);
        void pendingRemote;
      }
      // Propose bumps from the newer of local / remote, so chips stay sensible.
      const bumpBase = pickNewerVersion(current, remote.preferred) || current;
      sendJson(res, 200, {
        current,
        files: readVersions(),
        propose: proposeNext(bumpBase),
        remote,
        building: busy(),
        disk,
        targets: ["win", "linux", "both"],
        winVariants: ["light", "full", "both"],
        webview2Ready:
          fs.existsSync(FILES.webview2) &&
          fs.statSync(FILES.webview2).size >= WEBVIEW2_MIN_BYTES,
        wslDistro: WSL_DISTRO,
        nodeModulesPresent: fs.existsSync(NODE_MODULES),
        setupCandidates: listSetupCandidates().slice(0, 40),
        webOutDir: WEB_OUT_DIR,
        deltaOutDir: DELTA_OUT_DIR,
        github: githubAuthCached(),
        gitee: (() => {
          try {
            return giteeAuthStatusPublic();
          } catch (e) {
            return {
              ok: false,
              login: "",
              source: "",
              dataDir: "",
              message: String(e.message || e),
            };
          }
        })(),
        updateRepo: { owner: DEFAULT_OWNER, repo: DEFAULT_REPO },
        publishables: collectPublishables(current),
        changelogNotes: readChangelogNotes(),
        changelogPath: "更新公告.md",
        jobs: snapshotJobs(),
      });
    } catch (e) {
      sendJson(res, 500, {
        ok: false,
        error: String(e.message || e),
        current: "",
        files: {},
        disk: emptyDiskPending(),
        jobs: snapshotJobs(),
      });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/github-auth") {
    sendJson(res, 200, githubAuthCached(true));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/gitee-auth") {
    try {
      sendJson(res, 200, giteeAuthStatusPublic());
    } catch (e) {
      sendJson(res, 200, {
        ok: false,
        login: "",
        source: "",
        dataDir: "",
        message: String(e.message || e),
      });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/upload-auth") {
    let gitee;
    try {
      gitee = giteeAuthStatusPublic();
    } catch (e) {
      gitee = {
        ok: false,
        login: "",
        source: "",
        dataDir: "",
        message: String(e.message || e),
      };
    }
    sendJson(res, 200, {
      github: githubAuthCached(true),
      gitee,
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/publishables") {
    const version = url.searchParams.get("version") || currentVersion();
    sendJson(res, 200, collectPublishables(version));
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/upload-release") {
    try {
      const body = await readBody(req);
      const plat = String(body.platforms || body.platform || "gitee");
      const tag = body.tag || body.version || "";
      const job = enqueueJob({
        type: "upload",
        title: `上传安装包 ${tag} → ${plat}`.trim(),
        payload: body,
      });
      sendJson(res, 200, { ok: true, job });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/setup-candidates") {
    sendJson(res, 200, { items: listSetupCandidates().slice(0, 40) });
    return;
  }

    if (req.method === "POST" && url.pathname === "/api/pack-web") {
    try {
      const body = await readBody(req);
      const ver = String(body.version || currentVersion()).trim();
      const job = enqueueJob({
        type: "pack-web",
        title: `C 前端热更新 v${ver}`,
        payload: {
          version: body.version,
          minNativeVersion: body.minNativeVersion,
        },
      });
      sendJson(res, 200, { ok: true, job });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
    return;
  }

    if (req.method === "POST" && url.pathname === "/api/pack-delta") {
    try {
      const body = await readBody(req);
      const job = enqueueJob({
        type: "pack-delta",
        title: `B 差分 ${body.fromVersion || "?"} → ${body.toVersion || "?"}`,
        payload: body,
      });
      sendJson(res, 200, { ok: true, job });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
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
      const job = enqueueJob({
        type: "build",
        title: `打包安装包 (${target}/${winVariant})`,
        payload: { target, winVariant },
      });
      sendJson(res, 200, {
        ok: true,
        current: currentVersion(),
        target,
        winVariant,
        job,
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
    return;
  }

    if (req.method === "POST" && url.pathname === "/api/clean") {
    try {
      const job = enqueueJob({
        type: "clean",
        title: "清理构建缓存",
        payload: {},
      });
      sendJson(res, 200, { ok: true, job });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: String(e.message || e) });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/jobs") {
    sendJson(res, 200, snapshotJobs());
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/jobs/cancel") {
    try {
      const body = await readBody(req);
      const job = cancelQueuedJob(String(body.id || ""));
      sendJson(res, 200, { ok: true, job });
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
        const p = String(body.path);
        target = fs.existsSync(p) && fs.statSync(p).isDirectory()
          ? p
          : path.dirname(p);
      } else if (body.kind === "linux") {
        target = path.join(ROOT, "src-tauri", "target", "release", "bundle");
      } else if (body.kind === "web") {
        target = WEB_OUT_DIR;
      } else if (body.kind === "delta") {
        target = DELTA_OUT_DIR;
      } else {
        target = path.join(ROOT, "src-tauri", "target", "release", "bundle", "nsis");
      }
      if (!fs.existsSync(target)) {
        fs.mkdirSync(target, { recursive: true });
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
    "功能：A/B/C 打包 · 上传 GitHub Release（lizhihufa/gittoos）· Linux · 清理缓存",
  );
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], {
      detached: true,
      stdio: "ignore",
    }).unref();
  }
});
