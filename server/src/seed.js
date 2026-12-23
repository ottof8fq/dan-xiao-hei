// 开局世界：5 个星系、5 个 NPC、3 个组织、几个路人、玩家。
// 设定刻意留白（浪客感），只写最基础的。
import { createActor, getActor, setFields, ensureRel, follow, adjustRel } from './actors.js';
import { ensureAccount, transfer, MINT } from './economy.js';
import { addMemory } from './memory.js';
import { record, VIS } from './ledger.js';
import { HOUR } from './time.js';

export const SYSTEMS = [
  { id: 'xingang', name: '新港', description: '最大的自由港，航道枢纽，鱼龙混杂', day_offset_h: 0 },
  { id: 'amber', name: '琥珀站', description: '矿业空间站，工人多，修船便宜', day_offset_h: 3 },
  { id: 'ring', name: '星环城', description: '星环商会的总部，有钱人和规矩都多', day_offset_h: -2 },
  { id: 'ash', name: '灰烬带', description: '小行星带，没人管，海盗和走私贩的地盘', day_offset_h: 6 },
  { id: 'outpost', name: '远哨', description: '边境哨站，巡防署驻扎，再往外就是没人去的地方', day_offset_h: -5 },
];
export const LINKS = [['xingang', 'amber'], ['xingang', 'ring'], ['amber', 'ash'], ['ring', 'outpost']];
export const DAILY_NEWS_ANCHOR = 'npc:daily-news';

export function ensureDailyNewsAnchor(w) {
  const existing = getActor(w, DAILY_NEWS_ANCHOR);
  const persona = {
    ...(existing?.persona ?? {}),
    occupation: '宇宙新闻每日播报员',
    bio: '固定的宇宙新闻播报员，只负责整理和发布每日新闻。',
    personality: '客观、简洁、稳定',
    speech: '标题明确，短句播报，不参与闲聊',
    specialRole: 'daily-news-anchor',
    aliases: ['宇宙新闻', '新闻播报员', '播报员'],
  };
  if (existing) {
    setFields(w, DAILY_NEWS_ANCHOR, {
      name: '宇宙新闻',
      handle: '宇宙新闻',
      persona,
      state: { ...(existing.state ?? {}), specialRole: 'daily-news-anchor', status: '等待今日播报' },
    });
    return getActor(w, DAILY_NEWS_ANCHOR);
  }
  return createActor(w, {
    id: DAILY_NEWS_ANCHOR,
    kind: 'npc',
    name: '宇宙新闻',
    handle: '宇宙新闻',
    location: 'xingang',
    tier: 'background',
    persona,
    state: { specialRole: 'daily-news-anchor', status: '等待今日播报' },
  });
}

const PRICES = { fuel: 12, food: 8, parts: 30, ore: 5 };

export function seedWorld(w, { playerName = '无名船长', shipName = '流浪者号' } = {}) {
  const db = w.db;
  for (const s of SYSTEMS) db.prepare('INSERT INTO systems (id, name, description, day_offset_h) VALUES (?, ?, ?, ?)').run(s.id, s.name, s.description, s.day_offset_h);
  for (const [a, b] of LINKS) db.prepare('INSERT INTO links (a, b) VALUES (?, ?)').run(a, b);
  for (const s of SYSTEMS) {
    for (const [c, p] of Object.entries(PRICES)) {
      const k = s.id === 'ash' ? 0.8 : s.id === 'ring' ? 1.25 : s.id === 'outpost' ? 1.4 : 1;
      db.prepare('INSERT INTO prices (system_id, commodity, price) VALUES (?, ?, ?)').run(s.id, c, Math.round(p * k * 100) / 100);
    }
  }

  // 设定（星球、组织、历史……）全部来自 世界观/世界观设定集.md，由 World.loadCanon 读入，这里不再手写。
  // 星系的描述也以设定集为准：
  for (const s of SYSTEMS) {
    const canon = db.prepare('SELECT description FROM lore WHERE term = ? AND canon = 1').get(s.name);
    if (canon) db.prepare('UPDATE systems SET description = ? WHERE id = ?').run(canon.description, s.id);
  }

  // —— 组织 ——
  const orgs = [
    { id: 'org:guild', name: '星环商会', handle: 'ring_guild', location: 'ring', money: 2_000_000, aliases: ['商会'] },
    { id: 'org:patrol', name: '边境巡防署', handle: 'frontier_patrol', location: 'outpost', money: 500_000, aliases: ['巡防署', '巡防队', '巡防'] },
    { id: 'org:times', name: '星网时报', handle: 'starnet_times', location: 'xingang', money: 100_000 },
  ];
  for (const o of orgs) {
    createActor(w, { id: o.id, kind: 'org', name: o.name, handle: o.handle, location: o.location, tier: 'background', persona: { aliases: o.aliases ?? [] } });
    ensureAccount(w, o.id);
    transfer(w, { from: MINT, to: o.id, amount: o.money, reason: '组织经费', by: 'system', silent: true });
  }

  // —— 玩家（只定最基础的）——
  createActor(w, {
    id: 'player:me', kind: 'player', name: playerName, handle: 'captain', location: 'xingang', tier: 'focus',
    persona: { occupation: `${shipName}的船长`, ship: shipName, circles: ['船员圈'] },
  });
  ensureAccount(w, 'player:me', 2000);

  // —— NPC ——
  const npcs = [
    {
      id: 'npc:zhou', name: '周铁山', handle: 'old_zhou', location: 'xingang', money: 18000,
      persona: {
        aliases: ['老周', '周叔', '铁锚号'],
        born: 2335, occupation: '老货运船长，开一艘叫“铁锚号”的旧货船，自由船长同盟的老会员', circles: ['船员圈'], bio: '跑了三十年货，见过太多人起起落落。老婆在琥珀站开小饭馆。',
        personality: '谨慎、话少、讲义气，看不惯投机取巧', speech: '简短，常用“嗯”“行”“别瞎搞”，偶尔说句老话',
        goals: ['再跑几年攒够钱就退休', '别让铁锚号的发动机在半路趴窝'],
        samples: ['嗯', '行，知道了', '这年头钱难挣，别瞎搞'], responsiveness: 0.75, strangerReply: 0.35,
        schedule: { sleep: [22, 6], work: [7, 17], phoneFree: 20, phoneBusy: 90 },
      },
      memories: [[`上个月和${playerName}一起跑过一趟去琥珀站的货，这小子人还行，就是太愣`, 5]],
    },
    {
      id: 'npc:xiaoman', name: '林小满', handle: 'xiaoman_fix', location: 'amber', money: 3200,
      persona: {
        aliases: ['小满'],
        born: 2363, occupation: '琥珀站的维修工，顺便倒卖二手零件', circles: ['船员圈'], bio: '在琥珀站长大，手巧，嘴更快。总想攒钱买一艘自己的小船离开琥珀站。',
        personality: '热情、话多、爱八卦、有点小精明', speech: '口语化，爱用“哈哈哈”“救命”“绝了”，一句话分好几条发',
        goals: ['攒钱买一艘自己的小船', '把那批来路不明的便宜零件转手卖掉'],
        samples: ['哈哈哈哈', '救命', '你猜我今天修到了什么', '绝了'], responsiveness: 0.9, strangerReply: 0.7,
        schedule: { sleep: [2, 10], work: [11, 20], phoneFree: 6, phoneBusy: 30 },
      },
      memories: [[`${playerName}的船上次在我这儿换过推进器，还欠我一顿饭`, 4]],
    },
    {
      id: 'npc:vic', name: '维克', handle: 'red_skull_vic', location: 'ash', money: 9000,
      persona: {
        aliases: ['刀疤'],
        born: 2349, occupation: '海盗，“红骷髅”的头目，开一艘涂着红色骷髅的快船，手下有四五个人', circles: ['海盗圈', '船员圈'], bio: '以前是商会的护航员，被开除后去了灰烬带。脸上有道疤，外号“刀疤”。',
        personality: '豪爽、记仇、讲江湖规矩，对商会恨之入骨，不碰穷人的船', speech: '粗声粗气，爱用“老子”“兄弟”，说话直来直去',
        goals: ['攒够钱换一艘更快的船', '让星环商会吃点苦头'],
        secrets: ['商会里有人偷偷把货船航线卖给我'],
        samples: ['老子不跟穷鬼计较', '兄弟，有话直说', '商会的船？那可就好玩了'],
        capabilities: ['raid', 'smuggle'], publicAlias: '红骷髅的快船', plot: true, major: true,
        responsiveness: 0.7, strangerReply: 0.5,
        schedule: { sleep: [5, 13], work: null, phoneFree: 15, phoneBusy: 60 },
      },
      memories: [['苏蔓上周卖给我一条商会货船的航线，钱已经付了，货还没动手', 7]],
    },
    {
      id: 'npc:ella', name: '艾拉·诺娃', handle: 'ella_nova', location: 'ring', money: 5600,
      persona: {
        aliases: ['艾拉'],
        born: 2356, occupation: '自由记者，给星网时报供稿', circles: ['记者圈'], bio: '从远哨来的，靠爆料吃饭。想挖到一个能上头版的大新闻。',
        personality: '好奇、执着、说话礼貌但很会套话', speech: '书面一点，爱追问细节，常说“方便说说吗”',
        goals: ['挖到一个能上头版的大新闻', '查清商会货船最近频繁被劫的原因'],
        samples: ['方便说说吗？', '这个细节很有意思', '我会保护消息来源'],
        capabilities: ['investigate'], plot: true, responsiveness: 0.85, strangerReply: 0.75,
        schedule: { sleep: [0, 7.5], work: [9, 19], phoneFree: 10, phoneBusy: 40 },
      },
      memories: [['最近两个月商会的货船在灰烬带附近被劫了三次，商会对外说是意外', 6]],
    },
    {
      id: 'npc:suman', name: '苏蔓', handle: 'su_man', location: 'ring', money: 41000,
      persona: {
        aliases: ['苏小姐'],
        born: 2352, occupation: '星环商会的航线调度员', circles: ['商会内部'], bio: '在商会干了六年，升不上去。表面老实本分。',
        personality: '精明、谨慎、野心不小、会看人下菜碟', speech: '客气、滴水不漏，不轻易透露工作上的事',
        goals: ['攒一笔钱离开商会自己做生意', '别让任何人知道自己和灰烬带有来往'],
        secrets: ['偷偷把商会货船的航线卖给海盗维克'],
        samples: ['您好，请问有什么事？', '这个不太方便说呢', '改天再聊吧'],
        major: true, responsiveness: 0.6, strangerReply: 0.3,
        schedule: { sleep: [23, 6.5], work: [8, 18], phoneFree: 25, phoneBusy: 120 },
      },
      memories: [['上周又卖了一条航线给维克，下次要更小心，最近有个记者在打听', 7]],
    },
  ];
  for (const n of npcs) {
    createActor(w, { id: n.id, kind: 'npc', name: n.name, handle: n.handle, location: n.location, persona: n.persona, state: { mood: '平常', status: '过日子' } });
    ensureAccount(w, n.id, n.money);
    for (const [text, imp] of n.memories) addMemory(w, n.id, { text, importance: imp, t: w.now() - 5 * 24 * HOUR });
    follow(w, n.id, 'org:times');
  }
  ensureDailyNewsAnchor(w);
  follow(w, 'player:me', 'org:times');

  // —— 谁认识谁 ——
  const knows = [
    ['npc:zhou', 'player:me', 35, 40, '跑过一趟货，人还行'], ['player:me', 'npc:zhou', 0, 0, null],
    ['npc:xiaoman', 'player:me', 25, 15, '老主顾，欠我一顿饭'], ['player:me', 'npc:xiaoman', 0, 0, null],
    ['npc:zhou', 'npc:xiaoman', 30, 30, '机灵的小丫头，修船手艺不错'], ['npc:xiaoman', 'npc:zhou', 35, 40, '周叔，靠谱'],
    ['npc:suman', 'npc:vic', 5, 20, '生意伙伴，危险但给钱爽快'], ['npc:vic', 'npc:suman', 10, 30, '商会里的内应，贪财'],
    ['npc:ella', 'npc:suman', 10, 5, '商会调度员，采访过一次，很谨慎'], ['npc:suman', 'npc:ella', -10, -20, '那个记者，要躲着点'],
    ['npc:xiaoman', 'npc:vic', 0, 10, '偶尔从灰烬带收零件，那边的人'], ['npc:vic', 'npc:xiaoman', 10, 10, '琥珀站收零件的丫头'],
  ];
  for (const [a, b, aff, tr, note] of knows) { ensureRel(w, a, b, { note }); adjustRel(w, a, b, { affinity: aff, trust: tr }); }
  for (const [a, b] of [['npc:xiaoman', 'npc:zhou'], ['npc:zhou', 'npc:xiaoman'], ['npc:ella', 'org:guild'], ['npc:vic', 'org:guild']]) follow(w, a, b);
  w.db.prepare('UPDATE relationships SET last_contact_at = ? WHERE a IN (?, ?) AND b = ?').run(w.now() - 20 * 24 * HOUR, 'npc:zhou', 'npc:xiaoman', 'player:me');

  // —— 星网上已经有的帖子（让世界一开始就“有人住”）——
  const t0 = w.now();
  record(w, { type: 'post', actor: 'npc:vic', visibility: VIS.PUBLIC, t: t0 - 30 * HOUR, location: 'ash', payload: { text: '灰烬带今晚信号不错。有没有兄弟要一批不问来路的零件，价钱好说。' } });
  record(w, { type: 'post', actor: 'npc:xiaoman', visibility: VIS.PUBLIC, t: t0 - 20 * HOUR, location: 'amber', payload: { text: '今天修了一艘推进器被打穿的船，船主说是撞了陨石。陨石会打出这么圆的洞吗哈哈哈', image: '/art/rotor.png' } });
  record(w, { type: 'post', actor: 'npc:ella', visibility: VIS.PUBLIC, t: t0 - 10 * HOUR, location: 'ring', payload: { text: '征集线索：最近两个月在灰烬带附近遇到过异常情况的货船，欢迎私信，保护消息来源。', image: '/art/skyline.png' } });
  record(w, { type: 'post', actor: 'org:guild', visibility: VIS.PUBLIC, t: t0 - 8 * HOUR, location: 'ring', payload: { text: '星环商会提醒：近期灰烬带航段请结队通行。商会船队运营一切正常。' } });
  const crowd = [
    ['dock_cat', '码头猫', 'xingang', '新港今天排队排到了二号泊位，饭都凉了'],
    ['drifter_07', '漂流的七号', 'amber', '有人知道琥珀站哪家面馆还开着吗，饿死'],
    ['quiet_relay', '中继站值班员', 'outpost', '远哨这边信号又抽风了，消息延迟二十分钟起步，别催'],
    ['ore_mama', '矿工老妈', 'amber', '矿石价又跌了，这个月又白干'],
  ];
  for (const [handle, name, loc, text] of crowd) {
    createActor(w, { id: `crowd:${handle}`, kind: 'crowd', name, handle, location: loc });
    record(w, { type: 'post', actor: `crowd:${handle}`, visibility: VIS.PUBLIC, t: t0 - w.rng.range(1, 24) * HOUR, location: loc, payload: { text, ...(handle === 'dock_cat' ? { image: '/art/morning.png' } : {}) } });
  }
}
