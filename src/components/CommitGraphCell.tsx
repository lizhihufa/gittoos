import { laneColor, type GraphRow, type GraphSegment } from "../commitGraph";

type Props = {
  row: GraphRow;
  /** Logical column width in viewBox units (also ≈ px). */
  colW?: number;
  hoverLane: number | null;
  selected: boolean;
};

/** Normalized row height in viewBox — stretches to real pixel height. */
const VH = 100;

function xOf(lane: number, colW: number): number {
  return lane * colW + colW / 2;
}

function yOf(t: number): number {
  return t * VH;
}

/**
 * SourceTree-like paths in a 0‥VH viewBox so rails meet at row edges.
 */
function segmentPath(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  kind: GraphSegment["kind"],
): string {
  const dx = x1 - x0;
  if (Math.abs(dx) < 0.5) {
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }

  if (kind === "merge") {
    const yA = y0 + (y1 - y0) * 0.06;
    const yB = y0 + (y1 - y0) * 0.55;
    return [
      `M ${x0.toFixed(1)} ${y0.toFixed(1)}`,
      `L ${x0.toFixed(1)} ${yA.toFixed(1)}`,
      `C ${x0.toFixed(1)} ${yB.toFixed(1)}, ${x1.toFixed(1)} ${yB.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    ].join(" ");
  }

  if (kind === "fork") {
    const yB = y0 + (y1 - y0) * 0.45;
    return [
      `M ${x0.toFixed(1)} ${y0.toFixed(1)}`,
      `C ${x0.toFixed(1)} ${yB.toFixed(1)}, ${x1.toFixed(1)} ${yB.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    ].join(" ");
  }

  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

export function CommitGraphCell(props: Props) {
  const colW = props.colW ?? 14;
  const { row, hoverLane, selected } = props;
  const width = Math.max(row.width, 1) * colW + 6;
  const nx = xOf(row.lane, colW);
  const color = laneColor(row.lane);
  const nodeHot = hoverLane !== null && hoverLane === row.lane;

  const rails = row.segments.filter((s) => s.kind === "rail");
  const joins = row.segments.filter((s) => s.kind !== "rail");

  const hollow = row.isTip;

  return (
    <span
      className="graph-cell"
      style={{ width }}
      aria-hidden
    >
      <svg
        className="graph-svg"
        width={width}
        height="100%"
        viewBox={`0 0 ${width} ${VH}`}
        preserveAspectRatio="none"
      >
        {rails.map((s, idx) => {
          const hot = hoverLane !== null && hoverLane === s.colorLane;
          return (
            <path
              key={`r-${idx}`}
              className={`graph-rail${hot ? " is-hot" : ""}`}
              d={segmentPath(
                xOf(s.fromLane, colW),
                yOf(s.fromY),
                xOf(s.toLane, colW),
                yOf(s.toY),
                s.kind,
              )}
              stroke={laneColor(s.colorLane)}
              strokeWidth={hot ? 2.6 : 2.1}
              vectorEffect="non-scaling-stroke"
              fill="none"
              strokeLinecap="butt"
            />
          );
        })}

        {joins.map((s, idx) => {
          const hot =
            hoverLane !== null &&
            (hoverLane === s.colorLane ||
              hoverLane === s.fromLane ||
              hoverLane === s.toLane);
          return (
            <path
              key={`j-${idx}`}
              className={`graph-join graph-join--${s.kind}${hot ? " is-hot" : ""}`}
              d={segmentPath(
                xOf(s.fromLane, colW),
                yOf(s.fromY),
                xOf(s.toLane, colW),
                yOf(s.toY),
                s.kind,
              )}
              stroke={laneColor(s.colorLane)}
              strokeWidth={hot ? 2.6 : 2.1}
              vectorEffect="non-scaling-stroke"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {/* Circles use a nested scaled group so they stay round under preserveAspectRatio=none */}
      </svg>
      {/* Node drawn as HTML so it stays circular while rails stretch full row height */}
      <i
        className={`graph-node-html${hollow ? " is-tip is-hollow" : ""}${
          row.isMerge ? " is-merge" : ""
        }${selected ? " is-selected" : ""}${nodeHot ? " is-hot" : ""}`}
        style={{
          left: nx,
          borderColor: color,
          background: hollow ? "var(--panel, #fff)" : color,
        }}
      >
        {row.isMerge ? (
          <b style={{ background: hollow ? color : "var(--panel, #fff)" }} />
        ) : null}
      </i>
    </span>
  );
}
