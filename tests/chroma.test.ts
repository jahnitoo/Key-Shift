import { describe, expect, it } from "vitest";
import { analyzeStrum, template } from "../src/dsp/chroma";
import { ALL_CHORDS, chordName, sameChord, transpose } from "../src/theory/chords";
import { RATE, strum } from "./guitar";

const name = (c: { root: number; minor: boolean }) => chordName(c, false);
/** Segment analysé par l'app : de 0,08 s à 1,1 s après l'attaque. */
const seg = (x: Float32Array) => x.subarray(Math.round(0.08 * RATE), Math.round(1.1 * RATE));

function accuracy(opts: Parameters<typeof strum>[1], label: string, shapeShift = 0) {
  const fails: string[] = [];
  let top3 = 0;
  for (const c of ALL_CHORDS) {
    const r = analyzeStrum(seg(strum(c, opts)), RATE);
    // Le son réel est décalé de `semitones` : on remet la forme jouée.
    const got = transpose(r.candidates[0].chord, shapeShift);
    if (r.candidates.some((k) => sameChord(transpose(k.chord, shapeShift), c))) top3++;
    if (!sameChord(got, c) || !r.recognized) fails.push(`${name(c)} → ${name(got)} (${r.candidates[0].score.toFixed(2)})`);
  }
  console.log(`${label} : ${24 - fails.length}/24, top 3 ${top3}/24${fails.length ? " ; erreurs : " + fails.join(", ") : ""}`);
  return { fails, top3 };
}

describe("modèles", () => {
  it("24 modèles distincts, normalisés", () => {
    const ts = ALL_CHORDS.map(template);
    for (const t of ts) expect(Math.hypot(...t)).toBeCloseTo(1, 6);
    expect(new Set(ts.map((t) => t.map((x) => x.toFixed(4)).join())).size).toBe(24);
  });
});

describe("reconnaissance sur vraies notes de guitare (Karoryfer, CC0)", () => {
  it("les 24 accords, accordage d'origine", () => {
    expect(accuracy({}, "d'origine").fails).toEqual([]);
  });
  it("guitare désaccordée de −30 et +30 cents", () => {
    expect(accuracy({ cents: -30, seed: 2 }, "−30 c").fails).toEqual([]);
    expect(accuracy({ cents: 30, seed: 3 }, "+30 c").fails).toEqual([]);
  });
  it("guitare accordée un demi-ton plus bas : la forme est retrouvée en ajoutant 1", () => {
    expect(accuracy({ semitones: -1, seed: 4 }, "demi-ton plus bas", 1).fails).toEqual([]);
  });
  it("avec du bruit de fond à 30 dB sous la crête", () => {
    expect(accuracy({ noiseDb: 30, seed: 5 }, "bruit −30 dB").fails).toEqual([]);
  });
  it("grattage lent (40 ms entre cordes)", () => {
    expect(accuracy({ spread: 0.04, seed: 6 }, "lent").fails).toEqual([]);
  });
  it("bruit seul : non reconnu", () => {
    const x = new Float32Array(RATE);
    let s = 7;
    for (let i = 0; i < x.length; i++) x[i] = ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2;
    expect(analyzeStrum(x, RATE).recognized).toBe(false);
  });
});

describe("ce qui n'est pas un accord", () => {
  it("une note seule (Sol) : non reconnue", () => {
    const y = new Float32Array(RATE);
    for (let i = 0; i < y.length; i++) y[i] = 0.5 * Math.sin((2 * Math.PI * 196 * i) / RATE);
    expect(analyzeStrum(y, RATE).recognized).toBe(false);
  });
  it("silence : non reconnu, sans erreur", () => {
    expect(analyzeStrum(new Float32Array(RATE), RATE).recognized).toBe(false);
  });
});

describe("fréquence d'échantillonnage du téléphone (48 kHz, trames de 8192)", () => {
  it("les 24 accords, rééchantillonnés à 48 kHz", () => {
    const fails: string[] = [];
    for (const c of ALL_CHORDS) {
      const x = seg(strum(c, { seed: 11 }));
      const ratio = 48000 / RATE;
      const y = new Float32Array(Math.floor(x.length * ratio));
      for (let i = 0; i < y.length; i++) {
        const p = i / ratio;
        const j = Math.floor(p);
        y[i] = x[j] + ((x[j + 1] ?? x[j]) - x[j]) * (p - j);
      }
      const r = analyzeStrum(y, 48000);
      if (!r.recognized || !sameChord(r.candidates[0].chord, c)) fails.push(name(c));
    }
    expect(fails).toEqual([]);
  });
});
