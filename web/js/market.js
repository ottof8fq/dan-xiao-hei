import { api, installedChanged } from './api.js';
import { esc, icon, notice } from './ui.js';
const catalog = {
  xingxun:{developer:'星讯通讯',category:'社交',version:'1.0',intro:'在星网另一端，找到想说话的人。支持私聊、群聊和像素表情，保留每一次送达与已读。',ready:true},
  echo:{developer:'回声社区',category:'社交',version:'2.4',intro:'看看航道上的新鲜事，分享自己的日常，也认识一些新朋友。'},
  times:{developer:'星网时报',category:'资讯',version:'3.2',intro:'每天一份来自星网的报纸。航运、港口和各地正在发生的事，都在这里。'},
  bank:{ready:true,developer:'信宝科技',category:'财务',version:'1.6',intro:'管理信用点、查看收支，随时核对每一笔转账。'},
  starmap:{developer:'航路制图室',category:'导航',version:'1.3',intro:'查阅公开航道和星系资料，查看不同星系的当地时间。'},
  market:{ready:true,developer:'集市服务社',category:'交易',version:'1.0',intro:'寻找零件、补给和二手好物，也给闲置物品找一个新主人。'},
};
export function renderMarket(content, {open}) {
  content.innerHTML=`<section class="market-shell"><header class="market-toolbar"><label class="market-search">${icon('search')}<input type="search" placeholder="搜索应用" aria-label="搜索应用" autocomplete="off"></label><button class="icon-button market-reload" aria-label="刷新">${icon('retry')}</button></header><div class="market-body"><div class="market-list" aria-label="应用列表"></div><aside class="market-detail" hidden></aside></div><div class="market-error" role="status"></div></section>`;
  const shell=content.querySelector('.market-shell'),list=shell.querySelector('.market-list'),detail=shell.querySelector('.market-detail'),search=shell.querySelector('input'),error=shell.querySelector('.market-error');
  let apps=[],selected=null,alive=true,busy=false;
  const meta=a=>catalog[a.id]??{developer:'独立开发商',category:'工具',version:'1.0',intro:a.what};
  function drawList(){
    const query=search.value.trim();
    const visible=apps.filter(a=>`${a.name}${meta(a).category}${meta(a).developer}`.includes(query));
    list.innerHTML=visible.length?visible.map(a=>`<button class="market-card ${selected===a.id?'selected':''}" data-id="${esc(a.id)}" aria-label="查看${esc(a.name)}" aria-pressed="${selected===a.id}"><img src="art/app-${esc(a.id)}.png" alt=""><span class="market-card-name">${esc(a.name)}</span><span class="market-card-state" aria-label="${a.installed?'已安装':'查看详情'}">${icon(a.installed?'check':'plus',17)}</span></button>`).join(''):'<div class="market-empty">没有找到应用</div>';
    list.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{selected=b.dataset.id;drawList();drawDetail();});
  }
  function drawDetail(){
    const a=apps.find(a=>a.id===selected);detail.hidden=!a;shell.classList.toggle('has-detail',!!a);if(!a)return;
    const m=meta(a);
    detail.innerHTML=`<button class="icon-button detail-close" aria-label="关闭详情">${icon('close')}</button><img class="market-detail-icon" src="art/app-${esc(a.id)}.png" alt=""><h1>${esc(a.name)}</h1><div class="market-developer">${esc(m.developer)}</div><button class="market-install" ${!a.available||(a.installed&&!m.ready)||busy?'disabled':''}>${busy?'安装中':!a.available?'未上架':a.installed?(m.ready?'打开':'已安装'):'安装'}</button><div class="market-facts"><span>${esc(m.category)}</span><span>${esc(m.version)}</span><span>免费</span></div><h2>介绍</h2><p>${esc(m.intro)}</p>`;
    detail.querySelector('.detail-close').onclick=()=>{selected=null;detail.hidden=true;shell.classList.remove('has-detail');drawList();};
    detail.querySelector('.market-install').onclick=async()=>{
      if(a.installed){if(m.ready)open(a.id);return;}
      busy=true;drawDetail();
      try{await api(`/apps/${encodeURIComponent(a.id)}/install`,{});a.installed=true;installedChanged();}
      catch(e){notice(shell,e.message);}finally{busy=false;if(alive){drawList();drawDetail();}}
    };
  }
  async function load(){error.textContent='';shell.classList.add('loading');try{apps=await api('/apps');if(!alive)return;drawList();drawDetail();}catch(e){if(alive){error.textContent=e.message;list.innerHTML='';}}finally{shell.classList.remove('loading');}}
  search.oninput=()=>{selected=null;drawDetail();drawList();};shell.querySelector('.market-reload').onclick=load;load();
  return {dispose(){alive=false;},select(id){search.value='';selected=id;if(apps.length){drawList();drawDetail();}}};
}
