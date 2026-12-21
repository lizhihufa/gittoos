import { t as i18n } from "../i18n";
import type { ThemeStyleId } from "../themeCatalog";
import { ThemeBrandIcon } from "../themeIcons";
import { isSkinnedTheme, themeAssetUrl } from "../themeAssets";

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
  themeStyle = "qingzhi",
}: Props) {
  const pct = Math.max(0, Math.min(100, progress));
  const loc = locale || "zh-CN";
  const styleId = (themeStyle || "qingzhi") as ThemeStyleId;

  // Custom wallpaper wins; locked skinned themes use their pack background.
  const themeBgUrl = isSkinnedTheme(styleId)
    ? themeAssetUrl(styleId, "bg.png")
    : null;
  const mediaUrl = wallpaperUrl || themeBgUrl;
  const mediaKind: "image" | "video" | "none" = wallpaperUrl
    ? wallpaperKind
    : themeBgUrl
      ? "image"
      : "none";

  return (
    <div
      className={`boot-screen boot-screen--${styleId}`}
      role="status"
      aria-live="polite"
      data-theme-style={styleId}
    >
      <div className="boot-wallpaper" aria-hidden>
        {mediaKind === "video" && mediaUrl ? (
          <video
            className="boot-media boot-video"
            src={mediaUrl}
            autoPlay
            muted
            loop
            playsInline
          />
        ) : mediaKind === "image" && mediaUrl ? (
          <img className="boot-media boot-image" src={mediaUrl} alt="" />
        ) : (
          <div className="boot-fallback" />
        )}
        <div className="boot-scrim" />
      </div>

      <div className="boot-center">
        <div className="boot-mark-frame" aria-hidden>
          <ThemeBrandIcon styleId={styleId} size={256} className="boot-mark" />
        </div>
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
