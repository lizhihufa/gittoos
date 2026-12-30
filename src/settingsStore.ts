import {
  DEFAULT_EXTRA_PANE_ENABLED,
  DEFAULT_EXTRA_PANE_ORDER,
  normalizeDefaultExtraPane,
  normalizeExtraPaneEnabled,
  normalizeExtraPaneOrder,
  partitionExtraPaneOrder,
  type ExtraPaneEnabled,
  type ExtraPaneId,
} from "./extraPanePrefs";
import {
  DEFAULT_FEATURE_PERMISSIONS,
  parseFeaturePermissions,
  type FeaturePermissions,
} from "./permissions";
import {
  DEFAULT_THEME_PALETTE,
  DEFAULT_THEME_STYLE,
  isLockedTheme,
  isThemePaletteId,
  migrateLegacyTheme,
  normalizeThemeStyleId,
  resolveThemeTokens,
  type ColorScheme,
  type ThemePaletteId,
  type ThemeStyleId,
} from "./themeCatalog";
import { isSkinnedTheme, themeAssetUrl } from "./themeAssets";
import { applyThemeFx } from "./themeFx";
import { installCopyGuard, setCopyAllowed } from "./copyGuard";

export type { FeaturePermissions, ColorScheme, ThemePaletteId, ThemeStyleId };
export {
  THEME_STYLES,
  getThemeStyle,
  getThemePreviewTokens,
  isLockedTheme,
} from "./themeCatalog";

const CLONE_KEY = "gittool.cloneUrl";
const PREFS_KEY = "gittool.prefs";
const TABS_KEY = "gittool.openRepos";
/** Snapshot of Custom theme (palette, colors, wallpaper) so preset switches can restore it. */
const CUSTOM_THEME_CACHE_KEY = "gittool.customThemeCache";

export type FontSizeId = "normal" | "large";
export type WallpaperKind = "none" | "image" | "video";

export interface AppPrefs {
  /** Visual style pack (锁定主题 or 自定义). */
  themeStyle: ThemeStyleId;
  /** Only used when themeStyle === "custom". */
  themePalette: ThemePaletteId;
  /** Used when themeStyle === "custom" && themePalette === "custom". */
  customScheme: ColorScheme;
  customAccent: string;
  customBg: string;
  fontSize: FontSizeId;
  rememberRecent: boolean;
  showCommitGraph: boolean;
  /** When false, block copy/cut inside the app. */
  allowCopy: boolean;
  /** Diff pane layout. */
  diffViewMode: "unified" | "split";
  useRepoCache: boolean;
  wallpaperPath: string;
  wallpaperKind: WallpaperKind;
  wallpaperLoadScrim: number;
  /** Welcome center card opacity percent (100 = fully opaque). Default 70. */
  welcomePanelOpacity: number;
  terminalWallpaperPath: string;
  /** Terminal only supports static image (or none). */
  terminalWallpaperKind: "none" | "image";
  terminalWallpaperScrim: number;
  releaseRepoOverride: string;
  /** Manual Gitee owner/repo for Release pane; empty = detect from remotes. */
  releaseGiteeRepoOverride: string;
  mirrorSyncMethod: "app" | "actions";
  /**
   * Mirror sync direction for「镜像同步」.
   * github-to-gitee: push GitHub, then sync Gitee
   * gitee-to-github: push Gitee, then sync GitHub
   */
  mirrorDirection: "github-to-gitee" | "gitee-to-github";
  locale: string;
  /** Enabled locale codes chosen from the built-in catalog. */
  enabledLocales: string[];
  githubMirrorId: string;
  githubMirrorCustom: string;
  hostsText: string;
  /** When true, Hosts are managed automatically (resolve + write). */
  hostsAuto: boolean;
  /** Feature permission switches (enforced in UI + backend). */
  permissions: FeaturePermissions;
  /** Right ExtraPane tab order (includes disabled tabs for stable restore). */
  extraPaneOrder: ExtraPaneId[];
  /** Which ExtraPane tabs are shown in the tab bar. */
  extraPaneEnabled: ExtraPaneEnabled;
  /** Default ExtraPane when opening a repo / app. */
  defaultExtraPane: ExtraPaneId;
}

export const DEFAULT_PREFS: AppPrefs = {
  themeStyle: DEFAULT_THEME_STYLE,
  themePalette: DEFAULT_THEME_PALETTE,
  customScheme: "light",
  customAccent: "#1a7a62",
  customBg: "#f2f5f3",
  fontSize: "normal",
  rememberRecent: true,
  showCommitGraph: true,
  allowCopy: true,
  diffViewMode: "unified",
  useRepoCache: true,
  wallpaperPath: "",
  wallpaperKind: "none",
  wallpaperLoadScrim: 22,
  welcomePanelOpacity: 70,
  terminalWallpaperPath: "",
  terminalWallpaperKind: "none",
  terminalWallpaperScrim: 55,
  releaseRepoOverride: "",
  releaseGiteeRepoOverride: "",
  mirrorSyncMethod: "app",
  mirrorDirection: "github-to-gitee",
  locale: "zh-CN",
  enabledLocales: ["zh-CN", "en"],
  githubMirrorId: "off",
  githubMirrorCustom: "",
  hostsText: "",
  hostsAuto: false,
  permissions: { ...DEFAULT_FEATURE_PERMISSIONS },
  extraPaneOrder: [...DEFAULT_EXTRA_PANE_ORDER],
  extraPaneEnabled: { ...DEFAULT_EXTRA_PANE_ENABLED },
  defaultExtraPane: "overview",
};

function clampPercent(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function parseWallpaperKind(value: unknown): WallpaperKind {
  return value === "image" || value === "video" ? value : "none";
}

function parseHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const v = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    const r = v[1]!;
    const g = v[2]!;
    const b = v[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function parseEnabledLocales(_value: unknown, _locale: string): string[] {
  // Only zh-CN / en are supported; always keep both available.
  return ["zh-CN", "en"];
}

function parseLocale(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "zh-CN";
  if (raw.toLowerCase() === "en" || raw.toLowerCase().startsWith("en-")) {
    return "en";
  }
  return "zh-CN";
}

export function loadCloneUrl(): string {
  try {
    return localStorage.getItem(CLONE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveCloneUrl(url: string) {
  try {
    localStorage.setItem(CLONE_KEY, url);
  } catch {
    // ignore
  }
}

function parseAppearanceTheme(parsed: Partial<AppPrefs> & { theme?: unknown }): {
  themeStyle: ThemeStyleId;
  themePalette: ThemePaletteId;
} {
  if (parsed.themeStyle != null || parsed.themePalette != null) {
    const themeStyle = normalizeThemeStyleId(parsed.themeStyle);
    const themePalette = isThemePaletteId(parsed.themePalette)
      ? parsed.themePalette
      : DEFAULT_THEME_PALETTE;
    return { themeStyle, themePalette };
  }
  return migrateLegacyTheme(parsed.theme);
}

export function loadPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) {
      return {
        ...DEFAULT_PREFS,
        enabledLocales: [...DEFAULT_PREFS.enabledLocales],
        permissions: { ...DEFAULT_FEATURE_PERMISSIONS },
        extraPaneOrder: [...DEFAULT_EXTRA_PANE_ORDER],
        extraPaneEnabled: { ...DEFAULT_EXTRA_PANE_ENABLED },
        defaultExtraPane: "overview",
      };
    }
    const parsed = JSON.parse(raw) as Partial<AppPrefs> & {
      customLocales?: unknown;
    };
    const locale = parseLocale(parsed.locale);
    const termKindRaw = parseWallpaperKind(parsed.terminalWallpaperKind);
    const terminalWallpaperKind: "none" | "image" =
      termKindRaw === "image" ? "image" : "none";
    const appearance = parseAppearanceTheme(parsed);
    return normalizeLoadedThemeWallpaper({
      themeStyle: appearance.themeStyle,
      themePalette: appearance.themePalette,
      customScheme: parsed.customScheme === "dark" ? "dark" : "light",
      customAccent: parseHexColor(
        parsed.customAccent,
        DEFAULT_PREFS.customAccent,
      ),
      customBg: parseHexColor(parsed.customBg, DEFAULT_PREFS.customBg),
      fontSize: parsed.fontSize === "large" ? "large" : "normal",
      rememberRecent: parsed.rememberRecent !== false,
      showCommitGraph: parsed.showCommitGraph !== false,
      allowCopy: parsed.allowCopy !== false,
      diffViewMode: parsed.diffViewMode === "split" ? "split" : "unified",
      useRepoCache: parsed.useRepoCache !== false,
      wallpaperPath:
        typeof parsed.wallpaperPath === "string" ? parsed.wallpaperPath : "",
      wallpaperKind: parseWallpaperKind(parsed.wallpaperKind),
      wallpaperLoadScrim: clampPercent(
        parsed.wallpaperLoadScrim,
        DEFAULT_PREFS.wallpaperLoadScrim,
      ),
      welcomePanelOpacity: clampPercent(
        parsed.welcomePanelOpacity,
        DEFAULT_PREFS.welcomePanelOpacity,
      ),
      terminalWallpaperPath:
        typeof parsed.terminalWallpaperPath === "string"
          ? parsed.terminalWallpaperPath
          : "",
      terminalWallpaperKind,
      terminalWallpaperScrim: clampPercent(
        parsed.terminalWallpaperScrim,
        DEFAULT_PREFS.terminalWallpaperScrim,
      ),
      releaseRepoOverride:
        typeof parsed.releaseRepoOverride === "string"
          ? parsed.releaseRepoOverride.trim()
          : "",
      releaseGiteeRepoOverride:
        typeof parsed.releaseGiteeRepoOverride === "string"
          ? parsed.releaseGiteeRepoOverride.trim()
          : "",
      mirrorSyncMethod:
        parsed.mirrorSyncMethod === "actions" ? "actions" : "app",
      mirrorDirection:
        parsed.mirrorDirection === "gitee-to-github"
          ? "gitee-to-github"
          : "github-to-gitee",
      locale,
      enabledLocales: parseEnabledLocales(
        parsed.enabledLocales ?? parsed.customLocales,
        locale,
      ),
      githubMirrorId:
        typeof parsed.githubMirrorId === "string" && parsed.githubMirrorId.trim()
          ? parsed.githubMirrorId.trim()
          : "off",
      githubMirrorCustom:
        typeof parsed.githubMirrorCustom === "string"
          ? parsed.githubMirrorCustom.trim()
          : "",
      hostsText: typeof parsed.hostsText === "string" ? parsed.hostsText : "",
      hostsAuto: parsed.hostsAuto === true,
      permissions: parseFeaturePermissions(parsed.permissions),
      ...(() => {
        const extraPaneEnabled = normalizeExtraPaneEnabled(
          parsed.extraPaneEnabled,
        );
        const extraPaneOrder = partitionExtraPaneOrder(
          normalizeExtraPaneOrder(parsed.extraPaneOrder),
          extraPaneEnabled,
        );
        const defaultExtraPane = normalizeDefaultExtraPane(
          parsed.defaultExtraPane,
          extraPaneEnabled,
          extraPaneOrder,
        );
        return { extraPaneOrder, extraPaneEnabled, defaultExtraPane };
      })(),
    });
  } catch {
    return {
      ...DEFAULT_PREFS,
      enabledLocales: [...DEFAULT_PREFS.enabledLocales],
      permissions: { ...DEFAULT_FEATURE_PERMISSIONS },
      extraPaneOrder: [...DEFAULT_EXTRA_PANE_ORDER],
      extraPaneEnabled: { ...DEFAULT_EXTRA_PANE_ENABLED },
      defaultExtraPane: "overview",
    };
  }
}

export function savePrefs(prefs: AppPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function prefsHaveWallpaper(
  prefs: Pick<
    AppPrefs,
    | "wallpaperKind"
    | "wallpaperPath"
    | "terminalWallpaperKind"
    | "terminalWallpaperPath"
  >,
): boolean {
  const load =
    prefs.wallpaperKind !== "none" &&
    Boolean(prefs.wallpaperPath) &&
    !prefs.wallpaperPath.startsWith("builtin:");
  const term =
    prefs.terminalWallpaperKind !== "none" &&
    Boolean(prefs.terminalWallpaperPath) &&
    !prefs.terminalWallpaperPath.startsWith("builtin:");
  return load || term;
}

function patchSetsWallpaper(patch: Partial<AppPrefs>): boolean {
  if (patch.wallpaperKind != null && patch.wallpaperKind !== "none") return true;
  if (
    typeof patch.wallpaperPath === "string" &&
    patch.wallpaperPath.length > 0 &&
    !patch.wallpaperPath.startsWith("builtin:")
  ) {
    return true;
  }
  if (
    patch.terminalWallpaperKind != null &&
    patch.terminalWallpaperKind !== "none"
  ) {
    return true;
  }
  if (
    typeof patch.terminalWallpaperPath === "string" &&
    patch.terminalWallpaperPath.length > 0 &&
    !patch.terminalWallpaperPath.startsWith("builtin:")
  ) {
    return true;
  }
  return false;
}

export type CustomThemeCache = {
  themePalette: ThemePaletteId;
  customScheme: ColorScheme;
  customAccent: string;
  customBg: string;
  wallpaperPath: string;
  wallpaperKind: WallpaperKind;
  wallpaperLoadScrim: number;
  welcomePanelOpacity: number;
  terminalWallpaperPath: string;
  terminalWallpaperKind: "none" | "image";
  terminalWallpaperScrim: number;
};

export function captureCustomThemeCache(prefs: AppPrefs): CustomThemeCache {
  return {
    themePalette: prefs.themePalette,
    customScheme: prefs.customScheme,
    customAccent: prefs.customAccent,
    customBg: prefs.customBg,
    wallpaperPath: prefs.wallpaperPath,
    wallpaperKind: prefs.wallpaperKind,
    wallpaperLoadScrim: prefs.wallpaperLoadScrim,
    welcomePanelOpacity: prefs.welcomePanelOpacity,
    terminalWallpaperPath: prefs.terminalWallpaperPath,
    terminalWallpaperKind: prefs.terminalWallpaperKind,
    terminalWallpaperScrim: prefs.terminalWallpaperScrim,
  };
}

export function loadCustomThemeCache(): CustomThemeCache | null {
  try {
    const raw = localStorage.getItem(CUSTOM_THEME_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomThemeCache>;
    const termKindRaw = parseWallpaperKind(parsed.terminalWallpaperKind);
    return {
      themePalette: isThemePaletteId(parsed.themePalette)
        ? parsed.themePalette
        : DEFAULT_THEME_PALETTE,
      customScheme: parsed.customScheme === "dark" ? "dark" : "light",
      customAccent: parseHexColor(
        parsed.customAccent,
        DEFAULT_PREFS.customAccent,
      ),
      customBg: parseHexColor(parsed.customBg, DEFAULT_PREFS.customBg),
      wallpaperPath:
        typeof parsed.wallpaperPath === "string" ? parsed.wallpaperPath : "",
      wallpaperKind: parseWallpaperKind(parsed.wallpaperKind),
      wallpaperLoadScrim: clampPercent(
        parsed.wallpaperLoadScrim,
        DEFAULT_PREFS.wallpaperLoadScrim,
      ),
      welcomePanelOpacity: clampPercent(
        parsed.welcomePanelOpacity,
        DEFAULT_PREFS.welcomePanelOpacity,
      ),
      terminalWallpaperPath:
        typeof parsed.terminalWallpaperPath === "string"
          ? parsed.terminalWallpaperPath
          : "",
      terminalWallpaperKind: termKindRaw === "image" ? "image" : "none",
      terminalWallpaperScrim: clampPercent(
        parsed.terminalWallpaperScrim,
        DEFAULT_PREFS.terminalWallpaperScrim,
      ),
    };
  } catch {
    return null;
  }
}

export function saveCustomThemeCache(cache: CustomThemeCache) {
  try {
    localStorage.setItem(CUSTOM_THEME_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore
  }
}

/**
 * Wallpaper / custom colors stay in prefs across theme switches.
 * Presets simply ignore them (see wallpaperUrl / resolveThemeTokens).
 * A separate snapshot still backs restore if fields were ever cleared.
 */
export function reconcileThemeWallpaper(
  merged: AppPrefs,
  patch: Partial<AppPrefs>,
  prev: AppPrefs,
): {
  prefs: AppPrefs;
  switchedToCustom: boolean;
  restoredCustom: boolean;
} {
  let prefs = merged;
  let switchedToCustom = false;
  let restoredCustom = false;

  if (patchSetsWallpaper(patch) && prefs.themeStyle !== "custom") {
    prefs = { ...prefs, themeStyle: "custom" };
    switchedToCustom = true;
  }

  const switchingToCustom =
    patch.themeStyle === "custom" && prev.themeStyle !== "custom";
  const switchingToPreset =
    patch.themeStyle != null &&
    patch.themeStyle !== "custom" &&
    isLockedTheme(patch.themeStyle) &&
    prev.themeStyle === "custom";

  if (switchingToPreset) {
    // Snapshot from pre-patch Custom state (palette may already be overwritten in merged).
    saveCustomThemeCache(captureCustomThemeCache(prev));
  }

  if (switchingToCustom) {
    const cache = loadCustomThemeCache();
    // Prefer live prefs wallpaper; fill gaps from snapshot (palette / colors / paths).
    if (cache) {
      const needsWallpaper =
        !prefsHaveWallpaper(prefs) && prefsHaveWallpaper(cache);
      const needsPalette =
        patch.themePalette == null &&
        (prefs.themePalette !== cache.themePalette ||
          prefs.customAccent !== cache.customAccent ||
          prefs.customBg !== cache.customBg ||
          prefs.customScheme !== cache.customScheme);
      if (needsWallpaper || needsPalette) {
        prefs = {
          ...prefs,
          themePalette: needsPalette ? cache.themePalette : prefs.themePalette,
          customScheme: needsPalette ? cache.customScheme : prefs.customScheme,
          customAccent: needsPalette ? cache.customAccent : prefs.customAccent,
          customBg: needsPalette ? cache.customBg : prefs.customBg,
          wallpaperPath: needsWallpaper
            ? cache.wallpaperPath
            : prefs.wallpaperPath,
          wallpaperKind: needsWallpaper
            ? cache.wallpaperKind
            : prefs.wallpaperKind,
          wallpaperLoadScrim: needsWallpaper
            ? cache.wallpaperLoadScrim
            : prefs.wallpaperLoadScrim,
          welcomePanelOpacity: needsWallpaper
            ? cache.welcomePanelOpacity
            : prefs.welcomePanelOpacity,
          terminalWallpaperPath: needsWallpaper
            ? cache.terminalWallpaperPath
            : prefs.terminalWallpaperPath,
          terminalWallpaperKind: needsWallpaper
            ? cache.terminalWallpaperKind
            : prefs.terminalWallpaperKind,
          terminalWallpaperScrim: needsWallpaper
            ? cache.terminalWallpaperScrim
            : prefs.terminalWallpaperScrim,
        };
        restoredCustom = true;
      }
    }
  }

  // Keep snapshot aligned with Custom prefs. Also sync wallpaper fields when
  // they change while a preset is active (clear must not resurrect old paths).
  if (prefs.themeStyle === "custom") {
    saveCustomThemeCache(captureCustomThemeCache(prefs));
  } else if (
    patch.wallpaperKind != null ||
    patch.wallpaperPath != null ||
    patch.terminalWallpaperKind != null ||
    patch.terminalWallpaperPath != null ||
    patch.wallpaperLoadScrim != null ||
    patch.welcomePanelOpacity != null ||
    patch.terminalWallpaperScrim != null
  ) {
    const base = loadCustomThemeCache() ?? captureCustomThemeCache(prefs);
    saveCustomThemeCache({
      ...base,
      wallpaperPath: prefs.wallpaperPath,
      wallpaperKind: prefs.wallpaperKind,
      wallpaperLoadScrim: prefs.wallpaperLoadScrim,
      welcomePanelOpacity: prefs.welcomePanelOpacity,
      terminalWallpaperPath: prefs.terminalWallpaperPath,
      terminalWallpaperKind: prefs.terminalWallpaperKind,
      terminalWallpaperScrim: prefs.terminalWallpaperScrim,
    });
  }

  return { prefs, switchedToCustom, restoredCustom };
}

/** Wallpaper may remain under a preset; do not force Custom — presets just hide it. */
export function normalizeLoadedThemeWallpaper(prefs: AppPrefs): AppPrefs {
  if (prefs.themeStyle === "custom") {
    saveCustomThemeCache(captureCustomThemeCache(prefs));
  } else if (!loadCustomThemeCache() && prefsHaveWallpaper(prefs)) {
    // Migrate: stash wallpaper so a later Custom switch can restore colors/paths.
    saveCustomThemeCache(captureCustomThemeCache(prefs));
  }
  return prefs;
}

export function applyPrefsToDocument(prefs: AppPrefs) {
  const root = document.documentElement;
  const tokens = resolveThemeTokens(prefs);
  root.dataset.themeStyle = prefs.themeStyle;
  root.dataset.themePalette = isLockedTheme(prefs.themeStyle)
    ? "locked"
    : prefs.themePalette;
  root.dataset.theme = isLockedTheme(prefs.themeStyle)
    ? prefs.themeStyle
    : `${prefs.themeStyle}-${prefs.themePalette}`;
  root.dataset.scheme = tokens.scheme;
  root.dataset.fontSize = prefs.fontSize;
  root.lang = prefs.locale || "zh-CN";
  root.style.setProperty(
    "--wallpaper-load-scrim",
    String(clampPercent(prefs.wallpaperLoadScrim, 22) / 100),
  );
  root.style.setProperty(
    "--welcome-panel-opacity",
    String(clampPercent(prefs.welcomePanelOpacity, 70) / 100),
  );
  root.style.setProperty(
    "--terminal-wallpaper-scrim",
    String(clampPercent(prefs.terminalWallpaperScrim, 55) / 100),
  );

  root.style.setProperty("--bg", tokens.bg);
  root.style.setProperty("--panel", tokens.panel);
  root.style.setProperty("--surface", tokens.surface);
  root.style.setProperty("--line", tokens.line);
  root.style.setProperty("--text", tokens.text);
  root.style.setProperty("--muted", tokens.muted);
  root.style.setProperty("--accent", tokens.accent);
  root.style.setProperty("--accent-hover", tokens.accentHover);
  root.style.setProperty("--danger", tokens.danger);
  root.style.setProperty("--add", tokens.add);
  root.style.setProperty("--del", tokens.del);
  root.style.setProperty("--hunk", tokens.hunk);
  root.style.setProperty("--tab-bg", tokens.tabBg);
  root.style.setProperty("--control-bg", tokens.controlBg);
  root.style.setProperty("--header-bg", tokens.headerBg);
  root.style.setProperty("--btn-bg", tokens.btnBg);
  root.style.setProperty("--btn-hover-border", tokens.btnHoverBorder);

  // Asset-backed preset themes: keep CSS vars fresh for HMR/cache.
  if (isSkinnedTheme(prefs.themeStyle)) {
    const skin = (file: string) =>
      `url("${themeAssetUrl(prefs.themeStyle, file)}")`;
    root.style.setProperty("--skin-bg", skin("bg.png"));
    root.style.setProperty("--skin-card", skin("card-lg.png"));
    root.style.setProperty("--skin-card-sm", skin("card-sm.png"));
    root.style.setProperty("--skin-panel", skin("panel.png"));
    root.style.setProperty("--skin-parchment", skin("parchment.png"));
    root.style.setProperty("--skin-btn", skin("btn.png"));
    root.style.setProperty("--skin-btn-wide", skin("btn-wide.png"));
    // Legacy fantasy aliases used by older CSS selectors.
    root.style.setProperty("--fantasy-bg", skin("bg.png"));
    root.style.setProperty("--fantasy-frame-glass", skin("panel.png"));
    root.style.setProperty("--fantasy-frame-parchment", skin("parchment.png"));
    root.style.setProperty("--fantasy-btn", skin("btn.png"));
    root.style.setProperty("--tech-btn", skin("btn.png"));
  } else {
    for (const key of [
      "--skin-bg",
      "--skin-card",
      "--skin-card-sm",
      "--skin-panel",
      "--skin-parchment",
      "--skin-btn",
      "--skin-btn-wide",
      "--fantasy-bg",
      "--fantasy-frame-glass",
      "--fantasy-frame-parchment",
      "--fantasy-btn",
      "--fantasy-frame-crystal",
      "--tech-btn",
    ]) {
      root.style.removeProperty(key);
    }
  }

  applyThemeFx(prefs.themeStyle);
  installCopyGuard();
  setCopyAllowed(prefs.allowCopy !== false);
}

export function resolveGithubMirrorPrefix(prefs: AppPrefs): string {
  if (prefs.githubMirrorId === "custom") {
    return prefs.githubMirrorCustom.trim();
  }
  if (prefs.githubMirrorId === "ghproxy") return "https://ghproxy.net/";
  if (prefs.githubMirrorId === "ghproxy-mirror")
    return "https://mirror.ghproxy.com/";
  if (prefs.githubMirrorId === "gitclone") return "https://gitclone.com/";
  return "";
}

/** Clear all gittool.* keys in localStorage (prefs, recent, cache, …). */
export function clearAllLocalAppData() {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith("gittool.")) keys.push(k);
  }
  for (const k of keys) localStorage.removeItem(k);
}

export function loadOpenRepos(): string[] {
  try {
    const raw = localStorage.getItem(TABS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string").slice(0, 12);
  } catch {
    return [];
  }
}

export function saveOpenRepos(paths: string[]) {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify(paths.slice(0, 12)));
  } catch {
    // ignore
  }
}
