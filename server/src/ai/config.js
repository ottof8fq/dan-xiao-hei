// 模型配置表：每个 AI 角色 → 服务商 / 模型 / 思考档位。
// 以后支持其他服务商，只改这里（再加一个 provider 文件）。
//
// 思考档位：off（完全不思考，最快最省）| low | high | max
// 注：2026-12-20 实测 DeepSeek 的 low 档仍会先想 ~60 个 token；off 才是真正不想。

export const ROLES = {
  npc_chat: 'NPC 日常聊天',
  npc_chat_key: 'NPC 关键对话（钱、交易、托付、关系临界）',
  npc_think: 'NPC 定期“想一次”（定计划、决定做什么）',
  npc_catchup: '背景人物补算（这几天过得怎样）',
  director: '世界导演 / 总编辑（每天一次）',
  judge: '规则裁判的模糊判断',
  crowd: '群演生成器（路人帖子）',
  memory: '记忆整理员 + 设定登记',
  promote: '路人被加好友时生成人设',
  rewrite: '露馅时重写',
  assistant: '玩家终端里的助理（常驻、秒回、开局引导）',
  grader: '测试评委（只在测试里用，不进游戏）',
};

const S = (model, effort, extra = {}) => ({ provider: 'deepseek', model, effort, ...extra });

export const PRESETS = {
  // 标准档：按 2026-12-20 三轮真实评测定的（每个角色每档跑 8 遍，pro 深度思考当评委打分）。
  // 结论：说话类角色要开深度思考——不开时容易顺着玩家编设定外的东西、把自己的年龄和历史对不上；
  //       Flash 深度思考只比不思考慢 1 秒左右，不影响体验。总编辑用 Pro 反而不如 Flash，还慢 5 倍。
  //       后台整理类（记忆、补算、群演、重写）不思考就够好。
  standard: {
    npc_chat: S('flash', 'high'),
    npc_chat_key: S('flash', 'high', { majorModel: 'pro' }),
    npc_think: S('flash', 'high'),
    npc_catchup: S('flash', 'off'),
    director: S('flash', 'high'),
    judge: S('flash', 'low'),
    crowd: S('flash', 'off'),
    memory: S('flash', 'off'),
    promote: S('flash', 'low'),
    rewrite: S('flash', 'off'),
    assistant: S('flash', 'high'),
    grader: S('pro', 'high'),
  },
  // 省钱档：大部分 flash 浅思考或不思考（会多一些设定外的编造，见评测报告）
  economy: {
    npc_chat: S('flash', 'low'),
    npc_chat_key: S('flash', 'high'),
    npc_think: S('flash', 'low'),
    npc_catchup: S('flash', 'off'),
    director: S('flash', 'off'),
    judge: S('flash', 'low'),
    crowd: S('flash', 'off'),
    memory: S('flash', 'off'),
    promote: S('flash', 'off'),
    rewrite: S('flash', 'off'),
    assistant: S('flash', 'low'),
    grader: S('pro', 'high'),
  },
  // 豪华档：关键对话和“想下一步”都用 Pro（评测里略好一点点，慢很多、贵很多）
  premium: {
    npc_chat: S('flash', 'high'),
    npc_chat_key: S('pro', 'high'),
    npc_think: S('pro', 'high'),
    npc_catchup: S('flash', 'low'),
    director: S('flash', 'high'),
    judge: S('flash', 'low'),
    crowd: S('flash', 'high'),
    memory: S('flash', 'high'),
    promote: S('flash', 'low'),
    rewrite: S('flash', 'off'),
    assistant: S('flash', 'high'),
    grader: S('pro', 'high'),
  },
};

// 超预算时也必须跑的角色（玩家正在等、或者世界运转离不开）
export const ESSENTIAL = new Set(['npc_chat', 'npc_chat_key', 'rewrite', 'director', 'assistant']);

export function resolveRole(preset, role, { major = false } = {}) {
  const table = PRESETS[preset] ?? PRESETS.standard;
  const cfg = table[role];
  if (!cfg) throw new Error(`模型配置表里没有角色 ${role}`);
  const model = major && cfg.majorModel ? cfg.majorModel : cfg.model;
  return { provider: cfg.provider, model, effort: cfg.effort };
}
