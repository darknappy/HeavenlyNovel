import {
  base64ToBytes,
  bytesToBase64,
  concatPcm16,
  floatToPcm16,
  hashText,
  pcm16ToFloat,
  scopeFolder,
} from '../chapterCache';

describe('speech cache encoding', () => {
  it('round-trips bytes of every padding length', () => {
    for (let length = 0; length < 8; length += 1) {
      const bytes = Uint8Array.from({ length }, (_, index) => index * 37);
      expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(
        Array.from(bytes),
      );
    }
  });

  it('round-trips a longer payload without losing bytes', () => {
    const bytes = Uint8Array.from(
      { length: 1025 },
      (_, index) => (index * 131) & 0xff,
    );
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(
      Array.from(bytes),
    );
  });

  it('converts float samples to 16-bit PCM and back', () => {
    const audio = Float32Array.from([-1, -0.5, 0, 0.25, 1]);
    const pcm = floatToPcm16(audio);
    const back = pcm16ToFloat(pcm);

    expect(Array.from(pcm)).toEqual([-32768, -16384, 0, 8192, 32767]);
    back.forEach((sample, index) => {
      expect(sample).toBeCloseTo(audio[index]!, 4);
    });
  });

  it('clamps samples outside the valid range', () => {
    const pcm = floatToPcm16(Float32Array.from([-2, 2]));
    expect(Array.from(pcm)).toEqual([-32768, 32767]);
  });

  it('concatenates PCM chunks in order', () => {
    const joined = concatPcm16([
      Int16Array.from([1, 2]),
      Int16Array.from([]),
      Int16Array.from([3]),
    ]);
    expect(Array.from(joined)).toEqual([1, 2, 3]);
  });

  it('hashes text deterministically and distinguishes paragraphs', () => {
    expect(hashText('same paragraph')).toBe(hashText('same paragraph'));
    expect(hashText('same paragraph')).not.toBe(hashText('same paragraph.'));
    expect(hashText('')).toMatch(/^[0-9a-f]+-0$/);
  });

  it('separates cached audio by engine, voice, speed and quality', () => {
    expect(
      scopeFolder({
        engine: 'kokoro',
        sampleRate: 24000,
        voice: 'af/heart',
        speed: 1.25,
      }),
    ).toBe('kokoro-24000/af_heart_s1.25');

    expect(
      scopeFolder({
        engine: 'supertonic',
        sampleRate: 22050,
        voice: 'F1',
        speed: 1,
        steps: 4,
      }),
    ).toBe('supertonic-22050/F1_s1.00_q4');
  });

  it('includes the language and text revision only when they are set', () => {
    expect(
      scopeFolder({
        engine: 'supertonic',
        sampleRate: 44100,
        voice: 'M1',
        speed: 1.05,
        steps: 10,
        language: 'es',
        textVersion: 'es1',
      }),
    ).toBe('supertonic-44100/M1_s1.05_q10_les_ves1');
  });
});
