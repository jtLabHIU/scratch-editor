const tap = require('tap');
const Portal = require('../../src/extensions/jtmicrobit/portal');
const HelperPortal = require('../../src/extensions/jtmicrobit/portal-helper');
const CommandQueue = require('../../src/extensions/jtmicrobit/command-queue');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A helper stand-in that records requests and answers them through a handler.
const createHelper = (handler = () => ({result: true, message: 'OK'})) => {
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

tap.test('a portal resolves every operation it does not offer to a failure', async t => {
    const portal = new Portal();
    const operations = [
        () => portal.connect('BBC micro:bit [zetit]'), () => portal.disconnect(), () => portal.status(),
        () => portal.read('buttonAState'), () => portal.write('ledText', '41'),
        () => portal.notified('buttonAState'), () => portal.forget('buttonAState'),
        () => portal.uart('hi'), () => portal.uartRead('tm'), () => portal.uartEvents()
    ];
    for (const operation of operations) {
        const response = await operation();
        t.equal(response.result, false);
        t.match(response.message, /is not available on this portal/);
    }
    t.equal(portal.generation, 0);
});

tap.test('the helper portal sends the micro:bit requests of jtS3H', async t => {
    const helper = createHelper();
    const portal = new HelperPortal(helper);
    await portal.connect('BBC micro:bit [zetit]', 60000);
    await portal.disconnect();
    await portal.status();
    await portal.read('buttonAState');
    await portal.write('clientRequirements', '28230000');
    await portal.notified('microbitEvent');
    await portal.forget('magnetometerCalibration');
    await portal.uart('t Hello', 190000);
    await portal.uartRead('tm');
    await portal.uartEvents();
    t.same(helper.requests, [
        {message: 'connect BBC micro:bit [zetit]', target: 'microbit', type: 'sync', timeout: 60000},
        {message: 'disconnect', target: 'microbit', type: 'sync', timeout: null},
        {message: 'status', target: 'microbit', type: 'sync', timeout: null},
        {message: 'read buttonAState', target: 'microbit', type: 'sync', timeout: null},
        {message: 'write clientRequirements 28230000', target: 'microbit', type: 'sync', timeout: null},
        {message: 'notified microbitEvent', target: 'microbit', type: 'sync', timeout: null},
        {message: 'forget magnetometerCalibration', target: 'microbit', type: 'sync', timeout: null},
        {message: 'uart t Hello', target: 'microbit', type: 'sync', timeout: 190000},
        {message: 'uartread tm', target: 'microbit', type: 'sync', timeout: null},
        {message: 'uartevents', target: 'microbit', type: 'sync', timeout: null}
    ]);
});

tap.test('the helper portal passes on the response and reports a lost helper', async t => {
    let answer = {result: 1, message: 42};
    const helper = createHelper(() => answer);
    const portal = new HelperPortal(helper);
    t.same(await portal.read('temperature'), {result: true, message: '42'});
    answer = null;
    const lost = await portal.read('temperature');
    t.equal(lost.result, false);
    t.equal(lost.message, portal.failedMessage);
    t.match(portal.failedMessage, /jtS3H/);
});

tap.test('the generation of the helper portal follows the helper connection', async t => {
    const helper = createHelper();
    const portal = new HelperPortal(helper);
    t.equal(portal.generation, 1);
    helper.connectionGeneration = 2;
    t.equal(portal.generation, 2);
});

tap.test('the command queue runs one command at a time with a pause after each', async t => {
    const queue = new CommandQueue({pause: 30});
    const record = [];
    let running = 0;
    const task = name => () => {
        running++;
        t.equal(running, 1, `${name} runs alone`);
        record.push({name, time: Date.now()});
        return wait(5).then(() => {
            running--;
            return name;
        });
    };
    const results = await Promise.all([queue.run(task('a')), queue.run(task('b')), queue.run(task('c'))]);
    t.same(results, ['a', 'b', 'c']);
    t.same(record.map(item => item.name), ['a', 'b', 'c']);
    for (let index = 1; index < record.length; index++) {
        const gap = record[index].time - record[index - 1].time;
        t.ok(gap >= 30, `the pause before ${record[index].name}: ${gap} ms`);
    }
});

tap.test('a command resolves without waiting for the pause after it', async t => {
    const queue = new CommandQueue({pause: 200});
    const start = Date.now();
    t.equal(await queue.run(() => Promise.resolve('done')), 'done');
    t.ok(Date.now() - start < 150);
    await queue.idle();
    t.ok(Date.now() - start >= 190, 'idle waits for the pause');
});

tap.test('clearing the queue drops the commands that have not started', async t => {
    const queue = new CommandQueue();
    const started = [];
    const first = queue.run(() => {
        started.push('first');
        return wait(20).then(() => 'first');
    }, 'dropped');
    const second = queue.run(() => {
        started.push('second');
        return Promise.resolve('second');
    }, 'dropped');
    await wait(5);
    queue.clear();
    const third = queue.run(() => {
        started.push('third');
        return Promise.resolve('third');
    }, 'dropped');
    t.same(await Promise.all([first, second, third]), ['first', 'dropped', 'third']);
    t.same(started, ['first', 'third']);
});

tap.test('a failed command does not stop the commands after it', async t => {
    const queue = new CommandQueue();
    const failed = queue.run(() => Promise.reject(new Error('lost')));
    const next = queue.run(() => Promise.resolve('next'));
    await t.rejects(failed, /lost/);
    t.equal(await next, 'next');
});
