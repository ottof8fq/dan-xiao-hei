// 世界：把所有部件串起来。时钟、任务、总账、AI、各个角色都挂在这里。
// 前端（以后）只通过 server.js 的接口和这里打交道。
import { EventEmitter } from 'node:events';
import { tx, openDb } from './db.js';
import { Rng } from './rng.js';
import { GAME_EPOCH, HOUR, MIN, nextLocalHour, fmt } from './time.js';
import { schedule, nextDue, peekNext, finish } from './jobs.js';
import { getActor, playerId, listActors, contactsOf, updateState, ensureRel, follow, rel, isProtectedActor } from './actors.js';
import { balance, transfer, conservationCheck, history, balanceTimeline } from './economy.js';
import { record, VIS, rowToEvent, describe } from './ledger.js';
import { systemOffset, commDelay } from './starmap.js';
import { AIClient } from './ai/client.js';
import { DeepSeekProvider } from './ai/deepseek.js';
import { sendMessage, registerMessaging } from './messaging.js';
import { registerNpc, promoteCrowd } from './agents/npc.js';
import { registerDirector, EDITION_HOUR } from './agents/director.js';
import { registerCrowd } from './agents/crowd.js';
import { registerMemoryKeeper } from './agents/memoryKeeper.js';
import { registerAttention, setTier } from './attention.js';
import { resolveDeed } from './judge.js';
import { seedWorld, ensureDailyNewsAnchor } from './seed.js';
import { registerAssistant, createAssistant, installApp, hasApp, onboardingState, onboardingOn, APPS, ASSISTANT_ID } from './agents/assistant.js';
import { syncCanon, readCanon } from './canon.js';
import { seedContacts, registerSocial } from './messenger-social.js';
import { registerGroups, STICKERS } from './messenger.js';
import { setWorldCore, setTimeline } from './ai/prompts.js';

export class World extends EventEmitter {
  /** 新开一局 */
  static create({ path = ':memory:', provider, apiKey, preset = 'standard', seed = 20261220, dailyBudget, playerName, shipName, autoJobs = true, canon, onboarding = false } = {}) {
    const db = openDb(path);
    if (db.prepare("SELECT value FROM meta WHERE key = 'game_now'").get()) throw new Error('这个存档已经有世界了，用 World.open');
    const w = new World(db, { provider: provider ?? (apiKey ? new DeepSeekProvider({ apiKey }) : null), preset, dailyBudget });
    w._t = GAME_EPOCH;
    w.rng = new Rng(seed);
    w.db.exec('BEGIN');
    w.loadCanon(canon);
    seedWorld(w, { playerName, shipName });
    createAssistant(w, { onboarding });
    w.setMeta("guide_v2","1");
    seedContacts(w);
    if (autoJobs) w.scheduleRoutines();
    w.db.exec('COMMIT');
    w.persistClock();
    return w;
  }

  /** 读档 */
  static open({ path, provider, apiKey, preset, dailyBudget, canon } = {}) {
    const db = openDb(path);
    const w = new World(db, { provider: provider ?? (apiKey ? new DeepSeekProvider({ apiKey }) : null), preset, dailyBudget });
    const now = db.prepare("SELECT value FROM meta WHERE key = 'game_now'").get();
    if (!now) throw new Error('存档是空的');
    w._t = Number(now.value);
    w.rng = new Rng(Number(w.getMeta('rng_state')));
    if (!preset) w.ai.preset = w.getMeta('preset') ?? 'standard';
    w.loadCanon(canon); // 设定集改过的话，读档时同步进来
    if (!getActor(w, ASSISTANT_ID)) createAssistant(w, { onboarding: false }); // 老存档补上助理
    ensureDailyNewsAnchor(w);
    // 老终端保留已有的助理名，补上现在随系统提供的星讯。
    const player=getActor(w,w.playerId());
    if(onboardingOn(w) && (!player.state.profileSet?.assistant && !w.getMeta('guide_v2'))) {
      updateState(w,player.id,{apps:[...new Set([...(player.state.apps??[]),'xingxun'])],profileSet:{...player.state.profileSet,assistant:1}});
      w.setMeta('guide_v2','1');
    }
    tx(db,()=>seedContacts(w));
    // 上次如果是中途崩掉的，执行到一半的任务重新排回去
    db.prepare("UPDATE jobs SET status = 'pending' WHERE status = 'running'").run();
    return w;
  }

  constructor(db, { provider, preset = 'standard', dailyBudget } = {}) {
    super();
    this.setMaxListeners(50);
    this.db = db;
    this.handlers = {};
    this.running = false;
    this._chain = Promise.resolve();
    this.ai = new AIClient(this, { provider, preset, dailyBudget });
    registerMessaging(this);
    registerGroups(this);
    registerSocial(this);
    registerNpc(this);
    registerDirector(this);
    registerCrowd(this);
    registerMemoryKeeper(this);
    registerAttention(this);
    registerAssistant(this);
    this.on_job('deed.resolve', (p) => resolveDeed(this, p));
  }

  /** 读取世界观设定集（正典） */
  loadCanon(md) {
    const r = syncCanon(this, md ?? readCanon());
    setWorldCore(r.core);
    setTimeline(r.timeline);
    return r;
  }

  // —— 时钟 ——
  now() { return this._t; }
  on_job(kind, fn) { this.handlers[kind] = fn; }
  getMeta(k) { return this.db.prepare('SELECT value FROM meta WHERE key = ?').get(k)?.value ?? null; }
  setMeta(k, v) { this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v)); }
  persistClock() {
    this.setMeta('game_now', String(this._t));
    this.setMeta('rng_state', String(this.rng.state));
    this.setMeta('preset', this.ai.preset);
  }

  scheduleRoutines() {
    const now = this.now();
    schedule(this, 'attention', now + 1 * MIN, {}, { dedupe: 'attention' });
    schedule(this, 'crowd', now + 20 * MIN, {}, { dedupe: 'crowd' });
    schedule(this, 'edition', nextLocalHour(now + MIN, EDITION_HOUR, 0), {}, { dedupe: 'edition' });
    schedule(this, 'prices.drift', nextLocalHour(now + MIN, 0, 0), {}, { dedupe: 'prices' });
  }

  /** 串行执行（同一时间只有一段代码在推进世界） */
  _lock(fn) {
    const run = this._chain.then(fn, fn);
    this._chain = run.catch(() => {});
    return run;
  }

  /** 把世界推进到 target：按时间顺序执行中间所有到点的任务 */
  runUntil(target) {
    return this._lock(async () => {
      let n = 0;
      for (;;) {
        const job = nextDue(this, target);
        if (!job) break;
        if (job.due_at > this._t) this._t = job.due_at;
        const h = this.handlers[job.kind];
        // 先标成“执行中”：任务给自己排下一次时，不会被当成重复跳过
        this.db.prepare("UPDATE jobs SET status = 'running' WHERE id = ?").run(job.id);
        try {
          if (!h) throw new Error(`没有处理 ${job.kind} 的程序`);
          await h(job.payload, job);
          finish(this, job.id, 'done');
        } catch (e) {
          finish(this, job.id, 'failed', String(e.stack || e).slice(0, 600));
          this.emit('job.failed', { kind: job.kind, error: e.message });
        }
        n++;
        this.persistClock();
      }
      if (target > this._t) this._t = target;
      this.persistClock();
      return n;
    });
  }

  advance(ms) { return this.runUntil(this._t + ms); }

  /** 玩家开着游戏：1:1 现实时间流逝 */
  start() {
    if (this.running) return;
    this.running = true;
    this._lastReal = Date.now();
    this._timer = setInterval(async () => {
      if (this._ticking) return;
      this._ticking = true;
      try {
        const real = Date.now();
        const target = this._t + (real - this._lastReal);
        this._lastReal = real;
        await this.runUntil(target);
      } finally { this._ticking = false; }
    }, 1000);
    this.emit('clock', { running: true, now: this._t });
  }

  /** 关掉游戏：世界暂停 */
  stop() {
    if (!this.running) return;
    clearInterval(this._timer);
    this.running = false;
    this.persistClock();
    this.emit('clock', { running: false, now: this._t });
  }

  /** 船长去睡觉：快进到当地早上 7:30，中间的事一次算完 */
  async sleep() {
    const me = getActor(this, this.playerId());
    const off = systemOffset(this, me.location);
    const from = this.now();
    const target = nextLocalHour(from + 30 * MIN, 7.5, off);
    const wasRunning = this.running;
    this.stop();
    await this.runUntil(target);
    if (wasRunning) this.start();
    return this.digestSince(from);
  }

  /** 玩家睡到次日 00:00，当地星历与世界任务一并推进。 */
  async sleepUntilMidnight() {
    const me = getActor(this, this.playerId());
    const off = systemOffset(this, me.location);
    const from = this.now();
    const target = nextLocalHour(from, 0, off);
    const wasRunning = this.running;
    this.stop();
    await this.runUntil(target);
    if (wasRunning) this.start();
    return { from, to: target, now: this.now(), nowText: this.state().nowText };
  }

  /** 发呆 / 等一会：快进到下一件玩家看得到的事（最多 maxMs） */
  async waitForNext({ maxMs = 2 * HOUR } = {}) {
    const from = this.now();
    const me = this.playerId();
    let hit = null;
    const onDeliver = (m) => { if (m.to_id === me) hit ??= { kind: 'message', from: m.from_id }; };
    const onTyping = (t) => { if (t.to === me) hit ??= { kind: 'typing', from: t.from }; };
    const onEdition = () => { hit ??= { kind: 'news' }; };
    this.on('message.delivered', onDeliver); this.on('typing', onTyping); this.on('edition', onEdition);
    try {
      while (!hit) {
        const next = peekNext(this);
        if (!next || next.due_at > from + maxMs) { await this.runUntil(from + maxMs); break; }
        await this.runUntil(next.due_at);
      }
    } finally {
      this.off('message.delivered', onDeliver); this.off('typing', onTyping); this.off('edition', onEdition);
    }
    return { waited: this.now() - from, hit };
  }

  /** 一段时间里玩家能看到的新东西 */
  digestSince(from) {
    const me = this.playerId();
    const messages = this.db.prepare('SELECT * FROM messages WHERE to_id = ? AND delivered_at > ? ORDER BY delivered_at').all(me, from);
    const news = this.db.prepare("SELECT * FROM events WHERE type = 'news' AND t > ? ORDER BY t").all(from).map(rowToEvent);
    const posts = this.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'post' AND t > ?").get(from).n;
    return { from, to: this.now(), messages, news, posts };
  }

  // —— 查询 ——
  playerId() { return playerId(this); }
  actorName(id) {
    this._nameCache ??= new Map();
    if (!this._nameCache.has(id)) this._nameCache.set(id, getActor(this, id)?.name ?? null);
    return this._nameCache.get(id);
  }
  systemName(id) { return id ? (this.db.prepare('SELECT name FROM systems WHERE id = ?').get(id)?.name ?? id) : '某处'; }
  balanceOf(id) { return balance(this, id); }
  setTier(id, tier) { setTier(this, id, tier); }
  markRelated(id) { updateState(this, id, { relatedUntil: this.now() + 12 * HOUR }); setTier(this, id, getActor(this, id).tier === 'focus' ? 'focus' : 'related'); }
  promoteCrowd(id) { return promoteCrowd(this, id); }

  // —— 玩家的动作（以后前端调用）——
  sendMessage(from, to, text, opts) { return sendMessage(this, from, to, text, opts); }

  /** 开局引导时，没装对应的应用就用不了对应的功能 */
  requireApp(app) {
    if (!hasApp(this, app)) { const e = new Error(`先在应用市场装「${APPS[app]?.name ?? app}」`); e.code = 'app_required'; e.app = app; throw e; }
  }

  playerSend(to, text, { sticker = null } = {}) {
    if (sticker !== null && !Object.hasOwn(STICKERS, sticker)) throw new Error('找不到这个表情');
    const target = getActor(this, to);
    if (!target || !['npc', 'crowd', 'player', 'assistant'].includes(target.kind)) throw new Error('找不到这个人');
    if (target.kind !== 'assistant') this.requireApp('xingxun');
    const t = String(text ?? '').trim();
    if (!t) throw new Error('消息是空的');
    return sendMessage(this, this.playerId(), to, t.slice(0, 1000), { sticker });
  }

  playerPost(text) {
    this.requireApp('echo');
    const t = String(text ?? '').trim().slice(0, 300);
    if (!t) throw new Error('帖子是空的');
    const me = getActor(this, this.playerId());
    return record(this, { type: 'post', actor: me.id, visibility: VIS.PUBLIC, payload: { text: t }, magnitude: 1, location: me.location });
  }

  playerTransfer(to, amount, reason = '转账') {
    this.requireApp('bank');
    return transfer(this, { from: this.playerId(), to, amount: Math.floor(Number(amount)), reason: String(reason).slice(0, 40), by: 'player' });
  }

  /** 玩家点开某人主页：关注度上升（算力分级用） */
  viewProfile(id) {
    this.requireApp('echo');
    const a = getActor(this, id);
    if (!a) throw new Error('找不到这个人');
    if (a.kind === 'npc') updateState(this, id, { viewedAt: this.now() });
    const posts = this.db.prepare("SELECT * FROM events WHERE type = 'post' AND actor = ? ORDER BY t DESC LIMIT 30").all(id).map(rowToEvent);
    return { id: a.id, name: a.name, handle: a.handle, kind: a.kind, location: this.systemName(a.location), occupation: a.persona?.occupation ?? null, posts };
  }

  /** 加好友 / 关注：路人会在这时“转正” */
  async befriend(id) {
    this.requireApp('echo');
    let a = getActor(this, id);
    if (!a) throw new Error('找不到这个人');
    if (isProtectedActor(a)) throw new Error('宇宙新闻不接受好友申请');
    if (a.kind === 'crowd') a = await this._lock(() => promoteCrowd(this, id));
    const me = this.playerId();
    ensureRel(this, me, id);
    ensureRel(this, id, me);
    follow(this, me, id);
    return { id: a.id, name: a.name, kind: a.kind };
  }

  markReadByPlayer(otherId) {
    if (otherId !== ASSISTANT_ID) this.requireApp('xingxun');
    const me = this.playerId();
    const r = this.db.prepare('UPDATE messages SET read_at = ? WHERE to_id = ? AND from_id = ? AND delivered_at IS NOT NULL AND read_at IS NULL').run(this.now(), me, otherId);
    return Number(r.changes);
  }

  // —— 给前端的视图 ——
  chatWith(otherId, limit = 60, before = Infinity) {
    const target = getActor(this, otherId);
    if (!target || !['npc','crowd','player','assistant'].includes(target.kind)) throw new Error('找不到这个人');
    limit = Math.max(1, Math.min(100, Math.trunc(Number(limit)) || 60));
    before = Number(before); if (!before || Number.isNaN(before)) before = Infinity;
    if (otherId !== ASSISTANT_ID) this.requireApp('xingxun');
    const me = this.playerId();
    const rows = this.db.prepare(`SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ? AND delivered_at IS NOT NULL)) AND event_id < ?
        ORDER BY event_id DESC LIMIT ?`).all(me, otherId, otherId, me, before, limit + 1).reverse();
    const other = getActor(this, otherId);
    const typing = other?.state?.typingTo === me && other.state.typingUntil > this.now();
    return {
      with: { id: otherId, name: other?.name, handle: other?.handle, location: this.systemName(other?.location) },
      hasMore: rows.length > limit,
      typing,
      messages: rows.slice(-limit).map((m) => ({
        id: m.event_id, mine: m.from_id === me, text: m.text, sticker: m.sticker, sent_at: m.sent_at,
        status: m.from_id === me ? (m.read_at ? 'read' : m.delivered_at ? 'delivered' : 'sending') : (m.read_at ? 'read' : 'unread'),
      })),
    };
  }

  chats() {
    const me = this.playerId();
    const seeAll = hasApp(this, 'xingxun'); // 没装星讯时，只有助理的对话框
    return contactsOf(this, me).filter((c) => seeAll || c.b === ASSISTANT_ID).map((c) => {
      const last = this.db.prepare('SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ? AND delivered_at IS NOT NULL)) ORDER BY event_id DESC LIMIT 1').get(me, c.b, c.b, me);
      const unread = this.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_id = ? AND to_id = ? AND delivered_at IS NOT NULL AND read_at IS NULL').get(c.b, me).n;
      return { id: c.b, name: c.name, handle: c.handle, last: last?.text ?? null, last_at: last?.sent_at ?? null, unread, pinned: c.b === ASSISTANT_ID };
    }).filter((c) => c.pinned || c.last || c.unread).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  }

  feed({ limit = 40, before = Infinity } = {}) {
    this.requireApp('echo');
    return this.db.prepare("SELECT * FROM events WHERE type = 'post' AND t <= ? AND t < ? ORDER BY t DESC LIMIT ?")
      .all(this.now(), before, limit).map(rowToEvent)
      .map((e) => ({ id: e.id, t: e.t, author: { id: e.actor, name: this.actorName(e.actor), handle: getActor(this, e.actor)?.handle }, text: e.payload.text }));
  }

  news({ limit = 20 } = {}) {
    this.requireApp('times');
    return this.db.prepare("SELECT * FROM events WHERE type = 'news' ORDER BY t DESC, json_extract(payload, '$.rank') LIMIT ?").all(limit).map(rowToEvent)
      .map((e) => ({ id: e.id, t: e.t, title: e.payload.title, body: e.payload.body, rank: e.payload.rank, edition: e.payload.edition }));
  }

  bank() {
    this.requireApp('bank');
    const me = this.playerId();
    return { balance: balance(this, me), history: history(this, me), timeline: balanceTimeline(this, me) };
  }

  state() {
    const me = getActor(this, this.playerId());
    return {
      now: this.now(), nowText: fmt(this.now(), systemOffset(this, me.location)), timeOffsetHours: systemOffset(this, me.location), running: this.running,
      player: { id: me.id, name: me.name, handle: me.handle, gender: me.persona?.gender ?? null, location: this.systemName(me.location), ship: me.persona?.ship, balance: balance(this, me.id) },
      assistant: { id: ASSISTANT_ID, name: this.actorName(ASSISTANT_ID) },
      onboarding: onboardingOn(this) ? onboardingState(this) : { done: true, missing: [], nextApp: null },
      unread: this.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE to_id = ? AND delivered_at IS NOT NULL AND read_at IS NULL').get(me.id).n +
        this.db.prepare('SELECT COUNT(*) AS n FROM chat_group_receipts WHERE actor_id=? AND delivered_at IS NOT NULL AND read_at IS NULL').get(me.id).n,
      preset: this.ai.preset, budget: this.ai.budgetState(),
    };
  }

  // —— 上帝视角（开发用）——
  god() {
    return {
      clock: { now: this.now(), text: fmt(this.now()), running: this.running, nextJob: peekNext(this) },
      money: conservationCheck(this),
      budget: this.ai.budgetState(),
      actors: listActors(this, ['npc']).map((a) => ({
        id: a.id, name: a.name, tier: a.tier, attention: a.attention, location: this.systemName(a.location),
        status: a.state?.status, mood: a.state?.mood, plans: a.state?.plans ?? [], balance: balance(this, a.id),
        relToPlayer: rel(this, a.id, this.playerId()),
      })),
      jobs: this.db.prepare("SELECT kind, COUNT(*) AS n FROM jobs WHERE status = 'pending' GROUP BY kind").all(),
      aiCalls: this.db.prepare('SELECT role, model, effort, COUNT(*) AS n, SUM(tokens_in) AS tin, SUM(tokens_out) AS tout, SUM(tokens_cached) AS tcache, ROUND(AVG(ms)) AS ms, SUM(ok = 0) AS fails FROM ai_calls GROUP BY role, model, effort').all(),
    };
  }

  godActor(id) {
    const a = getActor(this, id);
    if (!a) return null;
    return {
      ...a, balance: balance(this, id),
      relationships: contactsOf(this, id),
      memories: this.db.prepare('SELECT * FROM memories WHERE actor_id = ? ORDER BY t DESC LIMIT 40').all(id),
      knows: this.db.prepare('SELECT e.* FROM knows k JOIN events e ON e.id = k.event_id WHERE k.actor_id = ? ORDER BY e.t DESC LIMIT 40').all(id).map(rowToEvent).map((e) => describe(this, e)),
      innerMonologue: this.db.prepare('SELECT role, game_t, reasoning, response FROM ai_calls WHERE actor_id = ? AND ok = 1 ORDER BY id DESC LIMIT 10').all(id),
    };
  }

  commDelay(a, b) { return commDelay(this, a, b); }

  // —— 终端和应用商店 ——
  apps() {
    const installed = getActor(this, this.playerId()).state?.apps ?? [];
    return Object.entries(APPS).map(([id, a]) => ({ id, name: a.name, what: a.what, available: a.available !== false, installed: a.preinstalled || !onboardingOn(this) || installed.includes(id) }));
  }
  installApp(app) { return installApp(this, app); }

  close() {
    this.stop();
    this.persistClock();
    this.db.close();
  }
}

export { fmt };
