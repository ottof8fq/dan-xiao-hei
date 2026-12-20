// 星图：几个星系 + 星网中继线路。
// 太空通讯延迟：消息要经过中继站一跳一跳地传，距离越远到得越慢。
import { SEC, MIN } from './time.js';

export const COMM = {
  sameSystem: 3 * SEC,   // 同一星系：几乎秒到
  perHop: 1 * MIN,       // 每经过一个中继：多 1 分钟
  base: 3 * SEC,
};

export function hops(w, a, b) {
  if (!a || !b) return 0;
  if (a === b) return 0;
  const key = `${a}>${b}`;
  w._hopCache ??= new Map();
  if (w._hopCache.has(key)) return w._hopCache.get(key);
  const links = w.db.prepare('SELECT a, b FROM links').all();
  const adj = new Map();
  for (const l of links) {
    if (!adj.has(l.a)) adj.set(l.a, []);
    if (!adj.has(l.b)) adj.set(l.b, []);
    adj.get(l.a).push(l.b);
    adj.get(l.b).push(l.a);
  }
  const seen = new Map([[a, 0]]);
  const q = [a];
  while (q.length) {
    const cur = q.shift();
    if (cur === b) break;
    for (const n of adj.get(cur) ?? []) {
      if (!seen.has(n)) { seen.set(n, seen.get(cur) + 1); q.push(n); }
    }
  }
  const h = seen.get(b) ?? 6; // 不连通：当作很远
  w._hopCache.set(key, h);
  return h;
}

/** 从 a 星系发到 b 星系要多久 */
export function commDelay(w, a, b) {
  if (!a || !b || a === b) return COMM.sameSystem;
  return COMM.base + hops(w, a, b) * COMM.perHop;
}

export function systemOffset(w, systemId) {
  if (!systemId) return 0;
  w._offsetCache ??= new Map();
  if (!w._offsetCache.has(systemId)) {
    const r = w.db.prepare('SELECT day_offset_h FROM systems WHERE id = ?').get(systemId);
    w._offsetCache.set(systemId, r ? r.day_offset_h : 0);
  }
  return w._offsetCache.get(systemId);
}

export function listSystems(w) {
  return w.db.prepare('SELECT * FROM systems').all();
}
