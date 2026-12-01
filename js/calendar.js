// Розділ «Календар»: місячна сітка + панель вибраного дня
(() => {
  let el;
  const t0 = new Date();
  let year = t0.getFullYear();
  let month = t0.getMonth();
  let selected = U.today();

  function byDate() {
    const map = {};
    for (const t of Store.get().tasks) {
      if (t.due) (map[t.due] ||= []).push(t);
    }
    for (const k in map) map[k].sort(taskSort);
    return map;
  }

  function gridHTML(map) {
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7; // понеділок — перший день
    const start = U.addDays(U.iso(first), -offset);
    const today = U.today();
    let cells = U.WEEKDAYS.map(d => `<div class="cal-wd">${d}</div>`).join('');
    for (let i = 0; i < 42; i++) {
      const iso = U.addDays(start, i);
      const d = U.parse(iso);
      const list = map[iso] || [];
      const cls = [
        'cal-cell',
        d.getMonth() !== month && 'other',
        iso === today && 'today',
        iso === selected && 'selected',
        d.getDay() === 0 || d.getDay() === 6 ? 'weekend' : '',
      ].filter(Boolean).join(' ');
      const chips = list.slice(0, 3).map(t =>
        `<div class="cal-chip ${t.done ? 'done' : U.isOverdue(t) ? 'overdue' : ''} p${t.priority}">${U.esc(t.title)}</div>`).join('');
      const more = list.length > 3 ? `<div class="cal-more">ще ${list.length - 3}</div>` : '';
      cells += `<div class="${cls}" data-date="${iso}"><div class="cal-num">${d.getDate()}</div>${chips}${more}</div>`;
    }
    return cells;
  }

  function panelHTML(map) {
    const list = map[selected] || [];
    const d = U.parse(selected);
    const wd = ['Неділя', 'Понеділок', 'Вівторок', 'Середа', 'Четвер', "П'ятниця", 'Субота'][d.getDay()];
    return `
      <h2>${U.fmtDue(selected)}<span class="muted"> · ${wd}${U.fmtDue(selected) !== U.fmtDate(selected) ? ', ' + U.fmtDate(selected) : ''}</span></h2>
      <form class="day-add">
        <input name="title" placeholder="Додати на цей день…" autocomplete="off">
      </form>
      <ul class="task-list compact">${list.length ? list.map(taskItemHTML).join('') : '<li class="empty">Немає завдань</li>'}</ul>`;
  }

  function refresh() {
    const map = byDate();
    el.querySelector('.cal-title').textContent = `${U.MONTHS[month]} ${year}`;
    el.querySelector('.cal-grid').innerHTML = gridHTML(map);
    const panel = el.querySelector('.day-panel');
    const hadFocus = document.activeElement?.name === 'title' && panel.contains(document.activeElement);
    panel.innerHTML = panelHTML(map);
    if (hadFocus) panel.querySelector('input[name="title"]').focus();
  }

  function go(delta) {
    month += delta;
    if (month < 0) { month = 11; year--; }
    if (month > 11) { month = 0; year++; }
    refresh();
  }

  function render(root) {
    el = root;
    el.innerHTML = `
      <div class="cal-head">
        <h1 class="cal-title"></h1>
        <div class="cal-nav">
          <button class="ghost" data-nav="-1" title="Попередній місяць">‹</button>
          <button class="ghost" data-nav="0">Сьогодні</button>
          <button class="ghost" data-nav="1" title="Наступний місяць">›</button>
        </div>
      </div>
      <div class="cal-wrap">
        <div class="cal-grid"></div>
        <aside class="day-panel card"></aside>
      </div>`;

    el.querySelector('.cal-nav').addEventListener('click', e => {
      const n = e.target.dataset.nav;
      if (n === undefined) return;
      if (n === '0') {
        const now = new Date();
        year = now.getFullYear(); month = now.getMonth(); selected = U.today();
        refresh();
      } else go(Number(n));
    });

    const grid = el.querySelector('.cal-grid');
    grid.addEventListener('click', e => {
      const cell = e.target.closest('.cal-cell');
      if (!cell) return;
      selected = cell.dataset.date;
      const d = U.parse(selected);
      if (d.getMonth() !== month) { year = d.getFullYear(); month = d.getMonth(); }
      refresh();
    });
    grid.addEventListener('dblclick', e => {
      const cell = e.target.closest('.cal-cell');
      if (cell) TaskEditor.open(null, { due: cell.dataset.date });
    });

    const panel = el.querySelector('.day-panel');
    panel.addEventListener('submit', e => {
      e.preventDefault();
      const input = e.target.title;
      const title = input.value.trim();
      if (title) Store.addTask({ title, due: selected });
    });
    bindTaskList(panel);
    refresh();
  }

  Views.calendar = { title: 'Календар', render, refresh };
})();
