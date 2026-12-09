import {
  resolveSupertonicPlaybackRate,
  resolveSupertonicSpeed,
} from '../supertonic/speed';

describe('Supertonic speed mapping', () => {
  it('passes the slider rate to the model inside its supported range', () => {
    expect(resolveSupertonicSpeed(1)).toBeCloseTo(1.05);
    expect(resolveSupertonicPlaybackRate(1)).toBeCloseTo(1);
    expect(resolveSupertonicSpeed(1.1)).toBeCloseTo(1.155);
    expect(resolveSupertonicPlaybackRate(1.1)).toBeCloseTo(1);
  });

  it('keeps responding to the slider beyond the model range', () => {
    expect(resolveSupertonicSpeed(0.5)).toBe(0.8);
    expect(resolveSupertonicPlaybackRate(0.5)).toBeCloseTo(0.65625);
    expect(resolveSupertonicSpeed(2)).toBe(1.2);
    expect(resolveSupertonicPlaybackRate(2)).toBeCloseTo(1.75);
    expect(resolveSupertonicSpeed(5)).toBe(1.2);
    expect(resolveSupertonicPlaybackRate(5)).toBeCloseTo(4.375);
  });

  it('falls back to the natural speed for missing or invalid rates', () => {
    expect(resolveSupertonicSpeed(undefined)).toBeCloseTo(1.05);
    expect(resolveSupertonicSpeed(0)).toBeCloseTo(1.05);
    expect(resolveSupertonicPlaybackRate(undefined)).toBeCloseTo(1);
    expect(resolveSupertonicPlaybackRate(-1)).toBeCloseTo(1);
  });
});
