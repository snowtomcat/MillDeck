import { ref } from "vue";

const STORAGE_KEY = "dwccnc.buttonSound";

function readInitialPreference() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export const buttonSoundEnabled = ref(readInitialPreference());

let audioContext: AudioContext | null = null;

function playClick() {
  const context = audioContext ??= new AudioContext({ latencyHint: "interactive" });

  const play = () => {
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(620, now);
    oscillator.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    gain.gain.setValueAtTime(0.396, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.04);
  };

  if (context.state === "suspended") {
    void context.resume().then(play);
  } else {
    play();
  }
}

export function playButtonFeedback(event: Event) {
  const target = event.target;
  if (!buttonSoundEnabled.value || !(target instanceof Element) || !target.closest("button:not(:disabled)")) return;
  playClick();
}

export function toggleButtonSound() {
  buttonSoundEnabled.value = !buttonSoundEnabled.value;
  try {
    window.localStorage.setItem(STORAGE_KEY, buttonSoundEnabled.value ? "on" : "off");
  } catch {
    // Sound still works for the current session when persistent storage is unavailable.
  }
}
