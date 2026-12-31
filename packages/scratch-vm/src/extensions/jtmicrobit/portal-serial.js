/**
 * @file the portal to a micro:bit on a USB cable, through Web Serial
 *      jtmicrobit/portal-serial.js
 * @module scratch-vm/src/extension/jtmicrobit/portal-serial
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * Reaches a micro:bit whose program uses the jtBrickTiles extension of MakeCode (pxt-jtbricktiles).
 * Web Serial exists only in Chrome and Edge, on a page of https or localhost.
 *
 * The browser asks the user to choose a port once, and it does so only within about 5 seconds after
 * a click or a key. A port chosen before is used again without asking.
 */

const {DirectPortal, MESSAGES, failure} = require('./portal-direct');
const UartLines = require('./uart-lines');

/** the USB vendor ID of the interface chip of the micro:bit */
const USB_VENDOR_ID = 0x0d28;
const BAUD_RATE = 115200;
/** the size of the receive buffer of the browser (bytes) */
const BUFFER_SIZE = 4096;
/**
 * how long to wait for the program (ms): a V1 needs 1.3 seconds to start, and the browser must
 * still be allowed to ask for a port after this
 */
const HELLO_TIMEOUT = 3000;

const TEXTS = {
    unsupported: 'このブラウザではUSBで接続できません。ChromeかEdgeを使ってください。',
    canceled: 'micro:bitが選ばれませんでした。',
    needClick: 'micro:bitを選ぶ画面を出せませんでした。接続するブロックをクリックしてください。',
    busy: 'micro:bitのUSBを開けませんでした。MakeCodeなど、micro:bitを使っているほかのタブやアプリを閉じてください。',
    noProgram: 'micro:bitから返事がありません。jtBrickTilesの拡張機能を使ったプログラムを書き込んでください。',
    oldProgram: 'micro:bitのプログラムが古いため接続できません。MakeCodeでjtBrickTilesの拡張機能を使って作り直し、書き込んでください。'
};

/**
 * one open port, from open() to close()
 */
class SerialSession {
    /**
     * @param {SerialPort} port a port of Web Serial
     * @param {function(): void} onLost called once when the port is lost, such as on unplugging
     * @param {object} [linesOptions] the options of UartLines
     */
    constructor (port, onLost, linesOptions) {
        this.port = port;
        this.name = null;
        this.version = null;
        this.program = null;
        this._onLost = onLost;
        this._closing = null;
        this._reader = null;
        this._writer = null;
        this._reading = null;
        this.lines = new UartLines(text => this._write(text), linesOptions);
        this._handleDisconnect = () => this._lose();
    }

    get closed () {
        return this._closing !== null;
    }

    async open () {
        try {
            await this.port.open({baudRate: BAUD_RATE, bufferSize: BUFFER_SIZE});
        } catch {
            this.lines.close(MESSAGES.notConnected);
            throw failure(TEXTS.busy);
        }
        this.port.addEventListener('disconnect', this._handleDisconnect);
        this._writer = this.port.writable.getWriter();
        this._reading = this._readAll();
        // End a line that another page may have left unfinished.
        this._write('\n');
    }

    /**
     * ask the program for its versions and the name of the micro:bit
     * @param {number} timeout ms for each question
     */
    async greet (timeout) {
        const {program, version, old} = await this.lines.hello(timeout);
        if (!version) throw failure(old ? TEXTS.oldProgram : TEXTS.noProgram);
        const name = await this.lines.request('dn', {repeatable: true, timeout});
        if (!name.result) throw failure(TEXTS.noProgram);
        this.program = program;
        this.version = version;
        this.name = name.message;
    }

    _write (text) {
        if (this._closing || !this._writer) return;
        // The stream keeps the order of the writes, so two lines never mix.
        this._writer.write(new TextEncoder().encode(text)).catch(() => this._lose());
    }

    async _readAll () {
        const decoder = new TextDecoder('latin1');
        // After an error that is not fatal, such as an overrun, the port offers a new stream.
        while (this.port.readable && !this._closing) {
            this._reader = this.port.readable.getReader();
            try {
                for (;;) {
                    const {value, done} = await this._reader.read();
                    if (done) break;
                    this.lines.receive(decoder.decode(value, {stream: true}));
                }
            } catch {
                // The loop goes on with the new stream, or ends when there is none.
            } finally {
                this._reader.releaseLock();
            }
        }
        // Not awaited here, since closing waits for this loop.
        this._lose();
    }

    _lose () {
        if (this._closing) return;
        this.close(MESSAGES.lost);
        this._onLost();
    }

    /**
     * close the port; the commands that wait for a reply fail
     * @param {string} [reason] the message of those failures
     * @returns {Promise} resolves when the port can be opened again; never rejects
     */
    close (reason = MESSAGES.notConnected) {
        if (!this._closing) this._closing = this._close(reason);
        return this._closing;
    }

    async _close (reason) {
        this.lines.close(reason);
        this.port.removeEventListener('disconnect', this._handleDisconnect);
        // Each step fails when the cable is already unplugged; go on to the next one.
        const ignore = () => null;
        if (this._writer) {
            await this._writer.abort().catch(ignore);
            this._writer.releaseLock();
        }
        if (this._reader) await this._reader.cancel().catch(ignore);
        await this._reading;
        await this.port.close().catch(ignore);
    }
}

/**
 * a micro:bit on a USB cable
 */
class SerialPortal extends DirectPortal {
    /**
     * @param {?Serial} [serial] Web Serial; null where the browser does not have it
     * @param {object} [options] for tests
     * @param {number} [options.helloTimeout] ms
     * @param {object} [options.lines] the options of UartLines
     */
    constructor (
        serial = (typeof navigator === 'undefined' ? null : navigator.serial) || null,
        {helloTimeout = HELLO_TIMEOUT, lines} = {}
    ) {
        super();
        this._serial = serial;
        this._helloTimeout = helloTimeout;
        this._linesOptions = lines;
        // The names of the micro:bits found so far, by port.
        this._names = new WeakMap();
    }

    get available () {
        return Boolean(this._serial);
    }

    get unsupportedMessage () {
        return TEXTS.unsupported;
    }

    /**
     * open a port and check its program
     * @param {SerialPort} port a port of Web Serial
     * @returns {Promise<SerialSession>} the session; the port is closed again on a failure
     */
    async _start (port) {
        const session = new SerialSession(port, () => {
            if (this._session === session) this._session = null;
        }, this._linesOptions);
        await session.open();
        try {
            await session.greet(this._helloTimeout);
        } catch (error) {
            await session.close();
            throw error;
        }
        this._names.set(port, session.name);
        return session;
    }

    /**
     * look for a micro:bit among the ports that the user has allowed before
     * @param {string} name the five letters
     * @returns {Promise<?SerialSession>} the session, or null when it is not there
     */
    async _find (name) {
        const ports = (await this._allowedPorts()).filter(port => (this._names.get(port) || name) === name);
        // Ask all of them at once, to be in time for asking the user when none is the right one.
        const sessions = await Promise.all(ports.map(port => this._start(port).catch(() => null)));
        const found = sessions.find(session => session && session.name === name) || null;
        await Promise.all(sessions.map(session => (session && session !== found ? session.close() : null)));
        return found;
    }

    async _allowedPorts () {
        const ports = await this._serial.getPorts();
        return ports.filter(port => port.connected !== false && port.getInfo().usbVendorId === USB_VENDOR_ID);
    }

    // Let the user choose a port in the window of the browser.
    async _choosePort () {
        try {
            return await this._serial.requestPort({filters: [{usbVendorId: USB_VENDOR_ID}]});
        } catch (error) {
            throw failure(error.name === 'SecurityError' ? TEXTS.needClick : TEXTS.canceled);
        }
    }

    /**
     * open the micro:bit of a name, or the only one allowed before; ask the user when that fails
     * @param {string} name the five letters, or ''
     * @param {function(): void} check throws when a newer connect() or disconnect() has come
     * @returns {Promise<SerialSession>} the session
     */
    async _open (name, check) {
        if (name) {
            const found = await this._find(name);
            if (found) return found;
        } else {
            const ports = await this._allowedPorts();
            if (ports.length === 1) return this._start(ports[0]);
        }
        check();
        const session = await this._start(await this._choosePort());
        if (name && session.name !== name) {
            await session.close();
            throw failure(`選ばれたmicro:bitは [${session.name}] です。[${name}] を選んでください。`);
        }
        return session;
    }
}

module.exports = SerialPortal;
