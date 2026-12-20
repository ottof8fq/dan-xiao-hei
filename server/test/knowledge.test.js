import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';
import { knowsEvent, record, VIS } from '../src/ledger.js';
import { buildContext } from '../src/agents/npc.js';
import { chatUser, npcSystem } from '../src/ai/prompts.js';
import { applyActions, resolveDeed } from '../src/judge.js';
import { editionCandidates } from '../src/agents/director.js';
import { getActor } from '../src/actors.js';
import { HOUR, MIN, DAY } from '../src/time.js';

const SECRET = '我在琥珀站七号仓库藏了三箱曲速燃料';

function packageFor(w, id, incoming = ['在吗']) {
  const npc = getActor(w, id);
  return npcSystem(npc) + chatUser(buildContext(w, npc, { query: incoming.join(' ') }), { other: { name: '无名船长' }, history: [], incoming });
}

test('私信只有收件人在“送达”后才知道；别人永远不知道', async () => {
  const w = makeWorld();
  const id = w.playerSend('npc:zhou', SECRET);
  assert.equal(knowsEvent(w, 'npc:zhou', id), false, '还没送达');
  await w.advance(MIN);
  assert.equal(knowsEvent(w, 'npc:zhou', id), true, '送达后才知道');
  assert.equal(knowsEvent(w, 'npc:xiaoman', id), false);
  assert.equal(knowsEvent(w, 'npc:vic', id), false);
});

test('别的 NPC 拿到的那包文字里根本没有这个秘密', async () => {
  const w = makeWorld();
  w.playerSend('npc:zhou', SECRET);
  await w.advance(10 * HOUR);
  for (const id of ['npc:xiaoman', 'npc:vic', 'npc:ella', 'npc:suman']) {
    assert.ok(!packageFor(w, id).includes('七号仓库'), `${id} 不该知道`);
  }
});

test('秘密会通过人传人扩散：老周告诉小满之后，小满才知道', async () => {
  const w = makeWorld();
  w.playerSend('npc:zhou', SECRET);
  await w.advance(MIN);
  const r = await applyActions(w, getActor(w, 'npc:zhou'), [{ type: 'tell', to: '林小满', text: '船长说他在琥珀站七号仓库藏了三箱燃料，你别往外说' }]);
  assert.equal(r[0].ok, true);
  assert.ok(!packageFor(w, 'npc:xiaoman').includes('七号仓库'), '消息在路上，还没送到');
  await w.advance(10 * MIN);
  const seen = w.db.prepare("SELECT * FROM messages WHERE to_id = 'npc:xiaoman' AND from_id = 'npc:zhou'").get();
  assert.ok(seen.delivered_at, '已送达');
  assert.ok(knowsEvent(w, 'npc:xiaoman', seen.event_id));
  assert.ok(!packageFor(w, 'npc:ella').includes('七号仓库'), '艾拉仍然不知道');
});

test('不认识的人不能随便私信（AI 不能凭空“认识”谁）', async () => {
  const w = makeWorld();
  const r = await applyActions(w, getActor(w, 'npc:zhou'), [{ type: 'tell', to: '维克', text: '你好' }]);
  assert.equal(r[0].ok, false);
});

test('总编辑看得见“留下痕迹的事”，看不见私聊和幕后主使', async () => {
  const w = makeWorld();
  const msg = w.playerSend('npc:vic', '商会明天有一艘货船经过灰烬带，我把航线给你，干完分我三成');
  await w.advance(10 * MIN);
  const start = record(w, { type: 'deed.start', actor: 'npc:vic', visibility: VIS.PRIVATE, cause_id: msg, payload: { summary: '维克决定劫商会的货船' } });
  const { outcomeId } = resolveDeed(w, { actorId: 'npc:vic', startId: start, kind: 'raid', target: '星环商会', plan: '劫商会货船', chance: 1, magnitude: 55 });
  const cands = editionCandidates(w, w.now() - 24 * HOUR);
  const ids = cands.map((c) => c.id);
  assert.ok(ids.includes(outcomeId), '劫船的结果是线索');
  assert.ok(!ids.includes(msg), '私信不是线索');
  assert.ok(!ids.includes(start), '“决定去劫”是心里的事，不是线索');
  const text = JSON.stringify(cands);
  assert.ok(!text.includes('无名船长'), '看不到玩家是幕后主使');
  assert.ok(!text.includes('维克'), '只看到“红色骷髅快船”，不知道是维克');
  assert.ok(text.includes('骷髅'));
});

test('因果链：从劫船的结果一路能追到玩家那条私信', async () => {
  const w = makeWorld();
  const { causeChain } = await import('../src/ledger.js');
  const msg = w.playerSend('npc:vic', '干一票吧');
  await w.advance(10 * MIN);
  const start = record(w, { type: 'deed.start', actor: 'npc:vic', visibility: VIS.PRIVATE, cause_id: msg, payload: {} });
  const { outcomeId } = resolveDeed(w, { actorId: 'npc:vic', startId: start, kind: 'raid', target: '星环商会', plan: '劫船', chance: 1, magnitude: 55 });
  const chain = causeChain(w, outcomeId).map((e) => e.id);
  assert.deepEqual(chain, [outcomeId, start, msg]);
});

test('NPC 自己想下一步时，能看到最近聊到哪了（只有自己看过的部分）', async () => {
  const w = makeWorld();
  const { recentChats } = await import('../src/agents/npc.js');
  w.playerSend('npc:vic', '商会后天有艘燃料船走灰烬带，护航只有一艘');
  await w.advance(2 * MIN); // 送达了，但维克还没看
  assert.equal(recentChats(w, 'npc:vic').length, 0, '没看过的消息不算');
  w.db.prepare('UPDATE messages SET read_at = ? WHERE to_id = ?').run(w.now(), 'npc:vic');
  const c = recentChats(w, 'npc:vic');
  assert.equal(c[0].name, '无名船长');
  assert.match(c[0].lines.join('\n'), /燃料船/);
});

test('公开的劫船消息不会带出内情：AI 在目标里夹带“苏蔓给的航线”，旁人看到的版本里也没有苏蔓和维克', async () => {
  const w = makeWorld();
  const start = record(w, { type: 'deed.start', actor: 'npc:vic', visibility: VIS.PRIVATE, payload: { summary: '维克决定劫船' } });
  const { outcomeId } = resolveDeed(w, { actorId: 'npc:vic', startId: start, kind: 'raid', target: '星环商会货船（苏蔓给的航线）', plan: '按苏蔓给的航线堵船', chance: 1, magnitude: 55 });
  const ev = w.db.prepare('SELECT payload FROM events WHERE id = ?').get(outcomeId);
  const pub = JSON.parse(ev.payload).public_summary;
  assert.doesNotMatch(pub, /苏蔓|维克|刀疤|航线/, pub);
  assert.match(pub, /星环商会的船/);
  const cands = editionCandidates(w, w.now() - DAY);
  assert.doesNotMatch(JSON.stringify(cands), /苏蔓|维克/);
});

test('别的公开行动（散布消息）也一样：旁人看到的文字里不该出现幕后的人', async () => {
  const w = makeWorld();
  const { scrubNames } = await import('../src/judge.js');
  const vic = getActor(w, 'npc:vic');
  assert.equal(scrubNames(w, '维克托苏蔓放出风声，说老周欠钱', { actor: vic, keep: [] }), '红骷髅的快船托某人放出风声，说某人欠钱');
});
