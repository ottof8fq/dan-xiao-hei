// HTTP 接口：给以后的前端（电脑桌面）用。零依赖，只用 node:http。
// 启动：npm start    （默认 http://127.0.0.1:8787）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveFiles } from './saves.js';
import { APPS, hasApp, ASSISTANT_ID } from './agents/assistant.js';
import { DeepSeekProvider } from './ai/deepseek.js';
import { PRESETS } from './ai/config.js';
import { messengerRoutes, messageInput } from './messenger.js';
import { causeChain } from './ledger.js';
import { echoRoutes } from './echo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const SECRETS = path.join(DATA, 'secrets.json');
const PORT = Number(process.env.PORT ?? 8787);
const HEARTBEAT_TIMEOUT = 60_000; // 前端 60 秒没动静 = 关掉了游戏 → 世界暂停

function readSecrets() {
  try { return JSON.parse(fs.readFileSync(SECRETS, 'utf8')); } catch { return {}; }
}
function writeSecrets(s) {
  fs.writeFileSync(SECRETS, JSON.stringify(s, null, 2), { mode: 0o600 });
}
function apiKey() { return readSecrets().deepseekApiKey || process.env.DEEPSEEK_API_KEY || null; }
function makeProvider() { const k = apiKey(); return k ? new DeepSeekProvider({ apiKey: k }) : null; }

function gameSession(world) {
  let lastBeat = 0;
  const heartbeat = setInterval(() => { if (world.running && Date.now() - lastBeat > HEARTBEAT_TIMEOUT) world.stop(); }, 5000).unref();

  // —— 推送给前端的实时事件（SSE）——
  const clients = new Set();
  function push(type, data) {
    const line = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      if(res.destroyed || res.writableEnded || !res.writable)clients.delete(res);
      else res.write(line);
    }
  }
  const me = () => world.playerId();
  world.on('message.delivered', (m) => { if (m.to_id === me() && (m.from_id===ASSISTANT_ID || hasApp(world,'xingxun'))) push('message', { name:world.actorName(m.from_id), from: m.from_id, text: m.text, id: m.event_id }); else if (m.from_id === me()) push('delivered', { to: m.to_id, id: m.event_id }); });
  world.on('message.read', (r) => { if (r.from === me()) push('read', { by: r.reader, ids: r.eventIds }); });
  world.on('typing', (t) => { if (t.to === me()) push('typing', t); });
  world.on('social.changed', (g) => push('social',g));
  world.on('group.changed', (g) => push('group', g));
  world.on('group.delivered', (g) => { if (g.to === me() && hasApp(world,'xingxun')) {
    const msg=world.db.prepare('SELECT g.name,m.text FROM chat_group_messages m JOIN chat_groups g ON g.id=m.group_id WHERE m.event_id=?').get(g.eventId);
    push('group',{id:g.id,from:g.from,sender:world.actorName(g.from),...msg});
  } else if (g.from===me()) push('group',{id:g.id}); });
  world.on('group.read', (g) => { if(world.db.prepare('SELECT 1 FROM chat_group_members WHERE group_id=? AND actor_id=?').get(g.id,me()))push('group',{id:g.id}); });
  world.on('edition', (e) => push('news', e));
  world.on('clock', (c) => push('clock', c));
  world.on('profile', (p) => push('profile', p));
  world.on('app.installed', (a) => push('app', {...a,name:APPS[a.app].name}));
  world.on('signal', (s) => { if (s.to === me()) push('signal', { from: s.npc, text: '星网信号不稳定' }); });

  // —— 路由 ——
  const routes = [];
  const route = (method, pattern, fn) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), fn });

  route('GET', '/api/state', () => world.state());
  route('POST', '/api/session/start', () => { lastBeat = Date.now(); world.start(); return world.state(); });
  route('POST', '/api/session/heartbeat', () => { lastBeat = Date.now(); return { ok: true, now: world.now() }; });
  route('POST', '/api/session/stop', () => { world.stop(); return world.state(); });
  route('POST', '/api/time/sleep', async () => world.sleep());
  route('POST', '/api/time/midnight', async () => world.sleepUntilMidnight());
  route('POST', '/api/time/wait', async (_, body) => world.waitForNext({ maxMs: Math.min(6 * 3600_000, Number(body.maxMs) || 2 * 3600_000) }));
  route('GET', '/api/chats', () => world.chats());
  route('GET', '/api/chats/:id', (p, _, q) => world.chatWith(decodeURIComponent(p.id), q.get('limit') ?? 60, q.get('before') ?? Infinity));
  route('POST', '/api/chats/:id', (p, body) => { const m=messageInput(body); return { id: world.playerSend(decodeURIComponent(p.id), m.text, {sticker:m.sticker}) }; });
  messengerRoutes(route, world);
  echoRoutes(route, world);
  route('POST', '/api/chats/:id/read', (p) => ({ marked: world.markReadByPlayer(decodeURIComponent(p.id)) }));

  route('GET', '/api/feed', (_, __, q) => world.feed({ limit: Number(q.get('limit')) || 40, before: Number(q.get('before')) || Infinity }));
  route('POST', '/api/feed', (_, body) => ({ id: world.playerPost(body.text) }));
  route('GET', '/api/news', () => world.news());
  route('GET', '/api/profile/:id', (p) => world.viewProfile(decodeURIComponent(p.id)));
  route('POST', '/api/friends/:id', async (p) => world.befriend(decodeURIComponent(p.id)));
  route('GET', '/api/bank', (_, __, q) => world.bank({
    q: q.get('q') ?? '',
    limit: q.get('limit') ?? 50,
    before: q.has('before') ? q.get('before') : Infinity,
  }));
  route('GET', '/api/apps', () => world.apps());
  route('POST', '/api/apps/:id/install', (p) => world.installApp(decodeURIComponent(p.id)));
  route('POST', '/api/bank/transfer', (_, body) => world.playerTransfer(body.to, body.amount, body.reason));

  route('GET', '/api/settings', () => {
    const k = apiKey();
    return { preset: world.ai.preset, presets: Object.keys(PRESETS), provider: 'deepseek', apiKey: k ? `${k.slice(0, 5)}…${k.slice(-4)}` : null };
  });
  route('POST', '/api/settings', (_, body) => {
    if (body.apiKey) { writeSecrets({ ...readSecrets(), deepseekApiKey: String(body.apiKey).trim() }); world.ai.provider = makeProvider(); }
    if (body.preset && PRESETS[body.preset]) { world.ai.preset = body.preset; world.persistClock(); }
    return { ok: true, preset: world.ai.preset };
  });

  // 上帝视角（开发用）
  route('GET', '/api/god', () => world.god());
  route('GET', '/api/god/actors/:id', (p) => world.godActor(decodeURIComponent(p.id)));
  route('GET', '/api/god/chain/:id', (p) => causeChain(world, Number(p.id)));
  route('GET', '/api/god/ai-calls', (_, __, q) => world.db.prepare('SELECT id, game_t, role, actor_id, model, effort, tokens_in, tokens_out, tokens_cached, ms, ok, error, response, reasoning FROM ai_calls ORDER BY id DESC LIMIT ?').all(Number(q.get('limit')) || 50));
  route('GET', '/api/god/ledger', (_, __, q) => world.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(Number(q.get('limit')) || 100));

  async function handle(req,res) {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: hello\ndata: ${JSON.stringify(world.state())}\n\n`);
      clients.add(res);
      const keepAlive=setInterval(()=>res.write(': heartbeat\n\n'),15000);
      res.on('close', () => { clearInterval(keepAlive); clients.delete(res); });
      return;
    }
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) { res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end('{"error":"没有这个接口"}'); }
    try {
      const body = req.method==='POST' ? await readBody(req) : {};
      const out = await r.fn(url.pathname.match(r.re).groups ?? {}, body, url.searchParams);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out ?? null));
    } catch (e) {
      res.writeHead(e.code === 'app_required' ? 403 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e.message, code: e.code ?? null, app: e.app ?? null }));
    }
  }
  return {handle, dispose(){clearInterval(heartbeat); for(const res of clients)res.end();}};
}

async function readBody(req) {
  req.setEncoding('utf8');
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw)>65536) throw new Error('请求内容过大'); }
  return raw ? JSON.parse(raw) : {};
}

// 保留单世界入口供程序测试和独立工具使用。
export function createGameServer(world) {
  const session=gameSession(world);
  return http.createServer(session.handle).once('close',session.dispose);
}

export function createSaveServer(directory=path.join(DATA,'saves'),provider=makeProvider) {
  const files=saveFiles(directory,provider);
  const sessions=new Map();
  function attach(id,world) {
    const session={world,...gameSession(world),active:0,last:Date.now()};
    sessions.set(id,session);
    return session;
  }
  function release(id,s) {
    if(!sessions.has(id))return Promise.resolve();
    sessions.delete(id);
    s.dispose();
    s.world.stop();
    return s.world._lock(()=>s.world.close());
  }
  const reap=setInterval(()=>{
    for(const [id,s] of sessions)if(!s.active && !s.world.running && !s.world._ticking && Date.now()-s.last>90000)release(id,s);
  },30000).unref();
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    function json(result,status=200) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify(result));
    }
    try {
      if(url.pathname==='/api/saves' && req.method==='GET')return json(files.list());
      if(url.pathname==='/api/saves' && req.method==='POST'){
        const {id,world}=files.create((await readBody(req)).name);
        attach(id,world);
        return json({id});
      }
      const id=url.searchParams.get('save');
      if(!id)return json({error:'请先选择存档'},409);
      const session=sessions.get(id)??attach(id,files.open(id));
      session.last=Date.now();
      session.active++;
      try {await session.handle(req,res);} finally {session.active--;}
    }catch(e){json({error:e.code?'无法打开存档':e.message},400);}
  });
  server.shutdown=()=>{
    clearInterval(reap);
    return Promise.all([...sessions].map(([id,s])=>release(id,s)));
  };
  server.once('close',()=>server.shutdown());
  return server;
}

if (import.meta.main) {
  try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* 可以离线建档 */ }
  const server=createSaveServer();
  server.listen(PORT,'127.0.0.1',()=>console.log('星际大时代后端 http://127.0.0.1:'+PORT));
  process.on('SIGINT',async()=>{server.close();await server.shutdown();process.exit(0);});
}
