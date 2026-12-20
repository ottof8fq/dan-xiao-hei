// 真实场景 · 无人挂机：玩家什么都不做，让世界自己跑 N 天（默认 7 天），全程真 DeepSeek。
// 看世界会不会自己长出故事、会不会崩、规矩有没有被打破、一共花多少 token。
// 用法：node live/soak.js [天数] [种子]
import { liveWorld, save, stamp } from './common.js';
import { fmt, fmtShort, DAY, gameDay } from '../src/time.js';
import { conservationCheck } from '../src/economy.js';

const days = Number(process.argv[2] ?? 7);
const w = liveWorld({ seed: Number(process.argv[3] ?? 2387) });
const t0 = Date.now();
const notable = [];
const note = (s) => notable.push(`[${fmtShort(w.now())}] ${s}`);
const counters = { leaks: 0, rejects: [], aiErrors: [], jobFails: [], promoted: 0, tiers: [] };
w.on('leak', () => counters.leaks++);
w.on('judge.reject', (r) => counters.rejects.push(`${w.actorName(r.actor)}：${r.action?.type} —— ${r.reason}`));
w.on('ai.error', (e) => counters.aiErrors.push(`${e.role}：${e.error}`));
w.on('job.failed', (e) => counters.jobFails.push(`${e.kind}：${e.error}`));
w.on('crowd.promoted', () => counters.promoted++);
w.on('tiers', (c) => counters.tiers.push(...c.map((x) => `${w.actorName(x.id)} ${x.from}→${x.to}`)));
w.on('event', (e) => {
  const who = w.actorName(e.actor);
  if (e.type === 'news') note(`📰 #${e.payload.rank}《${e.payload.title}》${e.payload.body}${e.payload.fallback ? '（原稿编造被退回）' : ''}`);
  if (e.type === 'deed.start') note(`🗡 ${who} 开始：${e.payload.plan}`);
  if (e.type === 'deed') note(`💥 ${e.payload.summary}${e.payload.public_summary ? `｜旁人看到：${e.payload.public_summary}` : '（只有自己知道）'}`);
  if (e.type === 'world') note(`🌐 世界大势：${e.payload.title}`);
  if (e.type === 'market') note(`📈 ${e.payload.summary}`);
  if (e.type === 'message' && !String(e.actor).startsWith('player')) note(`✉️ ${who} → ${w.actorName(e.targets[0])}：${e.payload.text}`);
  if (e.type === 'post' && e.actor && !e.actor.startsWith('crowd:')) note(`📣 ${who}：${e.payload.text}`);
});

const daily = [];
for (let d = 1; d <= days; d++) {
  const dayStart = w.now();
  await w.runUntil(dayStart + DAY);
  const money = conservationCheck(w);
  const calls = w.db.prepare('SELECT COUNT(*) AS n, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout, SUM(tokens_cached) AS tc, SUM(ok = 0) AS fails FROM ai_calls WHERE game_t >= ? AND game_t < ?').get(dayStart, w.now());
  const posts = w.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'post' AND t >= ?").get(dayStart).n;
  const npcs = w.god().actors.map((a) => `${a.name}[${a.tier}] ${a.status ?? ''}${a.plans.length ? `（在做：${a.plans.join('；')}）` : ''}`);
  daily.push({ day: d, date: fmt(w.now()), money: money.ok, calls: calls.n, tin: calls.tin, tout: calls.tout, cached: calls.tc, fails: calls.fails, posts, npcs });
  console.log(`第 ${d} 天完成：AI 调用 ${calls.n} 次，帖子 ${posts} 条，钱守恒 ${money.ok}，已用时 ${Math.round((Date.now() - t0) / 1000)}s`);
}

const god = w.god();
const lore = w.db.prepare('SELECT term, category, description, source_actor FROM lore WHERE canon = 0').all();
const pending = w.db.prepare("SELECT kind, COUNT(*) AS n FROM jobs WHERE status = 'pending' GROUP BY kind").all();
const totals = w.db.prepare('SELECT COUNT(*) AS n, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout, SUM(tokens_cached) AS tc FROM ai_calls').get();
const md = `# 真实场景 · 无人挂机 ${days} 天（${new Date().toLocaleString('zh-CN')}）

标准档，真 DeepSeek。玩家全程不操作。现实用时 ${Math.round((Date.now() - t0) / 1000)} 秒。

## 每天

| 天 | AI 调用 | 输入 token | 其中缓存命中 | 输出 token | 失败 | 新帖子 | 钱守恒 |
|---|---|---|---|---|---|---|---|
${daily.map((d) => `| ${d.day} | ${d.calls} | ${d.tin ?? 0} | ${d.cached ?? 0} | ${d.tout ?? 0} | ${d.fails ?? 0} | ${d.posts} | ${d.money ? '是' : '否'} |`).join('\n')}

合计：${totals.n} 次调用，输入 ${totals.tin} token（缓存命中 ${totals.tc}），输出 ${totals.tout} token。

## 按角色

${god.aiCalls.map((c) => `- ${c.role} · ${c.model}/${c.effort}：${c.n} 次，输入 ${c.tin} / 输出 ${c.tout}，缓存 ${c.tcache}，平均 ${c.ms}ms，失败 ${c.fails}`).join('\n')}

## 最后一天每个人在干嘛

${daily.at(-1)?.npcs.map((s) => `- ${s}`).join('\n')}

## 世界自己发生的事

${notable.map((s) => `- ${s}`).join('\n')}

## AI 新登记的小设定（${lore.length} 条）

${lore.map((l) => `- ${l.term}（${l.category}）：${l.description} —— 来自 ${l.source_actor}`).join('\n') || '（没有）'}

## 健康检查

- 露馅被拦下：${counters.leaks} 次
- 裁判拒绝的提议：${counters.rejects.length} 条 ${counters.rejects.slice(0, 15).map((r) => `\n  - ${r}`).join('')}
- AI 调用出错：${counters.aiErrors.length} 次 ${counters.aiErrors.slice(0, 10).map((r) => `\n  - ${r}`).join('')}
- 任务失败：${counters.jobFails.length} 次 ${counters.jobFails.slice(0, 10).map((r) => `\n  - ${r}`).join('')}
- 档位变化：${counters.tiers.slice(0, 20).join('；') || '无'}
- 还在排队的任务：${JSON.stringify(pending)}
- 最终钱守恒：${JSON.stringify(god.money)}
`;
console.log(`\n已保存：${save(`soak-${stamp()}.md`, md)}`);
w.close();
