// 存档：一个存档 = 一个 SQLite 文件。用 Node 自带的 node:sqlite，零依赖。
// 存档带版本号；以后改表结构时，往 MIGRATIONS 末尾追加一步，旧存档打开时会自动升级。
import { DatabaseSync } from 'node:sqlite';

export const MIGRATIONS = [
  // v1：第一版底层
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

  -- 星图：星系 + 星网中继线路
  CREATE TABLE systems (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT,
    day_offset_h REAL NOT NULL DEFAULT 0   -- 当地时间相对“星历标准时”的偏移
  );
  CREATE TABLE links (a TEXT NOT NULL, b TEXT NOT NULL, PRIMARY KEY (a, b));

  -- 参与者：玩家、NPC、组织、路人，全部是同一种东西（铁律 5）
  CREATE TABLE actors (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,                 -- player | npc | org | crowd
    name TEXT NOT NULL,
    handle TEXT UNIQUE,                 -- 星网上的账号名
    persona TEXT,                       -- 人设 JSON（基本不变）
    state TEXT NOT NULL DEFAULT '{}',   -- 状态 JSON（随时在变）
    location TEXT,
    tier TEXT NOT NULL DEFAULT 'background',  -- focus | related | background | crowd
    attention REAL NOT NULL DEFAULT 0,
    last_sim_at INTEGER,                -- 上次被“模拟”到的游戏时间（补算用）
    created_at INTEGER NOT NULL
  );

  -- 关系：a 眼中的 b（有方向）
  CREATE TABLE relationships (
    a TEXT NOT NULL, b TEXT NOT NULL,
    affinity REAL NOT NULL DEFAULT 0,   -- 好感 -100..100
    trust REAL NOT NULL DEFAULT 0,      -- 信任 -100..100
    note TEXT,
    last_contact_at INTEGER,
    consolidated_to INTEGER NOT NULL DEFAULT 0,  -- 记忆整理到哪条事件为止
    PRIMARY KEY (a, b)
  );
  CREATE TABLE follows (follower TEXT NOT NULL, followee TEXT NOT NULL, PRIMARY KEY (follower, followee));

  -- 世界总账：唯一的真相
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    t INTEGER NOT NULL,                 -- 游戏时间（毫秒）
    type TEXT NOT NULL,                 -- message | post | news | deed | world | transfer | ...
    actor TEXT,                         -- 谁做的
    targets TEXT NOT NULL DEFAULT '[]', -- 对谁
    location TEXT,
    visibility TEXT NOT NULL,           -- private（只有当事人）| witnessed（有目击者、留下痕迹）| public
    payload TEXT NOT NULL DEFAULT '{}',
    cause_id INTEGER,                   -- 起因：因为哪条事件
    magnitude REAL NOT NULL DEFAULT 0,  -- 动静大小
    heat REAL NOT NULL DEFAULT 0        -- 被议论的热度（会让动静往上涨）
  );
  CREATE INDEX events_t ON events (t);
  CREATE INDEX events_type_t ON events (type, t);

  -- 知情范围：谁知道哪条事件（邮局负责投递）
  CREATE TABLE knows (
    actor_id TEXT NOT NULL, event_id INTEGER NOT NULL,
    learned_at INTEGER NOT NULL, via TEXT,
    PRIMARY KEY (actor_id, event_id)
  );
  CREATE INDEX knows_actor ON knows (actor_id, learned_at);

  -- 私信的投递状态（内容本身在总账里）
  CREATE TABLE messages (
    event_id INTEGER PRIMARY KEY,
    from_id TEXT NOT NULL, to_id TEXT NOT NULL, text TEXT NOT NULL,
    sent_at INTEGER NOT NULL, delivered_at INTEGER, read_at INTEGER
  );
  CREATE INDEX messages_pair ON messages (from_id, to_id, sent_at);

  -- 定时任务：世界里所有“到点发生”的事都是一条任务
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    due_at INTEGER NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | done | failed | skipped
    dedupe_key TEXT, attempts INTEGER NOT NULL DEFAULT 0, note TEXT
  );
  CREATE INDEX jobs_due ON jobs (status, due_at, id);
  CREATE INDEX jobs_key ON jobs (dedupe_key, status);

  CREATE TABLE memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id TEXT NOT NULL, t INTEGER NOT NULL, text TEXT NOT NULL,
    importance REAL NOT NULL DEFAULT 3, about TEXT, source_event_id INTEGER
  );
  CREATE INDEX memories_actor ON memories (actor_id, t);

  -- 设定登记簿：说出口的设定即成为事实
  CREATE TABLE lore (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    term TEXT NOT NULL UNIQUE, kind TEXT, description TEXT NOT NULL,
    source_actor TEXT, source_event_id INTEGER, t INTEGER NOT NULL
  );

  -- 钱：复式记账。所有余额之和（含系统账户）永远为 0
  CREATE TABLE accounts (id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER NOT NULL,
    from_id TEXT NOT NULL, to_id TEXT NOT NULL, amount INTEGER NOT NULL,
    reason TEXT NOT NULL, event_id INTEGER
  );

  CREATE TABLE prices (system_id TEXT NOT NULL, commodity TEXT NOT NULL, price REAL NOT NULL, PRIMARY KEY (system_id, commodity));

  -- 每次 AI 调用的完整记录（上帝视角用；绝不记录密钥）
  CREATE TABLE ai_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_t INTEGER, real_t INTEGER NOT NULL, role TEXT NOT NULL, actor_id TEXT,
    provider TEXT, model TEXT, effort TEXT,
    request TEXT, response TEXT, reasoning TEXT,
    tokens_in INTEGER DEFAULT 0, tokens_out INTEGER DEFAULT 0, tokens_cached INTEGER DEFAULT 0,
    ms INTEGER, ok INTEGER NOT NULL, error TEXT, flags TEXT
  );
  CREATE INDEX ai_calls_game_t ON ai_calls (game_t);
  `,
  // v2：世界观设定集（正典）——设定分“正典/小设定”，带别名、知道的人（圈子）、详细说明
  `
  ALTER TABLE lore ADD COLUMN canon INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE lore ADD COLUMN category TEXT;
  ALTER TABLE lore ADD COLUMN aliases TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE lore ADD COLUMN circles TEXT NOT NULL DEFAULT '["所有人"]';
  ALTER TABLE lore ADD COLUMN detail TEXT;
  `,
  // v3：星讯联系人、群聊、按收件人的群消息投递与贴纸标识。
  `
  ALTER TABLE messages ADD COLUMN sticker TEXT;
  CREATE TABLE messenger_contacts (
    owner_id TEXT NOT NULL, actor_id TEXT NOT NULL, added_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, actor_id)
  );
  CREATE TABLE chat_groups (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE chat_group_members (
    group_id TEXT NOT NULL REFERENCES chat_groups(id), actor_id TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, actor_id)
  );
  CREATE TABLE chat_group_messages (
    event_id INTEGER PRIMARY KEY REFERENCES events(id), group_id TEXT NOT NULL REFERENCES chat_groups(id),
    from_id TEXT NOT NULL, text TEXT NOT NULL, sticker TEXT, sent_at INTEGER NOT NULL
  );
  CREATE INDEX chat_group_messages_time ON chat_group_messages(group_id, event_id);
  CREATE TABLE chat_group_receipts (
    event_id INTEGER NOT NULL REFERENCES chat_group_messages(event_id), actor_id TEXT NOT NULL,
    delivered_at INTEGER, read_at INTEGER,
    PRIMARY KEY (event_id, actor_id)
  );
  CREATE INDEX chat_group_receipts_actor ON chat_group_receipts(actor_id, delivered_at, read_at);
  `,
  // v4：好友申请、入群邀请与结果回执，保留 v3 的所有聊天记录。
  `
  CREATE TABLE messenger_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('friend','group')),
    from_id TEXT NOT NULL, to_id TEXT NOT NULL, group_id TEXT,
    status TEXT NOT NULL DEFAULT 'sending', reason TEXT,
    event_id INTEGER NOT NULL, result_event_id INTEGER,
    sent_at INTEGER NOT NULL, delivered_at INTEGER, seen_at INTEGER,
    decided_at INTEGER, announced_at INTEGER, read_at INTEGER
  );
  CREATE INDEX messenger_requests_target ON messenger_requests(to_id,status);
  CREATE INDEX messenger_requests_sender ON messenger_requests(from_id,sent_at);
  `,
  // v5：回声互动、评论与屏蔽关系。
  `
  CREATE TABLE IF NOT EXISTS echo_actions (
    actor_id TEXT NOT NULL, post_id INTEGER NOT NULL REFERENCES events(id),
    kind TEXT NOT NULL CHECK(kind IN ('like','repost')),
    created_at INTEGER NOT NULL, PRIMARY KEY(actor_id, post_id, kind)
  );
  CREATE INDEX IF NOT EXISTS echo_actions_post ON echo_actions(post_id, kind);
  CREATE TABLE IF NOT EXISTS echo_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES events(id),
    actor_id TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL,
    generated INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS echo_comments_post ON echo_comments(post_id, id);
  CREATE TABLE IF NOT EXISTS echo_blocks (
    owner_id TEXT NOT NULL, actor_id TEXT NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY(owner_id, actor_id)
  );
  `,

];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  migrate(db);
  return db;
}

function migrate(db) {
  const hasMeta = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get();
  let version = 0;
  if (hasMeta) {
    const row = db.prepare("SELECT value FROM meta WHERE key='schema_version'").get();
    version = row ? Number(row.value) : 0;
  }
  if (version > SCHEMA_VERSION) {
    throw new Error(`存档版本 ${version} 比程序支持的 ${SCHEMA_VERSION} 新，请先更新游戏`);
  }
  for (let v = version; v < SCHEMA_VERSION; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(String(v + 1));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

// 小工具：JSON 列读写
export const j = {
  parse(s, fallback = null) {
    if (s == null) return fallback;
    try { return JSON.parse(s); } catch { return fallback; }
  },
  str(v) { return JSON.stringify(v ?? null); },
};

export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
