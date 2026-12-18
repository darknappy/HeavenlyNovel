import { classifyDictionaryUrl, parseContentLength } from '../download';

describe('dictionary download helpers', () => {
  it('parses content-length headers', () => {
    expect(parseContentLength('12345')).toBe(12345);
    expect(parseContentLength(null)).toBeNull();
    expect(parseContentLength('')).toBeNull();
    expect(parseContentLength('abc')).toBeNull();
    expect(parseContentLength('-5')).toBeNull();
    expect(parseContentLength('0')).toBeNull();
  });

  it('classifies dictionary urls by extension', () => {
    expect(classifyDictionaryUrl('https://example.org/dict.zip')).toBe('zip');
    expect(classifyDictionaryUrl('https://example.org/Dict.ZIP?dl=1')).toBe(
      'zip',
    );
    expect(classifyDictionaryUrl('https://example.org/dict.tsv')).toBe('text');
    expect(classifyDictionaryUrl('https://example.org/dict.txt')).toBe('text');
    expect(classifyDictionaryUrl('https://example.org/dict.tar.bz2')).toBe(
      'unsupported',
    );
    expect(classifyDictionaryUrl('https://example.org/dict.dz')).toBe(
      'unsupported',
    );
    expect(classifyDictionaryUrl('not a url')).toBe('unsupported');
  });
});
