import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { confirmAction } from "../confirm";
import {
  DEFAULT_GITHUB_HOSTS,
  GITHUB_MIRROR_PRESETS,
} from "../githubNetwork";
import { LOCALE_CATALOG, t as i18n } from "../i18n";
import {
  DEFAULT_PREFS,
  type AppPrefs,
} from "../settingsStore";
import type { HotwebStatus, UpdateInfo } from "../types";

type Props = {
  prefs: AppPrefs;
  locale: string;
  updatePrefs: (patch: Partial<AppPrefs>) => void;
  setNotice: (text: string | null, sticky?: boolean) => void;
  setError: (text: string | null) => void;
  busy: boolean;
  appVersion: string;
  updateRepoOwner: string;
  updateRepoName: string;
  updateInfo: UpdateInfo | null;
  updateBusy: boolean;
  updateProgress: { percent: number; label: string } | null;
  checkForUpdate: (quiet?: boolean) => unknown;
  downloadAndInstallUpdate: () => void | Promise<void>;
  onViewChangelog?: () => void;
  onDeleteData?: () => void | Promise<void>;
};

export function SettingsLanguagePage({
  prefs,
  locale,
  updatePrefs,
}: Pick<Props, "prefs" | "locale" | "updatePrefs" | "setNotice">) {
  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(locale, "lang.title")}</h4>
        <p className="muted small">{i18n(locale, "lang.hint")}</p>
      </div>

      <div className="settings-card">
        <h5>{i18n(locale, "lang.current")}</h5>
        <div
          className="pref-cards"
          role="radiogroup"
          aria-label={i18n(locale, "lang.current")}
        >
          {LOCALE_CATALOG.map((opt) => (
            <label
              key={opt.code}
              className={`pref-card${prefs.locale === opt.code ? " is-on" : ""}`}
            >
              <input
                type="radio"
                name="uiLocale"
                checked={prefs.locale === opt.code}
                onChange={() =>
                  updatePrefs({
                    locale: opt.code,
                    enabledLocales: ["zh-CN", "en"],
                  })
                }
              />
              <span className="pref-card-text">
                <strong>{opt.label}</strong>
                <span>{opt.code}</span>
              </span>
              <span className="pref-switch" aria-hidden />
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

export function SettingsNetworkPage({
  prefs,
  locale,
  updatePrefs,
  setNotice,
  setError,
  busy,
}: Pick<
  Props,
  "prefs" | "locale" | "updatePrefs" | "setNotice" | "setError" | "busy"
>) {
  const hostsValue = prefs.hostsText.trim()
    ? prefs.hostsText
    : DEFAULT_GITHUB_HOSTS;
  const [hostsBusy, setHostsBusy] = useState(false);
  const [hostsManaged, setHostsManaged] = useState<boolean | null>(null);
  const [showHostsAdvanced, setShowHostsAdvanced] = useState(false);

  const refreshHostsStatus = async () => {
    try {
      const st = await api.getHostsStatus();
      setHostsManaged(st.managed);
    } catch {
      setHostsManaged(null);
    }
  };

  useEffect(() => {
    void refreshHostsStatus();
  }, []);

  const resolveAndApply = async (): Promise<string> => {
    let block = "";
    try {
      block = await api.resolveGithubHosts();
    } catch {
      block = hostsValue.trim() || DEFAULT_GITHUB_HOSTS;
      setNotice("在线解析失败，已改用本地片段写入");
    }
    updatePrefs({ hostsText: block, hostsAuto: true });
    const path = await api.applySystemHosts(block);
    await refreshHostsStatus();
    return path;
  };

  // While auto mode is on, periodically re-resolve IPs (GitHub addresses drift).
  useEffect(() => {
    if (!prefs.hostsAuto) return;
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      try {
        let block = "";
        try {
          block = await api.resolveGithubHosts();
        } catch {
          block = (prefs.hostsText || DEFAULT_GITHUB_HOSTS).trim();
        }
        if (!block || cancelled) return;
        await api.applySystemHosts(block);
        updatePrefs({ hostsText: block, hostsAuto: true });
        await refreshHostsStatus();
      } catch {
        /* keep last known hosts */
      }
    };
    // Refresh once shortly after enabling / opening this page
    const soon = window.setTimeout(() => {
      void tick();
    }, 2500);
    const timer = window.setInterval(() => {
      void tick();
    }, 6 * 60 * 60 * 1000); // 6h
    return () => {
      cancelled = true;
      window.clearTimeout(soon);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when auto toggles
  }, [prefs.hostsAuto]);

  const clearHosts = async (): Promise<string> => {
    const path = await api.applySystemHosts("");
    updatePrefs({ hostsAuto: false });
    await refreshHostsStatus();
    return path;
  };

  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(locale, "net.title")}</h4>
      </div>

      <div className="settings-card">
        <h5>{i18n(locale, "net.mirror.title")}</h5>
        <p className="muted small">{i18n(locale, "net.mirror.hint")}</p>
        <div className="pref-cards" role="radiogroup">
          {GITHUB_MIRROR_PRESETS.map((m) => (
            <label
              key={m.id}
              className={`pref-card${
                prefs.githubMirrorId === m.id ? " is-on" : ""
              }`}
            >
              <input
                type="radio"
                name="githubMirror"
                checked={prefs.githubMirrorId === m.id}
                onChange={() => updatePrefs({ githubMirrorId: m.id })}
              />
              <span className="pref-card-text">
                <strong>
                  {m.id === "off" ? i18n(locale, "net.mirror.off") : m.label}
                </strong>
                {m.prefix ? <span>{m.prefix}</span> : null}
              </span>
              <span className="pref-switch" aria-hidden />
            </label>
          ))}
          <label
            className={`pref-card${
              prefs.githubMirrorId === "custom" ? " is-on" : ""
            }`}
          >
            <input
              type="radio"
              name="githubMirror"
              checked={prefs.githubMirrorId === "custom"}
              onChange={() => updatePrefs({ githubMirrorId: "custom" })}
            />
            <span className="pref-card-text">
              <strong>{i18n(locale, "net.mirror.custom")}</strong>
              <span>例如 https://ghproxy.net/</span>
            </span>
            <span className="pref-switch" aria-hidden />
          </label>
        </div>
        {prefs.githubMirrorId === "custom" && (
          <label className="settings-field" style={{ marginTop: "0.5rem" }}>
            <span>{i18n(locale, "net.mirror.custom")}</span>
            <input
              value={prefs.githubMirrorCustom}
              onChange={(e) =>
                updatePrefs({ githubMirrorCustom: e.target.value })
              }
              placeholder="https://ghproxy.net/"
              spellCheck={false}
            />
          </label>
        )}
      </div>

      <div className="settings-card" style={{ marginTop: "0.75rem" }}>
        <h5>{i18n(locale, "net.hosts.title")}</h5>
        <p className="muted small">{i18n(locale, "net.hosts.hint")}</p>
        <p className="muted small">
          {hostsManaged === true
            ? i18n(locale, "net.hosts.status.on")
            : hostsManaged === false
              ? i18n(locale, "net.hosts.status.off")
              : null}
        </p>

        <div className="pref-cards" role="group">
          <label
            className={`pref-card${prefs.hostsAuto ? " is-on" : ""}`}
          >
            <input
              type="checkbox"
              checked={prefs.hostsAuto}
              disabled={busy || hostsBusy}
              onChange={(e) => {
                const on = e.target.checked;
                void (async () => {
                  setHostsBusy(true);
                  setError(null);
                  try {
                    if (on) {
                      const path = await resolveAndApply();
                      setNotice(`已自动写入 Hosts：${path}`);
                    } else {
                      const path = await clearHosts();
                      setNotice(`已清除青枝 Hosts 片段：${path}`);
                    }
                  } catch (err) {
                    setError(String(err));
                    // Revert toggle on failure
                    updatePrefs({ hostsAuto: !on ? true : false });
                  } finally {
                    setHostsBusy(false);
                  }
                })();
              }}
            />
            <span className="pref-card-text">
              <strong>{i18n(locale, "net.hosts.auto")}</strong>
              <span>{i18n(locale, "net.hosts.auto.desc")}</span>
            </span>
            <span className="pref-switch" aria-hidden />
          </label>
        </div>

        <div className="row-actions" style={{ marginTop: "0.55rem" }}>
          <button
            type="button"
            className="primary"
            disabled={busy || hostsBusy}
            onClick={() => {
              void (async () => {
                setHostsBusy(true);
                setError(null);
                try {
                  const path = await resolveAndApply();
                  setNotice(`已刷新并写入 Hosts：${path}`);
                } catch (err) {
                  setError(String(err));
                } finally {
                  setHostsBusy(false);
                }
              })();
            }}
          >
            {hostsBusy
              ? "处理中…"
              : i18n(locale, "net.hosts.refresh")}
          </button>
          <button
            type="button"
            disabled={busy || hostsBusy || hostsManaged === false}
            onClick={() => {
              void (async () => {
                setHostsBusy(true);
                setError(null);
                try {
                  const path = await clearHosts();
                  setNotice(`已清除：${path}`);
                } catch (err) {
                  setError(String(err));
                } finally {
                  setHostsBusy(false);
                }
              })();
            }}
          >
            {i18n(locale, "net.hosts.remove")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void (async () => {
                try {
                  await api.revealSystemHosts();
                  setNotice("已打开 Hosts 所在目录");
                } catch (e) {
                  setError(String(e));
                }
              })();
            }}
          >
            {i18n(locale, "net.hosts.open")}
          </button>
        </div>

        <button
          type="button"
          className="linkish"
          style={{ marginTop: "0.65rem", justifySelf: "start" }}
          onClick={() => setShowHostsAdvanced((v) => !v)}
        >
          {i18n(locale, "net.hosts.advanced")}
          {showHostsAdvanced ? " ▲" : " ▼"}
        </button>

        {showHostsAdvanced && (
          <>
            <textarea
              className="settings-hosts-editor"
              rows={8}
              value={hostsValue}
              onChange={(e) => updatePrefs({ hostsText: e.target.value })}
              spellCheck={false}
            />
            <div className="row-actions" style={{ marginTop: "0.5rem" }}>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(hostsValue);
                  setNotice("已复制 Hosts 片段");
                }}
              >
                {i18n(locale, "net.hosts.copy")}
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy || hostsBusy}
                onClick={() => {
                  void (async () => {
                    setHostsBusy(true);
                    setError(null);
                    try {
                      const path = await api.applySystemHosts(hostsValue);
                      updatePrefs({ hostsAuto: true, hostsText: hostsValue });
                      await refreshHostsStatus();
                      setNotice(`已写入 Hosts：${path}`);
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setHostsBusy(false);
                    }
                  })();
                }}
              >
                {i18n(locale, "net.hosts.apply")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  updatePrefs({ hostsText: DEFAULT_GITHUB_HOSTS });
                  setNotice("已恢复默认 Hosts 片段");
                }}
              >
                恢复默认片段
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export function SettingsResetPage({
  locale,
  updatePrefs,
  setNotice,
  onDeleteData,
}: Pick<Props, "locale" | "updatePrefs" | "setNotice" | "onDeleteData">) {
  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(locale, "reset.title")}</h4>
        <p className="muted small">{i18n(locale, "reset.hint")}</p>
      </div>

      <div className="settings-card">
        <h5>{i18n(locale, "reset.settings")}</h5>
        <p className="muted small">{i18n(locale, "reset.settings.desc")}</p>
        <button
          type="button"
          className="primary btn-wide"
          onClick={() => {
            void (async () => {
              const phrase = i18n(locale, "reset.settings");
              const ok = await confirmAction(
                `将恢复主题、语言、网络、壁纸等偏好为默认值。\n请输入「${phrase}」后确认。`,
                {
                  title: phrase,
                  danger: true,
                  confirmLabel: phrase,
                  requirePhrase: phrase,
                  phraseHint: `请输入「${phrase}」`,
                },
              );
              if (!ok) return;
              updatePrefs({
                ...DEFAULT_PREFS,
                enabledLocales: [...DEFAULT_PREFS.enabledLocales],
                permissions: { ...DEFAULT_PREFS.permissions },
                extraPaneOrder: [...DEFAULT_PREFS.extraPaneOrder],
                extraPaneEnabled: { ...DEFAULT_PREFS.extraPaneEnabled },
                defaultExtraPane: DEFAULT_PREFS.defaultExtraPane,
              });
              setNotice("已重置设置");
            })();
          }}
        >
          {i18n(locale, "reset.settings")}
        </button>
      </div>

      <div className="settings-card" style={{ marginTop: "0.75rem" }}>
        <h5>{i18n(locale, "reset.data")}</h5>
        <p className="muted small">{i18n(locale, "reset.data.desc")}</p>
        <button
          type="button"
          className="danger btn-wide"
          onClick={() => {
            void (async () => {
              const phrase = i18n(locale, "reset.data");
              const ok = await confirmAction(
                `将清空最近打开、仓库缓存、壁纸副本与本地偏好等数据。\n请输入「${phrase}」后确认。`,
                {
                  title: phrase,
                  danger: true,
                  confirmLabel: phrase,
                  requirePhrase: phrase,
                  phraseHint: `请输入「${phrase}」`,
                },
              );
              if (!ok) return;
              await onDeleteData?.();
              setNotice("已删除本地数据");
            })();
          }}
        >
          {i18n(locale, "reset.data")}
        </button>
      </div>
    </section>
  );
}

export function SettingsAboutPage({
  locale,
  appVersion,
  updateRepoOwner,
  updateRepoName,
  updateInfo,
  updateBusy,
  updateProgress,
  busy,
  checkForUpdate,
  downloadAndInstallUpdate,
  onViewChangelog,
  setNotice,
}: Pick<
  Props,
  | "locale"
  | "appVersion"
  | "updateRepoOwner"
  | "updateRepoName"
  | "updateInfo"
  | "updateBusy"
  | "updateProgress"
  | "busy"
  | "checkForUpdate"
  | "downloadAndInstallUpdate"
  | "onViewChangelog"
  | "setNotice"
>) {
  const hasUpdate = Boolean(updateInfo?.updateAvailable);
  const isWebUpdate = false;
  const isDeltaUpdate = false;
  const [hotweb, setHotweb] = useState<HotwebStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .getHotwebStatus(appVersion === "…" ? "0.0.0" : appVersion)
      .then((s) => {
        if (!cancelled) setHotweb(s);
      })
      .catch(() => {
        if (!cancelled) setHotweb(null);
      });
    return () => {
      cancelled = true;
    };
  }, [appVersion, updateInfo?.frontendVersion, updateBusy]);

  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(locale, "about.title")}</h4>
        <p className="muted small">{i18n(locale, "about.tagline")}</p>
      </div>
      <div className="settings-card about-card">
        <div className="about-brand">{i18n(locale, "brand.name")}</div>
        <p className="about-line">
          <span>{i18n(locale, "about.version")}</span>
          <strong>v{appVersion}</strong>
        </p>
        {hotweb?.active && hotweb.version ? (
          <p className="about-line">
            <span>{i18n(locale, "about.hotwebActive")}</span>
            <strong>v{hotweb.version}</strong>
          </p>
        ) : null}
        <p className="about-line">
          <span>{i18n(locale, "about.author")}</span>
          <strong>{i18n(locale, "about.authorName")}</strong>
        </p>
        <p className="about-line">
          <span>{i18n(locale, "about.email")}</span>
          <button
            type="button"
            className="linkish about-mail"
            onClick={() => void openUrl("mailto:lizhihufa@163.com")}
          >
            lizhihufa@163.com
          </button>
        </p>
      </div>

      <div className="settings-card about-feedback" style={{ marginTop: "0.75rem" }}>
        <h5>{i18n(locale, "about.update")}</h5>
        <p className="muted small">
          {i18n(locale, "about.updateHint")
            .replace("{owner}", updateRepoOwner)
            .replace("{repo}", updateRepoName)}
        </p>
        {hasUpdate ? (
          <p className="about-update-tip">
            {i18n(locale, "about.newVersion")}{" "}
            <strong>v{updateInfo!.latestVersion}</strong>
            {updateInfo!.name ? ` · ${updateInfo!.name}` : ""}
            <span className="muted small">
              {" "}
              ·{" "}
              {isWebUpdate
                ? i18n(locale, "about.webChannel")
                : isDeltaUpdate
                  ? i18n(locale, "about.deltaChannel")
                  : i18n(locale, "about.installerChannel")}
            </span>
          </p>
        ) : updateInfo ? (
          <p className="muted small">{i18n(locale, "about.upToDate")}</p>
        ) : null}
        {updateInfo?.body ? (
          <pre className="about-release-notes">{updateInfo.body}</pre>
        ) : null}
        {updateProgress && (
          <div className="about-progress">
            <div className="about-progress-head">
              <span>{updateProgress.label}</span>
              <span>{updateProgress.percent}%</span>
            </div>
            <div className="about-progress-bar">
              <i style={{ width: `${updateProgress.percent}%` }} />
            </div>
          </div>
        )}
        <div className="about-actions">
          <button
            type="button"
            disabled={updateBusy || busy}
            onClick={() => void checkForUpdate(false)}
          >
            {i18n(locale, "about.checkUpdate")}
          </button>
          {!hasUpdate && onViewChangelog && (
            <button
              type="button"
              disabled={updateBusy || busy}
              onClick={() => onViewChangelog()}
            >
              {i18n(locale, "about.viewChangelog")}
            </button>
          )}
          {hasUpdate && (
            <button
              type="button"
              className="primary"
              disabled={updateBusy || busy}
              onClick={() => void downloadAndInstallUpdate()}
            >
              {i18n(
                locale,
                isWebUpdate
                  ? "about.applyWebUpdate"
                  : isDeltaUpdate
                    ? "about.applyDeltaUpdate"
                    : "about.downloadInstall",
              )}
            </button>
          )}
          {hotweb?.active && (
            <button
              type="button"
              disabled={updateBusy || busy}
              onClick={() => {
                void (async () => {
                  const ok = await confirmAction(
                    locale.startsWith("zh")
                      ? "将清除前端热更新覆盖，恢复安装包内置界面，并刷新窗口。"
                      : "Clear the frontend overlay and restore the bundled UI, then reload.",
                    {
                      title: i18n(locale, "about.clearHotweb"),
                      confirmLabel: i18n(locale, "about.clearHotweb"),
                    },
                  );
                  if (!ok) return;
                  try {
                    await api.clearHotwebUpdate();
                    setNotice(
                      locale.startsWith("zh")
                        ? "已恢复内置前端，正在刷新…"
                        : "Bundled frontend restored, reloading…",
                    );
                    window.setTimeout(() => window.location.reload(), 400);
                  } catch (e) {
                    setNotice(String(e));
                  }
                })();
              }}
            >
              {i18n(locale, "about.clearHotweb")}
            </button>
          )}
          {updateInfo?.htmlUrl && (
            <button
              type="button"
              className="linkish"
              disabled={updateBusy}
              onClick={() => void openUrl(updateInfo.htmlUrl)}
            >
              {i18n(locale, "about.openRelease")}
            </button>
          )}
        </div>
      </div>

      <div className="settings-card about-feedback" style={{ marginTop: "0.75rem" }}>
        <h5>{i18n(locale, "about.trouble")}</h5>
        <p className="muted small">{i18n(locale, "about.troubleHint")}</p>
        <button
          type="button"
          className="primary about-feedback-btn"
          onClick={() =>
            void openUrl(
              "mailto:lizhihufa@163.com?subject=%E9%9D%92%E6%9E%9D%E9%97%AE%E9%A2%98%E5%8F%8D%E9%A6%88&body=%E8%AF%B7%E9%99%84%E4%B8%8A%E6%88%AA%E5%9B%BE%EF%BC%8C%E5%B9%B6%E8%AF%B4%E6%98%8E%EF%BC%9A%0A1.%20%E5%81%9A%E4%BA%86%E4%BB%80%E4%B9%88%0A2.%20%E5%87%BA%E7%8E%B0%E4%BA%86%E4%BB%80%E4%B9%88%0A3.%20%E6%9C%9F%E6%9C%9B%E7%BB%93%E6%9E%9C%0A",
            )
          }
        >
          {i18n(locale, "about.emailFeedback")}
        </button>
        <button
          type="button"
          className="about-copy-mail"
          onClick={() => {
            void navigator.clipboard.writeText("lizhihufa@163.com");
            setNotice(i18n(locale, "about.copiedEmail"));
          }}
        >
          {i18n(locale, "about.copyEmail")}
        </button>
      </div>
    </section>
  );
}
