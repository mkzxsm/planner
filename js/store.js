// Сховище даних.
//   ПК (planner.py)    — файл data.json через міст WebKit
//   браузер / Android  — localStorage
//
// Структура стану:
//   tasks, notes  — записи; кожен має id і updatedAt (для злиття при синхронізації)
//   deleted       — { id: коли видалено } — щоб видалення теж синхронізувались
//   device        — налаштування саме цього пристрою (код синхронізації тощо), не синхронізуються
const Store = (() => {
  const KEY = 'planner.v1';
  const bridge = window.webkit?.messageHandlers?.planner;
  const TOMBSTONE_TTL_DAYS = 90;
  const listeners = new Set();
  let state = normalize(load());

  function empty() { return { tasks: [], notes: [], deleted: {}, device: {} }; }

  function valid(s) { return s && Array.isArray(s.tasks) && Array.isArray(s.notes); }

  function normalize(s) {
    s.deleted ||= {};
    s.device ||= {};
    for (const t of s.tasks) t.updatedAt ||= t.doneAt || t.createdAt || new Date(0).toISOString();
    for (const n of s.notes) n.updatedAt ||= n.createdAt || new Date(0).toISOString();
    // Старі «надгробки» видалених записів більше не потрібні
    const cutoff = new Date(Date.now() - TOMBSTONE_TTL_DAYS * 864e5).toISOString();
    for (const id in s.deleted) if (s.deleted[id] < cutoff) delete s.deleted[id];
    return s;
  }

  function load() {
    if (bridge) return valid(window.__PLANNER_FILE__) ? window.__PLANNER_FILE__ : empty();
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (valid(s)) return s;
    } catch { /* пошкоджені дані — починаємо з нуля */ }
    return empty();
  }

  // meta.fromSync — зміну принесла синхронізація (щоб не запускати її повторно)
  function emit(meta = {}) { listeners.forEach(fn => fn(state, meta)); }

  function save(meta) {
    const text = JSON.stringify(state);
    if (bridge) bridge.postMessage(JSON.stringify({ type: 'save', data: text }));
    else localStorage.setItem(KEY, text);
    emit(meta);
  }

  // Синхронізація між відкритими вкладками/вікнами браузера
  window.addEventListener('storage', e => {
    if (e.key === KEY) { state = normalize(load()); emit({ fromSync: true }); }
  });

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const now = () => new Date().toISOString();
  const findIdx = (list, id) => list.findIndex(x => x.id === id);

  function remove(listName, id) {
    state[listName] = state[listName].filter(x => x.id !== id);
    state.deleted[id] = now();
    save();
  }

  return {
    bridge,
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    // ----- завдання -----
    addTask(data) {
      const t = {
        id: uid(),
        title: data.title.trim(),
        desc: data.desc || '',
        due: data.due || null,
        time: data.time || null,
        priority: Number(data.priority ?? 1),
        remind: data.remind == null || data.remind === '' ? null : Number(data.remind),
        done: false,
        doneAt: null,
        createdAt: now(),
        updatedAt: now(),
      };
      state.tasks.push(t);
      save();
      return t;
    },
    updateTask(id, patch) {
      const i = findIdx(state.tasks, id);
      if (i < 0) return;
      state.tasks[i] = { ...state.tasks[i], ...patch, updatedAt: now() };
      save();
    },
    toggleTask(id) {
      const t = state.tasks.find(x => x.id === id);
      if (!t) return;
      this.updateTask(id, { done: !t.done, doneAt: t.done ? null : now() });
    },
    removeTask(id) { remove('tasks', id); },

    // ----- нотатки -----
    addNote() {
      const n = { id: uid(), title: '', body: '', pinned: false, createdAt: now(), updatedAt: now() };
      state.notes.push(n);
      save();
      return n;
    },
    updateNote(id, patch) {
      const i = findIdx(state.notes, id);
      if (i < 0) return;
      state.notes[i] = { ...state.notes[i], ...patch, updatedAt: now() };
      save();
    },
    removeNote(id) { remove('notes', id); },

    // ----- налаштування пристрою (не синхронізуються) -----
    device: () => state.device,
    setDevice(patch) {
      state.device = { ...state.device, ...patch };
      for (const k in patch) if (patch[k] === undefined) delete state.device[k];
      save({ fromSync: true });
    },

    // ----- синхронізація -----
    // Частина стану, що синхронізується між пристроями
    syncedPart: () => ({ tasks: state.tasks, notes: state.notes, deleted: state.deleted }),
    applySynced(part) {
      state = normalize({ ...state, tasks: part.tasks, notes: part.notes, deleted: part.deleted });
      save({ fromSync: true });
    },

    // ----- імпорт / експорт -----
    exportJSON() {
      const { device, ...data } = state;  // код синхронізації у файл не потрапляє
      return JSON.stringify(data, null, 2);
    },
    importJSON(text) {
      const s = JSON.parse(text);
      if (!valid(s)) throw new Error('Невірний формат файлу');
      // Імпортовані записи вважаємо найсвіжішими, щоб синхронізація їх не перезаписала
      const stamp = now();
      for (const x of [...s.tasks, ...s.notes]) x.updatedAt = stamp;
      state = normalize({ ...s, device: state.device });
      save();
    },
  };
})();
