import { describe, expect, it } from "vitest";
import { chordName, estimateKey, keyName, spell, transpose, type Chord } from "../src/theory/chords";
import { baseFret, voicing, voicingMidi } from "../src/theory/voicings";
import { ALL_CHORDS, pc } from "../src/theory/chords";

const parse = (s: string): Chord[] =>
  s.split(" ").map((t) => {
    const m = /^([A-G])(#|b)?(m)?$/.exec(t)!;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]]!;
    return { root: pc(base + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0)), minor: !!m[3] };
  });
const shifted = (s: string, n: number) => spell(parse(s).map((c) => transpose(c, n))).names.join(" ");

describe("transposition et orthographe", () => {
  it("G D Em C : +1 en bémols (Ab), +2 en dièses (A), −12 à +12 boucle", () => {
    expect(shifted("G D Em C", 0)).toBe("G D Em C");
    expect(shifted("G D Em C", 1)).toBe("Ab Eb Fm Db");
    expect(shifted("G D Em C", 2)).toBe("A E F#m D");
    expect(shifted("G D Em C", -2)).toBe("F C Dm Bb");
    expect(shifted("G D Em C", 12)).toBe("G D Em C");
    expect(shifted("G D Em C", -1)).toBe("F# C# D#m B");
  });
  it("tonalité estimée : premier accord vi annoncé en mineur", () => {
    expect(keyName(estimateKey(parse("Am F C G"))!)).toBe("Am");
    expect(keyName(estimateKey(parse("C G Am F"))!)).toBe("C");
    expect(keyName(estimateKey(parse("Dm Bb F C"))!)).toBe("Dm");
    expect(shifted("Dm Bb F C", 0)).toBe("Dm Bb F C");
  });
  it("un seul accord", () => {
    expect(shifted("Eb", 0)).toBe("Eb");
    expect(shifted("C#m", 0)).toBe("C#m");
  });
  it("noms simples", () => {
    expect(chordName({ root: 10, minor: true }, true)).toBe("Bbm");
    expect(chordName({ root: 10, minor: true }, false)).toBe("A#m");
  });
});

describe("doigtés", () => {
  it("chaque doigté contient exactement les 3 notes de l'accord, fondamentale à la basse", () => {
    for (const c of ALL_CHORDS) {
      const midi = voicingMidi(voicing(c));
      const want = new Set([0, c.minor ? 3 : 4, 7].map((i) => pc(c.root + i)));
      expect(new Set(midi.map(pc)), chordName(c, false)).toEqual(want);
      expect(pc(midi[0]), chordName(c, false)).toBe(c.root);
      expect(midi.length).toBeGreaterThanOrEqual(4);
    }
  });
  it("frette de départ du diagramme", () => {
    expect(baseFret(voicing({ root: 0, minor: false }))).toBe(1); // C ouvert
    expect(baseFret(voicing({ root: 3, minor: false }))).toBe(6); // Eb barré en 6
    expect(baseFret(voicing({ root: 5, minor: false }))).toBe(1); // F barré en 1
  });
});

import { sanitizeLibrary } from "../src/lib/library";
import { sanitize } from "../src/lib/prefs";

describe("stockage", () => {
  it("bibliothèque : entrées invalides écartées, valeurs bornées", () => {
    const lib = sanitizeLibrary([
      { id: "a", name: "", chords: [{ root: 14, minor: true }, { root: "x" }], shift: 40, created: 1 },
      { id: "b", chords: [] },
      null,
      "texte",
    ]);
    expect(lib).toEqual([{ id: "a", name: "Sans nom", chords: [{ root: 2, minor: true }], shift: 12, created: 1 }]);
    expect(sanitizeLibrary({})).toEqual([]);
  });
  it("préférences : défauts et bornes", () => {
    expect(sanitize(null).tuning).toBe(0);
    expect(sanitize({ tuning: -1, gateDb: -200 })).toMatchObject({ tuning: -1, gateDb: -65 });
    expect(sanitize({ tuning: 3 }).tuning).toBe(0);
  });
});
