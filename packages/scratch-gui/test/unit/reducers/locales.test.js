import {createIntl} from 'react-intl';

const loadLocales = function (messages) {
    let locales;
    jest.isolateModules(() => {
        jest.doMock('scratch-l10n/locales/editor-msgs', () => ({
            __esModule: true,
            default: messages
        }));
        locales = require('../../../src/reducers/locales.js');
    });
    return locales;
};

describe('Japanese translation supplements', () => {
    test('makes missing translations available when Japanese is initialized or selected', () => {
        const messages = {en: {existing: 'English'}, ja: {existing: '日本語'}};
        const {default: reducer, localesInitialState, initLocale, selectLocale} = loadLocales(messages);
        const expected = {
            'existing': '日本語',
            'gui.aria.editMenu': '編集メニュー',
            'gui.aria.fileMenu': 'ファイルメニュー',
            'gui.aria.languageMenu': '言語メニュー',
            'gui.aria.settingsMenu': '設定メニュー',
            'gui.aria.startProjectButton': 'プロジェクトを開始',
            'gui.aria.stopProjectButton': 'プロジェクトを停止',
            'gui.menuBar.colorMode': 'カラーモード',
            'gui.menuBar.theme': 'テーマ',
            'gui.sharedMessages.backdrop': '背景{index}',
            'gui.sharedMessages.costume': 'コスチューム{index}',
            'gui.sharedMessages.loadFromComputerTitle': 'コンピューターから読み込む',
            'gui.sharedMessages.pop': 'ポップ',
            'gui.sharedMessages.sprite': 'スプライト{index}'
        };

        expect(initLocale(localesInitialState, 'ja').messages).toEqual(expected);
        expect(reducer(localesInitialState, selectLocale('ja')).messages).toEqual(expected);
        expect(localesInitialState.messagesByLocale.en).toBe(messages.en);
    });

    test('formats numbered default names', () => {
        const {localesInitialState, initLocale} = loadLocales({en: {}, ja: {}});
        const intl = createIntl({locale: 'ja', messages: initLocale(localesInitialState, 'ja').messages});

        expect(intl.formatMessage({id: 'gui.sharedMessages.backdrop'}, {index: 1})).toBe('背景1');
        expect(intl.formatMessage({id: 'gui.sharedMessages.costume'}, {index: 2})).toBe('コスチューム2');
        expect(intl.formatMessage({id: 'gui.sharedMessages.sprite'}, {index: 3})).toBe('スプライト3');
    });

    test('supplements hiragana translations without overriding official translations', () => {
        const {default: reducer, localesInitialState, initLocale, selectLocale} = loadLocales({
            'en': {},
            'ja-Hira': {'gui.aria.fileMenu': '公式の訳'}
        });
        const messages = initLocale(localesInitialState, 'ja-Hira').messages;

        expect(messages).toEqual({
            'gui.aria.editMenu': 'へんしゅうメニュー',
            'gui.aria.fileMenu': '公式の訳',
            'gui.aria.languageMenu': 'げんごメニュー',
            'gui.aria.settingsMenu': 'せっていメニュー',
            'gui.aria.startProjectButton': 'プロジェクトをかいし',
            'gui.aria.stopProjectButton': 'プロジェクトをていし',
            'gui.menuBar.colorMode': 'カラーモード',
            'gui.menuBar.theme': 'テーマ',
            'gui.sharedMessages.backdrop': 'はいけい{index}',
            'gui.sharedMessages.costume': 'コスチューム{index}',
            'gui.sharedMessages.loadFromComputerTitle': 'コンピューターからよみこむ',
            'gui.sharedMessages.pop': 'ポップ',
            'gui.sharedMessages.sprite': 'スプライト{index}'
        });
        expect(reducer(localesInitialState, selectLocale('ja-Hira')).messages).toEqual(messages);
        const intl = createIntl({locale: 'ja-Hira', messages});
        expect(intl.formatMessage({id: 'gui.sharedMessages.backdrop'}, {index: 1})).toBe('はいけい1');
    });

    test('prefers translations supplied by scratch-l10n', () => {
        const messages = {en: {}, ja: {'gui.aria.fileMenu': '公式の訳'}};
        const {localesInitialState, initLocale} = loadLocales(messages);

        expect(initLocale(localesInitialState, 'ja').messages['gui.aria.fileMenu']).toBe('公式の訳');
    });
});
