import { ExtraPanePrefsCard } from "../ExtraPanePrefsCard";
import type { ExtraPaneEnabled, ExtraPaneId } from "../../extraPanePrefs";
import { t as i18n } from "../../i18n";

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

export function SettingsLayoutPage({
  locale,
  order,
  enabled,
  onChange,
}: Props) {
  const loc = locale || "zh-CN";

  return (
    <section className="settings-section">
      <div className="settings-pane-intro">
        <h4>{i18n(loc, "nav.layout")}</h4>
        <p className="muted small">{i18n(loc, "nav.layout.desc")}</p>
      </div>
      <ExtraPanePrefsCard
        locale={loc}
        order={order}
        enabled={enabled}
        onChange={onChange}
      />
    </section>
  );
}
