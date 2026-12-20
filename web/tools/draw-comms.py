"""星讯的夜间地平线、中继卫星与通讯录头像。"""
from pathlib import Path
from PIL import Image, ImageDraw
import random
import math

root=Path(__file__).resolve().parents[1]/'art'
rng=random.Random(731)
def canvas(w,h):
    global im,d
    im=Image.new('RGBA',(w,h))
    d=ImageDraw.Draw(im)
def save(name): im.save(root/(name+'.png'),optimize=True)
def rect(x,y,w,h,c): d.rectangle((x,y,x+w-1,y+h-1),fill=c)
def star(x,y,c):
    rect(x-1,y,3,1,c)
    rect(x,y-2,1,5,c)
canvas(320,204)
for _ in range(117):
    x,y=rng.randrange(320),rng.randrange(204)
    d.point((x,y),fill=rng.choice(['#28505b','#204652','#1c3a46','#38636a']))
for x,y in [(47,26),(274,98),(235,12),(126,168),(92,106)]:star(x,y,'#2d5860')
save('stars')
canvas(360,104)
for i,c in enumerate(['#0f2836','#102c39','#12313d','#153842','#183f48','#1c4850','#225259','#275c60']):
    y=32+7*i
    rect(0,y,360,104-y,c)
    for x in range(i%2,360,2):d.point((x,y-1),c)
d.ellipse((244,10,299,65),fill='#224854')
d.ellipse((240,15,293,68),fill='#163340')
for i in range(14):
    x,y=rng.randrange(180,315),rng.randrange(43,66)
    rect(x,y,rng.randrange(6,44),1,'#214751')
for k,c in enumerate(['#173943','#112e39','#0a222e']):
    y=65+k*15
    for x in range(360):
        h=int(y+6*math.sin(x/18+k)+4*math.cos(x/9)+rng.random()*2)
        if h<104:rect(x,h,1,104-h,c)
for i in range(46):
    x=rng.randrange(360)
    h=rng.randrange(4,15)+max(0,16-min(x,359-x)//3)
    rect(x,104-h,rng.randrange(3,11),h,'#0a1d2a')
    if i%3==0:rect(x+1,106-h,2,1,'#38737a')
for x,y in [(20,48),(310,62),(329,37),(55,70)]:
    dark='#0a1d2a'
    rect(x,y,1,94-y,dark)
    rect(x-2,y+11,5,17,dark)
    rect(x-4,y+27,9,63-y//2,dark)
    rect(x-3,y+17,7,1,'#426972')
    rect(x-1,y,2,2,'#a26f55')
    for j in [21,24,27]:rect(x-1,y+j,2,1,'#295361')
    d.line((x-8,y+23,x,92),fill=dark)
save('skyline')
# 轨道通信卫星
canvas(80,56)
ink='#081c28'
for x,y in [(8,8),(69,44),(61,6),(5,35)]:star(x,y,'#54898c')
rect(9,27,64,4,ink)
rect(9,27,64,1,'#98bfbe')
for x in [2,51]:
    rect(x,18,27,21,ink)
    rect(x+1,19,25,18,'#547c8b')
    for i in range(4):
        for j in range(3):
            u,v=x+2+6*i,20+5*j
            rect(u,v,5,4,'#174966')
            rect(u,v,5,1,'#3693ac')
            rect(u,v+3,3,1,'#246381')
    rect(x+2,36,23,1,'#8bb9b3')
for x,y,w,h,c in [(36,8,6,14,ink),(37,7,3,12,'#82a9a6'),(28,18,24,23,ink),(30,16,20,26,ink),(31,17,18,23,'#41737d'),(30,19,20,17,'#9dc6b4'),(32,18,16,2,'#fff4c4'),(32,21,16,12,ink),(33,22,14,9,'#154556'),(35,24,2,4,'#93fadb'),(43,24,2,4,'#93fadb'),(32,34,7,2,'#ffb455'),(42,34,4,2,'#4a756d'),(34,38,12,1,'#204551'),(36,41,8,3,ink),(37,41,6,2,'#ffc36b')]:rect(x,y,w,h,c)
d.polygon([(28,9),(48,2),(47,8),(44,12),(38,14),(33,13)],fill='#62999d',outline=ink)
d.line((29,9,48,2),fill='#f8e6b1',width=2)
rect(36,2,2,5,'#91c1b6')
rect(35,1,3,3,'#ffac5f')
im=im.rotate(12,Image.Resampling.NEAREST)
save('relay')

# 40 格头像，轮廓、发型和制服分层。
for k,(name,back,hair,light,coat,accent) in enumerate([
    ('captain','#51677a','#74727b','#ccc5af','#38485f','#ffb458'),
    ('mechanic','#367086','#663a38','#b16043','#1f6368','#fcb755'),
    ('vic','#824456','#362336','#663448','#382940','#fb8053'),
    ('ella','#45638a','#af76a0','#ffd2ce','#39396b','#71e8ed'),
    ('suman','#436769','#252d4e','#495175','#722f4a','#ffcc78'),
    ('traveler','#665885','#403057','#916690','#344464','#71e3cb'),
    ('player','#376471','#27384e','#506584','#224b59','#8cf1c4')]):
    canvas(40,40)
    rect(0,0,40,40,back)
    for i in range(0,41,4):d.line((i,0,i-16,16),fill='#101e3025')
    def poly(pts,c):d.polygon(pts,fill=c)
    poly([(7,29),(7,13),(11,7),(16,4),(25,4),(31,9),(33,17),(32,29)],ink)
    rect(10,11,21,19,hair)
    if k in [1,3,4]:
        rect(6,16,27,17,hair)
        rect(5,23,3,9,light)
    poly([(1,39),(4,33),(13,29),(26,29),(35,33),(39,39)],ink)
    poly([(3,39),(6,34),(14,30),(25,30),(34,34),(36,39)],coat)
    rect(15,25,10,9,'#b46c50')
    poly([(12,13),(28,12),(28,24),(24,29),(18,29),(12,24)],'#e6a375')
    poly([(14,13),(28,13),(28,23),(24,28),(19,28),(14,23)],'#ffd49c')
    rect(10,19,3,5,'#de9168')
    for x in [16,24]:
        rect(x,18,4,1,hair)
        rect(x+1,20,2,3,ink)
        rect(x+1,20,1,1,'#f7fbde')
    rect(20,25,4,1,'#a96250')
    poly([(8,16),(11,9),(16,5),(24,5),(30,9),(31,17),(27,15),(24,11),(20,16),(16,17),(17,14),(12,19)],hair)
    poly([(10,14),(14,8),(21,6),(25,7),(18,9),(14,13)],light)
    rect(10,32,3,6,accent)
    rect(28,32,3,6,accent)
    rect(16,34,9,6,ink)
    rect(17,34,7,2,accent)
    if k==0:
        poly([(12,23),(18,25),(20,27),(25,27),(29,23),(26,30),(16,30)],light)
        poly([(6,12),(8,6),(14,3),(26,3),(31,7),(31,12)],coat)
        rect(8,10,23,2,accent)
        rect(12,12,22,2,ink)
        rect(19,5,5,4,accent)
    if k==1:
        rect(8,10,23,4,'#e18c33')
        for x in [11,21]:
            rect(x,8,9,7,ink)
            rect(x+1,9,7,5,'#55abbb')
            rect(x+1,9,4,2,'#c9ffff')
        rect(6,18,5,7,ink)
        rect(7,19,3,5,accent)
    if k==2:
        rect(14,19,16,2,ink)
        rect(15,18,6,6,ink)
        rect(16,19,4,1,accent)
    if k==3:star(11,14,'#ffec97')
    if k==4:rect(10,23,2,6,accent)
    if k in [5,6]:
        rect(9,17,22,7,ink)
        rect(13,18,17,4,'#318697')
        d.line((16,21,19,18),fill=accent,width=2)
        rect(8,18,3,6,accent)
    save('avatar-'+name)


# 同一港口的晨光版本
sky=Image.open(root/'skyline.png').convert('RGBA')
palette=sorted([c for n,c in sky.getcolors() if c[3]],key=lambda c:sum(c[:3]))
lookup={c:(92+int(i*128/len(palette)),148+int(i*88/len(palette)),168+int(i*70/len(palette)),255) for i,c in enumerate(palette)}
sky.putdata([lookup.get(c,c) for c in sky.getdata()])
sky.save(root/'morning.png')

# 应用市场的港口橱窗，低轨落日、飞行货船、吊机与集装箱
canvas(440,60)
for y in range(60):
    rect(0,y,440,1,['#342448','#492d55','#674066','#93516a','#be666b','#e88367','#fa9f65','#ffce7c'][y//8])
for _ in range(100):
    x,y=rng.randrange(440),rng.randrange(33)
    rect(x,y,1,1,rng.choice(['#ac6885','#fff6bc','#7d5178']))
for x,y in [(238,14),(119,9),(367,21),(401,8)]:star(x,y,'#ffe6b8')
d.ellipse((293,7,344,58),fill='#ffb879')
d.ellipse((295,9,342,56),fill='#ffdf8b')
d.ellipse((297,11,340,54),fill='#fff0b0')
for _ in range(38):
    rect(rng.randint(0,430),rng.randint(25,49),rng.randint(8,41),1,rng.choice(['#e88976','#fda479','#ffce88']))
for k,col in enumerate(['#a14e63','#6d3f5a','#412c4b']):
    for x in range(0,440,3):
        h=rng.randint(1,12)+k*3+int(5*math.cos(x/22))
        rect(x,54+k*4-h,rng.randint(3,9),26,col)
        if rng.random()<.35:rect(x+1,55+k*4-h,2,1,'#ffad65')
for x in [204,351,393]:
    c='#32223f'
    rect(x,23,5,38,c)
    rect(x-16,25,31,3,c)
    d.line((x-14,24,x+2,16,x+14,24),c)
    rect(x+2,15,1,9,c)
    rect(x-11,27,1,10,c)
    rect(x-14,37,7,4,c)
    rect(x+2,15,1,1,'#fff28d')
    rect(x+4,28,1,18,'#e07c60')
for x,y in [(254,18),(224,30),(377,11)]:
    rect(x-11,y+3,12,1,'#ffbb78')
    rect(x,y,14,5,'#38203b')
    rect(x+11,y+2,8,2,'#38203b')
    rect(x+3,y-2,7,2,'#38203b')
    rect(x+12,y+2,3,1,'#ffb468')
    rect(x-2,y+1,3,2,'#ffe298')
for x in range(0,440,15):
    y=rng.randint(47,59)
    rect(x,y,15,16,'#211c34')
    rect(x+1,y+1,13,1,'#ffae66')
    for j in range(2,14,3):rect(x+j,y+2,2,6,'#583047')
save('bazaar')
