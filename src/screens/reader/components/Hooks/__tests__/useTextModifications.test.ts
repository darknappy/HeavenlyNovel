import * as Clipboard from 'expo-clipboard';
import { useChapterReaderSettings } from '@hooks/persisted/useSettings';
import { act, renderHook } from '@testing-library/react-native';
import { showToast } from '@utils/showToast';
import type WebView from 'react-native-webview';
import useTextModifications from '../useTextModifications';

jest.mock('@hooks/persisted/useSettings', () => ({
  useChapterReaderSettings: jest.fn(),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('@utils/showToast', () => ({
  showToast: jest.fn(),
}));

describe('Reader text actions', () => {
  const injectJavaScript = jest.fn();
  const webViewRef = {
    current: { injectJavaScript } as unknown as WebView<object>,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useChapterReaderSettings).mockReturnValue({
      removeText: [],
      replaceText: {},
      setChapterReaderSettings: jest.fn(),
    } as unknown as ReturnType<typeof useChapterReaderSettings>);
  });

  it('opens the dictionary once for a lookup', () => {
    const { result } = renderHook(() =>
      useTextModifications('<p>Selected text</p>', webViewRef),
    );

    act(() => {
      result.current.eventTextAction({
        type: 'text-action',
        data: { lookup: 'Selected text' },
      });
      result.current.eventTextAction({
        type: 'text-action',
        data: { lookup: 'Other text' },
      });
    });

    expect(result.current.lookupText).toBe('Selected text');

    act(() => result.current.dismissLookup());

    expect(result.current.lookupText).toBeNull();
    expect(injectJavaScript).toHaveBeenCalledWith(
      'window.textRemover?.reset?.(); true;',
    );
  });

  it('copies the selected text to the clipboard', async () => {
    const { result } = renderHook(() =>
      useTextModifications('<p>Selected text</p>', webViewRef),
    );

    await act(async () => {
      result.current.eventTextAction({
        type: 'text-action',
        data: { copy: 'Selected text' },
      });
    });

    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Selected text');
    expect(showToast).toHaveBeenCalledTimes(1);
  });
});
