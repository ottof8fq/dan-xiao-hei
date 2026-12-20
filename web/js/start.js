import { api, selectSave } from './api.js';
import { esc, icon, clean } from './ui.js';

export function startMenu(enter) {
  const screen=document.querySelector('#launch');
  const menu=screen.querySelector('.game-menu');
  const panel=screen.querySelector('.save-panel');
  let busy=false;
  function home() {
    if(busy)return;
    panel.hidden=true;
    menu.hidden=false;
  }
  async function load(id,name){
    if(busy)return;
    busy=true;
    panel.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    const error=panel.querySelector('[role=status]');
    error.textContent='';
    try {
      if(!id)id=(await api('/saves',{name})).id;
      selectSave(id);
      const state=await api('/session/start',{});
      screen.remove();
      document.body.classList.remove('launching');
      enter(state);
    }catch(e){
      selectSave('');
      error.textContent=clean(e.message);
      panel.querySelectorAll('button,input').forEach(el=>el.disabled=false);
    }finally{busy=false;}
  }
  async function view(fresh){
    menu.hidden=true;
    panel.hidden=false;
    panel.innerHTML=`<header><button aria-label="返回">${icon('back',24)}</button><h2>${fresh?'新游戏':'继续游戏'}</h2></header>
      ${fresh?'<form><input name="save" aria-label="存档名称" maxlength="24" autocomplete="off" required placeholder="存档名称"><button class="game-key" type="submit">创建存档</button></form>':'<div class="save-list">读取中…</div>'}<div role="status"></div>`;
    panel.querySelector('header button').onclick=home;
    if(fresh){
      const form=panel.querySelector('form');
      form.onsubmit=e=>{e.preventDefault();load(null,form.elements.save.value.trim());};
      form.elements.save.focus();
    }else{
      const list=panel.querySelector('.save-list');
      try{
        const saves=await api('/saves');
        list.innerHTML=saves.map(s=>`<button data-save="${esc(s.id)}"><span>${esc(s.name)}</span><time>${new Date(s.updated).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short'})}</time>${icon('arrow',16)}</button>`).join('')||'暂无存档';
        for(const b of list.querySelectorAll('button'))b.onclick=()=>load(b.dataset.save);
      }catch(e){list.textContent=clean(e.message);}
    }
  }
  menu.querySelector('[data-new]').onclick=()=>view(true);
  menu.querySelector('[data-continue]').onclick=()=>view(false);
  screen.onkeydown=e=>{if(e.key==='Escape')home();};
}
