import {DIRECTIONS, MAP_RADIUS, hash, keyOf} from './starmap-data.js';
import {galaxy, sprite} from './starmap-art.js';

const unit=Math.sqrt(3);
const xy=c=>({x:unit*(c.q+c.r/2), y:c.r*1.5});
const corners=Array.from({length:6},(_,i)=>[Math.cos((i-.5)*Math.PI/3),Math.sin((i-.5)*Math.PI/3)]);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const drawSprite=(ctx,s,x,y,h)=>{
  const w=h*s.width/s.height;
  ctx.drawImage(s,Math.round(x-w/2),Math.round(y-h/2),Math.round(w),Math.round(h));
};
function hex(ctx,x,y,r,fill,stroke,width=1) {
  ctx.beginPath();
  for(const [dx,dy] of corners)ctx.lineTo(x+r*dx,y+r*dy);
  ctx.closePath();
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
}

export function createView(canvas,map,state,select) {
  const ctx=canvas.getContext('2d');
  let camera=xy(state.position),zoom=1,base=1,hover,drag,frame;
  let focus,storms,route=[],steps,transit;
  let w,h;
  const scale=()=>base*zoom;
  const screen=c=>{
    const p=xy(c);
    return {x:w/2+(p.x-camera.x)*scale(),y:h/2+(p.y-camera.y)*scale()};
  };
  function draw(){
    frame=null;
    if(!w||!h||!storms)return;
    const size=scale(),origin=screen({q:0,r:0}),extent=size*58;
    ctx.imageSmoothingEnabled=false;
    ctx.fillStyle='#090c20';ctx.fillRect(0,0,w,h);
    // 镜像延伸银河画布，在全景和星系边缘也不露出贴图接缝。
    for(let j=-1;j<=1;j++)for(let i=-2;i<=2;i++){
      const left=origin.x+(i-.5)*extent,top=origin.y+(j-.5)*extent;
      if(left>w||top>h||left+extent<0||top+extent<0)continue;
      ctx.save();
      ctx.translate(left+extent/2,top+extent/2);
      ctx.scale(i%2?-1:1,j%2?-1:1);
      ctx.drawImage(galaxy(),-extent/2,-extent/2,extent,extent);
      ctx.restore();
    }
    const cells=[];
    for(const c of map.cells){
      const {x,y}=screen(c);
      if(x<-size||y<-size||x>w+size||y>h+size)continue;
      const known=state.revealed.has(c.key);
      const type=known?(storms.has(c.key)?'storm':c.type):'unknown';
      cells.push({c,x,y,type});
      if(!known){
        hex(ctx,x,y,size,'#100c2a20','#ada6ec28');
        continue;
      }
      const color=type==='blackhole'||type==='storm'?'#381830':
        type==='nebula'?'#26204b':['#0d2038','#0b1b33','#102740','#0c203b'][Math.floor(hash(c.q,c.r,2)*4)];
      hex(ctx,x,y,size,color,'#38617c');
      for(let k=0;k<14;k++){
        const dx=(hash(c.q,c.r,k+31)-.5)*1.42,dy=(hash(c.q,c.r,k+51)-.5)*1.55;
        if(Math.abs(dy)+Math.abs(dx)/unit>.97)continue;
        ctx.fillStyle=k%4?'#8edbf457':'#f7f4ccbe';
        ctx.fillRect(Math.round(x+dx*size),Math.round(y+dy*size),k%6?1:2,1);
      }
    }

    // 只沿已测区的外缘描线。每条边对应一个邻居。
    for(const {c,x,y,type} of cells){
      if(type==='unknown')continue;
      for(let i=0;i<6;i++){
        const [dq,dr]=DIRECTIONS[(6-i)%6];
        if(state.revealed.has(keyOf(c.q+dq,c.r+dr)))continue;
        const [ax,ay]=corners[i],[bx,by]=corners[(i+1)%6];
        ctx.beginPath();ctx.moveTo(x+ax*size,y+ay*size);ctx.lineTo(x+bx*size,y+by*size);
        ctx.strokeStyle='#164961';ctx.lineWidth=4;ctx.stroke();
        ctx.strokeStyle='#6fe7da';ctx.lineWidth=1.5;ctx.stroke();
      }
    }
    const home=screen(state.position);
    hex(ctx,home.x,home.y,size-2,'#186874aa','#68f8db',2);
    if(hover){
      const {x,y}=screen(hover);
      hex(ctx,x,y,size-1,'#afdbfd26','#c1edff',1.5);
    }
    if(focus){
      const {x,y}=screen(focus);
      hex(ctx,x,y,size-2,'#ffc3601c','#ffd187',2.5);
    }
    let prev=home;
    if(transit?.route?.length){
      prev=screen(transit.origin||state.position);
      transit.route.forEach(c=>{
        const point=screen(c);
        ctx.strokeStyle='#79f0dc';ctx.lineWidth=3;ctx.setLineDash([5,3]);
        ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(point.x,point.y);ctx.stroke();ctx.setLineDash([]);
        ctx.fillStyle='#afffed';ctx.fillRect(point.x-3,point.y-3,6,6);prev=point;
      });
    }else{
      route.forEach((c,i)=>{
        const {x,y}=screen(c);
        ctx.strokeStyle=i<steps?'#ffd983':'#fff5d080';ctx.lineWidth=2;
        ctx.setLineDash([4,5]);
        ctx.beginPath();ctx.moveTo(prev.x,prev.y);ctx.lineTo(x,y);ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle=i<steps?'#ffe590':'#a3957f';
        ctx.fillRect(x-3,y-3,6,6);prev={x,y};
      });
    }
    for(const {c,x,y,type} of cells){
      const here=c.q===state.position.q&&c.r===state.position.r;
      if(type==='planet'){
        const big=size>=26;
        drawSprite(ctx,sprite(type,c.planet),x,y-(big?.12*size:0),size*(big?1.08:1.25));
        if(big){
          const text=c.planet.name;
          const font=size>52?16:12;
          ctx.font=font+'px Pixel,monospace';ctx.textAlign='center';ctx.textBaseline='middle';
          const tw=ctx.measureText(text).width+10,bottom=Math.round(y+size*.59);
          ctx.fillStyle=here?'#77f0d7':'#071326';
          ctx.fillRect(Math.round(x-tw/2),bottom-font/2-3,tw,font+6);
          ctx.fillStyle=here?'#13233a':'#f4f3ff';
          ctx.fillText(text,Math.round(x),bottom);
        }
      } else if(type!=='space'&&type!=='unknown'){
        drawSprite(ctx,sprite(type),x,y,size*(type==='relay'?.82:1.1));
      }
    }
    const onPlanet=map.byKey.get(keyOf(state.position.q,state.position.r)).planet;
    let shipX=home.x+(onPlanet?size*.53:0),shipY=home.y-(onPlanet?size*.5:0);
    if(transit?.next){
      const fromCell=transit.arrived?transit.route[transit.arrived-1]:null;
      const from=screen(fromCell||transit.origin||state.position),next=screen(transit.next);
      shipX=Math.round(from.x+(next.x-from.x)*transit.progress);
      shipY=Math.round(from.y+(next.y-from.y)*transit.progress);
      ctx.strokeStyle='#c5fff4';ctx.lineWidth=3;ctx.setLineDash([]);
      ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(shipX,shipY);ctx.stroke();
      hex(ctx,shipX,shipY,size*.5,'#57d3c522','#74f8e5',1);
    }
    drawSprite(ctx,sprite('ship'),shipX,shipY,Math.max(18,size*1.03));
  }
  function schedule(){frame??=requestAnimationFrame(draw);}
  function resize(){
    w=canvas.clientWidth;h=canvas.clientHeight;
    if(!w||!h)return;
    const dpr=window.devicePixelRatio||1;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    base=Math.max(21,Math.min(w/15,h/12.3,75));
    schedule();
  }
  function constrain(){
    const lim=unit*MAP_RADIUS;
    camera.x=clamp(camera.x,-lim,lim);
    const edge=Math.min(1.5*MAP_RADIUS,(lim-Math.abs(camera.x))*unit);
    camera.y=clamp(camera.y,-edge,edge);
  }
  function zoomBy(factor,x=w/2,y=h/2){
    const old=scale();
    zoom=clamp(zoom*factor,.2,2.6);
    camera.x+=(x-w/2)*(1/old-1/scale());
    camera.y+=(y-h/2)*(1/old-1/scale());
    constrain();hover=null;schedule();
  }
  function hit(e){
    const x=(e.offsetX-w/2)/scale()+camera.x,y=(e.offsetY-h/2)/scale()+camera.y;
    const rf=y/1.5,qf=x/unit-rf/2;
    let q=Math.round(qf),r=Math.round(rf),s=Math.round(-qf-rf);
    const dq=Math.abs(q-qf),dr=Math.abs(r-rf),ds=Math.abs(s+qf+rf);
    if(dq>dr&&dq>ds)q=-r-s;
    else if(dr>ds)r=-q-s;
    return map.byKey.get(keyOf(q,r));
  }
  canvas.onwheel=e=>{e.preventDefault();zoomBy(e.deltaY>0?1/1.15:1.15,e.offsetX,e.offsetY);};
  canvas.onpointerdown=e=>{
    if(e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,center:{...camera},moved:false};
  };
  canvas.onpointermove=e=>{
    if(drag){
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!drag.moved&&Math.hypot(dx,dy)<4)return;
      drag.moved=true;
      camera={x:drag.center.x-dx/scale(),y:drag.center.y-dy/scale()};
      constrain();hover=null;schedule();
    }else{
      const cell=hit(e);
      if(cell!==hover){hover=cell;schedule();}
    }
  };
  canvas.onpointerup=e=>{
    if(drag&&!drag.moved)select(hit(e));
    drag=null;
  };
  canvas.onpointerleave=()=>{hover=null;schedule();};
  canvas.onpointercancel=()=>{drag=null;};
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  document.fonts.ready.then(()=>{if(canvas.isConnected)schedule();});
  resize();
  return {
    render(selected,weather,path,count,flight){focus=selected;storms=weather;route=path||[];steps=count;transit=flight;schedule();},
    center(c=state.position,reset=false){camera=xy(c);hover=null;if(reset)zoom=1;schedule();},
    frameRoute(c){
      const a=xy(state.position),b=xy(c);
      const span=Math.hypot(b.x-a.x,b.y-a.y);
      camera=span<10?{x:(a.x+b.x)/2,y:(a.y+b.y)/2}:b;
      if(span<10)zoom=Math.min(zoom,w/(base*(Math.abs(a.x-b.x)+4)),h/(base*(Math.abs(a.y-b.y)+4)));
      hover=null;schedule();
    },
    overview(){camera={x:0,y:0};zoom=Math.min(w/57,h/51)/base;hover=null;schedule();},
    zoomBy,
    dispose(){observer.disconnect();cancelAnimationFrame(frame);}
  };
}
