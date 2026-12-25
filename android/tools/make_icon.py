#!/usr/bin/env python3
"""Draw the launcher icon: one 192 px rounded square with the version strip.

The family's rules, from patuh/conventions.json (icon_family): rounded square,
corner radius 0.2 of the side, a full-width numbers-only version strip starting
at 0.76 of the height, text at 0.115 of the side, DejaVu Sans Bold, and exactly
one variant at res/drawable/ic_launcher.png.

    python3 tools/make_icon.py 0.1.0

Pillow 12.3.0 is the pinned version in the family; the font is patuh's own copy
of DejaVuSans-Bold.ttf.
"""

import sys
import os
from PIL import Image, ImageDraw, ImageFont

SIZE = 192
CORNER = 0.2
STRIP_TOP = 0.76
TEXT_SIZE = 0.115
FONT_CANDIDATES = [
    os.environ.get("PATUH_FONT", ""),
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "DejaVuSans-Bold.ttf"),
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]


def font(size):
    for path in FONT_CANDIDATES:
        if path and os.path.isfile(path):
            return ImageFont.truetype(path, size)
    raise SystemExit("DejaVuSans-Bold.ttf not found; set PATUH_FONT to its path")


def gradient():
    """Indigo to violet, top left to bottom right."""
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    a = (79, 70, 229)     # #4f46e5, the pages' accent
    b = (124, 58, 237)    # #7c3aed
    for y in range(SIZE):
        for x in range(SIZE):
            t = (x + y) / (2.0 * (SIZE - 1))
            px[x, y] = (
                int(a[0] + (b[0] - a[0]) * t),
                int(a[1] + (b[1] - a[1]) * t),
                int(a[2] + (b[2] - a[2]) * t),
            )
    return img


def bolt(draw, cx, top, height, colour):
    """A lightning bolt: the mark for daya, power, without any lettering.

    Points are given in units of the bolt's own height so the shape stays the
    same at any size.
    """
    def pt(x, y):
        return (cx + x * height, top + y * height)

    draw.polygon([
        pt(0.16, 0.00),
        pt(0.46, 0.00),
        pt(0.28, 0.40),
        pt(0.44, 0.40),
        pt(0.04, 1.00),
        pt(0.18, 0.52),
        pt(0.02, 0.52),
    ], fill=colour)


def main():
    version = sys.argv[1] if len(sys.argv) > 1 else "0.1.0"

    base = gradient()
    draw = ImageDraw.Draw(base, "RGBA")

    # The version strip, drawn before the mask so it sits inside the square.
    strip_y = int(round(SIZE * STRIP_TOP))
    draw.rectangle([0, strip_y, SIZE, SIZE], fill=(22, 24, 29, 255))
    f = font(int(round(SIZE * TEXT_SIZE)))
    text = version
    box = draw.textbbox((0, 0), text, font=f)
    tw = box[2] - box[0]
    th = box[3] - box[1]
    draw.text(((SIZE - tw) / 2 - box[0], strip_y + (SIZE - strip_y - th) / 2 - box[1]),
              text, font=f, fill=(255, 255, 255, 255))

    # The mark, well clear of the strip.
    bolt(draw, SIZE * 0.5, SIZE * 0.16, SIZE * 0.46, (255, 255, 255, 255))

    # Rounded square.
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, SIZE - 1, SIZE - 1], radius=int(round(SIZE * CORNER)), fill=255)
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)

    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "res", "drawable", "ic_launcher.png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    out.save(path)
    print("wrote", path, out.size, "version", version)


if __name__ == "__main__":
    main()
