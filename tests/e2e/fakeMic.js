// Faux micro injecté avant le chargement de la page : getUserMedia renvoie un flux Web Audio (bruit de fond faible).
// window.__strum("G") joue dans ce flux un accord gratté, fabriqué par e2e.cjs avec les vraies notes de guitare
// (tests/fixtures/notes, CC0) et transmis dans window.__chords (nom → échantillons à 22 050 Hz).
// window.__fakeDeny = "NotAllowedError" simule un refus.
(() => {
  navigator.mediaDevices.enumerateDevices = async () => [
    { kind: "audioinput", deviceId: "fake", groupId: "g", label: "Micro de test (synthétique)", toJSON() {} },
  ];
  navigator.mediaDevices.getUserMedia = async () => {
    if (window.__fakeDeny) throw new DOMException("Permission denied", window.__fakeDeny);
    const ctx = new AudioContext();
    await ctx.resume();
    const sr = ctx.sampleRate;
    const dest = ctx.createMediaStreamDestination();
    const nb = ctx.createBuffer(1, sr * 2, sr);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.0005;
    const ns = ctx.createBufferSource();
    ns.buffer = nb;
    ns.loop = true;
    ns.connect(dest);
    ns.start();
    window.__strum = (name) => {
      const src = window.__chords[name];
      const b = ctx.createBuffer(1, src.length, 22050);
      b.getChannelData(0).set(src);
      const s = ctx.createBufferSource();
      s.buffer = b;
      const g = ctx.createGain();
      g.gain.value = 0.3;
      s.connect(g).connect(dest);
      s.start();
    };
    const track = dest.stream.getAudioTracks()[0];
    const orig = track.getSettings.bind(track);
    track.getSettings = () => ({ ...orig(), echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: sr });
    Object.defineProperty(track, "label", { value: "Micro de test (synthétique)" });
    return dest.stream;
  };
})();
