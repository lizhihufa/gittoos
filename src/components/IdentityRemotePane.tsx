import { useEffect, useState } from "react";
import { normalizeRemoteUrl } from "../githubRepo";
import { t as i18n } from "../i18n";
import type { RemoteInfo } from "../types";

export type IdentityRemoteDraft = {
  name: string;
  email: string;
  remote: string;
  clone: string;
  saveGlobally: boolean;
};

type Props = {
  locale?: string;
  repoPath: string | null;
  remotesCount: number;
  remotes?: RemoteInfo[];
  initialName: string;
  initialEmail: string;
  initialRemote: string;
  initialClone: string;
  saveGlobally: boolean;
  busy: boolean;
  onSaveGloballyChange: (value: boolean) => void;
  onDraftChange?: (draft: IdentityRemoteDraft) => void;
  onSave: (draft: IdentityRemoteDraft) => void;
  onRemoveRemote?: (name: string) => void;
  onAddRemote?: (name: string, url: string) => void;
};

/**
 * Local drafts so typing does not re-render the whole App (was very laggy).
 */
export function IdentityRemotePane({
  locale = "zh-CN",
  repoPath,
  remotesCount,
  remotes = [],
  initialName,
  initialEmail,
  initialRemote,
  initialClone,
  saveGlobally,
  busy,
  onSaveGloballyChange,
  onDraftChange,
  onSave,
  onRemoveRemote,
  onAddRemote,
}: Props) {
  const loc = locale || "zh-CN";
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [remote, setRemote] = useState(initialRemote);
  const [clone, setClone] = useState(initialClone);
  const [extraName, setExtraName] = useState("");
  const [extraUrl, setExtraUrl] = useState("");

  useEffect(() => {
    setName(initialName);
    setEmail(initialEmail);
    setRemote(normalizeRemoteUrl(initialRemote));
    setClone(normalizeRemoteUrl(initialClone));
  }, [repoPath, initialName, initialEmail, initialRemote, initialClone]);

  useEffect(() => {
    onDraftChange?.({
      name,
      email,
      remote,
      clone,
      saveGlobally,
    });
  }, [name, email, remote, clone, saveGlobally, onDraftChange]);

  const canSaveIdentity =
    Boolean(repoPath) && name.trim().length > 0 && email.includes("@");
  const canSaveRemote = Boolean(repoPath) && remote.trim().length > 0;
  const canSave = canSaveIdentity || canSaveRemote || clone.trim().length > 0;
  const canAddExtra =
    Boolean(repoPath) &&
    Boolean(onAddRemote) &&
    extraName.trim().length > 0 &&
    extraUrl.trim().length > 0;

  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(loc, "identity.title")}</h4>
        <p className="muted small">{i18n(loc, "identity.hint")}</p>
      </div>

      <div className="settings-card">
        <label className="settings-field">
          <span>{i18n(loc, "identity.name")}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={i18n(loc, "identity.namePh")}
            disabled={!repoPath}
          />
        </label>
        <label className="settings-field">
          <span>{i18n(loc, "identity.email")}</span>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            disabled={!repoPath}
          />
        </label>
        {repoPath ? (
          <label
            className={`pref-card identity-global-pref${saveGlobally ? " is-on" : ""}`}
          >
            <input
              type="checkbox"
              checked={saveGlobally}
              onChange={(e) => onSaveGloballyChange(e.target.checked)}
            />
            <span className="pref-card-text">
              <strong>{i18n(loc, "identity.applyGlobal")}</strong>
              <span>{i18n(loc, "identity.applyGlobalDesc")}</span>
            </span>
            <span className="pref-switch" aria-hidden />
          </label>
        ) : (
          <p className="muted small">{i18n(loc, "identity.openRepoFirst")}</p>
        )}
      </div>

      <div className="settings-card">
        <label className="settings-field">
          <span>{i18n(loc, "identity.origin")}</span>
          <input
            value={remote}
            onChange={(e) => setRemote(e.target.value)}
            placeholder="https://github.com/user/repo.git"
            disabled={!repoPath}
          />
        </label>
        <p className="muted small">
          {repoPath
            ? remotesCount === 0
              ? i18n(loc, "identity.originNewHint")
              : i18n(loc, "identity.originEditHint")
            : i18n(loc, "identity.originClosed")}
        </p>
        {repoPath && remotes.length > 0 && (
          <ul className="remote-list">
            {remotes.map((r) => (
              <li key={r.name} className="stash-row">
                <span>
                  <strong>{r.name}</strong>{" "}
                  <span className="muted small">{r.url}</span>
                </span>
                {onRemoveRemote && (
                  <span className="row-actions">
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() => onRemoveRemote(r.name)}
                    >
                      {i18n(loc, "identity.delete")}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {repoPath && onAddRemote && (
          <div className="remote-add-row">
            <input
              value={extraName}
              onChange={(e) => setExtraName(e.target.value)}
              placeholder={i18n(loc, "identity.remoteNamePh")}
              disabled={busy}
            />
            <input
              value={extraUrl}
              onChange={(e) => setExtraUrl(e.target.value)}
              placeholder="https://… or git@…"
              disabled={busy}
            />
            <button
              type="button"
              disabled={busy || !canAddExtra}
              onClick={() => {
                onAddRemote(extraName.trim(), normalizeRemoteUrl(extraUrl));
                setExtraName("");
                setExtraUrl("");
              }}
            >
              {i18n(loc, "identity.addRemote")}
            </button>
          </div>
        )}
        <label className="settings-field">
          <span>{i18n(loc, "identity.cloneUrl")}</span>
          <input
            value={clone}
            onChange={(e) => setClone(e.target.value)}
            placeholder="https://github.com/user/repo.git"
          />
        </label>
        <p className="muted small">{i18n(loc, "identity.cloneHint")}</p>
        <button
          type="button"
          className="primary"
          disabled={busy || !canSave}
          onClick={() =>
            onSave({
              name,
              email,
              remote: normalizeRemoteUrl(remote),
              clone: normalizeRemoteUrl(clone),
              saveGlobally,
            })
          }
        >
          {i18n(loc, "identity.save")}
        </button>
      </div>
    </section>
  );
}
