import { useCallback, useEffect, useRef, useState } from "react";
import { audioContext } from "./audio/ctx";
import { Engine } from "./audio/engine";
import { isBluetooth, listInputs, MicError, type AppliedSettings } from "./audio/mic";
import type { StrumAnalysis } from "./dsp/chroma";
import { ChordDiagram } from "./components/ChordDiagram";
import { ChordPicker } from "./components/ChordPicker";
import { SafeSlider } from "./components/SafeSlider";
import { defaultName, loadLibrary, newId, saveLibrary, SHIFT_MAX, SHIFT_MIN, type Progression } from "./lib/library";
import { MIC_HELP } from "./lib/micHelp";
import { GATE_MAX, GATE_MIN, loadPrefs, savePrefs, type Prefs } from "./lib/prefs";
import { useWakeLock } from "./lib/wakeLock";
import { chordName, keyName, sameChord, spell, transpose, transposeKey, type Chord } from "./theory/chords";
import { voicing } from "./theory/voicings";

const TEST = new URLSearchParams(location.search).has("test");

type Screen = { name: "home" } | { name: "capture" } | { name: "prog"; id: string };
type MicState = "off" | "starting" | "on";

interface Proposal {
  chord: Chord | null;
  alts: Chord[];
  /** "heard" : proposé par l'analyse ; "unknown" : son entendu mais pas reconnu ; "manual" : choisi à la main. */
  kind: "heard" | "unknown" | "manual";
}

const shiftLabel = (n: number) => (n === 0 ? "0" : `${n > 0 ? "+" : "−"}${Math.abs(n)}`);
const semis = (n: number) => (Math.abs(n) > 1 ? "demi-tons" : "demi-ton");

export function App() {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = (p: Partial<Prefs>) =>
    setPrefsState((old) => {
      const next = { ...old, ...p };
      savePrefs(next);
      return next;
    });
  const [library, setLibraryState] = useState<Progression[]>(loadLibrary);
  const [saveError, setSaveError] = useState(false);
  const setLibrary = (f: (old: Progression[]) => Progression[]) =>
    setLibraryState((old) => {
      const next = f(old);
      setSaveError(!saveLibrary(next));
      return next;
    });

  const [screen, setScreen] = useState<Screen>({ name: "home" });

  // ---------- Micro ----------
  const engine = useRef(new Engine());
  const [mic, setMic] = useState<MicState>("off");
  const [micError, setMicError] = useState<MicError | null>(null);
  const [level, setLevel] = useState(-100);
  const [settings, setSettings] = useState<AppliedSettings | null>(null);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const wake = useWakeLock(prefs.keepAwake && mic === "on");

  // ---------- Capture ----------
  const [chords, setChords] = useState<Chord[]>([]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [listening, setListening] = useState(false);
  const [picker, setPicker] = useState(false);
  const pickerRef = useRef(false);
  pickerRef.current = picker;
  const tuningRef = useRef(prefs.tuning);
  tuningRef.current = prefs.tuning;

  const onResult = useCallback((a: StrumAnalysis, ms: number) => {
    if (TEST) (window as unknown as { __ks: unknown }).__ks = { analysis: a, ms };
    setListening(false);
    if (pickerRef.current) return;
    // Guitare accordée un demi-ton plus bas : le son est un demi-ton sous la forme jouée, on nomme la forme.
    const shape = (c: Chord) => transpose(c, -tuningRef.current);
    const cands = a.candidates.map((c) => shape(c.chord));
    setProposal(a.recognized ? { chord: cands[0], alts: cands.slice(1, 3), kind: "heard" } : { chord: null, alts: cands.slice(0, 2), kind: "unknown" });
  }, []);

  const startMic = useCallback(async () => {
    // AudioContext créé DANS le clic, avant tout await (leçon Holy Pitch!).
    const ctx = audioContext();
    setMic("starting");
    setMicError(null);
    try {
      await engine.current.start(ctx, prefs.deviceId || undefined, prefs.gateDb, {
        onLevel: setLevel,
        onOnset: () => {
          if (!pickerRef.current) setListening(true);
        },
        onResult,
      });
      setSettings(engine.current.settings);
      setMic("on");
      setInputs(await listInputs());
    } catch (e) {
      setMic("off");
      setMicError(e instanceof MicError ? e : new MicError("unknown", String(e)));
    }
  }, [prefs.deviceId, prefs.gateDb, onResult]);

  const stopMic = useCallback(() => {
    engine.current.stop();
    setMic("off");
    setLevel(-100);
    setListening(false);
  }, []);

  useEffect(() => engine.current.setGate(prefs.gateDb), [prefs.gateDb]);
  useEffect(() => () => engine.current.stop(), []);
  useEffect(() => {
    listInputs().then(setInputs);
  }, []);

  // ---------- Navigation (le bouton retour d'Android revient à la liste) ----------
  const goHome = useCallback(() => {
    stopMic();
    setPicker(false);
    setScreen({ name: "home" });
  }, [stopMic]);

  useEffect(() => {
    const onPop = () => {
      if (location.hash === "#capture" || location.hash === "#prog") return;
      goHome();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [goHome]);
  // Pas d'écran plein au chargement : un #capture resté dans l'adresse ramène à la liste.
  useEffect(() => {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }, []);

  const back = () => {
    if (screen.name === "capture" && chords.length > 0 && !window.confirm("Abandonner cette progression ? Les accords validés seront perdus.")) return;
    if (location.hash) history.back();
    else goHome();
  };

  const newProgression = () => {
    setChords([]);
    setProposal(null);
    setListening(false);
    setScreen({ name: "capture" });
    history.pushState({ screen: "capture" }, "", "#capture");
    void startMic();
  };

  const validate = () => {
    if (!proposal?.chord) return;
    setChords((cs) => [...cs, proposal.chord!]);
    setProposal(null);
    engine.current.reset();
  };

  const finish = () => {
    if (chords.length === 0) return;
    const p: Progression = { id: newId(), name: defaultName(new Date()), chords, shift: 0, created: Date.now() };
    setLibrary((l) => [p, ...l]);
    stopMic();
    setScreen({ name: "prog", id: p.id });
    history.replaceState({ screen: "prog" }, "", "#prog");
  };

  const openProg = (id: string) => {
    setScreen({ name: "prog", id });
    history.pushState({ screen: "prog" }, "", "#prog");
  };

  const updateProg = (id: string, patch: Partial<Progression>) => setLibrary((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const deleteProg = (p: Progression) => {
    if (!window.confirm(`Supprimer « ${p.name} » ?`)) return;
    setLibrary((l) => l.filter((x) => x.id !== p.id));
    back();
  };

  const bt = settings && isBluetooth(settings.label);
  const levelPct = Math.max(0, Math.min(100, ((level + 80) / 80) * 100));
  const gateMark = ((prefs.gateDb + 80) / 80) * 100;

  const header = (
    <header className="hdr">
      <div className="brand">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M4 17h6M4 12h6M4 7h6" fill="none" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />
          <path d="M14 17h6M14 12h6M14 7h6" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" transform="translate(0 -3)" />
        </svg>
        <span>Key Shift</span>
      </div>
      <span className="hdr-version" data-testid="version">
        v{__APP_VERSION__}
        <br />
        {__BUILD_DATE__} · {__COMMIT__}
      </span>
    </header>
  );

  const micHelp = micError && (
    <section className="help" role="alert">
      <b>{MIC_HELP[micError.code].title}</b>
      <ol>
        {MIC_HELP[micError.code].steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {micError.detail && <small className="help-detail">{micError.detail}</small>}
    </section>
  );

  const storageHelp = saveError && (
    <section className="help" role="alert">
      <b>Enregistrement impossible.</b> Le navigateur refuse le stockage local (navigation privée ou stockage plein) : la progression sera perdue à la fermeture.
    </section>
  );

  // ================= Écran de capture =================
  if (screen.name === "capture") {
    const n = chords.length + 1;
    let status: string;
    if (mic === "starting") status = "Ouverture du micro…";
    else if (mic === "off") status = "Micro coupé.";
    else if (listening) status = "J’écoute…";
    else if (proposal?.kind === "unknown") status = "Accord non reconnu. Regrattez-le, ou choisissez-le.";
    else if (proposal) status = proposal.kind === "manual" ? `Accord ${n} choisi à la main.` : `Accord ${n} entendu. Validez, ou regrattez.`;
    else status = `Grattez l’accord ${n} et laissez sonner.`;
    // Noms écrits dans l'armure de la tonalité de la progression (Bb plutôt que A# en tonalité de F).
    const stripNames = spell(chords).names;
    const withProposal = proposal?.chord ? spell([...chords, proposal.chord]).names : [];
    const propName = withProposal.length ? withProposal[withProposal.length - 1] : "";
    return (
      <div className="app">
        {header}
        <div className="subbar">
          <button className="pill" onClick={back}>
            ◀ Mes progressions
          </button>
          <span className="subbar-title">Nouvelle progression</span>
        </div>

        <section className="well strip" aria-label="Accords validés" data-testid="strip">
          {chords.length === 0 && <span className="strip-empty">Les accords validés s’alignent ici.</span>}
          {chords.map((_, i) => (
            <span key={i} className="chip">
              {stripNames[i]}
            </span>
          ))}
        </section>

        <section className="well capture" aria-live="polite">
          <div className="capture-status" data-testid="status">
            {status}
          </div>
          <button className={`capture-chord${proposal?.chord ? "" : " empty"}${listening ? " listening" : ""}`} onClick={() => setPicker(true)} aria-label="Changer l’accord" data-testid="proposal">
            {listening ? "…" : proposal?.chord ? propName : "?"}
          </button>
          <div className="capture-alts">
            {[0, 1].map((i) => {
              const c = proposal?.alts[i];
              return (
                <button key={i} className="pill alt" disabled={!c || listening} onClick={() => c && setProposal({ chord: c, alts: proposal!.alts.filter((x) => !sameChord(x, c)).concat(proposal!.chord ? [proposal!.chord] : []), kind: "manual" })}>
                  {c ? chordName(c, false) : "–"}
                </button>
              );
            })}
            <button className="pill alt" onClick={() => setPicker(true)}>
              Autre…
            </button>
          </div>
          <span className="level" aria-hidden="true">
            <span className="level-bar" style={{ width: `${levelPct}%` }} />
            <span className="level-gate" style={{ left: `${gateMark}%` }} />
          </span>
          {prefs.tuning === -1 && <div className="capture-note">Guitare un demi-ton plus bas : les noms sont ceux des formes jouées.</div>}
        </section>

        <section className="actions">
          <button className="round" onClick={() => setChords((cs) => cs.slice(0, -1))} disabled={chords.length === 0} aria-label="Retirer le dernier accord">
            <span className="round-ico">↶</span>
            <span className="round-txt">Retirer</span>
          </button>
          <button className="primary validate" onClick={validate} disabled={!proposal?.chord || listening} data-testid="validate">
            {proposal?.chord && !listening ? `Valider ${propName}` : "Valider"}
          </button>
          <button className={`round${chords.length > 0 ? " on" : ""}`} onClick={finish} disabled={chords.length === 0} data-testid="finish">
            <span className="round-ico">✓</span>
            <span className="round-txt">Terminer</span>
          </button>
        </section>

        {mic === "off" && !micError && (
          <button className="pill" onClick={() => void startMic()}>
            Rouvrir le micro
          </button>
        )}
        {micHelp}
        {bt && <div className="set-warn">Micro Bluetooth : il coupe les graves. Utilisez le micro du téléphone.</div>}

        {picker && (
          <ChordPicker
            initial={proposal?.chord ?? null}
            onClose={() => setPicker(false)}
            onPick={(c) => {
              setProposal({ chord: c, alts: proposal?.alts.filter((x) => !sameChord(x, c)) ?? [], kind: "manual" });
              setPicker(false);
            }}
          />
        )}
      </div>
    );
  }

  // ================= Écran de transposition =================
  const prog = screen.name === "prog" ? library.find((p) => p.id === screen.id) : undefined;
  if (prog) {
    const shift = prog.shift;
    const orig = spell(prog.chords);
    const moved = prog.chords.map((c) => transpose(c, shift));
    const tr = spell(moved);
    const setShift = (v: number) => updateProg(prog.id, { shift: Math.max(SHIFT_MIN, Math.min(SHIFT_MAX, v)) });
    return (
      <div className="app">
        {header}
        <div className="subbar">
          <button className="pill" onClick={back}>
            ◀ Mes progressions
          </button>
        </div>
        <input className="prog-name" value={prog.name} onChange={(e) => updateProg(prog.id, { name: e.target.value })} aria-label="Nom de la progression" maxLength={60} />
        {storageHelp}

        <section className="well rows">
          <div className="row">
            <span className="row-label">
              Original
              <small>{orig.key ? keyName(orig.key) : ""}</small>
            </span>
            <div className="row-chords orig" data-testid="original">
              {orig.names.map((n, i) => (
                <span key={i} className="chip">
                  {n}
                </span>
              ))}
            </div>
          </div>
          <div className="row">
            <span className="row-label target">
              Transposé
              <small data-testid="key">{tr.key && orig.key ? keyName(transposeKey(orig.key, shift)) : ""}</small>
            </span>
            <div className="row-chords moved" data-testid="transposed">
              {tr.names.map((n, i) => (
                <span key={i} className="chip">
                  {n}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="shift">
          <div className="shift-head">
            <span>Transposition</span>
            <span className="shift-val" data-testid="shift">
              {shiftLabel(shift)} <small>{shift === 0 ? "demi-ton" : semis(shift)}</small>
            </span>
          </div>
          <div className="shift-ctl">
            <button className="arrow" onClick={() => setShift(shift - 1)} disabled={shift <= SHIFT_MIN} aria-label="Un demi-ton plus grave" data-testid="down">
              ◀
            </button>
            <div className="shift-slider">
              <SafeSlider value={shift} min={SHIFT_MIN} max={SHIFT_MAX} step={1} onChange={setShift} ariaLabel="Transposition en demi-tons" valueText={`${shiftLabel(shift)} ${semis(shift)}`} />
              <div className="shift-scale" aria-hidden="true">
                <span>−12</span>
                <span>0</span>
                <span>+12</span>
              </div>
            </div>
            <button className="arrow" onClick={() => setShift(shift + 1)} disabled={shift >= SHIFT_MAX} aria-label="Un demi-ton plus aigu" data-testid="up">
              ▶
            </button>
          </div>
          <button className="pill reset" onClick={() => setShift(0)} disabled={shift === 0}>
            Revenir à l’original
          </button>
        </section>

        <section className="diagrams" aria-label="Doigtés de la progression transposée">
          {moved.map((c, i) => (
            <figure key={i} className="dg">
              <figcaption>{tr.names[i]}</figcaption>
              <ChordDiagram v={voicing(c)} label={tr.names[i]} />
            </figure>
          ))}
        </section>
        {prefs.tuning === -1 && <div className="set-note">Guitare un demi-ton plus bas : noms et doigtés des formes jouées.</div>}

        <button className="pill danger" onClick={() => deleteProg(prog)}>
          Supprimer cette progression
        </button>
      </div>
    );
  }

  // ================= Accueil : mes progressions + réglages =================
  return (
    <div className="app">
      {header}
      <button className="primary big" onClick={newProgression} data-testid="new">
        Nouvelle progression
      </button>
      <p className="intro">Grattez vos accords un par un devant le téléphone, validez chacun, puis transposez toute la progression d’un geste.</p>
      {micHelp}
      {storageHelp}

      <section className="lib" aria-label="Mes progressions">
        <h2>Mes progressions</h2>
        {library.length === 0 && <p className="set-note">Aucune progression enregistrée pour l’instant.</p>}
        {library.map((p) => {
          const o = spell(p.chords).names.join(" ");
          const t = spell(p.chords.map((c) => transpose(c, p.shift))).names.join(" ");
          return (
            <button key={p.id} className="lib-item" onClick={() => openProg(p.id)}>
              <span className="lib-name">{p.name}</span>
              <span className="lib-chords">{o}</span>
              {p.shift !== 0 && (
                <span className="lib-chords target">
                  {shiftLabel(p.shift)} : {t}
                </span>
              )}
            </button>
          );
        })}
      </section>

      <section className="settings">
        <h2>Réglages</h2>
        <div className="set">
          <div className="set-head">
            <span>Accordage de la guitare</span>
          </div>
          <div className="seg" role="group" aria-label="Accordage">
            <button className={`seg-btn${prefs.tuning === 0 ? " on" : ""}`} onClick={() => setPrefs({ tuning: 0 })} aria-pressed={prefs.tuning === 0}>
              Standard
            </button>
            <button className={`seg-btn${prefs.tuning === -1 ? " on" : ""}`} onClick={() => setPrefs({ tuning: -1 })} aria-pressed={prefs.tuning === -1} data-testid="tuning-down">
              Un demi-ton plus bas
            </button>
          </div>
          <div className="set-note">Un demi-ton plus bas : l’appli nomme les formes que vous jouez (forme de E = « E »), pas le son réel (Eb).</div>
        </div>
        <div className="set">
          <div className="set-head">
            <span>Micro</span>
            <span className="set-val">{settings ? settings.label || "micro par défaut" : "—"}</span>
          </div>
          {inputs.length > 1 && (
            <select value={prefs.deviceId} onChange={(e) => setPrefs({ deviceId: e.target.value })} aria-label="Entrée audio">
              <option value="">Micro par défaut</option>
              {inputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || "Entrée sans nom"}
                </option>
              ))}
            </select>
          )}
          {settings && (
            <div className="set-note">
              Traitements du navigateur : écho {settings.echoCancellation ? "actif" : "coupé"}, bruit {settings.noiseSuppression ? "actif" : "coupé"}, gain auto{" "}
              {settings.autoGainControl ? "actif" : "coupé"}.
            </div>
          )}
        </div>
        <div className="set">
          <div className="set-head">
            <span>Seuil d’écoute</span>
            <span className="set-val">{prefs.gateDb} dB</span>
          </div>
          <SafeSlider value={prefs.gateDb} min={GATE_MIN} max={GATE_MAX} step={1} onChange={(v) => setPrefs({ gateDb: v })} ariaLabel="Seuil d’écoute" valueText={`${prefs.gateDb} dB`} />
          <div className="set-note">Un coup de médiator sous ce niveau (trait sur le vumètre) est ignoré. Montez-le si la pièce est bruyante.</div>
        </div>
        <div className="set">
          <label className="set-check">
            <input type="checkbox" checked={prefs.keepAwake} onChange={(e) => setPrefs({ keepAwake: e.target.checked })} />
            <span>Garder l’écran allumé pendant l’écoute</span>
            <span className="set-val">{wake === "on" ? "actif" : wake === "unsupported" ? "non pris en charge" : "inactif"}</span>
          </label>
        </div>
        <div className="set howto">
          <div className="set-head">
            <span>Mode d’emploi</span>
          </div>
          <ol>
            <li>Posez le téléphone à moins d’un mètre de la guitare. Grattez l’accord une fois et laissez sonner une seconde.</li>
            <li>L’accord entendu s’affiche (majeur ou mineur). Validez, ou touchez une autre proposition, ou regrattez.</li>
            <li>« Terminer » enregistre la progression dans le téléphone. Le curseur la transpose demi-ton par demi-ton, doigtés compris.</li>
          </ol>
        </div>
      </section>
    </div>
  );
}
