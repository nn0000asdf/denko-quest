from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1]
public = root / "public"
public.mkdir(exist_ok=True)

def font(size, bold=False):
    choices = [
        Path(r"C:\Windows\Fonts\BIZ-UDGothicB.ttc" if bold else r"C:\Windows\Fonts\BIZ-UDGothicR.ttc"),
        Path(r"C:\Windows\Fonts\meiryob.ttc" if bold else r"C:\Windows\Fonts\meiryo.ttc"),
    ]
    return ImageFont.truetype(str(next(p for p in choices if p.exists())), size)

def bolt(draw, box):
    x0,y0,x1,y1=box; w=x1-x0; h=y1-y0
    pts=[(x0+w*.58,y0),(x0+w*.22,y0+h*.52),(x0+w*.48,y0+h*.52),(x0+w*.34,y1),(x0+w*.80,y0+h*.38),(x0+w*.54,y0+h*.38)]
    draw.polygon(pts, fill="#17120e")

icon=Image.new("RGB",(512,512),"#121820")
d=ImageDraw.Draw(icon)
d.rounded_rectangle((36,36,476,476),radius=106,fill="#202936",outline="#ffc24b",width=16)
d.rounded_rectangle((94,94,418,418),radius=76,fill="#ff6b21",outline="#ffda86",width=12)
bolt(d,(152,120,366,392))
icon.save(public/"icon.png")
icon.resize((180,180),Image.Resampling.LANCZOS).save(public/"apple-touch-icon.png")

og=Image.new("RGB",(1200,630),"#121820")
d=ImageDraw.Draw(og)
for x in range(0,1200,40): d.line((x,0,x,630),fill="#1b2631",width=1)
for y in range(0,630,40): d.line((0,y,1200,y),fill="#1b2631",width=1)
d.ellipse((790,-120,1270,360),fill="#292b28")
d.rounded_rectangle((65,70,1135,560),radius=42,fill="#202936",outline="#4e5b68",width=3)
d.rounded_rectangle((90,95,220,225),radius=30,fill="#ff6b21",outline="#ffda86",width=5)
bolt(d,(125,112,190,208))
d.text((260,112),"電工クエスト",font=font(72,True),fill="#f7f8f6")
d.text((263,205),"VOLT CITY  /  SECOND-CLASS ELECTRICIAN CBT",font=font(23,True),fill="#ffc24b")
d.text((95,320),"あと1問を、取りにいく。",font=font(48,True),fill="#f7f8f6")
d.text((98,400),"50問CBT  ・  丁寧な解説  ・  弱点分析",font=font(29,True),fill="#aeb9c6")
d.rounded_rectangle((810,386,1085,492),radius=20,fill="#ff6b21",outline="#ffc24b",width=4)
d.text((850,417),"QUEST START",font=font(25,True),fill="#17120e")
og.save(public/"og.png")
