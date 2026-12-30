import showNotice, {getDetailsURL, isFromFrontPage} from '../../../src/playground/notice.js';

describe('the notice of independence', () => {
    let app;

    beforeEach(() => {
        document.body.innerHTML = '';
        app = document.createElement('div');
        document.body.appendChild(app);
        showNotice(app);
    });

    test('says that jtBrickTiles is independent, right after the editor', () => {
        expect(app.nextElementSibling.getAttribute('role')).toBe('note');
        expect(app.nextElementSibling.textContent).toContain(
            'jtBrickTilesは、Scratch、Scratchチーム、Scratch財団とは関係がありません。'
        );
    });

    test('opens the details in a new tab', () => {
        const link = document.querySelector('a');
        expect(link.textContent).toBe('詳細');
        expect(link.target).toBe('_blank');
    });

    test('the details are the parent page of a published editor, or else the public page', () => {
        expect(getDetailsURL('/jtBrickTiles/editor/')).toBe('../');
        expect(getDetailsURL('/jtBrickTiles/editor/index.html')).toBe('../');
        expect(getDetailsURL('/')).toBe('https://jtlabhiu.github.io/jtBrickTiles/');
    });

    test('closing removes the whole notice and gives the room back to the editor', () => {
        const onResize = jest.fn();
        window.addEventListener('resize', onResize);
        expect(app.classList).toHaveLength(1);
        document.querySelector('button').click();
        window.removeEventListener('resize', onResize);
        expect(document.querySelector('[role=note]')).toBeNull();
        expect(app.classList).toHaveLength(0);
        expect(onResize).toHaveBeenCalledTimes(1);
    });
});

describe('the notice and the previous page', () => {
    const editor = 'https://example.com/jtBrickTiles/editor/';

    test.each([
        ['the front page', editor, 'https://example.com/jtBrickTiles/'],
        ['index.html of the front page', editor, 'https://example.com/jtBrickTiles/index.html'],
        ['the front page to index.html', `${editor}index.html`, 'https://example.com/jtBrickTiles/']
    ])('is not needed from %s', (name, url, referrer) => {
        expect(isFromFrontPage(url, referrer)).toBe(true);
    });

    test.each([
        ['an unknown page', editor, ''],
        ['an unreadable address', editor, 'about'],
        ['another site', editor, 'https://example.org/jtBrickTiles/'],
        ['another page of the same site', editor, 'https://example.com/other/'],
        ['the editor itself', editor, editor],
        ['a local editor', 'http://localhost:8601/', 'http://localhost:8601/']
    ])('is needed from %s', (name, url, referrer) => {
        expect(isFromFrontPage(url, referrer)).toBe(false);
    });

    describe('in the page', () => {
        const originalPath = window.location.pathname;
        let app;

        const openFrom = function (referrer) {
            jest.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
            showNotice(app);
        };

        beforeEach(() => {
            window.history.replaceState(null, '', '/jtBrickTiles/editor/');
            document.body.innerHTML = '';
            app = document.createElement('div');
            document.body.appendChild(app);
        });

        afterEach(() => {
            jest.restoreAllMocks();
            window.history.replaceState(null, '', originalPath);
        });

        test('from the front page, neither the notice nor the room for it appears', () => {
            openFrom(`${window.location.origin}/jtBrickTiles/`);
            expect(document.querySelector('[role=note]')).toBeNull();
            expect(app.classList).toHaveLength(0);
        });

        test('from an unknown page, both appear', () => {
            openFrom('');
            expect(document.querySelector('[role=note]')).not.toBeNull();
            expect(app.classList).toHaveLength(1);
        });
    });
});
