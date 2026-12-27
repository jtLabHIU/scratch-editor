const tap = require('tap');
const SerialPortal = require('../../src/extensions/jtmicrobit/portal-serial');
const UartLines = require('../../src/extensions/jtmicrobit/uart-lines');
const {addCheck, removeCheck} = UartLines;
const {MockPort, createSerial} = require('../fixtures/mock-serial');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const FAST = {helloTimeout: 150, lines: {resendDelays: [15]}};

const named = name => Object.assign(new Error(name), {name});

const connected = async (port = new MockPort()) => {
    const portal = new SerialPortal(createSerial({allowed: [port]}), FAST);
    const response = await portal.connect('');
    if (!response.result) throw new Error(response.message);
    return {portal, port};
};

tap.test('without Web Serial, connect tells which browser to use', async t => {
    const portal = new SerialPortal(null);
    const response = await portal.connect('');
    t.equal(response.result, false);
    t.match(response.message, /ChromeかEdge/);
    t.same(await portal.disconnect(), {result: true, message: 'not connected'});
    t.equal((await portal.uart('c')).result, false);
    t.same(await portal.uartEvents(), {result: true, message: '[]'});
});

tap.test('the only micro:bit allowed before is used without asking', async t => {
    const port = new MockPort();
    const serial = createSerial({allowed: [port, new MockPort({vendor: 0x2341})]});
    const portal = new SerialPortal(serial, FAST);
    const response = await portal.connect('');
    t.same(JSON.parse(response.message), {name: 'zetit', version: 'V2', program: 'jtBrickTiles-uart 4 V2'});
    t.equal(serial.requests.length, 0);
    t.equal(port.options.baudRate, 115200);
    t.same(JSON.parse((await portal.status()).message), {connected: true, name: 'zetit'});
    t.same(await portal.disconnect(), {result: true, message: 'disconnected'});
    t.equal(port.readable, null, 'the port is closed');
    t.same(JSON.parse((await portal.status()).message), {connected: false, name: null});
    t.equal((await portal.connect('')).result, true, 'it can be opened again');
    await portal.disconnect();
});

tap.test('the user chooses at the first time, and when several are allowed', async t => {
    const port = new MockPort({program: 'jtBrickTiles-uart 4 V1'});
    const serial = createSerial({choice: port});
    const portal = new SerialPortal(serial, FAST);
    t.equal(JSON.parse((await portal.connect('')).message).version, 'V1');
    t.same(serial.requests, [{filters: [{usbVendorId: 0x0d28}]}]);
    await portal.disconnect();

    const several = createSerial({allowed: [new MockPort(), new MockPort({name: 'gepit'})], choice: port});
    const other = new SerialPortal(several, FAST);
    t.equal((await other.connect('')).result, true);
    t.equal(several.requests.length, 1);
    await other.disconnect();
});

tap.test('a name finds its micro:bit among the allowed ones and closes the others', async t => {
    const ports = [new MockPort({name: 'gepit'}), new MockPort({name: 'zozug'}), new MockPort({program: null}),
        new MockPort({busy: true})];
    const serial = createSerial({allowed: ports});
    const portal = new SerialPortal(serial, FAST);
    t.equal(JSON.parse((await portal.connect('zozug')).message).name, 'zozug');
    t.equal(serial.requests.length, 0);
    t.equal(ports[0].readable, null);
    t.equal(ports[2].readable, null);
    // The names are known now, so the others are not opened again.
    t.equal((await portal.connect('zozug')).result, true);
    t.equal(ports[0].opens, 1);
    t.equal(ports[1].opens, 2);
    await portal.disconnect();
});

tap.test('a name that is not allowed yet is asked for, and another choice is refused', async t => {
    const other = new MockPort({name: 'gepit'});
    const serial = createSerial({allowed: [other], choice: new MockPort({name: 'zozug'})});
    const portal = new SerialPortal(serial, FAST);
    t.equal((await portal.connect('zozug')).result, true);
    t.equal(serial.requests.length, 1);
    await portal.disconnect();
    serial.choice = other;
    const wrong = await portal.connect('pogot');
    t.equal(wrong.result, false);
    t.match(wrong.message, /\[gepit\].*\[pogot\]/);
    t.equal(other.readable, null, 'the wrong one is closed');
});

tap.test('the reasons of a failed connection', async t => {
    const cases = [
        [{choice: named('SecurityError')}, /クリック/],
        [{choice: named('NotFoundError')}, /選ばれませんでした/],
        [{allowed: [new MockPort({busy: true})]}, /MakeCode/],
        [{allowed: [new MockPort({program: null})]}, /返事がありません/],
        [{allowed: [new MockPort({program: 'something else'})]}, /返事がありません/],
        [{allowed: [new MockPort({program: 'jtScratch-uart 2'})]}, /古い/],
        [{allowed: [new MockPort({program: 'jtScratch-uart 3 V1'})]}, /古い/],
        [{allowed: [new MockPort({program: 'jtScratch-uart 4 V2'})]}, /古い/]
    ];
    for (const [options, pattern] of cases) {
        const response = await new SerialPortal(createSerial(options), FAST).connect('');
        t.equal(response.result, false);
        t.match(response.message, pattern);
        for (const port of (options.allowed || [])) t.equal(port.readable, null, 'the port is closed');
    }
    const broken = createSerial();
    broken.getPorts = () => Promise.reject(new Error('internal'));
    const portal = new SerialPortal(broken, FAST);
    t.same(await portal.connect(''), {result: false, message: portal.failedMessage});
});

tap.test('two clicks on the connect block end with one connection', async t => {
    const port = new MockPort();
    const portal = new SerialPortal(createSerial({allowed: [port]}), FAST);
    const [first, second] = await Promise.all([portal.connect(''), portal.connect('')]);
    t.equal(first.result, false);
    t.match(first.message, /中止/);
    t.equal(second.result, true);
    // A disconnect during a connect wins, and a connect right after a disconnect waits for the port.
    const third = portal.connect('');
    await portal.disconnect();
    t.equal((await third).result, false);
    t.equal(port.readable, null);
    t.equal((await portal.connect('')).result, true);
    portal.disconnect();
    t.equal((await portal.connect('')).result, true);
    await portal.disconnect();
});

tap.test('replies go to their commands, whatever the order and the cuts', async t => {
    const {portal, port} = await connected();
    port.reply = () => false;
    const slow = portal.uart('t hello');
    const quick = portal.uartRead('tm');
    const bad = portal.uart('dw 17 1');
    await wait(5);
    const id = command => port.received.find(line => line.endsWith(command)).split(' ')[0];
    const temperature = addCheck(`${id('tm')} 27`);
    port.send(`log 5\n${temperature.slice(0, 8)}`);
    port.send(`${temperature.slice(8)}\r\n\x00\xff${addCheck(`${id('dw 17 1')} ?bad pin`)}\nvalue: 3\n`);
    t.same(await quick, {result: true, message: '27'});
    t.same(await bad, {result: false, message: 'bad pin'});
    port.sendLines(`${id('t hello')} `);
    t.same(await slow, {result: true, message: ''});
    await portal.disconnect();
});

tap.test('a lost reply is asked for again and the command runs once', async t => {
    const {portal, port} = await connected();
    let losses = 3;
    port.reply = () => losses-- <= 0;
    port.ran = [];
    t.same(await portal.uart('o 1 1'), {result: true, message: ''});
    t.same(port.ran, ['o 1 1']);
    const lines = port.received.filter(line => line.endsWith('o 1 1'));
    t.equal(lines.length, 4);
    t.equal(new Set(lines).size, 1, 'the ID stays the same');
    port.reply = null;
    await wait(40);
    t.equal(port.received.filter(line => line.endsWith('o 1 1')).length, 4, 'an answered line is not sent again');
    await portal.disconnect();
});

tap.test('a command without any reply fails after its timeout', async t => {
    const {portal, port} = await connected();
    port.reply = () => false;
    const response = await portal.uartRead('tm', 60);
    t.equal(response.result, false);
    t.match(response.message, /did not reply: tm/);
    await portal.disconnect();
});

tap.test('events are kept until they are taken, up to the latest 64', async t => {
    const {portal, port} = await connected();
    const message = addCheck('!m hello world');
    port.send(`${addCheck('!b A')}\n${message.slice(0, 12)}`);
    port.send(`${message.slice(12)}\n`);
    await wait(5);
    t.same(JSON.parse((await portal.uartEvents()).message), ['b A', 'm hello world']);
    t.same(JSON.parse((await portal.uartEvents()).message), []);
    for (let index = 0; index < 70; index++) port.sendLines(`!m ${index}`);
    await wait(5);
    const events = JSON.parse((await portal.uartEvents()).message);
    t.equal(events.length, 64);
    t.equal(events[63], 'm 69');
    await portal.disconnect();
});

tap.test('a restart fails the commands in progress but not the reads', async t => {
    const {portal, port} = await connected();
    port.reply = () => false;
    const command = portal.uart('t hello');
    const read = portal.uartRead('tm');
    await wait(5);
    port.ran = [];
    port.send('\x00!s jtBrickTiles-uart 4 V2\n');
    const response = await command;
    t.equal(response.result, false);
    t.match(response.message, /restarted/);
    port.reply = null;
    t.same(await read, {result: true, message: '25'});
    t.same(JSON.parse((await portal.uartEvents()).message), ['s jtBrickTiles-uart 4 V2']);
    t.ok(port.ran.includes('hi'), 'the program is told to use the check again');
    await portal.disconnect();
});

tap.test('unplugging fails the commands and is seen in the status', async t => {
    const {portal, port} = await connected();
    port.reply = () => false;
    const command = portal.uart('t hello');
    await wait(5);
    port.unplug();
    const response = await command;
    t.equal(response.result, false);
    t.match(response.message, /切れました/);
    t.same(JSON.parse((await portal.status()).message), {connected: false, name: null});
    t.equal((await portal.uart('c')).result, false);
    // Plugged in again: the same port object works.
    port.connected = true;
    port.reply = null;
    t.equal((await portal.connect('zetit')).result, true);
    await portal.disconnect();
});

tap.test('the reading goes on after an error that is not fatal', async t => {
    const {portal, port} = await connected();
    port.glitch();
    await wait(5);
    t.same(await portal.uartRead('tm'), {result: true, message: '25'});
    t.equal(JSON.parse((await portal.status()).message).connected, true);
    await portal.disconnect();
});

tap.test('lines that do not fit the program are refused', async t => {
    const sent = [];
    const lines = new UartLines(text => sent.push(text));
    t.match((await lines.request('c\nc')).message, /one line/);
    t.match((await lines.request('t あ')).message, /ASCII/);
    t.match((await lines.request(`t ${'a'.repeat(51)}`)).message, /61 bytes/);
    t.same(sent, []);
    const longest = lines.request(`t ${'a'.repeat(50)}`);
    t.equal(sent.length, 1);
    lines.close('closed');
    t.same(await longest, {result: false, message: 'closed'});
    t.same(await lines.request('c'), {result: false, message: 'closed'});
});

tap.test('the IDs have four digits and start over after 9999', t => {
    const sent = [];
    const lines = new UartLines(text => sent.push(text));
    t.match(String(lines._nextID), /^[1-9]\d{3}$/);
    lines._nextID = 9999;
    lines.request('tm');
    lines.request('tm');
    t.same(sent.map(line => removeCheck(line.trim())), ['9999 tm', '1000 tm']);
    lines.close('closed');
    t.end();
});

tap.test('text without a newline does not pile up', t => {
    const lines = new UartLines(() => {});
    for (let index = 0; index < 100; index++) lines.receive('x'.repeat(100));
    t.ok(lines._text.length <= 512);
    lines.receive(`\n${addCheck('!l')}\n`);
    t.same(lines.takeEvents(), ['l']);
    t.end();
});

tap.test('the check tells every line that lost characters', t => {
    // The same values as those of pxt-jtbricktiles, checked on a micro:bit.
    t.equal(addCheck('5001 tm'), '5001*p= tm');
    t.equal(addCheck('!l'), '!l*Pq');
    const lines = ['5001 tc 0', '5002 o 1 1', '1234 ', '4321 t ^^^^ ~~~~', '!b A', '!l', '!m hello*ab world'];
    for (const line of lines) {
        const whole = addCheck(line);
        t.equal(removeCheck(whole), line);
        for (let from = 0; from < whole.length; from++) {
            for (let count = 1; count <= 3; count++) {
                const damaged = removeCheck(whole.slice(0, from) + whole.slice(from + count));
                if (damaged !== null && damaged !== line) t.fail(`${whole} was read as ${damaged}`);
            }
        }
    }
    t.equal(removeCheck('5001 25'), null);
    t.equal(removeCheck(''), null);
    t.end();
});

tap.test('a damaged command does not run, and a damaged reply is not taken', async t => {
    const {portal, port} = await connected();
    port.ran = [];
    let count = 0;
    // "tc 0" without its first letter would be "c 0", which clears the display.
    port.damage = line => (count++ < 2 ? line.replace(' tc', ' c') : line);
    t.same(await portal.uartRead('tc 0'), {result: true, message: '1'});
    t.same(port.ran, ['tc 0']);
    port.damage = line => line;
    port.reply = () => false;
    const read = portal.uartRead('tm');
    await wait(5);
    const reply = addCheck(`${port.received.at(-1).split(' ')[0]} 25`);
    port.send(`${reply.slice(0, -1)}\n${reply.replace('*', '')}\n!b A\n`);
    port.reply = null;
    t.same(await read, {result: true, message: '25'});
    t.same(JSON.parse((await portal.uartEvents()).message), [], 'an event without a check is ignored');
    await portal.disconnect();
});
