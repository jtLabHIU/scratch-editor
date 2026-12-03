const test = require('tap').test;

const Blocks = require('../../src/engine/blocks');
const BlockUtility = require('../../src/engine/block-utility');
const Event = require('../../src/blocks/scratch3_event');
const Runtime = require('../../src/engine/runtime');
const Target = require('../../src/engine/target');
const Thread = require('../../src/engine/thread');
const Variable = require('../../src/engine/variable');

test('broadcast forwards the message to Mesh even without a local recipient', t => {
    const sent = [];
    const started = [];
    const rt = {
        on: () => {},
        ioDevices: {helper: {onBroadcast: name => sent.push(name)}}
    };
    const e = new Event(rt);
    let broadcastVar = {name: 'message'};
    const util = {
        runtime: {getTargetForStage: () => ({lookupBroadcastMsg: () => broadcastVar})},
        startHats: (opcode, fields) => started.push({opcode, fields})
    };
    const args = {BROADCAST_OPTION: {id: 'id', name: 'message'}};

    e.broadcast(args, util);
    t.same(sent, ['message']);
    t.same(started, [{opcode: 'event_whenbroadcastreceived', fields: {BROADCAST_OPTION: 'message'}}]);

    broadcastVar = null;
    e.broadcast(args, util);
    t.same(sent, ['message', 'message']);
    t.equal(started.length, 1);
    t.end();
});

test('broadcastAndWait forwards only once while local threads are running', t => {
    const sent = [];
    const thread = {};
    const rt = {
        on: () => {},
        ioDevices: {helper: {onBroadcast: name => sent.push(name)}},
        threads: [thread],
        isWaitingThread: () => false
    };
    const e = new Event(rt);
    const util = {
        runtime: {getTargetForStage: () => ({lookupBroadcastMsg: () => ({name: 'message'})})},
        stackFrame: {},
        startHats: () => [thread],
        yield: () => {}
    };
    const args = {BROADCAST_OPTION: {id: 'id', name: 'message'}};

    e.broadcastAndWait(args, util);
    e.broadcastAndWait(args, util);
    rt.threads = [];
    e.broadcastAndWait(args, util);
    t.same(sent, ['message']);

    util.stackFrame = {};
    util.runtime.getTargetForStage = () => ({lookupBroadcastMsg: () => null});
    e.broadcastAndWait(args, util);
    t.same(sent, ['message', 'message']);
    t.end();
});

test('#760 - broadcastAndWait', t => {
    const broadcastAndWaitBlock = {
        id: 'broadcastAndWaitBlock',
        fields: {
            BROADCAST_OPTION: {
                id: 'testBroadcastID',
                value: 'message'
            }
        },
        inputs: Object,
        block: 'fakeBlock',
        opcode: 'event_broadcastandwait',
        next: null,
        parent: null,
        shadow: false,
        topLevel: true,
        x: 0,
        y: 0
    };
    const receiveMessageBlock = {
        id: 'receiveMessageBlock',
        fields: {
            BROADCAST_OPTION: {
                id: 'testBroadcastID',
                value: 'message'
            }
        },
        inputs: Object,
        block: 'fakeBlock',
        opcode: 'event_whenbroadcastreceived',
        next: null,
        parent: null,
        shadow: false,
        topLevel: true,
        x: 0,
        y: 0
    };

    const rt = new Runtime();
    const sent = [];
    rt.ioDevices.helper.onBroadcast = name => sent.push(name);
    const e = new Event(rt);
    const b = new Blocks(rt);
    b.createBlock(broadcastAndWaitBlock);
    b.createBlock(receiveMessageBlock);
    const tgt = new Target(rt, b);
    tgt.isStage = true;
    tgt.createVariable('testBroadcastID', 'message', Variable.BROADCAST_MESSAGE_TYPE);

    rt.addTarget(tgt);

    let th = rt._pushThread('broadcastAndWaitBlock', t);
    const util = new BlockUtility();
    util.sequencer = rt.sequencer;
    util.thread = th;
    util.runtime = rt;

    // creates threads
    e.broadcastAndWait({BROADCAST_OPTION: {id: 'testBroadcastID', name: 'message'}}, util);
    t.equal(rt.threads.length, 2);
    t.equal(rt.threads[1].topBlock, 'receiveMessageBlock');
    // yields when some thread is active
    t.equal(th.status, Thread.STATUS_YIELD);
    th.status = Thread.STATUS_RUNNING;
    e.broadcastAndWait({BROADCAST_OPTION: {id: 'testBroadcastID', name: 'message'}}, util);
    t.equal(th.status, Thread.STATUS_YIELD);
    // does not yield once all threads are done
    th.status = Thread.STATUS_RUNNING;
    rt.threads[1].status = Thread.STATUS_DONE;
    rt.threads.splice(1, 1);
    e.broadcastAndWait({BROADCAST_OPTION: {id: 'testBroadcastID', name: 'message'}}, util);
    t.equal(th.status, Thread.STATUS_RUNNING);
    t.same(sent, ['message']);

    // restarts done threads that are in runtime threads
    th = rt._pushThread('broadcastAndWaitBlock', tgt);
    util.thread = th;
    e.broadcastAndWait({BROADCAST_OPTION: {id: 'testBroadcastID', name: 'message'}}, util);
    t.equal(rt.threads.length, 3);
    t.equal(rt.threads[2].status, Thread.STATUS_RUNNING);
    t.equal(th.status, Thread.STATUS_YIELD);
    // yields when some restarted thread is active
    th.status = Thread.STATUS_RUNNING;
    e.broadcastAndWait({BROADCAST_OPTION: {id: 'testBroadcastID', name: 'message'}}, util);
    t.equal(th.status, Thread.STATUS_YIELD);
    // does not yield once all threads are done
    th.status = Thread.STATUS_RUNNING;
    rt.threads[2].status = Thread.STATUS_DONE;
    rt.threads.splice(2, 1);
    e.broadcastAndWait({BROADCAST_OPTION: {id: 'testBroadcastID', name: 'message'}}, util);
    t.equal(th.status, Thread.STATUS_RUNNING);
    t.same(sent, ['message', 'message']);

    t.end();
});

test('When > hat - loudness', t => {
    const rt = new Runtime();
    rt.audioEngine = {getLoudness: () => 10};
    const e = new Event(rt);
    const args = {
        WHENGREATERTHANMENU: 'LOUDNESS',
        VALUE: '11'
    };
    t.equal(e.hatGreaterThanPredicate(args), false);
    args.VALUE = '5';
    t.equal(e.hatGreaterThanPredicate(args), true);
    t.end();
});
