import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';
import { recomputeTiers } from '../src/attention.js';
import { registerLore, relevantLore } from '../src/lore.js';
import { findLeaks } from '../src/ai/guard.js';
import { BudgetExceeded } from '../src/ai/client.js';
import { getActor } from '../src/actors.js';
import { HOUR, MIN } from '../src/time.js';

test('算力分级：刚聊过 → 焦点；冷落几天 → 降回背景；被点开主页 → 升到相关', async () => {
  const w = makeWorld();
  recomputeTiers(w);
  assert.equal(getActor(w, 'npc:suman').tier, 'background');
  w.playerSend('npc:suman', '你好，打扰了');
  await w.advance(3 * MIN); // 新港→星环城隔一个中继，约 1 分钟才送到
  recomputeTiers(w);
  assert.equal(getActor(w, 'npc:suman').tier, 'focus');
  await w.advance(2 * HOUR);
  recomputeTiers(w);
  assert.equal(getActor(w, 'npc:suman').tier, 'related');
  await w.advance(6 * 24 * HOUR);
  recomputeTiers(w);
  assert.equal(getActor(w, 'npc:suman').tier, 'background');
  w.viewProfile('npc:suman');
  recomputeTiers(w);
  assert.equal(getActor(w, 'npc:suman').tier, 'related');
});

test('剧情人物（维克、艾拉）不管玩家理不理，开局就在相关档，会自己定期想事情', () => {
  const w = makeWorld();
  recomputeTiers(w);
  for (const id of ['npc:vic', 'npc:ella']) {
    assert.equal(getActor(w, id).tier, 'related');
    assert.ok(w.db.prepare("SELECT 1 FROM jobs WHERE kind = 'npc.think' AND dedupe_key = ? AND status = 'pending'").get(`think:${id}`));
  }
  assert.equal(getActor(w, 'npc:zhou').tier, 'background', '普通人没人理就在背景档，不花 token');
});

test('剧情人物（维克）手上有事时会升到相关档，开始定期“想事情”', () => {
  const w = makeWorld();
  w.db.prepare("UPDATE actors SET state = json_set(state, '$.plans', json('[\"劫商会货船\"]')) WHERE id = 'npc:vic'").run();
  recomputeTiers(w);
  assert.equal(getActor(w, 'npc:vic').tier, 'related');
  assert.ok(w.db.prepare("SELECT 1 FROM jobs WHERE kind = 'npc.think' AND dedupe_key = 'think:npc:vic' AND status = 'pending'").get());
});

test('设定登记簿：先说的为准，后来的不能改写；提到时才带进那包文字', () => {
  const w = makeWorld();
  assert.equal(registerLore(w, { term: '黑曜石酒吧', kind: 'place', description: '新港三号码头边的酒吧' }).ok, true);
  const again = registerLore(w, { term: '黑曜石酒吧', kind: 'place', description: '琥珀站的酒吧' });
  assert.equal(again.ok, false);
  assert.match(again.existing.description, /新港/);
  assert.ok(relevantLore(w, '今晚去黑曜石酒吧喝一杯').some((l) => l.term === '黑曜石酒吧'));
  assert.ok(!relevantLore(w, '今晚去吃面').some((l) => l.term === '黑曜石酒吧'));
});

test('露馅检测：AI 腔、现代地球词、括号动作都能抓到；正常的话不误报', () => {
  for (const bad of ['作为一个AI，我不能', '我加你微信吧', '有什么可以帮你的吗', '（笑着摇头）好吧', '这值五百美元']) {
    assert.ok(findLeaks(bad).length, `应该抓到：${bad}`);
  }
  for (const ok of ['嗯，行', '老子不跟穷鬼计较', '星网信号又抽风了', '你猜我今天修到了什么哈哈哈', '五百信用点，不能再少了']) {
    assert.equal(findLeaks(ok).length, 0, `不该误报：${ok}`);
  }
});

test('token 预算：超了以后，后台角色（群演、想事情）被跳过，聊天照常', async () => {
  const w = makeWorld({ dailyBudget: 1000 });
  w.db.prepare("INSERT INTO ai_calls (game_t, real_t, role, ok, tokens_in, tokens_out, tokens_cached) VALUES (?, 0, 'npc_chat', 1, 900, 300, 0)").run(w.now());
  assert.equal(w.ai.budgetState().level, 'over');
  await assert.rejects(() => w.ai.call('crowd', { system: 's', user: 'u' }), BudgetExceeded);
  await assert.rejects(() => w.ai.call('npc_think', { system: 's', user: 'u' }), BudgetExceeded);
  // 聊天不会因为预算被跳过（这里没接 AI，所以是别的错，不是预算错）
  await assert.rejects(() => w.ai.call('npc_chat', { system: 's', user: 'u' }), (e) => !(e instanceof BudgetExceeded));
});
