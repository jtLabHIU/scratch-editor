const test = require('tap').test;
const Helper = require('../../src/io/helper');
const Runtime = require('../../src/engine/runtime');
const Target = require('../../src/engine/target');
const Variable = require('../../src/engine/variable');
const log = require('../../src/util/log');

class MockWebSocket {
    static OPEN = 1;
    static instances = [];

    constructor (url) {
        this.url = url;
        this.readyState = 0;
        this.listeners = {};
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
            target.createVariable('id', 'score', Variable.SCALAR_TYPE, false);
            target.variables.id.value = 42;
            t.same(requests, [['sensor-update "score" "42"', 'mesh']]);
        } finally {
            helper.close();
        }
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
        const pending = helper.open();
        MockWebSocket.instances.at(-1).emit('close');
        t.equal(await pending, false);
        t.equal(helper.isOpen(), false);
    });

    await suite.test('disconnected notifications include the last attempted URL', async t => {
        const helper = new Helper({});
        MockWebSocket.instances.at(-1).emit('error');
        const pending = helper.open({host: 'example.test', port: 1234, endpoint: 'custom'});
        MockWebSocket.instances.at(-1).emit('error');
        t.equal(await pending, false);
        const messages = [];
        const originalLog = log.log;
        log.log = (...args) => messages.push(args);
        try {
            helper.onBroadcast('test');
            helper.onChangeVariable({name: 'test', value: 1});
        } finally {
            log.log = originalLog;
        }
        t.same(messages, [
            ['helper: onBroadCast: unable to connect:', 'ws://example.test:1234/custom'],
            ['helper: onChangeVariable: unable to connect:', 'ws://example.test:1234/custom']
        ]);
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
            t.equal(await helper.open(), false);
            t.equal(helper.isOpen(), false);
            t.doesNotThrow(() => helper.onChangeVariable({name: 'test', value: 1}));
        } finally {
            global.WebSocket = MockWebSocket;
        }
    });

    await suite.test('connection timeout settles and closes the socket', async t => {
        const helper = new Helper({});
        const socket = MockWebSocket.instances.at(-1);
        const results = await Promise.all([helper.open(), helper.waitReadyState()]);
        t.same(results, [false, false]);
        t.equal(socket.readyState, 3);
        t.equal(helper.isOpen(), false);
    });
});
