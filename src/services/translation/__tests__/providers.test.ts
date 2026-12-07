import { translateTexts } from '../providers';
import { translateWithGoogle } from '../providers/google';
import { decodeHtmlEntities } from '../utils';

jest.mock('../providers/google', () => ({
  translateWithGoogle: jest.fn(),
  translateWithGoogleBatch: jest.fn(),
}));

jest.mock('../providers/libre', () => ({
  translateWithLibre: jest.fn(),
}));

jest.mock('../providers/gemini', () => ({
  translateWithGemini: jest.fn(),
}));

jest.mock('../providers/microsoft', () => ({
  translateWithMicrosoft: jest.fn(),
  translateWithMicrosoftBatch: jest.fn(),
}));

const mockedTranslateWithGoogle = jest.mocked(translateWithGoogle);

const settings = {
  autoTranslate: true,
  provider: 'google' as const,
  targetLanguage: 'es',
  libreUrl: '',
  libreApiKey: '',
  geminiApiKey: '',
  geminiModel: '',
  microsoftApiKey: '',
};

describe('decodeHtmlEntities', () => {
  it('decodes named, numeric and hexadecimal entities', () => {
    expect(
      decodeHtmlEntities(
        '&quot;Hola&quot; &amp; adiós &#39;ok&#39; &#x27;fin&#x27; &hellip;',
      ),
    ).toBe("\"Hola\" & adiós 'ok' 'fin' …");
  });

  it('does not decode the same text twice', () => {
    expect(decodeHtmlEntities('&amp;quot;')).toBe('&quot;');
  });

  it('leaves unknown or malformed entities untouched', () => {
    expect(decodeHtmlEntities('&notanentity; &#xZZ; &amp')).toBe(
      '&notanentity; &#xZZ; &amp',
    );
  });
});

describe('translateTexts entity cleanup', () => {
  beforeEach(() => {
    mockedTranslateWithGoogle.mockReset();
  });

  it('stores the provider answer without HTML escaping artefacts', async () => {
    mockedTranslateWithGoogle.mockResolvedValue(
      '&quot;No&quot; &amp; &#191;por qué?',
    );

    const [translated] = await translateTexts(['Hello'], settings);

    expect(translated).toBe('"No" & ¿por qué?');
  });
});
