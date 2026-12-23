import { api, appEvents } from './api.js';

let pending = null;
let revision = 0;

// 由存档的当地日期计算零点，不能用电脑的日期或时区。
export function nextMidnight({local, now}) {
  const [,year,month,day,hour,minute] = local.match(/^星历(\d+)年(\d+)月(\d+)日 (\d\d):(\d\d)$/);
  const date = new Date(Date.UTC(+year, month-1, +day+1));
  const remaining = 1440 - hour*60 - Number(minute);
  return {
    local: `星历${date.getUTCFullYear()}年${date.getUTCMonth()+1}月${date.getUTCDate()}日 00:00`,
    now: (Math.floor(now/60000)+remaining)*60000,
    online: true,
    preview: true
  };
}

export async function readClock() {
  if (pending) return pending;
  const before = revision;
  const data = await api('/clock', undefined, {timeout:3000});
  // 睡前发出的旧请求不能把刚更新的时钟拨回去。
  if (before !== revision) return readClock();
  return data;
}

export function settlingSleep() { return pending !== null; }

export async function advanceToMidnight(clock) {
  if (pending) return;
  pending = nextMidnight(clock);
  revision++;
  appEvents.dispatchEvent(new Event('clockchange'));
  try {
    await api('/time/midnight', {}, {timeout:120000});
  } finally {
    pending = null;
    revision++;
    appEvents.dispatchEvent(new Event('clockchange'));
  }
}
