/**
 * @file the portal to a micro:bit through jtS3H
 *      jtmicrobit/portal-helper.js
 * @module scratch-vm/src/extension/jtmicrobit/portal-helper
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * jtS3H connects to the micro:bit over Bluetooth and takes the micro:bit requests (target
 * `microbit`) as text; it also numbers the lines of the UART program and splits them.
 */

const Portal = require('./portal');

/**
 * a micro:bit through jtS3H
 */
class HelperPortal extends Portal {
    /**
     * @param {import('../../io/helper')} helper the client to jtS3H (runtime.ioDevices.helper)
     */
    constructor (helper) {
        super();
        this._helper = helper;
    }

    // jtS3H disconnects the micro:bit when the WebSocket reconnects.
    get generation () {
        return this._helper.connectionGeneration;
    }

    get failedMessage () {
        return 'jtS3Hとの通信に失敗しました。jtS3Hが起動しているか確認してください。';
    }

    /**
     * send a micro:bit request to jtS3H
     * @param {string} command the request, such as "read buttonAState"
     * @param {?number} timeout ms, or null for the default of the helper
     * @returns {Promise<{result: boolean, message: string}>} the response of jtS3H
     */
    _request (command, timeout = null) {
        return Promise.resolve(this._helper.request(command, 'microbit', 'sync', timeout))
            .then(response => {
                if (!response) return {result: false, message: this.failedMessage};
                return {result: Boolean(response.result), message: String(response.message)};
            });
    }

    connect (name, timeout = null) {
        return this._request(`connect ${name}`, timeout);
    }

    disconnect () {
        return this._request('disconnect');
    }

    status () {
        return this._request('status');
    }

    read (characteristic) {
        return this._request(`read ${characteristic}`);
    }

    write (characteristic, hex) {
        return this._request(`write ${characteristic} ${hex}`);
    }

    notified (characteristic) {
        return this._request(`notified ${characteristic}`);
    }

    forget (characteristic) {
        return this._request(`forget ${characteristic}`);
    }

    uart (line, timeout = null) {
        return this._request(`uart ${line}`, timeout);
    }

    uartRead (line, timeout = null) {
        return this._request(`uartread ${line}`, timeout);
    }

    uartEvents () {
        return this._request('uartevents');
    }
}

module.exports = HelperPortal;
