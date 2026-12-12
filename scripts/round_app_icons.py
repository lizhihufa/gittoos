"""Apply rounded corners to the 青枝 brand mark and rebuild Tauri/desktop icons."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw


def round_corners(im: Image.Image, radius_ratio: float = 0.22) -> Image.Image:
    w, h = im.size
    r = max(1, int(min(w, h) * radius_ratio))
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, w - 1, h - 1), radius=r, fill=255)
    src_a = im.split()[-1]
    rounded_a = Image.composite(src_a, Image.new("L", (w, h), 0), mask)
    out = im.copy()
    out.putalpha(rounded_a)
    return out


def resize(im: Image.Image, size: int) -> Image.Image:
    return im.resize((size, size), Image.Resampling.LANCZOS)


def save_ico(path: Path, base: Image.Image, sizes: list[int]) -> None:
    """Build a multi-size ICO with alpha (Pillow embeds each listed size)."""
    # Pass a large source; Pillow generates each directory entry by downscale.
    source = resize(base, max(sizes))
    source.save(path, format="ICO", sizes=[(s, s) for s in sizes])


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    brand_path = root / "public" / "brand" / "qingzhi-icon.png"
    src = Image.open(brand_path).convert("RGBA")
    rounded = round_corners(src, 0.22)
    rounded.save(brand_path, optimize=True)

    icons = root / "src-tauri" / "icons"
    icons.mkdir(parents=True, exist_ok=True)

    for name, size in {
        "32x32.png": 32,
        "128x128.png": 128,
        "128x128@2x.png": 256,
        "icon.png": 512,
    }.items():
        resize(rounded, size).save(icons / name, optimize=True)

    ico_sizes = [16, 24, 32, 48, 64, 128, 256]
    save_ico(icons / "icon.ico", rounded, ico_sizes)

    # Browser favicon only (desktop icons live under src-tauri/icons)
    resize(rounded, 32).save(root / "public" / "favicon.png", optimize=True)

    ico = icons / "icon.ico"
    print("ok", ico.name, ico.stat().st_size, "bytes")
    print("files", sorted(p.name for p in icons.iterdir()))


if __name__ == "__main__":
    main()
