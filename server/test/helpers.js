// 程序测试用：开一个不接 AI 的世界（这些测试只检查程序规则，不经过 AI）
import { World } from '../src/world.js';

export function makeWorld(opts = {}) {
  return World.create({ autoJobs: false, provider: null, ...opts });
}

export function jobsOf(w, kind) {
  return w.db.prepare("SELECT * FROM jobs WHERE kind = ? AND status = 'pending' ORDER BY due_at").all(kind);
}

// 仅用于与延迟无关的用例。通过真实处理器完成三段握手，避免等待改变测试时钟。
export function settleRequest(w,request,accepted=true){
  const {id}=request, chance=w.rng.chance;
  try {
    w.handlers['social.deliver']({id});
    w.rng.chance=()=>accepted;
    w.handlers['social.see']({id});
    w.handlers['social.result']({id});
  } finally { w.rng.chance=chance; }
}
