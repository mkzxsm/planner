#!/usr/bin/env bash
# Видаляє Planner. Дані (data.json) залишаються, якщо не передати --purge.
set -euo pipefail

APP_ID="ua.planner.Planner"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"

# Зупиняємо фоновий процес, якщо працює
pkill -f "$DATA_HOME/planner/app/planner.py" 2>/dev/null || true

rm -rf "$DATA_HOME/planner/app"
rm -f "$HOME/.local/bin/planner" \
      "$DATA_HOME/applications/$APP_ID.desktop" \
      "$CONFIG_HOME/autostart/$APP_ID.desktop" \
      "$DATA_HOME/icons/hicolor/scalable/apps/$APP_ID.svg"
command -v update-desktop-database >/dev/null && update-desktop-database -q "$DATA_HOME/applications" || true

if [[ "${1:-}" == "--purge" ]]; then
  rm -rf "$DATA_HOME/planner"
  echo "✓ Planner і всі його дані видалено"
else
  echo "✓ Planner видалено. Дані збережено у $DATA_HOME/planner/ (видалити: ./uninstall.sh --purge)"
fi
