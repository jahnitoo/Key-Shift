// Prépare les vraies notes de guitare qui servent aux tests de reconnaissance d'accords
// (à lancer à la main, jamais par le build ; résultat versionné dans tests/fixtures/notes/).
// Source : Karoryfer Samples, guitare Höfner Club (« black », notes « twang », jeu forte, rr1),
// dépôt GitHub sfzinstruments/karoryfer.black-and-green-guitars, licence CC0 1.0 (domaine public).
// Piège connu (What The Freq) : les fichiers sont nommés une octave AU-DESSUS de la note réelle (twang_e3 = Mi2 = MIDI 40).
// Piège : le .gitattributes de ce dépôt (« * text eol=crlf ») corrompt les WAV au checkout (0x0A → 0x0D 0x0A).
// Extraire chaque fichier par « git cat-file blob HEAD:<chemin> > <chemin> » après un clone sans blobs.
// Usage : node scripts/build-fixtures.mjs <dossier karoryfer.black-and-green-guitars>
// Sortie : tests/fixtures/notes/m<MIDI>.wav, mono, 22 050 Hz, 16 bits, 1,6 s depuis l'attaque, fondu de fin.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

const [src] = process.argv.slice(2);
if (!src) throw new Error("Usage : node scripts/build-fixtures.mjs <karoryfer.black-and-green-guitars>");
const OUT = path.resolve("tests/fixtures/notes");
mkdirSync(OUT, { recursive: true });
const NAMES = ["c", "db", "d", "eb", "e", "f", "gb", "g", "ab", "a", "bb", "b"];

// MIDI 40 (Mi2, corde grave à vide) à 72 (Do5) : toutes les notes des voicings de src/theory/voicings.ts.
for (let midi = 40; midi <= 72; midi++) {
  const fileOctave = Math.floor(midi / 12); // octave réelle + 1
  const file = `${src}/Samples/black/ord/twang_${NAMES[midi % 12]}${fileOctave}_f_rr1.wav`;
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-i", file,
    // Calage sur l'attaque (silence de tête retiré), mono, 1,6 s, fondu de 0,2 s.
    "-af", "silenceremove=start_periods=1:start_threshold=-50dB,atrim=0:1.6,afade=t=out:st=1.4:d=0.2,aresample=22050:resampler=soxr",
    "-ac", "1", "-c:a", "pcm_s16le", path.join(OUT, `m${midi}.wav`),
  ]);
  console.log(`m${midi} <- ${path.basename(file)}`);
}
