import {saveKey,appEvents} from './api.js';
import {readClock} from './game-clock.js';
import {createMap,createState,keyOf,serializeState,anomalies,routeTo,beginTransit,cancelTransit,transitStatus,updateTransit,formatMinutes,GAME_EPOCH,MINUTE} from './starmap-data.js';
import {createView} from './starmap-view.js';
import {sprite,galaxy} from './starmap-art.js';

const symbols={
  plus:'M7 2h2v5h5v2H9v5H7V9H2V7h5z',
  minus:'M2 7h12v2H2z',
  locate:'M7 0h2v4H7zM7 12h2v4H7zM0 7h4v2H0zM12 7h4v2h-4zM6 6h4v4H6zM3 3h3v1H4v2H3zM10 3h3v3h-1V4h-2zM3 10h1v2h2v1H3zM12 10h1v3h-3v-1h2z',
  all:'M1 1h5v2H3v3H1zM10 1h5v5h-2V3h-3zM1 10h2v3h3v2H1zM13 10h2v5h-5v-2h3zM7 5h2v2h2v2H9v2H7V9H5V7h2z',
  close:'M2 2h2v2H2zM4 4h2v2H4zM6 6h4v4H6zM10 10h2v2h-2zM12 12h2v2h-2zM12 2h2v2h-2zM10 4h2v2h-2zM4 10h2v2H4zM2 12h2v2H2z',
  star:'M7 0h2v4h1v2h2v1h4v2h-4v1h-2v2H9v4H7v-4H6v-2H4V9H0V7h4V6h2V4h1zM2 2h2v2H2zM12 12h2v2h-2z'
};
const icon=name=>`<svg width="16" height="16" aria-hidden="true" viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path d="${symbols[name]}"/></svg>`;
const tool=(id,label)=>`<button data-tool="${id}" aria-label="${label}" title="${label}">${icon(id)}</button>`;
const terrain={
  unknown:['未知星域','星云遮住了这里。靠近至 3 格内即可揭示地形。'],
  blackhole:['黑洞','引力过强，无法进入。选择另一侧的目标，导航会自动绕行。'],
  storm:['离子风暴','电磁干扰阻断了这条航道。可以绕行，或等气象随世界时钟自然变化。'],
  space:['深空','航路畅通，可以在此停留，探测周围的星域。'],
  relay:['中继站','信标正在广播航路坐标，可作为途中停靠点。'],
  nebula:['星云','尘埃遮挡视野，飞船依靠导航信标穿越星云。'],
  asteroids:['小行星带','碎石密集，飞船需要调整姿态避开岩块。']
};

export function renderStarmap(content){
  const map=createMap(),key=saveKey('starmap.v1');
  let raw;
  try{raw=JSON.parse(localStorage.getItem(key));}catch{/* 损坏的本地进度从新港开始。 */}
  const state=createState(map,raw);
  let beforeSleep=null, disposed=false;
  let selected=state.inTransit?map.byKey.get(keyOf(state.inTransit.route.at(-1).q,state.inTransit.route.at(-1).r)):undefined,storms=anomalies(map,state),path,steps=1,timer,clockTimer,clockText='正在同步星历',clockNow=null;
  content.innerHTML=`<main class="sm-app">
    <section class="sm-chart">
      <canvas class="sm-map" aria-label="星图，左键选中格子，拖动平移，滚轮缩放"></canvas>
      <header class="sm-status">${icon('star')}<div><strong></strong><small></small></div></header>
      <div class="sm-tools">${tool('all','银河全景')}${tool('locate','回到飞船')}${tool('minus','缩小')}${tool('plus','放大')}</div>
      <div class="sm-tip">左键选点　拖动平移　滚轮缩放</div>
      <div class="sm-clock" title="当前存档的当地世界时间"></div>
      <div class="sm-note" role="status" hidden></div>
    </section>
    <aside class="sm-side" aria-label="星域详情" hidden></aside>
  </main>`;
  const get=s=>content.querySelector(s),side=get('.sm-side'),note=get('.sm-note');
  const view=createView(get('.sm-map'),map,state,select);
  const home=()=>map.byKey.get(keyOf(state.position.q,state.position.r));
  function info(c){
    if(!state.revealed.has(c.key))return 'unknown';
    return storms.has(c.key)?'storm':c.type;
  }
  function select(cell){
    selected=cell;
    path=cell?routeTo(map,state,cell):null;
    steps=Math.min(3,path?.length||1);
    if(cell)view.frameRoute(cell);
    update();
  }
  function feedback(message){
    clearTimeout(timer);
    note.textContent=message;note.hidden=false;
    timer=setTimeout(()=>note.hidden=true,3200);
  }
  async function syncClock(){
    if(document.hidden)return;
    try{
      const data=await readClock();
      if(disposed)return;
      if(data.local)clockText=data.local;
      if(data.online&&Number.isFinite(data.now)){
        // 睡眠动画结束后先展示零点的航行位置，结算确认后再写入探索进度。
        if(data.preview&&!beforeSleep)beforeSleep={state:structuredClone(state),target:data.now};
        if(!data.preview&&beforeSleep){
          if(data.now<beforeSleep.target)Object.assign(state,beforeSleep.state);
          beforeSleep=null;
        }
        clockNow=data.now;
        state.elapsed=Math.max(0,Math.floor((data.now-GAME_EPOCH)/MINUTE));
        storms=anomalies(map,state);
        const result=updateTransit(map,state,clockNow,storms);
        if(result.arrived)feedback(result.complete?'航行完成，已抵达目的地。':`已抵达航点，继续前往下一格。`);
        if(result.blocked)feedback(`航路受阻，飞船停在最近航点。${result.blocked.type==='blackhole'?'前方发现黑洞。':'前方出现离子风暴。'}`);
        if(selected)path=routeTo(map,state,selected);
        if(!data.preview)try{localStorage.setItem(key,serializeState(state));}catch{/* 星历仍取自服务端。 */}
      }
      update();
    }catch{/* 星网未连接时保留最近一次星历。 */}
  }
  function navigation(){
    if(state.inTransit)return '<div class="sm-here">航行进行中，请在上方状态面板查看进度。</div>';
    if(selected===home())return '<div class="sm-here">飞船当前位置</div>';
    if(!path)return '<div class="sm-blocked">当前没有可用航线</div>';
    const cost=path.slice(0,steps).reduce((sum,c)=>sum+c.minutes,0);
    return `<div class="sm-line">航线共 ${path.length} 格<span>本次预计 ${formatMinutes(cost)}</span></div>
      <div class="sm-steps">${[1,2,3].map(n=>`<button data-step="${n}" aria-pressed="${n===steps}" ${n>path.length?'disabled':''}>${n} 格</button>`).join('')}</div>
      <button data-tool="go" class="sm-go">启航</button>`;
  }
  function details(){
    if(state.inTransit){
      const flight=transitStatus(state,clockNow??state.inTransit.departAt),next=flight?.next&&map.byKey.get(keyOf(flight.next.q,flight.next.r));
      const destination=map.byKey.get(keyOf(state.inTransit.route.at(-1).q,state.inTransit.route.at(-1).r));
      const from=home();
      side.innerHTML=`<div class="sm-heading"><span>星际航行　FLIGHT STATUS</span>${tool('close','关闭详情')}</div>
        <div class="sm-scroll sm-flight-scroll">
          <section class="sm-flight-card">
            <div class="sm-flight-signal"><i></i><span>飞船正在前进</span><b>● LIVE</b></div>
            <div class="sm-flight-route"><div><small>出发航点</small><strong>${from.planet?.name||'深空航点'}</strong><span>${from.q}, ${from.r}</span></div><div class="sm-flight-arrow">▶</div><div><small>计划目的地</small><strong>${destination?.planet?.name||'深空航点'}</strong><span>${destination?.q}, ${destination?.r}</span></div></div>
            <div class="sm-flight-progress-head"><span>当前航段</span><b>${state.inTransit.arrived+1} / ${state.inTransit.route.length}</b></div>
            <div class="sm-flight-track"><i style="width:${Math.round((flight?.progress||0)*100)}%"></i></div>
            <div class="sm-flight-progress-foot"><span>${next?.planet?.name||'深空航点'}　${next?.q}, ${next?.r}</span><b>${Math.round((flight?.progress||0)*100)}%</b></div>
            <div class="sm-flight-eta"><div><small>本段预计耗时</small><strong>${formatMinutes(flight?.next?.minutes||0)}</strong></div><div><small>抵达预计剩余</small><strong>${formatMinutes(flight?.remaining||0)}</strong></div></div>
            <p class="sm-flight-note">每格需要 24 个游戏小时。睡眠期间飞船继续航行，关闭星图也不会中断航程。</p>
            <button class="sm-cancel" data-tool="cancel">取消航行并停靠最近航点</button>
          </section>
        </div>`;
      return;
    }
    const type=info(selected),p=type==='planet'?selected.planet:null;
    const [title,description]=p?[p.name,p.summary]:terrain[type];
    side.innerHTML=`<div class="sm-heading"><span>${p?'星球档案':'航道信息'}　${selected.q}, ${selected.r}</span>${tool('close','关闭详情')}</div>
      <div class="sm-scroll">
        <div class="sm-hero"><canvas width="300" height="122"></canvas></div>
        <div class="sm-copy">
          <h2>${title}<small>${p?.type||''}</small></h2>
          ${p?'':`<p>${description}</p>`}
          ${p?`<div class="sm-facts"><span>均温<b>${p.temperature}°C</b></span><span>重力<b>${p.gravity} g</b></span><span>人口<b>${p.population}</b></span></div>
          <h3>居住条件</h3><p>${p.habitat}</p>
          <h3>出产资源</h3><div class="sm-resources">${p.resources.map(r=>`<span>${r}</span>`).join('')}</div>
          <p>${description}</p><div class="sm-line">${p.industry}<span>风险　${p.risk}</span></div>`:
          type==='unknown'||type==='blackhole'||type==='storm'?'':`<div class="sm-line">进入耗时<span>${formatMinutes(selected.minutes)}</span></div>`}
        </div>
      </div><footer>${navigation()}</footer>`;
    const c=get('.sm-hero canvas').getContext('2d');
    c.imageSmoothingEnabled=false;
    c.drawImage(galaxy(),270,290,300,122,0,0,300,122);
    if(!['space','unknown'].includes(type)){
      const image=sprite(type,p),height=p?110:78,width=Math.round(height*image.width/image.height);
      c.drawImage(image,Math.round(150-width/2),61-height/2,width,height);
    }
  }
  function update(){
    const c=home();
    const flight=state.inTransit&&clockNow!==null?transitStatus(state,clockNow):null;
    const underway=flight?Math.floor(Math.max(0,clockNow-flight.segmentStart)/MINUTE):0;
    get('.sm-status strong').textContent=(c.planet?.name||'航行中')+'　'+c.q+', '+c.r;
    get('.sm-status small').textContent='已探索 '+state.revealed.size+' / '+map.cells.length+' 格';
    get('.sm-clock').innerHTML='<span>世界时钟　'+clockText+'</span><span>航行累计　'+formatMinutes(state.flightMinutes+underway)+'</span>';
    side.hidden=!selected;
    if(selected)details();
    view.render(selected,storms,path,steps,flight);
  }
  get('.sm-app').onclick=async e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.step){
      steps=Number(b.dataset.step);
      get('.sm-side footer').innerHTML=navigation();
      view.render(selected,storms,path,steps);
      return;
    }
    switch(b.dataset.tool){
      case 'close':select(null);break;
      case 'locate':select(null);view.center(state.position,true);break;
      case 'all':select(null);view.overview();break;
      case 'plus':view.zoomBy(1.25);break;
      case 'minus':view.zoomBy(.8);break;
      case 'go':{
        if(clockNow===null){feedback('正在同步世界时钟，请稍后再启航。');break;}
        const itinerary=path?.slice(0,steps)||[];
        if(!itinerary.length){feedback('当前没有可用航线。');break;}
        try{beginTransit(state,itinerary,clockNow);path=null;view.center(state.position);localStorage.setItem(key,serializeState(state));update();feedback(`航行开始，预计 ${formatMinutes(itinerary.reduce((sum,c)=>sum+c.minutes,0))} 后抵达。`);}
        catch(error){feedback(error.message);}
        break;
      }
      case 'cancel':{
        cancelTransit(state,clockNow);
        try{localStorage.setItem(key,serializeState(state));}catch{/* 保留当前会话状态。 */}
        selected=home();path=null;view.center(state.position);update();feedback('航行已取消，飞船停在最近抵达的航点。');
        break;
      }
    }
  };
  update();
  syncClock();
  clockTimer=setInterval(syncClock,1000);
  appEvents.addEventListener('clockchange',syncClock);
  document.addEventListener('visibilitychange',syncClock);
  return {dispose(){disposed=true;clearTimeout(timer);clearInterval(clockTimer);appEvents.removeEventListener('clockchange',syncClock);document.removeEventListener('visibilitychange',syncClock);view.dispose();}};
}
