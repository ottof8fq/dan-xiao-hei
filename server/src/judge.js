// 规则裁判：AI 只提议，程序做决定（铁律 2）。
// NPC 想转钱、想做事、想发帖、想找人——都先交到这里检查，合规的才写进总账。
import { record, VIS, getEvent } from './ledger.js';
import { transfer, balance } from './economy.js';
import { getActor, rel, contactsOf, updateState } from './actors.js';
import { schedule } from './jobs.js';
import { addMemory } from './memory.js';
import { findLeaks } from './ai/guard.js';
import { JUDGE_SYSTEM, judgeUser } from './ai/prompts.js';
import { HOUR, DAY } from './time.js';

// 做事的种类：基础成功率、基础动静、做完别人能不能看到、需不需要特殊本事
export const DEEDS = {
  raid: { chance: 0.45, magnitude: 55, visibility: VIS.WITNESSED, needs: 'raid', label: '劫掠' },
  smuggle: { chance: 0.6, magnitude: 15, visibility: VIS.PRIVATE, needs: 'smuggle', label: '走私' },
  trade: { chance: 0.8, magnitude: 4, visibility: VIS.PRIVATE, label: '做买卖' },
  investigate: { chance: 0.6, magnitude: 8, visibility: VIS.PRIVATE, label: '打听调查' },
  spread_rumor: { chance: 0.75, magnitude: 18, visibility: VIS.WITNESSED, label: '散布消息' },
  travel: { chance: 0.95, magnitude: 1, visibility: VIS.PRIVATE, label: '出行' },
  work: { chance: 0.95, magnitude: 1, visibility: VIS.PRIVATE, label: '干活' },
  other: { chance: null, magnitude: null, visibility: VIS.WITNESSED, label: '其他' },
};

export const PROACTIVE = { perNpcCooldown: 6 * HOUR, perDayToPlayer: 6 };

/** 把 AI 写的名字（“对方”“老周”“@dock_cat”“星环商会”）解析成参与者 id */
export function resolveName(w, actor, name, counterpartId) {
  if (!name) return null;
  const n = String(name).trim().replace(/^@/, '');
  if (['对方', '你', 'ta', '他', '她'].includes(n)) return counterpartId;
  const byId = getActor(w, n);
  if (byId) return byId.id;
  const r = w.db.prepare('SELECT id FROM actors WHERE name = ? OR handle = ?').get(n, n);
  if (r) return r.id;
  // 外号（“老周”“周叔”“巡防队”）
  const nick = w.db.prepare("SELECT a.id FROM actors a, json_each(a.persona, '$.aliases') x WHERE x.value = ?").get(n);
  if (nick) return nick.id;
  // 模糊：AI 常写成“星环商会货船（苏蔓给的航线）”。先去掉括号里的附注，再找句子里【最先出现】的名字或外号。
  const core = n.replace(/[（(][^）)]*[）)]/g, '').trim() || n;
  const all = w.db.prepare("SELECT id, name, persona FROM actors WHERE kind IN ('npc','org','player')").all();
  let best = null;
  for (const a of all) {
    const names = [a.name, ...(JSON.parse(a.persona || '{}').aliases ?? [])].filter((x) => x && x.length >= 2);
    for (const nm of names) {
      const i = core.indexOf(nm);
      const hit = i >= 0 ? i : (nm.includes(core) && core.length >= 2 ? 0 : -1);
      if (hit < 0) continue;
      if (!best || hit < best.i || (hit === best.i && nm.length > best.len)) best = { id: a.id, i: hit, len: nm.length };
    }
  }
  return best?.id ?? null;
}

/** NPC 对某人最多肯给多少钱（按信任） */
export function generosityLimit(w, giverId, receiverId) {
  const r = rel(w, giverId, receiverId);
  const bal = balance(w, giverId);
  if (r.trust >= 60) return Math.floor(bal * 0.5);
  if (r.trust >= 30) return Math.floor(bal * 0.2);
  if (r.trust >= 0) return Math.min(300, Math.floor(bal * 0.05));
  return 0;
}

/**
 * 执行一组提议。返回每条的结果（成功/拒绝 + 原因），拒绝的不会发生。
 * source: 'chat' | 'think'
 */
export async function applyActions(w, actor, actions, { counterpartId = null, causeId = null, source = 'chat' } = {}) {
  const results = [];
  for (const a of (Array.isArray(actions) ? actions : []).slice(0, 4)) {
    let r;
    try {
      r = await applyOne(w, actor, a, { counterpartId, causeId, source });
    } catch (e) {
      r = { ok: false, reason: `出错：${e.message}` };
    }
    results.push({ action: a, ...r });
    if (!r.ok) w.emit('judge.reject', { actor: actor.id, action: a, reason: r.reason });
  }
  return results;
}

async function applyOne(w, actor, a, { counterpartId, causeId, source }) {
  if (!a || typeof a !== 'object') return { ok: false, reason: '格式不对' };
  switch (a.type) {
    case 'transfer': {
      const to = resolveName(w, actor, a.to, counterpartId);
      if (!to) return { ok: false, reason: `找不到收款人 ${a.to}` };
      const amount = Math.floor(Number(a.amount));
      if (!(amount > 0)) return { ok: false, reason: '金额不对' };
      const limit = generosityLimit(w, actor.id, to);
      if (amount > limit) return { ok: false, reason: `信任不够，最多只肯给 ${limit}` };
      const res = transfer(w, { from: actor.id, to, amount, reason: String(a.reason || '转账').slice(0, 40), by: 'ai', cause_id: causeId });
      return res.ok ? { ok: true, eventId: res.eventId } : { ok: false, reason: res.error };
    }
    case 'post': {
      const text = String(a.text || '').trim().slice(0, 200);
      if (!text) return { ok: false, reason: '空帖子' };
      if (findLeaks(text).length) return { ok: false, reason: '露馅' };
      const id = record(w, { type: 'post', actor: actor.id, visibility: VIS.PUBLIC, payload: { text }, cause_id: causeId, magnitude: 1, location: actor.location });
      return { ok: true, eventId: id };
    }
    case 'tell': {
      const to = resolveName(w, actor, a.to, counterpartId);
      if (!to || to === actor.id) return { ok: false, reason: `找不到 ${a.to}` };
      const target = getActor(w, to);
      if (!target || !['npc', 'player'].includes(target.kind)) return { ok: false, reason: '只能私信人' };
      if (rel(w, actor.id, to)._new) return { ok: false, reason: '不认识对方' };
      const text = String(a.text || '').trim().slice(0, 300);
      if (!text || findLeaks(text).length) return { ok: false, reason: '内容不合格' };
      // 主动找玩家要节制：太多像骚扰，太少像死城
      if (target.kind === 'player' && source === 'think') {
        const st = actor.state ?? {};
        if (st.lastProactiveAt && w.now() - st.lastProactiveAt < PROACTIVE.perNpcCooldown) return { ok: false, reason: '刚找过玩家，冷却中' };
        const today = w.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'message' AND targets = ? AND t > ? AND json_extract(payload, '$.proactive') = 1")
          .get(JSON.stringify([to]), w.now() - DAY).n;
        if (today >= PROACTIVE.perDayToPlayer) return { ok: false, reason: '今天主动找玩家的人已经够多了' };
        updateState(w, actor.id, { lastProactiveAt: w.now() });
      }
      const id = w.sendMessage(actor.id, to, text, { causeId, proactive: source === 'think' });
      return { ok: true, eventId: id };
    }
    case 'deed':
      return startDeed(w, actor, a, { counterpartId, causeId });
    default:
      // AI 有时把做事的种类直接写成动作名（"work"、"raid"），当成 deed 处理，规矩照样查
      if (DEEDS[a.type]) return startDeed(w, actor, { ...a, type: 'deed', kind: a.type }, { counterpartId, causeId });
      return { ok: false, reason: `不认识的动作 ${a.type}` };
  }
}

async function startDeed(w, actor, a, { counterpartId, causeId }) {
  const kind = DEEDS[a.kind] ? a.kind : 'other';
  const spec = DEEDS[kind];
  const caps = actor.persona?.capabilities ?? [];
  if (spec.needs && !caps.includes(spec.needs)) return { ok: false, reason: `${actor.name} 没有${spec.label}的本事` };
  const active = (actor.state?.plans ?? []).length;
  if (active >= 2) return { ok: false, reason: '手上的事太多了' };
  const plan = String(a.plan || spec.label).slice(0, 120);
  const target = String(a.target || '').slice(0, 40);
  let chance = spec.chance;
  let magnitude = spec.magnitude;
  let hours = Math.max(1, Math.min(72, Number(a.hours) || 6));
  let publicSummary = null;
  if (kind === 'other' || kind === 'raid') {
    // 冒险的、说不清的事：请 AI 裁判估一下（玩家不在等，可以好好想）
    try {
      const res = await w.ai.call('judge', {
        actorId: actor.id, system: JUDGE_SYSTEM,
        user: judgeUser({ actor: { name: actor.name, occupation: actor.persona?.occupation, capabilities: caps }, deed: { kind, target, plan, hours }, context: `地点：${w.systemName(actor.location)}` }),
      });
      const d = res.data ?? {};
      if (kind === 'other') {
        chance = clamp(Number(d.success_chance), 0.05, 0.95, 0.5);
        magnitude = clamp(Number(d.magnitude), 0, 80, 10);
      } else {
        chance = clamp(Number(d.success_chance), 0.15, 0.8, chance);
      }
      hours = clamp(Number(d.hours), 1, 72, hours);
      publicSummary = d.summary ? String(d.summary).slice(0, 120) : null;
    } catch {
      chance ??= 0.5; magnitude ??= 10;
    }
  }
  const startId = record(w, {
    type: 'deed.start', actor: actor.id, visibility: VIS.PRIVATE, cause_id: causeId, location: actor.location,
    payload: { kind, target, plan, summary: `${actor.name} 决定去${spec.label}：${plan}` },
  });
  const plans = [...(actor.state?.plans ?? []), `${spec.label}：${plan}（预计 ${Math.round(hours)} 小时）`];
  updateState(w, actor.id, { plans });
  schedule(w, 'deed.resolve', w.now() + hours * HOUR, { actorId: actor.id, startId, kind, target, plan, chance, magnitude, publicSummary });
  return { ok: true, eventId: startId };
}

/** 到点：这件事成了没有？结果由程序掷骰子，不由 AI 说了算 */
export function resolveDeed(w, { actorId, startId, kind, target, plan, chance, magnitude, publicSummary }) {
  const actor = getActor(w, actorId);
  const spec = DEEDS[kind] ?? DEEDS.other;
  const success = w.rng.chance(chance);
  const targetId = resolveName(w, actor, target, null);
  const alias = actor.persona?.publicAlias ?? '有人';
  let summary;
  let effects = '';
  if (kind === 'raid') {
    if (success && targetId) {
      const loot = Math.min(30000, Math.floor((w.balanceOf(targetId) || 0) * 0.08));
      if (loot > 0) {
        const t = transfer(w, { from: targetId, to: actorId, amount: loot, reason: '被劫走的货款', by: 'system', cause_id: startId });
        if (t.ok) effects = `损失约 ${loot} 信用点`;
      }
    }
    // 公开的说法由程序自己拼，不用 AI 写的 target 原话（那里面可能夹带“苏蔓给的航线”这种内情）
    const victim = targetId ? `${w.actorName(targetId)}的船` : '一艘过路的船';
    summary = success
      ? `${victim}遭到${alias}劫掠${effects ? `，${effects}` : ''}`
      : `${alias}试图劫掠${victim}，被击退`;
  } else {
    summary = success ? (publicSummary ?? `${alias}${spec.label}`) : `${alias}${spec.label}，没有成功`;
  }
  const visibility = spec.visibility;
  // 只有自己知道的事，没有“旁人看到的版本”
  if (visibility === VIS.PRIVATE) summary = null;
  else summary = scrubNames(w, summary, { actor, keep: targetId ? [targetId] : [] });
  const outcomeId = record(w, {
    type: 'deed', actor: actorId, targets: targetId ? [targetId] : [], location: actor.location,
    visibility, cause_id: startId,
    magnitude: success ? (magnitude ?? 10) : Math.round((magnitude ?? 10) * 0.6),
    payload: { kind, target, plan, success, summary: `${actor.name}${success ? '成功' : '失败'}：${plan}`, public_summary: summary },
  });
  addMemory(w, actorId, { text: `我去${spec.label}（${plan}），${success ? '成了' : '没成'}。${effects}`, importance: Math.min(9, 3 + Math.round((magnitude ?? 10) / 15)), source_event_id: outcomeId });
  const plans = (actor.state?.plans ?? []).filter((p) => !p.includes(plan));
  updateState(w, actorId, { plans });
  return { outcomeId, success };
}

/**
 * 公开文字的最后一道保险：旁人不该知道的名字一律抹掉。
 * 动手的人 → 他在外面的名号（“红骷髅的快船”）或“有人”；受害方可以留；其他人 → “某人”。
 */
export function scrubNames(w, text, { actor, keep = [] }) {
  if (!text) return text;
  let out = String(text);
  const people = w.db.prepare("SELECT id, name, persona FROM actors WHERE kind IN ('npc','player')").all();
  for (const p of people) {
    if (keep.includes(p.id)) continue;
    const persona = JSON.parse(p.persona || '{}');
    const names = [p.name, ...(persona.aliases ?? [])].filter((n) => n && n.length >= 2).sort((a, b) => b.length - a.length);
    const repl = p.id === actor?.id ? (actor.persona?.publicAlias ?? '有人') : '某人';
    for (const n of names) out = out.split(n).join(repl);
  }
  return out;
}

function clamp(x, lo, hi, fallback) {
  if (!Number.isFinite(x)) return fallback;
  return Math.max(lo, Math.min(hi, x));
}

export function eventSummaryForPublic(w, ev) {
  return ev.payload?.public_summary ?? ev.payload?.summary ?? ev.payload?.text ?? getEvent(w, ev.id)?.type;
}
