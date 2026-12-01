// SPDX-License-Identifier: GPL-2.0-or-later
//
// Quick Hover — hover the Wi-Fi, Bluetooth or sound glyph in the top bar and a
// small card appears with live details. The panel itself is untouched: this
// only listens to the glyphs the system button already draws.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {HoverCard} from './lib/card.js';
import {Sources} from './lib/sources.js';

const SHOW_DELAY = 180;        // ms on a glyph before the card shows
const HIDE_DELAY = 260;        // ms outside both areas before it hides
const REFRESH_INTERVAL = 1000; // live refresh while the card is visible
const RESOLVE_RETRY = 250;
const RESOLVE_ATTEMPTS = 20;

export default class QuickHoverExtension extends Extension {
    enable() {
        this._sources = new Sources();

        this._card = new HoverCard();
        this._card.onEnter = () => this._cancelHide();
        this._card.onLeave = () => this._scheduleHide(HIDE_DELAY);
        this._card.onClick = () => this._hideNow();

        this._kind = null;
        this._anchor = null;
        this._showId = 0;
        this._hideId = 0;
        this._refreshId = 0;
        this._watchId = 0;
        this._resolveId = 0;
        this._targets = [];

        this._quickSettings = Main.panel.statusArea.quickSettings ?? null;
        if (this._quickSettings?.menu) {
            this._quickSettings.menu.connectObject(
                'open-state-changed', (menu, open) => {
                    if (open)
                        this._hideNow();
                },
                this);
        }

        this._resolveTargets(0);
    }

    disable() {
        this._hideNow();

        if (this._resolveId) {
            GLib.source_remove(this._resolveId);
            this._resolveId = 0;
        }

        for (const target of this._targets) {
            try {
                target.actor.disconnectObject(this);
            } catch {
                // actor already destroyed
            }
        }
        this._targets = [];

        try {
            this._quickSettings?.menu?.disconnectObject(this);
        } catch {
            // menu already destroyed
        }
        this._quickSettings = null;

        this._card?.destroy();
        this._card = null;

        this._sources?.destroy();
        this._sources = null;
    }

    // ---------------------------------------------------------- glyph binding

    _resolveTargets(attempt) {
        const quickSettings = this._quickSettings;
        if (!quickSettings || !this._card)
            return;

        // The four boxes the system button draws in the panel. Private to the
        // shell, but stable for the whole 45–48 generation.
        const glyphs = [
            ['wifi', quickSettings._network],
            ['bluetooth', quickSettings._bluetooth],
            ['audio', quickSettings._volumeOutput],
            ['audio', quickSettings._volumeInput],
        ].filter(([, actor]) => actor != null);

        if (glyphs.length === 0 && attempt < RESOLVE_ATTEMPTS) {
            this._resolveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RESOLVE_RETRY, () => {
                this._resolveId = 0;
                this._resolveTargets(attempt + 1);
                return GLib.SOURCE_REMOVE;
            });
            return;
        }

        for (const [kind, actor] of glyphs) {
            if (this._targets.some(target => target.actor === actor))
                continue;

            actor.connectObject(
                'enter-event', () => {
                    this._onGlyphEnter(kind, actor);
                    return Clutter.EVENT_PROPAGATE;
                },
                'leave-event', () => {
                    this._scheduleHide(HIDE_DELAY);
                    return Clutter.EVENT_PROPAGATE;
                },
                this);

            this._targets.push({actor, kind});
        }

        console.debug(`Quick Hover: bound ${this._targets.length} top-bar glyph(s)`);
    }

    _onGlyphEnter(kind, actor) {
        if (this._quickSettings?.menu?.isOpen)
            return;

        this._kind = kind;
        this._anchor = actor;
        this._cancelHide();

        if (this._card.visible) {
            this._cancelShow();
            this._refreshCard();
            return;
        }

        if (this._showId)
            return;

        this._showId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SHOW_DELAY, () => {
            this._showId = 0;
            this._reveal();
            return GLib.SOURCE_REMOVE;
        });
    }

    _reveal() {
        if (!this._kind || !this._anchor || !this._anchor.visible || !this._card)
            return;

        const section = this._sources.read(this._kind);
        if (!section)
            return;

        this._card.show(section, this._anchor);
        this._startRefresh();
        this._startPointerWatch();
    }

    // -------------------------------------------------------------- refreshing

    _refreshCard() {
        if (!this._card?.visible || !this._kind)
            return;

        const section = this._sources.read(this._kind);
        if (!section)
            return;

        this._card.update(section);
        this._card.reposition(this._anchor);
    }

    _startRefresh() {
        if (this._refreshId)
            return;

        this._refreshId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REFRESH_INTERVAL, () => {
            if (!this._card?.visible) {
                this._refreshId = 0;
                return GLib.SOURCE_REMOVE;
            }
            this._refreshCard();
            return GLib.SOURCE_CONTINUE;
        });
    }

    // ----------------------------------------------------------- pointer watch

    _startPointerWatch() {
        if (this._watchId)
            return;

        this._watchId = global.stage.connect('captured-event',
            (actor, event) => this._onStageEvent(event));
    }

    _onStageEvent(event) {
        const type = event.type();

        if (type === Clutter.EventType.MOTION ||
            type === Clutter.EventType.TOUCH_UPDATE) {
            const [x, y] = event.get_coords();
            if (this._inside(this._anchor, x, y) || this._inside(this._card?.actor, x, y))
                this._cancelHide();
            else
                this._scheduleHide(HIDE_DELAY);
        } else if (type === Clutter.EventType.BUTTON_PRESS) {
            const [x, y] = event.get_coords();
            if (!this._inside(this._card?.actor, x, y))
                this._hideNow();
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _inside(actor, x, y) {
        if (!actor)
            return false;
        try {
            const [ax, ay] = actor.get_transformed_position();
            return x >= ax && x <= ax + actor.width &&
                y >= ay && y <= ay + actor.height;
        } catch {
            return false;
        }
    }

    // ----------------------------------------------------------------- timers

    _scheduleHide(delay) {
        this._cancelShow();
        if (this._hideId || !this._card?.visible)
            return;

        this._hideId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._hideId = 0;
            this._hideIfPointerOutside();
            return GLib.SOURCE_REMOVE;
        });
    }

    _hideIfPointerOutside() {
        const [x, y] = this._pointer();
        if (this._inside(this._anchor, x, y) || this._inside(this._card?.actor, x, y))
            return;
        this._hideNow();
    }

    _pointer() {
        try {
            const [x, y] = global.get_pointer();
            return [x, y];
        } catch {
            return [-1, -1];
        }
    }

    _hideNow() {
        this._cancelShow();
        this._cancelHide();

        if (this._watchId) {
            global.stage.disconnect(this._watchId);
            this._watchId = 0;
        }
        if (this._refreshId) {
            GLib.source_remove(this._refreshId);
            this._refreshId = 0;
        }

        this._kind = null;
        this._anchor = null;
        this._card?.hide();
    }

    _cancelShow() {
        if (!this._showId)
            return;
        GLib.source_remove(this._showId);
        this._showId = 0;
    }

    _cancelHide() {
        if (!this._hideId)
            return;
        GLib.source_remove(this._hideId);
        this._hideId = 0;
    }

}
