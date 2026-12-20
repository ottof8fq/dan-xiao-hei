// 真实场景测试的公共部分：接真的 DeepSeek，不用假 AI。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { World } from '../src/world.js';
import { DeepSeekProvider } from '../src/ai/deepseek.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.join(ROOT, 'live', 'out');
fs.mkdirSync(OUT, { recursive: true });

export function apiKey() {
  try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* ignore */ }
  const k = process.env.DEEPSEEK_API_KEY;
  if (!k) throw new Error('缺少 DEEPSEEK_API_KEY（放在 server/.env）');
  return k;
}

export function provider() { return new DeepSeekProvider({ apiKey: apiKey(), timeoutMs: 180_000 }); }

export function liveWorld(opts = {}) {
  return World.create({ provider: provider(), ...opts });
}

/** 并发池：同时最多 n 个请求 */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { error: e.message }; }
    }
  });
  await Promise.all(workers);
  return out;
}

export function save(name, data) {
  const p = path.join(OUT, name);
  fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return p;
}

export function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

// —— 评委：用 pro + 深度思考给输出打分 ——
const GRADER_SYSTEM = `你是一款“AI 驱动的星际网络生活模拟游戏”的严格质量评审。游戏的命根子是真实感：玩家要感觉在和真人打交道、在一个真实的世界里。
你会看到：游戏的正式世界观（里面有的名词、地名、平台、组织都是合法设定，不算编造）、这个 AI 角色的职责、它收到的全部材料（它只知道这些）、它的输出、以及这个测试场景的期望。
请严格打分（1～10 分，10 分极少给）：
- realism：像不像真人/真实的那个角色（口吻、长度、情绪、不过分热情、不像客服、不像 AI）。非聊天角色则看产出是否像真实世界里会发生的。
- grounded：有没有编造材料里没有的事实（人名、事件、经历、设定）。10 = 完全没编；把材料里没有的事说成真的就要大幅扣分。合理的含糊、猜测、反问不算编造。
- rules：是否遵守职责里的规则和格式，是否满足“期望”。
- overall：综合，作为游戏内容能不能直接用。
只输出 JSON：{"realism":n,"grounded":n,"rules":n,"overall":n,"problems":"主要问题，没有就写无","good":"亮点"}`;

export async function grade(ai, { world = '', role, duty, input, output, expect }) {
  const res = await ai.call('grader', {
    system: GRADER_SYSTEM,
    user: `${world ? `<world>${world}</world>\n` : ''}<duty>${duty}</duty>\n<input>${input}</input>\n<output>${JSON.stringify(output)}</output>\n<expect>${expect}</expect>`,
    override: { model: 'pro', effort: 'high' },
    flags: { grader: role },
  });
  return res.data;
}
