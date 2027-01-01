# Draws the tray / app icons (a ginger cat head in the app's own colours) into assets/.
# Run: python tools/make-icons.py   (needs Pillow)
# Each size is drawn big and scaled down on its own, so small sizes keep a bold outline.
import os
from PIL import Image, ImageDraw

FUR = (240, 160, 80)
FUR_DARK = (200, 112, 40)
OUTLINE = (58, 36, 24)
EAR = (244, 154, 178)
EYE = (40, 26, 18)
NOSE = (230, 110, 120)
BIG = 512
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')


def head(size):
    """Cat head on a transparent square; `size` = final px (detail drops for small ones)."""
    small = size <= 24
    s = BIG
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ol = 44 if small else 26                        # outline, thicker when tiny
    # Fill the square: tray icons sit next to others that use their whole 16 px.
    cx, cy, rx, ry = s / 2, s * 0.6, s * 0.455, s * 0.355
    tip = 1.5 if small else 1.4              # ear tip height (bigger ears when tiny)
    ears = [
        [(cx - rx * 0.97, cy - ry * 0.3), (cx - rx * 0.8, cy - ry * tip), (cx - rx * 0.12, cy - ry * 0.86)],
        [(cx + rx * 0.97, cy - ry * 0.3), (cx + rx * 0.8, cy - ry * tip), (cx + rx * 0.12, cy - ry * 0.86)],
    ]
    for e in ears:
        d.polygon(e, fill=FUR, outline=OUTLINE)
        d.line(e + [e[0]], fill=OUTLINE, width=ol, joint='curve')
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=FUR, outline=OUTLINE, width=ol)
    if not small:
        for e in ears:   # pink inner ears
            ix = sum(p[0] for p in e) / 3; iy = sum(p[1] for p in e) / 3
            inner = [(ix + (p[0] - ix) * 0.5, iy + (p[1] - iy) * 0.5 + 10) for p in e]
            d.polygon(inner, fill=EAR)
        for k in (-1, 0, 1):   # forehead stripes
            x = cx + k * rx * 0.28
            d.line([(x, cy - ry * 0.92), (x, cy - ry * 0.55)], fill=FUR_DARK, width=22)
    er = rx * (0.17 if small else 0.13)
    for k in (-1, 1):
        ex, ey = cx + k * rx * 0.42, cy + ry * 0.02
        d.ellipse([ex - er, ey - er * 1.2, ex + er, ey + er * 1.2], fill=EYE)
        if size >= 48:   # a highlight only where it has room to read as one
            d.ellipse([ex - er * 0.05, ey - er * 0.8, ex + er * 0.5, ey - er * 0.25], fill=(255, 255, 255))
    if not small:
        nx, ny = cx, cy + ry * 0.32
        d.polygon([(nx - 22, ny - 12), (nx + 22, ny - 12), (nx, ny + 14)], fill=NOSE)
    return im.resize((size, size), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
# Electron picks tray.png / tray@1.25x.png / ... by the display's scale factor.
for name, px in [('tray.png', 16), ('tray@1.25x.png', 20), ('tray@1.5x.png', 24), ('tray@2x.png', 32), ('tray@3x.png', 48)]:
    head(px).save(os.path.join(OUT, name))
head(256).save(os.path.join(OUT, 'icon.png'))
head(256).save(os.path.join(OUT, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('icons written to', os.path.abspath(OUT))
