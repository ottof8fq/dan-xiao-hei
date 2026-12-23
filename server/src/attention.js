// 算力分级：关注度高就升档，冷落了就降档。
//   focus（焦点）     正在和玩家聊天的人
//   related（相关）   最近有来往、和剧情相关、手上有事的人 —— 每几小时“想一次”
//   background（背景）认识但不常联系 —— 不调用 AI，被找到时才补算
//   crowd（路人）     不单独模拟
import { listActors, rel, setFields, getActor } from './actors.js';
import { schedule } from './jobs.js';
import { HOUR, MIN } from './time.js';

export const THRESHOLD_RELATED = 30;

export function attentionScore(w, npc) {
  const player = w.playerId();
  const now = w.now();
  let score = 0;
  if (player) {
    const r = rel(w, npc.id, player);
    score += Math.max(0, r.affinity) * 0.4 + Math.max(0, r.trust) * 0.2;
    if (r.last_contact_at) score += 40 * Math.exp(-(now - r.last_contact_at) / (36 * HOUR));
  }
  if (npc.persona?.plot) score += 30;                                     // 剧情人物：不管玩家理不理，都有自己的生活
  if (npc.persona?.major) score += 10;                                    // 重要人物
  if (npc.state?.viewedAt && now - npc.state.viewedAt < HOUR) score += 30; // 玩家正在看他的主页
  if ((npc.state?.plans ?? []).length) score += 20;                       // 手上有事在做
  if (npc.state?.relatedUntil && now < npc.state.relatedUntil) score += 30; // 刚收到别人的消息等
  return Math.round(score);
}

export function recomputeTiers(w) {
  const player = w.playerId();
  const now = w.now();
  const changes = [];
  for (const npc of listActors(w, ['npc'])) {
    // 固定新闻播报员只负责每日新闻，不参与普通 NPC 的注意力和思考调度。
    if (npc.persona?.specialRole === 'daily-news-anchor') {
      if (npc.tier !== 'background' || npc.attention !== 0) {
        setFields(w, npc.id, { tier: 'background', attention: 0 });
      }
      continue;
    }
    const score = attentionScore(w, npc);
    let tier;
    const r = player ? rel(w, npc.id, player) : null;
    if (r?.last_contact_at && now - r.last_contact_at < 30 * MIN) tier = 'focus';
    else tier = score >= THRESHOLD_RELATED ? 'related' : 'background';
    if (tier !== npc.tier || score !== npc.attention) setFields(w, npc.id, { tier, attention: score });
    if (tier !== npc.tier) {
      changes.push({ id: npc.id, from: npc.tier, to: tier, score });
      if (tier === 'related' || tier === 'focus') ensureThinking(w, npc.id);
    }
  }
  return changes;
}

export function ensureThinking(w, npcId) {
  schedule(w, 'npc.think', w.now() + w.rng.range(10, 60) * MIN, { npc: npcId }, { dedupe: `think:${npcId}`, mode: 'keep' });
}

export function setTier(w, id, tier) {
  const a = getActor(w, id);
  if (a && a.tier !== tier) {
    setFields(w, id, { tier });
    if (tier === 'focus' || tier === 'related') ensureThinking(w, id);
  }
}

export function registerAttention(w) {
  w.on_job('attention', () => {
    const changes = recomputeTiers(w);
    if (changes.length) w.emit('tiers', changes);
    schedule(w, 'attention', w.now() + HOUR, {}, { dedupe: 'attention' });
  });
}
