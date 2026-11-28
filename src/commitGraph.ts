import type { CommitInfo } from "./types";

export type GraphSegmentKind = "rail" | "merge" | "fork";

/** One drawable stroke inside a row SVG. */
export interface GraphSegment {
  kind: GraphSegmentKind;
  /** Lane color / identity for the stroke. */
  colorLane: number;
  fromLane: number;
  toLane: number;
  /** 0 = top of row, 0.5 = node, 1 = bottom. */
  fromY: number;
  toY: number;
}

export interface GraphRow {
  commit: CommitInfo;
  /** Lane index of this commit's node (0-based). */
  lane: number;
  /** Lanes touched this row (hover / legacy). */
  through: number[];
  /** Legacy edge list. */
  edges: { lane: number; mergeTo?: number }[];
  segments: GraphSegment[];
  /** Max lane count in this row (for column width). */
  width: number;
  /** Local tip (HEAD or branch tip badge). */
  isTip: boolean;
  /** Two or more parents → merge commit. */
  isMerge: boolean;
}

function commitIsTip(refs: string | undefined): boolean {
  if (!refs) return false;
  const badges = parseRefBadges(refs);
  return badges.some(
    (b) =>
      b.startsWith("HEAD") ||
      (!b.startsWith("tag:") &&
        !b.startsWith("refs/") &&
        !b.includes("origin/") &&
        !b.includes("gitee/") &&
        !b.includes("/")),
  );
}

/**
 * Assign commit lanes walking tip → root (SourceTree-style rails).
 */
export function layoutCommitGraph(commits: CommitInfo[]): GraphRow[] {
  const rows: GraphRow[] = [];
  const lanes: (string | null)[] = [];

  for (const commit of commits) {
    const incoming = lanes.map((h) => h);

    let lane = lanes.findIndex((h) => h === commit.hash);
    if (lane < 0) {
      lane = lanes.findIndex((h) => h === null);
      if (lane < 0) {
        lane = lanes.length;
        lanes.push(commit.hash);
      } else {
        lanes[lane] = commit.hash;
      }
    }

    const parents = commit.parents
      ? commit.parents.split(" ").filter(Boolean)
      : [];
    const first = parents[0];
    const rest = parents.slice(1);
    const isMerge = parents.length > 1;

    lanes[lane] = first ?? null;

    const mergeTargets: number[] = [];
    for (const parent of rest) {
      let free = lanes.findIndex((h) => h === parent);
      if (free < 0) {
        free = lanes.findIndex((h) => h === null);
        if (free < 0) {
          free = lanes.length;
          lanes.push(parent);
        } else {
          lanes[free] = parent;
        }
      }
      if (free !== lane) mergeTargets.push(free);
    }

    while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
      lanes.pop();
    }

    const width = Math.max(lanes.length, lane + 1, 1);
    const mergeSet = new Set(mergeTargets);
    const segments: GraphSegment[] = [];

    for (let i = 0; i < width; i++) {
      const hadTop = incoming[i] != null;
      const hasBottom = i < lanes.length && lanes[i] != null;
      const isNode = i === lane;
      const isNewMergeLane = mergeSet.has(i);

      if (isNode) {
        if (hadTop || incoming[i] === commit.hash) {
          segments.push({
            kind: "rail",
            colorLane: i,
            fromLane: i,
            toLane: i,
            fromY: 0,
            toY: 0.5,
          });
        }
        if (first && hasBottom) {
          segments.push({
            kind: "rail",
            colorLane: i,
            fromLane: i,
            toLane: i,
            fromY: 0.5,
            toY: 1,
          });
        }
        continue;
      }

      if (isNewMergeLane) {
        if (hasBottom) {
          segments.push({
            kind: "rail",
            colorLane: i,
            fromLane: i,
            toLane: i,
            fromY: 0.78,
            toY: 1,
          });
        }
        continue;
      }

      if (hadTop || hasBottom) {
        segments.push({
          kind: "rail",
          colorLane: i,
          fromLane: i,
          toLane: i,
          fromY: hadTop ? 0 : 0,
          toY: 1,
        });
      }
    }

    // Merge: side-lane color curves into the node (then down the side rail).
    for (const target of mergeTargets) {
      segments.push({
        kind: "merge",
        colorLane: target,
        fromLane: lane,
        toLane: target,
        fromY: 0.5,
        toY: 1,
      });
    }

    if (
      incoming[lane] != null &&
      incoming[lane] !== commit.hash &&
      !isMerge
    ) {
      const fromLane = incoming.findIndex((h) => h === commit.hash);
      if (fromLane >= 0 && fromLane !== lane) {
        segments.push({
          kind: "fork",
          colorLane: lane,
          fromLane,
          toLane: lane,
          fromY: 0,
          toY: 0.5,
        });
      }
    }

    const through: number[] = [];
    for (let i = 0; i < width; i++) {
      if (
        i === lane ||
        (i < incoming.length && incoming[i] != null) ||
        (i < lanes.length && lanes[i] != null)
      ) {
        through.push(i);
      }
    }

    rows.push({
      commit,
      lane,
      through,
      edges: [
        ...through.map((l) => ({ lane: l })),
        ...mergeTargets.map((mergeTo) => ({ lane, mergeTo })),
      ],
      segments,
      width,
      isTip: commitIsTip(commit.refs),
      isMerge,
    });
  }

  return rows;
}

export function parseRefBadges(refs: string | undefined): string[] {
  if (!refs) return [];
  const inner = refs.replace(/^\s*\(/, "").replace(/\)\s*$/, "").trim();
  if (!inner) return [];
  return inner
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) =>
      s.replace(/^HEAD\s*->\s*/, "HEAD → ").replace(/^tag:\s*/, "tag:"),
    );
}

/** SourceTree-like saturated lane palette. */
export const LANE_COLORS = [
  "#2b6cb0", // blue trunk
  "#d53f8c", // pink / magenta
  "#3182ce", // bright blue
  "#38a169", // green
  "#d69e2e", // gold
  "#319795", // teal
  "#e53e3e", // red
  "#805ad5", // purple
  "#dd6b20", // orange
  "#2c7a7b", // deep teal
  "#b83280", // rose
  "#2b6cb0",
] as const;

export function laneColor(index: number): string {
  return LANE_COLORS[
    ((index % LANE_COLORS.length) + LANE_COLORS.length) % LANE_COLORS.length
  ]!;
}

/** Stable color for branch / tag badges (SourceTree-style chips). */
export function colorForLabel(label: string): string {
  const lower = label.toLowerCase();
  if (lower.startsWith("head") || lower === "master" || lower === "main") {
    return LANE_COLORS[0]!;
  }
  if (lower.includes("master") || lower.includes("main")) return LANE_COLORS[0]!;
  if (lower.startsWith("tag:")) return LANE_COLORS[4]!;
  let h = 0;
  for (let i = 0; i < lower.length; i++) {
    h = (h * 33 + lower.charCodeAt(i)) >>> 0;
  }
  return LANE_COLORS[1 + (h % (LANE_COLORS.length - 1))]!;
}
