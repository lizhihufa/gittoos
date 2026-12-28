import { openUrl } from "@tauri-apps/plugin-opener";
import type { ReleaseNotes } from "../updateChangelog";

type Props = {
  open: boolean;
  notes: ReleaseNotes | null;
  locale?: string;
  onClose: () => void;
};

export function UpdateChangelogPanel({
  open,
  notes,
  locale = "zh-CN",
  onClose,
}: Props) {
  if (!open || !notes) return null;
  const zh = locale.startsWith("zh");
  const title =
    notes.name?.trim() ||
    (notes.version
      ? zh
        ? `v${notes.version} 更新公告`
        : `What's new in v${notes.version}`
      : zh
        ? "更新公告"
        : "Release notes");

  return (
    <aside className="changelog-panel" role="dialog" aria-label={title}>
      <header className="changelog-panel-head">
        <div className="changelog-panel-title">
          <span className="changelog-panel-kicker">
            {zh ? "更新公告" : "Release notes"}
          </span>
          <strong>{title}</strong>
        </div>
        <button
          type="button"
          className="changelog-panel-close"
          aria-label={zh ? "关闭" : "Close"}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      {notes.body?.trim() ? (
        <pre className="changelog-panel-body">{notes.body}</pre>
      ) : (
        <p className="muted small changelog-panel-empty">
          {zh ? "本版本暂无详细说明。" : "No detailed notes for this release."}
        </p>
      )}
      <footer className="changelog-panel-actions">
        {notes.htmlUrl ? (
          <button
            type="button"
            className="linkish"
            onClick={() => void openUrl(notes.htmlUrl)}
          >
            {zh ? "打开 Release 页面" : "Open release page"}
          </button>
        ) : null}
        <button type="button" className="primary" onClick={onClose}>
          {zh ? "知道了" : "Got it"}
        </button>
      </footer>
    </aside>
  );
}
