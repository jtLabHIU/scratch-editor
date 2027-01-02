/**
 * @file the lines exchanged with the jtBrickTiles micro:bit (jtUART) program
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
 * program runs a command only once for the same ID and repeats its reply.
 *
 * Characters may be lost as well, such as on a V1 that has used its light sensor, or while a tab of
 * MakeCode reads the same USB cable. So every line carries two check characters after its first word,
 * "<ID>*<check> <command>" or "!b*<check> A", and both sides ignore a line whose check does not match.
 * This needs protocol version 4 or later: the program answers "hi" with "jtBrickTiles-uart 4 V2", that is, the
 * protocol version and the version of the micro:bit.
 *
 * Over Bluetooth, nothing is lost and the program of the V1 supports neither of them, so a portal can turn off
 * the check and the repetition.
 */

/** a line of the program holds up to 61 bytes, including the ID, the check and the newline */
const MAX_LINE = 61;
/** the notice of a program that has started; it has no check, since nobody has talked to it yet */
const START_NOTICE = 's jtBrickTiles-uart ';
/** the reply of "hi": the protocol version and the version of the micro:bit */
const PROGRAM_PATTERN = /^jtBrickTiles-uart \d+ (V\d)$/;
/** the start of the reply of a program made before jtBrickTiles got its name */
const OLD_PROGRAM_NAME = 'jtScratch-uart ';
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
const RESEND_DELAYS = [300, 300, 300, 600, 1200, 2400, 5000];
/**
 * the most to add to each of them at random (ms): a V1 that has used its light sensor loses characters
 * at regular times, and with regular delays a long line met them every time (7 of 137 never arrived)
 */
const RESEND_JITTER = 50;

/**
 * the check characters of a line: the sum of its characters, and the sum of those sums, each as one
 * of the 94 printable characters after the space
 * @param {string} line a line without its check
 * @returns {string} two characters
 */
const check = function (line) {
    let a = 0;
    let b = 0;
    for (let index = 0; index < line.length; index++) {
        a = (a + line.charCodeAt(index)) % 94;
        b = (b + a) % 94;
    }
    return String.fromCharCode(33 + a, 33 + b);
};

/**
 * add the check to a line
 * @param {string} line such as "1234 tm"
 * @returns {string} such as "1234*ab tm"
 */
const addCheck = function (line) {
    const [word] = line.split(' ', 1);
    return `${word}*${check(line)}${line.slice(word.length)}`;
};

/**
 * take the check from a line
 * @param {string} line such as "1234*ab 25"
 * @returns {?string} such as "1234 25", or null when the check is missing or does not match
 */
const removeCheck = function (line) {
    const [word] = line.split(' ', 1);
    const star = word.indexOf('*');
    if (star < 0) return null;
    const plain = word.slice(0, star) + line.slice(word.length);
    return check(plain) === word.slice(star + 1) ? plain : null;
};

class UartLines {
    /**
     * @param {function(string): void} send sends text to the micro:bit
     * @param {object} [options] how the lines are sent
     * @param {boolean} [options.check] whether the lines carry a check
     * @param {number[]} [options.resendDelays] ms before each repetition; the last one repeats, and none
     * means that a line is sent once
     */
    constructor (send, {check: hasCheck = true, resendDelays = RESEND_DELAYS} = {}) {
        this._send = send;
        this._hasCheck = hasCheck;
        this._resendDelays = resendDelays;
        this._waiting = new Map();
        this._events = [];
        this._text = '';
        this._closedReason = null;
        /** the answer to "hi" of a program whose protocol version is too old for the check, or null */
        this.oldProgram = null;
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
        const text = raw.replace(/[^\x20-\x7e]/g, '');
        if (text.startsWith(`!${START_NOTICE}`)) {
            this._restarted();
            this._addEvent(text.slice(1));
            return;
        }
        const line = this._hasCheck ? removeCheck(text) : text;
        if (line === null) {
            this._noteOldProgram(text);
            return;
        }
        if (line.startsWith('!')) {
            this._addEvent(line.slice(1));
            return;
        }
        const [id] = line.split(' ', 1);
        const waiter = this._waiting.get(id);
        if (!waiter) return;
        const value = line.slice(id.length + 1);
        if (value.startsWith('?')) waiter.finish(false, value.slice(1) || 'micro:bit (jtUART) refused the command.');
        else waiter.finish(true, value);
    }

    _addEvent (event) {
        this._events.push(event);
        if (this._events.length > MAX_EVENTS) this._events.shift();
    }

    // A program older than the check takes it for a part of the ID, and answers without its own.
    // Those programs still have the old name of jtBrickTiles.
    _noteOldProgram (text) {
        const [word] = text.split(' ', 1);
        const value = text.slice(word.length + 1);
        if (word.includes('*') && /^jtScratch-uart [1-3]\b/.test(value)) this.oldProgram = value;
    }

    // The program started again and forgot its commands: sending one again would run it twice.
    _restarted () {
        for (const waiter of [...this._waiting.values()]) {
            if (!waiter.repeatable) waiter.finish(false, 'The micro:bit restarted.');
        }
        // The program adds the check to its events again after a line with one.
        this.request('hi', {repeatable: true});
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
        const plain = `${id} ${body}`;
        const line = `${this._hasCheck ? addCheck(plain) : plain}\n`;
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
                () => finish(false, `micro:bit (jtUART) did not reply: ${body}`),
                timeout === null ? REPLY_TIMEOUT : timeout
            );
            const resendLater = () => {
                if (this._resendDelays.length === 0) return;
                const delay = this._resendDelays[Math.min(resends, this._resendDelays.length - 1)] +
                    (Math.random() * RESEND_JITTER);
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
     * ask the program for its versions
     * @param {number} timeout ms
     * @returns {Promise<{program: string, version: ?string, old: boolean}>} its answer, 'V1' or 'V2', and
     * whether the program is too old; version is null for a program that is not known, or without an answer
     */
    async hello (timeout) {
        const {result, message} = await this.request('hi', {repeatable: true, timeout});
        const [, version = null] = (result && PROGRAM_PATTERN.exec(message)) || [];
        const old = !version && Boolean(this.oldProgram || (result && message.startsWith(OLD_PROGRAM_NAME)));
        return {program: message, version, old};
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
module.exports.addCheck = addCheck;
module.exports.removeCheck = removeCheck;
