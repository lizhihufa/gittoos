import { useCallback, useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { confirmAction } from "../confirm";
import { t as i18n } from "../i18n";
import { failureLine } from "../statusMessage";
import type { GithubPagesStatus } from "../types";

type Props = {
  owner: string;
  repo: string;
  currentBranch?: string;
  localBranches?: string[];
  githubLoggedIn: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
  onOpenAuth: (provider: "github") => void;
  featureAllowed?: boolean;
  onFeatureDenied?: () => void;
  onConfigureRepo?: () => void;
  locale?: string;
};

export function PagesManager(props: Props) {
  const loc = props.locale || "zh-CN";
  const owner = props.owner.trim();
  const repo = props.repo.trim();
  const hasTarget = Boolean(owner && repo);
  const featureAllowed = props.featureAllowed !== false;
  const branches = props.localBranches?.length
    ? props.localBranches
    : props.currentBranch
      ? [props.currentBranch]
      : ["main", "gh-pages", "master"];

  const [status, setStatus] = useState<GithubPagesStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [branch, setBranch] = useState(props.currentBranch || "main");
  const [path, setPath] = useState("/docs");
  const [cname, setCname] = useState("");

  function requireFeature(): boolean {
    if (featureAllowed) return true;
    props.onFeatureDenied?.();
    return false;
  }

  const onError = props.onError;
  const githubLoggedIn = props.githubLoggedIn;

  const refresh = useCallback(async () => {
    if (!hasTarget) {
      setStatus(null);
      return;
    }
    if (!githubLoggedIn) {
      setStatus(null);
      return;
    }
    setLoading(true);
    try {
      const st = await api.githubPagesStatus(owner, repo);
      setStatus(st);
      if (st.enabled) {
        if (st.sourceBranch) setBranch(st.sourceBranch);
        if (st.sourcePath) setPath(st.sourcePath === "/docs" ? "/docs" : "/");
        setCname(st.cname || "");
      }
    } catch (e) {
      onError(failureLine(e));
    } finally {
      setLoading(false);
    }
  }, [githubLoggedIn, hasTarget, onError, owner, repo]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!status?.enabled && props.currentBranch) {
      setBranch(props.currentBranch);
    }
  }, [props.currentBranch, status?.enabled]);

  async function runBusy(label: string, action: () => Promise<void>) {
    if (props.busy) return;
    if (!requireFeature()) return;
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

  async function enableOrUpdate() {
    if (!hasTarget) return;
    if (!props.githubLoggedIn) {
      props.onOpenAuth("github");
      return;
    }
    void runBusy(i18n(loc, "pages.saving"), async () => {
      const st = await api.githubPagesEnable(owner, repo, branch.trim(), path);
      setStatus(st);
      setCname(st.cname || "");
      props.onNotice(
        st.enabled ? i18n(loc, "pages.enabled") : i18n(loc, "pages.saved"),
      );
    });
  }

  async function disablePages() {
    if (!hasTarget || !status?.enabled) return;
    if (!props.githubLoggedIn) {
      props.onOpenAuth("github");
      return;
    }
    const ok = await confirmAction(i18n(loc, "pages.disableConfirm"), {
      title: i18n(loc, "pages.disableTitle"),
      danger: true,
      confirmLabel: i18n(loc, "pages.disable"),
    });
    if (!ok) return;
    void runBusy(i18n(loc, "pages.disabling"), async () => {
      const st = await api.githubPagesDisable(owner, repo);
      setStatus(st);
      props.onNotice(i18n(loc, "pages.disabled"));
    });
  }

  async function saveCname() {
    if (!hasTarget || !status?.enabled) return;
    if (!props.githubLoggedIn) {
      props.onOpenAuth("github");
      return;
    }
    void runBusy(i18n(loc, "pages.savingCname"), async () => {
      const st = await api.githubPagesSetCname(owner, repo, cname.trim());
      setStatus(st);
      setCname(st.cname || "");
      props.onNotice(i18n(loc, "pages.cnameSaved"));
    });
  }

  async function rebuild() {
    if (!hasTarget || !status?.enabled) return;
    if (!props.githubLoggedIn) {
      props.onOpenAuth("github");
      return;
    }
    void runBusy(i18n(loc, "pages.rebuilding"), async () => {
      const st = await api.githubPagesRequestBuild(owner, repo);
      setStatus(st);
      props.onNotice(i18n(loc, "pages.rebuildRequested"));
    });
  }

  async function openSite() {
    const url = status?.htmlUrl || status?.url;
    if (url) {
      await openUrl(url);
      return;
    }
  }

  async function openSettings() {
    if (!hasTarget) return;
    try {
      const url = await api.githubPagesWebUrl(owner, repo);
      await openUrl(url);
    } catch (e) {
      props.onError(failureLine(e));
    }
  }

  const siteUrl = status?.htmlUrl || status?.url || "";
  const buildLabel = status?.latestBuildStatus || status?.status || "";

  return (
    <div className="panel pages-manager">
      <div className="pages-head">
        <div>
          <h3>{i18n(loc, "pages.title")}</h3>
          <p className="muted small">{i18n(loc, "pages.intro")}</p>
        </div>
        <div className="pages-head-actions">
          <button
            type="button"
            className="pane-btn pane-btn--soft pane-btn--sm"
            disabled={props.busy || loading || !hasTarget || !props.githubLoggedIn}
            onClick={() => void refresh()}
          >
            {loading ? i18n(loc, "pages.refreshing") : i18n(loc, "pages.refresh")}
          </button>
          <button
            type="button"
            className="pane-btn pane-btn--soft pane-btn--sm"
            disabled={!hasTarget}
            onClick={() => void openSettings()}
          >
            {i18n(loc, "pages.openSettings")}
          </button>
        </div>
      </div>

      {!hasTarget && (
        <div className="pages-empty">
          <p>{i18n(loc, "pages.needRepo")}</p>
          <p className="muted small">{i18n(loc, "pages.githubOnly")}</p>
          {props.onConfigureRepo && (
            <button
              type="button"
              className="pane-btn pane-btn--primary pane-btn--sm"
              onClick={() => props.onConfigureRepo?.()}
            >
              {i18n(loc, "pages.goSettings")}
            </button>
          )}
        </div>
      )}

      {hasTarget && !props.githubLoggedIn && (
        <div className="pages-empty">
          <p>{i18n(loc, "pages.needLogin")}</p>
          <button
            type="button"
            className="pane-btn pane-btn--primary pane-btn--sm"
            onClick={() => props.onOpenAuth("github")}
          >
            {i18n(loc, "pages.loginGithub")}
          </button>
        </div>
      )}

      {hasTarget && props.githubLoggedIn && (
        <>
          <div className="pages-status-card">
            <div className="pages-status-row">
              <span className="muted small">{i18n(loc, "pages.repo")}</span>
              <strong>
                {owner}/{repo}
              </strong>
            </div>
            <div className="pages-status-row">
              <span className="muted small">{i18n(loc, "pages.state")}</span>
              <strong
                className={
                  status?.enabled ? "pages-state is-on" : "pages-state is-off"
                }
              >
                {loading
                  ? i18n(loc, "pages.loading")
                  : status?.enabled
                    ? i18n(loc, "pages.on")
                    : i18n(loc, "pages.off")}
              </strong>
            </div>
            {status?.enabled && (
              <>
                <div className="pages-status-row">
                  <span className="muted small">{i18n(loc, "pages.siteUrl")}</span>
                  {siteUrl ? (
                    <button
                      type="button"
                      className="linkish pages-url"
                      onClick={() => void openSite()}
                    >
                      {siteUrl}
                    </button>
                  ) : (
                    <span className="muted">{i18n(loc, "pages.urlPending")}</span>
                  )}
                </div>
                {buildLabel ? (
                  <div className="pages-status-row">
                    <span className="muted small">{i18n(loc, "pages.build")}</span>
                    <span>{buildLabel}</span>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className="pages-form">
            <label className="pages-field">
              <span>{i18n(loc, "pages.branch")}</span>
              <input
                list="qingzhi-pages-branches"
                value={branch}
                disabled={props.busy || loading}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main / gh-pages"
              />
              <datalist id="qingzhi-pages-branches">
                {branches.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </label>
            <label className="pages-field">
              <span>{i18n(loc, "pages.path")}</span>
              <select
                value={path === "/docs" ? "/docs" : "/"}
                disabled={props.busy || loading}
                onChange={(e) => setPath(e.target.value)}
              >
                <option value="/">{i18n(loc, "pages.pathRoot")}</option>
                <option value="/docs">{i18n(loc, "pages.pathDocs")}</option>
              </select>
            </label>
            <div className="pages-actions">
              <button
                type="button"
                className="pane-btn pane-btn--primary"
                disabled={props.busy || loading || !branch.trim()}
                onClick={() => void enableOrUpdate()}
              >
                {status?.enabled
                  ? i18n(loc, "pages.update")
                  : i18n(loc, "pages.enable")}
              </button>
              {status?.enabled && (
                <>
                  <button
                    type="button"
                    className="pane-btn pane-btn--soft"
                    disabled={props.busy || loading}
                    onClick={() => void rebuild()}
                  >
                    {i18n(loc, "pages.rebuild")}
                  </button>
                  <button
                    type="button"
                    className="pane-btn pane-btn--danger"
                    disabled={props.busy || loading}
                    onClick={() => void disablePages()}
                  >
                    {i18n(loc, "pages.disable")}
                  </button>
                </>
              )}
            </div>
          </div>

          {status?.enabled && (
            <div className="pages-cname">
              <label className="pages-field">
                <span>{i18n(loc, "pages.cname")}</span>
                <input
                  value={cname}
                  disabled={props.busy || loading}
                  onChange={(e) => setCname(e.target.value)}
                  placeholder="docs.example.com"
                />
              </label>
              <button
                type="button"
                className="pane-btn pane-btn--soft pane-btn--sm"
                disabled={props.busy || loading}
                onClick={() => void saveCname()}
              >
                {i18n(loc, "pages.saveCname")}
              </button>
              <p className="muted small">{i18n(loc, "pages.cnameHint")}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
