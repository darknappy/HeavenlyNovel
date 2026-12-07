/**
 * How much audio must already be generated before playback may start, so that
 * it never has to stop and wait for the synthesizer again.
 *
 * `rtf` is the real-time factor of the synthesizer: seconds spent synthesizing
 * per second of audio produced. With rtf > 1 the playhead catches up with the
 * generated audio at a rate of (1 - 1 / rtf) seconds per second, so the audio
 * that has to be ready before starting is the fraction (1 - 1 / rtf) of what is
 * still ahead. With rtf <= 1 a short fixed lead is enough.
 */

/** Lead kept even when the synthesizer is faster than real time. */
export const MIN_LEAD_SECONDS = 6;
/** Extra seconds on top of the computed lead. */
export const SAFETY_MARGIN_SECONDS = 4;
/** Phones slow down as they heat up, so the measured rtf is inflated. */
export const RTF_PESSIMISM = 1.15;

/**
 * Seconds of audio that must be ready to start without stalling.
 * Never more than `totalAheadSeconds`, so it can always be reached.
 */
export const requiredLeadSeconds = (
  totalAheadSeconds: number,
  rtf: number,
): number => {
  if (totalAheadSeconds <= 0) {
    return 0;
  }
  const effectiveRtf = Math.max(rtf * RTF_PESSIMISM, 1);
  const fraction = 1 - 1 / effectiveRtf;
  const lead = totalAheadSeconds * fraction + SAFETY_MARGIN_SECONDS;
  return Math.min(totalAheadSeconds, Math.max(MIN_LEAD_SECONDS, lead));
};

/**
 * @param readyAheadSeconds Generated audio from the playhead, without gaps.
 * @param totalAheadSeconds Everything still to play (generated or estimated).
 * @param rtf Measured real-time factor; 0 when nothing was measured yet.
 */
export const hasEnoughLead = (
  readyAheadSeconds: number,
  totalAheadSeconds: number,
  rtf: number,
): boolean =>
  readyAheadSeconds > 0 &&
  readyAheadSeconds + 1e-6 >= requiredLeadSeconds(totalAheadSeconds, rtf);
