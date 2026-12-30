import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getVersion } from "@tauri-apps/api/app";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "./api";
import { confirmAction, withConfirm } from "./confirm";
import { ChangeList } from "./components/ChangeList";
import {
  CheckoutCommitDialog,
  CloneDialog,
  GitignorePane,
  LargeCommitDialog,
  PublishRemotesDialog,
  RenameBranchDialog,
  ResetCommitDialog,
  SyncConflictDialog,
  UpstreamDialog,
} from "./components/AppDialogs";
import { FloatingToasts } from "./components/FloatingToasts";
import { HelpModal } from "./components/HelpModal";
import { UpdateChangelogPanel } from "./components/UpdateChangelogPanel";
import { RepoTabs } from "./components/RepoTabs";
import { SidebarSection } from "./components/SidebarSection";
import {
  WallpaperEnginePicker,
  type WallpaperEngineItem,
} from "./components/WallpaperEnginePicker";
import { ExtraPane, type Pane } from "./components/ExtraPane";
import type { OverviewPlatform } from "./components/OverviewPane";
import {
  authProviderFromRemote,
  folderName,
  labelRemotePlatform,
  platformBadgeClass,
  remoteHostHint,
} from "./remoteLabels";
import {
  normalizeDefaultExtraPane,
  partitionExtraPaneOrder,
  resolveFallbackPane,
} from "./extraPanePrefs";
import {
  IdentityRemotePane,
  type IdentityRemoteDraft,
} from "./components/IdentityRemotePane";
import { LoadingScreen } from "./components/LoadingScreen";
import {
  commitsToRebaseRows,
  RebaseInteractiveModal,
  type RebaseTodoRow,
} from "./components/RebaseInteractiveModal";
import { Terminal } from "./components/Terminal";
import { WindowChrome } from "./components/WindowChrome";
import { ThemeBrandIcon } from "./themeIcons";
import { ThemeToolbarMenu } from "./components/ThemeToolbarMenu";
import type { ThemeStyleId } from "./themeCatalog";
import { isSkinnedTheme } from "./themeAssets";
import {
  clearRecent,
  loadRecent,
  pruneRecent,
  rememberRecent,
  removeRecent,
} from "./recent";
import { clearRepoCache, loadRepoCache, saveRepoCache } from "./repoCache";
import {
  normalizeRemoteUrl,
  parseGiteeOwnerRepo,
  parseGithubOwnerRepo,
} from "./githubRepo";
import type { ReleasePlatform } from "./components/ReleaseManager";
import {
  loadMirrorInstalls,
  mirrorInstallId,
  removeMirrorInstall,
  saveMirrorInstalls,
  upsertMirrorInstall,
  type MirrorInstallRecord,
} from "./mirrorInstallStore";
import {
  applyGithubMirror,
  DEFAULT_GITHUB_HOSTS,
} from "./githubNetwork";
import { t as i18n } from "./i18n";
import {
  SettingsAboutPage,
  SettingsLanguagePage,
  SettingsNetworkPage,
  SettingsResetPage,
} from "./components/SettingsExtraPages";
import { SettingsAppearancePage } from "./components/settings/SettingsAppearancePage";
import { SettingsAuthPage } from "./components/settings/SettingsAuthPage";
import { SettingsBehaviorPage } from "./components/settings/SettingsBehaviorPage";
import { SettingsLayoutPage } from "./components/settings/SettingsLayoutPage";
import {
  SettingsPermissionsPage,
  SettingsPlatformPermsPage,
} from "./components/settings/SettingsPermissionsPage";
import {
  UPDATE_REPO_NAME,
  UPDATE_REPO_OWNER,
  useAuthBootstrap,
} from "./hooks/useAuthBootstrap";
import {
  consumePendingChangelog,
  markPendingChangelog,
  resolveChangelogNotes,
  saveReleaseNotes,
  type ReleaseNotes,
} from "./updateChangelog";
import { useRepoActions } from "./hooks/useRepoActions";
import {
  featurePermLabel,
  type FeaturePermKey,
} from "./permissions";
import {
  applyPrefsToDocument,
  captureCustomThemeCache,
  clearAllLocalAppData,
  DEFAULT_PREFS,
  loadCloneUrl,
  loadOpenRepos,
  loadPrefs,
  reconcileThemeWallpaper,
  resolveGithubMirrorPrefix,
  saveCloneUrl,
  saveCustomThemeCache,
  saveOpenRepos,
  savePrefs,
  type AppPrefs,
} from "./settingsStore";

type SettingsPage =
  | "auth"
  | "identity"
  | "appearance"
  | "behavior"
  | "layout"
  | "permissions"
  | "platformPerms"
  | "language"
  | "network"
  | "reset"
  | "about";
import {
  failureLine,
  type SyncConflictKind,
} from "./statusMessage";
import type {
  AuthProvider,
  BranchInfo,
  CommitInfo,
  FileChange,
  GithubDeviceStart,
  GitInfo,
  Identity,
  LargeFileInfo,
  ProviderStatus,
  RemoteBranchInfo,
  RemoteInfo,
  RepoStatus,
  SshStatus,
  StashInfo,
  TagInfo,
  UpdateInfo,
} from "./types";

const LARGE_FILE_LIMIT_BYTES = 100 * 1024 * 1024;
import "./App.css";
import "./themeSkins.css";

function statusFingerprint(s: RepoStatus): string {
  return JSON.stringify({
    branch: s.branch,
    ahead: s.ahead,
    behind: s.behind,
    operation: s.operation,
    changes: s.changes,
  });
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

type FileFilter = "all" | "conflict" | "untracked";

type ProviderDraft = {
  token: string;
  clientId: string;
  clientSecret: string;
  showToken: boolean;
  showOauth: boolean;
};

type BootState = {
  path: string;
  progress: number;
  label: string;
  fromCache: boolean;
};


export default function App() {
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null);
  const [repoPath, setRepoPath] = useState<string | null>(null);
  const [openRepos, setOpenRepos] = useState<string[]>(() => loadOpenRepos());
  const [status, setStatus] = useState<RepoStatus | null>(null);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [remoteBranches, setRemoteBranches] = useState<RemoteBranchInfo[]>([]);
  const [recent, setRecent] = useState<string[]>(() => loadRecent());
  const [prefs, setPrefs] = useState<AppPrefs>(() => {
    const initial = loadPrefs();
    // Seed Custom snapshot so later preset ↔ custom flips restore correctly.
    if (initial.themeStyle === "custom") {
      saveCustomThemeCache(captureCustomThemeCache(initial));
    }
    applyPrefsToDocument(initial);
    return initial;
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNoticeState] = useState<string | null>(null);
  /** When true, notice does not auto-dismiss (e.g. push completed). */
  const [noticeSticky, setNoticeSticky] = useState(false);
  const setNotice = useCallback((text: string | null, sticky = false) => {
    setNoticeSticky(Boolean(text && sticky));
    setNoticeState(text);
  }, []);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [selected, setSelected] = useState<{ path: string; staged: boolean } | null>(
    null,
  );
  const [diff, setDiff] = useState("");
  const [diffLoading, setDiffLoading] = useState(false);
  const [newBranch, setNewBranch] = useState("");
  const [pane, setPane] = useState<Pane>(
    () => loadPrefs().defaultExtraPane,
  );
  const [commits, setCommits] = useState<CommitInfo[]>([]);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [commitPatch, setCommitPatch] = useState("");
  const [patchLoading, setPatchLoading] = useState(false);
  const [stashes, setStashes] = useState<StashInfo[]>([]);
  const [stashMessage, setStashMessage] = useState("");
  const [stashIncludeUntracked, setStashIncludeUntracked] = useState(true);
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [tagName, setTagName] = useState("");
  const [identity, setIdentity] = useState<Identity>({ name: "", email: "" });
  const [identitySaved, setIdentitySaved] = useState(false);
  const [saveGlobally, setSaveGlobally] = useState(true);
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [cloneUrl, setCloneUrl] = useState(() => loadCloneUrl());
  const [mergeTarget, setMergeTarget] = useState("");
  const [rebaseTarget, setRebaseTarget] = useState("");
  const [terminal, setTerminal] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("auth");
  const [loadWpMode, setLoadWpMode] = useState<"static" | "dynamic">("static");
  const [weWallpapers, setWeWallpapers] = useState<WallpaperEngineItem[]>([]);
  const [weWpBusy, setWeWpBusy] = useState(false);
  const [weApplyBusy, setWeApplyBusy] = useState(false);
  /** Wallpaper Engine picker modal target slot. */
  const [wePickerSlot, setWePickerSlot] = useState<"load" | "terminal" | null>(
    null,
  );
  const [appVersion, setAppVersion] = useState(
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "…",
  );
  const [showHelp, setShowHelp] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [releaseProgress, setReleaseProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [wikiProgress, setWikiProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [dismissedUpdateTag, setDismissedUpdateTag] = useState<string | null>(null);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [changelogNotes, setChangelogNotes] = useState<ReleaseNotes | null>(null);
  const [boot, setBoot] = useState<BootState | null>(null);
  const [entering, setEntering] = useState(false);
  const [syncDialog, setSyncDialog] = useState<SyncConflictKind | null>(null);
  /** 推送主按钮模式：直接推送，或同步到另一平台 */
  const [pushMode, setPushMode] = useState<"direct" | "mirror">("direct");
  const [pushMenuOpen, setPushMenuOpen] = useState(false);
  const [pullMode, setPullMode] = useState<"merge" | "rebase">("merge");
  const [pullMenuOpen, setPullMenuOpen] = useState(false);
  const [tagMessage, setTagMessage] = useState("");
  const [stashPreview, setStashPreview] = useState<string | null>(null);
  const [fileHistoryPath, setFileHistoryPath] = useState<string | null>(null);
  const [fileHistoryCommits, setFileHistoryCommits] = useState<CommitInfo[] | null>(
    null,
  );
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("HEAD");
  const [compareResult, setCompareResult] = useState<string | null>(null);
  const [cloneDialog, setCloneDialog] = useState<{
    url: string;
    branch: string;
    depth: string;
  } | null>(null);
  const [upstreamTarget, setUpstreamTarget] = useState<{
    localBranch: string;
    remote: string;
    remoteBranch: string;
  } | null>(null);
  const [pushRemote, setPushRemote] = useState<string | null>(null);
  const [blameText, setBlameText] = useState<string | null>(null);
  const [showReflog, setShowReflog] = useState(false);
  const [reflogEntries, setReflogEntries] = useState<
    import("./types").ReflogInfo[]
  >([]);
  const [selectedReflogIndex, setSelectedReflogIndex] = useState<number | null>(
    null,
  );
  const [conflictContent, setConflictContent] = useState<string | null>(null);
  const [conflictLoading, setConflictLoading] = useState(false);
  const [rebaseInteractive, setRebaseInteractive] = useState<{
    onto: string;
    rows: RebaseTodoRow[];
  } | null>(null);
  const [publishDialog, setPublishDialog] = useState<{
    path: string;
    name: string;
  } | null>(null);
  const [publishDraft, setPublishDraft] = useState({
    name: "",
    toGithub: false,
    toGitee: false,
    privateRepo: false,
  });
  const pendingPublishRef = useRef<string | null>(null);
  const [resetTarget, setResetTarget] = useState<CommitInfo | null>(null);
  const [renameTarget, setRenameTarget] = useState<{
    oldName: string;
    value: string;
  } | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    commit: CommitInfo;
    branchName: string;
  } | null>(null);
  const [largeCommit, setLargeCommit] = useState<{
    mode: "commit" | "amend";
    message: string;
    files: LargeFileInfo[];
    exclude: Record<string, boolean>;
  } | null>(null);
  const [gitignoreEditor, setGitignoreEditor] = useState<string | null>(null);
  const [authTab, setAuthTab] = useState<AuthProvider>("github");
  const [drafts, setDrafts] = useState<Record<AuthProvider, ProviderDraft>>({
    github: {
      token: "",
      clientId: "",
      clientSecret: "",
      showToken: false,
      showOauth: false,
    },
    gitee: {
      token: "",
      clientId: "",
      clientSecret: "",
      showToken: false,
      showOauth: false,
    },
  });
  /** When set, error toast shows a clickable「登录」 for this provider. */
  const [authHint, setAuthHint] = useState<AuthProvider | null>(null);
  const [sessionWarnings, setSessionWarnings] = useState<string[]>([]);
  const [addingAccount, setAddingAccount] = useState(false);
  const [deviceFlow, setDeviceFlow] = useState<GithubDeviceStart | null>(null);
  const [deviceStatus, setDeviceStatus] = useState("");
  const devicePollRef = useRef<number | null>(null);
  const [sshStatus, setSshStatus] = useState<SshStatus | null>(null);
  const [sshFeedback, setSshFeedback] = useState<{
    ok: boolean | null;
    text: string;
  } | null>(null);
  const authSectionRef = useRef<HTMLElement | null>(null);
  const [recentExists, setRecentExists] = useState<Record<string, boolean>>({});
  const [fileQuery, setFileQuery] = useState("");
  const [fileFilter, setFileFilter] = useState<FileFilter>("all");
  const [syncProgress, setSyncProgress] = useState<{
    label: string;
    percent: number;
    detail: string;
  } | null>(null);
  const syncProgressActive = useRef(false);
  const messageRef = useRef(message);
  messageRef.current = message;
  /** Live identity/remote drafts (no App re-render while typing). */
  const identityDraftRef = useRef<IdentityRemoteDraft | null>(null);
  const onIdentityDraftChange = useCallback((draft: IdentityRemoteDraft) => {
    identityDraftRef.current = draft;
  }, []);

  useEffect(() => {
    void getVersion()
      .then(setAppVersion)
      .catch(() => {
        if (typeof __APP_VERSION__ === "string") setAppVersion(__APP_VERSION__);
      });
  }, []);

  useEffect(() => {
    const unlisten = listen<{ percent: number; label: string }>(
      "update-progress",
      (event) => {
        setUpdateProgress({
          percent: Math.max(0, Math.min(100, event.payload.percent)),
          label: event.payload.label,
        });
      },
    );
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const unlisten = listen<{ percent: number; label: string }>(
      "release-progress",
      (event) => {
        setReleaseProgress({
          percent: Math.max(0, Math.min(100, event.payload.percent)),
          label: event.payload.label,
        });
      },
    );
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const unlisten = listen<{ percent: number; label: string }>(
      "actions-mirror-progress",
      (event) => {
        setMirrorProgress({
          percent: Math.max(0, Math.min(100, event.payload.percent)),
          label: event.payload.label,
        });
      },
    );
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const unlisten = listen<{ percent: number; label: string }>(
      "wiki-progress",
      (event) => {
        setWikiProgress({
          percent: Math.max(0, Math.min(100, event.payload.percent)),
          label: event.payload.label,
        });
      },
    );
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  const {
    accounts,
    setAccounts,
    refreshAccounts,
    checkForUpdate,
  } = useAuthBootstrap({
    appVersion,
    locale: prefs.locale || "zh-CN",
    setGitInfo,
    setTerminal,
    setError,
    setNotice,
    setUpdateInfo,
    setUpdateBusy,
    setSessionWarnings,
    setDrafts,
    setAddingAccount,
  });

  // After silent update relaunch: show 更新公告.md (bundled) top-left once.
  useEffect(() => {
    if (!appVersion || appVersion === "…") return;
    if (!consumePendingChangelog()) return;
    let cancelled = false;
    void resolveChangelogNotes({ version: appVersion }).then((notes) => {
      if (cancelled || !notes) return;
      setChangelogNotes(notes);
      setChangelogOpen(true);
    });
    return () => {
      cancelled = true;
    };
  }, [appVersion]);

  // Hosts auto: refresh GitHub IPs on launch when previously enabled.
  useEffect(() => {
    if (!prefs.hostsAuto) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          let block = "";
          try {
            block = await api.resolveGithubHosts();
          } catch {
            block = (prefs.hostsText || DEFAULT_GITHUB_HOSTS).trim();
          }
          if (!block || cancelled) return;
          await api.applySystemHosts(block);
          if (!cancelled) {
            setPrefs((prev) => {
              const next = { ...prev, hostsText: block, hostsAuto: true };
              savePrefs(next);
              return next;
            });
          }
        } catch {
          /* UAC cancel / offline — keep prior hosts */
        }
      })();
    }, 1800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount if auto
  }, []);

  function openChangelog(notes?: ReleaseNotes | null) {
    void (async () => {
      const next =
        notes ||
        (await resolveChangelogNotes({
          version: appVersion === "…" ? "" : appVersion,
          updateInfo,
        }));
      if (!next) {
        setNotice(
          (prefs.locale || "zh-CN").startsWith("zh")
            ? "暂无更新公告内容（请编辑根目录 更新公告.md 后重新打包）"
            : "No release notes (edit 更新公告.md at project root, then rebuild)",
        );
        return;
      }
      setChangelogNotes(next);
      setChangelogOpen(true);
    })();
  }

  async function downloadAndInstallUpdate() {
    if (!updateInfo?.updateAvailable) return;
    const ok = await confirmAction(
      `将下载 v${updateInfo.latestVersion} 并静默安装，完成后自动重新打开青枝。是否继续？`,
      {
        title: "安装更新",
        confirmLabel: "下载并安装",
      },
    );
    if (!ok) return;
    setUpdateBusy(true);
    setUpdateProgress({ percent: 1, label: "准备下载…" });
    setError(null);
    setNotice(`正在下载 v${updateInfo.latestVersion}…`);
    try {
      saveReleaseNotes(updateInfo);
      markPendingChangelog();
      const path = await api.downloadAppUpdate(
        updateInfo.assetUrl,
        updateInfo.assetName,
      );
      setNotice("下载完成，正在静默安装…");
      await api.launchAppInstaller(path, true, updateInfo.latestVersion);
    } catch (e) {
      setNotice(null);
      setError(failureLine(e));
    } finally {
      setUpdateBusy(false);
      setUpdateProgress(null);
    }
  }

  function updateChannelLabel(_channel?: string) {
    return "安装包更新";
  }

  function updateActionLabel(_channel?: string, busy = false) {
    if (busy) return "下载中…";
    return "下载并安装";
  }

  useEffect(() => {
    let pending = "";
    let flushTimer: number | undefined;
    const flush = () => {
      flushTimer = undefined;
      if (!pending) return;
      const chunk = pending;
      pending = "";
      setTerminal((prev) => {
        const next = `${prev}${chunk}`;
        // Keep terminal from growing forever and slowing the UI.
        return next.length > 120_000 ? next.slice(-80_000) : next;
      });
    };
    const unlisten = listen<{ kind: string; text: string }>("git-terminal", (event) => {
      const prefix =
        event.payload.kind === "cmd"
          ? ""
          : event.payload.kind === "err"
            ? ""
            : event.payload.kind === "info"
              ? "# "
              : "";
      pending += `${prefix}${event.payload.text}\n`;
      if (flushTimer === undefined) {
        flushTimer = window.setTimeout(flush, 80);
      }
    });
    const unlistenProgress = listen<{ percent: number; label: string }>(
      "git-progress",
      (event) => {
        if (!syncProgressActive.current) return;
        const percent = Math.max(0, Math.min(100, event.payload.percent));
        setSyncProgress((prev) =>
          prev
            ? {
                ...prev,
                percent: Math.max(prev.percent, percent),
                detail: event.payload.label || prev.detail,
              }
            : {
                label: "同步中",
                percent,
                detail: event.payload.label,
              },
        );
      },
    );
    return () => {
      if (flushTimer !== undefined) window.clearTimeout(flushTimer);
      void unlisten.then((fn) => fn());
      void unlistenProgress.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    const title = repoPath
      ? `${folderName(repoPath)} — 青枝`
      : "青枝";
    void getCurrentWindow().setTitle(title);
  }, [repoPath]);

  useEffect(() => {
    if (!notice || noticeSticky) return;
    const current = notice;
    const timer = window.setTimeout(() => {
      setNoticeState((prev) => (prev === current ? null : prev));
      setNoticeSticky(false);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [notice, noticeSticky]);

  useEffect(() => {
    if (!error || authHint) return;
    const current = error;
    const timer = window.setTimeout(() => {
      setError((prev) => (prev === current ? null : prev));
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [error, authHint]);

  const repoPathRef = useRef<string | null>(null);
  repoPathRef.current = repoPath;

  const applyCore = useCallback((core: Awaited<ReturnType<typeof api.getRepoCore>>) => {
    setStatus(core.status);
    setBranches(core.branches);
    setRemoteBranches(core.remoteBranches);
    setIdentity(core.identity);
    setIdentitySaved(
      Boolean(core.identity.name.trim() && core.identity.email.includes("@")),
    );
    // Ensure remotes referenced by remote-tracking branches still appear
    // even if a stale cache omitted them.
    const mergedRemotes = [...core.remotes];
    const seen = new Set(mergedRemotes.map((r) => r.name));
    for (const rb of core.remoteBranches) {
      const name = (rb.remote || rb.name.split("/")[0] || "").trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        mergedRemotes.push({ name, url: "" });
      }
    }
    setRemotes(mergedRemotes);
    const origin =
      mergedRemotes.find((remote) => remote.name === "origin") ??
      mergedRemotes.find((remote) => /github\.com/i.test(remote.url)) ??
      mergedRemotes[0];
    setRemoteUrl(normalizeRemoteUrl(origin?.url ?? ""));
  }, []);

  const refresh = useCallback(
    async (path: string, opts?: { background?: boolean }) => {
      const background = opts?.background === true;
      // Soft lock: serialize with git writes via busyRef, but do not grey out the UI.
      if (!background) {
        if (busyRef.current) {
          setNotice("当前有操作进行中，刷新将在其完成后自动同步");
          return;
        }
        busyRef.current = true;
        syncProgressActive.current = true;
        setSyncProgress({
          label: "刷新中",
          percent: 12,
          detail: "读取仓库状态",
        });
      }
    setError(null);
    try {
        const core = await api.getRepoCore(path);
        if (repoPathRef.current === path || !background) {
          applyCore(core);
        }
        if (!background) {
          setSyncProgress({
            label: "刷新中",
            percent: 55,
            detail: "加载历史与标签",
          });
        }
        try {
          const extras = await api.getRepoExtras(path);
          if (repoPathRef.current === path) {
            setCommits(extras.commits);
            setStashes(extras.stashes);
            setTags(extras.tags);
            saveRepoCache(path, core, extras);
          }
    } catch (e) {
          if (repoPathRef.current === path) {
            saveRepoCache(path, core);
            if (!background) setError(failureLine(e));
          }
        }
        if (!background) {
          setSyncProgress({
            label: "刷新中",
            percent: 100,
            detail: "完成",
          });
          busyRef.current = false;
          syncProgressActive.current = false;
          setSyncProgress(null);
          setNotice("刷新完成");
        }
      } catch (e) {
        if (!background) {
      setError(failureLine(e));
          busyRef.current = false;
          syncProgressActive.current = false;
          setSyncProgress(null);
        }
        throw e;
      }
    },
    [applyCore],
  );

  useEffect(() => {
    setFileHistoryPath(null);
    setFileHistoryCommits(null);
    setStashPreview(null);
    setCompareResult(null);
    setBlameText(null);
    setShowReflog(false);
    setReflogEntries([]);
    setConflictContent(null);
    setConflictLoading(false);
  }, [repoPath]);

  const wallpaperUrl = useMemo(() => {
    // Wallpaper is only active on the Custom theme.
    if (prefs.themeStyle !== "custom") return null;
    if (prefs.wallpaperKind === "none" || !prefs.wallpaperPath) return null;
    // Ignore legacy builtin: ids from older versions.
    if (prefs.wallpaperPath.startsWith("builtin:")) return null;
    try {
      const src = convertFileSrc(prefs.wallpaperPath);
      // Path already unique per import; keep query for stubborn webview caches.
      const sep = src.includes("?") ? "&" : "?";
      return `${src}${sep}v=${encodeURIComponent(prefs.wallpaperPath)}`;
    } catch {
      return null;
    }
  }, [prefs.themeStyle, prefs.wallpaperKind, prefs.wallpaperPath]);

  const terminalWallpaperUrl = useMemo(() => {
    if (prefs.themeStyle !== "custom") return null;
    if (
      prefs.terminalWallpaperKind === "none" ||
      !prefs.terminalWallpaperPath
    ) {
      return null;
    }
    if (prefs.terminalWallpaperPath.startsWith("builtin:")) return null;
    try {
      const src = convertFileSrc(prefs.terminalWallpaperPath);
      const sep = src.includes("?") ? "&" : "?";
      return `${src}${sep}v=${encodeURIComponent(prefs.terminalWallpaperPath)}`;
    } catch {
      return null;
    }
  }, [
    prefs.themeStyle,
    prefs.terminalWallpaperKind,
    prefs.terminalWallpaperPath,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    if (prefs.themeStyle === "custom" && wallpaperUrl) {
      root.style.setProperty("--settings-theme-bg", `url("${wallpaperUrl}")`);
    } else {
      root.style.removeProperty("--settings-theme-bg");
    }
  }, [prefs.themeStyle, wallpaperUrl]);

  const releaseTarget = useMemo(() => {
    const fromPrefs = parseGithubOwnerRepo(prefs.releaseRepoOverride);
    if (fromPrefs) {
      return { ...fromPrefs, source: "settings" as const };
    }
    const githubRemote =
      remotes.find((r) => r.name === "github") ??
      remotes.find((r) => /github\.com/i.test(r.url)) ??
      remotes.find((r) => r.name === "origin");
    const fromRemote = parseGithubOwnerRepo(githubRemote?.url);
    if (fromRemote) {
      return { ...fromRemote, source: "remote" as const };
    }
    return { owner: "", repo: "", source: "none" as const };
  }, [prefs.releaseRepoOverride, remotes]);

  const releaseGiteeTarget = useMemo(() => {
    const fromPrefs = parseGiteeOwnerRepo(prefs.releaseGiteeRepoOverride);
    if (fromPrefs && prefs.releaseGiteeRepoOverride.trim()) {
      return { ...fromPrefs, source: "settings" as const };
    }
    const giteeRemote =
      remotes.find((r) => r.name === "gitee") ??
      remotes.find((r) => /gitee\.com/i.test(r.url));
    const fromRemote = parseGiteeOwnerRepo(giteeRemote?.url);
    if (fromRemote) {
      return { ...fromRemote, source: "remote" as const };
    }
    return { owner: "", repo: "", source: "none" as const };
  }, [prefs.releaseGiteeRepoOverride, remotes]);

  const [releasePlatform, setReleasePlatform] =
    useState<ReleasePlatform>("github");
  const [overviewPlatform, setOverviewPlatform] =
    useState<OverviewPlatform>("local");
  const [collabInitialTab, setCollabInitialTab] = useState<
    "members" | "prs" | "issues" | "board"
  >("members");
  const [collabCreatePrNonce, setCollabCreatePrNonce] = useState(0);
  const [mirrorInstalls, setMirrorInstalls] = useState<MirrorInstallRecord[]>(
    () => loadMirrorInstalls(),
  );
  const [mirrorProgress, setMirrorProgress] = useState<{
    percent: number;
    label: string;
  } | null>(null);
  const [mirrorListBusy, setMirrorListBusy] = useState(false);

  const refreshStatusQuiet = useCallback(async (path: string) => {
    if (busyRef.current) return;
    try {
      // Light poll skips untracked scan; backend skips if git lock is busy.
      const next = await api.getStatusLight(path);
      setStatus((prev) => {
        if (!prev) return next;
        // Keep previously known untracked entries so the list doesn't flicker away.
        const lightPaths = new Set(next.changes.map((c) => c.path));
        const keptUntracked = prev.changes.filter(
          (c) => c.untracked && !lightPaths.has(c.path),
        );
        const merged = {
          ...next,
          changes: keptUntracked.length
            ? [...next.changes, ...keptUntracked]
            : next.changes,
        };
        if (statusFingerprint(prev) === statusFingerprint(merged)) {
          return prev;
        }
        return merged;
      });
    } catch (e) {
      // GIT_BUSY or transient errors — keep previous UI, never block.
      const msg = String(e);
      if (!msg.includes("GIT_BUSY")) {
        /* ignore */
      }
    }
  }, []);

  useEffect(() => {
    if (!repoPath) return;
    const tick = () => {
      if (document.visibilityState === "visible" && !busyRef.current) {
        void refreshStatusQuiet(repoPath);
      }
    };
    const timer = window.setInterval(tick, 8000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [repoPath, refreshStatusQuiet]);

  useEffect(() => {
    if (recent.length === 0) {
      setRecentExists({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      recent.map(async (path) => {
        try {
          return [path, await api.pathExists(path)] as const;
        } catch {
          return [path, false] as const;
        }
      }),
    ).then((pairs) => {
      if (!cancelled) setRecentExists(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, [recent]);

  const openFolder = useCallback(
    async (path: string) => {
      const bootLoc = prefs.locale || "zh-CN";
      setError(null);
      setEntering(false);
      setBoot({
        path,
        progress: 6,
        label: i18n(bootLoc, "boot.preparing"),
        fromCache: false,
      });
      busyRef.current = true;
      setBusy(true);
      try {
        setBoot({
          path,
          progress: 14,
          label: i18n(bootLoc, "boot.checkingRepo"),
          fromCache: false,
        });
        const isRepo = await api.checkRepository(path);
        if (!isRepo) {
          const ok = await confirmAction(
            `「${path}」还不是 Git 仓库。\n是否在此目录初始化？默认分支为 main。`,
          );
          if (!ok) {
            setBoot(null);
            busyRef.current = false;
            setBusy(false);
            return;
          }
          setBoot({
            path,
            progress: 22,
            label: i18n(bootLoc, "boot.initRepo"),
            fromCache: false,
          });
          await api.initRepo(path);
          const baseName =
            path.split(/[/\\]/).filter(Boolean).pop()?.trim() || "repo";
          pendingPublishRef.current = baseName;
        }

        setSelected(null);
        setDiff("");
        setMessage("");
        setPane(
          resolveFallbackPane(
            prefs.extraPaneEnabled,
            prefs.extraPaneOrder,
            prefs.defaultExtraPane,
          ),
        );
        setOpenRepos((prev) => {
          const next = prev.includes(path) ? prev : [...prev, path].slice(-12);
          saveOpenRepos(next);
          return next;
        });
        if (prefs.rememberRecent) {
          setRecent(rememberRecent(path));
        }

        const cached =
          prefs.useRepoCache ? loadRepoCache(path) : null;
        if (cached) {
          setBoot({
            path,
            progress: 42,
            label: i18n(bootLoc, "boot.fromCache"),
            fromCache: true,
          });
          applyCore(cached.core);
          if (cached.extras) {
            setCommits(cached.extras.commits);
            setStashes(cached.extras.stashes);
            setTags(cached.extras.tags);
          }
          repoPathRef.current = path;
          setRepoPath(path);
          setBoot({
            path,
            progress: 58,
            label: i18n(bootLoc, "boot.syncing"),
            fromCache: true,
          });
          try {
            await refresh(path, { background: true });
            setBoot({
              path,
              progress: 92,
              label: i18n(bootLoc, "boot.syncDone"),
              fromCache: true,
            });
          } catch {
            setBoot({
              path,
              progress: 88,
              label: i18n(bootLoc, "boot.syncPartial"),
              fromCache: true,
            });
          }
          setBoot({
            path,
            progress: 100,
            label: i18n(bootLoc, "boot.entering"),
            fromCache: true,
          });
          await new Promise((r) => window.setTimeout(r, 80));
          setBoot(null);
          setEntering(true);
          busyRef.current = false;
          setBusy(false);
          return;
        }

        setBoot({
          path,
          progress: 38,
          label: i18n(bootLoc, "boot.readWorkspace"),
          fromCache: false,
        });
        const core = await api.getRepoCore(path);
        applyCore(core);
        setBoot({
          path,
          progress: 68,
          label: i18n(bootLoc, "boot.loadHistory"),
          fromCache: false,
        });
        try {
          const extras = await api.getRepoExtras(path);
          setCommits(extras.commits);
          setStashes(extras.stashes);
          setTags(extras.tags);
          saveRepoCache(path, core, extras);
        } catch {
          saveRepoCache(path, core);
        }
        setBoot({
          path,
          progress: 92,
          label: i18n(bootLoc, "boot.layout"),
          fromCache: false,
        });
        repoPathRef.current = path;
        setRepoPath(path);
        setBoot({
          path,
          progress: 100,
          label: i18n(bootLoc, "boot.done"),
          fromCache: false,
        });
        await new Promise((r) => window.setTimeout(r, 80));
        setBoot(null);
        setEntering(true);
        busyRef.current = false;
        setBusy(false);
        if (pendingPublishRef.current) {
          const name = pendingPublishRef.current;
          pendingPublishRef.current = null;
          setPublishDraft({
            name,
            toGithub: false,
            toGitee: false,
            privateRepo: false,
          });
          setPublishDialog({ path, name });
        }
      } catch (e) {
        pendingPublishRef.current = null;
        setBoot(null);
        setError(failureLine(e));
        busyRef.current = false;
        setBusy(false);
      }
    },
    [
      accounts?.github.loggedIn,
      accounts?.gitee.loggedIn,
      applyCore,
      prefs.extraPaneEnabled,
      prefs.extraPaneOrder,
      prefs.defaultExtraPane,
      prefs.locale,
      prefs.rememberRecent,
      prefs.useRepoCache,
      refresh,
    ],
  );

  const closeRepoTab = useCallback(
    (path: string) => {
      const next = openRepos.filter((p) => p !== path);
      saveOpenRepos(next);
      setOpenRepos(next);
      if (repoPath !== path) return;
      const fallback = next[next.length - 1] ?? null;
      if (fallback) {
        void openFolder(fallback);
      } else {
        setRepoPath(null);
        setStatus(null);
      }
    },
    [openFolder, openRepos, repoPath],
  );

  /** Leave the current repo UI and return to the welcome page; keep open tabs. */
  const goHome = useCallback(() => {
    if (!repoPath) return;
    repoPathRef.current = null;
    setRepoPath(null);
    setStatus(null);
    setSelected(null);
    setDiff("");
    setMessage("");
    setBoot(null);
    setEntering(false);
    busyRef.current = false;
    setBusy(false);
    setError(null);
    setNotice(null);
  }, [repoPath]);

  const updatePrefs = useCallback((patch: Partial<AppPrefs>) => {
    setPrefs((prev) => {
      const merged = {
        ...prev,
        ...patch,
        permissions: patch.permissions
          ? { ...prev.permissions, ...patch.permissions }
          : prev.permissions,
        extraPaneEnabled: patch.extraPaneEnabled
          ? {
              ...prev.extraPaneEnabled,
              ...patch.extraPaneEnabled,
              terminal: true,
            }
          : prev.extraPaneEnabled,
        extraPaneOrder: patch.extraPaneOrder
          ? patch.extraPaneOrder
          : prev.extraPaneOrder,
      };
      if (patch.extraPaneEnabled || patch.extraPaneOrder) {
        merged.extraPaneOrder = partitionExtraPaneOrder(
          merged.extraPaneOrder,
          merged.extraPaneEnabled,
        );
        merged.defaultExtraPane = normalizeDefaultExtraPane(
          null,
          merged.extraPaneEnabled,
          merged.extraPaneOrder,
        );
      } else if (patch.defaultExtraPane) {
        merged.defaultExtraPane = normalizeDefaultExtraPane(
          null,
          merged.extraPaneEnabled,
          merged.extraPaneOrder,
        );
      }
      const {
        prefs: next,
        switchedToCustom,
        restoredCustom,
      } = reconcileThemeWallpaper(merged, patch, prev);
      // Wallpaper paths stay in prefs; presets just don't render them.
      savePrefs(next);
      applyPrefsToDocument(next);
      if (patch.permissions) {
        void api.saveFeaturePermissions(next.permissions).catch(() => {
          /* backend sync best-effort */
        });
      }
      if (switchedToCustom) {
        const loc = next.locale || "zh-CN";
        queueMicrotask(() =>
          setNotice(i18n(loc, "appearance.switchedToCustomForWp")),
        );
      } else if (restoredCustom) {
        const loc = next.locale || "zh-CN";
        queueMicrotask(() =>
          setNotice(i18n(loc, "appearance.restoredCustom")),
        );
      }
      return next;
    });
  }, []);

  // If settings turn off the current tab, fall back (do not run on programmatic setPane).
  useEffect(() => {
    setPane((cur) =>
      prefs.extraPaneEnabled[cur]
        ? cur
        : resolveFallbackPane(
            prefs.extraPaneEnabled,
            prefs.extraPaneOrder,
            prefs.defaultExtraPane,
          ),
    );
  }, [
    prefs.extraPaneEnabled,
    prefs.extraPaneOrder,
    prefs.defaultExtraPane,
  ]);

  useEffect(() => {
    void api.saveFeaturePermissions(prefs.permissions).catch(() => {
      /* ignore until backend ready */
    });
    // Sync once on mount so Rust gates match localStorage prefs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshWallpaperEngine = useCallback(async () => {
    setWeWpBusy(true);
    try {
      const list = await api.listWallpaperEngineWallpapers();
      setWeWallpapers(list);
      return list;
    } catch (e) {
      setWeWallpapers([]);
      setError(failureLine(e));
      return [];
    } finally {
      setWeWpBusy(false);
    }
  }, []);

  const openWallpaperEnginePicker = useCallback(
    async (slot: "load" | "terminal") => {
      setWePickerSlot(slot);
      const list = await refreshWallpaperEngine();
      if (list.length > 0) {
        setNotice(`已读取 Wallpaper Engine 壁纸 ${list.length} 项`);
      }
    },
    [refreshWallpaperEngine],
  );

  const applyWallpaperEngineItem = useCallback(
    async (
      item: {
        path: string;
        previewPath: string;
        projectDir: string;
        kind: string;
        label: string;
      },
      slot: "load" | "terminal",
    ) => {
      setWeApplyBusy(true);
      try {
        const preferMotion =
          slot === "load" &&
          (loadWpMode === "dynamic" || item.kind === "video");
        // Dynamic → real video only; static → landscape / extracted HD still (not blurry gif).
        const prepared = await api.prepareWallpaperEngineMedia(
          item.projectDir,
          preferMotion,
        );
        if (slot === "terminal") {
          // Terminal is still-only: prefer a still path, else preview.
          const src =
            prepared.kind === "video"
              ? prepared.previewPath || item.previewPath || prepared.path
              : prepared.path;
          const saved = await api.importWallpaper(src, "terminal");
          updatePrefs({
            terminalWallpaperPath: saved,
            terminalWallpaperKind: "image",
          });
          setNotice(`已设置终端壁纸「${prepared.label || item.label}」`);
          setWePickerSlot(null);
          return;
        }
        const saved = await api.importWallpaper(prepared.path, "load");
        // gif stays "image" so <img> can animate; video uses <video>.
        const kind = prepared.kind === "video" ? "video" : "image";
        updatePrefs({ wallpaperPath: saved, wallpaperKind: kind });
        setLoadWpMode(kind === "video" ? "dynamic" : "static");
        setNotice(
          kind === "video"
            ? `已设置动态壁纸「${prepared.label || item.label}」`
            : `已设置壁纸「${prepared.label || item.label}」`,
        );
        setWePickerSlot(null);
      } catch (e) {
        setError(failureLine(e));
      } finally {
        setWeApplyBusy(false);
      }
    },
    [updatePrefs, loadWpMode],
  );

  const pickFolder = useCallback(async () => {
    const selectedPath = await open({
      directory: true,
      multiple: false,
      title: "选择项目文件夹",
    });
    if (typeof selectedPath === "string") {
      await openFolder(selectedPath);
    }
  }, [openFolder]);

  const cloneRepo = useCallback(async () => {
    const draftClone = identityDraftRef.current?.clone?.trim() ?? "";
    const url = draftClone || cloneUrl.trim() || loadCloneUrl().trim();
    if (!url) {
      setError("请先在设置里填写克隆地址");
      openSettings("identity");
      return;
    }
    setCloneDialog({ url, branch: "", depth: "" });
  }, [cloneUrl, openSettings]);

  const confirmClone = useCallback(async () => {
    if (!cloneDialog) return;
    const url = cloneDialog.url.trim();
    if (!url) {
      setError("请填写克隆地址");
      return;
    }
    saveCloneUrl(url);
    setCloneUrl(url);
    const selectedPath = await open({
      directory: true,
      multiple: false,
      title: "选择空文件夹作为克隆目标",
    });
    if (typeof selectedPath !== "string") return;
    const branch = cloneDialog.branch.trim() || null;
    const depthRaw = Number(cloneDialog.depth.trim());
    const depth =
      Number.isFinite(depthRaw) && depthRaw > 0 ? Math.floor(depthRaw) : null;
    setCloneDialog(null);
    setBusy(true);
    setError(null);
    setNotice("正在克隆…");
    const mirrorPrefix = resolveGithubMirrorPrefix(prefs);
    const cloneUrlEffective = applyGithubMirror(url, mirrorPrefix);
    if (cloneUrlEffective !== url) {
      setNotice(`正在经镜像克隆…\n${cloneUrlEffective}`);
    }
    const cloneStarted = performance.now();
    try {
      const dest = await api.cloneRepo(cloneUrlEffective, selectedPath, {
        branch,
        depth,
      });
      const { recordTiming } = await import("./viz/networkTiming");
      recordTiming({
        kind: "clone",
        ms: Math.round(performance.now() - cloneStarted),
        at: Date.now(),
        label: "克隆",
      });
      setNotice("克隆完成");
      setShowSettings(false);
      await openFolder(dest);
    } catch (e) {
      setNotice(null);
      setError(failureLine(e));
      setBusy(false);
    }
  }, [cloneDialog, openFolder, prefs]);

  function remoteNameForPlatform(
    platform: "github" | "gitee",
  ): string | null {
    const named = remotes.find((r) => r.name === platform);
    if (named) return named.name;
    const byUrl = remotes.find((r) =>
      platform === "github"
        ? /github\.com/i.test(r.url)
        : /gitee\.com/i.test(r.url),
    );
    return byUrl?.name ?? null;
  }

  async function runMirrorPush() {
    if (!repoPath || !mirrorTarget || !mirrorSource) return;
    if (!ensureFeature("mirror")) return;
    if (!ensureFeature("push")) return;
    if (!ensureLoggedInForMirror()) return;
    const useActions = prefs.mirrorSyncMethod === "actions";
    const sourceRemote =
      remoteNameForPlatform(mirrorSource) ??
      (primaryHost === mirrorSource ? defaultRemoteName : mirrorSource);
    // GitHub → Gitee：只推 GitHub，由 forward workflow 同步
    if (useActions && mirrorDirection === "github-to-gitee") {
      void runAction(async () => {
        const status = await api.getActionsMirrorStatus(repoPath);
        if (!status.workflowExists) {
          throw new Error(
            "尚未安装 Actions 工作流。请到设置 → 行为，点「一键安装双向 Actions 镜像」。",
          );
        }
        const text = await api.push(
          repoPath,
          false,
          null,
          sourceRemote && sourceRemote !== defaultRemoteName
            ? sourceRemote
            : null,
        );
        return `${text}\n——\n已推送到 GitHub；Gitee 将由 Actions 自动同步。`;
      }, "正在推送（Actions 镜像）…");
      return;
    }
    // Gitee → GitHub：先推 Gitee，再触发 reverse workflow 从 Gitee 拉回 GitHub
    if (useActions && mirrorDirection === "gitee-to-github") {
    void runAction(async () => {
        const status = await api.getActionsMirrorStatus(repoPath);
        if (!status.reverseWorkflowExists) {
          throw new Error(
            "尚未安装反向镜像工作流。请到设置 → 行为，点「一键安装双向 Actions 镜像」。",
          );
        }
        const giteeRemote = remoteNameForPlatform("gitee") ?? "gitee";
        const pushText = await api.push(repoPath, false, null, giteeRemote);
        const triggerText = await api.triggerReverseActionsMirror(repoPath);
        return `${pushText}\n——\n${triggerText}`;
      }, i18n(prefs.locale || "zh-CN", "mirror.syncingActions"));
      return;
    }
    // 应用内：按设置方向先推源平台，再同步到目标平台（后端会确保目标 remote）
    void runAction(
      () =>
        api.push(
          repoPath,
          false,
          mirrorTarget,
          sourceRemote && sourceRemote !== defaultRemoteName
            ? sourceRemote
            : primaryHost === mirrorSource
              ? null
              : mirrorSource,
        ),
      mirrorDirection === "github-to-gitee"
        ? i18n(prefs.locale || "zh-CN", "mirror.syncingGhGe")
        : i18n(prefs.locale || "zh-CN", "mirror.syncingGeGh"),
    );
  }

  function saveIdentityAndRemote(draft: IdentityRemoteDraft) {
    const name = draft.name.trim();
    const email = draft.email.trim();
    const remote = normalizeRemoteUrl(draft.remote.trim());
    const clone = normalizeRemoteUrl(draft.clone.trim());

    saveCloneUrl(clone);
    setCloneUrl(clone);

    if (!repoPath) {
      setNotice(clone ? "已保存克隆地址" : null);
      return;
    }

    const wantIdentity = Boolean(name && email.includes("@"));
    const wantRemote = Boolean(remote);
    if (!wantIdentity && !wantRemote) {
      setNotice(clone ? "已保存克隆地址" : null);
      return;
    }

    void runAction(async () => {
      if (wantIdentity) {
        await api.setIdentity(repoPath, name, email, draft.saveGlobally);
        setIdentity({ name, email });
        setIdentitySaved(true);
      }
      if (wantRemote) {
        await api.saveRemote(repoPath, "origin", remote);
        setRemoteUrl(remote);
      }
    }, "正在保存身份与远程…");
  }

  function applyAccount(status: ProviderStatus) {
    const key = (status.provider === "gitee" ? "gitee" : "github") as AuthProvider;
    setAccounts((prev) =>
      prev
        ? { ...prev, [key]: status }
        : {
            github: key === "github" ? status : emptyProvider("github"),
            gitee: key === "gitee" ? status : emptyProvider("gitee"),
          },
    );
    setDrafts((prev) => ({
      ...prev,
      [key]: { ...prev[key], token: "" },
    }));
  }

  function emptyProvider(provider: AuthProvider): ProviderStatus {
    return {
      provider,
      loggedIn: false,
      login: "",
      name: "",
      avatarUrl: "",
      clientId: "",
      hasClientId: false,
      hasClientSecret: false,
      sessionExpired: false,
      accounts: [],
      oauthReady: false,
      usingBuiltinOauth: false,
    };
  }

  const stopDevicePoll = useCallback(() => {
    if (devicePollRef.current !== null) {
      window.clearTimeout(devicePollRef.current);
      devicePollRef.current = null;
    }
  }, []);

  const refreshSsh = useCallback(async () => {
    try {
      setSshStatus(await api.authSshStatus());
    } catch {
      /* SSH optional */
    }
  }, []);

  useEffect(() => {
    if (!showSettings) return;
    void refreshAccounts();
    if (settingsPage === "auth") void refreshSsh();
  }, [showSettings, settingsPage, refreshAccounts, refreshSsh]);

  useEffect(() => () => stopDevicePoll(), [stopDevicePoll]);

  function openSettings(page: SettingsPage = "auth") {
    setSettingsPage(page);
    setShowSettings(true);
  }

  function openSettingsAuth(provider?: AuthProvider) {
    if (provider) setAuthTab(provider);
    openSettings("auth");
  }

  /** Toast-only login gate: never auto-open settings or browser OAuth. */
  function promptPlatformLogin(
    provider: AuthProvider,
    action?: string,
  ): void {
    const label = provider === "github" ? "GitHub" : "Gitee";
    setError(action ? `${action}前请先` : `使用 ${label} 前请先`);
    setAuthHint(provider);
  }

  function requirePlatformLogin(
    provider: AuthProvider,
    action?: string,
  ): boolean {
    const loggedIn =
      provider === "github"
        ? Boolean(accounts?.github.loggedIn)
        : Boolean(accounts?.gitee.loggedIn);
    if (loggedIn) return true;
    promptPlatformLogin(provider, action);
    return false;
  }

  /** Block push until the matching GitHub/Gitee account is logged in. */
  function ensureLoggedInForPush(
    remoteName: string | null | undefined,
  ): boolean {
    const name =
      (remoteName && remoteName.trim()) ||
      defaultRemoteName ||
      remotes[0]?.name ||
      "";
    const url = remotes.find((r) => r.name === name)?.url ?? "";
    const provider = authProviderFromRemote(name, url);
    if (!provider) return true;
    return requirePlatformLogin(provider, `推送到 ${provider === "github" ? "GitHub" : "Gitee"}`);
  }

  function ensureLoggedInForMirror(): boolean {
    if (!mirrorTarget || !mirrorSource) return true;
    // Actions GitHub→Gitee：先推 GitHub
    if (
      prefs.mirrorSyncMethod === "actions" &&
      mirrorDirection === "github-to-gitee"
    ) {
      return requirePlatformLogin("github", "镜像同步（GitHub → Gitee）");
    }
    // Actions Gitee→GitHub：推 Gitee + 触发 GitHub workflow
    if (
      prefs.mirrorSyncMethod === "actions" &&
      mirrorDirection === "gitee-to-github"
    ) {
      if (!requirePlatformLogin("gitee", "镜像同步（Gitee → GitHub）")) {
        return false;
      }
      return requirePlatformLogin("github", "触发 Actions 反向镜像");
    }
    // 应用内同步：源与目标都需要登录
    if (!requirePlatformLogin(
      mirrorSource,
      `镜像同步（${mirrorSource === "github" ? "GitHub" : "Gitee"}）`,
    )) {
      return false;
    }
    return requirePlatformLogin(
      mirrorTarget,
      `镜像同步到 ${mirrorTarget === "github" ? "GitHub" : "Gitee"}`,
    );
  }

  /** App feature permission gate (Settings → 权限). */
  function ensureFeature(key: FeaturePermKey): boolean {
    if (prefs.permissions[key]) return true;
    const loc = prefs.locale || "zh-CN";
    const { title } = featurePermLabel(key, loc);
    setError(`${i18n(loc, "perm.denied")}：${title}`);
    setAuthHint(null);
    return false;
  }

  function updateDraft(
    provider: AuthProvider,
    patch: Partial<ProviderDraft>,
  ) {
    setDrafts((prev) => ({
      ...prev,
      [provider]: { ...prev[provider], ...patch },
    }));
  }

  async function loginWithGitManager(provider: AuthProvider) {
    setBusy(true);
    setError(null);
    setAuthHint(null);
    setNotice(
      provider === "github"
        ? "正在打开 Git 凭据管理器…"
        : "正在读取 Gitee 凭据（可能弹出输入框）…",
    );
    try {
      const status = await api.authManagerLogin(provider);
      applyAccount(status);
      setAddingAccount(false);
      setSessionWarnings((prev) =>
        prev.filter((p) => p !== (provider === "github" ? "GitHub" : "Gitee")),
      );
      setNotice(`已通过 Git 登录：${status.login}`);
    } catch (e) {
      setNotice(null);
      setError(failureLine(e));
      setAuthHint(provider);
    } finally {
      setBusy(false);
    }
  }

  async function loginWithBrowser(provider: AuthProvider) {
    const draft = drafts[provider];
    const clientId = draft.clientId.trim();
    const clientSecret = draft.clientSecret.trim();
    const ready =
      accounts?.[provider]?.oauthReady &&
      accounts[provider].hasClientSecret;
    if ((!clientId || !clientSecret) && !ready) {
      setError(
        "浏览器登录需要 Client ID 和 Client Secret（可在下方配置一次并保存）。设备码登录只需 Client ID。",
      );
      updateDraft(provider, { showOauth: true });
      return;
    }
    setBusy(true);
    setError(null);
    setAuthHint(null);
    setNotice("正在打开浏览器，请完成授权…");
    try {
      if (clientId && clientSecret) {
        await api.authSaveOauthConfig(provider, clientId, clientSecret);
      }
      const begin = await api.authStartBrowser(provider);
      await openUrl(begin.authUrl);
      setNotice("请在浏览器完成授权，返回本窗口等待…");
      const status = await api.authFinishBrowser(provider);
      applyAccount(status);
      setAddingAccount(false);
      setSessionWarnings((prev) =>
        prev.filter((p) => p !== (provider === "github" ? "GitHub" : "Gitee")),
      );
      setNotice(`已通过浏览器登录：${status.login}`);
    } catch (e) {
      setNotice(null);
      setError(failureLine(e));
      setAuthHint(provider);
    } finally {
      setBusy(false);
    }
  }

  async function loginWithDevice() {
    stopDevicePoll();
    setBusy(true);
    setError(null);
    setAuthHint(null);
    setDeviceStatus("");
    setNotice("正在申请 GitHub 设备码…");
    try {
      const draft = drafts.github;
      if (draft.clientId.trim()) {
        await api.authSaveOauthConfig(
          "github",
          draft.clientId.trim(),
          draft.clientSecret.trim(),
        );
      }
      const start = await api.authStartDevice();
      setDeviceFlow(start);
      setNotice(`请在浏览器打开 ${start.verificationUri}，输入代码 ${start.userCode}`);
      setDeviceStatus("等待授权…");
      setBusy(false);
      const poll = async (intervalSec: number) => {
        devicePollRef.current = window.setTimeout(async () => {
          try {
            const result = await api.authPollDevice(start.deviceCode);
            if (result.status === "success" && result.account) {
              stopDevicePoll();
              setDeviceFlow(null);
              setDeviceStatus("");
              applyAccount(result.account);
              setAddingAccount(false);
              setSessionWarnings((prev) => prev.filter((p) => p !== "GitHub"));
              setNotice(`已通过设备码登录：${result.account.login}`);
              return;
            }
            const nextInterval =
              result.status === "slow_down"
                ? intervalSec + 5
                : Math.max(intervalSec, start.interval);
            setDeviceStatus(result.message || "等待授权…");
            void poll(nextInterval);
          } catch (e) {
            stopDevicePoll();
            setDeviceFlow(null);
            setDeviceStatus("");
            setError(failureLine(e));
            setAuthHint("github");
          }
        }, intervalSec * 1000);
      };
      void poll(start.interval);
    } catch (e) {
      setNotice(null);
      setDeviceFlow(null);
      setError(failureLine(e));
      if (/Client ID/i.test(String(e))) {
        updateDraft("github", { showOauth: true });
      }
      setAuthHint("github");
      setBusy(false);
    }
  }

  async function switchAccount(provider: AuthProvider, accountId: string) {
    setBusy(true);
    setError(null);
    try {
      const status = await api.authSwitchAccount(provider, accountId);
      applyAccount(status);
      setAddingAccount(false);
      setNotice(`已切换到 ${status.login}`);
    } catch (e) {
      setError(failureLine(e));
    } finally {
      setBusy(false);
    }
  }

  async function loginWithToken(provider: AuthProvider, tokenOverride?: string) {
    const token = (tokenOverride ?? drafts[provider].token).trim();
    if (!token) return;
    setBusy(true);
    setError(null);
    setAuthHint(null);
    try {
      const status = await api.authLoginToken(provider, token);
      applyAccount(status);
      updateDraft(provider, { token: "" });
      setAddingAccount(false);
      setSessionWarnings((prev) =>
        prev.filter((p) => p !== (provider === "github" ? "GitHub" : "Gitee")),
      );
      setNotice(`已登录 ${status.login}`);
    } catch (e) {
      setError(failureLine(e));
      setAuthHint(provider);
    } finally {
      setBusy(false);
    }
  }

  async function logoutProvider(provider: AuthProvider) {
    const label = provider === "github" ? "GitHub" : "Gitee";
    const ok = await confirmAction(
      `退出 ${label}${accounts?.[provider]?.login ? `（${accounts[provider].login}）` : ""}？\n将清除本工具保存的全部 ${label} 登录信息，并尽量删除系统 Git / 凭据管理器中的对应条目。`,
      { title: "退出登录", danger: true, confirmLabel: "退出" },
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    setNotice(`正在退出 ${label}…`);
    try {
      const status = await api.authLogout(provider);
      applyAccount(status);
      setAccounts((prev) =>
        prev
          ? {
              ...prev,
              [provider]: status.loggedIn ? status : emptyProvider(provider),
            }
          : prev,
      );
      setAddingAccount(false);
      setSessionWarnings((prev) => prev.filter((p) => p !== label));
      setNotice(status.loggedIn ? `已切换，当前：${status.login}` : `已退出 ${label}`);
    } catch (e) {
      setNotice(null);
      setError(failureLine(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setBlameText(null);
    setConflictContent(null);
    if (!repoPath || !selected) {
      setDiff("");
      return;
    }
    let cancelled = false;
    setDiffLoading(true);
    api
      .getDiff(repoPath, selected.path, selected.staged)
      .then((text) => {
        if (!cancelled) setDiff(text);
      })
      .catch((e) => {
        if (!cancelled) {
          setDiff("");
          setError(failureLine(e));
        }
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, selected]);

  useEffect(() => {
    if (!repoPath || !selectedHash || pane !== "history") {
      return;
    }
    let cancelled = false;
    setPatchLoading(true);
    api
      .getCommitPatch(repoPath, selectedHash)
      .then((text) => {
        if (!cancelled) setCommitPatch(text);
      })
      .catch((e) => {
        if (!cancelled) {
          setCommitPatch("");
          setError(failureLine(e));
        }
      })
      .finally(() => {
        if (!cancelled) setPatchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, selectedHash, pane]);

  const staged = useMemo(
    () => status?.changes.filter((c) => c.staged && !c.untracked) ?? [],
    [status],
  );
  const unstaged = useMemo(
    () =>
      status?.changes.filter((c) => c.unstaged || c.untracked || c.conflicted) ??
      [],
    [status],
  );
  const conflictFiles = useMemo(
    () => status?.changes.filter((c) => c.conflicted) ?? [],
    [status],
  );
  const filterChanges = useCallback(
    (files: FileChange[]) => {
      let list = files;
      if (fileFilter === "conflict") {
        list = list.filter((f) => f.conflicted);
      } else if (fileFilter === "untracked") {
        list = list.filter((f) => f.untracked);
      }
      const q = fileQuery.trim().toLowerCase();
      if (q) {
        list = list.filter((f) => f.path.toLowerCase().includes(q));
      }
      return list;
    },
    [fileFilter, fileQuery],
  );
  const filteredUnstaged = useMemo(
    () => filterChanges(unstaged),
    [filterChanges, unstaged],
  );
  const filteredStaged = useMemo(
    () => filterChanges(staged),
    [filterChanges, staged],
  );
  const hasChanges = staged.length + unstaged.length > 0;
  const ahead = status?.ahead ?? 0;
  const behind = status?.behind ?? 0;
  const primaryHost = useMemo((): "github" | "gitee" | null => {
    const origin =
      remotes.find((r) => r.name === "origin") ?? remotes[0] ?? null;
    if (!origin) return null;
    const url = origin.url.toLowerCase();
    if (url.includes("github.com")) return "github";
    if (url.includes("gitee.com")) return "gitee";
    return null;
  }, [remotes]);
  const mirrorDirection = prefs.mirrorDirection;
  const mirrorSource =
    mirrorDirection === "github-to-gitee"
      ? ("github" as const)
      : ("gitee" as const);
  const mirrorTarget =
    mirrorDirection === "github-to-gitee"
      ? ("gitee" as const)
      : ("github" as const);
  const mirrorMenuLabel =
    mirrorDirection === "github-to-gitee"
      ? "镜像同步：GitHub → Gitee"
      : "镜像同步：Gitee → GitHub";
  const mirrorButtonLabel =
    mirrorDirection === "github-to-gitee"
      ? "镜像同步（→Gitee）"
      : "镜像同步（→GitHub）";
  const defaultRemoteName =
    remotes.find((r) => r.name === "origin")?.name ?? remotes[0]?.name ?? null;
  const activePushRemote = pushRemote ?? defaultRemoteName;

  const remotePushLabel = (remoteName: string, url: string) => {
    const platform = labelRemotePlatform(remoteName, url);
    if (platform === "其他远程") return `推送到 ${remoteName}`;
    return `推送到 ${platform}`;
  };

  const remoteBranchGroups = useMemo(() => {
    const urlOf = (remoteName: string) =>
      remotes.find((r) => r.name === remoteName)?.url ?? "";

    const byRemote = new Map<string, RemoteBranchInfo[]>();
    for (const rb of remoteBranches) {
      // Guard: some git versions expose odd short names; prefer explicit remote.
      const remoteName = (rb.remote || rb.name.split("/")[0] || "").trim();
      if (!remoteName) continue;
      const list = byRemote.get(remoteName) ?? [];
      list.push({ ...rb, remote: remoteName });
      byRemote.set(remoteName, list);
    }

    // Always list every configured remote (GitHub origin, Gitee, …),
    // even when its branches have not been fetched yet.
    const names: string[] = [];
    const pushName = (name: string) => {
      if (name && !names.includes(name)) names.push(name);
    };
    for (const r of remotes) pushName(r.name);
    for (const name of byRemote.keys()) pushName(name);

    const rank = (remoteName: string) => {
      const p = labelRemotePlatform(remoteName, urlOf(remoteName));
      if (p === "GitHub") return 0;
      if (p === "Gitee") return 1;
      return 2;
    };
    names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

    return names.map((remoteName) => {
      const url = urlOf(remoteName);
      const platform = labelRemotePlatform(remoteName, url);
      const items = (byRemote.get(remoteName) ?? [])
        .slice()
        .sort((a, b) => a.branch.localeCompare(b.branch));
      return {
        remoteName,
        url,
        platform,
        host: remoteHostHint(url),
        items,
      };
    });
  }, [remoteBranches, remotes]);

  useEffect(() => {
    if (!status) return;
    if (
      status.operation !== "merge" &&
      status.operation !== "cherry-pick" &&
      status.operation !== "rebase" &&
      status.operation !== "revert"
    ) {
      return;
    }
    if (conflictFiles.length === 0) return;
    setPane("diff");
    setSelected((cur) => {
      if (cur && conflictFiles.some((f) => f.path === cur.path)) return cur;
      return { path: conflictFiles[0].path, staged: false };
    });
  }, [status?.operation, conflictFiles]);

  useEffect(() => {
    if (!pushMenuOpen && !pullMenuOpen) return;
    const onPointer = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".tool-split")) return;
      setPushMenuOpen(false);
      setPullMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    return () => window.removeEventListener("mousedown", onPointer);
  }, [pushMenuOpen, pullMenuOpen]);

  useEffect(() => {
    if (!pushRemote) return;
    if (!remotes.some((r) => r.name === pushRemote)) {
      setPushRemote(null);
    }
  }, [remotes, pushRemote]);

  useEffect(() => {
    if (!repoPath) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = isEditableTarget(e.target);

      if (e.key === "F5") {
        e.preventDefault();
        void refresh(repoPath);
        return;
      }

      if (!mod) return;

      if (e.key === "Enter" && !e.shiftKey) {
        const msg = messageRef.current.trim();
        if (
          busyRef.current ||
          !msg ||
          staged.length === 0 ||
          !identitySaved
        ) {
          return;
        }
        e.preventDefault();
        void requestCommit("commit");
        return;
      }

      if (typing) return;

      if ((e.key === "r" || e.key === "R") && !e.shiftKey) {
        e.preventDefault();
        void refresh(repoPath);
      } else if ((e.key === "s" || e.key === "S") && !e.shiftKey) {
        if (unstaged.length === 0 || busyRef.current) return;
        e.preventDefault();
        void runAction(
          () => api.stageFiles(
            repoPath,
            unstaged.map((f) => f.path),
          ),
          "正在暂存…",
        );
      } else if ((e.key === "l" || e.key === "L") && e.shiftKey) {
        e.preventDefault();
        void runAction(
          () => api.pull(repoPath, false, pullMode === "rebase"),
          pullMode === "rebase" ? "正在变基拉取…" : "正在拉取…",
          { retry: { type: "pull", rebase: pullMode === "rebase" } },
        );
      } else if ((e.key === "p" || e.key === "P") && e.shiftKey) {
        e.preventDefault();
        if (pushMode === "mirror" && mirrorTarget) {
          void runMirrorPush();
        } else {
          if (!ensureFeature("push")) return;
          if (!ensureLoggedInForPush(activePushRemote)) return;
          void runAction(
            () => api.push(repoPath, false, null, activePushRemote),
            activePushRemote && activePushRemote !== defaultRemoteName
              ? `正在推送到 ${activePushRemote}…`
              : "正在推送…",
            { retry: { type: "push", remote: activePushRemote } },
          );
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    repoPath,
    refresh,
    staged.length,
    unstaged,
    identitySaved,
    pushMode,
    pullMode,
    mirrorTarget,
    prefs.mirrorSyncMethod,
    primaryHost,
    activePushRemote,
    defaultRemoteName,
  ]);

  const { runAction } = useRepoActions({
    repoPath,
    repoPathRef,
    busyRef,
    syncProgressActive,
    applyCore,
    refresh,
    setBusy,
    setError,
    setAuthHint: (show) => {
      if (!show) {
        setAuthHint(null);
        return;
      }
      setAuthHint(primaryHost === "gitee" ? "gitee" : "github");
    },
    setNotice,
    setSyncProgress,
    setSyncDialog,
    setCommits,
    setStashes,
    setTags,
  });

  async function loadFileHistory(file: string) {
    if (!repoPath) return;
    await runAction(async () => {
      const list = await api.getFileCommits(repoPath, file, 80);
      setFileHistoryPath(file);
      setFileHistoryCommits(list);
      setPane("history");
      setSelectedHash(list[0]?.hash ?? null);
      return list.length > 0
        ? `已加载「${file}」的 ${list.length} 条历史`
        : `「${file}」没有提交历史`;
    }, "正在加载文件历史…");
  }

  async function requestCommit(mode: "commit" | "amend") {
    if (!repoPath) return;
    if (busyRef.current) {
      setNotice("当前有操作进行中，请稍候再试（顶部进度条表示进行状态）");
      return;
    }
    if (!identitySaved) {
      openSettings("identity");
      return;
    }
    const msg = messageRef.current.trim();
    if (mode === "commit") {
      if (!msg || staged.length === 0) return;
    }

    setError(null);
    setNotice(null);
    // Soft lock + slim progress bar while scanning staged blobs (UI stays clickable).
    busyRef.current = true;
    setSyncProgress({
      label: "检查大文件",
      percent: 12,
      detail: "扫描暂存区",
    });
    try {
      const files = await api.listStagedLargeFiles(
        repoPath,
        LARGE_FILE_LIMIT_BYTES,
      );
      setSyncProgress({
        label: "检查大文件",
        percent: 100,
        detail: "完成",
      });
      if (files.length > 0) {
        const exclude: Record<string, boolean> = {};
        for (const f of files) exclude[f.path] = true;
        setLargeCommit({ mode, message: msg, files, exclude });
        busyRef.current = false;
        setSyncProgress(null);
        return;
      }
    } catch (e) {
      busyRef.current = false;
      setSyncProgress(null);
      setError(failureLine(e));
      return;
    }

    busyRef.current = false;
    setSyncProgress(null);
    void runAction(
      async () => {
        if (mode === "amend") {
          await api.amendCommit(repoPath, messageRef.current);
        } else {
          await api.createCommit(repoPath, msg);
        }
        setMessage("");
        setSelected(null);
      },
      mode === "amend" ? "正在修改上次提交…" : "正在提交…",
    );
  }

  async function confirmLargeCommit() {
    if (!largeCommit || !repoPath) return;
    const { mode, message: msg, files, exclude } = largeCommit;
    const toExclude = files.filter((f) => exclude[f.path]).map((f) => f.path);
    setLargeCommit(null);

    void runAction(
      async () => {
        if (toExclude.length > 0) {
          await api.unstageFiles(repoPath, toExclude);
        }
        if (mode === "commit") {
          const core = await api.getRepoCore(repoPath);
          const left = core.status.changes.filter(
            (c) => c.staged && !c.untracked,
          );
          if (left.length === 0) {
            throw new Error(
              "排除大文件后没有可提交的改动了。请暂存其他文件，或取消排除部分大文件。",
            );
          }
        }
        if (mode === "amend") {
          await api.amendCommit(repoPath, msg);
        } else {
          await api.createCommit(repoPath, msg);
        }
        setMessage("");
        setSelected(null);
      },
      mode === "amend" ? "正在修改上次提交…" : "正在提交…",
    );
  }

  function renderRebaseInteractiveDialog() {
    if (!rebaseInteractive || !repoPath) return null;
    const { onto, rows } = rebaseInteractive;
    const path = repoPath;
    return (
      <RebaseInteractiveModal
        onto={onto}
        rows={rows}
        busy={busy}
        onChange={(next) =>
          setRebaseInteractive((prev) =>
            prev ? { ...prev, rows: next } : prev,
          )
        }
        onCancel={() => setRebaseInteractive(null)}
        onConfirm={() => {
          withConfirm(
            `开始交互变基到「${onto}」？\n历史可能被改写；若已推送，之后可能需要强制推送。`,
            () => {
              void runAction(async () => {
                const text = await api.branchRebaseInteractive(
                  path,
                  onto,
                  rows.map((r) => ({
                    action: r.action,
                    hash: r.hash,
                    subject: r.subject,
                  })),
                );
                setRebaseInteractive(null);
                return text || "交互变基完成";
              }, "正在交互变基…");
            },
          );
        }}
      />
    );
  }

  const floatingToasts = (
    <>
      <UpdateChangelogPanel
        open={changelogOpen}
        notes={changelogNotes}
        locale={prefs.locale || "zh-CN"}
        onClose={() => setChangelogOpen(false)}
      />
      <FloatingToasts
        notice={notice}
        noticeSticky={noticeSticky}
        error={error}
        authHint={authHint}
        onDismissNotice={() => setNotice(null)}
        onDismissError={() => {
          setError(null);
          setAuthHint(null);
        }}
        onOpenAuth={openSettingsAuth}
      />
    </>
  );

  if (!repoPath) {
    return (
      <>
        {floatingToasts}
        <WindowChrome
          overlay={
            Boolean(wallpaperUrl) ||
            Boolean(boot) ||
            isSkinnedTheme(prefs.themeStyle)
          }
          version={appVersion}
          locale={prefs.locale || "zh-CN"}
          themeStyle={prefs.themeStyle}
          updateAvailable={Boolean(
            updateInfo?.updateAvailable &&
              updateInfo.latestVersion !== dismissedUpdateTag,
          )}
          updateBusy={updateBusy}
          onCheckUpdate={() => void checkForUpdate(false)}
          onUpdateClick={() => openSettings("about")}
        />
        {boot && (
          <LoadingScreen
            folderName={folderName(boot.path)}
            progress={boot.progress}
            label={boot.label}
            fromCache={boot.fromCache}
            locale={prefs.locale || "zh-CN"}
            wallpaperUrl={wallpaperUrl}
            wallpaperKind={prefs.wallpaperKind}
            themeStyle={prefs.themeStyle}
          />
        )}
        <div className={`welcome ${wallpaperUrl ? "has-wallpaper" : ""}`}>
          {wallpaperUrl && (
            <div className="welcome-wallpaper" aria-hidden>
              {prefs.wallpaperKind === "video" ? (
                <video
                  className="welcome-media"
                  src={wallpaperUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                />
              ) : (
                <img className="welcome-media" src={wallpaperUrl} alt="" />
              )}
              <div className="welcome-scrim" />
            </div>
          )}
        <div className="welcome-card">
          <ThemeBrandIcon
            styleId={prefs.themeStyle}
            size={72}
            className="brand-mark"
          />
          <h1>青枝</h1>
          <p className="muted">
            {i18n(prefs.locale || "zh-CN", "welcome.tagline")}
          </p>
          {gitInfo ? (
            <p className="git-meta">
              {gitInfo.version}
              <br />
              <span className="muted small">{gitInfo.path}</span>
            </p>
          ) : (
            <p className="muted">
              {i18n(prefs.locale || "zh-CN", "welcome.detectingGit")}
            </p>
          )}
          <div className="welcome-actions">
            <button type="button" className="primary" onClick={pickFolder} disabled={busy || !gitInfo}>
              {i18n(prefs.locale || "zh-CN", "welcome.open")}
            </button>
            <button type="button" onClick={() => openSettings()} disabled={busy}>
              {i18n(prefs.locale || "zh-CN", "welcome.settings")}
            </button>
            <ThemeToolbarMenu
              themeStyle={prefs.themeStyle}
              locale={prefs.locale || "zh-CN"}
              disabled={busy}
              align="left"
              onSelect={(id: ThemeStyleId) => {
                updatePrefs({ themeStyle: id });
              }}
              onOpenAppearance={() => openSettings("appearance")}
            />
            <button type="button" onClick={() => setShowHelp(true)} disabled={busy}>
              {i18n(prefs.locale || "zh-CN", "welcome.help")}
            </button>
            <button type="button" onClick={() => openSettings("about")} disabled={busy}>
              {i18n(prefs.locale || "zh-CN", "nav.about")}
            </button>
            <button type="button" onClick={() => void cloneRepo()} disabled={busy || !gitInfo}>
              {i18n(prefs.locale || "zh-CN", "welcome.clone")}
            </button>
          </div>
          {recent.length > 0 && (
            <div className="recent">
              <div className="recent-header">
              <h2>{i18n(prefs.locale || "zh-CN", "welcome.recent")}</h2>
                <div className="row-actions">
                  {Object.values(recentExists).some((ok) => ok === false) && (
                    <button
                      type="button"
                      className="linkish"
                      disabled={busy}
                      onClick={() => {
                        const keep = recent.filter((p) => recentExists[p] !== false);
                        setRecent(pruneRecent(keep));
                      }}
                    >
                      {i18n(prefs.locale || "zh-CN", "welcome.pruneMissing")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="linkish"
                    disabled={busy}
                    onClick={() =>
                      withConfirm("清空全部最近打开记录？", () => {
                        setRecent(clearRecent());
                      })
                    }
                  >
                    {i18n(prefs.locale || "zh-CN", "welcome.clearRecent")}
                  </button>
                </div>
              </div>
              <ul>
                {recent.map((p) => {
                  const missing = recentExists[p] === false;
                  return (
                    <li key={p} className={missing ? "missing" : undefined}>
                      <button
                        type="button"
                        className="recent-open"
                        onClick={() => {
                          if (missing) {
                            setError(`路径不存在：${p}`);
                            return;
                          }
                          void openFolder(p);
                        }}
                        disabled={busy}
                        title={missing ? "路径已失效" : p}
                      >
                        <span className="recent-path">{p}</span>
                        {missing ? (
                          <span className="recent-badge">
                            {i18n(prefs.locale || "zh-CN", "welcome.missing")}
                          </span>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        className="recent-remove"
                        disabled={busy}
                        title={i18n(prefs.locale || "zh-CN", "welcome.removeRecent")}
                        aria-label={i18n(prefs.locale || "zh-CN", "welcome.removeRecent")}
                        onClick={() => setRecent(removeRecent(p))}
                      >
                        ×
                    </button>
                  </li>
                  );
                })}
              </ul>
            </div>
          )}
          {((updateInfo?.updateAvailable &&
            updateInfo.tagName !== dismissedUpdateTag) ||
            updateProgress) && (
            <div className="update-banner" role="status">
              <div className="update-banner-text">
                {updateProgress
                  ? updateProgress.label
                  : (
                    <>
                      发现新版本 <strong>v{updateInfo!.latestVersion}</strong>
                      {updateInfo!.channel === "installer" || !updateInfo!.channel
                        ? ""
                        : `（${updateChannelLabel(updateInfo!.channel)}）`}
                    </>
                  )}
              </div>
              <div className="update-banner-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={updateBusy || busy}
                  onClick={() => void downloadAndInstallUpdate()}
                >
                  {updateActionLabel(updateInfo?.channel, updateBusy)}
                </button>
                <button type="button" onClick={() => openSettings("about")}>
                  关于
                </button>
              </div>
              {updateProgress && (
                <div className="about-progress update-banner-progress">
                  <div className="about-progress-head">
                    <span>下载进度</span>
                    <span>{updateProgress.percent}%</span>
                  </div>
                  <div className="about-progress-bar">
                    <i style={{ width: `${updateProgress.percent}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="welcome-terminal">
            <Terminal
              text={terminal}
              locale={prefs.locale || "zh-CN"}
              onClear={() => setTerminal("")}
              wallpaperUrl={terminalWallpaperUrl}
              wallpaperKind={prefs.terminalWallpaperKind}
              wallpaperScrim={prefs.terminalWallpaperScrim}
            />
          </div>
        </div>
        {showSettings && renderSettings()}
        {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
        {/* about moved into settings */}
      </div>
      </>
    );
  }

  function renderSettings() {
    const loc = prefs.locale || "zh-CN";
    const navItems: { id: SettingsPage; title: string; desc: string }[] = [
      { id: "auth", title: i18n(loc, "nav.auth"), desc: i18n(loc, "nav.auth.desc") },
      { id: "identity", title: i18n(loc, "nav.identity"), desc: i18n(loc, "nav.identity.desc") },
      { id: "appearance", title: i18n(loc, "nav.appearance"), desc: i18n(loc, "nav.appearance.desc") },
      { id: "behavior", title: i18n(loc, "nav.behavior"), desc: i18n(loc, "nav.behavior.desc") },
      { id: "layout", title: i18n(loc, "nav.layout"), desc: i18n(loc, "nav.layout.desc") },
      {
        id: "permissions",
        title: i18n(loc, "nav.permissions"),
        desc: i18n(loc, "nav.permissions.desc"),
      },
      {
        id: "platformPerms",
        title: i18n(loc, "nav.platformPerms"),
        desc: i18n(loc, "nav.platformPerms.desc"),
      },
      { id: "language", title: i18n(loc, "nav.language"), desc: i18n(loc, "nav.language.desc") },
      { id: "network", title: i18n(loc, "nav.network"), desc: i18n(loc, "nav.network.desc") },
      { id: "reset", title: i18n(loc, "nav.reset"), desc: i18n(loc, "nav.reset.desc") },
      { id: "about", title: i18n(loc, "nav.about"), desc: i18n(loc, "nav.about.desc") },
    ];
    const authLogged =
      (accounts?.github.loggedIn ? 1 : 0) + (accounts?.gitee.loggedIn ? 1 : 0);

    return (
      <div className="modal-mask settings-mask" onClick={() => setShowSettings(false)}>
        <div
          className={`modal settings-modal settings-shell settings-shell-fullscreen${
            prefs.themeStyle === "custom" && wallpaperUrl
              ? " has-settings-wallpaper"
              : ""
          }`}
          onClick={(event) => event.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label={i18n(loc, "settings.title")}
        >
          <header className="settings-shell-head">
            <div>
              <h3>{i18n(loc, "settings.title")}</h3>
              <p className="muted small">{i18n(loc, "settings.subtitle")}</p>
            </div>
            <button
              type="button"
              className="settings-close"
              onClick={() => setShowSettings(false)}
              aria-label={i18n(loc, "settings.close")}
            >
              {i18n(loc, "settings.close")}
            </button>
          </header>

          <div className="settings-shell-body">
            <nav className="settings-nav" aria-label={i18n(loc, "settings.title")}>
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-nav-item${
                    settingsPage === item.id ? " is-active" : ""
                  }`}
                  onClick={() => setSettingsPage(item.id)}
                >
                  <span className="settings-nav-title">
                    {item.title}
                    {item.id === "auth" && authLogged > 0 && (
                      <span className="settings-nav-badge">{authLogged}</span>
                    )}
                    {item.id === "auth" && sessionWarnings.length > 0 && (
                      <span className="settings-nav-badge is-warn">!</span>
                    )}
                  </span>
                  <span className="settings-nav-desc">{item.desc}</span>
                </button>
              ))}
            </nav>

            <div className="settings-pane">
              {settingsPage === "appearance" && (
                <SettingsAppearancePage
                  locale={loc}
                  prefs={prefs}
                  updatePrefs={updatePrefs}
                  busy={busy}
                  weWpBusy={weWpBusy}
                  wePickerSlot={wePickerSlot}
                  loadWpMode={loadWpMode}
                  setLoadWpMode={setLoadWpMode}
                  wallpaperUrl={wallpaperUrl}
                  terminalWallpaperUrl={terminalWallpaperUrl}
                  openWallpaperEnginePicker={openWallpaperEnginePicker}
                  setNotice={setNotice}
                  setError={setError}
                />
              )}

              {settingsPage === "behavior" && (
                <SettingsBehaviorPage
                  locale={loc}
                  prefs={prefs}
                  updatePrefs={updatePrefs}
                  busy={busy}
                  repoPath={repoPath}
                  mirrorInstalls={mirrorInstalls}
                  mirrorListBusy={mirrorListBusy}
                  mirrorProgress={mirrorProgress}
                  releaseTarget={releaseTarget}
                  releaseGiteeTarget={releaseGiteeTarget}
                  updateRepoOwner={UPDATE_REPO_OWNER}
                  updateRepoName={UPDATE_REPO_NAME}
                  onClearCache={() => {
                        clearRepoCache();
                        setNotice("已清空仓库缓存");
                      }}
                  onInstallMirror={() => {
                          if (!repoPath) return;
                          if (!ensureFeature("mirror")) return;
                          if (
                            !requirePlatformLogin(
                              "github",
                              "安装 GitHub Actions 镜像",
                            )
                          )
                            return;
                          if (
                            !requirePlatformLogin(
                              "gitee",
                              "安装 GitHub Actions 镜像",
                            )
                          )
                            return;
                          setMirrorProgress({ percent: 2, label: "准备安装…" });
                  void runAction(async () => {
                            try {
                              const result = await api.setupActionsMirror(
                                repoPath,
                                true,
                              );
                              if (
                                result.secretsUrl &&
                                !result.secretConfigured
                              ) {
                                void openUrl(result.secretsUrl);
                              }
                              updatePrefs({ mirrorSyncMethod: "actions" });
                              const id = mirrorInstallId(
                                result.githubOwner,
                                result.githubRepo,
                              );
                              const record: MirrorInstallRecord = {
                                id,
                                repoPath,
                                githubOwner: result.githubOwner,
                                githubRepo: result.githubRepo,
                                giteeFullName: result.giteeFullName,
                                giteeUrl: result.giteeUrl,
                                installedAt: Date.now(),
                                connection: result.secretConfigured
                                  ? "ok"
                                  : "warn",
                                connectionDetail: result.secretConfigured
                                  ? "已安装（Secrets 已写入）"
                                  : "已安装（Secrets 未自动写入）",
                                lastCheckedAt: Date.now(),
                              };
                              setMirrorInstalls((prev) => {
                                const next = upsertMirrorInstall(prev, record);
                                saveMirrorInstalls(next);
                                return next;
                              });
                              return result.message;
                            } finally {
                              window.setTimeout(
                                () => setMirrorProgress(null),
                                800,
                              );
                            }
                          }, "正在一键安装双向 Actions 镜像…");
                        }}
                  onVerifyAll={() => {
                          if (!repoPath) return;
                          setMirrorListBusy(true);
                          setMirrorProgress({
                            percent: 5,
                            label: "检查全部安装…",
                          });
                          void (async () => {
                            try {
                              const health =
                                await api.verifyActionsMirror(repoPath);
                              const id = mirrorInstallId(
                                health.githubOwner,
                                health.githubRepo,
                              );
                              setMirrorInstalls((prev) => {
                                const next = prev.map((item) => {
                                  if (item.id !== id && item.repoPath !== repoPath)
                                    return item;
                                  return {
                                    ...item,
                                    giteeFullName:
                                      health.giteeFullName || item.giteeFullName,
                                    connection:
                                      health.level === "ok"
                                        ? ("ok" as const)
                                        : health.level === "warn"
                                          ? ("warn" as const)
                                          : ("error" as const),
                                    connectionDetail: health.detail,
                                    lastCheckedAt: Date.now(),
                                  };
                                });
                                if (
                                  !next.some((x) => x.id === id) &&
                                  (health.forwardLocal || health.reverseLocal)
                                ) {
                                  next.unshift({
                                    id,
                                    repoPath,
                                    githubOwner: health.githubOwner,
                                    githubRepo: health.githubRepo,
                                    giteeFullName: health.giteeFullName,
                                    giteeUrl: "",
                                    installedAt: Date.now(),
                                    connection:
                                      health.level === "ok"
                                        ? "ok"
                                        : health.level === "warn"
                                          ? "warn"
                                          : "error",
                                    connectionDetail: health.detail,
                                    lastCheckedAt: Date.now(),
                                  });
                                }
                                saveMirrorInstalls(next);
                                return next;
                              });
                              setNotice(
                                health.level === "ok"
                                  ? `连接正常：${health.detail}`
                                  : health.level === "warn"
                                    ? `待完善：${health.detail}`
                                    : `存在异常：${health.detail}`,
                              );
                            } catch (e) {
                              setError(failureLine(e));
                            } finally {
                              setMirrorListBusy(false);
                              setMirrorProgress(null);
                            }
                          })();
                        }}
                  onVerifyItem={(item) => {
                                      if (!repoPath) return;
                                      setMirrorListBusy(true);
                                      setMirrorProgress({
                                        percent: 5,
                                        label: `检查 ${item.githubOwner}/${item.githubRepo}…`,
                                      });
                                      void (async () => {
                                        try {
                                          const health =
                          await api.verifyActionsMirror(repoPath);
                                          setMirrorInstalls((prev) => {
                                            const next = prev.map((x) =>
                                              x.id === item.id
                                                ? {
                                                    ...x,
                                                    giteeFullName:
                                                      health.giteeFullName ||
                                                      x.giteeFullName,
                                                    connection:
                                                      health.level === "ok"
                                                        ? ("ok" as const)
                                                        : health.level === "warn"
                                                          ? ("warn" as const)
                                                          : ("error" as const),
                                  connectionDetail: health.detail,
                                                    lastCheckedAt: Date.now(),
                                                  }
                                                : x,
                                            );
                                            saveMirrorInstalls(next);
                                            return next;
                                          });
                                          setNotice(
                                            health.level === "ok"
                                              ? `连接正常：${health.detail}`
                                              : health.level === "warn"
                                                ? `待完善：${health.detail}`
                                                : `存在异常：${health.detail}`,
                                          );
                                        } catch (e) {
                                          setMirrorInstalls((prev) => {
                                            const next = prev.map((x) =>
                                              x.id === item.id
                                                ? {
                                                    ...x,
                                                    connection: "error" as const,
                                  connectionDetail: failureLine(e),
                                                    lastCheckedAt: Date.now(),
                                                  }
                                                : x,
                                            );
                                            saveMirrorInstalls(next);
                                            return next;
                                          });
                                          setError(failureLine(e));
                                        } finally {
                                          setMirrorListBusy(false);
                                          setMirrorProgress(null);
                                        }
                                      })();
                                    }}
                  onRemoveItem={(item) => {
                                      void (async () => {
                                        const ok = await confirmAction(
                                          `删除「${item.githubOwner}/${item.githubRepo}」的双向 Actions 镜像？\n会删除本地 workflow 并尽量推送到 GitHub；列表记录也会移除。`,
                                          {
                                            title: "删除镜像安装",
                                            danger: true,
                                            confirmLabel: "删除",
                                          },
                                        );
                                        if (!ok) return;
                                        const canRemoveFiles =
                                          Boolean(repoPath) &&
                        (!item.repoPath || item.repoPath === repoPath);
                      if (canRemoveFiles && !ensureFeature("mirror")) return;
                                        if (
                                          canRemoveFiles &&
                                          !requirePlatformLogin(
                                            "github",
                                            "删除 Actions 镜像",
                                          )
                                        )
                                          return;
                                        setMirrorListBusy(true);
                                        setMirrorProgress({
                                          percent: 5,
                                          label: "正在删除…",
                                        });
                                        try {
                                          if (canRemoveFiles && repoPath) {
                          const msg = await api.removeActionsMirror(
                                                repoPath,
                                                true,
                                              );
                                            setNotice(msg);
                                          } else {
                                            setNotice(
                                              "已从列表移除（当前未打开对应仓库，未删磁盘文件）",
                                            );
                                          }
                                          setMirrorInstalls((prev) => {
                          const next = removeMirrorInstall(prev, item.id);
                                            saveMirrorInstalls(next);
                                            return next;
                                          });
                                        } catch (e) {
                                          setError(failureLine(e));
                                        } finally {
                                          setMirrorListBusy(false);
                                          setMirrorProgress(null);
                                        }
                                      })();
                                    }}
                />
              )}

              {settingsPage === "layout" && (
                <SettingsLayoutPage
                    locale={loc}
                    order={prefs.extraPaneOrder}
                    enabled={prefs.extraPaneEnabled}
                    onChange={(patch) => updatePrefs(patch)}
                  />
              )}

              {settingsPage === "permissions" && (
                <SettingsPermissionsPage
                  prefs={prefs}
                  locale={loc}
                  updatePrefs={updatePrefs}
                />
              )}

              {settingsPage === "platformPerms" && (
                <SettingsPlatformPermsPage locale={loc} />
              )}

              {settingsPage === "language" && (
                <SettingsLanguagePage
                  prefs={prefs}
                  locale={loc}
                  updatePrefs={updatePrefs}
                  setNotice={setNotice}
                />
              )}

              {settingsPage === "network" && (
                <SettingsNetworkPage
                  prefs={prefs}
                  locale={loc}
                  updatePrefs={updatePrefs}
                  setNotice={setNotice}
                  setError={setError}
                  busy={busy}
                />
              )}

              {settingsPage === "reset" && (
                <SettingsResetPage
                  locale={loc}
                  updatePrefs={updatePrefs}
                  setNotice={setNotice}
                  onDeleteData={async () => {
                    try {
                      await api.clearAppWallpaperFiles();
                    } catch {
                      /* ignore */
                    }
                    clearAllLocalAppData();
                    clearRepoCache();
                    setRecent(clearRecent());
                    setOpenRepos([]);
                    setCloneUrl("");
                    const next = {
                      ...DEFAULT_PREFS,
                      enabledLocales: [...DEFAULT_PREFS.enabledLocales],
                      permissions: { ...DEFAULT_PREFS.permissions },
                      extraPaneOrder: [...DEFAULT_PREFS.extraPaneOrder],
                      extraPaneEnabled: { ...DEFAULT_PREFS.extraPaneEnabled },
                      defaultExtraPane: DEFAULT_PREFS.defaultExtraPane,
                    };
                    savePrefs(next);
                    setPrefs(next);
                    applyPrefsToDocument(next);
                    void api.saveFeaturePermissions(next.permissions).catch(() => {});
                  }}
                />
              )}

              {settingsPage === "about" && (
                <SettingsAboutPage
                  locale={loc}
                  appVersion={appVersion}
                  updateRepoOwner={UPDATE_REPO_OWNER}
                  updateRepoName={UPDATE_REPO_NAME}
                  updateInfo={updateInfo}
                  updateBusy={updateBusy}
                  updateProgress={updateProgress}
                  busy={busy}
                  checkForUpdate={checkForUpdate}
                  downloadAndInstallUpdate={downloadAndInstallUpdate}
                  onViewChangelog={() => openChangelog()}
                  setNotice={setNotice}
                />
              )}

              {settingsPage === "auth" && (
                <SettingsAuthPage
                  locale={loc}
                  accounts={accounts}
                  authTab={authTab}
                  setAuthTab={setAuthTab}
                  drafts={drafts}
                  updateDraft={updateDraft}
                  busy={busy}
                  setBusy={setBusy}
                  addingAccount={addingAccount}
                  setAddingAccount={setAddingAccount}
                  deviceFlow={deviceFlow}
                  setDeviceFlow={setDeviceFlow}
                  deviceStatus={deviceStatus}
                  setDeviceStatus={setDeviceStatus}
                  sshStatus={sshStatus}
                  setSshStatus={setSshStatus}
                  sshFeedback={sshFeedback}
                  setSshFeedback={setSshFeedback}
                  sessionWarnings={sessionWarnings}
                  authSectionRef={authSectionRef}
                  applyAccount={applyAccount}
                  stopDevicePoll={stopDevicePoll}
                  refreshSsh={refreshSsh}
                  loginWithGitManager={loginWithGitManager}
                  loginWithBrowser={loginWithBrowser}
                  loginWithDevice={loginWithDevice}
                  loginWithToken={loginWithToken}
                  logoutProvider={logoutProvider}
                  switchAccount={switchAccount}
                  setNotice={setNotice}
                  setError={setError}
                />
              )}

              {settingsPage === "identity" && (
                <IdentityRemotePane
                  key={repoPath ?? "no-repo"}
                  locale={loc}
                  repoPath={repoPath}
                  remotesCount={remotes.length}
                  remotes={remotes}
                  initialName={identity.name}
                  initialEmail={identity.email}
                  initialRemote={remoteUrl}
                  initialClone={cloneUrl}
                  saveGlobally={saveGlobally}
                  busy={busy}
                  onSaveGloballyChange={setSaveGlobally}
                  onRemoveRemote={(name) => {
                    withConfirm(`删除远程「${name}」？`, () => {
                      void runAction(
                        () => api.removeRemote(repoPath!, name),
                        "正在删除远程…",
                      );
                    });
                  }}
                  onAddRemote={(name, url) => {
                    void runAction(
                      () => api.saveRemote(repoPath!, name, url),
                      "正在添加远程…",
                    );
                  }}
                  onDraftChange={onIdentityDraftChange}
                  onSave={saveIdentityAndRemote}
                />
              )}

        </div>
          </div>
        </div>
        {wePickerSlot && (
          <WallpaperEnginePicker
            slot={wePickerSlot}
            items={weWallpapers}
            loadWpMode={loadWpMode}
            busy={busy}
            listingBusy={weWpBusy}
            applyBusy={weApplyBusy}
            onClose={() => setWePickerSlot(null)}
            onRefresh={() => void refreshWallpaperEngine()}
            onSelect={(item) =>
              void applyWallpaperEngineItem(item, wePickerSlot)
            }
          />
        )}
      </div>
    );
  }

  const loc = prefs.locale || "zh-CN";

  return (
    <>
      {floatingToasts}
      <WindowChrome
        overlay={Boolean(
          boot && (wallpaperUrl || isSkinnedTheme(prefs.themeStyle)),
        )}
        version={appVersion}
        locale={prefs.locale || "zh-CN"}
        themeStyle={prefs.themeStyle}
        updateAvailable={Boolean(
          updateInfo?.updateAvailable &&
            updateInfo.latestVersion !== dismissedUpdateTag,
        )}
        updateBusy={updateBusy}
        onCheckUpdate={() => void checkForUpdate(false)}
        onUpdateClick={() => openSettings("about")}
      />
      {boot && (
        <LoadingScreen
          folderName={folderName(boot.path)}
          progress={boot.progress}
          label={boot.label}
          fromCache={boot.fromCache}
          locale={prefs.locale || "zh-CN"}
          wallpaperUrl={wallpaperUrl}
          wallpaperKind={prefs.wallpaperKind}
          themeStyle={prefs.themeStyle}
        />
      )}
      <div className={`app${entering ? " app-enter" : ""}`}>
      <header className="toolbar">
        <div className="toolbar-left">
          <button
            type="button"
            onClick={pickFolder}
            disabled={busy}
            title={i18n(loc, "toolbar.openTitle")}
          >
            {i18n(loc, "toolbar.open")}…
          </button>
          <button
            type="button"
            onClick={() => refresh(repoPath)}
            disabled={busy}
            title={i18n(loc, "toolbar.refreshTitle")}
          >
            {i18n(loc, "toolbar.refresh")}
          </button>
          <button type="button" onClick={() => openSettings()} disabled={busy}>
            {i18n(loc, "welcome.settings")}
          </button>
          <ThemeToolbarMenu
            themeStyle={prefs.themeStyle}
            locale={loc}
            disabled={busy}
            align="left"
            onSelect={(id: ThemeStyleId) => {
              updatePrefs({ themeStyle: id });
            }}
            onOpenAppearance={() => openSettings("appearance")}
          />
          <button type="button" onClick={() => setShowHelp(true)} disabled={busy}>
            {i18n(loc, "toolbar.help")}
          </button>
          <button
            type="button"
            onClick={() => openSettings("about")}
            disabled={busy}
            title={i18n(loc, "toolbar.aboutTitle").replace("{v}", appVersion)}
          >
            {i18n(loc, "nav.about")}
          </button>
          <div className="repo-title">
            <strong title={repoPath ?? undefined}>{status?.branch ?? "…"}</strong>
            <span className="muted small repo-path" title={repoPath ?? undefined}>
              {folderName(repoPath)}
            </span>
            {status && (ahead > 0 || behind > 0) && (
              <span
                className="sync-badge"
                title={i18n(loc, "toolbar.syncAheadBehind")}
              >
                {ahead > 0 ? `↑${ahead}` : ""}
                {ahead > 0 && behind > 0 ? " " : ""}
                {behind > 0 ? `↓${behind}` : ""}
              </span>
            )}
          </div>
        </div>
        <div className="toolbar-right">
          <button
            type="button"
            className={`auth-chip${
              accounts?.github.loggedIn || accounts?.gitee.loggedIn
                ? " is-in"
                : sessionWarnings.length > 0
                  ? " is-warn"
                  : ""
            }`}
            disabled={busy}
            title={i18n(loc, "toolbar.authTitle")}
            onClick={() => openSettingsAuth()}
          >
            {accounts?.github.loggedIn || accounts?.gitee.loggedIn
              ? [
                  accounts?.github.loggedIn ? `GH:${accounts.github.login}` : null,
                  accounts?.gitee.loggedIn
                    ? `${i18n(loc, "toolbar.giteeShort")}:${accounts.gitee.login}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : sessionWarnings.length > 0
                ? i18n(loc, "toolbar.sessionExpired")
                : i18n(loc, "toolbar.loggedOut")}
          </button>
          <div
            className="sync-actions"
            role="group"
            aria-label={i18n(loc, "toolbar.syncGroup")}
          >
            <button
              type="button"
              className="tool-btn"
              disabled={busy}
              onClick={() => void cloneRepo()}
              title={i18n(loc, "toolbar.cloneTitle")}
            >
              {i18n(loc, "toolbar.clone")}
          </button>

            <div
              className={`tool-split${pullMenuOpen ? " is-open" : ""}${
                behind > 0 ? " is-emphasis" : ""
              }`}
            >
          <button
            type="button"
                className="tool-split-main"
            disabled={busy}
                title={
                  pullMode === "rebase"
                    ? i18n(loc, "toolbar.pullRebaseTitle")
                    : i18n(loc, "toolbar.pullMergeTitle")
                }
                onClick={() => {
                  setPullMenuOpen(false);
                  void runAction(
                    () => api.pull(repoPath, false, pullMode === "rebase"),
                    pullMode === "rebase" ? "正在变基拉取…" : "正在拉取…",
                    { retry: { type: "pull", rebase: pullMode === "rebase" } },
                  );
                }}
              >
                {busy
                  ? "…"
                  : behind > 0
                    ? i18n(loc, "toolbar.pullBehind").replace(
                        "{n}",
                        String(behind),
                      )
                    : pullMode === "rebase"
                      ? i18n(loc, "toolbar.pullRebase")
                      : i18n(loc, "toolbar.pull")}
          </button>
          <button
            type="button"
                className="tool-split-caret"
            disabled={busy}
                title={i18n(loc, "toolbar.pullOptions")}
                aria-expanded={pullMenuOpen}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  setPushMenuOpen(false);
                  setPullMenuOpen((v) => !v);
                }}
              >
                ▾
          </button>
              {pullMenuOpen && (
                <div
                  className="push-menu"
                  role="menu"
                  onMouseDown={(event) => event.stopPropagation()}
                >
          <button
            type="button"
                    role="menuitem"
                    className={pullMode === "merge" ? "is-active" : undefined}
            disabled={busy}
                    onClick={() => {
                      setPullMode("merge");
                      setPullMenuOpen(false);
                      void runAction(
                        () => api.pull(repoPath, false, false),
                        "正在拉取…",
                        { retry: { type: "pull", rebase: false } },
                      );
                    }}
                  >
                    <strong>{i18n(loc, "toolbar.pullMerge")}</strong>
                    <span>{i18n(loc, "toolbar.pullMergeDesc")}</span>
          </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={pullMode === "rebase" ? "is-active" : undefined}
                    disabled={busy}
                    onClick={() => {
                      setPullMode("rebase");
                      setPullMenuOpen(false);
                      void runAction(
                        () => api.pull(repoPath, false, true),
                        "正在变基拉取…",
                        { retry: { type: "pull", rebase: true } },
                      );
                    }}
                  >
                    <strong>{i18n(loc, "toolbar.pullRebaseItem")}</strong>
                    <span>{i18n(loc, "toolbar.pullRebaseDesc")}</span>
                  </button>
                  <div className="push-menu-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setPullMenuOpen(false);
                      void runAction(
                        () => api.fetch(repoPath, defaultRemoteName),
                        defaultRemoteName
                          ? `正在获取 ${defaultRemoteName}…`
                          : "正在获取…",
                        {
                          retry: {
                            type: "fetch",
                            remote: defaultRemoteName || null,
                          },
                        },
                      );
                    }}
                  >
                    <strong>{i18n(loc, "toolbar.fetchOnly")}</strong>
                    <span>{i18n(loc, "toolbar.fetchOnlyDesc")}</span>
                  </button>
                  {remotes.length > 1 && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busy}
                      onClick={() => {
                        setPullMenuOpen(false);
                        void runAction(
                          () => api.fetch(repoPath, "all"),
                          "正在获取全部远程…",
                          { retry: { type: "fetch", all: true } },
                        );
                      }}
                    >
                      <strong>{i18n(loc, "toolbar.fetchAll")}</strong>
                      <span>fetch --all --prune</span>
                    </button>
                  )}
                  {remotes.map((r) => (
                    <button
                      key={`fetch-${r.name}`}
                      type="button"
                      role="menuitem"
                      disabled={busy}
                      onClick={() => {
                        setPullMenuOpen(false);
                        void runAction(
                          () => api.fetch(repoPath, r.name),
                          `正在获取 ${r.name}…`,
                          { retry: { type: "fetch", remote: r.name } },
                        );
                      }}
                    >
                      <strong>
                        {i18n(loc, "toolbar.fetchRemote").replace(
                          "{remote}",
                          r.name,
                        )}
                      </strong>
                      <span className="muted small">{r.url}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              className={`tool-split${pushMenuOpen ? " is-open" : ""}${
                ahead > 0 && behind === 0 ? " is-emphasis" : ""
              }`}
            >
              <button
                type="button"
                className="tool-split-main"
                disabled={busy}
                title={
                  pushMode === "mirror" && mirrorButtonLabel
                    ? prefs.mirrorSyncMethod === "actions" &&
                      mirrorDirection === "github-to-gitee"
                      ? `${mirrorButtonLabel}：推送 GitHub，由 Actions 同步 Gitee（Ctrl+Shift+P）`
                      : prefs.mirrorSyncMethod === "actions" &&
                          mirrorDirection === "gitee-to-github"
                        ? `${mirrorButtonLabel}：推送 Gitee，再触发 Actions 同步 GitHub（Ctrl+Shift+P）`
                        : `${mirrorButtonLabel}：按设置方向本机依次推送（Ctrl+Shift+P）`
                    : i18n(loc, "toolbar.pushTitle")
                }
                onClick={() => {
                  setPushMenuOpen(false);
                  if (pushMode === "mirror") {
                    void runMirrorPush();
                    return;
                  }
                  if (!ensureFeature("push")) return;
                  if (!ensureLoggedInForPush(activePushRemote)) return;
                  void runAction(
                    () => api.push(repoPath, false, null, activePushRemote),
                    activePushRemote &&
                      activePushRemote !== defaultRemoteName
                      ? `正在推送到 ${activePushRemote}…`
                      : "正在推送…",
                    { retry: { type: "push", remote: activePushRemote } },
                  );
                }}
              >
                {busy
                  ? "…"
                  : pushMode === "mirror" && mirrorButtonLabel
                    ? ahead > 0
                      ? `${mirrorButtonLabel} ↑${ahead}`
                      : mirrorButtonLabel
                    : ahead > 0
                      ? activePushRemote &&
                        activePushRemote !== defaultRemoteName
                        ? i18n(loc, "toolbar.pushToAhead")
                            .replace("{remote}", activePushRemote)
                            .replace("{n}", String(ahead))
                        : i18n(loc, "toolbar.pushAhead").replace(
                            "{n}",
                            String(ahead),
                          )
                      : activePushRemote &&
                          activePushRemote !== defaultRemoteName
                        ? i18n(loc, "toolbar.pushTo").replace(
                            "{remote}",
                            activePushRemote,
                          )
                        : i18n(loc, "toolbar.push")}
              </button>
              <button
                type="button"
                className="tool-split-caret"
                disabled={busy}
                title={i18n(loc, "toolbar.pushOptions")}
                aria-expanded={pushMenuOpen}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  setPullMenuOpen(false);
                  setPushMenuOpen((v) => !v);
                }}
              >
                ▾
              </button>
              {pushMenuOpen && (
                <div
                  className="push-menu"
                  role="menu"
                  onMouseDown={(event) => event.stopPropagation()}
                >
                  {remotes.map((r) => {
                    const isDefault = r.name === defaultRemoteName;
                    const isActive =
                      pushMode === "direct" &&
                      (pushRemote === r.name ||
                        (!pushRemote && isDefault));
                    return (
                      <button
                        key={`push-remote-${r.name}`}
                        type="button"
                        role="menuitem"
                        className={isActive ? "is-active" : undefined}
                        disabled={busy}
                        onClick={() => {
                          setPushMode("direct");
                          setPushRemote(isDefault ? null : r.name);
                          setPushMenuOpen(false);
                          if (!ensureFeature("push")) return;
                          if (!ensureLoggedInForPush(r.name)) return;
                          void runAction(
                            () =>
                              api.push(
                                repoPath,
                                false,
                                null,
                                isDefault ? null : r.name,
                              ),
                            `正在推送到 ${r.name}…`,
                          );
                        }}
                      >
                        <strong>{remotePushLabel(r.name, r.url)}</strong>
                        <span className="muted small">
                          {r.name}
                          {r.url ? ` · ${r.url}` : ""}
                          {isDefault
                            ? ` · ${i18n(loc, "toolbar.defaultRemote")}`
                            : ""}
                        </span>
                      </button>
                    );
                  })}
                  {mirrorMenuLabel && (
                    <button
                      type="button"
                      role="menuitem"
                      className={
                        pushMode === "mirror" ? "is-active" : undefined
                      }
                      disabled={busy}
                      onClick={() => {
                        setPushMode("mirror");
                        setPushMenuOpen(false);
                        void runMirrorPush();
                      }}
                    >
                      <strong>{mirrorMenuLabel}</strong>
                      <span>
                        {prefs.mirrorSyncMethod === "actions" &&
                        mirrorDirection === "github-to-gitee"
                          ? i18n(loc, "toolbar.mirrorActionsGhGe")
                          : prefs.mirrorSyncMethod === "actions" &&
                              mirrorDirection === "gitee-to-github"
                            ? i18n(loc, "toolbar.mirrorActionsGeGh")
                            : mirrorDirection === "github-to-gitee"
                              ? i18n(loc, "toolbar.mirrorLocalGhGe")
                              : i18n(loc, "toolbar.mirrorLocalGeGh")}
                      </span>
                    </button>
                  )}
                  <div className="push-menu-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="is-danger"
                    disabled={busy}
                    onClick={() => {
                      setPushMenuOpen(false);
                      if (!ensureLoggedInForPush(activePushRemote)) return;
                      withConfirm(
                        "强制推送会覆盖远程同名分支上的提交，确定继续？",
                        () => {
                          void runAction(
                            () =>
                              api.push(
                                repoPath,
                                true,
                                null,
                                activePushRemote,
                              ),
                            "正在强制推送…",
                          );
                        },
                        {
                          title: "强制推送",
                          danger: true,
                          confirmLabel: "强制推送",
                        },
                      );
                    }}
                  >
                    <strong>{i18n(loc, "toolbar.forcePush")}</strong>
                    <span>
                      {i18n(loc, "toolbar.forcePushDesc").replace(
                        "{remote}",
                        activePushRemote ||
                          i18n(loc, "toolbar.forcePushRemote"),
                      )}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div
        className={`sync-progress${
          syncProgress
            ? ""
            : busy
              ? " is-indeterminate"
              : " is-idle"
        }`}
        role="status"
        aria-live="polite"
        aria-hidden={!busy && !syncProgress}
      >
        <div className="sync-progress-track">
          <div
            className="sync-progress-fill"
            style={
              syncProgress
                ? { width: `${Math.max(2, syncProgress.percent)}%` }
                : undefined
            }
          />
        </div>
      </div>

      {sessionWarnings.length > 0 && !error && (
        <div className="hint-box auth-warn-strip">
          {sessionWarnings.join("、")} 登录已失效。
          <button type="button" className="linkish" onClick={() => openSettingsAuth()}>
            重新登录
          </button>
        </div>
      )}
      {((updateInfo?.updateAvailable &&
        updateInfo.tagName !== dismissedUpdateTag) ||
        updateProgress) && (
        <div className="update-banner" role="status">
          <div className="update-banner-text">
            {updateProgress
              ? updateProgress.label
              : (
                <>
                  发现新版本 <strong>v{updateInfo!.latestVersion}</strong>
                  （当前 v{updateInfo!.currentVersion}
                  {updateInfo!.channel === "installer" || !updateInfo!.channel
                    ? ""
                    : ` · ${updateChannelLabel(updateInfo!.channel)}`}
                  ）
                </>
              )}
          </div>
          <div className="update-banner-actions">
            <button
              type="button"
              className="primary"
              disabled={updateBusy || busy}
              onClick={() => void downloadAndInstallUpdate()}
            >
              {updateActionLabel(updateInfo?.channel, updateBusy)}
            </button>
            <button type="button" onClick={() => openSettings("about")} disabled={busy}>
              详情
            </button>
            {!updateBusy && updateInfo && (
              <button
                type="button"
                className="linkish"
                onClick={() => setDismissedUpdateTag(updateInfo.tagName)}
              >
                稍后
              </button>
            )}
          </div>
          {updateProgress && (
            <div className="about-progress update-banner-progress">
              <div className="about-progress-head">
                <span>下载进度</span>
                <span>{updateProgress.percent}%</span>
              </div>
              <div className="about-progress-bar">
                <i style={{ width: `${updateProgress.percent}%` }} />
              </div>
            </div>
          )}
        </div>
      )}
      {!identitySaved && (
        <div className="hint-box">
          提交前请先在
          <button type="button" className="linkish" onClick={() => openSettings("identity")}>
            设置
          </button>
          里填写名字和邮箱。
        </div>
      )}
      {identitySaved && remotes.length === 0 && (
        <div className="hint-box">
          还没有远程地址。可在设置里填写，或
          <button
            type="button"
            className="linkish"
            onClick={() => {
              if (!ensureFeature("publishRemote")) return;
              const name =
                repoPath?.split(/[/\\]/).filter(Boolean).pop()?.trim() ||
                "repo";
              setPublishDraft({
                name,
                toGithub: false,
                toGitee: false,
                privateRepo: false,
              });
              setPublishDialog({ path: repoPath!, name });
            }}
          >
            创建远程仓库
          </button>
          （GitHub / Gitee）。
        </div>
      )}
      {status?.operation === "merge" ||
      status?.operation === "cherry-pick" ||
      status?.operation === "rebase" ||
      status?.operation === "revert" ? (
        <div className="conflict-box">
          <div className="conflict-copy">
            <strong>
              {status.operation === "merge"
                ? "合并冲突"
                : status.operation === "rebase"
                  ? "变基冲突"
                  : status.operation === "revert"
                    ? "还原冲突"
                    : "拣选冲突"}
              {conflictFiles.length > 0
                ? ` · ${conflictFiles.length} 个文件`
                : " · 可继续"}
            </strong>
            <span>
              {conflictFiles.length > 0
                ? "点文件打开差异，再用「打开冲突编辑器」处理；暂存后点「继续」。"
                : "冲突已全部暂存，可以继续完成操作。"}
            </span>
            {conflictFiles.length > 0 && (
              <div className="conflict-files">
                {conflictFiles.slice(0, 6).map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    className="conflict-jump"
                    disabled={busy}
                    title={f.path}
                    onClick={() => {
                      setFileFilter("conflict");
                      setPane("diff");
                      setSelected({ path: f.path, staged: false });
                    }}
                  >
                    {f.path}
                  </button>
                ))}
                {conflictFiles.length > 6 ? (
                  <span className="muted small">等 {conflictFiles.length} 个</span>
                ) : null}
              </div>
            )}
          </div>
          <span className="row-actions conflict-actions">
            {conflictFiles.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setFileFilter("conflict");
                  setPane("diff");
                  const curIdx = conflictFiles.findIndex(
                    (f) => f.path === selected?.path,
                  );
                  const next =
                    conflictFiles[(curIdx + 1) % conflictFiles.length] ??
                    conflictFiles[0];
                  setSelected({ path: next.path, staged: false });
                }}
              >
                下一处冲突
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={busy || conflictFiles.length > 0}
              title={
                conflictFiles.length > 0
                  ? "还有未解决冲突，暂存全部冲突文件后可继续"
                  : undefined
              }
              onClick={() =>
                void runAction(
                  () => api.continueOperation(repoPath),
                  status.operation === "merge"
                    ? "正在完成合并…"
                    : status.operation === "rebase"
                      ? "正在继续变基…"
                      : status.operation === "revert"
                        ? "正在完成还原…"
                        : "正在完成拣选…",
                )
              }
            >
              继续
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => {
                const label =
                  status.operation === "merge"
                    ? "放弃这次合并？"
                    : status.operation === "rebase"
                      ? "放弃这次变基？"
                      : status.operation === "revert"
                        ? "放弃这次还原？"
                        : "放弃这次拣选？";
                withConfirm(label, () => {
                  void runAction(
                    () => api.abortOperation(repoPath),
                    status.operation === "merge"
                      ? "正在放弃合并…"
                      : status.operation === "rebase"
                        ? "正在放弃变基…"
                        : status.operation === "revert"
                          ? "正在放弃还原…"
                          : "正在放弃拣选…",
                  );
                });
              }}
            >
              放弃
            </button>
          </span>
        </div>
      ) : null}
      {showSettings && renderSettings()}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
      {/* about moved into settings */}
      {publishDialog && (
        <PublishRemotesDialog
          draft={publishDraft}
          busy={busy}
          githubLoggedIn={Boolean(accounts?.github.loggedIn)}
          giteeLoggedIn={Boolean(accounts?.gitee.loggedIn)}
          onDraftChange={setPublishDraft}
          onClose={() => setPublishDialog(null)}
          onPublish={() => {
            const target = publishDialog.path;
            const name = publishDraft.name.trim();
            const ghOk = Boolean(accounts?.github.loggedIn);
            const geOk = Boolean(accounts?.gitee.loggedIn);
            const toGithub = publishDraft.toGithub && ghOk;
            const toGitee = publishDraft.toGitee && geOk;
            if (!ensureFeature("publishRemote")) return;
            // Nothing selected → keep local only.
            if (!publishDraft.toGithub && !publishDraft.toGitee) {
              setPublishDialog(null);
              setNotice("已使用本地仓库，可稍后在设置或协作中创建远程。");
              return;
            }
            if (!toGithub && !toGitee) {
              if (publishDraft.toGithub && !ghOk) {
                promptPlatformLogin("github", "创建 GitHub 仓库");
              } else if (publishDraft.toGitee && !geOk) {
                promptPlatformLogin("gitee", "创建 Gitee 仓库");
              }
              return;
            }
            if (toGithub && !requirePlatformLogin("github", "创建 GitHub 仓库"))
              return;
            if (toGitee && !requirePlatformLogin("gitee", "创建 Gitee 仓库"))
              return;
            setPublishDialog(null);
            void runAction(
              () =>
                api.publishRemotes(target, name, {
                  toGithub,
                  toGitee,
                  privateRepo: publishDraft.privateRepo,
                }),
              "正在创建远程仓库…",
            );
          }}
        />
      )}
      {syncDialog && repoPath && (
        <SyncConflictDialog
          kind={syncDialog}
          busy={busy}
          onClose={() => setSyncDialog(null)}
          onKeepBoth={() => {
            setSyncDialog(null);
            void runAction(async () => {
              const merged = await api.pull(repoPath, true);
              try {
                const pushed = await api.push(repoPath, false);
                return `${merged}\n${pushed}`;
              } catch {
                return `${merged}\n合并完成。若有冲突请先处理，然后再点「推送」。`;
              }
            }, "正在合并两边历史…");
          }}
          onForcePush={() => {
            if (!ensureFeature("push") || !ensureFeature("forcePush")) return;
            withConfirm(
              "将用本地提交覆盖远程，远程多出来的提交会丢失。确定继续？",
              () => {
                setSyncDialog(null);
                void runAction(
                  () => api.push(repoPath, true, null, activePushRemote),
                  "正在强制推送…",
                );
              },
            );
          }}
          onPullThenPush={() => {
            setSyncDialog(null);
            void runAction(async () => {
              await api.pull(repoPath);
              return api.push(repoPath, false, null, activePushRemote);
            }, "正在拉取并推送…");
          }}
        />
      )}
      {resetTarget && repoPath && (
        <ResetCommitDialog
          commit={resetTarget}
          busy={busy}
          onClose={() => setResetTarget(null)}
          onReset={(mode) => {
            void (async () => {
              if (mode === "hard") {
                if (!ensureFeature("destructive")) return;
                const ok = await confirmAction(
                  `硬重置到 ${resetTarget.shortHash}？\n工作区和暂存区都会回到该提交，未提交改动将丢失，且无法用本工具恢复。`,
                  { title: "硬重置", danger: true, confirmLabel: "硬重置" },
                );
                if (!ok) return;
              }
              const hash = resetTarget.hash;
              setResetTarget(null);
              void runAction(
                () => api.resetCommit(repoPath, hash, mode),
                mode === "hard"
                  ? "正在硬重置…"
                  : mode === "soft"
                    ? "正在软重置…"
                    : "正在混合重置…",
              );
            })();
          }}
        />
      )}
      {renameTarget && repoPath && (
        <RenameBranchDialog
          target={renameTarget}
          busy={busy}
          onChange={setRenameTarget}
          onClose={() => setRenameTarget(null)}
          onSubmit={(oldName, next) => {
            setRenameTarget(null);
            void runAction(
              () => api.branchRename(repoPath, oldName, next),
              "正在重命名分支…",
            );
          }}
        />
      )}
      {checkoutTarget && repoPath && (
        <CheckoutCommitDialog
          target={checkoutTarget}
          busy={busy}
          onChange={setCheckoutTarget}
          onClose={() => setCheckoutTarget(null)}
          onSubmit={(commit, branch) => {
            setCheckoutTarget(null);
            withConfirm(
              branch
                ? `从 ${commit.shortHash} 创建并切换到分支「${branch}」？`
                : `游离检出到 ${commit.shortHash}？当前不在任何分支上。`,
              () => {
                void runAction(
                  () =>
                    api.checkoutCommit(repoPath, commit.hash, branch || null),
                  "正在检出…",
                );
              },
            );
          }}
        />
      )}
      {cloneDialog && (
        <CloneDialog
          state={cloneDialog}
          onChange={setCloneDialog}
          onClose={() => setCloneDialog(null)}
          onConfirm={() => void confirmClone()}
        />
      )}
      {upstreamTarget && repoPath && (
        <UpstreamDialog
          target={upstreamTarget}
          remotes={remotes}
          remoteBranches={remoteBranches}
          busy={busy}
          onChange={setUpstreamTarget}
          onClose={() => setUpstreamTarget(null)}
          onSubmit={(remote, branch, local) => {
            setUpstreamTarget(null);
            void runAction(
              () => api.branchSetUpstream(repoPath, remote, branch, local),
              "正在设置上游…",
            );
          }}
        />
      )}
      {largeCommit && (
        <LargeCommitDialog
          state={largeCommit}
          onChange={setLargeCommit}
          onClose={() => setLargeCommit(null)}
          onConfirm={() => void confirmLargeCommit()}
        />
      )}
      {renderRebaseInteractiveDialog()}

      <RepoTabs
        openRepos={openRepos}
        repoPath={repoPath}
        busy={busy}
        onOpen={(path) => void openFolder(path)}
        onClose={closeRepoTab}
        onGoHome={goHome}
      />

      <div className="main">
        <aside className="sidebar">
          <div className="changes-filter">
            <input
              value={fileQuery}
              onChange={(e) => setFileQuery(e.target.value)}
              placeholder={i18n(loc, "sidebar.filterPlaceholder")}
              aria-label={i18n(loc, "sidebar.filterPlaceholder")}
            />
            <div
              className="filter-chips"
              role="group"
              aria-label={i18n(loc, "sidebar.filterAria")}
            >
              {(
                [
                  ["all", "sidebar.filterAll"],
                  ["conflict", "sidebar.filterConflict"],
                  ["untracked", "sidebar.filterUntracked"],
                ] as const
              ).map(([id, key]) => (
                <button
                  key={id}
                  type="button"
                  className={fileFilter === id ? "active" : undefined}
                  onClick={() => setFileFilter(id)}
                >
                  {i18n(loc, key)}
                  {id === "conflict" && conflictFiles.length > 0
                    ? ` ${conflictFiles.length}`
                    : ""}
                </button>
              ))}
              <button
                type="button"
                disabled={busy}
                title="编辑仓库 .gitignore"
                onClick={() => {
                  if (!repoPath) return;
                  void (async () => {
                    try {
                      const text = await api.readRepoFile(
                        repoPath,
                        ".gitignore",
                      );
                      setGitignoreEditor(text);
                    } catch {
                      setGitignoreEditor("");
                    }
                  })();
                }}
              >
                忽略规则
              </button>
            </div>
          </div>
          <div className="sidebar-scroll">
          <ChangeList
            title={i18n(loc, "sidebar.staged")}
            sectionId="staged"
            stickyTop="0"
            files={filteredStaged}
            selected={selected && selected.staged ? selected.path : null}
            stagedSection
            busy={busy}
            onSelect={(path) => setSelected({ path, staged: true })}
            onUnstage={(paths) => runAction(() => api.unstageFiles(repoPath, paths))}
            onIgnore={(paths) =>
              void runAction(
                () => api.addGitignore(repoPath, paths),
                "正在忽略并取消跟踪…",
              )
            }
            onFileHistory={(path) => void loadFileHistory(path)}
          />
          <ChangeList
            title={i18n(loc, "sidebar.unstaged")}
            sectionId="unstaged"
            stickyTop="0"
            files={filteredUnstaged}
            selected={selected && !selected.staged ? selected.path : null}
            stagedSection={false}
            busy={busy}
            onSelect={(path) => setSelected({ path, staged: false })}
            onStage={(paths) => runAction(() => api.stageFiles(repoPath, paths))}
            onDiscard={(paths) => {
              if (!ensureFeature("destructive")) return;
              void runAction(() => api.discardFiles(repoPath, paths));
            }}
            onIgnore={(paths) =>
              void runAction(
                () => api.addGitignore(repoPath, paths),
                "正在忽略并取消跟踪…",
              )
            }
            onFileHistory={(path) => void loadFileHistory(path)}
          />

          <SidebarSection
            title={i18n(loc, "sidebar.branches")}
            sectionId="branches"
            count={branches.length}
            stickyTop="0"
            defaultCollapsed
          >
            <ul className="branch-list">
              {branches.map((b) => (
                <li key={b.name} className={b.isCurrent ? "current" : ""}>
                  <button
                    type="button"
                    className="branch-main-btn"
                    disabled={busy || b.isCurrent}
                    onClick={() =>
                      runAction(() => api.branchCheckout(repoPath, b.name))
                    }
                  >
                    <span
                      className={`branch-dot${b.isCurrent ? " is-on" : ""}`}
                      aria-hidden
                    />
                    <span className="branch-name-block">
                      <span className="branch-name">
                        <span className="remote-platform-badge inline is-local">
                          {i18n(loc, "overview.sourceLocal")}
                        </span>{" "}
                        {b.name}
                      </span>
                      {b.upstream || b.tip ? (
                        <span className="muted small branch-upstream">
                          {b.upstream
                            ? `${b.upstream}${b.tip ? ` · ${b.tip}` : ""}`
                            : b.tip}
                        </span>
                    ) : null}
                    </span>
                  </button>
                  <span className="row-actions branch-row-actions">
                    <button
                      type="button"
                      disabled={busy}
                      title={i18n(loc, "sidebar.renameTitle")}
                      onClick={() =>
                        setRenameTarget({ oldName: b.name, value: b.name })
                      }
                    >
                      {i18n(loc, "sidebar.rename")}
                    </button>
                    {remotes.length > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        title={
                          b.upstream
                            ? i18n(loc, "sidebar.upstreamCurrent").replace(
                                "{u}",
                                b.upstream,
                              )
                            : i18n(loc, "sidebar.setUpstreamTitle")
                        }
                        onClick={() => {
                          const remote =
                            (b.upstream?.includes("/")
                              ? b.upstream.split("/")[0]
                              : null) ||
                            defaultRemoteName ||
                            remotes[0]!.name;
                          const remoteBranch =
                            (b.upstream?.includes("/")
                              ? b.upstream.slice(b.upstream.indexOf("/") + 1)
                              : null) || b.name;
                          setUpstreamTarget({
                            localBranch: b.name,
                            remote,
                            remoteBranch,
                          });
                        }}
                      >
                        {b.upstream
                          ? i18n(loc, "sidebar.upstream")
                          : i18n(loc, "sidebar.setUpstream")}
                      </button>
                    )}
                  {!b.isCurrent && (
                      <button
                        type="button"
                        className="danger"
                        disabled={busy}
                        onClick={() =>
                          withConfirm(`删除本地分支「${b.name}」？`, () => {
                            void runAction(async () => {
                              try {
                                return await api.branchDelete(
                                  repoPath,
                                  b.name,
                                  false,
                                );
                              } catch (e) {
                                const raw = String(e);
                                if (
                                  raw.includes("BRANCH_NOT_MERGED:") ||
                                  /not fully merged/i.test(raw)
                                ) {
                                  const force = await confirmAction(
                                    `分支「${b.name}」尚未完全合并到当前分支。强制删除？未合并的提交可能丢失。`,
                                    {
                                      title: "强制删除分支",
                                      danger: true,
                                      confirmLabel: "强制删除",
                                    },
                                  );
                                  if (!force) return "已取消删除";
                                  return api.branchDelete(
                                    repoPath,
                                    b.name,
                                    true,
                                  );
                                }
                                throw e;
                              }
                            }, "正在删除分支…");
                          })
                        }
                      >
                        {i18n(loc, "sidebar.delete")}
                      </button>
                  )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="branch-tools">
              <div className="branch-tool-row">
              <input
                value={newBranch}
                onChange={(e) => setNewBranch(e.target.value)}
                placeholder={i18n(loc, "sidebar.newBranchPh")}
                  aria-label={i18n(loc, "sidebar.newBranchPh")}
              />
              <button
                type="button"
                  className="primary"
                disabled={busy || !newBranch.trim()}
                onClick={() =>
                  runAction(async () => {
                    await api.branchCreate(repoPath, newBranch.trim());
                    setNewBranch("");
                  })
                }
              >
                {i18n(loc, "sidebar.newBranch")}
              </button>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  title={i18n(loc, "sidebar.cleanTitle")}
                  onClick={() => {
                    void runAction(async () => {
                      const preview = await api.cleanFiles(
                        repoPath,
                        true,
                        false,
                      );
                      const ok = await confirmAction(
                        preview.trim()
                          ? `将删除以下未跟踪文件：\n\n${preview}\n确定清理？`
                          : "没有可清理的未跟踪文件。",
                        {
                          title: "清理未跟踪文件",
                          danger: true,
                          confirmLabel: i18n(loc, "sidebar.clean"),
                        },
                      );
                      if (
                        !ok ||
                        !preview.trim() ||
                        preview.includes("没有可清理")
                      ) {
                        return preview.includes("没有可清理")
                          ? preview
                          : "已取消清理";
                      }
                      return api.cleanFiles(repoPath, false, false);
                    }, "正在清理…");
                  }}
                >
                  {i18n(loc, "sidebar.clean")}
              </button>
            </div>
              <div className="branch-tool-row">
              <select
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
                disabled={busy}
                  aria-label={i18n(loc, "sidebar.merge")}
              >
                  <option value="">{i18n(loc, "sidebar.mergePh")}</option>
                {branches
                  .filter((b) => !b.isCurrent)
                  .map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={busy || !mergeTarget}
                  onClick={() =>
                    withConfirm(`把「${mergeTarget}」合并进当前分支？`, () => {
                    void runAction(
                      () => api.branchMerge(repoPath, mergeTarget),
                      "正在合并…",
                    );
                    })
                  }
              >
                {i18n(loc, "sidebar.merge")}
              </button>
            </div>
              <div className="branch-tool-row">
                <select
                  value={rebaseTarget}
                  onChange={(e) => setRebaseTarget(e.target.value)}
                  disabled={busy}
                  aria-label={i18n(loc, "sidebar.rebase")}
                >
                  <option value="">{i18n(loc, "sidebar.rebasePh")}</option>
                  {branches
                    .filter((b) => !b.isCurrent)
                    .map((b) => (
                      <option key={`rebase-${b.name}`} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={busy || !rebaseTarget}
                  title={i18n(loc, "sidebar.rebaseTitle")}
                  onClick={() =>
                    withConfirm(
                      `把当前分支变基到「${rebaseTarget}」？\n历史可能被改写；若已推送，之后可能需要强制推送。`,
                      () => {
                        void runAction(
                          () => api.branchRebase(repoPath, rebaseTarget),
                          "正在变基…",
                        );
                      },
                    )
                  }
                >
                  {i18n(loc, "sidebar.rebase")}
                </button>
                <button
                  type="button"
                  disabled={busy || !rebaseTarget}
                  title={i18n(loc, "sidebar.interactiveTitle")}
                  onClick={() => {
                    void runAction(async () => {
                      const commits = await api.getRebaseTodo(
                        repoPath,
                        rebaseTarget,
                      );
                      if (commits.length === 0) {
                        throw new Error(
                          `相对「${rebaseTarget}」没有可回放的提交`,
                        );
                      }
                      setRebaseInteractive({
                        onto: rebaseTarget,
                        rows: commitsToRebaseRows(commits),
                      });
                      return `已加载 ${commits.length} 个提交`;
                    }, "正在准备交互变基…");
                  }}
                >
                  {i18n(loc, "sidebar.interactive")}
                </button>
          </div>
            </div>
          </SidebarSection>

          <SidebarSection
            title={i18n(loc, "sidebar.remotes")}
            sectionId="remote-branches"
            count={remoteBranches.length}
            stickyTop="0"
            defaultCollapsed
          >
            {remoteBranches.length === 0 ? null : (
              <ul className="branch-list remote-branch-list">
                {remoteBranchGroups.flatMap((group) =>
                  group.items.map((rb) => (
                    <li
                      key={`${group.remoteName}:${rb.name}:${rb.tip}`}
                    data-remote={group.remoteName}
                    data-platform={group.platform}
                  >
                            <span className="remote-branch-name">
                              <span className="branch-name">
                                <span
                                  className={`remote-platform-badge inline ${platformBadgeClass(group.platform)}`}
                                >
                                  {group.platform}
                                </span>{" "}
                                {rb.branch}
                              </span>
                              <span className="muted small branch-upstream">
                                {rb.name}
                                {rb.tip ? ` · ${rb.tip}` : ""}
                              </span>
                            </span>
                            <span className="row-actions branch-row-actions">
                              <button
                                type="button"
                                disabled={busy}
                                title={
                                  rb.hasLocal
                                    ? `切换到本地分支「${rb.branch}」（已跟踪 ${group.platform} 的 ${rb.name}）`
                                    : `创建本地分支「${rb.branch}」，并跟踪 ${group.platform} 上的 ${rb.name}`
                                }
                                onClick={() =>
                                  void runAction(
                                    () =>
                                api.remoteBranchCheckout(repoPath, rb.name),
                                    rb.hasLocal
                                      ? "正在切换到本地跟踪分支…"
                                      : "正在创建本地跟踪分支…",
                                  )
                                }
                              >
                          {rb.hasLocal
                            ? i18n(loc, "sidebar.checkoutLocal")
                            : i18n(loc, "sidebar.pullLocal")}
                              </button>
                              <button
                                type="button"
                                className="danger"
                                disabled={busy}
                          title={i18n(loc, "sidebar.deleteRemoteTitle")
                            .replace("{platform}", group.platform)
                            .replace("{remote}", group.remoteName)}
                          onClick={() => {
                            if (!ensureFeature("push")) return;
                                  withConfirm(
                                    `从 ${group.platform}（远程名 ${group.remoteName}）删除分支「${rb.branch}」？\n完整名：${rb.name}\n本地同名分支不会被删。`,
                                    () => {
                                      void runAction(
                                        () =>
                                    api.remoteBranchDelete(repoPath, rb.name),
                                        `正在从 ${group.platform} 删除远程分支…`,
                                      );
                                    },
                            );
                          }}
                              >
                          {i18n(loc, "sidebar.delete")}
                              </button>
                            </span>
                          </li>
                  )),
                )}
                      </ul>
            )}
          </SidebarSection>
          </div>

          <div className="panel commit-panel">
            <div className="panel-header">
              <strong>{i18n(loc, "commit.title")}</strong>
              {identitySaved ? (
                <button
                  type="button"
                  className="linkish muted small"
                  onClick={() => openSettings("identity")}
                >
                  {identity.name} · {identity.email}
                </button>
              ) : (
                <button
                  type="button"
                  className="linkish muted small"
                  onClick={() => openSettings("identity")}
                >
                  {i18n(loc, "commit.setIdentity")}
                </button>
              )}
            </div>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={i18n(loc, "commit.messagePh")}
              rows={3}
            />
            <div className="commit-actions">
              <button
                type="button"
                className="primary"
                disabled={
                  busy ||
                  !message.trim() ||
                  staged.length === 0 ||
                  !identitySaved
                }
                title={i18n(loc, "commit.doTitle")}
                onClick={() => void requestCommit("commit")}
              >
                {i18n(loc, "commit.do")}{" "}
                {staged.length > 0 ? `(${staged.length})` : ""}
              </button>
              <button
                type="button"
                disabled={busy || !identitySaved || commits.length === 0}
                title={i18n(loc, "commit.amendTitle")}
                onClick={() =>
                  withConfirm(
                      message.trim()
                      ? i18n(loc, "commit.amendAskMsg")
                      : i18n(loc, "commit.amendAskKeep"),
                    () => {
                      void requestCommit("amend");
                    },
                  )
                }
              >
                {i18n(loc, "commit.amend")}
              </button>
              <button
                type="button"
                disabled={busy || commits.length === 0}
                title={i18n(loc, "commit.undoTitle")}
                onClick={() =>
                  withConfirm(i18n(loc, "commit.undoAsk"), () => {
                      void runAction(
                        () => api.undoCommit(repoPath),
                        "正在撤销上次提交…",
                      );
                  })
                }
              >
                {i18n(loc, "commit.undo")}
              </button>
            </div>
          </div>
        </aside>

        {gitignoreEditor !== null && repoPath ? (
          <GitignorePane
            value={gitignoreEditor}
            busy={busy}
            onChange={setGitignoreEditor}
            onClose={() => setGitignoreEditor(null)}
            onSave={() => {
              const content = gitignoreEditor;
              void runAction(async () => {
                await api.writeRepoFile(repoPath, ".gitignore", content);
                setGitignoreEditor(null);
                return "已保存 .gitignore";
              }, "正在保存忽略规则…");
            }}
          />
        ) : (
        <ExtraPane
          pane={pane}
          onPane={(next) => {
            setGitignoreEditor(null);
            setPane(next);
          }}
          extraPaneOrder={prefs.extraPaneOrder}
          extraPaneEnabled={prefs.extraPaneEnabled}
          overviewStatus={status}
          overviewBranches={branches}
          overviewPlatform={overviewPlatform}
          onOverviewPlatform={setOverviewPlatform}
          overviewGithubOwner={releaseTarget.owner}
          overviewGithubRepo={releaseTarget.repo}
          overviewGiteeOwner={releaseGiteeTarget.owner}
          overviewGiteeRepo={releaseGiteeTarget.repo}
          overviewRepoPath={repoPath}
          themeStyle={prefs.themeStyle}
          diffPath={selected?.path ?? null}
          diffStaged={selected?.staged ?? false}
          diffText={diff}
          diffLoading={diffLoading}
          hasChanges={hasChanges}
          allowHunks={
            Boolean(selected) &&
            !status?.changes.find((c) => c.path === selected?.path)?.untracked
          }
          onApplyHunk={(patch, reverse) =>
            void runAction(
              () => api.applyPatch(repoPath, patch, reverse),
              reverse ? "正在取消暂存此块…" : "正在暂存此块…",
            )
          }
          onDiscardHunk={(patch) =>
            withConfirm(
              "放弃工作区中这一块改动？不可恢复。",
              () => {
                void runAction(
                  () => api.applyWorkdirHunk(repoPath, patch, true),
                  "正在放弃此块…",
                );
              },
              { title: "放弃此块", danger: true, confirmLabel: "放弃" },
            )
          }
          onBlame={
            selected
              ? () => {
                  void runAction(async () => {
                    const text = await api.getFileBlame(
                      repoPath,
                      selected.path,
                    );
                    setBlameText(text);
                    setPane("diff");
                    return "已加载文件追溯";
                  }, "正在追溯…");
                }
              : undefined
          }
          blameText={blameText}
          onClearBlame={() => setBlameText(null)}
          fileConflicted={Boolean(
            selected &&
              status?.changes.find((c) => c.path === selected.path)?.conflicted,
          )}
          conflictContent={conflictContent}
          conflictLoading={conflictLoading}
          onOpenConflict={
            selected
              ? () => {
                  void (async () => {
                    setConflictLoading(true);
                    setBlameText(null);
                    setPane("diff");
                    try {
                      const text = await api.readRepoFile(
                        repoPath,
                        selected.path,
                      );
                      setConflictContent(text);
                    } catch (e) {
                      setConflictContent(null);
                      setError(failureLine(e));
                    } finally {
                      setConflictLoading(false);
                    }
                  })();
                }
              : undefined
          }
          onCloseConflict={() => setConflictContent(null)}
          onSaveConflict={(content, stage) => {
            if (!selected) return;
            void runAction(async () => {
              await api.writeRepoFile(repoPath, selected.path, content);
              if (stage) {
                await api.stageFiles(repoPath, [selected.path]);
              }
              setConflictContent(null);
              return stage ? "已保存并暂存冲突文件" : "已保存冲突文件";
            }, stage ? "正在保存并暂存…" : "正在保存…");
          }}
          showReflog={showReflog}
          reflogEntries={reflogEntries}
          selectedReflogIndex={selectedReflogIndex}
          onToggleReflog={() => {
            if (showReflog) {
              setShowReflog(false);
              setSelectedReflogIndex(null);
              return;
            }
            void runAction(async () => {
              const entries = await api.getReflog(repoPath);
              setReflogEntries(entries);
              setShowReflog(true);
              setSelectedReflogIndex(null);
              setPane("history");
              return "已加载操作记录";
            }, "正在加载操作记录…");
          }}
          onSelectReflog={(entry) => {
            setSelectedReflogIndex(entry.index);
            setSelectedHash(entry.hash);
          }}
          showCommitGraph={prefs.showCommitGraph}
          diffViewMode={prefs.diffViewMode}
          onDiffViewMode={(mode) => updatePrefs({ diffViewMode: mode })}
          commits={fileHistoryCommits ?? commits}
          historyScope={fileHistoryPath}
          onClearHistoryScope={() => {
            setFileHistoryPath(null);
            setFileHistoryCommits(null);
          }}
          selectedHash={selectedHash}
          commitPatch={commitPatch}
          patchLoading={patchLoading}
          onSelectCommit={(hash) => {
            setSelectedReflogIndex(null);
            setSelectedHash(hash);
          }}
          onCherryPick={(hash) => {
            withConfirm(`把提交 ${hash.slice(0, 7)} 拣选到当前分支？`, () => {
              void runAction(() => api.cherryPick(repoPath, hash), "正在拣选…");
            });
          }}
          onRevert={(hash) => {
            withConfirm(
              `还原提交 ${hash.slice(0, 7)}？会生成一个反向提交。`,
              () => {
                void runAction(
                  () => api.revertCommit(repoPath, hash),
                  "正在还原…",
                );
              },
            );
          }}
          onCheckoutCommit={(commit) =>
            setCheckoutTarget({ commit, branchName: "" })
          }
          onResetCommit={(commit) => setResetTarget(commit)}
          stashes={stashes}
          stashMessage={stashMessage}
          onStashMessage={setStashMessage}
          stashIncludeUntracked={stashIncludeUntracked}
          onStashIncludeUntracked={setStashIncludeUntracked}
          onStash={() =>
            runAction(async () => {
              await api.createStash(
                repoPath,
                stashMessage,
                stashIncludeUntracked,
              );
              setStashMessage("");
            })
          }
          onPopStash={(index) =>
            void runAction(async () => {
              const out = await api.popStash(repoPath, index);
              setStashPreview(null);
              return out;
            }, "正在弹出储藏…")
          }
          onApplyStash={(index) =>
            void runAction(async () => {
              const out = await api.applyStash(repoPath, index);
              setStashPreview(null);
              return out;
            }, "正在应用储藏…")
          }
          onShowStash={(index) => {
            void runAction(async () => {
              const text = await api.showStash(repoPath, index);
              setStashPreview(text);
              setPane("stash");
              return "已加载储藏内容";
            }, "正在查看储藏…");
          }}
          onDropStash={(index) => {
            withConfirm(`丢弃 stash@{${index}}？`, () => {
              void runAction(async () => {
                const out = await api.dropStash(repoPath, index);
                setStashPreview(null);
                return out;
              }, "正在丢弃储藏…");
            });
          }}
          stashPreview={stashPreview}
          onClearStashPreview={() => setStashPreview(null)}
          tags={tags}
          tagName={tagName}
          onTagName={setTagName}
          tagMessage={tagMessage}
          onTagMessage={setTagMessage}
          onTagsEnriched={setTags}
          onCreateTag={() =>
            runAction(async () => {
              await api.tagCreate(
                repoPath,
                tagName.trim(),
                tagMessage.trim() || null,
              );
              setTagName("");
              setTagMessage("");
            })
          }
          compareLeft={compareLeft}
          compareRight={compareRight}
          onCompareLeft={setCompareLeft}
          onCompareRight={setCompareRight}
          onCompare={() => {
            void runAction(async () => {
              const text = await api.compareRefs(
                repoPath,
                compareLeft.trim(),
                compareRight.trim(),
              );
              setCompareResult(text);
              return "比较完成";
            }, "正在比较…");
          }}
          compareResult={compareResult}
          remotes={remotes}
          onPushTag={(name, remote) => {
            if (!ensureFeature("push")) return;
            const url = remotes.find((r) => r.name === remote)?.url ?? "";
            const platform = labelRemotePlatform(remote, url);
            void runAction(
              () => api.tagPush(repoPath, name, remote),
              `正在推送标签到 ${platform}…`,
            );
          }}
          onPushAllTags={(remote) => {
            if (!ensureFeature("push")) return;
            const url = remotes.find((r) => r.name === remote)?.url ?? "";
            const platform = labelRemotePlatform(remote, url);
            withConfirm(
              i18n(loc, "tags.pushAllConfirm")
                .replace("{platform}", platform)
                .replace("{remote}", remote),
              () => {
                void runAction(
                  () => api.tagPushAll(repoPath, remote),
                  `正在推送全部标签到 ${platform}…`,
                );
              },
            );
          }}
          onDeleteTag={(name) => {
            withConfirm(
              i18n(loc, "tags.deleteLocalConfirm").replace("{name}", name),
              () => {
                void runAction(
                  () => api.tagDelete(repoPath, name),
                  "正在删除本地标签…",
                );
              },
            );
          }}
          onDeleteRemoteTag={(name, remote) => {
            if (!ensureFeature("push")) return;
            const url = remotes.find((r) => r.name === remote)?.url ?? "";
            const platform = labelRemotePlatform(remote, url);
            withConfirm(
              i18n(loc, "tags.deleteRemoteConfirm")
                .replace("{name}", name)
                .replace("{platform}", platform)
                .replace("{remote}", remote),
              () => {
                void runAction(
                  () => api.tagDeleteRemote(repoPath, name, remote),
                  `正在从 ${platform} 删除远程标签…`,
                );
              },
            );
          }}
          onDeleteTagEverywhere={(tag) => {
            if (!ensureFeature("push")) return;
            const isLocal = tag.local !== false;
            const present = tag.remotes || [];
            const targets = [
              ...(isLocal ? [i18n(loc, "tags.deleteAllLocal")] : []),
              ...present.map((r) => r.platform || r.remote),
            ];
            if (targets.length === 0) return;
            withConfirm(
              i18n(loc, "tags.deleteAllConfirm")
                .replace("{name}", tag.name)
                .replace("{targets}", targets.join("、")),
              () => {
                // Drop the row immediately so extras refresh cannot blank the list.
                setTags((prev) => prev.filter((t) => t.name !== tag.name));
                void runAction(async () => {
                  const notes: string[] = [];
                  for (const r of present) {
                    try {
                      notes.push(
                        await api.tagDeleteRemote(repoPath, tag.name, r.remote),
                      );
                    } catch (e) {
                      notes.push(`${r.platform || r.remote}：${failureLine(e)}`);
                    }
                  }
                  if (isLocal) {
                    try {
                      notes.push(await api.tagDelete(repoPath, tag.name));
                    } catch (e) {
                      notes.push(`本地：${failureLine(e)}`);
                    }
                  }
                  return notes.filter(Boolean).join("\n") || "已删除";
                }, `正在全删标签 ${tag.name}…`).then((ok) => {
                  if (!ok || !repoPath) return;
                  void api
                    .getTags(repoPath, true)
                    .then(setTags)
                    .catch(() => {});
                });
              },
            );
          }}
          terminalText={terminal}
          onClearTerminal={() => setTerminal("")}
          terminalWallpaperUrl={terminalWallpaperUrl}
          terminalWallpaperKind={prefs.terminalWallpaperKind}
          terminalWallpaperScrim={prefs.terminalWallpaperScrim}
          locale={prefs.locale || "zh-CN"}
          releaseOwner={releaseTarget.owner}
          releaseRepo={releaseTarget.repo}
          releaseGiteeOwner={releaseGiteeTarget.owner}
          releaseGiteeRepo={releaseGiteeTarget.repo}
          releasePlatform={releasePlatform}
          onReleasePlatform={setReleasePlatform}
          giteeLoggedIn={Boolean(accounts?.gitee.loggedIn)}
          githubLogin={accounts?.github.login || ""}
          giteeLogin={accounts?.gitee.login || ""}
          releaseDefaultTag=""
          githubLoggedIn={Boolean(accounts?.github.loggedIn)}
          updateBusy={updateBusy}
          onUpdateBusy={(busy) => {
            setUpdateBusy(busy);
            if (!busy) {
              setWikiProgress(null);
              setReleaseProgress(null);
            }
          }}
          wikiProgress={wikiProgress}
          onNotice={setNotice}
          onError={setError}
          onOpenAuth={(provider) =>
            promptPlatformLogin(
              provider,
              provider === "gitee" ? "使用 Gitee" : "使用 GitHub",
            )
          }
          releaseAllowed={prefs.permissions.release}
          wikiAllowed={prefs.permissions.wiki}
          pagesAllowed={prefs.permissions.pages}
          collabAllowed={prefs.permissions.collab}
          collabInitialTab={collabInitialTab}
          collabCreatePrNonce={collabCreatePrNonce}
          currentBranch={status?.branch ?? ""}
          localBranchNames={branches.map((b) => b.name)}
          remoteBranches={remoteBranches}
          pushRemoteName={activePushRemote ?? "origin"}
          giteeRemoteName={
            remotes.find((r) => r.name === "gitee")?.name ||
            remotes.find((r) => /gitee\.com/i.test(r.url))?.name ||
            "gitee"
          }
          onOpLogRetry={async (retry) => {
            if (!repoPath) return;
            if (retry.type === "pull") {
              await runAction(
                () => api.pull(repoPath, false, Boolean(retry.rebase)),
                retry.rebase ? "正在变基拉取…" : "正在拉取…",
                { retry },
              );
              return;
            }
            if (retry.type === "fetch") {
              const remote = retry.all
                ? "all"
                : retry.remote || defaultRemoteName;
              await runAction(
                () => api.fetch(repoPath, remote),
                retry.all
                  ? "正在获取全部远程…"
                  : remote
                    ? `正在获取 ${remote}…`
                    : "正在获取…",
                { retry },
              );
              return;
            }
            if (retry.type === "push") {
              if (!ensureFeature("push")) return;
              const remote = retry.remote ?? activePushRemote;
              if (!ensureLoggedInForPush(remote)) return;
              await runAction(
                () => api.push(repoPath, Boolean(retry.force), null, remote),
                remote && remote !== defaultRemoteName
                  ? `正在推送到 ${remote}…`
                  : "正在推送…",
                { retry },
              );
            }
          }}
          onOpenCollab={(tab, opts) => {
            if (!ensureFeature("collab")) return;
            setCollabInitialTab(tab);
            if (overviewPlatform === "gitee") setReleasePlatform("gitee");
            else if (overviewPlatform === "github") setReleasePlatform("github");
            if (opts?.createPr) setCollabCreatePrNonce((n) => n + 1);
            setPane("collab");
          }}
          onCollabRepoChanged={() => {
            if (repoPath) void refresh(repoPath, { background: true });
          }}
          onFeatureDenied={(feature) => {
            void ensureFeature(feature);
          }}
          onConfigureReleaseRepo={() => openSettings("behavior")}
          updateProgress={updateProgress}
          releaseProgress={releaseProgress}
          onRunCommand={(line) => {
            if (busyRef.current) {
              setNotice("当前有操作进行中，请稍候再试");
              return;
            }
            if (!ensureFeature("terminal")) return;
            void (async () => {
              const ok = await confirmAction(
                `在仓库目录执行命令？\n\n${line}\n\n可在设置 → 权限中关闭「内置终端」。`,
                { title: "执行终端命令", danger: true, confirmLabel: "执行" },
              );
              if (!ok) return;
            setTerminal((prev) => `${prev}$ ${line}\n`);
            busyRef.current = true;
            setNotice("正在执行命令…");
            setError(null);
            void api
              .runCommand(repoPath, line)
              .then(async (output) => {
                if (output.trim()) {
                  setTerminal((prev) => `${prev}${output.trimEnd()}\n`);
                }
                setNotice("命令已执行");
                busyRef.current = false;
                await refresh(repoPath, { background: true });
              })
              .catch((e) => {
                const message = String(e);
                setTerminal((prev) => `${prev}${message}\n`);
                setNotice(null);
                setError(failureLine(e));
                busyRef.current = false;
              });
            })();
          }}
          busy={false}
        />
        )}
      </div>
    </div>
    </>
  );
}
