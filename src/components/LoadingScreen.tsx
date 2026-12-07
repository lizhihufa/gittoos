import { t as i18n } from "../i18n";
import { QingzhiBrandMark } from "../themeIcons";

interface Props {
  folderName: string;
  progress: number;
  label: string;
  fromCache?: boolean;
  locale?: string;
  wallpaperUrl?: string | null;
  wallpaperKind?: "image" | "video" | "none";
  themeStyle?: string;
}

export function LoadingScreen({
  folderName,
  progress,
  label,
  fromCache = false,
  locale = "zh-CN",
  wallpaperUrl,
  wallpaperKind = "none",
}: Props) {
  const pct = Math.max(0, Math.min(100, progress));
  const loc = locale || "zh-CN";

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
        <QingzhiBrandMark size={256} className="boot-mark" />
        <p className="boot-brand">{i18n(loc, "brand.name")}</p>
        <h2 className="boot-title">{folderName}</h2>
        <p className="boot-label">
          {label}
          {fromCache ? ` · ${i18n(loc, "boot.cacheBoost")}` : ""}
        </p>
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
