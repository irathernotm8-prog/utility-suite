# Regenerates build/icon.png (run: python3 build/make-icon.py). Needs Pillow.
# A graphite squircle with a signal-yellow slipway ramp and an arrow launching up and off it.
from PIL import Image, ImageDraw, ImageFilter
import math, os
S=4; N=1024*S
def squircle(size, inset, n=4.4):
    m=Image.new('L',(size,size),0); r=(size-2*inset)/2; c=size/2; pts=[]
    for i in range(720):
        t=i/720*2*math.pi; x=math.cos(t); y=math.sin(t)
        pts.append((c+r*math.copysign(abs(x)**(2/n),x), c+r*math.copysign(abs(y)**(2/n),y)))
    ImageDraw.Draw(m).polygon(pts,fill=255); return m
mask=squircle(N,int(N*0.085))
g=Image.linear_gradient('L').resize((N,N))
top=(64,73,82); bot=(26,30,35)
bg=Image.merge('RGBA',[g.point(lambda v,a=a,b=b:int(a+(b-a)*v/255)) for a,b in zip(top+(255,),bot+(255,))])
hl=Image.new('RGBA',(N,N),(0,0,0,0)); ImageDraw.Draw(hl).ellipse((-N*.1,-N*.6,N*1.1,N*.38),fill=(255,255,255,26))
bg=Image.alpha_composite(bg,hl.filter(ImageFilter.GaussianBlur(N*.05)))
P=lambda x,y:(x*N/1024,y*N/1024)
d=ImageDraw.Draw(bg)
# water lines
for i,y in enumerate((800,860)):
    d.rounded_rectangle((*P(150+i*60,y),*P(874-i*60,y+22)),radius=11*S,fill=(255,255,255,40-i*14))
# the ramp: a thick yellow slab rising to the right
ramp=[P(170,760),P(840,500),P(870,560),P(200,822)]
d.polygon(ramp,fill=(242,194,48,255))
# rails on the ramp
for t in (0.25,0.5,0.75):
    a=(170+(840-170)*t, 760+(500-760)*t); b=(a[0]+30,a[1]+62)
    d.line([P(*a),P(*b)],fill=(43,36,16,255),width=9*S)
# arrow launching off the top of the ramp
w=58*S
d.line([P(400,600),P(740,300)],fill=(245,246,248,255),width=w)
head=[P(800,240),P(610,276),P(760,428)]
d.polygon(head,fill=(245,246,248,255))
for p in (P(400,600),):
    d.ellipse((p[0]-w/2,p[1]-w/2,p[0]+w/2,p[1]+w/2),fill=(245,246,248,255))
out=Image.new('RGBA',(N,N),(0,0,0,0)); out.paste(bg,mask=mask)
sh=Image.new('RGBA',(N,N),(0,0,0,0)); sh.paste((0,0,0,90),mask=mask.filter(ImageFilter.GaussianBlur(N*.012)))
final=Image.alpha_composite(sh,out).resize((1024,1024),Image.LANCZOS)
final.save(os.path.join(os.path.dirname(os.path.abspath(__file__)),'icon.png'))
