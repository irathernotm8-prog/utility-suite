# Regenerates build/icon.png (run: python3 build/make-icon.py). Needs Pillow.
# A deep graphite tile with a warm glow: a glowing ring in signal gold → amber with one clean arrow pointing up
# inside it, an update going out to every computer.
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
glow = Image.new('L', (N, N), 0); ImageDraw.Draw(glow).ellipse((P(212), P(212), P(812), P(812)), fill=255)
bg = Image.alpha_composite(bg, paint((242, 170, 48), glow.filter(ImageFilter.GaussianBlur(P(140))), 55))

GOLD = lin((N, N), (255, 222, 120), (242, 150, 40), 45)

# the ring: a thick circle in gold
cx, cy, r, rw = 512, 512, 300, 56
ring = Image.new('L', (N, N), 0); ImageDraw.Draw(ring).ellipse((P(cx - r), P(cy - r), P(cx + r), P(cy + r)), outline=255, width=int(P(rw)))

# the arrow: a straight shaft and an open chevron head, pointing up
arrow = Image.new('L', (N, N), 0); da = ImageDraw.Draw(arrow)
tip = (cx, cy - 150); w = 60
capsule(da, (cx, cy + 160), (cx, tip[1] + 24), w)
capsule(da, tip, (cx - 128, tip[1] + 128), w)
capsule(da, tip, (cx + 128, tip[1] + 128), w)

mark = ImageChops.lighter(ring, arrow)
shadow = Image.new('RGBA', (N, N), (0, 0, 0, 0)); shadow.paste((0, 0, 0, 170), mask=mark)
shadow = ImageChops.offset(shadow, 0, int(P(18))).filter(ImageFilter.GaussianBlur(P(24)))
out = bg
for layer in [shadow, paint(GOLD, mark.filter(ImageFilter.GaussianBlur(P(42))), 150), paint(GOLD, mark)]:
    out = Image.alpha_composite(out, layer)
# glassy highlights: the top-left of the ring and the left edge of the shaft
hl = Image.new('L', (N, N), 0); dh = ImageDraw.Draw(hl)
dh.arc((P(cx - r + 10), P(cy - r + 10), P(cx + r - 10), P(cy + r - 10)), 205, 300, fill=255, width=int(P(12)))
capsule(dh, (cx - 18, cy + 140), (cx - 18, tip[1] + 60), 10)
out = Image.alpha_composite(out, paint((255, 250, 225), ImageChops.multiply(hl.filter(ImageFilter.GaussianBlur(P(4))), mark), 120))

sheen = Image.new('L', (N, N), 0); ImageDraw.Draw(sheen).ellipse((P(-200), P(-640), P(1224), P(300)), fill=255)
out = Image.alpha_composite(out, paint((255, 255, 255), sheen.filter(ImageFilter.GaussianBlur(P(30))), 12))
rim = ImageChops.subtract(mask, mask.filter(ImageFilter.MinFilter(int(N * .004) * 2 + 1)))
out.putalpha(mask)
out = Image.alpha_composite(out, paint((255, 220, 150), rim, 46))
out.resize((1024, 1024), Image.LANCZOS).save(os.path.join(HERE, 'icon.png'))
print('icon written')
