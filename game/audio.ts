import recordings from "../assets/footsteps.mp3";
import type { PlaySound, Surface } from "./footsteps.ts";

// Six alternating left/right takes per surface, padded to 600 ms each.
const surfaces: Surface[] = ["grass", "gravel", "rock", "snow", "metal"];
const slot = 0.6;
let context: AudioContext | undefined;
let samples: AudioBuffer | undefined;
let loading = false;
let side = 0;
const playing = new Set<AudioBufferSourceNode>();

// Start the context inside the user's play gesture. Never queue contacts
// during decoding or when the browser has suspended audio.
export async function resumeAudio() {
  if (typeof AudioContext === "undefined") return;
  try {
    const audio = (context ??= new AudioContext());
    await audio.resume();
    if (samples || loading) return;
    loading = true;
    try {
      const response = await fetch(recordings);
      if (!response.ok) throw Error(response.statusText);
      samples = await audio.decodeAudioData(await response.arrayBuffer());
    } finally {
      loading = false;
    }
  } catch (error) {
    console.warn("Footstep audio unavailable", error);
  }
}

export function silenceSteps() {
  for (const source of playing) source.stop();
  playing.clear();
}

export const footstep: PlaySound = (surface, action, strength) => {
  if (!samples || context?.state !== "running") return;
  const source = context.createBufferSource();
  const gain = context.createGain();
  const pan = context.createStereoPanner();
  const take = 2 * Math.floor(Math.random() * 3) + side;
  const offset = (surfaces.indexOf(surface) * 6 + take) * slot;
  const rate =
    action === "slide"
      ? 0.7
      : action === "land"
        ? 0.84
        : action === "climb"
          ? 1.08
          : 1;
  source.buffer = samples;
  source.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
  gain.gain.value = strength * (0.92 + Math.random() * 0.12);
  pan.pan.value =
    action === "land" || action === "slide" ? 0 : side ? 0.09 : -0.09;
  side = 1 - side;
  source.connect(gain).connect(pan).connect(context.destination);
  source.onended = () => playing.delete(source);
  playing.add(source);
  source.start(0, offset, slot);
};
