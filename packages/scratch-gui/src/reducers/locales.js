import {isRtl} from 'scratch-l10n';
import editorMessages from 'scratch-l10n/locales/editor-msgs';

const UPDATE_LOCALES = 'scratch-gui/locales/UPDATE_LOCALES';
const SELECT_LOCALE = 'scratch-gui/locales/SELECT_LOCALE';

const messagesByLocale = {
    ...editorMessages,
    'ja': {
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
        'gui.sharedMessages.sprite': 'スプライト{index}',
        ...editorMessages.ja
    },
    'ja-Hira': {
        'gui.aria.editMenu': 'へんしゅうメニュー',
        'gui.aria.fileMenu': 'ファイルメニュー',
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
        'gui.sharedMessages.sprite': 'スプライト{index}',
        ...editorMessages['ja-Hira']
    }
};

const initialState = {
    isRtl: false,
    locale: 'en',
    messagesByLocale: messagesByLocale,
    messages: messagesByLocale.en
};

const reducer = function (state, action) {
    if (typeof state === 'undefined') state = initialState;
    switch (action.type) {
    case SELECT_LOCALE:
        return Object.assign({}, state, {
            isRtl: isRtl(action.locale),
            locale: action.locale,
            messagesByLocale: state.messagesByLocale,
            messages: state.messagesByLocale[action.locale]
        });
    case UPDATE_LOCALES:
        return Object.assign({}, state, {
            isRtl: state.isRtl,
            locale: state.locale,
            messagesByLocale: action.messagesByLocale,
            messages: action.messagesByLocale[state.locale]
        });
    default:
        return state;
    }
};

const selectLocale = function (locale) {
    return {
        type: SELECT_LOCALE,
        locale: locale
    };
};

const setLocales = function (localesMessages) {
    return {
        type: UPDATE_LOCALES,
        messagesByLocale: localesMessages
    };
};
const initLocale = function (currentState, locale) {
    if (Object.prototype.hasOwnProperty.call(currentState.messagesByLocale, locale)) {
        return Object.assign(
            {},
            currentState,
            {
                isRtl: isRtl(locale),
                locale: locale,
                messagesByLocale: currentState.messagesByLocale,
                messages: currentState.messagesByLocale[locale]
            }
        );
    }
    // don't change locale if it's not in the current messages
    return currentState;
};
export {
    reducer as default,
    initialState as localesInitialState,
    initLocale,
    selectLocale,
    setLocales
};
