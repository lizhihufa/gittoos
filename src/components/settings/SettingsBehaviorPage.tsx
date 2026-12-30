import { t as i18n } from "../../i18n";
import { formatGithubOwnerRepo } from "../../githubRepo";
import type { MirrorInstallRecord } from "../../mirrorInstallStore";
import type { AppPrefs } from "../../settingsStore";

type ReleaseTarget = {
  owner: string;
  repo: string;
  source: "settings" | "remote" | "none";
};

type MirrorProgress = {
  percent: number;
  label: string;
};

type Props = {
  locale: string;
  prefs: AppPrefs;
  updatePrefs: (patch: Partial<AppPrefs>) => void;
  busy: boolean;
  repoPath: string | null;
  mirrorInstalls: MirrorInstallRecord[];
  mirrorListBusy: boolean;
  mirrorProgress: MirrorProgress | null;
  releaseTarget: ReleaseTarget;
  releaseGiteeTarget: ReleaseTarget;
  updateRepoOwner: string;
  updateRepoName: string;
  onClearCache: () => void;
  onInstallMirror: () => void;
  onVerifyAll: () => void;
  onVerifyItem: (item: MirrorInstallRecord) => void;
  onRemoveItem: (item: MirrorInstallRecord) => void;
};

export function SettingsBehaviorPage({
  locale,
  prefs,
  updatePrefs,
  busy,
  repoPath,
  mirrorInstalls,
  mirrorListBusy,
  mirrorProgress,
  releaseTarget,
  releaseGiteeTarget,
  updateRepoOwner,
  updateRepoName,
  onClearCache,
  onInstallMirror,
  onVerifyAll,
  onVerifyItem,
  onRemoveItem,
}: Props) {
  const loc = locale || "zh-CN";

  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(loc, "behavior.title")}</h4>
        <p className="muted small">{i18n(loc, "behavior.hint")}</p>
      </div>
      <div className="pref-cards" role="group" aria-label="行为选项">
        <label
          className={`pref-card${prefs.rememberRecent ? " is-on" : ""}`}
        >
          <input
            type="checkbox"
            checked={prefs.rememberRecent}
            onChange={(e) =>
              updatePrefs({ rememberRecent: e.target.checked })
            }
          />
          <span className="pref-card-text">
            <strong>{i18n(loc, "behavior.rememberRecent")}</strong>
            <span>{i18n(loc, "behavior.rememberRecent.desc")}</span>
          </span>
          <span className="pref-switch" aria-hidden />
        </label>
        <label
          className={`pref-card${prefs.showCommitGraph ? " is-on" : ""}`}
        >
          <input
            type="checkbox"
            checked={prefs.showCommitGraph}
            onChange={(e) =>
              updatePrefs({ showCommitGraph: e.target.checked })
            }
          />
          <span className="pref-card-text">
            <strong>{i18n(loc, "behavior.showCommitGraph")}</strong>
            <span>{i18n(loc, "behavior.showCommitGraph.desc")}</span>
          </span>
          <span className="pref-switch" aria-hidden />
        </label>
        <label
          className={`pref-card${prefs.useRepoCache ? " is-on" : ""}`}
        >
          <input
            type="checkbox"
            checked={prefs.useRepoCache}
            onChange={(e) =>
              updatePrefs({ useRepoCache: e.target.checked })
            }
          />
          <span className="pref-card-text">
            <strong>{i18n(loc, "behavior.useRepoCache")}</strong>
            <span>{i18n(loc, "behavior.useRepoCache.desc")}</span>
          </span>
          <span className="pref-switch" aria-hidden />
        </label>
        <label className={`pref-card${prefs.allowCopy ? " is-on" : ""}`}>
          <input
            type="checkbox"
            checked={prefs.allowCopy}
            onChange={(e) => updatePrefs({ allowCopy: e.target.checked })}
          />
          <span className="pref-card-text">
            <strong>{i18n(loc, "behavior.allowCopy")}</strong>
            <span>{i18n(loc, "behavior.allowCopy.desc")}</span>
          </span>
          <span className="pref-switch" aria-hidden />
        </label>
        <button
          type="button"
          className="pref-cache-clear"
          disabled={busy}
          onClick={onClearCache}
        >
          {i18n(loc, "behavior.clearCache")}
        </button>
      </div>

      <div className="settings-card mirror-method-card">
        <h4>镜像同步</h4>
        <p className="muted small">
          选择同步方向与方式。推送菜单中的「镜像同步」会按此处设置执行。
        </p>
        <p className="muted small" style={{ marginTop: "0.65rem" }}>
          同步方向
        </p>
        <div
          className="pref-cards"
          role="radiogroup"
          aria-label="镜像同步方向"
        >
          <label
            className={`pref-card${
              prefs.mirrorDirection === "github-to-gitee" ? " is-on" : ""
            }`}
          >
            <input
              type="radio"
              name="mirrorDirection"
              checked={prefs.mirrorDirection === "github-to-gitee"}
              onChange={() =>
                updatePrefs({
                  mirrorDirection: "github-to-gitee",
                })
              }
            />
            <span className="pref-card-text">
              <strong>GitHub → Gitee</strong>
              <span>以 GitHub 为源，同步到 Gitee</span>
            </span>
            <span className="pref-switch" aria-hidden />
          </label>
          <label
            className={`pref-card${
              prefs.mirrorDirection === "gitee-to-github" ? " is-on" : ""
            }`}
          >
            <input
              type="radio"
              name="mirrorDirection"
              checked={prefs.mirrorDirection === "gitee-to-github"}
              onChange={() =>
                updatePrefs({
                  mirrorDirection: "gitee-to-github",
                })
              }
            />
            <span className="pref-card-text">
              <strong>Gitee → GitHub</strong>
              <span>以 Gitee 为源，同步到 GitHub</span>
            </span>
            <span className="pref-switch" aria-hidden />
          </label>
        </div>
        <p className="muted small" style={{ marginTop: "0.75rem" }}>
          同步方式
        </p>
        <div className="pref-cards" role="radiogroup" aria-label="同步推送方式">
          <label
            className={`pref-card${
              prefs.mirrorSyncMethod === "app" ? " is-on" : ""
            }`}
          >
            <input
              type="radio"
              name="mirrorSyncMethod"
              checked={prefs.mirrorSyncMethod === "app"}
              onChange={() => updatePrefs({ mirrorSyncMethod: "app" })}
            />
            <span className="pref-card-text">
              <strong>应用内同步推送</strong>
              <span>本机先推源平台，再推到目标平台</span>
            </span>
            <span className="pref-switch" aria-hidden />
          </label>
          <label
            className={`pref-card${
              prefs.mirrorSyncMethod === "actions" ? " is-on" : ""
            }`}
          >
            <input
              type="radio"
              name="mirrorSyncMethod"
              checked={prefs.mirrorSyncMethod === "actions"}
              onChange={() => updatePrefs({ mirrorSyncMethod: "actions" })}
            />
            <span className="pref-card-text">
              <strong>GitHub Actions 镜像</strong>
              <span>
                按上方方向：正向自动同步，或推 Gitee 后触发反向
                Actions（需先一键安装）
              </span>
            </span>
            <span className="pref-switch" aria-hidden />
          </label>
        </div>
        <div className="row-actions" style={{ marginTop: "0.5rem" }}>
          <button
            type="button"
            className="primary"
            disabled={busy || mirrorListBusy || !repoPath}
            title="写入双向 workflow、自动配置 Secrets，并尽量提交推送到 GitHub"
            onClick={onInstallMirror}
          >
            一键安装双向 Actions 镜像
          </button>
          <button
            type="button"
            disabled={
              busy ||
              mirrorListBusy ||
              !repoPath ||
              mirrorInstalls.length === 0
            }
            onClick={onVerifyAll}
          >
            检查安装状态
          </button>
        </div>

        {mirrorProgress && (
          <div
            className="about-progress release-progress"
            style={{ marginTop: "0.55rem" }}
          >
            <div className="about-progress-head">
              <span>{mirrorProgress.label}</span>
              <span>{mirrorProgress.percent}%</span>
            </div>
            <div className="about-progress-bar">
              <i style={{ width: `${mirrorProgress.percent}%` }} />
            </div>
          </div>
        )}

        <div className="mirror-install-list" style={{ marginTop: "0.65rem" }}>
          <h5 style={{ margin: "0 0 0.35rem" }}>已安装镜像</h5>
          {mirrorInstalls.length === 0 ? (
            <p className="muted small">
              还没有安装记录。点上方「一键安装」后会显示在此列表。
            </p>
          ) : (
            <ul className="record-list mirror-install-ul">
              {mirrorInstalls.map((item) => {
                const badge =
                  item.connection === "ok"
                    ? "正常"
                    : item.connection === "warn"
                      ? "待推送"
                      : item.connection === "error"
                        ? "异常"
                        : "未检";
                const badgeClass =
                  item.connection === "ok"
                    ? "is-ok"
                    : item.connection === "warn"
                      ? "is-warn"
                      : item.connection === "error"
                        ? "is-err"
                        : "is-unknown";
                return (
                  <li key={item.id} className="mirror-install-row">
                    <div className="mirror-install-main">
                      <div className="mirror-install-hosts">
                        <span>
                          <em>GitHub</em>{" "}
                          <strong>
                            {item.githubOwner}/{item.githubRepo}
                          </strong>
                        </span>
                        <span className="mirror-host-arrow" aria-hidden>
                          ↔
                        </span>
                        <span>
                          <em>Gitee</em>{" "}
                          <strong>{item.giteeFullName || "未配置"}</strong>
                        </span>
                        <span className={`mirror-badge ${badgeClass}`}>
                          {badge}
                        </span>
                      </div>
                      {item.connectionDetail ? (
                        <span
                          className="muted small mirror-install-detail"
                          title={item.connectionDetail}
                        >
                          {item.connectionDetail}
                        </span>
                      ) : null}
                    </div>
                    <span className="row-actions">
                      <button
                        type="button"
                        className="pane-btn pane-btn--soft pane-btn--sm"
                        disabled={
                          busy ||
                          mirrorListBusy ||
                          !repoPath ||
                          (item.repoPath !== repoPath && !!item.repoPath)
                        }
                        title={
                          item.repoPath && item.repoPath !== repoPath
                            ? `请先打开仓库：${item.repoPath}`
                            : "检查此安装是否连接正常"
                        }
                        onClick={() => onVerifyItem(item)}
                      >
                        检查
                      </button>
                      <button
                        type="button"
                        className="pane-btn pane-btn--danger pane-btn--sm"
                        disabled={busy || mirrorListBusy}
                        title="删除本地工作流并移出列表（会尽量推送到 GitHub）"
                        onClick={() => onRemoveItem(item)}
                      >
                        删除
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="muted small" style={{ marginTop: "0.4rem" }}>
          一键安装会写入双向 workflow、自动写 GitHub Secrets，并尽量提交推送。
          需已登录 GitHub（含 workflow 权限）与 Gitee。安装后可在列表中检查连接或删除。
        </p>
      </div>

      <div className="settings-card">
        <h5>托管仓库</h5>
        <p className="muted small">
          供 Release、Wiki、协作与 GitHub Pages 共用。留空则从远程自动识别；Pages
          仅使用下方 GitHub 目标。青枝「检查更新」仍固定为{" "}
          {updateRepoOwner}/{updateRepoName}。
        </p>
        <label className="settings-field">
          <span>GitHub（owner/repo）</span>
          <input
            value={prefs.releaseRepoOverride}
            onChange={(e) =>
              updatePrefs({ releaseRepoOverride: e.target.value })
            }
            placeholder="例如 lizhihufa/huaweiyunapp，留空=自动"
            spellCheck={false}
          />
        </label>
        <p className="muted small">
          GitHub 当前：
          {releaseTarget.owner
            ? `${formatGithubOwnerRepo(
                releaseTarget.owner,
                releaseTarget.repo,
              )}（${
                releaseTarget.source === "settings" ? "设置指定" : "远程"
              }）`
            : "未识别"}
        </p>
        <label className="settings-field" style={{ marginTop: "0.55rem" }}>
          <span>Gitee（owner/repo）</span>
          <input
            value={prefs.releaseGiteeRepoOverride}
            onChange={(e) =>
              updatePrefs({
                releaseGiteeRepoOverride: e.target.value,
              })
            }
            placeholder="例如 lizhihufa/huaweiyunapp，留空=自动"
            spellCheck={false}
          />
        </label>
        <p className="muted small">
          Gitee 当前：
          {releaseGiteeTarget.owner
            ? `${formatGithubOwnerRepo(
                releaseGiteeTarget.owner,
                releaseGiteeTarget.repo,
              )}（${
                releaseGiteeTarget.source === "settings" ? "设置指定" : "远程"
              }）`
            : "未识别"}
        </p>
      </div>
    </section>
  );
}
