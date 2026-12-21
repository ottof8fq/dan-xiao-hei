import { updateState } from '../src/actors.js';
// 助理：常驻、秒回、开局建档、应用商店。这里只测程序规则（AI 怎么说话在 live/ 里用真 DeepSeek 测）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, jobsOf } from './helpers.js';
import { getActor, listActors } from '../src/actors.js';
import { ASSISTANT_ID, setProfile, onboardingState, assistantContext } from '../src/agents/assistant.js';
import { editionCandidates } from '../src/agents/director.js';
import { findLeaks } from '../src/ai/guard.js';
import { SEC, HOUR, DAY } from '../src/time.js';

const fresh = () => makeWorld({ onboarding: true });

test('助理一开局就在联系人里、置顶；它不是 NPC，不会被当成新闻人物、不会自己“想事情”', () => {
  const w = fresh();
  const chats = w.chats();
  assert.equal(chats[0].id, ASSISTANT_ID);
  assert.equal(chats[0].pinned, true);
  assert.equal(getActor(w, ASSISTANT_ID).kind, 'assistant');
  assert.ok(!listActors(w, ['npc']).some((a) => a.id === ASSISTANT_ID));
});

test('新终端开机：几秒后助理先开口（排了一个开机事件）', () => {
  const w = fresh();
  const boot = jobsOf(w, 'assistant.event');
  assert.equal(boot.length, 1);
  assert.ok(boot[0].due_at - w.now() <= 5 * SEC);
});

test('助理秒回：消息不走星际线路，1～2 秒内就排上“回复”；连发几条只回一次', async () => {
  const w = fresh();
  w.playerSend(ASSISTANT_ID, '你好');
  w.playerSend(ASSISTANT_ID, '在吗');
  await w.advance(1 * SEC);
  const m = w.db.prepare('SELECT * FROM messages WHERE to_id = ?').all(ASSISTANT_ID);
  assert.ok(m.every((x) => x.delivered_at && x.delivered_at - x.sent_at <= 500), '半秒内送达');
  const replies = jobsOf(w, 'assistant.reply');
  assert.equal(replies.length, 1, '只排一次回复');
  assert.ok(replies[0].due_at - w.now() <= 2 * SEC);
});

test('助理半夜也秒回（不睡觉）', async () => {
  const w = fresh();
  await w.advance(17 * HOUR); // 新港凌晨 1 点
  w.playerSend(ASSISTANT_ID, '睡不着');
  await w.advance(1 * SEC);
  assert.equal(jobsOf(w, 'assistant.reply').length, 1);
});

test('开局建档：按顺序问名字、性别、飞船、账号；程序检查合不合格', () => {
  const w = fresh();
  assert.deepEqual(onboardingState(w).missing, ['name', 'gender', 'ship', 'assistant', 'handle']);
  assert.match(assistantContext(w).task, /怎么称呼/);
  assert.equal(setProfile(w, 'name', '').ok, false);
  assert.equal(setProfile(w, 'name', '周铁山').ok, false, '不能和有名有姓的 NPC 重名');
  assert.equal(setProfile(w, 'name', '「林舟」').ok, true);
  assert.equal(getActor(w, 'player:me').name, '林舟', '引号去掉');
  assert.equal(setProfile(w, 'gender', '是个姑娘').ok, false, '只认男/女/不说');
  assert.equal(setProfile(w, 'gender', '女生').value, '女');
  assert.equal(setProfile(w, 'ship', '青鸟号').ok, true);
  assert.equal(setProfile(w, 'handle', 'Lin Zhou!').ok, false);
  assert.equal(setProfile(w, 'handle', 'old_zhou').ok, false, '账号被老周占了');
  assert.equal(setProfile(w, 'handle', '@LinZhou_7').value, 'linzhou_7');
  assert.equal(setProfile(w,'assistant','团子').ok,true);
  const s = onboardingState(w);
  assert.deepEqual(s.missing, []);
  assert.equal(s.nextApp,null);
  assert.match(assistantContext(w).task, /星讯/);
});

test('改名以后，本来就认识你的老周、小满，记忆和印象里的名字也跟着换', () => {
  const w = fresh();
  setProfile(w, 'name', '林舟');
  setProfile(w, 'ship', '青鸟号');
  const mem = w.db.prepare("SELECT text FROM memories WHERE actor_id IN ('npc:zhou','npc:xiaoman')").all().map((r) => r.text).join('\n');
  assert.doesNotMatch(mem, /无名船长/);
  assert.match(mem, /林舟/);
  assert.equal(getActor(w, 'player:me').persona.occupation, '青鸟号的船长');
  const note = w.db.prepare("SELECT note FROM relationships WHERE a = 'npc:xiaoman' AND b = 'player:me'").get().note;
  assert.doesNotMatch(note ?? '', /无名船长/);
});

test('应用商店：没装就用不了（聊天只剩助理），装好后助理会来讲怎么用', () => {
  const w = fresh();
  updateState(w,w.playerId(),{apps:[]});
  assert.throws(() => w.playerSend('npc:zhou', '在吗'), (e) => e.code === 'app_required' && e.app === 'xingxun');
  assert.throws(() => w.feed(), (e) => e.app === 'echo');
  assert.throws(() => w.news(), (e) => e.app === 'times');
  assert.throws(() => w.bank(), (e) => e.app === 'bank');
  const market = w.apps().find((a) => a.id === 'market');
  assert.equal(market.available, true, '星际集市已经上架');
  assert.equal(market.installed, true, '星际集市与桌面图标是同一个预装应用');
  assert.equal(w.installApp('market').already, true);
  assert.equal(w.installApp('xingxun').ok, true);
  w.playerSend('npc:zhou', '在吗');
  assert.ok(jobsOf(w, 'assistant.event').some((j) => JSON.parse(j.payload).app === 'xingxun'));
  assert.ok(w.apps().find((a) => a.id === 'xingxun').installed);
});

test('没装星讯时也照样收得到消息，只是看不了；助理看得到“谁发来几条”，看不到内容', async () => {
  const w = fresh();
  updateState(w,w.playerId(),{apps:[]});
  w.sendMessage('npc:zhou', 'player:me', '上回那批货的事你还记得吧');
  await w.advance(2 * 60 * SEC);
  assert.equal(w.chats().length, 1, '只有助理');
  const ctx = assistantContext(w);
  assert.match(ctx.notifications, /周铁山 1 条/);
  assert.doesNotMatch(JSON.stringify(ctx), /那批货/);
});

test('助理拿到的材料里没有任何人的秘密，也没有隐藏真相', () => {
  const w = fresh();
  const ctx = JSON.stringify(assistantContext(w, { query: '苏蔓 维克 航线 红骷髅 头目 大断联 真相 中继站' }));
  assert.doesNotMatch(ctx, /卖给维克|买航线|红骷髅的头目|教团当年|能读取经过的私信/);
});

test('助理可以说自己是 AI，但不能冒出技术词和现代地球词', () => {
  assert.equal(findLeaks('我是这台终端的 AI 助理，挂着白标的', { assistant: true }).length, 0);
  assert.ok(findLeaks('我是 DeepSeek 驱动的', { assistant: true }).length);
  assert.ok(findLeaks('加我微信吧', { assistant: true }).length);
  assert.ok(findLeaks('我是AI', {}).length, 'NPC 说自己是 AI 仍然算露馅');
});

test('和助理的私聊不会变成新闻线索', async () => {
  const w = fresh();
  w.playerSend(ASSISTANT_ID, '我打算去劫商会的船');
  await w.advance(1 * DAY);
  assert.doesNotMatch(JSON.stringify(editionCandidates(w, 0)), /劫商会/);
});

test('老存档（没有助理）读档时自动补上助理，功能全开', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { World } = await import('../src/world.js');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'xj-')), 'old.db');
  const w = World.create({ path: file, provider: null, autoJobs: false });
  w.db.prepare('DELETE FROM actors WHERE id = ?').run(ASSISTANT_ID);
  w.close();
  const w2 = World.open({ path: file, provider: null });
  assert.ok(getActor(w2, ASSISTANT_ID));
  assert.doesNotThrow(() => w2.news());
  w2.close();
});
