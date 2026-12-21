// 助理：玩家终端里常驻的 AI（挂白标，合法）。
// - 一直在联系人里，24 小时在线，秒回，不会已读不回。
// - 开局一步步帮玩家建档（名字、性别、飞船名、助理名、星网账号），之后陪玩家自由探索终端。
// - 只知道主人告诉它的、终端上的情况、星网上公开的事；看不到别人的秘密，也看不到主人私信的内容。
// 流程由程序掌控（现在该问什么、装到哪一步、信息合不合格），AI 只负责说话和从主人的话里提取信息。
import { getActor, updateState, ensureRel, contactsOf, createActor } from '../actors.js';
import { schedule } from '../jobs.js';
import { recall } from '../memory.js';
import { relevantLore } from '../lore.js';
import { balance } from '../economy.js';
import { systemOffset } from '../starmap.js';
import { fmt, fmtShort, SEC, MIN } from '../time.js';
import { assistantSystem, assistantUser } from '../ai/prompts.js';
import { findLeaks } from '../ai/guard.js';

export const ASSISTANT_ID = 'assistant:me';
export const DEFAULT_ASSISTANT_NAME = '小舟';

/** 应用市场里的应用。howto 是给助理看的操作说明，前端界面要和这里一致。 */
export const STORE_HOWTO = '打开底部的「应用市场」，点应用名称，再点「安装」';
export const APPS = {
  xingxun: { name: '星讯', what: '私聊、群聊、通讯录和表情。消息有“未读”“已读”；离得越远消息到得越慢', core: true },
  echo: { name: '回声', what: '公开动态。刷大家发的帖子，自己也能发帖，可以点开别人主页、关注别人', core: true },
  times: { name: '星网时报', what: '新闻。每天早上 7 点（新港时间）出当天的报纸', core: true },
  bank: { name: '信宝', what: '账户。看余额和账单，给别人转账', core: true },
  starmap: { name: '星图', what: '星系和公开航道图，能看各地的当地时间', core: false },
  market: { name: '星际集市', what: '浏览商品、搜索店铺、查看详情并向卖家发送报价', core: false, preinstalled: true },
};


/** 建档要问的五件事，按顺序 */
export const PROFILE_FIELDS = {
  name: { label: '名字', ask: '问主人怎么称呼（这也是他在星网上显示的名字）' },
  gender: { label: '性别', ask: '问主人的性别（男、女，或者不想说都行；别人称呼他时要用到）' },
  ship: { label: '飞船名', ask: '问主人的飞船叫什么名字' },
  assistant: { label: '助理名', ask: '问主人想给你起什么名字' },
  handle: { label: '星网账号', ask: '问主人想要什么星网账号，问的时候说清楚格式：只能用英文小写字母、数字、下划线，3～20 位；主人让你起，就照他的名字帮他起一个提交' },
};

// —— 开局：建助理 ——
export function createAssistant(w, { onboarding = false } = {}) {
  const me = getActor(w, w.playerId());
  createActor(w, {
    id: ASSISTANT_ID, kind: 'assistant', name: DEFAULT_ASSISTANT_NAME, location: me.location, tier: 'focus',
    persona: { occupation: '终端助理' },
  });
  ensureRel(w, me.id, ASSISTANT_ID);
  ensureRel(w, ASSISTANT_ID, me.id);
  if (onboarding) {
    w.setMeta('onboarding', '1');
    updateState(w, me.id, { profileSet: {}, apps: ['xingxun'] });
    // 新终端开机：几秒后助理先开口
    schedule(w, 'assistant.event', w.now() + 100, { kind: 'boot' }, { dedupe: 'asst:boot' });
  } else {
    // 不走开局引导的世界（测试、老存档）：档案视为已填、应用都装好
    updateState(w, me.id, { profileSet: { name: 1, gender: 1, ship: 1, assistant: 1, handle: 1 }, apps: Object.keys(APPS).filter((k) => APPS[k].available !== false) });
  }
}

export const onboardingOn = (w) => w.getMeta('onboarding') === '1';
export const installedApps = (w) => getActor(w, w.playerId()).state?.apps ?? [];
export const hasApp = (w, app) => !onboardingOn(w) || APPS[app]?.preinstalled || installedApps(w).includes(app);

/** 现在开局走到哪一步了 */
export function onboardingState(w) {
  const me = getActor(w, w.playerId());
  const set = me.state?.profileSet ?? {};
  const missing = Object.keys(PROFILE_FIELDS).filter((f) => !set[f]);
  return { missing, nextApp: null, done: !missing.length };
}

function taskText(w) {
  const s = onboardingState(w);
  if (s.missing.length) {
    const f = s.missing[0];
    return `开局建档（新终端刚开机）。还差：${s.missing.map((x) => PROFILE_FIELDS[x].label).join('、')}。现在该做的：${PROFILE_FIELDS[f].ask}。主人一次说了好几项就一起记下。`;
  }
  return '建档完成。主人第一次买飞船，鼓励他自由探索，随时来星讯找你。不要求安装应用。鼠标移到屏幕底边能看到应用，左上角可以查看本机，设置能换壁纸和管理通知。';
}

// —— 档案：程序检查合不合格 ——
const GENDER = [[/^(男|男性|男的|男生|先生|爷们|male|m)$/i, '男'], [/^(女|女性|女的|女生|女士|姑娘|female|f)$/i, '女'], [/^(不说|不想说|保密|不告诉|秘密|其他|跳过|无|不重要)$/i, '不说']];

export function setProfile(w, field, raw) {
  const me = getActor(w, w.playerId());
  const value = String(raw ?? '').trim().replace(/^[「『“"']+|[」』”"']+$/g, '').trim();
  const done = (patch) => {
    updateState(w, me.id, { profileSet: { ...(getActor(w, me.id).state?.profileSet ?? {}), [field]: 1 } });
    w.emit('profile', { field, value: patch });
    return { ok: true, field, value: patch };
  };
  if (field === 'assistant') {
    const result=renameAssistant(w,value);
    return result.ok?done(result.name):result;
  }
  if (field === 'name') {
    if (value.length < 1 || value.length > 12) return { ok: false, reason: '名字要 1～12 个字' };
    if (/[@<>{}\\/]/.test(value)) return { ok: false, reason: '名字里不能有特殊符号' };
    const clash = w.db.prepare("SELECT id FROM actors WHERE name = ? AND id != ? AND kind IN ('npc','org','player')").get(value, me.id);
    if (clash) return { ok: false, reason: `“${value}”和星网上一个有名有姓的人重名了，换一个` };
    renamePlayer(w, value);
    return done(value);
  }
  if (field === 'gender') {
    const hit = GENDER.find(([re]) => re.test(value));
    if (!hit) return { ok: false, reason: '性别只记“男”“女”或“不说”' };
    w.db.prepare('UPDATE actors SET persona = json_set(COALESCE(persona, \'{}\'), \'$.gender\', ?) WHERE id = ?').run(hit[1], me.id);
    return done(hit[1]);
  }
  if (field === 'ship') {
    if (value.length < 1 || value.length > 12) return { ok: false, reason: '飞船名要 1～12 个字' };
    const old = me.persona?.ship;
    w.db.prepare("UPDATE actors SET persona = json_set(json_set(COALESCE(persona, '{}'), '$.ship', ?), '$.occupation', ?) WHERE id = ?").run(value, `${value}的船长`, me.id);
    if (old && old !== value) replaceEverywhere(w, old, value);
    return done(value);
  }
  if (field === 'handle') {
    const h = value.replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(h)) return { ok: false, reason: '星网账号只能用英文小写字母、数字、下划线，3～20 位' };
    const taken = w.db.prepare('SELECT id FROM actors WHERE handle = ? AND id != ?').get(h, me.id);
    if (taken) return { ok: false, reason: `@${h} 已经被别人用了` };
    w.db.prepare('UPDATE actors SET handle = ? WHERE id = ?').run(h, me.id);
    return done(h);
  }
  return { ok: false, reason: `不认识的档案项 ${field}` };
}

/** 改名：认识玩家的 NPC，记忆和印象里的旧名字一起换掉（他们本来就知道你，只是之前用的是占位名） */
function renamePlayer(w, name) {
  const me = getActor(w, w.playerId());
  const old = me.name;
  w.db.prepare('UPDATE actors SET name = ? WHERE id = ?').run(name, me.id);
  w._nameCache?.delete(me.id);
  if (old && old !== name) replaceEverywhere(w, old, name);
}

function replaceEverywhere(w, old, neu) {
  w.db.prepare('UPDATE memories SET text = replace(text, ?, ?) WHERE instr(text, ?) > 0').run(old, neu, old);
  w.db.prepare('UPDATE relationships SET note = replace(note, ?, ?) WHERE instr(note, ?) > 0').run(old, neu, old);
  w.db.prepare("UPDATE actors SET persona = replace(persona, ?, ?) WHERE kind = 'npc' AND instr(persona, ?) > 0").run(old, neu, old);
}

export function renameAssistant(w, raw) {
  const name = String(raw ?? '').trim().replace(/^[「『“"']+|[」』”"']+$/g, '');
  if (name.length < 1 || name.length > 8) return { ok: false, reason: '助理的名字要 1～8 个字' };
  w.db.prepare('UPDATE actors SET name = ? WHERE id = ?').run(name, ASSISTANT_ID);
  w._nameCache?.delete(ASSISTANT_ID);
  return { ok: true, name };
}

/** 从应用市场装应用 */
export function installApp(w, app) {
  const a = APPS[app];
  if (!a) throw new Error('应用市场里没有这个应用');
  if (a.available === false) return { ok: false, reason: `${a.name}还没上架` };
  if (a.preinstalled) return { ok: true, already: true };
  const me = getActor(w, w.playerId());
  const apps = me.state?.apps ?? [];
  if (apps.includes(app)) return { ok: true, already: true };
  updateState(w, me.id, { apps: [...apps, app] });
  w.emit('app.installed', { app });
  schedule(w, 'assistant.event', w.now() + 2 * SEC, { kind: 'app_installed', app }, { dedupe: `asst:app:${app}` });
  return { ok: true };
}

// —— 给助理准备的那一包文字（只有公开的事 + 终端上的情况）——
export function assistantContext(w, { query = '' } = {}) {
  const me = getActor(w, w.playerId());
  const set = me.state?.profileSet ?? {};
  const now = w.now();
  const g = me.persona?.gender;
  const owner = [
    `名字：${set.name ? me.name : '还不知道'}`,
    `性别：${set.gender ? (g === '不说' ? '不想说' : g) : '还不知道'}`,
    `飞船：${set.ship ? me.persona?.ship : '还不知道'}`,
    `星网账号：${set.handle ? `@${me.handle}` : '还没有'}`,
    `所在：${w.systemName(me.location)}`,
  ].join('；');
  const apps = [...new Set([...(me.state?.apps ?? []), ...Object.entries(APPS).filter(([, app]) => app.preinstalled).map(([id]) => id)])];
  const catalog = Object.entries(APPS).map(([k, a]) => `「${a.name}」${a.available === false ? '（还没上架）' : apps.includes(k) ? '（已装）' : '（没装）'}：${a.what}`).join('\n');
  const terminal = `应用市场里的应用：\n${catalog}\n装应用的操作：${STORE_HOWTO}。\n余额：${balance(w, me.id)} 信用点。`;
  // 通知：只看得到谁发来了几条，看不到内容
  const unread = w.db.prepare(`SELECT from_id, COUNT(*) AS n FROM messages WHERE to_id = ? AND from_id != ? AND delivered_at IS NOT NULL AND read_at IS NULL GROUP BY from_id`).all(me.id, ASSISTANT_ID);
  const notifications = unread.length ? `未读私信：${unread.map((u) => `${w.actorName(u.from_id)} ${u.n} 条`).join('，')}${apps.includes('xingxun') || !onboardingOn(w) ? '' : '（主人还没装星讯，看不了）'}` : '';
  // 新闻带日期和一句正文，助理才分得清哪条是今天的、别凭标题瞎补
  const news = w.db.prepare("SELECT t, payload FROM events WHERE type = 'news' ORDER BY t DESC LIMIT 4").all()
    .map((r) => { const n = JSON.parse(r.payload); return `[${fmtShort(r.t)}]「${n.title}」${String(n.body ?? '').slice(0, 60)}`; });
  const memories = recall(w, ASSISTANT_ID, query, { k: 8 }).map((m) => `[${fmtShort(m.t)}] ${m.text}`);
  return {
    localTime: fmt(now, systemOffset(w, me.location)).replace(/^星历/, ''),
    place: w.systemName(me.location),
    owner, terminal, notifications, news, memories,
    lore: relevantLore(w, [query, ...memories].join(' '), 10, { circles: [] }), // 只有人人都知道的设定
    task: taskText(w),
  };
}

function assistantHistory(w, beforeId = Number.MAX_SAFE_INTEGER, limit = 16) {
  const me = w.playerId();
  return w.db.prepare(`SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND event_id < ?
      ORDER BY event_id DESC LIMIT ?`).all(me, ASSISTANT_ID, ASSISTANT_ID, me, beforeId, limit).reverse()
    .map((m) => `[${fmtShort(m.sent_at)}] ${m.from_id === ASSISTANT_ID ? '你' : '主人'}：${m.text}`);
}

/** 执行助理提的 actions（只有改档案、改自己名字两种） */
function applyAssistantActions(w, actions) {
  const out = [];
  for (const a of (Array.isArray(actions) ? actions : []).slice(0, 5)) {
    let r;
    if (a?.type === 'set_profile') r = setProfile(w, a.field, a.value);
    else if (a?.type === 'rename_assistant') r = renameAssistant(w, a.name);
    else r = { ok: false, reason: `没有这个功能：${a?.type}` };
    out.push({ action: a, ...r });
  }
  return out;
}

const normalize = (m) => (Array.isArray(m) ? m : m ? [m] : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 3);

/** 助理想一次、说一次（回复主人，或者对一件事做出反应） */
async function speak(w, { incoming = null, event = null, beforeId }) {
  const asst = getActor(w, ASSISTANT_ID);
  const me = getActor(w, w.playerId());
  const query = [...(incoming ?? []), event ?? ''].join(' ');
  const history = assistantHistory(w, beforeId);
  const sys = () => assistantSystem({ name: getActor(w, ASSISTANT_ID).name, ownerName: me.state?.profileSet?.name ? getActor(w, me.id).name : null });
  let res = await w.ai.call('assistant', { actorId: ASSISTANT_ID, system: sys(), user: assistantUser(assistantContext(w, { query }), { history, incoming, event }), flags: { event: !!event } });
  let messages = normalize(res.data?.messages);
  let results = applyAssistantActions(w, res.data?.actions);
  // 有被拒绝的提议：让助理按结果改口（不能说“记下了”其实没记下）
  if (results.some((r) => !r.ok)) {
    const summary = results.map((r) => `${JSON.stringify(r.action)} → ${r.ok ? '成功' : `被拒绝：${r.reason}`}`).join('；');
    res = await w.ai.call('assistant', { actorId: ASSISTANT_ID, system: sys(), user: assistantUser(assistantContext(w, { query }), { history, incoming, event, results: summary, draft: messages }), flags: { retry: true } });
    messages = normalize(res.data?.messages) .length ? normalize(res.data?.messages) : messages;
    results = results.concat(applyAssistantActions(w, res.data?.actions));
  }
  // 露馅（技术词、现代地球词）：去掉那句
  messages = messages.filter((t) => !findLeaks(t, { assistant: true }).length);
  if (!messages.length) messages = ['嗯，我在。'];
  w.emit('assistant.actions', { results });
  return { messages, results, asstName: asst.name };
}

/** 把话发出去：助理打字快，但也有一点“正在输入…” */
function deliver(w, messages, causeId) {
  const me = w.playerId();
  let cursor = w.now();
  for (const text of messages) {
    const dur = Math.min(4 * SEC, 500 + text.length * 25);
    schedule(w, 'npc.typing', cursor, { npc: ASSISTANT_ID, to: me, until: cursor + dur });
    cursor += dur;
    schedule(w, 'npc.say', cursor, { npc: ASSISTANT_ID, to: me, text, causeId });
    cursor += 300;
  }
}

// 建档使用可恢复的固定问答。星网不可用时仍能设置终端、查看操作帮助。
const questions = {
  name:'船长，我该怎么称呼你？',
  gender:'你的性别是？可以回男、女，或者保密。',
  ship:'这是你的第一艘飞船，想给它起个什么名字？',
  assistant:'你想给我起什么名字？喜欢小舟的话，沿用就好。',
  handle:'最后，给自己取个星网账号吧。用 3 到 20 位小写字母、数字或下划线，也可以回“帮我取”。',
};
function terminalHelp(text) {
  if(/通知|免打扰/.test(text))return '在设置里点「通知」能关掉整个应用的提醒。只想静音某个聊天，打开它，点右上角的详情，开启免打扰。';
  if(/好友|加人|通讯录|群聊|建群/.test(text))return '搜索框旁的人像加号能添加好友。点双人图标可以建群，好友同意后才会加入。左边的小册子是通讯录。';
  if(/壁纸|背景|浅色|深色/.test(text))return '桌面壁纸在设置里换。聊天右上角的小太阳能切换明暗，旁边的小画框能开关聊天背景。';
  if(/市场|安装|下载/.test(text))return STORE_HOWTO+'。';
  if(/存档|保存/.test(text))return '终端会自动存档。回到标题页，点「继续游戏」就能选回这份档案。';
  return '把鼠标移到屏幕底边就能看到应用。点左上角的标志可以查看飞船终端的状态。想了解好友、壁纸、通知或安装应用，随时问我。';
}
function guide(w,incoming) {
  const field=onboardingState(w).missing[0];
  const text=incoming.join(' ').trim();
  if(!field)return [terminalHelp(text)];
  if(/如何|怎么|[?？]|^帮助$/.test(text))return [terminalHelp(text),questions[field]];
  if(/^(你好|嗨|在吗|好的?|\[表情)/.test(text))return [questions[field]];
  let answer=text.replace(/^(?:我的名字是|我叫|我是|叫我|性别是|飞船名?叫|船名是|你的名字是|你就叫|你叫|就叫|叫)/,'').replace(/[。！!]$/,'').trim();
  if(field==='handle' && /帮我|你取|随便|自动/.test(text)){
    do{answer='pilot_'+w.rng.int(1000,9999);}while(w.db.prepare('SELECT 1 FROM actors WHERE handle=?').get(answer));
  }
  if(field==='assistant' && /^(沿用|默认|不改|小舟就好)$/.test(answer))answer=DEFAULT_ASSISTANT_NAME;
  const result=setProfile(w,field,answer);
  if(!result.ok)return [result.reason+'。'+questions[field]];
  const next=onboardingState(w).missing[0];
  if(next)return [field==='assistant'?'好，以后我就叫'+result.value+'。'+questions[next]:questions[next]];
  const me=getActor(w,w.playerId());
  return [me.name+'船长，'+me.persona.ship+'的档案建好了。你的星网账号是 @'+me.handle+'。',
    '鼠标移到屏幕底边就能打开应用。左上角可以看终端状态，设置里能换壁纸和管理通知。',
    '现在可以自由探索了。第一次开船，遇到什么不懂的，随时来星讯找我。'];
}

export function registerAssistant(w) {
  // 主人发来消息：马上已读，马上回
  w.on_job('assistant.reply', async ({ attempt = 0 }) => {
    const me = w.playerId();
    const asst = getActor(w, ASSISTANT_ID);
    const last = asst.state?.repliedTo ?? 0;
    const pending = w.db.prepare('SELECT * FROM messages WHERE to_id = ? AND from_id = ? AND delivered_at IS NOT NULL AND event_id > ? ORDER BY event_id').all(ASSISTANT_ID, me, last);
    if (!pending.length) return;
    const unread = pending.filter((m) => !m.read_at);
    if (unread.length) {
      w.db.prepare('UPDATE messages SET read_at = ? WHERE to_id = ? AND from_id = ? AND read_at IS NULL AND delivered_at IS NOT NULL').run(w.now(), ASSISTANT_ID, me);
      w.emit('message.read', { reader: ASSISTANT_ID, from: me, eventIds: unread.map((m) => m.event_id), read_at: w.now() });
    }
    let out;
    try {
      const incoming=pending.map(m=>m.text);
      if(!w.ai.provider)out={messages:guide(w,incoming)};
      else {
        const before=onboardingState(w);
        out=await speak(w,{incoming,beforeId:pending[0].event_id});
        const after=onboardingState(w);
        if(!before.done && after.missing[0]===before.missing[0] && !out.messages.join(' ').includes(questions[before.missing[0]]))out.messages.push(questions[before.missing[0]]);
        if(!before.done && after.done)out.messages.push('现在可以自由探索终端了。第一次开船，有什么不懂的随时来星讯找我。');
      }
    } catch (e) {
      if (attempt < 2 && !e.budget) { schedule(w, 'assistant.reply', w.now() + 5 * SEC, { attempt: attempt + 1 }, { dedupe: 'asst:reply' }); return; }
      out = { messages: ['我这边连星网出了点问题，你刚才说的我没处理好，稍等一下再说一次？'] };
    }
    updateState(w, ASSISTANT_ID, { repliedTo: pending.at(-1).event_id });
    deliver(w, out.messages, pending.at(-1).event_id);
    schedule(w, 'memory.consolidate', w.now() + 30 * MIN, { npc: ASSISTANT_ID, other: me }, { dedupe: `mem:${ASSISTANT_ID}:${me}`, mode: 'later' });
  });

  // 终端上发生了什么事（开机、装好了应用）：助理主动说话
  w.on_job('assistant.event', async ({ kind, app, attempt = 0 }) => {
    if (kind==='boot') {
      const field=onboardingState(w).missing[0];
      if(field)deliver(w,['你好，我是终端助理'+w.actorName(ASSISTANT_ID)+'。恭喜你有了第一艘飞船！'+questions[field]],null);
      return;
    }
    if(!onboardingState(w).done || !w.ai.provider)return;
    let event;
    if (kind === 'app_installed') {
      const a = APPS[app];
      event = `主人刚装好了「${a.name}」。用一两句告诉他怎么用（${a.what}）`;
      if (app === 'xingxun') {
        const contacts = contactsOf(w, w.playerId()).filter((c) => c.kind === 'npc').map((c) => c.name);
        event += `。装好后通讯录从云端恢复了，里面有：${contacts.join('、') || '（空的）'}`;
      }
      event += '。然后按 <task> 引导下一步。';
    } else return;
    let out;
    try {
      out = await speak(w, { event });
    } catch (e) {
      if (attempt < 2 && !e.budget) { schedule(w, 'assistant.event', w.now() + 5 * SEC, { kind, app, attempt: attempt + 1 }); return; }
      return;
    }
    deliver(w, out.messages, null);
  });
}
