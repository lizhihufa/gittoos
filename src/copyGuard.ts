/** Soft lock against copying text inside the app when prefs.allowCopy is false. */

let allowCopy = true;
let installed = false;
let clipboardPatched = false;
/** Native writeText captured before the guard wraps it. */
let nativeWriteText: ((text: string) => Promise<void>) | null = null;

export function isCopyAllowed(): boolean {
  return allowCopy;
}

export function setCopyAllowed(next: boolean) {
  allowCopy = next;
  if (typeof document !== "undefined") {
    document.documentElement.dataset.allowCopy = next ? "true" : "false";
  }
}

/**
 * App-initiated copy that still works when「允许复制」is off
 * (e.g. history context menu → 复制哈希值).
 */
export async function writeTextExempt(text: string): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    throw new Error("当前环境不支持剪贴板");
  }
  if (!nativeWriteText) {
    nativeWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
  }
  await nativeWriteText(text);
}

function blockIfNeeded(e: Event) {
  if (allowCopy) return;
  e.preventDefault();
  e.stopPropagation();
}

function onKeyDown(e: KeyboardEvent) {
  if (allowCopy) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (key === "c" || key === "x" || key === "insert")) {
    e.preventDefault();
    e.stopPropagation();
  }
  if (e.shiftKey && key === "insert" && (e.ctrlKey || e.metaKey)) {
    /* paste — leave alone */
  }
}

function patchClipboard() {
  if (clipboardPatched || typeof navigator === "undefined") return;
  if (!navigator.clipboard?.writeText) return;
  clipboardPatched = true;
  nativeWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
  const original = nativeWriteText;
  navigator.clipboard.writeText = async (text: string) => {
    if (!allowCopy) {
      return Promise.reject(new Error("复制已在设置中关闭"));
    }
    return original(text);
  };
}

/** Install global listeners once; safe to call repeatedly. */
export function installCopyGuard() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("copy", blockIfNeeded, true);
  document.addEventListener("cut", blockIfNeeded, true);
  document.addEventListener("keydown", onKeyDown, true);
  patchClipboard();
}
