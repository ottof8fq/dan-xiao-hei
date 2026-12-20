// 记忆整理员：聊完以后在后台把对话压成几条记忆、更新关系、登记新设定。玩家不用等它。
import { getActor, rel, adjustRel, ensureRel } from '../actors.js';
import { addMemory, forget } from '../memory.js';
import { registerLore, publicLore, relevantLore, circlesOf, personCircle } from '../lore.js';
import { MEMORY_SYSTEM, memoryUser } from '../ai/prompts.js';
import { fmtShort } from '../time.js';

const relevantLoreFor = (w, npc) => relevantLore(w, '', 30, { circles: circlesOf(npc) });

export function registerMemoryKeeper(w) {
  w.on_job('memory.consolidate', async ({ npc: npcId, other }) => {
    const npc = getActor(w, npcId);
    if (!npc || !['npc', 'assistant'].includes(npc.kind)) return;
    ensureRel(w, npcId, other);
    const r = rel(w, npcId, other);
    const rows = w.db.prepare(`SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ? AND read_at IS NOT NULL))
        AND event_id > ? ORDER BY event_id LIMIT 60`).all(npcId, other, other, npcId, r.consolidated_to);
    if (!rows.length) return;
    const dialog = rows.map((m) => `[${fmtShort(m.sent_at)}] ${m.from_id === npcId ? npc.name : w.actorName(other)}：${m.text}`);
    try {
      const res = await w.ai.call('memory', {
        actorId: npcId, system: MEMORY_SYSTEM,
        user: memoryUser({ owner: `${npc.name}（${npc.persona?.occupation ?? ''}）`, other: w.actorName(other), dialog, oldNote: r.note, lore: [...publicLore(w), ...relevantLoreFor(w, npc)] }),
      });
      const d = res.data ?? {};
      for (const m of (d.memories ?? []).slice(0, 5)) {
        if (m?.text) addMemory(w, npcId, { text: m.text, importance: m.importance, about: other, source_event_id: rows.at(-1).event_id });
      }
      const clamp = (x) => Math.max(-8, Math.min(8, Number(x) || 0));
      adjustRel(w, npcId, other, { affinity: clamp(d.affinity_delta), trust: clamp(d.trust_delta) });
      if (d.note) w.db.prepare('UPDATE relationships SET note = ? WHERE a = ? AND b = ?').run(String(d.note).slice(0, 80), npcId, other);
      for (const l of (d.new_lore ?? []).slice(0, 3)) registerLore(w, { ...l, source_actor: npcId, source_event_id: rows.at(-1).event_id, circles: [personCircle(npcId), personCircle(other)] }); // 私聊里冒出来的词，只有聊天的两个人知道
      w.db.prepare('UPDATE relationships SET consolidated_to = ? WHERE a = ? AND b = ?').run(rows.at(-1).event_id, npcId, other);
      forget(w, npcId);
      w.emit('memory.updated', { npc: npcId, other, count: (d.memories ?? []).length });
    } catch (e) {
      if (!e.budget) w.emit('ai.error', { role: 'memory', npc: npcId, error: e.message });
    }
  });
}
