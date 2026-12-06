const tap = require('tap');

const loadExtension = (t, fetchMock) => {
    const originalFetch = global.fetch;
    global.fetch = fetchMock;
    t.teardown(() => {
        global.fetch = originalFetch;
    });

    const warnings = [];
    const logs = [];
    const Extension = t.mockRequire('../../src/extensions/scratch3_jthttp', {
        [require.resolve('../../src/util/log')]: {
            log: message => logs.push(message),
            warn: message => warnings.push(message)
        }
    });
    return {Extension, logs, warnings};
};

tap.test('getHTTP appends the encoded message and returns the response text', async t => {
    let request;
    const {Extension} = loadExtension(t, async (url, options) => {
        request = {url, options};
        return {ok: true, text: async () => '応答'};
    });
    const extension = Object.create(Extension.prototype);

    const result = await extension.getHTTP({URL: 'http://example.test/?q=', MESSAGE: 'hello world'});

    t.equal(request.url, 'http://example.test/?q=hello%20world');
    t.ok(request.options.signal, 'request has a cancellation signal');
    t.equal(result, '応答');
});

tap.test('getHTTP logs HTTP errors and returns their response text', async t => {
    const {Extension, warnings} = loadExtension(t, async () => ({
        ok: false,
        status: 404,
        text: async () => 'not found'
    }));
    const extension = Object.create(Extension.prototype);

    t.equal(await extension.getHTTP({URL: 'http://example.test/', MESSAGE: ''}), 'not found');
    t.match(warnings[0], /404/);
});

tap.test('getHTTP logs request failures and returns an empty string', async t => {
    const {Extension, warnings} = loadExtension(t, async () => {
        throw new Error('network failed');
    });
    const extension = Object.create(Extension.prototype);

    t.equal(await extension.getHTTP({URL: 'http://example.test/', MESSAGE: ''}), '');
    t.match(warnings[0], /network failed/);
});

tap.test('getHTTP times out while the response body is being read', async t => {
    const {Extension, warnings} = loadExtension(t, async (url, options) => ({
        ok: true,
        text: () => new Promise((resolve, reject) => {
            options.signal.addEventListener('abort', () => reject(new Error('request aborted')));
        })
    }));
    const extension = Object.create(Extension.prototype);

    t.equal(await extension.getHTTP({URL: 'http://example.test/', MESSAGE: ''}), '');
    t.match(warnings[0], /request aborted/);
});

tap.test('constructor does not send a request', async t => {
    let requested = false;
    const {Extension} = loadExtension(t, async () => {
        requested = true;
    });

    t.ok(new Extension({}), 'extension is created');
    await new Promise(resolve => setImmediate(resolve));
    t.equal(requested, false);
});

tap.test('jtHTTP is loaded as a built-in extension', async t => {
    const ExtensionManager = require('../../src/extension-support/extension-manager');
    const manager = Object.create(ExtensionManager.prototype);
    manager.runtime = {};
    manager._loadedExtensions = new Map();
    let info;
    manager._registerInternalExtension = extension => {
        info = extension.getInfo();
        return 'extension_0_jthttp';
    };

    await manager.loadExtensionURL('jthttp');

    t.ok(manager.isExtensionLoaded('jthttp'));
    t.equal(info.id, 'jthttp');
    t.same(info.blocks.map(block => block.opcode), ['getHTTP', 'writeLog', 'getBrowser']);
});
