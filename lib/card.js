// SPDX-License-Identifier: GPL-2.0-or-later
//
// The hover card: a rounded, translucent body floating in the uiGroup. It
// follows the light or dark appearance preference, never grabs input, and has
// no dependency on GL effects, so it renders the same everywhere.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const CARD_WIDTH = 304;
const INNER_WIDTH = CARD_WIDTH - 30; // padding + border
const PANEL_GAP = 6;
const SIGNAL_HEIGHTS = [4, 6, 8, 11];

const INTERFACE_SCHEMA = 'org.gnome.desktop.interface';

export class HoverCard {
    constructor() {
        this.onEnter = null;
        this.onLeave = null;
        this.onClick = null;

        this._anchor = null;
        this._signature = '';
        this._visible = false;
        this._iface = null;
        this._themeId = 0;

        this.actor = new St.BoxLayout({
            style_class: 'qh-card',
            vertical: true,
            reactive: true,
        });
        this.actor.set_width(CARD_WIDTH);

        this._applyTheme();
        Main.layoutManager.uiGroup.add_child(this.actor);
        this.actor.hide();

        this._watchTheme();

        this.actor.connect('enter-event', () => {
            this.onEnter?.();
            return Clutter.EVENT_PROPAGATE;
        });
        this.actor.connect('leave-event', () => {
            this.onLeave?.();
            return Clutter.EVENT_PROPAGATE;
        });
        this.actor.connect('button-press-event', () => {
            this.onClick?.();
            return Clutter.EVENT_STOP;
        });
    }

    get visible() {
        return this._visible;
    }

    // ---------------------------------------------------------------- theme

    // Follow the user's appearance preference rather than assuming dark: the
    // body, borders and every text colour have a light counterpart in the CSS.
    _isLight() {
        try {
            if (!this._iface)
                this._iface = new Gio.Settings({schema_id: INTERFACE_SCHEMA});
            return this._iface.get_string('color-scheme') === 'prefer-light';
        } catch {
            return false;
        }
    }

    _applyTheme() {
        if (this._isLight()) {
            this.actor.add_style_class_name('qh-theme-light');
            this.actor.remove_style_class_name('qh-theme-dark');
        } else {
            this.actor.add_style_class_name('qh-theme-dark');
            this.actor.remove_style_class_name('qh-theme-light');
        }
    }

    _watchTheme() {
        try {
            if (!this._iface)
                this._iface = new Gio.Settings({schema_id: INTERFACE_SCHEMA});
            this._themeId = this._iface.connect('changed::color-scheme',
                () => this._applyTheme());
        } catch {
            // no interface schema: the dark palette stays
        }
    }

    // -------------------------------------------------------------- lifecycle

    show(section, anchor) {
        this._anchor = anchor;
        this._signature = '';
        this._render(section);
        this.actor.show();
        this._visible = true;
        this._place();
    }

    update(section) {
        const signature = JSON.stringify(section);
        if (signature === this._signature)
            return false;
        this._render(section);
        this._place();
        return true;
    }

    reposition(anchor) {
        this._anchor = anchor;
        this._place();
    }

    hide() {
        this._visible = false;
        this.actor.hide();
        this.actor.destroy_all_children();
    }

    destroy() {
        this._anchor = null;

        if (this._themeId && this._iface) {
            try {
                this._iface.disconnect(this._themeId);
            } catch {
                // settings already gone
            }
            this._themeId = 0;
        }
        this._iface = null;
        this.actor.destroy();
    }

    // ------------------------------------------------------------- rendering

    _render(section) {
        this.actor.destroy_all_children();
        this._signature = JSON.stringify(section);

        for (const kind of ['wifi', 'bluetooth', 'audio'])
            this.actor.remove_style_class_name(`qh-${kind}`);
        this.actor.add_style_class_name(`qh-${section.kind}`);

        this.actor.add_child(this._header(section));
        for (const row of section.rows) {
            const actor = this._row(row);
            if (actor)
                this.actor.add_child(actor);
        }
    }

    _header(section) {
        const box = new St.BoxLayout({style_class: 'qh-head'});

        const chip = new St.Bin({
            style_class: 'qh-chip',
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                icon_name: section.icon,
                style_class: 'qh-head-icon',
                icon_size: 13,
            }),
        });
        box.add_child(chip);
        box.add_child(this._label(section.title.toUpperCase(), 'qh-title'));
        box.add_child(new St.Widget({x_expand: true}));

        if (section.badge) {
            box.add_child(this._label(
                section.badge.text, `qh-badge qh-tone-${section.badge.tone}`));
        }
        return box;
    }

    _row(row) {
        switch (row.kind) {
        case 'divider':
            return new St.Widget({style_class: 'qh-divider', x_expand: true});

        case 'group':
            return this._group(row);

        case 'note': {
            const label = this._label(row.text, 'qh-note', Clutter.ActorAlign.START, true);
            if (row.dim)
                label.add_style_class_name('qh-dim');
            label.clutter_text.line_wrap = true;
            return label;
        }

        case 'primary':
            return this._primary(row);

        case 'device':
            return this._device(row);

        case 'meta':
            return this._meta(row);

        default:
            return null;
        }
    }

    _group(row) {
        const box = new St.BoxLayout({style_class: 'qh-group'});
        box.add_child(this._label(row.label.toUpperCase(), 'qh-group-label'));
        box.add_child(new St.Widget({x_expand: true}));
        if (row.count != null)
            box.add_child(this._label(String(row.count), 'qh-group-count'));
        return box;
    }

    _primary(row) {
        const box = new St.BoxLayout({vertical: true, style_class: 'qh-primary'});
        const head = new St.BoxLayout({style_class: 'qh-primary-head'});

        head.add_child(this._label(row.label, 'qh-ssid', Clutter.ActorAlign.CENTER, true));
        if (row.bars != null)
            head.add_child(this._signal(row.bars));
        if (row.value != null)
            head.add_child(this._label(row.value, 'qh-primary-value'));

        box.add_child(head);
        if (row.sub)
            box.add_child(this._label(row.sub, 'qh-sub', Clutter.ActorAlign.START, true));

        return box;
    }

    _device(row) {
        const box = new St.BoxLayout({vertical: true, style_class: 'qh-device'});
        const head = new St.BoxLayout({style_class: 'qh-device-head'});

        if (row.dot)
            head.add_child(new St.Widget({style_class: 'qh-dot', y_align: Clutter.ActorAlign.CENTER}));

        if (row.icon) {
            head.add_child(new St.Icon({
                icon_name: row.icon,
                style_class: 'qh-device-icon',
                icon_size: 13,
                y_align: Clutter.ActorAlign.CENTER,
            }));
        }

        const text = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'qh-device-text'});
        text.add_child(this._label(row.label, 'qh-device-label', Clutter.ActorAlign.START, true));
        if (row.sub)
            text.add_child(this._label(row.sub, 'qh-device-sub', Clutter.ActorAlign.START, true));
        head.add_child(text);

        if (row.value) {
            const tone = row.tone ? ` qh-tone-${row.tone}` : '';
            head.add_child(this._label(row.value, `qh-pill${tone}`));
        }

        box.add_child(head);
        if (row.bar != null)
            box.add_child(this._bar(row.bar));

        return box;
    }

    _meta(row) {
        const box = new St.BoxLayout({style_class: 'qh-meta'});
        box.add_child(this._label(row.label, 'qh-meta-label'));

        const value = this._label(row.value, 'qh-meta-value', Clutter.ActorAlign.CENTER, true);
        value.x_align = Clutter.ActorAlign.END;
        box.add_child(value);
        return box;
    }

    _signal(strength) {
        const box = new St.BoxLayout({style_class: 'qh-signal', y_align: Clutter.ActorAlign.CENTER});
        const lit = Math.max(1, Math.round(strength / 100 * SIGNAL_HEIGHTS.length));

        SIGNAL_HEIGHTS.forEach((height, index) => {
            const bar = new St.Widget({
                style_class: 'qh-signal-bar',
                y_align: Clutter.ActorAlign.END,
                width: 3,
                height,
            });
            if (index < lit)
                bar.add_style_class_name('qh-on');
            box.add_child(bar);
        });
        return box;
    }

    _bar(percent) {
        const track = new St.BoxLayout({style_class: 'qh-bar-track', x_expand: true});
        const fill = new St.Widget({style_class: 'qh-bar-fill'});
        fill.set_width(Math.max(3, Math.round(INNER_WIDTH * percent / 100)));
        track.add_child(fill);
        return track;
    }

    _label(text, styleClass, align = Clutter.ActorAlign.CENTER, expand = false) {
        const label = new St.Label({
            text,
            style_class: styleClass,
            y_align: align,
        });
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        if (expand)
            label.set_x_expand(true);
        return label;
    }

    // ------------------------------------------------------------ positioning

    _place() {
        const anchor = this._anchor;
        if (!anchor)
            return;

        let anchorX = 0;
        let anchorWidth = CARD_WIDTH;
        try {
            anchorX = anchor.get_transformed_position()[0];
            anchorWidth = anchor.width || anchorWidth;
        } catch {
            return;
        }

        const monitor = this._monitorFor(anchorX);
        let left = Math.round(anchorX + anchorWidth / 2 - CARD_WIDTH / 2);
        if (monitor) {
            left = Math.max(monitor.x + 8,
                Math.min(left, monitor.x + monitor.width - CARD_WIDTH - 8));
        }

        const height = Math.round(this.actor.height ||
            this.actor.get_preferred_height(CARD_WIDTH)[1]);
        const top = this._top(monitor, height);

        this.actor.set_position(left, top);
    }

    _monitorFor(x) {
        const monitors = Main.layoutManager.monitors ?? [];
        return monitors.find(m => x >= m.x && x <= m.x + m.width) ??
            Main.layoutManager.primaryMonitor;
    }

    // The card hangs off the panel edge, whichever edge the panel is on: Zorin
    // and other dash-to-panel style desktops put the bar at the bottom, GNOME
    // stock puts it at the top.
    _top(monitor, height) {
        const area = monitor ?? Main.layoutManager.primaryMonitor;
        const floor = (area?.y ?? 0) + 8;
        const ceiling = area ? area.y + area.height - 8 : global.stage.height - 8;

        let panelY = 0;
        let panelHeight = 32;
        try {
            panelY = Main.panel.get_transformed_position()[1] ?? 0;
            panelHeight = Main.panel.height || panelHeight;
        } catch {
            // panel not laid out yet: fall back to the monitor's top edge
        }

        const monitorMid = area ? area.y + area.height / 2 : panelY + panelHeight;
        const panelAtTop = panelY + panelHeight / 2 <= monitorMid;

        let top = panelAtTop
            ? panelY + panelHeight + PANEL_GAP
            : panelY - height - PANEL_GAP;

        top = Math.max(floor, Math.min(top, ceiling - height));

        // On a very short screen the clamp can shove a top-panel card over the
        // bar. If there is room above the bar, hang it there instead; otherwise
        // keep the clamped position so as much of the card as possible is seen.
        if (panelAtTop && top < panelY + panelHeight) {
            const above = panelY - height - PANEL_GAP;
            if (above >= floor && above + height <= ceiling)
                top = above;
        }

        return Math.round(top);
    }
}
