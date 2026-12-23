import { getActor, listActors, isProtectedActor } from './actors.js';
import { rowToEvent } from './ledger.js';

const idOf = p => Number(p.id);
const defaultImageOf = (actor,text='') => ({
  'npc:xiaoman': '/art/rotor.png',
  'npc:ella': '/art/skyline.png',
  'crowd:dock_cat': String(text).includes('饭都凉了') ? '/art/morning.png' : null,
}[actor] ?? null);
const tagsOf = (text, supplied = []) => {
  const source=String(text ?? ''), explicit=[...source.matchAll(/#([\p{L}\p{N}_-]{1,24})/gu)].map(m => m[1]);
  const selected=Array.isArray(supplied)?supplied.map(tag=>String(tag).trim().replace(/^#+/,'')).filter(tag=>/^[\p{L}\p{N}_-]{1,24}$/u.test(tag)):[];
  const combined=[...new Set([...selected,...explicit])].slice(0,4);
  if(combined.length)return combined;
  const rules=[['维修',['修','扳手','推进器','帆板','关节']],['港口',['港口','泊位','停泊','码头','航道']],['矿业',['矿','矿脉','矿石']],['生活',['饭','面','吃','菜','家']],['航行',['船','飞船','货船','航段']],['新闻',['征集','线索','委员会','新规']]];
  return rules.filter(([,words])=>words.some(word=>source.includes(word))).map(([tag])=>tag).slice(0,3);
};

function postView(w, row) {
  const event = rowToEvent(row), author = getActor(w, event.actor), me = w.playerId();
  const counts = w.db.prepare("SELECT kind, COUNT(*) AS n FROM echo_actions WHERE post_id=? GROUP BY kind").all(event.id);
  const count = kind => Number(counts.find(x => x.kind === kind)?.n ?? 0);
  const commentCount = Number(w.db.prepare('SELECT COUNT(*) AS n FROM echo_comments WHERE post_id=?').get(event.id).n);
  return {
    id: event.id, t: event.t, author: { id: author.id, name: author.name, handle: author.handle, occupation: author.persona?.occupation ?? '', location: w.systemName(author.location), protected: isProtectedActor(author) },
    text: event.payload.text ?? '', image: event.payload.image ?? defaultImageOf(event.actor,event.payload.text), tags: event.payload.tags ?? tagsOf(event.payload.text),
    likes: count('like'), reposts: count('repost'), comments: commentCount,
    liked: !!w.db.prepare("SELECT 1 FROM echo_actions WHERE actor_id=? AND post_id=? AND kind='like'").get(me, event.id),
    reposted: !!w.db.prepare("SELECT 1 FROM echo_actions WHERE actor_id=? AND post_id=? AND kind='repost'").get(me, event.id),
  };
}

function filteredFeed(w, { tab = 'home', q = '', tag = '', limit = 60 } = {}) {
  const me = w.playerId(), blocked = w.db.prepare('SELECT actor_id FROM echo_blocks WHERE owner_id=?').all(me).map(x => x.actor_id);
  const params = [w.now()];
  let sql = "SELECT e.* FROM events e WHERE e.type='post' AND e.t<=?";
  if (tab === 'mine') { sql += ' AND e.actor=?'; params.push(me); }
  else if (tab === 'following') {
    sql += ' AND (e.actor=? OR e.actor IN (SELECT actor_id FROM messenger_contacts WHERE owner_id=?))'; params.push(me, me);
  }
  if (blocked.length) { sql += ` AND e.actor NOT IN (${blocked.map(() => '?').join(',')})`; params.push(...blocked); }
  const needle = String(q || tag).trim().replace(/^#/, '').slice(0, 80);
  sql += ' ORDER BY e.t DESC, e.id DESC LIMIT ?'; params.push(Math.max(1, Math.min(100, Number(limit) || 60)));
  let posts = w.db.prepare(sql).all(...params).map(row => postView(w, row));
  if (needle) { const lower=needle.toLowerCase(); posts=posts.filter(p => p.text.toLowerCase().includes(lower) || p.tags.some(t=>t.toLowerCase()===lower) || p.author.name.toLowerCase().includes(lower) || String(p.author.handle??'').toLowerCase().includes(lower) || String(p.author.location??'').toLowerCase().includes(lower)); }
  const day = w.now() - 24 * 60 * 60 * 1000;
  const trending = w.db.prepare("SELECT e.payload FROM events e WHERE e.type='post' AND e.t>=? ORDER BY e.heat DESC, e.t DESC LIMIT 100").all(day);
  const tagCounts = new Map();
  for (const row of trending) { const payload=JSON.parse(row.payload || '{}'); for (const tagName of tagsOf(payload.text,payload.tags)) tagCounts.set(tagName, (tagCounts.get(tagName) || 0) + 1); }
  const hotTags = [...tagCounts].sort((a,b)=>b[1]-a[1]).slice(0,7).map(([name,count])=>({name,count}));
  const planets = w.db.prepare(`SELECT s.id,s.name,COUNT(e.id) AS activity FROM systems s LEFT JOIN events e
    ON e.location=s.id AND e.type='post' AND e.t>=? GROUP BY s.id ORDER BY activity DESC,s.name LIMIT 3`).all(day)
    .map(x=>({id:x.id,name:x.name,activity:Number(x.activity)}));
  return { posts, hotTags, planets, now: w.now() };
}

function commentView(w, row) {
  const author = getActor(w, row.actor_id);
  return { id: row.id, actor: { id: author.id, name: author.name, handle: author.handle }, text: row.text, t: row.created_at, generated: !!row.generated };
}

async function makeComments(w, postId, amount = 3) {
  const post = w.db.prepare("SELECT * FROM events WHERE id=? AND type='post'").get(postId);
  if (!post) throw new Error('找不到这篇帖子');
  const actors = listActors(w, ['npc','crowd']).filter(a => a.id !== post.actor).slice(0, 12);
  if (!actors.length) return [];
  const already = Number(w.db.prepare('SELECT COUNT(*) AS n FROM echo_comments WHERE post_id=?').get(postId).n);
  const picks = Array.from({length:Math.min(3,Math.max(1,amount))},(_,i)=>actors[(already+i)%actors.length]);
  let texts = [];
  try {
    const author = getActor(w, post.actor);
    const result = await w.ai.call('crowd', { actorId: picks[0].id, system: '你是星网上的真实用户。严格根据给定人物职业、性格和表达习惯写简短评论，不替人物编造不存在的经历。每条评论独立，最多两句。只输出 JSON。', user: JSON.stringify({ post: JSON.parse(post.payload || '{}').text || '', postAuthor: author?.name, commenters: picks.map(a=>({id:a.id,name:a.name,occupation:a.persona?.occupation,personality:a.persona?.personality,speech:a.persona?.speech})), count:picks.length }), maxTokens:500 });
    texts = Array.isArray(result.data?.comments) ? result.data.comments.map(x=>String(x.text??'').trim()) : [];
  } catch {}
  const fallback = ['这段我也刚好遇到，记下来了。','看起来挺有意思，想知道后来怎么样了。','说得很像我认识的一位朋友。'];
  const inserted=[];
  picks.forEach((actor,i)=>{
    const text=(texts[i]||fallback[(already+i)%fallback.length]).slice(0,240);
    const result=w.db.prepare('INSERT INTO echo_comments(post_id,actor_id,text,created_at,generated) VALUES(?,?,?,?,1)').run(postId,actor.id,text,w.now());
    inserted.push(commentView(w,w.db.prepare('SELECT * FROM echo_comments WHERE id=?').get(Number(result.lastInsertRowid))));
  });
  return inserted;
}

export function echoRoutes(route, w) {
  route('GET','/api/echo/feed',(_,__,q)=>filteredFeed(w,{tab:q.get('tab')??'home',q:q.get('q')??'',tag:q.get('tag')??'',limit:q.get('limit')??60}));
  route('POST','/api/echo/posts',(_,body)=>{
    w.requireApp('echo');
    const text=String(body.text??'').trim().slice(0,600); if(!text)throw new Error('帖子内容不能为空');
    const me=getActor(w,w.playerId()), tags=tagsOf(text,body.tags);
    const {record,VIS}=requireLedger();
    const id=record(w,{type:'post',actor:me.id,visibility:VIS.PUBLIC,payload:{text,image:typeof body.image==='string'?body.image.slice(0,500):null,tags},magnitude:1,location:me.location});
    return postView(w,w.db.prepare('SELECT * FROM events WHERE id=?').get(id));
  });
  for(const kind of ['like','repost'])route('POST',`/api/echo/posts/:id/${kind}`,(p)=>{
    w.requireApp('echo'); const postId=idOf(p);
    if(!w.db.prepare("SELECT 1 FROM events WHERE id=? AND type='post'").get(postId))throw new Error('找不到这篇帖子');
    const me=w.playerId(),old=w.db.prepare('SELECT 1 FROM echo_actions WHERE actor_id=? AND post_id=? AND kind=?').get(me,postId,kind);
    if(old)w.db.prepare('DELETE FROM echo_actions WHERE actor_id=? AND post_id=? AND kind=?').run(me,postId,kind);
    else w.db.prepare('INSERT INTO echo_actions(actor_id,post_id,kind,created_at) VALUES(?,?,?,?)').run(me,postId,kind,w.now());
    return postView(w,w.db.prepare('SELECT * FROM events WHERE id=?').get(postId));
  });
  route('GET','/api/echo/posts/:id/comments',async(p,__,q)=>{
    w.requireApp('echo'); const postId=idOf(p);
    let rows=w.db.prepare('SELECT * FROM echo_comments WHERE post_id=? ORDER BY id LIMIT 3').all(postId);
    if(!rows.length){await makeComments(w,postId,3);rows=w.db.prepare('SELECT * FROM echo_comments WHERE post_id=? ORDER BY id LIMIT 3').all(postId);}
    return rows.map(row=>commentView(w,row));
  });
  route('POST','/api/echo/posts/:id/comments',async(p,body)=>{
    w.requireApp('echo'); const postId=idOf(p);
    if(body.more)return makeComments(w,postId,3);
    const text=String(body.text??'').trim().slice(0,240);if(!text)throw new Error('评论不能为空');
    const result=w.db.prepare('INSERT INTO echo_comments(post_id,actor_id,text,created_at,generated) VALUES(?,?,?,?,0)').run(postId,w.playerId(),text,w.now());
    return commentView(w,w.db.prepare('SELECT * FROM echo_comments WHERE id=?').get(Number(result.lastInsertRowid)));
  });
  route('POST','/api/echo/blocks/:id',p=>{
    w.requireApp('echo'); const target=decodeURIComponent(p.id),actor=getActor(w,target);if(!actor)throw new Error('找不到这个人');if(isProtectedActor(actor))throw new Error('宇宙新闻不能被拉黑');
    w.db.prepare('INSERT OR IGNORE INTO echo_blocks(owner_id,actor_id,created_at) VALUES(?,?,?)').run(w.playerId(),target,w.now());return {ok:true};
  });
}

import { record as recordEvent, VIS } from './ledger.js';
function requireLedger(){return {record:recordEvent,VIS};}
