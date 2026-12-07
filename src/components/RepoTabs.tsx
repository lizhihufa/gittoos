import { folderName } from "../remoteLabels";

type Props = {
  openRepos: string[];
  repoPath: string | null;
  busy: boolean;
  onOpen: (path: string) => void;
  onClose: (path: string) => void;
  onGoHome: () => void;
};

export function RepoTabs({
  openRepos,
  repoPath,
  busy,
  onOpen,
  onClose,
  onGoHome,
}: Props) {
  if (openRepos.length === 0) return null;
  return (
    <div className="repo-tabs" role="tablist" aria-label="已打开仓库">
      {openRepos.map((path) => (
        <div
          key={path}
          className={`repo-tab ${path === repoPath ? "active" : ""}`}
          role="tab"
          aria-selected={path === repoPath}
        >
          <button
            type="button"
            className="repo-tab-open"
            disabled={busy}
            title={path}
            onClick={() => {
              if (path !== repoPath) onOpen(path);
            }}
          >
            {folderName(path)}
          </button>
          <button
            type="button"
            className="repo-tab-close"
            disabled={busy}
            title="关闭标签"
            aria-label={`关闭 ${folderName(path)}`}
            onClick={() => onClose(path)}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className="repo-tab-add"
        disabled={busy}
        title="回到首页，打开或克隆仓库"
        aria-label="回到首页，打开或克隆仓库"
        onClick={onGoHome}
      >
        +
      </button>
    </div>
  );
}
