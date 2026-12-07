# Regenerates build/icon.png, build/tray.png and build/trayTemplate*.png (run: python3 build/make-icon.py). Needs Pillow.
# A lagoon at night: a reef ring of turquoise light (the atoll) circling the island itself, expanded: a black
# capsule with an iridescent rim holding a timer ring on the left and a music equaliser on the right.
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import math, os
HERE = os.path.dirname(os.path.abspath(__file__))
S = 4; N = 1024 * S

def P(v): return int(round(v * N / 1024))

def squircle(size, inset, n=4.4):
    m = Image.new('L', (size, size), 0); r = (size - 2 * inset) / 2; c = size / 2; pts = []
    for i in range(720):
        t = i / 720 * 2 * math.pi; x = math.cos(t); y = math.sin(t)
        pts.append((c + r * math.copysign(abs(x) ** (2 / n), x), c + r * math.copysign(abs(y) ** (2 / n), y)))
    ImageDraw.Draw(m).polygon(pts, fill=255); return m

def lin(size, c0, c1, angle=0):
    g = Image.linear_gradient('L').rotate(angle, expand=False).resize(size)
    return Image.merge('RGB', [g.point(lambda v, a=a, b=b: int(a + (b - a) * v / 255)) for a, b in zip(c0, c1)]).convert('RGBA')

STOPS = [(0.00, (94, 240, 208)), (0.30, (79, 163, 255)), (0.58, (165, 139, 255)), (0.82, (255, 143, 179)), (1.00, (255, 186, 120))]
def iri(t):
    t = max(0.0, min(1.0, t))
    for (a, ca), (b, cb) in zip(STOPS, STOPS[1:]):
        if t <= b:
            k = (t - a) / (b - a)
            return tuple(int(ca[i] + (cb[i] - ca[i]) * k) for i in range(3))
    return STOPS[-1][1]
def iri_layer():
    w = 512; strip = Image.new('RGB', (w, 1))
    for x in range(w): strip.putpixel((x, 0), iri(x / (w - 1)))
    return strip.resize((N, N)).convert('RGBA')
def paint(col, m, a=255):
    lay = col.copy() if isinstance(col, Image.Image) else Image.new('RGBA', (N, N), col + (255,))
    lay.putalpha(m.point(lambda v: v * a // 255)); return lay

mask = squircle(N, int(N * 0.085))
# wallpaper: deep lagoon at night
bg = lin((N, N), (12, 40, 64), (4, 10, 22), 0)
# the atoll: a ring of turquoise light on the water, lower half
reef = Image.new('L', (N, N), 0); dr = ImageDraw.Draw(reef)
dr.ellipse((P(92), P(236), P(932), P(796)), outline=255, width=P(26))
water = Image.new('L', (N, N), 0); ImageDraw.Draw(water).ellipse((P(130), P(276), P(894), P(756)), fill=255)
bg = Image.alpha_composite(bg, paint((40, 200, 190), water.filter(ImageFilter.GaussianBlur(P(70))), 60))
bg = Image.alpha_composite(bg, paint((70, 230, 205), reef.filter(ImageFilter.GaussianBlur(P(28))), 120))
bg = Image.alpha_composite(bg, paint((150, 255, 230), reef.filter(ImageFilter.GaussianBlur(P(5))), 95))

# the island: an expanded capsule hanging from the top edge
cx0, cy0, cx1, cy1 = 180, 404, 844, 620
R = 108
cap = Image.new('L', (N, N), 0); ImageDraw.Draw(cap).rounded_rectangle((P(cx0), P(cy0), P(cx1), P(cy1)), radius=P(R), fill=255)
col = iri_layer()
# light spilling from the capsule onto the screen below
spill = Image.new('L', (N, N), 0); ImageDraw.Draw(spill).ellipse((P(200), P(470), P(824), P(760)), fill=255)
bg = Image.alpha_composite(bg, paint(col, spill.filter(ImageFilter.GaussianBlur(P(80))), 90))
for blur, alpha, grow in [(60, 130, 34), (20, 170, 12)]:
    g = Image.new('L', (N, N), 0); ImageDraw.Draw(g).rounded_rectangle((P(cx0 - grow), P(cy0 - grow), P(cx1 + grow), P(cy1 + grow)), radius=P(R + grow), fill=255)
    bg = Image.alpha_composite(bg, paint(col, ImageChops.subtract(g, cap).filter(ImageFilter.GaussianBlur(P(blur))), alpha))
ring = Image.new('L', (N, N), 0); ImageDraw.Draw(ring).rounded_rectangle((P(cx0 - 8), P(cy0 - 8), P(cx1 + 8), P(cy1 + 8)), radius=P(R + 8), fill=255)
bg = Image.alpha_composite(bg, paint(col, ImageChops.subtract(ring, cap)))
bg = Image.alpha_composite(bg, paint((4, 5, 8), cap))
sh = Image.new('L', (N, N), 0); ImageDraw.Draw(sh).rounded_rectangle((P(cx0 + 40), P(cy0 + 10), P(cx1 - 40), P(cy0 + 70)), radius=P(30), fill=255)
bg = Image.alpha_composite(bg, paint((255, 255, 255), ImageChops.multiply(sh.filter(ImageFilter.GaussianBlur(P(14))), cap), 22))

# left: a timer ring, three-quarters done, with a bright head
mx, my, mr, mw = 290, 512, 66, 26
track = Image.new('L', (N, N), 0); ImageDraw.Draw(track).ellipse((P(mx - mr), P(my - mr), P(mx + mr), P(my + mr)), outline=255, width=P(mw))
bg = Image.alpha_composite(bg, paint((255, 255, 255), track, 30))
arc = Image.new('L', (N, N), 0); da = ImageDraw.Draw(arc)
da.arc((P(mx - mr), P(my - mr), P(mx + mr), P(my + mr)), -90, 180, fill=255, width=P(mw))
for ang in (-90, 180):
    a = math.radians(ang); x = mx + (mr - mw / 2) * math.cos(a); y = my + (mr - mw / 2) * math.sin(a)
    da.ellipse((P(x - mw / 2), P(y - mw / 2), P(x + mw / 2), P(y + mw / 2)), fill=255)
tcol = lin((N, N), (94, 240, 208), (79, 163, 255), 90)
bg = Image.alpha_composite(bg, paint(tcol, arc.filter(ImageFilter.GaussianBlur(P(16))), 150))
bg = Image.alpha_composite(bg, paint(tcol, arc))

# right: an equaliser, five bars
bars = Image.new('L', (N, N), 0); db = ImageDraw.Draw(bars)
bw, gap, base = 30, 20, 512
for k, hgt in enumerate([56, 120, 86, 136, 72]):
    x = 584 + k * (bw + gap)
    db.rounded_rectangle((P(x), P(base - hgt / 2), P(x + bw), P(base + hgt / 2)), radius=P(bw / 2), fill=255)
bcol = lin((N, N), (255, 143, 179), (165, 139, 255), 90)
bg = Image.alpha_composite(bg, paint(bcol, bars.filter(ImageFilter.GaussianBlur(P(16))), 140))
bg = Image.alpha_composite(bg, paint(bcol, bars))

out = Image.new('RGBA', (N, N), (0, 0, 0, 0)); out.paste(bg, mask=mask)
sheen = Image.new('L', (N, N), 0); ImageDraw.Draw(sheen).ellipse((P(-200), P(-640), P(1224), P(300)), fill=255)
out = Image.alpha_composite(out, paint((255, 255, 255), ImageChops.multiply(sheen.filter(ImageFilter.GaussianBlur(P(30))), mask), 10))
rim = ImageChops.subtract(mask, mask.filter(ImageFilter.MinFilter(int(N * .004) * 2 + 1)))
out = Image.alpha_composite(out, paint((190, 240, 255), rim, 46))
out.resize((1024, 1024), Image.LANCZOS).save(os.path.join(HERE, 'icon.png'))

# menu bar (template) and tray icons: a capsule with a dot and two bars
def glyph(px, color):
    T = px * 8; im = Image.new('L', (T, T), 0); d = ImageDraw.Draw(im)
    d.rounded_rectangle((T * .04, T * .28, T * .96, T * .72), radius=T * .22, fill=255)
    d.rounded_rectangle((T * .16, T * .39, T * .38, T * .61), radius=T * .06, fill=0)
    for i, h in enumerate([.12, .2, .14]):
        x = T * (.58 + i * .1); d.rounded_rectangle((x, T * (.5 - h / 2), x + T * .055, T * (.5 + h / 2)), radius=T * .03, fill=0)
    a = im.resize((px, px), Image.LANCZOS)
    o = Image.new('RGBA', (px, px), color + (0,)); o.putalpha(a); return o
glyph(16, (0, 0, 0)).save(os.path.join(HERE, 'trayTemplate.png'))
glyph(32, (0, 0, 0)).save(os.path.join(HERE, 'trayTemplate@2x.png'))
# Windows tray: the app icon, small
Image.open(os.path.join(HERE, 'icon.png')).resize((32, 32), Image.LANCZOS).save(os.path.join(HERE, 'tray.png'))
print('icon written')
