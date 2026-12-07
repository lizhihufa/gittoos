import { useEffect, useRef, useState } from "react";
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

export function ThemeToolbarMenu({
  themeStyle,
  locale = "zh-CN",
  disabled = false,
  align = "left",
  onSelect,
  onOpenAppearance,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const loc = locale || "zh-CN";
  const currentLabel = i18n(loc, `theme.style.${themeStyle}`);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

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
      {open ? (
        <div
          className={`theme-toolbar-dropdown align-${align}`}
          role="listbox"
          aria-label={i18n(loc, "theme.pick")}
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
        </div>
      ) : null}
    </div>
  );
}
