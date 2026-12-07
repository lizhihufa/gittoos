import {
  Component,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import Vditor from "vditor";
import "vditor/dist/index.css";
import { t as i18n } from "../i18n";

export type MdAction =
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "link"
  | "h2"
  | "h3"
  | "ul"
  | "ol"
  | "quote"
  | "hr"
  | "codeBlock"
  | "table";

type Props = {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  placeholder?: string;
  locale?: string;
  buildTable?: () => string;
};

type MenuState = { x: number; y: number };

/** Prefer same-origin /vditor (copied by scripts/copy-vditor.mjs). */
function vditorCdn(): string {
  try {
    return new URL("vditor", window.location.href).href.replace(/\/$/, "");
  } catch {
    return "/vditor";
  }
}

function currentScheme(): "dark" | "classic" {
  return document.documentElement.dataset.scheme === "dark" ? "dark" : "classic";
}

function contentTheme(): string {
  return document.documentElement.dataset.scheme === "dark" ? "dark" : "light";
}

function mdSnippet(action: MdAction, tableText?: string): string {
  switch (action) {
    case "bold":
      return "**bold**";
    case "italic":
      return "*italic*";
    case "strike":
      return "~~text~~";
    case "code":
      return "`code`";
    case "link":
      return "[text](https://)";
    case "h2":
      return "## heading";
    case "h3":
      return "### heading";
    case "ul":
      return "- item";
    case "ol":
      return "1. item";
    case "quote":
      return "> quote";
    case "hr":
      return "---";
    case "codeBlock":
      return "```\ncode\n```";
    case "table":
      return tableText || "| A | B |\n| --- | --- |\n|  |  |";
  }
}

function wrapOrInsert(editor: Vditor, action: MdAction, tableText?: string) {
  const selected = editor.getSelection() || "";
  if (action === "bold") {
    editor.updateValue(selected ? `**${selected}**` : "**bold**");
    return;
  }
  if (action === "italic") {
    editor.updateValue(selected ? `*${selected}*` : "*italic*");
    return;
  }
  if (action === "strike") {
    editor.updateValue(selected ? `~~${selected}~~` : "~~text~~");
    return;
  }
  if (action === "code") {
    editor.updateValue(selected ? `\`${selected}\`` : "`code`");
    return;
  }
  if (action === "link") {
    editor.updateValue(`[${selected || "text"}](https://)`);
    return;
  }
  if (action === "h2" || action === "h3") {
    const prefix = action === "h2" ? "## " : "### ";
    if (selected) {
      editor.updateValue(
        selected
          .split("\n")
          .map((line) => (line.trim() ? `${prefix}${line}` : line))
          .join("\n"),
      );
    } else {
      editor.insertMD(mdSnippet(action));
    }
    return;
  }
  if (action === "ul" || action === "ol" || action === "quote") {
    if (selected) {
      const rewritten = selected
        .split("\n")
        .map((line, i) => {
          if (!line.trim()) return line;
          if (action === "ul") return `- ${line}`;
          if (action === "ol") return `${i + 1}. ${line}`;
          return `> ${line}`;
        })
        .join("\n");
      editor.updateValue(rewritten);
    } else {
      editor.insertMD(mdSnippet(action));
    }
    return;
  }
  editor.insertMD(mdSnippet(action, tableText));
}

function FallbackTextarea(props: Props & { menu: MenuState | null; setMenu: (m: MenuState | null) => void }) {
  const loc = props.locale || "zh-CN";
  const ref = useRef<HTMLTextAreaElement | null>(null);

  function openMenu(e: ReactMouseEvent) {
    if (props.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const pad = 8;
    const x = Math.min(e.clientX, window.innerWidth - 188 - pad);
    const y = Math.min(e.clientY, window.innerHeight - 420 - pad);
    props.setMenu({ x: Math.max(pad, x), y: Math.max(pad, y) });
  }

  function insert(text: string) {
    const el = ref.current;
    if (!el) {
      props.onChange(props.value ? `${props.value}\n${text}` : text);
      return;
    }
    const start = el.selectionStart ?? props.value.length;
    const end = el.selectionEnd ?? start;
    const next = `${props.value.slice(0, start)}${text}${props.value.slice(end)}`;
    props.onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + text.length;
      el.setSelectionRange(pos, pos);
    });
  }

  return (
    <>
      <textarea
        ref={ref}
        className="release-notes-input"
        data-allow-context-menu
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={props.placeholder}
        rows={10}
        disabled={props.disabled}
        onContextMenu={openMenu}
      />
      {props.menu ? (
        <MdContextMenu
          loc={loc}
          menu={props.menu}
          onClose={() => props.setMenu(null)}
          onAction={(action) => {
            const table =
              action === "table"
                ? props.buildTable?.() || "| A | B |\n| --- | --- |\n|  |  |"
                : undefined;
            insert(mdSnippet(action, table));
            props.setMenu(null);
          }}
        />
      ) : null}
    </>
  );
}

function MdContextMenu(props: {
  loc: string;
  menu: MenuState;
  onClose: () => void;
  onAction: (action: MdAction) => void;
}) {
  useEffect(() => {
    const close = () => props.onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [props]);

  return (
    <div
      className="commit-ctx-menu release-notes-ctx-menu"
      style={{ left: props.menu.x, top: props.menu.y }}
      role="menu"
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {(
        [
          { action: "bold" as const, label: "release.mdBold" },
          { action: "italic" as const, label: "release.mdItalic" },
          { action: "strike" as const, label: "release.mdStrike" },
          { action: "code" as const, label: "release.mdCode" },
          { action: "link" as const, label: "release.mdLink" },
          { sep: true },
          { action: "h2" as const, label: "release.mdH2" },
          { action: "h3" as const, label: "release.mdH3" },
          { action: "ul" as const, label: "release.mdUl" },
          { action: "ol" as const, label: "release.mdOl" },
          { action: "quote" as const, label: "release.mdQuote" },
          { sep: true },
          { action: "codeBlock" as const, label: "release.mdCodeBlock" },
          { action: "hr" as const, label: "release.mdHr" },
          { action: "table" as const, label: "release.insertTable" },
        ] as Array<
          | { action: MdAction; label: string; sep?: never }
          | { sep: true; action?: never; label?: never }
        >
      ).map((item, idx) =>
        item.sep ? (
          <div key={`sep-${idx}`} className="commit-ctx-sep" role="separator" />
        ) : (
          <button
            key={item.action}
            type="button"
            role="menuitem"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => props.onAction(item.action)}
          >
            {i18n(props.loc, item.label)}
          </button>
        ),
      )}
    </div>
  );
}

class EditorErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { error: boolean }
> {
  state = { error: false };

  static getDerivedStateFromError() {
    return { error: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[LiveMarkdownEditor]", error, info);
  }

  render() {
    if (this.state.error) return this.props.fallback;
    return this.props.children;
  }
}

function VditorEditor(props: Props) {
  const loc = props.locale || "zh-CN";
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Vditor | null>(null);
  const readyRef = useRef(false);
  const onChangeRef = useRef(props.onChange);
  const valueRef = useRef(props.value);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);

  onChangeRef.current = props.onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    readyRef.current = false;
    const cdn = vditorCdn();
    let editor: Vditor;

    try {
      editor = new Vditor(host, {
        cdn,
        // Load lute from same-origin bundle path (avoids default unpkg).
        _lutePath: `${cdn}/dist/js/lute/lute.min.js`,
        mode: "ir",
        value: valueRef.current,
        placeholder: props.placeholder || "",
        lang: loc.toLowerCase().startsWith("zh") ? "zh_CN" : "en_US",
        theme: currentScheme(),
        icon: "material",
        height: "auto",
        minHeight: 220,
        cache: { enable: false },
        toolbarConfig: { hide: true, pin: false },
        toolbar: [],
        preview: {
          delay: 0,
          hljs: { enable: true, lineNumber: false, style: "github" },
          theme: { current: contentTheme() },
          markdown: { toc: false, mark: true },
          actions: [],
        },
        hint: { emoji: {} },
        after: () => {
          if (disposed) return;
          readyRef.current = true;
          setReady(true);
          try {
            if (props.disabled) editor.disabled();
          } catch {
            /* ignore */
          }
        },
        input: (md) => {
          valueRef.current = md;
          onChangeRef.current(md);
        },
        blur: () => {
          if (!readyRef.current) return;
          try {
            const md = editor.getValue();
            if (md !== valueRef.current) {
              valueRef.current = md;
              onChangeRef.current(md);
            }
          } catch {
            /* ignore pre-init blur */
          }
        },
      });
    } catch (e) {
      console.error("[Vditor] construct failed", e);
      setFailed(true);
      return;
    }

    editorRef.current = editor;

    // If lute/i18n never loads, don't leave the UI hung forever.
    const failTimer = window.setTimeout(() => {
      if (!disposed && !readyRef.current) {
        console.error("[Vditor] init timeout (cdn?)", cdn);
        setFailed(true);
      }
    }, 8000);

    const themeObserver = new MutationObserver(() => {
      if (!readyRef.current || !editorRef.current) return;
      try {
        editorRef.current.setTheme(currentScheme(), contentTheme());
      } catch {
        /* ignore */
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-scheme"],
    });

    return () => {
      disposed = true;
      window.clearTimeout(failTimer);
      themeObserver.disconnect();
      readyRef.current = false;
      setReady(false);
      editorRef.current = null;
      try {
        editor.destroy();
      } catch {
        /* destroy before after() is unsafe; ignore */
      }
    };
    // Mount once per open; value synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !ready) return;
    if (props.value === valueRef.current) return;
    try {
      if (props.value === editor.getValue()) {
        valueRef.current = props.value;
        return;
      }
      valueRef.current = props.value;
      editor.setValue(props.value, true);
    } catch (e) {
      console.error("[Vditor] setValue failed", e);
    }
  }, [props.value, ready]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !ready) return;
    try {
      if (props.disabled) editor.disabled();
      else editor.enable();
    } catch {
      /* ignore */
    }
  }, [props.disabled, ready]);

  if (failed) {
    return (
      <FallbackTextarea
        {...props}
        menu={menu}
        setMenu={setMenu}
      />
    );
  }

  function openMenu(e: ReactMouseEvent) {
    if (props.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const pad = 8;
    const x = Math.min(e.clientX, window.innerWidth - 188 - pad);
    const y = Math.min(e.clientY, window.innerHeight - 420 - pad);
    setMenu({ x: Math.max(pad, x), y: Math.max(pad, y) });
  }

  function runAction(action: MdAction) {
    const editor = editorRef.current;
    if (!editor || !readyRef.current) {
      setMenu(null);
      return;
    }
    try {
      editor.focus();
      const table =
        action === "table"
          ? props.buildTable?.() || "| A | B |\n| --- | --- |\n|  |  |"
          : undefined;
      wrapOrInsert(editor, action, table);
      const md = editor.getValue();
      valueRef.current = md;
      onChangeRef.current(md);
    } catch (e) {
      console.error("[Vditor] action failed", e);
    }
    setMenu(null);
  }

  return (
    <div
      className={`live-md-vditor${props.disabled ? " is-disabled" : ""}`}
      data-allow-context-menu
      onContextMenu={openMenu}
    >
      <div ref={hostRef} className="live-md-vditor-host" />
      {!ready ? (
        <div className="muted small live-md-loading">加载编辑器…</div>
      ) : null}
      {menu ? (
        <MdContextMenu
          loc={loc}
          menu={menu}
          onClose={() => setMenu(null)}
          onAction={runAction}
        />
      ) : null}
    </div>
  );
}

export function LiveMarkdownEditor(props: Props) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  return (
    <EditorErrorBoundary
      fallback={
        <FallbackTextarea {...props} menu={menu} setMenu={setMenu} />
      }
    >
      <VditorEditor {...props} />
    </EditorErrorBoundary>
  );
}
