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
import type { CommitInfo, ReflogInfo, StashInfo, TagInfo } from "../types";
import { CommitGraphCell } from "./CommitGraphCell";
import { ConflictEditor } from "./ConflictEditor";
import { DiffLines } from "./DiffLines";
import { DiffView, type DiffViewMode } from "./DiffView";
import { t as i18n } from "../i18n";
import {
  ReleaseManager,
  type ReleasePlatform,
} from "./ReleaseManager";
import { WikiManager } from "./WikiManager";
import {
  OverviewPane,
  type OverviewPlatform,
} from "./OverviewPane";
import { Terminal } from "./Terminal";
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
  onPushTag: (name: string) => void;
  onPushAllTags: () => void;
  onDeleteTag: (name: string) => void;
  onDeleteRemoteTag: (name: string) => void;
  compareLeft: string;
  compareRight: string;
  onCompareLeft: (value: string) => void;
  onCompareRight: (value: string) => void;
  onCompare: () => void;
  compareResult: string | null;
  showReflog?: boolean;
  reflogEntries?: ReflogInfo[];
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
  updateBusy: boolean;
  onUpdateBusy: (busy: boolean) => void;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
  onOpenAuth: (provider: "github" | "gitee") => void;
  /** When false, Release pane actions are blocked (Settings → 权限). */
  releaseAllowed?: boolean;
  /** When false, Wiki pane actions are blocked (Settings → 权限). */
  wikiAllowed?: boolean;
  onFeatureDenied?: (feature: "release" | "wiki") => void;
  onConfigureReleaseRepo?: () => void;
  updateProgress: { percent: number; label: string } | null;
  /** Publish / save-notes progress — separate from app update banner. */
  releaseProgress?: { percent: number; label: string } | null;
  wikiProgress?: { percent: number; label: string } | null;
  locale?: string;
}

export function ExtraPane(props: Props) {
  const [commitSearch, setCommitSearch] = useState("");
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

  const filteredCommits = useMemo(() => {
    const q = commitSearch.trim().toLowerCase();
    if (!q) return props.commits;
    return props.commits.filter((c) => {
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
                        String(props.reflogEntries?.length ?? 0),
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
              <ul className="record-list history-commit-list">
                {(props.reflogEntries?.length ?? 0) === 0 && (
                  <li className="history-empty muted">{i18n(loc, "history.emptyReflog")}</li>
                )}
                {(props.reflogEntries ?? []).map((entry) => (
                  <li key={`${entry.index}-${entry.hash}`} className="commit-row">
                    <button
                      type="button"
                      className="commit-main"
                      onClick={() => props.onSelectReflog?.(entry)}
                    >
                      <span className="commit-body">
                        <span className="commit-top">
                          <span className="hash commit-hash">{entry.shortHash}</span>
                          <span className="muted small">{entry.selector}</span>
                        </span>
                        <span className="subject commit-subject">{entry.subject}</span>
                        <span className="commit-meta muted small">{entry.date}</span>
                      </span>
                    </button>
                    <span className="row-actions history-actions">
                      <button
                        type="button"
                        className="pane-btn pane-btn--soft pane-btn--sm"
                        disabled={props.busy}
                        onClick={() => props.onCheckoutCommit({
                          hash: entry.hash,
                          shortHash: entry.shortHash,
                          author: "",
                          date: entry.date,
                          subject: entry.subject,
                        })}
                      >
                        {i18n(loc, "history.checkoutShort")}
                      </button>
                      <button
                        type="button"
                        className="pane-btn pane-btn--danger pane-btn--sm"
                        disabled={props.busy}
                        onClick={() =>
                          props.onResetCommit({
                            hash: entry.hash,
                            shortHash: entry.shortHash,
                            author: "",
                            date: entry.date,
                            subject: entry.subject,
                          })
                        }
                      >
                        {i18n(loc, "history.resetShort")}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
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
        <div className="panel pad-block">
          <div className="new-branch">
            <input
              value={props.stashMessage}
              onChange={(e) => props.onStashMessage(e.target.value)}
              placeholder={i18n(loc, "stash.msgPh")}
            />
            <button
              type="button"
              className="primary"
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
              onChange={(e) => props.onStashIncludeUntracked(e.target.checked)}
              disabled={props.busy}
            />
            {i18n(loc, "stash.includeUntracked")}
          </label>
          {props.stashPreview ? (
            <div className="stash-preview">
              <div className="history-detail-head">
                <strong>{i18n(loc, "stash.content")}</strong>
                <button
                  type="button"
                  className="pane-btn pane-btn--sm"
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
          <ul className="record-list">
            {props.stashes.length === 0 && (
              <li className="muted pad">
                {i18n(loc, "stash.empty")}
              </li>
            )}
            {props.stashes.map((stash) => (
              <li key={stash.index} className="stash-row">
                <span>
                  stash@{`{${stash.index}}`} {stash.message}
                </span>
                <span className="row-actions">
                  <button
                    type="button"
                    disabled={props.busy}
                    title={i18n(loc, "stash.viewTitle")}
                    onClick={() => props.onShowStash(stash.index)}
                  >
                    {i18n(loc, "stash.view")}
                  </button>
                  <button
                    type="button"
                    disabled={props.busy}
                    title={i18n(loc, "stash.applyTitle")}
                    onClick={() => props.onApplyStash(stash.index)}
                  >
                    {i18n(loc, "stash.apply")}
                  </button>
                  <button
                    type="button"
                    disabled={props.busy}
                    onClick={() => props.onPopStash(stash.index)}
                  >
                    {i18n(loc, "stash.pop")}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={props.busy}
                    onClick={() => props.onDropStash(stash.index)}
                  >
                    {i18n(loc, "stash.drop")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {props.pane === "tags" && (
        <div className="panel pad-block">
          <div className="new-branch">
            <input
              value={props.tagName}
              onChange={(e) => props.onTagName(e.target.value)}
              placeholder={i18n(loc, "tags.namePh")}
            />
            <button
              type="button"
              className="primary"
              disabled={props.busy || !props.tagName.trim()}
              onClick={props.onCreateTag}
            >
              {i18n(loc, "tags.create")}
            </button>
            <button
              type="button"
              disabled={props.busy || props.tags.length === 0}
              onClick={props.onPushAllTags}
              title={i18n(loc, "tags.pushAllTitle")}
            >
              {i18n(loc, "tags.pushAll")}
            </button>
          </div>
          <input
            className="tag-message-input"
            value={props.tagMessage}
            onChange={(e) => props.onTagMessage(e.target.value)}
            placeholder={i18n(loc, "tags.annotatePh")}
            disabled={props.busy}
          />
          <ul className="record-list">
            {props.tags.length === 0 && (
              <li className="muted pad">{i18n(loc, "tags.empty")}</li>
            )}
            {props.tags.map((tag) => (
              <li key={tag.name} className="stash-row">
                <span>
                  {tag.name}{" "}
                  <span className="muted small">{tag.tip}</span>
                </span>
                <span className="row-actions">
                  <button
                    type="button"
                    disabled={props.busy}
                    onClick={() => props.onPushTag(tag.name)}
                  >
                    {i18n(loc, "tags.push")}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={props.busy}
                    onClick={() => props.onDeleteTag(tag.name)}
                  >
                    {i18n(loc, "tags.delete")}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={props.busy}
                    title={i18n(loc, "tags.deleteRemoteTitle")}
                    onClick={() => props.onDeleteRemoteTag(tag.name)}
                  >
                    {i18n(loc, "tags.deleteRemote")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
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
    </section>
  );
}

