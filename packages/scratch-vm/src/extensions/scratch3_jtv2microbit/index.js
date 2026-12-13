/**
 * @file a Scratch3 extension for micro:bit V1/V2 through jtS3H
 *      scratch3_jtv2microbit/index.js
 * @module scratch-vm/src/extension/scratch3_jtv2microbit
 * @version 0.01.261208a
 * @author TANAHASHI, Jiro <jt@do-johodai.ac.jp>
 * @license MIT (see 'LICENSE' file)
 * @copyright (C) 2020-2026 jtLab, Hokkaido Information University
 *
 * jtS3H relays GATT values of the micro:bit as hex strings (target `microbit`);
 * this extension decodes them. jtS3H does not push notifications yet, so while
 * connected this extension polls the latest button notifications.
 */

const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const Cast = require('../../util/cast');

/**
 * Icon svg to be displayed at the left edge of each extension block, encoded as a data URI.
 * @type {string}
 */
// eslint-disable-next-line @stylistic/max-len
const blockIconURI = 'data:image/png;base64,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';

/**
 * Icon svg to be displayed in the category menu, encoded as a data URI.
 * @type {string}
 */
const menuIconURI = blockIconURI;

const NAME_PREFIX = 'BBC micro:bit';
const CONNECT_TIMEOUT = 60000;
const CALIBRATION_TIMEOUT = 180000;
/**
 * one frame of the GUI, which runs the VM in compatibility mode at 30 fps (ms):
 * the buttons are checked every frame, since a hat starts on the next frame anyway,
 * and a sensor value is read once a frame, since a monitor evaluates it every frame
 */
const FRAME_INTERVAL = 1000 / 30;
const STATUS_INTERVAL = 1000;
/**
 * a V2 compass reads exactly 0 while uncalibrated; a calibrated one jitters by a few degrees
 * even at rest, so this many reads of 0 in a row, a frame apart, are taken as uncalibrated
 */
const UNCALIBRATED_ZERO_READS = 10;
/** ledText accepts up to 20 bytes */
const MAX_TEXT_LENGTH = 20;

const BUTTONS = {
    A: 'buttonAState',
    B: 'buttonBState'
};

const MESSAGES = {
    helperFailed: 'jtS3Hとの通信に失敗しました。jtS3Hが起動しているか確認してください。',
    notConnected: 'micro:bitに接続していません。',
    v1Calibration: 'micro:bit V1はBluetoothからコンパスを校正できません。' +
        'MakeCodeで input.calibrateCompass() を実行するプログラムを書き込み、本体で校正してください。',
    uncalibrated: 'コンパスが校正されていません。「コンパスを校正する」を使うか、本体で校正してください。',
    calibrated: 'コンパスの校正が完了しました。',
    calibrationFailed: 'コンパスの校正に失敗しました。',
    calibrationTimeout: 'コンパスの校正が時間内に完了しませんでした。'
};

/**
 * convert a string to hex, replacing characters outside printable ASCII with '?'
 * @param {string} text
 * @returns {string} hex
 */
const textToHex = function (text) {
    let hex = '';
    for (const character of text.slice(0, MAX_TEXT_LENGTH)) {
        const code = character.charCodeAt(0);
        const byte = (code >= 0x20 && code <= 0x7e) ? code : 0x3f;
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
};

/**
 * convert a Scratch matrix argument (25 characters of 0/1, row by row) to ledMatrixState hex;
 * each byte is a row and bit 4 is the leftmost LED
 * @param {string} matrix
 * @returns {string} hex
 */
const matrixToHex = function (matrix) {
    const bits = String(matrix)
        .replace(/[^01]/g, '')
        .padEnd(25, '0');
    let hex = '';
    for (let row = 0; row < 5; row++) {
        let byte = 0;
        for (let column = 0; column < 5; column++) {
            if (bits[(row * 5) + column] === '1') byte |= 0x10 >> column;
        }
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
};

/**
 * translate a jtS3H error message into a message for the user
 * @param {string} message
 * @returns {string}
 */
const describeError = function (message) {
    const missing = /Characteristic not ready: (\w+)/.exec(message || '');
    if (missing) {
        return `この機能に必要なBluetoothサービスが有効になっていません（${missing[1]}）。` +
            'MakeCodeで対応するBluetoothサービスを開始するプログラムを書き込んでください。';
    }
    return message;
};

/**
 * tell whether a jtS3H status response still reports the micro:bit as connected
 * @param {string} message JSON status from jtS3H
 * @returns {boolean} false only when jtS3H reports the link as down
 */
const isLinkUp = function (message) {
    try {
        return JSON.parse(message).connected !== false;
    } catch {
        return true;
    }
};

/**
 * micro:bit V1/V2 through jtS3H
 */
class Scratch3jtv2microbit {
    constructor (runtime) {
        /**
         * The runtime instantiating this block package.
         * @type {Runtime}
         */
        this.runtime = runtime;

        /**
         * The client to jtS3Helper
         * @type {Helper}
         */
        this._client = this.runtime.ioDevices.helper;
        this._connectionGeneration = this._client.connectionGeneration;

        /** last message shown by the response reporter */
        this._lastMessage = '';
        this._resetDevice();

        /*
         * Command blocks return nothing: Scratch shows a returned value of a clicked block in a bubble, and a
         * second bubble while one is shown raises an error in scratch-blocks that stops the clicked script.
         * The result is kept for the response reporter instead.
         */
        for (const opcode of ['connect', 'disconnect', 'displayText', 'displayMatrix', 'displayClear',
            'calibrateCompass']) {
            const run = this[opcode].bind(this);
            this[opcode] = args => Promise.resolve(run(args)).then(() => {});
        }
    }

    _resetDevice () {
        this._stopPolling();
        this._connected = false;
        this._name = null;
        /** 'V1', 'V2' or null */
        this._version = null;
        this._buttons = {A: 0, B: 0};
        /** the latest bearing, its time and the request in flight */
        this._bearing = {value: '', time: 0, pending: null};
    }

    /**
     * @returns {object} metadata for this extension and its blocks.
     */
    getInfo () {
        return {
            id: 'jtv2microbit',
            name: 'micro:bit (jtV2)',
            menuIconURI: menuIconURI,
            blockIconURI: blockIconURI,
            blocks: [
                {
                    opcode: 'connect',
                    text: 'micro:bit [NAME] に接続する',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        NAME: {
                            type: ArgumentType.STRING,
                            defaultValue: 'zetit'
                        }
                    }
                },
                {
                    opcode: 'disconnect',
                    text: 'micro:bitとの接続を切る',
                    blockType: BlockType.COMMAND
                },
                {
                    opcode: 'isConnected',
                    text: 'micro:bitと接続している',
                    blockType: BlockType.BOOLEAN
                },
                '---',
                {
                    opcode: 'whenButtonPressed',
                    text: 'ボタン [BUTTON] が押されたとき',
                    blockType: BlockType.HAT,
                    // Started by the button polling like the built-in key hat, so the green flag
                    // does not show the project as running while the hat only waits.
                    isEdgeActivated: false,
                    arguments: {
                        BUTTON: {
                            type: ArgumentType.STRING,
                            menu: 'hatButtons',
                            defaultValue: 'A'
                        }
                    }
                },
                {
                    opcode: 'isButtonPressed',
                    text: 'ボタン [BUTTON] が押されている',
                    blockType: BlockType.BOOLEAN,
                    arguments: {
                        BUTTON: {
                            type: ArgumentType.STRING,
                            menu: 'buttons',
                            defaultValue: 'A'
                        }
                    }
                },
                '---',
                {
                    opcode: 'displayText',
                    text: '[TEXT] を表示する',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        TEXT: {
                            type: ArgumentType.STRING,
                            defaultValue: 'Hello!'
                        }
                    }
                },
                {
                    opcode: 'displayMatrix',
                    text: '[MATRIX] を表示する',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        MATRIX: {
                            type: ArgumentType.MATRIX,
                            defaultValue: '0101010101100010101000100'
                        }
                    }
                },
                {
                    opcode: 'displayClear',
                    text: '表示を消す',
                    blockType: BlockType.COMMAND
                },
                '---',
                {
                    opcode: 'getBearing',
                    text: '方角',
                    blockType: BlockType.REPORTER
                },
                {
                    opcode: 'isCompassCalibrated',
                    text: 'コンパスが校正されている',
                    blockType: BlockType.BOOLEAN
                },
                {
                    opcode: 'calibrateCompass',
                    text: 'コンパスを校正する',
                    blockType: BlockType.COMMAND
                },
                '---',
                {
                    opcode: 'lastResponse',
                    text: 'micro:bitからの返答',
                    blockType: BlockType.REPORTER
                }
            ],
            menus: {
                // A field (not an input) so that startHats can match the button.
                hatButtons: {
                    acceptReporters: false,
                    items: [
                        {text: 'A', value: 'A'},
                        {text: 'B', value: 'B'},
                        {text: 'どれか', value: 'any'}
                    ]
                },
                buttons: {
                    acceptReporters: true,
                    items: [
                        {text: 'A', value: 'A'},
                        {text: 'B', value: 'B'},
                        {text: 'どれか', value: 'any'}
                    ]
                }
            }
        };
    }

    // Forget the device when the helper WebSocket reconnects: jtS3H disconnects it then.
    _syncConnection () {
        if (this._connectionGeneration !== this._client.connectionGeneration) {
            this._connectionGeneration = this._client.connectionGeneration;
            this._resetDevice();
        }
    }

    /**
     * send a micro:bit request to jtS3H
     * @param {string} command
     * @param {?number} timeout
     * @returns {Promise<{result: boolean, message: string}>}
     */
    _request (command, timeout = null) {
        return Promise.resolve(this._client.request(command, 'microbit', 'sync', timeout))
            .then(response => {
                if (!response) return {result: false, message: MESSAGES.helperFailed};
                return {result: Boolean(response.result), message: String(response.message)};
            });
    }

    // Record a failed response for the response reporter and return it.
    _fail (response) {
        this._lastMessage = describeError(response.message);
        return this._lastMessage;
    }

    connect (args) {
        this._syncConnection();
        const id = Cast.toString(args.NAME).trim();
        const name = id.startsWith(NAME_PREFIX) ? id : `${NAME_PREFIX} [${id}]`;
        const generation = this._connectionGeneration;
        return this._request('disconnect')
            .then(() => {
                this._resetDevice();
                return this._request(`connect ${name}`, CONNECT_TIMEOUT);
            })
            .then(response => {
                if (generation !== this._client.connectionGeneration) {
                    return this._fail({message: MESSAGES.helperFailed});
                }
                if (!response.result) return this._fail(response);
                this._connected = true;
                this._name = name;
                return this._request('read modelNumberString').then(model => {
                    this._version = this._decodeVersion(model);
                    this._lastMessage = `${name} (${this._version || 'unknown'}) に接続しました。`;
                    this._startPolling(generation);
                    return this._lastMessage;
                });
            });
    }

    /**
     * the model number string is "BBC micro:bit" on V1 and contains "V2" on V2
     * @param {{result: boolean, message: string}} response hex of modelNumberString
     * @returns {?string}
     */
    _decodeVersion (response) {
        if (!response.result) return null;
        let text = '';
        for (let index = 0; index + 1 < response.message.length; index += 2) {
            text += String.fromCharCode(parseInt(response.message.slice(index, index + 2), 16));
        }
        return /V2/i.test(text) ? 'V2' : 'V1';
    }

    disconnect () {
        this._syncConnection();
        return this._request('disconnect').then(response => {
            this._resetDevice();
            this._lastMessage = response.result ? 'micro:bitとの接続を切りました。' : describeError(response.message);
            return this._lastMessage;
        });
    }

    isConnected () {
        this._syncConnection();
        return this._connected;
    }

    // Poll the latest button notifications while connected; check the link once a second.
    _startPolling (generation) {
        this._stopPolling();
        let lastStatus = Date.now();
        const poll = () => {
            this._pollTimer = null;
            if (!this._connected || generation !== this._client.connectionGeneration) return;
            const checkStatus = Date.now() - lastStatus >= STATUS_INTERVAL;
            const requests = [
                this._request(`notified ${BUTTONS.A}`),
                this._request(`notified ${BUTTONS.B}`)
            ];
            if (checkStatus) {
                lastStatus = Date.now();
                requests.push(this._request('status'));
            }
            Promise.all(requests).then(([a, b, status]) => {
                if (!this._connected || generation !== this._client.connectionGeneration) return;
                const previous = Object.assign({}, this._buttons);
                if (a.result && a.message) this._buttons.A = parseInt(a.message.slice(0, 2), 16) || 0;
                if (b.result && b.message) this._buttons.B = parseInt(b.message.slice(0, 2), 16) || 0;
                this._startButtonHats(previous);
                if (status && status.result && !isLinkUp(status.message)) {
                    this._resetDevice();
                    this._lastMessage = 'micro:bitとの接続が切れました。';
                    return;
                }
                this._pollTimer = setTimeout(poll, FRAME_INTERVAL);
            });
        };
        this._pollTimer = setTimeout(poll, FRAME_INTERVAL);
    }

    _stopPolling () {
        if (this._pollTimer) clearTimeout(this._pollTimer);
        this._pollTimer = null;
    }

    _isPressed (button) {
        this._syncConnection();
        const key = Cast.toString(button);
        if (key === 'any') return this._buttons.A !== 0 || this._buttons.B !== 0;
        return Object.prototype.hasOwnProperty.call(this._buttons, key) && this._buttons[key] !== 0;
    }

    // Start the hats of the buttons that went from released to pressed.
    _startButtonHats (previous) {
        const pressed = Object.keys(this._buttons)
            .filter(key => previous[key] === 0 && this._buttons[key] !== 0);
        if (pressed.length === 0) return;
        for (const key of pressed.concat('any')) {
            this.runtime.startHats('jtv2microbit_whenButtonPressed', {BUTTON: key});
        }
    }

    // The hat is started only when its button is pressed (or by clicking the script).
    whenButtonPressed () {
        return true;
    }

    isButtonPressed (args) {
        return this._isPressed(args.BUTTON);
    }

    // Write a value to the connected micro:bit and record the result.
    _write (characteristic, hex) {
        this._syncConnection();
        if (!this._connected) {
            this._lastMessage = MESSAGES.notConnected;
            return Promise.resolve(this._lastMessage);
        }
        return this._request(`write ${characteristic} ${hex}`).then(response => {
            if (!response.result) return this._fail(response);
            this._lastMessage = response.message;
            return this._lastMessage;
        });
    }

    displayText (args) {
        const hex = textToHex(Cast.toString(args.TEXT));
        if (!hex) return this.displayClear();
        return this._write('ledText', hex);
    }

    displayMatrix (args) {
        return this._write('ledMatrixState', matrixToHex(args.MATRIX));
    }

    displayClear () {
        return this._write('ledMatrixState', '0000000000');
    }

    /**
     * bearing in degrees; empty if the compass is not calibrated
     * (V1 returns an empty value, V2 returns 0 and cannot be told apart from north)
     */
    getBearing () {
        this._syncConnection();
        if (!this._connected) {
            this._lastMessage = MESSAGES.notConnected;
            return '';
        }
        // Share one request among the evaluations of a frame and reuse a fresh value.
        const bearing = this._bearing;
        if (bearing.pending) return bearing.pending;
        if (Date.now() - bearing.time < FRAME_INTERVAL) return bearing.value;
        bearing.pending = this._request('read magnetometerBearing').then(response => {
            let value = '';
            if (!response.result) {
                this._fail(response);
            } else if (response.message.length < 4) {
                this._lastMessage = MESSAGES.uncalibrated;
            } else {
                value = parseInt(response.message.slice(2, 4) + response.message.slice(0, 2), 16);
            }
            bearing.value = value;
            bearing.time = Date.now();
            bearing.pending = null;
            return value;
        });
        return bearing.pending;
    }

    /**
     * whether the compass is calibrated: a V1 returns an empty bearing when it is not, and a V2
     * returns 0, which one value cannot tell apart from north; see UNCALIBRATED_ZERO_READS
     * @returns {Promise<boolean>} - false also when not connected or the read fails
     */
    isCompassCalibrated () {
        this._syncConnection();
        if (!this._connected) {
            this._lastMessage = MESSAGES.notConnected;
            return Promise.resolve(false);
        }
        const read = remaining => this._request('read magnetometerBearing').then(response => {
            if (!response.result) {
                this._fail(response);
                return false;
            }
            if (response.message.length >= 4 &&
                parseInt(response.message.slice(2, 4) + response.message.slice(0, 2), 16) !== 0) {
                return true;
            }
            if (response.message.length < 4 || remaining <= 1) {
                this._lastMessage = MESSAGES.uncalibrated;
                return false;
            }
            return new Promise(resolve => setTimeout(resolve, FRAME_INTERVAL)).then(() => read(remaining - 1));
        });
        return read(UNCALIBRATED_ZERO_READS);
    }

    calibrateCompass () {
        this._syncConnection();
        if (!this._connected) {
            this._lastMessage = MESSAGES.notConnected;
            return Promise.resolve(this._lastMessage);
        }
        if (this._version === 'V1') {
            // Writing the request hangs a V1 (see s3h_migration_issue.md).
            this._lastMessage = MESSAGES.v1Calibration;
            return Promise.resolve(this._lastMessage);
        }
        const generation = this._connectionGeneration;
        return this._request('forget magnetometerCalibration')
            .then(() => this._request('write magnetometerCalibration 01'))
            .then(response => {
                if (!response.result) return this._fail(response);
                const deadline = Date.now() + CALIBRATION_TIMEOUT;
                const wait = () => this._request('notified magnetometerCalibration').then(result => {
                    if (!this._connected || generation !== this._client.connectionGeneration) {
                        this._lastMessage = 'micro:bitとの接続が切れました。';
                        return this._lastMessage;
                    }
                    if (result.result && result.message === '02') {
                        this._lastMessage = MESSAGES.calibrated;
                        return this._lastMessage;
                    }
                    if (result.result && result.message === '03') {
                        this._lastMessage = MESSAGES.calibrationFailed;
                        return this._lastMessage;
                    }
                    if (Date.now() >= deadline) {
                        this._lastMessage = MESSAGES.calibrationTimeout;
                        return this._lastMessage;
                    }
                    return new Promise(resolve => setTimeout(resolve, 200)).then(wait);
                });
                return wait();
            });
    }

    lastResponse () {
        this._syncConnection();
        return this._lastMessage;
    }
}

module.exports = Scratch3jtv2microbit;
module.exports.textToHex = textToHex;
module.exports.matrixToHex = matrixToHex;
