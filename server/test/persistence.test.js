import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { World } from '../src/world.js';
import { openDb, SCHEMA_VERSION } from '../src/db.js';
import { HOUR } from '../src/time.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'xingji-')), 'save.db');

async function script(w) {
  w.playerSend('npc:zhou', '明天去琥珀站吗');
  w.playerSend('npc:xiaoman', '推进器又响了');
  await w.advance(3 * HOUR);
  w.playerTransfer('npc:xiaoman', 300, '修理费');
  await w.advance(5 * HOUR);
}

const fingerprint = (w) => JSON.stringify({
  now: w.now(),
  events: w.db.prepare('SELECT t, type, actor, payload FROM events ORDER BY id').all(),
  messages: w.db.prepare('SELECT * FROM messages ORDER BY event_id').all(),
  accounts: w.db.prepare('SELECT * FROM accounts ORDER BY id').all(),
});

test('同一个种子、同样的操作 → 完全一样的世界（可复现，方便查问题）', async () => {
  const a = World.create({ autoJobs: false, seed: 42 });
  const b = World.create({ autoJobs: false, seed: 42 });
  await script(a); await script(b);
  assert.equal(fingerprint(a), fingerprint(b));
});

test('存档 → 关掉 → 读档：时间、随机数、待办任务都接得上，和没关过的世界一模一样', async () => {
  const p = tmp();
  const a = World.create({ path: p, autoJobs: false, seed: 9 });
  a.playerSend('npc:zhou', '在吗');
  a.playerSend('npc:xiaoman', '推进器又响了');
  await a.advance(20 * 60 * 1000);
  const pendingBefore = a.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'pending'").get().n;
  const nowBefore = a.now();
  a.close();

  const b = World.open({ path: p });
  assert.equal(b.now(), nowBefore, '读档后时间不变（关掉期间世界是暂停的）');
  assert.equal(b.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'pending'").get().n, pendingBefore);
  await b.advance(10 * HOUR);

  const c = World.create({ autoJobs: false, seed: 9 });
  c.playerSend('npc:zhou', '在吗');
  c.playerSend('npc:xiaoman', '推进器又响了');
  await c.advance(20 * 60 * 1000);
  await c.advance(10 * HOUR);
  assert.equal(fingerprint(b), fingerprint(c));
  b.close();
});

test('存档带版本号；比程序新的存档会被拒绝打开（防止读坏）', () => {
  const p = tmp();
  const db = openDb(p);
  assert.equal(Number(db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get().value), SCHEMA_VERSION);
  db.prepare("UPDATE meta SET value = '999' WHERE key = 'schema_version'").run();
  db.close();
  assert.throws(() => openDb(p), /版本/);
});
