import { api, appEvents, saveKey } from './api.js';
import { icon, esc } from './ui.js';

const DAY=86400000;
const periods=[['day','日'],['week','周'],['month','月'],['year','年']];
export const credits=value=>Math.round(value).toLocaleString('en-US');
export function curveSeries(timeline,period,offset=0) {
  const {now,openedAt,opening,changes}=timeline;
  const local=new Date(now+offset*3600000);
  let start;
  if(period==='day')start=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-offset*3600000;
  else if(period==='week')start=now-7*DAY;
  else if(period==='month'){const date=new Date(now);const day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()-1);const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();date.setUTCDate(Math.min(day,last));start=+date;}
  else {const date=new Date(now);const month=date.getUTCMonth();date.setUTCFullYear(date.getUTCFullYear()-1);if(date.getUTCMonth()!==month)date.setUTCDate(0);start=+date;}
  start=Math.max(start,openedAt,timeline.since);
  let value=opening;
  const rows=[];
  for(const change of changes){if(change.t<=start)value+=change.delta;else rows.push(change);}
  const points=[{t:start,value}];
  for(const row of rows){value+=row.delta;points.push({t:row.t,value});}
  points.push({t:now,value});
  return points;
}
export function curveGeometry(points) {
  const values=points.map(p=>p.value),min=Math.min(...values),max=Math.max(...values);
  const margin=Math.max((max-min)*.22,Math.abs(max)*.025,10),lo=min-margin,hi=max+margin;
  const span=points.at(-1).t-points[0].t;
  const coordinates=points.map((p,i)=>({...p,x:Math.round((20+(span?(p.t-points[0].t)/span:i/(points.length-1))*312)/2)*2,y:Math.round((174-(p.value-lo)/(hi-lo)*124)/2)*2}));
  const path=coordinates.map((p,i)=>i?`H${p.x}V${p.y}`:`M${p.x} ${p.y}`).join('');
  return {coordinates,path,area:path+'V202H20Z'};
}
function dateText(t,offset,withTime=false){const d=new Date(t+offset*3600000);return withTime?`${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`:`${d.getUTCMonth()+1}/${d.getUTCDate()}`;}

// 独立于内容区，打开明细或刷新账户时也能切换主题。
function installTheme(frame) {
  const key=saveKey('xinbao.theme');
  const toggle=document.createElement('button');
  toggle.className='xb-theme';
  frame.querySelector('.window-actions').prepend(toggle);
  function apply(dark) {
    frame.classList.toggle('xb-dark',dark);
    toggle.title=dark?'切换到浅色模式':'切换到深色模式';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.innerHTML=icon(dark?'sun':'moon',16);
  }
  let dark=false;
  try { dark=localStorage.getItem(key)==='dark'; } catch {}
  apply(dark);
  toggle.onclick=()=>{
    dark=!dark;
    apply(dark);
    try { localStorage.setItem(key,dark?'dark':'light'); } catch {}
  };
}

export function renderBank(content) {
  installTheme(content.closest('.bank-window'));
  content.innerHTML=`<section class="xinbao"><div class="xb-state" role="status">${icon('retry',20)}</div></section>`;
  const shell=content.firstElementChild;
  let alive=true,data,state,period='day',sheet=false,loading=false,points=[],coordinates=[];
  function updateBalance() {
    const amount=credits(data.balance);
    const number=shell.querySelector('.xb-balance strong');
    number.style.setProperty('--digits',amount.length);
    if(number.textContent!==amount)number.textContent=amount;
  }
  function draw() {
    shell.innerHTML=`
      <div class="xb-home">
        <img class="xb-emblem" src="art/xinbao.png" alt="" draggable="false">
        <section class="xb-balance" aria-label="信用点余额">
          <strong aria-live="polite"></strong>
          <svg class="xb-unit" viewBox="0 0 16 18" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true">
            <path d="M7 0h2v2h3v2h2v2h-3V5H6v1H5v6h1v1h5v-1h3v2h-2v2H9v2H7v-2H5v-1H3v-2H2V5h1V3h2V2h2Z M7 8h9v2H7Z"/>
          </svg>
        </section>
        <div class="xb-actions">
          <button class="xb-transfer" aria-disabled="true">${icon('transfer',24)}<span>转账</span></button>
          <button class="xb-history">${icon('receipt',24)}<span>明细</span></button>
        </div>
        <section class="xb-chart">
          <div class="xb-periods" role="group" aria-label="时间范围">
            ${periods.map(([id,label])=>`<button data-period="${id}" aria-pressed="${id===period}">${label}</button>`).join('')}
          </div>
          <div class="xb-plot" tabindex="0" role="group" aria-label="余额变化，可用左右方向键查看">
            <svg viewBox="0 0 352 216" preserveAspectRatio="none" role="img" aria-label="余额变化曲线" shape-rendering="crispEdges">
              <defs>
                <linearGradient id="xb-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop stop-color="#67f7c5" stop-opacity=".25"/>
                  <stop offset="1" stop-color="#67f7c5" stop-opacity="0"/>
                </linearGradient>
              </defs>
              <path class="xb-grid" d="M20 50H332M20 112H332M20 174H332M20 22V202M98 22V202M176 22V202M254 22V202M332 22V202"/>
              <path class="xb-area"/><path class="xb-glow"/><path class="xb-line"/>
              <rect class="xb-end" width="6" height="6"/>
              <g class="xb-crosshair" visibility="hidden"><path/><rect width="6" height="6"/></g>
            </svg>
            <output class="xb-tooltip" hidden></output>
          </div>
          <div class="xb-axis"><time></time><time></time></div>
        </section>
        <div class="xb-error" role="status"></div>
      </div>
      <section class="xb-sheet" hidden></section>`;
    updateBalance();
    shell.querySelector('.xb-history').onclick=openHistory;
    shell.querySelector('.xb-transfer').onclick=()=>{const b=shell.querySelector('.xb-transfer');b.classList.add('xb-unavailable');setTimeout(()=>b.classList.remove('xb-unavailable'),1800);};
    shell.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{period=b.dataset.period;drawCurve();});
    const plot=shell.querySelector('.xb-plot');
    let cursor=0;
    function select(index){cursor=index;showPoint(coordinates[index]);}
    plot.onpointermove=e=>{const box=plot.getBoundingClientRect(),x=(e.clientX-box.left)/box.width*352;let index=0;for(let i=0;i<coordinates.length;i++){if(coordinates[i].x<=x)index=i;}select(index);};
    plot.onpointerleave=hidePoint;
    plot.onblur=hidePoint;
    plot.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();select(e.key==='Home'?0:e.key==='End'?coordinates.length-1:Math.max(0,Math.min(coordinates.length-1,cursor+(e.key==='ArrowRight'?1:-1))));};
    drawCurve();
  }
  function hidePoint(){shell.querySelector('.xb-crosshair')?.setAttribute('visibility','hidden');const tip=shell.querySelector('.xb-tooltip');if(tip)tip.hidden=true;}
  function showPoint(p){
    const cross=shell.querySelector('.xb-crosshair');cross.setAttribute('visibility','visible');cross.querySelector('path').setAttribute('d',`M${p.x} 32V202`);cross.querySelector('rect').setAttribute('x',p.x-3);cross.querySelector('rect').setAttribute('y',p.y-3);
    const tip=shell.querySelector('.xb-tooltip');tip.hidden=false;tip.style.left=`${Math.max(19,Math.min(81,p.x/352*100))}%`;tip.innerHTML=`<span>${dateText(p.t,state.timeOffsetHours)} ${dateText(p.t,state.timeOffsetHours,true)}</span><strong>${credits(p.value)}</strong>`;
  }
  function drawCurve(){
    points=curveSeries(data.timeline,period,state.timeOffsetHours);
    const g=curveGeometry(points);coordinates=g.coordinates;
    shell.querySelector('.xb-line').setAttribute('d',g.path);shell.querySelector('.xb-glow').setAttribute('d',g.path);shell.querySelector('.xb-area').setAttribute('d',g.area);
    const end=coordinates.at(-1);shell.querySelector('.xb-end').setAttribute('x',end.x-3);shell.querySelector('.xb-end').setAttribute('y',end.y-3);
    shell.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===period)));
    const times=shell.querySelectorAll('.xb-axis time');times[0].textContent=dateText(points[0].t,state.timeOffsetHours,period==='day');times[1].textContent=dateText(points.at(-1).t,state.timeOffsetHours,period==='day');hidePoint();
  }
  function openHistory(){
    sheet=true;const panel=shell.querySelector('.xb-sheet');panel.hidden=false;shell.querySelector('.xb-home').inert=true;
    panel.innerHTML=`<header><h2>明细</h2><button aria-label="关闭明细">${icon('close')}</button></header><div class="xb-records">${data.history.map(row=>{const incoming=row.to_id===state.player.id;return `<article><span class="xb-record-icon">${icon(incoming?'download':'arrow',18)}</span><div><strong>${esc(row.reason)}</strong><time>${dateText(row.t,state.timeOffsetHours)} ${dateText(row.t,state.timeOffsetHours,true)}</time></div><b class="${incoming?'incoming':''}">${incoming?'+':'−'}${credits(row.amount)}</b></article>`;}).join('')||'<div class="xb-empty">暂无明细</div>'}</div>`;
    const close=panel.querySelector('button');close.onclick=closeHistory;close.focus();
  }
  function closeHistory(){sheet=false;shell.querySelector('.xb-sheet').hidden=true;shell.querySelector('.xb-home').inert=false;shell.querySelector('.xb-history').focus();}
  shell.onkeydown=e=>{if(e.key==='Escape'&&sheet){e.stopPropagation();closeHistory();}};
  async function load(){
    if(loading||!alive)return;loading=true;
    try{[data,state]=await Promise.all([api('/bank'),api('/state')]);if(!alive)return;if(!shell.querySelector('.xb-home'))draw();else if(!sheet){updateBalance();shell.querySelector('.xb-error').textContent='';drawCurve();}}
    catch(e){if(!alive)return;const error=shell.querySelector('.xb-error');if(error)error.textContent='暂未同步';else{shell.innerHTML=`<div class="xb-state" role="status"><span>${esc(e.message)}</span><button aria-label="重试">${icon('retry')}</button></div>`;shell.querySelector('button').onclick=load;}}
    finally{loading=false;}
  }
  appEvents.addEventListener('update',load);load();const timer=setInterval(()=>{if(!document.hidden&&!content.closest('.window')?.hidden)load();},15000);
  return {resume:load,dispose(){alive=false;clearInterval(timer);appEvents.removeEventListener('update',load);}};
}
