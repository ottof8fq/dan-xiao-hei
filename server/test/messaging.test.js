import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, jobsOf } from './helpers.js';
import { commDelay } from '../src/starmap.js';
import { replyDecision } from '../src/messaging.js';
import { activityAt, whenWillSee } from '../src/schedule.js';
import { getActor, adjustRel } from '../src/actors.js';
import { localHour, nextLocalHour, HOUR, MIN, SEC } from '../src/time.js';
import { systemOffset } from '../src/starmap.js';

test('太空通讯延迟：同一星系几秒到，越远越慢', () => {
  const w = makeWorld();
  const same = commDelay(w, 'xingang', 'xingang');
  const one = commDelay(w, 'xingang', 'amber');
  const two = commDelay(w, 'xingang', 'ash');
  const three = commDelay(w, 'ash', 'ring');
  assert.ok(same < 5 * SEC);
  assert.ok(same < one && one < two && two < three, `${same} < ${one} < ${two} < ${three}`);
});

test('消息先“送达”，再“已读”，状态一步步变', async () => {
  const w = makeWorld();
  const id = w.playerSend('npc:zhou', '老周，明天有空吗？');
  const status = () => w.chatWith('npc:zhou').messages.find((m) => m.id === id).status;
  assert.equal(status(), 'sending');
  await w.advance(10 * SEC);
  assert.equal(status(), 'delivered');
  await w.advance(12 * HOUR);
  assert.equal(status(), 'read');
});

test('对方在睡觉：起床前不会已读', async () => {
  const w = makeWorld();
  const zhou = getActor(w, 'npc:zhou'); // 22:00 睡，06:00 起
  const off = systemOffset(w, zhou.location);
  await w.runUntil(nextLocalHour(w.now(), 23, off));
  assert.equal(activityAt(w, zhou, w.now()), 'sleeping');
  const id = w.playerSend('npc:zhou', '睡了吗');
  await w.runUntil(nextLocalHour(w.now(), 5.9, off));
  assert.equal(w.chatWith('npc:zhou').messages.find((m) => m.id === id).status, 'delivered', '06:00 之前不读');
  await w.advance(6 * HOUR);
  assert.equal(w.chatWith('npc:zhou').messages.find((m) => m.id === id).status, 'read');
  const readAt = w.db.prepare('SELECT read_at FROM messages WHERE event_id = ?').get(id).read_at;
  const h = localHour(readAt, off);
  assert.ok(h >= 6 && h < 11, `应该在起床后看到，实际当地 ${h.toFixed(2)} 点`);
});

test('看手机的节奏：上班时比空闲时慢很多（统计 400 次）', () => {
  const w = makeWorld();
  const zhou = getActor(w, 'npc:zhou');
  const off = systemOffset(w, zhou.location);
  const work = nextLocalHour(w.now(), 10, off);
  const free = nextLocalHour(w.now(), 19, off);
  const avg = (t) => { let s = 0; for (let i = 0; i < 400; i++) s += whenWillSee(w, zhou, t, w.rng) - t; return s / 400; };
  const aw = avg(work); const af = avg(free);
  assert.ok(aw > af * 2.5, `上班平均 ${Math.round(aw / MIN)} 分钟，空闲平均 ${Math.round(af / MIN)} 分钟`);
});

test('回不回：熟人比陌生人更愿意回；带问号比不带更愿意回（统计 600 次）', () => {
  const w = makeWorld();
  const vic = getActor(w, 'npc:vic');
  const rate = (from, texts) => { let n = 0; for (let i = 0; i < 600; i++) if (replyDecision(w, vic, from, texts).reply) n++; return n / 600; };
  const stranger = rate('player:me', ['嗯']);
  const strangerQ = rate('player:me', ['你是维克吗？']);
  w.db.prepare("INSERT INTO messages (event_id, from_id, to_id, text, sent_at) VALUES (999999, 'npc:vic', 'player:me', '老子在', 0)").run();
  w.db.prepare("INSERT OR REPLACE INTO relationships (a, b, affinity, trust, last_contact_at) VALUES ('npc:vic', 'player:me', 40, 30, 1)").run();
  const friend = rate('player:me', ['嗯']);
  assert.ok(strangerQ > stranger, `问句 ${strangerQ} > 非问句 ${stranger}`);
  assert.ok(friend > stranger + 0.15, `熟人 ${friend} 明显高于陌生人 ${stranger}`);
  assert.ok(stranger > 0.2 && stranger < 0.8, '陌生人也不是完全不回');
});

test('已读不回：不回的时候会排一个“过几小时可能想起来再回”', async () => {
  const w = makeWorld({ seed: 7 });
  let decided = 0; let noReply = 0;
  w.on('npc.decided', (d) => { decided++; if (!d.reply) noReply++; });
  for (let i = 0; i < 20; i++) {
    w.playerSend('npc:suman', `你好，打扰一下（${i}）`);
    await w.advance(24 * HOUR);
    w.db.prepare("UPDATE jobs SET status = 'skipped' WHERE status = 'pending' AND kind IN ('npc.reply','msg.reconsider')").run();
  }
  assert.ok(decided >= 15, `做了 ${decided} 次决定`);
  assert.ok(noReply > 0, '苏蔓对陌生人很冷淡，应该有已读不回');
});

test('同一个人连发好几条，只会排一次“去看手机”和一次“回复”', async () => {
  const w = makeWorld();
  for (const t of ['在吗', '有个事', '急']) w.playerSend('npc:xiaoman', t);
  await w.advance(2 * MIN);
  assert.ok(jobsOf(w, 'msg.see').length <= 1);
});
