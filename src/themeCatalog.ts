/** Appearance: style families × palettes (3 each) + custom. */

export type ColorScheme = "light" | "dark";
export type ThemePaletteId = "a" | "b" | "c" | "custom";

export type ThemeStyleId =
  | "qingzhi"
  | "inkwash"
  | "tech"
  | "xuan"
  | "aurora"
  | "kiln";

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

export type ThemeStyleDef = {
  id: ThemeStyleId;
  label: string;
  blurb: string;
  palettes: [ThemePaletteDef, ThemePaletteDef, ThemePaletteDef];
};

function t(partial: ThemeTokens): ThemeTokens {
  return partial;
}

/** 青枝 — current product look: cool paper + living teal. */
const QINGZHI: ThemeStyleDef = {
  id: "qingzhi",
  label: "青枝",
  blurb: "清透纸感 · 无特效，专注内容",
  palettes: [
    {
      id: "a",
      label: "青砚",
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
      label: "竹青",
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
    {
      id: "c",
      label: "夜枝",
      tokens: t({
        scheme: "dark",
        bg: "#0e1718",
        panel: "#152122",
        surface: "#121c1d",
        line: "#2a3c3e",
        text: "#e5f2f0",
        muted: "#87a09c",
        accent: "#3db8a0",
        accentHover: "#32a08b",
        danger: "#ef7a7a",
        add: "#3db8a0",
        del: "#ef7a7a",
        hunk: "#5ec4d6",
        tabBg: "#1a292a",
        controlBg: "#0c1415",
        headerBg: "#1a292a",
        btnBg: "#1a292a",
        btnHoverBorder: "#3d5557",
      }),
    },
  ],
};

/** 水墨 — calligraphy grayscale with restrained accents. */
const INKWASH: ThemeStyleDef = {
  id: "inkwash",
  label: "水墨",
  blurb: "纸纹留白 · 墨晕洇染与颗粒质感",
  palettes: [
    {
      id: "a",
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
      id: "b",
      label: "淡墨",
      tokens: t({
        scheme: "light",
        bg: "#eef0f3",
        panel: "#f8f9fb",
        surface: "#e8ebf0",
        line: "#cfd5de",
        text: "#1c232c",
        muted: "#66707e",
        accent: "#5b6b7c",
        accentHover: "#4a5867",
        danger: "#b42318",
        add: "#3d8b6e",
        del: "#b42318",
        hunk: "#4f7cac",
        tabBg: "#e4e8ee",
        controlBg: "#ffffff",
        headerBg: "#e4e8ee",
        btnBg: "#ffffff",
        btnHoverBorder: "#a8b2c0",
      }),
    },
    {
      id: "c",
      label: "浓墨",
      tokens: t({
        scheme: "dark",
        bg: "#121314",
        panel: "#1a1c1e",
        surface: "#161719",
        line: "#2e3236",
        text: "#eceae6",
        muted: "#939089",
        accent: "#c8c2b6",
        accentHover: "#ddd6c8",
        danger: "#e07a72",
        add: "#7ea88a",
        del: "#e07a72",
        hunk: "#8fa0b0",
        tabBg: "#222527",
        controlBg: "#0e0f10",
        headerBg: "#222527",
        btnBg: "#222527",
        btnHoverBorder: "#4a4e53",
      }),
    },
  ],
};

/** 科技 — precision panels, cool luminescence. */
const TECH: ThemeStyleDef = {
  id: "tech",
  label: "科技",
  blurb: "网格扫描 · HUD 描边与冷光脉冲",
  palettes: [
    {
      id: "a",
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
      id: "b",
      label: "电路",
      tokens: t({
        scheme: "dark",
        bg: "#0a1210",
        panel: "#101c19",
        surface: "#0d1714",
        line: "#1f3530",
        text: "#dff7ef",
        muted: "#7eaba0",
        accent: "#2ee6a8",
        accentHover: "#24c992",
        danger: "#ff6b7a",
        add: "#2ee6a8",
        del: "#ff6b7a",
        hunk: "#5ad4ff",
        tabBg: "#152622",
        controlBg: "#08110e",
        headerBg: "#152622",
        btnBg: "#152622",
        btnHoverBorder: "#2f564c",
      }),
    },
    {
      id: "c",
      label: "霓虹",
      tokens: t({
        scheme: "dark",
        bg: "#120e1a",
        panel: "#1a1426",
        surface: "#15101f",
        line: "#322648",
        text: "#f0e9ff",
        muted: "#9b8fb8",
        accent: "#b388ff",
        accentHover: "#9d6ff0",
        danger: "#ff6b9d",
        add: "#6dffb0",
        del: "#ff6b9d",
        hunk: "#7ec8ff",
        tabBg: "#221a33",
        controlBg: "#0e0a16",
        headerBg: "#221a33",
        btnBg: "#221a33",
        btnHoverBorder: "#4a3a6a",
      }),
    },
  ],
};

/** 宣纸 — warm literary paper. */
const XUAN: ThemeStyleDef = {
  id: "xuan",
  label: "宣纸",
  blurb: "纤维宣纸 · 暖光晕影与柔边",
  palettes: [
    {
      id: "a",
      label: "米宣",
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
      id: "b",
      label: "藤黄",
      tokens: t({
        scheme: "light",
        bg: "#f6f1e3",
        panel: "#fcf8ee",
        surface: "#efe7d4",
        line: "#ddd0b0",
        text: "#2c2618",
        muted: "#7d7358",
        accent: "#c49a2a",
        accentHover: "#a88220",
        danger: "#b42318",
        add: "#6a8f4e",
        del: "#b42318",
        hunk: "#6e8aa0",
        tabBg: "#ebe1c8",
        controlBg: "#fffdf6",
        headerBg: "#ebe1c8",
        btnBg: "#fffdf6",
        btnHoverBorder: "#c4b48a",
      }),
    },
    {
      id: "c",
      label: "松烟",
      tokens: t({
        scheme: "dark",
        bg: "#1a1713",
        panel: "#242019",
        surface: "#1e1b16",
        line: "#3c352b",
        text: "#f0e8da",
        muted: "#a89a84",
        accent: "#d2b48c",
        accentHover: "#c0a070",
        danger: "#e07a72",
        add: "#8faf78",
        del: "#e07a72",
        hunk: "#8eb0c0",
        tabBg: "#2e2921",
        controlBg: "#14110e",
        headerBg: "#2e2921",
        btnBg: "#2e2921",
        btnHoverBorder: "#5a4f40",
      }),
    },
  ],
};

/** 极光 — cool northern glow. */
const AURORA: ThemeStyleDef = {
  id: "aurora",
  label: "极光",
  blurb: "极光飘带 · 色雾缓移与夜空辉光",
  palettes: [
    {
      id: "a",
      label: "北光",
      tokens: t({
        scheme: "light",
        bg: "#eaf3f6",
        panel: "#f5fafc",
        surface: "#e2eef2",
        line: "#c3d6de",
        text: "#15262c",
        muted: "#5a737c",
        accent: "#2f8f9a",
        accentHover: "#267880",
        danger: "#b42318",
        add: "#2f8f9a",
        del: "#b42318",
        hunk: "#5b7db5",
        tabBg: "#d9e8ee",
        controlBg: "#ffffff",
        headerBg: "#d9e8ee",
        btnBg: "#ffffff",
        btnHoverBorder: "#97b4bf",
      }),
    },
    {
      id: "b",
      label: "极夜",
      tokens: t({
        scheme: "dark",
        bg: "#0b1420",
        panel: "#121e2e",
        surface: "#0f1926",
        line: "#243652",
        text: "#e4f2ff",
        muted: "#8499b4",
        accent: "#4fd1c5",
        accentHover: "#3db8ad",
        danger: "#f07178",
        add: "#4fd1c5",
        del: "#f07178",
        hunk: "#7aa2ff",
        tabBg: "#182636",
        controlBg: "#0a1018",
        headerBg: "#182636",
        btnBg: "#182636",
        btnHoverBorder: "#35506e",
      }),
    },
    {
      id: "c",
      label: "暮紫",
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
  ],
};

/** 窑火 — warm clay / cinnabar craft. */
const KILN: ThemeStyleDef = {
  id: "kiln",
  label: "窑火",
  blurb: "窑火余温 · 火星上浮与热浪晕染",
  palettes: [
    {
      id: "a",
      label: "朱砂",
      tokens: t({
        scheme: "dark",
        bg: "#171412",
        panel: "#221e1b",
        surface: "#1c1815",
        line: "#3a322d",
        text: "#f3ebe4",
        muted: "#a8988c",
        accent: "#e07a5f",
        accentHover: "#d0684f",
        danger: "#ef6b6b",
        add: "#7cb87a",
        del: "#ef6b6b",
        hunk: "#e8a87c",
        tabBg: "#2a2420",
        controlBg: "#14110f",
        headerBg: "#2a2420",
        btnBg: "#2a2420",
        btnHoverBorder: "#5a4c44",
      }),
    },
    {
      id: "b",
      label: "青瓷",
      tokens: t({
        scheme: "light",
        bg: "#e8f0ed",
        panel: "#f4faf7",
        surface: "#dde8e4",
        line: "#bfd0ca",
        text: "#1a2c28",
        muted: "#5a716b",
        accent: "#4a8f7f",
        accentHover: "#3c7769",
        danger: "#b42318",
        add: "#4a8f7f",
        del: "#b42318",
        hunk: "#5a7f9a",
        tabBg: "#d5e4df",
        controlBg: "#ffffff",
        headerBg: "#d5e4df",
        btnBg: "#ffffff",
        btnHoverBorder: "#96b2aa",
      }),
    },
    {
      id: "c",
      label: "茶褐",
      tokens: t({
        scheme: "dark",
        bg: "#1a1510",
        panel: "#241e17",
        surface: "#1e1913",
        line: "#3d3228",
        text: "#f2e6d6",
        muted: "#a8947e",
        accent: "#c4894a",
        accentHover: "#ad753a",
        danger: "#e07a72",
        add: "#8faf6a",
        del: "#e07a72",
        hunk: "#d4a574",
        tabBg: "#2c241c",
        controlBg: "#14100c",
        headerBg: "#2c241c",
        btnBg: "#2c241c",
        btnHoverBorder: "#5c4a38",
      }),
    },
  ],
};

export const THEME_STYLES: ThemeStyleDef[] = [
  QINGZHI,
  INKWASH,
  TECH,
  XUAN,
  AURORA,
  KILN,
];

export const DEFAULT_THEME_STYLE: ThemeStyleId = "qingzhi";
export const DEFAULT_THEME_PALETTE: ThemePaletteId = "a";

const STYLE_IDS = new Set<string>(THEME_STYLES.map((s) => s.id));
const PALETTE_IDS = new Set<string>(["a", "b", "c", "custom"]);

export function isThemeStyleId(value: unknown): value is ThemeStyleId {
  return typeof value === "string" && STYLE_IDS.has(value);
}

export function isThemePaletteId(value: unknown): value is ThemePaletteId {
  return typeof value === "string" && PALETTE_IDS.has(value);
}

export function getThemeStyle(id: ThemeStyleId): ThemeStyleDef {
  return THEME_STYLES.find((s) => s.id === id) ?? QINGZHI;
}

export function getPaletteTokens(
  styleId: ThemeStyleId,
  paletteId: Exclude<ThemePaletteId, "custom">,
): ThemeTokens {
  const style = getThemeStyle(styleId);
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
    return { themeStyle: "qingzhi", themePalette: "custom" };
  }
  const map: Record<string, { themeStyle: ThemeStyleId; themePalette: ThemePaletteId }> = {
    ink: { themeStyle: "qingzhi", themePalette: "a" },
    bamboo: { themeStyle: "qingzhi", themePalette: "b" },
    tide: { themeStyle: "qingzhi", themePalette: "c" },
    mist: { themeStyle: "inkwash", themePalette: "b" },
    night: { themeStyle: "tech", themePalette: "a" },
    ember: { themeStyle: "kiln", themePalette: "a" },
    light: { themeStyle: "qingzhi", themePalette: "a" },
    dark: { themeStyle: "tech", themePalette: "a" },
    forest: { themeStyle: "qingzhi", themePalette: "b" },
    nord: { themeStyle: "qingzhi", themePalette: "c" },
    solar: { themeStyle: "inkwash", themePalette: "b" },
    tokyo: { themeStyle: "tech", themePalette: "a" },
    mocha: { themeStyle: "kiln", themePalette: "a" },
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
  if (opts.themePalette !== "custom") {
    return getPaletteTokens(opts.themeStyle, opts.themePalette);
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
