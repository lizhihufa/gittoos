/** Lightweight Wiki / Release Markdown → safe HTML (no raw scripts). */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineFormat(text: string): string {
  let s = escapeHtml(text);
  // [[Page]] or [[Page|label]]
  s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, page, label) => {
    const target = String(page).trim();
    const textLabel = String(label ?? page).trim();
    return `<a href="#" class="wiki-link" data-wiki-slug="${escapeHtml(target)}">${escapeHtml(textLabel)}</a>`;
  });
  // [text](url)
  s = s.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>',
  );
  // `code`
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  // ~~strike~~
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  // **bold** / *italic*
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");
  return s;
}

function isTableSep(line: string): boolean {
  return /^\s*\|?[\s:|-]+\|[\s:|-]*\|?\s*$/.test(line) && /---/.test(line);
}

function renderTable(rows: string[]): string {
  if (rows.length === 0) return "";
  const cellsOf = (line: string) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  const head = cellsOf(rows[0] ?? "");
  let bodyStart = 1;
  if (rows[1] && isTableSep(rows[1])) bodyStart = 2;
  const thead = `<thead><tr>${head.map((c) => `<th>${inlineFormat(c)}</th>`).join("")}</tr></thead>`;
  const bodyRows = rows.slice(bodyStart).map((row) => {
    const cells = cellsOf(row);
    return `<tr>${cells.map((c) => `<td>${inlineFormat(c)}</td>`).join("")}</tr>`;
  });
  return `<table>${thead}<tbody>${bodyRows.join("")}</tbody></table>`;
}

/** Convert a subset of Markdown to HTML for Wiki / live preview. */
export function renderWikiMarkdown(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  let inUl = false;
  let inOl = false;
  let inCode = false;
  let codeBuf: string[] = [];

  const closeLists = () => {
    if (inUl) {
      out.push("</ul>");
      inUl = false;
    }
    if (inOl) {
      out.push("</ol>");
      inOl = false;
    }
  };

  while (i < lines.length) {
    const line = lines[i] ?? "";

    if (line.trimStart().startsWith("```")) {
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        closeLists();
        inCode = true;
      }
      i += 1;
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      i += 1;
      continue;
    }

    if (/^\s*$/.test(line)) {
      closeLists();
      i += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      closeLists();
      const level = heading[1]!.length;
      out.push(`<h${level}>${inlineFormat(heading[2]!)}</h${level}>`);
      i += 1;
      continue;
    }

    if (line.trim().startsWith("|")) {
      closeLists();
      const tableRows: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        tableRows.push(lines[i]!);
        i += 1;
      }
      out.push(renderTable(tableRows));
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      closeLists();
      const buf: string[] = [quote[1] ?? ""];
      i += 1;
      while (i < lines.length) {
        const q = /^>\s?(.*)$/.exec(lines[i] ?? "");
        if (!q) break;
        buf.push(q[1] ?? "");
        i += 1;
      }
      out.push(`<blockquote><p>${inlineFormat(buf.join(" "))}</p></blockquote>`);
      continue;
    }

    const ul = /^[-*]\s+(.*)$/.exec(line);
    if (ul) {
      if (inOl) {
        out.push("</ol>");
        inOl = false;
      }
      if (!inUl) {
        out.push("<ul>");
        inUl = true;
      }
      out.push(`<li>${inlineFormat(ul[1]!)}</li>`);
      i += 1;
      continue;
    }

    const ol = /^\d+\.\s+(.*)$/.exec(line);
    if (ol) {
      if (inUl) {
        out.push("</ul>");
        inUl = false;
      }
      if (!inOl) {
        out.push("<ol>");
        inOl = true;
      }
      out.push(`<li>${inlineFormat(ol[1]!)}</li>`);
      i += 1;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      closeLists();
      out.push("<hr />");
      i += 1;
      continue;
    }

    closeLists();
    // Paragraph: merge consecutive non-empty non-special lines
    const para: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i] ?? "";
      if (
        /^\s*$/.test(next) ||
        /^(#{1,6})\s+/.test(next) ||
        /^[-*]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        /^>\s?/.test(next) ||
        next.trim().startsWith("|") ||
        next.trimStart().startsWith("```") ||
        /^---+$/.test(next.trim())
      ) {
        break;
      }
      para.push(next);
      i += 1;
    }
    out.push(`<p>${inlineFormat(para.join(" "))}</p>`);
  }

  if (inCode) {
    out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
  }
  closeLists();
  return out.join("\n");
}

