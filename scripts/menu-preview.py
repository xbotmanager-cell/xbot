from PIL import Image, ImageDraw, ImageFont, ImageFilter
import json, subprocess, pathlib, datetime
root=pathlib.Path.home()/"workspace/xbot-platform"
data=json.loads(subprocess.check_output(["node","-e","import('./src/commands.js').then(m=>{const c={};for(const x of m.COMMANDS)c[x.category]=(c[x.category]||0)+1;console.log(JSON.stringify({total:m.countCommands(),c,menu:m.mainMenu({sender:'255700000002@s.whatsapp.net',session:{number:'255700000001'},settings:{prefix:'.'}})}))})"],cwd=root,text=True))
W,H=1080,1980
img=Image.new('RGB',(W,H),(10,10,12)); d=ImageDraw.Draw(img,'RGBA')
for (x,y,r,col) in [(120,80,340,(120,255,0,46)),(980,300,380,(0,220,255,38)),(540,1520,460,(120,255,0,30))]:
    glow=Image.new('RGBA',(W,H),(0,0,0,0)); gd=ImageDraw.Draw(glow)
    gd.ellipse([x-r,y-r,x+r,y+r],fill=col); img.paste(Image.alpha_composite(img.convert('RGBA'),glow.filter(ImageFilter.GaussianBlur(90))).convert('RGB'),(0,0)); d=ImageDraw.Draw(img,'RGBA')
FB="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"; FR="/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"; FM="/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
def font(s,b=True): return ImageFont.truetype(FB if b else FR,s)
def mono(s): return ImageFont.truetype(FM,s)
def rr(box,rad,fill,outline=None,width=1): d.rounded_rectangle(box,radius=rad,fill=fill,outline=outline,width=width)
def center(y,text,f,fill=(255,255,255)):
    w=d.textlength(text,font=f); d.text(((W-w)/2,y),text,font=f,fill=fill)
# header card: XBOT image + domain
rr([56,52,W-56,392],44,(22,22,26,235),(255,255,255,28),2)
logo=Image.open(root/"assets/xbot.webp").convert('RGB').resize((190,190))
mask=Image.new('L',(190,190),0); ImageDraw.Draw(mask).ellipse([0,0,190,190],fill=255)
img.paste(logo,((W-190)//2,78),mask); d=ImageDraw.Draw(img,'RGBA')
d.ellipse([(W-190)//2,78,(W+190)//2,268],outline=(156,232,0,255),width=5)
center(282,"✦  XBOT  ✦",font(58))
center(348,"xbot.lupinverse.site",font(27,False),(170,220,120))
# INFO BOT tree (real menu text, WhatsApp *bold* markers stripped for preview)
repl={"╭─「":"+- [","」":"]","╰─":"+-","│":"|","𖣘":"*","➤":">","🌐":"","🤖":"","👥":"","🎬":"","🎮":"","🛠️":"","🔄":"","🧮":"","🕐":"","🔎":"","👑":""}
lines=[]
for l in data["menu"].split("\n"):
    l=l.replace("*","")
    for a,b in repl.items(): l=l.replace(a,b)
    lines.append(l)
y=428
rr([56,y,W-56,H-48],36,(22,22,26,235),(156,232,0,120),2)
y+=28
for line in lines:
    if not line.strip():
        y+=16; continue
    is_title=line.startswith("+- [")
    d.text((92,y),line,font=mono(25),fill=(156,232,0) if is_title else (235,235,238))
    y+=34
img.save(root/"menu-preview.png")
print(root/"menu-preview.png", img.size)
