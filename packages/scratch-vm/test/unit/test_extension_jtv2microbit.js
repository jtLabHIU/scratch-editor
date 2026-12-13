const tap = require('tap');
const Extension = require('../../src/extensions/scratch3_jtv2microbit');

const MODEL_V1 = Buffer.from('BBC micro:bit').toString('hex');
const MODEL_V2 = Buffer.from('BBC micro:bit V2.0').toString('hex');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A helper stand-in that records requests and answers them through a handler.
const createHelper = handler => {
    const helper = {
        connectionGeneration: 1,
        requests: [],
        request (message, target, type, timeout) {
            helper.requests.push({message, target, type, timeout});
            return Promise.resolve(handler(message));
        }
    };
    return helper;
};

// A handler for a connected micro:bit with the given model and button states.
const deviceHandler = (state, overrides = {}) => message => {
    if (Object.prototype.hasOwnProperty.call(overrides, message)) return overrides[message](message);
    if (message === 'disconnect') return {result: true, message: 'OK'};
    if (message.startsWith('connect ')) return {result: true, message: '{}'};
    if (message === 'read modelNumberString') return {result: true, message: state.model};
    if (message === 'notified buttonAState') return {result: true, message: state.a};
    if (message === 'notified buttonBState') return {result: true, message: state.b};
    if (message === 'status') return {result: true, message: JSON.stringify({connected: state.connected})};
    if (message.startsWith('write ')) return {result: true, message: 'OK'};
    if (message.startsWith('forget ')) return {result: true, message: 'OK'};
    return {result: false, message: `unexpected ${message}`};
};

const createExtension = (t, handler) => {
    const helper = createHelper(handler);
    const hats = [];
    const runtime = {
        ioDevices: {helper},
        startHats: (opcode, fields) => hats.push([opcode, fields.BUTTON])
    };
    const extension = new Extension(runtime);
    t.teardown(() => extension._resetDevice());
    return {extension, helper, hats};
};

tap.test('textToHex encodes printable ASCII and limits the length to 20 bytes', async t => {
    t.equal(Extension.textToHex('Hi!'), '486921');
    t.equal(Extension.textToHex('あA'), '3f41');
    t.equal(Extension.textToHex('x'.repeat(25)), '78'.repeat(20));
});

tap.test('matrixToHex encodes rows with bit 4 as the leftmost LED', async t => {
    t.equal(Extension.matrixToHex('1000000000000000000000001'), '1000000001');
    t.equal(Extension.matrixToHex('1111100000'), '1f00000000');
    t.equal(Extension.matrixToHex(''), '0000000000');
});

tap.test('getInfo lists the micro:bit blocks', async t => {
    const {extension} = createExtension(t, deviceHandler({}));
    const opcodes = extension.getInfo().blocks
        .filter(block => typeof block === 'object')
        .map(block => block.opcode);
    t.same(opcodes, [
        'connect', 'disconnect', 'isConnected', 'whenButtonPressed', 'isButtonPressed',
        'displayText', 'displayMatrix', 'displayClear', 'getBearing', 'isCompassCalibrated', 'calibrateCompass',
        'lastResponse'
    ]);
});

tap.test('connect expands the short name, detects V2 and polls the buttons', async t => {
    const state = {model: MODEL_V2, a: '', b: '', connected: true};
    const {extension, helper, hats} = createExtension(t, deviceHandler(state));

    t.equal(await extension.connect({NAME: ' pogot '}), undefined);

    t.match(extension.lastResponse(), /BBC micro:bit \[pogot\] \(V2\)/);
    t.equal(extension.isConnected(), true);
    t.equal(extension._version, 'V2');
    t.same(helper.requests.slice(0, 3).map(request => request.message), [
        'disconnect', 'connect BBC micro:bit [pogot]', 'read modelNumberString'
    ]);
    t.ok(helper.requests.every(request => request.target === 'microbit' && request.type === 'sync'));
    t.equal(helper.requests[1].timeout, 60000);

    t.equal(extension.isButtonPressed({BUTTON: 'A'}), false);
    state.a = '01';
    await wait(250);
    t.equal(extension.isButtonPressed({BUTTON: 'A'}), true);
    t.equal(extension.isButtonPressed({BUTTON: 'any'}), true);
    t.equal(extension.isButtonPressed({BUTTON: 'B'}), false);
    t.same(hats, [
        ['jtv2microbit_whenButtonPressed', 'A'],
        ['jtv2microbit_whenButtonPressed', 'any']
    ], 'a press starts the hats once');
    state.a = '00';
    state.b = '02';
    await wait(250);
    t.equal(extension.isButtonPressed({BUTTON: 'A'}), false);
    t.equal(extension.isButtonPressed({BUTTON: 'B'}), true);
    t.equal(extension.isButtonPressed({BUTTON: 'C'}), false);
    t.same(hats.slice(2), [
        ['jtv2microbit_whenButtonPressed', 'B'],
        ['jtv2microbit_whenButtonPressed', 'any']
    ], 'releasing A starts nothing and pressing B starts its hats');
});

tap.test('the button hat waits for events instead of being edge-activated', async t => {
    const {extension} = createExtension(t, deviceHandler({}));
    const hat = extension.getInfo().blocks.find(block => block.opcode === 'whenButtonPressed');
    t.equal(hat.isEdgeActivated, false);
    t.equal(extension.getInfo().menus[hat.arguments.BUTTON.menu].acceptReporters, false);
    t.equal(extension.whenButtonPressed({BUTTON: 'A'}), true, 'clicking the script runs it');
});

tap.test('connect keeps a full device name and detects V1', async t => {
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V1, a: '', b: '', connected: true}));

    await extension.connect({NAME: 'BBC micro:bit [zetit]'});

    t.equal(helper.requests[1].message, 'connect BBC micro:bit [zetit]');
    t.equal(extension._version, 'V1');
});

tap.test('connect reports a failure and stays disconnected', async t => {
    const {extension} = createExtension(t, deviceHandler({}, {
        'connect BBC micro:bit [pogot]': () => ({result: false, message: 'Device not found'})
    }));

    await extension.connect({NAME: 'pogot'});
    t.equal(extension.isConnected(), false);
    t.equal(extension.lastResponse(), 'Device not found');
});

tap.test('polling notices that jtS3H lost the micro:bit', async t => {
    const state = {model: MODEL_V2, a: '01', b: '', connected: true};
    const {extension} = createExtension(t, deviceHandler(state));
    await extension.connect({NAME: 'pogot'});
    await wait(150);
    t.equal(extension.isButtonPressed({BUTTON: 'A'}), true);

    state.connected = false;
    await wait(1300);

    t.equal(extension.isConnected(), false);
    t.equal(extension.isButtonPressed({BUTTON: 'A'}), false);
    t.match(extension.lastResponse(), /切れました/);
});

tap.test('a new helper connection forgets the micro:bit', async t => {
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V2, a: '01', b: '', connected: true}));
    await extension.connect({NAME: 'pogot'});
    await wait(150);
    t.equal(extension.isButtonPressed({BUTTON: 'A'}), true);

    helper.connectionGeneration = 2;

    t.equal(extension.isConnected(), false);
    t.equal(extension.isButtonPressed({BUTTON: 'A'}), false);
});

tap.test('display blocks write LED characteristics', async t => {
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V2, a: '', b: '', connected: true}));

    await extension.displayText({TEXT: 'Hi'});
    t.match(extension.lastResponse(), /接続/);
    t.equal(helper.requests.length, 0, 'nothing is sent before connecting');

    await extension.connect({NAME: 'pogot'});
    extension._stopPolling();
    helper.requests.length = 0;
    t.equal(await extension.displayText({TEXT: 'Hi'}), undefined);
    t.equal(extension.lastResponse(), 'OK');
    await extension.displayText({TEXT: ''});
    await extension.displayMatrix({MATRIX: '1000000000000000000000001'});
    await extension.displayClear();

    t.same(helper.requests.map(request => request.message), [
        'write ledText 4869',
        'write ledMatrixState 0000000000',
        'write ledMatrixState 1000000001',
        'write ledMatrixState 0000000000'
    ]);
});

tap.test('getBearing decodes little-endian degrees and reports an uncalibrated compass', async t => {
    let bearing = '0e01';
    const {extension} = createExtension(t, deviceHandler({model: MODEL_V1, a: '', b: '', connected: true}, {
        'read magnetometerBearing': () => ({result: true, message: bearing})
    }));

    t.equal(extension.getBearing(), '');
    await extension.connect({NAME: 'pogot'});
    t.equal(await extension.getBearing(), 270);
    bearing = '';
    await wait(150);
    t.equal(await extension.getBearing(), '');
    t.match(extension.lastResponse(), /校正/);
});

tap.test('getBearing shares a request and reuses a fresh value', async t => {
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V2, a: '', b: '', connected: true}, {
        'read magnetometerBearing': () => ({result: true, message: '5a00'})
    }));
    await extension.connect({NAME: 'pogot'});
    extension._stopPolling();
    helper.requests.length = 0;

    const values = await Promise.all([extension.getBearing(), extension.getBearing()]);
    t.same(values, [90, 90]);
    t.equal(extension.getBearing(), 90, 'a fresh value is returned without a request');
    t.equal(helper.requests.length, 1);
    await wait(150);
    t.equal(await extension.getBearing(), 90);
    t.equal(helper.requests.length, 2);
});

tap.test('isCompassCalibrated tells an uncalibrated V1 by an empty bearing', async t => {
    let bearing = '';
    const {extension} = createExtension(t, deviceHandler({model: MODEL_V1, a: '', b: '', connected: true}, {
        'read magnetometerBearing': () => ({result: true, message: bearing})
    }));
    t.equal(await extension.isCompassCalibrated(), false, 'false while not connected');
    await extension.connect({NAME: 'pogot'});
    t.equal(await extension.isCompassCalibrated(), false);
    t.match(extension.lastResponse(), /校正されていません/);
    bearing = '0e01';
    t.equal(await extension.isCompassCalibrated(), true);
});

tap.test('isCompassCalibrated takes ten reads of 0 on a V2 as uncalibrated', async t => {
    const values = [];
    let reads = 0;
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V2, a: '', b: '', connected: true}, {
        'read magnetometerBearing': () => {
            reads++;
            return {result: true, message: values.length ? values.shift() : '0000'};
        }
    }));
    await extension.connect({NAME: 'pogot'});
    extension._stopPolling();
    helper.requests.length = 0;

    t.equal(await extension.isCompassCalibrated(), false);
    t.equal(reads, 10);
    t.match(extension.lastResponse(), /校正されていません/);

    // north jitters around 0, so a value other than 0 soon appears
    reads = 0;
    values.push('0000', '0000', '6701');
    t.equal(await extension.isCompassCalibrated(), true);
    t.equal(reads, 3);
});

tap.test('missing services are explained in Japanese', async t => {
    const {extension} = createExtension(t, deviceHandler({model: MODEL_V2, a: '', b: '', connected: true}, {
        'write ledText 4869': () => ({result: false, message: 'Characteristic not ready: ledText'})
    }));
    await extension.connect({NAME: 'pogot'});

    await extension.displayText({TEXT: 'Hi'});
    t.match(extension.lastResponse(), /ledText.*MakeCode/);
});

tap.test('calibrateCompass refuses V1 without writing', async t => {
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V1, a: '', b: '', connected: true}));
    await extension.connect({NAME: 'pogot'});
    extension._stopPolling();
    helper.requests.length = 0;

    await extension.calibrateCompass();
    t.match(extension.lastResponse(), /V1/);
    t.equal(helper.requests.length, 0);
});

tap.test('calibrateCompass on V2 waits for the calibration result', async t => {
    let polls = 0;
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V2, a: '', b: '', connected: true}, {
        'notified magnetometerCalibration': () => {
            polls++;
            return {result: true, message: polls < 2 ? '' : '02'};
        }
    }));
    await extension.connect({NAME: 'pogot'});
    extension._stopPolling();
    helper.requests.length = 0;

    await extension.calibrateCompass();
    t.match(extension.lastResponse(), /校正が完了しました/);
    t.same(helper.requests.slice(0, 2).map(request => request.message), [
        'forget magnetometerCalibration', 'write magnetometerCalibration 01'
    ]);
    t.equal(polls, 2);
});

tap.test('disconnect resets the device and a failed helper is reported', async t => {
    let helperUp = true;
    const handler = deviceHandler({model: MODEL_V2, a: '01', b: '', connected: true});
    const {extension} = createExtension(t, message => (helperUp ? handler(message) : false));
    await extension.connect({NAME: 'pogot'});

    await extension.disconnect();
    t.match(extension.lastResponse(), /切りました/);
    t.equal(extension.isConnected(), false);

    helperUp = false;
    await extension.connect({NAME: 'pogot'});
    t.notMatch(extension.lastResponse(), /に接続しました/);
    t.equal(extension.isConnected(), false);
});
