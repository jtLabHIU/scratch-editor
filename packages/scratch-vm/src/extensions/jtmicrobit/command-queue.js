/**
 * @file the queue of the commands to one micro:bit
 *      jtmicrobit/command-queue.js
 * @module scratch-vm/src/extension/jtmicrobit/command-queue
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * Runs the commands to one micro:bit one at a time, in the order they came, with a pause after each,
 * such as the pause that a micro:bit V1 needs after a reply of its UART program.
 * Clearing the queue, as on a disconnect, drops the commands still waiting so that they never reach
 * the next connection.
 */

class CommandQueue {
    /**
     * @param {object} [options] how the queue runs the commands
     * @param {number} [options.pause] ms to wait after each command, before the next one starts
     */
    constructor ({pause = 0} = {}) {
        this._pause = pause;
        this._session = {tail: Promise.resolve()};
    }

    /**
     * run a command after those before it
     * @param {function(): Promise<object>} task starts the command and resolves to its result
     * @param {object} [dropped] the result of a command dropped by clear() before it started
     * @returns {Promise<object>} the result of the command, without waiting for the pause after it
     */
    run (task, dropped) {
        const session = this._session;
        const result = session.tail.then(() => (session === this._session ? task() : dropped));
        const pause = () => (this._pause > 0 ? new Promise(resolve => setTimeout(resolve, this._pause)) : null);
        // A failed command must not stop the commands after it.
        session.tail = result.then(pause, pause);
        return result;
    }

    // Drop the commands that have not started yet; a command in progress still finishes.
    clear () {
        this._session = {tail: Promise.resolve()};
    }

    /**
     * @returns {Promise} resolves when the commands so far and the pause after the last one are over
     */
    idle () {
        return this._session.tail;
    }
}

module.exports = CommandQueue;
