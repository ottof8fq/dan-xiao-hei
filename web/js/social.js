import { muted, mute } from './notifications.js';
import { api } from './api.js';
import { avatar, esc, icon, notice } from './ui.js';

const pending = r => ['sending','pending'].includes(r?.status);
const labels = {sending:'发送中',pending:'待确认',accepted:'已同意',rejected:'已拒绝',cancelled:'已取消'};
const idPath = id => encodeURIComponent(id);
const contactPath = id => '/messenger/contacts/'+idPath(id);
const groupPath = id => '/messenger/groups/'+idPath(id);
function row(c,subtitle,action=''){
  return `<div class="friend-result">${avatar(c.id,c.name)}<span><strong>${esc(c.name)}</strong><small>${esc(subtitle)}</small></span>${action}</div>`;
}
function tool(name,label,attr){
  return `<button class="icon-button" ${attr} title="${esc(label)}" aria-label="${esc(label)}">${icon(name,16)}</button>`;
}
function status(r){
  return `<small class="request-status ${r.status}" title="${esc(r.reason||'')}">${labels[r.status]}</small>`;
}

export function socialPanel(root,{context,refresh,select,open}){
  const dialog=root.querySelector('dialog');
  const command=name=>root.querySelector(`[data-command="${name}"]`);
  let view='', version=0, requests=[], last='', currentDetail=null;
  function show(name,title,body){
    version++;view=name;last='';
    dialog.innerHTML=`<div class="dialog-heading"><h2>${esc(title)}</h2>${tool('close','关闭','')}</div>${body}`;
    dialog.setAttribute('aria-label',title);
    dialog.querySelector('button').onclick=()=>dialog.close();
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  dialog.onclose=()=>{view='';version++;};
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  };
  function guard(action){return ()=>context().installed?action():open('store','xingxun');}
  async function submit(button,path,body,done){
    const token=version;
    button.disabled=true;
    try{
      const result=await api(path,body);
      if(!root.isConnected)return;
      if(token===version&&dialog.open)await done(result);
      await refresh();
    }catch(e){if(root.isConnected)notice(dialog.open?dialog:root,e.message);}
    finally{if(button.isConnected)button.disabled=false;}
  }
  function confirmAction(title,name,action,path,exit){
    show('confirm',title,`<p class="confirm-name">${esc(name)}</p><div class="dialog-footer"><button data-cancel>取消</button><button class="dialog-primary danger" data-confirm>${action}</button></div>`);
    dialog.querySelector('[data-cancel]').onclick=members;
    const yes=dialog.querySelector('[data-confirm]');
    yes.onclick=()=>submit(yes,path,{},async()=>{
      dialog.close();
      if(exit)await select('assistant:me');
    });
  }
  function updateRequests(rows){
    requests=rows;
    command('requests').classList.toggle('has-unread',rows.some(r=>r.unread));
    if(view!=='requests'||!dialog.open)return;
    const box=dialog.querySelector('.member-list'),key=JSON.stringify(rows);
    if(key===last)return;
    last=key;
    const top=box.scrollTop;
    box.innerHTML=rows.map(r=>row({id:r.actorId,name:r.name},r.kind==='friend'?'好友申请':'邀请加入 '+r.groupName,status(r))).join('')||'<p class="dialog-empty">暂无通知</p>';
    box.scrollTop=top;
    const ids=rows.filter(r=>r.unread).map(r=>r.id);
    if(ids.length)api('/messenger/requests/read',{ids}).then(()=>{command('requests').classList.remove('has-unread');}).catch(e=>notice(dialog,e.message));
  }
  command('requests').onclick=guard(()=>{
    show('requests','通知','<div class="member-list"></div>');
    updateRequests(requests);
  });
  function addFriend(){
    show('add','添加好友',`<form class="friend-search"><label class="chat-search">${icon('search',16)}<input aria-label="搜索名字或星网账号" placeholder="名字或星网账号" maxlength="40" required></label><button type="submit" class="dialog-primary">搜索</button></form><div class="friend-results"></div>`);
    const form=dialog.querySelector('form'),box=dialog.querySelector('.friend-results');
    form.onsubmit=async e=>{
      e.preventDefault();
      const q=form.querySelector('input').value.trim();
      if(!q)return;
      const search=form.querySelector('button');
      search.disabled=true;
      try{
        const rows=await api('/messenger/contacts?q='+encodeURIComponent(q));
        if(!form.isConnected)return;
        box.innerHTML=rows.map(c=>row(c,c.handle?'@'+c.handle:c.location,
          !c.friend&&pending({status:c.request})?'<small>已申请</small>':
          tool(c.friend?'chats':'userPlus',(c.friend?'打开聊天':'添加')+c.name,`data-add="${esc(c.id)}"`)
        )).join('')||'<p class="dialog-empty">没有找到用户</p>';
        for(const b of box.querySelectorAll('[data-add]'))b.onclick=()=>{
          const id=b.dataset.add;
          if(rows.find(c=>c.id===id).friend){dialog.close();select(id);return;}
          submit(b,contactPath(id),{},()=>{dialog.close();notice(root,'已发送好友申请');});
        };
      }catch(e){notice(dialog,e.message);}finally{search.disabled=false;}
    };
    form.querySelector('input').focus();
  }
  command('add').onclick=guard(addFriend);
  function chooseGroup(d){
    const taken=new Set(d?.members.map(c=>c.id));
    for(const r of d?.invitations??[])if(pending(r))taken.add(r.actorId);
    const choices=context().friends.filter(c=>c.id!=='assistant:me'&&!taken.has(c.id));
    show('invite',d?'邀请入群':'建群',`<form class="group-form">
      ${d?'':'<input class="group-name" name="name" placeholder="群聊名称" aria-label="群聊名称" maxlength="24" required>'}
      <div class="group-choices">${choices.map(c=>`<label class="group-choice">${avatar(c.id,c.name)}<span>${esc(c.name)}</span><input type="checkbox" name="member" value="${esc(c.id)}" aria-label="邀请${esc(c.name)}">${icon('check',16)}</label>`).join('')||'<p class="dialog-empty">暂无可邀请的好友</p>'}</div>
      <div class="dialog-footer"><span class="group-count"></span><button class="dialog-primary" type="submit" disabled>${d?'发送邀请':'建群并邀请'}</button></div></form>`);
    const form=dialog.querySelector('form'),button=form.querySelector('button'),name=form.querySelector('.group-name');
    const selected=()=>[...form.querySelectorAll(':checked')].map(el=>el.value);
    form.oninput=()=>{
      const n=selected().length;
      form.querySelector('.group-count').textContent=!d&&n<2?'至少选择两人':`已选 ${n} 人`;
      button.disabled=n<(d?1:2)||n+taken.size>(d?32:31)||(!d&&!name.value.trim());
    };
    form.oninput();
    form.onsubmit=e=>{
      e.preventDefault();
      const members=selected();
      submit(button,d?groupPath(d.id)+'/invite':'/messenger/groups',d?{members}:{members,name:name.value.trim()},async result=>{
        dialog.close();
        if(!d){root.querySelector('[data-tab="chats"]').click();await select(result.id);}
        notice(root,'已发送入群邀请');
      });
    };
  }
  command('group').onclick=guard(()=>chooseGroup());
  function updateDetail(d){
    currentDetail=d;
    if(view!=='members'||!dialog.open)return;
    const key=JSON.stringify([d.members,d.invitations,d.with,context().friends,requests]);
    if(key===last)return;
    last=key;
    const box=dialog.querySelector('.member-list'),footer=dialog.querySelector('.dialog-footer'),top=box.scrollTop;
    const id=d.with?.id??d.id;
    const toggle=dialog.querySelector('.power-switch');
    toggle.checked=muted(id);
    toggle.onchange=()=>{mute(id,toggle.checked);refresh();};
    if(d.with){
      const c=d.with,isFriend=context().friends.some(f=>f.id===c.id);
      box.innerHTML=row(c,c.location);
      if(c.id==='assistant:me'){footer.hidden=true;return;}
      const waiting=pending(requests.find(r=>r.kind==='friend'&&r.actorId===c.id));
      footer.innerHTML=isFriend?'<button class="danger-text">删除好友</button>':waiting?'<small>已申请</small>':'<button class="dialog-primary">添加好友</button>';
      const b=footer.querySelector('button');
      if(b)b.onclick=()=>isFriend?confirmAction('删除好友',c.name,'删除',contactPath(c.id)+'/remove',true):
        submit(b,contactPath(c.id),{},()=>{dialog.close();notice(root,'已发送好友申请');});
      return;
    }
    const owner=d.owner===context().me;
    box.innerHTML=d.members.map(c=>row(c,c.location,c.id===d.owner?'<small>群主</small>':owner?
      tool('remove','移出'+c.name,`data-remove="${esc(c.id)}"`):'')).join('')+
      d.invitations.filter(r=>pending(r)||r.status==='rejected').map(r=>row({id:r.actorId,name:r.name},'入群邀请',status(r))).join('');
    box.scrollTop=top;
    for(const b of box.querySelectorAll('[data-remove]'))b.onclick=()=>{
      const c=d.members.find(p=>p.id===b.dataset.remove);
      confirmAction('移出群聊',c.name,'移出',groupPath(d.id)+'/members/'+idPath(c.id)+'/remove',false);
    };
    footer.innerHTML='<button class="danger-text">退出群聊</button>'+(owner?'<button class="dialog-primary">邀请入群</button>':'');
    footer.querySelector('.danger-text').onclick=()=>confirmAction('退出群聊',d.name,'退出',groupPath(d.id)+'/leave',true);
    if(owner)footer.querySelector('.dialog-primary').onclick=()=>chooseGroup(d);
  }
  function members(){
    if(!currentDetail)return;
    show('members',currentDetail.members?'群成员':'联系人','<label class="mute-row">免打扰<input class="power-switch" type="checkbox" role="switch"></label><div class="member-list"></div><div class="dialog-footer"></div>');
    updateDetail(currentDetail);
  }
  command('members').onclick=members;
  return {updateDetail,updateRequests};
}
