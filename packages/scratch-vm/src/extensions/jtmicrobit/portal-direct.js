/**
 * @file the common part of the portals that reach a micro:bit from the browser, without jtS3H
 *      jtmicrobit/portal-direct.js
 * @module scratch-vm/src/extension/jtmicrobit/portal-direct
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * Holds one session with a micro:bit running the jtBrickTiles micro:bit (jtUART) program, whatever
 * carries its lines, and settles connect and disconnect blocks that run at the same time.
 */

const Portal = require('./portal');

const MESSAGES = {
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
 * a connection to one micro:bit
 * @typedef {object} Session
 * @property {string} name the five letters
 * @property {string} version 'V1' or 'V2'
 * @property {string} program the versions that the program told
 * @property {boolean} closed whether it is closed or being closed
 * @property {import('./uart-lines')} lines the lines exchanged with the program
 * @property {function(string=): Promise} close closes it, giving the reason to the waiting commands;
 * resolves when the micro:bit can be opened again, and never rejects
 */

/**
 * a portal that keeps one session
 */
class DirectPortal extends Portal {
    constructor () {
        super();
        /** @type {?Session} */
        this._session = null;
        // The last session, which may still be closing.
        this._lastSession = null;
        // The connect() in progress, or the last one.
        this._connecting = Promise.resolve();
        // Counts connect() and disconnect(), so that a newer one stops a connect() in progress.
        this._attempt = 0;
    }

    /**
     * whether this browser can use this portal
     * @type {boolean}
     */
    get available () {
        return false;
    }

    /**
     * the message for a browser that cannot use this portal
     * @type {string}
     */
    get unsupportedMessage () {
        return this.failedMessage;
    }

    /**
     * open a session; ask the user for the micro:bit when that is needed
     * @param {string} name the five letters, or ''
     * @param {function(): void} check throws when a newer connect() or disconnect() has come
     * @returns {Promise<Session>} the session
     */
    _open (name, check) { // eslint-disable-line no-unused-vars
        return Promise.reject(failure(this.unsupportedMessage));
    }

    /**
     * connect to a micro:bit; the time that the user takes to choose one is not limited
     * @param {string} name the five letters, such as "zetit", or '' for any micro:bit
     * @returns {Promise<{result: boolean, message: string}>} JSON {name, version, program}
     */
    connect (name) {
        const attempt = ++this._attempt;
        // A connect() that is still going on gives up first, so that two never open the same micro:bit.
        this._connecting = this._connecting.then(() => this._connect(String(name).trim(), attempt));
        return this._connecting;
    }

    async _connect (name, attempt) {
        const check = () => {
            if (attempt !== this._attempt) throw failure(MESSAGES.interrupted);
        };
        if (!this.available) return {result: false, message: this.unsupportedMessage};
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

    // Close the session and wait until the micro:bit can be opened again, also after it was lost.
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

module.exports = {DirectPortal, MESSAGES, failure};
