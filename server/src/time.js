// 游戏时间：毫秒数，和现实一样 1:1 流逝（只在玩家开着游戏时走）。
export const SEC = 1000;
export const MIN = 60 * SEC;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

// 开局时间：星历 2387 年 3 月 14 日 08:00（星历标准时）
export const GAME_EPOCH = Date.UTC(2387, 2, 14, 8, 0, 0);

const pad = (n) => String(n).padStart(2, '0');

export function fmt(t, offsetH = 0) {
  const d = new Date(t + offsetH * HOUR);
  return `星历${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function fmtShort(t, offsetH = 0) {
  const d = new Date(t + offsetH * HOUR);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** 当地的钟点（0..24，带小数） */
export function localHour(t, offsetH = 0) {
  const h = (t / HOUR + offsetH) % 24;
  return h < 0 ? h + 24 : h;
}

/** 从 t 起，下一个当地 hour 点整的时刻 */
export function nextLocalHour(t, hour, offsetH = 0) {
  const now = localHour(t, offsetH);
  let diff = hour - now;
  if (diff <= 0) diff += 24;
  return Math.round(t + diff * HOUR);
}

/** 游戏日编号（按星历标准时，从 0 开始） */
export function gameDay(t) {
  return Math.floor((t - GAME_EPOCH + 8 * HOUR) / DAY);
}

export function humanDuration(ms) {
  if (ms < MIN) return `${Math.round(ms / SEC)}秒`;
  if (ms < HOUR) return `${Math.round(ms / MIN)}分钟`;
  if (ms < DAY) return `${(ms / HOUR).toFixed(1)}小时`;
  return `${(ms / DAY).toFixed(1)}天`;
}
