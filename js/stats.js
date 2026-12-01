// Розділ «Статистика»: кільцева діаграма виконання + активність за 14 днів
(() => {
  let el;
  let period = 'all';
  const PERIODS = [['all', 'Весь час'], ['week', 'Цей тиждень'], ['month', 'Цей місяць']];
  // Палітра перевірена на контраст і дальтонізм для темного фону
  const SEG = [
    { key: 'done', label: 'Виконано', color: '#16a34a' },
    { key: 'active', label: 'В процесі', color: '#3b82f6' },
    { key: 'overdue', label: 'Прострочено', color: '#ef4444' },
  ];

  function range() {
    const today = U.today();
    if (period === 'week') {
      const offset = (U.parse(today).getDay() + 6) % 7;
      const from = U.addDays(today, -offset);
      return [from, U.addDays(from, 6)];
    }
    if (period === 'month') {
      const d = U.parse(today);
      return [U.iso(new Date(d.getFullYear(), d.getMonth(), 1)), U.iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
    }
    return null;
  }

  function counts() {
    const r = range();
    const tasks = Store.get().tasks.filter(t => !r || (t.due && t.due >= r[0] && t.due <= r[1]));
    const c = { done: 0, active: 0, overdue: 0, total: tasks.length };
    for (const t of tasks) c[t.done ? 'done' : U.isOverdue(t) ? 'overdue' : 'active']++;
    return c;
  }

  function donutHTML(c) {
    const R = 70, W = 18, C = 2 * Math.PI * R;
    const pct = c.total ? Math.round(c.done / c.total * 100) : 0;
    const parts = SEG.filter(s => c[s.key] > 0);
    const gap = parts.length > 1 ? 3 : 0;
    let offset = 0;
    const arcs = parts.map(s => {
      const len = c[s.key] / c.total * C;
      const share = Math.round(c[s.key] / c.total * 100);
      const arc = `<circle class="seg" r="${R}" cx="90" cy="90" fill="none" stroke="${s.color}" stroke-width="${W}"
        stroke-dasharray="${Math.max(len - gap, 0.5)} ${C}" stroke-dashoffset="${-offset}"
        data-tip="${s.label}: ${c[s.key]} (${share}%)"></circle>`;
      offset += len;
      return arc;
    }).join('');
    return `
      <svg viewBox="0 0 180 180" class="donut" role="img" aria-label="Виконано ${pct}%">
        <circle r="${R}" cx="90" cy="90" fill="none" stroke="var(--panel2)" stroke-width="${W}"></circle>
        <g transform="rotate(-90 90 90)">${arcs}</g>
        <text x="90" y="88" class="donut-pct">${pct}%</text>
        <text x="90" y="110" class="donut-sub">виконано</text>
      </svg>`;
  }

  function legendHTML(c) {
    return `<table class="legend">${SEG.map(s => `
      <tr>
        <td><span class="swatch" style="background:${s.color}"></span>${s.label}</td>
        <td class="num">${c[s.key]}</td>
        <td class="num muted">${c.total ? Math.round(c[s.key] / c.total * 100) : 0}%</td>
      </tr>`).join('')}
      <tr class="total"><td>Всього</td><td class="num">${c.total}</td><td></td></tr>
    </table>`;
  }

  function barsHTML() {
    const days = 14;
    const today = U.today();
    const from = U.addDays(today, -(days - 1));
    const per = {};
    for (const t of Store.get().tasks) {
      if (!t.done || !t.doneAt) continue;
      const d = U.iso(new Date(t.doneAt));
      if (d >= from) per[d] = (per[d] || 0) + 1;
    }
    const max = Math.max(1, ...Object.values(per));
    let cols = '';
    for (let i = 0; i < days; i++) {
      const d = U.addDays(from, i);
      const n = per[d] || 0;
      cols += `
        <div class="bar-col ${d === today ? 'today' : ''}" data-tip="${U.fmtDue(d)}: виконано ${n}">
          <div class="bar-area">${n ? `<div class="bar" style="height:${n / max * 100}%"></div>` : ''}</div>
          <span>${U.parse(d).getDate()}</span>
        </div>`;
    }
    const total = Object.values(per).reduce((a, b) => a + b, 0);
    return `
      <h2>Виконано за 14 днів <span class="muted">· ${total}</span></h2>
      <div class="bars">${cols}</div>`;
  }

  function refresh() {
    const c = counts();
    el.querySelectorAll('.chip').forEach(ch => ch.classList.toggle('active', ch.dataset.p === period));
    el.querySelector('.stat-tiles').innerHTML = [
      ['Всього', c.total], ['Виконано', c.done], ['В процесі', c.active], ['Прострочено', c.overdue],
    ].map(([l, v]) => `<div class="tile card"><div class="tile-v">${v}</div><div class="tile-l">${l}</div></div>`).join('');
    el.querySelector('.donut-box').innerHTML = c.total
      ? donutHTML(c) + legendHTML(c)
      : '<div class="empty">За цей період завдань немає</div>';
    el.querySelector('.bars-box').innerHTML = barsHTML();
  }

  function render(root) {
    el = root;
    el.innerHTML = `
      <div class="cal-head">
        <h1>Статистика</h1>
        <div class="chips">${PERIODS.map(([p, l]) => `<button class="chip" data-p="${p}">${l}</button>`).join('')}</div>
      </div>
      <div class="stat-tiles"></div>
      <div class="stats-grid">
        <div class="card donut-box"></div>
        <div class="card bars-box"></div>
      </div>
      <div class="tooltip" hidden></div>`;
    el.querySelector('.chips').addEventListener('click', e => {
      if (e.target.dataset.p) { period = e.target.dataset.p; refresh(); }
    });
    const tip = el.querySelector('.tooltip');
    const grid = el.querySelector('.stats-grid');
    grid.addEventListener('mousemove', e => {
      const t = e.target.closest('[data-tip]');
      if (!t) { tip.hidden = true; return; }
      tip.hidden = false;
      tip.textContent = t.dataset.tip;
      tip.style.left = e.clientX + 12 + 'px';
      tip.style.top = e.clientY + 12 + 'px';
    });
    grid.addEventListener('mouseleave', () => { tip.hidden = true; });
    refresh();
  }

  Views.stats = { title: 'Статистика', render, refresh };
})();
