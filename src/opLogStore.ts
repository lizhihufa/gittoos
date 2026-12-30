/** Persisted ring buffer of app operation log entries (commit / push / …). */

export type OpLogEntry = {
  id: string;
  at: number;
  label: string;
  ok: boolean;
  detail?: string;
  repoPath?: string;
};

const STORAGE_KEY = "qingzhi.oplog.v1";
const MAX_ENTRIES = 300;

function loadRaw(): OpLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is OpLogEntry => {
        if (!item || typeof item !== "object") return false;
        const e = item as Record<string, unknown>;
        return (
          typeof e.id === "string" &&
          typeof e.at === "number" &&
          typeof e.label === "string" &&
          typeof e.ok === "boolean"
        );
      })
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

function saveRaw(entries: OpLogEntry[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    /* quota / private mode */
  }
}

let cache: OpLogEntry[] | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

export function getOpLog(): OpLogEntry[] {
  if (!cache) cache = loadRaw();
  return cache;
}

export function subscribeOpLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function appendOpLog(entry: {
  label: string;
  ok: boolean;
  detail?: string;
  repoPath?: string | null;
}): OpLogEntry {
  const next: OpLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(),
    label: entry.label.trim() || "操作",
    ok: entry.ok,
    detail: entry.detail?.trim() || undefined,
    repoPath: entry.repoPath?.trim() || undefined,
  };
  const list = [next, ...getOpLog()].slice(0, MAX_ENTRIES);
  cache = list;
  saveRaw(list);
  notify();
  return next;
}

export function clearOpLog() {
  cache = [];
  saveRaw([]);
  notify();
}

export function formatOpLogTime(at: number, locale = "zh-CN"): string {
  try {
    return new Date(at).toLocaleString(locale, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return new Date(at).toISOString();
  }
}
