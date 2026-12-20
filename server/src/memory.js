// 记忆：每个人只存几条压缩过的记忆，不存整段聊天记录。
// 取记忆时按“重要程度 + 新旧 + 和眼下话题有没有关系”挑几条。
import { DAY } from './time.js';

export function addMemory(w, actorId, { text, importance = 3, about = null, source_event_id = null, t }) {
  w.db.prepare('INSERT INTO memories (actor_id, t, text, importance, about, source_event_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(actorId, t ?? w.now(), String(text).slice(0, 300), Math.max(1, Math.min(10, Number(importance) || 3)), about, source_event_id);
}

function bigrams(s) {
  const out = new Set();
  const clean = String(s || '').replace(/[\s，。！？、,.!?“”"'：:；;（）()【】\[\]]/g, '');
  for (let i = 0; i < clean.length - 1; i++) out.add(clean.slice(i, i + 2));
  return out;
}

/** 挑出和眼下最相关的 k 条记忆（按时间先后返回） */
export function recall(w, actorId, query = '', { k = 8, about = null } = {}) {
  const rows = w.db.prepare('SELECT * FROM memories WHERE actor_id = ? ORDER BY t DESC LIMIT 400').all(actorId);
  if (!rows.length) return [];
  const q = bigrams(query);
  const now = w.now();
  const scored = rows.map((m) => {
    const ageDays = Math.max(0, (now - m.t) / DAY);
    const recency = Math.exp(-ageDays / 10);
    let overlap = 0;
    if (q.size) {
      const mb = bigrams(m.text);
      for (const g of q) if (mb.has(g)) overlap++;
      overlap = Math.min(1, overlap / 4);
    }
    const aboutBonus = about && m.about === about ? 0.4 : 0;
    return { m, score: m.importance / 10 + recency * 0.6 + overlap + aboutBonus };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k).map((s) => s.m).sort((a, b) => a.t - b.t);
}

export function memoriesOf(w, actorId, limit = 50) {
  return w.db.prepare('SELECT * FROM memories WHERE actor_id = ? ORDER BY t DESC LIMIT ?').all(actorId, limit);
}

/**
 * 遗忘：记忆太多时，把最不重要、最旧的删掉（以后可以换成“压缩成一条总结”）。
 */
export function forget(w, actorId, keep = 120) {
  const n = w.db.prepare('SELECT COUNT(*) AS n FROM memories WHERE actor_id = ?').get(actorId).n;
  if (n <= keep) return 0;
  const r = w.db.prepare(`DELETE FROM memories WHERE id IN (
      SELECT id FROM memories WHERE actor_id = ? ORDER BY importance ASC, t ASC LIMIT ?)`).run(actorId, n - keep);
  return Number(r.changes);
}
