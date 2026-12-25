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

/** Place the chosen sounds around the build-up. */
export function playHorrorFx(
  ctx: Ctx,
  out: AudioNode,
  b: Buildup,
  sounds: ReadonlyArray<HorrorFxId>,
  samples: HorrorSamples,
): void {
  const on = (id: HorrorFxId) => sounds.includes(id);
  const T = b.hit - b.start;

  // a laugh half-way up the build-up, another after the baby's first cry
  if (on("laugh")) {
    play(ctx, out, samples.laugh, {
      t: b.start + 0.5 * T,
      max: 6,
      vel: 0.85,
      pan: -0.7,
      fadeIn: 0.2,
    });
    play(ctx, out, samples.laugh, {
      t: b.hit + 6.8,
      max: 6,
      vel: 0.9,
      pan: 0.5,
    });
  }
  // the scream tears through the end of the silence, just ahead of the hit
  if (on("scream"))
    play(ctx, out, samples.scream, {
      t: Math.max(0, b.hit - 1.6),
      max: 5,
      vel: 1.4,
      pan: 0,
    });
  // only after the silence: once the hit has rung out
  if (on("baby")) {
    play(ctx, out, samples.baby, {
      t: b.hit + 2.5,
      max: 4,
      vel: 0.7,
      pan: 0.25,
      fadeIn: 0.2,
    });
    play(ctx, out, samples.baby, {
      t: b.hit + 8,
      max: 4,
      vel: 0.3,
      pan: -0.7,
      fadeIn: 0.2,
    });
  }
}
