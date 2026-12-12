"""Copy Desktop 主题资源 into public/theme/{id}/ and theme-icons.

New packs are cutouts that are already roughly trimmed but still carry a
small dark fringe / empty canvas margin. This script:
  1) crops to the alpha bbox (+tiny pad)
  2) clears residual dark fringe on the outer ring
  3) maps Chinese filenames → English pack names
  4) falls back parchment → card-lg when 羊皮纸 is absent
"""
from __future__ import annotations

import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(r"C:\Users\LEGION\Desktop\主题资源")

THEMES = {
    "tech": "科技感",
    "cyberpunk": "赛博朋克",
    "inkwash": "水墨画",
    "fantasy": "奇幻魔法",
}

# Chinese filename → English pack name
FILES = {
    "背景.png": "bg.png",
    "大卡片.png": "card-lg.png",
    "小卡片.png": "card-sm.png",
    "玻璃面板.png": "panel.png",
    "正常按钮.png": "btn.png",
    "宽按钮.png": "btn-wide.png",
}

CUTOUT_NAMES = {
    "大卡片.png",
    "小卡片.png",
    "玻璃面板.png",
    "正常按钮.png",
    "宽按钮.png",
}


def find_parchment(folder: Path) -> Path | None:
    for name in ("羊皮纸.png", "羊皮纸(1).png"):
        p = folder / name
        if p.is_file():
            return p
    matches = sorted(folder.glob("羊皮纸*.png"))
    return matches[0] if matches else None


def find_icon(folder: Path, cn_name: str) -> Path | None:
    p = folder / f"{cn_name}.png"
    return p if p.is_file() else None


def clean_dark_fringe(im: Image.Image, ring: int = 8, dark: int = 55) -> Image.Image:
    """Zero-out residual dark matte / leftover fringe on the outer ring."""
    rgba = im.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            if x >= ring and y >= ring and x < w - ring and y < h - ring:
                continue
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            lum = (r + g + b) / 3
            # Soft / dark matte fringe left by imperfect cutouts
            if lum <= dark and a <= 220:
                px[x, y] = (0, 0, 0, 0)
            elif lum <= dark + 25 and a <= 120:
                px[x, y] = (0, 0, 0, 0)
            elif a <= 28:
                # Nearly invisible leftover glow — drop to keep edge crisp
                px[x, y] = (0, 0, 0, 0)
    return rgba


def choke_alpha(im: Image.Image, amount: int = 1) -> Image.Image:
    """Slightly contract opaque silhouette to hide 1px black halos."""
    if amount <= 0:
        return im
    rgba = im.convert("RGBA")
    alpha = rgba.split()[-1]
    # Min-filter via erosion: each pixel becomes min of neighborhood
    eroded = alpha.copy()
    src = alpha.load()
    dst = eroded.load()
    w, h = alpha.size
    for y in range(h):
        for x in range(w):
            m = 255
            for dy in range(-amount, amount + 1):
                yy = y + dy
                if yy < 0 or yy >= h:
                    continue
                for dx in range(-amount, amount + 1):
                    xx = x + dx
                    if xx < 0 or xx >= w:
                        continue
                    v = src[xx, yy]
                    if v < m:
                        m = v
            dst[x, y] = m
    rgba.putalpha(eroded)
    return rgba


def process_cutout(src: Path) -> Image.Image:
    im = Image.open(src).convert("RGBA")
    alpha = im.split()[-1]
    bbox = alpha.getbbox()
    if not bbox:
        return im
    # Crop flush to content — no extra canvas margin
    cropped = im.crop(bbox)
    cleaned = clean_dark_fringe(cropped)
    # Re-crop after fringe wipe, then 1px choke for leftover black rim
    bbox2 = cleaned.split()[-1].getbbox()
    if bbox2:
        cleaned = cleaned.crop(bbox2)
    return choke_alpha(cleaned, amount=1)


def save_png(im: Image.Image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, format="PNG", optimize=True)


def main() -> None:
    icons_dir = ROOT / "public" / "theme-icons"
    icons_dir.mkdir(parents=True, exist_ok=True)

    for style_id, cn in THEMES.items():
        folder = SRC / cn
        if not folder.is_dir():
            raise SystemExit(f"missing folder: {folder}")

        out = ROOT / "public" / "theme" / style_id
        if out.exists():
            shutil.rmtree(out)
        out.mkdir(parents=True, exist_ok=True)

        for src_name, dest_name in FILES.items():
            src = folder / src_name
            if not src.is_file():
                raise SystemExit(f"missing {src}")
            if src_name in CUTOUT_NAMES:
                processed = process_cutout(src)
                save_png(processed, out / dest_name)
                print(
                    "cutout",
                    style_id,
                    dest_name,
                    f"{processed.size[0]}x{processed.size[1]}",
                )
            else:
                shutil.copy2(src, out / dest_name)
                print("asset", style_id, dest_name, src.stat().st_size)

        parch = find_parchment(folder)
        parchment_dest = out / "parchment.png"
        if parch:
            save_png(process_cutout(parch), parchment_dest)
            print("cutout", style_id, "parchment.png", "from 羊皮纸")
        else:
            # New packs omit parchment — reuse large card frame
            shutil.copy2(out / "card-lg.png", parchment_dest)
            print("fallback", style_id, "parchment.png <- card-lg.png")

        icon = find_icon(folder, cn)
        if not icon:
            raise SystemExit(f"missing icon {cn}.png")
        shutil.copy2(icon, icons_dir / f"{style_id}.png")
        print("icon", style_id, icon.stat().st_size)

    legacy = [
        ROOT / "public" / "theme" / "fantasy-bg.png",
        ROOT / "public" / "theme" / "fantasy-frame-glass.png",
        ROOT / "public" / "theme" / "fantasy-frame-parchment.png",
        ROOT / "public" / "theme" / "fantasy-btn.png",
        ROOT / "public" / "theme" / "tech-btn.png",
    ]
    for p in legacy:
        if p.is_file():
            p.unlink()
            print("removed legacy", p.name)

    print("done")


if __name__ == "__main__":
    main()
