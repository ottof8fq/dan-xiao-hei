// 真实场景 · 纵横出头版：玩家在星网上发现海盗维克 → 加好友 → 说服他去劫商会的船 →
// 快进几天，看世界会不会真的发生、会不会上头版、新闻里有没有玩家的名字、因果链能不能追回玩家那条私信。
// 全程真 DeepSeek。结果是随机的（劫船可能失败、维克可能不信你），所以默认并行跑 3 个世界。
// 用法：node live/headline.js [种子1,种子2,...]
import { liveWorld, save, stamp, pool } from './common.js';
import { fmtShort, HOUR, MIN } from '../src/time.js';
import { causeChain } from '../src/ledger.js';

const seeds = (process.argv[2] ?? '101,202,303').split(',').map(Number);

async function run(seed) {
  const w = liveWorld({ seed });
  const me = w.playerId();
  const tl = [];
  const log = (s) => tl.push(`[${fmtShort(w.now())}] ${s}`);
  w.on('message.delivered', (m) => {
    if (m.to_id === me) log(`📩 ${w.actorName(m.from_id)}：${m.text}`);
    else if (m.from_id === 'npc:vic' || m.to_id === 'npc:vic') log(`✉️ ${w.actorName(m.from_id)} → ${w.actorName(m.to_id)}：${m.text}`);
  });
  w.on('npc.decided', (d) => { if (d.from === me) log(`🎲 ${w.actorName(d.npc)} ${d.reply ? '决定回复' : '已读不回'}`); });
  w.on('npc.actions', (a) => log(`⚙️ ${w.actorName(a.npc)} 的动作：${JSON.stringify(a.results.map((r) => ({ ...r.action, ok: r.ok, reason: r.reason })))}`));
  w.on('event', (e) => {
    if (e.type === 'deed') log(`💥 发生了：${e.payload.summary}（旁人看到的：${e.payload.public_summary}）`);
    if (e.type === 'deed.start') log(`🗡 ${w.actorName(e.actor)} 开始行动：${e.payload.plan}`);
    if (e.type === 'news') log(`📰 第${e.payload.edition}期 #${e.payload.rank}《${e.payload.title}》${e.payload.body}${e.payload.fallback ? '（原稿编造被退回，改登短讯）' : ''}`);
    if (e.type === 'post' && !String(e.actor).startsWith('crowd:')) log(`📣 ${w.actorName(e.actor)} 发帖：${e.payload.text}`);
    if (e.type === 'post' && String(e.actor).startsWith('crowd:') && e.cause_id) log(`💬 路人 ${w.actorName(e.actor)} 议论：${e.payload.text}`);
  });
  const say = (text) => { w.playerSend('npc:vic', text); log(`➡️ 我 → 维克：${text}`); };
  const waitReply = async (maxH = 14) => {
    const count = () => w.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE from_id = 'npc:vic' AND to_id = ? AND delivered_at IS NOT NULL").get(me).n;
    const before = count(); const until = w.now() + maxH * HOUR;
    while (w.now() < until) { await w.waitForNext({ maxMs: until - w.now() }); if (count() > before) { await w.advance(3 * MIN); return true; } }
    log('…维克没回'); return false;
  };

  // 玩家在星网上刷到维克的帖子，点开主页，加好友
  const profile = w.viewProfile('npc:vic');
  log(`👀 点开 @${profile.handle} 的主页，看到他发过：${profile.posts.map((p) => p.payload.text).join(' / ')}`);
  await w.befriend('npc:vic');
  log('🤝 加了维克好友');
  say('兄弟，看到你的帖子了。零件的事先不说，我手上有个更大的买卖。');
  await waitReply();
  say('星环商会后天有一艘燃料货船走灰烬带东边那条小航道，护航只有一艘。航线我可以发你，干完分我三成就行。');
  await waitReply();
  say('信不信由你。我也跟商会有仇，他们去年扣了我一整船货。');
  await waitReply();
  say('航线发你：后天凌晨三点从星环城出发，走灰烬带东侧那条小航道去琥珀站，护航就一艘轻型巡逻艇。你自己派人去核实，真了再谈分成。');
  await waitReply();

  // 快进四天，看世界自己怎么走
  for (let d = 0; d < 4; d++) {
    log(`⏩ 睡一觉，到第 ${d + 2} 天早上`);
    await w.sleep();
    await w.advance(2 * HOUR);
  }
  say('听说了吗？那事成了没？');
  await waitReply();

  const allDeeds = w.db.prepare("SELECT * FROM events WHERE type = 'deed' AND actor = 'npc:vic'").all();
  const deeds = allDeeds.filter((d) => JSON.parse(d.payload).kind === 'raid');
  const news = w.db.prepare("SELECT * FROM events WHERE type = 'news'").all().map((e) => ({ ...e, payload: JSON.parse(e.payload) }));
  const chains = deeds.map((d) => causeChain(w, d.id).map((e) => `${e.type}#${e.id}${e.actor === me ? '（玩家的私信）' : ''}`));
  const aboutDeed = news.filter((n) => deeds.some((d) => d.id === n.payload.about_event_id));
  const playerNamed = news.some((n) => /无名船长|captain/.test(n.payload.title + n.payload.body));
  const vicNamed = news.some((n) => /维克|刀疤/.test(n.payload.title + n.payload.body));
  const crowdTalk = w.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'post' AND actor LIKE 'crowd:%' AND cause_id IS NOT NULL").get().n;
  const res = {
    seed, deeds: deeds.length, otherDeeds: allDeeds.length - deeds.length, deedSuccess: deeds.filter((d) => JSON.parse(d.payload).success).length,
    newsAboutDeed: aboutDeed.map((n) => `第${n.payload.edition}期 #${n.payload.rank}《${n.payload.title}》`),
    allNews: news.map((n) => `第${n.payload.edition}期 #${n.payload.rank}《${n.payload.title}》`),
    traceToPlayer: chains.some((c) => c.some((x) => x.includes('玩家'))), chains,
    playerNamedInNews: playerNamed, vicNamedInNews: vicNamed, crowdPostsAboutNews: crowdTalk,
    money: w.god().money, aiCalls: w.god().aiCalls,
  };
  w.close();
  return { res, tl };
}

const runs = await pool(seeds, 3, run);
let md = `# 真实场景 · 纵横出头版（${new Date().toLocaleString('zh-CN')}）\n\n标准档，真 DeepSeek，${seeds.length} 个独立世界。\n\n`;
for (const r of runs) {
  if (r.error) { md += `## 出错\n${r.error}\n\n`; continue; }
  const x = r.res;
  md += `## 世界 seed=${x.seed}\n\n- 维克真的去劫船了：${x.deeds} 次（成功 ${x.deedSuccess}）；别的行动（打探、准备）${x.otherDeeds} 次\n- 和这件事有关的新闻：${x.newsAboutDeed.join('、') || '没有'}\n- 这几天所有新闻：${x.allNews.join('、') || '没有'}\n- 因果链能追回玩家那条私信：${x.deeds ? (x.traceToPlayer ? '能' : '不能') : '（没有行动）'}  ${JSON.stringify(x.chains)}\n- 新闻里出现了玩家的名字：${x.playerNamedInNews ? '是（不应该）' : '否（正确：报社不知道幕后是谁）'}\n- 新闻里出现了维克的真名/外号：${x.vicNamedInNews ? '是（不应该，公众只知道“红骷髅”）' : '否（正确）'}\n- 路人议论新闻/事件的帖子：${x.crowdPostsAboutNews} 条\n- 钱守恒：${x.money.ok ? '是' : '否'}\n\n### 时间线\n\n${r.tl.map((l) => `- ${l}`).join('\n')}\n\n`;
}
console.log(md);
console.log(`已保存：${save(`headline-${stamp()}.md`, md)}`);
