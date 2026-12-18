// Web Worker d'analyse : reçoit le flux brut du micro (paquets de 1024 échantillons de l'AudioWorklet),
// détecte les coups de médiator et reconnaît l'accord de chaque coup. Le thread de l'interface n'est jamais
// sur le chemin des échantillons (pattern Tune That Drum / What The Freq).
import { analyzeStrum } from "../dsp/chroma";
import { StrumDetector } from "../dsp/strum";
import type { FromWorker, ToWorker } from "./protocol";

let detector: StrumDetector | null = null;
let lastLevel = 0;
const post = (m: FromWorker) => (self as unknown as Worker).postMessage(m);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === "live") {
    const d = new StrumDetector(m.sampleRate, m.gateDb);
    detector = d;
    m.port.onmessage = (p: MessageEvent<Float32Array>) => {
      for (const ev of d.push(p.data)) {
        if (ev.type === "onset") post({ type: "onset" });
        else {
          const t0 = performance.now();
          const analysis = analyzeStrum(ev.samples, d.sampleRate);
          post({ type: "result", analysis, ms: Math.round(performance.now() - t0) });
        }
      }
      // Vumètre : une valeur toutes les ~50 ms suffit.
      const now = performance.now();
      if (now - lastLevel > 50) {
        lastLevel = now;
        post({ type: "level", db: d.levelDb });
      }
    };
  } else if (m.type === "gate" && detector) detector.gateDb = m.gateDb;
  else if (m.type === "reset") detector?.reset();
};
