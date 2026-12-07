import {
  MIN_LEAD_SECONDS,
  RTF_PESSIMISM,
  SAFETY_MARGIN_SECONDS,
  hasEnoughLead,
  requiredLeadSeconds,
} from '../prebufferPolicy';

describe('prebuffer policy', () => {
  it('asks for nothing when there is nothing left to play', () => {
    expect(requiredLeadSeconds(0, 2)).toBe(0);
    expect(requiredLeadSeconds(-5, 2)).toBe(0);
  });

  it('keeps the minimum lead when synthesis is real time or faster', () => {
    expect(requiredLeadSeconds(600, 0)).toBe(MIN_LEAD_SECONDS);
    expect(requiredLeadSeconds(600, 0.8)).toBe(MIN_LEAD_SECONDS);
  });

  it('grows with the fraction the playhead would catch up', () => {
    const total = 600;
    const rtf = 2;
    const expected =
      total * (1 - 1 / (rtf * RTF_PESSIMISM)) + SAFETY_MARGIN_SECONDS;

    expect(requiredLeadSeconds(total, rtf)).toBeCloseTo(expected, 5);
  });

  it('never asks for more audio than what is still ahead', () => {
    expect(requiredLeadSeconds(10, 5)).toBe(10);
    expect(requiredLeadSeconds(1, 5)).toBe(1);
  });

  it('opens the gate only once the lead is ready', () => {
    const total = 600;
    const rtf = 2;
    const required = requiredLeadSeconds(total, rtf);

    expect(hasEnoughLead(0, total, rtf)).toBe(false);
    expect(hasEnoughLead(required - 0.01, total, rtf)).toBe(false);
    expect(hasEnoughLead(required, total, rtf)).toBe(true);
    expect(hasEnoughLead(total, total, rtf)).toBe(true);
  });
});
