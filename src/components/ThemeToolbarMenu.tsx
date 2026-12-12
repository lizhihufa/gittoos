import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t as i18n } from "../i18n";
import {
  THEME_STYLES,
  type ThemeStyleId,
} from "../themeCatalog";
import { ThemeBrandIcon } from "../themeIcons";

type Props = {
  themeStyle: ThemeStyleId;
  locale?: string;
  disabled?: boolean;
  /** Align dropdown to the left edge of the trigger (toolbar-left). */
  align?: "left" | "right";
  onSelect: (id: ThemeStyleId) => void;
  onOpenAppearance?: () => void;
};

type MenuPos = {
  top: number;
  left: number;
  width: number;
  openUp: boolean;
};

export function ThemeToolbarMenu({
  themeStyle,
  locale = "zh-CN",
  disabled = false,
  align = "left",
  onSelect,
  onOpenAppearance,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const loc = locale || "zh-CN";
  const currentLabel = i18n(loc, `theme.style.${themeStyle}`);

  const updatePos = () => {
    const trigger = rootRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuH = menuRef.current?.offsetHeight ?? 320;
    const gap = 4;
    const spaceBelow = window.innerHeight - rect.bottom - gap;
    const spaceAbove = rect.top - gap;
    const openUp = spaceBelow < menuH && spaceAbove > spaceBelow;
    const width = Math.max(rect.width, 240);
    let left =
      align === "right" ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    const top = openUp
      ? Math.max(8, rect.top - gap - menuH)
      : rect.bottom + gap;
    setPos({ top, left, width, openUp });
  };

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePos();
    // Re-measure after portal paint so openUp uses real menu height.
    const id = requestAnimationFrame(updatePos);
    return () => cancelAnimationFrame(id);
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onReposition = () => updatePos();
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, align]);

  const menu =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            className={`theme-toolbar-dropdown is-portal align-${align}${
              pos?.openUp ? " open-up" : ""
            }`}
            role="listbox"
            aria-label={i18n(loc, "theme.pick")}
            style={
              pos
                ? {
                    top: pos.top,
                    left: pos.left,
                    minWidth: pos.width,
                  }
                : { visibility: "hidden", top: 0, left: 0 }
            }
          >
            {THEME_STYLES.map((style) => {
              const active = themeStyle === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={active ? "is-active" : undefined}
                  onClick={() => {
                    onSelect(style.id);
                    setOpen(false);
                  }}
                >
                  <ThemeBrandIcon styleId={style.id} size={22} />
                  <span className="theme-toolbar-item-text">
                    <strong>{i18n(loc, `theme.style.${style.id}`)}</strong>
                    <span>{i18n(loc, `theme.style.${style.id}.blurb`)}</span>
                  </span>
                </button>
              );
            })}
            {onOpenAppearance ? (
              <>
                <div className="theme-toolbar-sep" role="separator" />
                <button
                  type="button"
                  className="theme-toolbar-more"
                  onClick={() => {
                    setOpen(false);
                    onOpenAppearance();
                  }}
                >
                  {i18n(loc, "theme.moreAppearance")}
                </button>
              </>
            ) : null}
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      ref={rootRef}
      className={`theme-toolbar-menu${open ? " is-open" : ""}`}
    >
      <button
        type="button"
        className="theme-toolbar-trigger"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={i18n(loc, "theme.menuTitle").replace("{name}", currentLabel)}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{i18n(loc, "theme.menu")}</span>
        <span className="theme-toolbar-caret" aria-hidden>
          ▾
        </span>
      </button>
      {menu}
    </div>
  );
}
