import { useEffect, useState, type RefObject } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../../api";
import { failureLine } from "../../statusMessage";
import type {
  AuthProvider,
  GithubDeviceStart,
  ProviderStatus,
  SshStatus,
  SystemCredentials,
} from "../../types";
import { t as i18n } from "../../i18n";

export type ProviderDraft = {
  token: string;
  clientId: string;
  clientSecret: string;
  showToken: boolean;
  showOauth: boolean;
};

type AccountsBundle = {
  github: ProviderStatus;
  gitee: ProviderStatus;
};

type Props = {
  locale?: string;
  accounts: AccountsBundle | null;
  authTab: AuthProvider;
  setAuthTab: (p: AuthProvider) => void;
  drafts: Record<AuthProvider, ProviderDraft>;
  updateDraft: (provider: AuthProvider, patch: Partial<ProviderDraft>) => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
  addingAccount: boolean;
  setAddingAccount: (v: boolean) => void;
  deviceFlow: GithubDeviceStart | null;
  setDeviceFlow: (v: GithubDeviceStart | null) => void;
  deviceStatus: string;
  setDeviceStatus: (v: string) => void;
  sshStatus: SshStatus | null;
  setSshStatus: (v: SshStatus | null) => void;
  sshFeedback: { ok: boolean | null; text: string } | null;
  setSshFeedback: (v: { ok: boolean | null; text: string } | null) => void;
  sessionWarnings: string[];
  authSectionRef: RefObject<HTMLElement | null>;
  applyAccount: (status: ProviderStatus) => void;
  stopDevicePoll: () => void;
  refreshSsh: () => void | Promise<void>;
  loginWithGitManager: (provider: AuthProvider) => void | Promise<void>;
  loginWithBrowser: (provider: AuthProvider) => void | Promise<void>;
  loginWithDevice: () => void | Promise<void>;
  loginWithToken: (provider: AuthProvider, token?: string) => void | Promise<void>;
  logoutProvider: (provider: AuthProvider) => void | Promise<void>;
  switchAccount: (provider: AuthProvider, id: string) => void | Promise<void>;
  setNotice: (text: string | null, sticky?: boolean) => void;
  setError: (text: string | null) => void;
};

function SshPanel({
  provider,
  locale,
  busy,
  setBusy,
  sshStatus,
  setSshStatus,
  sshFeedback,
  setSshFeedback,
  refreshSsh,
  setNotice,
  setError,
}: {
  provider: AuthProvider;
  locale: string;
  busy: boolean;
  setBusy: (v: boolean) => void;
  sshStatus: SshStatus | null;
  setSshStatus: (v: SshStatus | null) => void;
  sshFeedback: { ok: boolean | null; text: string } | null;
  setSshFeedback: (v: { ok: boolean | null; text: string } | null) => void;
  refreshSsh: () => void | Promise<void>;
  setNotice: (text: string | null, sticky?: boolean) => void;
  setError: (text: string | null) => void;
}) {
  if (provider !== "github" && provider !== "gitee") return null;
  const label = provider === "github" ? "GitHub" : "Gitee";
  const keysUrl =
    provider === "github"
      ? "https://github.com/settings/keys"
      : "https://gitee.com/profile/sshkeys";
  return (
    <div className="auth-ssh-block">
      <div className="auth-token-head">
        <span>{i18n(locale, "auth.sshTitle")}</span>
        <button
          type="button"
          className="linkish"
          disabled={busy}
          onClick={() => void refreshSsh()}
        >
          {i18n(locale, "auth.sshRefresh")}
        </button>
      </div>
      <p className="muted small">
        {sshStatus?.tip ??
          i18n(locale, "auth.sshTip")}
      </p>
      {sshStatus?.keys?.length ? (
        <ul className="auth-ssh-keys">
          {sshStatus.keys.map((k) => (
            <li key={k.path}>
              <code className="auth-ssh-path">{k.path}</code>
              <span className="muted small">{k.fingerprint}</span>
              <div className="auth-method-row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void navigator.clipboard.writeText(k.publicKey);
                    setNotice(i18n(locale, "auth.copiedPubkey"));
                  }}
                >
                  {i18n(locale, "auth.sshCopy")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{i18n(locale, "auth.sshNone")}</p>
      )}
      <div className="auth-method-row">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void (async () => {
              setBusy(true);
              setError(null);
              try {
                const next = await api.authSshGenerate();
                setSshStatus(next);
                setNotice(i18n(locale, "auth.generatedKey"));
              } catch (e) {
                setError(failureLine(e));
              } finally {
                setBusy(false);
              }
            })()
          }
        >
          {i18n(locale, "auth.sshGenerate")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void openUrl(keysUrl)}
        >
          {i18n(locale, "auth.sshOpen").replace("{label}", label)}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void (async () => {
              setBusy(true);
              setError(null);
              setSshFeedback({
                ok: null,
                text: i18n(locale, "auth.testingSsh").replace("{label}", label),
              });
              try {
                const result = await api.authSshTest(provider);
                const text =
                  result.message.trim() ||
                  (result.ok ? i18n(locale, "auth.sshOk") : i18n(locale, "auth.sshFail"));
                setSshFeedback({ ok: result.ok, text });
                if (result.ok) setNotice(text);
                else setError(text);
              } catch (e) {
                const text = failureLine(e);
                setSshFeedback({ ok: false, text });
                setError(text);
              } finally {
                setBusy(false);
              }
            })()
          }
        >
          {i18n(locale, "auth.sshTest")}
        </button>
      </div>
      {sshFeedback && (
        <p
          className={
            sshFeedback.ok === null
              ? "auth-ssh-feedback is-pending"
              : sshFeedback.ok
                ? "auth-ssh-feedback is-ok"
                : "auth-ssh-feedback is-bad"
          }
          role="status"
        >
          {sshFeedback.text}
        </p>
      )}
    </div>
  );
}

function ProviderAuth(props: {
  provider: AuthProvider;
} & Omit<Props, "authTab" | "setAuthTab" | "sessionWarnings" | "authSectionRef">) {
  const {
    provider,
    locale: localeProp,
    accounts,
    drafts,
    updateDraft,
    busy,
    setBusy,
    addingAccount,
    setAddingAccount,
    deviceFlow,
    setDeviceFlow,
    deviceStatus,
    setDeviceStatus,
    sshStatus,
    setSshStatus,
    sshFeedback,
    setSshFeedback,
    applyAccount,
    stopDevicePoll,
    refreshSsh,
    loginWithGitManager,
    loginWithBrowser,
    loginWithDevice,
    loginWithToken,
    logoutProvider,
    switchAccount,
    setNotice,
    setError,
  } = props;
  const locale = localeProp || "zh-CN";
  const account = accounts?.[provider];
  const draft = drafts[provider];
  const label = provider === "github" ? "GitHub" : "Gitee";
  const tokenDocUrl =
    provider === "github"
      ? "https://github.com/settings/tokens"
      : "https://gitee.com/profile/personal_access_tokens";
  const oauthDocUrl =
    provider === "github"
      ? "https://github.com/settings/developers"
      : "https://gitee.com/oauth/applications";
  const scopeHint =
    provider === "github"
      ? i18n(locale, "auth.scopeGh")
      : i18n(locale, "auth.scopeGe");
  const showLogin = !account?.loggedIn || addingAccount;
  const savedAccounts = account?.accounts ?? [];
  const sshProps = {
    provider,
    locale,
    busy,
    setBusy,
    sshStatus,
    setSshStatus,
    sshFeedback,
    setSshFeedback,
    refreshSsh,
    setNotice,
    setError,
  };

  return (
    <div className="auth-login-panel">
      {account?.loggedIn && !addingAccount && (
        <div className="auth-logged-in">
          <div className="github-user auth-user-card">
            {account.avatarUrl ? (
              <img src={account.avatarUrl} alt="" className="github-avatar" />
            ) : (
              <div className="github-avatar placeholder" />
            )}
            <div className="github-user-meta">
              <strong>{account.login}</strong>
              {account.name && (
                <span className="muted small">{account.name}</span>
              )}
              <span className="muted small">{i18n(locale, "auth.credentialStored")}</span>
            </div>
            <button
              type="button"
              className="auth-logout-btn"
              disabled={busy}
              onClick={() => void logoutProvider(provider)}
            >
              {i18n(locale, "auth.logout")}
            </button>
          </div>
          {savedAccounts.length > 1 && (
            <div className="auth-account-list">
              <span className="muted small">{i18n(locale, "auth.savedAccounts")}</span>
              {savedAccounts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={a.active ? "auth-account-item active" : "auth-account-item"}
                  disabled={busy || a.active}
                  onClick={() => void switchAccount(provider, a.id)}
                >
                  {a.avatarUrl ? (
                    <img src={a.avatarUrl} alt="" />
                  ) : (
                    <span className="auth-account-dot" />
                  )}
                  <span>{a.login}</span>
                  {a.active && <em>{i18n(locale, "auth.current")}</em>}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="auth-add-account"
            disabled={busy}
            onClick={() => {
              setAddingAccount(true);
              setError(null);
            }}
          >
            {i18n(locale, "auth.addAccount")}
          </button>
          <SshPanel {...sshProps} />
        </div>
      )}

      {showLogin && (
        <>
          {addingAccount && account?.loggedIn && (
            <button
              type="button"
              className="linkish auth-cancel-add"
              disabled={busy}
              onClick={() => {
                stopDevicePoll();
                setDeviceFlow(null);
                setAddingAccount(false);
              }}
            >
              {i18n(locale, "auth.cancelAdd")}
            </button>
          )}
          {account?.sessionExpired && (
            <p className="auth-expired">{i18n(locale, "auth.sessionExpired").replace("{label}", label)}</p>
          )}
          <p className="muted small auth-storage-hint">
            {i18n(locale, "auth.storageHint")}
            {account?.usingBuiltinOauth ? i18n(locale, "auth.builtinClient") : ""}
            .
          </p>
          {(() => {
            const other = provider === "github" ? "gitee" : "github";
            const otherStatus = accounts?.[other];
            if (!otherStatus?.loggedIn) return null;
            const targetLabel = label;
            const otherLabel = other === "github" ? "GitHub" : "Gitee";
            return (
              <p className="auth-exclusive-hint">
                {i18n(locale, "auth.exclusiveHint")
                  .replace("{target}", targetLabel)
                  .replace("{other}", otherLabel)}
              </p>
            );
          })()}

          <div className="auth-method-list" role="group" aria-label={i18n(locale, "auth.methods")}>
            <button
              type="button"
              className="auth-method-card is-recommend"
              disabled={busy}
              onClick={() => void loginWithGitManager(provider)}
            >
              <span className="auth-method-mark" aria-hidden>
                Git
              </span>
              <span className="auth-method-text">
                <strong>
                  {i18n(locale, "auth.gitLogin")}
                  <em>{i18n(locale, "auth.recommend")}</em>
                </strong>
                <span>
                  {provider === "github"
                    ? i18n(locale, "auth.gitLoginDescGh")
                    : i18n(locale, "auth.gitLoginDescGe")}
                </span>
              </span>
            </button>
            <button
              type="button"
              className="auth-method-card"
              disabled={busy}
              onClick={() => void loginWithBrowser(provider)}
            >
              <span className="auth-method-mark" aria-hidden>
                Web
              </span>
              <span className="auth-method-text">
                <strong>{i18n(locale, "auth.browserLogin")}</strong>
                <span>{i18n(locale, "auth.browserLoginDesc")}</span>
              </span>
            </button>
            {provider === "github" && (
              <button
                type="button"
                className="auth-method-card"
                disabled={busy || !!deviceFlow}
                onClick={() => void loginWithDevice()}
              >
                <span className="auth-method-mark" aria-hidden>
                  Code
                </span>
                <span className="auth-method-text">
                  <strong>{i18n(locale, "auth.deviceLogin")}</strong>
                  <span>{i18n(locale, "auth.deviceLoginDesc")}</span>
                </span>
              </button>
            )}
          </div>

          {provider === "github" && deviceFlow && (
            <div className="auth-device-panel">
              <p className="muted small">
                {i18n(locale, "auth.deviceOpen")}{" "}
                <button
                  type="button"
                  className="linkish"
                  onClick={() => void openUrl(deviceFlow.verificationUri)}
                >
                  {deviceFlow.verificationUri}
                </button>
                {i18n(locale, "auth.deviceEnter")}
              </p>
              <p className="device-code">{deviceFlow.userCode}</p>
              <div className="auth-method-row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void navigator.clipboard.writeText(deviceFlow.userCode);
                    setNotice(i18n(locale, "auth.copiedDevice"));
                  }}
                >
                  {i18n(locale, "auth.copyCode")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    stopDevicePoll();
                    setDeviceFlow(null);
                    setDeviceStatus("");
                    setNotice(null);
                  }}
                >
                  {i18n(locale, "auth.cancel")}
                </button>
              </div>
              {deviceStatus && (
                <p className="muted small">{deviceStatus}</p>
              )}
            </div>
          )}

          <div className="auth-token-block">
            <div className="auth-token-head">
              <span>Access Token</span>
              <button
                type="button"
                className="linkish"
                disabled={busy}
                onClick={() => void openUrl(tokenDocUrl)}
              >
                {i18n(locale, "auth.howToGet")}
              </button>
            </div>
            <p className="muted small">{scopeHint}</p>
            <div className="auth-token-row">
              <input
                type={draft.showToken ? "text" : "password"}
                value={draft.token}
                onChange={(e) =>
                  updateDraft(provider, { token: e.target.value })
                }
                onPaste={(e) => {
                  const text = e.clipboardData.getData("text").trim();
                  if (!text) return;
                  e.preventDefault();
                  updateDraft(provider, { token: text });
                  void loginWithToken(provider, text);
                }}
                placeholder={
                  provider === "github"
                    ? "ghp_… / github_pat_…"
                    : i18n(locale, "auth.giteeTokenPh")
                }
                disabled={busy}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void loginWithToken(provider);
                }}
              />
              <button
                type="button"
                className="auth-toggle-vis"
                disabled={busy}
                onClick={() =>
                  updateDraft(provider, { showToken: !draft.showToken })
                }
              >
                {draft.showToken ? i18n(locale, "auth.hide") : i18n(locale, "auth.show")}
              </button>
              <button
                type="button"
                className="primary auth-token-login"
                disabled={busy || !draft.token.trim()}
                onClick={() => void loginWithToken(provider)}
              >
                {i18n(locale, "auth.tokenLogin")}
              </button>
            </div>
          </div>

          <button
            type="button"
            className="linkish auth-oauth-toggle"
            disabled={busy}
            onClick={() =>
              updateDraft(provider, { showOauth: !draft.showOauth })
            }
          >
            {draft.showOauth
              ? i18n(locale, "auth.oauthCollapse")
              : account?.oauthReady
                ? i18n(locale, "auth.oauthReady")
                : i18n(locale, "auth.oauthExpand")}
          </button>
          {draft.showOauth && (
            <div className="auth-oauth-fields">
              <p className="muted small">
                {i18n(locale, "auth.oauthHint").replace("{label}", label)}{" "}
                <button
                  type="button"
                  className="linkish"
                  disabled={busy}
                  onClick={() => void openUrl(oauthDocUrl)}
                >
                  {i18n(locale, "auth.devSettings")}
                </button>
              </p>
              <label className="settings-field">
                <span>Client ID</span>
                <input
                  value={draft.clientId}
                  onChange={(e) =>
                    updateDraft(provider, { clientId: e.target.value })
                  }
                  disabled={busy}
                  placeholder="OAuth Client ID"
                />
              </label>
              <label className="settings-field">
                <span>Client Secret</span>
                <input
                  type="password"
                  value={draft.clientSecret}
                  onChange={(e) =>
                    updateDraft(provider, { clientSecret: e.target.value })
                  }
                  disabled={busy}
                  placeholder={i18n(locale, "auth.secretPh")}
                />
              </label>
              <button
                type="button"
                disabled={busy || !draft.clientId.trim()}
                onClick={() =>
                  void (async () => {
                    try {
                      const status = await api.authSaveOauthConfig(
                        provider,
                        draft.clientId.trim(),
                        draft.clientSecret.trim(),
                      );
                      applyAccount(status);
                      setNotice(i18n(locale, "auth.savedOauth").replace("{label}", label));
                    } catch (e) {
                      setError(failureLine(e));
                    }
                  })()
                }
              >
                {i18n(locale, "auth.saveOauth")}
              </button>
            </div>
          )}

          {!account?.loggedIn && <SshPanel {...sshProps} />}
        </>
      )}
    </div>
  );
}

function SystemCredsPanel({
  locale,
  busy,
  setBusy,
  setNotice,
  setError,
}: {
  locale: string;
  busy: boolean;
  setBusy: (v: boolean) => void;
  setNotice: (text: string | null, sticky?: boolean) => void;
  setError: (text: string | null) => void;
}) {
  const [creds, setCreds] = useState<SystemCredentials | null>(null);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    setLoading(true);
    try {
      setCreds(await api.authListSystemCredentials());
    } catch (e) {
      setError(failureLine(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="auth-ssh-block auth-creds-block">
      <div className="auth-token-head">
        <span>{i18n(locale, "auth.credsTitle")}</span>
        <div className="auth-method-row">
          <button
            type="button"
            className="linkish"
            disabled={busy || loading}
            onClick={() => void refresh()}
          >
            {i18n(locale, "auth.credsRefresh")}
          </button>
          <button
            type="button"
            className="linkish"
            disabled={busy}
            onClick={() => {
              void (async () => {
                try {
                  const msg = await api.authOpenSystemCredentialManager();
                  setNotice(msg);
                } catch (e) {
                  setError(failureLine(e));
                }
              })();
            }}
          >
            {i18n(locale, "auth.credsOpen")}
          </button>
        </div>
      </div>
      <p className="muted small">
        {creds?.tip || i18n(locale, "auth.credsTip")}
      </p>
      {!creds || creds.entries.length === 0 ? (
        <p className="muted small">{i18n(locale, "auth.credsEmpty")}</p>
      ) : (
        <ul className="auth-creds-list">
          {creds.entries.map((entry) => (
            <li key={`${entry.provider}:${entry.account}:${entry.source}`}>
              <div className="auth-creds-meta">
                <strong>{entry.account}</strong>
                <span className="muted small">
                  {entry.provider === "github" ? "GitHub" : "Gitee"} · {entry.source}
                </span>
                {entry.preferred && (
                  <em className="auth-creds-badge">
                    {i18n(locale, "auth.credsPreferred")}
                  </em>
                )}
              </div>
              <div className="auth-method-row">
                {entry.provider === "github" && !entry.preferred && (
                  <button
                    type="button"
                    className="pane-btn pane-btn--soft pane-btn--sm"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        setError(null);
                        try {
                          const next = await api.authPreferSystemCredential(
                            entry.provider,
                            entry.account,
                          );
                          setCreds(next);
                          setNotice(
                            i18n(locale, "auth.credsPreferredSet").replace(
                              "{name}",
                              entry.account,
                            ),
                          );
                        } catch (e) {
                          setError(failureLine(e));
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    {i18n(locale, "auth.credsPrefer")}
                  </button>
                )}
                <button
                  type="button"
                  className="pane-btn pane-btn--danger pane-btn--sm"
                  disabled={busy}
                  onClick={() => {
                    if (
                      !window.confirm(
                        i18n(locale, "auth.credsConfirmDelete").replace(
                          "{name}",
                          entry.account,
                        ),
                      )
                    ) {
                      return;
                    }
                    void (async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const next = await api.authEraseSystemCredential(
                          entry.provider,
                          entry.account,
                        );
                        setCreds(next);
                        setNotice(
                          i18n(locale, "auth.credsDeleted").replace(
                            "{name}",
                            entry.account,
                          ),
                        );
                      } catch (e) {
                        setError(failureLine(e));
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                >
                  {i18n(locale, "auth.credsDelete")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SettingsAuthPage(props: Props) {
  const {
    locale: localeProp,
    accounts,
    authTab,
    setAuthTab,
    sessionWarnings,
    authSectionRef,
    busy,
    setBusy,
    setNotice,
    setError,
  } = props;
  const locale = localeProp || "zh-CN";
  return (
    <section className="settings-section" ref={authSectionRef}>
      <div className="settings-pane-intro">
        <h4>{i18n(locale, "auth.title")}</h4>
        <p className="muted small">{i18n(locale, "auth.intro")}</p>
      </div>
      {sessionWarnings.length > 0 && (
        <p className="auth-expired">
          {i18n(locale, "auth.sessionExpiredMulti").replace(
            "{names}",
            sessionWarnings.join(locale.startsWith("zh") ? "、" : ", "),
          )}
        </p>
      )}
      <div className="auth-tabs" role="tablist" aria-label={i18n(locale, "auth.platformAria")}>
        <button
          type="button"
          role="tab"
          aria-selected={authTab === "github"}
          className={authTab === "github" ? "active" : ""}
          onClick={() => setAuthTab("github")}
        >
          <span className="auth-tab-label">GitHub</span>
          {accounts?.github.loggedIn ? (
            <span className="auth-tab-badge is-ok">{i18n(locale, "auth.loggedIn")}</span>
          ) : accounts?.github.sessionExpired ? (
            <span className="auth-tab-badge is-warn">{i18n(locale, "auth.expired")}</span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={authTab === "gitee"}
          className={authTab === "gitee" ? "active" : ""}
          onClick={() => setAuthTab("gitee")}
        >
          <span className="auth-tab-label">Gitee</span>
          {accounts?.gitee.loggedIn ? (
            <span className="auth-tab-badge is-ok">{i18n(locale, "auth.loggedIn")}</span>
          ) : accounts?.gitee.sessionExpired ? (
            <span className="auth-tab-badge is-warn">{i18n(locale, "auth.expired")}</span>
          ) : null}
        </button>
      </div>
      <ProviderAuth provider={authTab} {...props} />
      <SystemCredsPanel
        locale={locale}
        busy={busy}
        setBusy={setBusy}
        setNotice={setNotice}
        setError={setError}
      />
    </section>
  );
}
