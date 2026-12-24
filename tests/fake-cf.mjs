// Minimal D1 / ASSETS / AI fakes over node:sqlite for testing the Worker.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql, params = []) => ({
    bind: (...p) => stmt(sql, p),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => db.prepare(sql).run(...params),
    _exec: () => db.prepare(sql).run(...params),
  });
  return { raw: db, prepare: sql => stmt(sql), batch: async list => { db.exec('BEGIN'); try { list.forEach(s => s._exec()); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return []; } };
}
export function fakeEnv(aiResponse) {
  return {
    DB: fakeD1(),
    ASSETS: { fetch: async req => new Response('asset:' + new URL(req.url).pathname) },
    AI: { calls: [], async run(model, input) { this.calls.push({ model, input }); if (aiResponse instanceof Error) throw aiResponse; return { response: aiResponse }; } },
  };
}
