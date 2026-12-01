#!/usr/bin/env python3
"""Planner — нативне вікно (GTK3 + WebKitGTK) для веб-інтерфейсу планувальника.

Дані зберігаються у $XDG_DATA_HOME/planner/data.json (зазвичай ~/.local/share/planner).
"""
import json
import os
import shutil
import sys
from pathlib import Path

import gi

gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gio, GLib, Gtk, WebKit2  # noqa: E402

APP_ID = 'ua.planner.Planner'
APP_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get('XDG_DATA_HOME') or Path.home() / '.local/share') / 'planner'
DATA_FILE = DATA_DIR / 'data.json'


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


def write_data(text: str) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = DATA_FILE.with_suffix('.tmp')
    tmp.write_text(text, encoding='utf-8')
    os.replace(tmp, DATA_FILE)  # атомарний запис — файл не пошкодиться при збої


def backup_data() -> None:
    """Перед кожним запуском зберігаємо копію попереднього стану."""
    if DATA_FILE.exists():
        shutil.copy2(DATA_FILE, DATA_FILE.with_suffix('.json.bak'))


class PlannerWindow(Gtk.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title='Planner')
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
                write_data(msg['data'])
                self.inject_data(msg['data'])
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

    def do_command_line(self, _cmdline):
        self.activate()
        return 0

    def do_activate(self):
        if not self.window:
            self.window = PlannerWindow(self)
            self.set_accels_for_action('app.quit', ['<Control>q'])
            quit_action = Gio.SimpleAction.new('quit', None)
            quit_action.connect('activate', lambda *_: self.quit())
            self.add_action(quit_action)
        self.window.show_all()
        self.window.present()


def main():
    GLib.set_prgname('planner')
    GLib.set_application_name('Planner')
    backup_data()
    return PlannerApp().run(sys.argv)


if __name__ == '__main__':
    sys.exit(main())
