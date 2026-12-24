const tap = require('tap');
const Extension = require('../../src/extensions/scratch3_jtmicrobituart');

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

// A micro:bit running the program; state.replies answers UART commands by their line.
const deviceHandler = state => message => {
    if (message === 'disconnect') return {result: true, message: 'disconnected'};
    if (message.startsWith('connect ')) return {result: true, message: '{}'};
    if (message === 'read modelNumberString') return {result: true, message: state.model};
    if (message === 'status') return {result: true, message: JSON.stringify({connected: state.connected})};
    if (message === 'uartevents') {
        const events = state.events;
        state.events = [];
        return {result: true, message: JSON.stringify(events)};
    }
    const uart = /^uart(?:read)? (.*)$/.exec(message);
    if (uart) {
        const line = uart[1];
        if (line === 'hi') return state.hello || {result: true, message: 'jtScratch-uart 1'};
        if (Object.prototype.hasOwnProperty.call(state.replies, line)) {
            return {result: true, message: state.replies[line]};
        }
        return {result: true, message: ''};
    }
    return {result: false, message: `unexpected ${message}`};
};

const createExtension = (t, state, targets = []) => {
    const fullState = Object.assign({model: MODEL_V2, connected: true, events: [], replies: {}}, state);
    const helper = createHelper(deviceHandler(fullState));
    const hats = [];
    const runtime = {
        ioDevices: {helper},
        targets,
        // A hat without fields, such as the logo, is recorded by its opcode alone.
        startHats: (opcode, fields) => hats.push(fields ? [opcode, fields] : [opcode])
    };
    const extension = new Extension(runtime);
    t.teardown(() => extension._resetDevice());
    return {extension, helper, hats, state: fullState};
};

const sent = helper => helper.requests.map(request => request.message);

// Connect and stop the polling, so that only block requests are recorded.
const connected = async (t, state, targets) => {
    const context = createExtension(t, state, targets);
    await context.extension.connect({NAME: 'pogot'});
    context.extension._stopPolling();
    context.helper.requests.length = 0;
    return context;
};

tap.test('getInfo names the extension and offers MakeCode-like blocks', async t => {
    const {extension} = createExtension(t, {});
    const info = extension.getInfo();
    t.equal(info.id, 'jtmicrobituart');
    t.equal(info.name, 'micro:bit (UART)');
    const opcodes = info.blocks.filter(block => typeof block === 'object').map(block => block.opcode);
    for (const opcode of ['displayText', 'setBrightness', 'getLightLevel', 'getSoundLevel', 'whenLogoTouched',
        'whenPinTouched', 'playTone', 'startMelody', 'playSound', 'servoSetPulse', 'setPull']) {
        t.ok(opcodes.includes(opcode), opcode);
        t.type(extension[opcode], 'function');
    }
    t.equal(new Set(opcodes).size, opcodes.length);
    for (const block of info.blocks.filter(item => typeof item === 'object' && item.blockType === 'hat')) {
        for (const argument of Object.values(block.arguments || {})) {
            t.equal(info.menus[argument.menu].acceptReporters, false, `${block.opcode} matches a field`);
        }
    }
});

tap.test('connect checks the program, detects the version and polls events', async t => {
    const {extension, helper, hats, state} = createExtension(t, {});
    await extension.connect({NAME: ' pogot '});
    t.equal(extension.isConnected(), true);
    t.equal(extension.getVersion(), 'V2');
    t.same(sent(helper).slice(0, 4), [
        'disconnect', 'connect BBC micro:bit [pogot]', 'uart hi', 'read modelNumberString'
    ]);
    state.events = ['b A', 'g shake', 't 1', 'l'];
    await wait(150);
    t.same(hats, [
        ['jtmicrobituart_whenButtonPressed', {BUTTON: 'A'}],
        ['jtmicrobituart_whenButtonPressed', {BUTTON: 'any'}],
        ['jtmicrobituart_whenGesture', {GESTURE: 'shake'}],
        ['jtmicrobituart_whenPinTouched', {PIN: '1'}],
        ['jtmicrobituart_whenLogoTouched']
    ]);
    state.connected = false;
    await wait(1200);
    t.equal(extension.isConnected(), false);
    t.match(extension.lastResponse(), /切れました/);
});

tap.test('connect without the program explains it and disconnects', async t => {
    const {extension, helper} = createExtension(t, {
        hello: {result: false, message: 'Characteristic not ready: uartRx'}
    });
    await extension.connect({NAME: 'pogot'});
    t.equal(extension.isConnected(), false);
    t.match(extension.lastResponse(), /micro:bit \(UART\)のプログラム/);
    t.equal(sent(helper).at(-1), 'disconnect');
});

tap.test('display, music and pin blocks send program commands', async t => {
    const {extension, helper} = await connected(t, {});
    await extension.displayText({TEXT: 'Hi あ'});
    await extension.displayNumber({NUM: '2.5'});
    await extension.displayIcon({ICON: 'heart'});
    await extension.plot({X: 1, Y: 2});
    await extension.plot({X: 5, Y: 2});
    await extension.setBrightness({BRIGHTNESS: 999});
    await extension.playTone({NOTE: 69, MS: 250});
    await extension.startMelody({MELODY: '3'});
    await extension.digitalWrite({PIN: 'P8', VALUE: '1'});
    await extension.analogWrite({PIN: '8', VALUE: 10});
    await extension.servoWrite({PIN: '0', ANGLE: 200});
    await extension.setPull({PIN: '1', PULL: '2'});
    t.same(sent(helper), [
        'uart t Hi ?',
        'uart n 2.5',
        'uart i 0101011111111110111000100',
        'uart p 1 2',
        'uart br 255',
        'uart pt 440 250',
        'uart ml 3',
        'uart dw 8 1',
        'uart sv 0 180',
        'uart pl 1 2'
    ], 'P8 is not an analog pin and (5, 2) is outside the matrix');
    t.ok(helper.requests.every(request => request.timeout >= 180000), 'commands may take long');
});

tap.test('sensor blocks read once a frame and decode the replies', async t => {
    const {extension, helper} = await connected(t, {replies: {
        'ac x': '-512', 'll': '87', 'tm': '21', 'ba A': '1', 'ba B': '0', 'ig shake': '0', 'hd': '359'
    }});
    t.equal(await extension.getAcceleration({AXIS: 'x'}), -512);
    t.equal(await extension.getAcceleration({AXIS: 'x'}), -512);
    t.equal(await extension.getLightLevel(), 87);
    t.equal(await extension.getTemperature(), 21);
    t.equal(await extension.isButtonPressed({BUTTON: 'any'}), true);
    t.equal(await extension.isGesture({GESTURE: 'shake'}), false);
    t.equal(await extension.getBearing(), 359);
    t.same(sent(helper), [
        'uartread ac x', 'uartread ll', 'uartread tm', 'uartread ba A', 'uartread ba B', 'uartread ig shake',
        'uartread hd'
    ]);
});

tap.test('V2 blocks are refused on a V1', async t => {
    const {extension, helper} = await connected(t, {model: MODEL_V1});
    t.equal(extension.getSoundLevel(), '');
    t.equal(extension.isLogoTouched(), false);
    t.equal(extension.isPinTouched({PIN: '0'}), false);
    t.equal(extension.getLightLevel(), '');
    t.equal(extension.getBearing(), '');
    t.equal(extension.getMagneticForce({AXIS: 's'}), '');
    await extension.calibrateCompass();
    t.match(extension.lastResponse(), /V2/);
    await extension.playSound({SOUND: '1'});
    t.match(extension.lastResponse(), /V2/);
    await extension.playTone({NOTE: 60, MS: 100});
    t.match(extension.lastResponse(), /V2/);
    await extension.startMelody({MELODY: 1});
    t.match(extension.lastResponse(), /V2/);
    t.equal(helper.requests.length, 0);
});

tap.test('a V1 shows a text of up to 20 characters', async t => {
    const {extension, helper} = await connected(t, {model: MODEL_V1});
    await extension.displayText({TEXT: 'x'.repeat(30)});
    t.same(sent(helper), [`uart t ${'x'.repeat(20)}`]);
});

tap.test('touch, logo and high-g hats ask the program for their events once', async t => {
    const block = (opcode, fields) => ({opcode: `jtmicrobituart_${opcode}`, fields});
    const blocks = {
        a: block('whenPinTouched', {PIN: {value: '2'}}),
        b: block('whenGesture', {GESTURE: {value: '6g'}}),
        c: block('whenGesture', {GESTURE: {value: 'shake'}}),
        d: block('whenLogoTouched', {})
    };
    const {extension, helper} = await connected(t, {}, [{isOriginal: true, blocks: {_blocks: blocks}}]);
    await extension._watchEvents();
    await extension._watchEvents();
    t.same(sent(helper), ['uart tw 2', 'uart gw 6g', 'uart lw']);
});

tap.test('a V1 polls its state for the hats and starts them on changes', async t => {
    const block = (opcode, fields) => ({opcode: `jtmicrobituart_${opcode}`, fields});
    const blocks = {
        a: block('whenPinTouched', {PIN: {value: '2'}}),
        b: block('whenGesture', {GESTURE: {value: 'shake'}})
    };
    const {extension, helper, hats, state} = await connected(t, {model: MODEL_V1},
        [{isOriginal: true, blocks: {_blocks: blocks}}]);
    await extension._watchEvents();
    t.same(sent(helper), [], 'no gw or tw for a V1');
    const poll = async reply => {
        state.replies.st = reply;
        const events = await extension._pollState();
        if (events) extension._startEventHats(events.message);
    };
    await poll('00 -1 ');
    t.same(hats, [], 'the first state is the base');
    await poll('10 0 ');
    await poll('10 0 ');
    await poll('11 3 ');
    await poll('01 -1 ');
    await poll('01 0 ');
    const started = hats.map(([opcode, fields]) => `${opcode.replace('jtmicrobituart_', '')} ${
        Object.values(fields || {}).join(',')}`);
    t.same(started, [
        'whenButtonPressed A', 'whenButtonPressed any', 'whenGesture shake',
        'whenButtonPressed AB', 'whenButtonPressed any', 'whenGesture screenUp',
        'whenGesture shake'
    ]);
    t.same(sent(helper).filter(line => line.startsWith('uartread')), Array(6).fill('uartread st'));
});

// Answer the commands of the program after a while and record how many are in flight.
const slowReplies = helper => {
    const record = {most: 0, pauses: []};
    const request = helper.request;
    let inFlight = 0;
    let lastReply = null;
    helper.request = (message, ...rest) => {
        if (!message.startsWith('uart')) return request(message, ...rest);
        record.most = Math.max(record.most, ++inFlight);
        if (lastReply !== null) record.pauses.push(Date.now() - lastReply);
        return wait(20).then(() => request(message, ...rest))
            .then(response => {
                inFlight--;
                lastReply = Date.now();
                return response;
            });
    };
    return record;
};

tap.test('a V1 gets one command at a time with a pause, a V2 gets them at once', async t => {
    const run = async model => {
        const {extension, helper} = await connected(t, {model, replies: {'ro p': '12', 'tm': '23'}});
        const record = slowReplies(helper);
        const values = await Promise.all([
            extension.getRotation({ROTATION: 'pitch'}), extension.getTemperature(), extension.plot({X: 1, Y: 2})
        ]);
        t.same(values.slice(0, 2), [12, 23]);
        t.equal(sent(helper).length, 3);
        return record;
    };
    const v1 = await run(MODEL_V1);
    t.equal(v1.most, 1);
    t.ok(v1.pauses.length === 2 && v1.pauses.every(pause => pause >= 25), `pauses: ${v1.pauses}`);
    t.equal((await run(MODEL_V2)).most, 3);
});

tap.test('commands waiting for a V1 are dropped on a disconnect', async t => {
    const {extension, helper} = await connected(t, {model: MODEL_V1});
    await extension._queue.idle(); // the pause after the "hi" of the connection
    slowReplies(helper);
    const values = Promise.all([extension.getTemperature(), extension.getRotation({ROTATION: 'pitch'})]);
    await wait(5);
    extension._resetDevice();
    await values;
    t.same(sent(helper), ['uartread tm']);
});

tap.test('a V1 does not poll its state without button and gesture hats', async t => {
    const blocks = {a: {opcode: 'jtmicrobituart_whenPinTouched', fields: {PIN: {value: '2'}}}};
    const {extension, helper} = await connected(t, {model: MODEL_V1}, [{isOriginal: true, blocks: {_blocks: blocks}}]);
    await extension._watchEvents();
    t.equal(await extension._pollState(), null);
    t.same(sent(helper), []);
});

tap.test('noteToFrequency and printable', async t => {
    t.equal(Extension.noteToFrequency(69), 440);
    t.equal(Extension.noteToFrequency(60), 262);
    t.equal(Extension.printable('a\tb'), 'a?b');
    t.equal(Extension.printable('x'.repeat(60)).length, 50);
});
