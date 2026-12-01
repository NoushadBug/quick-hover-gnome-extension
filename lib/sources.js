// SPDX-License-Identifier: GPL-2.0-or-later
//
// Data layer: reads NetworkManager, BlueZ (via GnomeBluetooth) and the audio
// mixer in-process, and turns them into a flat "section" the card can render.
// No subprocesses, no files, no settings.

import GnomeBluetooth from 'gi://GnomeBluetooth?version=3.0';
import Gvc from 'gi://Gvc';
import NM from 'gi://NM';

const {AdapterState} = GnomeBluetooth;

const MAX_ROWS = 4;

const AP_FLAGS = NM['80211ApFlags'];
const AP_SECURITY_FLAGS = NM['80211ApSecurityFlags'];

// BlueZ reports freedesktop icon names without the "-symbolic" suffix.
const BT_ICONS = {
    'audio-headset': 'audio-headset-symbolic',
    'audio-headphones': 'audio-headphones-symbolic',
    'audio-speakers': 'audio-speakers-symbolic',
    'audio-card': 'audio-card-symbolic',
    'input-keyboard': 'input-keyboard-symbolic',
    'input-mouse': 'input-mouse-symbolic',
    'input-gaming': 'input-gaming-symbolic',
    'phone': 'phone-symbolic',
    'computer': 'computer-symbolic',
};

const BT_TAGS = {
    'audio-headset': 'Headset',
    'audio-headphones': 'Headphones',
    'audio-speakers': 'Speaker',
    'audio-card': 'Audio device',
    'input-keyboard': 'Keyboard',
    'input-mouse': 'Mouse',
    'input-gaming': 'Controller',
    'phone': 'Phone',
    'computer': 'Computer',
};

function btIcon(icon) {
    return BT_ICONS[icon] ?? 'bluetooth-active-symbolic';
}

function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
}

function byDefaultThenName(a, b) {
    if (a.isDefault !== b.isDefault)
        return a.isDefault ? -1 : 1;
    return a.label.localeCompare(b.label);
}

export class Sources {
    constructor() {
        this._nm = NM.Client.new(null);
        this._bt = new GnomeBluetooth.Client();
        this._gvc = new Gvc.MixerControl({name: 'quick-hover'});
        this._gvc.open();
    }

    read(kind) {
        switch (kind) {
        case 'wifi':
            return this._readWifi();
        case 'bluetooth':
            return this._readBluetooth();
        case 'audio':
            return this._readAudio();
        default:
            return null;
        }
    }

    destroy() {
        if (this._gvc) {
            try {
                this._gvc.close();
            } catch {
                // already closed
            }
        }
        this._gvc = null;
        this._nm = null;
        this._bt = null;
    }

    // ---------------------------------------------------------------- Wi-Fi

    _readWifi() {
        const section = {
            kind: 'wifi',
            title: 'Wi-Fi',
            icon: 'network-wireless-symbolic',
        };

        if (!this._nm?.wirelessEnabled) {
            return {
                ...section,
                badge: {text: 'Off', tone: 'muted'},
                rows: [
                    {kind: 'note', text: 'Wi-Fi is off'},
                    {kind: 'note', text: 'Turn it on from the system menu', dim: true},
                ],
            };
        }

        const active = this._wifiConnection();
        if (!active) {
            return {
                ...section,
                badge: {text: 'Disconnected', tone: 'warn'},
                rows: [
                    {kind: 'note', text: 'No wireless network connected'},
                    {kind: 'note', text: 'Pick a network from the system menu', dim: true},
                ],
            };
        }

        const device = active.get_devices()
            .find(d => d.get_device_type() === NM.DeviceType.WIFI) ?? null;
        const ap = device?.get_active_access_point() ?? null;

        const strength = Math.round(ap?.get_strength() ?? 0);
        const frequency = ap?.get_frequency() ?? 0;
        const channel = frequency ? NM.utils_wifi_freq_to_channel(frequency) : null;

        const rows = [{
            kind: 'primary',
            label: this._ssid(ap) ?? active.get_id() ?? 'Wi-Fi',
            value: `${strength}%`,
            bars: strength,
            sub: [
                this._security(ap),
                this._band(frequency),
                channel ? `ch ${channel}` : null,
            ].filter(Boolean).join(' · '),
        }];

        rows.push({kind: 'divider'});

        const ip4 = device?.get_ip4_config() ?? null;
        rows.push({
            kind: 'meta',
            label: 'Address',
            value: this._ipv4(ip4) ?? 'no IPv4 address',
        });

        const gateway = ip4?.get_gateway() ?? null;
        if (gateway)
            rows.push({kind: 'meta', label: 'Gateway', value: gateway});

        const dns = ip4 ? ip4.get_nameservers().map(n => String(n)).filter(Boolean) : [];
        if (dns.length)
            rows.push({kind: 'meta', label: 'DNS', value: dns.join(' · ')});

        const speed = this._speed(device?.get_bitrate() ?? 0);
        if (speed)
            rows.push({kind: 'meta', label: 'Link', value: speed});

        const iface = device?.get_iface() ?? null;
        if (iface)
            rows.push({kind: 'meta', label: 'Interface', value: iface});

        return {...section, badge: {text: 'Connected', tone: 'ok'}, rows};
    }

    _wifiConnection() {
        const wifi = this._nm.get_active_connections()
            .filter(a => a.get_connection_type() === '802-11-wireless');
        const primary = this._nm.get_primary_connection();
        if (primary && wifi.includes(primary))
            return primary;
        return wifi[0] ?? null;
    }

    _ssid(ap) {
        const bytes = ap?.get_ssid();
        if (!bytes)
            return null;
        const ssid = NM.utils_ssid_to_utf8(bytes.get_data());
        return ssid || null;
    }

    _security(ap) {
        if (!ap)
            return null;
        const legacy = ap.get_flags();
        const wpa = ap.get_wpa_flags();
        const rsn = ap.get_rsn_flags();

        if (rsn & AP_SECURITY_FLAGS.KEY_MGMT_SAE)
            return 'WPA3';
        if (rsn & AP_SECURITY_FLAGS.KEY_MGMT_EAP_SUITE_B_192)
            return 'WPA3 Enterprise';
        if (rsn & AP_SECURITY_FLAGS.KEY_MGMT_802_1X)
            return 'WPA2 Enterprise';
        if (rsn)
            return 'WPA2';
        if (wpa & AP_SECURITY_FLAGS.KEY_MGMT_802_1X)
            return 'WPA Enterprise';
        if (wpa)
            return 'WPA';
        if (legacy & AP_FLAGS.PRIVACY)
            return 'WEP';
        return 'Open';
    }

    _band(frequency) {
        if (!frequency)
            return null;
        if (frequency < 2500)
            return '2.4 GHz';
        if (frequency < 5925)
            return '5 GHz';
        return '6 GHz';
    }

    _ipv4(ip4) {
        const address = ip4?.get_addresses()?.[0] ?? null;
        if (!address)
            return null;
        try {
            return `${address.get_address()}/${address.get_prefix()}`;
        } catch {
            return address.get_address();
        }
    }

    _speed(kbps) {
        if (!kbps)
            return null;
        if (kbps < 1000)
            return `${kbps} kbps`;
        const mbps = kbps / 1000;
        return `${Number.isInteger(mbps) ? mbps : mbps.toFixed(1)} Mbps`;
    }

    // ------------------------------------------------------------- Bluetooth

    _readBluetooth() {
        const section = {
            kind: 'bluetooth',
            title: 'Bluetooth',
            icon: 'bluetooth-active-symbolic',
        };

        const state = this._bt?.default_adapter_state ?? AdapterState.ABSENT;
        const devices = this._btDevices();
        const connected = devices.filter(d => d.connected);
        const paired = devices.filter(d => d.paired).length;

        if (state === AdapterState.ABSENT) {
            return {
                ...section,
                badge: {text: 'Unavailable', tone: 'muted'},
                rows: [{kind: 'note', text: 'No Bluetooth adapter found'}],
            };
        }

        if (state !== AdapterState.ON) {
            const turningOn = state === AdapterState.TURNING_ON;
            return {
                ...section,
                badge: {text: turningOn ? 'Starting' : 'Off', tone: 'muted'},
                rows: [
                    {kind: 'note', text: turningOn ? 'Bluetooth is starting' : 'Bluetooth is off'},
                    {kind: 'note', text: 'Turn it on from the system menu', dim: true},
                ],
            };
        }

        const rows = [];
        if (connected.length === 0) {
            rows.push({kind: 'note', text: 'No devices connected'});
        } else {
            for (const device of connected.slice(0, MAX_ROWS)) {
                rows.push({
                    kind: 'device',
                    icon: btIcon(device.icon),
                    label: device.name,
                    sub: BT_TAGS[device.icon] ?? null,
                    value: device.battery ? `${device.battery}%` : 'Connected',
                    tone: 'ok',
                });
            }
            if (connected.length > MAX_ROWS) {
                rows.push({
                    kind: 'note',
                    dim: true,
                    text: `+${connected.length - MAX_ROWS} more connected`,
                });
            }
        }

        if (paired > 0) {
            rows.push({kind: 'divider'});
            rows.push({
                kind: 'meta',
                label: 'Paired',
                value: plural(paired, 'device', 'devices'),
            });
        }

        return {
            ...section,
            badge: connected.length > 0
                ? {text: `${connected.length} connected`, tone: 'ok'}
                : {text: 'On', tone: 'muted'},
            rows,
        };
    }

    _btDevices() {
        const devices = [];
        if (!this._bt)
            return devices;

        const model = this._bt.get_devices();
        for (let i = 0; i < model.get_n_items(); i++) {
            const device = model.get_item(i);
            devices.push({
                alias: device.alias,
                name: device.alias || device.name || device.address,
                icon: device.icon,
                connected: device.connected,
                paired: device.paired,
                battery: device.battery_percentage > 0
                    ? device.battery_percentage
                    : null,
            });
        }
        return devices;
    }

    // ----------------------------------------------------------------- Audio

    _readAudio() {
        const section = {
            kind: 'audio',
            title: 'Sound',
            icon: 'audio-speakers-symbolic',
        };

        const control = this._gvc;
        if (!control || control.get_state() !== Gvc.MixerControlState.READY) {
            return {
                ...section,
                badge: {text: 'Starting', tone: 'muted'},
                rows: [{kind: 'note', text: 'Audio service is starting'}],
            };
        }

        const max = control.get_vol_max_norm();
        const defaultOut = control.get_default_sink();
        const defaultIn = control.get_default_source();

        const sinks = control.get_sinks()
            .map(s => this._stream(s, max, defaultOut))
            .sort(byDefaultThenName);
        const sources = control.get_sources()
            .filter(s => !s.get_name().endsWith('.monitor'))
            .map(s => this._stream(s, max, defaultIn))
            .sort(byDefaultThenName);

        const rows = [];
        rows.push({kind: 'group', label: 'Output', count: sinks.length});
        rows.push(...this._streamRows(sinks, 'audio-speakers-symbolic'));
        rows.push({kind: 'divider'});
        rows.push({kind: 'group', label: 'Input', count: sources.length});
        rows.push(...this._streamRows(sources, 'audio-input-microphone-symbolic'));

        return {
            ...section,
            badge: {text: `${sinks.length} out · ${sources.length} in`, tone: 'muted'},
            rows,
        };
    }

    _stream(stream, max, defaultStream) {
        const ports = stream.get_ports();
        const port = ports.length > 0 ? stream.get_port() : null;
        // GvcMixerPort only exposes the raw port name (e.g. "[Out] HDMI1");
        // its human description is not annotated, so the raw name is used.
        const portName = port?.port ?? null;
        const name = stream.get_name();
        const description = (stream.get_description() || name).replace(/\s+/g, ' ').trim();

        // ALSA ports ("[Out] Speaker", "[Out] HDMI1") are the human-friendly
        // names; everything else is better served by the description itself.
        const label = portName?.startsWith('[')
            ? portName.replace(/^\[[^\]]*\]\s*/, '')
            : description;

        return {
            label,
            tag: this._audioTag(name, portName),
            volume: max > 0 ? Math.round(stream.volume / max * 100) : 0,
            muted: stream.is_muted,
            isDefault: defaultStream != null &&
                stream.get_name() === defaultStream.get_name(),
        };
    }

    _streamRows(streams, icon) {
        const rows = streams.slice(0, MAX_ROWS).map(stream => ({
            kind: 'device',
            icon,
            label: stream.label,
            sub: stream.tag,
            value: stream.muted ? 'Muted' : `${stream.volume}%`,
            dot: stream.isDefault,
            bar: stream.isDefault ? (stream.muted ? 0 : stream.volume) : null,
            tone: stream.muted ? 'warn' : (stream.isDefault ? 'accent' : null),
        }));

        if (streams.length > MAX_ROWS) {
            rows.push({
                kind: 'note',
                dim: true,
                text: `+${streams.length - MAX_ROWS} more`,
            });
        }
        return rows;
    }

    _audioTag(name, portName) {
        if (name.startsWith('bluez'))
            return 'Bluetooth';
        if (/hdmi|displayport/i.test(portName ?? ''))
            return 'Display';
        if (name.includes('usb-'))
            return 'USB';
        if (name.startsWith('alsa_'))
            return 'Built-in';
        return null;
    }
}
