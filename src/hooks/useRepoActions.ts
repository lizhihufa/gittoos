import {
  startTransition,
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { api } from "../api";
import { appendOpLog, type OpLogRetry } from "../opLogStore";
import { saveRepoCache } from "../repoCache";
import {
  failureLine,
  isAuthFailure,
  successLine,
  syncConflictKind,
  type SyncConflictKind,
} from "../statusMessage";
import type { CommitInfo, RepoCore, StashInfo, TagInfo } from "../types";
import { recordTiming, type TimingKind } from "../viz/networkTiming";

function timingKindFromLabel(label?: string): TimingKind | null {
  if (!label) return null;
  if (/推送/.test(label)) return "push";
  if (/拉取|同步/.test(label)) return "pull";
  if (/获取|fetch/i.test(label)) return "fetch";
  if (/克隆/.test(label)) return "clone";
  return null;
}

/** Local ops unlock sooner; network ops must outlast backend clone (300s) / push (180s). */
const ACTION_WATCHDOG_MS = 90_000;
const NETWORK_WATCHDOG_MS = 310_000;

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      window.setTimeout(resolve, 0);
    });
  });
}

function isNetworkLabel(label?: string) {
  return /拉取|推送|获取|克隆|同步/.test(label ?? "");
}

/**
 * getRepoExtras only returns local tags. Preserve remote-only rows and remotes[]
 * from the previous enriched list so the Tags pane does not flash empty.
 */
function mergeTagsAfterExtras(
  localTags: TagInfo[],
  previous: TagInfo[],
): TagInfo[] {
  if (previous.length === 0) return localTags;
  const prevByName = new Map(previous.map((t) => [t.name, t]));
  const merged: TagInfo[] = localTags.map((t) => {
    const prev = prevByName.get(t.name);
    if (prev?.remotes && prev.remotes.length > 0) {
      return { ...t, local: true, remotes: prev.remotes };
    }
    return { ...t, local: true, remotes: t.remotes ?? [] };
  });
  const localNames = new Set(localTags.map((t) => t.name));
  for (const prev of previous) {
    if (prev.local === false && !localNames.has(prev.name)) {
      merged.push(prev);
    }
  }
  return merged;
}

type SetNotice = (text: string | null, sticky?: boolean) => void;

export function useRepoActions(opts: {
  repoPath: string | null;
  repoPathRef: MutableRefObject<string | null>;
  busyRef: MutableRefObject<boolean>;
  syncProgressActive: MutableRefObject<boolean>;
  applyCore: (core: RepoCore) => void;
  refresh: (path: string, opts?: { background?: boolean }) => Promise<void>;
  /** Kept for call-site compat; UI no longer locks via this during git ops. */
  setBusy: (busy: boolean) => void;
  setError: (text: string | null) => void;
  setAuthHint: (v: boolean) => void;
  setNotice: SetNotice;
  setSyncProgress: Dispatch<
    SetStateAction<{
      label: string;
      percent: number;
      detail: string;
    } | null>
  >;
  setSyncDialog: (kind: SyncConflictKind | null) => void;
  setCommits: Dispatch<SetStateAction<CommitInfo[]>>;
  setStashes: Dispatch<SetStateAction<StashInfo[]>>;
  setTags: Dispatch<SetStateAction<TagInfo[]>>;
}) {
  const {
    repoPath,
    repoPathRef,
    busyRef,
    syncProgressActive,
    applyCore,
    refresh,
    setError,
    setAuthHint,
    setNotice,
    setSyncProgress,
    setSyncDialog,
    setCommits,
    setStashes,
    setTags,
  } = opts;

  const runAction = useCallback(
    async (
      action: () => Promise<unknown>,
      label?: string,
      opts?: { retry?: OpLogRetry | null },
    ): Promise<boolean> => {
      const retry = opts?.retry ?? undefined;
      if (!repoPath) return false;
      if (busyRef.current) {
        // Soft lock: keep UI clickable; only serialize git mutations.
        setNotice("当前有操作进行中，请稍候再试（顶部进度条表示进行状态）");
        return false;
      }
      const path = repoPath;
      const network = isNetworkLabel(label);
      const startedAt = performance.now();
      busyRef.current = true;
      // Do NOT setBusy(true): that greys out half the chrome during push/commit.
      // Progress is shown via sync bar (network) or toast (local).
      setError(null);
      setAuthHint(false);
      // Network ops: progress bar only (no toast spam). Local ops: short toast + soft bar.
      if (network) {
        setNotice(null);
        syncProgressActive.current = true;
        setSyncProgress({
          label: label ?? "同步中",
          percent: 3,
          detail: "准备中",
        });
      } else {
        setNotice(label ?? "正在执行…");
        syncProgressActive.current = true;
        setSyncProgress({
          label: label ?? "执行中",
          percent: 8,
          detail: "进行中",
        });
      }
      let timedOut = false;
      const watchdogMs = network ? NETWORK_WATCHDOG_MS : ACTION_WATCHDOG_MS;
      const watchdog = window.setTimeout(() => {
        if (!busyRef.current) return;
        timedOut = true;
        busyRef.current = false;
        syncProgressActive.current = false;
        setSyncProgress(null);
        setNotice(null);
        setError(
          "操作时间过长，界面已恢复可操作。后台命令可能仍在运行，请查看终端；必要时点「刷新」。",
        );
      }, watchdogMs);
      try {
        await yieldToUi();
        let result: unknown;
        try {
          result = await action();
        } catch (firstErr) {
          if (!isAuthFailure(firstErr)) throw firstErr;
          setNotice("认证失败，正在同步本地凭据并重试…");
          try {
            await api.authEnsureCredentials();
          } catch {
            /* still retry once */
          }
          await yieldToUi();
          result = await action();
        }
        await yieldToUi();
        window.clearTimeout(watchdog);
        if (timedOut) {
          void refresh(path, { background: true }).catch(() => {});
          return false;
        }
        const kind = timingKindFromLabel(label);
        if (kind) {
          recordTiming({
            kind,
            ms: Math.round(performance.now() - startedAt),
            at: Date.now(),
            label,
          });
        }
        setSyncDialog(null);
        {
          const text = successLine(label, result);
          const stickyPush =
            Boolean(label && /推送/.test(label)) ||
            /推送完成|已强制推送|已推送/.test(text);
          setNotice(text, stickyPush);
          appendOpLog({
            label: label ?? "操作",
            ok: true,
            detail: text,
            repoPath: path,
            retry,
          });
        }
        setSyncProgress((prev) =>
          prev ? { ...prev, percent: 100, detail: "完成" } : prev,
        );
        let coreForCache: RepoCore | null = null;
        try {
          const core = await api.getRepoCore(path);
          coreForCache = core;
          if (repoPathRef.current === path) applyCore(core);
        } finally {
          busyRef.current = false;
          syncProgressActive.current = false;
          setSyncProgress(null);
        }
        await yieldToUi();
        void api
          .getRepoExtras(path)
          .then((extras) => {
            if (repoPathRef.current !== path) return;
            startTransition(() => {
              setCommits(extras.commits);
              setStashes(extras.stashes);
              setTags((prev) => mergeTagsAfterExtras(extras.tags, prev));
            });
            if (coreForCache) saveRepoCache(path, coreForCache, extras);
          })
          .catch(() => {
            if (coreForCache) saveRepoCache(path, coreForCache);
          });
        return true;
      } catch (e) {
        window.clearTimeout(watchdog);
        if (timedOut) {
          void refresh(path, { background: true }).catch(() => {});
          return false;
        }
        setNotice(null);
        const kind = syncConflictKind(e);
        if (kind) {
          setError(null);
          setSyncDialog(kind);
          appendOpLog({
            label: label ?? "操作",
            ok: false,
            detail: failureLine(e),
            repoPath: path,
            retry,
          });
          busyRef.current = false;
          syncProgressActive.current = false;
          setSyncProgress(null);
          try {
            await refresh(path, { background: true });
          } catch {
            /* keep dialog */
          }
        } else {
          const errText = failureLine(e);
          setError(errText);
          setAuthHint(isAuthFailure(e));
          appendOpLog({
            label: label ?? "操作",
            ok: false,
            detail: errText,
            repoPath: path,
            retry,
          });
          try {
            const core = await api.getRepoCore(path);
            if (repoPathRef.current === path) applyCore(core);
          } catch {
            /* keep original error */
          } finally {
            busyRef.current = false;
            syncProgressActive.current = false;
            setSyncProgress(null);
          }
          void api
            .getRepoExtras(path)
            .then((extras) => {
              if (repoPathRef.current !== path) return;
              startTransition(() => {
                setCommits(extras.commits);
                setStashes(extras.stashes);
                setTags((prev) => mergeTagsAfterExtras(extras.tags, prev));
              });
            })
            .catch(() => {});
        }
        return false;
      }
    },
    [
      applyCore,
      busyRef,
      refresh,
      repoPath,
      repoPathRef,
      setAuthHint,
      setCommits,
      setError,
      setNotice,
      setStashes,
      setSyncDialog,
      setSyncProgress,
      setTags,
      syncProgressActive,
    ],
  );

  return { runAction };
}
