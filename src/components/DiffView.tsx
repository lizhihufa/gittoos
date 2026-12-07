import { useEffect, useMemo, useRef, useState } from "react";
import { buildSplitRows, hunkStarts } from "../diffSplit";
import {
  buildHunkPatch,
  buildPartialHunkPatch,
  isChangeLine,
  parseUnifiedDiff,
  type DiffHunk,
} from "../hunks";
import { t as i18n } from "../i18n";
import { DiffLines } from "./DiffLines";

export type DiffViewMode = "unified" | "split";

interface Props {
  path: string | null;
  staged: boolean;
  text: string;
  loading: boolean;
  hasChanges?: boolean;
  busy?: boolean;
  /** Whole-file untracked etc. — hide hunk actions. */
  allowHunks?: boolean;
  viewMode?: DiffViewMode;
  onViewMode?: (mode: DiffViewMode) => void;
  /** Return false (or throw) to keep line selection after failure. */
  onApplyHunk?: (
    patch: string,
    reverse: boolean,
  ) => void | boolean | Promise<void | boolean>;
  /** Discard an unstaged hunk / lines from the working tree. */
  onDiscardHunk?: (
    patch: string,
  ) => void | boolean | Promise<void | boolean>;
  onBlame?: () => void;
  locale?: string;
}

export function DiffView({
  path,
  staged,
  text,
  loading,
  hasChanges = false,
  busy = false,
  allowHunks = true,
  viewMode = "unified",
  onViewMode,
  onApplyHunk,
  onDiscardHunk,
  onBlame,
  locale = "zh-CN",
}: Props) {
  const loc = locale || "zh-CN";
  const parsed = useMemo(
    () => (allowHunks && text.trim() ? parseUnifiedDiff(text) : null),
    [allowHunks, text],
  );

  /** Selected change-line indices per hunk. */
  const [selected, setSelected] = useState<Record<number, Set<number>>>({});
  const [anchor, setAnchor] = useState<{ hunk: number; line: number } | null>(
    null,
  );

  useEffect(() => {
    setSelected({});
    setAnchor(null);
  }, [path, staged, text]);

  if (!path) {
    return (
      <div className="panel empty">
        <p>{i18n(loc, "diff.pickFile")}</p>
        <p className="muted small">
          {hasChanges
            ? i18n(loc, "diff.pickFileHint")
            : i18n(loc, "diff.noChanges")}
        </p>
      </div>
    );
  }

  function toggleLine(hunkIndex: number, lineIndex: number, shift: boolean) {
    if (busy) return;
    setSelected((prev) => {
      const next = { ...prev };
      const current = new Set(next[hunkIndex] ?? []);
      if (shift && anchor && anchor.hunk === hunkIndex) {
        const lo = Math.min(anchor.line, lineIndex);
        const hi = Math.max(anchor.line, lineIndex);
        const hunk = parsed?.hunks[hunkIndex];
        if (hunk) {
          for (let i = lo; i <= hi; i++) {
            if (isChangeLine(hunk.lines[i] ?? "")) current.add(i);
          }
        }
      } else if (current.has(lineIndex)) {
        current.delete(lineIndex);
      } else {
        current.add(lineIndex);
      }
      if (current.size === 0) delete next[hunkIndex];
      else next[hunkIndex] = current;
      return next;
    });
    if (!shift) setAnchor({ hunk: hunkIndex, line: lineIndex });
  }

  function clearHunkSelection(hunkIndex: number) {
    setSelected((prev) => {
      if (!(hunkIndex in prev)) return prev;
      const next = { ...prev };
      delete next[hunkIndex];
      return next;
    });
  }

  async function applyPartial(
    hunkIndex: number,
    hunk: DiffHunk,
    action: "apply" | "discard",
  ) {
    if (!parsed || !onApplyHunk || busy) return;
    const indices = selected[hunkIndex];
    if (!indices || indices.size === 0) return;
    const patch = buildPartialHunkPatch(parsed.preamble, hunk, indices);
    if (!patch) return;
    try {
      const result =
        action === "discard"
          ? await onDiscardHunk?.(patch)
          : await onApplyHunk(patch, staged);
      if (result === false) return;
      clearHunkSelection(hunkIndex);
    } catch {
      // Keep selection so the user can retry after fixing the error.
    }
  }

  const splitMode = viewMode === "split";

  return (
    <div className="panel diff-panel">
      <div className="panel-header">
        <strong>{path}</strong>
        <span className="row-actions">
          <span className="muted">
            {staged ? i18n(loc, "diff.staged") : i18n(loc, "diff.unstaged")}
            {parsed && onApplyHunk && !splitMode ? i18n(loc, "diff.hunkHint") : ""}
          </span>
          {onViewMode ? (
            <span className="diff-view-toggle" role="group" aria-label="Diff layout">
              <button
                type="button"
                className={
                  !splitMode
                    ? "pane-btn pane-btn--sm is-on"
                    : "pane-btn pane-btn--ghost pane-btn--sm"
                }
                disabled={busy}
                onClick={() => onViewMode("unified")}
              >
                {i18n(loc, "diff.unified")}
              </button>
              <button
                type="button"
                className={
                  splitMode
                    ? "pane-btn pane-btn--sm is-on"
                    : "pane-btn pane-btn--ghost pane-btn--sm"
                }
                disabled={busy}
                onClick={() => onViewMode("split")}
              >
                {i18n(loc, "diff.split")}
              </button>
            </span>
          ) : null}
          {onBlame && (
            <button
              type="button"
              className="pane-btn pane-btn--sm"
              disabled={busy}
              title={i18n(loc, "diff.blameTitle")}
              onClick={onBlame}
            >
              {i18n(loc, "diff.blame")}
            </button>
          )}
        </span>
      </div>
      {loading ? (
        <p className="muted pad">{i18n(loc, "diff.loading")}</p>
      ) : parsed && onApplyHunk && !splitMode ? (
        <div className="hunk-list">
          <p className="muted small hunk-hint">
            {i18n(loc, "diff.selectHint")}
          </p>
          {parsed.hunks.map((hunk, hunkIndex) => {
            const sel = selected[hunkIndex];
            const selCount = sel?.size ?? 0;
            return (
              <div key={`${hunk.header}-${hunkIndex}`} className="hunk-block">
                <div className="hunk-toolbar">
                  <span className="muted small hunk-title">{hunk.header}</span>
                  <span className="hunk-actions">
                    {selCount > 0 ? (
                      <>
                        <button
                          type="button"
                          className={staged ? undefined : "primary"}
                          disabled={busy}
                          onClick={() =>
                            void applyPartial(hunkIndex, hunk, "apply")
                          }
                        >
                          {staged
                            ? i18n(loc, "diff.unstageSel").replace("{n}", String(selCount))
                            : i18n(loc, "diff.stageSel").replace("{n}", String(selCount))}
                        </button>
                        {!staged && onDiscardHunk && (
                          <button
                            type="button"
                            className="danger"
                            disabled={busy}
                            title={i18n(loc, "diff.discardSelTitle")}
                            onClick={() =>
                              void applyPartial(hunkIndex, hunk, "discard")
                            }
                          >
                            {i18n(loc, "diff.discardSel")}
                          </button>
                        )}
                        <button
                          type="button"
                          className="pane-btn pane-btn--sm"
                          disabled={busy}
                          onClick={() => clearHunkSelection(hunkIndex)}
                        >
                          {i18n(loc, "diff.clearSel")}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={staged ? undefined : "primary"}
                          disabled={busy}
                          onClick={() =>
                            void onApplyHunk(
                              buildHunkPatch(parsed.preamble, hunk),
                              staged,
                            )
                          }
                        >
                          {staged ? i18n(loc, "diff.unstageHunk") : i18n(loc, "diff.stageHunk")}
                        </button>
                        {!staged && onDiscardHunk && (
                          <button
                            type="button"
                            className="danger"
                            disabled={busy}
                            title={i18n(loc, "diff.discardHunkTitle")}
                            onClick={() =>
                              void onDiscardHunk(
                                buildHunkPatch(parsed.preamble, hunk),
                              )
                            }
                          >
                            {i18n(loc, "diff.discardHunk")}
                          </button>
                        )}
                      </>
                    )}
                  </span>
                </div>
                <pre className="diff hunk-lines">
                  {hunk.lines.map((line, lineIndex) => {
                    const change = isChangeLine(line);
                    const isSel = Boolean(sel?.has(lineIndex));
                    const cls = [
                      lineClass(line),
                      change ? "diff-line--change" : "",
                      isSel ? "diff-line--selected" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    if (!change) {
                      return (
                        <span key={lineIndex} className={cls}>
                          {line || " "}
                          {"\n"}
                        </span>
                      );
                    }
                    return (
                      <button
                        key={lineIndex}
                        type="button"
                        className={`diff-line-btn ${cls}`}
                        disabled={busy}
                        title={i18n(loc, "diff.lineTitle")}
                        onClick={(e) =>
                          toggleLine(hunkIndex, lineIndex, e.shiftKey)
                        }
                      >
                        {line || " "}
                      </button>
                    );
                  })}
                </pre>
              </div>
            );
          })}
        </div>
      ) : parsed && splitMode ? (
        <SplitDiffBody locale={loc} text={text} hunks={parsed.hunks} />
      ) : (
        <DiffLines
          text={text}
          empty={i18n(loc, "diff.emptyBinary")}
        />
      )}
    </div>
  );
}

function SplitDiffBody({
  locale,
  text,
  hunks,
}: {
  locale: string;
  text: string;
  hunks: DiffHunk[];
}) {
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  function syncScroll(from: "left" | "right") {
    if (syncing.current) return;
    const a = from === "left" ? leftRef.current : rightRef.current;
    const b = from === "left" ? rightRef.current : leftRef.current;
    if (!a || !b) return;
    syncing.current = true;
    b.scrollTop = a.scrollTop;
    b.scrollLeft = a.scrollLeft;
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  }

  if (!text.trim() && hunks.length === 0) {
    return <p className="muted pad">{i18n(locale, "diff.empty")}</p>;
  }

  return (
    <div className="diff-split">
      {hunks.map((hunk, hi) => {
        const { oldStart, newStart } = hunkStarts(hunk.header);
        const rows = buildSplitRows(hunk.lines, oldStart, newStart);
        return (
          <div key={`${hunk.header}-${hi}`} className="diff-split-hunk">
            <div className="muted small hunk-title diff-split-header">
              {hunk.header}
            </div>
            <div className="diff-split-cols">
              <div
                className="diff-split-pane"
                ref={hi === 0 ? leftRef : undefined}
                onScroll={hi === 0 ? () => syncScroll("left") : undefined}
              >
                {rows.map((row, ri) => (
                  <div
                    key={ri}
                    className={`diff-split-line is-${row.left.kind}`}
                  >
                    <span className="diff-split-no">
                      {row.left.lineNo ?? ""}
                    </span>
                    <span className="diff-split-text">
                      {row.left.text || " "}
                    </span>
                  </div>
                ))}
              </div>
              <div
                className="diff-split-pane"
                ref={hi === 0 ? rightRef : undefined}
                onScroll={hi === 0 ? () => syncScroll("right") : undefined}
              >
                {rows.map((row, ri) => (
                  <div
                    key={ri}
                    className={`diff-split-line is-${row.right.kind}`}
                  >
                    <span className="diff-split-no">
                      {row.right.lineNo ?? ""}
                    </span>
                    <span className="diff-split-text">
                      {row.right.text || " "}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function lineClass(line: string): string {
  if (line.startsWith("+") && !line.startsWith("+++")) return "add";
  if (line.startsWith("-") && !line.startsWith("---")) return "del";
  if (line.startsWith("@@")) return "hunk";
  return "";
}
