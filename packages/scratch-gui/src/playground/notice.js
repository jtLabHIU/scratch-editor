/**
 * @file the notice that this editor is independent of Scratch
 * @license MIT
 * @copyright (C) 2026 jtLab, Hokkaido Information University
 *
 * The Scratch trademark guidelines ask modified versions to say so in a visible place. This stays in
 * its own file, apart from the GUI components, so that updates of the original editor merge easily.
 */
import styles from './notice.css';

const PUBLIC_PAGE = 'https://jtlabhiu.github.io/jtBrickTiles/';

/**
 * tell a published editor, which has the front page as its parent, from a local one
 * @param {string} pathname the path of the editor
 * @returns {boolean} true if the editor is a published one
 */
const isPublished = function (pathname) {
    return /\/editor\/(index\.html)?$/.test(pathname);
};

/**
 * find the page that describes jtBrickTiles
 * @param {string} pathname the path of the editor
 * @returns {string} the parent page of a published editor, or the public page for a local one
 */
const getDetailsURL = function (pathname) {
    return isPublished(pathname) ? '../' : PUBLIC_PAGE;
};

/**
 * check whether the user came from the front page, which has just shown the same notice
 * @param {string} editorURL the URL of the editor
 * @param {string} referrer the URL of the previous page, or an empty string if it is unknown
 * @returns {boolean} true only if the previous page is surely the front page of this published editor
 */
const isFromFrontPage = function (editorURL, referrer) {
    try {
        const frontPage = new URL('../', editorURL);
        const previous = new URL(referrer);
        return isPublished(new URL(editorURL).pathname) &&
            previous.origin === frontPage.origin &&
            previous.pathname.replace(/\/index\.html$/, '/') === frontPage.pathname;
    } catch {
        return false;
    }
};

/**
 * show the notice along the bottom of the window until it is closed; it comes back every time the editor opens,
 * except from the front page
 * @param {HTMLElement} appTarget the element of the editor, which makes room for the notice
 */
const showNotice = function (appTarget) {
    if (isFromFrontPage(window.location.href, document.referrer)) return;

    const notice = document.createElement('div');
    notice.className = styles.notice;
    notice.lang = 'ja';
    notice.setAttribute('role', 'note');

    const message = document.createElement('span');
    message.textContent = 'jtBrickTilesは、Scratch、Scratchチーム、Scratch財団とは関係がありません。';

    // A new tab keeps the project that is being edited.
    const details = document.createElement('a');
    details.className = styles.action;
    details.href = getDetailsURL(window.location.pathname);
    details.target = '_blank';
    details.rel = 'noopener noreferrer';
    details.textContent = '詳細';

    const close = document.createElement('button');
    close.className = styles.action;
    close.type = 'button';
    close.textContent = 'わかりました';
    close.addEventListener('click', () => {
        notice.remove();
        appTarget.classList.remove(styles.appWithNotice);
        // The block workspace and the stage follow the size of the window.
        window.dispatchEvent(new Event('resize'));
    });

    notice.append(message, details, close);
    appTarget.classList.add(styles.appWithNotice);
    appTarget.after(notice);
};

export {
    showNotice as default,
    getDetailsURL,
    isFromFrontPage
};
