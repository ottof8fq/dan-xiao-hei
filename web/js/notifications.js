import { api, apiUrl, appEvents, saveKey } from './api.js';
import { icon, esc, avatar } from './ui.js';

const tray=document.querySelector('#alerts');
const apps={xingxun:'星讯',store:'应用市场',settings:'设置',bank:'信宝'};
const image=id=>'art/'+(id==='settings'?'settings':'app-'+id)+'.png';
export function muted(id){return localStorage.getItem(saveKey('mute.'+id))==='1';}
export function mute(id,value){
  localStorage.setItem(saveKey('mute.'+id),value?'1':'0');
  if(value)for(const item of tray.children){
    if([item.dataset.source,item.dataset.chat].includes(id))item.dismiss();
  }
}
export function notificationSettings(section){
  section.innerHTML='<div class="page-heading"><h1>通知</h1></div>'+
    Object.entries(apps).map(([id,name])=>`<label class="notification-row"><img src="${image(id)}" alt="">${name}<input class="power-switch" type="checkbox" role="switch" data-source="${id}" aria-label="允许${name}通知" ${muted(id)?'':'checked'}></label>`).join('');
  section.onchange=e=>mute(e.target.dataset.source,!e.target.checked);
}
let launch;
export function notify(source,text,{title=apps[source],chat,target=chat}={}){
  if(muted(source)||(chat&&muted(chat)))return;
  const item=document.createElement('article');
  item.className='alert-card';
  item.dataset.source=source;
  if(chat)item.dataset.chat=chat;
  const art=chat?avatar(chat,title):`<img src="${image(source)}" alt="">`;
  item.innerHTML=`<button class="alert-open">${art}<span><strong>${esc(title)}</strong><span>${esc(text)}</span></span></button>
    <button class="alert-dismiss" aria-label="关闭通知">${icon('close',16)}</button><i></i>`;
  item.dismiss=()=>{
    if(item.classList.contains('leaving'))return;
    item.classList.add('leaving');
    setTimeout(()=>item.remove(),240);
  };
  item.querySelector('.alert-dismiss').onclick=item.dismiss;
  item.querySelector('.alert-open').onclick=()=>{item.dismiss();launch(source,target);};
  item.querySelector('i').onanimationend=item.dismiss;
  tray.append(item);
  if(tray.scrollHeight>tray.clientHeight)tray.scrollTop=tray.scrollHeight;
}

// 由桌面持有连接，星讯关闭时仍能接收消息。收件提示与会话已读分开。
export function connect(open,viewing){
  launch=open;
  const events=new EventSource(apiUrl('/stream'));
  function listen(type,action){
    events.addEventListener(type,e=>{
      appEvents.dispatchEvent(new Event('update'));
      if(action)action(JSON.parse(e.data));
    });
  }
  for(const type of ['hello','delivered','read','typing','profile','signal'])listen(type);
  listen('news',()=>appEvents.dispatchEvent(new Event('news')));
  listen('message',m=>{
    if(!viewing(m.from))notify('xingxun',m.text,{title:m.name,chat:m.from});
  });
  listen('group',g=>{
    if(g.from&&!viewing(g.id))notify('xingxun',g.sender+'  '+g.text,{title:g.name,chat:g.id});
  });
  listen('social',({request:r})=>{
    if(!r?.unread)return;
    const result={accepted:'同意了',rejected:'拒绝了',cancelled:'取消了'}[r.status];
    notify('xingxun',r.name+result+(r.kind==='friend'?'好友申请':'加入「'+r.groupName+'」的邀请'),{chat:r.groupId||r.actorId,target:'requests'});
  });
  listen('app',a=>notify('store',a.name+'已安装',{target:a.app}));
  listen('signal',s=>notify('xingxun',s.text,{title:s.from,chat:s.from}));
  const beat=()=>api('/session/start',{}).catch(()=>{});
  setInterval(beat,20000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)beat();});
  window.addEventListener('pagehide',()=>events.close());
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
}
