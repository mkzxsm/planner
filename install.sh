#!/usr/bin/env bash
# Встановлює Planner для поточного користувача (без sudo).
set -euo pipefail

APP_ID="ua.planner.Planner"
SRC="$(cd "$(dirname "$0")" && pwd)"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
APP_DIR="$DATA_HOME/planner/app"
BIN_DIR="$HOME/.local/bin"

# Перевірка залежностей
if ! python3 -c "import gi; gi.require_version('Gtk','3.0'); gi.require_version('WebKit2','4.1')" 2>/dev/null; then
  echo "Потрібні пакети: python-gobject, gtk3, webkit2gtk-4.1"
  echo "  Arch:   sudo pacman -S python-gobject gtk3 webkit2gtk-4.1"
  echo "  Debian/Ubuntu: sudo apt install python3-gi gir1.2-webkit2-4.1"
  echo "  Fedora: sudo dnf install python3-gobject webkit2gtk4.1"
  exit 1
fi

echo "→ Копіюю файли у $APP_DIR"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR"
cp -r "$SRC/index.html" "$SRC/css" "$SRC/js" "$SRC/icon.svg" "$SRC/planner.py" "$APP_DIR/"
chmod +x "$APP_DIR/planner.py"

echo "→ Команда planner у $BIN_DIR"
mkdir -p "$BIN_DIR"
ln -sf "$APP_DIR/planner.py" "$BIN_DIR/planner"

echo "→ Іконка і пункт меню"
mkdir -p "$DATA_HOME/icons/hicolor/scalable/apps" "$DATA_HOME/applications"
cp "$SRC/icon.svg" "$DATA_HOME/icons/hicolor/scalable/apps/$APP_ID.svg"
cat > "$DATA_HOME/applications/$APP_ID.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Planner
GenericName=Планувальник
Comment=Завдання, нотатки, календар
Exec=$APP_DIR/planner.py
Icon=$APP_ID
Terminal=false
Categories=Office;Calendar;ProjectManagement;
Keywords=tasks;todo;notes;calendar;завдання;нотатки;календар;
StartupWMClass=planner
StartupNotify=true
DESKTOP

command -v update-desktop-database >/dev/null && update-desktop-database -q "$DATA_HOME/applications" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$DATA_HOME/icons/hicolor" 2>/dev/null || true

echo
echo "✓ Готово! Planner є в меню програм, або запустіть командою: planner"
echo "  Дані: $DATA_HOME/planner/data.json"
case ":$PATH:" in *":$BIN_DIR:"*) ;; *) echo "  (додайте $BIN_DIR у PATH, щоб працювала команда planner)";; esac
