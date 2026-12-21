"""信宝的晶体、星环与两种光照下的地平线。"""
from math import cos, sin, pi
from random import Random
from pathlib import Path
from PIL import Image, ImageDraw

ART = Path(__file__).resolve().parents[1] / 'art'


def star(draw, x, y, size, color):
    draw.line((x-size, y, x+size, y), color)
    draw.line((x, y-size-1, x, y+size+1), color)
    if size > 1:
        draw.rectangle((x-1, y-1, x+1, y+1), color)


def crystal():
    im = Image.new('RGBA', (48, 44))
    draw = ImageDraw.Draw(im)
    # 椭圆的前后两段分别从晶体前后穿过。
    def orbit(start, end):
        for shift, color in [(2,'#7b5238'), (1,'#e19941'), (0,'#ffdd80'), (-1,'#fff1ac')]:
            arc = []
            for a in range(start, end+1):
                x, y = 22*cos(a*pi/180), 7*sin(a*pi/180)
                arc.append((round(23.5+.9*x+.44*y), round(22-.44*x+.9*y)+shift))
            draw.line(arc, color)
    orbit(180,360)
    draw.polygon([(23,2),(38,14),(38,28),(24,41),(9,29),(9,15)],'#103d43')
    top, left, right, bottom = (23,3),(10,15),(37,15),(24,39)
    a,b,c,d = (23,10),(15,20),(32,20),(24,32)
    for color, pts in [
        ('#aaffd4',[top,left,b,a]),('#4ae5b9',[top,a,c,right]),
        ('#28c698',[left,(10,28),bottom,b]),('#156967',[right,(37,28),bottom,c]),
        ('#109584',[bottom,b,d]),('#47e4ad',[bottom,c,d]),
        ('#118474',[a,b,d,c]),('#1cb99a',[a,b,c]),('#085e60',[b,d,c])]:
        draw.polygon(pts, color)
    draw.line([left,top,right], '#ecffcd')
    draw.line([b,a,c], '#78ffcd')
    draw.polygon([(23,11),(25,17),(30,19),(25,21),(23,27),(21,21),(16,19),(21,17)],'#fffed1')
    draw.line((23,15,23,22),'#ffffff')
    orbit(0,180)
    star(draw, 39, 22, 2, '#ffffcf')
    star(draw, 9, 8, 1, '#ffcb56')
    return im


def bank_icon():
    im = Image.new('RGBA', (56,56))
    draw = ImageDraw.Draw(im)
    for box, radius, color in [
        ((0,0,55,55),10,'#071d29'),((1,1,54,53),9,'#45887c'),
        ((1,1,54,50),9,'#a4ecd4'),((2,3,53,50),8,'#286462'),
        ((4,5,51,48),6,'#133d46'),((5,7,50,47),5,'#102f39')]:
        draw.rounded_rectangle(box,radius,color)
    draw.line((11,2,43,2),'#f6ffe0')
    draw.line((9,50,46,50),'#64bf9e')
    draw.line((5,13,5,37),'#245353')
    for x,y in [(36,10),(11,23),(40,42),(19,9),(9,40),(14,16),(44,33),(30,45)]:
        draw.point((x,y),'#74bcb1')
    mark = crystal()
    im.alpha_composite(mark, (4,5))
    mark.save(ART/'xinbao.png')
    return im


def horizon(dark):
    rng = Random(43)
    im = Image.new('RGBA',(222,110))
    draw = ImageDraw.Draw(im)
    light, mid, edge = ('#58ffd7','#36cfa9','#2597a0') if dark else ('#ffffff','#50b9a0','#38967c')
    for _ in range(68):
        x,y = rng.randrange(222),rng.randrange(55)
        draw.point((x,y),rng.choice([light,mid,edge])+'88')
    for x,y in [(22,29),(65,19),(148,36),(189,14),(174,50),(45,48)]:
        star(draw,x,y,1,rng.choice([mid,light])+'aa')
    for x in range(222):
        h = round(38+((x-110)/15)**2)
        draw.line((x,h-9,x,h-2),mid+'13')
        draw.point((x,h-3),light+'77')
        draw.point((x,h),mid+'88')
        draw.line((x,h+1,x,h+2),light+'60')
        for y in range(h+3,h+28):
            if (x+y)%2==0 or y<h+8:
                draw.point((x,y), edge+f'{max(0,30-y+h):02x}')
    im.save(ART/('xinbao-night.png' if dark else 'xinbao-day.png'))


if __name__ == '__main__':
    bank_icon().save(ART/'app-bank.png')
    horizon(False)
    horizon(True)
