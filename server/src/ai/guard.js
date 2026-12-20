// 守门：解析 AI 的 JSON、检查“露馅”。

export function parseJson(text) {
  if (text == null) throw new Error('空回复');
  let s = String(text).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
  try { return JSON.parse(s); } catch { /* 继续尝试 */ }
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
  throw new Error('不是合法 JSON');
}

// 露馅：AI 腔、承认自己是 AI、冒出现代地球的东西
const LEAK_PATTERNS = [
  [/作为(一个|一名)?(AI|ＡＩ|人工智能|语言模型|助手|虚拟)/i, 'AI 自称'],
  [/我是(一个|一名)?(AI|ＡＩ|人工智能|语言模型|聊天机器人|虚拟助手)/i, 'AI 自称'],
  [/(语言模型|大模型|ChatGPT|OpenAI|DeepSeek|深度求索|Claude|提示词|system prompt|角色扮演)/i, '技术词'],
  [/(微信|支付宝|淘宝|抖音|QQ|推特|Twitter|iPhone|安卓手机|人民币|美元|欧元|日元)/, '现代地球词'],
  [/(地球上的|二十一世纪|21世纪|互联网公司)/, '现代地球词'],
  [/(有什么(我)?可以帮(助)?(你|您)的|很高兴为(你|您)(服务|解答)|希望(这|以上)(对你|能)有(所)?帮助)/, '客服腔'],
  [/[（(][^）)]{1,20}(笑|叹气|挠头|耸肩|点头|摇头)[^）)]{0,10}[）)]/, '括号动作'],
];

// 助理是合法的 AI：可以说“我是 AI / 助理”，也可以问“有什么要帮忙的”；但技术词、现代地球词、括号动作照样不行
const ASSISTANT_PATTERNS = LEAK_PATTERNS.filter(([, label]) => label !== 'AI 自称' && label !== '客服腔')
  .concat([[/(很高兴为(你|您)(服务|解答)|希望(这|以上)(对你|能)有(所)?帮助|作为(一个|一名)?(AI|人工智能)?语言模型)/, '客服腔']]);

export function findLeaks(text, { assistant = false } = {}) {
  const hits = [];
  for (const [re, label] of assistant ? ASSISTANT_PATTERNS : LEAK_PATTERNS) {
    const m = String(text || '').match(re);
    if (m) hits.push({ label, match: m[0] });
  }
  return hits;
}
