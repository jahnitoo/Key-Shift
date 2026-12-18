// Détection des coups de médiator dans le flux du micro, et découpe du segment à analyser.
// Pur calcul (aucun DOM, aucune API Web Audio), testé par Vitest.
//
// Le flux arrive par paquets de taille quelconque. On mesure le niveau (RMS) par blocs de 10 ms ;
// une attaque = un bloc au-dessus du seuil absolu ET au moins 6 dB au-dessus du plus faible des 60 ms précédentes.
// Après une attaque, on laisse passer 80 ms (bruit du médiator), puis on garde 1 s de son. Si l'utilisateur
// regratte avant la fin : on analyse ce qu'on a s'il y a au moins 0,4 s, sinon on continue sans redémarrer.
// Mesuré (vraies notes) : 6 dB attrape un accord regratté 0,7 s après le précédent qui sonne encore ; 4,5 dB
// déclenche plusieurs fois sur un même coup.

export const SKIP_S = 0.08;
export const KEEP_S = 1.0;
export const MIN_KEEP_S = 0.4;
const BLOCK_S = 0.01;
const LOOKBACK_BLOCKS = 6;
const RISE_DB = 6;
/** Pas de nouvelle attaque avant 250 ms (les cordes d'un même coup arrivent l'une après l'autre). */
const REFRACTORY_S = 0.25;
const RING_S = 3;

export type StrumEvent = { type: "onset" } | { type: "segment"; samples: Float32Array };

export class StrumDetector {
  private readonly ring: Float32Array;
  /** Nombre total d'échantillons reçus (position absolue du prochain). */
  private total = 0;
  private readonly block: number;
  private blockAcc = 0;
  private blockFill = 0;
  private recent: number[] = [];
  private lastOnset = -Infinity;
  /** Position absolue de l'attaque en cours d'enregistrement, ou null. */
  private onsetAt: number | null = null;
  /** Dernier niveau mesuré, en dBFS (RMS sur 10 ms). */
  levelDb = -120;

  constructor(
    readonly sampleRate: number,
    public gateDb = -45,
  ) {
    this.ring = new Float32Array(Math.round(RING_S * sampleRate));
    this.block = Math.round(BLOCK_S * sampleRate);
  }

  reset(): void {
    this.onsetAt = null;
    this.recent = [];
    this.lastOnset = -Infinity;
  }

  push(x: Float32Array): StrumEvent[] {
    const events: StrumEvent[] = [];
    const len = this.ring.length;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      this.ring[this.total % len] = v;
      this.total++;
      this.blockAcc += v * v;
      if (++this.blockFill === this.block) {
        this.endBlock(events);
        this.blockAcc = 0;
        this.blockFill = 0;
      }
      if (this.onsetAt !== null && this.total - this.onsetAt >= (SKIP_S + KEEP_S) * this.sampleRate) {
        events.push({ type: "segment", samples: this.extract(this.onsetAt, this.total) });
        this.onsetAt = null;
      }
    }
    return events;
  }

  private endBlock(events: StrumEvent[]): void {
    const db = 10 * Math.log10(this.blockAcc / this.block + 1e-12);
    this.levelDb = db;
    const floor = this.recent.length ? Math.min(...this.recent) : db;
    this.recent.push(db);
    if (this.recent.length > LOOKBACK_BLOCKS) this.recent.shift();
    const now = this.total;
    const isOnset = db > this.gateDb && db - floor >= RISE_DB && now - this.lastOnset >= REFRACTORY_S * this.sampleRate;
    if (!isOnset) return;
    this.lastOnset = now;
    // Début réel du coup : début du bloc qui a monté.
    const start = now - this.block;
    if (this.onsetAt !== null) {
      // Regratté avant la fin : on analyse ce qu'on a si c'est assez long, sinon on continue.
      if (start - this.onsetAt < (SKIP_S + MIN_KEEP_S) * this.sampleRate) return;
      events.push({ type: "segment", samples: this.extract(this.onsetAt, start) });
    }
    this.onsetAt = start;
    events.push({ type: "onset" });
  }

  /** Copie du son entre onset + SKIP_S et `end` (position absolue). */
  private extract(onset: number, end: number): Float32Array {
    const from = onset + Math.round(SKIP_S * this.sampleRate);
    const to = Math.min(end, from + Math.round(KEEP_S * this.sampleRate));
    const n = Math.max(0, to - from);
    const out = new Float32Array(n);
    const len = this.ring.length;
    for (let i = 0; i < n; i++) out[i] = this.ring[(from + i) % len];
    return out;
  }
}
