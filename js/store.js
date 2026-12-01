// Усі дані зберігаються в localStorage браузера.
const Store = (() => {
  const KEY = 'planner.v1';
  const listeners = new Set();
  let state = load();

  function empty() { return { tasks: [], notes: [] }; }

  function valid(s) { return s && Array.isArray(s.tasks) && Array.isArray(s.notes); }

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (valid(s)) return s;
    } catch { /* пошкоджені дані — починаємо з нуля */ }
    return empty();
  }

  function emit() { listeners.forEach(fn => fn(state)); }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(state));
    emit();
  }

  // Синхронізація між відкритими вкладками/вікнами
  window.addEventListener('storage', e => {
    if (e.key === KEY) { state = load(); emit(); }
  });

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const now = () => new Date().toISOString();
  const findIdx = (list, id) => list.findIndex(x => x.id === id);

  return {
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
        done: false,
        doneAt: null,
        createdAt: now(),
      };
      state.tasks.push(t);
      save();
      return t;
    },
    updateTask(id, patch) {
      const i = findIdx(state.tasks, id);
      if (i < 0) return;
      state.tasks[i] = { ...state.tasks[i], ...patch };
      save();
    },
    toggleTask(id) {
      const t = state.tasks.find(x => x.id === id);
      if (!t) return;
      this.updateTask(id, { done: !t.done, doneAt: t.done ? null : now() });
    },
    removeTask(id) {
      state.tasks = state.tasks.filter(x => x.id !== id);
      save();
    },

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
    removeNote(id) {
      state.notes = state.notes.filter(x => x.id !== id);
      save();
    },

    // ----- імпорт / експорт -----
    exportJSON() { return JSON.stringify(state, null, 2); },
    importJSON(text) {
      const s = JSON.parse(text);
      if (!valid(s)) throw new Error('Невірний формат файлу');
      state = s;
      save();
    },
  };
})();
