const tap = require('tap');
const BluetoothPortal = require('../../src/extensions/jtmicrobit/portal-bluetooth');
const {MockMicrobit, createBluetooth, named} = require('../fixtures/mock-bluetooth');

const UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const FAST = {connectTimeout: 500, helloTimeout: 200, stallAfter: 150};

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Wait for a change instead of a fixed time, since the timers of Windows are coarse.
const until = async condition => {
    for (let count = 0; count < 300; count++) {
        if (await condition()) return true;
        await wait(10);
    }
    return false;
};

const isConnected = async portal => JSON.parse((await portal.status()).message).connected;

const connected = async (device = new MockMicrobit()) => {
    const portal = new BluetoothPortal(createBluetooth({choice: device}), FAST);
    const response = await portal.connect('zetit');
    if (!response.result) throw new Error(response.message);
    return {portal, device};
};

tap.test('without Web Bluetooth, connect tells what to do', async t => {
    const portal = new BluetoothPortal(null);
    t.equal(portal.available, false);
    const response = await portal.connect('');
    t.equal(response.result, false);
    t.match(response.message, /jtS3H.*ChromeかEdge/);
    t.same(await portal.disconnect(), {result: true, message: 'not connected'});
});

tap.test('a name shows only its micro:bit, and it is not asked for again', async t => {
    const device = new MockMicrobit();
    const bluetooth = createBluetooth({choice: device});
    const portal = new BluetoothPortal(bluetooth, FAST);
    const response = await portal.connect(' zetit ');
    t.same(JSON.parse(response.message), {name: 'zetit', version: 'V2', program: 'jtBrickTiles-uart 4 V2'});
    t.same(bluetooth.requests, [{filters: [{name: 'BBC micro:bit [zetit]'}], optionalServices: [UART_SERVICE]}]);
    t.same(JSON.parse((await portal.status()).message), {connected: true, name: 'zetit'});
    t.same(await portal.disconnect(), {result: true, message: 'disconnected'});
    t.equal(device.gatt.connected, false);
    t.equal((await portal.connect('zetit')).result, true);
    t.equal((await portal.connect('zetit')).result, true, 'also while it is connected');
    t.equal(bluetooth.requests.length, 1);
    await portal.disconnect();
});

tap.test('without a name, every micro:bit is shown each time', async t => {
    const bluetooth = createBluetooth({choice: new MockMicrobit({program: 'jtBrickTiles-uart 4 V1'})});
    const portal = new BluetoothPortal(bluetooth, FAST);
    t.equal(JSON.parse((await portal.connect('')).message).version, 'V1');
    t.equal((await portal.connect('')).result, true);
    t.equal(bluetooth.requests.length, 2);
    t.same(bluetooth.requests[0].filters, [{namePrefix: 'BBC micro:bit'}]);
    // The name is known now.
    t.equal((await portal.connect('zetit')).result, true);
    t.equal(bluetooth.requests.length, 2);
    await portal.disconnect();
});

tap.test('the reasons of a failed connection', async t => {
    const cases = [
        [{choice: named('SecurityError')}, /クリック/],
        [{choice: named('NotFoundError')}, /\[zetit\] が選ばれませんでした/],
        [{choice: named('NotFoundError'), on: false}, /オン/],
        [{choice: new MockMicrobit({service: false})}, /プログラムを書き込んで/],
        [{choice: new MockMicrobit({program: null})}, /プログラムを書き込んで/],
        [{choice: new MockMicrobit({program: 'jtScratch-uart 3'})}, /古い/],
        [{choice: new MockMicrobit({reachable: false})}, /電源/]
    ];
    for (const [options, pattern] of cases) {
        const response = await new BluetoothPortal(createBluetooth(options), FAST).connect('zetit');
        t.equal(response.result, false);
        t.match(response.message, pattern);
        if (options.choice.gatt) t.equal(options.choice.gatt.connected, false, 'it is disconnected again');
    }
});

tap.test('a micro:bit that could not be connected is asked for again', async t => {
    const device = new MockMicrobit();
    const bluetooth = createBluetooth({choice: device});
    const portal = new BluetoothPortal(bluetooth, FAST);
    await portal.connect('zetit');
    device.reachable = false;
    t.equal((await portal.connect('zetit')).result, false);
    device.reachable = true;
    t.equal((await portal.connect('zetit')).result, true);
    t.equal(bluetooth.requests.length, 2);
    await portal.disconnect();
});

tap.test('a link lost while it is set up is tried once more', async t => {
    const {portal, device} = await connected(Object.assign(new MockMicrobit(), {failures: 1}));
    t.equal(device.connects, 2);
    device.failures = 2;
    const response = await portal.connect('zetit');
    t.equal(response.result, false);
    t.match(response.message, /接続できません/);
    t.equal(device.connects, 4);
});

tap.test('a disconnect or another connect stops a connect in progress', async t => {
    const device = new MockMicrobit();
    const portal = new BluetoothPortal(createBluetooth({choice: device}), FAST);
    const [first, second] = await Promise.all([portal.connect('zetit'), portal.connect('zetit')]);
    t.match(first.message, /中止/);
    t.equal(second.result, true);
    const third = portal.connect('zetit');
    await portal.disconnect();
    t.equal((await third).result, false);
    t.equal(device.gatt.connected, false);
});

tap.test('lines are cut into 20 bytes, one write at a time, without a check', async t => {
    const {portal, device} = await connected();
    device.writes = [];
    const text = `t ${'x'.repeat(50)}`;
    const replies = await Promise.all([portal.uart(text), portal.uart('p 1 1'), portal.uartRead('tm')]);
    t.same(replies.map(reply => reply.message), ['', '', '25']);
    t.same(device.ran, ['hi', text, 'p 1 1', 'tm']);
    t.same(device.writes.slice(0, 3), [20, 20, 18]);
    device.reply = command => (command === 'dw' ? '?bad pin' : 'y'.repeat(45));
    t.same(await portal.uart('dw 17 1'), {result: false, message: 'bad pin'});
    t.same(await portal.uart('dn'), {result: true, message: 'y'.repeat(45)}, 'a reply in pieces');
    device.send('!b A\n!g sha');
    device.send('ke\n');
    t.same(JSON.parse((await portal.uartEvents()).message), ['b A', 'g shake']);
    await portal.disconnect();
});

tap.test('a line is never sent twice', async t => {
    const {portal, device} = await connected();
    device.reply = () => false;
    const response = await portal.uart('o 1 1', 700);
    t.match(response.message, /did not reply/);
    t.equal(device.ran.filter(line => line === 'o 1 1').length, 1);
    await portal.disconnect();
});

tap.test('a lost link fails the commands and is seen in the status', async t => {
    const {portal, device} = await connected();
    device.reply = () => false;
    const command = portal.uart('t hello');
    await wait(10);
    device.drop();
    t.match((await command).message, /切れました/);
    t.same(JSON.parse((await portal.status()).message), {connected: false, name: null});
    t.equal((await portal.uart('c')).result, false);
});

tap.test('a micro:bit that stopped sending is connected again', async t => {
    const {portal, device} = await connected();
    device.reply = () => (device.connects < 2 ? false : null) ?? true;
    // Hold the new connection, which would be over before it is seen.
    let release = null;
    device.gate = new Promise(resolve => {
        release = resolve;
    });
    const read = portal.uartRead('tm');
    const command = portal.uart('t hello');
    t.ok(await until(() => portal._recovering));
    t.equal(await isConnected(portal), true, 'the extension keeps it');
    release();
    t.match((await read).message, /つなぎ直しました/);
    t.equal((await command).result, false);
    t.ok(await until(() => !portal._recovering));
    t.equal(device.connects, 2);
    t.same(await portal.uartRead('tm'), {result: true, message: '25'});
    // Without an answer after that either, it is lost.
    device.reply = () => false;
    portal.uartRead('tm');
    t.ok(await until(() => isConnected(portal).then(value => !value)));
    t.equal(device.gatt.connected, false);
});

tap.test('a stop after something else came is found too', async t => {
    const {portal, device} = await connected();
    device.reply = () => device.connects > 1;
    const read = portal.uartRead('tm');
    await wait(50);
    device.send('!b A\n');
    t.match((await read).message, /つなぎ直しました/);
    t.ok(await until(() => !portal._recovering));
    t.equal(device.connects, 2);
    t.same(await portal.uartRead('tm'), {result: true, message: '25'});
    await portal.disconnect();
});

tap.test('a slow read is not taken for a stop, and a disconnect ends the recovery', async t => {
    const {portal, device} = await connected();
    device.reply = command => command !== 'tm';
    const read = portal.uartRead('tm', 500);
    t.match((await read).message, /did not reply/);
    t.equal(device.connects, 1, 'the program still answers');
    device.reply = () => false;
    portal.uartRead('tm');
    t.ok(await until(() => portal._recovering));
    await portal.disconnect();
    await portal._connecting;
    t.equal(device.gatt.connected, false);
    t.equal(await isConnected(portal), false);
});
