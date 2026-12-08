/**
 * Native speech preferences applied to every queued paragraph.
 *
 * @see {@linkcode TtsSession.updateSettings}
 */
export interface TtsSettings {
  /**
   * Android only: engine package name from {@linkcode TtsFactory.getEngines},
   * or the system default when absent. Ignored on iOS.
   */
  engineName?: string;
  /** Platform voice identifier, or the platform default when absent. */
  voiceIdentifier?: string;
  /** Speech-rate multiplier selected by the reader. */
  rate: number;
  /** Voice-pitch multiplier selected by the reader. */
  pitch: number;
  /** Supertonic only: number of flow-matching denoising steps (quality). */
  supertonicSteps?: number;
  /**
   * Kokoro only: generate the chapter to disk before playing. When off, Kokoro
   * streams audio as it is synthesized, which starts much sooner.
   */
  kokoroPrecache?: boolean;
}
