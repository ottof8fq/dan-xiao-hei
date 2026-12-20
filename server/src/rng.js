// 带种子的随机数：同一个种子、同样的操作 → 同样的世界。测试和排查问题都靠它。
// 状态存在存档里，读档后接着原来的随机序列走。
export class Rng {
  constructor(state = 0x9e3779b9) {
    this.state = state >>> 0;
  }
  next() {
    // mulberry32
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  /** 指数分布：平均值为 mean（“平均多久看一次手机”这类等待时间） */
  expo(mean) { return -Math.log(1 - this.next()) * mean; }
}
