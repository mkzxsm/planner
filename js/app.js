// Кожен розділ реєструє себе у Views: { title, render(el), refresh() }
// render — будує розділ, refresh — оновлює його після зміни даних.
const Views = window.Views || (window.Views = {});

(() => {
  const viewEl = document.getElementById('view');
  let current = null;

  function route() {
    const name = location.hash.slice(1);
    const next = Views[name] ? name : (Views.tasks ? 'tasks' : Object.keys(Views)[0]);
    current = next;
    document.querySelectorAll('nav a').forEach(a =>
      a.classList.toggle('active', a.dataset.view === next));
    viewEl.innerHTML = '';
    viewEl.scrollTop = 0;
    if (next) {
      Views[next].render(viewEl);
      document.title = `${Views[next].title} · Planner`;
    } else {
      viewEl.innerHTML = '<div class="empty">Тут поки порожньо</div>';
    }
  }

  function updateBadge() {
    const today = U.today();
    const n = Store.get().tasks.filter(t => !t.done && t.due && t.due <= today).length;
    document.getElementById('badge-tasks').textContent = n || '';
  }

  Store.subscribe(() => {
    Views[current]?.refresh?.();
    updateBadge();
  });

  // ----- експорт / імпорт -----
  document.getElementById('btn-export').onclick = () =>
    U.download(`planner-${U.today()}.json`, Store.exportJSON());

  const fileInput = document.getElementById('import-file');
  document.getElementById('btn-import').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (!confirm('Імпорт замінить усі поточні дані. Продовжити?')) return;
    try {
      Store.importJSON(await file.text());
      route();
    } catch (e) {
      alert('Не вдалося імпортувати: ' + e.message);
    }
  };

  // Опівночі «сьогодні» змінюється — перемальовуємо
  let lastDay = U.today();
  setInterval(() => {
    if (U.today() !== lastDay) { lastDay = U.today(); route(); updateBadge(); }
  }, 60_000);

  window.addEventListener('hashchange', route);
  route();
  updateBadge();
})();
