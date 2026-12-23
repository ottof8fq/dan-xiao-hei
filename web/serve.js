// 前端本地服务：静态文件、星历时钟和同源应用接口，不依赖任何包。用法：node web/serve.js（默认端口 5180）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fmt, GAME_EPOCH } from '../server/src/time.js';

export function createDesktopServer(backendPort = Number(process.env.BACKEND_PORT ?? 8787)) {
  async function clockResponse(res,query) {
    // 只转发玩家所在星系的当地日期和时分，不启动世界或传递玩家资料。
    let local = fmt(GAME_EPOCH);
    let online = false;
    let onlineNow = null;
    try {
      const state = await fetch(`http://127.0.0.1:${backendPort}/api/state${query}`, {
        signal: AbortSignal.timeout(1500), redirect: 'error',
      });
      if (state.ok) {
        const { now, nowText } = await state.json();
        if (/^星历\d+年\d+月\d+日 \d{2}:\d{2}$/.test(nowText)) {
          local = nowText;
          onlineNow = Number.isFinite(now) ? now : null;
          online = true;
        }
      }
    } catch { /* 仅启动桌面时，以新港开局时间预览。 */ }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ local, online, now: onlineNow }));
  }

  const root = path.dirname(fileURLToPath(import.meta.url));

  const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  };

  // 只代理桌面用到的接口，设置与开发者接口不会经过此服务暴露。
  const allowedApi = /^\/api\/(?:saves|state|news|time\/midnight|apps(?:\/[^/]+\/install)?|chats(?:\/[^/]+(?:\/read)?)?|bank(?:\/transfer)?|echo\/(?:feed|posts(?:\/[^/]+(?:\/(?:like|repost|comments))?)?|blocks\/[^/]+)|messenger\/(?:contacts(?:\/[^/]+(?:\/remove)?)?|requests(?:\/read)?|groups(?:\/[^/]+(?:\/(?:read|invite|leave)|\/members\/[^/]+\/remove)?)?)|session\/(?:start|heartbeat)|stream)$/;
  function proxyApi(req,res) {
    const upstream=http.request({hostname:'127.0.0.1',port:backendPort,path:req.url,method:req.method,headers:{'content-type':'application/json'}}, response=>{
      res.writeHead(response.statusCode,{'content-type':response.headers['content-type']??'application/json','cache-control':'no-store',...(new URL(req.url,'http://x').pathname==='/api/stream'?{'connection':'keep-alive'}:{})});
      response.pipe(res);
    });
    upstream.on('error',()=>{
      if(res.headersSent) return res.end();
      res.writeHead(503,{'content-type':'application/json; charset=utf-8'});
      res.end(JSON.stringify({error:'未连接到星网'}));
    });
    // SSE 是长连接，其余请求有超时，浏览器关闭时释放上游。
    if (!req.url.startsWith('/api/stream')) {
      const timeout = req.url.startsWith('/api/time/midnight') ? 120000 : 15000;
      upstream.setTimeout(timeout,()=>upstream.destroy());
    }
    res.on('close',()=>upstream.destroy());
    req.pipe(upstream);
  }
  return http.createServer((req, res) => {
    let url;
    try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (req.method === 'GET' && url === '/api/clock') return clockResponse(res,new URL(req.url,'http://x').search);
    if (allowedApi.test(url) && ['GET','POST'].includes(req.method)) return proxyApi(req,res);
    const file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('没有这个文件'); return; }
      res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(buf);
    });
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 5180);
  createDesktopServer().listen(port, '127.0.0.1', () => console.log(`桌面已开：http://127.0.0.1:${port}`));
}
