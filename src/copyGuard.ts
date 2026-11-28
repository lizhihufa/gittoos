/** Soft lock against copying text inside the app when prefs.allowCopy is false. */

let allowCopy = true;
let installed = false;
let clipboardPatched = false;

export function isCopyAllowed(): boolean {
  return allowCopy;
}

export function setCopyAllowed(next: boolean) {
  allowCopy = next;
  if (typeof document !== "undefined") {
    document.documentElement.dataset.allowCopy = next ? "true" : "false";
  }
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
  const original = navigator.clipboard.writeText.bind(navigator.clipboard);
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
