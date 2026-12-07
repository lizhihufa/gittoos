import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type PlatformToggleOption<T extends string> = {
  id: T;
  label: ReactNode;
};

type Props<T extends string> = {
  value: T;
  options: readonly PlatformToggleOption<T>[];
  onChange: (id: T) => void;
  disabled?: boolean;
  role?: "group" | "tablist";
  "aria-label"?: string;
};

type Thumb = { x: number; w: number; ready: boolean };

export function PlatformToggle<T extends string>(props: Props<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [thumb, setThumb] = useState<Thumb>({ x: 0, w: 0, ready: false });
  const isTablist = props.role === "tablist";

  const measure = useCallback(() => {
    const idx = props.options.findIndex((o) => o.id === props.value);
    const btn = idx >= 0 ? btnRefs.current[idx] : null;
    if (!btn) return;
    setThumb({
      x: btn.offsetLeft,
      w: btn.offsetWidth,
      ready: true,
    });
  }, [props.options, props.value]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(root);
    for (const btn of btnRefs.current) {
      if (btn) ro.observe(btn);
    }
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, props.options.length]);

  return (
    <div
      ref={rootRef}
      className="release-platform-toggle"
      role={props.role ?? "group"}
      aria-label={props["aria-label"]}
    >
      <span
        className={`release-platform-thumb${thumb.ready ? " is-ready" : ""}`}
        aria-hidden
        style={{
          width: `${thumb.w}px`,
          transform: `translateX(${thumb.x}px)`,
        }}
      />
      {props.options.map((opt, i) => {
        const on = opt.id === props.value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[i] = el;
            }}
            type="button"
            role={isTablist ? "tab" : undefined}
            aria-selected={isTablist ? on : undefined}
            aria-pressed={!isTablist ? on : undefined}
            className={
              on
                ? "pane-btn pane-btn--ghost is-on"
                : "pane-btn pane-btn--ghost"
            }
            disabled={props.disabled}
            onClick={() => {
              if (opt.id !== props.value) props.onChange(opt.id);
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
