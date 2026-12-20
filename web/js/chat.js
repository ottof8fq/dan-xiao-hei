import { muted } from './notifications.js';
import { socialPanel } from './social.js';
import { api, appEvents, saveKey } from './api.js';
import { esc, clean, icon, avatar, notice, STICKERS } from './ui.js';
const statusText={sending:'发送中',delivered:'未读',read:'已读',unread:''};
export function renderChat(content,{open}) {
  content.innerHTML=`<div class="messenger">
    <nav class="chat-rail"><button class="rail-button selected" data-tab="chats" aria-pressed="true" aria-label="消息" title="消息">${icon('chats',32)}</button><button class="rail-button" data-tab="contacts" aria-pressed="false" aria-label="通讯录" title="通讯录">${icon('contacts',32)}</button></nav>
    <aside class="chat-sidebar"><header class="chat-side-header">
      <button class="icon-button" data-command="requests" aria-label="通知" title="通知">${icon('inbox',16)}</button><button class="icon-button" data-command="add" aria-label="添加好友" title="添加好友">${icon('userPlus',16)}</button><button class="icon-button" data-command="group" aria-label="建群" title="建群">${icon('group',16)}</button><label class="chat-search">${icon('search',16)}<input type="search" aria-label="搜索会话" placeholder="搜索" autocomplete="off"></label></header><div class="conversation-list"></div></aside>
    <section class="conversation"><div class="chat-empty"><img src="art/app-xingxun.png" alt=""><span>星讯</span></div>
      <header class="conversation-header" hidden><div class="conversation-heading"><span class="connection-lamp" aria-label="连接中"></span><h2></h2><small></small></div><button class="icon-button" data-command="theme" aria-label="浅色模式" title="浅色模式">${icon('sun',17)}</button><button class="icon-button" data-command="wallpaper" aria-label="关闭聊天背景" title="关闭聊天背景">${icon('picture',17)}</button><button class="icon-button" data-command="members" aria-label="更多" title="更多">${icon('info',16)}</button></header>
      <div class="chat-timeline" role="log" aria-label="聊天记录" hidden></div><div class="chat-network" role="status" hidden></div><div class="wait-members" hidden>等待成员加入</div>
      <form class="composer" hidden><div class="composer-tools"><button type="button" class="icon-button sticker-toggle" aria-label="表情" aria-expanded="false">${icon('smile',22)}</button><span class="chat-typing" role="status"></span></div><textarea rows="2" maxlength="1000" aria-label="消息" placeholder="发送消息"></textarea><div class="composer-footer"><span class="compose-count"></span><button class="send-button" aria-label="发送" type="submit">${icon('send',20)}</button></div>
        <div class="sticker-picker" hidden>${STICKERS.map(s=>`<button type="button" data-sticker="${s.id}" aria-label="发送${s.name}" title="${s.name}"><img src="art/sticker-${s.id}.png" alt="${s.name}"></button>`).join('')}</div></form></section><dialog class="chat-dialog"></dialog></div>`;
  const root=content.querySelector('.messenger'), list=root.querySelector('.conversation-list'),timeline=root.querySelector('.chat-timeline'),header=root.querySelector('.conversation-header'),composer=root.querySelector('.composer'),input=root.querySelector('textarea'),search=root.querySelector('.chat-search input'),dialog=root.querySelector('dialog'),network=root.querySelector('.chat-network'),lamp=root.querySelector('.connection-lamp');
  let preferences={};try{preferences=JSON.parse(localStorage.getItem(saveKey('xingxun-view-v1'))||'{}');}catch{}
  let light=!!preferences.light,wallpaper=preferences.wallpaper!==false;
  root.classList.toggle('light',light);root.classList.toggle('no-wallpaper',!wallpaper);
  const themeButton=root.querySelector('[data-command="theme"]'),wallpaperButton=root.querySelector('[data-command="wallpaper"]');
  const paintPreferences=()=>{
    root.classList.toggle('light',light);root.classList.toggle('no-wallpaper',!wallpaper);
    themeButton.setAttribute('aria-label',light?'深色模式':'浅色模式');themeButton.title=light?'深色模式':'浅色模式';themeButton.innerHTML=icon(light?'moon':'sun',17);
    wallpaperButton.setAttribute('aria-label',wallpaper?'关闭聊天背景':'开启聊天背景');wallpaperButton.title=wallpaper?'关闭聊天背景':'开启聊天背景';wallpaperButton.innerHTML=icon(wallpaper?'picture':'chats',17);
    localStorage.setItem(saveKey('xingxun-view-v1'),JSON.stringify({light,wallpaper}));
  };
  paintPreferences();
  let alive=true,installed=false,state=null,allChats=[],friends=[],active=null,tab='chats',refreshing=false,again=false,sending=false,revision=0,painted='',hasMore=false,oldMessages=[],olderHasMore=null,drafts=new Map(),poll,refreshTimer;
  const social=socialPanel(root,{context:()=>({installed,me:state?.player.id,friends}),refresh,select,open});
  const waiting=root.querySelector('.wait-members');
  const isGroup=id=>id?.startsWith('group:');
  let receiptMessages=new Map(),receiptId=null,receiptTimer;
  const readersPanel=document.createElement('section');
  readersPanel.className='readers-panel';readersPanel.hidden=true;
  readersPanel.setAttribute('aria-label','已读成员');readersPanel.setAttribute('role','dialog');root.append(readersPanel);
  function chineseNumber(n){
    const digits='零一二三四五六七八九';
    return n<10?digits[n]:(n<20?'十':digits[Math.floor(n/10)]+'十')+(n%10?digits[n%10]:'');
  }
  function groupReceipt(m){
    if(m.readCount>0)return m.readCount===m.recipientCount?'全部已读':chineseNumber(m.readCount)+'人已读';
    return m.status==='sending'?'发送中':'未读';
  }
  function hideReaders(){clearTimeout(receiptTimer);receiptId=null;readersPanel.hidden=true;}
  function scheduleHideReaders(){clearTimeout(receiptTimer);receiptTimer=setTimeout(hideReaders,200);}
  function showReaders(id){
    clearTimeout(receiptTimer);
    const m=receiptMessages.get(Number(id));if(!m)return hideReaders();
    receiptId=Number(id);
    const scroll=readersPanel.querySelector('.readers-list')?.scrollTop??0;
    readersPanel.innerHTML='<h3>已读 '+m.readCount+'/'+m.recipientCount+'</h3><div class="readers-list" tabindex="0">'+
      (m.readers?.length?m.readers.map(c=>'<div class="reader-row">'+avatar(c.id,c.name)+'<span>'+esc(c.name)+'</span></div>').join(''):'<p>暂无已读</p>')+'</div>';
    readersPanel.hidden=false;readersPanel.querySelector('.readers-list').scrollTop=scroll;
    const anchor=timeline.querySelector('[data-receipt="'+id+'"]');
    if(!anchor)return hideReaders();
    const box=anchor.getBoundingClientRect(),bounds=root.getBoundingClientRect();
    const x=Math.max(8,Math.min(bounds.width-readersPanel.offsetWidth-8,box.right-bounds.left-readersPanel.offsetWidth));
    const above=box.top-bounds.top-readersPanel.offsetHeight-9;
    readersPanel.style.left=x+'px';
    readersPanel.style.top=Math.max(8,Math.min(bounds.height-readersPanel.offsetHeight-8,above<8?box.bottom-bounds.top+8:above))+'px';
  }
  readersPanel.onpointerenter=()=>clearTimeout(receiptTimer);readersPanel.onpointerleave=scheduleHideReaders;
  timeline.addEventListener('pointerover',e=>{const b=e.target.closest('[data-receipt]');if(b)showReaders(b.dataset.receipt);});
  timeline.addEventListener('pointerout',e=>{if(e.target.closest('[data-receipt]')&&!e.relatedTarget?.closest?.('[data-receipt]'))scheduleHideReaders();});
  timeline.addEventListener('focusin',e=>{const b=e.target.closest('[data-receipt]');if(b)showReaders(b.dataset.receipt);});
  timeline.addEventListener('focusout',e=>{if(!readersPanel.contains(e.relatedTarget))scheduleHideReaders();});
  timeline.addEventListener('click',e=>{const b=e.target.closest('[data-receipt]');if(b)showReaders(b.dataset.receipt);});
  timeline.addEventListener('scroll',()=>{if(receiptId)showReaders(receiptId);},{passive:true});
  root.addEventListener('keydown',e=>{if(e.key==='Escape')hideReaders();});
  function setNetwork(message){network.hidden=!message;network.textContent=clean(message);lamp.classList.toggle('offline',!!message);lamp.setAttribute('aria-label',message?'未连接':'已连接');}
  function conversations(){
    const map=new Map(allChats.map(c=>[c.id,c]));
    if(tab==='contacts')return friends.filter(c=>`${c.name}${c.handle??''}`.includes(search.value)).map(c=>({...c,...map.get(c.id)}));
    return [...map.values()].filter(c=>`${c.name}${c.last??''}`.includes(search.value)).sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0)||(b.last_at??0)-(a.last_at??0));
  }
  function drawList(){
    const items=conversations();
    const focused=list.contains(document.activeElement)?document.activeElement.dataset.conversation:null;
    list.innerHTML=items.map(c=>`<button class="conversation-item ${active===c.id?'selected':''}" data-conversation="${esc(c.id)}" aria-label="${esc(c.name)}" aria-pressed="${active===c.id}">${avatar(c.id,c.name)}<span class="conversation-copy"><strong>${esc(c.name)}</strong><small>${tab==='contacts'?(c.id==='assistant:me'?'终端助理':c.handle?esc('@'+c.handle):esc(c.location)):esc(c.last??(isGroup(c.id)?'群聊':c.id==='assistant:me'?'终端助理':''))}</small></span>${muted(c.id)?icon('muted',16):''}${c.unread?`<span class="unread-badge">${c.unread>99?'99+':c.unread}</span>`:''}${isGroup(c.id)?`<span class="group-mark">${icon('group',14)}</span>`:''}</button>`).join('')||'<div class="list-empty">没有找到联系人</div>';
    if(!installed)list.insertAdjacentHTML('beforeend',`<button class="chat-install">${icon('download',17)} 安装星讯</button>`);
    list.querySelectorAll('[data-conversation]').forEach(b=>b.onclick=()=>select(b.dataset.conversation));
    if(focused)list.querySelector('[data-conversation="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true});
    list.querySelector('.chat-install')?.addEventListener('click',()=>open('store','xingxun'));
  }
  function chatPath(id){return isGroup(id)?`/messenger/groups/${encodeURIComponent(id)}`:`/chats/${encodeURIComponent(id)}`;}
  function time(t){
    if(!t)return '';const d=new Date(t+(state?.timeOffsetHours??0)*3600000);return `${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;
  }
  function date(t){const d=new Date(t+(state?.timeOffsetHours??0)*3600000);return `${d.getUTCMonth()+1}月${d.getUTCDate()}日`;}
  function drawMessages(detail,reset=false){
    if(reset){oldMessages=[];olderHasMore=null;hideReaders();}
    const msgs=[...new Map([...oldMessages,...detail.messages].map(m=>[m.id,m])).values()].sort((a,b)=>a.id-b.id);
    receiptMessages=new Map(msgs.filter(m=>m.mine&&isGroup(active)).map(m=>[m.id,m]));
    const key=JSON.stringify(msgs)+String(olderHasMore??detail.hasMore)+active;
    root.querySelector('.chat-typing').textContent=detail.typing?'正在输入…':'';
    if(key===painted)return;
    const atBottom=timeline.scrollHeight-timeline.scrollTop-timeline.clientHeight<65,top=timeline.scrollTop;
    hasMore=olderHasMore??detail.hasMore;painted=key;
    let lastDate='';
    timeline.innerHTML=(hasMore?'<button class="load-older">更早的消息</button>':'')+msgs.map(m=>{
      let stamp='';const day=date(m.sent_at);if(day!==lastDate){stamp=`<div class="chat-day">${esc(day)}</div>`;lastDate=day;}
      const sticker=STICKERS.find(s=>s.id===m.sticker),who=m.mine?state?.player?.name:(m.name??detail.with?.name??'');
      return `${stamp}<article class="chat-message ${m.mine?'mine':''}">${!m.mine?avatar(m.from??active,who,'message-avatar'):''}<div class="message-body">${isGroup(active)&&!m.mine?`<small class="message-author">${esc(who)}</small>`:''}${sticker?`<div class="message-sticker"><img src="art/sticker-${sticker.id}.png" alt="${sticker.name}"></div>`:`<div class="message-bubble">${esc(m.text)}</div>`}<div class="message-meta"><time>${time(m.sent_at)}</time>${m.mine?`${isGroup(active)?'<button type="button" class="receipt-button" data-receipt="'+m.id+'" aria-haspopup="dialog">'+groupReceipt(m)+'</button>':'<span>'+statusText[m.status]+'</span>'}`:''}</div></div></article>`;
    }).join('')+(msgs.length?'':'<div class="timeline-empty" aria-hidden="true"><img src="art/relay.png" alt=""></div>');
    if(reset||atBottom)timeline.scrollTop=timeline.scrollHeight;else timeline.scrollTop=top;
    if(receiptId)showReaders(receiptId);
    timeline.querySelector('.load-older')?.addEventListener('click',async e=>{
      e.target.disabled=true;const id=active,oldHeight=timeline.scrollHeight,scroll=timeline.scrollTop;
      try{const before=msgs[0]?.id;const older=await api(`${chatPath(id)}?before=${before}`);if(id!==active||!alive)return;olderHasMore=older.hasMore;oldMessages=[...older.messages,...msgs];painted='';drawMessages({...detail,hasMore:older.hasMore});timeline.scrollTop=scroll+timeline.scrollHeight-oldHeight;}
      catch(err){notice(root,err.message);if(e.target.isConnected)e.target.disabled=false;}
    });
  }
  async function fetchActive(reset=false){
    if(!active||!alive)return;const id=active,r=++revision;
    const d=await api(chatPath(id));if(!alive||r!==revision||id!==active)return;
    reset=reset||timeline.hidden;root.querySelector('.chat-empty').hidden=true;header.hidden=false;timeline.hidden=false;composer.hidden=isGroup(id)&&d.members.length<2;
    waiting.hidden=!composer.hidden;
    if(composer.hidden)closePicker();
    social.updateDetail(d);
    header.querySelector('h2').textContent=clean(d.name??d.with?.name??'');
    header.querySelector('small').textContent=isGroup(id)?`${d.members.length}人`:id==='assistant:me'?'终端助理':clean(d.with?.location??'');
    drawMessages(d,reset);
    const found=allChats.find(c=>c.id===id);
    if(!dialog.open && !document.hidden && root.closest('.window').classList.contains('active') && timeline.getClientRects().length &&
        (found?.unread || d.messages.some(m=>!m.mine&&m.status==='unread'))){
      await api(`${chatPath(id)}/read`,{});if(found)found.unread=0;drawList();
    }
  }
  async function select(id){
    if(!alive)return;
    if(active)drafts.set(active,input.value);
    active=id;input.value=drafts.get(id)??'';input.oninput();
    painted='';oldMessages=[];olderHasMore=null;
    waiting.hidden=timeline.hidden=header.hidden=composer.hidden=true;
    hideReaders();closePicker();drawList();
    try{await fetchActive(true);}catch(e){setNetwork(e.message);}
  }
  async function refresh(){
    if(!alive)return;if(refreshing){again=true;return;}refreshing=true;
    try{
      const [s,a,c]=await Promise.all([api('/state'),api('/apps'),api('/chats')]);if(!alive)return;
      state=s;installed=a.find(x=>x.id==='xingxun')?.installed??false;allChats=c.map(x=>({...x,kind:'private'}));
      if(installed){const [f,g,requests]=await Promise.all([api('/messenger/contacts'),api('/messenger/groups'),api('/messenger/requests')]);
        if(!alive)return;
        friends=f;social.updateRequests(requests);allChats.push(...g);
        for(const friend of f)if(!allChats.some(c=>c.id===friend.id))allChats.push({...friend,kind:'private',last:null,last_at:null,unread:0});
      }else friends=c;
      setNetwork('');drawList();
      if(pendingSelection){const id=pendingSelection;pendingSelection=null;await openTarget(id);}
      if(!active&&allChats.length)await select(allChats[0].id);else await fetchActive();
    }catch(e){if(alive)setNetwork(e.message);}finally{refreshing=false;if(again&&alive){again=false;refresh();}}
  }
  function queueRefresh(){clearTimeout(refreshTimer);refreshTimer=setTimeout(refresh,100);}
  function closePicker(){
    root.querySelector('.sticker-picker').hidden=true;
    root.querySelector('.sticker-toggle').setAttribute('aria-expanded','false');
  }
  root.addEventListener('pointerdown',e=>{if(!e.target.closest('.sticker-picker,.sticker-toggle'))closePicker();});
  root.addEventListener('keydown',e=>{if(e.key==='Escape')closePicker();});
  async function send(body){
    if(!active||sending||composer.hidden)return;const id=active,submitted=input.value;
    sending=true;composer.querySelector('.send-button').disabled=true;
    try{
      await api(chatPath(id),body);if(!alive)return;
      if(!body.sticker&&drafts.get(id)===submitted){
        drafts.delete(id);
        if(active===id){input.value='';input.oninput();}
      }
      if(id===active){closePicker();timeline.scrollTop=timeline.scrollHeight;}
      await refresh();
    }catch(e){if(alive)notice(root,e.message);}finally{sending=false;if(alive)composer.querySelector('.send-button').disabled=false;}
  }
  composer.onsubmit=e=>{e.preventDefault();const text=input.value.trim();if(text)send({text});};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();composer.requestSubmit();}};
  input.oninput=()=>{root.querySelector('.compose-count').textContent=input.value.length>900?`${input.value.length}/1000`:'';if(active)drafts.set(active,input.value);};
  root.querySelector('.sticker-toggle').onclick=()=>{const p=root.querySelector('.sticker-picker');p.hidden=!p.hidden;root.querySelector('.sticker-toggle').setAttribute('aria-expanded',String(!p.hidden));};
  root.querySelectorAll('[data-sticker]').forEach(b=>b.onclick=()=>send({sticker:b.dataset.sticker}));
  search.oninput=drawList;
  root.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
    tab=b.dataset.tab;search.value='';root.querySelectorAll('[data-tab]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b));});search.setAttribute('aria-label',tab==='chats'?'搜索会话':'搜索通讯录');drawList();
  });
  appEvents.addEventListener('update',queueRefresh);
  appEvents.addEventListener('installed',queueRefresh);
  const onVisibility=()=>{if(!document.hidden)refresh();};
  document.addEventListener('visibilitychange',onVisibility);
  poll=setInterval(onVisibility,6000);
  let pendingSelection;
  refresh();
  return {
    dispose(){
      alive=false;revision++;document.removeEventListener('visibilitychange',onVisibility);
      hideReaders();clearTimeout(refreshTimer);clearInterval(poll);
      appEvents.removeEventListener('update',queueRefresh);
      appEvents.removeEventListener('installed',queueRefresh);
      if(dialog.open)dialog.close();
    },
    resume:refresh,
    viewing:id=>active===id&&!document.hidden&&!dialog.open&&!timeline.hidden,
    select(id){
      if(!state){pendingSelection=id;return;}
      openTarget(id);
    },
  };
  function openTarget(id){
    if(id==='requests'){root.querySelector('[data-command="requests"]').click();return;}
    root.querySelector('[data-tab="chats"]').click();
    return select(id);
  }
}
