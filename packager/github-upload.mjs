/**
 * Create/update a GitHub Release on lizhihufa/gittoos and upload assets.
 */
import fs from "node:fs";
import path from "node:path";
import { resolveGithubAuth } from "./github-auth.mjs";

const DEFAULT_OWNER = "lizhihufa";
const DEFAULT_REPO = "gittoos";
const API = "https://api.github.com";
const UPLOADS = "https://uploads.github.com";

function normalizeTag(tag) {
  const t = String(tag || "").trim();
  if (!t) return "";
  return t.startsWith("v") || t.startsWith("V") ? t : `v${t}`;
}

async function ghJson(url, token, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "qingzhi-packager",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* ignore */
  }
  return { res, text, json };
}

async function ensureRelease(owner, repo, token, tag, name, body) {
  const getUrl = `${API}/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`;
  const existing = await ghJson(getUrl, token);
  if (existing.res.ok && existing.json?.id) {
    return existing.json;
  }
  if (existing.res.status !== 404) {
    throw new Error(
      `查询 Release 失败 HTTP ${existing.res.status}：${existing.text.slice(0, 200)}`,
    );
  }
  const created = await ghJson(`${API}/repos/${owner}/${repo}/releases`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      name: name || tag,
      body: body || "",
      draft: false,
      prerelease: false,
    }),
  });
  if (!created.res.ok) {
    throw new Error(
      `创建 Release 失败 HTTP ${created.res.status}：${created.text.slice(0, 240)}`,
    );
  }
  return created.json;
}

async function deleteAssetIfExists(owner, repo, token, releaseId, fileName) {
  const list = await ghJson(
    `${API}/repos/${owner}/${repo}/releases/${releaseId}/assets?per_page=100`,
    token,
  );
  if (!list.res.ok) return;
  const assets = Array.isArray(list.json) ? list.json : [];
  for (const a of assets) {
    if (a.name === fileName) {
      await ghJson(
        `${API}/repos/${owner}/${repo}/releases/assets/${a.id}`,
        token,
        { method: "DELETE" },
      );
    }
  }
}

async function uploadAsset(owner, repo, token, releaseId, filePath, onProgress) {
  const name = path.basename(filePath);
  const size = fs.statSync(filePath).size;
  await deleteAssetIfExists(owner, repo, token, releaseId, name);
  const encoded = encodeURIComponent(name);
  const url = `${UPLOADS}/repos/${owner}/${repo}/releases/${releaseId}/assets?name=${encoded}`;
  const buf = fs.readFileSync(filePath);
  if (onProgress) onProgress(0, name, size);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "qingzhi-packager",
      "Content-Type": "application/octet-stream",
      "Content-Length": String(size),
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: buf,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`上传 ${name} 失败 HTTP ${res.status}：${text.slice(0, 240)}`);
  }
  if (onProgress) onProgress(100, name, size);
  return name;
}

/**
 * @param {{
 *   tag: string,
 *   title?: string,
 *   notes?: string,
 *   files: string[],
 *   owner?: string,
 *   repo?: string,
 *   onLog?: (line: string) => void,
 *   onProgress?: (pct: number, message: string) => void,
 * }} opts
 */
export async function uploadReleaseAssets(opts) {
  const auth = resolveGithubAuth();
  if (!auth.ok) {
    throw new Error(auth.message);
  }
  const owner = (opts.owner || DEFAULT_OWNER).trim();
  const repo = (opts.repo || DEFAULT_REPO).trim();
  const tag = normalizeTag(opts.tag);
  if (!tag) throw new Error("请填写版本 Tag（例如 v1.6.9）");

  const files = [...new Set((opts.files || []).map((f) => path.resolve(f)))];
  if (!files.length) throw new Error("没有要上传的文件");
  for (const f of files) {
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) {
      throw new Error(`文件不存在：${f}`);
    }
  }

  const log = opts.onLog || (() => {});
  const progress = opts.onProgress || (() => {});

  log(`使用账号 ${auth.login}（${auth.source}）上传到 ${owner}/${repo}`);
  progress(5, "检查 / 创建 Release…");
  const release = await ensureRelease(
    owner,
    repo,
    auth.token,
    tag,
    opts.title || tag,
    opts.notes || "",
  );
  const releaseId = release.id;
  const htmlUrl = release.html_url || `https://github.com/${owner}/${repo}/releases/tag/${tag}`;
  log(`Release：${htmlUrl}`);

  const uploaded = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const name = path.basename(file);
    const base = 10 + Math.floor((i / files.length) * 85);
    progress(base, `上传 ${name}…`);
    log(`上传 ${name}（${fs.statSync(file).size} bytes）…`);
    await uploadAsset(owner, repo, auth.token, releaseId, file, () => {});
    uploaded.push(name);
    log(`✓ ${name}`);
  }

  progress(100, "上传完成");
  return {
    tag,
    htmlUrl,
    uploaded,
    login: auth.login,
    owner,
    repo,
  };
}

export { DEFAULT_OWNER, DEFAULT_REPO, normalizeTag };
