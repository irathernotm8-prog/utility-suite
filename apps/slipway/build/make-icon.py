# Regenerates build/icon.png (run: python3 build/make-icon.py). Needs Pillow.
# A deep graphite tile with a warm glow: one clean, glowing arrow in signal gold → amber lifting off a thin slanted
# rail (the slipway), the way an update leaves the Mac and goes out to every computer.
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import math, os
HERE = os.path.dirname(os.path.abspath(__file__))
S = 4; N = 1024 * S
def P(v): return v * N / 1024

def squircle(size, inset, n=4.4):
    m = Image.new('L', (size, size), 0); r = (size - 2 * inset) / 2; c = size / 2; pts = []
    for i in range(720):
        t = i / 720 * 2 * math.pi; x = math.cos(t); y = math.sin(t)
        pts.append((c + r * math.copysign(abs(x) ** (2 / n), x), c + r * math.copysign(abs(y) ** (2 / n), y)))
    ImageDraw.Draw(m).polygon(pts, fill=255); return m

def lin(size, c0, c1, angle=0):
    g = Image.linear_gradient('L').rotate(angle, expand=False).resize(size)
    return Image.merge('RGB', [g.point(lambda v, a=a, b=b: int(a + (b - a) * v / 255)) for a, b in zip(c0, c1)]).convert('RGBA')
def paint(col, m, a=255):
    lay = col.copy() if isinstance(col, Image.Image) else Image.new('RGBA', (N, N), col + (255,))
    lay.putalpha(m.point(lambda v: v * a // 255)); return lay
def capsule(d, a, b, w):
    d.line((P(a[0]), P(a[1]), P(b[0]), P(b[1])), fill=255, width=int(P(w)))
    for x, y in (a, b): d.ellipse((P(x - w / 2), P(y - w / 2), P(x + w / 2), P(y + w / 2)), fill=255)

mask = squircle(N, int(N * 0.085))
bg = lin((N, N), (34, 38, 46), (9, 10, 13), 0)
glow = Image.new('L', (N, N), 0); ImageDraw.Draw(glow).ellipse((P(260), P(200), P(860), P(760)), fill=255)
bg = Image.alpha_composite(bg, paint((242, 170, 48), glow.filter(ImageFilter.GaussianBlur(P(140))), 55))

GOLD = lin((N, N), (255, 222, 120), (242, 150, 40), 45)

# the rail: one thin slanted line, fading out to the left
rail = Image.new('L', (N, N), 0); capsule(ImageDraw.Draw(rail), (188, 806), (836, 556), 22)
fade = Image.linear_gradient('L').rotate(90).resize((N, N)).point(lambda v: int(70 + 185 * (v / 255)))
rail = ImageChops.multiply(rail, fade)

# the arrow: a shaft rising off the rail and a crisp open head
arrow = Image.new('L', (N, N), 0); da = ImageDraw.Draw(arrow)
tip = (764, 252); tail = (360, 656); w = 64
capsule(da, tail, (tip[0] - 30, tip[1] + 30), w)
capsule(da, tip, (tip[0] - 250, tip[1]), w)
capsule(da, tip, (tip[0], tip[1] + 250), w)

shadow = Image.new('RGBA', (N, N), (0, 0, 0, 0)); shadow.paste((0, 0, 0, 170), mask=arrow)
shadow = ImageChops.offset(shadow, 0, int(P(18))).filter(ImageFilter.GaussianBlur(P(24)))
out = bg
for layer in [paint(GOLD, rail.filter(ImageFilter.GaussianBlur(P(22))), 120), paint(GOLD, rail),
              shadow, paint(GOLD, arrow.filter(ImageFilter.GaussianBlur(P(40))), 150), paint(GOLD, arrow)]:
    out = Image.alpha_composite(out, layer)
# a glassy highlight along the top edge of the shaft
hl = Image.new('L', (N, N), 0); capsule(ImageDraw.Draw(hl), (tail[0] - 8, tail[1] - 14), (tip[0] - 46, tip[1] + 10), 12)
out = Image.alpha_composite(out, paint((255, 250, 225), ImageChops.multiply(hl.filter(ImageFilter.GaussianBlur(P(4))), arrow), 120))

sheen = Image.new('L', (N, N), 0); ImageDraw.Draw(sheen).ellipse((P(-200), P(-640), P(1224), P(300)), fill=255)
out = Image.alpha_composite(out, paint((255, 255, 255), sheen.filter(ImageFilter.GaussianBlur(P(30))), 12))
rim = ImageChops.subtract(mask, mask.filter(ImageFilter.MinFilter(int(N * .004) * 2 + 1)))
out.putalpha(mask)
out = Image.alpha_composite(out, paint((255, 220, 150), rim, 46))
out.resize((1024, 1024), Image.LANCZOS).save(os.path.join(HERE, 'icon.png'))
print('icon written')
