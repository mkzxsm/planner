// Розділ «Налаштування»: синхронізація і дані
(() => {
  let el;
  let unsub = null;
  let showCode = false;

  function statusText(s) {
    const at = s.at ? `${U.pad(s.at.getHours())}:${U.pad(s.at.getMinutes())}` : '';
    switch (s.state) {
      case 'syncing': return ['sync', 'Синхронізація…'];
      case 'ok': return ['ok', `Синхронізовано о ${at}`];
      case 'offline': return ['warn', `Немає з'єднання${at ? ` · востаннє о ${at}` : ''}. Синхронізую, щойно з'явиться інтернет.`];
      case 'error': return ['err', s.error || 'Помилка синхронізації'];
      default: return ['', ''];
    }
  }

  function syncOnHTML() {
    const code = Sync.formatCode(Sync.code());
    const [cls, text] = statusText(Sync.status());
    return `
      <p class="muted">Синхронізацію увімкнено. Щоб додати ще один пристрій (телефон, інший комп'ютер),
        відкрийте на ньому Planner → Налаштування → «У мене вже є код» і введіть цей код:</p>
      <div class="code-box">
        <code class="sync-code">${showCode ? code : code.replace(/[0-9A-Z]/g, '•')}</code>
        <button class="ghost" data-act="toggle-code">${showCode ? 'Сховати' : 'Показати'}</button>
        <button class="ghost" data-act="copy">Копіювати</button>
      </div>
      <p class="hint-muted">Нікому не передавайте код: хто його знає, той бачить усі ваші завдання й нотатки.</p>
      <div class="sync-status ${cls}">${U.esc(text)}</div>
      <div class="row-btns">
        <button data-act="sync-now">Синхронізувати зараз</button>
        <button class="danger" data-act="disable">Вимкнути на цьому пристрої</button>
      </div>`;
  }

  function syncOffHTML() {
    return `
      <p class="muted">Синхронізація зберігає завдання й нотатки на всіх ваших пристроях однаковими.
        Дані шифруються на пристрої, тож сервер не може їх прочитати.</p>
      <div class="sync-choice">
        <div class="card choice">
          <h3>Перший пристрій</h3>
          <p class="muted">Створити новий код синхронізації.</p>
          <button data-act="create">Увімкнути синхронізацію</button>
        </div>
        <div class="card choice">
          <h3>У мене вже є код</h3>
          <p class="muted">Підключити цей пристрій до інших.</p>
          <form class="join">
            <input name="code" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">
            <button>Підключити</button>
          </form>
        </div>
      </div>
      <div class="sync-status err" hidden></div>`;
  }

  function renderSync() {
    const box = el.querySelector('.sync-body');
    box.innerHTML = Sync.enabled() ? syncOnHTML() : syncOffHTML();
    const server = el.querySelector('[name="server"]');
    if (server && document.activeElement !== server) server.value = Store.device().syncServer || '';
  }

  function showError(msg) {
    const s = el.querySelector('.sync-status');
    s.hidden = false;
    s.className = 'sync-status err';
    s.textContent = msg;
  }

  async function onClick(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const server = el.querySelector('[name="server"]').value.trim();
    if (act === 'create') {
      e.target.disabled = true;
      try { await Sync.enable(Sync.generateCode(), server); showCode = true; } catch (err) { showError(err.message); }
      renderSync();
    }
    if (act === 'toggle-code') { showCode = !showCode; renderSync(); }
    if (act === 'copy') {
      const text = Sync.formatCode(Sync.code());
      try { await navigator.clipboard.writeText(text); } catch {
        // запасний варіант для старих WebView
        const ta = Object.assign(document.createElement('textarea'), { value: text });
        document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
      }
      e.target.textContent = 'Скопійовано ✓';
      setTimeout(() => { if (e.target.isConnected) e.target.textContent = 'Копіювати'; }, 1500);
    }
    if (act === 'sync-now') Sync.syncNow();
    if (act === 'disable' && confirm('Вимкнути синхронізацію на цьому пристрої? Дані на ньому залишаться, але перестануть оновлюватися з інших пристроїв.')) {
      Sync.disable(); showCode = false; renderSync();
    }
    if (act === 'notif-ask') { await window.PlannerMobile.askNotifications(); renderNotifications(); }
    if (act === 'notif-settings') window.PlannerMobile.openNotificationSettings();
    if (act === 'export') document.getElementById('btn-export').click();
    if (act === 'import') document.getElementById('btn-import').click();
  }

  async function onSubmit(e) {
    if (!e.target.matches('.join')) return;
    e.preventDefault();
    const input = e.target.code;
    const btn = e.target.querySelector('button');
    if (!Sync.isValidCode(input.value)) { showError('Код має містити 20 символів (літери й цифри).'); return; }
    btn.disabled = true;
    btn.textContent = 'Підключаю…';
    try {
      await Sync.enable(input.value, el.querySelector('[name="server"]').value.trim(), { mustExist: true });
      renderSync();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Підключити';
      showError(err.message);
    }
  }

  function render(root) {
    el = root;
    el.innerHTML = `
      <h1>Налаштування</h1>
      <section class="card settings-section">
        <h2>Синхронізація</h2>
        <div class="sync-body"></div>
        <details class="advanced">
          <summary>Додатково</summary>
          <label>Власний сервер синхронізації (необов'язково)
            <input name="server" placeholder="${U.esc(window.PLANNER_CONFIG?.syncServer || 'https://…')}" autocomplete="off" spellcheck="false">
          </label>
        </details>
      </section>
      <section class="card settings-section notif-section" hidden>
        <h2>Нагадування</h2>
        <div class="notif-body"></div>
      </section>
      <section class="card settings-section">
        <h2>Дані</h2>
        <p class="muted">Резервна копія всіх завдань і нотаток у файлі.</p>
        <div class="row-btns">
          <button class="ghost" data-act="export">Експорт у файл</button>
          <button class="ghost" data-act="import">Імпорт з файлу</button>
        </div>
      </section>`;
    el.querySelector('.sync-body').closest('section').addEventListener('submit', onSubmit);
    el.querySelectorAll('section').forEach(s => s.addEventListener('click', onClick));
    el.querySelector('[name="server"]').addEventListener('change', e => {
      if (Sync.enabled()) { Store.setDevice({ syncServer: e.target.value.trim() || undefined }); Sync.syncNow(); }
    });
    unsub?.();
    unsub = Sync.onStatus(() => {
      if (!el.isConnected || !el.querySelector('.sync-body')) { unsub(); unsub = null; return; }
      const box = el.querySelector('.sync-status');
      if (Sync.enabled() && box) { const [cls, text] = statusText(Sync.status()); box.className = `sync-status ${cls}`; box.textContent = text; }
    });
    renderSync();
    renderNotifications();
  }

  // Лише на Android: показуємо, якщо сповіщення вимкнені
  async function renderNotifications() {
    if (!window.PlannerMobile) return;
    const sec = el.querySelector('.notif-section');
    const st = await window.PlannerMobile.notificationStatus();
    if (!sec.isConnected) return;
    sec.hidden = false;
    const body = sec.querySelector('.notif-body');
    if (st === 'granted') {
      body.innerHTML = '<div class="sync-status ok">Сповіщення увімкнені — нагадування приходитимуть вчасно, навіть коли програма закрита.</div>';
    } else if (st === 'denied') {
      body.innerHTML = `<div class="sync-status err">Сповіщення вимкнені, тож нагадування не приходитимуть.</div>
        <button data-act="notif-settings">Відкрити налаштування сповіщень</button>`;
    } else {
      body.innerHTML = `<p class="muted">Щоб отримувати нагадування, дозвольте програмі показувати сповіщення.</p>
        <button data-act="notif-ask">Дозволити сповіщення</button>`;
    }
  }

  // Дані змінились (зокрема після синхронізації) — тут нічого перемальовувати не треба
  function refresh() {}

  Views.settings = { title: 'Налаштування', render, refresh };
})();
