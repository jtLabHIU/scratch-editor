const test = require('tap').test;
const Variable = require('../../src/engine/variable');
const Target = require('../../src/engine/target');
const Runtime = require('../../src/engine/runtime');
const htmlparser = require('htmlparser2');

test('variable assignments notify the owning runtime and preserve the enumerable value', t => {
    const sent = [];
    const runtime = {ioDevices: {helper: {onChangeVariable: variable => {
        sent.push({name: variable.name, value: variable.value});
    }}}};
    const variable = new Variable('id', 'score', Variable.SCALAR_TYPE, false, runtime);
    t.same(sent, []);
    variable.value = 42;
    variable.value = 42;
    t.same(sent, [{name: 'score', value: 42}, {name: 'score', value: 42}]);
    t.same(Object.keys(variable), ['id', 'name', 'type', 'isCloud', 'value']);
    t.same(JSON.parse(JSON.stringify(variable)), {
        id: 'id', name: 'score', type: '', isCloud: false, value: 42
    });

    const standalone = new Variable('id', 'standalone', Variable.SCALAR_TYPE, false);
    t.doesNotThrow(() => {
        standalone.value = 1;
    });
    t.equal(standalone.value, 1);
    t.end();
});

test('created and duplicated variables notify their own runtime', t => {
    const firstSent = [];
    const secondSent = [];
    const first = new Target({ioDevices: {helper: {onChangeVariable: v => firstSent.push(v.value)}}});
    const second = new Target({ioDevices: {helper: {onChangeVariable: v => secondSent.push(v.value)}}});
    first.createVariable('first', 'score', Variable.SCALAR_TYPE, false);
    second.createVariable('second', 'score', Variable.SCALAR_TYPE, false);
    first.createVariable('list', 'items', Variable.LIST_TYPE, false);
    first.variables.first.value = 5;
    second.variables.second.value = 7;
    const duplicate = first.duplicateVariable('first');
    duplicate.value = 9;
    first.variables.list.value.push('item');
    t.same(firstSent, [5, 5, 9]);
    t.same(secondSent, [7]);
    first.variables.list.value = ['replacement'];
    t.same(firstSent, [5, 5, 9, ['replacement']]);
    t.end();
});

test('SB2 and SB3 variables notify their owning runtime during and after loading', async t => {
    const sb2 = require('../../src/serialization/sb2');
    const sb3 = require('../../src/serialization/sb3');
    const originalWebSocket = global.WebSocket;
    global.WebSocket = class {
        static OPEN = 1;
        constructor (url) {
            this.url = url;
            this.readyState = 0;
        }
        addEventListener () {}
        close () {
            this.readyState = 3;
        }
    };
    const first = new Runtime();
    const second = new Runtime();
    const firstSent = [];
    const secondSent = [];
    first.ioDevices.helper.onChangeVariable = v => firstSent.push([v.name, v.value]);
    second.ioDevices.helper.onChangeVariable = v => secondSent.push([v.name, v.value]);
    try {
        const sb2Project = {
            objName: 'Stage',
            variables: [{name: 'score', value: 12}],
            lists: [{listName: 'items', contents: [1, 2]}],
            scripts: [],
            children: [],
            costumes: [],
            sounds: [],
            info: {}
        };
        const sb3Project = {
            targets: [{
                isStage: true,
                name: 'Stage',
                variables: {v: ['score', 15]},
                lists: {l: ['items', [3]]},
                broadcasts: {},
                blocks: {},
                comments: {},
                costumes: [],
                sounds: [],
                currentCostume: 0,
                layerOrder: 0,
                volume: 100
            }],
            monitors: [],
            extensions: [],
            meta: {semver: '3.0.0'}
        };
        const firstResult = await sb2.deserialize(sb2Project, first);
        const secondResult = await sb3.deserialize(sb3Project, second);
        t.same(firstSent, [['score', 12], ['items', [1, 2]]]);
        t.same(secondSent, [['score', 15], ['items', [3]]]);

        const firstScore = Object.values(firstResult.targets[0].variables).find(v => v.name === 'score');
        const secondScore = secondResult.targets[0].variables.v;
        firstScore.value = 20;
        secondScore.value = 25;
        t.same(firstSent.at(-1), ['score', 20]);
        t.same(secondSent.at(-1), ['score', 25]);
        first.targets = firstResult.targets;
        const newGlobal = first.createNewGlobalVariable('new', 'new-id');
        newGlobal.value = 30;
        t.same(firstSent.at(-1), ['new', 30]);
    } finally {
        first.ioDevices.helper.close();
        second.ioDevices.helper.close();
        global.WebSocket = originalWebSocket;
    }
});

test('spec', t => {
    t.type(typeof Variable.SCALAR_TYPE, typeof Variable.LIST_TYPE);
    t.type(typeof Variable.SCALAR_TYPE, typeof Variable.BROADCAST_MESSAGE_TYPE);

    const varId = 'varId';
    const varName = 'varName';
    const varIsCloud = false;
    let v = new Variable(
        varId,
        varName,
        Variable.SCALAR_TYPE,
        varIsCloud
    );

    t.type(Variable, 'function');
    t.type(v, 'object');
    t.ok(v instanceof Variable);

    t.equal(v.id, varId);
    t.equal(v.name, varName);
    t.equal(v.type, Variable.SCALAR_TYPE);
    t.type(v.value, 'number');
    t.equal(v.isCloud, varIsCloud);

    t.type(v.toXML, 'function');

    v = new Variable(
        varId,
        varName,
        Variable.LIST_TYPE,
        varIsCloud
    );
    t.ok(Array.isArray(v.value));

    v = new Variable(
        varId,
        varName,
        Variable.BROADCAST_MESSAGE_TYPE,
        varIsCloud
    );
    t.equal(v.value, 'varName');

    t.end();
});

test('toXML', t => {
    const varId = 'varId';
    const varName = 'varName';
    const varIsCloud = false;
    const varIsLocal = false;
    const v = new Variable(
        varId,
        varName,
        Variable.SCALAR_TYPE,
        varIsCloud
    );

    const parser = new htmlparser.Parser({
        onopentag: function (name, attribs){
            if (name === 'variable'){
                t.equal(attribs.type, Variable.SCALAR_TYPE);
                t.equal(attribs.id, varId);
                t.equal(attribs.iscloud, varIsCloud.toString());
                t.equal(attribs.islocal, varIsLocal.toString());
            }
        },
        ontext: function (text){
            t.equal(text, varName);
        }
    }, {decodeEntities: false});
    parser.write(v.toXML(false));
    parser.end();

    t.end();
});

test('escape variable name for XML', t => {
    const varId = 'varId';
    const varName = '<>&\'"';
    const varIsCloud = false;
    const varIsLocal = false;
    const v = new Variable(
        varId,
        varName,
        Variable.SCALAR_TYPE,
        varIsCloud
    );

    const parser = new htmlparser.Parser({
        onopentag: function (name, attribs){
            if (name === 'variable'){
                t.equal(attribs.type, Variable.SCALAR_TYPE);
                t.equal(attribs.id, varId);
                t.equal(attribs.iscloud, varIsCloud.toString());
                t.equal(attribs.islocal, varIsLocal.toString());
            }
        },
        ontext: function (text){
            t.equal(text, '&lt;&gt;&amp;&apos;&quot;');
        }
    }, {decodeEntities: false});
    parser.write(v.toXML(false));
    parser.end();

    t.end();
});
