import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { t as i18n } from "../i18n";
import { failureLine } from "../statusMessage";
import type {
  BranchInfo,
  CommitInfo,
  LargeFileInfo,
  PlatformRepoStats,
  RepoStatus,
} from "../types";
import type { ThemeStyleId } from "../themeCatalog";
import { buildChangeHeatTree, flattenHeat } from "../viz/changeHeat";
import {
  buildMonthCalendar,
  clampYearMonth,
  compareYearMonth,
  shiftYearMonth,
  yearMonthFromDateKey,
  type YearMonth,
} from "../viz/contribCalendar";
import { loadTimings, type TimingSample } from "../viz/networkTiming";
import {
  FantasyStatCrystals,
  ThemedActivityBars,
  ThemedAuthorBars,
  ThemedCalendar,
  ThemedHeat,
} from "./overview/ThemeCharts";
import { PlatformToggle } from "./PlatformToggle";

export type OverviewPlatform = "local" | "github" | "gitee";

type OverviewStatsCache = {
  stats: PlatformRepoStats;
  at: number;
};

/** Session cache so GitHub ↔ Gitee switch paints instantly. */
const overviewStatsCache = new Map<string, OverviewStatsCache>();
const OVERVIEW_STATS_TTL_MS = 5 * 60 * 1000;

function overviewStatsKey(
  platform: OverviewPlatform,
  owner: string,
  repo: string,
): string {
  return `${platform}|${owner}|${repo}`.toLowerCase();
}

const SKINNED_THEMES = new Set<ThemeStyleId>([
  "tech",
  "inkwash",
  "cyberpunk",
  "fantasy",
]);

function isSkinnedTheme(skin: ThemeStyleId): boolean {
  return SKINNED_THEMES.has(skin);
}

function themeCardClass(
  skin: ThemeStyleId,
  kind?: "parchment" | "crystal" | "glass",
) {
  if (!isSkinnedTheme(skin)) return "overview-chart-card";
  if (kind === "parchment") {
    return "overview-chart-card overview-chart-card--parchment";
  }
  if (kind === "crystal") {
    return "overview-chart-card overview-chart-card--crystal";
  }
  return "overview-chart-card overview-chart-card--glass";
}

type Props = {
  status: RepoStatus | null;
  commits: CommitInfo[];
  branches: BranchInfo[];
  repoPath?: string | null;
  locale?: string;
  themeStyle?: ThemeStyleId;
  githubOwner: string;
  githubRepo: string;
  giteeOwner: string;
  giteeRepo: string;
  githubLoggedIn: boolean;
  giteeLoggedIn: boolean;
  platform: OverviewPlatform;
  onPlatform: (p: OverviewPlatform) => void;
  onOpenAuth: (provider: "github" | "gitee") => void;
  onOpenCollab?: (
    tab: "members" | "prs" | "issues",
    opts?: { createPr?: boolean },
  ) => void;
};

function dayKey(dateStr: string): string {
  const m = /(\d{4}-\d{2}-\d{2})/.exec(dateStr);
  if (m) return m[1]!;
  return dateStr.slice(0, 10) || dateStr || "?";
}

const LANG_COLORS = [
  "#1a7a62",
  "#355c7d",
  "#c45c26",
  "#5b4b8a",
  "#2a6f7f",
  "#8a5a00",
];

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function runTone(status: string, conclusion: string): string {
  const c = (conclusion || "").toLowerCase();
  const s = (status || "").toLowerCase();
  if (c === "success") return "is-ok";
  if (c === "failure" || c === "timed_out") return "is-fail";
  if (c === "cancelled") return "is-muted";
  if (s === "in_progress" || s === "queued") return "is-run";
  return "is-muted";
}

export function OverviewPane(props: Props) {
  const loc = props.locale || "zh-CN";
  const skin = props.themeStyle ?? "qingzhi";
  const status = props.status;
  const changes = status?.changes ?? [];
  const staged = changes.filter((c) => c.staged).length;
  const unstaged = changes.filter((c) => c.unstaged || c.untracked).length;
  const conflicted = changes.filter((c) => c.conflicted).length;

  const [, setCacheTick] = useState(0);
  const bumpCache = () => setCacheTick((n) => n + 1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [largeFiles, setLargeFiles] = useState<LargeFileInfo[]>([]);
  const [timings, setTimings] = useState<TimingSample[]>(() => loadTimings());

  const activity = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of props.commits.slice(0, 120)) {
      const key = dayKey(c.date);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    const days = [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14);
    const max = Math.max(1, ...days.map(([, n]) => n));
    return { days, max };
  }, [props.commits]);

  const authors = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of props.commits.slice(0, 120)) {
      const name = (c.author || "?").trim() || "?";
      map.set(name, (map.get(name) ?? 0) + 1);
    }
    const list = [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const max = Math.max(1, ...list.map(([, n]) => n));
    return { list, max };
  }, [props.commits]);

  const heatRows = useMemo(() => {
    const tree = buildChangeHeatTree(changes);
    return flattenHeat(tree).slice(0, 18);
  }, [changes]);
  const heatMax = Math.max(1, ...heatRows.map((r) => r.count));

  const [commitDates, setCommitDates] = useState<string[]>([]);
  const [gitSizeBytes, setGitSizeBytes] = useState<number | null>(null);
  const [calCursor, setCalCursor] = useState<YearMonth>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const calMax: YearMonth = (() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  })();
  const calMin = useMemo<YearMonth>(() => {
    const first = commitDates[0]
      ? yearMonthFromDateKey(commitDates[0])
      : null;
    return first ?? calMax;
  }, [commitDates, calMax.year, calMax.month]);
  const calendar = useMemo(
    () =>
      buildMonthCalendar(
        commitDates.length > 0 ? commitDates : props.commits,
        calCursor.year,
        calCursor.month,
      ),
    [commitDates, props.commits, calCursor.year, calCursor.month],
  );
  const calendarWeeks = useMemo(() => {
    const weeks: (typeof calendar)[] = [];
    for (let i = 0; i < calendar.length; i += 7) {
      weeks.push(calendar.slice(i, i + 7));
    }
    return weeks;
  }, [calendar]);
  const calendarMonthLabel = useMemo(() => {
    const y = calCursor.year;
    const m = String(calCursor.month + 1).padStart(2, "0");
    return loc.startsWith("zh") ? `${y}年${Number(m)}月` : `${y}-${m}`;
  }, [calCursor.year, calCursor.month, loc]);
  const calendarWeekdays = useMemo(
    () =>
      loc.startsWith("zh")
        ? ["日", "一", "二", "三", "四", "五", "六"]
        : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
    [loc],
  );
  const calCanPrev = compareYearMonth(calCursor, calMin) > 0;
  const calCanNext = compareYearMonth(calCursor, calMax) < 0;

  const branchRows = useMemo(() => {
    return [...props.branches]
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || a.name.localeCompare(b.name))
      .slice(0, 12);
  }, [props.branches]);

  const timingSeries = useMemo(() => {
    const samples = timings.slice(-16);
    const max = Math.max(1, ...samples.map((s) => s.ms));
    return { samples, max };
  }, [timings]);

  const platformTarget = useMemo(() => {
    if (props.platform === "github") {
      return {
        owner: props.githubOwner,
        repo: props.githubRepo,
        loggedIn: props.githubLoggedIn,
      };
    }
    if (props.platform === "gitee") {
      return {
        owner: props.giteeOwner,
        repo: props.giteeRepo,
        loggedIn: props.giteeLoggedIn,
      };
    }
    return null;
  }, [
    props.platform,
    props.githubOwner,
    props.githubRepo,
    props.giteeOwner,
    props.giteeRepo,
    props.githubLoggedIn,
    props.giteeLoggedIn,
  ]);

  useEffect(() => {
    if (props.platform !== "local") return;
    setTimings(loadTimings());
  }, [props.platform, props.status?.ahead, props.status?.behind, props.commits.length]);

  useEffect(() => {
    if (props.platform !== "local" || !props.repoPath) {
      return;
    }
    let cancelled = false;
    void api
      .listStagedLargeFiles(props.repoPath, 100 * 1024)
      .then((files) => {
        if (!cancelled) setLargeFiles(files.slice(0, 10));
      })
      .catch(() => {
        if (!cancelled) setLargeFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [props.platform, props.repoPath, changes.length]);

  useEffect(() => {
    if (!props.repoPath) {
      setCommitDates([]);
      setGitSizeBytes(null);
      return;
    }
    let cancelled = false;
    void api
      .getCommitDates(props.repoPath)
      .then((dates) => {
        if (cancelled) return;
        setCommitDates(dates);
        const first = dates[0] ? yearMonthFromDateKey(dates[0]) : null;
        if (first) {
          setCalCursor((cur) => {
            const now = new Date();
            const max = { year: now.getFullYear(), month: now.getMonth() };
            // Prefer current month; clamp so we never sit before repo creation.
            return clampYearMonth(cur, first, max);
          });
        }
      })
      .catch(() => {
        if (!cancelled) setCommitDates([]);
      });
    void api
      .getRepoGitSize(props.repoPath)
      .then((n) => {
        if (!cancelled) setGitSizeBytes(n);
      })
      .catch(() => {
        if (!cancelled) setGitSizeBytes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [props.repoPath, props.commits.length]);

  const activeStatsKey =
    props.platform !== "local" &&
    platformTarget?.owner &&
    platformTarget?.repo &&
    platformTarget.loggedIn
      ? overviewStatsKey(
          props.platform,
          platformTarget.owner,
          platformTarget.repo,
        )
      : "";

  // Read cache synchronously on each render so platform switches never flash
  // a loading empty state while waiting for useEffect.
  const cachedForActive = activeStatsKey
    ? overviewStatsCache.get(activeStatsKey)
    : undefined;
  const displayStats = activeStatsKey
    ? (cachedForActive?.stats ?? null)
    : null;
  const displayLoading = Boolean(activeStatsKey) && !displayStats && loading;

  useLayoutEffect(() => {
    if (!activeStatsKey) {
      setLoading(false);
      setError(
        props.platform !== "local" &&
          platformTarget &&
          !platformTarget.owner
          ? i18n(loc, "overview.needRepo")
          : null,
      );
      return;
    }
    const cached = overviewStatsCache.get(activeStatsKey);
    if (cached) {
      setError(null);
      setLoading(false);
    } else {
      setLoading(true);
      setError(null);
    }
  }, [activeStatsKey, props.platform, platformTarget, loc]);

  useEffect(() => {
    if (!activeStatsKey || !platformTarget) return;
    if (!platformTarget.owner || !platformTarget.repo) return;
    if (!platformTarget.loggedIn) return;

    const key = activeStatsKey;
    const platform = props.platform as "github" | "gitee";
    const cached = overviewStatsCache.get(key);
    const fresh =
      cached != null && Date.now() - cached.at < OVERVIEW_STATS_TTL_MS;
    if (fresh) return;

    let cancelled = false;
    if (!cached) setLoading(true);
    void api
      .getPlatformRepoStats(platform, platformTarget.owner, platformTarget.repo)
      .then((data) => {
        overviewStatsCache.set(key, { stats: data, at: Date.now() });
        if (
          !cancelled &&
          overviewStatsKey(
            platform,
            platformTarget.owner,
            platformTarget.repo,
          ) === key
        ) {
          bumpCache();
          setError(null);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (cancelled) return;
        if (cached) {
          // Keep cached stats; soft-warn without replacing the whole pane.
          setError(`cached:${failureLine(e)}`);
          setLoading(false);
          return;
        }
        setError(failureLine(e));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeStatsKey, props.platform, platformTarget]);

  // Prefetch the other host so the first GitHub↔Gitee flip is also instant.
  useEffect(() => {
    const targets: {
      platform: "github" | "gitee";
      owner: string;
      repo: string;
      loggedIn: boolean;
    }[] = [
      {
        platform: "github",
        owner: props.githubOwner,
        repo: props.githubRepo,
        loggedIn: props.githubLoggedIn,
      },
      {
        platform: "gitee",
        owner: props.giteeOwner,
        repo: props.giteeRepo,
        loggedIn: props.giteeLoggedIn,
      },
    ];
    for (const t of targets) {
      if (!t.loggedIn || !t.owner.trim() || !t.repo.trim()) continue;
      const key = overviewStatsKey(t.platform, t.owner, t.repo);
      const cached = overviewStatsCache.get(key);
      if (cached && Date.now() - cached.at < OVERVIEW_STATS_TTL_MS) continue;
      void api
        .getPlatformRepoStats(t.platform, t.owner, t.repo)
        .then((data) => {
          overviewStatsCache.set(key, { stats: data, at: Date.now() });
          if (
            props.platform === t.platform &&
            overviewStatsKey(t.platform, t.owner, t.repo) === key
          ) {
            bumpCache();
            setLoading(false);
            setError(null);
          }
        })
        .catch(() => {
          /* prefetch is best-effort */
        });
    }
  }, [
    props.githubOwner,
    props.githubRepo,
    props.githubLoggedIn,
    props.giteeOwner,
    props.giteeRepo,
    props.giteeLoggedIn,
    props.platform,
  ]);

  const contribMax = Math.max(
    1,
    ...(displayStats?.contributors.map((c) => c.contributions) ?? [1]),
  );
  const largeMax = Math.max(1, ...largeFiles.map((f) => f.size));
  const openIssuesOnly = displayStats
    ? Math.max(0, displayStats.openIssues - (displayStats.openPrs ?? 0))
    : 0;

  return (
    <div className="panel pad-block overview-pane">
      <div className="overview-toolbar">
        <PlatformToggle
          value={props.platform}
          aria-label="Overview source"
          onChange={props.onPlatform}
          options={[
            { id: "local", label: i18n(loc, "overview.sourceLocal") },
            { id: "github", label: "GitHub" },
            { id: "gitee", label: "Gitee" },
          ]}
        />
        {props.platform !== "local" && platformTarget ? (
          <span className="muted small overview-repo-label">
            {platformTarget.owner && platformTarget.repo
              ? `${platformTarget.owner}/${platformTarget.repo}`
              : i18n(loc, "overview.needRepo")}
          </span>
        ) : null}
      </div>

      {props.platform === "local" ? (
        <>
          <div className="overview-grid">
            <div
              className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
            >
              <span className="overview-stat-label">
                {i18n(loc, "overview.branch")}
              </span>
              <strong className="overview-stat-value">
                {status?.isDetached
                  ? i18n(loc, "overview.detached")
                  : status?.branch || "—"}
              </strong>
              <span className="muted small">
                {i18n(loc, "overview.branchesCount").replace(
                  "{n}",
                  String(props.branches.length),
                )}
              </span>
              {skin === "fantasy" ? <FantasyStatCrystals /> : null}
            </div>
            <div
              className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
            >
              <span className="overview-stat-label">
                {i18n(loc, "overview.sync")}
              </span>
              <strong className="overview-stat-value">
                ↑{status?.ahead ?? 0} · ↓{status?.behind ?? 0}
              </strong>
              <span className="muted small">
                {status?.operation
                  ? `${i18n(loc, "overview.operation")}: ${status.operation}`
                  : i18n(loc, "overview.syncHint")}
              </span>
              {props.onOpenCollab && status?.branch && !status.isDetached ? (
                <button
                  type="button"
                  className="pane-btn pane-btn--soft pane-btn--sm overview-stat-action"
                  onClick={() =>
                    props.onOpenCollab?.("prs", { createPr: true })
                  }
                >
                  {i18n(loc, "overview.openPr")}
                </button>
              ) : null}
              {skin === "fantasy" ? <FantasyStatCrystals /> : null}
            </div>
            <div
              className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
            >
              <span className="overview-stat-label">
                {i18n(loc, "overview.changes")}
              </span>
              <strong className="overview-stat-value">
                {staged}/{unstaged}
                {conflicted > 0 ? ` · !${conflicted}` : ""}
              </strong>
              <span className="muted small">
                {i18n(loc, "overview.changesHint")}
              </span>
              {skin === "fantasy" ? <FantasyStatCrystals /> : null}
            </div>
            <div
              className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
            >
              <span className="overview-stat-label">
                {i18n(loc, "overview.gitSize")}
              </span>
              <strong className="overview-stat-value">
                {gitSizeBytes == null
                  ? "—"
                  : gitSizeBytes < 1024 * 1024
                    ? formatBytes(gitSizeBytes)
                    : `${(gitSizeBytes / (1024 * 1024)).toFixed(1)} MB`}
              </strong>
              <span className="muted small">
                {i18n(loc, "overview.gitSizeHint").replace(
                  "{n}",
                  String(props.commits.length),
                )}
              </span>
              {skin === "fantasy" ? <FantasyStatCrystals /> : null}
            </div>
          </div>

          <div className={`overview-charts overview-charts--${skin}`}>
            <div className={themeCardClass(skin, "crystal")}>
              <h5>{i18n(loc, "overview.activity")}</h5>
              {activity.days.length === 0 ? (
                <p className="muted small">{i18n(loc, "overview.noActivity")}</p>
              ) : (
                <ThemedActivityBars
                  skin={skin}
                  days={activity.days}
                  max={activity.max}
                  ariaLabel={i18n(loc, "overview.activity")}
                />
              )}
            </div>

            <div className={themeCardClass(skin)}>
              <h5>{i18n(loc, "overview.authors")}</h5>
              {authors.list.length === 0 ? (
                <p className="muted small">{i18n(loc, "overview.noActivity")}</p>
              ) : (
                <ThemedAuthorBars
                  skin={skin}
                  list={authors.list}
                  max={authors.max}
                />
              )}
            </div>

            <div className={themeCardClass(skin)}>
              <h5>{i18n(loc, "overview.calendar")}</h5>
              <ThemedCalendar
                skin={skin}
                weeks={calendarWeeks}
                weekdays={calendarWeekdays}
                monthLabel={calendarMonthLabel}
                ariaLabel={i18n(loc, "overview.calendar")}
                canPrev={calCanPrev}
                canNext={calCanNext}
                onPrev={() =>
                  setCalCursor((c) =>
                    clampYearMonth(shiftYearMonth(c, -1), calMin, calMax),
                  )
                }
                onNext={() =>
                  setCalCursor((c) =>
                    clampYearMonth(shiftYearMonth(c, 1), calMin, calMax),
                  )
                }
              />
              {calendar.every((d) => !d.inMonth || d.count === 0) ? (
                <p className="muted small" style={{ marginTop: "0.45rem" }}>
                  {i18n(loc, "overview.noActivity")}
                </p>
              ) : null}
            </div>

            <div className={themeCardClass(skin, "parchment")}>
              <h5>{i18n(loc, "overview.heat")}</h5>
              {heatRows.length === 0 ? (
                <p className="muted small">{i18n(loc, "overview.heatEmpty")}</p>
              ) : (
                <ThemedHeat skin={skin} rows={heatRows} max={heatMax} />
              )}
            </div>

            <div className={themeCardClass(skin, "parchment")}>
              <h5>{i18n(loc, "overview.branches")}</h5>
              {branchRows.length === 0 ? (
                <p className="muted small">—</p>
              ) : (
                <ul className="overview-branch-topo">
                  {branchRows.map((b, i) => (
                    <li
                      key={b.name}
                      className={b.isCurrent ? "is-current" : undefined}
                    >
                      <span className="overview-branch-rail" aria-hidden>
                        <i style={{ top: `${(i / Math.max(1, branchRows.length - 1)) * 100}%` }} />
                      </span>
                      <div className="overview-branch-meta">
                        <strong>{b.name}</strong>
                        <span className="muted small">
                          {b.tip.slice(0, 7)}
                          {b.upstream ? ` · ${b.upstream}` : ""}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={themeCardClass(skin, "parchment")}>
              <h5>{i18n(loc, "overview.largeFiles")}</h5>
              {largeFiles.length === 0 ? (
                <p className="muted small">{i18n(loc, "overview.largeEmpty")}</p>
              ) : (
                <ul className="overview-hbars">
                  {largeFiles.map((f) => (
                    <li key={f.path}>
                      <div className="overview-hbar-meta">
                        <span title={f.path}>
                          {f.path.replace(/\\/g, "/").split("/").pop() || f.path}
                        </span>
                        <span className="muted">{f.sizeLabel || formatBytes(f.size)}</span>
                      </div>
                      <div className="overview-hbar-track">
                        <i style={{ width: `${(f.size / largeMax) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={`${themeCardClass(skin)} overview-chart-card--wide`}>
              <h5>{i18n(loc, "overview.timing")}</h5>
              {timingSeries.samples.length === 0 ? (
                <p className="muted small">{i18n(loc, "overview.timingEmpty")}</p>
              ) : (
                <div
                  className="overview-timing"
                  role="img"
                  aria-label={i18n(loc, "overview.timing")}
                >
                  {timingSeries.samples.map((s, i) => (
                    <div
                      key={`${s.at}-${i}`}
                      className={`overview-timing-col kind-${s.kind}`}
                      title={`${s.kind} · ${formatMs(s.ms)}${s.label ? ` · ${s.label}` : ""}`}
                    >
                      <div
                        className="overview-timing-bar"
                        style={{
                          height: `${Math.max(10, (s.ms / timingSeries.max) * 100)}%`,
                        }}
                      />
                      <span className="overview-bar-label">{s.kind[0]}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          {platformTarget && !platformTarget.loggedIn ? (
            <div className={`${themeCardClass(skin)} overview-empty`}>
              <p className="muted">
                {i18n(
                  loc,
                  props.platform === "gitee"
                    ? "overview.needGiteeLogin"
                    : "overview.needGithubLogin",
                )}
              </p>
              <button
                type="button"
                className="pane-btn pane-btn--primary pane-btn--sm"
                onClick={() =>
                  props.onOpenAuth(
                    props.platform === "gitee" ? "gitee" : "github",
                  )
                }
              >
                {i18n(loc, "overview.login")}
              </button>
            </div>
          ) : displayLoading ? (
            <div className={`${themeCardClass(skin)} overview-empty`}>
              <p className="muted">{i18n(loc, "overview.loading")}</p>
            </div>
          ) : displayStats ? (
            <>
              {error?.startsWith("cached:") ? (
                <p className="muted small overview-cache-warn">
                  {i18n(loc, "overview.cacheStale").replace(
                    "{error}",
                    error.slice("cached:".length),
                  )}
                </p>
              ) : null}
              <div
                className={`${themeCardClass(skin)} overview-platform-head`}
              >
                <div>
                  <strong>{displayStats.fullName || `${displayStats.owner}/${displayStats.repo}`}</strong>
                  {displayStats.description ? (
                    <p className="muted small overview-desc">{displayStats.description}</p>
                  ) : null}
                  <p className="muted small overview-caps">
                    {props.platform === "github"
                      ? i18n(loc, "overview.capsGithub")
                      : i18n(loc, "overview.capsGitee")}
                  </p>
                </div>
                <span className="muted small">
                  {displayStats.privateRepo
                    ? i18n(loc, "overview.private")
                    : i18n(loc, "overview.public")}
                  {displayStats.language ? ` · ${displayStats.language}` : ""}
                </span>
              </div>

              <div className="overview-grid overview-grid--platform">
                <div
                  className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
                >
                  <span className="overview-stat-label">Stars</span>
                  <strong className="overview-stat-value">{displayStats.stars}</strong>
                </div>
                <div
                  className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
                >
                  <span className="overview-stat-label">Forks</span>
                  <strong className="overview-stat-value">{displayStats.forks}</strong>
                </div>
                <div
                  className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
                >
                  <span className="overview-stat-label">
                    {i18n(loc, "overview.watchers")}
                  </span>
                  <strong className="overview-stat-value">{displayStats.watchers}</strong>
                </div>
                <div
                  className={`overview-stat${isSkinnedTheme(skin) ? " overview-stat--crystal" : ""}`}
                >
                  <span className="overview-stat-label">
                    {i18n(loc, "overview.issues")}
                  </span>
                  <strong className="overview-stat-value">
                    {openIssuesOnly}
                  </strong>
                </div>
              </div>

              <div className={`overview-charts overview-charts--${skin}`}>
                <div className={themeCardClass(skin, "crystal")}>
                  <h5>{i18n(loc, "overview.board")}</h5>
                  <div className="overview-board">
                    <button
                      type="button"
                      className="overview-board-cell overview-board-hit"
                      onClick={() => props.onOpenCollab?.("issues")}
                    >
                      <span className="muted small">{i18n(loc, "overview.issues")}</span>
                      <strong>{openIssuesOnly}</strong>
                    </button>
                    <button
                      type="button"
                      className="overview-board-cell overview-board-hit"
                      onClick={() => props.onOpenCollab?.("prs")}
                    >
                      <span className="muted small">{i18n(loc, "overview.prs")}</span>
                      <strong>{displayStats.openPrs ?? 0}</strong>
                    </button>
                  </div>
                  <div className="overview-board-stack" aria-hidden>
                    {openIssuesOnly + (displayStats.openPrs ?? 0) > 0 ? (
                      <>
                        <i
                          className="is-issues"
                          style={{
                            width: `${
                              (openIssuesOnly /
                                Math.max(1, openIssuesOnly + (displayStats.openPrs ?? 0))) *
                              100
                            }%`,
                          }}
                        />
                        <i
                          className="is-prs"
                          style={{
                            width: `${
                              ((displayStats.openPrs ?? 0) /
                                Math.max(1, openIssuesOnly + (displayStats.openPrs ?? 0))) *
                              100
                            }%`,
                          }}
                        />
                      </>
                    ) : (
                      <i className="is-empty" style={{ width: "100%" }} />
                    )}
                  </div>
                </div>

                <div className={themeCardClass(skin, "parchment")}>
                  <h5>{i18n(loc, "overview.languages")}</h5>
                  {displayStats.languages.length === 0 ? (
                    <p className="muted small">—</p>
                  ) : (
                    <>
                      <div className="overview-lang-stack" aria-hidden>
                        {displayStats.languages.map((lang, i) => (
                          <i
                            key={lang.name}
                            title={`${lang.name} ${lang.percent.toFixed(1)}%`}
                            style={{
                              width: `${Math.max(lang.percent, 1.5)}%`,
                              background: LANG_COLORS[i % LANG_COLORS.length],
                            }}
                          />
                        ))}
                      </div>
                      <ul className="overview-lang-legend">
                        {displayStats.languages.map((lang, i) => (
                          <li key={lang.name}>
                            <span
                              className="overview-lang-dot"
                              style={{
                                background: LANG_COLORS[i % LANG_COLORS.length],
                              }}
                            />
                            <span>{lang.name}</span>
                            <span className="muted">
                              {lang.percent.toFixed(1)}%
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>

                <div className={themeCardClass(skin, "parchment")}>
                  <h5>{i18n(loc, "overview.contributors")}</h5>
                  {displayStats.contributors.length === 0 ? (
                    <p className="muted small">—</p>
                  ) : (
                    <ul className="overview-hbars">
                      {displayStats.contributors.map((c) => (
                        <li key={c.login}>
                          <div className="overview-hbar-meta">
                            <span>{c.login}</span>
                            <span className="muted">{c.contributions}</span>
                          </div>
                          <div className="overview-hbar-track">
                            <i
                              style={{
                                width: `${(c.contributions / contribMax) * 100}%`,
                              }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {props.platform === "github" ? (
                  <div className={themeCardClass(skin)}>
                    <h5>{i18n(loc, "overview.actions")}</h5>
                    {(displayStats.workflowRuns ?? []).length === 0 ? (
                      <p className="muted small">
                        {i18n(loc, "overview.actionsEmpty")}
                      </p>
                    ) : (
                      <ul className="overview-runs">
                        {(displayStats.workflowRuns ?? []).map((run, i) => (
                          <li key={`${run.name}-${run.createdAt}-${i}`}>
                            <span
                              className={`overview-run-dot ${runTone(run.status, run.conclusion)}`}
                            />
                            <div className="overview-run-meta">
                              <button
                                type="button"
                                className="linkish"
                                disabled={!run.htmlUrl}
                                onClick={() => {
                                  if (run.htmlUrl) void openUrl(run.htmlUrl);
                                }}
                              >
                                {run.name}
                              </button>
                              <span className="muted small">
                                {run.conclusion || run.status}
                                {run.createdAt
                                  ? ` · ${run.createdAt.replace("T", " ").slice(0, 16)}`
                                  : ""}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </div>

              <p className="muted small overview-meta-foot">
                {i18n(loc, "overview.defaultBranch")}:{" "}
                {displayStats.defaultBranch || "—"}
                {displayStats.pushedAt
                  ? ` · ${i18n(loc, "overview.pushedAt")}: ${displayStats.pushedAt.slice(0, 10)}`
                  : ""}
              </p>
            </>
          ) : error ? (
            <div className={`${themeCardClass(skin)} overview-empty`}>
              <p className="overview-error">
                {error.startsWith("cached:") ? error.slice("cached:".length) : error}
              </p>
              {/请先登录|Sign in|登录/i.test(error) ? (
                <button
                  type="button"
                  className="pane-btn pane-btn--primary pane-btn--sm"
                  onClick={() =>
                    props.onOpenAuth(
                      props.platform === "gitee" ? "gitee" : "github",
                    )
                  }
                >
                  {i18n(loc, "overview.login")}
                </button>
              ) : null}
            </div>
          ) : (
            <div className={`${themeCardClass(skin)} overview-empty`}>
              <p className="muted">{i18n(loc, "overview.needRepo")}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
