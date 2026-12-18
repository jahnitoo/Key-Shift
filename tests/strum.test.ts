import { describe, expect, it } from "vitest";
import { StrumDetector, type StrumEvent } from "../src/dsp/strum";
import { analyzeStrum } from "../src/dsp/chroma";
import { chordName, type Chord } from "../src/theory/chords";
import { RATE, rng, strum } from "./guitar";

const G: Chord = { root: 7, minor: false };
const D: Chord = { root: 2, minor: false };
const Em: Chord = { root: 4, minor: true };
const C: Chord = { root: 0, minor: false };

/** Concatène des accords (un toutes les `every` s), avec un bruit de fond faible, puis envoie par paquets de 1024. */
function run(chords: Chord[], every: number, opts: { noise?: number; gain?: number } = {}) {
  const n = Math.round((chords.length * every + 1.5) * RATE);
  const x = new Float32Array(n);
  const r = rng(9);
  for (let i = 0; i < n; i++) x[i] = (opts.noise ?? 0.0005) * (2 * r() - 1);
  chords.forEach((c, k) => {
    const s = strum(c, { seed: k + 1, dur: every });
    const at = Math.round((0.3 + k * every) * RATE);
    for (let i = 0; i < s.length && at + i < n; i++) x[at + i] += (opts.gain ?? 0.3) * s[i];
  });
  const d = new StrumDetector(RATE);
  const events: StrumEvent[] = [];
  for (let i = 0; i < n; i += 1024) events.push(...d.push(x.subarray(i, i + 1024)));
  return events;
}

const names = (events: StrumEvent[]) =>
  events
    .filter((e): e is Extract<StrumEvent, { type: "segment" }> => e.type === "segment")
    .map((e) => {
      const a = analyzeStrum(e.samples, RATE);
      return a.recognized ? chordName(a.candidates[0].chord, false) : "?";
    });

describe("détection des coups de médiator", () => {
  it("G D Em C, un accord toutes les 2 s : 4 attaques, 4 segments de 1 s, 4 accords justes", () => {
    const ev = run([G, D, Em, C], 2);
    expect(ev.filter((e) => e.type === "onset").length).toBe(4);
    const segs = ev.filter((e) => e.type === "segment") as { samples: Float32Array }[];
    expect(segs.map((s) => Math.round((s.samples.length / RATE) * 10) / 10)).toEqual([1, 1, 1, 1]);
    expect(names(ev)).toEqual(["G", "D", "Em", "C"]);
  });
  it("accords rapprochés (0,7 s) : chacun analysé sur ce qu'il a", () => {
    expect(names(run([G, D, Em, C], 0.7))).toEqual(["G", "D", "Em", "C"]);
  });
  it("bruit de fond seul : aucune attaque", () => {
    expect(run([], 1, { noise: 0.003 }).length).toBe(0);
  });
  it("jeu très faible, sous le seuil (−45 dBFS) : ignoré", () => {
    expect(run([G], 2, { gain: 0.002 }).length).toBe(0);
  });
});
