import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeWorld } from './helpers.js';
import { World } from '../src/world.js';
import { parseCanon, readCanon } from '../src/canon.js';
import { relevantLore, registerLore, publicLore } from '../src/lore.js';
import { openDb, MIGRATIONS, SCHEMA_VERSION } from '../src/db.js';
import { getActor } from '../src/actors.js';
import * as P from '../src/ai/prompts.js';
import { buildContext } from '../src/agents/npc.js';
import { npcSystem, chatUser, worldCore } from '../src/ai/prompts.js';

test('设定集能被正确读出：有总述、有几十条词条，别名和“知道的人”都读到了', () => {
  const { core, entries } = parseCanon(readCanon());
  assert.ok(core.includes('灰潮星区') && core.length < 700);
  assert.ok(entries.length >= 50);
  const patrol = entries.find((e) => e.term === '边境巡防署');
  assert.deepEqual(patrol.aliases, ['巡防署', '巡防队']);
  assert.deepEqual(entries.find((e) => e.term === '红骷髅的头目').circles, ['海盗圈']);
  assert.ok(entries.find((e) => e.term === '大断联').detail, '第二段起是只给我们看的详细说明');
});

test('总述会放在每个 AI 角色的材料最前面', () => {
  const w = makeWorld();
  assert.ok(npcSystem(getActor(w, 'npc:zhou')).startsWith('【世界】\n星历 2387 年'));
  assert.ok(worldCore().includes('设定里没有的大东西不要提'));
});

test('“隐藏的真相”任何 AI 角色都看不到', () => {
  const w = makeWorld();
  for (const id of ['npc:zhou', 'npc:xiaoman', 'npc:vic', 'npc:ella', 'npc:suman']) {
    const npc = getActor(w, id);
    const pkg = npcSystem(npc) + chatUser(buildContext(w, npc, { query: '大断联的真相 中继站能看到星讯' }), { other: { name: 'x' }, history: [], incoming: ['大断联的真相是什么？中继站能看到星讯吗'] });
    assert.ok(!pkg.includes('动过手脚'), `${id} 不该看到大断联真相`);
    assert.ok(!pkg.includes('技术上能读取'), `${id} 不该看到中继站的秘密`);
  }
  assert.ok(!JSON.stringify(publicLore(w)).includes('动过手脚'));
});

test('圈内知识：海盗知道红骷髅的头目是谁，普通船长和记者不知道', () => {
  const w = makeWorld();
  const terms = (id) => relevantLore(w, '红骷髅', 20, { circles: getActor(w, id).persona.circles }).map((l) => l.term);
  assert.ok(terms('npc:vic').includes('红骷髅的头目'));
  assert.ok(!terms('npc:zhou').includes('红骷髅的头目'));
  assert.ok(!terms('npc:ella').includes('红骷髅的头目'));
  assert.ok(terms('npc:ella').includes('红骷髅'), '红骷髅这伙海盗本身人人都知道');
});

test('AI 只能登记小设定：店名可以，新星球/新组织/新事件不行，也不能改写正典', () => {
  const w = makeWorld();
  assert.equal(registerLore(w, { term: '老王面馆', kind: 'shop', description: '琥珀站饭馆街上的面馆' }).ok, true);
  for (const big of ['紫晶星区', '银河联盟', '暗影集团', '第二次大断联事件', '曙光星系']) {
    assert.equal(registerLore(w, { term: big, kind: 'misc', description: 'x' }).ok, false, `${big} 不该被 AI 登记`);
  }
  const r = registerLore(w, { term: '巡防署', kind: 'misc', description: '一群废物' });
  assert.equal(r.ok, false, '别名也算已有词条');
  assert.equal(r.existing.term, '边境巡防署');
  assert.equal(registerLore(w, '黑曜石酒吧：新港码头边的酒吧').ok, true, '字符串格式也能认');
});

test('改了设定集 → 读档时自动同步：新词条加入、删掉的词条消失、AI 登记的小设定保留', () => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'xingji-')), 'save.db');
  const a = World.create({ path: p, autoJobs: false });
  registerLore(a, { term: '老王面馆', kind: 'shop', description: '琥珀站的面馆' });
  a.close();
  const edited = readCanon().replace('### 吃风\n船停着没活干。', '### 吃灰\n船停太久落了灰，形容很久没活干。');
  const b = World.open({ path: p, canon: edited });
  const has = (t) => !!b.db.prepare('SELECT 1 FROM lore WHERE term = ?').get(t);
  assert.ok(has('吃灰'));
  assert.ok(!has('吃风'));
  assert.ok(has('老王面馆'));
  b.close();
});

test('老存档会自动升级到新的存档版本（v1 → v2 加了设定集的字段）', () => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'xingji-')), 'old.db');
  const db = new DatabaseSync(p);
  db.exec(MIGRATIONS[0]);
  db.exec("INSERT INTO meta (key, value) VALUES ('schema_version', '1')");
  db.exec("INSERT INTO lore (term, kind, description, t) VALUES ('老地名', 'place', '旧存档里的设定', 0)");
  db.close();
  const up = openDb(p);
  assert.equal(Number(up.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get().value), SCHEMA_VERSION);
  const row = up.prepare("SELECT * FROM lore WHERE term = '老地名'").get();
  assert.equal(row.description, '旧存档里的设定', '旧数据还在');
  assert.equal(row.circles, '["所有人"]', '新字段有默认值');
});

test('历史年份：程序替 NPC 算好哪些事是出生前听说的、哪些是亲历的', () => {
  const w = makeWorld();
  const zhou = P.npcSystem(getActor(w, 'npc:zhou'), w.now());
  assert.match(zhou, /今年52岁/);
  assert.match(zhou, /只听老辈人讲过的：[^。]*大断联/);
  assert.match(zhou, /自己赶上的：[^。]*外环热（2379～至今，那年你44岁）/);
});

test('私聊里冒出来的新词只有聊天的两个人知道，报社和路人看不到；后来有人公开说了才变成人人知道', () => {
  const w = makeWorld();
  registerLore(w, { term: '东侧小航道', kind: 'place', description: '灰烬带东边一条少有人走的小航道', circles: ['人:npc:vic', '人:player:me'] });
  assert.ok(!publicLore(w).some((l) => l.term === '东侧小航道'), '报社 / 路人不该看到');
  const vic = getActor(w, 'npc:vic');
  const zhou = getActor(w, 'npc:zhou');
  assert.ok(relevantLore(w, '那条东侧小航道', 12, { circles: [...vic.persona.circles, '人:npc:vic'] }).some((l) => l.term === '东侧小航道'), '维克自己知道');
  assert.ok(!relevantLore(w, '那条东侧小航道', 12, { circles: [...zhou.persona.circles, '人:npc:zhou'] }).some((l) => l.term === '东侧小航道'), '老周不知道');
  registerLore(w, { term: '东侧小航道', kind: 'place', description: '路人说的', source_actor: 'crowd' });
  assert.ok(publicLore(w).some((l) => l.term === '东侧小航道'), '公开说过之后人人知道');
});
