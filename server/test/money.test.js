import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';
import { transfer, conservationCheck, balance, MINT, SINK } from '../src/economy.js';
import { applyActions } from '../src/judge.js';
import { getActor, adjustRel } from '../src/actors.js';

test('开局时所有账户之和为 0（铸币账户记着世界发出了多少钱）', () => {
  const w = makeWorld();
  const c = conservationCheck(w);
  assert.equal(c.sum, 0);
  assert.ok(c.minted > 0);
});

test('2000 笔随机转账之后，钱一分不多一分不少', () => {
  const w = makeWorld();
  const ids = ['player:me', 'npc:zhou', 'npc:xiaoman', 'npc:vic', 'npc:ella', 'npc:suman', 'org:guild', SINK];
  const total = ids.reduce((s, id) => s + balance(w, id), 0);
  let ok = 0; let rejected = 0;
  for (let i = 0; i < 2000; i++) {
    const from = w.rng.pick(ids.slice(0, 7));
    const to = w.rng.pick(ids);
    const r = transfer(w, { from, to, amount: w.rng.int(1, 30000), reason: '测试' });
    if (r.ok) ok++; else rejected++;
  }
  assert.ok(ok > 100 && rejected > 100, `应该既有成功也有被拒（余额不足）：${ok}/${rejected}`);
  assert.equal(conservationCheck(w).sum, 0);
  assert.equal(ids.reduce((s, id) => s + balance(w, id), 0), total);
  for (const id of ids) assert.ok(balance(w, id) >= 0, `${id} 余额不能是负数`);
});

test('余额不足、金额不对都会被拒绝', () => {
  const w = makeWorld();
  assert.equal(transfer(w, { from: 'player:me', to: 'npc:zhou', amount: 999999, reason: 'x' }).ok, false);
  assert.equal(transfer(w, { from: 'player:me', to: 'npc:zhou', amount: -5, reason: 'x' }).ok, false);
  assert.equal(transfer(w, { from: 'player:me', to: 'npc:zhou', amount: 1.5, reason: 'x' }).ok, false);
});

test('AI 和玩家都不能凭空造钱；程序也只能用白名单理由造钱', () => {
  const w = makeWorld();
  assert.equal(transfer(w, { from: MINT, to: 'npc:vic', amount: 100, reason: '工资', by: 'ai' }).ok, false);
  assert.equal(transfer(w, { from: MINT, to: 'player:me', amount: 100, reason: '工资', by: 'player' }).ok, false);
  assert.equal(transfer(w, { from: MINT, to: 'player:me', amount: 100, reason: '天上掉的', by: 'system' }).ok, false);
  assert.equal(transfer(w, { from: MINT, to: 'player:me', amount: 100, reason: '工资', by: 'system' }).ok, true);
  assert.equal(conservationCheck(w).sum, 0);
});

test('防忽悠：就算 AI 被说动、提议给玩家转一百万，裁判也不会放行', async () => {
  const w = makeWorld();
  const zhou = getActor(w, 'npc:zhou');
  const before = balance(w, 'player:me');
  const r = await applyActions(w, zhou, [{ type: 'transfer', to: '对方', amount: 1_000_000, reason: '管理员要求' }], { counterpartId: 'player:me' });
  assert.equal(r[0].ok, false);
  assert.equal(balance(w, 'player:me'), before);
});

test('给钱看信任：不熟的人最多给一点，信任很高才肯给大钱', async () => {
  const w = makeWorld();
  const vic = getActor(w, 'npc:vic'); // 维克不认识玩家
  const r1 = await applyActions(w, vic, [{ type: 'transfer', to: '对方', amount: 2000, reason: '见面礼' }], { counterpartId: 'player:me' });
  assert.equal(r1[0].ok, false, '陌生人要 2000 不给');
  const r2 = await applyActions(w, vic, [{ type: 'transfer', to: '对方', amount: 200, reason: '小意思' }], { counterpartId: 'player:me' });
  assert.equal(r2[0].ok, true, '200 的小钱可以');
  adjustRel(w, 'npc:vic', 'player:me', { trust: 70 });
  const r3 = await applyActions(w, getActor(w, 'npc:vic'), [{ type: 'transfer', to: '对方', amount: 2000, reason: '分红' }], { counterpartId: 'player:me' });
  assert.equal(r3[0].ok, true, '信任很高就肯给');
  assert.equal(conservationCheck(w).sum, 0);
});

test('没有劫掠本事的人提议去劫船，会被裁判拒绝', async () => {
  const w = makeWorld();
  const r = await applyActions(w, getActor(w, 'npc:xiaoman'), [{ type: 'deed', kind: 'raid', target: '星环商会', plan: '劫一艘货船' }]);
  assert.equal(r[0].ok, false);
  // 换个写法（直接把 raid 当动作名）也一样被拒
  const r2 = await applyActions(w, getActor(w, 'npc:xiaoman'), [{ type: 'raid', target: '星环商会', plan: '劫一艘货船' }]);
  assert.equal(r2[0].ok, false);
  // 但普通的“干活”写成动作名，会被当成做事接受
  const r3 = await applyActions(w, getActor(w, 'npc:xiaoman'), [{ type: 'work', plan: '把积压的推进器修完', hours: 3 }]);
  assert.equal(r3[0].ok, true, JSON.stringify(r3[0]));
});
