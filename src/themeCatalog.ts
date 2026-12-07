/** Appearance: locked theme packs + one custom style with free palettes. */

export type ColorScheme = "light" | "dark";
export type ThemePaletteId = "a" | "b" | "c" | "d" | "e" | "f" | "custom";

export type ThemeStyleId =
  | "qingzhi"
  | "tech"
  | "inkwash"
  | "cyberpunk"
  | "skeuo"
  | "fantasy"
  | "custom";

export type ThemeTokens = {
  scheme: ColorScheme;
  bg: string;
  panel: string;
  surface: string;
  line: string;
  text: string;
  muted: string;
  accent: string;
  accentHover: string;
  danger: string;
  add: string;
  del: string;
  hunk: string;
  tabBg: string;
  controlBg: string;
  headerBg: string;
  btnBg: string;
  btnHoverBorder: string;
};

export type ThemePaletteDef = {
  id: Exclude<ThemePaletteId, "custom">;
  label: string;
  tokens: ThemeTokens;
};

type LockedThemeStyleDef = {
  id: Exclude<ThemeStyleId, "custom">;
  label: string;
  blurb: string;
  locked: true;
  tokens: ThemeTokens;
};

type CustomThemeStyleDef = {
  id: "custom";
  label: string;
  blurb: string;
  locked: false;
  palettes: ThemePaletteDef[];
};

export type ThemeStyleDef = LockedThemeStyleDef | CustomThemeStyleDef;

function t(partial: ThemeTokens): ThemeTokens {
  return partial;
}

/** 青枝 — default product look, locked. */
const QINGZHI: LockedThemeStyleDef = {
  id: "qingzhi",
  label: "青枝",
  blurb: "清透纸感 · 无特效，专注内容",
  locked: true,
  tokens: t({
    scheme: "light",
    bg: "#eef3f1",
    panel: "#f7fbf9",
    surface: "#e8efec",
    line: "#c9d6d1",
    text: "#15241f",
    muted: "#5a6f67",
    accent: "#1a7a62",
    accentHover: "#146350",
    danger: "#b42318",
    add: "#1a7a62",
    del: "#b42318",
    hunk: "#2f6f8f",
    tabBg: "#e2ebe7",
    controlBg: "#ffffff",
    headerBg: "#e2ebe7",
    btnBg: "#ffffff",
    btnHoverBorder: "#9bb0a8",
  }),
};

/** 科技感 — soft holographic HUD, cold cyan, not overexposed. */
const TECH: LockedThemeStyleDef = {
  id: "tech",
  label: "科技感",
  blurb: "冷青全息 · 细网格扫描 · 半透发光面板",
  locked: true,
  tokens: t({
    scheme: "dark",
    bg: "#0a1420",
    panel: "#122033",
    surface: "#0e1a2a",
    line: "#2a4258",
    text: "#d7eaf8",
    muted: "#7f9bb0",
    accent: "#5ec8f0",
    accentHover: "#4ab6de",
    danger: "#e57373",
    add: "#5dcea0",
    del: "#e57373",
    hunk: "#8ec5ff",
    tabBg: "#152536",
    controlBg: "#0c1826",
    headerBg: "#152536",
    btnBg: "#152536",
    btnHoverBorder: "#3d5f78",
  }),
};

/** 水墨画 — rice paper, ink cyan lines, vermilion accent. */
const INKWASH: LockedThemeStyleDef = {
  id: "inkwash",
  label: "水墨画",
  blurb: "宣纸留白 · 淡墨晕染 · 朱砂点缀",
  locked: true,
  tokens: t({
    scheme: "light",
    bg: "#f4f1ea",
    panel: "#fbf9f4",
    surface: "#efebe3",
    line: "#c5d0c8",
    text: "#2a2e2c",
    muted: "#6e7a74",
    accent: "#b5453a",
    accentHover: "#9a3a31",
    danger: "#b5453a",
    add: "#5a7a66",
    del: "#b5453a",
    hunk: "#5f6e78",
    tabBg: "#ebe6dc",
    controlBg: "#fffcf7",
    headerBg: "#ebe6dc",
    btnBg: "#fffcf7",
    btnHoverBorder: "#a8b5ad",
  }),
};

/** 赛博朋克 — dark + magenta/cyan neon, controlled. */
const CYBERPUNK: LockedThemeStyleDef = {
  id: "cyberpunk",
  label: "赛博朋克",
  blurb: "青品霓虹 · 轻故障噪点 · 发光边框",
  locked: true,
  tokens: t({
    scheme: "dark",
    bg: "#0b0b14",
    panel: "#141422",
    surface: "#10101c",
    line: "#322a48",
    text: "#e6f4ff",
    muted: "#8a90b0",
    accent: "#2de2ff",
    accentHover: "#18c8e6",
    danger: "#ff3d9a",
    add: "#00e8a0",
    del: "#ff3d9a",
    hunk: "#b388ff",
    tabBg: "#181828",
    controlBg: "#0c0c16",
    headerBg: "#181828",
    btnBg: "#181828",
    btnHoverBorder: "#4e3f6e",
  }),
};

/** 极简拟物 — Morandi soft cyan, frosted, eye-friendly. */
const SKEUO: LockedThemeStyleDef = {
  id: "skeuo",
  label: "极简拟物",
  blurb: "莫兰迪浅青 · 磨砂圆角 · 柔阴影",
  locked: true,
  tokens: t({
    scheme: "light",
    bg: "#e6ecea",
    panel: "#f2f5f3",
    surface: "#dde5e2",
    line: "#c7d2cd",
    text: "#2c3834",
    muted: "#6a7872",
    accent: "#5a8f7b",
    accentHover: "#4a7a68",
    danger: "#b54a42",
    add: "#5a8f7b",
    del: "#b54a42",
    hunk: "#5a7a8c",
    tabBg: "#dce5e1",
    controlBg: "#f7faf8",
    headerBg: "#dce5e1",
    btnBg: "#f7faf8",
    btnHoverBorder: "#a3b5ad",
  }),
};

/** 奇幻魔法 — cosmic glass, crystal charts, parchment relics. */
const FANTASY: LockedThemeStyleDef = {
  id: "fantasy",
  label: "奇幻魔法",
  blurb: "星云璃光 · 水晶柱图 · 羊皮符文",
  locked: true,
  tokens: t({
    scheme: "dark",
    bg: "#0a1426",
    panel: "#121c36",
    surface: "#0e1730",
    line: "#2f3f66",
    text: "#e8f0ff",
    muted: "#8e9bc4",
    accent: "#4fd1c5",
    accentHover: "#3db8ad",
    danger: "#ff6b9d",
    add: "#5ee4b5",
    del: "#ff6b9d",
    hunk: "#e0c097",
    tabBg: "#152040",
    controlBg: "#0b1224",
    headerBg: "#152040",
    btnBg: "#152040",
    btnHoverBorder: "#4a5d88",
  }),
};

/** 自定义 — plain FX; free palettes + color studio. */
const CUSTOM: CustomThemeStyleDef = {
  id: "custom",
  label: "自定义",
  blurb: "无花活特效 · 自选预设或完全自定义配色",
  locked: false,
  palettes: [
    {
      id: "a",
      label: "浅青",
      tokens: t({
        scheme: "light",
        bg: "#eef3f1",
        panel: "#f7fbf9",
        surface: "#e8efec",
        line: "#c9d6d1",
        text: "#15241f",
        muted: "#5a6f67",
        accent: "#1a7a62",
        accentHover: "#146350",
        danger: "#b42318",
        add: "#1a7a62",
        del: "#b42318",
        hunk: "#2f6f8f",
        tabBg: "#e2ebe7",
        controlBg: "#ffffff",
        headerBg: "#e2ebe7",
        btnBg: "#ffffff",
        btnHoverBorder: "#9bb0a8",
      }),
    },
    {
      id: "b",
      label: "夜航",
      tokens: t({
        scheme: "dark",
        bg: "#0c121c",
        panel: "#141c2a",
        surface: "#111926",
        line: "#273247",
        text: "#e6eef8",
        muted: "#8a98ad",
        accent: "#5eb0ff",
        accentHover: "#4a9ae8",
        danger: "#f07178",
        add: "#5dcea0",
        del: "#f07178",
        hunk: "#8ec5ff",
        tabBg: "#1a2436",
        controlBg: "#0f1622",
        headerBg: "#1a2436",
        btnBg: "#1a2436",
        btnHoverBorder: "#3d516e",
      }),
    },
    {
      id: "c",
      label: "素墨",
      tokens: t({
        scheme: "light",
        bg: "#f3f2ef",
        panel: "#faf9f6",
        surface: "#eceae5",
        line: "#d2cfc7",
        text: "#1c1b19",
        muted: "#6e6a63",
        accent: "#3a3a38",
        accentHover: "#2a2a28",
        danger: "#a33b32",
        add: "#4a6b52",
        del: "#a33b32",
        hunk: "#5a6470",
        tabBg: "#e7e5df",
        controlBg: "#ffffff",
        headerBg: "#e7e5df",
        btnBg: "#ffffff",
        btnHoverBorder: "#b0aba2",
      }),
    },
    {
      id: "d",
      label: "暖沙",
      tokens: t({
        scheme: "light",
        bg: "#f4efe6",
        panel: "#fbf7f0",
        surface: "#ebe4d8",
        line: "#d7cdb8",
        text: "#2a241c",
        muted: "#7a7163",
        accent: "#8a6a3e",
        accentHover: "#735732",
        danger: "#b42318",
        add: "#5f7d4e",
        del: "#b42318",
        hunk: "#6a7f8f",
        tabBg: "#e8dfd0",
        controlBg: "#fffcf7",
        headerBg: "#e8dfd0",
        btnBg: "#fffcf7",
        btnHoverBorder: "#b9ad96",
      }),
    },
    {
      id: "e",
      label: "雾紫",
      tokens: t({
        scheme: "dark",
        bg: "#14101c",
        panel: "#1d1728",
        surface: "#181322",
        line: "#352a48",
        text: "#efe8ff",
        muted: "#a090bc",
        accent: "#8e7dff",
        accentHover: "#7666e8",
        danger: "#ff7aa2",
        add: "#62d6a8",
        del: "#ff7aa2",
        hunk: "#7eb6ff",
        tabBg: "#251e34",
        controlBg: "#100c18",
        headerBg: "#251e34",
        btnBg: "#251e34",
        btnHoverBorder: "#4a3d66",
      }),
    },
    {
      id: "f",
      label: "叶绿",
      tokens: t({
        scheme: "light",
        bg: "#e9f0e8",
        panel: "#f5faf4",
        surface: "#e4eee3",
        line: "#c5d4c4",
        text: "#1c2e1f",
        muted: "#5b6e5c",
        accent: "#3d8b5a",
        accentHover: "#327349",
        danger: "#b42318",
        add: "#3d8b5a",
        del: "#b42318",
        hunk: "#3d6e8c",
        tabBg: "#dce8db",
        controlBg: "#ffffff",
        headerBg: "#dce8db",
        btnBg: "#ffffff",
        btnHoverBorder: "#9bb39a",
      }),
    },
  ],
};

export const THEME_STYLES: ThemeStyleDef[] = [
  QINGZHI,
  TECH,
  INKWASH,
  CYBERPUNK,
  SKEUO,
  FANTASY,
  CUSTOM,
];

export const DEFAULT_THEME_STYLE: ThemeStyleId = "qingzhi";
export const DEFAULT_THEME_PALETTE: ThemePaletteId = "a";

const STYLE_IDS = new Set<string>(THEME_STYLES.map((s) => s.id));
const PALETTE_IDS = new Set<string>(["a", "b", "c", "d", "e", "f", "custom"]);
const REMOVED_STYLES = new Set(["xuan", "aurora", "kiln"]);

export function isThemeStyleId(value: unknown): value is ThemeStyleId {
  return typeof value === "string" && STYLE_IDS.has(value);
}

export function isThemePaletteId(value: unknown): value is ThemePaletteId {
  return typeof value === "string" && PALETTE_IDS.has(value);
}

/** Normalize prefs style id (drop removed themes). */
export function normalizeThemeStyleId(raw: unknown): ThemeStyleId {
  if (typeof raw === "string" && REMOVED_STYLES.has(raw)) {
    return DEFAULT_THEME_STYLE;
  }
  if (isThemeStyleId(raw)) return raw;
  return DEFAULT_THEME_STYLE;
}

export function getThemeStyle(id: ThemeStyleId): ThemeStyleDef {
  return THEME_STYLES.find((s) => s.id === id) ?? QINGZHI;
}

export function isLockedTheme(id: ThemeStyleId): boolean {
  return getThemeStyle(id).locked;
}

/** Preview tokens for theme cards / chips. */
export function getThemePreviewTokens(style: ThemeStyleDef): ThemeTokens {
  if (style.locked) return style.tokens;
  return style.palettes[0]?.tokens ?? QINGZHI.tokens;
}

export function getPaletteTokens(
  styleId: ThemeStyleId,
  paletteId: Exclude<ThemePaletteId, "custom">,
): ThemeTokens {
  const style = getThemeStyle(styleId);
  if (style.locked) return style.tokens;
  return (
    style.palettes.find((p) => p.id === paletteId)?.tokens ??
    style.palettes[0].tokens
  );
}

/** Map legacy flat theme ids → style + palette. */
export function migrateLegacyTheme(raw: unknown): {
  themeStyle: ThemeStyleId;
  themePalette: ThemePaletteId;
} {
  if (raw === "custom") {
    return { themeStyle: "custom", themePalette: "custom" };
  }
  const map: Record<
    string,
    { themeStyle: ThemeStyleId; themePalette: ThemePaletteId }
  > = {
    ink: { themeStyle: "qingzhi", themePalette: "a" },
    bamboo: { themeStyle: "qingzhi", themePalette: "a" },
    tide: { themeStyle: "qingzhi", themePalette: "a" },
    mist: { themeStyle: "inkwash", themePalette: "a" },
    night: { themeStyle: "tech", themePalette: "a" },
    ember: { themeStyle: "qingzhi", themePalette: "a" },
    light: { themeStyle: "qingzhi", themePalette: "a" },
    dark: { themeStyle: "tech", themePalette: "a" },
    forest: { themeStyle: "qingzhi", themePalette: "a" },
    nord: { themeStyle: "tech", themePalette: "a" },
    solar: { themeStyle: "inkwash", themePalette: "a" },
    tokyo: { themeStyle: "cyberpunk", themePalette: "a" },
    mocha: { themeStyle: "custom", themePalette: "d" },
    xuan: { themeStyle: "qingzhi", themePalette: "a" },
    aurora: { themeStyle: "qingzhi", themePalette: "a" },
    kiln: { themeStyle: "qingzhi", themePalette: "a" },
  };
  if (typeof raw === "string" && map[raw]) return map[raw]!;
  return {
    themeStyle: DEFAULT_THEME_STYLE,
    themePalette: DEFAULT_THEME_PALETTE,
  };
}

export function resolveThemeTokens(opts: {
  themeStyle: ThemeStyleId;
  themePalette: ThemePaletteId;
  customScheme: ColorScheme;
  customAccent: string;
  customBg: string;
}): ThemeTokens {
  const style = getThemeStyle(opts.themeStyle);
  if (style.locked) {
    return style.tokens;
  }

  if (opts.themePalette !== "custom") {
    return getPaletteTokens("custom", opts.themePalette);
  }

  const dark = opts.customScheme === "dark";
  const accent = opts.customAccent || "#1a7a62";
  const bg = opts.customBg || (dark ? "#0c121c" : "#f2f5f3");
  const shade = (hex: string, amount: number): string => {
    const n = hex.replace("#", "");
    if (n.length !== 6) return hex;
    const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
    const r = clamp(parseInt(n.slice(0, 2), 16) + amount);
    const g = clamp(parseInt(n.slice(2, 4), 16) + amount);
    const b = clamp(parseInt(n.slice(4, 6), 16) + amount);
    return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
  };
  return {
    scheme: opts.customScheme,
    bg,
    panel: shade(bg, dark ? 14 : 10),
    surface: shade(bg, dark ? 8 : 6),
    line: shade(bg, dark ? 36 : -28),
    text: dark ? "#e8eef4" : "#1a1f24",
    muted: dark ? "#8b97a8" : "#5c6570",
    accent,
    accentHover: shade(accent, dark ? 18 : -18),
    danger: dark ? "#ef7f7f" : "#b42318",
    add: accent,
    del: dark ? "#ef7f7f" : "#b42318",
    hunk: accent,
    tabBg: shade(bg, dark ? 18 : -6),
    controlBg: shade(bg, dark ? -8 : 14),
    headerBg: shade(bg, dark ? 18 : -6),
    btnBg: shade(bg, dark ? 18 : 14),
    btnHoverBorder: dark ? "#4a5a72" : "#9aa3ad",
  };
}
