import type { AuthProvider } from "../types";

type Props = {
  notice: string | null;
  noticeSticky: boolean;
  error: string | null;
  authHint: AuthProvider | null;
  onDismissNotice: () => void;
  onDismissError: () => void;
  onOpenAuth: (provider: AuthProvider) => void;
};

export function FloatingToasts({
  notice,
  noticeSticky,
  error,
  authHint,
  onDismissNotice,
  onDismissError,
  onOpenAuth,
}: Props) {
  if (!notice && !error) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {notice && (
        <button
          type="button"
          className={`toast toast-notice${noticeSticky ? " is-sticky" : ""}`}
          title={
            noticeSticky
              ? `${notice}（点击关闭，不会自动消失）`
              : `${notice}（点击关闭）`
          }
          onClick={onDismissNotice}
        >
          <span className="toast-mark" aria-hidden>
            {noticeSticky ? "!" : "i"}
          </span>
          <span className="toast-body">{notice}</span>
          <span className="toast-dismiss" aria-hidden>
            ×
          </span>
        </button>
      )}
      {error && (
        <div className="toast toast-error">
          <span className="toast-mark" aria-hidden>
            !
          </span>
          <div className="toast-error-text">
            <span className="toast-body">
              {error}
              {authHint ? (
                <button
                  type="button"
                  className="toast-login-link"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAuth(authHint);
                  }}
                >
                  登录
                </button>
              ) : null}
            </span>
          </div>
          <button
            type="button"
            className="toast-dismiss-btn"
            aria-label="关闭"
            onClick={onDismissError}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
