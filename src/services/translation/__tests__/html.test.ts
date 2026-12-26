import { DEFAULT_TRANSLATION_SETTINGS } from '../constants';
import { translateHtml } from '../html';
import { translateTexts } from '../providers';

jest.mock('../providers', () => ({
  translateTexts: jest.fn(),
}));

const mockedTranslateTexts = jest.mocked(translateTexts);

describe('translateHtml', () => {
  beforeEach(() => {
    mockedTranslateTexts.mockReset();
  });

  it('translates text nodes while keeping tags and whitespace', async () => {
    mockedTranslateTexts.mockImplementation(async texts =>
      texts.map(text => `ES ${text.trim()}`),
    );

    const result = await translateHtml(
      '<p>Hello <strong>world</strong>.</p>',
      DEFAULT_TRANSLATION_SETTINGS,
    );

    expect(result).toBe('<p>ES Hello <strong>ES world</strong>.</p>');
    expect(mockedTranslateTexts).toHaveBeenCalledWith(
      ['Hello ', 'world'],
      DEFAULT_TRANSLATION_SETTINGS,
    );
  });

  it('does not send scripts, styles or code to the translator', async () => {
    mockedTranslateTexts.mockImplementation(async texts =>
      texts.map(text => `ES ${text.trim()}`),
    );

    const result = await translateHtml(
      '<style>.a{color:red}</style><script>var a = 1;</script><pre>code</pre><p>Text</p>',
      DEFAULT_TRANSLATION_SETTINGS,
    );

    expect(mockedTranslateTexts).toHaveBeenCalledWith(
      ['Text'],
      DEFAULT_TRANSLATION_SETTINGS,
    );
    expect(result).toContain('var a = 1;');
    expect(result).toContain('.a{color:red}');
    expect(result).toContain('<pre>code</pre>');
  });

  it('returns the original html when there is nothing to translate', async () => {
    const html = '<p>123</p><img src="cover.jpg">';
    const result = await translateHtml(html, DEFAULT_TRANSLATION_SETTINGS);

    expect(result).toBe(html);
    expect(mockedTranslateTexts).not.toHaveBeenCalled();
  });
});
