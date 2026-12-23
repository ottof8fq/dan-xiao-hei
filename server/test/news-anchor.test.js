import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';
import { record, VIS } from '../src/ledger.js';
import { publishDailyEchoPost } from '../src/agents/director.js';
import { DAILY_NEWS_ANCHOR } from '../src/seed.js';
import { getActor, isProtectedActor } from '../src/actors.js';

test('固定新闻播报员每天发布今日新闻，且不能加好友或被拉黑', async t => {
  const w = makeWorld({ onboarding: true });
  t.after(() => w.close());
  w.db.prepare("UPDATE actors SET state=json_set(state,'$.apps',json_array('echo','xingxun')) WHERE id=?").run(w.playerId());
  assert.equal(w.apps().some(a => a.id === 'times'), false);
  const newsId = record(w, { type: 'news', actor: 'org:times', visibility: VIS.PUBLIC, payload: { title: '港口完成换班', body: '今日港口运行平稳。', rank: 1 } });
  const postId = publishDailyEchoPost(w, { stories: [newsId] });
  assert.ok(postId);
  const post = w.db.prepare("SELECT * FROM events WHERE id=? AND type='post'").get(postId);
  assert.equal(post.actor, DAILY_NEWS_ANCHOR);
  assert.match(JSON.parse(post.payload).text, /港口完成换班/);
  const view = w.viewProfile(DAILY_NEWS_ANCHOR);
  assert.equal(view.kind, 'npc');
  assert.equal(view.name, '宇宙新闻');
  assert.equal(view.handle, '宇宙新闻');
  await assert.rejects(() => w.befriend(DAILY_NEWS_ANCHOR), /不接受好友申请/);
  assert.equal(isProtectedActor(getActor(w, DAILY_NEWS_ANCHOR)), true);
  assert.equal(publishDailyEchoPost(w, { stories: [newsId] }), null);
});
