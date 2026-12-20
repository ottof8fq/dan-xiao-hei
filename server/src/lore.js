// 设定登记簿。两种设定：
//   正典（canon = 1）：来自 世界观/世界观设定集.md，由我们写，AI 只能遵守。
//   小设定（canon = 0）：AI 聊天时随口说出的小东西（店名、街角、外号、物件），说出口就登记，之后不能改口。
// AI 不能新增大设定（星球、组织、历史、名人、科技）。
import { j } from './db.js';

const AI_KINDS = { place: '小地方', shop: '小地方', item: '物件', slang: '说法', misc: '杂项', person: '小人物' };
// 听起来像“大设定”的名字，AI 不能登记
const MAJOR_SUFFIX = /(星区|星系|星球|行星|议会|联盟|同盟|帝国|共和国|政府|教团|教会|商会|集团|公司|署|局|军|舰队|战争|事件|纪元|时代)$/;

/** AI 写的新设定格式五花八门（字符串、name/definition/text……），统一成 {term, kind, description} */
export function normalizeLore(x) {
  if (typeof x === 'string') {
    const m = x.match(/^(.{1,16}?)(?:[：:]|——|—|，|,| - )\s*(.+)$/);
    return m ? { term: m[1].trim(), kind: 'misc', description: m[2].trim() } : null;
  }
  if (!x || typeof x !== 'object') return null;
  const term = x.term ?? x.name ?? x.word;
  const loose = x.text ?? x.v ?? x.value;
  if (!term && typeof loose === 'string') { // {"text":"黑曜石酒吧：……","kind":"place"} 这种写法
    const n = normalizeLore(loose);
    return n ? { ...n, kind: x.kind ?? x.type ?? x.k ?? 'misc' } : null;
  }
  let description = x.description ?? x.definition ?? x.desc ?? x.text ?? x.explanation;
  if (term && description && String(description).startsWith(`${term}：`)) description = String(description).slice(String(term).length + 1);
  return term && description ? { term: String(term).trim(), kind: x.kind ?? x.type ?? 'misc', description: String(description).trim() } : null;
}

export function registerLore(w, raw) {
  const n = normalizeLore(raw);
  if (!n) return { ok: false, reason: 'bad' };
  const { source_actor = null, source_event_id = null } = raw ?? {};
  const circles = Array.isArray(raw?.circles) && raw.circles.length ? raw.circles : ['所有人'];
  let { term, kind, description } = n;
  if (!AI_KINDS[kind]) kind = 'misc';
  term = String(term || '').trim();
  description = String(description || '').trim();
  if (!term || !description || term.length > 16) return { ok: false, reason: 'bad' };
  const ex = findLore(w, term);
  if (ex) {
    // AI 登记的小设定：又有别人说起，知道的人就多了（私下的词被公开说了 → 变成人人知道）
    if (!ex.canon) {
      const had = j.parse(ex.circles, ['所有人']);
      const merged = had.includes('所有人') || circles.includes('所有人') ? ['所有人'] : [...new Set([...had, ...circles])];
      if (merged.length !== had.length || merged[0] !== had[0]) w.db.prepare('UPDATE lore SET circles = ? WHERE id = ?').run(j.str(merged), ex.id);
    }
    return { ok: false, reason: 'exists', existing: ex };
  }
  if (MAJOR_SUFFIX.test(term)) return { ok: false, reason: 'major', note: 'AI 不能新增大设定' };
  w.db.prepare('INSERT INTO lore (term, kind, description, source_actor, source_event_id, t, canon, category, circles) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)')
    .run(term, kind, description.slice(0, 200), source_actor, source_event_id, w.now(), AI_KINDS[kind], j.str(circles));
  return { ok: true };
}

/** 按名字或别名找词条 */
export function findLore(w, term) {
  const direct = w.db.prepare('SELECT * FROM lore WHERE term = ?').get(term);
  if (direct) return direct;
  return w.db.prepare('SELECT * FROM lore WHERE canon = 1').all().find((l) => j.parse(l.aliases, []).includes(term)) ?? null;
}

/** 只有某个人自己知道（私聊里冒出来的词） */
export const personCircle = (id) => `人:${id}`;
/** 一个人“知道的范围”：他的圈子 + 他自己 */
export const circlesOf = (actor) => [...(actor?.persona?.circles ?? []), personCircle(actor?.id)];

function visibleTo(l, circles) {
  const c = j.parse(l.circles, ['所有人']);
  if (c.includes('无人')) return false;
  return c.includes('所有人') || c.some((x) => circles.includes(x));
}

/**
 * 和这段文字相关、而且这个人“该知道”的设定。
 * circles：这个人所在的圈子（船员圈、海盗圈……）；“隐藏的真相”谁都看不到。
 */
export function relevantLore(w, text = '', limit = 12, { circles = [] } = {}) {
  const all = w.db.prepare('SELECT term, kind, description, aliases, circles, canon FROM lore ORDER BY canon DESC, id').all();
  const hits = all.filter((l) => visibleTo(l, circles) && [l.term, ...j.parse(l.aliases, [])].some((x) => x.length >= 2 && text.includes(x)));
  // 圈内知识：即使没提到，也会想到（比如海盗知道红骷髅的头目是谁）
  const inner = circles.length ? all.filter((l) => !j.parse(l.circles, []).includes('所有人') && visibleTo(l, circles)) : [];
  const seen = new Set();
  return [...hits, ...inner].filter((l) => !seen.has(l.term) && seen.add(l.term)).slice(0, limit)
    .map(({ term, kind, description }) => ({ term, kind, description }));
}

/** 所有人都知道的设定（给群演、总编辑这种“面向公众”的角色） */
export function publicLore(w, { categories = null } = {}) {
  return w.db.prepare('SELECT term, category, description, circles FROM lore ORDER BY canon DESC, id').all()
    .filter((l) => visibleTo(l, []) && (!categories || categories.includes(l.category)))
    .map(({ term, description }) => ({ term, description }));
}

export function allLore(w) {
  return w.db.prepare('SELECT * FROM lore ORDER BY id').all();
}
