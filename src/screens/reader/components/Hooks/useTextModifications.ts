import * as Clipboard from 'expo-clipboard';

import { useChapterReaderSettings } from '@hooks/persisted/useSettings';
import { getString } from '@i18n/translations';
import { applyTextModifications } from '@utils/customCode';
import { showToast } from '@utils/showToast';
import { useMemo, useState, type RefObject } from 'react';
import type WebView from 'react-native-webview';
import type { WebViewPostEvent } from '../WebViewReader';

type TextAction = { type: 'remove' | 'replace'; text: string };

export default function useTextModifications(
  chapterText: string,
  webViewRef: RefObject<WebView<object> | null>,
) {
  const [pendingTextAction, setPendingTextAction] = useState<TextAction | null>(
    null,
  );
  const [lookupText, setLookupText] = useState<string | null>(null);
  const [replacementText, setReplacementText] = useState('');

  const { setChapterReaderSettings, ...readerSettings } =
    useChapterReaderSettings();

  // html is computed once per chapter at load time, using the current saved
  // settings. Subsequent dynamic remove/replace actions inject JS directly
  // into the WebView DOM instead of rebuilding the HTML source (which would
  // reload the WebView and lose the reading position).
  const html = useMemo(
    () =>
      applyTextModifications(
        chapterText,
        readerSettings.removeText,
        readerSettings.replaceText,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chapterText],
  );

  function dismissTextAction() {
    setPendingTextAction(null);
    setReplacementText('');
  }

  function confirmTextAction() {
    if (!pendingTextAction) return;

    const { type, text } = pendingTextAction;
    if (type === 'remove') {
      if (!readerSettings.removeText.includes(text)) {
        setChapterReaderSettings({
          removeText: [...readerSettings.removeText, text],
        });
      }
      webViewRef.current?.injectJavaScript(
        `window.textRemover?.performRemove?.(${JSON.stringify(text)}); true;`,
      );
    } else {
      if (!(text in readerSettings.replaceText)) {
        setChapterReaderSettings({
          replaceText: {
            ...readerSettings.replaceText,
            [text]: replacementText,
          },
        });
      }
      webViewRef.current?.injectJavaScript(
        `window.textRemover?.performReplace?.(${JSON.stringify(
          text,
        )}, ${JSON.stringify(replacementText)}); true;`,
      );
    }
    dismissTextAction();
  }

  function dismissLookup() {
    setLookupText(null);
    webViewRef.current?.injectJavaScript(
      'window.textRemover?.reset?.(); true;',
    );
  }

  function eventTextAction(event: WebViewPostEvent) {
    if (!event.data || typeof event.data !== 'object') return;

    const [type, text] = Object.entries(event.data)[0] ?? [];
    if (typeof text !== 'string' || !text.trim()) return;
    if (type === 'lookup') {
      setLookupText(current => current ?? text);
      return;
    }
    if (type === 'copy') {
      void Clipboard.setStringAsync(text)
        .then(success => {
          if (success) {
            showToast(getString('common.copiedToClipboard', { name: '' }));
          }
        })
        .catch(() => {});
      return;
    }
    if (type !== 'remove' && type !== 'replace') return;

    setPendingTextAction(current => current ?? { type, text });
  }

  return {
    html,
    pendingTextAction,
    lookupText,
    dismissLookup,
    replacementText,
    setReplacementText,
    confirmTextAction,
    dismissTextAction,
    eventTextAction,
  };
}
