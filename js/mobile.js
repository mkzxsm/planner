// Android (Capacitor): системні нагадування, кнопка «Назад», дрібниці інтерфейсу.
// На ПК і в браузері нічого не робить.
(() => {
  const Cap = window.Capacitor;
  if (!Cap?.isNativePlatform?.()) return;

  document.documentElement.classList.add('native');
  const LN = Cap.registerPlugin('LocalNotifications');
  const AppPlugin = Cap.registerPlugin('App');
  const PlannerSystem = Cap.registerPlugin('PlannerSystem');

  const DEFAULT_TIME = '09:00';   // як і на ПК: без часу — від 9:00 дня терміну
  const SNOOZE_MIN = 10;
  const MAX_SCHEDULED = 60;       // Android обмежує кількість запланованих будильників
  const CHANNEL = 'reminders';

  // Стабільний числовий id сповіщення з рядкового id завдання
  function notifId(taskId, salt = 0) {
    let h = 2166136261 ^ salt;
    for (const ch of taskId) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return (h >>> 1) || 1;  // додатне 31-бітне число
  }

  function triggerOf(t) {
    if (t.done || t.remind == null || !t.due) return null;
    const [y, m, d] = t.due.split('-').map(Number);
    const [hh, mm] = (t.time || DEFAULT_TIME).split(':').map(Number);
    return new Date(new Date(y, m - 1, d, hh, mm).getTime() - t.remind * 60_000);
  }

  function bodyOf(t) {
    let body = U.fmtDue(t.due) + (t.time ? ', ' + t.time : '');
    if (t.desc) body += '\n' + t.desc.trim().split('\n')[0];
    return body;
  }

  function notification(t, at, id) {
    return {
      id,
      title: '🔔 ' + t.title,
      body: bodyOf(t),
      schedule: { at, allowWhileIdle: true },
      channelId: CHANNEL,
      actionTypeId: 'TASK',
      autoCancel: true,
      extra: { taskId: t.id },
    };
  }

  // Перепланувати всі нагадування відповідно до поточних даних
  let busy = false, again = false;
  async function reschedule() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      const now = Date.now();
      const wanted = Store.get().tasks
        .map(t => ({ t, at: triggerOf(t) }))
        .filter(x => x.at && x.at.getTime() > now)
        .sort((a, b) => a.at - b.at)
        .slice(0, MAX_SCHEDULED);
      const wantedIds = new Set(wanted.map(x => notifId(x.t.id)));

      const { notifications: pending } = await LN.getPending();
      // Відкладені («через 10 хв») не чіпаємо, якщо завдання ще існує й не виконане
      const alive = new Set(Store.get().tasks.filter(t => !t.done).map(t => t.id));
      const stale = pending.filter(p => {
        if (p.extra?.snooze) return !alive.has(p.extra.taskId);
        return !wantedIds.has(p.id);
      });
      if (stale.length) await LN.cancel({ notifications: stale.map(p => ({ id: p.id })) });

      // Плануємо (повторне планування з тим самим id замінює старе)
      if (wanted.length) await LN.schedule({ notifications: wanted.map(x => notification(x.t, x.at, notifId(x.t.id))) });
    } catch (e) {
      console.warn('Нагадування:', e);
    } finally {
      busy = false;
      if (again) { again = false; reschedule(); }
    }
  }

  let timer = null;
  const scheduleSoon = () => { clearTimeout(timer); timer = setTimeout(reschedule, 800); };

  async function setupNotifications() {
    try {
      await LN.createChannel({
        id: CHANNEL, name: 'Нагадування', description: 'Нагадування про завдання',
        importance: 5, visibility: 1, vibration: true,
      });
      await LN.registerActionTypes({
        types: [{ id: 'TASK', actions: [{ id: 'done', title: 'Виконано' }, { id: 'snooze', title: `Через ${SNOOZE_MIN} хв` }] }],
      });
      LN.addListener('localNotificationActionPerformed', async ({ actionId, notification: n }) => {
        const id = n.extra?.taskId;
        const t = Store.get().tasks.find(x => x.id === id);
        if (!t) return;
        if (actionId === 'done') {
          if (!t.done) Store.toggleTask(id);
        } else if (actionId === 'snooze') {
          const at = new Date(Date.now() + SNOOZE_MIN * 60_000);
          await LN.schedule({ notifications: [{ ...notification(t, at, notifId(id, 1)), extra: { taskId: id, snooze: true } }] });
        } else {  // натискання на саме сповіщення
          location.hash = 'tasks';
          setTimeout(() => TaskEditor.open(Store.get().tasks.find(x => x.id === id)), 50);
        }
      });
      await reschedule();
    } catch (e) {
      console.warn('Нагадування недоступні:', e);
    }
  }

  // Дозвіл на сповіщення питаємо, коли вперше з'являється завдання з нагадуванням.
  // Без дозволу Android не дає запланувати нагадування, тож після «Дозволити» плануємо заново.
  let asking = null;
  let askedThisRun = false;
  function ensurePermission() {
    if (asking || askedThisRun) return asking;
    if (!Store.get().tasks.some(t => t.remind != null && !t.done)) return null;
    asking = (async () => {
      try {
        let p = await LN.checkPermissions();
        if (p.display === 'prompt' || p.display === 'prompt-with-rationale') {
          askedThisRun = true;
          p = await LN.requestPermissions();
        }
        if (p.display === 'granted') await reschedule();
      } catch { /* старі версії Android — окремий дозвіл не потрібен */ }
      finally { asking = null; }
    })();
    return asking;
  }

  async function notificationStatus() {
    try { return (await LN.checkPermissions()).display; } catch { return 'granted'; }
  }
  async function askNotifications() {
    askedThisRun = false;
    await ensurePermission();
    return notificationStatus();
  }
  window.PlannerMobile = { notificationStatus, askNotifications, openNotificationSettings: () => PlannerSystem.openNotificationSettings() };

  Store.subscribe(() => { scheduleSoon(); ensurePermission(); });
  setupNotifications();
  ensurePermission();

  // ---------- кнопка «Назад» ----------
  AppPlugin.addListener('backButton', () => {
    const modal = document.querySelector('.modal-back');
    if (modal) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return; }
    const view = location.hash.slice(1) || 'tasks';
    if (view !== 'tasks') { location.hash = 'tasks'; return; }
    AppPlugin.minimizeApp();
  });

  // Повернулись у програму — синхронізуємось і переплановуємо нагадування
  AppPlugin.addListener('resume', () => {
    scheduleSoon();
    if (window.Sync?.enabled()) Sync.syncNow();
    if (location.hash === '#settings') Views.settings?.render(document.getElementById('view'));
  });
})();
