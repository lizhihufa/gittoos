import type { ThemeStyleId } from "../../themeCatalog";

export type ChartSkin = ThemeStyleId;

type DayPair = [string, number];
type AuthorPair = [string, number];

type CalDay = {
  date: string;
  count: number;
  level: number;
  dayOfMonth: number;
  inMonth: boolean;
};

type HeatRow = { path: string; name: string; depth: number; count: number };

function bambooNodes(pct: number): number {
  return Math.max(2, Math.min(6, Math.round((pct / 100) * 5) + 1));
}

function crystalShards(pct: number): number {
  return Math.max(2, Math.min(5, Math.round((pct / 100) * 4) + 1));
}

/** Activity vertical bars — markup differs by theme skin. */
export function ThemedActivityBars(props: {
  skin: ChartSkin;
  days: DayPair[];
  max: number;
  ariaLabel: string;
}) {
  const { skin, days, max, ariaLabel } = props;
  return (
    <div
      className={`overview-bars overview-bars--${skin}`}
      role="img"
      aria-label={ariaLabel}
    >
      {days.map(([day, n]) => {
        const pct = Math.max(8, (n / max) * 100);
        const title = `${day}: ${n}`;
        if (skin === "inkwash") {
          const nodes = bambooNodes(pct);
          return (
            <div key={day} className="overview-bar-col" title={title}>
              <div className="overview-bar overview-bar--bamboo" style={{ height: `${pct}%` }}>
                {Array.from({ length: nodes }, (_, i) => (
                  <span key={i} className="bamboo-node" />
                ))}
              </div>
              <span className="overview-bar-label">{day.slice(5)}</span>
            </div>
          );
        }
        if (skin === "tech") {
          return (
            <div key={day} className="overview-bar-col" title={title}>
              <div className="overview-bar-rail" aria-hidden="true" />
              <div className="overview-bar overview-bar--tech" style={{ height: `${pct}%` }}>
                <i className="overview-bar-cap" />
                <i className="overview-bar-fill" />
              </div>
              <span className="overview-bar-label">{day.slice(5)}</span>
            </div>
          );
        }
        if (skin === "cyberpunk") {
          return (
            <div key={day} className="overview-bar-col" title={title}>
              <div className="overview-bar overview-bar--cyber" style={{ height: `${pct}%` }}>
                <i className="overview-bar-fill" />
                <i className="overview-bar-circuit" />
              </div>
              <span className="overview-bar-label">{day.slice(5)}</span>
            </div>
          );
        }
        if (skin === "fantasy") {
          const shards = crystalShards(pct);
          return (
            <div key={day} className="overview-bar-col" title={title}>
              <div
                className="overview-bar overview-bar--crystal"
                style={{ height: `${pct}%` }}
              >
                <span className="overview-crystal-cluster" aria-hidden="true">
                  {Array.from({ length: shards }, (_, i) => (
                    <i
                      key={i}
                      className={`overview-crystal-shard is-${(i % 3) + 1}`}
                      style={{ animationDelay: `${i * 0.12}s` }}
                    />
                  ))}
                </span>
                <i className="overview-bar-crystal-tip" />
                <i className="overview-bar-fill" />
              </div>
              <span className="overview-bar-label">{day.slice(5)}</span>
            </div>
          );
        }
        return (
          <div key={day} className="overview-bar-col" title={title}>
            <div className="overview-bar" style={{ height: `${pct}%` }} />
            <span className="overview-bar-label">{day.slice(5)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Author horizontal bars. */
export function ThemedAuthorBars(props: {
  skin: ChartSkin;
  list: AuthorPair[];
  max: number;
}) {
  const { skin, list, max } = props;
  if (skin === "fantasy") {
    return (
      <ul className="overview-hbars overview-hbars--fantasy overview-starpaths">
        {list.map(([name, n], idx) => {
          const pct = (n / max) * 100;
          return (
            <li key={name}>
              <div className="overview-hbar-meta">
                <span title={name}>{name}</span>
                <span className="muted">{n}</span>
              </div>
              <div className="overview-starpath" aria-hidden="true">
                <i className="overview-starpath-glow" style={{ width: `${pct}%` }} />
                <i className="overview-starpath-line" style={{ width: `${pct}%` }} />
                <b
                  className="overview-starpath-node"
                  style={{ left: `calc(${pct}% - 5px)` }}
                />
                <b
                  className="overview-starpath-node is-mid"
                  style={{ left: `calc(${Math.max(12, pct * 0.55)}% - 3px)` }}
                />
                <b
                  className="overview-starpath-node is-start"
                  style={{ animationDelay: `${idx * 0.15}s` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <ul className={`overview-hbars overview-hbars--${skin}`}>
      {list.map(([name, n]) => (
        <li key={name}>
          <div className="overview-hbar-meta">
            <span title={name}>{name}</span>
            <span className="muted">{n}</span>
          </div>
          <div
            className="overview-hbar-track"
            data-ticks={
              skin === "tech" || skin === "cyberpunk" ? "1" : undefined
            }
          >
            <i style={{ width: `${(n / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Month-grid contribution calendar (Sun–Sat columns). */
export function ThemedCalendar(props: {
  skin: ChartSkin;
  weeks: CalDay[][];
  weekdays: string[];
  monthLabel: string;
  ariaLabel: string;
  canPrev?: boolean;
  canNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const {
    skin,
    weeks,
    weekdays,
    monthLabel,
    ariaLabel,
    canPrev = false,
    canNext = false,
    onPrev,
    onNext,
  } = props;
  return (
    <div
      className={`overview-calendar overview-calendar--month overview-calendar--${skin}`}
      role="group"
      aria-label={ariaLabel}
    >
      {skin === "fantasy" ? (
        <>
          <div className="overview-calendar-nebula" aria-hidden="true" />
          <svg className="overview-constellation" aria-hidden="true">
            <line x1="10%" y1="22%" x2="28%" y2="48%" />
            <line x1="28%" y1="48%" x2="46%" y2="18%" />
            <line x1="46%" y1="18%" x2="64%" y2="52%" />
            <line x1="64%" y1="52%" x2="82%" y2="30%" />
            <line x1="28%" y1="48%" x2="52%" y2="72%" />
            <circle cx="28%" cy="48%" r="2.2" />
            <circle cx="46%" cy="18%" r="1.8" />
            <circle cx="64%" cy="52%" r="2" />
            <circle cx="82%" cy="30%" r="1.6" />
          </svg>
        </>
      ) : null}
      <div className="overview-calendar-toolbar">
        <button
          type="button"
          className="overview-calendar-nav"
          disabled={!canPrev}
          aria-label="prev"
          onClick={onPrev}
        >
          ‹
        </button>
        <strong className="overview-calendar-month">{monthLabel}</strong>
        <button
          type="button"
          className="overview-calendar-nav"
          disabled={!canNext}
          aria-label="next"
          onClick={onNext}
        >
          ›
        </button>
      </div>
      <div className="overview-calendar-weekdays" aria-hidden>
        {weekdays.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="overview-calendar-grid">
        {weeks.map((week, wi) => (
          <div key={wi} className="overview-calendar-week">
            {week.map((day) => (
              <span
                key={day.date}
                className={`overview-calendar-cell level-${
                  day.inMonth ? day.level : 0
                }${day.inMonth ? "" : " is-out"}${
                  day.inMonth && day.count > 0 ? " has-commits" : ""
                }`}
                title={
                  day.inMonth ? `${day.date}: ${day.count}` : undefined
                }
              >
                {day.dayOfMonth}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Change heat rows. */
export function ThemedHeat(props: {
  skin: ChartSkin;
  rows: HeatRow[];
  max: number;
}) {
  const { skin, rows, max } = props;
  return (
    <ul className={`overview-heat overview-heat--${skin}`}>
      {rows.map((row) => (
        <li key={row.path} title={row.path}>
          <span
            className="overview-heat-name"
            style={{ paddingLeft: `${row.depth * 10}px` }}
          >
            {row.name}
          </span>
          <span className="overview-heat-bar">
            <i
              style={{
                width: `${Math.max(8, (row.count / max) * 100)}%`,
                opacity: 0.35 + (row.count / max) * 0.65,
              }}
            />
          </span>
          <span className="muted small">{row.count}</span>
        </li>
      ))}
    </ul>
  );
}

/** Stat card crystal cluster (fantasy only). */
export function FantasyStatCrystals() {
  return (
    <span className="overview-stat-crystals" aria-hidden="true">
      <i className="is-a" />
      <i className="is-b" />
      <i className="is-c" />
      <i className="is-d" />
    </span>
  );
}
