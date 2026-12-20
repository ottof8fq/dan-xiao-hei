// 群演生成器：每隔几小时批量生成一批路人帖子，让星网像真的网络。
// 路人不单独模拟；被人点开、加好友、私信时才“转正”成 NPC（见 npc.js 的 promoteCrowd）。
import { record, VIS, bumpHeat, rowToEvent, getEvent } from '../ledger.js';
import { createActor, getByHandle } from '../actors.js';
import { registerLore, publicLore } from '../lore.js';
import { schedule } from '../jobs.js';
import { findLeaks } from '../ai/guard.js';
import { crowdSystem, crowdUser } from '../ai/prompts.js';
import { HOUR } from '../time.js';

export const CROWD_EVERY = 3 * HOUR;

export function registerCrowd(w) {
  w.on_job('crowd', async () => {
    const now = w.now();
    const next = () => schedule(w, 'crowd', now + CROWD_EVERY, {}, { dedupe: 'crowd' });
    const headlines = w.db.prepare("SELECT id, payload FROM events WHERE type = 'news' AND t > ? ORDER BY t DESC LIMIT 4")
      .all(now - 36 * HOUR).map((r) => ({ id: r.id, title: JSON.parse(r.payload).title }));
    const trending = w.db.prepare(`SELECT * FROM events WHERE t > ? AND visibility IN ('public','witnessed') AND type IN ('deed','world','market')
        ORDER BY magnitude + heat * 3 DESC LIMIT 4`).all(now - 12 * HOUR).map(rowToEvent)
      .map((e) => ({ id: e.id, summary: e.payload.public_summary ?? e.payload.summary }));
    const regularsRows = w.db.prepare("SELECT * FROM actors WHERE kind = 'crowd' ORDER BY RANDOM() LIMIT 6").all();
    const regulars = regularsRows.map((a) => ({
      handle: a.handle, name: a.name,
      recent: w.db.prepare("SELECT payload FROM events WHERE type = 'post' AND actor = ? ORDER BY t DESC LIMIT 2").all(a.id).map((r) => JSON.parse(r.payload).text),
    }));
    const lore = publicLore(w);
    let data;
    try {
      const res = await w.ai.call('crowd', { system: crowdSystem(), user: crowdUser({ headlines, trending, regulars, lore, count: 6 }) });
      data = res.data ?? {};
    } catch (e) {
      if (!e.budget) w.emit('ai.error', { role: 'crowd', error: e.message });
      return next();
    }
    const validIds = new Set([...headlines.map((h) => h.id), ...trending.map((t) => t.id)]);
    const systems = w.db.prepare('SELECT id FROM systems').all().map((s) => s.id);
    let posted = 0;
    for (const p of (data.posts ?? []).slice(0, 10)) {
      const handle = String(p.handle ?? '').toLowerCase();
      const text = String(p.text ?? '').trim().slice(0, 200);
      if (!/^[a-z0-9_]{3,20}$/.test(handle) || !text || findLeaks(text).length) continue;
      let a = getByHandle(w, handle);
      if (a && a.kind !== 'crowd') continue; // 群演不能替 NPC 和玩家说话
      if (!a) a = createActor(w, { id: `crowd:${handle}`, kind: 'crowd', name: String(p.name || handle).slice(0, 16), handle, location: w.rng.pick(systems) });
      const about = validIds.has(Number(p.about_event_id)) ? Number(p.about_event_id) : null;
      record(w, { type: 'post', actor: a.id, visibility: VIS.PUBLIC, payload: { text, about_event_id: about }, cause_id: about, magnitude: 1, location: a.location });
      if (about) {
        bumpHeat(w, about, 1);
        const ev = getEvent(w, about);
        if (ev?.type === 'news' && ev.payload.about_event_id) bumpHeat(w, ev.payload.about_event_id, 1); // 议论新闻 = 议论那件事
      }
      posted++;
    }
    for (const l of (data.new_lore ?? []).slice(0, 3)) registerLore(w, { ...l, source_actor: 'crowd' });
    w.emit('crowd.posted', { count: posted });
    next();
  });
}
