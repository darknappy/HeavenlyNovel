import * as Clipboard from 'expo-clipboard';

import { useChapterReaderSettings } from '@hooks/persisted/useSettings';
import { getString } from '@i18n/translations';
import { applyTextModifications } from '@utils/customCode';
import { showToast } from '@utils/showToast';
import { useMemo, useState, type RefObject } from 'react';
import type WebView from 'react-native-webview';
import type { WebViewPostEvent } from '../WebViewReader';

export default function useTextModifications(
  chapterText: string,
  webViewRef: RefObject<WebView<object> | null>,
) {
  const [lookupText, setLookupText] = useState<string | null>(null);

  const readerSettings = useChapterReaderSettings();

  // html is computed once per chapter at load time, using the current saved
  // remove/replace rules from settings.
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
    }
  }

  return { html, lookupText, dismissLookup, eventTextAction };
}
