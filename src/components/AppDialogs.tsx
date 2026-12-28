import type { Dispatch, SetStateAction } from "react";
import type { SyncConflictKind } from "../statusMessage";
import type {
  CommitInfo,
  LargeFileInfo,
  RemoteBranchInfo,
  RemoteInfo,
} from "../types";

export type CloneDialogState = {
  url: string;
  branch: string;
  depth: string;
};

export type UpstreamTarget = {
  localBranch: string;
  remote: string;
  remoteBranch: string;
};

export type RenameTarget = {
  oldName: string;
  value: string;
};

export type CheckoutTarget = {
  commit: CommitInfo;
  branchName: string;
};

export type LargeCommitState = {
  mode: "commit" | "amend";
  message: string;
  files: LargeFileInfo[];
  exclude: Record<string, boolean>;
};

export type PublishDraft = {
  name: string;
  toGithub: boolean;
  toGitee: boolean;
  privateRepo: boolean;
};

export function CloneDialog({
  state,
  onChange,
  onClose,
  onConfirm,
}: {
  state: CloneDialogState;
  onChange: Dispatch<SetStateAction<CloneDialogState | null>>;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal sync-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="clone-dialog-title"
      >
        <h3 id="clone-dialog-title">克隆仓库</h3>
        <label className="settings-field">
          <span>地址</span>
          <input
            value={state.url}
            onChange={(e) =>
              onChange((cur) => (cur ? { ...cur, url: e.target.value } : cur))
            }
            placeholder="https://github.com/用户/仓库.git"
            autoFocus
          />
        </label>
        <label className="settings-field">
          <span>分支（可选）</span>
          <input
            value={state.branch}
            onChange={(e) =>
              onChange((cur) =>
                cur ? { ...cur, branch: e.target.value } : cur,
              )
            }
            placeholder="默认分支可留空"
          />
        </label>
        <label className="settings-field">
          <span>浅克隆深度（可选）</span>
          <input
            value={state.depth}
            onChange={(e) =>
              onChange((cur) =>
                cur ? { ...cur, depth: e.target.value } : cur,
              )
            }
            placeholder="例如 1；留空为完整历史"
            inputMode="numeric"
          />
        </label>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            disabled={!state.url.trim()}
            onClick={onConfirm}
          >
            选择文件夹并克隆
          </button>
        </div>
      </div>
    </div>
  );
}

export function UpstreamDialog({
  target,
  remotes,
  remoteBranches,
  busy,
  onChange,
  onClose,
  onSubmit,
}: {
  target: UpstreamTarget;
  remotes: RemoteInfo[];
  remoteBranches: RemoteBranchInfo[];
  busy: boolean;
  onChange: Dispatch<SetStateAction<UpstreamTarget | null>>;
  onClose: () => void;
  onSubmit: (remote: string, branch: string, local: string) => void;
}) {
  const remoteBranchesForRemote = remoteBranches
    .filter((rb) => rb.remote === target.remote)
    .map((rb) => rb.branch);
  const branchOptions = Array.from(
    new Set(
      [
        target.remoteBranch,
        target.localBranch,
        ...remoteBranchesForRemote,
      ].filter(Boolean),
    ),
  );
  const submit = () => {
    const remote = target.remote.trim();
    const branch = target.remoteBranch.trim();
    if (!remote || !branch) return;
    onSubmit(remote, branch, target.localBranch);
  };
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal sync-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upstream-dialog-title"
      >
        <h3 id="upstream-dialog-title">设置上游</h3>
        <p className="muted small">
          本地分支「{target.localBranch}」跟踪的远程分支：
        </p>
        <label className="settings-field">
          <span>远程</span>
          <select
            value={target.remote}
            onChange={(e) => {
              const remote = e.target.value;
              const preferred =
                remoteBranches.find(
                  (rb) =>
                    rb.remote === remote && rb.branch === target.localBranch,
                )?.branch ??
                remoteBranches.find((rb) => rb.remote === remote)?.branch ??
                target.localBranch;
              onChange((cur) =>
                cur ? { ...cur, remote, remoteBranch: preferred } : cur,
              );
            }}
            disabled={busy || remotes.length === 0}
          >
            {remotes.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="settings-field">
          <span>远程分支</span>
          <input
            list="upstream-branch-options"
            value={target.remoteBranch}
            onChange={(e) =>
              onChange((cur) =>
                cur ? { ...cur, remoteBranch: e.target.value } : cur,
              )
            }
            placeholder="如 main"
            disabled={busy}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <datalist id="upstream-branch-options">
            {branchOptions.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </label>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            disabled={
              busy || !target.remote.trim() || !target.remoteBranch.trim()
            }
            onClick={submit}
          >
            确定
          </button>
        </div>
      </div>
    </div>
  );
}

export function RenameBranchDialog({
  target,
  busy,
  onChange,
  onClose,
  onSubmit,
}: {
  target: RenameTarget;
  busy: boolean;
  onChange: Dispatch<SetStateAction<RenameTarget | null>>;
  onClose: () => void;
  onSubmit: (oldName: string, next: string) => void;
}) {
  const next = target.value.trim();
  const canSubmit = next.length > 0 && next !== target.oldName && !busy;
  const submit = () => {
    if (!canSubmit) return;
    onSubmit(target.oldName, next);
  };
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal sync-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-branch-title"
      >
        <h3 id="rename-branch-title">重命名分支</h3>
        <p className="muted small">将「{target.oldName}」重命名为：</p>
        <input
          value={target.value}
          onChange={(e) =>
            onChange((cur) => (cur ? { ...cur, value: e.target.value } : cur))
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder="新分支名"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          disabled={busy}
        />
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            disabled={!canSubmit}
            onClick={submit}
          >
            重命名
          </button>
        </div>
      </div>
    </div>
  );
}

export function CheckoutCommitDialog({
  target,
  busy,
  onChange,
  onClose,
  onSubmit,
}: {
  target: CheckoutTarget;
  busy: boolean;
  onChange: Dispatch<SetStateAction<CheckoutTarget | null>>;
  onClose: () => void;
  onSubmit: (commit: CommitInfo, branch: string) => void;
}) {
  const { commit, branchName } = target;
  const branch = branchName.trim();
  const submit = () => onSubmit(commit, branch);
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal sync-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-commit-title"
      >
        <h3 id="checkout-commit-title">检出提交 {commit.shortHash}</h3>
        <p className="muted">{commit.subject}</p>
        <p className="muted small">
          可选：输入新分支名并创建；留空则游离检出。
        </p>
        <input
          value={branchName}
          onChange={(e) =>
            onChange((cur) =>
              cur ? { ...cur, branchName: e.target.value } : cur,
            )
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder="新分支名（可留空）"
          autoFocus
          disabled={busy}
        />
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={submit}
          >
            {branch ? "创建并检出" : "游离检出"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ResetCommitDialog({
  commit,
  busy,
  onClose,
  onReset,
}: {
  commit: CommitInfo;
  busy: boolean;
  onClose: () => void;
  onReset: (mode: "soft" | "mixed" | "hard") => void;
}) {
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal sync-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <h3>重置到提交 {commit.shortHash}</h3>
        <p className="muted">{commit.subject}</p>
        <p className="muted small">当前分支会指到该提交。请选择重置方式：</p>
        <div className="sync-choices">
          <button
            type="button"
            className="primary sync-choice"
            disabled={busy}
            onClick={() => onReset("soft")}
          >
            <strong>软重置</strong>
            <span className="muted small">
              提交回退，改动仍在暂存区（最安全）
            </span>
          </button>
          <button
            type="button"
            className="sync-choice"
            disabled={busy}
            onClick={() => onReset("mixed")}
          >
            <strong>混合重置</strong>
            <span className="muted small">
              提交回退，改动回到未暂存（默认 git reset）
            </span>
          </button>
          <button
            type="button"
            className="danger sync-choice"
            disabled={busy}
            onClick={() => onReset("hard")}
          >
            <strong>硬重置</strong>
            <span className="muted small">
              提交与文件都回到该版本，未提交改动会丢弃
            </span>
          </button>
        </div>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

export function LargeCommitDialog({
  state,
  onChange,
  onClose,
  onConfirm,
}: {
  state: LargeCommitState;
  onChange: Dispatch<SetStateAction<LargeCommitState | null>>;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { files, exclude, mode } = state;
  const excludeCount = files.filter((f) => exclude[f.path]).length;
  const keepCount = files.length - excludeCount;
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal sync-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="大文件检测"
      >
        <h3>发现超过 100MB 的文件</h3>
        <p className="muted">
          GitHub 等平台通常拒绝单个超过 100MB 的文件。默认会排除它们；取消勾选表示仍要提交该文件。
        </p>
        <ul className="large-file-list">
          {files.map((f) => (
            <li key={f.path}>
              <label className="large-file-item">
                <input
                  type="checkbox"
                  checked={!!exclude[f.path]}
                  onChange={(e) =>
                    onChange((prev) =>
                      prev
                        ? {
                            ...prev,
                            exclude: {
                              ...prev.exclude,
                              [f.path]: e.target.checked,
                            },
                          }
                        : prev,
                    )
                  }
                />
                <span className="large-file-meta">
                  <strong title={f.path}>{f.path}</strong>
                  <span className="muted small">{f.sizeLabel}</span>
                </span>
                <span className="large-file-tag">
                  {exclude[f.path] ? "排除" : "仍提交"}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="muted small">
          将排除 {excludeCount} 个，保留提交 {keepCount} 个大文件
          {mode === "amend" ? "（修改上次提交）" : ""}。
        </p>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button type="button" className="primary" onClick={onConfirm}>
            {excludeCount === files.length
              ? "排除后继续"
              : keepCount > 0
                ? "按选择继续"
                : "继续提交"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PublishRemotesDialog({
  draft,
  busy,
  githubLoggedIn,
  giteeLoggedIn,
  onDraftChange,
  onClose,
  onPublish,
}: {
  draft: PublishDraft;
  busy: boolean;
  githubLoggedIn: boolean;
  giteeLoggedIn: boolean;
  onDraftChange: Dispatch<SetStateAction<PublishDraft>>;
  onClose: () => void;
  onPublish: () => void;
}) {
  const wantRemote = draft.toGithub || draft.toGitee;
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal publish-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-modal-title"
      >
        <header className="publish-modal-head">
          <h3 id="publish-modal-title">创建仓库</h3>
          <p className="muted publish-modal-lead">
            本地仓库已就绪。需要时再勾选平台创建远程。
          </p>
        </header>

        <label className="publish-field">
          <span className="publish-field-label">仓库名</span>
          <input
            className="publish-field-input"
            value={draft.name}
            onChange={(e) =>
              onDraftChange((d) => ({ ...d, name: e.target.value }))
            }
            disabled={busy}
            spellCheck={false}
            autoFocus
          />
        </label>

        <section className="publish-targets" aria-label="仓库目标">
          <div className="publish-target is-ready" aria-disabled="true">
            <span className="publish-target-check" aria-hidden>
              ✓
            </span>
            <div className="publish-target-copy">
              <strong>本地仓库</strong>
              <span className="muted">已初始化，可直接使用</span>
            </div>
            <span className="publish-target-badge">已就绪</span>
          </div>

          <label
            className={`publish-target${draft.toGithub ? " is-on" : ""}${
              !githubLoggedIn ? " is-disabled" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={draft.toGithub}
              disabled={busy || !githubLoggedIn}
              onChange={(e) =>
                onDraftChange((d) => ({ ...d, toGithub: e.target.checked }))
              }
            />
            <div className="publish-target-copy">
              <strong>GitHub</strong>
              <span className="muted">
                {githubLoggedIn ? "创建空仓库并写入远程" : "请先登录后再勾选"}
              </span>
            </div>
          </label>

          <label
            className={`publish-target${draft.toGitee ? " is-on" : ""}${
              !giteeLoggedIn ? " is-disabled" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={draft.toGitee}
              disabled={busy || !giteeLoggedIn}
              onChange={(e) =>
                onDraftChange((d) => ({ ...d, toGitee: e.target.checked }))
              }
            />
            <div className="publish-target-copy">
              <strong>Gitee</strong>
              <span className="muted">
                {giteeLoggedIn ? "创建空仓库并写入远程" : "请先登录后再勾选"}
              </span>
            </div>
          </label>
        </section>

        <label
          className={`publish-private${wantRemote ? "" : " is-disabled"}`}
        >
          <input
            type="checkbox"
            checked={draft.privateRepo}
            disabled={busy || !wantRemote}
            onChange={(e) =>
              onDraftChange((d) => ({
                ...d,
                privateRepo: e.target.checked,
              }))
            }
          />
          <span>远程仓库设为私有</span>
        </label>

        <div className="publish-modal-actions">
          <button
            type="button"
            className="pane-btn pane-btn--ghost"
            disabled={busy}
            onClick={onClose}
          >
            稍后
          </button>
          <button
            type="button"
            className="pane-btn pane-btn--primary"
            disabled={busy || !draft.name.trim()}
            onClick={onPublish}
          >
            {wantRemote ? "创建远程" : "完成"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SyncConflictDialog({
  kind,
  busy,
  onClose,
  onKeepBoth,
  onForcePush,
  onPullThenPush,
}: {
  kind: SyncConflictKind;
  busy: boolean;
  onClose: () => void;
  onKeepBoth: () => void;
  onForcePush: () => void;
  onPullThenPush: () => void;
}) {
  const unrelated = kind === "unrelated";
  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal sync-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <h3>{unrelated ? "本地与远程历史不一致" : "推送被拒绝"}</h3>
        <p className="muted">
          {unrelated
            ? "两边没有共同祖先（常见于本地 init 过，GitHub 上也单独建过仓库）。请选择如何处理："
            : "远程有本地还没有的提交。请选择如何处理："}
        </p>
        <div className="sync-choices">
          {unrelated ? (
            <>
              <button
                type="button"
                className="primary sync-choice"
                disabled={busy}
                onClick={onKeepBoth}
              >
                <strong>保留两边内容</strong>
                <span className="muted small">
                  合并互不相关的历史并尝试推送；若有冲突，可在界面里继续或放弃
                </span>
              </button>
              <button
                type="button"
                className="danger sync-choice"
                disabled={busy}
                onClick={onForcePush}
              >
                <strong>只用本地，覆盖远程</strong>
                <span className="muted small">强制推送，远程旧内容会被替换</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="primary sync-choice"
                disabled={busy}
                onClick={onPullThenPush}
              >
                <strong>先拉取再推送</strong>
                <span className="muted small">
                  把远程改动合进来，然后再推送（推荐）
                </span>
              </button>
              <button
                type="button"
                className="danger sync-choice"
                disabled={busy}
                onClick={onForcePush}
              >
                <strong>强制推送，覆盖远程</strong>
                <span className="muted small">
                  仅在确定不需要远程提交时使用
                </span>
              </button>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

/** Right-hand panel editor for `.gitignore` (not a modal). */
export function GitignorePane({
  value,
  busy,
  onChange,
  onClose,
  onSave,
}: {
  value: string;
  busy: boolean;
  onChange: (next: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <section className="extra gitignore-extra">
      <div className="tabs">
        <button type="button" className="tab active">
          忽略规则
        </button>
        <button type="button" className="tab" disabled={busy} onClick={onClose}>
          返回
        </button>
      </div>
      <div className="panel pad-block gitignore-pane">
        <div className="gitignore-pane-head">
          <div>
            <h3 className="gitignore-pane-title">.gitignore</h3>
            <p className="muted small" style={{ margin: "0.25rem 0 0" }}>
              每行一条规则。左侧「忽略」会写入这里，并取消已跟踪文件的跟踪（不删本地文件）。
            </p>
          </div>
          <div className="row-actions">
            <button type="button" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={onSave}
            >
              保存
            </button>
          </div>
        </div>
        <textarea
          className="gitignore-editor"
          spellCheck={false}
          disabled={busy}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={"# 例如\nnode_modules/\n*.log\n.DS_Store\n"}
        />
      </div>
    </section>
  );
}
