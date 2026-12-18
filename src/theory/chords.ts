// Accords majeurs et mineurs, noms en notation américaine, transposition et tonalité.
// Pur calcul : aucun DOM, aucune API Web Audio.

export interface Chord {
  /** Classe de hauteur de la fondamentale, 0 = C … 11 = B. */
  root: number;
  minor: boolean;
}

const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/**
 * Tonalités majeures qui s'écrivent avec des bémols : F, Bb, Eb, Ab, Db (5, 10, 3, 8, 1).
 * F#/Gb (6) s'écrit en dièses. Leçon Holy Pitch! : l'altération suit la tonalité, pas la note seule.
 */
const FLAT_KEYS = new Set([1, 3, 5, 8, 10]);

export const pc = (n: number): number => ((n % 12) + 12) % 12;

export function rootName(root: number, flats: boolean): string {
  return (flats ? FLAT : SHARP)[pc(root)];
}

/** "Am", "C#", "Bb". */
export function chordName(c: Chord, flats: boolean): string {
  return rootName(c.root, flats) + (c.minor ? "m" : "");
}

export const sameChord = (a: Chord, b: Chord): boolean => pc(a.root) === pc(b.root) && a.minor === b.minor;

export function transpose(c: Chord, semitones: number): Chord {
  return { root: pc(c.root + semitones), minor: c.minor };
}

/** Accords des degrés I ii iii IV V vi de la tonalité majeure `key`. */
function diatonic(key: number): Chord[] {
  return [
    { root: key, minor: false },
    { root: key + 2, minor: true },
    { root: key + 4, minor: true },
    { root: key + 5, minor: false },
    { root: key + 7, minor: false },
    { root: key + 9, minor: true },
  ].map((c) => ({ root: pc(c.root), minor: c.minor }));
}

export interface Key {
  /** Tonique de la tonalité majeure (ou relative majeure). */
  major: number;
  /** true si la progression commence sur le vi : on l'annonce en mineur (Am plutôt que C). */
  minor: boolean;
}

/**
 * Tonalité la plus probable : celle qui contient le plus d'accords de la progression (en comptant les répétitions),
 * départagée par le premier accord (I ou vi), puis par le dernier.
 */
export function estimateKey(chords: Chord[]): Key | null {
  if (chords.length === 0) return null;
  const first = chords[0];
  const last = chords[chords.length - 1];
  let best: { key: number; score: number } | null = null;
  for (let key = 0; key < 12; key++) {
    const set = diatonic(key);
    const has = (c: Chord) => set.some((d) => sameChord(d, c));
    let score = chords.filter(has).length * 10;
    if (sameChord(first, set[0]) || sameChord(first, set[5])) score += 3;
    if (sameChord(last, set[0]) || sameChord(last, set[5])) score += 1;
    // Égalité restante : préférer la tonalité à la plus petite armure (C avant F#).
    score -= Math.min(armature(key), 6) * 0.01;
    if (!best || score > best.score) best = { key, score };
  }
  const key = best!.key;
  return { major: key, minor: sameChord(first, { root: pc(key + 9), minor: true }) };
}

/** Nombre d'altérations de la tonalité majeure (C = 0, G = 1, F = 1, Db = 5, F# = 6). */
function armature(key: number): number {
  return [0, 5, 2, 3, 4, 1, 6, 1, 4, 3, 2, 5][pc(key)];
}

export function keyUsesFlats(key: Key | null): boolean {
  return key ? FLAT_KEYS.has(pc(key.major)) : false;
}

/** "G", "Em" : la tonalité annoncée (relative mineure si la progression commence sur le vi). */
export function keyName(key: Key): string {
  const flats = keyUsesFlats(key);
  return key.minor ? rootName(key.major + 9, flats) + "m" : rootName(key.major, flats);
}

export function transposeKey(key: Key, semitones: number): Key {
  return { major: pc(key.major + semitones), minor: key.minor };
}

/** Noms d'une progression, écrits dans l'armure de sa tonalité. */
export function spell(chords: Chord[]): { names: string[]; key: Key | null } {
  const key = estimateKey(chords);
  const flats = keyUsesFlats(key);
  return { names: chords.map((c) => chordName(c, flats)), key };
}

/** Les 24 accords, dans l'ordre C, Cm, C#, C#m… */
export const ALL_CHORDS: Chord[] = Array.from({ length: 24 }, (_, i) => ({ root: i >> 1, minor: (i & 1) === 1 }));
