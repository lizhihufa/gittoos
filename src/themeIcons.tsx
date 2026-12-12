import type { ThemeStyleId } from "./themeCatalog";
import { themeIconUrl } from "./themeAssets";

type IconProps = {
  styleId: ThemeStyleId;
  size?: number;
  className?: string;
};

/** Official 青枝 product mark (desktop / window / splash). */
export function QingzhiBrandMark({
  size = 72,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src="/brand/qingzhi-icon.png"
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={className ?? "qingzhi-brand-mark"}
      aria-hidden
    />
  );
}

function ThemeArtIcon({
  src,
  size,
  className,
}: {
  src: string;
  size: number;
  className?: string;
}) {
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden
      draggable={false}
      className={className ?? "theme-brand-icon"}
    />
  );
}

/** Brand mark: 青枝 Git branch silhouette in each theme's material language. */
export function ThemeBrandIcon({
  styleId,
  size = 16,
  className,
}: IconProps) {
  switch (styleId) {
    case "tech":
      return (
        <ThemeArtIcon
          src={themeIconUrl("tech")}
          size={size}
          className={className}
        />
      );
    case "inkwash":
      return (
        <ThemeArtIcon
          src={themeIconUrl("inkwash")}
          size={size}
          className={className}
        />
      );
    case "cyberpunk":
      return (
        <ThemeArtIcon
          src={themeIconUrl("cyberpunk")}
          size={size}
          className={className}
        />
      );
    case "fantasy":
      return (
        <ThemeArtIcon
          src={themeIconUrl("fantasy")}
          size={size}
          className={className}
        />
      );
    case "custom":
      return (
        <ThemeArtIcon
          src={themeIconUrl("custom")}
          size={size}
          className={className}
        />
      );
    case "qingzhi":
    default:
      return (
        <ThemeArtIcon
          src="/brand/qingzhi-icon.png"
          size={size}
          className={className}
        />
      );
  }
}
