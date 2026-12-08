interface BackgroundTimerNative {
  sleep?(milliseconds: number): Promise<void>;
  setPlaybackActive?(active: boolean): Promise<void>;
}

let nativeModule: BackgroundTimerNative | null | undefined;

const getNativeModule = (): BackgroundTimerNative | null => {
  if (nativeModule !== undefined) {
    return nativeModule;
  }
  try {
    const loaded = require('@modules/native-background-tasks') as
      | BackgroundTimerNative
      | { default?: BackgroundTimerNative };
    nativeModule =
      'default' in loaded
        ? loaded.default ?? null
        : (loaded as BackgroundTimerNative);
  } catch {
    nativeModule = null;
  }
  return nativeModule;
};

const fallbackSleep = (milliseconds: number) =>
  new Promise<void>(resolve => setTimeout(resolve, milliseconds));

/**
 * Waits on a native handler while the app is not in the foreground.
 *
 * React Native pauses `setTimeout` and `setInterval` when the activity is
 * paused (`JavaTimerManager.onHostPause`), so the local TTS pump would run out
 * of scheduled audio behind the playback foreground service. The native timer
 * keeps resolving, and the playback wake lock keeps the CPU awake so it fires
 * with the screen off.
 */
export const sleepFor = (milliseconds: number): Promise<void> => {
  const duration = Number.isFinite(milliseconds)
    ? Math.max(0, Math.round(milliseconds))
    : 0;
  const native = getNativeModule();
  if (native?.sleep) {
    return native.sleep(duration).catch(() => fallbackSleep(duration));
  }
  return fallbackSleep(duration);
};

export const setPlaybackKeepAwake = (active: boolean) => {
  const native = getNativeModule();
  if (!native?.setPlaybackActive) {
    return;
  }
  void native.setPlaybackActive(active).catch(() => undefined);
};
