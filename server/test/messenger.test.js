import { updateState } from '../src/actors.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeWorld, settleRequest } from './helpers.js';
import { World } from '../src/world.js';
import { MIGRATIONS, openDb, SCHEMA_VERSION } from '../src/db.js';
import { contacts, createGroup, groups, sendGroup, groupDetail, readGroup, messageInput, messengerRoutes } from '../src/messenger.js';
import { sendMessage } from '../src/messaging.js';
import { knowsEvent } from '../src/ledger.js';
import { getActor } from '../src/actors.js';
import { SEC, HOUR } from '../src/time.js';

import { requestContact } from '../src/messenger-social.js';
function addContact(w,id){
  const r=requestContact(w,id);
  if(!r.friend)settleRequest(w,r);
}
function joinedGroup(w,body){
  const g=createGroup(w,body);
  for(const r of g.invitations)settleRequest(w,r);
  return groupDetail(w,g.id);
}

test('星讯加联系人无需回声，重复添加幂等，不增加关注或好感',async t=>{
  const w=makeWorld({onboarding:true}); t.after(()=>w.close());
  updateState(w,w.playerId(),{apps:[]});
  assert.throws(()=>contacts(w),/星讯/); w.installApp('xingxun');
  await assert.rejects(()=>w.befriend('npc:vic'),/回声/);
  addContact(w,'npc:vic'); assert.equal(contacts(w).some(c=>c.id==='npc:vic'),true);
});
test('联系人搜索仅返回公开字段，可以添加路人而不调用AI',t=>{
  const w=makeWorld({onboarding:true});t.after(()=>w.close());w.installApp('xingxun');
  assert.equal(contacts(w,'周铁山')[0].id,'npc:zhou'); assert.equal(contacts(w,'@old_zhou')[0].id,'npc:zhou');
  assert.deepEqual(contacts(w,''),[]); const vic=contacts(w,'red_skull')[0];
  assert.equal(vic.friend,false); assert.equal(vic.persona,undefined);assert.equal(vic.state,undefined);
  addContact(w,vic.id);addContact(w,vic.id);addContact(w,'crowd:dock_cat');
  assert.equal(w.db.prepare('SELECT COUNT(*) n FROM messenger_contacts WHERE actor_id=?').get(vic.id).n,1);
  assert.equal(w.db.prepare('SELECT COUNT(*) n FROM follows WHERE follower=? AND followee=?').get(w.playerId(),vic.id).n,0);
  assert.equal(getActor(w,'crowd:dock_cat').kind,'crowd');
  assert.throws(()=>addContact(w,w.playerId()),/自己/);assert.throws(()=>addContact(w,'org:guild'),/找不到/);
});
test('建群校验、重复成员去重、非成员不可读取或发送',t=>{
  const w=makeWorld();t.after(()=>w.close());
  assert.throws(()=>createGroup(w,{name:'',members:[]}),/群名/);
  assert.throws(()=>createGroup(w,{name:'修船',members:['npc:zhou']}),/2～31/);
  assert.throws(()=>createGroup(w,{name:'修船',members:['npc:zhou','npc:vic']}),/联系人/);
  assert.throws(()=>createGroup(w,{name:'修船',members:['npc:zhou','assistant:me']}),/助理/);
  const g=createGroup(w,{name:'泊位闲聊',members:['npc:zhou','npc:xiaoman','npc:zhou',w.playerId()]});
  assert.equal(g.members.length,1);assert.equal(g.invitations.length,2);assert.equal(groups(w)[0].id,g.id);
  assert.throws(()=>sendGroup(w,g.id,{text:'闯入'},'npc:vic'),/找不到/);
  assert.throws(()=>groupDetail(w,'group:999'),/找不到/);
});
test('群消息按每位成员的星际延迟投递，发送前不泄漏，非成员不知情',async t=>{
  const w=makeWorld();t.after(()=>w.close());
  const g=joinedGroup(w,{name:'维修',members:['npc:zhou','npc:xiaoman']});
  const id=sendGroup(w,g.id,{text:'大家好'});
  assert.equal(groupDetail(w,g.id).messages[0].status,'sending');
  assert.equal(knowsEvent(w,'npc:zhou',id),false);assert.equal(knowsEvent(w,'npc:xiaoman',id),false);
  await w.advance(10*SEC);assert.equal(knowsEvent(w,'npc:zhou',id),true);assert.equal(knowsEvent(w,'npc:xiaoman',id),false);
  await w.advance(2*HOUR); assert.equal(knowsEvent(w,'npc:xiaoman',id),true);assert.equal(knowsEvent(w,'npc:vic',id),false);
  assert.equal(groupDetail(w,g.id).messages[0].status,'read');
});
test('收件人只能在送达后看到群消息，未读和已读按人保存',async t=>{
  const w=makeWorld();t.after(()=>w.close()); const g=joinedGroup(w,{name:'维修',members:['npc:zhou','npc:xiaoman']});
  const id=sendGroup(w,g.id,{text:'在码头见'},'npc:zhou');
  assert.equal(groupDetail(w,g.id).messages.length,0);assert.equal(groups(w)[0].unread,0);assert.equal(readGroup(w,g.id).marked,0);
  await w.advance(10*SEC);assert.equal(groups(w)[0].unread,1); assert.equal(groupDetail(w,g.id).messages[0].mine,false);
  assert.equal(readGroup(w,g.id).marked,1);assert.equal(readGroup(w,g.id).marked,0);assert.equal(groups(w)[0].unread,0);
  assert.equal(w.db.prepare('SELECT read_at FROM chat_group_receipts WHERE event_id=? AND actor_id=?').get(id,'npc:xiaoman').read_at,null);
});
test('贴纸私聊与群聊可读，非法标识和超长空消息被拒绝',t=>{
  const w=makeWorld();t.after(()=>w.close());
  const m=messageInput({sticker:'wave'}), id=w.playerSend('npc:zhou',m.text,{sticker:m.sticker});
  assert.equal(w.chatWith('npc:zhou').messages.find(m=>m.id===id).sticker,'wave');
  const g=joinedGroup(w,{name:'维修',members:['npc:zhou','npc:xiaoman']});sendGroup(w,g.id,{sticker:'love'});
  assert.equal(groupDetail(w,g.id).messages[0].sticker,'love');
  for (const b of [{text:''},{text:' '.repeat(10)},{text:'字'.repeat(1001)},{sticker:'../../secrets'},{text:{x:1}},null]) assert.throws(()=>messageInput(b));
  assert.throws(()=>w.playerSend('npc:zhou','hi',{sticker:'bad'}));
});
test('群聊分页和私聊分页不重复，不跳过消息',t=>{
  const w=makeWorld();t.after(()=>w.close());const g=joinedGroup(w,{name:'记录',members:['npc:zhou','npc:xiaoman']});
  for(let i=0;i<65;i++){sendGroup(w,g.id,{text:`群消息${i}`});w.playerSend('npc:zhou',`私信${i}`);}
  for(const get of [(b)=>groupDetail(w,g.id,{before:b,limit:60}),(b)=>w.chatWith('npc:zhou',60,b)]) {
    const first=get(Infinity),second=get(first.messages[0].id);assert.equal(first.messages.length,60);assert.equal(second.messages.length,5);
    assert.equal(new Set([...first.messages,...second.messages].map(m=>m.id)).size,65);
  }
});
test('群聊、联系人、未送达贴纸在重启后恢复',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xingji-msg-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'save.db');
  let w=makeWorld({path:file});addContact(w,'npc:vic');const g=joinedGroup(w,{name:'明天见',members:['npc:zhou','npc:xiaoman']});
  sendGroup(w,g.id,{sticker:'coffee'},'npc:xiaoman');w.close(); w=World.open({path:file});t.after(()=>w.close());
  assert.equal(contacts(w).some(c=>c.id==='npc:vic'),true);assert.equal(groups(w)[0].name,'明天见');assert.equal(groupDetail(w,g.id).messages.length,0);
  await w.advance(2*HOUR);assert.equal(groupDetail(w,g.id).messages[0].sticker,'coffee');assert.equal(groups(w)[0].unread,1);
});
test('v2存档只追加迁移，原消息不变，重复打开不重复迁移',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xingji-v2-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'save.db');
  let db=new DatabaseSync(file);for(const migration of MIGRATIONS.slice(0,2))db.exec(migration);
  db.prepare("INSERT INTO meta VALUES('schema_version','2')").run();db.prepare("INSERT INTO messages(event_id,from_id,to_id,text,sent_at) VALUES(1,'a','b','旧私信',0)").run();db.close();
  db=openDb(file);assert.equal(db.prepare('SELECT text,sticker FROM messages').get().text,'旧私信');assert.equal(db.prepare('SELECT sticker FROM messages').get().sticker,null);
  assert.equal(Number(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value),SCHEMA_VERSION);db.close();db=openDb(file);db.close();
});
test('星讯新路由完成注册',t=>{
 const w=makeWorld();t.after(()=>w.close());const registered=[];messengerRoutes((...args)=>registered.push(args),w);assert.equal(registered.length,13);
});

test('群聊只由最先看到的成员回复，隔离私信和其他群，忽略模型返回的动作',async t=>{
  const calls=[];
  const w=makeWorld({provider:{async complete(req){
    calls.push(req);
    return {text:JSON.stringify({messages:['到码头了'],actions:[{type:'post',text:'不该发出'}]})};
  }}});
  t.after(()=>w.close());
  const g=joinedGroup(w,{name:'港口',members:['npc:zhou','npc:xiaoman']});
  const other=joinedGroup(w,{name:'另一个群',members:['npc:zhou','npc:xiaoman']});
  sendGroup(w,other.id,{text:'另一个群的秘密'},'npc:zhou');
  sendMessage(w,'npc:zhou',w.playerId(),'私下的秘密');
  const event=sendGroup(w,g.id,{text:'到哪了'});
  await w.advance(36*HOUR);
  const replies=calls.filter(c=>c.messages[1].content.includes('到哪了'));
  assert.equal(replies.length,1);
  assert.doesNotMatch(replies[0].messages[1].content,/秘密/);
  const messages=groupDetail(w,g.id).messages;
  assert.equal(messages.length,2);
  assert.equal(messages[1].text,'到码头了');
  assert.equal(w.db.prepare('SELECT cause_id FROM events WHERE id=?').get(messages[1].id).cause_id,event);
  assert.equal(w.db.prepare("SELECT count(*) n FROM events WHERE type='post' AND payload LIKE '%不该发出%'").get().n,0);
  assert.equal(w.state().unread,3);
  readGroup(w,g.id);assert.equal(w.state().unread,2);
});

test('群聊回执排除发送者，按人区分发送中、未读、部分已读、全部已读',async t=>{
  const w=makeWorld();t.after(()=>w.close());
  const g=joinedGroup(w,{name:'回执',members:['npc:zhou','npc:xiaoman']});
  const id=sendGroup(w,g.id,{text:'测试回执'});
  let m=groupDetail(w,g.id).messages[0];
  assert.equal(m.status,'sending');assert.equal(m.readCount,0);assert.equal(m.recipientCount,2);assert.deepEqual(m.readers,[]);
  await w.advance(10000);
  m=groupDetail(w,g.id).messages[0];assert.equal(m.status,'delivered');assert.equal(m.deliveredCount,1);assert.equal(m.readCount,0);
  await w.handlers['group.see']({id:g.id,to:'npc:zhou'});
  m=groupDetail(w,g.id).messages[0];assert.equal(m.readCount,1);assert.equal(m.status,'delivered');assert.equal(m.readers[0].id,'npc:zhou');
  await w.handlers['group.see']({id:g.id,to:'npc:xiaoman'});
  assert.equal(groupDetail(w,g.id).messages[0].readCount,1);
  await w.advance(2*HOUR);
  await w.handlers['group.see']({id:g.id,to:'npc:xiaoman'});
  m=groupDetail(w,g.id).messages[0];assert.equal(m.status,'read');assert.equal(m.readCount,2);assert.equal(m.deliveredCount,2);
  assert.equal(m.readers.some(r=>r.id===w.playerId()),false);
  assert.deepEqual(m.readers.map(r=>r.name).sort(),['周铁山','林小满'].sort());
  const before=JSON.stringify(m.readers);readGroup(w,g.id);assert.equal(JSON.stringify(groupDetail(w,g.id).messages[0].readers),before);
  assert.equal(w.db.prepare('SELECT event_id FROM chat_group_messages WHERE event_id=?').get(id).event_id,id);
});
