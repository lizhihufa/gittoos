import type { ThemeStyleId } from "./themeCatalog";

const FX_ID = "theme-fx";
const TRAIL_LEN = 14;

function svgCursor(svg: string, x = 5, y = 2): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, auto`;
}

function svgPointer(svg: string, x = 5, y = 2): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, pointer`;
}

/** Classic arrow: white fill + themed stroke + soft shadow. */
function arrowSvg(stroke: string, tip = stroke): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.2" stdDeviation="1" flood-color="#000" flood-opacity=".28"/></filter></defs><path filter="url(#s)" fill="#fff" stroke="${stroke}" stroke-width="1.55" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><path fill="${tip}" d="M5.5 2.5l8.2 8.2-2.4 2.3z" opacity=".22"/></svg>`;
}

function handSvg(stroke: string, accent: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="0.9" flood-color="#000" flood-opacity=".26"/></filter></defs><path filter="url(#s)" fill="#fff" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round" d="M11 14V8.2a1.7 1.7 0 0 1 3.4 0V14m0 0V6.8a1.7 1.7 0 0 1 3.4 0V14m0 0V7.6a1.7 1.7 0 0 1 3.4 0V15.2c0 4.4-2.4 7.8-6.5 7.8S8.2 19.6 8.2 15.5V12a1.7 1.7 0 0 1 2.8-1.3"/><circle cx="22.5" cy="11" r="2.1" fill="${accent}" opacity=".85"/></svg>`;
}

function brushSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="0.8" flood-color="#000" flood-opacity=".3"/></filter></defs><path filter="url(#s)" d="M8 26c6.5-7.5 11-14.5 15.5-20.5-.2 4.5-2.2 10.8-7.8 17.2z" fill="#2a2a28" stroke="#111" stroke-width="1.1"/><path d="M22.8 5.2c1.2-.2 2.4.6 2.2 1.8-.8 1.6-2.2 2.2-3.4 1.6" fill="#444"/><path d="M9.2 24.5c1.6.4 3.2.9 4.2 1.6" fill="none" stroke="#666" stroke-width="1" stroke-linecap="round" opacity=".7"/></svg>`;
}

function crossSvg(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="g"><feGaussianBlur stdDeviation="1.1" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><g filter="url(#g)" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round"><path d="M16 5v5M16 22v5M5 16h5M22 16h5"/><circle cx="16" cy="16" r="4.2"/><circle cx="16" cy="16" r="1.4" fill="${color}" stroke="none"/></g></svg>`;
}

function starArrowSvg(a: string, b: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="${a}" flood-opacity=".45"/></filter></defs><path filter="url(#s)" fill="#fff" stroke="url(#g)" stroke-width="1.6" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><path fill="url(#g)" d="M22 6l.7 2.2L25 9l-2.3.7L22 12l-.7-2.3L19 9l2.3-.8z" opacity=".95"/></svg>`;
}

function flameArrowSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#f0c08a"/><stop offset="1" stop-color="#e07a5f"/></linearGradient><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#e07a5f" flood-opacity=".4"/></filter></defs><path filter="url(#s)" fill="#fff" stroke="#e07a5f" stroke-width="1.55" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><path fill="url(#f)" d="M21.5 7.2c1.6 2.1 2.8 3.5 2.8 5.4a2.8 2.8 0 1 1-5.6 0c0-1.9 1.2-3.3 2.8-5.4z"/></svg>`;
}

const THEME_CURSORS: Record<
  ThemeStyleId,
  { def: string; pointer: string; text: string; trail: boolean }
> = {
  qingzhi: {
    def: svgCursor(arrowSvg("#1a7a62", "#3d8b5a")),
    pointer: svgPointer(handSvg("#1a7a62", "#5ec4a0")),
    text: "text",
    trail: false,
  },
  inkwash: {
    def: svgCursor(brushSvg(), 8, 24),
    pointer: svgPointer(
      `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="0.8" flood-opacity=".28"/></filter></defs><path filter="url(#s)" fill="#f7f6f2" stroke="#2a2a28" stroke-width="1.5" stroke-linejoin="round" d="M5.5 2.5v21.2l5.8-5.5 3.5 8.2 3.05-1.3-3.45-8.1H23.5z"/><ellipse cx="20" cy="22" rx="4.5" ry="2.6" fill="#2a2a28" opacity=".55"/></svg>`,
    ),
    text: "text",
    trail: true,
  },
  tech: {
    def: svgCursor(crossSvg("#5eb0ff"), 16, 16),
    pointer: svgPointer(arrowSvg("#5eb0ff", "#8ec5ff")),
    text: "crosshair",
    trail: true,
  },
  xuan: {
    def: svgCursor(arrowSvg("#8a6a3e", "#c49a2a")),
    pointer: svgPointer(handSvg("#8a6a3e", "#e8d5a8")),
    text: "text",
    trail: true,
  },
  aurora: {
    def: svgCursor(starArrowSvg("#4fd1c5", "#8e7dff")),
    pointer: svgPointer(handSvg("#8e7dff", "#4fd1c5")),
    text: "text",
    trail: true,
  },
  kiln: {
    def: svgCursor(flameArrowSvg()),
    pointer: svgPointer(handSvg("#e07a5f", "#f0c08a")),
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
  <div class="theme-fx-sparks">${particles(12, "spark")}</div>
  <div class="theme-fx-flies">${particles(10, "fly")}</div>
  <div class="theme-fx-fibers">${particles(8, "fiber")}</div>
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

function startTrailLoop() {
  if (rafId || reducedMotion || !trailEnabled || activeStyle === "qingzhi") return;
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
  trailEnabled = cfg.trail && !reducedMotion && styleId !== "qingzhi";

  let root = document.getElementById(FX_ID);
  if (!root) {
    root = document.createElement("div");
    root.id = FX_ID;
    root.setAttribute("aria-hidden", "true");
    document.body.appendChild(root);
  }
  if (root.dataset.fxVer !== "5") {
    root.innerHTML = FX_MARKUP;
    root.dataset.fxVer = "5";
  }

  const plain = styleId === "qingzhi";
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
