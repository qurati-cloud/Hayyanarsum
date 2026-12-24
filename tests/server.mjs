// Local full-stack server: the real Worker with a SQLite-backed D1, disk assets and a fake ai.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import worker from '../src/worker.js';
import { fakeEnv } from './fake-cf.mjs';

const root = new URL('..', import.meta.url).pathname;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json; charset=utf-8' };
const program = {
  kind: 'villa', city: 'الرياض', frontage: 20, depth: 30, storeys: 2, setbacks: { front: 3, rear: null, left: 2, right: 2 },
  floors: [
    { label: 'الطابق الأرضي', rooms: [{ type: 'majlis', name: 'مجلس رجال', w: 5, h: 6 }, { type: 'living', name: 'صالة', w: 6, h: 5 }, { type: 'kitchen', name: 'مطبخ', w: 4, h: 4 }, { type: 'toilet', name: 'دورة مياه', w: 2, h: 2 }] },
    { label: 'الطابق الأول', rooms: [{ type: 'bedroom', name: 'غرفة نوم', w: 4, h: 4 }, { type: 'bedroom', name: 'غرفة نوم', w: 4, h: 4 }, { type: 'bathroom', name: 'حمام', w: 2.5, h: 2 }] }],
  questions: ['هل تريد قبواً؟'],
};
const env = fakeEnv(program);
env.ASSETS = { fetch: async req => {
  const path = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^\/+/, '');
  try { return new Response(await readFile(join(root, path)), { headers: { 'content-type': types[extname(path)] || 'application/octet-stream' } }); }
  catch { return new Response('not found', { status: 404 }); }
} };
export const db = env.DB.raw;
const port = Number(process.env.PORT || 8787);
createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const request = new Request('http://127.0.0.1:' + port + req.url, { method: req.method, headers: { ...req.headers, 'cf-connecting-ip': '127.0.0.1' }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
  const out = await worker.fetch(request, env);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(port, () => console.log('http://127.0.0.1:' + port));
if (process.env.SETUP_KEY) { const { sha } = await import('../src/worker.js'); db.prepare("INSERT OR REPLACE INTO settings VALUES('setup_hash',?)").run(await sha(process.env.SETUP_KEY)); }
