import { openUrl } from "@tauri-apps/plugin-opener";
import { t as i18n } from "../../i18n";
import {
  FEATURE_PERM_KEYS,
  featurePermLabel,
} from "../../permissions";
import type { AppPrefs } from "../../settingsStore";

type Props = {
  prefs: AppPrefs;
  locale: string;
  updatePrefs: (patch: Partial<AppPrefs>) => void;
};

export function SettingsPermissionsPage({
  prefs,
  locale,
  updatePrefs,
}: Props) {
  const loc = locale || "zh-CN";

  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(loc, "perm.title")}</h4>
        <p className="muted small">{i18n(loc, "perm.hint")}</p>
      </div>
      <div
        className="pref-cards"
        role="group"
        aria-label={i18n(loc, "perm.title")}
      >
        {FEATURE_PERM_KEYS.map((key) => {
          const { title, desc } = featurePermLabel(key, loc);
          const on = prefs.permissions[key];
          return (
            <label key={key} className={`pref-card${on ? " is-on" : ""}`}>
              <input
                type="checkbox"
                checked={on}
                onChange={(e) =>
                  updatePrefs({
                    permissions: {
                      ...prefs.permissions,
                      [key]: e.target.checked,
                    },
                  })
                }
              />
              <span className="pref-card-text">
                <strong>{title}</strong>
                <span>{desc}</span>
              </span>
              <span className="pref-switch" aria-hidden />
            </label>
          );
        })}
      </div>
    </section>
  );
}

export function SettingsPlatformPermsPage({ locale }: Pick<Props, "locale">) {
  const loc = locale || "zh-CN";

  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(loc, "perm.platformSection")}</h4>
        <p className="muted small">{i18n(loc, "perm.platformHint")}</p>
      </div>

      <div className="settings-card perm-platform-block">
        <strong>{i18n(loc, "perm.gh.title")}</strong>
        <div className="perm-platform-links" style={{ marginTop: "0.55rem" }}>
          <button
            type="button"
            className="pane-btn pane-btn--soft pane-btn--sm"
            onClick={() => void openUrl("https://github.com/settings/tokens")}
          >
            {i18n(loc, "perm.gh.openTokens")}
          </button>
        </div>
        <ol className="perm-platform-steps">
          <li>{i18n(loc, "perm.gh.step1")}</li>
          <li>{i18n(loc, "perm.gh.step2")}</li>
          <li>{i18n(loc, "perm.gh.step3")}</li>
        </ol>
      </div>

      <div
        className="settings-card perm-platform-block"
        style={{ marginTop: "0.85rem" }}
      >
        <strong>{i18n(loc, "perm.ge.title")}</strong>
        <div className="perm-platform-links" style={{ marginTop: "0.55rem" }}>
          <button
            type="button"
            className="pane-btn pane-btn--soft pane-btn--sm"
            onClick={() =>
              void openUrl("https://gitee.com/profile/personal_access_tokens")
            }
          >
            {i18n(loc, "perm.ge.openTokens")}
          </button>
        </div>
        <ol className="perm-platform-steps">
          <li>{i18n(loc, "perm.ge.step1")}</li>
          <li>{i18n(loc, "perm.ge.step2")}</li>
          <li>{i18n(loc, "perm.ge.step3")}</li>
        </ol>
      </div>
    </section>
  );
}
