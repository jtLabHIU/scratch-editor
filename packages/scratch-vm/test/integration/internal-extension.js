const test = require('tap').test;
const Worker = require('tiny-worker');

const BlockType = require('../../src/extension-support/block-type');

const dispatch = require('../../src/dispatch/central-dispatch');
const VirtualMachine = require('../../src/virtual-machine');

const Sprite = require('../../src/sprites/sprite');
const RenderedTarget = require('../../src/sprites/rendered-target');

// By default Central Dispatch works with the Worker class built into the browser. Tell it to use TinyWorker instead.
dispatch.workerClass = Worker;

class TestInternalExtension {
    constructor () {
        this.status = {};
        this.status.constructorCalled = true;
    }

    getInfo () {
        this.status.getInfoCalled = true;
        return {
            id: 'testInternalExtension',
            name: 'Test Internal Extension',
            blocks: [
                {
                    opcode: 'go'
                }
            ],
            menus: {
                simpleMenu: this._buildAMenu(),
                dynamicMenu: '_buildDynamicMenu'
            }
        };
    }

    go (args, util, blockInfo) {
        this.status.goCalled = true;
        return blockInfo;
    }

    _buildAMenu () {
        this.status.buildMenuCalled = true;
        return ['abcd', 'efgh', 'ijkl'];
    }

    _buildDynamicMenu () {
        this.status.buildDynamicMenuCalled = true;
        return [1, 2, 3, 4, 6];
    }
}

test('internal extension', t => {
    const vm = new VirtualMachine();

    const extension = new TestInternalExtension();
    t.ok(extension.status.constructorCalled);

    t.notOk(extension.status.getInfoCalled);
    vm.extensionManager._registerInternalExtension(extension);
    t.ok(extension.status.getInfoCalled);

    const func = vm.runtime.getOpcodeFunction('testInternalExtension_go');
    t.type(func, 'function');

    t.notOk(extension.status.goCalled);
    const goBlockInfo = func();
    t.ok(extension.status.goCalled);

    // The 'go' block returns its own blockInfo. Make sure it matches the expected info.
    // Note that the extension parser fills in missing fields so there are more fields here than in `getInfo`.
    const expectedBlockInfo = {
        arguments: {},
        blockAllThreads: false,
        blockType: BlockType.COMMAND,
        func: goBlockInfo.func, // Cheat since we don't have a good way to ensure we generate the same function
        opcode: 'go',
        terminal: false,
        text: 'go'
    };
    t.same(goBlockInfo, expectedBlockInfo);

    // There should be 2 menus - one is an array, one is the function to call.
    t.equal(vm.runtime._blockInfo[0].menus.length, 2);
    // First menu has 3 items.
    t.equal(
        vm.runtime._blockInfo[0].menus[0].json.args0[0].options.length, 3);
    // Second menu is a dynamic menu and therefore should be a function.
    t.type(
        vm.runtime._blockInfo[0].menus[1].json.args0[0].options, 'function');

    t.end();
});

test('load sync', t => {
    const vm = new VirtualMachine();
    vm.extensionManager.loadExtensionIdSync('coreExample');
    t.ok(vm.extensionManager.isExtensionLoaded('coreExample'));

    t.equal(vm.runtime._blockInfo.length, 1);

    // blocks should be an array of two items: a button pseudo-block and a reporter block.
    t.equal(vm.runtime._blockInfo[0].blocks.length, 3);
    t.type(vm.runtime._blockInfo[0].blocks[0].info, 'object');
    t.type(vm.runtime._blockInfo[0].blocks[0].info.func, 'MAKE_A_VARIABLE');
    t.equal(vm.runtime._blockInfo[0].blocks[0].info.blockType, 'button');
    t.type(vm.runtime._blockInfo[0].blocks[1].info, 'object');
    t.equal(vm.runtime._blockInfo[0].blocks[1].info.opcode, 'exampleOpcode');
    t.equal(vm.runtime._blockInfo[0].blocks[1].info.blockType, 'reporter');
    t.type(vm.runtime._blockInfo[0].blocks[2].info, 'object');
    t.equal(vm.runtime._blockInfo[0].blocks[2].info.opcode, 'exampleWithInlineImage');
    t.equal(vm.runtime._blockInfo[0].blocks[2].info.blockType, 'command');

    // Test the opcode function
    t.equal(vm.runtime._blockInfo[0].blocks[1].info.func(), 'no stage yet');

    const sprite = new Sprite(null, vm.runtime);
    sprite.name = 'Stage';
    const stage = new RenderedTarget(sprite, vm.runtime);
    stage.isStage = true;
    vm.runtime.targets = [stage];

    t.equal(vm.runtime._blockInfo[0].blocks[1].info.func(), 'Stage');

    t.end();
});

test('load jtMesh and dispatch a command through the helper', async t => {
    const vm = new VirtualMachine();
    const requests = [];
    vm.runtime.ioDevices.helper.request = (...args) => {
        requests.push(args);
        return Promise.resolve({commID: 1, result: true, message: 'ok'});
    };
    try {
        vm.extensionManager.loadExtensionIdSync('jtmesh');
        t.ok(vm.extensionManager.isExtensionLoaded('jtmesh'));
        const connect = vm.runtime.getOpcodeFunction('jtmesh_connectMesh');
        t.type(connect, 'function');
        t.equal(await connect({HOST: '127.0.0.1'}), undefined);
        t.same(requests, [['connect 127.0.0.1', 'mesh']]);
    } finally {
        vm.runtime.ioDevices.helper.close();
    }
});

test('load jtV2microbit separately from jtMesh', async t => {
    const vm = new VirtualMachine();
    const requests = [];
    vm.runtime.ioDevices.helper.request = (...args) => {
        requests.push(args);
        return Promise.resolve({commID: requests.length, result: false, message: 'Device not found'});
    };
    try {
        vm.extensionManager.loadExtensionIdSync('jtmesh');
        vm.extensionManager.loadExtensionIdSync('jtv2microbit');
        t.ok(vm.extensionManager.isExtensionLoaded('jtv2microbit'));
        const connect = vm.runtime.getOpcodeFunction('jtv2microbit_connect');
        const connected = vm.runtime.getOpcodeFunction('jtv2microbit_isConnected');
        const meshIP = vm.runtime.getOpcodeFunction('jtmesh_showIPAddress');
        t.type(connect, 'function');
        t.type(connected, 'function');
        t.type(vm.runtime.getOpcodeFunction('jtv2microbit_connectMesh'), 'undefined');
        t.equal(await connect({NAME: 'pogot'}), undefined);
        t.equal(vm.runtime.getOpcodeFunction('jtv2microbit_lastResponse')(), 'Device not found');
        t.equal(connected(), false);
        t.same(requests, [
            ['disconnect', 'microbit', 'sync', null],
            ['connect BBC micro:bit [pogot]', 'microbit', 'sync', 60000]
        ]);
        t.equal(meshIP(), null);
    } finally {
        vm.runtime.ioDevices.helper.close();
    }
});

test('load micro:bit (UART) next to micro:bit (GATT)', async t => {
    const vm = new VirtualMachine();
    const requests = [];
    vm.runtime.ioDevices.helper.isOpen = () => true;
    vm.runtime.ioDevices.helper.request = (...args) => {
        requests.push(args);
        return Promise.resolve({commID: requests.length, result: false, message: 'Device not found'});
    };
    try {
        vm.extensionManager.loadExtensionIdSync('jtv2microbit');
        vm.extensionManager.loadExtensionIdSync('jtmicrobituart');
        t.ok(vm.extensionManager.isExtensionLoaded('jtmicrobituart'));
        const connect = vm.runtime.getOpcodeFunction('jtmicrobituart_connect');
        t.type(vm.runtime.getOpcodeFunction('jtmicrobituart_playTone'), 'function');
        t.equal(await connect({NAME: 'pogot'}), undefined);
        t.equal(vm.runtime.getOpcodeFunction('jtmicrobituart_lastResponse')(), 'Device not found');
        t.same(requests, [
            ['disconnect', 'microbit', 'sync', null],
            ['connect BBC micro:bit [pogot]', 'microbit', 'sync', 60000]
        ]);
    } finally {
        vm.runtime.ioDevices.helper.close();
    }
});

test('load jtTello and dispatch commands through the helper', async t => {
    const vm = new VirtualMachine();
    const requests = [];
    vm.runtime.ioDevices.helper.request = (...args) => {
        requests.push(args);
        return Promise.resolve({commID: requests.length, result: true, message: 'ok'});
    };
    try {
        vm.extensionManager.loadExtensionIdSync('jttello');
        t.ok(vm.extensionManager.isExtensionLoaded('jttello'));
        const connect = vm.runtime.getOpcodeFunction('jttello_connect');
        const battery = vm.runtime.getOpcodeFunction('jttello_battery');
        const status = vm.runtime.getOpcodeFunction('jttello_status_bat');
        const mdirection = vm.runtime.getOpcodeFunction('jttello_mdirection');
        const lastResult = vm.runtime.getOpcodeFunction('jttello_lastResult');
        t.type(connect, 'function');
        t.type(battery, 'function');
        t.type(status, 'function');
        t.type(mdirection, 'function');
        t.type(lastResult, 'function');
        const lastResponse = vm.runtime.getOpcodeFunction('jttello_lastResponse');
        t.equal(await connect({TELLOID: 'TEST'}), undefined);
        t.equal(lastResponse(), 'ok');
        t.equal(await battery(), 'ok');
        t.equal(await status(), 'ok');
        t.equal(await mdirection({MDIRECTION: '0'}), undefined);
        t.equal(await mdirection({MDIRECTION: '1'}), undefined);
        t.equal(await mdirection({MDIRECTION: '2'}), undefined);
        t.equal(await mdirection({MDIRECTION: 2}), undefined);
        t.equal(lastResult(), true);
        t.same(requests, [
            [
                'addDevice {"name":"TEST","ssid":"TELLO-TEST","mac":"TEST","ip":"","port":{"udp":8889},' +
                    '"via":{"udp":8889},"downstream":[{"udp":8890},{"udp":11111}]}',
                'module'
            ],
            ['connect TEST', 'module', 'sync', 90000],
            ['battery?', 'tello'],
            ['bat', 'tello', 'status'],
            ['mdirection 0', 'tello'],
            ['mdirection 1', 'tello'],
            ['mdirection 2', 'tello'],
            ['mdirection 2', 'tello']
        ]);
    } finally {
        vm.runtime.ioDevices.helper.close();
    }
});
