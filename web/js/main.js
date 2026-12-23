import { startMenu } from './start.js';
import { advanceToMidnight, readClock, settlingSleep } from './game-clock.js';
import { icon } from './ui.js';
import { notificationSettings, connect, notify } from './notifications.js';
import { renderAbout } from './hardware.js';
import { renderMarket } from './market.js';
import { renderChat } from './chat.js';
import { renderBank } from './bank.js';
import { api, appEvents } from './api.js';
import { renderMarketplace } from './marketplace.js';
import { renderEcho } from './echo.js';
import { renderStarmap } from './starmap.js';

const wallpapers = [
  { id:'violet-world', name:'星际彼岸', category:'宇宙' },
  { id:'dusk-lake', name:'落日湖岸', category:'风景' },
  { id:'moon-cats', name:'月亮与猫', category:'猫咪' },
  { id:'pets', name:'毛茸茸的朋友', category:'猫狗' },
  { id:'bear-girl', name:'星间来客', category:'少女' },
];
const storageKey = 'portside.wallpaper.v2';
let current = wallpapers.find(w => w.id === localStorage.getItem(storageKey)) || wallpapers[0];
const wallpaper = document.querySelector('#wallpaper');
const windows = document.querySelector('#windows');
let z = 10;
let sleeping = false;

// Dock 热区覆盖整个屏幕底部，避免依赖 Dock 本体的 hover 状态造成反复收放。
const dockHotZoneHeight = 36;
let dockNear = false;
function updateDockHotZone(event) {
  const near = event.clientY >= window.innerHeight - dockHotZoneHeight;
  if (near === dockNear) return;
  dockNear = near;
  document.body.classList.toggle('dock-near', near);
}
window.addEventListener('pointermove', updateDockHotZone, { passive: true });
window.addEventListener('pointerleave', () => {
  dockNear = false;
  document.body.classList.remove('dock-near');
}, { passive: true });

const background = item => `url("wallpapers/${item.id}.webp")`;
const pad = value => String(value).padStart(2, '0');
wallpaper.style.backgroundImage = background(current);

const clock = document.querySelector('.clock');
let lastLocal, lastClock;
async function syncClock() {
  try {
    const data = await readClock();
    const { local, online } = data;
    if (online && !data.preview) lastClock = data;
    // 连接中断后停留在最后一次同步的时刻。首次离线预览才使用开局时间。
    if (online || !lastLocal) lastLocal = local;
    const [, year, month, day, time] = lastLocal.match(/^星历(\d+)年(\d+)月(\d+)日 (\d\d:\d\d)$/);
    const weekday = new Date(Date.UTC(+year, month - 1, +day)).getUTCDay();
    clock.querySelector('#date').textContent = `${month}月${day}日 周${'日一二三四五六'[weekday]}`;
    clock.querySelector('#time').textContent = time;
    clock.title = online ? lastLocal : `${lastLocal}（离线）`;
    return online;
  } catch {
    clock.title = '时钟未连接';
    return false;
  }
}

let clockTimer;
async function refreshClock() {
  clearTimeout(clockTimer);
  if (document.hidden) return;
  const online = await syncClock();
  clearTimeout(clockTimer);
  clockTimer = setTimeout(refreshClock, online ? 2000 : 8000);
}


function renderSettings(content) {
  content.innerHTML = `
    <div class="settings-layout">
      <aside class="sidebar">
        <div class="side-label">个人设置</div>
        <button class="setting-tab side-active">${icon('picture',16)}桌面壁纸</button>
        <button class="setting-tab">${icon('bell',16)}通知</button>
      </aside>
      <section class="settings-page">
        <div class="page-heading">
          <div><h1>桌面壁纸</h1><p>为你的终端设置壁纸</p></div>
          <span class="count">${pad(wallpapers.length)} <small>张</small></span>
        </div>
        <div class="selected-wall">
          <div class="selected-image"><span class="selected-tag"><i></i> 当前使用</span></div>
          <div class="selected-info">
            <div class="info-index"><b></b> <span>/ ${pad(wallpapers.length)}</span></div>
            <h2 aria-live="polite"></h2>
            <div class="selected-rule"></div>
            <span class="selected-status">✦ 已应用至桌面</span>
          </div>
        </div>
        <div class="collection-heading"><h3>壁纸收藏</h3><small>选择一张，更换桌面</small></div>
        <div class="wall-grid"></div>
      </section>
      <section class="settings-page" hidden></section>
    </div>`;
  const tabs=content.querySelectorAll('.setting-tab'),pages=content.querySelectorAll('.settings-page');
  notificationSettings(pages[1]);
  tabs.forEach((tab,i)=>tab.onclick=()=>{
    tabs.forEach((b,j)=>{b.classList.toggle('side-active',i===j);pages[j].hidden=i!==j;});
  });
  const grid = content.querySelector('.wall-grid');
  // 保留滚动容器、卡片和键盘焦点，只切换当前壁纸相关的元素。
  function updatePreview() {
    content.querySelector('.selected-image').style.backgroundImage = background(current);
    content.querySelector('.info-index b').textContent = pad(wallpapers.indexOf(current) + 1);
    content.querySelector('.selected-info h2').textContent = current.name;
    for (const card of grid.children) {
      const selected = card.dataset.id === current.id;
      card.classList.toggle('selected', selected);
      card.setAttribute('aria-pressed', String(selected));
    }
  }
  wallpapers.forEach((wp, index) => {
    const b = document.createElement('button');
    b.className = 'wall-card';
    b.dataset.id = wp.id;
    b.setAttribute('aria-label', `使用壁纸 ${wp.name}`);
    b.innerHTML = `
      <span class="wall-thumb" style='background-image:${background(wp)}'>
        <span class="wall-number">${pad(index+1)}</span><span class="wall-check">✓</span>
      </span>
      <span class="wall-title">${wp.name}</span><span class="wall-sub">${wp.category}</span>`;
    b.addEventListener('click', () => {
      if(current===wp)return;
      current = wp;
      notify('settings','已更换壁纸  '+wp.name);
      wallpaper.style.backgroundImage = background(wp);
      updatePreview();
      localStorage.setItem(storageKey, wp.id);
    });
    grid.append(b);
  });
  updatePreview();
}

const actions = {
  min: ['最小化', 'M2 8H14'],
  max: ['最大化', 'M3 3H13V13H3Z'],
  close: ['关闭', 'M3 3L13 13M13 3L3 13'],
};
function windowButton(kind) {
  const [name, path] = actions[kind];
  return `<button data-action="${kind}" aria-label="${name}">
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <path d="${path}"/>
    </svg>
  </button>`;
}

const appDefinitions = {
  settings:{name:'设置',render:renderSettings}, about:{name:'关于本机',render:renderAbout},
  bank:{name:'信宝',render:renderBank},
  starmap:{name:'星图',render:renderStarmap},
  store:{name:'应用市场',render:renderMarket}, xingxun:{name:'星讯',render:renderChat},
  echo:{name:'回声',render:renderEcho}, market:{name:'星际集市',render:renderMarketplace},
};
function openWindow(id, selection) {
  const app=appDefinitions[id]; if(!app)return;
  let el = windows.querySelector(`[data-window="${id}"]`);
  if (el) { el.hidden = false; focusWindow(el); el.controller?.resume?.(); if(selection)el.controller?.select?.(selection); syncDock(); return; }
  el = document.createElement('section');
  el.className = `window ${id}-window`;
  el.dataset.window = id;
  const controls = id === 'about' ? ['close'] : ['min', 'max', 'close'];
  el.innerHTML = `
    <header class="window-bar">
      <div class="window-title">
        <b>${app.name}</b>
      </div>
      <div class="window-actions">${controls.map(windowButton).join('')}</div>
    </header>
    <div class="window-content"></div>`;
  windows.append(el); el.controller=app.render(el.querySelector('.window-content'),{open:openWindow}); if(selection)el.controller?.select?.(selection);
  el.addEventListener('pointerdown', () => focusWindow(el));
  el.querySelector('[data-action="close"]').addEventListener('click', () => { el.controller?.dispose?.(); el.remove(); syncDock(); });
  el.querySelector('[data-action="min"]')?.addEventListener('click', () => { el.hidden=true; syncDock(); });
  el.querySelector('[data-action="max"]')?.addEventListener('click', () => el.classList.toggle('maximized'));
  makeDraggable(el); focusWindow(el); syncDock();
}
function focusWindow(el) { el.style.zIndex=++z; document.querySelectorAll('.window').forEach(w=>w.classList.toggle('active',w===el)); }
function syncDock() { for(const button of document.querySelectorAll('[data-app]'))button.classList.toggle('running',!!windows.querySelector(`[data-window="${button.dataset.app}"]`)); }
function makeDraggable(el) {
  const bar = el.querySelector('.window-bar');
  bar.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || e.button !== 0 || el.classList.contains('maximized')) return;
    const rect = el.getBoundingClientRect(); const desktop = document.querySelector('#desktop').getBoundingClientRect();
    const startX=e.clientX, startY=e.clientY, left=rect.left-desktop.left, top=rect.top-desktop.top;
    el.style.transform='none'; el.style.left=`${left}px`; el.style.top=`${top}px`; bar.setPointerCapture(e.pointerId);
    const move = ev => { el.style.left=`${Math.max(40-rect.width,Math.min(desktop.width-40,left+ev.clientX-startX))}px`; el.style.top=`${Math.max(0,Math.min(desktop.height-40,top+ev.clientY-startY))}px`; };
    const end = () => {bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',end);bar.removeEventListener('pointercancel',end);};
    bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end);
  });
}
document.querySelectorAll('[data-app]').forEach(button=>button.addEventListener('click',()=>button.dataset.app==='sleep'?openSleep():openWindow(button.dataset.app)));
document.querySelector('#about-button').addEventListener('click',()=>openWindow('about'));

async function openSleep() {
  if (sleeping) return;
  if (settlingSleep()) {
    notify('settings','正在结算上一次睡眠，请稍后再试。',{title:'睡眠'});
    return;
  }
  sleeping=true;
  const screen=document.createElement('dialog');
  screen.className='sleep-screen';
  screen.setAttribute('aria-label','正在睡眠，时间推进至次日零点');
  screen.addEventListener('cancel',event=>event.preventDefault());
  screen.innerHTML='<div class="sleep-clock"><span></span>:<span></span></div>';
  const [hours,minutes]=screen.querySelectorAll('span');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function roll(field,value) {
    const old=field.lastElementChild;
    if (old?.textContent===value) return;
    const next=document.createElement('b');
    next.textContent=value;
    field.append(next);
    if (!old) return;
    if (reduced) { old.remove(); return; }
    const timing={duration:140,easing:'ease-out'};
    old.animate({transform:['translateY(0)','translateY(-100%)']},timing).onfinish=()=>old.remove();
    next.animate({transform:['translateY(100%)','translateY(0)']},timing);
  }
  document.body.append(screen);
  screen.showModal();
  try {
    const [hour,minute]=lastClock.local.slice(-5).split(':').map(Number);
    const from=hour*60+minute;
    const display=total=>{
      roll(hours,pad(Math.floor(total/60)%24));
      roll(minutes,pad(total%60));
    };
    display(from);
    let failed=false;
    advanceToMidnight(lastClock).catch(()=>{
      failed=true;
      notify('settings','星历同步失败，已重新读取存档时间。',{title:'睡眠'});
    });
    // 只按动画时长滚动，最后一帧也不等后台推演。
    const steps=reduced?1:Math.min(28,1440-from);
    const start=performance.now();
    for(let i=1;i<=steps&&!failed;i++){
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+175*i-performance.now())));
      if(failed||i===steps||performance.now()-start>=steps*175)break;
      const progress=1-(1-i/(steps-1))**1.4;
      display(Math.floor(from+(1439-from)*progress));
    }
    if(!failed){
      display(1440);
      await new Promise(resolve=>setTimeout(resolve,reduced?120:450));
    }
  } catch {
    notify('settings','无法进入睡眠，请检查星网连接。',{title:'睡眠'});
  } finally {
    screen.close();
    screen.remove();
    sleeping=false;
  }
}

startMenu(state=>{
  lastClock={local:state.nowText, now:state.now};
  appEvents.addEventListener('clockchange',refreshClock);
  document.addEventListener('visibilitychange', refreshClock);
  refreshClock();
  syncInstalledApps();
  appEvents.addEventListener('installed',syncInstalledApps);
  connect((source,target)=>{
    openWindow(source,source==='store'?target:target);
  },id=>windows.querySelector('.xingxun-window.active:not([hidden])')?.controller?.viewing(id));
  if(!state.onboarding.done)openWindow('xingxun',state.assistant.id);
});

async function syncInstalledApps() {
  try {
    const apps=await api('/apps');
    const dock=document.querySelector('.dock');
    const dockApps=[
      {id:'bank',name:'信宝',icon:'app-bank.png'},
      {id:'market',name:'星际集市',icon:'app-market.png'},
      {id:'starmap',name:'星图',icon:'app-starmap.png'},
    ];
    for(const item of dockApps) {
      const app=apps.find(a=>a.id===item.id);
      if(!app?.installed||dock.querySelector(`[data-app="${item.id}"]`))continue;
      const button=document.createElement('button');
      button.className='dock-app';button.dataset.app=item.id;button.setAttribute('aria-label',item.name);
      button.innerHTML=`<img class="app-icon" src="art/${item.icon}" alt="" draggable="false" width="56" height="56"><span class="dock-tooltip" role="tooltip">${item.name}</span><span class="dock-indicator" aria-hidden="true"></span>`;
      button.onclick=()=>openWindow(item.id);
      dock.insertBefore(button,document.querySelector('#settings-button'));
      syncDock();
    }
  } catch { /* 下一次安装事件时重试，不影响桌面。 */ }
}
