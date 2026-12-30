/** Right-hand ExtraPane tab ids and preference helpers. */

export const ALL_EXTRA_PANES = [
  "overview",
  "diff",
  "history",
  "stash",
  "tags",
  "terminal",
  "releases",
  "wiki",
  "pages",
  "oplog",
  "collab",
] as const;

export type ExtraPaneId = (typeof ALL_EXTRA_PANES)[number];

export type ExtraPaneEnabled = Record<ExtraPaneId, boolean>;

/** Default visible panes: overview → terminal → history; others off at the end. */
export const DEFAULT_EXTRA_PANE_ORDER: ExtraPaneId[] = [
  "overview",
  "terminal",
  "history",
  "diff",
  "stash",
  "tags",
  "releases",
  "wiki",
  "pages",
  "oplog",
  "collab",
];

export const DEFAULT_EXTRA_PANE_ENABLED: ExtraPaneEnabled = {
  overview: true,
  diff: false,
  history: true,
  stash: false,
  tags: false,
  terminal: true,
  releases: false,
  wiki: false,
  pages: false,
  oplog: true,
  collab: true,
};

export function defaultExtraPanePrefs(): {
  extraPaneOrder: ExtraPaneId[];
  extraPaneEnabled: ExtraPaneEnabled;
  defaultExtraPane: ExtraPaneId;
} {
  return {
    extraPaneOrder: [...DEFAULT_EXTRA_PANE_ORDER],
    extraPaneEnabled: { ...DEFAULT_EXTRA_PANE_ENABLED },
    defaultExtraPane: "overview",
  };
}

export const PANE_I18N_KEY: Record<ExtraPaneId, string> = {
  overview: "pane.overview",
  diff: "pane.diff",
  history: "pane.history",
  stash: "pane.stash",
  tags: "pane.tags",
  terminal: "pane.terminal",
  releases: "pane.releases",
  wiki: "pane.wiki",
  pages: "pane.pages",
  oplog: "pane.oplog",
  collab: "pane.collab",
};

function isExtraPaneId(value: unknown): value is ExtraPaneId {
  return (
    typeof value === "string" &&
    (ALL_EXTRA_PANES as readonly string[]).includes(value)
  );
}

/** Merge saved order with defaults; drop unknowns; append missing. */
export function normalizeExtraPaneOrder(raw: unknown): ExtraPaneId[] {
  const seen = new Set<ExtraPaneId>();
  const out: ExtraPaneId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!isExtraPaneId(item) || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
    }
  }
  for (const id of ALL_EXTRA_PANES) {
    if (seen.has(id)) continue;
    // New pane: keep「操作日志」directly after Pages when migrating old prefs.
    if (id === "oplog") {
      const pagesIdx = out.indexOf("pages");
      if (pagesIdx >= 0) {
        out.splice(pagesIdx + 1, 0, id);
        seen.add(id);
        continue;
      }
    }
    out.push(id);
    seen.add(id);
  }
  return out;
}

export function normalizeExtraPaneEnabled(raw: unknown): ExtraPaneEnabled {
  const base: ExtraPaneEnabled = { ...DEFAULT_EXTRA_PANE_ENABLED };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    for (const id of ALL_EXTRA_PANES) {
      if (typeof obj[id] === "boolean") base[id] = obj[id];
    }
  }
  // Terminal is always required.
  base.terminal = true;
  return base;
}

/** Default pane is always the first enabled item in order (top of the list). */
export function normalizeDefaultExtraPane(
  _raw: unknown,
  enabled: ExtraPaneEnabled,
  order: ExtraPaneId[],
): ExtraPaneId {
  for (const id of order) {
    if (enabled[id]) return id;
  }
  return "terminal";
}

/** Tabs shown in the bar: enabled, in order; always include active even if disabled. */
export function visibleExtraPanes(
  order: ExtraPaneId[],
  enabled: ExtraPaneEnabled,
  active?: ExtraPaneId | null,
): ExtraPaneId[] {
  const list = order.filter((id) => enabled[id]);
  if (active && !enabled[active] && !list.includes(active)) {
    // Keep programmatic navigation visible while selected
    const idx = order.indexOf(active);
    if (idx < 0) return [...list, active];
    const next = [...list];
    let insertAt = 0;
    for (let i = 0; i < idx; i++) {
      const prev = order[i]!;
      const at = next.indexOf(prev);
      if (at >= 0) insertAt = at + 1;
    }
    next.splice(insertAt, 0, active);
    return next;
  }
  return list;
}

export function resolveFallbackPane(
  enabled: ExtraPaneEnabled,
  order: ExtraPaneId[],
  preferred?: ExtraPaneId | null,
): ExtraPaneId {
  if (preferred && enabled[preferred]) return preferred;
  return normalizeDefaultExtraPane(preferred, enabled, order);
}

export function moveExtraPane(
  order: ExtraPaneId[],
  id: ExtraPaneId,
  dir: -1 | 1,
): ExtraPaneId[] {
  const idx = order.indexOf(id);
  if (idx < 0) return order;
  const j = idx + dir;
  if (j < 0 || j >= order.length) return order;
  const next = [...order];
  const tmp = next[idx]!;
  next[idx] = next[j]!;
  next[j] = tmp;
  return next;
}

/** Move `fromId` to the position currently occupied by `toId`. */
export function reorderExtraPane(
  order: ExtraPaneId[],
  fromId: ExtraPaneId,
  toId: ExtraPaneId,
): ExtraPaneId[] {
  if (fromId === toId) return order;
  const from = order.indexOf(fromId);
  const to = order.indexOf(toId);
  if (from < 0 || to < 0) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, fromId);
  return next;
}

export function enabledPaneCount(enabled: ExtraPaneEnabled): number {
  return ALL_EXTRA_PANES.reduce((n, id) => n + (enabled[id] ? 1 : 0), 0);
}

/** Keep relative order, but always place disabled panes after enabled ones. */
export function partitionExtraPaneOrder(
  order: ExtraPaneId[],
  enabled: ExtraPaneEnabled,
): ExtraPaneId[] {
  const on: ExtraPaneId[] = [];
  const off: ExtraPaneId[] = [];
  for (const id of order) {
    if (enabled[id]) on.push(id);
    else off.push(id);
  }
  return on.length + off.length === order.length ? [...on, ...off] : order;
}
