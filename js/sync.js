// Синхронізація між пристроями за кодом.
//
// Код (20 випадкових символів) — єдиний «ключ» до даних. З нього виводяться:
//   • ідентифікатор групи на сервері  = SHA-256("planner/id/"  + код)
//   • ключ шифрування AES-GCM         = SHA-256("planner/key/" + код)
// Сервер бачить лише ідентифікатор і зашифрований блоб — прочитати дані не може.
//
// Злиття: для кожного завдання/нотатки перемагає версія з новішим updatedAt;
// видалення зберігаються як «надгробки» (deleted) і теж синхронізуються.
const Sync = (() => {
  const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: без I, L, O, U
  const CODE_LEN = 20;
  const DEBOUNCE_MS = 2000;
  const INTERVAL_MS = 60_000;

  let busy = false;
  let again = false;
  let timer = null;
  let status = { state: 'off' };  // off | syncing | ok | error | offline
  const listeners = new Set();
  const keyCache = new Map();

  // ---------- код ----------
  function normalizeCode(s) {
    return String(s || '').toUpperCase()
      .replace(/O/g, '0').replace(/[IL]/g, '1')
      .replace(/[^0-9A-Z]/g, '');
  }
  function isValidCode(s) {
    const c = normalizeCode(s);
    return c.length === CODE_LEN && [...c].every(ch => ALPHABET.includes(ch));
  }
  function formatCode(c) { return normalizeCode(c).match(/.{1,5}/g)?.join('-') || ''; }
  function generateCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(CODE_LEN));
    return [...bytes].map(b => ALPHABET[b & 31]).join('');
  }

  // ---------- криптографія ----------
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const sha256 = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  const b64 = b => btoa(String.fromCharCode(...b));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function keysFor(code) {
    if (!keyCache.has(code)) {
      const id = hex(await sha256('planner/id/' + code));
      const key = await crypto.subtle.importKey('raw', await sha256('planner/key/' + code), 'AES-GCM', false, ['encrypt', 'decrypt']);
      keyCache.set(code, { id, key });
    }
    return keyCache.get(code);
  }

  async function encrypt(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
    // btoa не любить дуже довгі аргументи — кодуємо шматками
    let s = '';
    for (let i = 0; i < ct.length; i += 0x8000) s += String.fromCharCode(...ct.subarray(i, i + 0x8000));
    return `v1.${b64(iv)}.${btoa(s)}`;
  }

  async function decrypt(key, text) {
    const [v, iv, ct] = text.split('.');
    if (v !== 'v1') throw new Error('Невідомий формат даних на сервері');
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
      return JSON.parse(dec.decode(plain));
    } catch {
      throw new Error('Не вдалося розшифрувати дані — перевірте код синхронізації');
    }
  }

  // ---------- злиття ----------
  const newer = (a, b) => a.updatedAt > b.updatedAt
    || (a.updatedAt === b.updatedAt && JSON.stringify(a) > JSON.stringify(b));  // детерміновано на всіх пристроях

  function mergeDeleted(a = {}, b = {}) {
    const out = { ...a };
    for (const id in b) if (!out[id] || b[id] > out[id]) out[id] = b[id];
    return out;
  }

  function mergeList(a = [], b = [], deleted) {
    const byId = new Map();
    for (const x of [...a, ...b]) {
      const cur = byId.get(x.id);
      if (!cur || newer(x, cur)) byId.set(x.id, x);
    }
    return [...byId.values()]
      .filter(x => !(deleted[x.id] && deleted[x.id] >= x.updatedAt))  // видалене пізніше за останню правку
      .sort((p, q) => (p.id < q.id ? -1 : 1));
  }

  function merge(a, b) {
    const deleted = mergeDeleted(a.deleted, b.deleted);
    return { tasks: mergeList(a.tasks, b.tasks, deleted), notes: mergeList(a.notes, b.notes, deleted), deleted };
  }

  function canon(p) {
    const sortById = l => [...(l || [])].sort((x, y) => (x.id < y.id ? -1 : 1));
    const del = Object.fromEntries(Object.entries(p.deleted || {}).sort());
    return JSON.stringify({ t: sortById(p.tasks), n: sortById(p.notes), d: del });
  }

  // ---------- мережа ----------
  function config() {
    const d = Store.device();
    if (!d.syncCode) return null;
    const server = (d.syncServer || window.PLANNER_CONFIG?.syncServer || '').replace(/\/+$/, '');
    return { code: d.syncCode, server };
  }

  async function api(server, id, method, body) {
    const res = await fetch(`${server}/v1/sync/${id}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (res.status !== 200 && res.status !== 409) throw new Error(`Сервер відповів ${res.status}`);
    return { status: res.status, body: await res.json() };
  }

  function setStatus(s) {
    status = s;
    listeners.forEach(fn => fn(status));
  }

  async function syncNow() {
    const c = config();
    if (!c) { setStatus({ state: 'off' }); return; }
    if (!c.server) { setStatus({ state: 'error', error: 'Не вказано адресу сервера синхронізації' }); return; }
    if (busy) { again = true; return; }
    busy = true;
    setStatus({ ...status, state: 'syncing' });
    try {
      const { id, key } = await keysFor(c.code);
      let remote = (await api(c.server, id, 'GET')).body;
      for (let attempt = 0; attempt < 5; attempt++) {
        const remoteData = remote.data ? await decrypt(key, remote.data) : null;
        const local = Store.syncedPart();
        const merged = remoteData ? merge(local, remoteData) : merge(local, {});
        if (canon(merged) !== canon(local)) Store.applySynced(merged);
        if (remoteData && canon(merged) === canon(remoteData)) break;  // на сервері вже те саме
        const res = await api(c.server, id, 'PUT', { base: remote.version, data: await encrypt(key, merged) });
        if (res.status === 200) break;
        remote = res.body;  // 409: хтось записав раніше — зливаємо ще раз з новою версією
      }
      setStatus({ state: 'ok', at: new Date() });
    } catch (e) {
      const offline = navigator.onLine === false || e instanceof TypeError;  // TypeError — fetch не дістався сервера
      setStatus({ state: offline ? 'offline' : 'error', error: e.message, at: status.at });
    } finally {
      busy = false;
      if (again) { again = false; schedule(300); }
    }
  }

  function schedule(ms = DEBOUNCE_MS) {
    if (!config()) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, ms);
  }

  // ---------- керування ----------
  // mustExist — підключення до наявної групи: якщо під цим кодом на сервері порожньо,
  // це майже напевно помилка в коді, а не нова група
  async function enable(code, server, { mustExist = false } = {}) {
    code = normalizeCode(code);
    if (!isValidCode(code)) throw new Error('Код має містити 20 символів');
    if (mustExist) {
      const base = (server || window.PLANNER_CONFIG?.syncServer || '').replace(/\/+$/, '');
      if (!base) throw new Error('Не вказано адресу сервера синхронізації');
      let remote;
      try {
        remote = (await api(base, (await keysFor(code)).id, 'GET')).body;
      } catch (e) {
        throw new Error(e instanceof TypeError ? "Немає з'єднання з сервером. Перевірте інтернет." : e.message);
      }
      if (!remote.data) throw new Error('За цим кодом нічого не знайдено. Перевірте, чи правильно введено код.');
    }
    Store.setDevice({ syncCode: code, syncServer: server || undefined });
    await syncNow();
    if (status.state === 'error') {
      const err = status.error;
      Store.setDevice({ syncCode: undefined });
      setStatus({ state: 'off' });
      throw new Error(err);
    }
  }

  function disable() {
    Store.setDevice({ syncCode: undefined, syncServer: undefined });
    clearTimeout(timer);
    setStatus({ state: 'off' });
  }

  // ---------- запуск ----------
  Store.subscribe((_, meta) => { if (!meta.fromSync) schedule(); });
  setInterval(() => { if (config() && document.visibilityState !== 'hidden') syncNow(); }, INTERVAL_MS);
  // У фоні (вікно на ПК сховане) теж синхронізуємось, але рідше — заради нагадувань
  setInterval(() => { if (config() && document.visibilityState === 'hidden') syncNow(); }, INTERVAL_MS * 5);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(200); });
  window.addEventListener('online', () => schedule(200));
  setTimeout(() => (config() ? syncNow() : setStatus({ state: 'off' })), 500);

  return {
    status: () => status,
    onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    enabled: () => !!config(),
    code: () => config()?.code,
    server: () => config()?.server || window.PLANNER_CONFIG?.syncServer || '',
    generateCode, formatCode, normalizeCode, isValidCode,
    enable, disable, syncNow,
    _merge: merge, _canon: canon,  // для тестів
  };
})();
