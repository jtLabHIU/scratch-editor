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

const Portal = require('./portal');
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
/** the reply of "hi": the protocol version and the version of the micro:bit */
const PROGRAM_PATTERN = /^jtBrickTiles-uart \d+ (V\d)$/;
/** the start of the reply of a program made before jtBrickTiles got its name */
const OLD_PROGRAM_NAME = 'jtScratch-uart ';

const MESSAGES = {
    unsupported: 'このブラウザではUSBで接続できません。ChromeかEdgeを使ってください。',
    canceled: 'micro:bitが選ばれませんでした。',
    needClick: 'micro:bitを選ぶ画面を出せませんでした。接続するブロックをクリックしてください。',
    busy: 'micro:bitのUSBを開けませんでした。MakeCodeなど、micro:bitを使っているほかのタブやアプリを閉じてください。',
    noProgram: 'micro:bitから返事がありません。jtBrickTilesの拡張機能を使ったプログラムを書き込んでください。',
    oldProgram: 'micro:bitのプログラムが古いため接続できません。MakeCodeでjtBrickTilesの拡張機能を使って作り直し、書き込んでください。',
    interrupted: 'micro:bitへの接続を中止しました。',
    lost: 'micro:bitとの接続が切れました。',
    notConnected: 'micro:bitに接続していません。'
};

/**
 * a failure to show to the user
 * @param {string} message the reason
 * @returns {Error} the error, marked as made here
 */
const failure = message => Object.assign(new Error(message), {forUser: true});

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
            throw failure(MESSAGES.busy);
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
        const hello = await this.lines.request('hi', {repeatable: true, timeout});
        const [, version] = PROGRAM_PATTERN.exec(hello.message) || [];
        if (!hello.result || !version) {
            const old = this.lines.oldProgram || (hello.result && hello.message.startsWith(OLD_PROGRAM_NAME));
            throw failure(old ? MESSAGES.oldProgram : MESSAGES.noProgram);
        }
        const name = await this.lines.request('dn', {repeatable: true, timeout});
        if (!name.result) throw failure(MESSAGES.noProgram);
        this.program = hello.message;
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
class SerialPortal extends Portal {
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
        this._session = null;
        // The last session, which may still be closing its port.
        this._lastSession = null;
        // The connect() in progress, or the last one.
        this._connecting = Promise.resolve();
        // The names of the micro:bits found so far, by port.
        this._names = new WeakMap();
        // Counts connect() and disconnect(), so that a newer one stops a connect() in progress.
        this._attempt = 0;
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
            throw failure(error.name === 'SecurityError' ? MESSAGES.needClick : MESSAGES.canceled);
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

    /**
     * connect to a micro:bit; the time that the user takes to choose one is not limited
     * @param {string} name the five letters, such as "zetit", or '' for any micro:bit
     * @returns {Promise<{result: boolean, message: string}>} JSON {name, version, program}
     */
    connect (name) {
        const attempt = ++this._attempt;
        // A connect() that is still going on gives up first, so that two never open the same port.
        this._connecting = this._connecting.then(() => this._connect(String(name).trim(), attempt));
        return this._connecting;
    }

    async _connect (name, attempt) {
        const check = () => {
            if (attempt !== this._attempt) throw failure(MESSAGES.interrupted);
        };
        if (!this._serial) return {result: false, message: MESSAGES.unsupported};
        try {
            check();
            await this._closeSession();
            const session = await this._open(name, check);
            if (attempt !== this._attempt) {
                await session.close();
                check();
            }
            if (session.closed) throw failure(MESSAGES.lost);
            this._session = this._lastSession = session;
            const {version, program} = session;
            return {result: true, message: JSON.stringify({name: session.name, version, program})};
        } catch (error) {
            return {result: false, message: error.forUser ? error.message : this.failedMessage};
        }
    }

    // Close the port and wait until it can be opened again, also after it was lost.
    async _closeSession () {
        const connected = Boolean(this._session);
        this._session = null;
        if (this._lastSession) await this._lastSession.close();
        return connected;
    }

    async disconnect () {
        this._attempt++;
        return {result: true, message: await this._closeSession() ? 'disconnected' : 'not connected'};
    }

    status () {
        const name = this._session ? this._session.name : null;
        return Promise.resolve({result: true, message: JSON.stringify({connected: Boolean(name), name})});
    }

    _request (line, options) {
        if (!this._session) return Promise.resolve({result: false, message: MESSAGES.notConnected});
        return this._session.lines.request(line, options);
    }

    uart (line, timeout = null) {
        return this._request(line, {timeout});
    }

    uartRead (line, timeout = null) {
        return this._request(line, {repeatable: true, timeout});
    }

    uartEvents () {
        const events = this._session ? this._session.lines.takeEvents() : [];
        return Promise.resolve({result: true, message: JSON.stringify(events)});
    }
}

module.exports = SerialPortal;
