// Сервер синхронізації Planner.
//
// Сервер нічого не знає про вміст: клієнти шифрують дані кодом синхронізації,
// а сюди надсилають лише ідентифікатор групи (хеш коду) і зашифрований блоб.
//
//   GET /v1/sync/<id>   -> { version, data }        (data = null, якщо ще порожньо)
//   PUT /v1/sync/<id>   <- { base, data }           -> { version }
//                       409 -> { version, data }    якщо хтось записав раніше (base застарів)
import { DurableObject } from 'cloudflare:workers';

const MAX_BODY = 2 * 1024 * 1024;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

// Одна група синхронізації = один Durable Object. Запити до нього виконуються по черзі,
// тож перевірка версії й запис атомарні.
export class SyncGroup extends DurableObject {
  async fetch(request) {
    const store = this.ctx.storage;
    if (request.method === 'GET') {
      const [version, data] = await Promise.all([store.get('version'), store.get('data')]);
      return json({ version: version || 0, data: data ?? null });
    }
    if (request.method === 'PUT') {
      const text = await request.text();
      if (text.length > MAX_BODY) return json({ error: 'too large' }, 413);
      let body;
      try { body = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }
      if (typeof body.data !== 'string' || !Number.isInteger(body.base)) return json({ error: 'bad request' }, 400);
      const version = (await store.get('version')) || 0;
      if (body.base !== version) return json({ version, data: (await store.get('data')) ?? null }, 409);
      await store.put({ version: version + 1, data: body.data, updated: Date.now() });
      return json({ version: version + 1 });
    }
    return json({ error: 'method not allowed' }, 405);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    if (url.pathname === '/') return json({ service: 'planner-sync', ok: true });
    const m = url.pathname.match(/^\/v1\/sync\/([0-9a-f]{64})$/);
    if (!m) return json({ error: 'not found' }, 404);
    const stub = env.SYNC.get(env.SYNC.idFromName(m[1]));
    return stub.fetch(request);
  },
};
