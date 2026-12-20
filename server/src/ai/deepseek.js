// DeepSeek 服务商。密钥由玩家提供；只在这里使用，不写进日志和存档。
export class DeepSeekProvider {
  constructor({ apiKey, baseUrl = 'https://api.deepseek.com', timeoutMs = 120_000 } = {}) {
    if (!apiKey) throw new Error('缺少 DeepSeek API 密钥');
    this.name = 'deepseek';
    this.models = { flash: 'deepseek-flash', pro: 'deepseek-v4-pro' };
    Object.defineProperty(this, 'apiKey', { value: apiKey, enumerable: false }); // 序列化时不会带出来
    this.baseUrl = baseUrl;
    this.timeoutMs = timeoutMs;
  }

  async complete({ model, effort, messages, json = true, maxTokens }) {
    const body = {
      model: this.models[model] ?? model,
      messages,
      max_tokens: maxTokens ?? (effort === 'off' ? 2000 : effort === 'low' ? 3000 : 8000),
    };
    if (effort === 'off') body.thinking = { type: 'disabled' };
    else body.reasoning_effort = effort;
    if (json) body.response_format = { type: 'json_object' };

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const text = (await res.text()).slice(0, 300);
      const err = new Error(`DeepSeek ${res.status}: ${text}`);
      err.status = res.status;
      err.retryable = res.status === 429 || res.status >= 500;
      throw err;
    }
    const data = await res.json();
    const msg = data.choices?.[0]?.message ?? {};
    const u = data.usage ?? {};
    return {
      text: msg.content ?? '',
      reasoning: msg.reasoning_content ?? '',
      finish: data.choices?.[0]?.finish_reason,
      usage: { in: u.prompt_tokens ?? 0, out: u.completion_tokens ?? 0, cached: u.prompt_cache_hit_tokens ?? 0 },
    };
  }
}
