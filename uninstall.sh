#!/usr/bin/env bash
# Disable and remove Quick Hover for the current user.
set -euo pipefail

UUID="quick-hover@noushadbhuiyan.com"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

gnome-extensions disable "$UUID" 2>/dev/null || true
CURRENT="$(gsettings get org.gnome.shell enabled-extensions)"
if [[ "$CURRENT" == *"$UUID"* ]]; then
    UPDATED="$(printf '%s' "$CURRENT" | sed "s/, *'$UUID'//; s/'$UUID', *//; s/'$UUID'//")"
    UPDATED="${UPDATED/[]/[@as []]}"
    gsettings set org.gnome.shell enabled-extensions "$UPDATED"
fi
rm -rf "$DEST"

echo "Removed $DEST"
echo "On Wayland, log out and back in to drop the loaded copy."
