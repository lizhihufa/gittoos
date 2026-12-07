import { useEffect, useRef, useState } from "react";
import {
  defaultExtraPanePrefs,
  enabledPaneCount,
  normalizeDefaultExtraPane,
  PANE_I18N_KEY,
  partitionExtraPaneOrder,
  type ExtraPaneEnabled,
  type ExtraPaneId,
} from "../extraPanePrefs";
import { t as i18n } from "../i18n";

type Props = {
  locale: string;
  order: ExtraPaneId[];
  enabled: ExtraPaneEnabled;
  onChange: (patch: {
    extraPaneOrder?: ExtraPaneId[];
    extraPaneEnabled?: ExtraPaneEnabled;
    defaultExtraPane?: ExtraPaneId;
  }) => void;
};

type DragGhost = {
  id: ExtraPaneId;
  label: string;
  enabled: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
};

function reorderToIndex(
  order: ExtraPaneId[],
  fromIndex: number,
  toIndex: number,
): ExtraPaneId[] {
  if (fromIndex === toIndex) return order;
  if (fromIndex < 0 || toIndex < 0) return order;
  if (fromIndex >= order.length || toIndex >= order.length) return order;
  const next = order.slice();
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

function sameOrder(a: ExtraPaneId[], b: ExtraPaneId[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** How much each row should shift while dragging (keeps DOM order stable). */
function shiftY(
  index: number,
  from: number,
  to: number,
  stride: number,
): number {
  if (from === to || index === from) return 0;
  if (from < to) {
    if (index > from && index <= to) return -stride;
    return 0;
  }
  if (index >= to && index < from) return stride;
  return 0;
}

export function ExtraPanePrefsCard(props: Props) {
  const loc = props.locale || "zh-CN";
  const [dragId, setDragId] = useState<ExtraPaneId | null>(null);
  const [fromIndex, setFromIndex] = useState(-1);
  const [toIndex, setToIndex] = useState(-1);
  const [ghost, setGhost] = useState<DragGhost | null>(null);

  const dragIdRef = useRef<ExtraPaneId | null>(null);
  const fromIndexRef = useRef(-1);
  const toIndexRef = useRef(-1);
  const dragEnabledRef = useRef(true);
  const orderRef = useRef(props.order);
  const enabledRef = useRef(props.enabled);
  const onChangeRef = useRef(props.onChange);
  const listRef = useRef<HTMLUListElement>(null);
  const strideRef = useRef(48);

  orderRef.current = props.order;
  enabledRef.current = props.enabled;
  onChangeRef.current = props.onChange;

  const sorting = dragId !== null;
  const stride = strideRef.current;
  const defaultId = normalizeDefaultExtraPane(
    null,
    props.enabled,
    props.order,
  );

  useEffect(() => {
    if (!dragId) return;

    const onMove = (e: PointerEvent) => {
      setGhost((prev) =>
        prev
          ? {
              ...prev,
              x: e.clientX - prev.offsetX,
              y: e.clientY - prev.offsetY,
            }
          : prev,
      );

      const list = listRef.current;
      if (!list) return;
      const rect = list.getBoundingClientRect();
      const s = strideRef.current;
      const order = orderRef.current;
      const enabled = enabledRef.current;
      const enabledCount = order.reduce(
        (n, id) => n + (enabled[id] ? 1 : 0),
        0,
      );
      const raw = Math.round((e.clientY - rect.top - s / 2) / s);
      // Enabled items stay in the front block; disabled stay at the end.
      const nextTo = dragEnabledRef.current
        ? Math.max(0, Math.min(Math.max(enabledCount - 1, 0), raw))
        : Math.max(enabledCount, Math.min(order.length - 1, raw));
      if (nextTo !== toIndexRef.current) {
        toIndexRef.current = nextTo;
        setToIndex(nextTo);
      }
    };

    const onUp = () => {
      const from = fromIndexRef.current;
      const to = toIndexRef.current;
      const base = orderRef.current;
      const enabled = enabledRef.current;
      const next = partitionExtraPaneOrder(
        reorderToIndex(base, from, to),
        enabled,
      );

      dragIdRef.current = null;
      fromIndexRef.current = -1;
      toIndexRef.current = -1;
      setDragId(null);
      setFromIndex(-1);
      setToIndex(-1);
      setGhost(null);

      if (!sameOrder(next, base)) {
        onChangeRef.current({
          extraPaneOrder: next,
          defaultExtraPane: normalizeDefaultExtraPane(null, enabled, next),
        });
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragId]);

  function startDrag(id: ExtraPaneId, e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const row = (e.currentTarget as HTMLElement).closest(
      "[data-pane-id]",
    ) as HTMLElement | null;
    const rect = row?.getBoundingClientRect();
    const list = listRef.current;
    const gap = list
      ? Number.parseFloat(getComputedStyle(list).rowGap || "8") || 8
      : 8;
    const h = rect?.height ?? 40;
    strideRef.current = h + gap;

    const idx = props.order.indexOf(id);
    if (idx < 0) return;

    dragIdRef.current = id;
    dragEnabledRef.current = props.enabled[id];
    fromIndexRef.current = idx;
    toIndexRef.current = idx;
    setDragId(id);
    setFromIndex(idx);
    setToIndex(idx);
    setGhost({
      id,
      label: i18n(loc, PANE_I18N_KEY[id]),
      enabled: props.enabled[id],
      width: rect?.width ?? 240,
      height: h,
      offsetX: rect ? e.clientX - rect.left : 20,
      offsetY: rect ? e.clientY - rect.top : 16,
      x: rect ? rect.left : e.clientX,
      y: rect ? rect.top : e.clientY,
    });
  }

  return (
    <div className="settings-card extra-pane-prefs-card">
      <div className="extra-pane-prefs-head">
        <h4>{i18n(loc, "layout.tabsTitle")}</h4>
        <button
          type="button"
          className="extra-pane-prefs-reset"
          title={i18n(loc, "layout.resetTitle")}
          onClick={() => props.onChange(defaultExtraPanePrefs())}
        >
          {i18n(loc, "layout.reset")}
        </button>
      </div>
      <p className="muted small">{i18n(loc, "layout.tabsHint")}</p>
      <ul
        ref={listRef}
        className={`extra-pane-pref-list${sorting ? " is-sorting" : ""}`}
      >
        {props.order.map((id, index) => {
          const on = id === "terminal" ? true : props.enabled[id];
          const required = id === "terminal";
          const onlyOne = on && enabledPaneCount(props.enabled) <= 1;
          const locked = required || onlyOne;
          const isDefault = on && id === defaultId;
          const dragging = dragId === id;
          const dy =
            sorting && fromIndex >= 0 && toIndex >= 0
              ? shiftY(index, fromIndex, toIndex, stride)
              : 0;
          return (
            <li
              key={id}
              data-pane-id={id}
              className={
                "extra-pane-pref-item" +
                (dragging ? " is-dragging" : "") +
                (isDefault ? " is-default" : "")
              }
              style={
                sorting
                  ? {
                      transform: `translateY(${dy}px)`,
                      zIndex: dragging ? 0 : 1,
                    }
                  : undefined
              }
            >
              <label
                className={`extra-pane-pref-row${on ? " is-on" : ""}`}
                title={required ? i18n(loc, "layout.terminalRequired") : undefined}
              >
                <input
                  type="checkbox"
                  checked={on}
                  disabled={locked}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    if (required) return;
                    if (!checked && onlyOne) return;
                    const extraPaneEnabled = {
                      ...props.enabled,
                      [id]: checked,
                      terminal: true,
                    };
                    const extraPaneOrder = partitionExtraPaneOrder(
                      props.order,
                      extraPaneEnabled,
                    );
                    props.onChange({
                      extraPaneEnabled,
                      extraPaneOrder,
                      defaultExtraPane: normalizeDefaultExtraPane(
                        null,
                        extraPaneEnabled,
                        extraPaneOrder,
                      ),
                    });
                  }}
                />
                <span className="extra-pane-pref-name">
                  {i18n(loc, PANE_I18N_KEY[id])}
                </span>
                {isDefault ? (
                  <span className="extra-pane-pref-default-tag">
                    {i18n(loc, "layout.default")}
                  </span>
                ) : null}
              </label>
              <button
                type="button"
                className="extra-pane-pref-handle"
                title={i18n(loc, "layout.drag")}
                aria-label={i18n(loc, "layout.drag")}
                onPointerDown={(e) => startDrag(id, e)}
              >
                <span className="extra-pane-pref-handle-dots" aria-hidden>
                  <i /><i /><i />
                  <i /><i /><i />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {ghost ? (
        <div
          className={`extra-pane-drag-ghost${ghost.enabled ? " is-on" : ""}`}
          style={{
            width: ghost.width,
            height: ghost.height,
            transform: `translate3d(${ghost.x}px, ${ghost.y}px, 0)`,
          }}
        >
          <span className="extra-pane-drag-ghost-check" aria-hidden />
          <strong>{ghost.label}</strong>
          <span className="extra-pane-pref-handle-dots" aria-hidden>
            <i /><i /><i />
            <i /><i /><i />
          </span>
        </div>
      ) : null}
    </div>
  );
}
