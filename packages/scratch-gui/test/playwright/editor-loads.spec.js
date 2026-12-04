// @ts-check
const {test, expect} = require('@playwright/test');

test('the editor loads and the Backpack header is visible', async ({page}) => {
    // Capture uncaught page exceptions so a broken bundle fails with
    // the actual error rather than a generic visibility timeout.
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.stack || err.message || String(err)));

    await page.goto('index.html');

    await expect(page.getByText('Backpack', {exact: true})).toBeVisible();
    expect(pageErrors, 'uncaught exceptions during editor load').toEqual([]);
});

test('selecting jtMesh adds its blocks when jtHTTP is also listed', async ({page}) => {
    await page.routeWebSocket('ws://localhost:5963/jtS3H', socket => socket.close());
    await page.goto('index.html');
    await page.getByRole('button', {name: 'Add Extension'}).click();

    const http = page.getByRole('button', {name: /jtHTTP/});
    const mesh = page.getByRole('button', {name: /jtMesh/});
    const httpIcon = await http.locator('img').first()
        .getAttribute('src');
    const meshIcon = await mesh.locator('img').first()
        .getAttribute('src');
    expect(httpIcon).not.toBe(meshIcon);

    await mesh.click();
    await expect(page.getByText('Host Mesh', {exact: true})).toBeVisible();
});
