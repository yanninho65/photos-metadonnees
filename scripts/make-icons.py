"""Draws the app icons in web/ (run once after changing the design: python3 scripts/make-icons.py).
Requires cairocffi. A photo frame with a mountain and a sun, plus a tag, on the app's blue."""
from pathlib import Path
import math
import cairocffi as cairo

OUT = Path(__file__).resolve().parent.parent / 'web'
BLUE = (0x1d / 255, 0x4e / 255, 0xd8 / 255)


def rounded(ctx, x, y, w, h, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    ctx.close_path()


def draw(size, maskable):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    c = cairo.Context(s)
    c.scale(size / 512, size / 512)
    # Background: full bleed for maskable icons, rounded square otherwise
    c.set_source_rgb(*BLUE)
    if maskable:
        c.paint()
    else:
        rounded(c, 16, 16, 480, 480, 96)
        c.fill()
    # Content kept inside the maskable safe zone (central 80 %)
    k = 0.78 if maskable else 1.0
    c.translate(256 * (1 - k), 256 * (1 - k))
    c.scale(k, k)
    # Photo frame
    c.set_source_rgb(1, 1, 1)
    rounded(c, 96, 128, 320, 240, 28)
    c.fill()
    c.set_source_rgb(*BLUE)
    rounded(c, 120, 152, 272, 192, 14)
    c.fill()
    # Mountains and sun
    c.set_source_rgb(1, 1, 1)
    c.move_to(136, 328); c.line_to(214, 226); c.line_to(262, 284); c.line_to(300, 244); c.line_to(376, 328)
    c.close_path(); c.fill()
    c.arc(326, 198, 22, 0, 2 * math.pi); c.fill()
    # Tag (keyword) at the bottom right, with a blue outline so it stands out from the frame
    c.save()
    c.translate(372, 372); c.rotate(-math.pi / 4)
    c.move_to(-34, -46); c.line_to(34, -46); c.line_to(34, 30); c.line_to(0, 62); c.line_to(-34, 30); c.close_path()
    c.set_source_rgb(1, 1, 1); c.fill_preserve()
    c.set_line_width(12); c.set_source_rgb(*BLUE); c.stroke()
    c.arc(0, -18, 10, 0, 2 * math.pi); c.fill()
    c.restore()
    return s


OUT.mkdir(exist_ok=True)
for name, size, maskable in [('icon-192.png', 192, False), ('icon-512.png', 512, False),
                             ('icon-maskable-512.png', 512, True)]:
    draw(size, maskable).write_to_png(str(OUT / name))
    print('wrote', OUT / name)
