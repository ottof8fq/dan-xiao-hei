import {hash} from './starmap-data.js';

function surface(w,h) {
  const canvas=document.createElement('canvas');
  canvas.width=w;
  canvas.height=h;
  return canvas.getContext('2d');
}
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
function noise(x,y,seed) {
  const i=Math.floor(x),j=Math.floor(y),u=smooth(x-i),v=smooth(y-j);
  return mix(mix(hash(i,j,seed),hash(i+1,j,seed),u),
             mix(hash(i,j+1,seed),hash(i+1,j+1,seed),u),v);
}

// 这张连续的螺旋星云纹理与地图一样使用世界坐标，缩放时不重新采样随机数。
let sky;
export function galaxy() {
  if(sky)return sky;
  const n=1024,ctx=surface(n,n),image=ctx.createImageData(n,n);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=(i-512)/480, y=(j-512)/480;
    const r=Math.hypot(x,y*1.18);
    const dust=noise(i/66,j/66,819)*.44+noise(i/22,j/22,23)*.3+
      noise(i/8,j/8,341)*.17+noise(i/3,j/3,9)*.09;
    const grain=hash(i,j,4);
    const arm=Math.cos(3*Math.atan2(y*1.18,x)+12*Math.log(r+.15)+3*dust);
    const lane=Math.pow((arm+1)/2,2.5);
    const cloud=Math.max(0,(dust-.27)*1.45+lane*.51-.12+grain*.09);
    const intensity=Math.floor(16*cloud*cloud*Math.max(.08,1-r*.89))/16;
    const pink=noise(i/124,j/124,45);
    const core=Math.max(0,1-r*7)**3;
    const k=4*(j*n+i);
    image.data[k]=12+intensity*(31+96*pink)+core*230;
    image.data[k+1]=14+intensity*(88-49*pink)+core*193;
    image.data[k+2]=37+intensity*150+core*149;
    image.data[k+3]=255;
  }
  ctx.putImageData(image,0,0);
  for(let i=0;i<24000;i++){
    const x=Math.floor(hash(i,4)*n),y=Math.floor(hash(3,i)*n);
    ctx.fillStyle=['#858cef88','#b5bcf680','#f3d0ff99','#878dbb77','#b1fffc77'][i%5];
    ctx.fillRect(x,y,1,1);
    if(i%59===0){
      ctx.fillRect(x-2,y,5,1);ctx.fillRect(x,y-2,1,5);
      ctx.fillStyle='#fff8ed';ctx.fillRect(x,y,1,1);
    }
  }
  sky=ctx.canvas;
  return sky;
}

const palettes=[
 ['162561','2352a4','278bd3','54e6ed','89dc9c','329990','edfaff'],
 ['163357','146168','28947a','6cbd62','b6df71','e3dd9a','eaffcd'],
 ['763649','ad5142','dd763c','ffa84b','ffcc77','ffd891','fff3c4'],
 ['354384','466cb7','659add','8cdffa','b9f4ff','d9f5ff','ffffff'],
 ['3b1e46','6a2b49','a03b45','db4940','ff7840','ffbb55','ffea9d'],
 ['462d77','6345a0','9061ca','c08ce3','f5ade1','ffdab7','fff5db']
];
const sprites=new Map();
function planetSprite(p){
  const ctx=surface(112,72), R=31, seed=p.seed;
  const ring=p.biome===5||seed===2||seed%7===0;
  const colors=palettes[p.biome].map(hex=>[0,2,4].map(k=>parseInt(hex.slice(k,k+2),16)));
  const tilt=seed%2?.29:-.26;
  function band(front){
    if(!ring)return;
    for(let i=-55;i<=55;i++)for(let j=-30;j<=30;j++){
      const v=j+tilt*i,r=Math.hypot(i,v*4.5);
      if((v>=0)!==front||r<36||r>54||r>45&&r<48)continue;
      ctx.fillStyle='#'+palettes[p.biome][r<39||r>51?3:5]+(r<41?'e6':'bb');
      ctx.fillRect(56+i,36+j,1,1);
    }
  }
  band(false);
  for(let j=-R;j<=R;j++)for(let i=-R;i<=R;i++){
    const x=i/R,y=j/R,rr=x*x+y*y;
    if(rr>1)continue;
    const z=Math.sqrt(1-rr), u=Math.atan2(x,z)*3, v=Math.asin(y)*3+tilt*u;
    const n=noise(u*.56,v*.65,seed)*.51+noise(u*1.8,v*1.6,seed+38)*.31+
      noise(u*4,v*4,seed)*.18;
    const stripe=noise(u*.46,(v+n)*2.6,seed+6);
    let level=Math.min(5,Math.floor(n*6));
    switch(p.biome){
      case 0: level=n>.61?5:n>.53?4:n>.5?3:n>.38?2:1;break;
      case 1: level=n<.34?1:Math.round(n*5)+1;break;
      case 2: level=Math.floor((n*.6+stripe*.4)*6);break;
      case 4: level=Math.abs(n-.49)<.043?5:Math.floor(n*4);break;
      case 5: level=Math.round(stripe*5);break;
    }
    if((p.biome<2||p.biome===3)&&(stripe>.76||Math.abs(y)+n*.28>1))level=6;
    const sun=z*.54-x*.64-y*.54;
    const light=sun>.78?1.08:sun>.39?.97:sun>.15?.79:sun>-.15?.56:.32;
    const shade=colors[level].map((c,k)=>Math.round(c*light+[6,7,30][k]*(1-light)));
    ctx.fillStyle=rr>.91&&sun>.04?'#'+palettes[p.biome][6]:'rgb('+shade.join(',')+')';
    ctx.fillRect(i+56,j+36,1,1);
  }
  band(true);
  return ctx.canvas;
}

const ship=[
 '          WW','        WWCW','      WWBCW','    WWBCBBW',' WWWWBBBBW','WWGGGBBBBW',
 '   WBGBBW','  WCWGBBW',' WFW WBBG',' FW   WBG','F     WW','      W'
];
function symbol(type){
  const c=surface(48,36);
  const dot=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),w,h);};
  if(type==='ship'){
    const ink={W:'#fffcdc',C:'#5afcff',B:'#558bea',F:'#ff8840',G:'#ffd15b'};
    ship.forEach((row,y)=>[...row].forEach((v,x)=>{if(ink[v])dot(12+x*2,6+y*2,2,2,ink[v]);}));
  } else if(type==='asteroids'){
    for(let k=0;k<13;k++){
      const x=6+hash(k,6)*33,y=26-x*.45+hash(8,k)*12-5,s=1+Math.floor(hash(k,8)*3);
      dot(x,y,s*2,s*2,'#514467');dot(x-1,y,s*2,s,'#918099');dot(x,y-1,s,s,'#ffcf9c');
    }
  } else if(type==='relay'){
    for(const x of [3,30]){
      dot(x,13,15,11,'#376584');dot(x,13,15,1,'#9fefff');
      for(let j=0;j<3;j++)dot(x+j*5,15,4,7,'#5087c6');
    }
    dot(15,17,18,3,'#7cb9ce');dot(23,6,2,24,'#afdded');dot(20,11,8,14,'#6e8eb0');
    dot(19,13,10,6,'#e2f4ff');dot(20,20,8,3,'#fbb765');dot(22,5,4,3,'#ff8170');
  } else {
    for(let j=-18;j<18;j++)for(let i=-24;i<24;i++){
      const r=Math.hypot(i,j),a=Math.atan2(j,i);
      if(type==='blackhole'){
        const band=Math.abs(j+.23*i);
        const d=Math.hypot(i,band*4);
        if(r<13)dot(i+24,j+18,1,1,r<10?'#040317':r<11?'#fff0c7':'#dd4350');
        if(d<24&&(r>11||j+.23*i>0)&&d>10)dot(i+24,j+18,1,1,d<16?'#fff5be':d<20?'#ff974f':'#da4656');
      } else {
        const n=noise(i*.17,j*.17,53)*.6+.4-r/28+.15*Math.cos(a*3+r*.6);
        const color=type==='storm'?['#7d2b6099','#af355c','#fa526b','#ffb689']:['#643fa27a','#8850bc99','#bc7ce2','#ffc5ed'];
        if(n>.28)dot(i+24,j+18,1,1,color[Math.min(3,Math.floor((n-.28)*6))]);
      }
    }
    if(type==='storm')for(let j=0;j<23;j++)dot(26-j*.55+(j>11?5:0),7+j,4,1,'#fff6cc');
  }
  return c.canvas;
}
export function sprite(type,p){
  const id=p?.id||type;
  if(!sprites.has(id))sprites.set(id,p?planetSprite(p):symbol(type));
  return sprites.get(id);
}
