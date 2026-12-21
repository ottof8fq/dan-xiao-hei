// 钱：复式记账。每一笔钱都是从一个账户转到另一个账户。
// 新钱只能从“铸币账户”按白名单理由产生（工资、卖货、悬赏、开局资金），AI 永远不能直接造钱。
// 不变量：所有账户余额之和 = 0（铸币账户是负数，记录着世界一共发出了多少钱）。
import { record, VIS } from './ledger.js';

export const MINT = 'sys:mint';   // 新钱的来源
export const SINK = 'sys:sink';   // 花掉的钱（手续费、燃料、维修……）

const MINT_REASONS = new Set(['开局资金', '工资', '卖货', '悬赏', '组织经费']);

export function ensureAccount(w, id, initial = 0) {
  w.db.prepare('INSERT OR IGNORE INTO accounts (id, balance) VALUES (?, 0)').run(id);
  if (initial > 0) transfer(w, { from: MINT, to: id, amount: initial, reason: '开局资金', by: 'system', silent: true });
}

export function balance(w, id) {
  const r = w.db.prepare('SELECT balance FROM accounts WHERE id = ?').get(id);
  return r ? r.balance : 0;
}

/**
 * by: 'system'（程序自己）| 'player' | 'ai'（AI 提议，已经过裁判）
 * 返回 { ok, error?, eventId? }
 */
export function transfer(w, { from, to, amount, reason, by = 'system', cause_id = null, silent = false, visibility = VIS.PRIVATE }) {
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: '金额必须是正整数' };
  if (from === to) return { ok: false, error: '不能转给自己' };
  if (!reason) return { ok: false, error: '缺少理由' };
  if (from === MINT) {
    if (by === 'ai' || by === 'player') return { ok: false, error: '只有程序能产生新钱' };
    if (!MINT_REASONS.has(reason)) return { ok: false, error: `“${reason}”不是允许产生新钱的理由` };
  } else {
    if (balance(w, from) < amount) return { ok: false, error: '余额不足' };
  }
  ensureAccountRaw(w, from);
  ensureAccountRaw(w, to);
  w.db.exec('SAVEPOINT xfer');
  try {
    w.db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?').run(amount, from);
    w.db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ?').run(amount, to);
    let eventId = null;
    if (!silent) {
      const isSys = (id) => id.startsWith('sys:');
      eventId = record(w, {
        type: 'transfer', actor: isSys(from) ? null : from, targets: isSys(to) ? [] : [to],
        visibility, cause_id,
        payload: { amount, reason, from, to },
        magnitude: amount >= 20000 ? 40 : amount >= 5000 ? 15 : 0,
      });
    }
    w.db.prepare('INSERT INTO transfers (t, from_id, to_id, amount, reason, event_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(w.now(), from, to, amount, reason, eventId);
    w.db.exec('RELEASE xfer');
    return { ok: true, eventId };
  } catch (e) {
    w.db.exec('ROLLBACK TO xfer');
    w.db.exec('RELEASE xfer');
    return { ok: false, error: String(e.message) };
  }
}

function ensureAccountRaw(w, id) {
  w.db.prepare('INSERT OR IGNORE INTO accounts (id, balance) VALUES (?, 0)').run(id);
}

/** 不变量检查：所有余额之和必须是 0 */
export function conservationCheck(w) {
  const r = w.db.prepare('SELECT COALESCE(SUM(balance), 0) AS s, COUNT(*) AS n FROM accounts').get();
  return { ok: r.s === 0, sum: r.s, accounts: r.n, minted: -balance(w, MINT), spent: balance(w, SINK) };
}

export function history(w, id, limit = 30) {
  return w.db.prepare('SELECT * FROM transfers WHERE from_id = ? OR to_id = ? ORDER BY id DESC LIMIT ?').all(id, id, limit);
}

// 图表读取一年内的全部流水，独立于明细的 30 条上限。只返回当前账户的变动。
export function balanceTimeline(w, id) {
  const since = w.now() - 366 * 24 * 3600_000;
  const changes = w.db.prepare(`SELECT t, SUM(CASE WHEN to_id = ? THEN amount ELSE -amount END) AS delta
    FROM transfers WHERE (from_id = ? OR to_id = ?) AND t >= ? AND t <= ?
    GROUP BY t ORDER BY t`).all(id, id, id, since, w.now());
  const openedAt = w.db.prepare('SELECT MIN(t) AS t FROM transfers WHERE from_id = ? OR to_id = ?').get(id,id).t ?? w.now();
  return { since, openedAt, now:w.now(), opening:balance(w,id)-changes.reduce((sum,row)=>sum+row.delta,0), changes };
}
