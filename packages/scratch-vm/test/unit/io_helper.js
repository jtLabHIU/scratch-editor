const test = require('tap').test;
const Helper = require('../../src/io/helper');
const Runtime = require('../../src/engine/runtime');
const Target = require('../../src/engine/target');
const Variable = require('../../src/engine/variable');
const log = require('../../src/util/log');
const Mesh = require('../../src/extensions/scratch3_jtmesh');
const Tello = require('../../src/extensions/scratch3_jttello');

class MockWebSocket {
    static OPEN = 1;
    static instances = [];

    constructor (url) {
        this.url = url;
        this.readyState = 0;
        this.listeners = {};
        this.sent = [];
        MockWebSocket.instances.push(this);
    }

    addEventListener (name, listener) {
        this.listeners[name] = listener;
    }

    emit (name, event = {}) {
        if (name === 'open') this.readyState = MockWebSocket.OPEN;
        if (name === 'close') this.readyState = 3;
        this.listeners[name](event);
    }

    close () {
        this.readyState = 3;
    }

    send (message) {
        this.sent.push(message);
    }
}

test('helper connection lifecycle', async suite => {
    const originalWebSocket = global.WebSocket;
    global.WebSocket = MockWebSocket;
    suite.teardown(() => {
        global.WebSocket = originalWebSocket;
    });

    await suite.test('variable assignment sends a sensor update through the runtime helper', async t => {
        const runtime = new Runtime();
        const helper = runtime.ioDevices.helper;
        const target = new Target(runtime);
        const requests = [];
        helper.request = (...args) => requests.push(args);
        try {
            MockWebSocket.instances.at(-1).emit('open');
            helper.setMeshActive(true);
            target.createVariable('id', 'score', Variable.SCALAR_TYPE, false);
            target.variables.id.value = 42;
            target.variables.id.value = 'say "hi"';
            t.same(requests, [
                ['sensor-update "score" "42"', 'mesh'],
                ['sensor-update "score" "say ""hi"""', 'mesh']
            ]);
        } finally {
            helper.close();
        }
    });

    await suite.test('only a local page connects', async t => {
        const original = Object.getOwnPropertyDescriptor(globalThis, 'location');
        t.teardown(() => {
            delete globalThis.location;
            if (original) Object.defineProperty(globalThis, 'location', original);
        });
        for (const [url, connects] of [
            ['http://localhost:8601/', true],
            ['http://127.0.0.1:8601/', true],
            ['http://[::1]:8601/', true],
            ['file:///C:/jtS3H/index.html', true],
            ['https://jtlabhiu.github.io/jtBrickTiles/', false],
            ['http://192.168.137.1/', false],
            ['https://localhost.example.com/', false]
        ]) {
            Object.defineProperty(globalThis, 'location', {value: new URL(url), configurable: true});
            const count = MockWebSocket.instances.length;
            const helper = new Helper({});
            t.equal(MockWebSocket.instances.length - count, connects ? 1 : 0, url);
            if (!connects) {
                t.equal(await helper.open(), false);
                t.equal(helper._reconnectTimer, null, 'it does not try again');
                t.equal(await helper.request('status'), false);
            }
            helper.close();
        }
    });

    await suite.test('variables and broadcasts are sent only while Mesh is active', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const requests = [];
        helper.request = (...args) => requests.push(args);
        const connecting = helper.open();
        const socket = MockWebSocket.instances.at(-1);
        socket.emit('open');
        t.equal(await connecting, true);

        // not hosting or joined: nothing is sent, and nothing is logged
        const messages = [];
        const originalLog = log.log;
        log.log = (...args) => messages.push(args);
        try {
            helper.onChangeVariable({name: 'score', value: 1});
            helper.onBroadcast('go');
        } finally {
            log.log = originalLog;
        }
        t.same(requests, []);
        t.same(messages, []);
        t.equal(helper.meshActive, false);

        helper.setMeshActive(true);
        helper.onChangeVariable({name: 'score', value: 2});
        helper.onBroadcast('go');
        t.same(requests, [['sensor-update "score" "2"', 'mesh'], ['broadcast "go"', 'mesh']]);

        helper.setMeshActive(false);
        helper.onChangeVariable({name: 'score', value: 3});
        t.equal(requests.length, 2);

        // the Mesh state is discarded when the helper connection is lost
        helper.setMeshActive(true);
        socket.emit('close');
        t.equal(helper.meshActive, false);
    });

    await suite.test('runtime registers an independent helper with its own connection', async t => {
        const first = new Runtime();
        const second = new Runtime();
        const firstSocket = MockWebSocket.instances.at(-2);
        const secondSocket = MockWebSocket.instances.at(-1);
        try {
            t.ok(first.ioDevices.helper instanceof Helper);
            t.ok(second.ioDevices.helper instanceof Helper);
            t.not(first.ioDevices.helper, second.ioDevices.helper);
            t.equal(firstSocket.url, 'ws://localhost:5963/jtS3H');
            t.equal(secondSocket.url, 'ws://localhost:5963/jtS3H');
            firstSocket.emit('open');
            secondSocket.emit('open');
            firstSocket.emit('message', {
                data: JSON.stringify({commID: -1, message: 'sensor-update', key: 'test', value: 42})
            });
            t.equal(first.ioDevices.helper.meshSensors.test, 42);
            t.notOk(Object.prototype.hasOwnProperty.call(second.ioDevices.helper.meshSensors, 'test'));
        } finally {
            if (first.ioDevices.helper) first.ioDevices.helper.close();
            if (second.ioDevices.helper) second.ioDevices.helper.close();
        }
    });

    await suite.test('shares a pending connection and reconnects after close', async t => {
        const helper = new Helper({});
        const socket = MockWebSocket.instances.at(-1);
        const pending = helper.open();
        const ready = helper.waitReadyState();
        t.equal(socket.url, 'ws://localhost:5963/jtS3H');
        t.equal(helper.open(), pending);
        socket.emit('open');
        t.equal(await pending, true);
        t.equal(await ready, true);
        t.equal(await helper.waitReadyState(), true);
        t.equal(helper.isOpen(), true);
        t.equal(await helper.open(), true);
        socket.emit('close');
        t.equal(helper.isOpen(), false);
        const reconnect = helper.open();
        const replacement = MockWebSocket.instances.at(-1);
        t.not(replacement, socket);
        socket.emit('close');
        replacement.emit('open');
        t.equal(await reconnect, true);
        t.equal(helper.isOpen(), true);
        helper.close();
    });

    await suite.test('connection error and explicit close settle pending opens', async t => {
        const helper = new Helper({});
        const socket = MockWebSocket.instances.at(-1);
        const pending = helper.open();
        socket.emit('error');
        t.equal(await pending, false);
        t.equal(helper.isOpen(), false);
        const reconnect = helper.open();
        const replacement = MockWebSocket.instances.at(-1);
        helper.close();
        t.equal(await reconnect, false);
        replacement.emit('open');
        t.equal(helper.isOpen(), false);
        t.doesNotThrow(() => helper.onBroadcast('test'));
    });

    await suite.test('remote close before opening settles the pending connection', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const pending = helper.open();
        MockWebSocket.instances.at(-1).emit('close');
        t.equal(await pending, false);
        t.equal(helper.isOpen(), false);
    });

    await suite.test('a broadcast from Mesh starts the scripts of the runtime owning the helper', async t => {
        const makeRuntime = () => {
            const runtime = new Runtime();
            const stage = new Target(runtime);
            stage.isStage = true;
            runtime.targets.push(stage);
            stage.createVariable('msg', 'go', Variable.BROADCAST_MESSAGE_TYPE, false);
            const started = [];
            runtime.startHats = (...args) => started.push(args);
            return {runtime, started};
        };
        const first = makeRuntime();
        const firstSocket = MockWebSocket.instances.at(-1);
        const second = makeRuntime();
        t.teardown(() => {
            first.runtime.ioDevices.helper.close();
            second.runtime.ioDevices.helper.close();
        });
        firstSocket.emit('open');
        firstSocket.emit('message', {data: JSON.stringify({commID: -1, message: 'broadcast', key: 'go'})});
        firstSocket.emit('message', {data: JSON.stringify({commID: -1, message: 'broadcast', key: 'unknown'})});
        t.same(first.started, [['event_whenbroadcastreceived', {BROADCAST_OPTION: 'go'}]]);
        t.same(second.started, []);
    });

    await suite.test('a broadcast from Mesh without a stage is ignored', async t => {
        const runtime = new Runtime();
        const socket = MockWebSocket.instances.at(-1);
        const helper = new Helper({});
        const bareSocket = MockWebSocket.instances.at(-1);
        t.teardown(() => {
            runtime.ioDevices.helper.close();
            helper.close();
        });
        const message = {data: JSON.stringify({commID: -1, message: 'broadcast', key: 'go'})};
        socket.emit('open');
        bareSocket.emit('open');
        t.doesNotThrow(() => socket.emit('message', message));
        t.doesNotThrow(() => bareSocket.emit('message', message));
    });

    await suite.test('disconnected notifications log the last attempted URL once per connection', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        MockWebSocket.instances.at(-1).emit('error');
        const pending = helper.open({host: 'example.test', port: 1234, endpoint: 'custom'});
        MockWebSocket.instances.at(-1).emit('error');
        t.equal(await pending, false);
        const messages = [];
        const originalLog = log.log;
        log.log = (...args) => messages.push(args);
        helper.setMeshActive(true);
        try {
            helper.onBroadcast('test');
            helper.onChangeVariable({name: 'test', value: 1});
            helper.onBroadcast('test');
            helper.onChangeVariable({name: 'test', value: 2});
            t.same(messages, [
                ['helper: onBroadCast: unable to connect:', 'ws://example.test:1234/custom'],
                ['helper: onChangeVariable: unable to connect:', 'ws://example.test:1234/custom']
            ]);

            // after a connection is made and lost, a notification logs again
            const reconnecting = helper.open({host: 'example.test', port: 1234, endpoint: 'custom'});
            const socket = MockWebSocket.instances.at(-1);
            socket.emit('open');
            t.equal(await reconnecting, true);
            socket.emit('close');
            messages.length = 0;
            helper.setMeshActive(true);
            helper.onChangeVariable({name: 'test', value: 3});
            helper.onChangeVariable({name: 'test', value: 4});
            t.same(messages, [
                ['helper: onChangeVariable: unable to connect:', 'ws://example.test:1234/custom']
            ]);
        } finally {
            log.log = originalLog;
        }
    });

    await suite.test('waitReadyState can observe a later connection without starting one', async t => {
        const helper = new Helper({});
        MockWebSocket.instances.at(-1).emit('error');
        const count = MockWebSocket.instances.length;
        const ready = helper.waitReadyState();
        t.equal(MockWebSocket.instances.length, count);
        const connecting = helper.open();
        MockWebSocket.instances.at(-1).emit('open');
        t.equal(await connecting, true);
        t.equal(await ready, true);
        helper.close();
    });

    await suite.test('WebSocket constructor failure is reported without throwing', async t => {
        global.WebSocket = class {
            constructor () {
                throw new Error('WebSocket unavailable');
            }
        };
        try {
            const helper = new Helper({});
            t.teardown(() => helper.close());
            t.equal(await helper.open(), false);
            t.equal(helper.isOpen(), false);
            t.doesNotThrow(() => helper.onChangeVariable({name: 'test', value: 1}));
        } finally {
            global.WebSocket = MockWebSocket;
        }
    });

    await suite.test('connection timeout settles and closes the socket', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const socket = MockWebSocket.instances.at(-1);
        const results = await Promise.all([helper.open(), helper.waitReadyState()]);
        t.same(results, [false, false]);
        t.equal(socket.readyState, 3);
        t.equal(helper.isOpen(), false);
    });

    await suite.test('reconnects after initial failure and a subsequent disconnect', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const first = MockWebSocket.instances.at(-1);
        first.emit('error');
        await new Promise(resolve => setTimeout(resolve, 1200));
        const second = MockWebSocket.instances.at(-1);
        t.not(second, first, 'retries when the helper starts later');
        second.emit('open');
        t.ok(helper.isOpen());
        second.emit('close');
        await new Promise(resolve => setTimeout(resolve, 1200));
        const third = MockWebSocket.instances.at(-1);
        t.not(third, second, 'retries after the helper restarts');
        third.emit('open');
        t.ok(helper.isOpen());
        helper.close();
        const count = MockWebSocket.instances.length;
        await new Promise(resolve => setTimeout(resolve, 1200));
        t.equal(MockWebSocket.instances.length, count, 'explicit close stops retries');
    });

    await suite.test('a disconnected request fails without sending later', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        MockWebSocket.instances.at(-1).emit('error');
        const result = await Promise.race([
            helper.request('start', 'mesh'),
            new Promise(resolve => setTimeout(() => resolve('unsettled'), 100))
        ]);
        t.equal(result, false);
        await new Promise(resolve => setTimeout(resolve, 1200));
        const socket = MockWebSocket.instances.at(-1);
        socket.emit('open');
        t.same(socket.sent, [], 'a failed request is not replayed after reconnecting');
    });

    await suite.test('requests resolve on response, timeout, or disconnect', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const socket = MockWebSocket.instances.at(-1);
        socket.emit('open');
        const response = {commID: 1, result: true, message: 'ok'};
        const pending = helper.request('start', 'mesh');
        t.same(socket.sent, ['1:mesh:sync:start']);
        socket.emit('message', {data: JSON.stringify(response)});
        t.same(await pending, response);
        t.equal(await helper.request('status', 'mesh', 'sync', 10), false);
        const interrupted = helper.request('stop', 'mesh');
        socket.emit('close');
        t.equal(await interrupted, false);
    });

    await suite.test('broken, unordered, late and repeated responses are handled', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const socket = MockWebSocket.instances.at(-1);
        socket.emit('open');
        const reply = response => socket.emit('message', {data: JSON.stringify(response)});
        // a broken message is ignored without throwing
        t.doesNotThrow(() => socket.emit('message', {data: '{broken'}));
        t.doesNotThrow(() => socket.emit('message', {data: 'null'}));
        // responses in reverse order reach their own requests
        const first = helper.request('first', 'mesh');
        const second = helper.request('second', 'mesh');
        const [firstID, secondID] = socket.sent.map(message => Number(message.split(':')[0]));
        reply({commID: secondID, result: true, message: 'second'});
        reply({commID: firstID, result: true, message: 'first'});
        t.same([(await first).message, (await second).message], ['first', 'second']);
        // a repeated response and a response after the deadline are not kept
        reply({commID: firstID, result: true, message: 'again'});
        const late = helper.request('late', 'mesh', 'sync', 10);
        t.equal(await late, false);
        reply({commID: firstID + 2, result: true, message: 'late'});
        t.same(helper.responseBuffer, []);
        // the connection is still usable
        const next = helper.request('next', 'mesh');
        reply({commID: firstID + 3, result: true, message: 'next'});
        t.equal((await next).message, 'next');
    });

    await suite.test('an async request returns whether s3h sent it', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const socket = MockWebSocket.instances.at(-1);
        socket.emit('open');
        const pending = helper.request('stop', 'tello', 'async');
        const commID = Number(socket.sent.at(-1).split(':')[0]);
        await new Promise(resolve => setTimeout(resolve, 20));
        socket.emit('message', {data: JSON.stringify({commID, result: true, message: 'sent as async'})});
        t.same(await pending, {commID, result: true, message: 'sent as async'});
    });

    await suite.test('logs hide the password of the Tello Wi-Fi commands', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const socket = MockWebSocket.instances.at(-1);
        socket.emit('open');
        const messages = [];
        const originalLog = log.log;
        log.log = (...args) => messages.push(args.join(' '));
        try {
            const pending = helper.request('ap HomeAP secret', 'tello');
            const commID = Number(socket.sent.at(-1).split(':')[0]);
            t.equal(socket.sent.at(-1), `${commID}:tello:sync:ap HomeAP secret`);
            socket.emit('message', {data: JSON.stringify({commID, result: true, message: 'ok'})});
            await pending;
            helper.request('wifi?', 'tello');
        } finally {
            log.log = originalLog;
        }
        t.ok(messages.some(message => message.includes(':tello:sync:ap HomeAP ***')));
        t.ok(messages.some(message => message.includes(':tello:sync:wifi?')));
        t.ok(messages.every(message => !message.includes('secret')));
    });

    await suite.test('requests wait longer than s3h waits for Tello', async t => {
        const helper = new Helper({});
        const now = Date.now;
        let offset = 0;
        Date.now = () => now() + offset;
        t.teardown(() => {
            Date.now = now;
            helper.close();
        });
        MockWebSocket.instances.at(-1).emit('open');
        for (const [args, seconds] of [
            [['forward 500', 'tello'], 40],
            [['disconnect', 'module'], 40],
            [['start', 'mesh'], 10],
            [['read modelNumberString', 'microbit'], 15],
            [['h', 'tello', 'status'], 1],
            [['stop', 'tello', 'async'], 1]
        ]) {
            let response;
            helper.request(...args).then(result => {
                response = result;
            });
            offset += (seconds * 1000) - 500;
            await new Promise(resolve => setTimeout(resolve, 50));
            t.type(response, 'undefined', args);
            offset += 1000;
            await new Promise(resolve => setTimeout(resolve, 50));
            t.equal(response, false, args);
        }
    });

    await suite.test('Tello blocks that send a query cannot be monitored', async t => {
        const tello = new Tello({ioDevices: {helper: {}}});
        const monitored = tello.getInfo().blocks
            .filter(block => block.blockType === 'reporter' && !block.disableMonitor)
            .map(block => block.opcode);
        t.ok(monitored.includes('lastResponse'));
        t.same(monitored.filter(opcode => opcode !== 'lastResponse' && !opcode.startsWith('status_')), []);
    });

    await suite.test('Tello command blocks return nothing but keep the reply', async t => {
        const reply = {result: true, replied: true, message: 'ok'};
        const tello = new Tello({ioDevices: {helper: {request: async () => reply}}});
        const commands = tello.getInfo().blocks.filter(block => block.blockType === 'command');
        t.equal(commands.length, 31);
        for (const {opcode} of commands) {
            const args = {TELLOID: 'test', CM: 50, DEGREE: 90, DIRECTION: 'f', SPEED: 50, MDIRECTION: 0};
            t.type(await tello[opcode](args), 'undefined', opcode);
        }
        t.equal(tello.lastResponse(), 'ok');
        t.notOk(tello.getInfo().blocks.some(block => /TELLO(?!-)/.test((block.text || '').replace(/\[\w+\]/g, ''))));
    });

    await suite.test('Mesh command blocks return nothing but keep the reply', async t => {
        const reply = {result: true, message: '192.0.2.1 (ethernet)'};
        const active = [];
        const helper = {
            connectionGeneration: 0,
            request: async () => reply,
            setMeshActive: value => active.push(value)
        };
        const mesh = new Mesh({ioDevices: {helper}});
        t.equal(mesh.lastResponse(), '');
        t.type(await mesh.startMeshServer(), 'undefined');
        t.equal(mesh.lastResponse(), '192.0.2.1 (ethernet)');
        t.type(await mesh.connectMesh({HOST: '192.0.2.2'}), 'undefined');
        t.equal(mesh.lastResponse(), 'server is already running on this host');
        t.type(await mesh.stopMesh(), 'undefined');
        t.same(active, [true, false], 'the helper sends Mesh messages only while hosting');
        t.ok(mesh.getInfo().blocks.some(block => block.opcode === 'lastResponse' && block.blockType === 'reporter'));
    });

    await suite.test('Tello connect has its own deadline and reports helper timeout as failure', async t => {
        const requests = [];
        const helper = {request: async (...args) => {
            requests.push(args);
            return args[0].startsWith('addDevice') ? {result: true, message: 'OK'} : false;
        }};
        const tello = new Tello({ioDevices: {helper}});
        await tello.connect({TELLOID: 'test'});
        t.same(requests[1], ['connect test', 'module', 'sync', 90000]);
        t.equal(tello.lastResult(), false);
        t.equal(tello.lastResponse(), 'Tello connection request timed out or helper disconnected');
    });

    await suite.test('Tello does not connect if adding the device fails', async t => {
        const requests = [];
        const helper = {request: async command => {
            requests.push(command);
            return {result: false, message: 'device rejected'};
        }};
        const tello = new Tello({ioDevices: {helper}});
        t.type(await tello.connect({TELLOID: 'test'}), 'undefined');
        t.equal(tello.lastResponse(), 'device rejected');
        t.equal(requests.length, 1);
        t.equal(tello.lastResult(), false);
    });

    await suite.test('Tello tells a failed command from one without a reply', async t => {
        let response;
        const tello = new Tello({ioDevices: {helper: {request: async () => response}}});
        t.equal(tello.lastReplied(), false);
        response = {result: true, replied: true, message: 'ok'};
        await tello.takeoff();
        t.same([tello.lastResult(), tello.lastReplied()], [true, true]);
        response = {result: false, replied: true, message: 'error Motor stop'};
        await tello.up({CM: 50});
        t.same([tello.lastResult(), tello.lastReplied()], [false, true]);
        t.equal(tello.lastResponse(), 'error Motor stop');

        // Checking the connection keeps the result of the last command.
        response = {result: true, message: 'connected'};
        t.equal(await tello.isAlive(), true);
        t.same([tello.lastResult(), tello.lastReplied()], [false, true]);

        response = {result: false, replied: false, message: 'recv from device: response timeout'};
        await tello.land();
        t.same([tello.lastResult(), tello.lastReplied()], [false, false]);
        response = false;
        await tello.land();
        t.notOk(tello.lastResult());
        t.equal(tello.lastReplied(), false);
    });

    await suite.test('Mesh resets its state after a helper disconnect', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        const first = MockWebSocket.instances.at(-1);
        first.emit('open');
        const extension = new Mesh({ioDevices: {helper}});
        const commands = [];
        helper.request = async command => {
            commands.push(command);
            return {result: true, message: '127.0.0.1'};
        };
        await extension.startMeshServer();
        t.equal(helper.meshActive, true);
        first.emit('message', {
            data: JSON.stringify({commID: -1, message: 'sensor-update', key: 'test', value: 42})
        });
        first.emit('close');
        t.equal(helper.meshActive, false);
        t.equal(extension.showIPAddress(), null);
        t.equal(helper.getMeshSensorValue('test').result, false);
        const opening = helper.open();
        MockWebSocket.instances.at(-1).emit('open');
        await opening;
        await extension.startMeshServer();
        t.same(commands, ['start', 'start'], 'hosting can be started again');
        helper.close();
        const reconnecting = helper.open();
        MockWebSocket.instances.at(-1).emit('open');
        await reconnecting;
        await extension.connectMesh({HOST: '192.0.2.1'});
        t.equal(helper.meshActive, true);
        helper.close();
        t.equal(extension.showIPAddress(), null);
        const lastOpening = helper.open();
        MockWebSocket.instances.at(-1).emit('open');
        await lastOpening;
        await extension.startMeshServer();
        t.same(commands, ['start', 'start', 'connect 192.0.2.1', 'start'],
            'hosting is available after a joined Mesh disconnects');
    });

    await suite.test('Mesh ignores responses from an old helper connection', async t => {
        const helper = new Helper({});
        t.teardown(() => helper.close());
        MockWebSocket.instances.at(-1).emit('open');
        const extension = new Mesh({ioDevices: {helper}});
        let reply;
        helper.request = () => new Promise(resolve => {
            reply = resolve;
        });
        const pending = extension.startMeshServer();
        helper.close();
        reply({result: true, message: 'stale'});
        t.type(await pending, 'undefined');
        t.equal(extension.lastResponse(), 'helper disconnected');
        t.equal(extension.showIPAddress(), null);
        t.equal(helper.meshActive, false);
    });
});
