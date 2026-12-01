#!/usr/bin/env python3
"""Planner — нативне вікно (GTK3 + WebKitGTK) для веб-інтерфейсу планувальника.

Дані зберігаються у $XDG_DATA_HOME/planner/data.json (зазвичай ~/.local/share/planner).
Закриття вікна лише ховає його: програма лишається у фоні й надсилає нагадування.
Повний вихід — Ctrl+Q. Запуск з --background стартує без вікна (для автозапуску).
"""
import json
import os
import shutil
import sys
from datetime import datetime, timedelta
from pathlib import Path

import gi

gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gio, GLib, Gtk, WebKit2  # noqa: E402

APP_ID = 'ua.planner.Planner'
APP_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get('XDG_DATA_HOME') or Path.home() / '.local/share') / 'planner'
DATA_FILE = DATA_DIR / 'data.json'
REMIND_FILE = DATA_DIR / 'reminders.json'
CHECK_EVERY_SEC = 15
SNOOZE_MIN = 10
MISSED_WINDOW = timedelta(hours=24)  # пропущені (поки програма була вимкнена) нагадування показуємо, якщо не старші за добу
DEFAULT_TIME = '09:00'               # якщо в завдання немає часу — нагадуємо від 9:00 дня терміну


def read_data() -> str:
    """Повертає JSON-рядок з даними або 'null', якщо файлу немає / він пошкоджений."""
    try:
        text = DATA_FILE.read_text(encoding='utf-8')
        json.loads(text)
        return text
    except FileNotFoundError:
        return 'null'
    except (ValueError, OSError) as e:
        print(f'planner: не вдалося прочитати {DATA_FILE}: {e}', file=sys.stderr)
        return 'null'


def write_atomic(path: Path, text: str) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(text, encoding='utf-8')
    os.replace(tmp, path)  # атомарний запис — файл не пошкодиться при збої


def backup_data() -> None:
    """Перед кожним запуском зберігаємо копію попереднього стану."""
    if DATA_FILE.exists():
        shutil.copy2(DATA_FILE, DATA_FILE.with_suffix('.json.bak'))


def fmt_when(due: str, time: str | None) -> str:
    d = datetime.fromisoformat(due).date()
    diff = (d - datetime.now().date()).days
    day = {0: 'Сьогодні', 1: 'Завтра', -1: 'Вчора'}.get(diff, d.strftime('%d.%m.%Y'))
    return f'{day}, {time}' if time else day


class Reminders:
    """Стежить за термінами завдань і показує системні сповіщення
    через org.freedesktop.Notifications (працює з mako, dunst, swaync, GNOME, KDE)."""

    def __init__(self, app):
        self.app = app
        self.data = json.loads(read_data()) or {}
        self.state = self.load_state()     # {'fired': {task_id: key}, 'snooze': {task_id: iso}}
        self.notif_to_task = {}            # id сповіщення -> id завдання
        self.task_to_notif = {}
        self.activation_tokens = {}        # id сповіщення -> токен xdg-activation (Wayland)
        try:
            self.bus = Gio.DBusProxy.new_for_bus_sync(
                Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, None,
                'org.freedesktop.Notifications', '/org/freedesktop/Notifications',
                'org.freedesktop.Notifications', None)
            self.bus.connect('g-signal', self.on_signal)
        except GLib.Error as e:
            print(f'planner: сповіщення недоступні: {e.message}', file=sys.stderr)
            self.bus = None
        GLib.timeout_add_seconds(CHECK_EVERY_SEC, self.check)
        GLib.idle_add(self.check)

    def load_state(self):
        try:
            s = json.loads(REMIND_FILE.read_text(encoding='utf-8'))
            return {'fired': s.get('fired', {}), 'snooze': s.get('snooze', {})}
        except (FileNotFoundError, ValueError, OSError):
            return {'fired': {}, 'snooze': {}}

    def save_state(self):
        try:
            write_atomic(REMIND_FILE, json.dumps(self.state))
        except OSError as e:
            print(f'planner: помилка запису нагадувань: {e}', file=sys.stderr)

    def update_data(self, text: str):
        try:
            self.data = json.loads(text) or {}
        except ValueError:
            return
        # Завдання закрили — прибираємо його сповіщення
        done = {t['id'] for t in self.data.get('tasks', []) if t.get('done')}
        for tid in list(self.task_to_notif):
            if tid in done:
                self.close_notification(tid)

    @staticmethod
    def trigger(t):
        if t.get('done') or t.get('remind') is None or not t.get('due'):
            return None
        base = datetime.fromisoformat(f"{t['due']}T{t.get('time') or DEFAULT_TIME}")
        return base - timedelta(minutes=int(t['remind']))

    def check(self):
        now = datetime.now()
        tasks = {t['id']: t for t in self.data.get('tasks', [])}
        fired, snooze = self.state['fired'], self.state['snooze']
        changed = False

        for tid, t in tasks.items():
            trig = self.trigger(t)
            if trig and trig <= now:
                key = trig.isoformat()
                if fired.get(tid) != key:
                    if now - trig < MISSED_WINDOW:
                        self.notify(t)
                    fired[tid] = key
                    changed = True
            s = snooze.get(tid)
            if s and datetime.fromisoformat(s) <= now:
                if not t.get('done'):
                    self.notify(t)
                del snooze[tid]
                changed = True

        # Прибираємо записи про видалені завдання
        for d in (fired, snooze):
            for tid in [k for k in d if k not in tasks]:
                del d[tid]
                changed = True
        if changed:
            self.save_state()
        return True  # продовжувати таймер

    def notify(self, t):
        if not self.bus:
            return
        body = fmt_when(t['due'], t.get('time'))
        if t.get('desc'):
            body += '\n' + t['desc'].strip().split('\n')[0]
        overdue = datetime.fromisoformat(f"{t['due']}T{t.get('time') or '23:59'}") < datetime.now()
        icon = APP_DIR / 'icon.svg'
        try:
            nid = self.bus.call_sync('Notify', GLib.Variant('(susssasa{sv}i)', (
                'Planner',
                self.task_to_notif.get(t['id'], 0),
                str(icon) if icon.exists() else '',
                ('⚠ ' if overdue else '🔔 ') + t['title'],
                body,
                ['default', 'Відкрити', 'done', 'Виконано', 'snooze', f'Через {SNOOZE_MIN} хв'],
                {'urgency': GLib.Variant('y', 2 if overdue else 1),
                 'desktop-entry': GLib.Variant('s', APP_ID),
                 'category': GLib.Variant('s', 'reminder')},
                0,  # не зникає саме
            )), Gio.DBusCallFlags.NONE, -1, None).unpack()[0]
        except GLib.Error as e:
            print(f'planner: не вдалося показати сповіщення: {e.message}', file=sys.stderr)
            return
        self.notif_to_task[nid] = t['id']
        self.task_to_notif[t['id']] = nid

    def close_notification(self, tid):
        nid = self.task_to_notif.pop(tid, None)
        self.notif_to_task.pop(nid, None)
        if nid and self.bus:
            self.bus.call('CloseNotification', GLib.Variant('(u)', (nid,)), Gio.DBusCallFlags.NONE, -1, None, None)

    def on_signal(self, _proxy, _sender, signal, params):
        if signal == 'ActivationToken':
            # Надходить перед ActionInvoked; без нього GNOME на Wayland не дасть вікну вийти наперед
            nid, token = params.unpack()
            self.activation_tokens[nid] = token
            return
        if signal == 'NotificationClosed':
            nid = params.unpack()[0]
            tid = self.notif_to_task.pop(nid, None)
            self.task_to_notif.pop(tid, None)
            self.activation_tokens.pop(nid, None)
            return
        if signal != 'ActionInvoked':
            return
        nid, action = params.unpack()
        tid = self.notif_to_task.get(nid)
        if not tid:
            return
        if action == 'done':
            self.app.run_js(f'Store.get().tasks.some(t => t.id === {json.dumps(tid)} && !t.done) && Store.toggleTask({json.dumps(tid)})')
        elif action == 'snooze':
            self.state['snooze'][tid] = (datetime.now() + timedelta(minutes=SNOOZE_MIN)).isoformat(timespec='seconds')
            self.save_state()
        else:  # 'default' — клік по сповіщенню
            self.app.show_window(self.activation_tokens.pop(nid, None))
            self.app.run_js(f"location.hash = 'tasks'; TaskEditor.open(Store.get().tasks.find(t => t.id === {json.dumps(tid)}))")
        self.close_notification(tid)


class PlannerWindow(Gtk.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title='Planner')
        self.app = app
        self.set_default_size(1200, 800)
        icon = APP_DIR / 'icon.svg'
        if icon.exists():
            try:
                self.set_icon_from_file(str(icon))
            except GLib.Error:
                pass

        self.content = WebKit2.UserContentManager()
        self.content.register_script_message_handler('planner')
        self.content.connect('script-message-received::planner', self.on_message)
        self.inject_data(read_data())

        self.view = WebKit2.WebView.new_with_user_content_manager(self.content)
        settings = self.view.get_settings()
        settings.set_enable_developer_extras('--dev' in sys.argv)
        settings.set_javascript_can_access_clipboard(True)
        self.view.connect('decide-policy', self.on_decide_policy)
        self.view.connect('context-menu', self.on_context_menu)

        self.base_uri = (APP_DIR / 'index.html').as_uri()
        self.view.load_uri(self.base_uri)
        self.add(self.view)
        self.view.show()

        # Закриття вікна не завершує програму — вона лишається у фоні заради нагадувань
        self.connect('delete-event', lambda *_: self.hide() or True)

    def inject_data(self, text: str) -> None:
        # Скрипт виконується до завантаження сторінки, тому store.js одразу бачить дані.
        # Оновлюємо його після кожного збереження, щоб і перезавантаження бачило свіжі дані.
        self.content.remove_all_scripts()
        self.content.add_script(WebKit2.UserScript.new(
            f'window.__PLANNER_FILE__ = {text};',
            WebKit2.UserContentInjectedFrames.TOP_FRAME,
            WebKit2.UserScriptInjectionTime.START,
            None, None,
        ))

    def on_message(self, _manager, result):
        try:
            msg = json.loads(result.get_js_value().to_string())
        except ValueError:
            return
        if msg.get('type') == 'save':
            try:
                write_atomic(DATA_FILE, msg['data'])
                self.inject_data(msg['data'])
                self.app.reminders.update_data(msg['data'])
            except OSError as e:
                print(f'planner: помилка запису: {e}', file=sys.stderr)
        elif msg.get('type') == 'export':
            self.export_file(msg.get('name') or 'planner.json', msg.get('data', ''))

    def export_file(self, name: str, text: str) -> None:
        dialog = Gtk.FileChooserNative.new('Експорт даних', self, Gtk.FileChooserAction.SAVE, 'Зберегти', 'Скасувати')
        dialog.set_do_overwrite_confirmation(True)
        dialog.set_current_folder(str(Path.home()))
        dialog.set_current_name(name)
        if dialog.run() == Gtk.ResponseType.ACCEPT:
            Path(dialog.get_filename()).write_text(text, encoding='utf-8')
        dialog.destroy()

    def on_decide_policy(self, _view, decision, kind):
        # Зовнішні посилання відкриваємо в браузері, а не всередині програми
        if kind == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
            uri = decision.get_navigation_action().get_request().get_uri()
            if not uri.startswith(self.base_uri):
                if uri.startswith(('http://', 'https://', 'mailto:')):
                    Gio.AppInfo.launch_default_for_uri(uri, None)
                decision.ignore()
                return True
        return False

    def on_context_menu(self, _view, menu, _event, hit):
        # Залишаємо контекстне меню лише для тексту (копіювати/вставити/перевірка правопису)
        if '--dev' in sys.argv:
            return False
        return not (hit.context_is_editable() or hit.context_is_selection())


class PlannerApp(Gtk.Application):
    def __init__(self):
        super().__init__(application_id=APP_ID, flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
        self.window = None
        self.reminders = None

    def do_startup(self):
        Gtk.Application.do_startup(self)
        backup_data()  # лише в основному процесі, а не при повторному запуску
        self.hold()  # не завершуватись, коли вікно сховане
        quit_action = Gio.SimpleAction.new('quit', None)
        quit_action.connect('activate', lambda *_: self.quit())
        self.add_action(quit_action)
        self.set_accels_for_action('app.quit', ['<Control>q'])
        self.reminders = Reminders(self)

    def do_command_line(self, cmdline):
        background = '--background' in cmdline.get_arguments()[1:]
        self.ensure_window()
        if not background:
            self.show_window()
        return 0

    def do_activate(self):
        self.show_window()

    def ensure_window(self):
        if not self.window:
            self.window = PlannerWindow(self)

    def show_window(self, activation_token=None):
        self.ensure_window()
        if activation_token:
            self.window.set_startup_id(activation_token)
        self.window.show()
        self.window.present()

    def run_js(self, code: str):
        self.ensure_window()
        self.window.view.evaluate_javascript(code, -1, None, None, None, None, None)


def main():
    GLib.set_prgname('planner')
    GLib.set_application_name('Planner')
    return PlannerApp().run(sys.argv)


if __name__ == '__main__':
    sys.exit(main())
