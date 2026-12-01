#!/usr/bin/env bash
# Install Quick Hover for the current user and enable it.
set -euo pipefail

UUID="quick-hover@noushadbhuiyan.com"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

mkdir -p "$DEST/lib"
install -m 0644 "$SRC/metadata.json" "$DEST/metadata.json"
install -m 0644 "$SRC/extension.js" "$DEST/extension.js"
install -m 0644 "$SRC/stylesheet.css" "$DEST/stylesheet.css"
install -m 0644 "$SRC"/lib/*.js "$DEST/lib/"

# Enable it. A brand-new extension is not known to the running shell yet, so
# gnome-extensions(1) cannot always find it; fall back to the gsettings list
# the shell reads at startup.
if ! gnome-extensions enable "$UUID" 2>/dev/null; then
    CURRENT="$(gsettings get org.gnome.shell enabled-extensions)"
    case "$CURRENT" in
        *"$UUID"*) ;;
        "@as []" | "[]") gsettings set org.gnome.shell enabled-extensions "['$UUID']" ;;
        *) gsettings set org.gnome.shell enabled-extensions "${CURRENT%]}, '$UUID']" ;;
    esac
fi

echo "Installed -> $DEST"
echo
echo "Shell $(gnome-shell --version 2>/dev/null | awk '{print $3}')"
echo "A newly installed extension is only loaded at shell start:"
echo "  - Wayland: log out and back in"
echo "  - X11:     Alt+F2, type 'r', Enter"
echo
echo "Logs:  journalctl --user -b -o cat /usr/bin/gnome-shell | grep -i 'quick-hover\|quick hover'"
