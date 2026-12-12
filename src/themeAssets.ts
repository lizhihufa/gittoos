import type { ThemeStyleId } from "./themeCatalog";

/** Bump when replacing public/theme cutouts so WebView drops stale cache. */
export const THEME_ASSET_VERSION = "20261211d";

export const SKINNED_THEME_IDS = [
  "tech",
  "inkwash",
  "cyberpunk",
  "fantasy",
] as const;

export type SkinnedThemeId = (typeof SKINNED_THEME_IDS)[number];

/** Themes that ship a dedicated brand art icon under /theme-icons. */
export type ThemeIconId = SkinnedThemeId | "custom";

export function isSkinnedTheme(id: ThemeStyleId | string): id is SkinnedThemeId {
  return (SKINNED_THEME_IDS as readonly string[]).includes(id);
}

export function themeAssetUrl(
  styleId: SkinnedThemeId | ThemeStyleId,
  file: string,
): string {
  return `/theme/${styleId}/${file}?v=${THEME_ASSET_VERSION}`;
}

export function themeIconUrl(styleId: ThemeIconId): string {
  return `/theme-icons/${styleId}.png?v=${THEME_ASSET_VERSION}`;
}
