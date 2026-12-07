import { convertFileSrc } from "@tauri-apps/api/core";

export type WallpaperEngineItem = {
  path: string;
  previewPath: string;
  projectDir: string;
  kind: string;
  label: string;
  source: string;
  weType: string;
};

type Props = {
  slot: "load" | "terminal";
  items: WallpaperEngineItem[];
  loadWpMode: "static" | "dynamic";
  busy: boolean;
  listingBusy: boolean;
  applyBusy: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onSelect: (item: WallpaperEngineItem) => void;
};

export function WallpaperEnginePicker({
  slot,
  items,
  loadWpMode,
  busy,
  listingBusy,
  applyBusy,
  onClose,
  onRefresh,
  onSelect,
}: Props) {
  const isMotionItem = (w: { kind: string }) => w.kind === "video";
  const filtered = items.filter((w) => {
    if (slot === "terminal") return true;
    if (loadWpMode === "dynamic") return isMotionItem(w);
    return !isMotionItem(w);
  });

  return (
    <div
      className="we-picker-mask"
      onClick={(e) => {
        e.stopPropagation();
        if (!applyBusy) onClose();
      }}
    >
      <div
        className="modal we-picker-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Wallpaper Engine 图库"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="we-picker-head">
          <div>
            <h3>Wallpaper Engine</h3>
            <p className="muted small">
              {slot === "terminal"
                ? "选择壁纸用作终端背景"
                : loadWpMode === "dynamic"
                  ? "动态：仅含真实视频（mp4/webm）。场景 GIF 预览较糊，请用静态高清图"
                  : "静态：高清静图（场景类会尽量解出宽幅图，不用糊的 GIF 预览）"}
            </p>
          </div>
          <div className="row-actions">
            <button
              type="button"
              disabled={listingBusy || applyBusy}
              onClick={onRefresh}
            >
              {listingBusy ? "刷新中…" : "刷新"}
            </button>
            <button type="button" disabled={applyBusy} onClick={onClose}>
              关闭
            </button>
          </div>
        </div>
        {applyBusy && (
          <p className="muted small we-picker-status">正在应用壁纸…</p>
        )}
        {listingBusy && filtered.length === 0 ? (
          <div className="we-picker-empty">正在读取 Wallpaper Engine 库…</div>
        ) : filtered.length === 0 ? (
          <div className="we-picker-empty">
            {slot === "load" && loadWpMode === "dynamic"
              ? "库中没有可用视频壁纸。场景动图请到「静态壁纸」选高清图，或点「本地文件」选视频。"
              : slot === "load"
                ? "当前没有静态壁纸。"
                : "未找到可用壁纸。请确认已安装 Wallpaper Engine 并订阅了创意工坊内容。"}
          </div>
        ) : (
          <div className="we-picker-grid">
            {filtered.map((w) => {
              let preview = "";
              try {
                preview = convertFileSrc(w.previewPath || w.path);
              } catch {
                preview = "";
              }
              return (
                <button
                  key={w.projectDir || w.path}
                  type="button"
                  className="we-picker-item"
                  title={`${w.label} · ${w.weType} · ${w.source}`}
                  disabled={busy || applyBusy}
                  onClick={() => onSelect(w)}
                >
                  <span className="we-picker-thumb">
                    {preview ? (
                      <img
                        src={preview}
                        alt=""
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <span className="muted small">无预览</span>
                    )}
                  </span>
                  <span className="we-picker-meta">
                    <span className="we-picker-title">{w.label}</span>
                    <span className="we-picker-tag">
                      {w.kind === "video"
                        ? "视频"
                        : w.weType === "web"
                          ? "网页"
                          : w.weType === "scene"
                            ? "场景"
                            : "静态"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
