// npm run web: the browser copy of ConstraintIQ on this computer, with the proxy the Europe page needs.
// Open http://localhost:8787 in Chrome (or any browser). Port: PORT, default 8787. Extra pages allowed to use
// the proxy: BMW_ORIGINS (comma-separated). Listens on this computer only.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

import {ranged} from '../worker/films.mjs';

const require = createRequire(import.meta.url);
const {handle} = require('../proxy.js');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const TYPES = {'.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json', '.js': 'text/javascript'};
const PORT = +process.env.PORT || 8787;

export function server() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/proxy/')) {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const r = await handle(new Request(url, {method: req.method, headers: req.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(chunks)}), {origins: process.env.BMW_ORIGINS});
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
      // /grid-map and /wind-week are .html files, as Cloudflare serves them
      const file = path.join(ROOT, /^\/[\w-]+$/.test(rel) ? rel + '.html' : rel);
      if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      const head = {'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache'};
      if (path.extname(file) === '.mp4') {
        const r = await ranged(new Request(url, {method: req.method, headers: req.headers}), new Response(body, {headers: head}));
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      res.writeHead(200, head);
      res.end(body);
    } catch (e) {
      res.writeHead(e.code === 'ENOENT' || e.code === 'EISDIR' ? 404 : 500, {'content-type': 'text/plain'}).end(e.code === 'ENOENT' ? 'Not found' : 'Error');
      if (e.code !== 'ENOENT') console.error(e);
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server().listen(PORT, '127.0.0.1', () => console.log(`ConstraintIQ in your browser: http://localhost:${PORT}  (Ctrl+C to stop)`));
}
