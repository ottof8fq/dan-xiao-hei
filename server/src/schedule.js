// 日程：每个人有自己的作息（按他所在星系的当地时间）。
// 什么时候在睡觉、在上班、多久看一次手机——全部由程序算，不花 token。
import { localHour, MIN, HOUR } from './time.js';
import { systemOffset } from './starmap.js';

export const DEFAULT_SCHEDULE = {
  sleep: [23.5, 7.5],     // 当地 23:30 睡，07:30 起
  work: [9, 18],          // 上班时段；null = 没有固定工作
  phoneFree: 12,          // 空闲时平均多少分钟看一次手机
  phoneBusy: 75,          // 忙的时候平均多少分钟看一次
  wakeCheck: 20,          // 起床后平均多少分钟看手机
};

function inRange(h, [a, b]) {
  return a <= b ? h >= a && h < b : h >= a || h < b;
}

export function scheduleOf(actor) {
  return { ...DEFAULT_SCHEDULE, ...(actor.persona?.schedule ?? {}) };
}

export function activityAt(w, actor, t) {
  const s = scheduleOf(actor);
  const h = localHour(t, systemOffset(w, actor.location));
  if (s.sleep && inRange(h, s.sleep)) return 'sleeping';
  if (s.work && inRange(h, s.work)) return 'working';
  return 'free';
}

/** 从 t 起，这个人下一次醒着的时刻 */
export function nextAwake(w, actor, t) {
  let x = t;
  for (let i = 0; i < 24 * 6; i++) {
    if (activityAt(w, actor, x) !== 'sleeping') return x;
    x += 10 * MIN;
  }
  return t + 8 * HOUR;
}

/**
 * 消息在 t 送达，这个人大概什么时候会看到？
 * 睡着 → 起床后才看；上班 → 隔很久才瞄一眼；空闲 → 很快。
 */
export function whenWillSee(w, actor, t, rng) {
  const s = scheduleOf(actor);
  let at = t;
  for (let guard = 0; guard < 4; guard++) {
    const act = activityAt(w, actor, at);
    if (act === 'sleeping') {
      const woke = nextAwake(w, actor, at) + Math.max(60_000, rng.expo(s.wakeCheck * MIN));
      if (activityAt(w, actor, woke) !== 'sleeping') return Math.round(woke);
      at = woke;
      continue;
    }
    const mean = (act === 'working' ? s.phoneBusy : s.phoneFree) * MIN;
    const candidate = at + Math.max(15_000, rng.expo(mean));
    if (activityAt(w, actor, candidate) === 'sleeping') { at = candidate; continue; }
    return Math.round(candidate);
  }
  return Math.round(at);
}
