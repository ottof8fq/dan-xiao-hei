// 定时任务：世界里“到点才发生”的事——消息送达、看到消息、回复、NPC 想事情、每天的报纸……
// 全部排进这张表，按时间顺序执行。快进 = 按顺序把中间的任务一口气跑完。
import { j } from './db.js';

/**
 * 排一个任务。
 * dedupe：同一个 key 只保留一个待办任务。
 *   mode 'keep'   —— 已有就不动（例如：已经排了“去看手机”，就不再排第二次）
 *   mode 'later'  —— 推迟到新的时间（例如：聊天还在继续，记忆整理往后推）
 *   mode 'earlier'—— 取更早的那个
 */
export function schedule(w, kind, dueAt, payload = {}, { dedupe = null, mode = 'keep' } = {}) {
  const due = Math.round(dueAt);
  if (dedupe) {
    const ex = w.db.prepare("SELECT id, due_at FROM jobs WHERE dedupe_key = ? AND status = 'pending'").get(dedupe);
    if (ex) {
      if (mode === 'later' || (mode === 'earlier' && due < ex.due_at)) {
        w.db.prepare('UPDATE jobs SET due_at = ?, payload = ? WHERE id = ?').run(due, j.str(payload), ex.id);
      }
      return ex.id;
    }
  }
  const r = w.db.prepare('INSERT INTO jobs (due_at, kind, payload, dedupe_key) VALUES (?, ?, ?, ?)')
    .run(due, kind, j.str(payload), dedupe);
  return Number(r.lastInsertRowid);
}

export function cancel(w, dedupe) {
  w.db.prepare("UPDATE jobs SET status = 'skipped', note = 'cancelled' WHERE dedupe_key = ? AND status = 'pending'").run(dedupe);
}

export function hasPending(w, dedupe) {
  return !!w.db.prepare("SELECT 1 FROM jobs WHERE dedupe_key = ? AND status = 'pending'").get(dedupe);
}

export function nextDue(w, upTo) {
  const r = w.db.prepare("SELECT * FROM jobs WHERE status = 'pending' AND due_at <= ? ORDER BY due_at, id LIMIT 1").get(upTo);
  return r ? { ...r, payload: j.parse(r.payload, {}) } : null;
}

export function peekNext(w) {
  const r = w.db.prepare("SELECT * FROM jobs WHERE status = 'pending' ORDER BY due_at, id LIMIT 1").get();
  return r ? { ...r, payload: j.parse(r.payload, {}) } : null;
}

export function finish(w, id, status = 'done', note = null) {
  w.db.prepare('UPDATE jobs SET status = ?, note = ? WHERE id = ?').run(status, note, id);
}
