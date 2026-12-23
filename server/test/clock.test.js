import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';
import { schedule } from '../src/jobs.js';
import { localHour, HOUR, MIN } from '../src/time.js';
import { systemOffset } from '../src/starmap.js';

test('关掉游戏 = 世界暂停：不调用 start 时，现实时间过去了游戏时间也不动', async () => {
  const w = makeWorld();
  const t0 = w.now();
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(w.now(), t0);
});

test('开着游戏 = 1:1 现实时间流逝', async () => {
  const w = makeWorld();
  const t0 = w.now();
  w.start();
  await new Promise((r) => setTimeout(r, 3300));
  w.stop();
  const passed = w.now() - t0;
  assert.ok(passed >= 1800 && passed <= 3500, `应该过了约 2～3 秒，实际 ${passed}ms`);
  const t1 = w.now();
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(w.now(), t1, '暂停后不再走');
});

test('快进时，中间的任务严格按时间顺序执行，执行时的“现在”就是任务的时间', async () => {
  const w = makeWorld();
  const seen = [];
  w.on_job('probe', ({ n }) => seen.push({ n, at: w.now() }));
  const t0 = w.now();
  for (const n of [5, 1, 3, 2, 4]) schedule(w, 'probe', t0 + n * HOUR, { n });
  await w.advance(10 * HOUR);
  assert.deepEqual(seen.map((s) => s.n), [1, 2, 3, 4, 5]);
  for (const s of seen) assert.equal(s.at, t0 + s.n * HOUR);
  assert.equal(w.now(), t0 + 10 * HOUR);
});

test('任务里再排的任务，如果还在快进范围内，同一次快进里也会执行', async () => {
  const w = makeWorld();
  let count = 0;
  w.on_job('chain', () => { count++; if (count < 5) schedule(w, 'chain', w.now() + 30 * MIN); });
  schedule(w, 'chain', w.now() + MIN);
  await w.advance(5 * HOUR);
  assert.equal(count, 5);
});

test('“睡觉”快进到玩家所在星系的当地 7:30', async () => {
  const w = makeWorld();
  await w.advance(14 * HOUR); // 开局 08:00 → 22:00
  await w.sleep();
  const h = localHour(w.now(), systemOffset(w, 'xingang'));
  assert.ok(Math.abs(h - 7.5) < 0.01, `醒来应在 7:30，实际 ${h}`);
});

test('睡眠应用将世界推进到玩家当地次日 00:00', async () => {
  const w = makeWorld();
  const from = w.now();
  const offset = systemOffset(w, 'xingang');
  const result = await w.sleepUntilMidnight();
  assert.equal(localHour(w.now(), offset), 0);
  assert.equal(result.from, from);
  assert.equal(result.to, w.now());
  assert.equal(result.to - from, 16 * HOUR);
  assert.match(result.nowText, /^星历\d+年\d+月\d+日 00:00$/);

  const midnight = w.now();
  await w.sleepUntilMidnight();
  assert.equal(w.now() - midnight, 24 * HOUR, '零点再次睡眠应推进到下一个零点');
});

test('一个任务出错不会卡住世界，后面的任务照常执行', async () => {
  const w = makeWorld();
  const ran = [];
  w.on_job('boom', () => { throw new Error('故意出错'); });
  w.on_job('ok', () => ran.push(1));
  schedule(w, 'boom', w.now() + MIN);
  schedule(w, 'ok', w.now() + 2 * MIN);
  await w.advance(HOUR);
  assert.deepEqual(ran, [1]);
  assert.equal(w.db.prepare("SELECT status FROM jobs WHERE kind = 'boom'").get().status, 'failed');
});

test('日常任务（报纸、群演、关注度、物价）会一轮接一轮地排下去，世界不会停摆', async () => {
  const { World } = await import('../src/world.js');
  const w = World.create({ provider: null }); // 没接 AI：AI 任务会失败，但必须照样排下一轮
  await w.advance(3 * 24 * HOUR);
  const pending = new Set(w.db.prepare("SELECT kind FROM jobs WHERE status = 'pending'").all().map((r) => r.kind));
  for (const k of ['attention', 'crowd', 'edition', 'prices.drift', 'npc.think']) assert.ok(pending.has(k), `${k} 应该还在排队`);
  const ran = (k) => w.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE kind = ? AND status IN ('done','failed')").get(k).n;
  assert.ok(ran('attention') >= 70, `关注度每小时算一次，三天应该约 72 次，实际 ${ran('attention')}`);
  assert.ok(ran('edition') >= 3, '三天出三期报纸');
  assert.ok(ran('crowd') >= 20, '群演每 3 小时一次');
});
