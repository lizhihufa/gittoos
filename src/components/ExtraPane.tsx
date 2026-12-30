import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  layoutCommitGraph,
  parseRefBadges,
  type GraphRow,
} from "../commitGraph";
import type {
  CommitInfo,
  ReflogInfo,
  RemoteInfo,
  StashInfo,
  TagInfo,
} from "../types";
import {
  labelRemotePlatform,
  platformBadgeClass,
} from "../remoteLabels";
import { CommitGraphCell } from "./CommitGraphCell";
import { ConflictEditor } from "./ConflictEditor";
import { DiffLines } from "./DiffLines";
import { DiffView, type DiffViewMode } from "./DiffView";
import { t as i18n } from "../i18n";
import { classifyReflogAction } from "../reflogAction";
import {
  ReleaseManager,
  type ReleasePlatform,
} from "./ReleaseManager";
import { WikiManager } from "./WikiManager";
import { PagesManager } from "./PagesManager";
import { CollabPane } from "./CollabPane";
import type { CollabTab } from "../types";
import {
  OverviewPane,
  type OverviewPlatform,
} from "./OverviewPane";
import { Terminal } from "./Terminal";
import { api } from "../api";
import { writeTextExempt } from "../copyGuard";
import type { ThemeStyleId } from "../themeCatalog";
import type { BranchInfo, RepoStatus } from "../types";

type CommitMenuState = {
  commit: CommitInfo;
  x: number;
  y: number;
};

const HISTORY_WIDTH_KEY = "qingzhi.historyListWidth";
const HISTORY_WIDTH_DEFAULT = 380;
const HISTORY_WIDTH_MIN = 240;
const HISTORY_WIDTH_MAX = 720;

function readHistoryListWidth(): number {
  try {
    const raw = localStorage.getItem(HISTORY_WIDTH_KEY);
    const n = raw ? Number(raw) : HISTORY_WIDTH_DEFAULT;
    if (!Number.isFinite(n)) return HISTORY_WIDTH_DEFAULT;
    return Math.min(HISTORY_WIDTH_MAX, Math.max(HISTORY_WIDTH_MIN, n));
  } catch {
    return HISTORY_WIDTH_DEFAULT;
  }
}

import {
  DEFAULT_EXTRA_PANE_ENABLED,
  DEFAULT_EXTRA_PANE_ORDER,
  PANE_I18N_KEY,
  visibleExtraPanes,
  type ExtraPaneEnabled,
  type ExtraPaneId,
} from "../extraPanePrefs";
import { OpLogPane } from "./OpLogPane";

export type Pane = ExtraPaneId;

interface Props {
  pane: Pane;
  onPane: (pane: Pane) => void;
  extraPaneOrder?: ExtraPaneId[];
  extraPaneEnabled?: ExtraPaneEnabled;
  overviewStatus?: RepoStatus | null;
  overviewBranches?: BranchInfo[];
  overviewPlatform?: OverviewPlatform;
  onOverviewPlatform?: (p: OverviewPlatform) => void;
  overviewGithubOwner?: string;
  overviewGithubRepo?: string;
  overviewGiteeOwner?: string;
  overviewGiteeRepo?: string;
  overviewRepoPath?: string | null;
  themeStyle?: ThemeStyleId;
  diffPath: string | null;
  diffStaged: boolean;
  diffText: string;
  diffLoading: boolean;
  hasChanges?: boolean;
  allowHunks?: boolean;
  diffViewMode?: DiffViewMode;
  onDiffViewMode?: (mode: DiffViewMode) => void;
  onApplyHunk?: (
    patch: string,
    reverse: boolean,
  ) => void | boolean | Promise<void | boolean>;
  onDiscardHunk?: (
    patch: string,
  ) => void | boolean | Promise<void | boolean>;
  onBlame?: () => void;
  showCommitGraph?: boolean;
  commits: CommitInfo[];
  historyScope?: string | null;
  onClearHistoryScope?: () => void;
  selectedHash: string | null;
  commitPatch: string;
  patchLoading: boolean;
  onSelectCommit: (hash: string) => void;
  onCherryPick: (hash: string) => void;
  onRevert: (hash: string) => void;
  onCheckoutCommit: (commit: CommitInfo) => void;
  onResetCommit: (commit: CommitInfo) => void;
  stashes: StashInfo[];
  stashMessage: string;
  onStashMessage: (value: string) => void;
  stashIncludeUntracked: boolean;
  onStashIncludeUntracked: (value: boolean) => void;
  onStash: () => void;
  onPopStash: (index: number) => void;
  onApplyStash: (index: number) => void;
  onShowStash: (index: number) => void;
  onDropStash: (index: number) => void;
  stashPreview: string | null;
  onClearStashPreview: () => void;
  tags: TagInfo[];
  tagName: string;
  onTagName: (value: string) => void;
  tagMessage: string;
  onTagMessage: (value: string) => void;
  onCreateTag: () => void;
  onPushTag: (name: string, remote: string) => void;
  onPushAllTags: (remote: string) => void;
  onDeleteTag: (name: string) => void;
  onDeleteRemoteTag: (name: string, remote: string) => void;
  /** Delete local (if any) + every remote that currently has the tag. */
  onDeleteTagEverywhere?: (tag: TagInfo) => void;
  /** Optional: refresh tag list with remote presence (Tags pane). */
  onTagsEnriched?: (tags: TagInfo[]) => void;
  remotes?: RemoteInfo[];
  compareLeft: string;
  compareRight: string;
  onCompareLeft: (value: string) => void;
  onCompareRight: (value: string) => void;
  onCompare: () => void;
  compareResult: string | null;
  showReflog?: boolean;
  reflogEntries?: ReflogInfo[];
  selectedReflogIndex?: number | null;
  onToggleReflog?: () => void;
  onSelectReflog?: (entry: ReflogInfo) => void;
  blameText?: string | null;
  onClearBlame?: () => void;
  /** When set, diff pane shows the built-in conflict editor. */
  conflictContent?: string | null;
  conflictLoading?: boolean;
  onSaveConflict?: (content: string, stage: boolean) => void;
  onCloseConflict?: () => void;
  onOpenConflict?: () => void;
  fileConflicted?: boolean;
  terminalText: string;
  onClearTerminal: () => void;
  onRunCommand: (line: string) => void;
  busy: boolean;
  terminalWallpaperUrl?: string | null;
  terminalWallpaperKind?: "image" | "video" | "none";
  terminalWallpaperScrim?: number;
  releaseOwner: string;
  releaseRepo: string;
  releaseGiteeOwner: string;
  releaseGiteeRepo: string;
  releaseDefaultTag: string;
  releasePlatform: ReleasePlatform;
  onReleasePlatform: (p: ReleasePlatform) => void;
  githubLoggedIn: boolean;
  giteeLoggedIn: boolean;
  githubLogin?: string;
  giteeLogin?: string;
  updateBusy: boolean;
  onUpdateBusy: (busy: boolean) => void;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
  onOpenAuth: (provider: "github" | "gitee") => void;
  /** When false, Release pane actions are blocked (Settings → 权限). */
  releaseAllowed?: boolean;
  /** When false, Wiki pane actions are blocked (Settings → 权限). */
  wikiAllowed?: boolean;
  /** When false, GitHub Pages pane actions are blocked (Settings → 权限). */
  pagesAllowed?: boolean;
  /** When false, Collab pane actions are blocked (Settings → 权限). */
  collabAllowed?: boolean;
  collabInitialTab?: CollabTab;
  /** Bump to open the create-PR form prefilled for the current branch. */
  collabCreatePrNonce?: number;
  currentBranch?: string;
  localBranchNames?: string[];
  remoteBranches?: import("../types").RemoteBranchInfo[];
  pushRemoteName?: string;
  giteeRemoteName?: string;
  onFeatureDenied?: (feature: "release" | "wiki" | "pages" | "collab") => void;
  onCollabRepoChanged?: () => void;
  onOpenCollab?: (
    tab: CollabTab,
    opts?: { createPr?: boolean },
  ) => void;
  onOpLogRetry?: (
    retry: import("../opLogStore").OpLogRetry,
    entry: import("../opLogStore").OpLogEntry,
  ) => void | Promise<void>;
  onConfigureReleaseRepo?: () => void;
  updateProgress: { percent: number; label: string } | null;
  /** Publish / save-notes progress — separate from app update banner. */
  releaseProgress?: { percent: number; label: string } | null;
  wikiProgress?: { percent: number; label: string } | null;
  locale?: string;
}

function TagsPaneView({
  loc,
  busy,
  tags,
  tagName,
  onTagName,
  tagMessage,
  onTagMessage,
  onCreateTag,
  onPushTag,
  onPushAllTags,
  onDeleteTag,
  onDeleteRemoteTag,
  onDeleteTagEverywhere,
  remotes,
  repoPath,
  onTagsEnriched,
}: {
  loc: string;
  busy: boolean;
  tags: TagInfo[];
  tagName: string;
  onTagName: (value: string) => void;
  tagMessage: string;
  onTagMessage: (value: string) => void;
  onCreateTag: () => void;
  onPushTag: (name: string, remote: string) => void;
  onPushAllTags: (remote: string) => void;
  onDeleteTag: (name: string) => void;
  onDeleteRemoteTag: (name: string, remote: string) => void;
  onDeleteTagEverywhere?: (tag: TagInfo) => void;
  remotes: RemoteInfo[];
  repoPath?: string | null;
  onTagsEnriched?: (tags: TagInfo[]) => void;
}) {
  const enrichGenRef = useRef(0);

  useEffect(() => {
    const path = repoPath?.trim();
    if (!path || !onTagsEnriched) return;
    let cancelled = false;
    const gen = ++enrichGenRef.current;
    void api
      .getTags(path, true)
      .then((next) => {
        if (!cancelled && gen === enrichGenRef.current) onTagsEnriched(next);
      })
      .catch(() => {
        /* keep local tags from extras */
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, onTagsEnriched]);

  const remoteOptions = useMemo(
    () =>
      remotes.map((r) => ({
        name: r.name,
        url: r.url,
        platform: labelRemotePlatform(r.name, r.url),
      })),
    [remotes],
  );

  const [targetRemote, setTargetRemote] = useState("");

  useEffect(() => {
    if (remoteOptions.length === 0) {
      setTargetRemote("");
      return;
    }
    setTargetRemote((prev) => {
      if (prev && remoteOptions.some((r) => r.name === prev)) return prev;
      const github = remoteOptions.find((r) => r.platform === "GitHub");
      const gitee = remoteOptions.find((r) => r.platform === "Gitee");
      const origin = remoteOptions.find((r) => r.name === "origin");
      return (github || origin || gitee || remoteOptions[0])!.name;
    });
  }, [remoteOptions]);

  const targetMeta =
    remoteOptions.find((r) => r.name === targetRemote) || null;
  const targetPlatform = targetMeta?.platform || targetRemote || i18n(loc, "tags.noRemote");

  return (
    <div className="panel tags-pane">
      <div className="tags-compose">
        <div className="tags-compose-fields">
          <label className="tags-field">
            <span className="tags-field-label">
              {i18n(loc, "tags.nameLabel")}
            </span>
            <input
              value={tagName}
              onChange={(e) => onTagName(e.target.value)}
              placeholder={i18n(loc, "tags.namePh")}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="tags-field">
            <span className="tags-field-label">
              {i18n(loc, "tags.annotateLabel")}
            </span>
            <input
              value={tagMessage}
              onChange={(e) => onTagMessage(e.target.value)}
              placeholder={i18n(loc, "tags.annotatePh")}
              disabled={busy}
            />
          </label>
        </div>
        <div className="tags-compose-actions">
          <label className="tags-target">
            <span className="tags-field-label">{i18n(loc, "tags.target")}</span>
            <select
              value={targetRemote}
              disabled={busy || remoteOptions.length === 0}
              onChange={(e) => setTargetRemote(e.target.value)}
            >
              {remoteOptions.length === 0 ? (
                <option value="">{i18n(loc, "tags.noRemote")}</option>
              ) : (
                remoteOptions.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.platform} · {r.name}
                  </option>
                ))
              )}
            </select>
          </label>
          <button
            type="button"
            className="pane-btn pane-btn--primary"
            disabled={busy || !tagName.trim()}
            onClick={onCreateTag}
          >
            {i18n(loc, "tags.create")}
          </button>
          <button
            type="button"
            className="pane-btn pane-btn--soft"
            disabled={busy || tags.length === 0 || !targetRemote}
            onClick={() => onPushAllTags(targetRemote)}
            title={i18n(loc, "tags.pushAllTitle")}
          >
            {i18n(loc, "tags.pushAll")} · {targetPlatform}
          </button>
        </div>
      </div>

      <div className="tags-list-head">
        <strong>
          {i18n(loc, "tags.listTitle")}
          {tags.length > 0 ? (
            <span className="tags-count">{tags.length}</span>
          ) : null}
        </strong>
        <span className="muted small">{i18n(loc, "tags.hint")}</span>
      </div>

      {tags.length === 0 ? (
        <div className="tags-empty muted">{i18n(loc, "tags.empty")}</div>
      ) : (
        <ul className="tags-list">
          {tags.map((tag) => {
            const isLocal = tag.local !== false;
            const present = tag.remotes || [];
            const presentNames = new Set(present.map((r) => r.remote));
            const localOnly = isLocal && present.length === 0;
            const remoteOnly = !isLocal && present.length > 0;
            const missingRemotes = remoteOptions.filter(
              (r) => !presentNames.has(r.name),
            );
            return (
              <li key={tag.name} className="tags-item">
                <div className="tags-item-info">
                  <div className="tags-item-title">
                    <span className="tags-item-name">{tag.name}</span>
                    {tag.tip ? (
                      <code className="tags-item-tip">{tag.tip}</code>
                    ) : null}
                  </div>
                  <div className="tags-item-places">
                    {isLocal && (
                      <span
                        className={`remote-platform-badge is-local${
                          localOnly ? " is-local-only" : ""
                        }`}
                      >
                        {localOnly
                          ? i18n(loc, "tags.localOnly")
                          : i18n(loc, "tags.local")}
                      </span>
                    )}
                    {remoteOnly && (
                      <span className="remote-platform-badge is-other">
                        {i18n(loc, "tags.remoteOnly")}
                      </span>
                    )}
                    {present.map((r) => (
                      <span
                        key={`${tag.name}:${r.remote}`}
                        className={`remote-platform-badge ${platformBadgeClass(
                          r.platform,
                        )}`}
                        title={`${r.platform} · ${r.remote}${
                          r.tip ? ` · ${r.tip}` : ""
                        }`}
                      >
                        {r.platform}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="tags-item-actions">
                  {isLocal &&
                    missingRemotes.map((r) => (
                      <button
                        key={`push:${tag.name}:${r.name}`}
                        type="button"
                        className="pane-btn pane-btn--soft pane-btn--sm"
                        disabled={busy}
                        title={`${r.platform} · ${r.name}`}
                        onClick={() => onPushTag(tag.name, r.name)}
                      >
                        {i18n(loc, "tags.pushTo").replace(
                          "{platform}",
                          r.platform,
                        )}
                      </button>
                    ))}
                  <button
                    type="button"
                    className="pane-btn pane-btn--danger pane-btn--sm"
                    disabled={busy || !isLocal}
                    title={
                      isLocal
                        ? i18n(loc, "tags.deleteLocalConfirm").split("\n")[0]
                        : i18n(loc, "tags.noLocalHint")
                    }
                    onClick={() => onDeleteTag(tag.name)}
                  >
                    {i18n(loc, "tags.delete")}
                  </button>
                  {present.map((r) => (
                    <button
                      key={`delr:${tag.name}:${r.remote}`}
                      type="button"
                      className="pane-btn pane-btn--ghost pane-btn--sm"
                      disabled={busy}
                      title={i18n(loc, "tags.deleteRemoteTitle")}
                      onClick={() => onDeleteRemoteTag(tag.name, r.remote)}
                    >
                      {i18n(loc, "tags.deleteRemoteOn").replace(
                        "{platform}",
                        r.platform,
                      )}
                    </button>
                  ))}
                  {onDeleteTagEverywhere &&
                    (isLocal || present.length > 0) && (
                      <button
                        type="button"
                        className="pane-btn pane-btn--danger pane-btn--sm"
                        disabled={busy}
                        title={i18n(loc, "tags.deleteAllTitle")}
                        onClick={() => onDeleteTagEverywhere(tag)}
                      >
                        {i18n(loc, "tags.deleteAll")}
                      </button>
                    )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ExtraPane(props: Props) {
  const [commitSearch, setCommitSearch] = useState("");
  const [reflogSearch, setReflogSearch] = useState("");
  const [hoverLane, setHoverLane] = useState<number | null>(null);
  const [commitMenu, setCommitMenu] = useState<CommitMenuState | null>(null);
  const [historyListWidth, setHistoryListWidth] = useState(readHistoryListWidth);
  const historyPaneRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const loc = props.locale || "zh-CN";

  useEffect(() => {
    if (!commitMenu) return;
    const close = () => setCommitMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [commitMenu]);

  useEffect(() => {
    setCommitMenu(null);
  }, [props.pane, props.selectedHash]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_WIDTH_KEY, String(historyListWidth));
    } catch {
      /* ignore */
    }
  }, [historyListWidth]);

  function onHistorySplitPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startW: historyListWidth };
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    document.body.classList.add("is-col-resizing");
  }

  function onHistorySplitPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    const pane = historyPaneRef.current;
    const maxFromPane = pane
      ? Math.max(HISTORY_WIDTH_MIN, pane.clientWidth - 220)
      : HISTORY_WIDTH_MAX;
    const next = dragRef.current.startW + (e.clientX - dragRef.current.startX);
    setHistoryListWidth(
      Math.min(
        Math.min(HISTORY_WIDTH_MAX, maxFromPane),
        Math.max(HISTORY_WIDTH_MIN, next),
      ),
    );
  }

  function onHistorySplitPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    document.body.classList.remove("is-col-resizing");
  }

  const filteredReflog = useMemo(() => {
    const entries = props.reflogEntries ?? [];
    const q = reflogSearch.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => {
      const hay = [
        e.selector,
        e.action,
        e.subject,
        e.shortHash,
        e.hash,
        e.date,
      ]
        .join("\n")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [props.reflogEntries, reflogSearch]);

  const filteredCommits = useMemo(() => {
    const raw = commitSearch.trim();
    if (!raw) return props.commits;
    const tokens = raw.split(/\s+/).filter(Boolean);
    const authors: string[] = [];
    const refs: string[] = [];
    const rest: string[] = [];
    for (const tok of tokens) {
      const mAuthor = /^author:(.+)$/i.exec(tok);
      const mRef = /^(?:ref|branch):(.+)$/i.exec(tok);
      if (mAuthor?.[1]) authors.push(mAuthor[1].toLowerCase());
      else if (mRef?.[1]) refs.push(mRef[1].toLowerCase());
      else rest.push(tok.toLowerCase());
    }
    const q = rest.join(" ");
    return props.commits.filter((c) => {
      if (
        authors.length > 0 &&
        !authors.some((a) => (c.author || "").toLowerCase().includes(a))
      ) {
        return false;
      }
      if (refs.length > 0) {
        const refHay = String(c.refs ?? "").toLowerCase();
        if (!refs.some((r) => refHay.includes(r))) return false;
      }
      if (!q) return true;
      const hay = [
        c.subject,
        c.hash,
        c.shortHash,
        c.author,
        c.date,
        c.refs ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [props.commits, commitSearch]);

  const graphRows = useMemo(() => {
    // Only build the graph while History is open — avoids work on every refresh.
    if (props.pane !== "history") return [];
    if (props.showCommitGraph === false) {
      return filteredCommits.map(
        (commit): GraphRow => ({
          commit,
          lane: 0,
          through: [0],
          edges: [{ lane: 0 }],
          segments: [
            {
              kind: "rail",
              colorLane: 0,
              fromLane: 0,
              toLane: 0,
              fromY: 0,
              toY: 1,
            },
          ],
          width: 1,
          isTip: false,
          isMerge: false,
        }),
      );
    }
    return layoutCommitGraph(filteredCommits);
  }, [filteredCommits, props.showCommitGraph, props.pane]);

  return (
    <section className="extra">
      <div className="tabs">
        {visibleExtraPanes(
          props.extraPaneOrder ?? DEFAULT_EXTRA_PANE_ORDER,
          props.extraPaneEnabled ?? DEFAULT_EXTRA_PANE_ENABLED,
          props.pane,
        ).map((id) => (
          <button
            key={id}
            type="button"
            className={props.pane === id ? "tab active" : "tab"}
            onClick={() => props.onPane(id)}
          >
            {i18n(loc, PANE_I18N_KEY[id])}
          </button>
        ))}
      </div>
      {props.pane === "overview" && (
        <OverviewPane
          status={props.overviewStatus ?? null}
          commits={props.commits}
          branches={props.overviewBranches ?? []}
          repoPath={props.overviewRepoPath ?? null}
          locale={loc}
          themeStyle={props.themeStyle}
          githubOwner={props.overviewGithubOwner ?? ""}
          githubRepo={props.overviewGithubRepo ?? ""}
          giteeOwner={props.overviewGiteeOwner ?? ""}
          giteeRepo={props.overviewGiteeRepo ?? ""}
          githubLoggedIn={props.githubLoggedIn}
          giteeLoggedIn={props.giteeLoggedIn}
          platform={props.overviewPlatform ?? "local"}
          onPlatform={(p) => props.onOverviewPlatform?.(p)}
          onOpenAuth={props.onOpenAuth}
          onOpenCollab={props.onOpenCollab}
        />
      )}
      {props.pane === "diff" &&
        (props.conflictLoading || props.conflictContent != null ? (
          props.conflictLoading || props.conflictContent == null ? (
            <p className="muted pad">正在加载冲突文件…</p>
          ) : (
            <ConflictEditor
              path={props.diffPath ?? ""}
              content={props.conflictContent}
              busy={props.busy}
              onSave={(content, stage) => props.onSaveConflict?.(content, stage)}
              onCancel={props.onCloseConflict}
            />
          )
        ) : props.blameText ? (
          <div className="panel pad-block blame-panel">
            <div className="history-detail-head">
              <strong>文件追溯（blame）</strong>
              <button
                type="button"
                className="pane-btn pane-btn--sm"
                onClick={props.onClearBlame}
              >
                关闭
              </button>
            </div>
            <DiffLines
              className="diff patch blame-text"
              text={props.blameText}
              empty="没有可显示的追溯内容"
            />
          </div>
        ) : (
          <>
            {props.fileConflicted && props.onOpenConflict && (
              <div className="conflict-open-bar">
                <span className="muted small">
                  该文件有合并冲突，可用内置编辑器处理标记。
                </span>
                <button
                  type="button"
                  className="primary"
                  disabled={props.busy}
                  onClick={props.onOpenConflict}
                >
                  打开冲突编辑器
                </button>
              </div>
            )}
            <DiffView
              locale={loc}
              path={props.diffPath}
              staged={props.diffStaged}
              text={props.diffText}
              loading={props.diffLoading}
              hasChanges={props.hasChanges}
              busy={props.busy}
              allowHunks={props.allowHunks}
              viewMode={props.diffViewMode}
              onViewMode={props.onDiffViewMode}
              onApplyHunk={props.onApplyHunk}
              onDiscardHunk={props.onDiscardHunk}
              onBlame={props.onBlame}
            />
          </>
        ))}
      {props.pane === "history" && (
        <div
          className="split-pane history-pane"
          ref={historyPaneRef}
          style={{
            gridTemplateColumns: `${historyListWidth}px 6px minmax(0, 1fr)`,
          }}
        >
          <div className="history-list-pane">
            <div className="history-list-head">
              <strong>{props.showReflog ? i18n(loc, "history.reflog") : i18n(loc, "history.title")}</strong>
              <span className="row-actions">
                <span className="muted small">
                  {props.showReflog
                    ? i18n(loc, "history.count").replace(
                        "{n}",
                        `${filteredReflog.length}${
                          reflogSearch.trim() &&
                          filteredReflog.length !==
                            (props.reflogEntries?.length ?? 0)
                            ? ` / ${props.reflogEntries?.length ?? 0}`
                            : ""
                        }`,
                      )
                    : i18n(loc, "history.count").replace(
                        "{n}",
                        `${filteredCommits.length}${
                          commitSearch.trim() ||
                          props.commits.length !== filteredCommits.length
                            ? ` / ${props.commits.length}`
                            : ""
                        }`,
                      )}
                </span>
                {props.onToggleReflog && (
                  <button
                    type="button"
                    className="pane-btn pane-btn--sm"
                    disabled={props.busy}
                    onClick={props.onToggleReflog}
                  >
                    {props.showReflog ? i18n(loc, "history.commits") : i18n(loc, "history.reflog")}
                  </button>
                )}
              </span>
            </div>
            {props.showReflog ? (
              <>
                <p className="muted small history-reflog-hint">
                  {i18n(loc, "history.reflogHint")}
                </p>
                <div className="history-search-row">
                  <input
                    value={reflogSearch}
                    onChange={(e) => setReflogSearch(e.target.value)}
                    placeholder={i18n(loc, "history.reflogSearchPh")}
                    disabled={props.busy}
                  />
                </div>
                <ul className="record-list history-commit-list history-reflog-list">
                  {(props.reflogEntries?.length ?? 0) === 0 && (
                    <li className="history-empty muted">
                      {i18n(loc, "history.emptyReflog")}
                    </li>
                  )}
                  {(props.reflogEntries?.length ?? 0) > 0 &&
                    filteredReflog.length === 0 && (
                      <li className="history-empty muted">
                        {i18n(loc, "history.noMatch")}
                      </li>
                    )}
                  {filteredReflog.map((entry) => {
                    const classified = classifyReflogAction(
                      entry.action || entry.subject,
                    );
                    const selected =
                      props.selectedReflogIndex === entry.index ||
                      (props.selectedReflogIndex == null &&
                        props.selectedHash === entry.hash);
                    const title =
                      classified.detail ||
                      entry.action ||
                      entry.subject ||
                      i18n(loc, "history.noSubject");
                    const sub =
                      entry.subject &&
                      entry.subject !== classified.detail &&
                      !title.includes(entry.subject)
                        ? entry.subject
                        : "";
                    return (
                      <li
                        key={`${entry.index}-${entry.hash}`}
                        className={`commit-row reflog-row${
                          selected ? " is-selected" : ""
                        }`}
                      >
                        <button
                          type="button"
                          className={`commit-main reflog-main${
                            selected ? " active" : ""
                          }`}
                          title={i18n(loc, "history.reflogRowTitle")}
                          onClick={() => props.onSelectReflog?.(entry)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const pad = 8;
                            const menuW = 168;
                            const menuH = 160;
                            const x = Math.min(
                              e.clientX,
                              window.innerWidth - menuW - pad,
                            );
                            const y = Math.min(
                              e.clientY,
                              window.innerHeight - menuH - pad,
                            );
                            setCommitMenu({
                              commit: {
                                hash: entry.hash,
                                shortHash: entry.shortHash,
                                author: "",
                                date: entry.date,
                                subject: entry.subject || entry.action || "",
                              },
                              x: Math.max(pad, x),
                              y: Math.max(pad, y),
                            });
                          }}
                        >
                          <span
                            className={`reflog-rail kind-${classified.kind}`}
                            aria-hidden
                          />
                          <span className="reflog-body">
                            <span className="reflog-top">
                              <span className="reflog-selector">
                                {entry.selector || `HEAD@{${entry.index}}`}
                              </span>
                              <span
                                className={`reflog-kind kind-${classified.kind}`}
                              >
                                {i18n(loc, classified.labelKey)}
                              </span>
                              <span className="hash commit-hash">
                                {entry.shortHash}
                              </span>
                              {entry.date ? (
                                <span className="reflog-date muted small">
                                  {entry.date}
                                </span>
                              ) : null}
                            </span>
                            <span className="reflog-title">{title}</span>
                            {sub ? (
                              <span className="reflog-sub muted small">
                                {sub}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <>
            {props.historyScope ? (
              <div className="history-scope-bar">
                <span className="muted small">{i18n(loc, "history.fileHistory").replace("{path}", props.historyScope)}</span>
                <button
                  type="button"
                  className="pane-btn pane-btn--sm"
                  disabled={props.busy}
                  onClick={props.onClearHistoryScope}
                >
                  {i18n(loc, "history.showAll")}
                </button>
              </div>
            ) : null}
            <div className="history-search-row">
              <input
                value={commitSearch}
                onChange={(e) => setCommitSearch(e.target.value)}
                placeholder={i18n(loc, "history.searchPh")}
                disabled={props.busy}
              />
            </div>
            <div className="history-compare-row">
              <label className="history-compare-field is-left">
                <span className="history-compare-label">{i18n(loc, "history.left")}</span>
                <input
                  value={props.compareLeft}
                  onChange={(e) => props.onCompareLeft(e.target.value)}
                  placeholder={i18n(loc, "history.compareLeftPh")}
                  disabled={props.busy}
                  aria-label={i18n(loc, "history.compareLeftAria")}
                />
              </label>
              <span className="history-compare-vs" aria-hidden="true">
                →
              </span>
              <label className="history-compare-field is-right">
                <span className="history-compare-label">{i18n(loc, "history.right")}</span>
                <input
                  value={props.compareRight}
                  onChange={(e) => props.onCompareRight(e.target.value)}
                  placeholder={i18n(loc, "history.compareRightPh")}
                  disabled={props.busy}
                  aria-label={i18n(loc, "history.compareRightAria")}
                />
              </label>
              <button
                type="button"
                className="pane-btn pane-btn--sm history-compare-run"
                disabled={
                  props.busy ||
                  !props.compareLeft.trim() ||
                  !props.compareRight.trim()
                }
                onClick={props.onCompare}
              >
                {i18n(loc, "history.compare")}
              </button>
            </div>
            {props.compareResult ? (
              <DiffLines
                className="diff patch history-compare-result"
                text={props.compareResult}
                empty={i18n(loc, "history.noDiff")}
              />
            ) : null}
            <ul className="record-list commit-graph-list history-commit-list history-timeline">
              {filteredCommits.length === 0 && (
                <li className="history-empty muted">
                  {props.commits.length === 0
                    ? i18n(loc, "history.emptyCommits")
                    : i18n(loc, "history.noMatch")}
                </li>
              )}
              {graphRows.map((row) => {
                const badges = parseRefBadges(row.commit.refs);
                const selected = props.selectedHash === row.commit.hash;
                const laneHot = hoverLane !== null && row.lane === hoverLane;
                const c = row.commit;
                return (
                  <li
                    key={c.hash}
                    className={`commit-row timeline-row${
                      selected ? " is-selected" : ""
                    }${laneHot ? " is-lane-hot" : ""}${
                      row.isTip ? " is-tip" : ""
                    }${row.isMerge ? " is-merge" : ""}`}
                    onMouseEnter={() => setHoverLane(row.lane)}
                    onMouseLeave={() => setHoverLane(null)}
                  >
                    <button
                      type="button"
                      className={`commit-main timeline-main${
                        selected ? " active" : ""
                      }`}
                      title={i18n(loc, "history.rowTitle")}
                      onClick={() => props.onSelectCommit(c.hash)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const pad = 8;
                        const menuW = 168;
                        const menuH = 200;
                        const x = Math.min(
                          e.clientX,
                          window.innerWidth - menuW - pad,
                        );
                        const y = Math.min(
                          e.clientY,
                          window.innerHeight - menuH - pad,
                        );
                        // Right-click: actions only — do not open the commit.
                        setCommitMenu({
                          commit: c,
                          x: Math.max(pad, x),
                          y: Math.max(pad, y),
                        });
                      }}
                    >
                      {props.showCommitGraph !== false ? (
                        <CommitGraphCell
                          row={row}
                          hoverLane={hoverLane}
                          selected={selected}
                          colW={13}
                        />
                      ) : (
                        <span
                          className={`timeline-dot${
                            row.isTip ? " is-tip" : ""
                          }${selected ? " is-selected" : ""}`}
                          aria-hidden
                        />
                      )}
                      <span
                        className="timeline-body timeline-body--oneline"
                        title={`${c.subject || i18n(loc, "history.noSubject")}${
                          badges.length ? ` · ${badges.join(", ")}` : ""
                        } · ${c.hash}`}
                      >
                        <span className="subject commit-subject timeline-subject">
                          {c.subject || i18n(loc, "history.noSubject")}
                        </span>
                        {c.date ? (
                          <span className="timeline-date muted small">
                            {c.date}
                          </span>
                        ) : null}
                        <span className="timeline-author muted">
                          {c.author}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {commitMenu ? (
              <div
                className="commit-ctx-menu"
                style={{ left: commitMenu.x, top: commitMenu.y }}
                role="menu"
                onClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => e.preventDefault()}
              >
                <div className="commit-ctx-head muted small">
                  {commitMenu.commit.shortHash} ·{" "}
                  {(commitMenu.commit.subject || "").slice(0, 28)}
                  {(commitMenu.commit.subject || "").length > 28 ? "…" : ""}
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const hash = commitMenu.commit.hash;
                    setCommitMenu(null);
                    void writeTextExempt(hash)
                      .then(() => {
                        props.onNotice(i18n(loc, "history.copiedHash").replace("{hash}", hash.slice(0, 7)));
                      })
                      .catch((err) => {
                        props.onError(
                          err instanceof Error
                            ? err.message
                            : i18n(loc, "history.copyFail"),
                        );
                      });
                  }}
                >
                  {i18n(loc, "history.copyHash")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={props.busy}
                  onClick={() => {
                    props.onCherryPick(commitMenu.commit.hash);
                    setCommitMenu(null);
                  }}
                >
                  {i18n(loc, "history.cherryPick")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={props.busy}
                  onClick={() => {
                    props.onRevert(commitMenu.commit.hash);
                    setCommitMenu(null);
                  }}
                >
                  {i18n(loc, "history.revert")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={props.busy}
                  onClick={() => {
                    props.onCheckoutCommit(commitMenu.commit);
                    setCommitMenu(null);
                  }}
                >
                  {i18n(loc, "history.checkout")}
                </button>
                <div className="commit-ctx-sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="is-danger"
                  disabled={props.busy}
                  onClick={() => {
                    props.onResetCommit(commitMenu.commit);
                    setCommitMenu(null);
                  }}
                >
                  {i18n(loc, "history.reset")}
                </button>
              </div>
            ) : null}
              </>
            )}
          </div>
          <div
            className="history-splitter"
            role="separator"
            aria-orientation="vertical"
            aria-label={i18n(loc, "history.resizeAria")}
            title={i18n(loc, "history.resizeTitle")}
            onPointerDown={onHistorySplitPointerDown}
            onPointerMove={onHistorySplitPointerMove}
            onPointerUp={onHistorySplitPointerUp}
            onPointerCancel={onHistorySplitPointerUp}
          />
          <div className="history-detail-pane">
            {props.patchLoading ? (
              <div className="history-detail-empty muted">{i18n(loc, "history.loading")}</div>
            ) : props.selectedHash ? (
              <>
                <div className="history-detail-head">
                  <strong>{i18n(loc, "history.changes")}</strong>
                  <span className="hash commit-hash">
                    {props.selectedHash.slice(0, 7)}
                  </span>
                </div>
                <DiffLines
                  className="diff patch history-patch"
                  text={props.commitPatch}
                  empty={i18n(loc, "history.emptyPatch")}
                />
              </>
            ) : (
              <div className="history-detail-empty">
                <strong>{i18n(loc, "history.pick")}</strong>
                <p className="muted small">
                  {i18n(loc, "history.pickHint")}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
      {props.pane === "stash" && (
        <div
          className={`panel pad-block stash-pane${
            props.stashPreview ? " is-previewing" : ""
          }`}
        >
          <div className="stash-toolbar">
            <p className="stash-hint muted">{i18n(loc, "stash.hint")}</p>
            <div className="stash-create">
              <input
                value={props.stashMessage}
                onChange={(e) => props.onStashMessage(e.target.value)}
                placeholder={i18n(loc, "stash.msgPh")}
                aria-label={i18n(loc, "stash.msgPh")}
              />
              <button
                type="button"
                className="pane-btn pane-btn--primary"
                disabled={props.busy}
                onClick={props.onStash}
              >
                {i18n(loc, "stash.do")}
              </button>
            </div>
            <label className="check stash-option">
              <input
                type="checkbox"
                checked={props.stashIncludeUntracked}
                onChange={(e) =>
                  props.onStashIncludeUntracked(e.target.checked)
                }
                disabled={props.busy}
              />
              {i18n(loc, "stash.includeUntracked")}
            </label>
          </div>
          <div className="stash-body">
            <div className="stash-list-col">
              <div className="stash-list-head">{i18n(loc, "stash.list")}</div>
              <ul className="stash-list">
                {props.stashes.length === 0 && (
                  <li className="muted pad">{i18n(loc, "stash.empty")}</li>
                )}
                {props.stashes.map((stash) => (
                  <li key={stash.index} className="stash-row">
                    <span className="stash-row-msg" title={stash.message}>
                      <span className="stash-row-ref">
                        stash@{`{${stash.index}}`}
                      </span>
                      {stash.message}
                    </span>
                    <span className="stash-row-actions">
                      <button
                        type="button"
                        className="pane-btn pane-btn--sm pane-btn--soft"
                        disabled={props.busy}
                        title={i18n(loc, "stash.viewTitle")}
                        onClick={() => props.onShowStash(stash.index)}
                      >
                        {i18n(loc, "stash.view")}
                      </button>
                      <button
                        type="button"
                        className="pane-btn pane-btn--sm pane-btn--soft"
                        disabled={props.busy}
                        title={i18n(loc, "stash.applyTitle")}
                        onClick={() => props.onApplyStash(stash.index)}
                      >
                        {i18n(loc, "stash.apply")}
                      </button>
                      <button
                        type="button"
                        className="pane-btn pane-btn--sm pane-btn--soft"
                        disabled={props.busy}
                        title={i18n(loc, "stash.popTitle")}
                        onClick={() => props.onPopStash(stash.index)}
                      >
                        {i18n(loc, "stash.pop")}
                      </button>
                      <button
                        type="button"
                        className="pane-btn pane-btn--sm pane-btn--danger"
                        disabled={props.busy}
                        title={i18n(loc, "stash.dropTitle")}
                        onClick={() => props.onDropStash(stash.index)}
                      >
                        {i18n(loc, "stash.drop")}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {props.stashPreview ? (
              <div className="stash-preview">
                <div className="history-detail-head">
                  <strong>{i18n(loc, "stash.content")}</strong>
                  <button
                    type="button"
                    className="pane-btn pane-btn--sm pane-btn--ghost"
                    onClick={props.onClearStashPreview}
                  >
                    {i18n(loc, "stash.close")}
                  </button>
                </div>
                <DiffLines
                  className="diff patch"
                  text={props.stashPreview}
                  empty={i18n(loc, "stash.emptyDiff")}
                />
              </div>
            ) : null}
          </div>
        </div>
      )}
      {props.pane === "tags" && (
        <TagsPaneView
          loc={loc}
          busy={props.busy}
          tags={props.tags}
          tagName={props.tagName}
          onTagName={props.onTagName}
          tagMessage={props.tagMessage}
          onTagMessage={props.onTagMessage}
          onCreateTag={props.onCreateTag}
          onPushTag={props.onPushTag}
          onPushAllTags={props.onPushAllTags}
          onDeleteTag={props.onDeleteTag}
          onDeleteRemoteTag={props.onDeleteRemoteTag}
          onDeleteTagEverywhere={props.onDeleteTagEverywhere}
          remotes={props.remotes || []}
          repoPath={props.overviewRepoPath ?? null}
          onTagsEnriched={props.onTagsEnriched}
        />
      )}
      {props.pane === "terminal" && (
        <Terminal
          text={props.terminalText}
          onClear={props.onClearTerminal}
          onRun={props.onRunCommand}
          busy={props.busy}
          embedded
          locale={loc}
          wallpaperUrl={props.terminalWallpaperUrl}
          wallpaperKind={props.terminalWallpaperKind}
          wallpaperScrim={props.terminalWallpaperScrim}
        />
      )}
      {props.pane === "releases" && (
        <ReleaseManager
          platform={props.releasePlatform}
          onPlatform={props.onReleasePlatform}
          owner={props.releaseOwner}
          repo={props.releaseRepo}
          giteeOwner={props.releaseGiteeOwner}
          giteeRepo={props.releaseGiteeRepo}
          defaultTag={props.releaseDefaultTag}
          githubLoggedIn={props.githubLoggedIn}
          giteeLoggedIn={props.giteeLoggedIn}
          busy={props.busy || props.updateBusy}
          onBusy={props.onUpdateBusy}
          onNotice={props.onNotice}
          onError={props.onError}
          onOpenAuth={props.onOpenAuth}
          featureAllowed={props.releaseAllowed !== false}
          onFeatureDenied={() => props.onFeatureDenied?.("release")}
          onConfigureRepo={props.onConfigureReleaseRepo}
          progress={props.releaseProgress ?? null}
          locale={loc}
        />
      )}
      {props.pane === "wiki" && (
        <WikiManager
          repoPath={props.overviewRepoPath ?? null}
          platform={props.releasePlatform}
          onPlatform={props.onReleasePlatform}
          owner={props.releaseOwner}
          repo={props.releaseRepo}
          giteeOwner={props.releaseGiteeOwner}
          giteeRepo={props.releaseGiteeRepo}
          githubLoggedIn={props.githubLoggedIn}
          giteeLoggedIn={props.giteeLoggedIn}
          busy={props.busy || props.updateBusy}
          onBusy={props.onUpdateBusy}
          onNotice={props.onNotice}
          onError={props.onError}
          onOpenAuth={props.onOpenAuth}
          featureAllowed={props.wikiAllowed !== false}
          onFeatureDenied={() => props.onFeatureDenied?.("wiki")}
          onConfigureRepo={props.onConfigureReleaseRepo}
          progress={props.wikiProgress ?? null}
          locale={loc}
        />
      )}
      {props.pane === "pages" && (
        <PagesManager
          owner={props.releaseOwner}
          repo={props.releaseRepo}
          currentBranch={props.currentBranch || ""}
          localBranches={props.localBranchNames || []}
          githubLoggedIn={props.githubLoggedIn}
          busy={props.busy || props.updateBusy}
          onBusy={props.onUpdateBusy}
          onNotice={props.onNotice}
          onError={props.onError}
          onOpenAuth={() => props.onOpenAuth("github")}
          featureAllowed={props.pagesAllowed !== false}
          onFeatureDenied={() => props.onFeatureDenied?.("pages")}
          onConfigureRepo={props.onConfigureReleaseRepo}
          locale={loc}
        />
      )}
      {props.pane === "oplog" && (
        <OpLogPane
          locale={loc}
          repoPath={props.overviewRepoPath ?? null}
          busy={props.busy}
          onRetry={props.onOpLogRetry}
        />
      )}
      {props.pane === "collab" && (
        <CollabPane
          platform={props.releasePlatform}
          onPlatform={props.onReleasePlatform}
          owner={props.releaseOwner}
          repo={props.releaseRepo}
          giteeOwner={props.releaseGiteeOwner}
          giteeRepo={props.releaseGiteeRepo}
          githubLoggedIn={props.githubLoggedIn}
          giteeLoggedIn={props.giteeLoggedIn}
          githubLogin={props.githubLogin || ""}
          giteeLogin={props.giteeLogin || ""}
          currentBranch={props.currentBranch || ""}
          branches={props.localBranchNames || []}
          remoteBranches={props.remoteBranches || []}
          repoPath={props.overviewRepoPath ?? null}
          remoteName={props.pushRemoteName || "origin"}
          giteeRemoteName={props.giteeRemoteName || "gitee"}
          initialTab={props.collabInitialTab}
          createPrNonce={props.collabCreatePrNonce}
          busy={props.busy || props.updateBusy}
          onBusy={props.onUpdateBusy}
          onNotice={props.onNotice}
          onError={props.onError}
          onOpenAuth={props.onOpenAuth}
          featureAllowed={props.collabAllowed !== false}
          onFeatureDenied={() => props.onFeatureDenied?.("collab")}
          onConfigureRepo={props.onConfigureReleaseRepo}
          onRepoChanged={props.onCollabRepoChanged}
          locale={loc}
        />
      )}
    </section>
  );
}

