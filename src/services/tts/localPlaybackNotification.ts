import type {
  PlaybackControlName,
  PlaybackNotificationEventName,
  PlaybackNotificationInfo,
} from 'react-native-audio-api';

export interface LocalPlaybackNotificationInfo {
  title?: string;
  artist?: string;
  artwork?: string;
  state: 'playing' | 'paused';
  speed?: number;
}

export interface LocalPlaybackControls {
  play(): void;
  pause(): void;
  stop(): void;
  next(): void;
  previous(): void;
}

interface PlaybackNotificationManagerLike {
  show(info: PlaybackNotificationInfo): Promise<void>;
  hide(): Promise<void>;
  enableControl(control: PlaybackControlName, enabled: boolean): Promise<void>;
  addEventListener(
    eventName: PlaybackNotificationEventName,
    callback: () => void,
  ): { remove(): void } | undefined;
}

let managerModule: PlaybackNotificationManagerLike | null | undefined;

const getManager = (): PlaybackNotificationManagerLike | null => {
  if (managerModule !== undefined) {
    return managerModule;
  }
  try {
    const api = require('react-native-audio-api') as {
      PlaybackNotificationManager?: PlaybackNotificationManagerLike;
    };
    managerModule = api.PlaybackNotificationManager ?? null;
  } catch {
    managerModule = null;
  }
  return managerModule;
};

const CONTROLS: PlaybackControlName[] = [
  'play',
  'pause',
  'stop',
  'nextTrack',
  'previousTrack',
];

// Android keeps a single media notification per app. Sessions come and go (the
// reader, the settings preview, a provider switch), so this module owns that
// notification and serializes every call. Without the ownership check, a hide
// queued by the old session could run after the new one's show and remove it.
let chain: Promise<void> = Promise.resolve();
let activeOwner: object | null = null;
let activeControls: LocalPlaybackControls | null = null;
let visible = false;
let controlsEnabled = false;
let subscriptions: { remove(): void }[] = [];

const enqueue = (task: () => Promise<void>) => {
  chain = chain.then(task, task).catch(() => undefined);
};

const removeListeners = () => {
  subscriptions.forEach(subscription => subscription.remove());
  subscriptions = [];
};

const addListeners = (manager: PlaybackNotificationManagerLike) => {
  if (subscriptions.length > 0) {
    return;
  }
  const listen = (
    event: PlaybackNotificationEventName,
    action: keyof LocalPlaybackControls,
  ) => {
    const subscription = manager.addEventListener(event, () => {
      activeControls?.[action]();
    });
    if (subscription) {
      subscriptions.push(subscription);
    }
  };
  listen('playbackNotificationPlay', 'play');
  listen('playbackNotificationPause', 'pause');
  listen('playbackNotificationStop', 'stop');
  listen('playbackNotificationNextTrack', 'next');
  listen('playbackNotificationPreviousTrack', 'previous');
  listen('playbackNotificationDismissed', 'stop');
};

/**
 * Keeps a media playback notification (and its foreground service) alive while
 * a local engine is speaking, so Android does not suspend the JS pump that
 * feeds the audio context when the app leaves the foreground.
 */
export const createLocalPlaybackNotification = (
  controls: LocalPlaybackControls,
) => {
  const owner = {};
  let requested = false;

  const show = (info: LocalPlaybackNotificationInfo) => {
    requested = true;
    activeOwner = owner;
    activeControls = controls;
    enqueue(async () => {
      if (!requested || activeOwner !== owner) {
        return;
      }
      const manager = getManager();
      if (!manager) {
        return;
      }
      await manager.show({
        title: info.title,
        artist: info.artist,
        artwork: info.artwork,
        speed: info.speed,
        state: info.state,
      });
      visible = true;
      if (!requested || activeOwner !== owner) {
        // Another session took over while the notification was being created.
        return;
      }
      if (!controlsEnabled) {
        for (const control of CONTROLS) {
          await manager.enableControl(control, true);
        }
        controlsEnabled = true;
      }
      addListeners(manager);
    });
  };

  return {
    show,
    update(info: LocalPlaybackNotificationInfo) {
      if (requested && activeOwner === owner) {
        show(info);
      }
    },
    hide() {
      requested = false;
      if (activeOwner !== owner) {
        return;
      }
      activeOwner = null;
      activeControls = null;
      enqueue(async () => {
        if (activeOwner !== null) {
          // A new session claimed the notification while this hide was queued.
          return;
        }
        const manager = getManager();
        if (manager && visible) {
          await manager.hide();
        }
        visible = false;
        controlsEnabled = false;
        removeListeners();
      });
    },
  };
};
