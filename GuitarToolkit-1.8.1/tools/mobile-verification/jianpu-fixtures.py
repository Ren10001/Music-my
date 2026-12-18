from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import argparse
parser=argparse.ArgumentParser();parser.add_argument('output');parser.add_argument('--guitar-tab');args=parser.parse_args()
root=Path(args.output);root.mkdir(exist_ok=True,parents=True)
font=ImageFont.truetype('C:/Windows/Fonts/times.ttf',42)
def sheet(rows,name):
    image=Image.new('RGB',(1200,80+len(rows)*130),'white');draw=ImageDraw.Draw(image)
    for r,tokens in enumerate(rows):
        y=45+r*130;x=45
        for token in tokens:
            if token=='|':draw.rectangle((x,y+3,x+2,y+53),fill='black');x+=38;continue
            if token=='-':draw.rectangle((x,y+27,x+24,y+29),fill='black');x+=65;continue
            degree,den,octave,dotted=token;draw.text((x,y),degree,font=font,fill='black');b=draw.textbbox((x,y),degree,font=font);cx=(b[0]+b[2])/2
            if octave:draw.ellipse((cx-3,(b[1]-13 if octave>0 else b[3]+7)-3,cx+3,(b[1]-13 if octave>0 else b[3]+7)+3),fill='black')
            if den==8:draw.rectangle((b[0]-2,b[3]+15,b[2]+2,b[3]+17),fill='black')
            if dotted:draw.ellipse((b[2]+10,(b[1]+b[3])/2-3,b[2]+16,(b[1]+b[3])/2+3),fill='black')
            x+=75
    image.save(root/(name+'.bmp'));image.save(root/(name+'.jpg'),quality=92)
q=lambda n:(str(n),4,0,False)
sheet([['|',q(1),q(2),q(3),q(5),'|',q(6),q(5),q(3),q(2),'|'],['|',q(4),q(3),q(2),q(5),'|',q(1),'-','-','-','|']],'basic')
sheet([['|',('1',8,1,False),('2',8,0,False),('3',4,-1,False),q(5),q(0),'|',('6',4,0,True),('5',8,0,False),q(3),q(2),'|']],'rhythm')
Image.new('RGB',(900,240),'white').save(root/'blank.bmp')
sheet([['|',q(1),q(8),q(9),q(5),'|']],'unknown')
font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',42)
sheet([['|',q(1),q(2),q(3),q(5),'|',q(6),q(5),q(3),q(2),'|'],['|',q(4),q(3),q(2),q(5),'|',q(1),'-','-','-','|']],'arial')
mixed=Image.open(root/'basic.bmp');draw=ImageDraw.Draw(mixed);lyric_font=ImageFont.truetype('C:/Windows/Fonts/simsun.ttc',42)
draw.text((350,0),'数字简谱练习',font=ImageFont.truetype('C:/Windows/Fonts/simsun.ttc',28),fill='black')
for y in (102,232):draw.text((83,y),'来呀来啊来呀来啊来呀来啊来呀来啊来呀',font=lyric_font,fill='black')
mixed.save(root/'lyrics.bmp');mixed.save(root/'lyrics.jpg',quality=92)
if args.guitar_tab:
    source=Image.open(args.guitar_tab).convert('RGB');source.save(root/'guitar-tab.bmp')
print(root)
