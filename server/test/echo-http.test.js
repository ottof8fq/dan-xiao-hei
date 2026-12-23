import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createGameServer } from '../src/server.js';
import { makeWorld, settleRequest } from './helpers.js';
import { record, VIS } from '../src/ledger.js';
import { publishDailyEchoPost } from '../src/agents/director.js';

test('回声搜索、标签、互动、评论延展、屏蔽和星讯好友申请', async t => {
  const w=makeWorld({onboarding:true});
  t.after(()=>w.close());
  w.db.prepare("UPDATE actors SET state=json_set(state,'$.apps',json_array('echo','xingxun')) WHERE id=?").run(w.playerId());
  const server=createGameServer(w);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const base=`http://127.0.0.1:${server.address().port}/api`;
  const api=async(path,body)=>{const r=await fetch(base+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const data=await r.json();assert.equal(r.status,200,`${path}: ${data.error??''}`);return data;};
  const me=w.playerId();
  const post=await api('/echo/posts',{text:'在港口发现一只猫 #萌宠'});
  assert.equal(post.author.id,me);assert.deepEqual(post.tags,['萌宠']);
  const labeledPost=await api('/echo/posts',{text:'夜班结束，记录一次平稳靠泊。',tags:['#夜班','港口生活']});
  assert.deepEqual(labeledPost.tags,['夜班','港口生活']);
  const labeledSearch=await api('/echo/feed?tab=home&q=%23夜班');assert.ok(labeledSearch.posts.some(p=>p.id===labeledPost.id));
  const like=await api(`/echo/posts/${post.id}/like`,{});assert.equal(like.likes,1);assert.equal(like.liked,true);
  const unlike=await api(`/echo/posts/${post.id}/like`,{});assert.equal(unlike.likes,0);
  const repost=await api(`/echo/posts/${post.id}/repost`,{});assert.equal(repost.reposts,1);
  const first=await api(`/echo/posts/${post.id}/comments`);assert.equal(first.length,3);assert.ok(first.every(c=>c.actor.id!==me));
  const more=await api(`/echo/posts/${post.id}/comments`,{more:true});assert.equal(more.length,3);assert.notEqual(more[0].id,first[0].id);
  const playerComment=await api(`/echo/posts/${post.id}/comments`,{text:'@周师傅 说得对'});assert.equal(playerComment.actor.id,me);
  const search=await api('/echo/feed?tab=home&q=%23萌宠');assert.equal(search.posts.length,1);
  const otherPost=record(w,{type:'post',actor:'npc:zhou',visibility:VIS.PUBLIC,payload:{text:'周师傅的港口维修记录 #维修'},location:w.db.prepare("SELECT location FROM actors WHERE id='npc:zhou'").get().location});
  const following=await api('/echo/feed?tab=following');assert.equal(following.posts.some(p=>p.id===otherPost),true);
  await api('/messenger/contacts/npc%3Azhou',{});
  const request=await api('/messenger/requests');if(request[0]){assert.equal(request[0].actorId,'npc:zhou');settleRequest(w,request[0]);}
  const related=await api('/echo/feed?tab=following');assert.equal(related.posts.some(p=>p.id===otherPost),true);
  await api('/echo/blocks/npc%3Azhou',{});
  const blocked=await api('/echo/feed?tab=home');assert.equal(blocked.posts.some(p=>p.id===otherPost),false);

  const newsId = record(w, { type: 'news', actor: 'org:times', visibility: VIS.PUBLIC, payload: { title: '港口完成换班', body: '今日港口运行平稳。', rank: 1 } });
  publishDailyEchoPost(w, { stories: [newsId] });

  const anchorFeed = await api('/echo/feed?tab=home&q=%E5%AE%87%E5%AE%99%E6%96%B0%E9%97%BB');
  const anchorPost = anchorFeed.posts.find(p => p.author.id === 'npc:daily-news');
  assert.ok(anchorPost);
  assert.equal(anchorPost.author.protected, true);

  const reject = async (path) => {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const data = await r.json();
    assert.equal(r.status, 400, `${path}: ${data.error ?? ''}`);
    return data;
  };
  await reject('/messenger/contacts/npc%3Adaily-news');
  await reject('/echo/blocks/npc%3Adaily-news');
});
