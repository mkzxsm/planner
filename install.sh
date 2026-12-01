#!/usr/bin/env bash
# Встановлює Planner для поточного користувача.
# Працює на Fedora, Arch, Debian/Ubuntu, openSUSE; GNOME, KDE, Hyprland тощо.
#
#   ./install.sh                 встановити (з автозапуском у фоні для нагадувань)
#   ./install.sh --no-autostart  без автозапуску
#   ./install.sh -y              не питати підтвердження при встановленні залежностей
set -euo pipefail

APP_ID="ua.planner.Planner"
SRC="$(cd "$(dirname "$0")" && pwd)"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
APP_DIR="$DATA_HOME/planner/app"
BIN_DIR="$HOME/.local/bin"

AUTOSTART=1
ASSUME_YES=0
for arg in "$@"; do
  case "$arg" in
    --no-autostart) AUTOSTART=0 ;;
    -y|--yes) ASSUME_YES=1 ;;
    -h|--help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Невідомий параметр: $arg" >&2; exit 2 ;;
  esac
done

# Системний Python (не з pyenv/conda), бо python-gobject ставиться в нього
PY="${PLANNER_PYTHON:-/usr/bin/python3}"
[[ -x "$PY" ]] || PY="$(command -v python3 || true)"
[[ -n "$PY" ]] || { echo "Не знайдено python3"; exit 1; }

deps_ok() {
  "$PY" -c "import gi; gi.require_version('Gtk','3.0'); gi.require_version('WebKit2','4.1'); from gi.repository import Gtk, WebKit2" 2>/dev/null
}

install_deps() {
  local cmd
  if command -v dnf >/dev/null; then
    cmd=(dnf install -y python3-gobject gtk3 webkit2gtk4.1)
  elif command -v pacman >/dev/null; then
    cmd=(pacman -S --needed --noconfirm python-gobject gtk3 webkit2gtk-4.1)
  elif command -v apt-get >/dev/null; then
    cmd=(apt-get install -y python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1)
  elif command -v zypper >/dev/null; then
    cmd=(zypper install -y python3-gobject-Gdk typelib-1_0-Gtk-3_0 typelib-1_0-WebKit2-4_1)
  else
    echo "Не вдалося визначити менеджер пакетів. Встановіть вручну: python3-gobject, gtk3, webkit2gtk 4.1"
    exit 1
  fi
  echo "Бракує бібліотек для вікна програми (GTK3 + WebKitGTK 4.1). Буде виконано:"
  echo "  sudo ${cmd[*]}"
  if [[ $ASSUME_YES -eq 0 ]]; then
    read -r -p "Продовжити? [Y/n] " ans
    [[ -z "$ans" || "$ans" =~ ^[YyТтДд] ]] || { echo "Скасовано."; exit 1; }
  fi
  sudo "${cmd[@]}"
  deps_ok || { echo "Залежності встановлено, але WebKitGTK 4.1 все ще недоступний для $PY"; exit 1; }
}

deps_ok || install_deps

# Якщо Planner уже працює — зупиняємо, а після оновлення запустимо знову
WAS_RUNNING=0
if pkill -f "$APP_DIR/planner.py" 2>/dev/null; then WAS_RUNNING=1; fi

echo "→ Копіюю файли у $APP_DIR"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR"
cp -r "$SRC/index.html" "$SRC/css" "$SRC/js" "$SRC/icon.svg" "$SRC/planner.py" "$APP_DIR/"

echo "→ Команда planner у $BIN_DIR"
mkdir -p "$BIN_DIR"
rm -f "$BIN_DIR/planner"
cat > "$BIN_DIR/planner" <<LAUNCHER
#!/bin/sh
exec "$PY" "$APP_DIR/planner.py" "\$@"
LAUNCHER
chmod +x "$BIN_DIR/planner"

echo "→ Іконка і пункт меню"
mkdir -p "$DATA_HOME/icons/hicolor/scalable/apps" "$DATA_HOME/applications"
cp "$SRC/icon.svg" "$DATA_HOME/icons/hicolor/scalable/apps/$APP_ID.svg"
desktop_entry() {  # $1 — додаткові аргументи запуску
  cat <<DESKTOP
[Desktop Entry]
Type=Application
Name=Planner
GenericName=Планувальник
Comment=Завдання, нотатки, календар, нагадування
Exec="$BIN_DIR/planner"$1
Icon=$APP_ID
Terminal=false
Categories=Office;Calendar;ProjectManagement;
Keywords=tasks;todo;notes;calendar;reminder;завдання;нотатки;календар;нагадування;
StartupWMClass=planner
StartupNotify=true
DESKTOP
}
desktop_entry "" > "$DATA_HOME/applications/$APP_ID.desktop"

AUTOSTART_FILE="$CONFIG_HOME/autostart/$APP_ID.desktop"
if [[ $AUTOSTART -eq 1 ]]; then
  echo "→ Автозапуск у фоні (для нагадувань)"
  mkdir -p "$CONFIG_HOME/autostart"
  { desktop_entry " --background"; echo "NoDisplay=true"; echo "X-GNOME-Autostart-enabled=true"; } > "$AUTOSTART_FILE"
else
  rm -f "$AUTOSTART_FILE"
fi

command -v update-desktop-database >/dev/null && update-desktop-database -q "$DATA_HOME/applications" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$DATA_HOME/icons/hicolor" 2>/dev/null || true

if [[ $WAS_RUNNING -eq 1 ]]; then
  echo "→ Перезапускаю Planner у фоні"
  nohup "$BIN_DIR/planner" --background >/dev/null 2>&1 &
fi

echo
echo "✓ Готово! Planner є в меню програм, або запустіть командою: planner"
echo "  Дані: $DATA_HOME/planner/data.json"
case ":$PATH:" in *":$BIN_DIR:"*) ;; *) echo "  (додайте $BIN_DIR у PATH, щоб працювала команда planner)";; esac
if [[ $AUTOSTART -eq 1 ]]; then
  echo "  Автозапуск: $AUTOSTART_FILE"
  case "${XDG_CURRENT_DESKTOP:-}" in
    *Hyprland*|*sway*|*niri*)
      echo "  Ваше середовище ($XDG_CURRENT_DESKTOP) може не читати ~/.config/autostart —"
      echo "  тоді додайте в його конфіг запуск: planner --background" ;;
  esac
fi
