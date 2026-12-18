// Doigtés de guitare (accordage standard E A D G B E) des 24 accords majeurs et mineurs.
// Accords ouverts quand ils existent (C, D, E, G, A, Am, Dm, Em), sinon barrés en forme de E (fondamentale
// sur la 6e corde) ou de A (fondamentale sur la 5e), en restant le plus bas possible sur le manche.
// Ces mêmes doigtés servent à fabriquer les accords des tests (vraies notes jouées corde par corde).
import { pc, type Chord } from "./chords";

/** Frette par corde, de la 6e (Mi grave) à la 1re (Mi aigu) ; -1 = corde non jouée, 0 = à vide. */
export type Frets = [number, number, number, number, number, number];

export interface Voicing {
  frets: Frets;
  /** Frette du barré (index, toutes les cordes de `barreFrom` à la 1re), ou 0 sans barré. */
  barre: number;
  /** Corde où commence le barré (0 = 6e corde, 1 = 5e corde). */
  barreFrom: number;
}

/** MIDI des cordes à vide : Mi2 La2 Ré3 Sol3 Si3 Mi4. */
export const OPEN_STRINGS = [40, 45, 50, 55, 59, 64];

const v = (s: string, barre = 0, barreFrom = 0): Voicing => {
  // Notation compacte "x32010" ; frettes ≥ 10 non utilisées ici.
  const frets = [...s].map((c) => (c === "x" ? -1 : Number(c))) as Frets;
  return { frets, barre, barreFrom };
};

const MAJOR: Voicing[] = [
  v("x32010"), // C
  v("x46664", 4, 1), // C#
  v("xx0232"), // D
  v("x68886", 6, 1), // D#
  v("022100"), // E
  v("133211", 1, 0), // F
  v("244322", 2, 0), // F#
  v("320003"), // G
  v("466544", 4, 0), // G#
  v("x02220"), // A
  v("x13331", 1, 1), // A#
  v("x24442", 2, 1), // B
];

const MINOR: Voicing[] = [
  v("x35543", 3, 1), // Cm
  v("x46654", 4, 1), // C#m
  v("xx0231"), // Dm
  v("x68876", 6, 1), // D#m
  v("022000"), // Em
  v("133111", 1, 0), // Fm
  v("244222", 2, 0), // F#m
  v("355333", 3, 0), // Gm
  v("466444", 4, 0), // G#m
  v("x02210"), // Am
  v("x13321", 1, 1), // A#m
  v("x24432", 2, 1), // Bm
];

export function voicing(c: Chord): Voicing {
  return (c.minor ? MINOR : MAJOR)[pc(c.root)];
}

/** Notes MIDI jouées, de la corde grave à l'aiguë. */
export function voicingMidi(vo: Voicing): number[] {
  return vo.frets.flatMap((f, s) => (f < 0 ? [] : [OPEN_STRINGS[s] + f]));
}

/** Première frette affichée dans le diagramme (1 si l'accord tient dans les 4 premières cases). */
export function baseFret(vo: Voicing): number {
  const fretted = vo.frets.filter((f) => f > 0);
  const max = Math.max(...fretted);
  if (max <= 4) return 1;
  return Math.min(...fretted);
}
