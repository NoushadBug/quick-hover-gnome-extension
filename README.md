# Quick Hover

A tiny GNOME Shell extension that shows details for the **Wi-Fi**, **Bluetooth**
or **sound** glyph in the top bar when you hover it. No panel changes, no extra
icons, no daemons — the card is one actor that appears next to the panel and
goes away when the pointer leaves.

- **Wi-Fi** — SSID, signal, security, band/channel, IPv4 address, gateway, DNS,
  link speed and interface.
- **Bluetooth** — connected devices with name, kind and battery, plus the
  paired-device count.
- **Sound** — every output and input device, the default one marked, live
  volume, and a mute badge.

Hovering a glyph never opens the menu, and clicking still opens the normal
system menu. If the menu is open the card stays out of the way.

## Requirements

- GNOME Shell **46** (verified) or **48** (declared)
- Wayland or X11
- No dependencies, no settings, no subprocesses

## Install

The extension is submitted to [extensions.gnome.org](https://extensions.gnome.org)
and installable from a browser once it is reviewed. Until then:

```bash
git clone https://github.com/NoushadBug/quick-hover.git
cd quick-hover
./install.sh
```

A newly installed extension is only picked up at shell start, so **log out and
back in** afterwards (on X11, `Alt+F2` → `r` is enough). After that, toggling
the extension works without a restart.

```bash
./uninstall.sh    # disable and remove
```

## How it works

| Part | File | What it does |
| --- | --- | --- |
| Hover wiring | `extension.js` | Listens for enter/leave on the four glyph boxes the system button already draws; shows and hides the card with short delays. |
| Data | `lib/sources.js` | Reads NetworkManager (`gi://NM`), BlueZ (`gi://GnomeBluetooth`) and the mixer (`gi://Gvc`) in-process. |
| Card | `lib/card.js` | Renders a section into St widgets and positions it against the panel edge — below a top panel, above a bottom panel. |

The card sits on `Main.layoutManager.uiGroup`, so it floats over windows without
taking a grab. It refreshes once a second while visible and stops completely
when hidden: no timers, polling or D-Bus traffic at rest.

There is no preferences UI and no GSettings schema on purpose — everything is
derived from the system state at the moment you hover.

### Why it touches shell internals

GNOME has no public API to attach to the existing status glyphs, so the extension
reads `Main.panel.statusArea.quickSettings._network`, `_bluetooth`,
`_volumeOutput` and `_volumeInput`. Every use is optional-chained and the lookup
retries while the quick settings area is still being built, so a rename in a
future shell version degrades to "no card" rather than an exception.

## Compatibility

| Shell | Status |
| --- | --- |
| 46 | Verified end to end (Zorin OS 18.1, Wayland, GNOME 46.0) |
| 48 | Declared; same API surface, not tested for this release |

## Development

Test the data layer without touching your session (needs `gjs`):

```bash
GI_TYPELIB_PATH=/usr/lib/gnome-shell:/usr/lib/x86_64-linux-gnu/girepository-1.0 \
LD_LIBRARY_PATH=/usr/lib/gnome-shell gjs -m tests/data.js
```

Build and lint the upload artifact:

```bash
./pack.sh
shexli dist/quick-hover@noushadbhuiyan.com.shell-extension.zip   # must say: clean
```

`pack.sh` stages only runtime files (metadata, `extension.js`, `lib/`, stylesheet,
license), so dev scripts and tests never reach the reviewers.

## Troubleshooting

```bash
gnome-extensions info quick-hover@noushadbhuiyan.com
journalctl --user -b -o cat /usr/bin/gnome-shell | grep -i 'quick-hover\|JS ERROR'
```

If nothing appears on hover, make sure the extension is enabled and that the
shell was restarted after installing. On very old icon themes a Bluetooth device
glyph may render blank; the row text is unaffected.

## License

GPL-2.0-or-later. See [LICENSE](LICENSE).
