import type { ThemeStyleId } from "./themeCatalog";

const FX_ID = "theme-fx";
const TRAIL_LEN = 14;

function svgCursor(svg: string, x = 5, y = 2): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, auto`;
}

/** Classic arrow: white fill + themed stroke + soft shadow. */
function arrowSvg(stroke: string, tip = stroke): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.2" stdDeviation="1" flood-color="#000" flood-opacity=".28"/></filter></defs><path filter="url(#s)" fill="#fff" stroke="${stroke}" stroke-width="1.55" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><path fill="${tip}" d="M5.5 2.5l8.2 8.2-2.4 2.3z" opacity=".22"/></svg>`;
}

function brushSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="0.8" flood-color="#000" flood-opacity=".3"/></filter></defs><path filter="url(#s)" d="M8 26c6.5-7.5 11-14.5 15.5-20.5-.2 4.5-2.2 10.8-7.8 17.2z" fill="#2a2a28" stroke="#111" stroke-width="1.1"/><path d="M22.8 5.2c1.2-.2 2.4.6 2.2 1.8-.8 1.6-2.2 2.2-3.4 1.6" fill="#444"/><path d="M9.2 24.5c1.6.4 3.2.9 4.2 1.6" fill="none" stroke="#666" stroke-width="1" stroke-linecap="round" opacity=".7"/></svg>`;
}

/** Soft holographic tech pointer — translucent blue glow, not overexposed. */
function techPointerSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="g"><feGaussianBlur stdDeviation="1.05" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><path filter="url(#g)" fill="rgba(150,220,255,.28)" stroke="#5ec8f0" stroke-width="1.45" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><path fill="#9fe0ff" d="M5.5 2.5l7.8 7.8-2.2 2.1z" opacity=".35"/></svg>`;
}

/** Neon cyber pointer with magenta afterimage. */
function cyberPointerSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="g"><feGaussianBlur stdDeviation="1.15" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><path fill="none" stroke="#ff3d9a" stroke-width="1.2" opacity=".55" d="M7 3.2v20l5.4-5.1 3.3 7.7 2.7-1.15-3.2-7.5H23"/><path filter="url(#g)" fill="rgba(45,226,255,.2)" stroke="#2de2ff" stroke-width="1.45" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/></svg>`;
}

/** Soft rounded matte skeuo pointer. */
function softPointerSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.1" stdDeviation="0.9" flood-opacity=".22"/></filter></defs><path filter="url(#s)" fill="#f4f7f5" stroke="#5a8f7b" stroke-width="1.55" stroke-linejoin="round" d="M6 3c0-.3.3-.6.7-.5l16.2 8.1c.5.25.45.95-.08 1.1l-6.3 1.85-2.4 7.2c-.15.45-.75.5-.98.08L6 3z"/></svg>`;
}

function starArrowSvg(a: string, b: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="1.1" flood-color="${a}" flood-opacity=".4"/></filter></defs><path filter="url(#s)" fill="rgba(255,255,255,.88)" stroke="url(#g)" stroke-width="1.5" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><path fill="url(#g)" d="M21.5 6.2l.55 1.7 1.7.55-1.7.55-.55 1.7-.55-1.7-1.7-.55 1.7-.55z" opacity=".9"/><circle cx="24.5" cy="11.5" r="0.7" fill="${a}" opacity=".75"/></svg>`;
}

const THEME_CURSORS: Record<
  ThemeStyleId,
  { def: string; pointer: string; text: string; trail: boolean }
> = {
  qingzhi: {
    def: svgCursor(arrowSvg("#1a7a62", "#3d8b5a")),
    pointer: svgCursor(arrowSvg("#1a7a62", "#3d8b5a")),
    text: "text",
    trail: false,
  },
  custom: {
    def: svgCursor(arrowSvg("#4a5560", "#6b7785")),
    pointer: svgCursor(arrowSvg("#4a5560", "#6b7785")),
    text: "text",
    trail: false,
  },
  inkwash: {
    def: svgCursor(brushSvg(), 8, 24),
    pointer: svgCursor(
      `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="0.8" flood-opacity=".28"/></filter></defs><path filter="url(#s)" fill="#f7f6f2" stroke="#2a2a28" stroke-width="1.5" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><ellipse cx="20" cy="22" rx="4.5" ry="2.6" fill="#2a2a28" opacity=".55"/></svg>`,
    ),
    text: "text",
    trail: true,
  },
  tech: {
    def: svgCursor(techPointerSvg()),
    pointer: svgCursor(techPointerSvg()),
    text: "text",
    trail: true,
  },
  cyberpunk: {
    def: svgCursor(cyberPointerSvg()),
    pointer: svgCursor(cyberPointerSvg()),
    text: "text",
    trail: true,
  },
  skeuo: {
    def: svgCursor(softPointerSvg()),
    pointer: svgCursor(softPointerSvg()),
    text: "text",
    trail: false,
  },
  fantasy: {
    def: svgCursor(starArrowSvg("#6ed6cc", "#d4b06a")),
    pointer: svgCursor(starArrowSvg("#6ed6cc", "#d4b06a")),
    text: "text",
    trail: true,
  },
};

function particles(n: number, cls: string): string {
  return Array.from({ length: n }, () => `<i class="${cls}"></i>`).join("");
}

const FX_MARKUP = `
  <svg class="theme-fx-trail" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
    <g class="trail-segments trail-segments--glow"></g>
    <g class="trail-segments trail-segments--core"></g>
  </svg>
  <div class="theme-fx-spot"></div>
  <div class="theme-fx-ring"></div>
  <div class="theme-fx-ripples"></div>
  <div class="theme-fx-noise"></div>
  <div class="theme-fx-wash"></div>
  <div class="theme-fx-veins"></div>
  <div class="theme-fx-grid"></div>
  <div class="theme-fx-scan"></div>
  <div class="theme-fx-edge"><b></b><b></b><b></b><b></b></div>
  <div class="theme-fx-orbs"><span></span><span></span><span></span><span></span><span></span></div>
  <div class="theme-fx-beams"><b></b><b></b><b></b></div>
  <div class="theme-fx-aurora"><span></span><span></span><span></span><span></span></div>
  <div class="theme-fx-petals">${particles(14, "petal")}</div>
  <div class="theme-fx-inkdrops">${particles(10, "drop")}</div>
  <div class="theme-fx-embers">${particles(16, "ember")}</div>
  <div class="theme-fx-sparks">${particles(28, "spark")}</div>
  <div class="theme-fx-flies">${particles(10, "fly")}</div>
  <div class="theme-fx-fibers">${particles(8, "fiber")}</div>
  <div class="theme-fx-stars"></div>
  <div class="theme-fx-glitch"><b></b><b></b><b></b></div>
  <div class="theme-fx-corners">
    <i class="c-tl"></i><i class="c-tr"></i><i class="c-bl"></i><i class="c-br"></i>
  </div>
  <div class="theme-fx-vignette"></div>
`.trim();

let pointerBound = false;
let clickBound = false;
let rafId = 0;
let activeStyle: ThemeStyleId = "qingzhi";
let trailEnabled = false;
let reducedMotion = false;
let hasPointer = false;
let trailSeeded = false;
let mx = 0;
let my = 0;
let trailPts = Array.from({ length: TRAIL_LEN }, () => ({ x: 0, y: 0 }));

function syncTrailPts() {
  if (trailPts.length === TRAIL_LEN) return;
  const next = Array.from({ length: TRAIL_LEN }, (_, i) =>
    trailPts[i] ?? { x: mx, y: my },
  );
  trailPts = next;
}

/** Collapse the ribbon onto the cursor so we never draw a streak from (0,0). */
function seedTrailAtPointer() {
  if (!hasPointer) return;
  trailPts = Array.from({ length: TRAIL_LEN }, () => ({ x: mx, y: my }));
  trailSeeded = true;
}

function applyCursors(styleId: ThemeStyleId) {
  const c = THEME_CURSORS[styleId];
  const html = document.documentElement;
  html.style.setProperty("--theme-cursor", c.def);
  html.style.setProperty("--theme-cursor-pointer", c.pointer);
  html.style.setProperty("--theme-cursor-text", c.text);
}

function onPointerMove(e: PointerEvent) {
  mx = e.clientX;
  my = e.clientY;
  if (!hasPointer) {
    hasPointer = true;
    seedTrailAtPointer();
  } else if (trailEnabled && !trailSeeded) {
    seedTrailAtPointer();
  }
  const root = document.getElementById(FX_ID);
  if (!root || activeStyle === "qingzhi") return;
  root.style.setProperty("--fx-x", `${mx}px`);
  root.style.setProperty("--fx-y", `${my}px`);
}

function spawnRipple(x: number, y: number) {
  if (activeStyle === "qingzhi" || reducedMotion) return;
  const root = document.getElementById(FX_ID);
  const host = root?.querySelector(".theme-fx-ripples");
  if (!host) return;
  // Three staggered rings → soft water-wave click feel.
  for (let i = 0; i < 3; i++) {
    const el = document.createElement("i");
    el.className = `ripple ripple--${i + 1}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    host.appendChild(el);
    window.setTimeout(() => el.remove(), 980);
  }
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  spawnRipple(e.clientX, e.clientY);
}

function ensureTrailSegments(group: SVGGElement, count: number) {
  while (group.children.length < count) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    group.appendChild(path);
  }
  while (group.children.length > count) {
    group.lastElementChild?.remove();
  }
}

function tickTrail() {
  rafId = 0;
  if (!trailEnabled || reducedMotion || activeStyle === "qingzhi") return;
  const root = document.getElementById(FX_ID);
  const glowG = root?.querySelector<SVGGElement>(".trail-segments--glow");
  const coreG = root?.querySelector<SVGGElement>(".trail-segments--core");
  if (!glowG || !coreG) return;

  // Wait for a real pointer sample before drawing — avoids load streak from corner.
  if (!hasPointer || !trailSeeded) {
    rafId = requestAnimationFrame(tickTrail);
    return;
  }

  syncTrailPts();

  let px = mx;
  let py = my;
  for (let i = 0; i < trailPts.length; i++) {
    const p = trailPts[i]!;
    // Mid length: not too long, not too stubby.
    const ease = Math.max(0.28, 0.58 - i * 0.022);
    p.x += (px - p.x) * ease;
    p.y += (py - p.y) * ease;
    px = p.x;
    py = p.y;
  }

  const segCount = TRAIL_LEN - 1;
  ensureTrailSegments(glowG, segCount);
  ensureTrailSegments(coreG, segCount);

  for (let i = 0; i < segCount; i++) {
    const a = trailPts[i]!;
    const b = trailPts[i + 1]!;
    // i=0 near cursor (head), larger i = tail → fade out / blur more
    const t = i / Math.max(1, segCount - 1);
    const headness = 1 - t;
    const fade = headness * headness; // quadratic fade toward tail
    const d = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;

    const glow = glowG.children[i] as SVGPathElement;
    const core = coreG.children[i] as SVGPathElement;
    glow.setAttribute("d", d);
    core.setAttribute("d", d);
    glow.style.strokeOpacity = String(0.15 + fade * 0.5);
    glow.style.strokeWidth = String(3 + fade * 5 + t * 4); // tail softens wider
    glow.style.filter = `blur(${(1.2 + t * 4).toFixed(2)}px)`;
    core.style.strokeOpacity = String(fade * 0.95);
    core.style.strokeWidth = String(0.6 + fade * 1.8);
  }
  rafId = requestAnimationFrame(tickTrail);
}

function isPlainStyle(styleId: ThemeStyleId): boolean {
  return styleId === "qingzhi" || styleId === "custom";
}

function startTrailLoop() {
  if (rafId || reducedMotion || !trailEnabled || isPlainStyle(activeStyle)) return;
  syncTrailPts();
  // Re-seed whenever the loop (re)starts so theme switches don't streak.
  if (hasPointer) seedTrailAtPointer();
  else trailSeeded = false;
  rafId = requestAnimationFrame(tickTrail);
}

function stopTrailLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  trailSeeded = false;
  const root = document.getElementById(FX_ID);
  root
    ?.querySelectorAll<SVGGElement>(".trail-segments")
    .forEach((g) => {
      g.replaceChildren();
    });
}

/** Ensure ambient FX + cursors match the active style. Qingzhi: cursors only, no FX. */
export function applyThemeFx(styleId: ThemeStyleId) {
  if (typeof document === "undefined") return;

  reducedMotion = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  activeStyle = styleId;
  const cfg = THEME_CURSORS[styleId];
  trailEnabled = cfg.trail && !reducedMotion && !isPlainStyle(styleId);

  let root = document.getElementById(FX_ID);
  if (!root) {
    root = document.createElement("div");
    root.id = FX_ID;
    root.setAttribute("aria-hidden", "true");
    document.body.appendChild(root);
  }
  if (root.dataset.fxVer !== "7") {
    root.innerHTML = FX_MARKUP;
    root.dataset.fxVer = "7";
  }

  const plain = isPlainStyle(styleId);
  root.className = [
    "theme-fx",
    `theme-fx--${styleId}`,
    plain ? "is-plain" : "",
    reducedMotion ? "is-reduced" : "",
    trailEnabled ? "has-trail" : "",
  ]
    .filter(Boolean)
    .join(" ");
  root.dataset.style = styleId;
  root.hidden = plain;

  applyCursors(styleId);

  if (!pointerBound) {
    pointerBound = true;
    window.addEventListener("pointermove", onPointerMove, { passive: true });
  }
  if (!clickBound) {
    clickBound = true;
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
  }

  if (trailEnabled) startTrailLoop();
  else stopTrailLoop();
}
