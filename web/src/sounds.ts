/** Call sounds, generated with Web Audio so there are no sound files to load. */

/** ringtone: someone is calling you. ringback: what you hear while the other side rings. */
export type Sound = "ringtone" | "ringback";

interface Note {
  frequency: number;
  start: number;
  duration: number;
  /** true: fades out like a bell. false: steady, like a phone line. */
  bell: boolean;
}

interface Pattern {
  /** Length of one repeat in seconds, pause included. */
  length: number;
  volume: number;
  notes: Note[];
}

const chime = (start: number): Note[] =>
  [659.25, 830.61, 987.77, 1318.51].map((frequency, i) => ({ frequency, start: start + i * 0.14, duration: 0.9, bell: true }));

const PATTERNS: Record<Sound, Pattern> = {
  ringtone: { length: 3.4, volume: 0.22, notes: [...chime(0), ...chime(0.8)] },
  // European ringing tone: 425 Hz, 1 s on, 4 s off
  ringback: { length: 5, volume: 0.1, notes: [{ frequency: 425, start: 0, duration: 1, bell: false }] }
};

/** One repeat of the sound as samples between -1 and 1. */
export function renderSound(sound: Sound, sampleRate: number): Float32Array<ArrayBuffer> {
  const { length, volume, notes } = PATTERNS[sound];
  const samples = new Float32Array(Math.round(length * sampleRate));
  for (const note of notes) {
    const first = Math.round(note.start * sampleRate);
    const count = Math.round(note.duration * sampleRate);
    for (let i = 0; i < count && first + i < samples.length; i++) {
      const t = i / sampleRate;
      // Short fades at both ends, so it never clicks
      const edges = Math.min(1, t / 0.01, (note.duration - t) / 0.03);
      const level = edges * (note.bell ? Math.exp(-5 * t) : 1);
      samples[first + i] = (samples[first + i] ?? 0) + Math.sin(2 * Math.PI * note.frequency * t) * level * volume;
    }
  }
  return samples;
}

let context: AudioContext | null = null;
let playing: { sound: Sound; source: AudioBufferSourceNode; gain: GainNode } | null = null;

/** Loop a sound, or stop with null. Asking for the sound that is already playing changes nothing. */
export function playSound(sound: Sound | null): void {
  if (playing?.sound === sound) return;

  if (playing && context) {
    playing.gain.gain.setTargetAtTime(0, context.currentTime, 0.02);
    playing.source.stop(context.currentTime + 0.15);
    // Was never audible (audio still blocked): don't let it blip once audio turns on
    if (context.state !== "running") playing.source.disconnect();
  }
  playing = null;
  if (!sound || typeof AudioContext === "undefined") return;

  context ??= new AudioContext();
  // Browsers keep audio off until the page has been clicked once; see unlockSounds
  void context.resume().catch(() => {});

  const buffer = context.createBuffer(1, Math.round(PATTERNS[sound].length * context.sampleRate), context.sampleRate);
  buffer.copyToChannel(renderSound(sound, context.sampleRate), 0);
  // A looping buffer keeps its rhythm in a background tab, where timers are slowed down
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const gain = context.createGain();
  source.connect(gain).connect(context.destination);
  source.start();
  playing = { sound, source, gain };
}

/** Turn audio on at the first click or key press, so a later incoming call can ring. */
export function unlockSounds(): void {
  const unlock = () => {
    context ??= new AudioContext();
    void context.resume().catch(() => {});
  };
  addEventListener("pointerdown", unlock, { once: true });
  addEventListener("keydown", unlock, { once: true });
}
