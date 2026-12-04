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

test('jtTello mission pad direction menu renders and changes selection', async ({page}) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error' && message.text().includes('Invalid option[')) {
            errors.push(message.text());
        }
    });
    await page.routeWebSocket('ws://localhost:5963/jtS3H', socket => socket.close());
    await page.goto('index.html');
    await page.getByRole('button', {name: 'Add Extension'}).click();
    await page.getByRole('button', {name: /jtTello/}).click();

    expect(errors).toEqual([]);
    await expect(page.getByText('ミッションパッド検出を', {exact: false}).first()).toBeVisible();
    const flyout = page.locator('.blocklyFlyout');
    const direction = page.getByText('下前両方', {exact: true}).first();
    await flyout.hover();
    await expect.poll(async () => {
        const flyoutBox = await flyout.boundingBox();
        const directionBox = await direction.boundingBox();
        if (!flyoutBox || !directionBox) return false;
        const offset = directionBox.y - (flyoutBox.y + (flyoutBox.height / 2));
        if (Math.abs(offset) < 100) return true;
        await page.mouse.wheel(0, offset);
        return false;
    }).toBe(true);
    await direction.click();
    await page.getByText('下のみ', {exact: true}).last()
        .click();
    await expect(page.getByText('下のみ', {exact: true}).first()).toBeVisible();
    await page.getByRole('treeitem', {name: 'Motion'})
        .click();
    await page.getByRole('treeitem', {name: 'jtLab Tello Controller'})
        .click();
    await expect(page.getByRole('treeitem', {name: 'jtLab Tello Controller'})).toHaveAttribute('aria-selected', 'true');
    expect(errors).toEqual([]);
});
