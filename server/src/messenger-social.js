// 星讯社交生命周期。决定由角色的关系与性格作出，不调用模型。
import { getActor, contactsOf, ensureRel, rel, isProtectedActor } from './actors.js';
import { schedule, cancel } from './jobs.js';
import { tx } from './db.js';
import { record, learn, VIS } from './ledger.js';
import { whenWillSee } from './schedule.js';
import { HOUR } from './time.js';

function person(w,id){
  const a=typeof id==='string'&&getActor(w,id);
  if(!a||!['npc','crowd','player'].includes(a.kind))throw new Error('找不到这个人');
  return a;
}
export function seedContacts(w){
  if(w.getMeta('messenger_contacts_initialized'))return;
  const me=w.playerId();
  const known=contactsOf(w,me).filter(a=>['npc','crowd'].includes(a.kind)).map(a=>a.b);
  for(const r of w.db.prepare('SELECT actor_id FROM messenger_contacts WHERE owner_id=?').all(me))known.push(r.actor_id);
  for(const id of new Set(known))saveFriend(w,me,id);
  for(const m of w.db.prepare('SELECT * FROM chat_group_members WHERE actor_id!=?').all(me)){
    planReview(w,m.group_id,m.actor_id);
  }
  w.setMeta('messenger_contacts_initialized','1');
}
function planReview(w,id,actor,delay=6*HOUR+w.rng.range(0,6*HOUR)){
  schedule(w,'social.group.consider',w.now()+delay,{id,actor},{dedupe:'review:'+id+':'+actor});
}
function saveFriend(w,a,b){
  for(const [owner,other] of [[a,b],[b,a]]){
    w.db.prepare('INSERT OR IGNORE INTO messenger_contacts VALUES(?,?,?)').run(owner,other,w.now());
    ensureRel(w,owner,other);
  }
}
export function areFriends(w,a,b){return !!w.db.prepare('SELECT 1 FROM messenger_contacts WHERE owner_id=? AND actor_id=?').get(a,b);}
function notify(w,id){w.emit('social.changed',{id});}
function member(w,id,actor=w.playerId()){
  const g=w.db.prepare('SELECT g.* FROM chat_groups g JOIN chat_group_members m ON g.id=m.group_id WHERE g.id=? AND m.actor_id=?').get(id,actor);
  if(!g)throw new Error('找不到这个群聊');return g;
}
function owner(w,id){const g=member(w,id);if(g.owner_id!==w.playerId())throw new Error('只有群主可以操作');return g;}
function pending(w,kind,from,to,group){
  return w.db.prepare("SELECT * FROM messenger_requests WHERE kind=? AND from_id=? AND to_id=? AND COALESCE(group_id,'')=? AND announced_at IS NULL AND status!='cancelled' ORDER BY id DESC LIMIT 1").get(kind,from,to,group??'');
}
function makeRequest(w,kind,to,group=null){
  const from=w.playerId(),a=person(w,to),old=pending(w,kind,from,to,group);
  if(old)return old;

    const event=record(w,{type:'social.request',actor:from,targets:[to],knownBy:[from],visibility:VIS.PRIVATE,payload:{kind,groupId:group}});
    const r=w.db.prepare('INSERT INTO messenger_requests(kind,from_id,to_id,group_id,event_id,sent_at) VALUES(?,?,?,?,?,?)').run(kind,from,to,group,event,w.now());
    const id=Number(r.lastInsertRowid);
    schedule(w,'social.deliver',w.now()+w.commDelay(person(w,from).location,a.location),{id});
    return w.db.prepare('SELECT * FROM messenger_requests WHERE id=?').get(id);
}
export function publicRequest(w,r){
  const done=r.announced_at!=null||r.status==='cancelled';
  return {id:r.id,kind:r.kind,actorId:r.to_id,name:w.actorName(r.to_id),groupId:r.group_id,
    groupName:r.group_id?w.db.prepare('SELECT name FROM chat_groups WHERE id=?').get(r.group_id)?.name:null,
    status:done?r.status:r.delivered_at!=null?'pending':'sending',
    reason:done?r.reason:null,sentAt:r.sent_at,unread:r.announced_at!=null&&r.read_at==null};
}
export function requests(w){
  w.requireApp('xingxun');
  return w.db.prepare('SELECT * FROM messenger_requests WHERE from_id=? ORDER BY (announced_at IS NOT NULL AND read_at IS NULL) DESC,id DESC LIMIT 100').all(w.playerId()).map(r=>publicRequest(w,r));
}
export function requestContact(w,id){
  w.requireApp('xingxun');const target=person(w,id);if(isProtectedActor(target))throw new Error('宇宙新闻不接受好友申请');if(id===w.playerId())throw new Error('不能添加自己');
  if(areFriends(w,w.playerId(),id))return {friend:true,id};
  const result=tx(w.db,()=>makeRequest(w,'friend',id));
  notify(w);return publicRequest(w,result);
}
export function removeContact(w,id){
  w.requireApp('xingxun');person(w,id);const me=w.playerId();
  tx(w.db,()=>{
    w.db.prepare('DELETE FROM messenger_contacts WHERE (owner_id=? AND actor_id=?) OR (owner_id=? AND actor_id=?)').run(me,id,id,me);
    w.db.prepare("UPDATE messenger_requests SET status='cancelled',reason='已取消',announced_at=?,read_at=? WHERE kind='friend' AND from_id=? AND to_id=? AND announced_at IS NULL").run(w.now(),w.now(),me,id);
    record(w,{type:'social.removed',actor:me,targets:[id],visibility:VIS.PRIVATE,knownBy:[me],payload:{summary:'删除联系人'}});
  });
  notify(w);return {ok:true};
}
export function inviteGroup(w,id,ids,atomic=true){
  w.requireApp('xingxun');owner(w,id);
  if(!Array.isArray(ids)||!ids.length||ids.length>31||ids.some(i=>typeof i!=='string'))throw new Error('请选择联系人');
  const unique=[...new Set(ids)],me=w.playerId();
  for(const to of unique){if(to===me||!areFriends(w,me,to))throw new Error('只能邀请已通过好友申请的联系人');person(w,to);}
  const live=w.db.prepare('SELECT COUNT(*) n FROM chat_group_members WHERE group_id=?').get(id).n;
  const waiting=w.db.prepare("SELECT COUNT(*) n FROM messenger_requests WHERE group_id=? AND announced_at IS NULL AND status!='cancelled'").get(id).n;
  const active=w.db.prepare('SELECT actor_id FROM chat_group_members WHERE group_id=?').all(id).map(r=>r.actor_id);
  const fresh=unique.filter(to=>!active.includes(to)&&!pending(w,'group',me,to,id));
  if(live+waiting+fresh.length>32)throw new Error('群成员与待确认邀请合计不能超过32人');
  const write=()=>unique.filter(to=>!active.includes(to)).map(to=>publicRequest(w,makeRequest(w,'group',to,id)));
  if(!atomic)return write();
  const out=tx(w.db,write);
  notify(w,id);return out;
}
function removeMember(w,id,to,actor=w.playerId(),kind='kicked'){
  const g=member(w,id,actor);person(w,to);
  if(kind==='kicked'&&g.owner_id!==actor)throw new Error('只有群主可以移出成员');
  if(kind==='kicked'&&to===actor)throw new Error('请使用退出群聊');
  if(kind==='left'&&actor!==to)throw new Error('不能替别人退出群聊');
  if(!w.db.prepare('SELECT 1 FROM chat_group_members WHERE group_id=? AND actor_id=?').get(id,to))throw new Error('对方已不在群里');
  tx(w.db,()=>{
    w.db.prepare('DELETE FROM chat_group_members WHERE group_id=? AND actor_id=?').run(id,to);
    cancel(w,'review:'+id+':'+to);
    cancel(w,'group:see:'+id+':'+to);
    cancel(w,'group:say:'+id+':'+to);
    // 移出后不能收到尚未送达的旧消息。保留已读回执作为历史事实。
    w.db.prepare('DELETE FROM chat_group_receipts WHERE actor_id=? AND delivered_at IS NULL AND event_id IN(SELECT event_id FROM chat_group_messages WHERE group_id=?)').run(to,id);
    w.db.prepare("UPDATE messenger_requests SET status='cancelled',reason='已取消',announced_at=?,read_at=? WHERE group_id=? AND announced_at IS NULL AND (from_id=? OR to_id=?)").run(w.now(),w.now(),id,to,to);
    if(g.owner_id===to){
      const next=w.db.prepare('SELECT actor_id FROM chat_group_members WHERE group_id=? ORDER BY joined_at,actor_id LIMIT 1').get(id);
      if(next)w.db.prepare('UPDATE chat_groups SET owner_id=? WHERE id=?').run(next.actor_id,id);
    }
    const targets=w.db.prepare('SELECT actor_id FROM chat_group_members WHERE group_id=?').all(id).map(r=>r.actor_id);
    record(w,{type:'group.membership',actor,targets,visibility:VIS.PRIVATE,knownBy:[actor],payload:{groupId:id,kind,member:to}});
  });
  notify(w,id);return {ok:true};
}
export function kickMember(w,id,to){w.requireApp('xingxun');owner(w,id);return removeMember(w,id,to);}
export function leaveGroup(w,id){w.requireApp('xingxun');return removeMember(w,id,w.playerId(),w.playerId(),'left');}

// 概率由被邀请人的关系与既有人设决定。拒绝永远是可达结果。
export function socialDecision(w,r){
  const a=person(w,r.to_id),relation=rel(w,a.id,r.from_id),p=a.persona??{};
  const friendliness=Number(p.strangerReply??p.responsiveness??0.5);
  let probability=(r.kind==='friend'?0.3:0.48)+friendliness*0.25+relation.affinity/180+relation.trust/220;
  if(relation.affinity<=-70||relation.trust<=-70)probability=0;
  probability=Math.max(0,Math.min(0.98,probability));
  const accepted=w.rng.chance(probability);
  return {accepted,reason:accepted?null:r.kind==='friend'?'暂时不想添加新联系人':'暂时不想加入这个群'};
}
export function registerSocial(w){
  w.on_job('social.deliver',({id})=>{
    const r=w.db.prepare('SELECT * FROM messenger_requests WHERE id=?').get(id);
    if(!r||r.status!=='sending')return;
    const target=person(w,r.to_id);
    tx(w.db,()=>{
      w.db.prepare("UPDATE messenger_requests SET status='delivered',delivered_at=? WHERE id=?").run(w.now(),id);
      learn(w,target.id,r.event_id,'social.delivered');
      schedule(w,'social.see',whenWillSee(w,target,w.now(),w.rng),{id});
    });notify(w,r.group_id);
  });
  w.on_job('social.see',({id})=>{
    const r=w.db.prepare('SELECT * FROM messenger_requests WHERE id=?').get(id);
    if(!r||r.status!=='delivered')return;
    let decision=socialDecision(w,r);
    if(r.kind==='group'&&!w.db.prepare('SELECT 1 FROM chat_groups g JOIN chat_group_members m ON g.id=m.group_id WHERE g.id=? AND g.owner_id=? AND m.actor_id=?').get(r.group_id,r.from_id,r.from_id))decision={accepted:false,reason:'邀请已失效'};
    tx(w.db,()=>{
      const result=record(w,{type:'social.result',actor:r.to_id,targets:[r.from_id],visibility:VIS.PRIVATE,knownBy:[r.to_id],cause_id:r.event_id,payload:{requestId:id,accepted:decision.accepted,groupId:r.group_id}});
      w.db.prepare('UPDATE messenger_requests SET status=?,reason=?,seen_at=?,decided_at=?,result_event_id=? WHERE id=?').run(decision.accepted?'accepted':'rejected',decision.reason,w.now(),w.now(),result,id);
      schedule(w,'social.result',w.now()+w.commDelay(person(w,r.from_id).location,person(w,r.to_id).location),{id});
    });
  });
  w.on_job('social.result',({id})=>{
    const r=w.db.prepare('SELECT * FROM messenger_requests WHERE id=?').get(id);
    if(!r||r.announced_at!=null||!['accepted','rejected'].includes(r.status))return;
    tx(w.db,()=>{
      if(r.status==='accepted'){
        if(r.kind==='friend')saveFriend(w,r.from_id,r.to_id);
        else {
          const valid=w.db.prepare('SELECT 1 FROM chat_groups g JOIN chat_group_members m ON g.id=m.group_id WHERE g.id=? AND g.owner_id=? AND m.actor_id=?').get(r.group_id,r.from_id,r.from_id);
          if(!valid){w.db.prepare("UPDATE messenger_requests SET status='cancelled',reason='邀请已失效' WHERE id=?").run(id);}
          else {
            w.db.prepare('INSERT OR IGNORE INTO chat_group_members VALUES(?,?,?)').run(r.group_id,r.to_id,w.now());
            planReview(w,r.group_id,r.to_id);
          }
        }
      }
      w.db.prepare('UPDATE messenger_requests SET announced_at=? WHERE id=?').run(w.now(),id);
      learn(w,r.from_id,r.result_event_id,'social.result');
    });
    const result=w.db.prepare('SELECT * FROM messenger_requests WHERE id=?').get(id);
    w.emit('social.changed',{id:r.group_id,request:publicRequest(w,result)});
  });
  w.on_job('social.group.consider',({id,actor})=>{
    const g=w.db.prepare('SELECT g.* FROM chat_groups g JOIN chat_group_members m ON g.id=m.group_id WHERE g.id=? AND m.actor_id=?').get(id,actor);
    if(!g||actor===w.playerId())return;
    const relation=rel(w,actor,g.owner_id);
    const chance=relation.affinity<=-70||relation.trust<=-70?1:Math.max(0.01,Math.min(0.65,(-relation.affinity-relation.trust)/200));
    if(w.rng.chance(chance)){removeMember(w,id,actor,actor,'left');return;}
    planReview(w,id,actor,12*HOUR);
  });
}
export function socialRoutes(route,w){
  route('POST','/api/messenger/contacts/:id/remove',p=>removeContact(w,decodeURIComponent(p.id)));
  route('GET','/api/messenger/requests',()=>requests(w));
  route('POST','/api/messenger/requests/read',(_,body)=>{
    w.requireApp('xingxun');
    const ids=body?.ids;
    if(!Array.isArray(ids)||ids.length>100||!ids.every(Number.isSafeInteger))throw new Error('请选择通知');
    const r=w.db.prepare('UPDATE messenger_requests SET read_at=? WHERE from_id=? AND announced_at IS NOT NULL AND read_at IS NULL AND id IN (SELECT value FROM json_each(?))').run(w.now(),w.playerId(),JSON.stringify(ids));
    return {marked:Number(r.changes)};
  });
  route('POST','/api/messenger/groups/:id/invite',(p,b)=>({requests:inviteGroup(w,decodeURIComponent(p.id),b?.members)}));
  route('POST','/api/messenger/groups/:id/members/:actor/remove',p=>kickMember(w,decodeURIComponent(p.id),decodeURIComponent(p.actor)));
  route('POST','/api/messenger/groups/:id/leave',p=>leaveGroup(w,decodeURIComponent(p.id)));
}
