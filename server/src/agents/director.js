// 世界导演 = 《星网时报》总编辑。每天早上从总账里挑大事上报纸。
// 它只看得见“留下痕迹的事”（公开的、有人目击的），看不见私聊和人心。
import { record, VIS, rowToEvent, bumpHeat, learn } from '../ledger.js';
import { listActors, contactsOf, getActor } from '../actors.js';
import { addMemory } from '../memory.js';
import { schedule } from '../jobs.js';
import { directorSystem, directorUser } from '../ai/prompts.js';
import { fmt, nextLocalHour, DAY } from '../time.js';
import { publicLore } from '../lore.js';
import { DAILY_NEWS_ANCHOR, ensureDailyNewsAnchor } from '../seed.js';

export const NEWSROOM = 'org:times';
export const EDITION_HOUR = 7; // 每天星历标准时 07:00 出报
const COMMODITIES = ['fuel', 'food', 'parts', 'ore'];

/** 候选线索：只取留下痕迹的事；和玩家社交圈有关的稍微加一点分（不多） */
export function editionCandidates(w, since, limit = 8) {
  const rows = w.db.prepare(`SELECT * FROM events WHERE t > ? AND visibility IN ('public','witnessed')
      AND type IN ('deed','world','transfer','post','market') ORDER BY t`).all(since).map(rowToEvent);
  const player = w.playerId();
  const circle = new Set(player ? contactsOf(w, player).map((c) => c.b) : []);
  const scored = rows
    .filter((e) => !(e.type === 'post' && e.heat < 3 && e.magnitude < 10)) // 普通帖子不算线索，除非被很多人议论
    .map((e) => {
      let score = e.magnitude + e.heat * 3;
      if ([e.actor, ...e.targets].some((id) => circle.has(id))) score *= 1.1;
      return { e, score };
    })
    .filter((x) => x.score >= 8)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map(({ e, score }) => ({
    id: e.id,
    type: e.type,
    summary: publicText(w, e),
    magnitude: Math.round(score),
    location: w.systemName(e.location),
    time: fmt(e.t),
  }));
}

function publicText(w, e) {
  const p = e.payload;
  if (e.type === 'post') return `${w.actorName(e.actor)} 在星网发帖：“${p.text}”（${e.heat} 人议论）`;
  if (e.type === 'transfer') return `一笔 ${p.amount} 信用点的大额转账（${p.reason}）`;
  return p.public_summary ?? p.summary ?? p.body ?? e.type;
}

export function registerDirector(w) {
  w.on_job('edition', async () => {
    const now = w.now();
    const since = Number(w.getMeta('last_edition_at') ?? now - DAY);
    const candidates = editionCandidates(w, since);
    const player = w.playerId();
    const circle = new Set(player ? contactsOf(w, player).map((c) => c.b) : []);
    const cast = listActors(w, ['npc']).sort((a, b) => (circle.has(b.id) ? 1 : 0) - (circle.has(a.id) ? 1 : 0)).slice(0, 12)
      .map((a) => ({ id: a.id, name: a.name, occupation: a.persona?.occupation, location: a.location }));
    const trends = w.db.prepare('SELECT system_id, commodity, price FROM prices').all();
    const recentHeadlines = w.db.prepare("SELECT payload FROM events WHERE type = 'news' ORDER BY t DESC LIMIT 6").all().map((r) => JSON.parse(r.payload).title);
    let data;
    try {
      const res = await w.ai.call('director', {
        system: directorSystem(),
        user: directorUser({ date: fmt(now), candidates, trends, cast, recentHeadlines, lore: directorLore(w) }),
        flags: { candidates: candidates.map((c) => c.id) },
      });
      data = res.data ?? {};
    } catch (e) {
      w.emit('ai.error', { role: 'director', error: e.message });
      data = { stories: [] };
    }
    const published = publishEdition(w, data, { candidates, cast });
    publishDailyEchoPost(w, published);
    w.setMeta('last_edition_at', String(now));
    schedule(w, 'edition', nextLocalHour(now + 60_000, EDITION_HOUR, 0), {}, { dedupe: 'edition' });
    w.emit('edition', published);
  });

  // 物价每天自己小幅波动（不花 token）
  w.on_job('prices.drift', () => {
    for (const p of w.db.prepare('SELECT * FROM prices').all()) {
      const drift = 1 + w.rng.range(-0.03, 0.03);
      w.db.prepare('UPDATE prices SET price = ? WHERE system_id = ? AND commodity = ?').run(Math.round(p.price * drift * 100) / 100, p.system_id, p.commodity);
    }
    schedule(w, 'prices.drift', w.now() + DAY, {}, { dedupe: 'prices' });
  });
}

/** 固定播报员每天把当天已经刊发的新闻摘要同步到回声。 */
export function publishDailyEchoPost(w, published) {
  const anchor = ensureDailyNewsAnchor(w);
  const now = w.now();
  const d = new Date(now);
  const dayKey = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
  if (w.getMeta('daily_news_anchor_day') === dayKey) return null;
  const ids = (published?.stories ?? []).map(Number).filter(Number.isFinite);
  const rows = ids.length
    ? w.db.prepare(`SELECT * FROM events WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY json_extract(payload,'$.rank'), id`).all(...ids)
    : [];
  const lines = rows.map((row, i) => {
    const p = JSON.parse(row.payload || '{}');
    return `${i + 1}. ${String(p.title ?? '今日新闻').slice(0, 70)}：${String(p.body ?? '').slice(0, 150)}`;
  });
  const text = lines.length
    ? `【今日新闻】\n${lines.join('\n')}`
    : '【今日新闻】\n今日暂无新的重大公开报道，播报员将继续关注星区动态。';
  const id = record(w, {
    type: 'post', actor: anchor.id, visibility: VIS.PUBLIC, location: anchor.location, magnitude: 8,
    payload: { text: text.slice(0, 600), tags: ['今日新闻', '星区播报'], dailyNews: true, edition: w.getMeta('edition_no') },
  });
  w.setMeta('daily_news_anchor_day', dayKey);
  return id;
}

/** 裁判：检查总编辑交上来的版面，合规的才登报 */
export function publishEdition(w, data, { candidates, cast }) {
  const candIds = new Set(candidates.map((c) => c.id));
  const castIds = new Set(cast.map((c) => c.id));
  const systems = new Set(w.db.prepare('SELECT id FROM systems').all().map((s) => s.id));
  const out = { stories: [], rejected: [], worldEvents: [], priceChanges: [] };
  const edition = Number(w.getMeta('edition_no') ?? 0) + 1;
  w.setMeta('edition_no', String(edition));

  for (const s of (data.world_events ?? []).slice(0, 2)) {
    if (!s?.title || !s?.body) continue;
    const castOk = (s.cast ?? []).filter((id) => castIds.has(id));
    const loc = systems.has(s.location) ? s.location : null;
    const id = record(w, {
      type: 'world', actor: null, targets: castOk, location: loc, visibility: VIS.PUBLIC,
      magnitude: Math.max(10, Math.min(60, Number(s.magnitude) || 20)),
      payload: { title: String(s.title).slice(0, 40), body: String(s.body).slice(0, 300), summary: String(s.body).slice(0, 300) },
    });
    for (const c of castOk) addMemory(w, c, { text: `我被卷进了一件事：${s.title}。${String(s.body).slice(0, 100)}`, importance: 6, source_event_id: id });
    out.worldEvents.push(id);
    candIds.add(id);
    candidates.push({ id, summary: s.body });
    // 世界大势本身也上报
    data.stories = [...(data.stories ?? []), { event_id: id, title: s.title, body: s.body, rank: (data.stories ?? []).length + 1 }];
  }

  const stories = (data.stories ?? []).slice().sort((a, b) => (a.rank ?? 9) - (b.rank ?? 9)).slice(0, 4);
  stories.forEach((s, i) => {
    const about = Number(s.event_id);
    if (!candIds.has(about)) { out.rejected.push({ story: s, reason: '不在线索里（不许凭空编新闻）' }); return; }
    if (!s.title || !s.body) { out.rejected.push({ story: s, reason: '缺标题或正文' }); return; }
    const cand = candidates.find((c) => c.id === about);
    let title = String(s.title).slice(0, 40);
    let body = String(s.body).slice(0, 400);
    const invented = inventedEntities(w, `${title}${body}`, cand?.summary ?? '');
    if (invented.length) {
      // 报道里出现了线索里没有的人或组织 → 退回，改登一条朴素的短讯
      out.rejected.push({ story: s, reason: `编造了线索里没有的：${invented.join('、')}` });
      title = String(cand?.summary ?? title).slice(0, 24);
      body = `${cand?.summary ?? ''}。目前尚无更多消息。`;
    }
    const id = record(w, {
      type: 'news', actor: NEWSROOM, visibility: VIS.PUBLIC, cause_id: about,
      magnitude: (cand?.magnitude ?? 10) + (i === 0 ? 20 : 5),
      payload: { title, body, rank: i + 1, edition, about_event_id: about, fallback: invented.length ? 1 : 0 },
    });
    bumpHeat(w, about, i === 0 ? 3 : 1);
    out.stories.push(id);
  });

  for (const pc of (data.price_changes ?? []).slice(0, 4)) {
    if (!systems.has(pc.system) || !COMMODITIES.includes(pc.commodity)) continue;
    const pct = Math.max(-30, Math.min(30, Number(pc.pct) || 0));
    if (!pct) continue;
    const row = w.db.prepare('SELECT price FROM prices WHERE system_id = ? AND commodity = ?').get(pc.system, pc.commodity);
    if (!row) continue;
    const price = Math.round(row.price * (1 + pct / 100) * 100) / 100;
    w.db.prepare('UPDATE prices SET price = ? WHERE system_id = ? AND commodity = ?').run(price, pc.system, pc.commodity);
    const id = record(w, {
      type: 'market', visibility: VIS.PUBLIC, location: pc.system, magnitude: Math.abs(pct) / 2,
      payload: { summary: `${w.systemName(pc.system)}的${pc.commodity}价格${pct > 0 ? '上涨' : '下跌'}${Math.abs(pct)}%：${String(pc.reason ?? '').slice(0, 60)}`, pct, commodity: pc.commodity },
    });
    out.priceChanges.push(id);
  }
  return out;
}

export function getActorName(w, id) { return getActor(w, id)?.name; }

function directorLore(w) {
  return publicLore(w);
}

/** 报道里提到、但线索里没有的人名和组织（报社自己“星网时报”除外） */
export function inventedEntities(w, text, sourceText) {
  const out = [];
  for (const a of w.db.prepare("SELECT id, name, persona FROM actors WHERE kind IN ('npc','org','player')").all()) {
    if (a.id === NEWSROOM) continue;
    const p = a.persona ? JSON.parse(a.persona) : {};
    const aliases = [...new Set([a.name, a.name.split('·')[0], ...(p.aliases ?? [])])].filter((x) => x.length >= 2);
    if (aliases.some((x) => text.includes(x)) && !aliases.some((x) => sourceText.includes(x))) out.push(a.name);
  }
  return out;
}
