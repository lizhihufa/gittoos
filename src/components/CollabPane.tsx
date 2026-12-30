import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { confirmAction } from "../confirm";
import { t as i18n } from "../i18n";
import { failureLine } from "../statusMessage";
import type {
  Collaborator,
  CollabPlatform,
  CollabRepoMeta,
  CollabTab,
  IssueComment,
  IssueInfo,
  LabelInfo,
  MilestoneInfo,
  PullRequestInfo,
  RemoteBranchInfo,
} from "../types";
import { stripGitSuffix } from "../githubRepo";
import { PlatformToggle } from "./PlatformToggle";

const META_TTL_MS = 60_000;

type CollabListsCache = {
  members?: Collaborator[];
  prs?: PullRequestInfo[];
  issues?: IssueInfo[];
  labels?: LabelInfo[];
  milestones?: MilestoneInfo[];
  meta?: CollabRepoMeta;
};

/** Session cache so platform switch can paint instantly. */
const collabListsCache = new Map<string, CollabListsCache>();

function collabCacheKey(
  platform: CollabPlatform,
  owner: string,
  repo: string,
): string {
  return `${platform}|${owner}|${repo}`.toLowerCase();
}

type Props = {
  platform: CollabPlatform;
  onPlatform: (p: CollabPlatform) => void;
  owner: string;
  repo: string;
  giteeOwner: string;
  giteeRepo: string;
  githubLoggedIn: boolean;
  giteeLoggedIn: boolean;
  githubLogin?: string;
  giteeLogin?: string;
  currentBranch: string;
  branches: string[];
  /** Used to limit PR base options to branches that exist on the selected platform remote. */
  remoteBranches?: RemoteBranchInfo[];
  repoPath: string | null;
  remoteName: string;
  giteeRemoteName: string;
  initialTab?: CollabTab;
  /** Increment to open create-PR form with current branch prefilled. */
  createPrNonce?: number;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
  onOpenAuth: (provider: "github" | "gitee") => void;
  featureAllowed?: boolean;
  onFeatureDenied?: () => void;
  onConfigureRepo?: () => void;
  onRepoChanged?: () => void;
  locale?: string;
};

function permLabel(loc: string, perm: string): string {
  const p = perm.toLowerCase();
  if (p === "admin" || p === "maintain") return i18n(loc, "collab.perm.admin");
  if (p === "pull" || p === "triage" || p === "read")
    return i18n(loc, "collab.perm.pull");
  return i18n(loc, "collab.perm.push");
}

function stateBadgeClass(state: string, draft?: boolean): string {
  if (draft) return "collab-badge collab-badge--draft";
  const s = state.toLowerCase();
  if (s === "open" || s === "opened") return "collab-badge collab-badge--open";
  if (s === "closed" || s === "merged") return "collab-badge collab-badge--closed";
  return "collab-badge";
}

function formatChatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  const mon = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  if (d.getFullYear() === now.getFullYear()) return `${mon}-${day} ${hh}:${mm}`;
  return `${d.getFullYear()}-${mon}-${day} ${hh}:${mm}`;
}

function shouldShowChatStamp(
  prev: IssueComment | null,
  cur: IssueComment,
): boolean {
  if (!prev) return true;
  const a = new Date(prev.createdAt).getTime();
  const b = new Date(cur.createdAt).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return true;
  return Math.abs(b - a) > 5 * 60 * 1000;
}

const PROGRESS_LABELS = ["in progress", "progress", "进行中", "wip"];

function isProgressIssue(issue: IssueInfo): boolean {
  const state = issue.state.toLowerCase();
  if (state === "closed") return false;
  if (state === "progressing" || state === "progress") return true;
  return issue.labels.some((l) =>
    PROGRESS_LABELS.includes(l.trim().toLowerCase()),
  );
}

function withoutProgressLabels(labels: string[]): string[] {
  return labels.filter(
    (l) => !PROGRESS_LABELS.includes(l.trim().toLowerCase()),
  );
}

function priorityRank(p?: string): number {
  const u = (p || "").toUpperCase();
  if (u === "P0") return 0;
  if (u === "P1") return 1;
  if (u === "P2") return 2;
  if (u === "P3") return 3;
  return 9;
}

export function CollabPane(props: Props) {
  const loc = props.locale || "zh-CN";
  const [tab, setTab] = useState<CollabTab>(props.initialTab || "members");
  const [listState, setListState] = useState<
    "open" | "closed" | "merged" | "all"
  >("open");
  const [filterLabel, setFilterLabel] = useState("");
  const [filterMilestone, setFilterMilestone] = useState("");
  const [loading, setLoading] = useState(false);
  const [members, setMembers] = useState<Collaborator[]>([]);
  const [prs, setPrs] = useState<PullRequestInfo[]>([]);
  const [issues, setIssues] = useState<IssueInfo[]>([]);
  const [repoLabels, setRepoLabels] = useState<LabelInfo[]>([]);
  const [repoMilestones, setRepoMilestones] = useState<MilestoneInfo[]>([]);
  const [selectedPr, setSelectedPr] = useState<PullRequestInfo | null>(null);
  const [selectedIssue, setSelectedIssue] = useState<IssueInfo | null>(null);
  const [comments, setComments] = useState<IssueComment[]>([]);
  const [meta, setMeta] = useState<CollabRepoMeta | null>(null);
  const [reviewerDraft, setReviewerDraft] = useState("");
  const [testerDraft, setTesterDraft] = useState("");
  const [boardDragId, setBoardDragId] = useState<string | null>(null);
  const [boardDropCol, setBoardDropCol] = useState<
    "open" | "progress" | "closed" | null
  >(null);
  const boardDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  const [inviteUser, setInviteUser] = useState("");
  const [invitePerm, setInvitePerm] = useState("push");
  const [prTitle, setPrTitle] = useState("");
  const [prBody, setPrBody] = useState("");
  const [prHead, setPrHead] = useState(props.currentBranch || "");
  const [prBase, setPrBase] = useState("main");
  const [prDraft, setPrDraft] = useState(false);
  const [showCreatePr, setShowCreatePr] = useState(false);
  const [issueTitle, setIssueTitle] = useState("");
  const [issueBody, setIssueBody] = useState("");
  const [issueCreateLabels, setIssueCreateLabels] = useState<string[]>([]);
  const [issueCreateMilestone, setIssueCreateMilestone] = useState("");
  const [issueCreateAssignee, setIssueCreateAssignee] = useState("");
  const [issueCreatePriority, setIssueCreatePriority] = useState("");
  const [showCreateIssue, setShowCreateIssue] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [upstreamTitle, setUpstreamTitle] = useState("");
  const [showUpstream, setShowUpstream] = useState(false);
  const [issueMenu, setIssueMenu] = useState<{
    issue: IssueInfo;
    x: number;
    y: number;
  } | null>(null);
  const metaCacheRef = useRef<{
    key: string;
    meta: CollabRepoMeta;
    at: number;
  } | null>(null);
  const listsRef = useRef({ members, prs, issues });
  listsRef.current = { members, prs, issues };
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const listSourceKeyRef = useRef<string>("");

  useEffect(() => {
    if (props.initialTab) setTab(props.initialTab);
  }, [props.initialTab]);

  useEffect(() => {
    setPrHead(props.currentBranch || "");
  }, [props.currentBranch]);

  const owner =
    props.platform === "github" ? props.owner.trim() : props.giteeOwner.trim();
  const repo = stripGitSuffix(
    props.platform === "github" ? props.repo.trim() : props.giteeRepo.trim(),
  );
  const loggedIn =
    props.platform === "github" ? props.githubLoggedIn : props.giteeLoggedIn;
  const platformLabel = props.platform === "github" ? "GitHub" : "Gitee";
  const meLogin =
    props.platform === "github"
      ? (props.githubLogin || "").trim()
      : (props.giteeLogin || "").trim();
  const remoteForPlatform =
    props.platform === "github"
      ? props.remoteName || "origin"
      : props.giteeRemoteName || "gitee";

  useEffect(() => {
    if (tab !== "issues" || !selectedIssue) return;
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [tab, selectedIssue?.number, comments.length]);

  useEffect(() => {
    if (!issueMenu) return;
    const close = () => setIssueMenu(null);
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.(".commit-ctx-menu--issue-props")) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [issueMenu]);

  useEffect(() => {
    setIssueMenu(null);
  }, [tab, props.platform, listState]);

  useEffect(() => {
    if (tab !== "prs" && listState === "merged") setListState("open");
  }, [tab, listState]);

  useEffect(() => {
    setFilterLabel("");
    setFilterMilestone("");
    setReviewerDraft("");
    setTesterDraft("");
    setIssueCreateLabels([]);
    setIssueCreateMilestone("");
    setIssueCreateAssignee("");
    setIssueCreatePriority("");
  }, [props.platform, owner, repo, tab]);

  // Adjust lists during render when host/repo changes so the first paint
  // already shows the new platform (cache hit) or empty+loading — not the old list.
  const activeListKey =
    owner && repo ? collabCacheKey(props.platform, owner, repo) : "";
  if (listSourceKeyRef.current !== activeListKey) {
    listSourceKeyRef.current = activeListKey;
    const cached = activeListKey
      ? collabListsCache.get(activeListKey)
      : undefined;
    setMembers(cached?.members ?? []);
    setPrs(cached?.prs ?? []);
    setIssues(cached?.issues ?? []);
    setRepoLabels(cached?.labels ?? []);
    setRepoMilestones(cached?.milestones ?? []);
    setMeta(cached?.meta ?? null);
    if (cached?.meta?.defaultBranch) setPrBase(cached.meta.defaultBranch);
    setSelectedPr(null);
    setSelectedIssue(null);
    setComments([]);
    const hasCachedTab =
      tab === "members"
        ? Boolean(cached?.members)
        : tab === "prs"
          ? Boolean(cached?.prs)
          : Boolean(cached?.issues);
    setLoading(Boolean(activeListKey) && !hasCachedTab);
    listsRef.current = {
      members: cached?.members ?? [],
      prs: cached?.prs ?? [],
      issues: cached?.issues ?? [],
    };
  }

  const filteredPrs = useMemo(() => {
    return prs.filter((pr) => {
      const labels = pr.labels ?? [];
      if (filterLabel && !labels.includes(filterLabel)) return false;
      if (filterMilestone && (pr.milestone || "") !== filterMilestone)
        return false;
      return true;
    });
  }, [prs, filterLabel, filterMilestone]);

  const filteredIssues = useMemo(() => {
    return issues.filter((issue) => {
      if (filterLabel && !issue.labels.includes(filterLabel)) return false;
      if (filterMilestone && (issue.milestone || "") !== filterMilestone)
        return false;
      return true;
    });
  }, [issues, filterLabel, filterMilestone]);

  const boardColumns = useMemo(() => {
    const open: IssueInfo[] = [];
    const progress: IssueInfo[] = [];
    const closed: IssueInfo[] = [];
    for (const issue of issues) {
      const st = issue.state.toLowerCase();
      if (st === "closed") closed.push(issue);
      else if (isProgressIssue(issue)) progress.push(issue);
      else open.push(issue);
    }
    return { open, progress, closed };
  }, [issues]);

  const applyPrUpdate = useCallback((next: PullRequestInfo) => {
    setSelectedPr(next);
    setPrs((prev) => prev.map((p) => (p.number === next.number ? next : p)));
  }, []);

  const applyIssueUpdate = useCallback((next: IssueInfo) => {
    setSelectedIssue(next);
    setIssues((prev) =>
      prev.map((i) => (i.number === next.number ? next : i)),
    );
  }, []);

  /** Local (+ default) — OK for PR head; may still need push. */
  const headBranchOptions = useMemo(() => {
    const set = new Set(props.branches.filter(Boolean));
    if (props.currentBranch) set.add(props.currentBranch);
    if (meta?.defaultBranch) set.add(meta.defaultBranch);
    for (const rb of props.remoteBranches || []) {
      if (rb.remote === remoteForPlatform && rb.branch) set.add(rb.branch);
    }
    return Array.from(set);
  }, [
    props.branches,
    props.currentBranch,
    props.remoteBranches,
    remoteForPlatform,
    meta?.defaultBranch,
  ]);

  /** Must already exist on the selected platform remote (PR base). */
  const baseBranchOptions = useMemo(() => {
    const set = new Set<string>();
    for (const rb of props.remoteBranches || []) {
      if (rb.remote === remoteForPlatform && rb.branch) set.add(rb.branch);
    }
    if (meta?.defaultBranch) set.add(meta.defaultBranch);
    if (set.size === 0) {
      for (const b of props.branches) if (b) set.add(b);
    }
    return Array.from(set);
  }, [
    props.remoteBranches,
    props.branches,
    remoteForPlatform,
    meta?.defaultBranch,
  ]);

  useEffect(() => {
    if (baseBranchOptions.length === 0) return;
    if (!baseBranchOptions.includes(prBase)) {
      setPrBase(
        meta?.defaultBranch && baseBranchOptions.includes(meta.defaultBranch)
          ? meta.defaultBranch
          : baseBranchOptions[0],
      );
    }
  }, [baseBranchOptions, prBase, meta?.defaultBranch]);

  const closeCreatePanes = useCallback(() => {
    setShowCreatePr(false);
    setShowCreateIssue(false);
    setShowUpstream(false);
  }, []);

  const switchTab = useCallback(
    (id: CollabTab) => {
      setTab(id);
      closeCreatePanes();
      setSelectedPr(null);
      setSelectedIssue(null);
      setComments([]);
      setCommentBody("");
    },
    [closeCreatePanes],
  );

  const refresh = useCallback(async () => {
    if (props.featureAllowed === false) {
      props.onFeatureDenied?.();
      return;
    }
    if (!loggedIn) {
      props.onError(
        i18n(loc, "collab.needLogin").replace("{platform}", platformLabel),
      );
      return;
    }
    if (!owner || !repo) {
      props.onError(i18n(loc, "collab.needRepo"));
      return;
    }
    const cacheKey = collabCacheKey(props.platform, owner, repo);
    const listCache = collabListsCache.get(cacheKey);
    const cached = metaCacheRef.current;
    const metaFresh =
      (listCache?.meta &&
        // Prefer session list cache meta when present
        listCache.meta) ||
      (cached &&
      cached.key === cacheKey &&
      Date.now() - cached.at < META_TTL_MS
        ? cached.meta
        : null);

    const lists = listsRef.current;
    const hasList =
      tab === "members"
        ? lists.members.length > 0
        : tab === "prs"
          ? lists.prs.length > 0
          : lists.issues.length > 0;
    // Only block UI when we have nothing to show for this host yet.
    if (!hasList) setLoading(true);
    props.onError(null);
    try {
      const metaPromise = metaFresh
        ? Promise.resolve(metaFresh)
        : api.collabGetRepoMeta(props.platform, owner, repo).then((m) => {
            metaCacheRef.current = { key: cacheKey, meta: m, at: Date.now() };
            return m;
          });

      const issueState =
        tab === "board"
          ? "all"
          : listState === "merged"
            ? "closed"
            : listState;

      const listPromise =
        tab === "members"
          ? api.collabListCollaborators(props.platform, owner, repo)
          : tab === "prs"
            ? api.collabListPulls(props.platform, owner, repo, listState)
            : api.collabListIssues(props.platform, owner, repo, issueState);

      const metaAndTaxonomy =
        tab === "members"
          ? Promise.all([
              metaPromise,
              Promise.resolve([] as LabelInfo[]),
              Promise.resolve([] as MilestoneInfo[]),
            ])
          : Promise.all([
              metaPromise,
              api
                .collabListLabels(props.platform, owner, repo)
                .catch(() => [] as LabelInfo[]),
              api
                .collabListMilestones(props.platform, owner, repo, "open")
                .catch(() => [] as MilestoneInfo[]),
            ]);

      const membersPromise =
        tab === "issues" || tab === "board"
          ? api
              .collabListCollaborators(props.platform, owner, repo)
              .catch(() => [] as Collaborator[])
          : Promise.resolve(null as Collaborator[] | null);

      const [[m, labels, milestones], list, memberList] = await Promise.all([
        metaAndTaxonomy,
        listPromise,
        membersPromise,
      ]);
      setMeta(m);
      if (m.defaultBranch) setPrBase(m.defaultBranch);
      if (tab !== "members") {
        setRepoLabels(labels);
        setRepoMilestones(milestones);
      }
      if (memberList) setMembers(memberList);

      const prevCache = collabListsCache.get(cacheKey) || {};
      const nextCache: CollabListsCache = {
        ...prevCache,
        meta: m,
      };

      if (tab === "members") {
        const nextMembers = list as Collaborator[];
        setMembers(nextMembers);
        nextCache.members = nextMembers;
      } else if (tab === "prs") {
        const next = list as PullRequestInfo[];
        setPrs(next);
        nextCache.prs = next;
        nextCache.labels = labels;
        nextCache.milestones = milestones;
        setSelectedPr((cur) => {
          if (!cur) return null;
          return next.find((p) => p.number === cur.number) ?? null;
        });
      } else {
        const next = (list as IssueInfo[])
          .filter((i) => !i.isPullRequest)
          .slice()
          .sort((a, b) => {
            const pr = priorityRank(a.priority) - priorityRank(b.priority);
            if (pr !== 0) return pr;
            return (b.updatedAt || "").localeCompare(a.updatedAt || "");
          });
        setIssues(next);
        nextCache.issues = next;
        nextCache.labels = labels;
        nextCache.milestones = milestones;
        if (memberList) nextCache.members = memberList;
        setSelectedIssue((cur) => {
          if (!cur) return null;
          return next.find((i) => i.number === cur.number) ?? null;
        });
      }
      collabListsCache.set(cacheKey, nextCache);
      metaCacheRef.current = { key: cacheKey, meta: m, at: Date.now() };
    } catch (e) {
      props.onError(failureLine(e));
    } finally {
      setLoading(false);
    }
  }, [
    props.featureAllowed,
    props.platform,
    loggedIn,
    owner,
    repo,
    tab,
    listState,
    loc,
    platformLabel,
  ]);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.platform, tab, listState, owner, repo, loggedIn]);

  async function runBusy(_label: string, fn: () => Promise<string | void>) {
    if (props.featureAllowed === false) {
      props.onFeatureDenied?.();
      return;
    }
    props.onBusy(true);
    props.onError(null);
    try {
      const msg = await fn();
      if (typeof msg === "string" && msg.trim()) props.onNotice(msg);
      await refresh();
      props.onRepoChanged?.();
    } catch (e) {
      props.onError(failureLine(e));
    } finally {
      props.onBusy(false);
    }
  }

  /** Detail property edits: update local state only (full refresh would drop fields). */
  async function runPropsBusy(fn: () => Promise<void>) {
    if (props.featureAllowed === false) {
      props.onFeatureDenied?.();
      return;
    }
    props.onBusy(true);
    props.onError(null);
    try {
      await fn();
    } catch (e) {
      props.onError(failureLine(e));
    } finally {
      props.onBusy(false);
    }
  }

  async function moveBoardIssue(
    issue: IssueInfo,
    column: "open" | "progress" | "closed",
  ) {
    const curCol: "open" | "progress" | "closed" =
      issue.state.toLowerCase() === "closed"
        ? "closed"
        : isProgressIssue(issue)
          ? "progress"
          : "open";
    if (curCol === column) return;

    await runBusy(`board-${column}`, async () => {
      // Gitee: native states open / progressing / closed (avoids label 404).
      if (props.platform === "gitee") {
        const state =
          column === "closed"
            ? "closed"
            : column === "progress"
              ? "progressing"
              : "open";
        await api.collabSetIssueState(
          props.platform,
          owner,
          repo,
          issue.number,
          state,
        );
        return;
      }

      if (column === "closed") {
        await api.collabSetIssueState(
          props.platform,
          owner,
          repo,
          issue.number,
          "closed",
        );
        return;
      }
      if (issue.state.toLowerCase() === "closed") {
        await api.collabSetIssueState(
          props.platform,
          owner,
          repo,
          issue.number,
          "open",
        );
      }
      const base = withoutProgressLabels(issue.labels);
      const nextLabels =
        column === "progress"
          ? base.some((l) => l.toLowerCase() === "in progress")
            ? base
            : [...base, "in progress"]
          : base;
      const sameLabels =
        nextLabels.length === issue.labels.length &&
        nextLabels.every((l) => issue.labels.includes(l));
      if (!sameLabels) {
        await api.collabSetIssueLabels(
          props.platform,
          owner,
          repo,
          issue.number,
          nextLabels,
        );
      }
    });
  }

  async function createPullRequest() {
    if (props.featureAllowed === false) {
      props.onFeatureDenied?.();
      return;
    }
    if (props.repoPath && prHead) {
      try {
        const st = await api.collabBranchPushStatus(
          props.repoPath,
          remoteForPlatform,
          prHead,
        );
        if (st.needsPush) {
          const ok = await confirmAction(
            i18n(loc, "collab.pushBeforePr")
              .replace("{branch}", prHead)
              .replace("{platform}", platformLabel)
              .replace("{remote}", remoteForPlatform),
            i18n(loc, "collab.createPr"),
          );
          if (!ok) return;
          props.onBusy(true);
          props.onNotice(i18n(loc, "collab.pushingBranch"));
          try {
            await api.collabPushBranch(
              props.repoPath,
              remoteForPlatform,
              prHead,
            );
          } catch (e) {
            props.onError(failureLine(e));
            props.onBusy(false);
            return;
          }
          props.onBusy(false);
        }
      } catch {
        /* status check failed — still try create PR */
      }
    }
    await runBusy("create-pr", async () => {
      const pr = await api.collabCreatePull({
        provider: props.platform,
        owner,
        repo,
        title: prTitle.trim(),
        body: prBody,
        head: prHead,
        base: prBase,
        draft: prDraft,
      });
      setShowCreatePr(false);
      setPrTitle("");
      setPrBody("");
      setSelectedPr(pr);
      setComments([]);
      return `PR #${pr.number}`;
    });
  }

  function openCreatePr(opts?: { fromCurrent?: boolean }) {
    setShowUpstream(false);
    setTab("prs");
    const head = (opts?.fromCurrent ? props.currentBranch : prHead) || props.currentBranch || "";
    if (head) setPrHead(head);
    if (!prTitle.trim() && head) {
      setPrTitle(head.replace(/^.*\//, "").replace(/[-_]/g, " "));
    }
    setShowCreatePr(true);
  }

  useEffect(() => {
    if (!props.createPrNonce) return;
    openCreatePr({ fromCurrent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.createPrNonce]);

  function openUpstreamPr() {
    setShowCreatePr(false);
    setShowUpstream(true);
  }

  function openCreateIssue() {
    setShowCreateIssue(true);
  }

  async function selectPr(pr: PullRequestInfo) {
    closeCreatePanes();
    setSelectedPr(pr);
    setCommentBody("");
    setComments([]);
    try {
      const full = await api.collabGetPull(
        props.platform,
        owner,
        repo,
        pr.number,
      );
      setSelectedPr(full);
    } catch {
      /* keep list item */
    }
    try {
      setComments(
        await api.collabListPrComments(
          props.platform,
          owner,
          repo,
          pr.number,
        ),
      );
    } catch {
      setComments([]);
    }
  }

  async function selectIssue(issue: IssueInfo) {
    closeCreatePanes();
    setSelectedIssue(issue);
    setCommentBody("");
    try {
      setComments(
        await api.collabListIssueComments(
          props.platform,
          owner,
          repo,
          issue.number,
        ),
      );
    } catch {
      setComments([]);
    }
  }

  if (props.featureAllowed === false) {
    return (
      <div className="panel pad-block collab-pane">
        <p className="muted">{i18n(loc, "collab.denied")}</p>
      </div>
    );
  }

  const createPrForm = (
    <div className="collab-form collab-form--pane">
      <div className="collab-detail-head">
        <strong>{i18n(loc, "collab.createPr")}</strong>
        <button
          type="button"
          className="pane-btn pane-btn--ghost pane-btn--sm"
          onClick={() => setShowCreatePr(false)}
        >
          {i18n(loc, "collab.cancel")}
        </button>
      </div>
      <label>
        {i18n(loc, "collab.prTitle")}
        <input
          value={prTitle}
          onChange={(e) => setPrTitle(e.target.value)}
        />
      </label>
      <label>
        {i18n(loc, "collab.prBody")}
        <textarea
          value={prBody}
          onChange={(e) => setPrBody(e.target.value)}
          rows={3}
        />
      </label>
      <div className="collab-form-row">
        <label className="collab-branch-field collab-branch-field--head">
          {i18n(loc, "collab.prHead")}
          <select
            value={prHead}
            onChange={(e) => setPrHead(e.target.value)}
          >
            {headBranchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label className="collab-branch-field collab-branch-field--base">
          {i18n(loc, "collab.prBase")}
          <select
            value={prBase}
            onChange={(e) => setPrBase(e.target.value)}
          >
            {baseBranchOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small">
        {i18n(loc, "collab.prBaseHint").replace("{platform}", platformLabel)}
      </p>
      {props.platform === "github" && (
        <label className="check">
          <input
            type="checkbox"
            checked={prDraft}
            onChange={(e) => setPrDraft(e.target.checked)}
          />
          {i18n(loc, "collab.prDraft")}
        </label>
      )}
      <button
        type="button"
        className="pane-btn pane-btn--primary"
        disabled={props.busy || !prTitle.trim() || !prHead || !prBase}
        onClick={() => void createPullRequest()}
      >
        {i18n(loc, "collab.createPr")} · {platformLabel}
      </button>
    </div>
  );

  const upstreamForm =
    meta?.fork && meta.parentFullName ? (
      <div className="collab-form collab-form--pane">
        <div className="collab-detail-head">
          <strong>{i18n(loc, "collab.upstreamPr")}</strong>
          <button
            type="button"
            className="pane-btn pane-btn--ghost pane-btn--sm"
            onClick={() => setShowUpstream(false)}
          >
            {i18n(loc, "collab.cancel")}
          </button>
        </div>
        <p className="muted small">{i18n(loc, "collab.forkHint")}</p>
        <label>
          {i18n(loc, "collab.prTitle")}
          <input
            value={upstreamTitle}
            onChange={(e) => setUpstreamTitle(e.target.value)}
            placeholder={`${props.currentBranch} → ${meta.parentFullName}`}
          />
        </label>
        <button
          type="button"
          className="pane-btn pane-btn--primary"
          disabled={props.busy || !props.currentBranch}
          onClick={() =>
            void runBusy("upstream-pr", async () => {
              const pr = await api.collabCreateUpstreamPull({
                provider: props.platform,
                owner,
                repo,
                title:
                  upstreamTitle.trim() ||
                  `${props.currentBranch} updates`,
                headBranch: props.currentBranch,
                baseBranch: meta.parentDefaultBranch,
              });
              setShowUpstream(false);
              return `Upstream PR #${pr.number}`;
            })
          }
        >
          {i18n(loc, "collab.upstreamPr")}
        </button>
      </div>
    ) : null;

  const createIssueForm = (
    <div className="collab-form collab-form--pane">
      <div className="collab-detail-head">
        <strong>{i18n(loc, "collab.createIssue")}</strong>
        <button
          type="button"
          className="pane-btn pane-btn--ghost pane-btn--sm"
          onClick={() => setShowCreateIssue(false)}
        >
          {i18n(loc, "collab.cancel")}
        </button>
      </div>
      <label>
        {i18n(loc, "collab.issueTitle")}
        <input
          value={issueTitle}
          onChange={(e) => setIssueTitle(e.target.value)}
        />
      </label>
      <label>
        {i18n(loc, "collab.issueBody")}
        <textarea
          value={issueBody}
          onChange={(e) => setIssueBody(e.target.value)}
          rows={4}
        />
      </label>
      <label>
        {i18n(loc, "collab.props.labels")}
        <select
          value=""
          disabled={props.busy || repoLabels.length === 0}
          onChange={(e) => {
            const name = e.target.value;
            e.target.value = "";
            if (!name || issueCreateLabels.includes(name)) return;
            setIssueCreateLabels((prev) => [...prev, name]);
          }}
        >
          <option value="">{i18n(loc, "collab.props.add")}</option>
          {repoLabels.map((l) => (
            <option key={l.name} value={l.name}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      {issueCreateLabels.length > 0 ? (
        <div className="collab-chips">
          {issueCreateLabels.map((name) => (
            <span key={name} className="collab-chip">
              {name}
              <button
                type="button"
                aria-label={i18n(loc, "collab.remove")}
                onClick={() =>
                  setIssueCreateLabels((prev) =>
                    prev.filter((l) => l !== name),
                  )
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <label>
        {i18n(loc, "collab.props.milestone")}
        <select
          value={issueCreateMilestone}
          onChange={(e) => setIssueCreateMilestone(e.target.value)}
          disabled={props.busy}
        >
          <option value="">{i18n(loc, "collab.props.none")}</option>
          {repoMilestones.map((m) => (
            <option key={m.number} value={String(m.number)}>
              {m.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        {i18n(loc, "collab.props.assignees")}
        <select
          value={issueCreateAssignee}
          onChange={(e) => setIssueCreateAssignee(e.target.value)}
          disabled={props.busy}
        >
          <option value="">{i18n(loc, "collab.props.none")}</option>
          {members.map((m) => (
            <option key={m.login} value={m.login}>
              {m.login}
              {m.name ? ` · ${m.name}` : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        {i18n(loc, "collab.props.priority")}
        <select
          value={issueCreatePriority}
          onChange={(e) => setIssueCreatePriority(e.target.value)}
          disabled={props.busy}
        >
          <option value="">{i18n(loc, "collab.props.none")}</option>
          <option value="P0">P0</option>
          <option value="P1">P1</option>
          <option value="P2">P2</option>
          <option value="P3">P3</option>
        </select>
      </label>
      <button
        type="button"
        className="pane-btn pane-btn--primary"
        disabled={props.busy || !issueTitle.trim()}
        onClick={() =>
          void runBusy("create-issue", async () => {
            const issue = await api.collabCreateIssue(
              props.platform,
              owner,
              repo,
              issueTitle.trim(),
              issueBody,
              {
                labels: issueCreateLabels,
                assignees: issueCreateAssignee
                  ? [issueCreateAssignee]
                  : [],
                milestoneNumber: issueCreateMilestone
                  ? Number(issueCreateMilestone)
                  : null,
                priority: issueCreatePriority,
              },
            );
            setShowCreateIssue(false);
            setIssueTitle("");
            setIssueBody("");
            setIssueCreateLabels([]);
            setIssueCreateMilestone("");
            setIssueCreateAssignee("");
            setIssueCreatePriority("");
            setSelectedIssue(issue);
            return `Issue #${issue.number}`;
          })
        }
      >
        {i18n(loc, "collab.createIssue")} · {platformLabel}
      </button>
    </div>
  );

  const prDetail = selectedPr ? (
    <div className="collab-detail collab-detail--pane">
      <div className="collab-detail-head">
        <div className="collab-detail-title">
          <span className={stateBadgeClass(selectedPr.state, selectedPr.draft)}>
            {selectedPr.draft
              ? i18n(loc, "collab.prDraft")
              : selectedPr.state}
          </span>
          <strong>
            #{selectedPr.number} {selectedPr.title}
          </strong>
        </div>
        <button
          type="button"
          className="pane-btn pane-btn--ghost pane-btn--sm"
          onClick={() => void openUrl(selectedPr.htmlUrl)}
        >
          {i18n(loc, "collab.openWeb")}
        </button>
      </div>
      <p className="muted small collab-meta-line">
        {selectedPr.headRef} → {selectedPr.baseRef}
        {selectedPr.headSha ? ` · ${selectedPr.headSha.slice(0, 7)}` : ""}
        {" · "}
        {selectedPr.mergeable === true
          ? i18n(loc, "collab.mergeable")
          : selectedPr.mergeable === false
            ? i18n(loc, "collab.notMergeable")
            : i18n(loc, "collab.mergeUnknown")}
        {selectedPr.changedFiles
          ? ` · ${selectedPr.changedFiles} files +${selectedPr.additions}/-${selectedPr.deletions}`
          : ""}
      </p>
      {selectedPr.body ? (
        <pre className="collab-body">{selectedPr.body}</pre>
      ) : null}
      <div className="collab-props">
        <div className="collab-props-row">
          <span className="collab-props-label">
            {i18n(loc, "collab.props.reviewers")}
          </span>
          <div className="collab-chips">
            {(props.platform === "gitee"
              ? selectedPr.reviewers ?? []
              : selectedPr.requestedReviewers ?? []
            ).length === 0 ? (
              <span className="muted small">{i18n(loc, "collab.props.none")}</span>
            ) : (
              (props.platform === "gitee"
                ? selectedPr.reviewers ?? []
                : selectedPr.requestedReviewers ?? []
              ).map((login) => (
                <span key={login} className="collab-chip">
                  {login}
                  <button
                    type="button"
                    disabled={props.busy}
                    aria-label={i18n(loc, "collab.remove")}
                    onClick={() =>
                      void runPropsBusy(async () => {
                        const next = await api.collabRemovePrAssignees(
                          props.platform,
                          owner,
                          repo,
                          selectedPr.number,
                          "reviewers",
                          [login],
                        );
                        applyPrUpdate(next);
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))
            )}
          </div>
          <div className="collab-props-add">
            <input
              value={reviewerDraft}
              onChange={(e) => setReviewerDraft(e.target.value)}
              placeholder={i18n(loc, "collab.props.userPh")}
              disabled={props.busy}
              list="collab-member-logins"
            />
            <button
              type="button"
              className="pane-btn pane-btn--soft pane-btn--sm"
              disabled={props.busy || !reviewerDraft.trim()}
              onClick={() => {
                const login = reviewerDraft.trim();
                if (!login) return;
                void runPropsBusy(async () => {
                  const next = await api.collabAddPrAssignees(
                    props.platform,
                    owner,
                    repo,
                    selectedPr.number,
                    "reviewers",
                    [login],
                  );
                  applyPrUpdate(next);
                  setReviewerDraft("");
                });
              }}
            >
              {i18n(loc, "collab.props.add")}
            </button>
          </div>
        </div>
        {props.platform === "gitee" ? (
          <div className="collab-props-row">
            <span className="collab-props-label">
              {i18n(loc, "collab.props.testers")}
            </span>
            <div className="collab-chips">
              {(selectedPr.testers ?? []).length === 0 ? (
                <span className="muted small">
                  {i18n(loc, "collab.props.none")}
                </span>
              ) : (
                (selectedPr.testers ?? []).map((login) => (
                  <span key={login} className="collab-chip">
                    {login}
                    <button
                      type="button"
                      disabled={props.busy}
                      aria-label={i18n(loc, "collab.remove")}
                      onClick={() =>
                        void runPropsBusy(async () => {
                          const next = await api.collabRemovePrAssignees(
                            props.platform,
                            owner,
                            repo,
                            selectedPr.number,
                            "testers",
                            [login],
                          );
                          applyPrUpdate(next);
                        })
                      }
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="collab-props-add">
              <input
                value={testerDraft}
                onChange={(e) => setTesterDraft(e.target.value)}
                placeholder={i18n(loc, "collab.props.userPh")}
                disabled={props.busy}
                list="collab-member-logins"
              />
              <button
                type="button"
                className="pane-btn pane-btn--soft pane-btn--sm"
                disabled={props.busy || !testerDraft.trim()}
                onClick={() => {
                  const login = testerDraft.trim();
                  if (!login) return;
                  void runPropsBusy(async () => {
                    const next = await api.collabAddPrAssignees(
                      props.platform,
                      owner,
                      repo,
                      selectedPr.number,
                      "testers",
                      [login],
                    );
                    applyPrUpdate(next);
                    setTesterDraft("");
                  });
                }}
              >
                {i18n(loc, "collab.props.add")}
              </button>
            </div>
          </div>
        ) : null}
        <div className="collab-props-row">
          <span className="collab-props-label">
            {i18n(loc, "collab.props.labels")}
          </span>
          <div className="collab-chips">
            {(selectedPr.labels ?? []).length === 0 ? (
              <span className="muted small">{i18n(loc, "collab.props.none")}</span>
            ) : (
              (selectedPr.labels ?? []).map((name) => (
                <span key={name} className="collab-chip">
                  {name}
                  <button
                    type="button"
                    disabled={props.busy}
                    aria-label={i18n(loc, "collab.remove")}
                    onClick={() =>
                      void runPropsBusy(async () => {
                        const nextLabels = (selectedPr.labels ?? []).filter(
                          (l) => l !== name,
                        );
                        const next = await api.collabSetPrLabels(
                          props.platform,
                          owner,
                          repo,
                          selectedPr.number,
                          nextLabels,
                        );
                        applyPrUpdate(next);
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))
            )}
          </div>
          <div className="collab-props-add">
            <select
              defaultValue=""
              disabled={props.busy || repoLabels.length === 0}
              onChange={(e) => {
                const name = e.target.value;
                e.target.value = "";
                if (!name || (selectedPr.labels ?? []).includes(name)) return;
                void runPropsBusy(async () => {
                  const next = await api.collabSetPrLabels(
                    props.platform,
                    owner,
                    repo,
                    selectedPr.number,
                    [...(selectedPr.labels ?? []), name],
                  );
                  applyPrUpdate(next);
                });
              }}
            >
              <option value="">{i18n(loc, "collab.props.add")}</option>
              {repoLabels.map((l) => (
                <option key={l.name} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="collab-props-row">
          <span className="collab-props-label">
            {i18n(loc, "collab.props.milestone")}
          </span>
          <div className="collab-props-add">
            <select
              value={String(
                repoMilestones.find((m) => m.title === selectedPr.milestone)
                  ?.number ?? "",
              )}
              disabled={props.busy}
              onChange={(e) => {
                const raw = e.target.value;
                const milestoneNumber = raw === "" ? null : Number(raw);
                void runPropsBusy(async () => {
                  const next = await api.collabSetPrMilestone(
                    props.platform,
                    owner,
                    repo,
                    selectedPr.number,
                    milestoneNumber,
                  );
                  applyPrUpdate(next);
                });
              }}
            >
              <option value="">{i18n(loc, "collab.props.none")}</option>
              {repoMilestones.map((m) => (
                <option key={m.number} value={String(m.number)}>
                  {m.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <datalist id="collab-member-logins">
        {members.map((m) => (
          <option key={m.login} value={m.login} />
        ))}
      </datalist>
      <div className="collab-detail-actions">
        <div className="collab-detail-actions-primary">
          {selectedPr.state === "open" && !selectedPr.merged && (
            <>
              <button
                type="button"
                className="pane-btn pane-btn--soft pane-btn--sm"
                disabled={props.busy}
                title={i18n(loc, "collab.reviewHint")}
                onClick={() =>
                  void runBusy("review-approve", () =>
                    api.collabReviewPull(
                      props.platform,
                      owner,
                      repo,
                      selectedPr.number,
                      "approve",
                      commentBody.trim(),
                      false,
                    ),
                  )
                }
              >
                {i18n(loc, "collab.reviewApprove")}
              </button>
              {props.platform === "gitee" ? (
                <>
                  <button
                    type="button"
                    className="pane-btn pane-btn--ghost pane-btn--sm"
                    disabled={props.busy}
                    title={i18n(loc, "collab.reviewForce")}
                    onClick={() =>
                      void runBusy("review-force", () =>
                        api.collabReviewPull(
                          props.platform,
                          owner,
                          repo,
                          selectedPr.number,
                          "approve",
                          "",
                          true,
                        ),
                      )
                    }
                  >
                    {i18n(loc, "collab.reviewForce")}
                  </button>
                  <button
                    type="button"
                    className="pane-btn pane-btn--soft pane-btn--sm"
                    disabled={props.busy}
                    onClick={() =>
                      void runBusy("test-approve", () =>
                        api.collabReviewPull(
                          props.platform,
                          owner,
                          repo,
                          selectedPr.number,
                          "test",
                          "",
                          false,
                        ),
                      )
                    }
                  >
                    {i18n(loc, "collab.testApprove")}
                  </button>
                  <button
                    type="button"
                    className="pane-btn pane-btn--ghost pane-btn--sm"
                    disabled={props.busy}
                    onClick={() =>
                      void runBusy("test-force", () =>
                        api.collabReviewPull(
                          props.platform,
                          owner,
                          repo,
                          selectedPr.number,
                          "test",
                          "",
                          true,
                        ),
                      )
                    }
                  >
                    {i18n(loc, "collab.testForce")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="pane-btn pane-btn--ghost pane-btn--sm"
                  disabled={props.busy || !commentBody.trim()}
                  onClick={() =>
                    void runBusy("review-changes", () =>
                      api.collabReviewPull(
                        props.platform,
                        owner,
                        repo,
                        selectedPr.number,
                        "request_changes",
                        commentBody.trim(),
                        false,
                      ),
                    )
                  }
                >
                  {i18n(loc, "collab.reviewChanges")}
                </button>
              )}
              <button
                type="button"
                className="pane-btn pane-btn--primary pane-btn--sm"
                disabled={props.busy}
                onClick={() =>
                  void runBusy("merge", () =>
                    api.collabMergePull(
                      props.platform,
                      owner,
                      repo,
                      selectedPr.number,
                      "merge",
                    ),
                  )
                }
              >
                {i18n(loc, "collab.merge")}
              </button>
            </>
          )}
          {props.repoPath && (
            <button
              type="button"
              className="pane-btn pane-btn--soft pane-btn--sm"
              disabled={props.busy}
              onClick={() =>
                void runBusy("checkout", () =>
                  api.collabCheckoutPull({
                    path: props.repoPath!,
                    provider: props.platform,
                    remote: remoteForPlatform,
                    number: selectedPr.number,
                  }),
                )
              }
            >
              {i18n(loc, "collab.checkoutPr")}
            </button>
          )}
        </div>
        {selectedPr.state === "open" && !selectedPr.merged && (
          <div className="collab-detail-actions-secondary">
            <button
              type="button"
              className="pane-btn pane-btn--ghost pane-btn--sm"
              disabled={props.busy}
              onClick={() =>
                void runBusy("squash", () =>
                  api.collabMergePull(
                    props.platform,
                    owner,
                    repo,
                    selectedPr.number,
                    "squash",
                  ),
                )
              }
            >
              {i18n(loc, "collab.mergeSquash")}
            </button>
            <button
              type="button"
              className="pane-btn pane-btn--danger pane-btn--sm"
              disabled={props.busy}
              onClick={() =>
                void runBusy("close-pr", async () => {
                  await api.collabClosePull(
                    props.platform,
                    owner,
                    repo,
                    selectedPr.number,
                  );
                })
              }
            >
              {i18n(loc, "collab.closePr")}
            </button>
          </div>
        )}
      </div>
      {selectedPr.state === "open" && !selectedPr.merged ? (
        <p className="muted small">{i18n(loc, "collab.reviewHint")}</p>
      ) : null}
      <h5>{i18n(loc, "collab.prComments")}</h5>
      <ul className="collab-comments">
        {comments.map((c) => (
          <li key={c.id}>
            <strong>{c.userLogin}</strong>
            <span className="muted small"> · {c.createdAt}</span>
            <pre className="collab-body">{c.body}</pre>
          </li>
        ))}
      </ul>
      <div className="collab-compose">
        <input
          value={commentBody}
          onChange={(e) => setCommentBody(e.target.value)}
          placeholder={i18n(loc, "collab.commentPh")}
          disabled={props.busy}
        />
        <button
          type="button"
          className="pane-btn pane-btn--primary pane-btn--sm"
          disabled={props.busy || !commentBody.trim()}
          onClick={() => {
            void (async () => {
              if (props.featureAllowed === false) {
                props.onFeatureDenied?.();
                return;
              }
              props.onBusy(true);
              props.onError(null);
              try {
                const c = await api.collabAddPrComment(
                  props.platform,
                  owner,
                  repo,
                  selectedPr.number,
                  commentBody.trim(),
                );
                setComments((prev) => [...prev, c]);
                setCommentBody("");
              } catch (e) {
                props.onError(failureLine(e));
              } finally {
                props.onBusy(false);
              }
            })();
          }}
        >
          {i18n(loc, "collab.addComment")}
        </button>
      </div>
    </div>
  ) : null;

  const sendIssueComment = () => {
    if (!selectedIssue || !commentBody.trim() || props.busy) return;
    void runBusy("comment", async () => {
      const c = await api.collabAddIssueComment(
        props.platform,
        owner,
        repo,
        selectedIssue.number,
        commentBody.trim(),
      );
      setComments((prev) => [...prev, c]);
      setCommentBody("");
    });
  };

  const openIssueMenu = (e: ReactMouseEvent, issue: IssueInfo) => {
    e.preventDefault();
    e.stopPropagation();
    const pad = 8;
    const menuW = 240;
    const menuH = 360;
    const x = Math.min(e.clientX, window.innerWidth - menuW - pad);
    const y = Math.min(e.clientY, window.innerHeight - menuH - pad);
    setIssueMenu({
      issue,
      x: Math.max(pad, x),
      y: Math.max(pad, y),
    });
  };

  const issueMenuTarget =
    issueMenu &&
    (issues.find((i) => i.number === issueMenu.issue.number) ||
      (selectedIssue?.number === issueMenu.issue.number
        ? selectedIssue
        : issueMenu.issue));

  const issueDetail = selectedIssue ? (
    <div className="collab-detail collab-detail--pane collab-detail--issue-chat">
      <div
        className="collab-issue-summary"
        onContextMenu={(e) => openIssueMenu(e, selectedIssue)}
        title={i18n(loc, "collab.issuePropsHint")}
      >
        <div className="collab-detail-head">
          <div className="collab-detail-title">
            <span className={stateBadgeClass(selectedIssue.state)}>
              {selectedIssue.state}
            </span>
            <strong>
              #{selectedIssue.number} {selectedIssue.title}
            </strong>
          </div>
        </div>
        {selectedIssue.body ? (
          <pre className="collab-body collab-body--issue">{selectedIssue.body}</pre>
        ) : null}
        <p className="muted small collab-issue-meta-line">
          {[
            selectedIssue.priority
              ? `${i18n(loc, "collab.props.priority")} ${selectedIssue.priority.toUpperCase()}`
              : "",
            selectedIssue.assignees.length
              ? `${i18n(loc, "collab.props.assignees")} ${selectedIssue.assignees.join(", ")}`
              : "",
            selectedIssue.milestone
              ? `${i18n(loc, "collab.props.milestone")} ${selectedIssue.milestone}`
              : "",
            selectedIssue.labels.length
              ? `${i18n(loc, "collab.props.labels")} ${selectedIssue.labels.join(", ")}`
              : "",
          ]
            .filter(Boolean)
            .join(" · ") || i18n(loc, "collab.issuePropsHint")}
        </p>
      </div>

      <div className="collab-chat">
        <div className="collab-chat-messages" ref={chatScrollRef}>
          {comments.length === 0 ? (
            <div className="collab-chat-empty muted small">
              {i18n(loc, "collab.chatEmpty")}
            </div>
          ) : (
            comments.map((c, i) => {
              const prev = i > 0 ? comments[i - 1] : null;
              const mine =
                Boolean(meLogin) &&
                c.userLogin.toLowerCase() === meLogin.toLowerCase();
              const showStamp = shouldShowChatStamp(prev, c);
              return (
                <div key={c.id} className="collab-chat-block">
                  {showStamp ? (
                    <div className="collab-chat-stamp">
                      {formatChatTime(c.createdAt)}
                    </div>
                  ) : null}
                  <div
                    className={`collab-chat-row${mine ? " is-mine" : " is-theirs"}`}
                  >
                    {!mine ? (
                      c.userAvatar ? (
                        <img
                          src={c.userAvatar}
                          alt=""
                          className="collab-chat-avatar"
                          title={c.userLogin}
                        />
                      ) : (
                        <span
                          className="collab-chat-avatar is-empty"
                          title={c.userLogin}
                        >
                          {c.userLogin.slice(0, 1).toUpperCase()}
                        </span>
                      )
                    ) : null}
                    <div className="collab-chat-bubble-wrap">
                      {!mine ? (
                        <span className="collab-chat-name muted small">
                          {c.userLogin}
                        </span>
                      ) : null}
                      <div className="collab-chat-bubble">{c.body}</div>
                    </div>
                    {mine ? (
                      c.userAvatar ? (
                        <img
                          src={c.userAvatar}
                          alt=""
                          className="collab-chat-avatar"
                          title={c.userLogin}
                        />
                      ) : (
                        <span
                          className="collab-chat-avatar is-empty"
                          title={c.userLogin}
                        >
                          {c.userLogin.slice(0, 1).toUpperCase()}
                        </span>
                      )
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div className="collab-chat-compose">
          <textarea
            className="collab-chat-input"
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            placeholder={i18n(loc, "collab.commentPh")}
            disabled={props.busy}
            rows={3}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) {
                return;
              }
              e.preventDefault();
              sendIssueComment();
            }}
          />
          <div className="collab-chat-compose-bar">
            <span className="muted small">{i18n(loc, "collab.chatSendHint")}</span>
            <button
              type="button"
              className="pane-btn pane-btn--primary pane-btn--sm"
              disabled={props.busy || !commentBody.trim()}
              onClick={sendIssueComment}
            >
              {props.busy
                ? i18n(loc, "collab.sending")
                : i18n(loc, "collab.send")}
            </button>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="panel collab-pane">
      <div className="collab-toolbar">
        <strong className="collab-toolbar-title">
          {i18n(loc, "collab.title")}
        </strong>
        <PlatformToggle
          value={props.platform}
          onChange={props.onPlatform}
          aria-label="platform"
          options={[
            { id: "github" as const, label: "GitHub" },
            { id: "gitee" as const, label: "Gitee" },
          ]}
        />
        {loggedIn && owner && repo ? (
          <span className="collab-repo-label muted small">
            <strong>
              {owner}/{repo}
            </strong>
            {meta?.fork && meta.parentFullName ? (
              <span>
                {" "}
                · {i18n(loc, "collab.parent")} {meta.parentFullName}
              </span>
            ) : null}
          </span>
        ) : null}
        <button
          type="button"
          className="pane-btn pane-btn--soft pane-btn--sm collab-toolbar-refresh"
          disabled={props.busy || loading || !loggedIn}
          onClick={() => void refresh()}
        >
          {i18n(loc, "collab.refresh")}
        </button>
      </div>

      {!loggedIn ? (
        <div className="collab-empty">
          <p>
            {i18n(loc, "collab.needLogin").replace("{platform}", platformLabel)}
          </p>
          <button
            type="button"
            className="pane-btn pane-btn--primary"
            onClick={() => props.onOpenAuth(props.platform)}
          >
            {platformLabel}
          </button>
        </div>
      ) : !owner || !repo ? (
        <div className="collab-empty">
          <p>{i18n(loc, "collab.needRepo")}</p>
          {props.onConfigureRepo && (
            <button
              type="button"
              className="pane-btn pane-btn--soft"
              onClick={props.onConfigureRepo}
            >
              {i18n(loc, "collab.openSettings")}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="collab-tabs-row">
            <div className="collab-tabs" role="tablist">
              {(
                [
                  ["members", "collab.tab.members"],
                  ["prs", "collab.tab.prs"],
                  ["issues", "collab.tab.issues"],
                  ["board", "collab.tab.board"],
                ] as const
              ).map(([id, key]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  className={tab === id ? "active" : ""}
                  aria-selected={tab === id}
                  onClick={() => switchTab(id)}
                >
                  {i18n(loc, key)}
                </button>
              ))}
            </div>
            {tab !== "members" && tab !== "board" && (
              <div className="collab-state-filters">
                {(tab === "prs"
                  ? (["open", "closed", "merged", "all"] as const)
                  : (["open", "closed", "all"] as const)
                ).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`pane-btn pane-btn--ghost pane-btn--sm${
                      listState === s ? " is-on" : ""
                    }`}
                    onClick={() => setListState(s)}
                  >
                    {i18n(loc, `collab.state.${s}`)}
                  </button>
                ))}
                <div className="collab-extra-filters">
                  <select
                    value={filterLabel}
                    onChange={(e) => setFilterLabel(e.target.value)}
                    aria-label={i18n(loc, "collab.filterLabel")}
                  >
                    <option value="">
                      {i18n(loc, "collab.filterLabel")}:{" "}
                      {i18n(loc, "collab.filterAny")}
                    </option>
                    {repoLabels.map((l) => (
                      <option key={l.name} value={l.name}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterMilestone}
                    onChange={(e) => setFilterMilestone(e.target.value)}
                    aria-label={i18n(loc, "collab.filterMilestone")}
                  >
                    <option value="">
                      {i18n(loc, "collab.filterMilestone")}:{" "}
                      {i18n(loc, "collab.filterAny")}
                    </option>
                    {repoMilestones.map((m) => (
                      <option key={m.number} value={m.title}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {loading ? (
            <p className="muted pad">…</p>
          ) : tab === "members" ? (
            <div className="collab-section collab-section--members">
              <div className="collab-compose">
                <input
                  value={inviteUser}
                  onChange={(e) => setInviteUser(e.target.value)}
                  placeholder={i18n(loc, "collab.inviteUser")}
                  disabled={props.busy}
                />
                <select
                  value={invitePerm}
                  onChange={(e) => setInvitePerm(e.target.value)}
                  disabled={props.busy}
                >
                  <option value="pull">{i18n(loc, "collab.perm.pull")}</option>
                  <option value="push">{i18n(loc, "collab.perm.push")}</option>
                  <option value="admin">{i18n(loc, "collab.perm.admin")}</option>
                </select>
                <button
                  type="button"
                  className="pane-btn pane-btn--primary pane-btn--sm"
                  disabled={props.busy || !inviteUser.trim()}
                  onClick={() =>
                    void runBusy("invite", async () => {
                      const msg = await api.collabAddCollaborator(
                        props.platform,
                        owner,
                        repo,
                        inviteUser.trim(),
                        invitePerm,
                      );
                      setInviteUser("");
                      return msg;
                    })
                  }
                >
                  {i18n(loc, "collab.invite")}
                </button>
              </div>
              {members.length === 0 ? (
                <div className="collab-empty collab-empty--inline">
                  <p className="muted">{i18n(loc, "collab.membersEmpty")}</p>
                </div>
              ) : (
                <ul className="collab-list">
                  {members.map((m) => (
                    <li key={m.login} className="collab-item">
                      <div className="collab-item-main">
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt=""
                            className="collab-avatar"
                          />
                        ) : (
                          <span className="collab-avatar is-empty" />
                        )}
                        <div>
                          <strong>{m.login}</strong>
                          {m.name ? (
                            <span className="muted small"> · {m.name}</span>
                          ) : null}
                          <div className="muted small">
                            {permLabel(loc, m.permission)}
                          </div>
                        </div>
                      </div>
                      <div className="collab-item-actions">
                        {m.htmlUrl ? (
                          <button
                            type="button"
                            className="pane-btn pane-btn--ghost pane-btn--sm"
                            onClick={() => void openUrl(m.htmlUrl)}
                          >
                            {i18n(loc, "collab.openWeb")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="pane-btn pane-btn--danger pane-btn--sm"
                          disabled={props.busy}
                          onClick={() => {
                            void (async () => {
                              const ok = await confirmAction(
                                i18n(loc, "collab.removeConfirm").replace(
                                  "{name}",
                                  m.login,
                                ),
                                { danger: true },
                              );
                              if (!ok) return;
                              await runBusy("remove", () =>
                                api.collabRemoveCollaborator(
                                  props.platform,
                                  owner,
                                  repo,
                                  m.login,
                                ),
                              );
                            })();
                          }}
                        >
                          {i18n(loc, "collab.remove")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : tab === "board" ? (
            <div className="collab-board">
              <p className="muted small collab-board-hint">
                {i18n(loc, "collab.board.hint")}
              </p>
              <div className="collab-board-cols">
                {(
                  [
                    ["open", "collab.board.open", boardColumns.open],
                    [
                      "progress",
                      "collab.board.progress",
                      boardColumns.progress,
                    ],
                    ["closed", "collab.board.closed", boardColumns.closed],
                  ] as const
                ).map(([col, titleKey, items]) => (
                  <div
                    key={col}
                    data-board-col={col}
                    className={`collab-board-col${
                      boardDropCol === col ? " is-drop-target" : ""
                    }`}
                  >
                    <div className="collab-board-col-head">
                      <strong>{i18n(loc, titleKey)}</strong>
                      <span className="muted small">{items.length}</span>
                    </div>
                    <div className="collab-board-col-body">
                      {boardDropCol === col && boardDragId ? (
                        <p className="muted small collab-board-drop-hint">
                          {i18n(loc, "collab.board.dropHere")}
                        </p>
                      ) : null}
                      {items.length === 0 ? (
                        <p className="muted small collab-board-empty">
                          {i18n(loc, "collab.board.empty")}
                        </p>
                      ) : (
                        items.map((issue) => (
                          <div
                            key={issue.number}
                            className={`collab-board-card${
                              boardDragId === issue.number ? " is-dragging" : ""
                            }`}
                            onPointerDown={(e) => {
                              if (props.busy || e.button !== 0) return;
                              e.currentTarget.setPointerCapture(e.pointerId);
                              boardDragRef.current = {
                                id: issue.number,
                                startX: e.clientX,
                                startY: e.clientY,
                                moved: false,
                              };
                              setBoardDragId(issue.number);
                            }}
                            onPointerMove={(e) => {
                              const drag = boardDragRef.current;
                              if (!drag || drag.id !== issue.number) return;
                              if (!drag.moved) {
                                const dist = Math.hypot(
                                  e.clientX - drag.startX,
                                  e.clientY - drag.startY,
                                );
                                if (dist < 8) return;
                                drag.moved = true;
                              }
                              const el = document.elementFromPoint(
                                e.clientX,
                                e.clientY,
                              );
                              const next = el
                                ?.closest("[data-board-col]")
                                ?.getAttribute("data-board-col") as
                                | "open"
                                | "progress"
                                | "closed"
                                | null
                                | undefined;
                              setBoardDropCol(next ?? null);
                            }}
                            onPointerUp={(e) => {
                              const drag = boardDragRef.current;
                              boardDragRef.current = null;
                              const dropCol = boardDropCol;
                              setBoardDragId(null);
                              setBoardDropCol(null);
                              try {
                                e.currentTarget.releasePointerCapture(
                                  e.pointerId,
                                );
                              } catch {
                                /* already released */
                              }
                              if (!drag || drag.id !== issue.number) return;
                              if (!drag.moved) {
                                setTab("issues");
                                closeCreatePanes();
                                setSelectedPr(null);
                                setCommentBody("");
                                void selectIssue(issue);
                                return;
                              }
                              const el = document.elementFromPoint(
                                e.clientX,
                                e.clientY,
                              );
                              const target =
                                (el
                                  ?.closest("[data-board-col]")
                                  ?.getAttribute("data-board-col") as
                                  | "open"
                                  | "progress"
                                  | "closed"
                                  | null) || dropCol;
                              if (!target || props.busy) return;
                              void moveBoardIssue(issue, target);
                            }}
                            onPointerCancel={() => {
                              boardDragRef.current = null;
                              setBoardDragId(null);
                              setBoardDropCol(null);
                            }}
                          >
                            <div className="collab-board-card-hit">
                              <span className="collab-board-card-title">
                                {issue.priority ? (
                                  <span className="collab-priority">
                                    {issue.priority.toUpperCase()}
                                  </span>
                                ) : null}
                                <strong>
                                  #{issue.number} {issue.title}
                                </strong>
                              </span>
                              <span className="muted small">
                                {issue.assignees.length
                                  ? issue.assignees.join(", ")
                                  : issue.userLogin}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : tab === "prs" ? (
            <div className="collab-split">
              <div className="collab-list-pane">
                <div className="collab-list-head">
                  <button
                    type="button"
                    className="pane-btn pane-btn--primary pane-btn--sm"
                    disabled={props.busy}
                    onClick={() => openCreatePr({ fromCurrent: true })}
                    title={
                      props.currentBranch
                        ? i18n(loc, "collab.createPrFromBranch").replace(
                            "{branch}",
                            props.currentBranch,
                          )
                        : undefined
                    }
                  >
                    {i18n(loc, "collab.createPr")}
                  </button>
                  {meta?.fork && meta.parentFullName ? (
                    <button
                      type="button"
                      className="pane-btn pane-btn--soft pane-btn--sm"
                      disabled={props.busy}
                      onClick={openUpstreamPr}
                    >
                      {i18n(loc, "collab.upstreamPr")}
                    </button>
                  ) : null}
                </div>
                {filteredPrs.length === 0 ? (
                  <div className="collab-empty collab-empty--inline">
                    <p className="muted">{i18n(loc, "collab.prsEmpty")}</p>
                    <button
                      type="button"
                      className="pane-btn pane-btn--primary pane-btn--sm"
                      disabled={props.busy}
                      onClick={() => openCreatePr({ fromCurrent: true })}
                    >
                      {i18n(loc, "collab.createPr")}
                    </button>
                  </div>
                ) : (
                  <ul className="collab-list collab-list--scroll">
                    {filteredPrs.map((pr) => (
                      <li
                        key={pr.number}
                        className={`collab-item collab-item--hit${
                          !showCreatePr &&
                          !showUpstream &&
                          selectedPr?.number === pr.number
                            ? " is-active"
                            : ""
                        }`}
                      >
                        <button
                          type="button"
                          className="collab-item-hit"
                          onClick={() => void selectPr(pr)}
                        >
                          <span className="collab-item-title">
                            <span
                              className={stateBadgeClass(pr.state, pr.draft)}
                            >
                              {pr.draft
                                ? i18n(loc, "collab.prDraft")
                                : pr.state}
                            </span>
                            <strong>
                              #{pr.number} {pr.title}
                            </strong>
                          </span>
                          <span className="muted small collab-item-meta">
                            {pr.headRef} → {pr.baseRef} · {pr.userLogin}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="collab-detail-pane">
                {showCreatePr
                  ? createPrForm
                  : showUpstream
                    ? upstreamForm
                    : prDetail || (
                        <div className="collab-detail-empty">
                          <p className="muted">
                            {i18n(loc, "collab.selectPr")}
                          </p>
                        </div>
                      )}
              </div>
            </div>
          ) : (
            <div className="collab-split">
              <div className="collab-list-pane">
                <div className="collab-list-head">
                  <button
                    type="button"
                    className="pane-btn pane-btn--primary pane-btn--sm"
                    disabled={props.busy}
                    onClick={openCreateIssue}
                  >
                    {i18n(loc, "collab.createIssue")}
                  </button>
                </div>
                {filteredIssues.length === 0 ? (
                  <div className="collab-empty collab-empty--inline">
                    <p className="muted">{i18n(loc, "collab.issuesEmpty")}</p>
                    <button
                      type="button"
                      className="pane-btn pane-btn--primary pane-btn--sm"
                      disabled={props.busy}
                      onClick={openCreateIssue}
                    >
                      {i18n(loc, "collab.createIssue")}
                    </button>
                  </div>
                ) : (
                  <ul className="collab-list collab-list--scroll">
                    {filteredIssues.map((issue) => (
                      <li
                        key={issue.number}
                        className={`collab-item collab-item--hit${
                          !showCreateIssue &&
                          selectedIssue?.number === issue.number
                            ? " is-active"
                            : ""
                        }`}
                      >
                        <button
                          type="button"
                          className="collab-item-hit"
                          title={i18n(loc, "collab.issueRowTitle")}
                          onClick={() => void selectIssue(issue)}
                          onContextMenu={(e) => openIssueMenu(e, issue)}
                        >
                          <span className="collab-item-title">
                            <span className={stateBadgeClass(issue.state)}>
                              {issue.state}
                            </span>
                            <strong>
                              #{issue.number} {issue.title}
                            </strong>
                          </span>
                          <span className="muted small collab-item-meta">
                            {issue.priority ? (
                              <span className="collab-priority">
                                {issue.priority.toUpperCase()}
                              </span>
                            ) : null}
                            {issue.priority ? " · " : ""}
                            {issue.userLogin}
                            {issue.labels.length
                              ? ` · ${issue.labels.join(", ")}`
                              : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {issueMenu && issueMenuTarget ? (
                  <div
                    className="commit-ctx-menu commit-ctx-menu--issue-props"
                    style={{ left: issueMenu.x, top: issueMenu.y }}
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <div className="commit-ctx-head muted small">
                      #{issueMenuTarget.number} ·{" "}
                      {issueMenuTarget.title.slice(0, 28)}
                      {issueMenuTarget.title.length > 28 ? "…" : ""}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const url = issueMenuTarget.htmlUrl;
                        setIssueMenu(null);
                        if (url) void openUrl(url);
                      }}
                    >
                      {i18n(loc, "collab.openWeb")}
                    </button>
                    {issueMenuTarget.state === "open" ||
                    issueMenuTarget.state === "progressing" ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="is-danger"
                        disabled={props.busy}
                        onClick={() => {
                          const num = issueMenuTarget.number;
                          setIssueMenu(null);
                          void runBusy("close-issue", async () => {
                            await api.collabSetIssueState(
                              props.platform,
                              owner,
                              repo,
                              num,
                              "closed",
                            );
                          });
                        }}
                      >
                        {i18n(loc, "collab.closeIssue")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={props.busy}
                        onClick={() => {
                          const num = issueMenuTarget.number;
                          setIssueMenu(null);
                          void runBusy("reopen-issue", async () => {
                            await api.collabSetIssueState(
                              props.platform,
                              owner,
                              repo,
                              num,
                              "open",
                            );
                          });
                        }}
                      >
                        {i18n(loc, "collab.reopenIssue")}
                      </button>
                    )}
                    <div className="commit-ctx-sep" />
                    <div className="commit-ctx-props">
                      <label className="commit-ctx-field">
                        <span>{i18n(loc, "collab.props.labels")}</span>
                        <select
                          value=""
                          disabled={props.busy || repoLabels.length === 0}
                          onChange={(e) => {
                            const name = e.target.value;
                            e.target.value = "";
                            if (
                              !name ||
                              issueMenuTarget.labels.includes(name)
                            ) {
                              return;
                            }
                            void runPropsBusy(async () => {
                              const next = await api.collabSetIssueLabels(
                                props.platform,
                                owner,
                                repo,
                                issueMenuTarget.number,
                                [...issueMenuTarget.labels, name],
                              );
                              applyIssueUpdate(next);
                              setIssueMenu((cur) =>
                                cur ? { ...cur, issue: next } : cur,
                              );
                            });
                          }}
                        >
                          <option value="">
                            {i18n(loc, "collab.props.add")}
                          </option>
                          {repoLabels.map((l) => (
                            <option key={l.name} value={l.name}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {issueMenuTarget.labels.length > 0 ? (
                        <div className="collab-chips">
                          {issueMenuTarget.labels.map((name) => (
                            <span key={name} className="collab-chip">
                              {name}
                              <button
                                type="button"
                                disabled={props.busy}
                                aria-label={i18n(loc, "collab.remove")}
                                onClick={() =>
                                  void runPropsBusy(async () => {
                                    const next = await api.collabSetIssueLabels(
                                      props.platform,
                                      owner,
                                      repo,
                                      issueMenuTarget.number,
                                      issueMenuTarget.labels.filter(
                                        (l) => l !== name,
                                      ),
                                    );
                                    applyIssueUpdate(next);
                                    setIssueMenu((cur) =>
                                      cur ? { ...cur, issue: next } : cur,
                                    );
                                  })
                                }
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <label className="commit-ctx-field">
                        <span>{i18n(loc, "collab.props.milestone")}</span>
                        <select
                          value={String(
                            repoMilestones.find(
                              (m) => m.title === issueMenuTarget.milestone,
                            )?.number ?? "",
                          )}
                          disabled={props.busy}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const milestoneNumber =
                              raw === "" ? null : Number(raw);
                            void runPropsBusy(async () => {
                              const next = await api.collabSetIssueMilestone(
                                props.platform,
                                owner,
                                repo,
                                issueMenuTarget.number,
                                milestoneNumber,
                              );
                              applyIssueUpdate(next);
                              setIssueMenu((cur) =>
                                cur ? { ...cur, issue: next } : cur,
                              );
                            });
                          }}
                        >
                          <option value="">
                            {i18n(loc, "collab.props.none")}
                          </option>
                          {repoMilestones.map((m) => (
                            <option key={m.number} value={String(m.number)}>
                              {m.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="commit-ctx-field">
                        <span>{i18n(loc, "collab.props.assignees")}</span>
                        <select
                          value=""
                          disabled={props.busy || members.length === 0}
                          onChange={(e) => {
                            const login = e.target.value;
                            e.target.value = "";
                            if (
                              !login ||
                              issueMenuTarget.assignees.some(
                                (a) =>
                                  a.toLowerCase() === login.toLowerCase(),
                              )
                            ) {
                              return;
                            }
                            void runPropsBusy(async () => {
                              const next = await api.collabAddIssueAssignees(
                                props.platform,
                                owner,
                                repo,
                                issueMenuTarget.number,
                                [login],
                              );
                              applyIssueUpdate(next);
                              setIssueMenu((cur) =>
                                cur ? { ...cur, issue: next } : cur,
                              );
                            });
                          }}
                        >
                          <option value="">
                            {i18n(loc, "collab.props.add")}
                          </option>
                          {members.map((m) => (
                            <option key={m.login} value={m.login}>
                              {m.login}
                              {m.name ? ` · ${m.name}` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      {issueMenuTarget.assignees.length > 0 ? (
                        <div className="collab-chips">
                          {issueMenuTarget.assignees.map((a) => (
                            <span key={a} className="collab-chip">
                              {a}
                              <button
                                type="button"
                                disabled={props.busy}
                                aria-label={i18n(loc, "collab.remove")}
                                onClick={() =>
                                  void runPropsBusy(async () => {
                                    const next =
                                      await api.collabRemoveIssueAssignees(
                                        props.platform,
                                        owner,
                                        repo,
                                        issueMenuTarget.number,
                                        [a],
                                      );
                                    applyIssueUpdate(next);
                                    setIssueMenu((cur) =>
                                      cur ? { ...cur, issue: next } : cur,
                                    );
                                  })
                                }
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <label className="commit-ctx-field">
                        <span>{i18n(loc, "collab.props.priority")}</span>
                        <select
                          value={(issueMenuTarget.priority || "").toUpperCase()}
                          disabled={props.busy}
                          onChange={(e) => {
                            const priority = e.target.value;
                            void runPropsBusy(async () => {
                              const next = await api.collabSetIssuePriority(
                                props.platform,
                                owner,
                                repo,
                                issueMenuTarget.number,
                                priority,
                              );
                              applyIssueUpdate(next);
                              setIssueMenu((cur) =>
                                cur ? { ...cur, issue: next } : cur,
                              );
                            });
                          }}
                        >
                          <option value="">
                            {i18n(loc, "collab.props.none")}
                          </option>
                          <option value="P0">P0</option>
                          <option value="P1">P1</option>
                          <option value="P2">P2</option>
                          <option value="P3">P3</option>
                        </select>
                      </label>
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="collab-detail-pane">
                {showCreateIssue
                  ? createIssueForm
                  : issueDetail || (
                      <div className="collab-detail-empty">
                        <p className="muted">
                          {i18n(loc, "collab.selectIssue")}
                        </p>
                      </div>
                    )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
