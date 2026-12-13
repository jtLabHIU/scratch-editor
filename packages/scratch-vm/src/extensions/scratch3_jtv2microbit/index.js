/**
 * @file micro:bit (GATT): a Scratch3 extension for micro:bit V1/V2 through jtS3H
 *      scratch3_jtv2microbit/index.js
 * @module scratch-vm/src/extension/scratch3_jtv2microbit
 * @version 0.02.261213a
 * @author TANAHASHI, Jiro <jt@do-johodai.ac.jp>
 * @license MIT (see 'LICENSE' file)
 * @copyright (C) 2020-2026 jtLab, Hokkaido Information University
 *
 * jtS3H relays GATT values of the micro:bit as hex strings (target `microbit`);
 * this extension decodes them. It uses the standard Bluetooth services that a MakeCode
 * program starts (LED, button, accelerometer, magnetometer, temperature, IO pin and
 * event), so it works together with the user's own MakeCode program. jtS3H does not
 * push notifications yet, so while connected this extension polls the latest button
 * notifications and the queued micro:bit events.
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

/**
 * gestures follow the micro:bit runtime (DAL/CODAL), computed here from the accelerometer data (mg):
 * a posture needs the axis beyond 1000 - 200 mg, a free fall is under 400 mg in total,
 * and a shake is this many sign changes beyond 400 mg on an axis within SHAKE_WINDOW ms
 */
const TILT_THRESHOLD = 800;
const FREEFALL_THRESHOLD = 400;
const SHAKE_THRESHOLD = 400;
const SHAKE_COUNT = 4;
const SHAKE_WINDOW = 1000;

/** PWM period of a servo and the default analog output period (µs), as in MakeCode */
const DEFAULT_PWM_PERIOD = 20000;

const BUTTONS = {
    A: 'buttonAState',
    B: 'buttonBState'
};

/**
 * icons of MakeCode, row by row; 1 is a lit LED
 * @type {Array<{value: string, text: string, matrix: string}>}
 */
const ICONS = [
    ['heart', 'ハート', '01010 11111 11111 01110 00100'],
    ['smallHeart', '小さなハート', '00000 01010 01110 00100 00000'],
    ['yes', 'はい', '00000 00001 00010 10100 01000'],
    ['no', 'いいえ', '10001 01010 00100 01010 10001'],
    ['happy', 'うれしい', '00000 01010 00000 10001 01110'],
    ['sad', '悲しい', '00000 01010 00000 01110 10001'],
    ['confused', '困った', '00000 01010 00000 01010 10101'],
    ['angry', '怒った', '10001 01010 00000 11111 10101'],
    ['asleep', '眠っている', '00000 11011 00000 01110 00000'],
    ['surprised', '驚いた', '01010 00000 00100 01010 00100'],
    ['silly', 'おどけた', '10001 00000 11111 00011 00011'],
    ['fabulous', 'すてき', '11111 11011 00000 01010 01110'],
    ['meh', 'ふーん', '01010 00000 00010 00100 01000'],
    ['tShirt', 'Tシャツ', '11011 11111 01110 01110 01110'],
    ['rollerskate', 'ローラースケート', '00011 00011 11111 11111 01010'],
    ['duck', 'アヒル', '01100 11100 01111 01110 00000'],
    ['house', '家', '00100 01110 11111 01110 01010'],
    ['tortoise', 'カメ', '00000 01110 11111 01010 00000'],
    ['butterfly', 'チョウ', '11011 11111 00100 11111 11011'],
    ['stickFigure', '棒人間', '00100 11111 00100 01010 10001'],
    ['ghost', 'おばけ', '11111 10101 11111 11111 10101'],
    ['sword', '剣', '00100 00100 00100 01110 00100'],
    ['giraffe', 'キリン', '11000 01000 01000 01110 01010'],
    ['skull', 'ドクロ', '01110 10101 11111 01110 01110'],
    ['umbrella', '傘', '01110 11111 00100 10100 01100'],
    ['snake', 'ヘビ', '11000 11011 01010 01110 00000'],
    ['rabbit', 'ウサギ', '10100 10100 11110 11010 11110'],
    ['cow', 'ウシ', '10001 10001 11111 01110 00100'],
    ['quarterNote', '4分音符', '00100 00100 00100 11100 11100'],
    ['eighthNote', '8分音符', '00100 00110 00101 11100 11100'],
    ['pitchfork', 'くまで', '10101 10101 11111 00100 00100'],
    ['target', '的', '00100 01110 11011 01110 00100'],
    ['triangle', '三角', '00000 00100 01010 11111 00000'],
    ['leftTriangle', '左向きの三角', '10000 11000 10100 10010 11111'],
    ['chessboard', 'チェッカー', '01010 10101 01010 10101 01010'],
    ['diamond', 'ダイヤ', '00100 01010 10001 01010 00100'],
    ['smallDiamond', '小さなダイヤ', '00000 00100 01010 00100 00000'],
    ['square', '四角', '11111 10001 10001 10001 11111'],
    ['smallSquare', '小さな四角', '00000 01110 01010 01110 00000'],
    ['scissors', 'ハサミ', '11001 11010 00100 11010 11001']
].map(([value, text, matrix]) => ({value, text, matrix}));

/** arrows of MakeCode, in the order of its menu */
const ARROWS = [
    ['N', '北', '00100 01110 10101 00100 00100'],
    ['NE', '北東', '00111 00011 00101 01000 10000'],
    ['E', '東', '00100 00010 11111 00010 00100'],
    ['SE', '南東', '10000 01000 00101 00011 00111'],
    ['S', '南', '00100 00100 10101 01110 00100'],
    ['SW', '南西', '00001 00010 10100 11000 11100'],
    ['W', '西', '00100 01000 11111 01000 00100'],
    ['NW', '北西', '11100 11000 10100 00010 00001']
].map(([value, text, matrix]) => ({value, text, matrix}));

const GESTURES = [
    {value: 'shake', text: 'ゆさぶられた'},
    {value: 'logoUp', text: 'ロゴが上になった'},
    {value: 'logoDown', text: 'ロゴが下になった'},
    {value: 'screenUp', text: '画面が上になった'},
    {value: 'screenDown', text: '画面が下になった'},
    {value: 'tiltLeft', text: '左に傾けた'},
    {value: 'tiltRight', text: '右に傾けた'},
    {value: 'freeFall', text: '落とした'}
];

/** edge pins that the LED matrix and the buttons do not use, as numbered in the IO Pin service */
const PINS = [0, 1, 2, 8, 12, 13, 14, 15, 16];

const MESSAGES = {
    helperFailed: 'jtS3Hとの通信に失敗しました。jtS3Hが起動しているか確認してください。',
    notConnected: 'micro:bitに接続していません。',
    v1Calibration: 'micro:bit V1はBluetoothからコンパスを校正できません。' +
        'MakeCodeで input.calibrateCompass() を実行するプログラムを書き込み、本体で校正してください。',
    uncalibrated: 'コンパスが校正されていません。「コンパスを校正する」を使うか、本体で校正してください。',
    calibrated: 'コンパスの校正が完了しました。',
    calibrationFailed: 'コンパスの校正に失敗しました。',
    calibrationTimeout: 'コンパスの校正が時間内に完了しませんでした。',
    badPin: '使えない端子です。',
    noPinValue: '端子の値を読み取れませんでした。'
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
 * hex of an unsigned little-endian integer
 * @param {number} value
 * @param {number} bytes
 * @returns {string}
 */
const uintToHex = function (value, bytes) {
    let hex = '';
    for (let index = 0; index < bytes; index++) {
        hex += ((value >>> (index * 8)) & 0xff).toString(16).padStart(2, '0');
    }
    return hex;
};

/**
 * read a little-endian integer from hex
 * @param {string} hex
 * @param {number} offset byte offset
 * @param {number} bytes
 * @param {boolean} signed
 * @returns {number}
 */
const hexToInt = function (hex, offset, bytes, signed) {
    let value = 0;
    for (let index = bytes - 1; index >= 0; index--) {
        value = (value * 256) + parseInt(hex.substr((offset + index) * 2, 2), 16);
    }
    const limit = 2 ** ((bytes * 8) - 1);
    return (signed && value >= limit) ? value - (limit * 2) : value;
};

/**
 * which LEDs a bar graph lights: from the bottom row up, each row lighting its center first,
 * then the next two, then the outer two (15 steps for the whole matrix)
 * @param {number} value
 * @param {number} high the value that lights every LED
 * @returns {string} 25 characters of 0/1
 */
const barGraphMatrix = function (value, high) {
    const top = high > 0 ? high : Math.max(Math.abs(value), 1);
    const steps = Math.min(15, Math.floor((Math.abs(value) * 15) / top));
    const bits = new Array(25).fill('0');
    const columns = [[2], [1, 3], [0, 4]];
    for (let step = 0; step < steps; step++) {
        const row = 4 - Math.floor(step / 3);
        for (const column of columns[step % 3]) bits[(row * 5) + column] = '1';
    }
    return bits.join('');
};

/**
 * the gesture that the micro:bit runtime would report for a posture;
 * shake and free fall are told apart by the caller
 * @param {{x: number, y: number, z: number}} accel mg
 * @returns {?string}
 */
const postureOf = function (accel) {
    if (accel.x < -TILT_THRESHOLD) return 'tiltLeft';
    if (accel.x > TILT_THRESHOLD) return 'tiltRight';
    if (accel.y < -TILT_THRESHOLD) return 'logoUp';
    if (accel.y > TILT_THRESHOLD) return 'logoDown';
    if (accel.z < -TILT_THRESHOLD) return 'screenUp';
    if (accel.z > TILT_THRESHOLD) return 'screenDown';
    return null;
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

const menuItems = list => list.map(item => ({text: item.text, value: item.value}));

/**
 * micro:bit V1/V2 through jtS3H, using the Bluetooth services that a MakeCode program starts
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
        for (const opcode of ['connect', 'disconnect', 'displayText', 'displayNumber', 'displayIcon',
            'displayArrow', 'displayMatrix', 'displayClear', 'plot', 'unplot', 'toggle', 'plotBarGraph',
            'setScrollInterval', 'calibrateCompass', 'digitalWrite', 'analogWrite', 'analogSetPeriod',
            'servoWrite', 'sendEvent']) {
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
        /** per characteristic: the latest decoded value, its time and the request in flight */
        this._cache = {};
        /** the latest accelerometer sample and the recent sign changes for shake detection */
        this._motion = {accel: null, signs: {x: 0, y: 0, z: 0}, flips: []};
        /** IO Pin service bit masks (analog, input) once read, PWM periods and analog values per pin */
        this._pins = {ad: null, io: null, periods: {}, analog: {}};
        /** event IDs whose events the micro:bit has been asked to notify, and the last received events */
        this._eventIds = new Set();
        this._events = {received: new Map(), value: 0};
    }

    /**
     * @returns {object} metadata for this extension and its blocks.
     */
    getInfo () {
        const xy = {
            X: {type: ArgumentType.NUMBER, defaultValue: 0},
            Y: {type: ArgumentType.NUMBER, defaultValue: 0}
        };
        const pin = {type: ArgumentType.NUMBER, menu: 'pins', defaultValue: 0};
        return {
            id: 'jtv2microbit',
            name: 'micro:bit (GATT)',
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
                {
                    opcode: 'getVersion',
                    text: 'micro:bitの種類',
                    blockType: BlockType.REPORTER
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
                    opcode: 'displayNumber',
                    text: '数 [NUM] を表示する',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        NUM: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        }
                    }
                },
                {
                    opcode: 'displayIcon',
                    text: 'アイコン [ICON] を表示する',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        ICON: {
                            type: ArgumentType.STRING,
                            menu: 'icons',
                            defaultValue: 'heart'
                        }
                    }
                },
                {
                    opcode: 'displayArrow',
                    text: '矢印 [ARROW] を表示する',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        ARROW: {
                            type: ArgumentType.STRING,
                            menu: 'arrows',
                            defaultValue: 'N'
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
                {
                    opcode: 'setScrollInterval',
                    text: '文字を流す間隔を [MS] ミリ秒にする',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        MS: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 120
                        }
                    }
                },
                '---',
                {
                    opcode: 'plot',
                    text: 'x [X] y [Y] を点灯する',
                    blockType: BlockType.COMMAND,
                    arguments: xy
                },
                {
                    opcode: 'unplot',
                    text: 'x [X] y [Y] を消灯する',
                    blockType: BlockType.COMMAND,
                    arguments: xy
                },
                {
                    opcode: 'toggle',
                    text: 'x [X] y [Y] を反転する',
                    blockType: BlockType.COMMAND,
                    arguments: xy
                },
                {
                    opcode: 'isLit',
                    text: 'x [X] y [Y] が点灯している',
                    blockType: BlockType.BOOLEAN,
                    arguments: xy
                },
                {
                    opcode: 'plotBarGraph',
                    text: '[VALUE] を最大値 [HIGH] の棒グラフで表示する',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        VALUE: {type: ArgumentType.NUMBER, defaultValue: 0},
                        HIGH: {type: ArgumentType.NUMBER, defaultValue: 1023}
                    }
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
                {
                    opcode: 'whenGesture',
                    text: '[GESTURE] とき',
                    blockType: BlockType.HAT,
                    // Edge-activated: the runtime evaluates it every frame, which reads the accelerometer.
                    isEdgeActivated: true,
                    arguments: {
                        GESTURE: {
                            type: ArgumentType.STRING,
                            menu: 'hatGestures',
                            defaultValue: 'shake'
                        }
                    }
                },
                {
                    opcode: 'isGesture',
                    text: '[GESTURE]',
                    blockType: BlockType.BOOLEAN,
                    arguments: {
                        GESTURE: {
                            type: ArgumentType.STRING,
                            menu: 'gestures',
                            defaultValue: 'shake'
                        }
                    }
                },
                {
                    opcode: 'getAcceleration',
                    text: '加速度 (mg) [AXIS]',
                    blockType: BlockType.REPORTER,
                    arguments: {
                        AXIS: {
                            type: ArgumentType.STRING,
                            menu: 'axes',
                            defaultValue: 'x'
                        }
                    }
                },
                {
                    opcode: 'getRotation',
                    text: '傾き (°) [ROTATION]',
                    blockType: BlockType.REPORTER,
                    arguments: {
                        ROTATION: {
                            type: ArgumentType.STRING,
                            menu: 'rotations',
                            defaultValue: 'pitch'
                        }
                    }
                },
                {
                    opcode: 'getTemperature',
                    text: '温度 (℃)',
                    blockType: BlockType.REPORTER
                },
                '---',
                {
                    opcode: 'getBearing',
                    text: '方角',
                    blockType: BlockType.REPORTER
                },
                {
                    opcode: 'getMagneticForce',
                    text: '磁力 (µT) [AXIS]',
                    blockType: BlockType.REPORTER,
                    arguments: {
                        AXIS: {
                            type: ArgumentType.STRING,
                            menu: 'axes',
                            defaultValue: 'x'
                        }
                    }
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
                    opcode: 'digitalWrite',
                    text: 'デジタルで出力する 端子 [PIN] 値 [VALUE]',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        PIN: pin,
                        VALUE: {type: ArgumentType.NUMBER, menu: 'digitalValues', defaultValue: 0}
                    }
                },
                {
                    opcode: 'digitalRead',
                    text: 'デジタルで読み取る 端子 [PIN]',
                    blockType: BlockType.REPORTER,
                    arguments: {PIN: pin}
                },
                {
                    opcode: 'analogWrite',
                    text: 'アナログで出力する 端子 [PIN] 値 [VALUE]',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        PIN: pin,
                        VALUE: {type: ArgumentType.NUMBER, defaultValue: 1023}
                    }
                },
                {
                    opcode: 'analogRead',
                    text: 'アナログで読み取る 端子 [PIN]',
                    blockType: BlockType.REPORTER,
                    arguments: {PIN: pin}
                },
                {
                    opcode: 'analogSetPeriod',
                    text: 'アナログ出力の周期を設定する 端子 [PIN] 周期 (µs) [PERIOD]',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        PIN: pin,
                        PERIOD: {type: ArgumentType.NUMBER, defaultValue: DEFAULT_PWM_PERIOD}
                    }
                },
                {
                    opcode: 'servoWrite',
                    text: 'サーボを動かす 端子 [PIN] 角度 [ANGLE]',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        PIN: pin,
                        ANGLE: {type: ArgumentType.ANGLE, defaultValue: 90}
                    }
                },
                '---',
                {
                    opcode: 'whenEventReceived',
                    text: 'micro:bitからイベント [ID] を受け取ったとき',
                    blockType: BlockType.HAT,
                    isEdgeActivated: false,
                    arguments: {
                        ID: {type: ArgumentType.NUMBER, defaultValue: 9000}
                    }
                },
                {
                    opcode: 'getEventValue',
                    text: '受け取ったイベントの値',
                    blockType: BlockType.REPORTER
                },
                {
                    opcode: 'sendEvent',
                    text: 'micro:bitにイベント [ID] 値 [VALUE] を送る',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        ID: {type: ArgumentType.NUMBER, defaultValue: 9001},
                        VALUE: {type: ArgumentType.NUMBER, defaultValue: 0}
                    }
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
                        {text: 'A+B', value: 'AB'},
                        {text: 'どれか', value: 'any'}
                    ]
                },
                buttons: {
                    acceptReporters: true,
                    items: [
                        {text: 'A', value: 'A'},
                        {text: 'B', value: 'B'},
                        {text: 'A+B', value: 'AB'},
                        {text: 'どれか', value: 'any'}
                    ]
                },
                hatGestures: {
                    acceptReporters: false,
                    items: menuItems(GESTURES)
                },
                gestures: {
                    acceptReporters: true,
                    items: menuItems(GESTURES)
                },
                icons: {
                    acceptReporters: true,
                    items: menuItems(ICONS)
                },
                arrows: {
                    acceptReporters: true,
                    items: menuItems(ARROWS)
                },
                axes: {
                    acceptReporters: true,
                    items: [
                        {text: 'x', value: 'x'},
                        {text: 'y', value: 'y'},
                        {text: 'z', value: 'z'},
                        {text: '大きさ', value: 'strength'}
                    ]
                },
                rotations: {
                    acceptReporters: true,
                    items: [
                        {text: 'ピッチ（前後）', value: 'pitch'},
                        {text: 'ロール（左右）', value: 'roll'}
                    ]
                },
                pins: {
                    acceptReporters: true,
                    items: PINS.map(number => ({text: `P${number}`, value: String(number)}))
                },
                digitalValues: {
                    acceptReporters: true,
                    items: [
                        {text: '0', value: '0'},
                        {text: '1', value: '1'}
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

    // Check the connection before a request; record the reason when not connected.
    _ready () {
        this._syncConnection();
        if (!this._connected) this._lastMessage = MESSAGES.notConnected;
        return this._connected;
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

    getVersion () {
        this._syncConnection();
        return this._version || '';
    }

    /*
     * Poll the latest button notifications and the queued micro:bit events while connected;
     * once a second, check the link and ask for the events of newly added event hats.
     */
    _startPolling (generation) {
        this._stopPolling();
        let lastStatus = 0;
        const poll = () => {
            this._pollTimer = null;
            if (!this._connected || generation !== this._client.connectionGeneration) return;
            const checkStatus = Date.now() - lastStatus >= STATUS_INTERVAL;
            const requests = [
                this._request(`notified ${BUTTONS.A}`),
                this._request(`notified ${BUTTONS.B}`),
                this._eventIds.size ? this._request('notified microbitEvent') : null
            ];
            if (checkStatus) {
                lastStatus = Date.now();
                requests.push(this._request('status'));
                requests.push(this._requestEvents());
            }
            Promise.all(requests).then(([a, b, events, status]) => {
                if (!this._connected || generation !== this._client.connectionGeneration) return;
                const previous = Object.assign({}, this._buttons);
                if (a.result && a.message) this._buttons.A = parseInt(a.message.slice(0, 2), 16) || 0;
                if (b.result && b.message) this._buttons.B = parseInt(b.message.slice(0, 2), 16) || 0;
                this._startButtonHats(previous);
                if (events && events.result && events.message) this._receiveEvents(events.message);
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
        if (key === 'AB') return this._buttons.A !== 0 && this._buttons.B !== 0;
        return Object.prototype.hasOwnProperty.call(this._buttons, key) && this._buttons[key] !== 0;
    }

    // Start the hats of the buttons that went from released to pressed.
    _startButtonHats (previous) {
        const pressed = Object.keys(this._buttons)
            .filter(key => previous[key] === 0 && this._buttons[key] !== 0);
        if (pressed.length === 0) return;
        const both = this._buttons.A !== 0 && this._buttons.B !== 0;
        if (both) pressed.push('AB');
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
        if (!this._ready()) return Promise.resolve(this._lastMessage);
        return this._request(`write ${characteristic} ${hex}`).then(response => {
            if (!response.result) return this._fail(response);
            this._lastMessage = response.message;
            return this._lastMessage;
        });
    }

    /**
     * read a characteristic at most once a frame, sharing one request among the evaluations of a frame
     * @param {string} characteristic
     * @param {function(string): *} decode hex to value; may record a message
     * @param {*} fallback value while not connected or when the read fails
     * @returns {*|Promise<*>}
     */
    _readCached (characteristic, decode, fallback) {
        if (!this._ready()) return fallback;
        const cache = this._cache[characteristic] || (this._cache[characteristic] = {value: fallback, time: 0});
        if (cache.pending) return cache.pending;
        if (Date.now() - cache.time < FRAME_INTERVAL) return cache.value;
        cache.pending = this._request(`read ${characteristic}`).then(response => {
            let value = fallback;
            if (response.result) value = decode(response.message);
            else this._fail(response);
            cache.value = value;
            cache.time = Date.now();
            cache.pending = null;
            return value;
        });
        return cache.pending;
    }

    displayText (args) {
        const hex = textToHex(Cast.toString(args.TEXT));
        if (!hex) return this.displayClear();
        return this._write('ledText', hex);
    }

    displayNumber (args) {
        return this.displayText({TEXT: String(Cast.toNumber(args.NUM))});
    }

    displayIcon (args) {
        const icon = ICONS.find(item => item.value === Cast.toString(args.ICON));
        return this._write('ledMatrixState', matrixToHex(icon ? icon.matrix : ''));
    }

    displayArrow (args) {
        const arrow = ARROWS.find(item => item.value === Cast.toString(args.ARROW));
        return this._write('ledMatrixState', matrixToHex(arrow ? arrow.matrix : ''));
    }

    displayMatrix (args) {
        return this._write('ledMatrixState', matrixToHex(args.MATRIX));
    }

    displayClear () {
        return this._write('ledMatrixState', '0000000000');
    }

    setScrollInterval (args) {
        const delay = Math.min(Math.max(Math.round(Cast.toNumber(args.MS)), 0), 0xffff);
        return this._write('scrollingDelay', uintToHex(delay, 2));
    }

    /**
     * an LED position from block arguments
     * @param {object} args
     * @returns {?{x: number, y: number}} null outside the 5 x 5 matrix
     */
    _position (args) {
        const x = Math.round(Cast.toNumber(args.X));
        const y = Math.round(Cast.toNumber(args.Y));
        return (x >= 0 && x < 5 && y >= 0 && y < 5) ? {x, y} : null;
    }

    // Read the LED matrix, change one LED and write it back.
    _changeLed (args, change) {
        if (!this._ready()) return Promise.resolve(this._lastMessage);
        const position = this._position(args);
        if (!position) return Promise.resolve(this._lastMessage);
        return this._request('read ledMatrixState').then(response => {
            if (!response.result) return this._fail(response);
            const rows = [];
            for (let row = 0; row < 5; row++) rows.push(parseInt(response.message.substr(row * 2, 2), 16) || 0);
            const bit = 0x10 >> position.x;
            rows[position.y] = change(rows[position.y], bit) & 0x1f;
            return this._write('ledMatrixState', rows.map(row => row.toString(16).padStart(2, '0')).join(''));
        });
    }

    plot (args) {
        return this._changeLed(args, (row, bit) => row | bit);
    }

    unplot (args) {
        return this._changeLed(args, (row, bit) => row & ~bit);
    }

    toggle (args) {
        return this._changeLed(args, (row, bit) => row ^ bit);
    }

    isLit (args) {
        if (!this._ready()) return false;
        const position = this._position(args);
        if (!position) return false;
        return this._request('read ledMatrixState').then(response => {
            if (!response.result) {
                this._fail(response);
                return false;
            }
            const row = parseInt(response.message.substr(position.y * 2, 2), 16) || 0;
            return (row & (0x10 >> position.x)) !== 0;
        });
    }

    plotBarGraph (args) {
        const matrix = barGraphMatrix(Cast.toNumber(args.VALUE), Cast.toNumber(args.HIGH));
        return this._write('ledMatrixState', matrixToHex(matrix));
    }

    /**
     * the latest accelerometer sample (mg), read at most once a frame; also tracks shakes
     * @returns {?{x: number, y: number, z: number}|Promise<?object>}
     */
    _readAccelerometer () {
        return this._readCached('accelerometerData', hex => {
            if (hex.length < 12) return null;
            const accel = {x: hexToInt(hex, 0, 2, true), y: hexToInt(hex, 2, 2, true), z: hexToInt(hex, 4, 2, true)};
            this._trackMotion(accel);
            return accel;
        }, null);
    }

    // Count the sign changes beyond the shake threshold on each axis, as the micro:bit runtime does.
    _trackMotion (accel) {
        const motion = this._motion;
        const now = Date.now();
        motion.accel = accel;
        for (const axis of ['x', 'y', 'z']) {
            let sign = 0;
            if (accel[axis] > SHAKE_THRESHOLD) sign = 1;
            else if (accel[axis] < -SHAKE_THRESHOLD) sign = -1;
            if (sign === 0) continue;
            if (motion.signs[axis] !== 0 && motion.signs[axis] !== sign) motion.flips.push(now);
            motion.signs[axis] = sign;
        }
        motion.flips = motion.flips.filter(time => now - time < SHAKE_WINDOW);
    }

    /**
     * the current gesture from the latest sample: shake first, then free fall, then the posture
     * @returns {?string}
     */
    _currentGesture () {
        const accel = this._motion.accel;
        if (!accel) return null;
        if (this._motion.flips.filter(time => Date.now() - time < SHAKE_WINDOW).length >= SHAKE_COUNT) {
            return 'shake';
        }
        if (Math.hypot(accel.x, accel.y, accel.z) < FREEFALL_THRESHOLD) return 'freeFall';
        return postureOf(accel);
    }

    /*
     * Evaluated by the runtime every frame: answer from the latest sample at once and
     * request a new one, so that the hat does not wait for Bluetooth.
     */
    whenGesture (args) {
        this._syncConnection();
        if (!this._connected) return false;
        this._readAccelerometer();
        return this._currentGesture() === Cast.toString(args.GESTURE);
    }

    isGesture (args) {
        const gesture = Cast.toString(args.GESTURE);
        return Promise.resolve(this._readAccelerometer()).then(() => this._currentGesture() === gesture);
    }

    getAcceleration (args) {
        const axis = Cast.toString(args.AXIS);
        return Promise.resolve(this._readAccelerometer()).then(accel => {
            if (!accel) return '';
            if (axis === 'strength') return Math.round(Math.hypot(accel.x, accel.y, accel.z));
            return Object.prototype.hasOwnProperty.call(accel, axis) ? accel[axis] : '';
        });
    }

    /*
     * pitch: positive when the logo end goes down; roll: positive when the right side goes down;
     * both are 0 with the screen up
     */
    getRotation (args) {
        const rotation = Cast.toString(args.ROTATION);
        return Promise.resolve(this._readAccelerometer()).then(accel => {
            if (!accel) return '';
            const along = rotation === 'roll' ? accel.x : accel.y;
            return Math.round(Math.atan2(along, -accel.z) * 180 / Math.PI);
        });
    }

    getTemperature () {
        return this._readCached('temperature', hex => (hex.length < 2 ? '' : hexToInt(hex, 0, 1, true)), '');
    }

    /**
     * bearing in degrees; empty if the compass is not calibrated
     * (V1 returns an empty value, V2 returns 0 and cannot be told apart from north)
     */
    getBearing () {
        return this._readCached('magnetometerBearing', hex => {
            if (hex.length < 4) {
                this._lastMessage = MESSAGES.uncalibrated;
                return '';
            }
            return hexToInt(hex, 0, 2, false);
        }, '');
    }

    /**
     * magnetic force in µT; the micro:bit sends nT
     * @param {object} args
     * @returns {Promise<number|string>}
     */
    getMagneticForce (args) {
        const axis = Cast.toString(args.AXIS);
        const read = this._readCached('magnetometerData', hex => {
            if (hex.length < 12) return null;
            return {x: hexToInt(hex, 0, 2, true), y: hexToInt(hex, 2, 2, true), z: hexToInt(hex, 4, 2, true)};
        }, null);
        return Promise.resolve(read).then(field => {
            if (!field) return '';
            const nanotesla = axis === 'strength' ? Math.hypot(field.x, field.y, field.z) : field[axis];
            if (typeof nanotesla !== 'number') return '';
            return Math.round(nanotesla / 100) / 10;
        });
    }

    /**
     * whether the compass is calibrated: a V1 returns an empty bearing when it is not, and a V2
     * returns 0, which one value cannot tell apart from north; see UNCALIBRATED_ZERO_READS
     * @returns {Promise<boolean>} - false also when not connected or the read fails
     */
    isCompassCalibrated () {
        if (!this._ready()) return Promise.resolve(false);
        const read = remaining => this._request('read magnetometerBearing').then(response => {
            if (!response.result) {
                this._fail(response);
                return false;
            }
            if (response.message.length >= 4 && hexToInt(response.message, 0, 2, false) !== 0) {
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
        if (!this._ready()) return Promise.resolve(this._lastMessage);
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

    /**
     * a pin number from a block argument
     * @param {*} value
     * @returns {?number} null for a pin that is not offered
     */
    _pin (value) {
        const number = Math.round(Cast.toNumber(Cast.toString(value).replace(/^P/i, '')));
        if (PINS.includes(number)) return number;
        this._lastMessage = MESSAGES.badPin;
        return null;
    }

    /**
     * set a pin as analog or digital and as input or output, writing only the masks that change;
     * the masks are read from the micro:bit the first time
     * @param {number} pin
     * @param {boolean} analog
     * @param {boolean} input
     * @returns {Promise<boolean>} whether the pin is set
     */
    _configurePin (pin, analog, input) {
        const pins = this._pins;
        const load = (pins.ad === null || pins.io === null) ?
            Promise.all([this._request('read pinAdConfiguration'), this._request('read pinIoConfiguration')])
                .then(([ad, io]) => {
                    if (!ad.result) return this._fail(ad);
                    if (!io.result) return this._fail(io);
                    pins.ad = hexToInt(ad.message.padEnd(6, '0'), 0, 3, false);
                    pins.io = hexToInt(io.message.padEnd(6, '0'), 0, 3, false);
                    return null;
                }) :
            Promise.resolve(null);
        const bit = 1 << pin;
        const update = (name, characteristic, on) => {
            const value = on ? (pins[name] | bit) : (pins[name] & ~bit);
            if (value === pins[name]) return Promise.resolve(true);
            return this._request(`write ${characteristic} ${uintToHex(value, 3)}`).then(response => {
                if (!response.result) {
                    this._fail(response);
                    return false;
                }
                pins[name] = value;
                return true;
            });
        };
        return load.then(() => {
            if (pins.ad === null || pins.io === null) return false;
            return update('ad', 'pinAdConfiguration', analog)
                .then(done => done && update('io', 'pinIoConfiguration', input));
        });
    }

    // Read an input pin; the IO Pin service sends 8-bit values.
    _readPin (args, analog) {
        if (!this._ready()) return Promise.resolve('');
        const pin = this._pin(args.PIN);
        if (pin === null) return Promise.resolve('');
        return this._configurePin(pin, analog, true).then(configured => {
            if (!configured) return '';
            return this._request('read pinData').then(response => {
                if (!response.result) {
                    this._fail(response);
                    return '';
                }
                for (let offset = 0; offset + 1 < response.message.length / 2; offset += 2) {
                    if (hexToInt(response.message, offset, 1, false) === pin) {
                        const value = hexToInt(response.message, offset + 1, 1, false);
                        if (!analog) return value ? 1 : 0;
                        return Math.round(value * 1023 / 255);
                    }
                }
                this._lastMessage = MESSAGES.noPinValue;
                return '';
            });
        });
    }

    digitalRead (args) {
        return this._readPin(args, false);
    }

    analogRead (args) {
        return this._readPin(args, true);
    }

    digitalWrite (args) {
        if (!this._ready()) return Promise.resolve(this._lastMessage);
        const pin = this._pin(args.PIN);
        if (pin === null) return Promise.resolve(this._lastMessage);
        const value = Cast.toNumber(args.VALUE) ? 1 : 0;
        delete this._pins.analog[pin];
        return this._configurePin(pin, false, false).then(configured => {
            if (!configured) return this._lastMessage;
            return this._write('pinData', uintToHex(pin, 1) + uintToHex(value, 1));
        });
    }

    // Drive a pin by PWM: value 0-1024 of the period (µs).
    _writePwm (pin, value, period) {
        return this._configurePin(pin, false, false).then(configured => {
            if (!configured) return this._lastMessage;
            return this._write('pwmControl', uintToHex(pin, 1) + uintToHex(value, 2) + uintToHex(period, 4));
        });
    }

    analogWrite (args) {
        if (!this._ready()) return Promise.resolve(this._lastMessage);
        const pin = this._pin(args.PIN);
        if (pin === null) return Promise.resolve(this._lastMessage);
        const value = Math.min(Math.max(Math.round(Cast.toNumber(args.VALUE)), 0), 1023);
        this._pins.analog[pin] = value;
        return this._writePwm(pin, value, this._pins.periods[pin] || DEFAULT_PWM_PERIOD);
    }

    // Keep the period for the next analog output and apply it to an output in progress.
    analogSetPeriod (args) {
        if (!this._ready()) return Promise.resolve(this._lastMessage);
        const pin = this._pin(args.PIN);
        if (pin === null) return Promise.resolve(this._lastMessage);
        const period = Math.min(Math.max(Math.round(Cast.toNumber(args.PERIOD)), 1), 0xffffffff);
        this._pins.periods[pin] = period;
        if (!Object.prototype.hasOwnProperty.call(this._pins.analog, pin)) return Promise.resolve(this._lastMessage);
        return this._writePwm(pin, this._pins.analog[pin], period);
    }

    // A servo pulse of 500-2500 µs for 0-180 degrees every 20 ms, as the micro:bit runtime does.
    servoWrite (args) {
        if (!this._ready()) return Promise.resolve(this._lastMessage);
        const pin = this._pin(args.PIN);
        if (pin === null) return Promise.resolve(this._lastMessage);
        const angle = Math.min(Math.max(Cast.toNumber(args.ANGLE), 0), 180);
        const pulse = 500 + (angle * 2000 / 180);
        delete this._pins.analog[pin];
        return this._writePwm(pin, Math.round(pulse * 1024 / DEFAULT_PWM_PERIOD), DEFAULT_PWM_PERIOD);
    }

    /**
     * the event IDs of the event hats in the project
     * @returns {Set<number>}
     */
    _eventHatIds () {
        const ids = new Set();
        for (const target of (this.runtime.targets || [])) {
            if (!target.isOriginal || !target.blocks) continue;
            const blocks = target.blocks._blocks;
            for (const block of Object.values(blocks)) {
                if (block.opcode !== 'jtv2microbit_whenEventReceived') continue;
                const input = block.inputs && block.inputs.ID;
                const shadow = input && blocks[input.shadow || input.block];
                const field = shadow && shadow.fields && (shadow.fields.NUM || shadow.fields.TEXT);
                const id = field ? Math.round(Cast.toNumber(field.value)) : NaN;
                if (id > 0 && id <= 0xffff) ids.add(id);
            }
        }
        return ids;
    }

    /*
     * Ask the micro:bit to notify the events of the event hats added since the last request;
     * the micro:bit keeps the earlier requests until disconnected.
     */
    _requestEvents () {
        const added = [...this._eventHatIds()].filter(id => !this._eventIds.has(id));
        if (added.length === 0) return Promise.resolve(null);
        const hex = added.map(id => uintToHex(id, 2) + uintToHex(0, 2)).join('');
        return this._request(`write clientRequirements ${hex}`).then(response => {
            if (!response.result) {
                this._fail(response);
                return null;
            }
            for (const id of added) this._eventIds.add(id);
            return null;
        });
    }

    // Start the event hats for the events (4 bytes each) that jtS3H queued since the last poll.
    _receiveEvents (hex) {
        const received = new Map();
        for (let offset = 0; (offset + 4) * 2 <= hex.length; offset += 4) {
            const id = hexToInt(hex, offset, 2, false);
            const value = hexToInt(hex, offset + 2, 2, false);
            received.set(id, value);
            this._events.value = value;
        }
        if (received.size === 0) return;
        this._events.received = received;
        this.runtime.startHats('jtv2microbit_whenEventReceived');
    }

    // Started by the event polling; runs only for the IDs received in the last poll.
    whenEventReceived (args) {
        const id = Math.round(Cast.toNumber(args.ID));
        if (!this._events.received.has(id)) return false;
        this._events.value = this._events.received.get(id);
        return true;
    }

    getEventValue () {
        return this._events.value;
    }

    sendEvent (args) {
        const id = Math.min(Math.max(Math.round(Cast.toNumber(args.ID)), 0), 0xffff);
        const value = Math.min(Math.max(Math.round(Cast.toNumber(args.VALUE)), 0), 0xffff);
        return this._write('clientEvent', uintToHex(id, 2) + uintToHex(value, 2));
    }

    lastResponse () {
        this._syncConnection();
        return this._lastMessage;
    }
}

module.exports = Scratch3jtv2microbit;
module.exports.textToHex = textToHex;
module.exports.matrixToHex = matrixToHex;
module.exports.barGraphMatrix = barGraphMatrix;
module.exports.postureOf = postureOf;
module.exports.ICONS = ICONS;
module.exports.ARROWS = ARROWS;
