import { Vibration } from 'react-native';
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';

// Two long pulses: distinct from a message buzz, felt through a pocket or a
// dashboard mount. Android reads [wait, on, off, on]; iOS uses the gaps.
const ARRIVAL_PATTERN = [0, 450, 180, 450];
const HURRY_PATTERN = [0, 160, 120, 160];

let player: AudioPlayer | null = null;

function getPlayer(): AudioPlayer | null {
  if (player) {
    return player;
  }
  try {
    // A work alert: it has to sound with the ringer switch off, and it dips a
    // running navigator or music for a moment instead of stopping it.
    setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'duckOthers',
      allowsRecording: false,
      shouldPlayInBackground: false,
    }).catch(() => null);
    // Metro resolves bundled assets only through require().
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    player = createAudioPlayer(require('../../assets/sounds/new-order.m4a'));
  } catch {
    player = null;
  }
  return player;
}

/**
 * A new offer has to be noticed by a driver who is looking at the road.
 * The card alone was silent, so offers ran out unseen.
 */
export function alertNewOffer(): void {
  Vibration.vibrate(ARRIVAL_PATTERN);
  const sound = getPlayer();
  if (!sound) {
    return;
  }
  sound
    .seekTo(0)
    .then(() => sound.play())
    .catch(() => null);
}

/** A short nudge when the offer is about to go to another driver. */
export function alertOfferEnding(): void {
  Vibration.vibrate(HURRY_PATTERN);
}

export function stopOfferAlert(): void {
  Vibration.cancel();
}
