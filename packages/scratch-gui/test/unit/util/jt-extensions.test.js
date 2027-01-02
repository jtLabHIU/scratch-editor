import extensions from '../../../src/lib/libraries/extensions';

test('includes jt extensions without replacing existing extensions', () => {
    const ids = extensions.map(({extensionId}) => extensionId);
    expect(ids.slice(0, 4)).toEqual(['jttello', 'jthttp', 'jtmesh', 'jtmicrobit']);
    // Projects can still load it, but it is not offered to users.
    expect(ids).not.toContain('jtv2microbit');
    expect(ids).toEqual(expect.arrayContaining(['music', 'microbit', 'faceSensing']));
});
