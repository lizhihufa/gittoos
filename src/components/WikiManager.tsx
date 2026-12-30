import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { confirmAction } from "../confirm";
import { t as i18n } from "../i18n";
import { failureLine } from "../statusMessage";
import type { WikiPageInfo, WikiPlatform, WikiStatus } from "../types";
import { buildWikiGraph } from "../viz/wikiGraph";
import { renderWikiMarkdown } from "../wikiMarkdown";
import { PlatformToggle } from "./PlatformToggle";

type WikiViewMode = "edit" | "preview" | "split" | "graph";
/** Which region of the composed page is being edited. */
type EditFocus = "body" | "sidebar" | "footer";

type Props = {
  repoPath: string | null;
  platform: WikiPlatform;
  onPlatform: (p: WikiPlatform) => void;
  owner: string;
  repo: string;
  giteeOwner: string;
  giteeRepo: string;
  githubLoggedIn: boolean;
  giteeLoggedIn: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
  onOpenAuth: (provider: "github" | "gitee") => void;
  featureAllowed?: boolean;
  onFeatureDenied?: () => void;
  onConfigureRepo?: () => void;
  progress: { percent: number; label: string } | null;
  locale?: string;
};

const SPECIAL_SLUGS = ["_Footer", "_Sidebar"] as const;
type SpecialSlug = (typeof SPECIAL_SLUGS)[number];

function isSpecialSlug(slug: string): slug is SpecialSlug {
  return SPECIAL_SLUGS.some((s) => s.toLowerCase() === slug.toLowerCase());
}

export function WikiManager(props: Props) {
  const loc = props.locale || "zh-CN";
  const isGitee = props.platform === "gitee";
  const owner = isGitee ? props.giteeOwner : props.owner;
  const repo = isGitee ? props.giteeRepo : props.repo;
  const loggedIn = isGitee ? props.giteeLoggedIn : props.githubLoggedIn;
  const otherPlatform = isGitee ? "github" : "gitee";
  const otherHostLabel = isGitee ? "GitHub" : "Gitee";
  const otherOwner = isGitee ? props.owner : props.giteeOwner;
  const otherRepo = isGitee ? props.repo : props.giteeRepo;
  const otherLoggedIn = isGitee ? props.githubLoggedIn : props.giteeLoggedIn;
  const canSyncOther =
    Boolean(otherOwner.trim() && otherRepo.trim()) && otherLoggedIn;
  const repoPath = props.repoPath?.trim() || "";
  const hasLocal = Boolean(repoPath);
  const hasTarget = Boolean(hasLocal && owner && repo);
  const featureAllowed = props.featureAllowed !== false;

  function requireFeature(): boolean {
    if (featureAllowed) return true;
    props.onFeatureDenied?.();
    return false;
  }

  const [status, setStatus] = useState<WikiStatus | null>(null);
  const [pages, setPages] = useState<WikiPageInfo[]>([]);
  const [slug, setSlug] = useState("Home");
  const [content, setContent] = useState("");
  const [draftDirty, setDraftDirty] = useState(false);
  const [sidebarContent, setSidebarContent] = useState("");
  const [footerContent, setFooterContent] = useState("");
  const [sidebarDirty, setSidebarDirty] = useState(false);
  const [footerDirty, setFooterDirty] = useState(false);
  const [hasSidebar, setHasSidebar] = useState(false);
  const [hasFooter, setHasFooter] = useState(false);
  const [focus, setFocus] = useState<EditFocus>("body");
  const [pagesOpen, setPagesOpen] = useState(() => {
    try {
      return localStorage.getItem("qingzhi.wikiPagesOpen") === "1";
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState(false);
  const [syncOther, setSyncOther] = useState(false);
  const [newPageName, setNewPageName] = useState("");
  const [viewMode, setViewMode] = useState<WikiViewMode>("preview");
  const [graphBusy, setGraphBusy] = useState(false);
  const [graphPages, setGraphPages] = useState<
    { slug: string; content?: string }[]
  >([]);

  const normalPages = pages.filter((p) => !isSpecialSlug(p.slug));
  const anyDirty = draftDirty || sidebarDirty || footerDirty;
  const previewHtml = useMemo(() => renderWikiMarkdown(content), [content]);
  const sidebarPreviewHtml = useMemo(
    () => renderWikiMarkdown(sidebarContent),
    [sidebarContent],
  );
  const footerPreviewHtml = useMemo(
    () => renderWikiMarkdown(footerContent),
    [footerContent],
  );
  const wikiGraph = useMemo(() => buildWikiGraph(graphPages), [graphPages]);

  const loadChrome = useCallback(async () => {
    if (!hasTarget) return;
    let side = "";
    let foot = "";
    let sideOk = false;
    let footOk = false;
    try {
      side = await api.wikiReadPage(
        repoPath,
        props.platform,
        owner,
        repo,
        "_Sidebar",
      );
      sideOk = true;
    } catch {
      side = "";
    }
    try {
      foot = await api.wikiReadPage(
        repoPath,
        props.platform,
        owner,
        repo,
        "_Footer",
      );
      footOk = true;
    } catch {
      foot = "";
    }
    setSidebarContent(side);
    setFooterContent(foot);
    setHasSidebar(sideOk);
    setHasFooter(footOk);
    setSidebarDirty(false);
    setFooterDirty(false);
  }, [hasTarget, owner, props.platform, repo, repoPath]);

  const refresh = useCallback(async () => {
    if (!hasTarget) {
      setStatus(null);
      setPages([]);
      return;
    }
    setLoading(true);
    try {
      const st = await api.wikiStatus(repoPath, props.platform, owner, repo);
      setStatus(st);
      if (st.cloned) {
        const list = await api.wikiListPages(
          repoPath,
          props.platform,
          owner,
          repo,
        );
        setPages(list);
        await loadChrome();
        const prefer =
          list.find((p) => p.slug.toLowerCase() === slug.toLowerCase()) ||
          list.find((p) => p.slug.toLowerCase() === "home") ||
          list.find((p) => !isSpecialSlug(p.slug));
        if (prefer && !isSpecialSlug(prefer.slug)) {
          const text = await api.wikiReadPage(
            repoPath,
            props.platform,
            owner,
            repo,
            prefer.slug,
          );
          setSlug(prefer.slug);
          setContent(text);
          setDraftDirty(false);
          setFocus("body");
        } else {
          setContent("");
          setDraftDirty(false);
        }
      } else {
        setPages([]);
        setContent("");
        setSidebarContent("");
        setFooterContent("");
        setHasSidebar(false);
        setHasFooter(false);
        setDraftDirty(false);
        setSidebarDirty(false);
        setFooterDirty(false);
      }
    } catch (e) {
      props.onError(failureLine(e));
    } finally {
      setLoading(false);
    }
    // slug intentionally omitted — refresh resets to home/current prefer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasTarget, loadChrome, owner, props.platform, props.onError, repo, repoPath]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function confirmDiscardBodyIfNeeded(): Promise<boolean> {
    if (!draftDirty) return true;
    return confirmAction(i18n(loc, "wiki.discardBody"), {
      title: i18n(loc, "wiki.discardTitle"),
      confirmLabel: i18n(loc, "wiki.discardConfirm"),
      danger: true,
    });
  }

  async function selectPage(next: string) {
    if (!hasTarget) return;
    if (isSpecialSlug(next)) {
      setFocus(next.toLowerCase() === "_footer" ? "footer" : "sidebar");
      setViewMode((m) => (m === "graph" ? "split" : m));
      return;
    }
    if (!(await confirmDiscardBodyIfNeeded())) return;
    setLoading(true);
    try {
      const text = await api.wikiReadPage(
        repoPath,
        props.platform,
        owner,
        repo,
        next,
      );
      setSlug(next);
      setContent(text);
      setDraftDirty(false);
      setFocus("body");
      // Sidebar / footer stay in memory — every page shows the same chrome.
    } catch (e) {
      props.onError(failureLine(e));
    } finally {
      setLoading(false);
    }
  }

  async function runBusy(label: string, action: () => Promise<void>) {
    if (props.busy) return;
    props.onBusy(true);
    props.onError(null);
    props.onNotice(label);
    try {
      await action();
    } catch (e) {
      props.onNotice(null);
      props.onError(failureLine(e));
    } finally {
      props.onBusy(false);
    }
  }

  async function loadWikiGraph() {
    if (!hasTarget || !status?.cloned) return;
    setGraphBusy(true);
    try {
      const targets = normalPages.slice(0, 24);
      const loaded = await Promise.all(
        targets.map(async (p) => {
          try {
            const text = await api.wikiReadPage(
              repoPath,
              props.platform,
              owner,
              repo,
              p.slug,
            );
            return { slug: p.slug, content: text };
          } catch {
            return { slug: p.slug };
          }
        }),
      );
      const withDraft = loaded.map((p) =>
        p.slug.toLowerCase() === slug.toLowerCase()
          ? { ...p, content }
          : p,
      );
      setGraphPages(withDraft);
    } finally {
      setGraphBusy(false);
    }
  }

  async function createSpecial(kind: SpecialSlug) {
    if (!hasTarget || !status?.cloned) return;
    const body =
      kind === "_Footer"
        ? i18n(loc, "wiki.footerStub")
        : i18n(loc, "wiki.sidebarStub");
    void runBusy(i18n(loc, "wiki.creating"), async () => {
      await api.wikiWritePage(repoPath, props.platform, owner, repo, kind, body);
      if (kind === "_Sidebar") {
        setSidebarContent(body);
        setHasSidebar(true);
        setSidebarDirty(true);
        setFocus("sidebar");
      } else {
        setFooterContent(body);
        setHasFooter(true);
        setFooterDirty(true);
        setFocus("footer");
      }
      setViewMode((m) => (m === "graph" ? "split" : m));
      const list = await api.wikiListPages(repoPath, props.platform, owner, repo);
      setPages(list);
      props.onNotice(i18n(loc, "wiki.createdLocal"));
    });
  }

  async function switchFocus(next: EditFocus) {
    if (next === focus) return;
    if (next === "sidebar" && !hasSidebar) {
      await createSpecial("_Sidebar");
      return;
    }
    if (next === "footer" && !hasFooter) {
      await createSpecial("_Footer");
      return;
    }
    setFocus(next);
    if (viewMode === "graph") setViewMode("split");
  }

  async function saveAll() {
    if (!requireFeature()) return;
    if (!loggedIn) {
      props.onOpenAuth(isGitee ? "gitee" : "github");
      return;
    }
    void runBusy(i18n(loc, "wiki.saving"), async () => {
      const parts: string[] = [];
      if (draftDirty) {
        await api.wikiWritePage(
          repoPath,
          props.platform,
          owner,
          repo,
          slug,
          content,
        );
        parts.push(slug);
      }
      if (hasSidebar && sidebarDirty) {
        await api.wikiWritePage(
          repoPath,
          props.platform,
          owner,
          repo,
          "_Sidebar",
          sidebarContent,
        );
        parts.push("_Sidebar");
      }
      if (hasFooter && footerDirty) {
        await api.wikiWritePage(
          repoPath,
          props.platform,
          owner,
          repo,
          "_Footer",
          footerContent,
        );
        parts.push("_Footer");
      }
      if (parts.length === 0 && status?.dirty) {
        await api.wikiCommitPush(
          repoPath,
          props.platform,
          owner,
          repo,
          "Update wiki",
        );
      } else if (parts.length > 0) {
        await api.wikiCommitPush(
          repoPath,
          props.platform,
          owner,
          repo,
          `Update ${parts.join(" / ")}`,
        );
      }

      let syncNote = "";
      if (syncOther && canSyncOther) {
        props.onNotice(
          i18n(loc, "wiki.syncingOther").replace("{platform}", otherHostLabel),
        );
        try {
          const msg = await api.wikiMirrorPush(
            repoPath,
            props.platform,
            owner,
            repo,
            otherPlatform,
            otherOwner.trim(),
            otherRepo.trim(),
          );
          syncNote = `；${msg}`;
        } catch (syncErr) {
          props.onError(
            `${i18n(loc, "wiki.primaryOkSyncFail").replace("{platform}", otherHostLabel)}：${failureLine(syncErr)}`,
          );
          props.onNotice(i18n(loc, "wiki.saved"));
          const list = await api.wikiListPages(
            repoPath,
            props.platform,
            owner,
            repo,
          );
          setPages(list);
          const st = await api.wikiStatus(repoPath, props.platform, owner, repo);
          setStatus(st);
          setDraftDirty(false);
          setSidebarDirty(false);
          setFooterDirty(false);
          return;
        }
      }

      setDraftDirty(false);
      setSidebarDirty(false);
      setFooterDirty(false);
      props.onNotice(`${i18n(loc, "wiki.saved")}${syncNote}`);
      const list = await api.wikiListPages(repoPath, props.platform, owner, repo);
      setPages(list);
      const st = await api.wikiStatus(repoPath, props.platform, owner, repo);
      setStatus(st);
    });
  }

  function setPagesOpenPersist(next: boolean) {
    setPagesOpen(next);
    try {
      localStorage.setItem("qingzhi.wikiPagesOpen", next ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  function onWikiLinkClick(e: ReactMouseEvent) {
    const t = e.target as HTMLElement | null;
    const link = t?.closest?.("a.wiki-link") as HTMLAnchorElement | null;
    if (!link) return;
    e.preventDefault();
    const next = link.getAttribute("data-wiki-slug");
    if (next) void selectPage(next);
  }

  function renderBlogRegion(
    region: EditFocus,
    opts: {
      className: string;
      missing: boolean;
      value: string;
      html: string;
      onChange: (v: string) => void;
      onCreate: () => void;
    },
  ) {
    const active = focus === region;
    const showEdit = active && viewMode !== "preview";
    const showPreview = !showEdit || viewMode === "split";
    const dirty =
      region === "sidebar"
        ? sidebarDirty
        : region === "footer"
          ? footerDirty
          : draftDirty;

    return (
      <div
        className={`wiki-blog-region ${opts.className}${active ? " is-focus" : ""}`}
        data-region={region}
        onClick={() => {
          if (!active && !opts.missing && viewMode !== "graph") {
            setFocus(region);
          }
        }}
      >
        {active ? (
          <div className="wiki-blog-region-tag">
            <span>
              {region === "sidebar"
                ? i18n(loc, "wiki.sidebar")
                : region === "footer"
                  ? i18n(loc, "wiki.footer")
                  : slug}
            </span>
            {dirty ? <em className="wiki-chrome-dirty">●</em> : null}
          </div>
        ) : null}
        {opts.missing ? (
          <div className="wiki-chrome-empty">
            <span>{i18n(loc, "wiki.chromeMissing")}</span>
            <button
              type="button"
              className="pane-btn pane-btn--soft pane-btn--sm"
              disabled={props.busy}
              onClick={(e) => {
                e.stopPropagation();
                opts.onCreate();
              }}
            >
              {region === "sidebar"
                ? i18n(loc, "wiki.addSidebar")
                : i18n(loc, "wiki.addFooter")}
            </button>
          </div>
        ) : (
          <div
            className={`wiki-blog-region-body${
              active && viewMode === "split" ? " is-split" : ""
            }`}
          >
            {showEdit ? (
              <textarea
                className="wiki-textarea wiki-blog-textarea"
                value={opts.value}
                disabled={props.busy || loading}
                spellCheck={false}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => opts.onChange(e.target.value)}
              />
            ) : null}
            {showPreview || !active ? (
              <div
                className="wiki-blog-preview"
                onClick={onWikiLinkClick}
              >
                <div
                  className="wiki-preview-html"
                  dangerouslySetInnerHTML={{ __html: opts.html }}
                />
              </div>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="panel pad-block wiki-manager">
      <div className="overview-toolbar">
        <PlatformToggle
          role="tablist"
          aria-label="Wiki 平台"
          value={props.platform}
          disabled={props.busy}
          onChange={(p) => {
            void (async () => {
              if (p === props.platform) return;
              if (anyDirty) {
                const ok = await confirmAction(
                  i18n(loc, "wiki.discardPlatform"),
                  {
                    title: i18n(loc, "wiki.discardPlatformTitle"),
                    confirmLabel: i18n(loc, "wiki.discardConfirm"),
                    danger: true,
                  },
                );
                if (!ok) return;
              }
              props.onPlatform(p);
            })();
          }}
          options={[
            { id: "github", label: "GitHub" },
            { id: "gitee", label: "Gitee" },
          ]}
        />
        <div className="release-actions">
          <button
            type="button"
            className="pane-btn pane-btn--ghost"
            disabled={props.busy || !hasTarget || loading}
            onClick={() => void refresh()}
          >
            {loading ? i18n(loc, "wiki.refreshing") : i18n(loc, "wiki.refresh")}
          </button>
          <button
            type="button"
            className="pane-btn pane-btn--ghost"
            disabled={props.busy || !hasTarget}
            onClick={() => {
              if (!requireFeature()) return;
              if (!loggedIn) {
                props.onOpenAuth(isGitee ? "gitee" : "github");
                return;
              }
              void runBusy(i18n(loc, "wiki.syncing"), async () => {
                await api.wikiSync(repoPath, props.platform, owner, repo);
                props.onNotice(i18n(loc, "wiki.synced"));
                await refresh();
              });
            }}
          >
            {i18n(loc, "wiki.sync")}
          </button>
          <button
            type="button"
            className="pane-btn pane-btn--soft"
            disabled={props.busy || !hasTarget}
            onClick={() => {
              if (!requireFeature()) return;
              if (!loggedIn) {
                props.onOpenAuth(isGitee ? "gitee" : "github");
                return;
              }
              void runBusy(i18n(loc, "wiki.initing"), async () => {
                await api.wikiInit(repoPath, props.platform, owner, repo);
                props.onNotice(i18n(loc, "wiki.inited"));
                await refresh();
              });
            }}
          >
            {i18n(loc, "wiki.init")}
          </button>
          <button
            type="button"
            className="pane-btn pane-btn--ghost"
            disabled={!hasTarget}
            onClick={() =>
              void (async () => {
                try {
                  const url =
                    status?.webUrl ||
                    (await api.wikiWebUrl(props.platform, owner, repo));
                  await openUrl(url);
                } catch (e) {
                  props.onError(failureLine(e));
                }
              })()
            }
          >
            {i18n(loc, "wiki.openWeb")}
          </button>
        </div>
      </div>

      <div className="release-toolbar-meta">
        <span className="muted small">
          {!hasLocal
            ? i18n(loc, "wiki.needLocalRepo")
            : !owner || !repo
              ? i18n(
                  loc,
                  isGitee ? "wiki.noGiteeRepo" : "wiki.noGithubRepo",
                )
              : `${owner}/${repo} · .wiki/${isGitee ? "gitee" : "github"}${
                  status?.cloned
                    ? ` · ${status.pageCount} 页${status.dirty ? " · 有未推送" : ""}`
                    : ` · ${i18n(loc, "wiki.notSynced")}`
                }${!loggedIn ? ` · ${i18n(loc, "wiki.needLoginHint")}` : ""}`}
        </span>
        <label
          className={`release-sync-other${canSyncOther ? "" : " is-disabled"}`}
          title={
            canSyncOther
              ? i18n(loc, "wiki.syncOtherHint").replace(
                  "{platform}",
                  otherHostLabel,
                )
              : i18n(loc, "wiki.syncOtherNeed").replace(
                  "{platform}",
                  otherHostLabel,
                )
          }
        >
          <input
            type="checkbox"
            checked={syncOther && canSyncOther}
            disabled={props.busy || !canSyncOther}
            onChange={(e) => setSyncOther(e.target.checked)}
          />
          <span>
            {i18n(loc, "wiki.syncOther").replace("{platform}", otherHostLabel)}
          </span>
        </label>
        {!hasTarget && props.onConfigureRepo ? (
          <button
            type="button"
            className="pane-btn pane-btn--soft pane-btn--sm"
            onClick={props.onConfigureRepo}
          >
            {i18n(loc, "wiki.goSettings")}
          </button>
        ) : null}
      </div>

      {props.progress && (
        <div className="about-progress release-progress">
          <div className="about-progress-head">
            <span>{props.progress.label}</span>
            <span>{props.progress.percent}%</span>
          </div>
          <div className="about-progress-bar">
            <i style={{ width: `${props.progress.percent}%` }} />
          </div>
        </div>
      )}

      {!hasLocal ? (
        <p className="muted pad">{i18n(loc, "wiki.needLocalRepo")}</p>
      ) : !owner || !repo ? (
        <p className="muted pad">{i18n(loc, "wiki.needRepo")}</p>
      ) : !status?.cloned ? (
        <div className="wiki-empty pad">
          <p className="muted">{i18n(loc, "wiki.emptyHint")}</p>
        </div>
      ) : (
        <div className={`wiki-layout${pagesOpen ? "" : " is-pages-collapsed"}`}>
          <aside className={`wiki-sidebar${pagesOpen ? "" : " is-collapsed"}`}>
            <button
              type="button"
              className="wiki-pages-toggle"
              title={
                pagesOpen
                  ? i18n(loc, "wiki.pagesCollapse")
                  : i18n(loc, "wiki.pagesExpand")
              }
              aria-expanded={pagesOpen}
              onClick={() => setPagesOpenPersist(!pagesOpen)}
            >
              <span aria-hidden>{pagesOpen ? "‹" : "›"}</span>
              {pagesOpen ? (
                <em>{i18n(loc, "wiki.pagesTitle")}</em>
              ) : (
                <em className="wiki-pages-toggle-vert">
                  {i18n(loc, "wiki.pagesTitle")}
                </em>
              )}
            </button>
            {pagesOpen ? (
              <>
                <ul className="wiki-page-list">
                  {normalPages.map((p) => (
                    <li key={p.slug}>
                      <button
                        type="button"
                        className={
                          p.slug === slug
                            ? "wiki-page-item is-active"
                            : "wiki-page-item"
                        }
                        disabled={props.busy || loading}
                        onClick={() => void selectPage(p.slug)}
                      >
                        {p.slug}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="wiki-new-row">
                  <input
                    value={newPageName}
                    placeholder={i18n(loc, "wiki.newPagePh")}
                    disabled={props.busy}
                    onChange={(e) => setNewPageName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pane-btn pane-btn--sm"
                    disabled={props.busy || !newPageName.trim()}
                    onClick={() => {
                      const name = newPageName.trim();
                      if (!name) return;
                      void runBusy(i18n(loc, "wiki.creating"), async () => {
                        const body = `# ${name}\n\n`;
                        await api.wikiWritePage(
                          repoPath,
                          props.platform,
                          owner,
                          repo,
                          name,
                          body,
                        );
                        setNewPageName("");
                        setSlug(name.replace(/\s+/g, "-"));
                        setContent(body);
                        setDraftDirty(true);
                        setFocus("body");
                        const list = await api.wikiListPages(
                          repoPath,
                          props.platform,
                          owner,
                          repo,
                        );
                        setPages(list);
                        props.onNotice(i18n(loc, "wiki.createdLocal"));
                      });
                    }}
                  >
                    {i18n(loc, "wiki.newPage")}
                  </button>
                </div>
              </>
            ) : null}
          </aside>

          <div className="wiki-editor">
            <div className="wiki-editor-head">
              <div className="wiki-editor-title">
                <strong>{slug}</strong>
                <span className="muted small">
                  {i18n(loc, "wiki.composedHint")}
                </span>
              </div>
              <div className="wiki-editor-actions">
                <div
                  className="wiki-focus-toggle"
                  role="group"
                  aria-label={i18n(loc, "wiki.focusAria")}
                >
                  {(
                    [
                      ["body", "wiki.focusBody", draftDirty],
                      ["sidebar", "wiki.focusSidebar", sidebarDirty],
                      ["footer", "wiki.focusFooter", footerDirty],
                    ] as const
                  ).map(([id, key, dirty]) => (
                    <button
                      key={id}
                      type="button"
                      className={
                        focus === id
                          ? "pane-btn pane-btn--sm is-on"
                          : "pane-btn pane-btn--ghost pane-btn--sm"
                      }
                      disabled={props.busy || loading}
                      title={
                        id === "sidebar"
                          ? i18n(loc, "wiki.sidebarHint")
                          : id === "footer"
                            ? i18n(loc, "wiki.footerHint")
                            : undefined
                      }
                      onClick={() => void switchFocus(id)}
                    >
                      {i18n(loc, key)}
                      {dirty ? " ●" : ""}
                    </button>
                  ))}
                </div>
                <div
                  className="wiki-view-toggle"
                  role="group"
                  aria-label="Wiki view"
                >
                  {(
                    [
                      ["edit", "wiki.viewEdit"],
                      ["preview", "wiki.viewPreview"],
                      ["split", "wiki.viewSplit"],
                      ["graph", "wiki.viewGraph"],
                    ] as const
                  ).map(([mode, key]) => (
                    <button
                      key={mode}
                      type="button"
                      className={
                        viewMode === mode
                          ? "pane-btn pane-btn--sm is-on"
                          : "pane-btn pane-btn--ghost pane-btn--sm"
                      }
                      disabled={props.busy || graphBusy}
                      onClick={() => {
                        setViewMode(mode);
                        if (mode === "graph") {
                          setFocus("body");
                          void loadWikiGraph();
                        }
                      }}
                    >
                      {i18n(loc, key)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="pane-btn pane-btn--primary pane-btn--sm"
                  disabled={props.busy || (!anyDirty && !status.dirty)}
                  onClick={() => void saveAll()}
                >
                  {i18n(loc, "wiki.savePush")}
                </button>
                {slug.toLowerCase() !== "home" && focus === "body" ? (
                  <button
                    type="button"
                    className="pane-btn pane-btn--ghost pane-btn--sm"
                    disabled={props.busy}
                    onClick={() => {
                      void (async () => {
                        const ok = await confirmAction(
                          `删除 Wiki 页面「${slug}」并推送？`,
                          {
                            title: "删除页面",
                            danger: true,
                            confirmLabel: "删除",
                          },
                        );
                        if (!ok) return;
                        if (!requireFeature()) return;
                        if (!loggedIn) {
                          props.onOpenAuth(isGitee ? "gitee" : "github");
                          return;
                        }
                        void runBusy(i18n(loc, "wiki.deleting"), async () => {
                          await api.wikiDeletePage(
                            repoPath,
                            props.platform,
                            owner,
                            repo,
                            slug,
                          );
                          await api.wikiCommitPush(
                            repoPath,
                            props.platform,
                            owner,
                            repo,
                            `Delete ${slug}`,
                          );
                          props.onNotice(i18n(loc, "wiki.deleted"));
                          setSlug("Home");
                          await refresh();
                        });
                      })();
                    }}
                  >
                    {i18n(loc, "wiki.delete")}
                  </button>
                ) : null}
              </div>
            </div>

            {viewMode === "graph" ? (
              <div className="wiki-editor-body is-graph">
                <div className="wiki-graph-pane">
                  {graphBusy ? (
                    <p className="muted pad">{i18n(loc, "wiki.graphLoading")}</p>
                  ) : wikiGraph.nodes.length === 0 ? (
                    <p className="muted pad">{i18n(loc, "wiki.graphEmpty")}</p>
                  ) : (
                    <>
                      <svg
                        className="wiki-graph-svg"
                        viewBox="0 0 640 360"
                        role="img"
                        aria-label={i18n(loc, "wiki.viewGraph")}
                      >
                        {(() => {
                          const n = wikiGraph.nodes.length;
                          const pos = new Map<string, { x: number; y: number }>();
                          wikiGraph.nodes.forEach((node, i) => {
                            const angle = (i / Math.max(1, n)) * Math.PI * 2;
                            const r = 110 + (node.links % 3) * 18;
                            pos.set(node.id, {
                              x: 320 + Math.cos(angle) * r,
                              y: 180 + Math.sin(angle) * r,
                            });
                          });
                          return (
                            <>
                              {wikiGraph.edges.map((e, i) => {
                                const a = pos.get(e.from);
                                const b = pos.get(e.to);
                                if (!a || !b) return null;
                                return (
                                  <line
                                    key={`${e.from}-${e.to}-${i}`}
                                    x1={a.x}
                                    y1={a.y}
                                    x2={b.x}
                                    y2={b.y}
                                    className="wiki-graph-edge"
                                  />
                                );
                              })}
                              {wikiGraph.nodes.map((node) => {
                                const p = pos.get(node.id)!;
                                const active =
                                  node.id.toLowerCase() === slug.toLowerCase();
                                return (
                                  <g
                                    key={node.id}
                                    className={
                                      active
                                        ? "wiki-graph-node is-active"
                                        : "wiki-graph-node"
                                    }
                                    transform={`translate(${p.x},${p.y})`}
                                    onClick={() => void selectPage(node.id)}
                                    style={{ cursor: "var(--theme-cursor-pointer)" }}
                                  >
                                    <circle r={10 + Math.min(8, node.links)} />
                                    <text y={22} textAnchor="middle">
                                      {node.id.length > 14
                                        ? `${node.id.slice(0, 12)}…`
                                        : node.id}
                                    </text>
                                  </g>
                                );
                              })}
                            </>
                          );
                        })()}
                      </svg>
                      <p className="muted small pad">
                        {i18n(loc, "wiki.graphHint")
                          .replace("{n}", String(wikiGraph.nodes.length))
                          .replace("{e}", String(wikiGraph.edges.length))}
                      </p>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <article className="wiki-blog">
                {renderBlogRegion("sidebar", {
                  className: "is-sidebar",
                  missing: !hasSidebar,
                  value: sidebarContent,
                  html: sidebarPreviewHtml,
                  onChange: (v) => {
                    setSidebarContent(v);
                    setSidebarDirty(true);
                  },
                  onCreate: () => void createSpecial("_Sidebar"),
                })}
                <div className="wiki-blog-main">
                  {renderBlogRegion("body", {
                    className: "is-body",
                    missing: false,
                    value: content,
                    html: previewHtml,
                    onChange: (v) => {
                      setContent(v);
                      setDraftDirty(true);
                    },
                    onCreate: () => undefined,
                  })}
                  {renderBlogRegion("footer", {
                    className: "is-footer",
                    missing: !hasFooter,
                    value: footerContent,
                    html: footerPreviewHtml,
                    onChange: (v) => {
                      setFooterContent(v);
                      setFooterDirty(true);
                    },
                    onCreate: () => void createSpecial("_Footer"),
                  })}
                </div>
              </article>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
