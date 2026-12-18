// Messages entre le thread principal et le Web Worker d'analyse.
import type { StrumAnalysis } from "../dsp/chroma";

export type ToWorker =
  | { type: "live"; port: MessagePort; sampleRate: number; gateDb: number }
  | { type: "gate"; gateDb: number }
  | { type: "reset" };

export type FromWorker =
  | { type: "level"; db: number }
  | { type: "onset" }
  | { type: "result"; analysis: StrumAnalysis; ms: number };
