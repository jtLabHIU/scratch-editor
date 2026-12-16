/**
 * @file micro:bit (UART): a Scratch3 extension for micro:bit V1/V2 through jtS3H
 *      scratch3_jtmicrobituart/index.js
 * @module scratch-vm/src/extension/scratch3_jtmicrobituart
 * @version 0.01.261213a
 * @author TANAHASHI, Jiro <jt@do-johodai.ac.jp>
 * @license MIT (see 'LICENSE' file)
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * The micro:bit runs the jtScratch micro:bit (UART) program (in jtS3H, microbit/jtscratch-uart),
 * which runs MakeCode functions for the commands that jtS3H sends over the Bluetooth UART
 * service and reports buttons, gestures and touches as events. A command block returns
 * when the micro:bit has finished it, such as a scrolled text or a tone.
 * The micro:bit V1 has too little memory left with Bluetooth for the events and the music,
 * so its program (main-v1.ts) has neither; the extension polls its state for the hats instead,
 * shows a text of up to 20 characters instead of 50, and sends one command at a time with a pause.
 * It also refuses the light sensor and the compass on a V1, which stop it with error 020, and the pin
 * touches, which hang it after some hundred commands.
 */

const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const Cast = require('../../util/cast');
const {
    blockIconURI, menuIconURI, CONNECT_TIMEOUT, FRAME_INTERVAL, STATUS_INTERVAL, ICONS, ARROWS,
    isLinkUp, menuItems, decodeVersion, deviceName
} = require('../scratch3_jtv2microbit/common');

const EXTENSION_ID = 'jtmicrobituart';
/** the program answers "hi" with this, followed by its version */
const PROGRAM_NAME = 'jtScratch-uart';
/** how long to wait for a command that may take long, such as a text, a melody or the calibration (ms) */
const LONG_TIMEOUT = 190000;
/** a line of the program holds up to 61 bytes, including the ID, the command and the newline */
const MAX_TEXT_LENGTH = 50;
/** a V1 runs out of memory (020) on a text of 39 characters once the state is polled, so it shows less */
const MAX_TEXT_LENGTH_V1 = 20;
/**
 * a V1 hangs now and then when a command arrives right after the reply to the last one (after 36
 * commands with no pause and 240 with 5 ms, but not in 327 with 15 ms), so it gets a pause (ms)
 */
const COMMAND_PAUSE_V1 = 30;

const GESTURES = [
    {value: 'shake', text: 'ゆさぶられた'},
    {value: 'logoUp', text: 'ロゴが上になった'},
    {value: 'logoDown', text: 'ロゴが下になった'},
    {value: 'screenUp', text: '画面が上になった'},
    {value: 'screenDown', text: '画面が下になった'},
    {value: 'tiltLeft', text: '左に傾けた'},
    {value: 'tiltRight', text: '右に傾けた'},
    {value: 'freeFall', text: '落とした'},
    {value: '3g', text: '3Gの力がかかった'},
    {value: '6g', text: '6Gの力がかかった'},
    {value: '8g', text: '8Gの力がかかった'}
];
/** gestures that the program reports only when asked, since they widen the accelerometer range */
const HIGH_G_GESTURES = ['3g', '6g', '8g'];
/** gestures in the state of the V1 program ("st"), in the order of its indices */
const POLLED_GESTURES = GESTURES.map(item => item.value).filter(value => !HIGH_G_GESTURES.includes(value));

const MELODIES = ['ダダダダーン', 'エンターテイナー', 'プレリュード', '喜びの歌', 'ニャン', '着信音', 'ファンク',
    'ブルース', 'ハッピーバースデー', '結婚行進曲', '葬送行進曲', 'オチ', '悪役', '追跡', 'バディン',
    'ワワワワー', 'ジャンプアップ', 'ジャンプダウン', 'パワーアップ', 'パワーダウン']
    .map((text, index) => ({text, value: String(index)}));
const SOUNDS = ['くすくす笑う', 'うれしい', 'こんにちは', 'ふしぎ', '悲しい', 'スライド', '舞い上がる', 'ばね',
    'きらきら', 'あくび']
    .map((text, index) => ({text, value: String(index)}));

const menuItem = (text, value) => ({text, value});
const BUTTON_ITEMS = [menuItem('A', 'A'), menuItem('B', 'B'), menuItem('A+B', 'AB'), menuItem('どれか', 'any')];
const AXIS_ITEMS = [menuItem('x', 'x'), menuItem('y', 'y'), menuItem('z', 'z'), menuItem('大きさ', 's')];
const ROTATION_ITEMS = [menuItem('ピッチ（前後）', 'pitch'), menuItem('ロール（左右）', 'roll')];
const RANGE_ITEMS = ['1', '2', '4', '8'].map(g => menuItem(`${g}G`, g));
const ON_OFF_ITEMS = [menuItem('オン', 'on'), menuItem('オフ', 'off')];
const DIGITAL_VALUE_ITEMS = [menuItem('0', '0'), menuItem('1', '1')];
const PULL_ITEMS = [menuItem('プルアップ', '1'), menuItem('プルダウン', '2'), menuItem('なし', '0')];

const DIGITAL_PINS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 19, 20];
const ANALOG_PINS = [0, 1, 2, 3, 4, 10];
const TOUCH_PINS = [0, 1, 2];

const MESSAGES = {
    helperFailed: 'jtS3Hとの通信に失敗しました。jtS3Hが起動しているか確認してください。',
    notConnected: 'micro:bitに接続していません。',
    noProgram: 'micro:bit (UART)のプログラムが書き込まれていません。' +
        'jtS3Hの microbit/jtscratch-uart のプログラムをMakeCodeでhexにして書き込んでください。',
    v2Only: 'このブロックはmicro:bit V2だけで使えます。',
    badPin: '使えない端子です。'
};

/**
 * keep printable ASCII of a text, replacing the other characters with '?'
 * @param {string} text
 * @param {number} [maxLength] how many characters to keep
 * @returns {string}
 */
const printable = function (text, maxLength = MAX_TEXT_LENGTH) {
    let result = '';
    for (const character of text.slice(0, maxLength)) {
        const code = character.charCodeAt(0);
        result += (code >= 0x20 && code <= 0x7e) ? character : '?';
    }
    return result;
};

/**
 * frequency (Hz) of a MIDI note number
 * @param {number} note
 * @returns {number}
 */
const noteToFrequency = function (note) {
    return Math.round(440 * (2 ** ((note - 69) / 12)));
};

/**
 * translate a jtS3H error message into a message for the user
 * @param {string} message
 * @returns {string}
 */
const describeError = function (message) {
    if (/Characteristic not ready: uart/.test(message || '')) return MESSAGES.noProgram;
    return message;
};

const pinItems = list => list.map(number => ({text: `P${number}`, value: String(number)}));

/**
 * micro:bit V1/V2 through jtS3H, running the jtScratch micro:bit (UART) program
 */
class Scratch3jtmicrobituart {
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
            'displayArrow', 'displayMatrix', 'displayClear', 'setScrollInterval', 'plot', 'unplot', 'toggle',
            'plotBarGraph', 'setBrightness', 'setAccelerometerRange', 'calibrateCompass', 'playTone', 'ringTone',
            'rest', 'stopAllSounds', 'setVolume', 'setTempo', 'startMelody', 'playSound', 'setSpeaker',
            'digitalWrite', 'analogWrite', 'analogSetPeriod', 'servoWrite', 'servoSetPulse', 'setPull']) {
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
        /** per query: the latest value, its time and the request in flight */
        this._cache = {};
        /** events that the program has been asked to report: touch pins, the logo and high-g gestures */
        this._watched = new Set();
        /** V1: the state command for the hats in the project, or null without such hats */
        this._stateLine = null;
        /** V1: the last state of the buttons, the gesture and the touch pins, or null */
        this._state = null;
        /** V1: the end of the commands sent so far; replaced here so that waiting ones are dropped */
        this._queue = {tail: Promise.resolve()};
    }

    /**
     * @returns {object} metadata for this extension and its blocks.
     */
    getInfo () {
        const xy = {
            X: {type: ArgumentType.NUMBER, defaultValue: 0},
            Y: {type: ArgumentType.NUMBER, defaultValue: 0}
        };
        const digitalPin = {type: ArgumentType.NUMBER, menu: 'digitalPins', defaultValue: 0};
        const analogPin = {type: ArgumentType.NUMBER, menu: 'analogPins', defaultValue: 0};
        const touchPin = {type: ArgumentType.NUMBER, menu: 'touchPins', defaultValue: 0};
        const command = (opcode, text, args) => ({opcode, text, blockType: BlockType.COMMAND, arguments: args});
        const reporter = (opcode, text, args) => ({opcode, text, blockType: BlockType.REPORTER, arguments: args});
        const boolean = (opcode, text, args) => ({opcode, text, blockType: BlockType.BOOLEAN, arguments: args});
        // Hats are started by the events of the program like the built-in key hat.
        const hat = (opcode, text, args) => ({
            opcode, text, blockType: BlockType.HAT, isEdgeActivated: false, arguments: args
        });
        const number = defaultValue => ({type: ArgumentType.NUMBER, defaultValue});
        const menu = (name, defaultValue) => ({type: ArgumentType.STRING, menu: name, defaultValue});
        return {
            id: EXTENSION_ID,
            name: 'micro:bit (UART)',
            menuIconURI: menuIconURI,
            blockIconURI: blockIconURI,
            blocks: [
                command('connect', 'micro:bit [NAME] に接続する',
                    {NAME: {type: ArgumentType.STRING, defaultValue: 'zetit'}}),
                command('disconnect', 'micro:bitとの接続を切る'),
                boolean('isConnected', 'micro:bitと接続している'),
                reporter('getVersion', 'micro:bitの種類'),
                '---',
                command('displayText', '[TEXT] を表示する', {TEXT: {type: ArgumentType.STRING, defaultValue: 'Hello!'}}),
                command('displayNumber', '数 [NUM] を表示する', {NUM: number(0)}),
                command('displayIcon', 'アイコン [ICON] を表示する', {ICON: menu('icons', 'heart')}),
                command('displayArrow', '矢印 [ARROW] を表示する', {ARROW: menu('arrows', 'N')}),
                command('displayMatrix', '[MATRIX] を表示する',
                    {MATRIX: {type: ArgumentType.MATRIX, defaultValue: '0101010101100010101000100'}}),
                command('displayClear', '表示を消す'),
                command('setScrollInterval', '文字を流す間隔を [MS] ミリ秒にする', {MS: number(150)}),
                '---',
                command('plot', 'x [X] y [Y] を点灯する', xy),
                command('unplot', 'x [X] y [Y] を消灯する', xy),
                command('toggle', 'x [X] y [Y] を反転する', xy),
                boolean('isLit', 'x [X] y [Y] が点灯している', xy),
                command('plotBarGraph', '[VALUE] を最大値 [HIGH] の棒グラフで表示する',
                    {VALUE: number(0), HIGH: number(1023)}),
                command('setBrightness', '明るさを [BRIGHTNESS] にする', {BRIGHTNESS: number(255)}),
                reporter('getBrightness', '明るさ'),
                '---',
                hat('whenButtonPressed', 'ボタン [BUTTON] が押されたとき', {BUTTON: menu('hatButtons', 'A')}),
                boolean('isButtonPressed', 'ボタン [BUTTON] が押されている', {BUTTON: menu('buttons', 'A')}),
                hat('whenGesture', '[GESTURE] とき', {GESTURE: menu('hatGestures', 'shake')}),
                boolean('isGesture', '[GESTURE]', {GESTURE: menu('gestures', 'shake')}),
                reporter('getAcceleration', '加速度 (mg) [AXIS]', {AXIS: menu('axes', 'x')}),
                reporter('getRotation', '傾き (°) [ROTATION]', {ROTATION: menu('rotations', 'pitch')}),
                command('setAccelerometerRange', '加速度センサーの範囲を [RANGE] にする',
                    {RANGE: menu('ranges', '2')}),
                reporter('getLightLevel', '明るさセンサー'),
                reporter('getSoundLevel', '音の大きさ'),
                reporter('getTemperature', '温度 (℃)'),
                hat('whenLogoTouched', 'ロゴがタッチされたとき'),
                boolean('isLogoTouched', 'ロゴがタッチされている'),
                hat('whenPinTouched', '端子 [PIN] がタッチされたとき', {PIN: menu('hatTouchPins', '0')}),
                boolean('isPinTouched', '端子 [PIN] がタッチされている', {PIN: touchPin}),
                '---',
                reporter('getBearing', '方角'),
                reporter('getMagneticForce', '磁力 (µT) [AXIS]', {AXIS: menu('axes', 'x')}),
                command('calibrateCompass', 'コンパスを校正する'),
                '---',
                command('playTone', '音 [NOTE] を [MS] ミリ秒鳴らす',
                    {NOTE: {type: ArgumentType.NOTE, defaultValue: 60}, MS: number(500)}),
                command('ringTone', '音 [NOTE] を鳴らし続ける', {NOTE: {type: ArgumentType.NOTE, defaultValue: 60}}),
                command('rest', '[MS] ミリ秒休む', {MS: number(500)}),
                command('stopAllSounds', 'すべての音を止める'),
                command('setVolume', '音量を [VOLUME] にする', {VOLUME: number(128)}),
                command('setTempo', 'テンポを [BPM] にする', {BPM: number(120)}),
                command('startMelody', 'メロディー [MELODY] を開始する', {MELODY: menu('melodies', '0')}),
                command('playSound', '効果音 [SOUND] を鳴らす', {SOUND: menu('sounds', '0')}),
                command('setSpeaker', '内蔵スピーカーを [STATE] にする', {STATE: menu('onOff', 'on')}),
                '---',
                command('digitalWrite', 'デジタルで出力する 端子 [PIN] 値 [VALUE]',
                    {PIN: digitalPin, VALUE: {type: ArgumentType.NUMBER, menu: 'digitalValues', defaultValue: 0}}),
                reporter('digitalRead', 'デジタルで読み取る 端子 [PIN]', {PIN: digitalPin}),
                command('analogWrite', 'アナログで出力する 端子 [PIN] 値 [VALUE]', {PIN: analogPin, VALUE: number(1023)}),
                reporter('analogRead', 'アナログで読み取る 端子 [PIN]', {PIN: analogPin}),
                command('analogSetPeriod', 'アナログ出力の周期を設定する 端子 [PIN] 周期 (µs) [PERIOD]',
                    {PIN: analogPin, PERIOD: number(20000)}),
                command('servoWrite', 'サーボを動かす 端子 [PIN] 角度 [ANGLE]',
                    {PIN: analogPin, ANGLE: {type: ArgumentType.ANGLE, defaultValue: 90}}),
                command('servoSetPulse', 'サーボのパルス幅を設定する 端子 [PIN] 幅 (µs) [MICROS]',
                    {PIN: analogPin, MICROS: number(1500)}),
                command('setPull', '端子 [PIN] のプルを [PULL] にする', {PIN: digitalPin, PULL: menu('pulls', '1')}),
                '---',
                reporter('lastResponse', 'micro:bitからの返答')
            ],
            menus: {
                // Fields (not inputs) so that startHats can match them.
                hatButtons: {acceptReporters: false, items: BUTTON_ITEMS},
                buttons: {acceptReporters: true, items: BUTTON_ITEMS},
                hatGestures: {acceptReporters: false, items: menuItems(GESTURES)},
                gestures: {acceptReporters: true, items: menuItems(GESTURES)},
                hatTouchPins: {acceptReporters: false, items: pinItems(TOUCH_PINS)},
                touchPins: {acceptReporters: true, items: pinItems(TOUCH_PINS)},
                digitalPins: {acceptReporters: true, items: pinItems(DIGITAL_PINS)},
                analogPins: {acceptReporters: true, items: pinItems(ANALOG_PINS)},
                icons: {acceptReporters: true, items: menuItems(ICONS)},
                arrows: {acceptReporters: true, items: menuItems(ARROWS)},
                axes: {acceptReporters: true, items: AXIS_ITEMS},
                rotations: {acceptReporters: true, items: ROTATION_ITEMS},
                ranges: {acceptReporters: true, items: RANGE_ITEMS},
                melodies: {acceptReporters: true, items: MELODIES},
                sounds: {acceptReporters: true, items: SOUNDS},
                onOff: {acceptReporters: false, items: ON_OFF_ITEMS},
                digitalValues: {acceptReporters: true, items: DIGITAL_VALUE_ITEMS},
                pulls: {acceptReporters: false, items: PULL_ITEMS}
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
     * @param {string} request
     * @param {?number} timeout
     * @returns {Promise<{result: boolean, message: string}>}
     */
    _request (request, timeout = null) {
        return Promise.resolve(this._client.request(request, 'microbit', 'sync', timeout))
            .then(response => {
                if (!response) return {result: false, message: MESSAGES.helperFailed};
                return {result: Boolean(response.result), message: String(response.message)};
            });
    }

    /**
     * send a command to the program; unless the micro:bit is known to be a V2, wait until the
     * commands before it are answered and for a pause
     * @param {string} request 'uart ...' or 'uartread ...'
     * @param {?number} timeout
     * @returns {Promise<{result: boolean, message: string}>}
     */
    _uartRequest (request, timeout = null) {
        if (this._version === 'V2') return this._request(request, timeout);
        const queue = this._queue;
        const reply = queue.tail.then(() => {
            if (queue !== this._queue) return {result: false, message: MESSAGES.notConnected};
            return this._request(request, timeout);
        });
        queue.tail = reply.then(() => new Promise(resolve => setTimeout(resolve, COMMAND_PAUSE_V1)));
        return reply;
    }

    // Record a failed response for the response reporter and return it.
    _fail (response) {
        this._lastMessage = describeError(response.message);
        return this._lastMessage;
    }

    // Check the connection before a command; record the reason when not connected.
    _ready () {
        this._syncConnection();
        if (!this._connected) this._lastMessage = MESSAGES.notConnected;
        return this._connected;
    }

    // Check that the micro:bit is a V2 for a block that a V1 lacks or that stops it (the light sensor,
    // the compass and the pin touches); record the reason when not.
    _readyV2 () {
        if (!this._ready()) return false;
        if (this._version === 'V1') {
            this._lastMessage = MESSAGES.v2Only;
            return false;
        }
        return true;
    }

    /**
     * run a command of the program and record its result
     * @param {string} line command and arguments
     * @param {?number} timeout
     * @returns {Promise<string>} the message for the response reporter
     */
    _command (line, timeout = LONG_TIMEOUT) {
        if (!this._ready()) return Promise.resolve(this._lastMessage);
        return this._uartRequest(`uart ${line}`, timeout).then(response => {
            if (!response.result) return this._fail(response);
            this._lastMessage = 'OK';
            return this._lastMessage;
        });
    }

    /**
     * ask the program for a value, at most once a frame for the same question
     * @param {string} line command and arguments
     * @param {function(string): (number|string|boolean)} decode
     * @param {(number|string|boolean)} fallback value while not connected or on an error
     * @returns {(number|string|boolean)|Promise<(number|string|boolean)>}
     */
    _query (line, decode, fallback) {
        if (!this._ready()) return fallback;
        const cache = this._cache[line] || (this._cache[line] = {value: fallback, time: 0});
        if (cache.pending) return cache.pending;
        if (Date.now() - cache.time < FRAME_INTERVAL) return cache.value;
        cache.pending = this._uartRequest(`uartread ${line}`).then(response => {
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

    _number (line) {
        return this._query(line, message => {
            const value = Number(message);
            return Number.isFinite(value) ? value : '';
        }, '');
    }

    _flag (line) {
        return this._query(line, message => message === '1', false);
    }

    connect (args) {
        this._syncConnection();
        const name = deviceName(Cast.toString(args.NAME));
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
                return this._uartRequest('uart hi').then(hello => {
                    if (!hello.result || !hello.message.startsWith(PROGRAM_NAME)) {
                        this._fail(hello.result ? {message: MESSAGES.noProgram} : hello);
                        const reason = this._lastMessage;
                        return this._request('disconnect').then(() => {
                            this._lastMessage = reason;
                            return reason;
                        });
                    }
                    this._connected = true;
                    this._name = name;
                    return this._request('read modelNumberString').then(model => {
                        this._version = decodeVersion(model);
                        this._lastMessage = `${name} (${this._version || 'unknown'}) に接続しました。`;
                        this._startPolling(generation);
                        return this._lastMessage;
                    });
                });
            });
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
     * Poll the events of the program while connected; once a second, check the link
     * and ask the program for the events of newly added touch, logo and high-g hats.
     */
    _startPolling (generation) {
        this._stopPolling();
        let lastStatus = 0;
        const poll = () => {
            this._pollTimer = null;
            if (!this._connected || generation !== this._client.connectionGeneration) return;
            const requests = [this._version === 'V1' ? this._pollState() : this._request('uartevents')];
            if (Date.now() - lastStatus >= STATUS_INTERVAL) {
                lastStatus = Date.now();
                requests.push(this._request('status'));
                requests.push(this._watchEvents());
            }
            Promise.all(requests).then(([events, status]) => {
                if (!this._connected || generation !== this._client.connectionGeneration) return;
                if (events && events.result) this._startEventHats(events.message);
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

    /**
     * the fields of the hats of this extension in the project
     * @param {string} opcode without the extension ID
     * @param {string} field
     * @returns {Set<string>} field values; '' for a hat without the field
     */
    _hatFields (opcode, field) {
        const values = new Set();
        for (const target of (this.runtime.targets || [])) {
            if (!target.isOriginal || !target.blocks) continue;
            for (const block of Object.values(target.blocks._blocks)) {
                if (block.opcode !== `${EXTENSION_ID}_${opcode}`) continue;
                values.add(block.fields && block.fields[field] ? String(block.fields[field].value) : '');
            }
        }
        return values;
    }

    // Ask the program to report the events of touch, logo and high-g hats once per connection.
    // The V1 program has no events; choose what to poll for the hats instead.
    _watchEvents () {
        if (this._version === 'V1') {
            const hats = this._hatFields('whenButtonPressed', 'BUTTON').size +
                this._hatFields('whenGesture', 'GESTURE').size;
            const line = hats ? 'st' : null;
            if (line !== this._stateLine) {
                this._stateLine = line;
                this._state = null;
            }
            return Promise.resolve(null);
        }
        const lines = [];
        for (const pin of this._hatFields('whenPinTouched', 'PIN')) lines.push(`tw ${pin}`);
        for (const gesture of this._hatFields('whenGesture', 'GESTURE')) {
            if (HIGH_G_GESTURES.includes(gesture)) lines.push(`gw ${gesture}`);
        }
        if (this._version === 'V2' && this._hatFields('whenLogoTouched', '').size) lines.push('lw');
        const added = lines.filter(line => !this._watched.has(line));
        return Promise.all(added.map(line => this._uartRequest(`uart ${line}`).then(response => {
            if (response.result) this._watched.add(line);
            else this._fail(response);
        }))).then(() => null);
    }

    /**
     * V1: ask the program for its state and turn the changes since the last state into events
     * like those of the V2 program
     * @returns {Promise<?{result: boolean, message: string}>} the events as a JSON array
     */
    _pollState () {
        const line = this._stateLine;
        if (!line) return Promise.resolve(null);
        return this._uartRequest(`uartread ${line}`).then(response => {
            if (!response.result || line !== this._stateLine) return null;
            const [buttons = '', gesture = ''] = response.message.split(' ');
            const state = {
                a: buttons[0] === '1',
                b: buttons[1] === '1',
                gesture: POLLED_GESTURES[Number(gesture)] || null
            };
            const last = this._state;
            this._state = state;
            if (!last) return null;
            const events = [];
            if (state.a && state.b) {
                if (!(last.a && last.b)) events.push('b AB');
            } else {
                if (state.a && !last.a) events.push('b A');
                if (state.b && !last.b) events.push('b B');
            }
            if (state.gesture && state.gesture !== last.gesture) events.push(`g ${state.gesture}`);
            return {result: true, message: JSON.stringify(events)};
        });
    }

    // Start the hats for the events in a JSON array from jtS3H.
    _startEventHats (message) {
        let events = [];
        try {
            events = JSON.parse(message);
        } catch {
            return;
        }
        for (const event of events) {
            const [kind, value] = String(event).split(' ');
            if (kind === 'b') {
                this.runtime.startHats(`${EXTENSION_ID}_whenButtonPressed`, {BUTTON: value});
                this.runtime.startHats(`${EXTENSION_ID}_whenButtonPressed`, {BUTTON: 'any'});
            } else if (kind === 'g') {
                this.runtime.startHats(`${EXTENSION_ID}_whenGesture`, {GESTURE: value});
            } else if (kind === 't') {
                this.runtime.startHats(`${EXTENSION_ID}_whenPinTouched`, {PIN: value});
            } else if (kind === 'l') {
                this.runtime.startHats(`${EXTENSION_ID}_whenLogoTouched`);
            }
        }
    }

    // The hats are started only by the events (or by clicking the script).
    whenButtonPressed () {
        return true;
    }

    whenGesture () {
        return true;
    }

    whenLogoTouched () {
        return true;
    }

    whenPinTouched () {
        return true;
    }

    /**
     * a position from block arguments
     * @param {object} args
     * @returns {?string} "x y", or null outside the 5 x 5 matrix
     */
    _position (args) {
        const x = Math.round(Cast.toNumber(args.X));
        const y = Math.round(Cast.toNumber(args.Y));
        return (x >= 0 && x < 5 && y >= 0 && y < 5) ? `${x} ${y}` : null;
    }

    /**
     * a pin number from a block argument
     * @param {*} value
     * @param {number[]} allowed
     * @returns {?number} null for a pin that is not allowed
     */
    _pin (value, allowed) {
        const number = Math.round(Cast.toNumber(Cast.toString(value).replace(/^P/i, '')));
        if (allowed.includes(number)) return number;
        this._lastMessage = MESSAGES.badPin;
        return null;
    }

    displayText (args) {
        const text = printable(Cast.toString(args.TEXT),
            this._version === 'V1' ? MAX_TEXT_LENGTH_V1 : MAX_TEXT_LENGTH);
        if (!text.trim()) return this.displayClear();
        return this._command(`t ${text}`);
    }

    displayNumber (args) {
        return this._command(`n ${Cast.toNumber(args.NUM)}`);
    }

    displayIcon (args) {
        const icon = ICONS.find(item => item.value === Cast.toString(args.ICON));
        return this._showMatrix(icon ? icon.matrix : '');
    }

    displayArrow (args) {
        const arrow = ARROWS.find(item => item.value === Cast.toString(args.ARROW));
        return this._showMatrix(arrow ? arrow.matrix : '');
    }

    displayMatrix (args) {
        return this._showMatrix(Cast.toString(args.MATRIX));
    }

    _showMatrix (matrix) {
        return this._command(`i ${matrix.replace(/[^01]/g, '').padEnd(25, '0')
            .slice(0, 25)}`);
    }

    displayClear () {
        return this._command('c');
    }

    setScrollInterval (args) {
        return this._command(`si ${Math.max(0, Math.round(Cast.toNumber(args.MS)))}`);
    }

    plot (args) {
        const position = this._position(args);
        return position ? this._command(`p ${position}`) : Promise.resolve(this._lastMessage);
    }

    unplot (args) {
        const position = this._position(args);
        return position ? this._command(`u ${position}`) : Promise.resolve(this._lastMessage);
    }

    toggle (args) {
        const position = this._position(args);
        return position ? this._command(`o ${position}`) : Promise.resolve(this._lastMessage);
    }

    isLit (args) {
        const position = this._position(args);
        return position ? this._flag(`q ${position}`) : false;
    }

    plotBarGraph (args) {
        return this._command(`bg ${Cast.toNumber(args.VALUE)} ${Cast.toNumber(args.HIGH)}`);
    }

    setBrightness (args) {
        const brightness = Math.min(Math.max(Math.round(Cast.toNumber(args.BRIGHTNESS)), 0), 255);
        return this._command(`br ${brightness}`);
    }

    getBrightness () {
        return this._number('gb');
    }

    isButtonPressed (args) {
        const button = Cast.toString(args.BUTTON);
        if (button === 'any') {
            return Promise.all([this._flag('ba A'), this._flag('ba B')]).then(([a, b]) => a || b);
        }
        if (!['A', 'B', 'AB'].includes(button)) return false;
        return this._flag(`ba ${button}`);
    }

    isGesture (args) {
        const gesture = Cast.toString(args.GESTURE);
        if (!GESTURES.some(item => item.value === gesture)) return false;
        return this._flag(`ig ${gesture}`);
    }

    getAcceleration (args) {
        const axis = Cast.toString(args.AXIS);
        return ['x', 'y', 'z', 's'].includes(axis) ? this._number(`ac ${axis}`) : '';
    }

    getRotation (args) {
        return this._number(`ro ${Cast.toString(args.ROTATION) === 'roll' ? 'r' : 'p'}`);
    }

    setAccelerometerRange (args) {
        const range = Cast.toString(args.RANGE).replace(/g$/i, '');
        return this._command(`ar ${['1', '2', '4', '8'].includes(range) ? range : '2'}`);
    }

    getLightLevel () {
        if (!this._readyV2()) return '';
        return this._number('ll');
    }

    getSoundLevel () {
        if (!this._readyV2()) return '';
        return this._number('sl');
    }

    getTemperature () {
        return this._number('tm');
    }

    isLogoTouched () {
        if (!this._readyV2()) return false;
        return this._flag('lg');
    }

    isPinTouched (args) {
        if (!this._readyV2()) return false;
        const pin = this._pin(args.PIN, TOUCH_PINS);
        return pin === null ? false : this._flag(`tc ${pin}`);
    }

    getBearing () {
        if (!this._readyV2()) return '';
        return this._number('hd');
    }

    getMagneticForce (args) {
        if (!this._readyV2()) return '';
        const axis = Cast.toString(args.AXIS);
        return ['x', 'y', 'z', 's'].includes(axis) ? this._number(`mf ${axis}`) : '';
    }

    calibrateCompass () {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        return this._command('cc');
    }

    playTone (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        const frequency = noteToFrequency(Cast.toNumber(args.NOTE));
        const duration = Math.max(0, Math.round(Cast.toNumber(args.MS)));
        return this._command(`pt ${frequency} ${duration}`);
    }

    ringTone (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        return this._command(`rt ${noteToFrequency(Cast.toNumber(args.NOTE))}`);
    }

    rest (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        return this._command(`rs ${Math.max(0, Math.round(Cast.toNumber(args.MS)))}`);
    }

    stopAllSounds () {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        return this._command('ms');
    }

    setVolume (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        return this._command(`vo ${Math.min(Math.max(Math.round(Cast.toNumber(args.VOLUME)), 0), 255)}`);
    }

    setTempo (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        return this._command(`tp ${Math.max(1, Math.round(Cast.toNumber(args.BPM)))}`);
    }

    startMelody (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        const index = Math.round(Cast.toNumber(args.MELODY));
        return this._command(`ml ${index >= 0 && index < MELODIES.length ? index : 0}`);
    }

    playSound (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        const index = Math.round(Cast.toNumber(args.SOUND));
        return this._command(`se ${index >= 0 && index < SOUNDS.length ? index : 0}`);
    }

    setSpeaker (args) {
        if (!this._readyV2()) return Promise.resolve(this._lastMessage);
        return this._command(`sp ${Cast.toString(args.STATE) === 'off' ? 0 : 1}`);
    }

    digitalWrite (args) {
        const pin = this._pin(args.PIN, DIGITAL_PINS);
        if (pin === null) return Promise.resolve(this._lastMessage);
        return this._command(`dw ${pin} ${Cast.toNumber(args.VALUE) ? 1 : 0}`);
    }

    digitalRead (args) {
        const pin = this._pin(args.PIN, DIGITAL_PINS);
        return pin === null ? '' : this._number(`dr ${pin}`);
    }

    analogWrite (args) {
        const pin = this._pin(args.PIN, ANALOG_PINS);
        if (pin === null) return Promise.resolve(this._lastMessage);
        return this._command(`aw ${pin} ${Math.min(Math.max(Math.round(Cast.toNumber(args.VALUE)), 0), 1023)}`);
    }

    analogRead (args) {
        const pin = this._pin(args.PIN, ANALOG_PINS);
        return pin === null ? '' : this._number(`ad ${pin}`);
    }

    analogSetPeriod (args) {
        const pin = this._pin(args.PIN, ANALOG_PINS);
        if (pin === null) return Promise.resolve(this._lastMessage);
        return this._command(`ap ${pin} ${Math.max(1, Math.round(Cast.toNumber(args.PERIOD)))}`);
    }

    servoWrite (args) {
        const pin = this._pin(args.PIN, ANALOG_PINS);
        if (pin === null) return Promise.resolve(this._lastMessage);
        return this._command(`sv ${pin} ${Math.min(Math.max(Math.round(Cast.toNumber(args.ANGLE)), 0), 180)}`);
    }

    servoSetPulse (args) {
        const pin = this._pin(args.PIN, ANALOG_PINS);
        if (pin === null) return Promise.resolve(this._lastMessage);
        return this._command(`sw ${pin} ${Math.max(0, Math.round(Cast.toNumber(args.MICROS)))}`);
    }

    setPull (args) {
        const pin = this._pin(args.PIN, DIGITAL_PINS);
        if (pin === null) return Promise.resolve(this._lastMessage);
        const pull = ['0', '1', '2'].includes(Cast.toString(args.PULL)) ? Cast.toString(args.PULL) : '0';
        return this._command(`pl ${pin} ${pull}`);
    }

    lastResponse () {
        this._syncConnection();
        return this._lastMessage;
    }
}

module.exports = Scratch3jtmicrobituart;
module.exports.noteToFrequency = noteToFrequency;
module.exports.printable = printable;
