// 参与者：玩家、NPC、组织、路人都是同一种东西。代码里不写死“玩家”（铁律 5）。
import { j } from './db.js';

export function createActor(w, { id, kind, name, handle = null, persona = null, state = {}, location = null, tier }) {
  w.db.prepare(`INSERT INTO actors (id, kind, name, handle, persona, state, location, tier, last_sim_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, kind, name, handle, persona ? j.str(persona) : null, j.str(state), location,
    tier ?? (kind === 'crowd' ? 'crowd' : 'background'), w.now(), w.now(),
  );
  w._nameCache?.delete(id);
  return getActor(w, id);
}

export function getActor(w, id) {
  const r = w.db.prepare('SELECT * FROM actors WHERE id = ?').get(id);
  return r ? rowToActor(r) : null;
}

export function getByHandle(w, handle) {
  const r = w.db.prepare('SELECT * FROM actors WHERE handle = ?').get(handle);
  return r ? rowToActor(r) : null;
}

export function rowToActor(r) {
  return { ...r, persona: j.parse(r.persona, null), state: j.parse(r.state, {}) };
}

export function isProtectedActor(actor) {
  return actor?.state?.specialRole === 'daily-news-anchor' || actor?.persona?.specialRole === 'daily-news-anchor';
}

export function listActors(w, kinds = ['npc']) {
  const ph = kinds.map(() => '?').join(',');
  return w.db.prepare(`SELECT * FROM actors WHERE kind IN (${ph}) ORDER BY created_at, id`).all(...kinds).map(rowToActor);
}

export function updateState(w, id, patch) {
  const a = getActor(w, id);
  const state = { ...a.state, ...patch };
  w.db.prepare('UPDATE actors SET state = ? WHERE id = ?').run(j.str(state), id);
  return state;
}

export function setFields(w, id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const vals = keys.map((k) => (typeof fields[k] === 'object' && fields[k] !== null ? j.str(fields[k]) : fields[k]));
  w.db.prepare(`UPDATE actors SET ${sets} WHERE id = ?`).run(...vals, id);
  if ('name' in fields) w._nameCache?.delete(id);
}

// —— 关系（a 眼中的 b）——
export function rel(w, a, b) {
  return w.db.prepare('SELECT * FROM relationships WHERE a = ? AND b = ?').get(a, b)
    ?? { a, b, affinity: 0, trust: 0, note: null, last_contact_at: null, consolidated_to: 0, _new: true };
}

export function ensureRel(w, a, b, init = {}) {
  w.db.prepare(`INSERT OR IGNORE INTO relationships (a, b, affinity, trust, note) VALUES (?, ?, ?, ?, ?)`)
    .run(a, b, init.affinity ?? 0, init.trust ?? 0, init.note ?? null);
}

export function adjustRel(w, a, b, { affinity = 0, trust = 0 } = {}) {
  ensureRel(w, a, b);
  const clamp = (x) => Math.max(-100, Math.min(100, x));
  const r = rel(w, a, b);
  w.db.prepare('UPDATE relationships SET affinity = ?, trust = ? WHERE a = ? AND b = ?')
    .run(clamp(r.affinity + affinity), clamp(r.trust + trust), a, b);
}

export function touchContact(w, a, b, t) {
  ensureRel(w, a, b);
  w.db.prepare('UPDATE relationships SET last_contact_at = ? WHERE a = ? AND b = ?').run(t, a, b);
}

export function contactsOf(w, id) {
  return w.db.prepare(`SELECT r.*, act.name, act.kind, act.handle FROM relationships r JOIN actors act ON act.id = r.b
    WHERE r.a = ? ORDER BY COALESCE(r.last_contact_at, 0) DESC`).all(id);
}

export function follow(w, follower, followee) {
  w.db.prepare('INSERT OR IGNORE INTO follows (follower, followee) VALUES (?, ?)').run(follower, followee);
}

export function playerId(w) {
  w._playerId ??= w.db.prepare("SELECT id FROM actors WHERE kind = 'player' LIMIT 1").get()?.id ?? null;
  return w._playerId;
}
