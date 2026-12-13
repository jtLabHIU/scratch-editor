import extensions from '../../../src/lib/libraries/extensions';

test('includes jt extensions without replacing existing extensions', () => {
    const ids = extensions.map(({extensionId}) => extensionId);
    expect(ids.slice(0, 5)).toEqual(['jttello', 'jthttp', 'jtmesh', 'jtv2microbit', 'jtmicrobituart']);
    expect(ids).toEqual(expect.arrayContaining(['music', 'microbit', 'faceSensing']));
});
