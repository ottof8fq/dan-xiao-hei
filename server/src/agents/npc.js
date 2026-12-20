// NPC：回复聊天、定期“想一次”、补算、路人转正。
// 每次调用只给他“该知道的”那一包文字（知情范围在这里落地）。
import { getActor, contactsOf, updateState, setFields, rel, adjustRel, ensureRel, follow } from '../actors.js';
import { knownRecent, publicFeedFor, describe, record, VIS } from '../ledger.js';
import { recall, addMemory } from '../memory.js';
import { relevantLore, registerLore, circlesOf } from '../lore.js';
import { balance } from '../economy.js';
import { schedule, hasPending } from '../jobs.js';
import { applyActions } from '../judge.js';
import { activityAt } from '../schedule.js';
import { systemOffset } from '../starmap.js';
import { findLeaks } from '../ai/guard.js';
import { npcSystem, chatUser, thinkUser, catchupUser, rewriteUser, promoteSystem, promoteUser } from '../ai/prompts.js';
import { pendingIncoming, isKeyDialogue, typingMs } from '../messaging.js';
import { fmt, fmtShort, MIN, HOUR, DAY, SEC } from '../time.js';

const ACTIVITY_TEXT = { sleeping: '刚醒（本来在睡觉）', working: '在上班', free: '有空' };

/** 给某个 NPC 准备“他知道的世界” */
export function buildContext(w, npc, { query = '', aboutId = null } = {}) {
  const now = w.now();
  const act = activityAt(w, npc, now);
  const contacts = contactsOf(w, npc.id).filter((c) => c.kind !== 'crowd').slice(0, 10);
  const memories = recall(w, npc.id, query, { k: 8, about: aboutId }).map((m) => `[${fmtShort(m.t)}] ${m.text}`);
  const known = [
    ...knownRecent(w, npc.id, { since: now - 3 * DAY, limit: 10 }),
    ...publicFeedFor(w, npc.id, { since: now - 2 * DAY, limit: 6 }),
  ];
  const seen = new Set();
  const knownLines = known.filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => a.t - b.t)
    .map((e) => describe(w, { ...e, payload: { ...e.payload, summary: e.actor === npc.id ? e.payload.summary : (e.payload.public_summary ?? e.payload.summary) } }));
  const myPosts = w.db.prepare("SELECT payload FROM events WHERE type = 'post' AND actor = ? ORDER BY t DESC LIMIT 5").all(npc.id)
    .map((r) => JSON.parse(r.payload).text).reverse();
  const loreText = [query, ...memories, ...knownLines].join(' ');
  return {
    localTime: fmt(now, systemOffset(w, npc.location)).replace(/^星历/, ''),
    place: w.systemName(npc.location),
    activity: act === 'working' && npc.persona?.occupation ? `在上班（${npc.persona.occupation}）` : ACTIVITY_TEXT[act],
    mood: npc.state?.mood,
    status: npc.state?.status,
    balance: balance(w, npc.id),
    people: contacts.map((c) => {
      const other = getActor(w, c.b);
      return { name: c.name, desc: other?.kind === 'player' ? `${['男', '女'].includes(other.persona?.gender) ? `${other.persona.gender}，` : ''}${other.persona?.occupation ?? '船长'}` : (other?.persona?.occupation ?? other?.kind), affinity: c.affinity, trust: c.trust, note: c.note };
    }),
    memories,
    known: knownLines,
    lore: relevantLore(w, loreText, 12, { circles: circlesOf(npc) }),
    myPosts,
    plans: npc.state?.plans ?? [],
  };
}

/** 陌生人第一次找他：没聊过，也没有任何交情 */
export function isFirstContact(w, npcId, otherId, history) {
  const r = rel(w, npcId, otherId);
  return history.length === 0 && !r.note && r.affinity === 0 && r.trust === 0;
}

export function chatHistory(w, npcId, otherId, beforeId, limit = 16) {
  const rows = w.db.prepare(`SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
      AND event_id < ? AND (from_id = ? OR read_at IS NOT NULL) ORDER BY event_id DESC LIMIT ?`)
    .all(npcId, otherId, otherId, npcId, beforeId, npcId, limit).reverse();
  return rows.map((m) => `[${fmtShort(m.sent_at)}] ${m.from_id === npcId ? '你' : w.actorName(m.from_id)}：${m.text}`);
}

/** 最近 3 天里聊过的几个人，各取最后几句（自己主动找人之前要知道聊到哪了） */
export function recentChats(w, npcId, { people = 4, lines = 8, days = 3 } = {}) {
  const since = w.now() - days * 24 * HOUR;
  const others = w.db.prepare(`SELECT CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other, MAX(event_id) AS last
      FROM messages WHERE (from_id = ? OR (to_id = ? AND read_at IS NOT NULL)) AND sent_at > ?
      GROUP BY other ORDER BY last DESC LIMIT ?`).all(npcId, npcId, npcId, since, people);
  return others.map((o) => ({ name: w.actorName(o.other), lines: chatHistory(w, npcId, o.other, Number.MAX_SAFE_INTEGER, lines) }))
    .filter((c) => c.lines.length);
}

export function registerNpc(w) {
  // —— 回复聊天 ——
  w.on_job('npc.reply', async ({ npc: npcId, from, attempt = 0 }) => {
    let npc = getActor(w, npcId);
    const incoming = pendingIncoming(w, npcId, from);
    if (!incoming.length) return;
    await maybeCatchup(w, npc);
    npc = getActor(w, npcId);
    w.setTier(npcId, 'focus');
    const other = getActor(w, from);
    const texts = incoming.map((m) => m.text);
    const key = isKeyDialogue(w, npcId, from, texts);
    const ctx = buildContext(w, npc, { query: texts.join(' '), aboutId: from });
    const history = chatHistory(w, npcId, from, incoming[0].event_id);
    const firstContact = isFirstContact(w, npcId, from, history);
    let res;
    try {
      res = await w.ai.call(key ? 'npc_chat_key' : 'npc_chat', {
        actorId: npcId, major: !!npc.persona?.major, system: npcSystem(npc, w.now()),
        user: chatUser(ctx, { other: { name: other.name }, history, incoming: texts, firstContact }),
        flags: { from, key },
      });
    } catch (e) {
      // 网络/接口出问题：游戏里表现为星网信号不稳，过几分钟再试
      w.emit('signal', { npc: npcId, to: from, error: e.message });
      if (attempt < 3 && !e.budget) schedule(w, 'npc.reply', w.now() + 3 * MIN, { npc: npcId, from, attempt: attempt + 1 }, { dedupe: `reply:${npcId}:${from}`, mode: 'keep' });
      return;
    }
    let messages = normalizeMessages(res.data?.messages);
    messages = await fixLeaks(w, npc, messages);
    const lastIncoming = incoming.at(-1).event_id;
    updateState(w, npcId, { repliedTo: { ...(npc.state?.repliedTo ?? {}), [from]: lastIncoming } });
    // 排“正在输入…”和发送
    let cursor = w.now();
    for (const text of messages) {
      const dur = typingMs(text);
      schedule(w, 'npc.typing', cursor, { npc: npcId, to: from, until: cursor + dur });
      schedule(w, 'npc.say', cursor + dur, { npc: npcId, to: from, text, causeId: lastIncoming });
      cursor += dur + Math.round(w.rng.range(1, 4) * SEC);
    }
    const results = await applyActions(w, getActor(w, npcId), res.data?.actions, { counterpartId: from, causeId: lastIncoming, source: 'chat' });
    if (results.length) w.emit('npc.actions', { npc: npcId, results });
    schedule(w, 'memory.consolidate', cursor + 20 * MIN, { npc: npcId, other: from }, { dedupe: `mem:${npcId}:${from}`, mode: 'later' });
  });

  // —— 定期想一次（“相关”档的人才会想）——
  w.on_job('npc.think', async ({ npc: npcId }) => {
    let npc = getActor(w, npcId);
    if (!npc || npc.kind !== 'npc' || !['related', 'focus'].includes(npc.tier)) return;
    const budget = w.ai.budgetState();
    const interval = budget.level === 'ok' ? 4 * HOUR : budget.level === 'tight' ? 8 * HOUR : 12 * HOUR;
    const next = () => schedule(w, 'npc.think', w.now() + interval + w.rng.range(-30, 30) * MIN, { npc: npcId }, { dedupe: `think:${npcId}` });
    if (activityAt(w, npc, w.now()) === 'sleeping') return next();
    await maybeCatchup(w, npc);
    npc = getActor(w, npcId);
    const ctx = buildContext(w, npc, { query: (npc.persona?.goals ?? []).join(' ') });
    // 收到但还没处理的 NPC 私信，也在这时候看
    const inbox = w.db.prepare(`SELECT m.* FROM messages m JOIN actors a ON a.id = m.from_id WHERE m.to_id = ? AND a.kind = 'npc'
        AND m.read_at IS NOT NULL AND m.event_id > ? ORDER BY m.event_id`).all(npcId, npc.state?.inboxSeen ?? 0);
    if (inbox.length) ctx.known.push(...inbox.map((m) => `[${fmtShort(m.sent_at)}] ${w.actorName(m.from_id)} 私信你：“${m.text}”`));
    ctx.recentChats = recentChats(w, npcId);
    try {
      const res = await w.ai.call('npc_think', { actorId: npcId, system: npcSystem(npc, w.now()), user: thinkUser(ctx) });
      const d = res.data ?? {};
      updateState(w, npcId, {
        status: String(d.status ?? npc.state?.status ?? '').slice(0, 80),
        mood: String(d.mood ?? npc.state?.mood ?? '').slice(0, 12),
        plan: String(d.plan ?? '').slice(0, 120),
        inboxSeen: inbox.at(-1)?.event_id ?? npc.state?.inboxSeen ?? 0,
        lastThought: d.plan,
      });
      setFields(w, npcId, { last_sim_at: w.now() });
      const results = await applyActions(w, getActor(w, npcId), d.actions, { causeId: inbox.at(-1)?.event_id ?? null, source: 'think' });
      if (results.length) w.emit('npc.actions', { npc: npcId, results });
    } catch (e) {
      if (!e.budget) w.emit('ai.error', { role: 'npc_think', npc: npcId, error: e.message });
    }
    next();
  });
}

/** 补算：这个人很久没被模拟了，被找到时一次概括“这段时间过得怎样” */
export async function maybeCatchup(w, npc, { thresholdMs = 12 * HOUR } = {}) {
  const now = w.now();
  const from = npc.last_sim_at ?? npc.created_at;
  if (npc.kind !== 'npc' || now - from < thresholdMs) return false;
  const headlines = w.db.prepare("SELECT payload FROM events WHERE type = 'news' AND t > ? AND t <= ? ORDER BY magnitude DESC LIMIT 6")
    .all(from, now).map((r) => { const p = JSON.parse(r.payload); return `${p.title}：${p.body}`; });
  const ctx = buildContext(w, npc, {});
  try {
    const res = await w.ai.call('npc_catchup', {
      actorId: npc.id, system: npcSystem(npc, w.now()),
      user: catchupUser(ctx, { fromTime: fmt(from), toTime: fmt(now), headlines }),
    });
    const d = res.data ?? {};
    for (const m of (d.memories ?? []).slice(0, 4)) addMemory(w, npc.id, { text: m.text, importance: Math.min(6, m.importance ?? 3) });
    updateState(w, npc.id, { status: String(d.status ?? '').slice(0, 80), mood: String(d.mood ?? '').slice(0, 12), lastCatchup: d.summary });
  } catch (e) {
    w.emit('ai.error', { role: 'npc_catchup', npc: npc.id, error: e.message });
  }
  setFields(w, npc.id, { last_sim_at: now });
  return true;
}

/** 路人转正：第一次被人认真注意（加好友、私信）时，按他发过的帖子补全人设 */
export async function promoteCrowd(w, actorId) {
  const a = getActor(w, actorId);
  if (!a || a.kind !== 'crowd') return a;
  const posts = w.db.prepare("SELECT payload, t FROM events WHERE type = 'post' AND actor = ? ORDER BY t").all(actorId)
    .map((r) => JSON.parse(r.payload).text);
  const systems = w.db.prepare('SELECT id, name, description FROM systems').all();
  let persona = { occupation: '普通人', bio: '星网上的一个普通网友', personality: '随和', speech: '口语、短句', goals: ['过好自己的日子'], responsiveness: 0.6, strangerReply: 0.5 };
  let location = a.location;
  try {
    const res = await w.ai.call('promote', {
      actorId, system: promoteSystem(),
      user: promoteUser({ handle: a.handle, name: a.name, posts, systems, defaultLocation: a.location }),
    });
    if (res.data?.persona) persona = { ...persona, ...res.data.persona };
    if (res.data?.location && systems.some((s) => s.id === res.data.location)) location = res.data.location;
  } catch (e) {
    w.emit('ai.error', { role: 'promote', npc: actorId, error: e.message });
  }
  persona.promotedFrom = 'crowd';
  setFields(w, actorId, { kind: 'npc', persona, location, tier: 'background', last_sim_at: w.now() });
  w.emit('crowd.promoted', { id: actorId });
  return getActor(w, actorId);
}

function normalizeMessages(m) {
  const arr = (Array.isArray(m) ? m : m ? [m] : []).map((s) => String(s).trim()).filter(Boolean);
  return (arr.length ? arr : ['嗯']).slice(0, 3).map((s) => s.slice(0, 300));
}

async function fixLeaks(w, npc, messages) {
  const leaks = findLeaks(messages.join('\n'));
  if (!leaks.length) return messages;
  w.emit('leak', { npc: npc.id, leaks, messages });
  try {
    const res = await w.ai.call('rewrite', { actorId: npc.id, system: npcSystem(npc, w.now()), user: rewriteUser({ name: npc.name, messages, leaks }), flags: { leaks } });
    const fixed = normalizeMessages(res.data?.messages);
    if (!findLeaks(fixed.join('\n')).length) return fixed;
  } catch { /* 继续兜底 */ }
  // 兜底：去掉有问题的句子；全有问题就只回一句含糊的
  const clean = messages.filter((m) => !findLeaks(m).length);
  return clean.length ? clean : ['嗯？信号有点差，你刚说什么'];
}

export { ensureRel, follow, adjustRel, registerLore, record, VIS };
