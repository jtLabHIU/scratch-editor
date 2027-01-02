/**
 * @file the portal to a micro:bit over Bluetooth, through Web Bluetooth
 *      jtmicrobit/portal-bluetooth.js
 * @module scratch-vm/src/extension/jtmicrobit/portal-bluetooth
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * Reaches a micro:bit running the jtBrickTiles micro:bit (jtUART) program over its Bluetooth UART service.
 * Web Bluetooth exists only in Chrome and Edge, on a page of https or localhost.
 *
 * The browser asks the user to choose a micro:bit, and it does so only within about 5 seconds after a
 * click or a key. A micro:bit chosen before is used again without asking until the page is reloaded.
 *
 * Bluetooth itself repeats what was lost, so the lines have no check and are not sent again; the
 * program for the V1 has no memory for either.
 */

const {NAME_PREFIX, deviceName, isDesktop} = require('./common');
const {DirectPortal, MESSAGES, failure} = require('./portal-direct');
const UartLines = require('./uart-lines');

const UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
/** from the micro:bit; the names of the two are those of the micro:bit, not those of Nordic */
const UART_TX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
/** to the micro:bit */
const UART_RX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
/** the most that one write carries (bytes) */
const CHUNK = 20;

/** how long to wait for a micro:bit that may be out of reach or turned off (ms) */
const CONNECT_TIMEOUT = 15000;
/** how long to wait for the answer of the program to "hi" (ms) */
const HELLO_TIMEOUT = 5000;
/**
 * a V2 sometimes stops sending for good while the link stays up. A read answers at once, so when one has
 * waited this long with nothing else coming, ask for the versions, and connect again without an answer (ms)
 */
const STALL_AFTER = 10000;
/** the most to wait for the notice that the link was closed (ms) */
const CLOSE_TIMEOUT = 1000;

const TEXTS = {
    unsupported: 'jtS3Hにつながりません。jtS3Hを起動するか、ChromeかEdgeでこのページを開いてください。',
    turnedOff: 'Bluetoothを使えません。パソコンのBluetoothがオンになっているか確認してください。',
    needClick: 'micro:bitを選ぶ画面を出せませんでした。接続するブロックをクリックしてください。',
    unreachable: 'micro:bitに接続できません。電源が入っているか、ほかのパソコンやアプリとつながっていないか確認してください。',
    noProgram: 'micro:bitに、jtBrickTilesのmicro:bit (jtUART)のプログラムを書き込んでください。',
    oldProgram: 'micro:bitのプログラムが古いため接続できません。新しいmicro:bit (jtUART)のプログラムを書き込んでください。',
    stalled: 'micro:bitの送信が止まったため、つなぎ直しました。'
};

/**
 * @returns {?Bluetooth} Web Bluetooth of this browser, or null when it cannot be used
 */
const findBluetooth = function () {
    return (typeof navigator === 'undefined' || isDesktop()) ? null : (navigator.bluetooth || null);
};

/**
 * one connection, from open() to close()
 */
class BluetoothSession {
    /**
     * @param {BluetoothDevice} device a micro:bit of Web Bluetooth
     * @param {function(): void} onLost called once when the connection is lost
     */
    constructor (device, onLost) {
        this.device = device;
        this.name = device.name.replace(/^.*\[(.*)\]\s*$/, '$1');
        this.version = null;
        this.program = null;
        /** when the last bytes came */
        this.received = Date.now();
        this._onLost = onLost;
        this._closing = null;
        this._rx = null;
        this._tx = null;
        // One GATT operation at a time, and the pieces of two lines never mix.
        this._writing = Promise.resolve();
        this._decoder = new TextDecoder('latin1');
        this.lines = new UartLines(text => this._write(text), {check: false, resendDelays: []});
        this._handleDisconnect = () => this._lose();
        this._handleValue = event => {
            this.received = Date.now();
            this.lines.receive(this._decoder.decode(event.target.value));
        };
    }

    get closed () {
        return this._closing !== null;
    }

    /**
     * connect and find the UART service
     * @param {number} timeout ms for the connection, which does not end by itself out of reach
     */
    async open (timeout) {
        this.device.addEventListener('gattserverdisconnected', this._handleDisconnect);
        let timer = null;
        const late = new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(failure(TEXTS.unreachable)), timeout);
        });
        try {
            await Promise.race([this._setUp(), late]);
        } catch (error) {
            if (error.forUser) throw error;
            // The link is there, but not the service.
            if (error.name === 'NotFoundError') throw failure(TEXTS.noProgram);
            throw Object.assign(failure(TEXTS.unreachable), {retry: true});
        } finally {
            clearTimeout(timer);
        }
    }

    async _setUp () {
        const server = await this.device.gatt.connect();
        const service = await server.getPrimaryService(UART_SERVICE);
        this._rx = await service.getCharacteristic(UART_RX);
        const tx = await service.getCharacteristic(UART_TX);
        if (this._closing) return;
        this._tx = tx;
        tx.addEventListener('characteristicvaluechanged', this._handleValue);
        await tx.startNotifications();
    }

    /**
     * ask the program for its versions
     * @param {number} timeout ms
     */
    async greet (timeout) {
        const {program, version, old} = await this.lines.hello(timeout);
        if (this._closing) throw Object.assign(failure(MESSAGES.lost), {retry: true});
        if (!version) throw failure(old ? TEXTS.oldProgram : TEXTS.noProgram);
        this.program = program;
        this.version = version;
    }

    _write (text) {
        const data = Uint8Array.from(text, character => character.charCodeAt(0));
        this._writing = this._writing.then(async () => {
            for (let offset = 0; offset < data.length; offset += CHUNK) {
                if (this._closing) return;
                await this._rx.writeValueWithResponse(data.slice(offset, offset + CHUNK));
            }
        }).catch(() => {
            // The micro:bit may hold a part of the line, which the next line would be added to.
            this._lose();
        });
    }

    _lose () {
        if (this._closing) return;
        this.close(MESSAGES.lost);
        this._onLost();
    }

    // The notice of the disconnect must not reach the next session with the same micro:bit.
    _waitDisconnected () {
        if (!this.device.gatt.connected) return Promise.resolve();
        return new Promise(resolve => {
            const timer = setTimeout(resolve, CLOSE_TIMEOUT);
            this.device.addEventListener('gattserverdisconnected', () => {
                clearTimeout(timer);
                resolve();
            }, {once: true});
        });
    }

    close (reason = MESSAGES.notConnected) {
        if (!this._closing) {
            this._closing = this._waitDisconnected();
            this.lines.close(reason);
            this.device.removeEventListener('gattserverdisconnected', this._handleDisconnect);
            if (this._tx) this._tx.removeEventListener('characteristicvaluechanged', this._handleValue);
            // This also stops a connection in progress, and does nothing when the link is lost.
            this.device.gatt.disconnect();
        }
        return this._closing;
    }
}

/**
 * a micro:bit over Bluetooth
 */
class BluetoothPortal extends DirectPortal {
    /**
     * @param {?Bluetooth} [bluetooth] Web Bluetooth; null where it cannot be used
     * @param {object} [options] for tests
     * @param {number} [options.connectTimeout] ms
     * @param {number} [options.helloTimeout] ms
     * @param {number} [options.stallAfter] ms
     */
    constructor (bluetooth = findBluetooth(), {
        connectTimeout = CONNECT_TIMEOUT, helloTimeout = HELLO_TIMEOUT, stallAfter = STALL_AFTER
    } = {}) {
        super();
        this._bluetooth = bluetooth;
        this._connectTimeout = connectTimeout;
        this._helloTimeout = helloTimeout;
        this._stallAfter = stallAfter;
        // The micro:bits that the user has chosen on this page, by advertisement name.
        this._devices = new Map();
        // The session whose sending is being checked, and whether it is being connected again.
        this._checking = null;
        this._recovering = false;
    }

    get available () {
        return Boolean(this._bluetooth);
    }

    get unsupportedMessage () {
        return TEXTS.unsupported;
    }

    /**
     * let the user choose a micro:bit in the window of the browser
     * @param {string} name advertisement name of the only one to show, or '' for every micro:bit
     * @returns {Promise<BluetoothDevice>} the chosen one
     */
    async _choose (name) {
        try {
            return await this._bluetooth.requestDevice({
                filters: [name ? {name} : {namePrefix: NAME_PREFIX}],
                optionalServices: [UART_SERVICE]
            });
        } catch (error) {
            if (error.name === 'SecurityError') throw failure(TEXTS.needClick);
            if (!await this._bluetooth.getAvailability()) throw failure(TEXTS.turnedOff);
            throw failure(`${name || 'micro:bit'} が選ばれませんでした。名前と、電源が入っているかを確認してください。`);
        }
    }

    async _open (name, check) {
        const fullName = name ? deviceName(name) : '';
        const known = this._devices.get(fullName);
        const device = known || await this._choose(fullName);
        check();
        try {
            const session = await this._start(device);
            this._devices.set(device.name, device);
            return session;
        } catch (error) {
            // Let the user choose again the next time.
            this._devices.delete(device.name);
            throw error;
        }
    }

    /**
     * open a session and check the program
     * @param {BluetoothDevice} device a micro:bit of Web Bluetooth
     * @param {boolean} [again] whether this is the second time
     * @returns {Promise<BluetoothSession>} the session; the micro:bit is disconnected again on a failure
     */
    async _start (device, again = false) {
        const session = new BluetoothSession(device, () => {
            if (this._session === session) this._session = null;
        });
        try {
            await session.open(this._connectTimeout);
            await session.greet(this._helloTimeout);
            return session;
        } catch (error) {
            await session.close();
            // On Windows, a connection soon after a disconnect is sometimes lost while it is set up.
            if (error.retry && !again) return this._start(device, true);
            throw error;
        }
    }

    status () {
        // The extension keeps its micro:bit while it is being connected again.
        if (this._recovering) {
            return Promise.resolve({result: true, message: JSON.stringify({connected: true, name: null})});
        }
        return super.status();
    }

    disconnect () {
        this._recovering = false;
        return super.disconnect();
    }

    uartRead (line, timeout = null) {
        const session = this._session;
        const reply = super.uartRead(line, timeout);
        if (session) this._watchStall(session, reply);
        return reply;
    }

    /**
     * look for a stop until a read ends. Something else may come after the read and only then may the
     * sending stop, so one look is not enough.
     * @param {BluetoothSession} session the session of the read
     * @param {Promise} reply settles when the read ends
     */
    _watchStall (session, reply) {
        let timer = null;
        let waiting = true;
        const lookAfter = delay => {
            timer = setTimeout(async () => {
                await this._checkStall(session);
                if (!waiting || this._session !== session) return;
                const rest = session.received + this._stallAfter - Date.now();
                lookAfter(rest > 0 ? rest : this._stallAfter);
            }, delay);
        };
        lookAfter(this._stallAfter);
        reply.then(() => {
            waiting = false;
            clearTimeout(timer);
        });
    }

    /**
     * a read has waited long: when nothing comes from the micro:bit any more, connect it again, which
     * starts its sending
     * @param {BluetoothSession} session the session of the read
     */
    async _checkStall (session) {
        const isQuiet = () => this._session === session && this._checking !== session &&
            Date.now() - session.received >= this._stallAfter;
        if (!isQuiet()) return;
        this._checking = session;
        const {version} = await session.lines.hello(this._helloTimeout);
        this._checking = null;
        if (version || !isQuiet()) return;
        const attempt = this._attempt;
        this._recovering = true;
        this._session = null;
        // A connect() that comes now waits for the end of this one.
        this._connecting = this._connecting.then(async () => {
            await session.close(TEXTS.stalled);
            const next = attempt === this._attempt ? await this._start(session.device).catch(() => null) : null;
            if (attempt !== this._attempt) {
                if (next) await next.close();
                return;
            }
            this._recovering = false;
            if (next && !next.closed) this._session = this._lastSession = next;
        });
    }

    connect (name) {
        this._recovering = false;
        return super.connect(name);
    }
}

module.exports = BluetoothPortal;
