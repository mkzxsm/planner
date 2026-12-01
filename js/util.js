// Кожен розділ реєструє себе у Views: { title, render(el), refresh() }
// render — будує розділ, refresh — оновлює його після зміни даних.
const Views = {};

const U = {
  MONTHS_GEN: ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
    'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'],
  MONTHS: ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
    'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'],
  WEEKDAYS: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'],

  pad: n => String(n).padStart(2, '0'),

  // Дати зберігаються як локальний рядок YYYY-MM-DD (без часових зон)
  iso(d) { return `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`; },
  today() { return U.iso(new Date()); },
  parse(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); },
  addDays(iso, n) { const d = U.parse(iso); d.setDate(d.getDate() + n); return U.iso(d); },
  diffDays(a, b) { return Math.round((U.parse(b) - U.parse(a)) / 864e5); },

  fmtDate(iso) {
    const d = U.parse(iso);
    const s = `${d.getDate()} ${U.MONTHS_GEN[d.getMonth()]}`;
    return d.getFullYear() === new Date().getFullYear() ? s : `${s} ${d.getFullYear()}`;
  },
  fmtDue(iso) {
    const diff = U.diffDays(U.today(), iso);
    if (diff === 0) return 'Сьогодні';
    if (diff === 1) return 'Завтра';
    if (diff === -1) return 'Вчора';
    return U.fmtDate(iso);
  },
  fmtStamp(isoStamp) {
    const d = new Date(isoStamp);
    return `${U.fmtDate(U.iso(d))}, ${U.pad(d.getHours())}:${U.pad(d.getMinutes())}`;
  },

  isOverdue(t) { return !t.done && !!t.due && t.due < U.today(); },

  esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  },

  // Модальне вікно. Повертає функцію закриття.
  modal(html, onMount) {
    const root = document.getElementById('modal-root');
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal">${html}</div>`;
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    document.addEventListener('keydown', onKey);
    root.appendChild(back);
    onMount?.(back.querySelector('.modal'), close);
    return close;
  },

  download(filename, text) {
    if (Store.bridge) {
      Store.bridge.postMessage(JSON.stringify({ type: 'export', name: filename, data: text }));
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
};
