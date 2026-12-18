'use strict';
/**
 * Local HTTP Test Server wrapping gas/Code.gs doPost & serving static SPA + hybrid content (Section 13)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { fixture } = require('./load');

const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

function startServer(opts = {}) {
  const env = opts.env || fixture(opts);
  const fetchedUrls = [];
  let failNextFn = null;

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'POST' && urlPath === '/exec') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          if (failNextFn && parsed.fn === failNextFn) {
            failNextFn = null;
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, msg: 'فشل شبكة محاكى' }));
            return;
          }
        } catch {}
        const out = env.context.doPost({ postData: { contents: body } }).getContent();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(out);
      });
      return;
    }

    if (req.method === 'POST' && urlPath === '/clock') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const p = JSON.parse(body || '{}');
        if (p.set) env.clock.set(p.set);
        if (p.add) env.clock.add(p.add);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ now: env.clock.get() }));
      });
      return;
    }

    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    fetchedUrls.push(rel);
    const full = path.resolve(ROOT, rel);
    if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = path.extname(full);
    let data = fs.readFileSync(full);
    if (rel === 'index.html') {
      data = Buffer.from(data.toString('utf8').replace("const API_URL = '';", "const API_URL = '/exec';"), 'utf8');
    }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });

  return new Promise(resolve => {
    server.listen(opts.port || 0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        env,
        url: `http://127.0.0.1:${addr.port}`,
        fetchedUrls,
        setFailNextFn: fn => { failNextFn = fn; },
        close: () => new Promise(r => server.close(r))
      });
    });
  });
}

if (require.main === module) {
  startServer({ port: 8787 }).then(s => console.log('Test server running at', s.url));
}

module.exports = { startServer };
