// 世界总账 + 邮局。
// 总账：发生过的每件事一条记录，是世界唯一的真相。
// 邮局：决定谁知道哪条记录（knows 表）。AI 角色只能看到自己 knows 里的东西 + 公开信息。
import { j } from './db.js';
import { fmtShort } from './time.js';

export const VIS = { PRIVATE: 'private', WITNESSED: 'witnessed', PUBLIC: 'public' };

/**
 * 写一条记录。
 * knownBy 默认 = 做事的人 + 对象 + 目击者；私信例外，收件人要等“送达”时才知道。
 */
export function record(w, {
  type, actor = null, targets = [], location = null, visibility = VIS.PRIVATE,
  payload = {}, cause_id = null, magnitude = 0, witnesses = [], knownBy, t,
}) {
  const time = t ?? w.now();
  const info = w.db.prepare(`INSERT INTO events (t, type, actor, targets, location, visibility, payload, cause_id, magnitude)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    time, type, actor, j.str(targets), location, visibility, j.str(payload), cause_id, magnitude,
  );
  const id = Number(info.lastInsertRowid);
  const who = knownBy ?? [actor, ...targets, ...witnesses];
  for (const a of new Set(who.filter(Boolean))) learn(w, a, id, 'witness', time);
  const ev = getEvent(w, id);
  w.emit('event', ev);
  return id;
}

/** 邮局：让某人知道某件事 */
export function learn(w, actorId, eventId, via = 'told', t) {
  w.db.prepare('INSERT OR IGNORE INTO knows (actor_id, event_id, learned_at, via) VALUES (?, ?, ?, ?)')
    .run(actorId, eventId, t ?? w.now(), via);
}

export function knowsEvent(w, actorId, eventId) {
  return !!w.db.prepare('SELECT 1 FROM knows WHERE actor_id = ? AND event_id = ?').get(actorId, eventId);
}

export function getEvent(w, id) {
  const r = w.db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  return r ? rowToEvent(r) : null;
}

export function rowToEvent(r) {
  return { ...r, targets: j.parse(r.targets, []), payload: j.parse(r.payload, {}) };
}

/** 一件事的“动静”：基础动静 + 被议论的热度 */
export function bumpHeat(w, eventId, amount = 1) {
  w.db.prepare('UPDATE events SET heat = heat + ? WHERE id = ?').run(amount, eventId);
}

/** 因果链：从这件事一路往回找起因 */
export function causeChain(w, eventId, max = 12) {
  const chain = [];
  let cur = getEvent(w, eventId);
  while (cur && chain.length < max) {
    chain.push(cur);
    cur = cur.cause_id ? getEvent(w, cur.cause_id) : null;
  }
  return chain;
}

/** 某人知道的最近的事（不含私信，私信单独作为聊天记录给） */
export function knownRecent(w, actorId, { since = 0, limit = 12, excludeTypes = ['message', 'group.message', 'social.request', 'social.result', 'social.removed', 'group.membership'] } = {}) {
  const ph = excludeTypes.map(() => '?').join(',') || "''";
  return w.db.prepare(`SELECT e.* FROM knows k JOIN events e ON e.id = k.event_id
      WHERE k.actor_id = ? AND e.t >= ? AND e.type NOT IN (${ph})
      ORDER BY e.t DESC LIMIT ?`).all(actorId, since, ...excludeTypes, limit).map(rowToEvent);
}

/** 公开信息里，这个人看得到的：他关注的人的帖子 + 新闻头条 */
export function publicFeedFor(w, actorId, { since = 0, limit = 8 } = {}) {
  const news = w.db.prepare(`SELECT * FROM events WHERE type = 'news' AND t >= ? ORDER BY magnitude DESC, t DESC LIMIT ?`)
    .all(since, Math.ceil(limit / 2)).map(rowToEvent);
  const posts = w.db.prepare(`SELECT e.* FROM events e JOIN follows f ON f.followee = e.actor
      WHERE f.follower = ? AND e.type = 'post' AND e.t >= ? ORDER BY e.t DESC LIMIT ?`)
    .all(actorId, since, Math.floor(limit / 2)).map(rowToEvent);
  return [...news, ...posts].sort((a, b) => b.t - a.t);
}

/** 给 AI 看的一行描述 */
export function describe(w, ev) {
  const name = (id) => (id ? (w.actorName(id) ?? id) : '某人');
  const p = ev.payload || {};
  const when = fmtShort(ev.t);
  switch (ev.type) {
    case 'message': return `[${when}] ${name(ev.actor)} 对 ${name(ev.targets[0])} 说：“${p.text}”`;
    case 'post': return `[${when}] ${name(ev.actor)} 在星网发帖：“${p.text}”`;
    case 'news': return `[${when}] 新闻《${p.title}》：${p.body}`;
    case 'transfer': return `[${when}] ${name(ev.actor)} 转给 ${name(ev.targets[0])} ${p.amount} 信用点（${p.reason}）`;
    default: return `[${when}] ${p.summary ?? `${name(ev.actor)} ${ev.type}`}`;
  }
}
