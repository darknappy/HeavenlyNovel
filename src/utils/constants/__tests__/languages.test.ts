import { getLanguageTag } from '../languages';

describe('getLanguageTag', () => {
  it('maps the display names used by plugin repositories', () => {
    expect(getLanguageTag('English')).toBe('en');
    expect(getLanguageTag('Español')).toBe('es');
    expect(getLanguageTag('Português')).toBe('pt');
    expect(getLanguageTag('‎العربية')).toBe('ar');
    expect(getLanguageTag('中文, 汉语, 漢語')).toBe('zh');
    expect(getLanguageTag('조선말, 한국어')).toBe('ko');
  });

  it('accepts BCP 47 tags and preserves their case', () => {
    expect(getLanguageTag('es-ES')).toBe('es-ES');
    expect(getLanguageTag('pt-BR')).toBe('pt-BR');
  });

  it('returns undefined for unsupported or empty languages', () => {
    expect(getLanguageTag('Multi')).toBeUndefined();
    expect(getLanguageTag('')).toBeUndefined();
    expect(getLanguageTag(null)).toBeUndefined();
  });
});
