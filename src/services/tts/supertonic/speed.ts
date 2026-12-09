/**
 * The Supertonic reference voice is a touch faster than the neutral rate.
 * The model only accepts 0.8–1.2, so the player scales the remaining slider
 * range with its playback rate instead of clamping the request.
 */
export const SUPERTONIC_BASE_SPEED = 1.05;
export const SUPERTONIC_MIN_SPEED = 0.8;
export const SUPERTONIC_MAX_SPEED = 1.2;

/** Speed passed to the model for a reader slider value. */
export const resolveSupertonicSpeed = (rate?: number): number => {
  const requested = rate && rate > 0 ? rate : 1;
  return Math.min(
    SUPERTONIC_MAX_SPEED,
    Math.max(SUPERTONIC_MIN_SPEED, requested * SUPERTONIC_BASE_SPEED),
  );
};

/**
 * Extra rate the player applies on top of the model speed. It is 1 while the
 * slider fits the model range and grows (or shrinks) beyond it.
 */
export const resolveSupertonicPlaybackRate = (rate?: number): number => {
  const requested = rate && rate > 0 ? rate : 1;
  return (
    requested / (resolveSupertonicSpeed(requested) / SUPERTONIC_BASE_SPEED)
  );
};
