import { createReadStream, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createAssistant } from './assistant.js';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function serveFile(req, res, pathname) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    return json(res, 405, { error: 'method_not_allowed' });
  }

  const navigation = !extname(pathname) && req.headers.accept?.includes('text/html');
  const file = pathname === '/' || navigation ? 'index.html' : pathname.slice(1);
  const type = types[extname(file)];
  if (!type) return json(res, 404, { error: 'not_found' });

  const path = join(dist, file);
  const info = await stat(path);
  if (!info.isFile()) return json(res, 404, { error: 'not_found' });

  const headers = {
    'Content-Type': type,
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
  };
  let range;
  if (type === 'video/mp4') {
    headers['Accept-Ranges'] = 'bytes';
    const match = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
      if (start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
        return res.end();
      }
      range = { start, end };
      headers['Content-Length'] = end - start + 1;
      headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    }
  }
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(path, range), res);
}

function start() {
  const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
  const port = Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Set PORT in .env to the assigned DCISM port.');
  }
  const host = env.HOST || '127.0.0.1';
  const assistant = createAssistant(env);
  const mode = env.ASSISTANT_MODE ?? 'mock';
  if (!readFileSync(join(dist, 'index.html')).length) throw new Error('dist/index.html is empty.');
  if (process.argv.includes('--check')) return;

  const server = createServer({ requestTimeout: 15_000 }, async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    let pathname;
    try {
      pathname = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      return json(res, 400, { error: 'invalid_path' });
    }
    if (!pathname.startsWith('/') || /[\\\0]/.test(pathname) || pathname.split('/').some((part) => part.startsWith('.'))) {
      return json(res, 400, { error: 'invalid_path' });
    }

    try {
      if (pathname === '/api/assistant') return await assistant(req, res);
      if (pathname === '/api/health' && req.method === 'GET') {
        return json(res, 200, { status: 'ok', assistant: mode });
      }
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        return json(res, 404, { error: 'not_found' });
      }
      await serveFile(req, res, pathname);
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy();
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        return json(res, 404, { error: 'not_found' });
      }
      json(res, 500, { error: 'server_error' });
    }
  });

  server.listen(port, host, () => console.log(`Unya na listening on ${host}:${port} (${mode})`));
}

start();
