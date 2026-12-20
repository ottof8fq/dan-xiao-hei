# 开发时重绘像素资源。生产前端仅加载 PNG，无运行依赖。
from PIL import Image, ImageDraw
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/'art'
ROOT.mkdir(exist_ok=True)
def save(im,name): im.save(ROOT/f'{name}.png', optimize=True)
def plate(color,light):
 im=Image.new('RGBA',(56,56));d=ImageDraw.Draw(im)
 for xy,r,c in [((0,0,55,55),10,'#101d28'),((1,1,54,53),9,light),((2,3,53,52),8,color),((4,5,51,49),6,color)]:d.rounded_rectangle(xy,r,fill=c)
 d.line((10,2,43,2),fill='#e3f2ed');d.line((3,10,3,43),fill=light)
 return im,d
colors={'xingxun':('#24665f','#88d0b6'),'store':('#947149','#ebcc86'),'echo':('#5f689d','#acb5ec'),'times':('#776c61','#d6ccaa'),'bank':('#5d7c70','#b6cfab'),'starmap':('#425a86','#96b4e8'),'market':('#9a614c','#f0b17c')}
for name,(color,light) in colors.items():
 im,d=plate(color,light)
 dark='#173638';white='#f4edc9'
 if name=='xingxun':
  d.rounded_rectangle((10,12,43,36),4,fill=dark);d.rounded_rectangle((10,10,43,34),4,fill=white);d.polygon([(15,32),(15,42),(25,33)],fill=white)
  for x in [18,26,34]:d.rectangle((x,20,x+3,23),fill='#408b77')
  d.line((13,13,38,13),fill='#fffdf1');d.rectangle((37,38,44,43),fill='#7be7c0')
 elif name=='store':
  d.rounded_rectangle((11,18,44,44),3,fill='#302d31');d.rounded_rectangle((12,18,43,42),2,fill=white)
  d.arc((20,8,35,29),180,360,fill='#f2e7ba',width=3);d.rectangle((11,18,44,23),fill='#e3ad59');d.rectangle((23,28,32,37),fill=color);d.line((27,29,27,36),fill=white,width=2);d.line((24,33,31,33),fill=white,width=2)
 elif name=='echo':
  d.ellipse((11,11,44,44),outline=white,width=3);d.arc((18,16,37,38),30,280,fill=white,width=3);d.rectangle((27,25,42,29),fill=white)
 elif name=='times':
  d.rectangle((12,10,43,44),fill=white);d.rectangle((17,15,38,19),fill=color);d.rectangle((17,24,25,33),fill=color)
  for y in [24,29,34,39]:d.line((29,y,38,y),fill=color,width=2)
 elif name=='bank':
  d.polygon([(9,22),(28,11),(46,22)],fill=white);d.rectangle((11,39,44,43),fill=white)
  for x in [15,25,35]:d.rectangle((x,25,x+4,36),fill=white)
 elif name=='starmap':
  for p in [(15,16),(35,14),(28,37),(43,33)]:d.rectangle((p[0]-2,p[1]-2,p[0]+2,p[1]+2),fill=white)
  d.line([(15,16),(35,14),(28,37),(15,16)],fill=white,width=1);d.line((28,37,43,33),fill=white)
 else:
  d.rectangle((13,23,42,43),fill=white);d.rectangle((10,15,45,24),fill='#edbb70')
  for x in range(11,44,8):d.rectangle((x,15,x+3,24),fill='#854e46')
  d.rectangle((24,32,32,43),fill=color)
 save(im,'app-'+name)
# 游戏中可重复使用的小幅头像，按整数网格手绘。
for kind,bg,hair,cloth in [('captain','#3a656c','#9c9a94','#bb8759'),('mechanic','#8d7356','#5c443f','#507d75'),('traveler','#6a7581','#3a4258','#a89776'),('assistant','#296c66','#819e9d','#83d6c1'),('group','#566b71','#6a8b85','#c5d7ba')]:
 im=Image.new('RGBA',(40,40));d=ImageDraw.Draw(im);d.rounded_rectangle((0,0,39,39),6,fill=bg)
 d.rectangle((3,32,36,39),fill='#294b51')
 if kind=='assistant':
  d.rectangle((9,9,30,31),fill='#183f46');d.rectangle((11,11,28,28),fill='#b0e3cf');d.rectangle((13,14,26,23),fill='#24494d')
  for x in [15,23]:d.rectangle((x,17,x+2,19),fill='#9dffdd')
  d.line((18,26,23,26),fill='#2d6b64');d.rectangle((19,5,21,10),fill='#c4edcf');d.point((20,4),fill='#fff0a1')
 elif kind=='group':
  for x,y in [(8,12),(24,12),(16,22)]:d.rectangle((x,y,x+8,y+9),fill='#dcd0b0');d.rectangle((x-2,y+9,x+10,y+15),fill=cloth)
 else:
  d.rectangle((9,27,30,39),fill=cloth);d.rectangle((16,24,23,30),fill='#b98668');d.rectangle((12,11,27,25),fill='#e7c19b');d.rectangle((11,8,28,14),fill=hair)
  if kind=='captain':
   d.rectangle((8,8,29,12),fill='#2c3744');d.rectangle((12,5,27,9),fill='#d6cab2');d.rectangle((12,24,27,28),fill='#aaa296')
  if kind=='mechanic':
   d.rectangle((10,9,29,12),fill='#d19b5c');d.rectangle((13,10,18,13),fill='#8cdbce');d.rectangle((22,10,27,13),fill='#8cdbce');d.rectangle((27,14,30,29),fill=hair)
  for x in [15,23]:d.rectangle((x,18,x+1,20),fill='#413735')
  d.line((18,24,22,24),fill='#ad6c5e')
 save(im,'avatar-'+kind)
# 6 张猫咪贴纸。透明背景，无系统 emoji 字体依赖。
for mood in ['wave','happy','love','cry','coffee','sleep']:
 im=Image.new('RGBA',(64,64));d=ImageDraw.Draw(im);o='#3a4c53';cream='#f2dcac';shade='#d3ad79';pink='#ee9790'
 d.ellipse((16,46,52,54),fill='#233e4e55')
 d.polygon([(13,19),(12,7),(24,13),(39,13),(50,6),(51,22),(55,28),(53,43),(45,49),(22,49),(12,43),(10,28)],fill=o)
 d.polygon([(15,20),(15,11),(25,16),(39,16),(47,11),(48,22),(52,29),(50,41),(43,46),(23,46),(15,41),(13,28)],fill=cream)
 d.polygon([(18,19),(18,15),(23,19)],fill=pink);d.polygon([(41,19),(45,14),(45,20)],fill=pink)
 d.rectangle((25,17,28,21),fill=shade);d.rectangle((33,16,36,20),fill=shade);d.rectangle((21,35,26,37),fill=pink);d.rectangle((41,35,46,37),fill=pink)
 if mood=='happy':
  d.line([(22,30),(25,27),(28,30)],fill=o,width=2);d.line([(38,30),(41,27),(44,30)],fill=o,width=2);d.polygon([(29,35),(38,35),(34,41)],fill=o)
 elif mood=='love':
  for x in [21,38]:d.polygon([(x,28),(x+3,25),(x+6,28),(x+9,25),(x+12,28),(x+6,35)],fill='#dd687d')
 elif mood=='sleep':
  d.line((22,31,28,31),fill=o,width=2);d.line((39,31,45,31),fill=o,width=2);d.ellipse((30,37,35,40),fill=o)
  for x,y in [(47,10),(54,3)]:d.line([(x,y),(x+5,y),(x,y+5),(x+5,y+5)],fill='#adc9e6',width=2)
 else:
  for x in [24,41]:d.rectangle((x,27,x+2,32),fill=o)
  d.line([(30,35),(33,38),(36,35)],fill=o,width=1)
 if mood=='cry':
  for x in [23,40]:d.rectangle((x,33,x+3,45),fill='#79c5df');d.rectangle((x+1,33,x+2,43),fill='#bef1f5')
 if mood=='wave':
  d.rounded_rectangle((3,32,13,47),3,fill=o);d.rounded_rectangle((5,33,11,44),2,fill=cream);d.rectangle((5,35,11,37),fill=pink);d.line((3,26,1,23),fill='#eecf8b',width=2);d.line((8,24,8,20),fill='#eecf8b',width=2)
 if mood=='coffee':
  d.rectangle((26,42,42,55),fill=o);d.rectangle((28,43,40,52),fill='#8cbeb1');d.arc((37,43,48,51),260,100,fill=o,width=2);d.line([(30,39),(29,36),(32,33)],fill='#a7c4be',width=1)
 save(im,'sticker-'+mood)
