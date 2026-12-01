// Headless sanity check for the data layer (no shell needed).
//
//   GI_TYPELIB_PATH=/usr/lib/gnome-shell:/usr/lib/x86_64-linux-gnu/girepository-1.0 \
//   LD_LIBRARY_PATH=/usr/lib/gnome-shell gjs -m tests/data.js

import GLib from 'gi://GLib';

import {Sources} from '../lib/sources.js';

const sources = new Sources();
const loop = GLib.MainLoop.new(null, false);
let attempts = 0;

GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
    const audio = sources.read('audio');
    const starting = audio.badge.text === 'Starting';

    if (starting && ++attempts < 25)
        return GLib.SOURCE_CONTINUE;

    let failed = false;
    for (const kind of ['wifi', 'bluetooth', 'audio']) {
        const section = sources.read(kind);
        print(`\n=== ${kind.toUpperCase()} ===`);
        print(JSON.stringify(section, null, 2));
        if (!section || !Array.isArray(section.rows) || section.rows.length === 0) {
            print(`FAIL: ${kind} produced no rows`);
            failed = true;
        }
    }

    sources.destroy();
    loop.quit();
    print(failed ? '\nRESULT: FAIL' : '\nRESULT: OK');
    return GLib.SOURCE_REMOVE;
});

loop.run();
