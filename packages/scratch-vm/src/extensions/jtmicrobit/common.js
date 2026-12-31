/**
 * @file things shared by the micro:bit (GATT) and micro:bit (UART) extensions
 *      jtmicrobit/common.js
 * @module scratch-vm/src/extension/jtmicrobit/common
 * @license MIT
 * @copyright (C) 2020-2026 jtLab, Hokkaido Information University
 *
 * The jtmicrobit folder is not an extension: it holds the parts that the micro:bit (GATT)
 * extension (scratch3_jtv2microbit) and the micro:bit (UART) extension (scratch3_jtmicrobituart)
 * share, such as the portals to the micro:bit and the command queue.
 */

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
/**
 * one frame of the GUI, which runs the VM in compatibility mode at 30 fps (ms):
 * the buttons are checked every frame, since a hat starts on the next frame anyway,
 * and a sensor value is read once a frame, since a monitor evaluates it every frame
 */
const FRAME_INTERVAL = 1000 / 30;
const STATUS_INTERVAL = 1000;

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
 * the model number string is "BBC micro:bit" on V1 and contains "V2" on V2
 * @param {{result: boolean, message: string}} response hex of modelNumberString
 * @returns {?string} 'V1', 'V2' or null when the read failed
 */
const decodeVersion = function (response) {
    if (!response.result) return null;
    let text = '';
    for (let index = 0; index + 1 < response.message.length; index += 2) {
        text += String.fromCharCode(parseInt(response.message.slice(index, index + 2), 16));
    }
    return /V2/i.test(text) ? 'V2' : 'V1';
};

/**
 * the full advertisement name from a block argument such as "pogot"
 * @param {string} id the five-letter name, or the full advertisement name
 * @returns {string} for example "BBC micro:bit [pogot]"
 */
const deviceName = function (id) {
    const name = String(id).trim();
    return name.startsWith(NAME_PREFIX) ? name : `${NAME_PREFIX} [${name}]`;
};

/**
 * @returns {boolean} whether this is Scratch Desktop, which cancels every choice of a micro:bit of Web Bluetooth
 */
const isDesktop = function () {
    return typeof navigator !== 'undefined' && /\bElectron\//.test(navigator.userAgent);
};

module.exports = {
    blockIconURI,
    menuIconURI,
    NAME_PREFIX,
    CONNECT_TIMEOUT,
    FRAME_INTERVAL,
    STATUS_INTERVAL,
    ICONS,
    ARROWS,
    isLinkUp,
    menuItems,
    decodeVersion,
    deviceName,
    isDesktop
};
