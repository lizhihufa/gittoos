import { useEffect, useState } from "react";
import { t as i18n } from "../i18n";
import {
  clearOpLog,
  formatOpLogTime,
  getOpLog,
  subscribeOpLog,
  type OpLogEntry,
  type OpLogRetry,
} from "../opLogStore";

type Props = {
  locale?: string;
  repoPath?: string | null;
  busy?: boolean;
  onRetry?: (retry: OpLogRetry, entry: OpLogEntry) => void | Promise<void>;
};

export function OpLogPane(props: Props) {
  const loc = props.locale || "zh-CN";
  const [entries, setEntries] = useState<OpLogEntry[]>(() => getOpLog());
  const [onlyCurrent, setOnlyCurrent] = useState(true);

  useEffect(() => subscribeOpLog(() => setEntries(getOpLog())), []);

  const repo = props.repoPath?.trim() || "";
  const norm = (p: string) =>
    p.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const repoKey = repo ? norm(repo) : "";
  const visible =
    onlyCurrent && repoKey
      ? entries.filter(
          (e) => Boolean(e.repoPath) && norm(e.repoPath!) === repoKey,
        )
      : entries;

  return (
    <div className="panel oplog-pane">
      <div className="oplog-head">
        <div>
          <h3>{i18n(loc, "oplog.title")}</h3>
          <p className="muted small">{i18n(loc, "oplog.intro")}</p>
        </div>
        <div className="oplog-head-actions">
          <label className="oplog-filter">
            <input
              type="checkbox"
              checked={onlyCurrent}
              onChange={(e) => setOnlyCurrent(e.target.checked)}
            />
            <span>{i18n(loc, "oplog.onlyCurrent")}</span>
          </label>
          <button
            type="button"
            className="pane-btn pane-btn--soft pane-btn--sm"
            disabled={entries.length === 0}
            onClick={() => clearOpLog()}
          >
            {i18n(loc, "oplog.clear")}
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="oplog-empty muted">{i18n(loc, "oplog.empty")}</div>
      ) : (
        <ul className="oplog-list">
          {visible.map((e) => {
            const canRetry =
              !e.ok &&
              Boolean(e.retry) &&
              Boolean(props.onRetry) &&
              (!e.repoPath ||
                !repoKey ||
                norm(e.repoPath) === repoKey);
            return (
              <li
                key={e.id}
                className={`oplog-row${e.ok ? " is-ok" : " is-fail"}`}
              >
                <div className="oplog-row-main">
                  <span className="oplog-status" aria-hidden>
                    {e.ok ? "✓" : "✕"}
                  </span>
                  <div className="oplog-row-text">
                    <strong>{e.label}</strong>
                    {e.detail ? (
                      <span className="muted small oplog-detail" title={e.detail}>
                        {e.detail}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="oplog-row-meta muted small">
                  <time dateTime={new Date(e.at).toISOString()}>
                    {formatOpLogTime(e.at, loc)}
                  </time>
                  {e.repoPath && !(onlyCurrent && repo) ? (
                    <span className="oplog-repo" title={e.repoPath}>
                      {e.repoPath.replace(/^.*[\\/]/, "")}
                    </span>
                  ) : null}
                  {canRetry ? (
                    <button
                      type="button"
                      className="pane-btn pane-btn--soft pane-btn--sm"
                      disabled={props.busy}
                      onClick={() => {
                        if (e.retry) void props.onRetry?.(e.retry, e);
                      }}
                    >
                      {i18n(loc, "oplog.retry")}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
