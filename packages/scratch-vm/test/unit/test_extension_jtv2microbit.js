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

const createExtension = (t, handler, targets = []) => {
    const helper = createHelper(handler);
    const hats = [];
    const runtime = {
        ioDevices: {helper},
        targets,
        startHats: (opcode, fields) => hats.push(fields ? [opcode, fields.BUTTON || fields.GESTURE] : [opcode])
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
        'connect', 'disconnect', 'isConnected', 'getVersion', 'lastResponse',
        'displayText', 'displayNumber', 'displayIcon', 'displayArrow', 'displayMatrix', 'displayClear',
        'setScrollInterval', 'plot', 'unplot', 'toggle', 'isLit', 'plotBarGraph',
        'whenButtonPressed', 'isButtonPressed', 'whenGesture', 'isGesture', 'getAcceleration', 'getRotation',
        'getTemperature', 'getBearing', 'getMagneticForce', 'isCompassCalibrated', 'calibrateCompass',
        'digitalWrite', 'digitalRead', 'analogWrite', 'analogRead', 'analogSetPeriod', 'servoWrite',
        'whenEventReceived', 'getEventValue', 'sendEvent'
    ]);
    t.equal(extension.getInfo().id, 'jtv2microbit', 'saved projects keep finding the extension');
    t.equal(extension.getInfo().name, 'micro:bit (GATT)');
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
    t.match(extension.lastResponse(), /校正されていません/);
    t.match(extension.lastResponse(), /つなぐ前/, 'a V1 is told to calibrate before connecting');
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
    t.match(extension.lastResponse(), /つなぐ前/);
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
    t.match(extension.lastResponse(), /「コンパスを校正する」/, 'a V2 can be calibrated through Bluetooth');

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
    t.match(extension.lastResponse(), /つなぐ前/);
    t.notMatch(extension.lastResponse(), /書き込/, 'another program would not keep the calibration');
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

// Connect to a V2 with the given read results and stop the polling, so that only block requests are recorded.
const connected = async (t, reads = {}, targets = []) => {
    const overrides = {};
    for (const [characteristic, value] of Object.entries(reads)) {
        overrides[`read ${characteristic}`] = () => (
            typeof value === 'function' ? value() : {result: true, message: value}
        );
    }
    const context = createExtension(t, deviceHandler({model: MODEL_V2, a: '', b: '', connected: true}, overrides),
        targets);
    await context.extension.connect({NAME: 'pogot'});
    context.extension._stopPolling();
    context.helper.requests.length = 0;
    return context;
};
const sent = helper => helper.requests.map(request => request.message);

tap.test('A+B starts its hat when both buttons are down', async t => {
    const state = {model: MODEL_V2, a: '', b: '', connected: true};
    const {extension, hats} = createExtension(t, deviceHandler(state));
    await extension.connect({NAME: 'pogot'});
    state.a = '01';
    await wait(150);
    t.equal(extension.isButtonPressed({BUTTON: 'AB'}), false);
    state.b = '01';
    await wait(150);
    t.equal(extension.isButtonPressed({BUTTON: 'AB'}), true);
    t.same(hats, [
        ['jtv2microbit_whenButtonPressed', 'A'],
        ['jtv2microbit_whenButtonPressed', 'any'],
        ['jtv2microbit_whenButtonPressed', 'B'],
        ['jtv2microbit_whenButtonPressed', 'AB'],
        ['jtv2microbit_whenButtonPressed', 'any']
    ]);
});

tap.test('number, icon, arrow and scroll interval blocks write the LED service', async t => {
    const {extension, helper} = await connected(t);
    await extension.displayNumber({NUM: '3.5'});
    await extension.displayIcon({ICON: 'heart'});
    await extension.displayIcon({ICON: 'unknown'});
    await extension.displayArrow({ARROW: 'E'});
    await extension.setScrollInterval({MS: 300});
    await extension.setScrollInterval({MS: -5});
    t.same(sent(helper), [
        'write ledText 332e35',
        'write ledMatrixState 0a1f1f0e04',
        'write ledMatrixState 0000000000',
        'write ledMatrixState 04021f0204',
        'write scrollingDelay 2c01',
        'write scrollingDelay 0000'
    ]);
    t.equal(Extension.ICONS.length, 40);
    t.ok(Extension.ICONS.concat(Extension.ARROWS).every(icon => /^[01 ]{29}$/.test(icon.matrix)));
});

tap.test('plot, unplot, toggle and isLit change one LED of the current matrix', async t => {
    let matrix = '1000000000';
    const {extension, helper} = await connected(t, {ledMatrixState: () => ({result: true, message: matrix})});
    await extension.plot({X: 4, Y: 1});
    await extension.unplot({X: 0, Y: 0});
    await extension.toggle({X: 2, Y: 4});
    await extension.plot({X: 5, Y: 0});
    t.same(sent(helper), [
        'read ledMatrixState', 'write ledMatrixState 1001000000',
        'read ledMatrixState', 'write ledMatrixState 0000000000',
        'read ledMatrixState', 'write ledMatrixState 1000000004'
    ], 'a position outside the matrix sends nothing');
    matrix = '0001000000';
    t.equal(await extension.isLit({X: 4, Y: 1}), true);
    t.equal(await extension.isLit({X: 3, Y: 1}), false);
    t.equal(extension.isLit({X: -1, Y: 1}), false);
});

tap.test('the bar graph fills from the bottom row, center first', async t => {
    t.equal(Extension.barGraphMatrix(0, 10), '0'.repeat(25));
    t.equal(Extension.barGraphMatrix(1, 15), `${'0'.repeat(20)}00100`);
    t.equal(Extension.barGraphMatrix(3, 15), `${'0'.repeat(20)}11111`);
    t.equal(Extension.barGraphMatrix(-4, 15), `${'0'.repeat(15)}0010011111`);
    t.equal(Extension.barGraphMatrix(99, 15), '1'.repeat(25));
    const {extension, helper} = await connected(t);
    await extension.plotBarGraph({VALUE: 1023, HIGH: 1023});
    t.same(sent(helper), ['write ledMatrixState 1f1f1f1f1f']);
});

// accelerometerData hex for x, y, z in mg (little-endian sint16)
const accelHex = (x, y, z) => [x, y, z].map(value => ((value + 0x10000) & 0xffff).toString(16).padStart(4, '0'))
    .map(hex => hex.slice(2) + hex.slice(0, 2))
    .join('');

tap.test('acceleration, strength and rotation decode the accelerometer data', async t => {
    const {extension, helper} = await connected(t, {accelerometerData: accelHex(-500, 300, -1000)});
    t.equal(await extension.getAcceleration({AXIS: 'x'}), -500);
    t.equal(await extension.getAcceleration({AXIS: 'y'}), 300);
    t.equal(await extension.getAcceleration({AXIS: 'strength'}), 1158);
    t.equal(await extension.getRotation({ROTATION: 'pitch'}), 17);
    t.equal(await extension.getRotation({ROTATION: 'roll'}), -27);
    t.equal(sent(helper).length, 1, 'one read serves a frame');
});

const gestureHatTargets = () => [{
    isOriginal: true,
    blocks: {_blocks: {hat: {opcode: 'jtv2microbit_whenGesture', fields: {GESTURE: {value: 'shake'}}}}}
}];
const reads = (helper, characteristic) => sent(helper).filter(message => message === `read ${characteristic}`).length;

tap.test('a missing service is asked for once per connection and the gesture hats do not repeat it', async t => {
    const state = {model: MODEL_V2, a: '', b: '', connected: true};
    const {extension, helper} = createExtension(t, deviceHandler(state, {
        'read accelerometerData': () => ({result: false, message: 'Characteristic not ready: accelerometerData'})
    }), gestureHatTargets());
    await extension.connect({NAME: 'pogot'});
    await wait(150);
    t.match(extension.lastResponse(), /accelerometerData.*MakeCode/, 'the first failure is told, even for a hat');

    await extension.displayText({TEXT: 'Hi'});
    await wait(150);
    t.equal(extension.lastResponse(), 'OK', 'the gesture hats leave the response of other blocks');
    t.equal(await extension.getAcceleration({AXIS: 'x'}), '');
    t.match(extension.lastResponse(), /accelerometerData/, 'a reporter still tells it');
    t.equal(reads(helper, 'accelerometerData'), 1, 'the micro:bit is not asked again');

    await extension.connect({NAME: 'pogot'});
    await wait(150);
    t.equal(reads(helper, 'accelerometerData'), 2, 'asked again after reconnecting');
});

tap.test('gesture hats are started by the polling when a gesture begins', async t => {
    let accel = accelHex(0, 0, -1024);
    const state = {model: MODEL_V2, a: '', b: '', connected: true};
    const {extension, hats} = createExtension(t, deviceHandler(state, {
        'read accelerometerData': () => ({result: true, message: accel})
    }), gestureHatTargets());
    await extension.connect({NAME: 'pogot'});
    await wait(600);
    t.same(hats, [['jtv2microbit_whenGesture', 'screenUp']], 'once while the gesture lasts');

    // A hand near the threshold goes in and out of the posture without starting it again.
    for (let i = 0; i < 6; i++) {
        accel = accelHex(0, 0, i % 2 ? -1024 : -700);
        await wait(40);
    }
    accel = accelHex(0, 0, -1024);
    await wait(300);
    t.same(hats.length, 1, 'a flickering posture is not repeated');

    accel = accelHex(-900, 0, 0);
    await wait(60);
    t.same(hats.length, 1, 'a new posture waits until it lasts');
    await wait(600);
    t.same(hats.slice(1), [['jtv2microbit_whenGesture', 'tiltLeft']]);

    accel = accelHex(10, 20, 30);
    await wait(200);
    t.same(hats.slice(2), [['jtv2microbit_whenGesture', 'freeFall']], 'a free fall starts at once');
    t.equal(extension.whenGesture({GESTURE: 'shake'}), true, 'a started or clicked hat runs its script');
});

tap.test('without gesture hats the polling does not read the accelerometer', async t => {
    const state = {model: MODEL_V2, a: '', b: '', connected: true};
    const {extension, helper, hats} = createExtension(t, deviceHandler(state));
    await extension.connect({NAME: 'pogot'});
    await wait(150);
    t.equal(reads(helper, 'accelerometerData'), 0);
    t.same(hats, []);
});

tap.test('gestures follow the micro:bit postures, free fall and shake', async t => {
    t.equal(Extension.postureOf({x: -900, y: 0, z: 0}), 'tiltLeft');
    t.equal(Extension.postureOf({x: 900, y: 0, z: 0}), 'tiltRight');
    t.equal(Extension.postureOf({x: 0, y: 900, z: 0}), 'logoUp');
    t.equal(Extension.postureOf({x: 0, y: -900, z: 0}), 'logoDown');
    t.equal(Extension.postureOf({x: 0, y: 0, z: -1000}), 'screenUp');
    t.equal(Extension.postureOf({x: 0, y: 0, z: 1000}), 'screenDown');
    t.equal(Extension.postureOf({x: 500, y: 500, z: -500}), null);

    let accel = accelHex(0, 0, -1024);
    const {extension} = await connected(t, {accelerometerData: () => ({result: true, message: accel})});
    t.equal(await extension.isGesture({GESTURE: 'screenUp'}), true);

    accel = accelHex(10, 20, 30);
    await wait(40);
    t.equal(await extension.isGesture({GESTURE: 'freeFall'}), true);

    for (const x of [800, -800, 800, -800, 800]) {
        accel = accelHex(x, 0, -1024);
        await wait(40);
        await extension.isGesture({GESTURE: 'shake'});
    }
    t.equal(await extension.isGesture({GESTURE: 'shake'}), true, 'four sign changes beyond 400 mg are a shake');
});

tap.test('temperature is signed and the magnetic force is reported in µT', async t => {
    const {extension} = await connected(t, {
        temperature: 'fb',
        magnetometerData: '072dda3a9355'
    });
    t.equal(await extension.getTemperature(), -5);
    t.equal(await extension.getMagneticForce({AXIS: 'x'}), 11.5);
    t.equal(await extension.getMagneticForce({AXIS: 'z'}), 21.9);
    t.equal(await extension.getMagneticForce({AXIS: 'strength'}), 29);
});

tap.test('pin blocks configure the IO Pin service and write only changed masks', async t => {
    const {extension, helper} = await connected(t, {
        pinAdConfiguration: '000000',
        pinIoConfiguration: '000000',
        pinData: '0001018002ff'
    });
    await extension.digitalWrite({PIN: '0', VALUE: '1'});
    await extension.digitalWrite({PIN: 'P0', VALUE: 0});
    t.same(sent(helper), [
        'read pinAdConfiguration', 'read pinIoConfiguration',
        'write pinData 0001',
        'write pinData 0000'
    ], 'an output pin keeps the masks read at first');

    helper.requests.length = 0;
    t.equal(await extension.digitalRead({PIN: '1'}), 1);
    t.equal(await extension.analogRead({PIN: '2'}), 1023);
    t.same(sent(helper), [
        'write pinIoConfiguration 020000', 'read pinData',
        'write pinAdConfiguration 040000', 'write pinIoConfiguration 060000', 'read pinData'
    ]);

    helper.requests.length = 0;
    await extension.analogWrite({PIN: '1', VALUE: 512});
    await extension.analogSetPeriod({PIN: '1', PERIOD: 1000});
    await extension.analogSetPeriod({PIN: '8', PERIOD: 1000});
    await extension.servoWrite({PIN: '8', ANGLE: 90});
    t.same(sent(helper), [
        'write pinIoConfiguration 040000', 'write pwmControl 010002204e0000',
        'write pwmControl 010002e8030000',
        'write pwmControl 084d00204e0000'
    ], 'a period applies to an analog output in progress; a servo pulse is 1500 µs at 90 degrees');

    helper.requests.length = 0;
    await extension.digitalWrite({PIN: '5', VALUE: 1});
    t.equal(helper.requests.length, 0);
    t.match(extension.lastResponse(), /端子/);
});

tap.test('pin masks are written as 4 bytes to a V1, which ignores shorter ones', async t => {
    const {extension, helper} = createExtension(t, deviceHandler({model: MODEL_V1, a: '', b: '', connected: true}, {
        'read pinAdConfiguration': () => ({result: true, message: '000000'}),
        'read pinIoConfiguration': () => ({result: true, message: '000000'}),
        'read pinData': () => ({result: true, message: '01000239'})
    }));
    await extension.connect({NAME: 'gepit'});
    extension._stopPolling();
    helper.requests.length = 0;

    t.equal(await extension.digitalRead({PIN: '1'}), 0);
    t.equal(await extension.analogRead({PIN: '2'}), 229);
    t.same(sent(helper), [
        'read pinAdConfiguration', 'read pinIoConfiguration',
        'write pinIoConfiguration 02000000', 'read pinData',
        'write pinAdConfiguration 04000000', 'write pinIoConfiguration 06000000', 'read pinData'
    ]);
});

tap.test('event hats ask for their events and start for the queued ones', async t => {
    const hatBlock = id => ({
        hat: {opcode: 'jtv2microbit_whenEventReceived', inputs: {ID: {shadow: `shadow${id}`}}},
        [`shadow${id}`]: {opcode: 'math_number', fields: {NUM: {value: String(id)}}}
    });
    const blocks = Object.assign({}, hatBlock(9000));
    const targets = [{isOriginal: true, blocks: {_blocks: blocks}}];
    let events = '';
    const {extension, helper, hats} = await connected(t, {}, targets);
    helper.requests.length = 0;
    // jtS3H hands over the queued events once.
    const overrides = {'notified microbitEvent': () => {
        const queued = events;
        events = '';
        return {result: true, message: queued};
    }};
    const handler = deviceHandler({model: MODEL_V2, a: '', b: '', connected: true}, overrides);
    extension._client.request = message => {
        helper.requests.push({message});
        return Promise.resolve(handler(message));
    };
    extension._startPolling(extension._connectionGeneration);
    await wait(100);
    t.ok(sent(helper).includes('write clientRequirements 28230000'), 'the hat ID 9000 is requested');

    events = '2823050029230700';
    await wait(100);
    t.same(hats, [['jtv2microbit_whenEventReceived']]);
    t.equal(extension.whenEventReceived({ID: 9000}), true);
    t.equal(extension.getEventValue(), 5);
    t.equal(extension.whenEventReceived({ID: 9002}), false);

    // The VM checks every started hat before running their scripts.
    events = '2823050029230700';
    await wait(100);
    const first = {thread: {}};
    const second = {thread: {}};
    t.equal(extension.whenEventReceived({ID: 9000}, first), true);
    t.equal(extension.whenEventReceived({ID: 9001}, second), true);
    t.equal(extension.getEventValue({}, first), 5, 'each script keeps the value of its own event');
    t.equal(extension.getEventValue({}, second), 7);

    helper.requests.length = 0;
    await extension.sendEvent({ID: 9001, VALUE: 300});
    t.same(sent(helper), ['write clientEvent 29232c01']);
});

tap.test('event hats ask for one event per write and ask again for the rest after a failure', async t => {
    // a write of six events (24 bytes) timed out and stalled the link
    const ids = [9000, 9002, 9003, 9004, 9005, 9006];
    const blocks = {};
    for (const id of ids) {
        blocks[`hat${id}`] = {opcode: 'jtv2microbit_whenEventReceived', inputs: {ID: {shadow: `shadow${id}`}}};
        blocks[`shadow${id}`] = {opcode: 'math_number', fields: {NUM: {value: String(id)}}};
    }
    const targets = [{isOriginal: true, blocks: {_blocks: blocks}}];
    const {extension, helper} = await connected(t, {}, targets);
    // the event ID as a little-endian 16-bit number, then the value 0 (any value)
    const requirement = id => `write clientRequirements ${(id & 0xff).toString(16).padStart(2, '0')}${
        (id >> 8).toString(16).padStart(2, '0')}0000`;
    let failing = requirement(9004);
    const handler = deviceHandler({model: MODEL_V2, a: '', b: '', connected: true});
    extension._client.request = message => {
        helper.requests.push({message});
        if (message === failing) {
            return Promise.resolve({result: false, message: 'Write timed out: clientRequirements'});
        }
        return Promise.resolve(handler(message));
    };
    helper.requests.length = 0;
    await extension._requestEvents();
    t.same(sent(helper), ids.slice(0, 4).map(requirement), 'one event per write, stopping at the failure');

    failing = null;
    helper.requests.length = 0;
    await extension._requestEvents();
    t.same(sent(helper), ids.slice(3).map(requirement), 'the failed and remaining events are asked for again');

    helper.requests.length = 0;
    await extension._requestEvents();
    t.same(sent(helper), [], 'nothing is asked for twice');
});
