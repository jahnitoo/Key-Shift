// Reconnaissance d'un accord majeur ou mineur à partir d'un accord gratté (quelques dixièmes de seconde de son).
// Pur calcul : aucun DOM, aucune API Web Audio, testé par Vitest sur de vraies notes de guitare (CC0).
//
// Méthode :
//  1. trames d'environ 170 ms (puissance de 2), recouvertes de moitié, fenêtre de Hann, FFT zéro-paddée × 4 ;
//  2. pics spectraux entre 70 Hz et 2,1 kHz (au plus 40 dB sous le plus fort de la trame), fréquence affinée
//     par interpolation parabolique en log ;
//  3. accordage fin estimé sur ces pics (moyenne CIRCULAIRE des écarts au tempérament, pondérée par l'amplitude,
//     reprise de What The Freq) : une guitare accordée à 435 Hz tombe quand même dans les bonnes cases ;
//  4. chromagramme : amplitude de chaque pic ajoutée à sa classe de hauteur (12 cases) ;
//  5. comparaison (cosinus) à 24 modèles d'accords qui contiennent les harmoniques des 3 notes (h1 à h6,
//     amplitude 0,6^(h−1)) : l'harmonique 5 d'une fondamentale ajoute une tierce majeure, le modèle le sait ;
//  6. petit bonus à l'accord dont la fondamentale est la note de basse (la guitare met presque toujours la
//     fondamentale en bas).
import { FFT } from "./fft";
import { ALL_CHORDS, pc, type Chord } from "../theory/chords";

export const F_MIN = 70;
export const F_MAX = 2100;
const PEAK_RANGE_DB = 40;
const ZERO_PAD = 4;
const HARMONICS = 6;
const HARMONIC_DECAY = 0.6;
const BASS_MAX_HZ = 330;
const BASS_BONUS = 0.04;
/**
 * En dessous : « accord non reconnu ». Mesuré (vraies notes, bruit à −30 dB) : les 24 accords entre 0,91 et 1 ;
 * bruit blanc 0,64 ; une note seule 0,67.
 */
export const MIN_SCORE = 0.75;
/** Au-dessus : chromagramme trop plat (bruit, souffle). Accords ≤ 0,65 ; bruit blanc 0,98. */
export const MAX_FLATNESS = 0.85;

export interface Candidate {
  chord: Chord;
  /** Similarité cosinus au modèle (+ bonus de basse), 0 à ~1. */
  score: number;
}

export interface StrumAnalysis {
  /** Les 3 meilleurs accords, du plus probable au moins probable. */
  candidates: Candidate[];
  chroma: number[];
  /** Accordage fin estimé, en cents par rapport au La 440 (−50 à +50). */
  tuningCents: number;
  /** Classe de hauteur de la note la plus grave nettement présente, ou null. */
  bass: number | null;
  /** Trames retenues (assez fortes). */
  frames: number;
  /** Similarité du chromagramme à un chromagramme plat (1 = bruit). */
  flatness: number;
  /** true si le meilleur candidat dépasse MIN_SCORE et que le son n'est pas du bruit. */
  recognized: boolean;
}

interface Peak {
  f: number;
  a: number;
}

/** Trame d'environ 170 ms : 8192 à 48 kHz, 4096 à 22 050 Hz. */
export function frameSize(sampleRate: number): number {
  return 2 ** Math.round(Math.log2(sampleRate * 0.17));
}

const fftCache = new Map<number, FFT>();
function fftOf(n: number): FFT {
  let f = fftCache.get(n);
  if (!f) {
    f = new FFT(n);
    fftCache.set(n, f);
  }
  return f;
}

/** Pics spectraux de chaque trame assez forte du segment. */
export function framePeaks(x: Float32Array, sampleRate: number): Peak[][] {
  const n = frameSize(sampleRate);
  const hop = n / 2;
  const nfft = n * ZERO_PAD;
  const fft = fftOf(nfft);
  const win = new Float64Array(n);
  for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  const frame = new Float64Array(n);
  const pow = new Float64Array(nfft / 2 + 1);
  const binHz = sampleRate / nfft;
  const k0 = Math.max(2, Math.floor(F_MIN / binHz));
  const k1 = Math.min(nfft / 2 - 2, Math.ceil(F_MAX / binHz));

  // Énergie de chaque trame, pour ne garder que celles à moins de 20 dB de la plus forte.
  const starts: number[] = [];
  const energies: number[] = [];
  for (let s = 0; s + n <= x.length; s += hop) {
    let e = 0;
    for (let i = 0; i < n; i++) e += x[s + i] * x[s + i];
    starts.push(s);
    energies.push(e);
  }
  if (starts.length === 0) return [];
  const eMax = Math.max(...energies);
  const out: Peak[][] = [];
  starts.forEach((s, idx) => {
    if (energies[idx] < eMax * 0.01 || energies[idx] <= 0) return;
    for (let i = 0; i < n; i++) frame[i] = x[s + i] * win[i];
    fft.powerSpectrum(frame, pow);
    let pMax = 0;
    for (let k = k0; k <= k1; k++) pMax = Math.max(pMax, pow[k]);
    if (pMax <= 0) return;
    const floor = pMax * 10 ** (-PEAK_RANGE_DB / 10);
    const peaks: Peak[] = [];
    for (let k = k0; k <= k1; k++) {
      const p = pow[k];
      if (p < floor || p <= pow[k - 1] || p < pow[k + 1]) continue;
      // Interpolation parabolique sur le log de la puissance.
      const a = Math.log(pow[k - 1] + 1e-30);
      const b = Math.log(p + 1e-30);
      const c = Math.log(pow[k + 1] + 1e-30);
      const d = a - 2 * b + c;
      const delta = d < 0 ? (0.5 * (a - c)) / d : 0;
      const peakLog = b - 0.25 * (a - c) * delta;
      peaks.push({ f: (k + delta) * binHz, a: Math.sqrt(Math.exp(peakLog)) });
    }
    out.push(peaks);
  });
  return out;
}

const centsFrom440 = (f: number) => 1200 * Math.log2(f / 440);

/** Écart moyen au tempérament (cents, −50 à +50), moyenne circulaire pondérée par l'amplitude. */
export function estimateTuning(frames: Peak[][]): number {
  let sx = 0;
  let sy = 0;
  for (const peaks of frames)
    for (const p of peaks) {
      const ang = (2 * Math.PI * centsFrom440(p.f)) / 100;
      sx += p.a * Math.cos(ang);
      sy += p.a * Math.sin(ang);
    }
  if (sx === 0 && sy === 0) return 0;
  return (Math.atan2(sy, sx) * 100) / (2 * Math.PI);
}

/** Classe de hauteur d'une fréquence, compte tenu de l'accordage fin. */
export function pitchClassOf(f: number, tuningCents: number): number {
  return pc(Math.round(69 + (centsFrom440(f) - tuningCents) / 100));
}

function normalize(v: number[]): number[] {
  const n = Math.hypot(...v);
  return n > 0 ? v.map((x) => x / n) : v.map(() => 0);
}

/** Modèle d'un accord : ses 3 notes et leurs harmoniques, repliées sur 12 classes de hauteur. */
export function template(c: Chord): number[] {
  const t = new Array(12).fill(0);
  const notes = [0, c.minor ? 3 : 4, 7].map((i) => c.root + i);
  for (const note of notes)
    for (let h = 1; h <= HARMONICS; h++) t[pc(note + Math.round(12 * Math.log2(h)))] += HARMONIC_DECAY ** (h - 1);
  return normalize(t);
}
const TEMPLATES = ALL_CHORDS.map((c) => ({ chord: c, t: template(c) }));

export function analyzeStrum(x: Float32Array, sampleRate: number): StrumAnalysis {
  const frames = framePeaks(x, sampleRate);
  const tuningCents = estimateTuning(frames);
  const chroma = new Array(12).fill(0);
  const bassVotes = new Array(12).fill(0);
  for (const peaks of frames) {
    let aMax = 0;
    for (const p of peaks) {
      chroma[pitchClassOf(p.f, tuningCents)] += p.a;
      aMax = Math.max(aMax, p.a);
    }
    // Basse : le pic le plus grave qui pèse au moins 30 % du plus fort de la trame.
    const low = peaks.find((p) => p.f <= BASS_MAX_HZ && p.a >= 0.3 * aMax);
    if (low) bassVotes[pitchClassOf(low.f, tuningCents)] += 1;
  }
  const votes = Math.max(...bassVotes);
  const bass = votes > 0 ? bassVotes.indexOf(votes) : null;
  const cn = normalize(chroma);
  const scored = TEMPLATES.map(({ chord, t }) => {
    let s = 0;
    for (let i = 0; i < 12; i++) s += cn[i] * t[i];
    if (bass !== null && chord.root === bass) s += BASS_BONUS;
    return { chord, score: s };
  }).sort((a, b) => b.score - a.score);
  const candidates = scored.slice(0, 3);
  const flatness = cn.reduce((s, v) => s + v, 0) / Math.sqrt(12);
  return {
    candidates,
    chroma: cn,
    tuningCents,
    bass,
    frames: frames.length,
    flatness,
    recognized: frames.length > 0 && candidates[0].score >= MIN_SCORE && flatness <= MAX_FLATNESS,
  };
}
