/**
 * @file the portal to a micro:bit, shared by the micro:bit (GATT) and micro:bit (jtUART) extensions
 *      jtmicrobit/portal.js
 * @module scratch-vm/src/extension/jtmicrobit/portal
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * A portal is the way an extension reaches its micro:bit, such as through jtS3H (HelperPortal).
 * Every portal offers the same operations with the meaning of the micro:bit requests of jtS3H,
 * so that the polling and the hats of an extension work the same whichever portal it uses:
 * a portal that receives notifications keeps the latest one for notified(), and keeps the
 * events of the UART program for uartEvents().
 *
 * Every operation resolves to {result, message} and never rejects; result is false on a failure,
 * with the reason in message. GATT values are hex strings, as jtS3H relays them.
 */

/**
 * @typedef {object} PortalResponse
 * @property {boolean} result true on success
 * @property {string} message the value, or the reason of a failure
 */

/**
 * the operations of a portal; a portal overrides those it supports
 */
class Portal {
    /**
     * a value that changes whenever the portal loses every connection at once, such as when the
     * WebSocket to jtS3H reconnects; an extension then forgets its micro:bit
     * @type {number}
     */
    get generation () {
        return 0;
    }

    /**
     * the message for a failure of the portal itself
     * @type {string}
     */
    get failedMessage () {
        return 'micro:bitとの通信に失敗しました。';
    }

    /**
     * the response of an operation that the portal does not offer
     * @param {string} operation the name of the operation
     * @returns {Promise<PortalResponse>} a failure
     */
    _unsupported (operation) {
        return Promise.resolve({result: false, message: `${operation} is not available on this portal.`});
    }

    /**
     * connect to a micro:bit
     * @param {string} name advertisement name, such as "BBC micro:bit [zetit]"
     * @param {?number} [timeout] ms
     * @returns {Promise<PortalResponse>} JSON from the portal, such as {name, subscribed}
     */
    connect (name, timeout) { // eslint-disable-line no-unused-vars
        return this._unsupported('connect');
    }

    /**
     * disconnect the micro:bit
     * @returns {Promise<PortalResponse>} 'disconnected' or 'not connected'
     */
    disconnect () {
        return this._unsupported('disconnect');
    }

    /**
     * @returns {Promise<PortalResponse>} JSON {connected, name, ...}
     */
    status () {
        return this._unsupported('status');
    }

    /**
     * read a characteristic
     * @param {string} characteristic name, such as "buttonAState"
     * @returns {Promise<PortalResponse>} hex
     */
    read (characteristic) { // eslint-disable-line no-unused-vars
        return this._unsupported('read');
    }

    /**
     * write a characteristic
     * @param {string} characteristic name
     * @param {string} hex the value
     * @returns {Promise<PortalResponse>} 'OK'
     */
    write (characteristic, hex) { // eslint-disable-line no-unused-vars
        return this._unsupported('write');
    }

    /**
     * the latest notification of a characteristic; for microbitEvent, every event since the last call
     * @param {string} characteristic name
     * @returns {Promise<PortalResponse>} hex, or '' if none yet
     */
    notified (characteristic) { // eslint-disable-line no-unused-vars
        return this._unsupported('notified');
    }

    /**
     * forget the latest notification of a characteristic
     * @param {string} characteristic name
     * @returns {Promise<PortalResponse>} 'OK'
     */
    forget (characteristic) { // eslint-disable-line no-unused-vars
        return this._unsupported('forget');
    }

    /**
     * run a command of the jtBrickTiles micro:bit (jtUART) program
     * @param {string} line command and arguments
     * @param {?number} [timeout] ms
     * @returns {Promise<PortalResponse>} the reply; result is false for a reply starting with '?'
     */
    uart (line, timeout) { // eslint-disable-line no-unused-vars
        return this._unsupported('uart');
    }

    /**
     * the same as uart(), for repeated reads such as a sensor: a portal does not log it
     * @param {string} line command and arguments
     * @param {?number} [timeout] ms
     * @returns {Promise<PortalResponse>} the reply
     */
    uartRead (line, timeout) { // eslint-disable-line no-unused-vars
        return this._unsupported('uartread');
    }

    /**
     * the events of the UART program since the last call
     * @returns {Promise<PortalResponse>} JSON array of events such as "b A"
     */
    uartEvents () {
        return this._unsupported('uartevents');
    }
}

module.exports = Portal;
