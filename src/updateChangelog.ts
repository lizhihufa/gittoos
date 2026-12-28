import type { UpdateInfo } from "./types";

const NOTES_KEY = "qingzhi.releaseNotes";
const PENDING_KEY = "qingzhi.pendingChangelog";

export type ReleaseNotes = {
  version: string;
  tagName: string;
  name: string;
  body: string;
  htmlUrl: string;
};

export function normalizeVer(v: string): string {
  return v.trim().replace(/^v/i, "");
}

/** Packaged copy of root 更新公告.md (synced at build / vite start). */
export async function loadBundledChangelog(): Promise<string> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}更新公告.md`, {
      cache: "no-cache",
    });
    if (!res.ok) return "";
    return (await res.text()).trim();
  } catch {
    return "";
  }
}

export function notesFromUpdateInfo(info: UpdateInfo | null | undefined): ReleaseNotes | null {
  if (!info) return null;
  const body = (info.body || "").trim();
  const name = (info.name || "").trim();
  if (!body && !name) return null;
  return {
    version: normalizeVer(info.latestVersion || info.tagName || ""),
    tagName: info.tagName || "",
    name,
    body: info.body || "",
    htmlUrl: info.htmlUrl || "",
  };
}

export function saveReleaseNotes(info: UpdateInfo | null | undefined): void {
  const notes = notesFromUpdateInfo(info);
  if (!notes) return;
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    /* ignore quota */
  }
}

export function loadReleaseNotes(): ReleaseNotes | null {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReleaseNotes;
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.body?.trim() && !parsed.name?.trim()) return null;
    return {
      version: normalizeVer(String(parsed.version || "")),
      tagName: String(parsed.tagName || ""),
      name: String(parsed.name || ""),
      body: String(parsed.body || ""),
      htmlUrl: String(parsed.htmlUrl || ""),
    };
  } catch {
    return null;
  }
}

/**
 * Prefer packaged 更新公告.md, then Gitee/Release body, then last saved notes.
 */
export async function resolveChangelogNotes(opts?: {
  version?: string;
  updateInfo?: UpdateInfo | null;
}): Promise<ReleaseNotes | null> {
  const version = normalizeVer(
    opts?.version ||
      opts?.updateInfo?.currentVersion ||
      opts?.updateInfo?.latestVersion ||
      "",
  );
  const fromInfo = notesFromUpdateInfo(opts?.updateInfo);
  const saved = loadReleaseNotes();
  const bundled = await loadBundledChangelog();

  const body =
    bundled ||
    (fromInfo?.body || "").trim() ||
    (saved?.body || "").trim();
  if (!body) return null;

  return {
    version: version || fromInfo?.version || saved?.version || "",
    tagName: fromInfo?.tagName || saved?.tagName || "",
    name:
      fromInfo?.name ||
      saved?.name ||
      (version ? `v${version}` : ""),
    body,
    htmlUrl: fromInfo?.htmlUrl || saved?.htmlUrl || "",
  };
}

/** Call right before launching the silent installer so the next launch can show notes. */
export function markPendingChangelog(): void {
  try {
    localStorage.setItem(PENDING_KEY, "1");
  } catch {
    /* ignore */
  }
}

/** Returns true once after a silent update relaunch; clears the flag. */
export function consumePendingChangelog(): boolean {
  try {
    if (localStorage.getItem(PENDING_KEY) !== "1") return false;
    localStorage.removeItem(PENDING_KEY);
    return true;
  } catch {
    return false;
  }
}
