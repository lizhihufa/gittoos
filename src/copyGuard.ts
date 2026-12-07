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

/** True for text fields / rich editors where paste & edit menus are needed. */
export function isEditableContextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      'input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]), textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable=true]',
    )
  ) {
    return true;
  }
  // Wiki / Release markdown hosts (Vditor + fallback textarea wrappers)
  if (
    target.closest(
      ".wiki-textarea, .release-notes-input, .live-md-vditor, .live-md-vditor-host, .vditor",
    )
  ) {
    return true;
  }
  // Explicit opt-in for custom app menus that need the event
  if (target.closest("[data-allow-context-menu]")) return true;
  return false;
}

/**
 * Block the WebView native context menu (often Chinese on zh Windows).
 * Editable fields and Wiki/Release editors are exempt so paste / MD insert still work.
 * App-owned menus (history, etc.) still receive the event; only the browser default is stopped.
 */
function onContextMenu(e: MouseEvent) {
  if (isEditableContextTarget(e.target)) return;
  e.preventDefault();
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
  document.addEventListener("contextmenu", onContextMenu, true);
  patchClipboard();
}
