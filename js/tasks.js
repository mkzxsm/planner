// Розділ «Завдання» + спільний редактор завдання (використовується і в календарі)
const PRIORITIES = [
  { v: 0, label: 'Низький' },
  { v: 1, label: 'Середній' },
  { v: 2, label: 'Високий' },
];

// Нагадування: за скільки хвилин до терміну (null — без нагадування)
const REMINDERS = [
  { v: '', label: 'Без нагадування', short: 'Без нагад.' },
  { v: 0, label: 'В момент терміну', short: 'Вчасно' },
  { v: 5, label: 'За 5 хвилин', short: 'За 5 хв' },
  { v: 15, label: 'За 15 хвилин', short: 'За 15 хв' },
  { v: 30, label: 'За 30 хвилин', short: 'За 30 хв' },
  { v: 60, label: 'За 1 годину', short: 'За 1 год' },
  { v: 180, label: 'За 3 години', short: 'За 3 год' },
  { v: 1440, label: 'За 1 день', short: 'За 1 день' },
];
const reminderOptions = (selected, key = 'label') => REMINDERS.map(r =>
  `<option value="${r.v}" ${String(r.v) === String(selected ?? '') ? 'selected' : ''}>${r[key]}</option>`).join('');

const TaskEditor = {
  open(task, defaults = {}) {
    const t = task || { title: '', desc: '', due: defaults.due || '', time: '', priority: 1, remind: null };
    const isNew = !task;
    U.modal(`
      <h2>${isNew ? 'Нове завдання' : 'Редагувати завдання'}</h2>
      <label>Назва<input name="title" value="${U.esc(t.title)}" autocomplete="off"></label>
      <label>Опис<textarea name="desc" rows="4">${U.esc(t.desc)}</textarea></label>
      <div class="row">
        <label>Термін<input type="date" name="due" value="${t.due || ''}"></label>
        <label>Час<input type="time" name="time" value="${t.time || ''}"></label>
      </div>
      <div class="row">
        <label>Пріоритет<select name="priority">
          ${PRIORITIES.map(p => `<option value="${p.v}" ${p.v === t.priority ? 'selected' : ''}>${p.label}</option>`).join('')}
        </select></label>
        <label>Нагадування<select name="remind">${reminderOptions(t.remind)}</select></label>
      </div>
      <div class="hint" hidden></div>
      <div class="actions">
        ${isNew ? '' : '<button class="danger" data-act="del">Видалити</button>'}
        <span class="spacer"></span>
        <button class="ghost" data-act="cancel">Скасувати</button>
        <button data-act="save">Зберегти</button>
      </div>`,
    (m, close) => {
      const f = name => m.querySelector(`[name="${name}"]`);
      // На телефоні не відкриваємо клавіатуру, коли завдання лише переглядають
      if (isNew || !matchMedia('(hover: none)').matches) f('title').focus();
      const hint = m.querySelector('.hint');
      const updateHint = () => {
        const r = f('remind').value;
        hint.hidden = r === '' || (f('due').value && f('time').value);
        hint.textContent = !f('due').value
          ? 'Щоб нагадування спрацювало, вкажіть термін.'
          : 'Час не вказано — нагадаю відносно 9:00.';
      };
      ['remind', 'due', 'time'].forEach(n => f(n).addEventListener('input', updateHint));
      updateHint();
      const save = () => {
        const data = {
          title: f('title').value.trim(),
          desc: f('desc').value,
          due: f('due').value || null,
          time: f('time').value || null,
          priority: Number(f('priority').value),
          remind: f('remind').value === '' ? null : Number(f('remind').value),
        };
        if (!data.title) { f('title').focus(); return; }
        isNew ? Store.addTask(data) : Store.updateTask(task.id, data);
        close();
      };
      m.addEventListener('click', e => {
        const act = e.target.dataset.act;
        if (act === 'save') save();
        if (act === 'cancel') close();
        if (act === 'del' && confirm('Видалити завдання?')) { Store.removeTask(task.id); close(); }
      });
      m.addEventListener('keydown', e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.target.tagName === 'INPUT')) { e.preventDefault(); save(); }
      });
    });
  },
};

function taskSort(a, b) {
  if (a.done !== b.done) return a.done ? 1 : -1;
  if (a.done) return (b.doneAt || '').localeCompare(a.doneAt || '');
  if (a.due !== b.due) {
    if (!a.due) return 1;
    if (!b.due) return -1;
    return a.due.localeCompare(b.due);
  }
  if ((a.time || '') !== (b.time || '')) return (a.time || '99').localeCompare(b.time || '99');
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.createdAt.localeCompare(b.createdAt);
}

function taskItemHTML(t) {
  let dueCls = '';
  if (t.due && !t.done) {
    if (U.isOverdue(t)) dueCls = 'overdue';
    else if (t.due === U.today()) dueCls = 'today';
  }
  return `
    <li class="task p${t.priority} ${t.done ? 'done' : ''}" data-id="${t.id}">
      <button class="check" data-act="toggle" title="${t.done ? 'Повернути' : 'Виконано'}"></button>
      <div class="task-body" data-act="edit">
        <div class="task-title">${U.esc(t.title)}</div>
        ${t.desc ? `<div class="task-desc">${U.esc(t.desc.split('\n')[0])}</div>` : ''}
      </div>
      ${t.due ? `<span class="due ${dueCls}">${t.remind != null && !t.done ? '<span class="bell" title="Нагадування увімкнено">🔔</span>' : ''}${U.fmtDue(t.due)}${t.time ? ' · ' + t.time : ''}</span>` : ''}
      <button class="icon" data-act="del" title="Видалити">✕</button>
    </li>`;
}

// Обробка кліків у будь-якому списку завдань
function bindTaskList(ul) {
  ul.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (!act || !id) return;
    if (act === 'toggle') Store.toggleTask(id);
    if (act === 'edit') TaskEditor.open(Store.get().tasks.find(t => t.id === id));
    if (act === 'del' && confirm('Видалити завдання?')) Store.removeTask(id);
  });
}

(() => {
  const FILTERS = [
    ['active', 'Активні'],
    ['today', 'Сьогодні'],
    ['week', '7 днів'],
    ['overdue', 'Прострочені'],
    ['done', 'Виконані'],
    ['all', 'Всі'],
  ];
  let filter = 'active';
  let lastRemind = '';  // запам'ятовуємо останній вибір нагадування
  let query = '';
  let el;

  function matches(t, f = filter, q = query) {
    const today = U.today();
    if (q && !(t.title + ' ' + t.desc).toLowerCase().includes(q)) return false;
    switch (f) {
      case 'active': return !t.done;
      case 'today': return !t.done && !!t.due && t.due <= today;
      case 'week': return !t.done && !!t.due && t.due <= U.addDays(today, 7);
      case 'overdue': return U.isOverdue(t);
      case 'done': return t.done;
      default: return true;
    }
  }

  function refresh() {
    const tasks = Store.get().tasks;
    el.querySelectorAll('.chip').forEach(c => {
      c.classList.toggle('active', c.dataset.f === filter);
      c.querySelector('small').textContent = tasks.filter(t => matches(t, c.dataset.f, '')).length;
    });
    const list = tasks.filter(t => matches(t)).sort(taskSort);
    el.querySelector('.task-list').innerHTML = list.length
      ? list.map(taskItemHTML).join('')
      : `<li class="empty">${query ? 'Нічого не знайдено' : 'Завдань немає'}</li>`;
  }

  function render(root) {
    el = root;
    el.innerHTML = `
      <h1>Завдання</h1>
      <form class="quick-add card">
        <input name="title" placeholder="Нове завдання…" autocomplete="off">
        <label class="qa-field"><span>Дата</span><input type="date" name="due" title="Термін"></label>
        <label class="qa-field"><span>Час</span><input type="time" name="time" title="Час (необов'язково)"></label>
        <select name="remind" title="Нагадування">${reminderOptions(lastRemind, 'short')}</select>
        <select name="priority" title="Пріоритет">
          ${PRIORITIES.map(p => `<option value="${p.v}" ${p.v === 1 ? 'selected' : ''}>${p.label}</option>`).join('')}
        </select>
        <button>Додати</button>
      </form>
      <div class="toolbar">
        <div class="chips">
          ${FILTERS.map(([f, l]) => `<button class="chip" data-f="${f}">${l} <small></small></button>`).join('')}
        </div>
        <input type="search" class="search" placeholder="Пошук…" value="${U.esc(query)}">
      </div>
      <ul class="task-list"></ul>`;

    const form = el.querySelector('.quick-add');
    form.addEventListener('submit', e => {
      e.preventDefault();
      const title = form.title.value.trim();
      if (!title) return;
      const time = form.time.value;
      lastRemind = form.remind.value;
      // Час чи нагадування без дати не мають сенсу — тоді вважаємо, що це на сьогодні
      const due = form.due.value || (time || lastRemind !== '' ? U.today() : '');
      Store.addTask({ title, due, time, priority: form.priority.value, remind: lastRemind });
      form.title.value = '';
      form.time.value = '';
      form.title.focus();
    });
    el.querySelector('.chips').addEventListener('click', e => {
      const c = e.target.closest('.chip');
      if (c) { filter = c.dataset.f; refresh(); }
    });
    el.querySelector('.search').addEventListener('input', e => {
      query = e.target.value.trim().toLowerCase();
      refresh();
    });
    bindTaskList(el.querySelector('.task-list'));
    refresh();
    if (!matchMedia('(hover: none)').matches) form.title.focus();  // на телефоні не відкриваємо клавіатуру даремно
  }

  Views.tasks = { title: 'Завдання', render, refresh };
})();
