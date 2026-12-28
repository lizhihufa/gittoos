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
  const headline =
    notes.name?.trim() ||
    (notes.version
      ? zh
        ? `v${notes.version}`
        : `v${notes.version}`
      : "");
  const body = notes.body?.trim() || "";

  return (
    <aside className="changelog-banner" role="status" aria-live="polite">
      <div className="changelog-banner-inner">
        <span className="changelog-banner-tag">
          {zh ? "更新公告" : "Release notes"}
        </span>
        <div className="changelog-banner-content">
          {headline ? (
            <strong className="changelog-banner-title">{headline}</strong>
          ) : null}
          {body ? (
            <pre className="changelog-banner-body">{body}</pre>
          ) : (
            <span className="muted small">
              {zh ? "本版本暂无详细说明。" : "No detailed notes for this release."}
            </span>
          )}
        </div>
        <button
          type="button"
          className="pane-btn pane-btn--soft pane-btn--sm changelog-banner-dismiss"
          onClick={onClose}
        >
          {zh ? "知道了" : "Got it"}
        </button>
      </div>
    </aside>
  );
}
