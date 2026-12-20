// 世界观设定集（正典）：读取 世界观/世界观设定集.md，登记成“正典”设定。
// 正典由我们写，AI 只能遵守；每次启动都重新同步，改了文件游戏里的世界就跟着变。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { j } from './db.js';

export const CANON_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '世界观', '世界观设定集.md');

export function readCanon(p = CANON_PATH) {
  return fs.readFileSync(p, 'utf8');
}

const splitList = (s) => s.split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);

/** 把设定集解析成：总述 + 一条条词条 */
export function parseCanon(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  let category = null;
  let core = [];
  const entries = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const paras = cur.body.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    cur.description = (paras[0] ?? '').replace(/\n/g, '');
    cur.detail = paras.slice(1).join('\n\n') || null;
    delete cur.body;
    if (cur.description) entries.push(cur);
    cur = null;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.startsWith('> ') || line === '>') continue; // 说明文字
    if (/^#\s/.test(line)) continue;
    const h2 = line.match(/^##\s+(.+)/);
    if (h2) { flush(); category = h2[1].trim(); continue; }
    const h3 = line.match(/^###\s+(.+)/);
    if (h3) { flush(); cur = { category, term: h3[1].trim(), aliases: [], circles: ['所有人'], body: [] }; continue; }
    if (category === '总述' && !cur) { core.push(line); continue; }
    if (!cur) continue;
    const alias = line.match(/^别名[:：]\s*(.+)/);
    if (alias) { cur.aliases = splitList(alias[1]); cur.body.push(''); continue; } // 字段行也算分段
    const who = line.match(/^知道的人[:：]\s*(.+)/);
    if (who) { cur.circles = splitList(who[1]); cur.body.push(''); continue; }
    const yr = line.match(/^年份[:：]\s*(\d+)\s*(?:[-–～~到至]\s*(\d*))?/);
    if (yr) { cur.from = Number(yr[1]); cur.to = yr[2] === undefined ? cur.from : (yr[2] ? Number(yr[2]) : null); cur.body.push(''); continue; }
    cur.body.push(line);
  }
  flush();
  return { core: core.join('\n').trim(), entries };
}

/** 同步到存档：新增/更新正典词条，删掉设定集里已经没有的正典词条 */
export function syncCanon(w, md = readCanon()) {
  const { core, entries } = parseCanon(md);
  if (!core) throw new Error('设定集缺少“## 总述”');
  const terms = new Set();
  for (const e of entries) {
    terms.add(e.term);
    w.db.prepare(`INSERT INTO lore (term, kind, description, t, canon, category, aliases, circles, detail)
        VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
        ON CONFLICT(term) DO UPDATE SET kind = excluded.kind, description = excluded.description, canon = 1,
          category = excluded.category, aliases = excluded.aliases, circles = excluded.circles, detail = excluded.detail`)
      .run(e.term, e.category, e.description, w.now(), e.category, j.str(e.aliases), j.str(e.circles), e.detail);
  }
  const old = w.db.prepare('SELECT term FROM lore WHERE canon = 1').all().map((r) => r.term).filter((t) => !terms.has(t));
  for (const t of old) w.db.prepare('DELETE FROM lore WHERE term = ? AND canon = 1').run(t);
  w.setMeta('world_core', core);
  const timeline = entries.filter((e) => e.from != null && !e.circles.includes('无人'))
    .map((e) => ({ term: e.term, from: e.from, to: e.to })).sort((a, b) => a.from - b.from);
  w.setMeta('canon_timeline', JSON.stringify(timeline));
  return { core, timeline, entries: entries.length, removed: old.length };
}
