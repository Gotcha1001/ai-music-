// lib/soundtrackHorrorFx.ts
// Scene sounds for the horror climax: your recordings in public/sounds.
import type { Buildup } from "@/lib/soundtrackBuildups";
import { gainNode, panNode, type Ctx } from "@/lib/soundtrackSynth";
import type { HorrorFxId } from "@/lib/soundtrackTypes";

/* ---- your recordings in public/sounds ---- */

const SAMPLE_FILES = ["baby", "laugh", "scream"] as const;
type SampleName = (typeof SAMPLE_FILES)[number];

export interface Sample {
  buffer: AudioBuffer;
  /** Where the sound really starts (leading silence skipped), in seconds. */
  offset: number;
  /** Gain that brings the file's loudest point to full scale. */
  norm: number;
}
export type HorrorSamples = Partial<Record<SampleName, Sample>>;

/** Fetch and decode the recordings. A missing file is skipped with a console warning. */
export async function loadHorrorSamples(ctx: Ctx): Promise<HorrorSamples> {
  const out: HorrorSamples = {};
  await Promise.all(
    SAMPLE_FILES.map(async (name) => {
      try {
        const res = await fetch(`/sounds/${name}.mp3`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        const data = buffer.getChannelData(0);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v));
        const first = data.findIndex((v) => Math.abs(v) > peak * 0.03);
        out[name] = {
          buffer,
          offset: Math.max(0, first) / buffer.sampleRate,
          norm: 1 / Math.max(0.05, peak),
        };
      } catch (err) {
        console.warn(`Could not load /sounds/${name}.mp3:`, err);
      }
    }),
  );
  return out;
}

/** Play a recording with soft edges, for at most `max` seconds. */
function play(
  ctx: Ctx,
  out: AudioNode,
  s: Sample | undefined,
  o: {
    t: number;
    max: number;
    vel: number;
    pan: number;
    fadeIn?: number;
    loop?: boolean;
    slowTo?: number;
  },
) {
  if (!s || o.max < 0.2) return;
  const src = ctx.createBufferSource();
  src.buffer = s.buffer;
  src.loop = o.loop === true;
  src.loopStart = s.offset;
  src.loopEnd = s.buffer.duration;
  const length = s.buffer.duration - s.offset;
  const dur = o.loop ? o.max : Math.min(o.max, length);
  // a music box running down: the speed (and pitch) sags towards the end
  if (o.slowTo) {
    src.playbackRate.setValueAtTime(1, o.t);
    src.playbackRate.linearRampToValueAtTime(o.slowTo, o.t + dur);
  }
  const level = o.vel * s.norm;
  const fadeIn = Math.min(o.fadeIn ?? 0.02, dur * 0.8);
  const g = gainNode(ctx, 0);
  g.gain.setValueAtTime(0, o.t);
  g.gain.linearRampToValueAtTime(level, o.t + fadeIn);
  g.gain.setValueAtTime(
    level,
    o.t + Math.max(fadeIn, dur - Math.min(0.8, dur * 0.2)),
  );
  g.gain.linearRampToValueAtTime(0, o.t + dur);
  src.connect(g).connect(panNode(ctx, o.pan)).connect(out);
  src.start(o.t, s.offset);
  src.stop(o.t + dur);
}

/* The laugh's echo and reverb. Raise these for more of each. */
const SCREAM_DRY = 0.65;
const SCREAM_DELAY = 0.38; // seconds between repeats
const SCREAM_FEEDBACK = 0.5; // 0..0.8: how many repeats
const SCREAM_ECHO = 0.55;
const SCREAM_REVERB = 0.9;

/** An input that sends what it gets through a darkening delay and a big hall. */
function haunted(ctx: Ctx, out: AudioNode): AudioNode {
  const input = gainNode(ctx, 1);
  input.connect(gainNode(ctx, SCREAM_DRY)).connect(out);

  const delay = ctx.createDelay(1);
  delay.delayTime.value = SCREAM_DELAY;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2600;
  input.connect(delay).connect(tone);
  tone.connect(gainNode(ctx, SCREAM_FEEDBACK)).connect(delay);
  tone.connect(gainNode(ctx, SCREAM_ECHO)).connect(out);

  // the hall: 3.5 s of decaying noise (seeded, so every render sounds the same)
  const length = Math.floor(ctx.sampleRate * 3.5);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = 1;
  for (let c = 0; c < 2; c++) {
    const data = impulse.getChannelData(c);
    for (let i = 0; i < length; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = ((seed / 2147483647) * 2 - 1) * Math.pow(1 - i / length, 3);
    }
  }
  const hall = ctx.createConvolver();
  hall.buffer = impulse;
  const wet = gainNode(ctx, SCREAM_REVERB);
  input.connect(hall);
  tone.connect(hall); // the echoes ring in the hall too
  hall.connect(wet).connect(out);
  return input;
}

/** One clock tick: a dry click with a tiny wooden ring. Every other one is the lower "tock". */
function clockTick(ctx: Ctx, out: AudioNode, t: number, tock: boolean): void {
  const hz = tock ? 1700 : 2500;
  for (const [ratio, level, len] of [
    [1, 0.5, 0.05],
    [2.76, 0.25, 0.015],
    [0.34, 0.3, 0.03],
  ]) {
    const g = gainNode(ctx, 0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    const o = ctx.createOscillator();
    o.frequency.value = hz * ratio;
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + len + 0.01);
  }
}

/** Place the chosen sounds around the build-up. */
export function playHorrorFx(
  ctx: Ctx,
  out: AudioNode,
  b: Buildup,
  sounds: ReadonlyArray<HorrorFxId>,
  samples: HorrorSamples,
  beat: number,
  until: number,
): void {
  const on = (id: HorrorFxId) => sounds.includes(id);
  const T = b.hit - b.start;

  // a laugh half-way up the build-up, another after the baby's first cry
  if (on("laugh")) {
    play(ctx, haunted(ctx, out), samples.laugh, {
      t: b.start + 0.5 * T,
      max: 6,
      vel: 0.65,
      pan: -0.7,
      fadeIn: 0.2,
    });
    play(ctx, haunted(ctx, out), samples.laugh, {
      t: b.hit + 6.8,
      max: 6,
      vel: 0.7,
      pan: 0.5,
    });
  }
  // the scream tears through the end of the silence, just ahead of the hit
  if (on("scream"))
    play(ctx, haunted(ctx, out), samples.scream, {
      t: Math.max(0, b.hit - 1.6),
      max: 5,
      vel: 1.4,
      pan: 0,
    });
  // a clock starts half way through the silence and keeps the beat to the end
  if (on("clock")) {
    const half = (b.hit - (b.vacuumBeats * beat) / 2) / beat;
    // counted from the start of the piece, the same grid the drums play on
    for (let k = Math.ceil(half - 1e-6); k * beat < until; k++)
      clockTick(ctx, out, k * beat, k % 2 === 1);
  }
  // only after the silence: once the hit has rung out
  if (on("baby")) {
    play(ctx, out, samples.baby, {
      t: b.hit + 2.5,
      max: 4,
      vel: 0.52,
      pan: 0.25,
      fadeIn: 0.2,
    });
    play(ctx, out, samples.baby, {
      t: b.hit + 8,
      max: 4,
      vel: 0.22,
      pan: -0.7,
      fadeIn: 0.2,
    });
  }
}
