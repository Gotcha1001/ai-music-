// lib/soundtrackHorrorFx.ts
// Scene sounds for the horror climax: footsteps, a creaking door, a slam, fire and a
// crying baby. All synthesized, so they are part of the rendered file and need no samples.
import { clamp, lerp, midiToHz, type Rng } from "@/lib/soundtrackMath";
import type { Buildup } from "@/lib/soundtrackBuildups";
import {
  filterNode,
  gainNode,
  noiseSource,
  oscNode,
  panNode,
  percussiveEnv,
  sweepParam,
  type Ctx,
} from "@/lib/soundtrackSynth";
import type { HorrorFxId } from "@/lib/soundtrackTypes";

/** A short filtered noise hit. */
function burst(
  ctx: Ctx,
  out: AudioNode,
  o: {
    t: number;
    dur: number;
    hz: number;
    vel: number;
    pan: number;
    type?: BiquadFilterType;
  },
  rng: Rng,
) {
  const g = gainNode(ctx, 0);
  percussiveEnv(g.gain, o.t, o.vel, o.dur, 0.001);
  noiseSource(ctx, "white", o.t, o.dur + 0.05, rng)
    .connect(filterNode(ctx, o.type ?? "lowpass", o.hz, 1.2))
    .connect(g)
    .connect(panNode(ctx, o.pan))
    .connect(out);
}

/** A falling sine thump. */
function thump(
  ctx: Ctx,
  out: AudioNode,
  t: number,
  hz: number,
  vel: number,
  dur: number,
) {
  const g = gainNode(ctx, 0);
  percussiveEnv(g.gain, t, vel, dur, 0.003);
  const o = oscNode(ctx, "sine", hz);
  o.frequency.setValueAtTime(hz, t);
  o.frequency.exponentialRampToValueAtTime(hz * 0.45, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** A heel, then the sole scuffing on a wooden floor. `near` 0..1. */
function footstep(
  ctx: Ctx,
  out: AudioNode,
  t: number,
  near: number,
  pan: number,
  rng: Rng,
) {
  const vel = lerp(0.25, 1, near);
  thump(ctx, out, t, 110, vel * 0.8, 0.14);
  burst(ctx, out, { t, dur: 0.1, hz: lerp(350, 1500, near), vel, pan }, rng);
  burst(
    ctx,
    out,
    { t: t + 0.11, dur: 0.09, hz: 900, vel: vel * 0.25, pan, type: "bandpass" },
    rng,
  );
}

/** A hinge that sticks and slips: an uneven pulse train ringing through wood. */
function creak(
  ctx: Ctx,
  out: AudioNode,
  t: number,
  dur: number,
  vel: number,
  pan: number,
  rng: Rng,
) {
  const o = oscNode(ctx, "sawtooth", 30);
  let hz = rng.range(22, 40);
  o.frequency.setValueAtTime(hz, t);
  for (let x = t + 0.12; x < t + dur; x += rng.range(0.08, 0.22)) {
    hz = clamp(hz * rng.range(0.65, 1.6), 14, 95);
    o.frequency.linearRampToValueAtTime(hz, x);
  }
  const g = gainNode(ctx, 0);
  sweepParam(g.gain, t, dur, (x) => vel * Math.min(1, x * 6, (1 - x) * 8), 128);
  for (const f of [640, 1450, 2700])
    o.connect(filterNode(ctx, "bandpass", f, 14)).connect(g);
  g.connect(panNode(ctx, pan)).connect(out);
  o.start(t);
  o.stop(t + dur);
}

/** A heavy door slamming: the wood, the frame and the latch. */
function slam(ctx: Ctx, out: AudioNode, t: number, vel: number, rng: Rng) {
  thump(ctx, out, t, 130, vel, 0.5);
  burst(ctx, out, { t, dur: 0.35, hz: 1100, vel, pan: 0 }, rng);
  burst(
    ctx,
    out,
    {
      t: t + 0.045,
      dur: 0.05,
      hz: 2600,
      vel: vel * 0.6,
      pan: 0.2,
      type: "bandpass",
    },
    rng,
  );
  burst(
    ctx,
    out,
    { t: t + 0.13, dur: 0.2, hz: 450, vel: vel * 0.35, pan: -0.2 },
    rng,
  );
}

/** Fire: a low roar with random crackles and pops. `shape` is its loudness over time. */
function fire(
  ctx: Ctx,
  out: AudioNode,
  t: number,
  dur: number,
  shape: (x: number) => number,
  rng: Rng,
) {
  if (dur < 0.5) return;
  for (const side of [-0.7, 0.7]) {
    const g = gainNode(ctx, 0);
    sweepParam(g.gain, t, dur, (x) => 0.7 * shape(x), 256);
    noiseSource(ctx, "white", t, dur, rng)
      .connect(filterNode(ctx, "lowpass", 420, 0.7))
      .connect(g)
      .connect(panNode(ctx, side))
      .connect(out);
  }
  for (let x = t; x < t + dur; x += rng.range(0.02, 0.16)) {
    const vel = shape((x - t) / dur) * Math.pow(rng.range(0.15, 1), 2);
    if (vel < 0.01) continue;
    burst(
      ctx,
      out,
      {
        t: x,
        dur: rng.range(0.004, 0.03),
        hz: rng.range(1200, 6000),
        vel,
        pan: rng.range(-0.8, 0.8),
        type: "bandpass",
      },
      rng,
    );
  }
}

/** A baby crying: "waah" bursts with a wobbling pitch through small vowel formants. */
function cry(
  ctx: Ctx,
  out: AudioNode,
  t: number,
  dur: number,
  vel: number,
  pan: number,
  rng: Rng,
) {
  const bus = panNode(ctx, pan);
  bus.connect(out);
  let x = t;
  while (x < t + dur - 0.3) {
    const len = Math.min(rng.range(0.55, 1.15), t + dur - x);
    const f0 = midiToHz(rng.range(68, 72));
    const o = oscNode(ctx, "sawtooth", f0);
    sweepParam(
      o.frequency,
      x,
      len,
      (p) =>
        f0 *
        (0.85 + 0.3 * Math.sin(Math.PI * Math.min(1, p * 1.2))) *
        (1 + 0.025 * Math.sin(p * len * 40)),
      96,
    );
    const g = gainNode(ctx, 0);
    sweepParam(
      g.gain,
      x,
      len,
      (p) => vel * Math.min(1, p * 9, (1 - p) * 4),
      64,
    );
    for (const [hz, q, amp] of [
      [1050, 5, 1],
      [2900, 8, 0.6],
      [4100, 9, 0.25],
    ])
      o.connect(filterNode(ctx, "bandpass", hz, q))
        .connect(gainNode(ctx, amp))
        .connect(g);
    g.connect(bus);
    o.start(x);
    o.stop(x + len);
    x += len + rng.range(0.15, 0.4); // the gasp for breath
  }
}

/** Place the chosen sounds around the build-up. */
export function playHorrorFx(
  ctx: Ctx,
  out: AudioNode,
  b: Buildup,
  beat: number,
  sounds: ReadonlyArray<HorrorFxId>,
  rng: Rng,
): void {
  const on = (id: HorrorFxId) => sounds.includes(id);
  const T = b.hit - b.start;
  const vac0 = b.hit - b.vacuumBeats * beat;

  // footsteps come closer and faster, then stop dead at the vacuum
  if (on("footsteps")) {
    const from = b.start + 0.15 * T;
    let side = 1;
    for (let t = from; t < vac0 - 0.2; ) {
      const near = clamp((t - from) / Math.max(1, vac0 - from), 0, 1);
      footstep(ctx, out, t, near, side * lerp(0.8, 0.2, near), rng);
      side = -side;
      t += lerp(1.15, 0.36, near) * rng.range(0.93, 1.07);
    }
  }
  if (on("door")) {
    creak(ctx, out, b.start + 0.1 * T, 2.8, 0.35, -0.6, rng);
    creak(ctx, out, Math.max(b.start, vac0 - 3.6), 3.4, 0.8, 0.4, rng);
    slam(ctx, out, b.hit, 1, rng);
    slam(ctx, out, b.hit + 4 * beat, 0.4, rng);
  }
  if (on("fire")) {
    const from = b.start + 0.35 * T;
    fire(ctx, out, from, vac0 - from, (x) => x * x, rng);
    // it bursts back on the hit and burns down
    fire(ctx, out, b.hit, 14, (x) => Math.pow(1 - x, 1.6), rng);
  }
  if (on("baby")) {
    // only after the silence: once the hit has rung out, then again, further away
    cry(ctx, out, b.hit + 2.5, 4, 1.6, 0.25, rng);
    cry(ctx, out, b.hit + 9, 3.5, 0.7, -0.7, rng);
  }
}
