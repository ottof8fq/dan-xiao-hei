// 存档名只作显示和目录内的精确查找，后续请求只接受目录中已有的标识。
import fs from 'node:fs';
import path from 'node:path';
import { World } from './world.js';

export function saveFiles(directory, provider) {
  fs.mkdirSync(directory, { recursive:true });
  function list() {
    return fs.readdirSync(directory, {withFileTypes:true})
      .filter(e=>e.isFile() && e.name.endsWith('.db') && !e.name.startsWith('.'))
      .map(e=>{
        const name=e.name.slice(0,-3).normalize('NFC');
        const file=path.join(directory,e.name);
        const updated=Math.max(fs.statSync(file).mtimeMs,fs.statSync(file+'-wal',{throwIfNoEntry:false})?.mtimeMs??0);
        return {id:Buffer.from(name).toString('base64url'),name,updated};
      }).sort((a,b)=>b.updated-a.updated);
  }
  function create(raw) {
    const name=typeof raw==='string'?raw.trim().normalize('NFC'):'';
    if(!name || name.length>24 || /^[. ]|[. ]$|[\x00-\x1f<>:"/\\|?*·•・]/u.test(name))throw new Error('请输入 1 至 24 个字的存档名，避免特殊符号');
    const file=path.join(directory,name+'.db');
    if(list().some(s=>s.name.toLowerCase()===name.toLowerCase()))throw new Error('已有同名存档');
    fs.closeSync(fs.openSync(file,'wx',0o600));
    try {
      const world=World.create({path:file,provider:provider(),onboarding:true});
      return {id:Buffer.from(name).toString('base64url'),world};
    } catch(e) {
      for(const suffix of ['', '-wal', '-shm'])try{fs.unlinkSync(file+suffix);}catch{}
      throw e;
    }
  }
  function open(id) {
    const entry=list().find(e=>e.id===id);
    if(!entry)throw new Error('找不到存档');
    return World.open({path:path.join(directory,entry.name+'.db'),provider:provider()});
  }
  return {list,create,open};
}
