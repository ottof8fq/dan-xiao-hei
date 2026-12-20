// 消息的节奏：送达 → 看到（已读）→ 想不想回 → 过一会儿 → 正在输入… → 回复。
// 除了“写回复的内容”要调用 AI，其余全部由程序决定，不花 token。
import { record, learn, VIS } from './ledger.js';
import { schedule } from './jobs.js';
import { commDelay } from './starmap.js';
import { getActor, rel, touchContact, ensureRel, updateState } from './actors.js';
import { activityAt, whenWillSee } from './schedule.js';
import { SEC, MIN, HOUR } from './time.js';

export function sendMessage(w, from, to, text, { causeId = null, proactive = false, sticker = null } = {}) {
  const a = getActor(w, from);
  const b = getActor(w, to);
  if (!a || !b) throw new Error('收发人不存在');
  const now = w.now();
  const id = record(w, {
    type: 'message', actor: from, targets: [to], visibility: VIS.PRIVATE,
    payload: { text, proactive: proactive ? 1 : 0, ...(sticker ? { sticker } : {}) }, cause_id: causeId, knownBy: [from],
  });
  w.db.prepare('INSERT INTO messages (event_id, from_id, to_id, text, sent_at, sticker) VALUES (?, ?, ?, ?, ?, ?)').run(id, from, to, text, now, sticker);
  ensureRel(w, from, to);
  ensureRel(w, to, from);
  touchContact(w, from, to, now);
  // 助理就在主人的终端里，不走星际线路
  const delay = a.kind === 'assistant' || b.kind === 'assistant' ? 300 : commDelay(w, a.location, b.location);
  schedule(w, 'msg.deliver', now + delay, { eventId: id });
  return id;
}

export function registerMessaging(w) {
  // 送达：收件人这才“知道”这条消息
  w.on_job('msg.deliver', ({ eventId }) => {
    const m = w.db.prepare('SELECT * FROM messages WHERE event_id = ?').get(eventId);
    if (!m || m.delivered_at) return;
    const now = w.now();
    w.db.prepare('UPDATE messages SET delivered_at = ? WHERE event_id = ?').run(now, eventId);
    learn(w, m.to_id, eventId, 'delivered', now);
    touchContact(w, m.to_id, m.from_id, now);
    w.emit('message.delivered', { ...m, delivered_at: now });
    const to = getActor(w, m.to_id);
    if (to.kind === 'assistant') {
      // 助理 24 小时在线：马上看、马上回（连发几条就等最后一条再回）
      schedule(w, 'assistant.reply', now + 1500, {}, { dedupe: 'asst:reply', mode: 'later' });
    } else if (to.kind === 'npc' || to.kind === 'crowd') {
      const seeAt = whenWillSee(w, to, now, w.rng);
      schedule(w, 'msg.see', seeAt, { npc: m.to_id, from: m.from_id }, { dedupe: `see:${m.to_id}:${m.from_id}`, mode: 'earlier' });
    }
  });

  // 看到了：标记已读，然后决定回不回、多久回
  w.on_job('msg.see', async ({ npc, from }) => {
    const now = w.now();
    let actor = getActor(w, npc);
    if (actor.kind === 'crowd') actor = await w.promoteCrowd(npc); // 路人第一次被人私信：补全人设
    const unread = w.db.prepare('SELECT * FROM messages WHERE to_id = ? AND from_id = ? AND delivered_at IS NOT NULL AND read_at IS NULL ORDER BY event_id').all(npc, from);
    if (!unread.length) return;
    w.db.prepare('UPDATE messages SET read_at = ? WHERE to_id = ? AND from_id = ? AND delivered_at IS NOT NULL AND read_at IS NULL').run(now, npc, from);
    w.emit('message.read', { reader: npc, from, eventIds: unread.map((m) => m.event_id), read_at: now });
    const sender = getActor(w, from);
    if (sender.kind === 'npc') {
      // NPC 之间的私信：不当场回复，收件人下次“想事情”时自然会看到并决定
      schedule(w, 'memory.consolidate', now + 30 * MIN, { npc, other: from }, { dedupe: `mem:${npc}:${from}`, mode: 'later' });
      w.markRelated(npc, 'got-message');
      return;
    }
    const d = replyDecision(w, actor, from, unread.map((m) => m.text));
    if (d.reply) {
      schedule(w, 'npc.reply', now + d.delayMs, { npc, from }, { dedupe: `reply:${npc}:${from}`, mode: 'keep' });
    } else {
      // 已读不回；过几个小时可能想起来再回
      schedule(w, 'msg.reconsider', now + Math.max(30 * MIN, w.rng.expo(3 * HOUR)), { npc, from, p: d.p * 0.5 }, { dedupe: `reconsider:${npc}:${from}`, mode: 'keep' });
    }
    w.emit('npc.decided', { npc, from, ...d });
  });

  w.on_job('msg.reconsider', ({ npc, from, p }) => {
    if (!pendingIncoming(w, npc, from).length) return;
    if (w.rng.chance(p)) schedule(w, 'npc.reply', w.now() + w.rng.expo(5 * MIN), { npc, from }, { dedupe: `reply:${npc}:${from}`, mode: 'keep' });
  });

  w.on_job('npc.typing', ({ npc, to, until }) => {
    updateState(w, npc, { typingTo: to, typingUntil: until });
    w.emit('typing', { from: npc, to, until });
  });

  w.on_job('npc.say', ({ npc, to, text, causeId }) => {
    sendMessage(w, npc, to, text, { causeId });
    updateState(w, npc, { typingTo: null, typingUntil: null });
  });
}

/** 已读但还没回的消息 */
export function pendingIncoming(w, npc, from) {
  const actor = getActor(w, npc);
  const last = actor.state?.repliedTo?.[from] ?? 0;
  return w.db.prepare('SELECT * FROM messages WHERE to_id = ? AND from_id = ? AND read_at IS NOT NULL AND event_id > ? ORDER BY event_id').all(npc, from, last);
}

const KEY_RE = /(信用点|转账|借|还钱|欠|报酬|价钱|多少钱|交易|生意|合作|帮我|帮个忙|拜托|求你|去做|动手|干一票|劫|货船|秘密|背叛|出卖|告诉别人|\d{3,})/;

export function isKeyDialogue(w, npc, from, texts) {
  const all = texts.join(' ');
  if (KEY_RE.test(all)) return true;
  const r = rel(w, npc, from);
  return Math.abs(r.affinity) >= 45 || Math.abs(r.trust) >= 45; // 关系到了临界点
}

/** 回不回、多久回：按性格、关系、忙不忙、消息重不重要 */
export function replyDecision(w, actor, from, texts) {
  const p0 = actor.persona ?? {};
  const r = rel(w, actor.id, from);
  const known = r.last_contact_at && w.db.prepare('SELECT 1 FROM messages WHERE from_id = ? AND to_id = ? LIMIT 1').get(actor.id, from);
  let p = known ? (p0.responsiveness ?? 0.8) : (p0.strangerReply ?? 0.45);
  const all = texts.join(' ');
  p += r.affinity / 250;
  if (/[?？]|吗|呢|怎么|为什么|多少|能不能|可以吗/.test(all)) p += 0.1;
  if (isKeyDialogue(w, actor.id, from, texts)) p += 0.1;
  const act = activityAt(w, actor, w.now());
  if (act === 'working') p -= 0.1;
  p = Math.max(0.05, Math.min(0.98, p));
  const reply = w.rng.chance(p);
  const base = act === 'working' ? 2 * MIN + w.rng.expo(18 * MIN) : 15 * SEC + w.rng.expo(80 * SEC);
  const delayMs = Math.round(base + Math.min(60 * SEC, all.length * 300));
  return { reply, p, delayMs, activity: act };
}

/** 打字要多久：按字数 */
export function typingMs(text) {
  return Math.min(45 * SEC, 1500 + String(text).length * 320);
}
