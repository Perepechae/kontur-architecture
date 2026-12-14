import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const values = new Map();
for (let index = 2; index < process.argv.length; index += 2) {
  const key = process.argv[index];
  const value = process.argv[index + 1];
  if (!['--dir', '--port', '--host', '--base'].includes(key) || !value) {
    throw new Error('Usage: node scripts/serve.mjs [--dir _site] [--port 4173] [--host 127.0.0.1] [--base /kontur-architecture/]');
  }
  values.set(key, value);
}
const directory = path.resolve(projectRoot, values.get('--dir') ?? '_site');
const port = Number(values.get('--port') ?? 4173);
const host = values.get('--host') ?? '127.0.0.1';
const requestedBase = values.get('--base') ?? '/';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be an integer from 1 to 65535.');
if (!requestedBase.startsWith('/') || /[?#\\]|\.\./.test(requestedBase)) throw new Error('Base must be a URL directory path.');
const base = `${requestedBase.replace(/\/+$/, '')}/`;
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

async function sendFile(response, file, method, statusCode = 200) {
  const metadata = await stat(file);
  if (!metadata.isFile()) throw new Error('Not a file.');
  response.writeHead(statusCode, {
    'Content-Type': contentTypes[path.extname(file)] ?? 'application/octet-stream',
    'Content-Length': metadata.size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (method === 'HEAD') response.end();
  else createReadStream(file).on('error', () => response.destroy()).pipe(response);
}

const server = http.createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end('Method not allowed');
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { response.writeHead(400); response.end('Bad URL'); return; }
  if (pathname === base.slice(0, -1) && base !== '/') {
    response.writeHead(308, { Location: base }); response.end(); return;
  }
  if (!pathname.startsWith(base)) {
    response.writeHead(404); response.end('Not found'); return;
  }
  const relative = pathname.slice(base.length) || 'index.html';
  const segments = relative.split('/');
  if (segments.some((segment) => segment.startsWith('.') || segment.includes('\\') || segment.includes('\0'))) {
    response.writeHead(404); response.end('Not found'); return;
  }
  const file = path.resolve(directory, relative);
  if (file !== directory && !file.startsWith(`${directory}${path.sep}`)) {
    response.writeHead(404); response.end('Not found'); return;
  }
  try { await sendFile(response, file, request.method); }
  catch {
    try { await sendFile(response, path.join(directory, '404.html'), request.method, 404); }
    catch { response.writeHead(404); response.end('Not found'); }
  }
});

server.listen(port, host, () => console.log(`KONTUR: http://${host}:${port}${base} (${path.relative(projectRoot, directory) || '.'})`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
