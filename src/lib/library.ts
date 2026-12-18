// Progressions enregistrées, dans localStorage (quelques centaines d'octets chacune : pas besoin d'IndexedDB).
// Clé versionnée, lecture dans un try/catch, chaque entrée vérifiée et bornée.
import { pc, type Chord } from "../theory/chords";

export const LIBRARY_KEY = "keyshift.progressions.v1";
export const SHIFT_MIN = -12;
export const SHIFT_MAX = 12;

export interface Progression {
  id: string;
  name: string;
  /** Accords tels que joués (formes, voir prefs.tuning). */
  chords: Chord[];
  /** Dernière transposition choisie, en demi-tons. */
  shift: number;
  /** Date de création, ms depuis 1970. */
  created: number;
}

function sanitizeOne(raw: unknown): Progression | null {
  const r = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!r || typeof r.id !== "string" || !Array.isArray(r.chords)) return null;
  const chords = r.chords
    .filter((c): c is { root: number; minor: unknown } => !!c && typeof (c as { root: unknown }).root === "number")
    .map((c) => ({ root: pc(Math.round(c.root)), minor: c.minor === true }));
  if (chords.length === 0) return null;
  const shift = typeof r.shift === "number" && Number.isFinite(r.shift) ? Math.round(r.shift) : 0;
  return {
    id: r.id,
    name: typeof r.name === "string" && r.name.trim() ? r.name.slice(0, 60) : "Sans nom",
    chords,
    shift: Math.max(SHIFT_MIN, Math.min(SHIFT_MAX, shift)),
    created: typeof r.created === "number" ? r.created : 0,
  };
}

export function sanitizeLibrary(raw: unknown): Progression[] {
  return Array.isArray(raw) ? raw.map(sanitizeOne).filter((p): p is Progression => p !== null) : [];
}

export function loadLibrary(): Progression[] {
  try {
    return sanitizeLibrary(JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function saveLibrary(list: Progression[]): boolean {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** « Progression du 18/12 à 14 h 32 ». */
export function defaultName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `Progression du ${p(d.getDate())}/${p(d.getMonth() + 1)} à ${d.getHours()} h ${p(d.getMinutes())}`;
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
