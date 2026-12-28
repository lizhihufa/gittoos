/**
 * Create/update a Gitee Release and upload attach_files.
 */
import fs from "node:fs";
import path from "node:path";
import { Blob } from "node:buffer";
import { resolveGiteeAuth } from "./gitee-auth.mjs";

const DEFAULT_OWNER = "lizhihufa";
const DEFAULT_REPO = "gittoos";
const API = "https://gitee.com/api/v5";

function normalizeTag(tag) {
  const t = String(tag || "").trim();
  if (!t) return "";
  return t.startsWith("v") || t.startsWith("V") ? t : `v${t}`;
}

function withToken(url, token) {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}access_token=${encodeURIComponent(token)}`;
}

async function giteeJson(url, token, opts = {}) {
  const full = withToken(url, token);
  const res = await fetch(full, {
    ...opts,
    headers: {
      Accept: "application/json",
      "User-Agent": "qingzhi-packager",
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

async function getReleaseByTag(owner, repo, token, tag) {
  const url = `${API}/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`;
  const got = await giteeJson(url, token);
  if (got.res.ok && got.json?.id) return got.json;
  if (got.text.trim() === "null") return null;
  if (got.res.status === 404) return null;
  if (!got.res.ok) {
    throw new Error(
      `查询 Gitee Release 失败 HTTP ${got.res.status}：${got.text.slice(0, 200)}`,
    );
  }
  return null;
}

async function ensureRelease(owner, repo, token, tag, name, body) {
  const existing = await getReleaseByTag(owner, repo, token, tag);
  if (existing?.id) return existing;

  const notes = String(body || "").trim() || "-";
  const title = String(name || tag).trim() || tag;
  const targets = ["master", "main"];
  let lastErr = "";
  for (const target of targets) {
    const created = await giteeJson(
      `${API}/repos/${owner}/${repo}/releases`,
      token,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          access_token: token,
          tag_name: tag,
          name: title,
          body: notes,
          target_commitish: target,
        }),
      },
    );
    if (created.res.ok && created.json?.id) return created.json;
    lastErr = `HTTP ${created.res.status}：${created.text.slice(0, 240)}`;
    if (
      lastErr.includes("已存在") ||
      lastErr.toLowerCase().includes("already") ||
      created.res.status === 422
    ) {
      const again = await getReleaseByTag(owner, repo, token, tag);
      if (again?.id) return again;
    }
  }
  throw new Error(`创建 Gitee Release 失败：${lastErr}`);
}

async function listAttachFiles(owner, repo, token, releaseId) {
  const url = `${API}/repos/${owner}/${repo}/releases/${releaseId}/attach_files`;
  const got = await giteeJson(url, token);
  if (!got.res.ok) return [];
  return Array.isArray(got.json) ? got.json : [];
}

async function deleteAttachIfExists(owner, repo, token, releaseId, fileName) {
  const assets = await listAttachFiles(owner, repo, token, releaseId);
  for (const a of assets) {
    if (a?.name === fileName && a.id) {
      await giteeJson(
        `${API}/repos/${owner}/${repo}/releases/${releaseId}/attach_files/${a.id}`,
        token,
        { method: "DELETE" },
      );
    }
  }
}

async function uploadAttach(owner, repo, token, releaseId, filePath) {
  const name = path.basename(filePath);
  await deleteAttachIfExists(owner, repo, token, releaseId, name);
  const buf = fs.readFileSync(filePath);
  const form = new FormData();
  form.append("access_token", token);
  form.append("file", new Blob([buf]), name);
  const url = `${API}/repos/${owner}/${repo}/releases/${releaseId}/attach_files`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "User-Agent": "qingzhi-packager" },
    body: form,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`上传 ${name} 到 Gitee 失败 HTTP ${res.status}：${text.slice(0, 240)}`);
  }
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
export async function uploadGiteeReleaseAssets(opts) {
  const auth = resolveGiteeAuth();
  if (!auth.ok) throw new Error(auth.message);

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

  log(`使用账号 ${auth.login}（${auth.source}）上传到 Gitee ${owner}/${repo}`);
  progress(5, "检查 / 创建 Gitee Release…");
  const release = await ensureRelease(
    owner,
    repo,
    auth.token,
    tag,
    opts.title || tag,
    opts.notes || "",
  );
  const releaseId = release.id;
  const htmlUrl =
    release.html_url ||
    `https://gitee.com/${owner}/${repo}/releases/${releaseId}`;
  log(`Release：${htmlUrl}`);

  const uploaded = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const name = path.basename(file);
    const base = 10 + Math.floor((i / files.length) * 85);
    progress(base, `上传到 Gitee：${name}…`);
    log(`上传 ${name}（${fs.statSync(file).size} bytes）…`);
    await uploadAttach(owner, repo, auth.token, releaseId, file);
    uploaded.push(name);
    log(`✓ ${name}`);
  }

  progress(100, "Gitee 上传完成");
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
