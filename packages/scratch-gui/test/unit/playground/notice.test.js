import showNotice, {getDetailsURL} from '../../../src/playground/notice.js';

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
