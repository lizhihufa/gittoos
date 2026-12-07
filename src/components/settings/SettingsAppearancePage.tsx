import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../../api";
import { ThemeBrandIcon } from "../../themeIcons";
import {
  getThemePreviewTokens,
  getThemeStyle,
  isLockedTheme,
  THEME_STYLES,
  type AppPrefs,
} from "../../settingsStore";
import { failureLine } from "../../statusMessage";
import { t as i18n } from "../../i18n";

type Props = {
  locale?: string;
  prefs: AppPrefs;
  updatePrefs: (patch: Partial<AppPrefs>) => void;
  busy: boolean;
  weWpBusy: boolean;
  wePickerSlot: "load" | "terminal" | null;
  loadWpMode: "static" | "dynamic";
  setLoadWpMode: (mode: "static" | "dynamic") => void;
  wallpaperUrl: string | null;
  terminalWallpaperUrl: string | null;
  openWallpaperEnginePicker: (slot: "load" | "terminal") => void | Promise<void>;
  setNotice: (text: string | null, sticky?: boolean) => void;
  setError: (text: string | null) => void;
};

export function SettingsAppearancePage({
  locale: localeProp,
  prefs,
  updatePrefs,
  busy,
  weWpBusy,
  wePickerSlot,
  loadWpMode,
  setLoadWpMode,
  wallpaperUrl,
  terminalWallpaperUrl,
  openWallpaperEnginePicker,
  setNotice,
  setError,
}: Props) {
  const loc = localeProp || "zh-CN";
  const themeLabel = (id: string) => i18n(loc, `theme.style.${id}`);
  const themeBlurb = (id: string) => i18n(loc, `theme.style.${id}.blurb`);
  return (
          <section className="settings-section">
                  <div className="settings-pane-intro">
                    <h4>{i18n(loc, "appearance.title")}</h4>
            <p className="muted small">
                      {i18n(loc, "appearance.hint")}
                    </p>
                  </div>

                  <div className="settings-card">
                    <h5>{i18n(loc, "theme.section")}</h5>
                    <p className="muted small" style={{ marginTop: 0 }}>
                      {i18n(loc, "theme.sectionHint")}
                    </p>
                    <div
                      className="theme-style-grid"
                      role="listbox"
                      aria-label={i18n(loc, "theme.ariaStyles")}
                    >
                      {THEME_STYLES.map((style) => {
                        const active = prefs.themeStyle === style.id;
                        const preview = getThemePreviewTokens(style);
                        return (
              <button
                            key={style.id}
                type="button"
                            role="option"
                            aria-selected={active}
                            className={`theme-style-card${active ? " is-active" : ""}`}
                            onClick={() => {
                              updatePrefs({
                                themeStyle: style.id,
                                themePalette:
                                  style.id === "custom"
                                    ? prefs.themePalette === "custom"
                                      ? "custom"
                                      : prefs.themePalette
                                    : "a",
                              });
                            }}
                          >
                            <span
                              className="theme-style-preview"
                              aria-hidden
                              style={{
                                background: `linear-gradient(135deg, ${preview.bg} 0%, ${preview.panel} 48%, ${preview.accent} 100%)`,
                              }}
                            >
                              <ThemeBrandIcon
                                styleId={style.id}
                                size={28}
                                className="theme-style-preview-icon"
                              />
                              <span className="theme-style-preview-dots">
                                <i style={{ background: preview.accent }} />
                                <i style={{ background: preview.panel }} />
                                <i style={{ background: preview.line }} />
                              </span>
                            </span>
                            <strong>{themeLabel(style.id)}</strong>
                            <span className="muted small">{themeBlurb(style.id)}</span>
              </button>
                        );
                      })}
                    </div>
                    {isLockedTheme(prefs.themeStyle) ? (
                      <p className="muted small" style={{ marginTop: "0.65rem" }}>
                        {i18n(loc, "theme.lockedHint").replace(
                          "{name}",
                          themeLabel(prefs.themeStyle),
                        )}
                      </p>
                    ) : null}
                    <label
                      className="settings-field"
                      style={{ marginTop: "0.75rem" }}
                    >
                      <span>{i18n(loc, "theme.fontSize")}</span>
                      <select
                        value={prefs.fontSize}
                        onChange={(e) =>
                          updatePrefs({
                            fontSize: e.target.value as AppPrefs["fontSize"],
                          })
                        }
                      >
                        <option value="normal">{i18n(loc, "theme.fontNormal")}</option>
                        <option value="large">{i18n(loc, "theme.fontLarge")}</option>
                      </select>
                    </label>
                  </div>

                  {prefs.themeStyle === "custom" ? (
                  <div className="settings-card">
                    <h5>{i18n(loc, "theme.palette")}</h5>
                    <p className="muted small" style={{ marginTop: 0 }}>
                      {i18n(loc, "theme.paletteHint")}
                    </p>
                    <div
                      className="theme-palette-grid"
                      role="listbox"
                      aria-label={i18n(loc, "theme.palette")}
                    >
                      {(() => {
                        const customStyle = getThemeStyle("custom");
                        if (customStyle.locked) return null;
                        return customStyle.palettes.map((p) => {
                          const active = prefs.themePalette === p.id;
                          return (
              <button
                              key={p.id}
                type="button"
                              role="option"
                              aria-selected={active}
                              className={`theme-palette-card${active ? " is-active" : ""}`}
                              onClick={() =>
                                updatePrefs({ themePalette: p.id })
                              }
                            >
                              <span
                                className="theme-palette-chip"
                                style={{
                                  background: `linear-gradient(90deg, ${p.tokens.bg}, ${p.tokens.panel} 55%, ${p.tokens.accent})`,
                                }}
                              />
                              <span className="theme-palette-meta">
                                <strong>{p.label}</strong>
                                <em>
                                  {p.tokens.scheme === "dark" ? i18n(loc, "theme.dark") : i18n(loc, "theme.light")}
                                </em>
                              </span>
                            </button>
                          );
                        });
                      })()}
                      <button
                        type="button"
                        role="option"
                        aria-selected={prefs.themePalette === "custom"}
                        className={`theme-palette-card${
                          prefs.themePalette === "custom" ? " is-active" : ""
                        }`}
                        onClick={() =>
                          updatePrefs({ themePalette: "custom" })
                        }
                      >
                        <span
                          className="theme-palette-chip"
                          style={{
                            background: `linear-gradient(90deg, ${prefs.customBg}, ${prefs.customAccent})`,
                          }}
                        />
                        <span className="theme-palette-meta">
                          <strong>{i18n(loc, "theme.customColors")}</strong>
                          <em>{i18n(loc, "theme.picker")}</em>
                        </span>
              </button>
            </div>
                    {prefs.themePalette === "custom" && (
                      <div className="theme-custom-studio">
                        <div
                          className="theme-custom-preview"
                          style={{ background: prefs.customBg }}
                        >
                          <div className="theme-custom-preview-card">
                            <span
                              className="theme-custom-preview-chip"
                              style={{ background: prefs.customAccent }}
                            />
                            <div>
                              <strong style={{ color: prefs.customAccent }}>
                                {i18n(loc, "theme.preview")}
                              </strong>
                              <em
                                style={{
                                  color:
                                    prefs.customScheme === "dark"
                                      ? "#9aa3ad"
                                      : "#5c6570",
                                }}
                              >
                                {prefs.customScheme === "dark" ? i18n(loc, "theme.dark") : i18n(loc, "theme.light")}{" "}
                                · {prefs.customAccent}
                              </em>
                            </div>
                            <button
                              type="button"
                              className="theme-custom-preview-btn"
                              style={{
                                background: prefs.customAccent,
                                color:
                                  prefs.customScheme === "dark"
                                    ? "#0c121c"
                                    : "#fff",
                              }}
                            >
                              {i18n(loc, "theme.accentBtn")}
                            </button>
                          </div>
                        </div>

                        <div
                          className="theme-custom-scheme"
                          role="radiogroup"
                          aria-label={i18n(loc, "theme.schemeAria")}
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={prefs.customScheme === "light"}
                            className={
                              prefs.customScheme === "light" ? "is-on" : ""
                            }
                            onClick={() =>
                              updatePrefs({ customScheme: "light" })
                            }
                          >
                            {i18n(loc, "theme.light")}
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={prefs.customScheme === "dark"}
                            className={
                              prefs.customScheme === "dark" ? "is-on" : ""
                            }
                            onClick={() =>
                              updatePrefs({ customScheme: "dark" })
                            }
                          >
                            {i18n(loc, "theme.dark")}
                          </button>
                        </div>

                        <div className="theme-custom-swatches">
                          <label className="theme-custom-swatch">
                            <span
                              className="theme-custom-swatch-disc"
                              style={{ background: prefs.customAccent }}
                            >
            <input
                                type="color"
                                value={prefs.customAccent}
              onChange={(e) =>
                                  updatePrefs({
                                    customAccent: e.target.value,
                                  })
              }
                                aria-label={i18n(loc, "theme.accent")}
            />
                            </span>
                            <span className="theme-custom-swatch-meta">
                              <strong>{i18n(loc, "theme.accent")}</strong>
                              <em>{prefs.customAccent}</em>
                            </span>
          </label>
                          <label className="theme-custom-swatch">
                            <span
                              className="theme-custom-swatch-disc is-bg"
                              style={{ background: prefs.customBg }}
                            >
            <input
                                type="color"
                                value={prefs.customBg}
              onChange={(e) =>
                                  updatePrefs({ customBg: e.target.value })
              }
                                aria-label={i18n(loc, "theme.bg")}
            />
                            </span>
                            <span className="theme-custom-swatch-meta">
                              <strong>{i18n(loc, "theme.bg")}</strong>
                              <em>{prefs.customBg}</em>
                            </span>
          </label>
                        </div>

                        <div className="theme-custom-presets" aria-label={i18n(loc, "appearance.quickColors")}>
                          {(
                            [
                              "#1a7a62",
                              "#3d8b5a",
                              "#5eb0ff",
                              "#8e7dff",
                              "#e07a5f",
                              "#c49a2a",
                              "#5b6b7c",
                              "#2ee6a8",
                            ] as const
                          ).map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              className={
                                "theme-custom-preset" +
                                (prefs.customAccent.toLowerCase() === hex
                                  ? " is-on"
                                  : "")
                              }
                              style={{ background: hex }}
                              title={hex}
                              aria-label={`${i18n(loc, "theme.accent")} ${hex}`}
                              onClick={() =>
                                updatePrefs({ customAccent: hex })
                              }
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  ) : null}

                  <div className="settings-pane-intro appearance-bg-intro">
                    <h4>{i18n(loc, "appearance.bgTitle")}</h4>
                    <p className="muted small">
                      {i18n(loc, "appearance.bgHint")}
                    </p>
                  </div>

                  <div className="wallpaper-panel">
                    <div className="wallpaper-panel-head">
                      <h4>{i18n(loc, "appearance.loadBg")}</h4>
                      <p className="muted small">
                        {i18n(loc, "appearance.loadBgHint")}
                      </p>
                    </div>
                    <div className="wallpaper-mode-tabs" role="tablist">
                      <button
                        type="button"
                        className={loadWpMode === "static" ? "is-active" : ""}
                        onClick={() => setLoadWpMode("static")}
                      >
                        {i18n(loc, "appearance.staticWp")}
                      </button>
                      <button
                        type="button"
                        className={loadWpMode === "dynamic" ? "is-active" : ""}
                        onClick={() => setLoadWpMode("dynamic")}
                      >
                        {i18n(loc, "appearance.dynamicWp")}
                      </button>
                    </div>
                    <div className="wallpaper-preview-frame">
                      {prefs.wallpaperKind === "image" && wallpaperUrl ? (
                        <img
                          className="wallpaper-preview-media"
                          src={wallpaperUrl}
                          alt={i18n(loc, "appearance.loadPreviewAlt")}
                        />
                      ) : prefs.wallpaperKind === "video" && wallpaperUrl ? (
                        <video
                          className="wallpaper-preview-media"
                          src={wallpaperUrl}
                          muted
                          autoPlay
                          loop
                          playsInline
                        />
                      ) : (
                        <div className="wallpaper-preview-empty">
                          <span>{i18n(loc, "appearance.noLoadWp")}</span>
                          <span className="muted small">
                            {i18n(loc, "appearance.noLoadWpHint")}
                          </span>
                        </div>
                      )}
                      {prefs.wallpaperKind !== "none" && (
                        <span className="wallpaper-preview-badge">
                          {prefs.wallpaperKind === "video" ? i18n(loc, "appearance.dynamic") : i18n(loc, "appearance.static")}
                        </span>
                      )}
                    </div>
                    <div className="row-actions wallpaper-actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy || weWpBusy}
                        onClick={() => void openWallpaperEnginePicker("load")}
                      >
                        {weWpBusy && wePickerSlot === "load"
                          ? i18n(loc, "appearance.reading")
                          : i18n(loc, "appearance.getWp")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          void (async () => {
                            const selected = await open({
                              multiple: false,
                              title:
                                loadWpMode === "dynamic"
                                  ? i18n(loc, "appearance.pickDyn")
                                  : i18n(loc, "appearance.pickStatic"),
                              filters: [
                                loadWpMode === "dynamic"
                                  ? {
                                      name: i18n(loc, "appearance.filterVideo"),
                                      extensions: ["mp4", "webm", "mov"],
                                    }
                                  : {
                                      name: i18n(loc, "appearance.filterImage"),
                                      extensions: [
                                        "png",
                                        "jpg",
                                        "jpeg",
                                        "webp",
                                        "gif",
                                        "bmp",
                                      ],
                                    },
                              ],
                            });
                            if (typeof selected !== "string") return;
                            try {
                              const saved = await api.importWallpaper(
                                selected,
                                "load",
                              );
                              const kind =
                                loadWpMode === "dynamic" ? "video" : "image";
                              updatePrefs({
                                wallpaperPath: saved,
                                wallpaperKind: kind,
                              });
                              setNotice(
                                kind === "video"
                                  ? i18n(loc, "appearance.setDyn")
                                  : i18n(loc, "appearance.setStatic"),
                              );
                            } catch (e) {
                              setError(failureLine(e));
                            }
                          })();
                        }}
                      >
                        {i18n(loc, "appearance.localFile")}
                      </button>
                      <button
                        type="button"
                        disabled={busy || prefs.wallpaperKind === "none"}
                        onClick={() => {
                          void (async () => {
                            try {
                              await api.clearWallpaper("load");
                            } catch {
                              /* ignore */
                            }
                            updatePrefs({
                              wallpaperPath: "",
                              wallpaperKind: "none",
                            });
                            setNotice(i18n(loc, "appearance.clearedLoad"));
                          })();
                        }}
                      >
                        {i18n(loc, "appearance.clear")}
                      </button>
                    </div>
                    <div
                      className={`wallpaper-sliders${
                        prefs.wallpaperKind === "none" ? " is-disabled" : ""
                      }`}
                    >
                      <label className="wallpaper-slider-row">
                        <span>
                          <em>{i18n(loc, "appearance.loadScrim")}</em>
                          <strong>{prefs.wallpaperLoadScrim}%</strong>
                        </span>
                <input
                          type="range"
                          min={0}
                          max={90}
                          value={prefs.wallpaperLoadScrim}
                          disabled={prefs.wallpaperKind === "none"}
                          onChange={(e) =>
                            updatePrefs({
                              wallpaperLoadScrim: Number(e.target.value),
                            })
                          }
                        />
                        <span className="muted small">
                          {i18n(loc, "appearance.loadScrimHint")}
                        </span>
              </label>
                    </div>
                    <div className="wallpaper-sliders">
                      <label className="wallpaper-slider-row">
                        <span>
                          <em>{i18n(loc, "appearance.panelOpacity")}</em>
                          <strong>{prefs.welcomePanelOpacity}%</strong>
                        </span>
                        <input
                          type="range"
                          min={20}
                          max={100}
                          value={prefs.welcomePanelOpacity}
                          onChange={(e) =>
                            updatePrefs({
                              welcomePanelOpacity: Number(e.target.value),
                            })
                          }
                        />
                        <span className="muted small">
                          {i18n(loc, "appearance.panelOpacityHint")}
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="wallpaper-panel">
                    <div className="wallpaper-panel-head">
                      <h4>{i18n(loc, "appearance.termBg")}</h4>
                      <p className="muted small">
                        {i18n(loc, "appearance.termBgHint")}
                      </p>
                    </div>
                    <div className="wallpaper-preview-frame">
                      {prefs.terminalWallpaperKind === "image" &&
                      terminalWallpaperUrl ? (
                        <img
                          className="wallpaper-preview-media"
                          src={terminalWallpaperUrl}
                          alt={i18n(loc, "appearance.termPreviewAlt")}
                        />
                      ) : (
                        <div className="wallpaper-preview-empty">
                          <span>{i18n(loc, "appearance.noTermWp")}</span>
                          <span className="muted small">
                            {i18n(loc, "appearance.noTermWpHint")}
                          </span>
                        </div>
                      )}
                      {prefs.terminalWallpaperKind === "image" && (
                        <span className="wallpaper-preview-badge">{i18n(loc, "appearance.static")}</span>
                      )}
                    </div>
                    <div className="row-actions wallpaper-actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy || weWpBusy}
                        onClick={() =>
                          void openWallpaperEnginePicker("terminal")
                        }
                      >
                        {weWpBusy && wePickerSlot === "terminal"
                          ? i18n(loc, "appearance.reading")
                          : i18n(loc, "appearance.getWp")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          void (async () => {
                            const selected = await open({
                              multiple: false,
                              title: i18n(loc, "appearance.pickTerm"),
                              filters: [
                                {
                                  name: i18n(loc, "appearance.filterImage"),
                                  extensions: [
                                    "png",
                                    "jpg",
                                    "jpeg",
                                    "webp",
                                    "gif",
                                    "bmp",
                                  ],
                                },
                              ],
                            });
                            if (typeof selected !== "string") return;
                            try {
                              const saved = await api.importWallpaper(
                                selected,
                                "terminal",
                              );
                              updatePrefs({
                                terminalWallpaperPath: saved,
                                terminalWallpaperKind: "image",
                              });
                              setNotice(i18n(loc, "appearance.setTerm"));
                            } catch (e) {
                              setError(failureLine(e));
                            }
                          })();
                        }}
                      >
                        {i18n(loc, "appearance.localImage")}
                      </button>
              <button
                type="button"
                disabled={
                          busy || prefs.terminalWallpaperKind === "none"
                        }
                        onClick={() => {
                          void (async () => {
                            try {
                              await api.clearWallpaper("terminal");
                            } catch {
                              /* ignore */
                            }
                            updatePrefs({
                              terminalWallpaperPath: "",
                              terminalWallpaperKind: "none",
                            });
                            setNotice(i18n(loc, "appearance.clearedTerm"));
                          })();
                        }}
                      >
                        {i18n(loc, "appearance.clear")}
                      </button>
                    </div>
                    <div
                      className={`wallpaper-sliders${
                        prefs.terminalWallpaperKind === "none"
                          ? " is-disabled"
                          : ""
                      }`}
                    >
                      <label className="wallpaper-slider-row">
                        <span>
                          <em>{i18n(loc, "appearance.termScrim")}</em>
                          <strong>{prefs.terminalWallpaperScrim}%</strong>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={90}
                          value={prefs.terminalWallpaperScrim}
                          disabled={prefs.terminalWallpaperKind === "none"}
                          onChange={(e) =>
                            updatePrefs({
                              terminalWallpaperScrim: Number(e.target.value),
                            })
                          }
                        />
                        <span className="muted small">
                          {i18n(loc, "appearance.termScrimHint")}
                        </span>
                      </label>
                    </div>
                  </div>
                </section>

  );
}
