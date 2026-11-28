import type { ThemeStyleId } from "../themeCatalog";
import { ThemeBrandIcon } from "../themeIcons";

interface Props {
  folderName: string;
  progress: number;
  label: string;
  fromCache?: boolean;
  wallpaperUrl?: string | null;
  wallpaperKind?: "image" | "video" | "none";
  themeStyle?: ThemeStyleId;
}

export function LoadingScreen({
  folderName,
  progress,
  label,
  fromCache = false,
  wallpaperUrl,
  wallpaperKind = "none",
  themeStyle = "qingzhi",
}: Props) {
  const pct = Math.max(0, Math.min(100, progress));

  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <div className="boot-wallpaper" aria-hidden>
        {wallpaperKind === "video" && wallpaperUrl ? (
          <video
            className="boot-media boot-video"
            src={wallpaperUrl}
            autoPlay
            muted
            loop
            playsInline
          />
        ) : wallpaperKind === "image" && wallpaperUrl ? (
          <img className="boot-media boot-image" src={wallpaperUrl} alt="" />
        ) : (
          <div className="boot-fallback" />
        )}
        <div className="boot-scrim" />
      </div>

      <div className="boot-center">
        <ThemeBrandIcon
          styleId={themeStyle}
          size={72}
          className="boot-mark"
        />
        <p className="boot-brand">青枝</p>
        <h2 className="boot-title">{folderName}</h2>
        <p className="boot-label">
          {label}
          {fromCache ? " · 缓存加速" : ""}
        </p>
        {/* Compact progress under status — also text-free */}
        <div className="boot-progress-mini" aria-hidden>
          <div className="boot-progress-mini-track">
            <div
              className="boot-progress-mini-fill"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
