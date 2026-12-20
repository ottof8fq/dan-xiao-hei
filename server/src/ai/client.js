// AI 调用中心：按模型配置表选模型 → 检查预算 → 调用 → 解析 → 记录（上帝视角可查）。
// 每个角色每次调用都是一包独立的文字，互相看不见（隔离就是在这里实现的）。
import { resolveRole, ESSENTIAL } from './config.js';
import { parseJson } from './guard.js';
import { j } from '../db.js';
import { gameDay } from '../time.js';

export class BudgetExceeded extends Error {
  constructor(role) { super(`今日 token 预算已用完，跳过 ${role}`); this.budget = true; }
}

export class AIClient {
  constructor(w, { provider, preset = 'standard', dailyBudget = 3_000_000 } = {}) {
    this.w = w;
    this.provider = provider;
    this.preset = preset;
    this.dailyBudget = dailyBudget;
  }

  /** 今天（游戏日）已用多少 token */
  budgetState() {
    const day = gameDay(this.w.now());
    const rows = this.w.db.prepare('SELECT game_t, tokens_in, tokens_out, tokens_cached FROM ai_calls WHERE game_t >= ?')
      .all(this.w.now() - 2 * 86_400_000);
    let used = 0;
    for (const r of rows) if (gameDay(r.game_t) === day) used += (r.tokens_in - r.tokens_cached * 0.9) + r.tokens_out;
    used = Math.round(used);
    const ratio = used / this.dailyBudget;
    return { used, budget: this.dailyBudget, ratio, level: ratio >= 1 ? 'over' : ratio >= 0.8 ? 'tight' : 'ok' };
  }

  /**
   * role: 模型配置表里的角色名
   * system: 不变的部分（世界设定 + 角色规则 + 人设），放最前面以命中缓存
   * user: 这一次的情况
   */
  async call(role, { actorId = null, system, user, json = true, major = false, maxTokens, flags = {}, override = null }) {
    const budget = this.budgetState();
    let cfg = resolveRole(this.preset, role, { major });
    if (override) cfg = { ...cfg, ...override }; // 档位评测用：强制指定模型/思考档位
    if (budget.level === 'over') {
      if (!ESSENTIAL.has(role)) {
        this.log({ role, actorId, cfg, ok: 0, error: 'budget-skip', flags });
        throw new BudgetExceeded(role);
      }
      if (cfg.model === 'pro') cfg = { ...cfg, model: 'flash' }; // 超预算：必须跑的也降级
    }
    if (!this.provider) {
      this.log({ role, actorId, cfg, ok: 0, error: 'no-provider', flags });
      const e = new Error('还没有设置 API 密钥');
      e.ai = true;
      throw e;
    }
    const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      const t0 = Date.now();
      try {
        const res = await this.provider.complete({ model: cfg.model, effort: cfg.effort, messages, json, maxTokens, role, actorId });
        const data = json ? parseJson(res.text) : res.text;
        this.log({ role, actorId, cfg, messages, res, ms: Date.now() - t0, ok: 1, flags });
        return { data, text: res.text, reasoning: res.reasoning, usage: res.usage, model: cfg.model, effort: cfg.effort };
      } catch (e) {
        lastErr = e;
        this.log({ role, actorId, cfg, messages, ms: Date.now() - t0, ok: 0, error: String(e.message).slice(0, 300), flags });
        const parseFail = /JSON|空回复/.test(e.message);
        if (!(e.retryable || parseFail || e.name === 'TimeoutError' || e.name === 'TypeError')) break;
        if (parseFail) messages[1] = { role: 'user', content: `${user}\n\n（注意：只输出一个合法的 JSON 对象。）` };
        await new Promise((r) => setTimeout(r, this.provider.retryDelayMs ?? 800 * (attempt + 1)));
      }
    }
    const err = new Error(`AI 调用失败（${role}）：${lastErr?.message}`);
    err.ai = true;
    throw err;
  }

  log({ role, actorId, cfg, messages, res, ms = 0, ok, error = null, flags = {} }) {
    this.w.db.prepare(`INSERT INTO ai_calls (game_t, real_t, role, actor_id, provider, model, effort, request, response, reasoning,
        tokens_in, tokens_out, tokens_cached, ms, ok, error, flags) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      this.w.now(), Date.now(), role, actorId, cfg.provider, cfg.model, cfg.effort,
      messages ? j.str(messages) : null, res?.text ?? null, res?.reasoning || null,
      res?.usage?.in ?? 0, res?.usage?.out ?? 0, res?.usage?.cached ?? 0, ms, ok, error, j.str(flags),
    );
  }
}
