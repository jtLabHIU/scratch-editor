/**
 * @file the lines exchanged with the jtScratch micro:bit (UART) program
 *      jtmicrobit/uart-lines.js
 * @module scratch-vm/src/extension/jtmicrobit/uart-lines
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * A command is sent as "<ID> <command> [arguments]" and answered with "<ID> <value>", or with
 * "<ID> ?<reason>" on an error. A line starting with "!" is an event. Any other line, such as the
 * output of the user's own program, is ignored.
 *
 * A reply may be lost on the way, so a line without a reply is sent again with the same ID. The
 * program (jtScratch-uart 3 or later) runs a command only once for the same ID and repeats its reply.
 */

/** a line of the program holds up to 61 bytes, including the ID and the newline */
const MAX_LINE = 61;
/** the oldest events are dropped when nobody takes them */
const MAX_EVENTS = 64;
/** characters to keep without a newline; more than this is not a line of the program */
const MAX_PENDING = 512;
/** every ID has four digits, so that the end of a damaged one is never another ID */
const FIRST_ID = 1000;
const LAST_ID = 9999;
/** how long to wait for a reply, such as that of the calibration of the compass (ms) */
const REPLY_TIMEOUT = 180000;
/** how long to wait before sending a line again; the last one repeats (ms) */
const RESEND_DELAYS = [300, 600, 1200, 2400, 5000];

class UartLines {
    /**
     * @param {function(string): void} send sends text to the micro:bit
     * @param {object} [options] for tests
     * @param {number[]} [options.resendDelays] ms before each repetition; the last one repeats
     */
    constructor (send, {resendDelays = RESEND_DELAYS} = {}) {
        this._send = send;
        this._resendDelays = resendDelays;
        this._waiting = new Map();
        this._events = [];
        this._text = '';
        this._closedReason = null;
        // A random start, so that the commands of a reloaded page are not taken for those before it.
        this._nextID = FIRST_ID + Math.floor(Math.random() * (LAST_ID - FIRST_ID + 1));
    }

    /**
     * take text from the micro:bit, cut at any place
     * @param {string} text one character per byte
     */
    receive (text) {
        const lines = (this._text + text).split('\n');
        this._text = lines.pop();
        if (this._text.length > MAX_PENDING) this._text = '';
        for (const line of lines) this._receiveLine(line);
    }

    _receiveLine (raw) {
        // A stray byte may come before the first line after a reset.
        const line = raw.replace(/[^\x20-\x7e]/g, '');
        if (line.startsWith('!')) {
            if (line.startsWith('!s ')) this._restarted();
            this._events.push(line.slice(1));
            if (this._events.length > MAX_EVENTS) this._events.shift();
            return;
        }
        const [id] = line.split(' ', 1);
        const waiter = this._waiting.get(id);
        if (!waiter) return;
        const value = line.slice(id.length + 1);
        if (value.startsWith('?')) waiter.finish(false, value.slice(1) || 'micro:bit (UART) refused the command.');
        else waiter.finish(true, value);
    }

    // The program started again and forgot its commands: sending one again would run it twice.
    _restarted () {
        for (const waiter of [...this._waiting.values()]) {
            if (!waiter.repeatable) waiter.finish(false, 'The micro:bit restarted.');
        }
    }

    /**
     * send a command and wait for its reply
     * @param {string} body command and arguments
     * @param {object} [options] how to send it
     * @param {boolean} [options.repeatable] true for a command that may run twice, such as a sensor
     * read: it goes on when the micro:bit restarts
     * @param {?number} [options.timeout] ms
     * @returns {Promise<{result: boolean, message: string}>} the value, or the reason of a failure
     */
    request (body, {repeatable = false, timeout = null} = {}) {
        const fail = message => Promise.resolve({result: false, message});
        if (this._closedReason !== null) return fail(this._closedReason);
        if (!/^[\x20-\x7e]+$/.test(body)) return fail('A UART command must be one line of ASCII characters.');
        const id = String(this._nextID);
        const line = `${id} ${body}\n`;
        if (line.length > MAX_LINE) {
            return fail(`A UART command must fit in ${MAX_LINE} bytes with its number: ${body}`);
        }
        this._nextID = this._nextID >= LAST_ID ? FIRST_ID : this._nextID + 1;
        return new Promise(resolve => {
            let replyTimer = null;
            let resendTimer = null;
            let resends = 0;
            const finish = (result, message) => {
                clearTimeout(replyTimer);
                clearTimeout(resendTimer);
                this._waiting.delete(id);
                resolve({result, message});
            };
            replyTimer = setTimeout(
                () => finish(false, `micro:bit (UART) did not reply: ${body}`),
                timeout === null ? REPLY_TIMEOUT : timeout
            );
            const resendLater = () => {
                const delay = this._resendDelays[Math.min(resends, this._resendDelays.length - 1)];
                resendTimer = setTimeout(() => {
                    resends++;
                    resendLater();
                    // The newline ends what may be left of a line that arrived only in part.
                    this._send(`\n${line}`);
                }, delay);
            };
            this._waiting.set(id, {repeatable, finish});
            resendLater();
            this._send(line);
        });
    }

    /**
     * @returns {string[]} the events since the last call, such as "b A"
     */
    takeEvents () {
        return this._events.splice(0);
    }

    /**
     * fail the commands that wait for a reply and every command from now on
     * @param {string} reason the message of the failures
     */
    close (reason) {
        this._closedReason = reason;
        for (const waiter of [...this._waiting.values()]) waiter.finish(false, reason);
        this._events = [];
        this._text = '';
    }
}

module.exports = UartLines;
