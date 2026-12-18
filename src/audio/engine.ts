// Écoute du micro : micro → AudioWorklet (capture brute) → Web Worker (attaques, reconnaissance d'accord).
// Repris de What The Freq (lui-même repris de Tune That Drum MF), sans AnalyserNode.
import workletUrl from "./capture.worklet.ts?worker&url";
import type { StrumAnalysis } from "../dsp/chroma";
import { appliedSettings, MicError, openMic, type AppliedSettings } from "./mic";
import type { FromWorker, ToWorker } from "./protocol";

export interface EngineHandlers {
  onLevel: (db: number) => void;
  onOnset: () => void;
  onResult: (a: StrumAnalysis, ms: number) => void;
}

export class Engine {
  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private mute: GainNode | null = null;
  settings: AppliedSettings | null = null;

  /** `ctx` doit avoir été créé dans le gestionnaire du clic (voir audioContext()). */
  async start(ctx: AudioContext, deviceId: string | undefined, gateDb: number, h: EngineHandlers): Promise<void> {
    try {
      this.stream = await openMic(deviceId);
      await ctx.resume().catch(() => {});
      this.settings = appliedSettings(this.stream);
      const source = ctx.createMediaStreamSource(this.stream);
      this.source = source;
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, "capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
      this.node = node;
      const chan = new MessageChannel();
      node.port.postMessage({ type: "port", port: chan.port1 }, [chan.port1]);
      source.connect(node);
      // Une sortie muette garde le worklet dans le graphe actif sur tous les navigateurs.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      node.connect(mute).connect(ctx.destination);
      this.mute = mute;

      const worker = new Worker(new URL("./dsp.worker.ts", import.meta.url), { type: "module" });
      this.worker = worker;
      worker.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type === "level") h.onLevel(m.db);
        else if (m.type === "onset") h.onOnset();
        else if (m.type === "result") h.onResult(m.analysis, m.ms);
      };
      const init: ToWorker = { type: "live", port: chan.port2, sampleRate: ctx.sampleRate, gateDb };
      worker.postMessage(init, [chan.port2]);
    } catch (e) {
      this.stop();
      if (e instanceof MicError) throw e;
      throw new MicError("unknown", String((e as Error)?.message ?? e));
    }
  }

  get running(): boolean {
    return this.worker !== null;
  }
  setGate(gateDb: number) {
    this.worker?.postMessage({ type: "gate", gateDb } satisfies ToWorker);
  }
  reset() {
    this.worker?.postMessage({ type: "reset" } satisfies ToWorker);
  }

  stop(): void {
    this.worker?.terminate();
    this.node?.disconnect();
    this.source?.disconnect();
    this.mute?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.worker = null;
    this.node = null;
    this.source = null;
    this.mute = null;
    this.stream = null;
    this.settings = null;
  }
}
