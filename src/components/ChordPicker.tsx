// Choix manuel d'un accord (si la reconnaissance se trompe) : majeur / mineur, puis la fondamentale.
import { useState } from "react";
import { chordName, rootName, type Chord } from "../theory/chords";

interface Props {
  initial: Chord | null;
  onPick: (c: Chord) => void;
  onClose: () => void;
}

export function ChordPicker({ initial, onPick, onClose }: Props) {
  const [minor, setMinor] = useState(initial?.minor ?? false);
  return (
    <div className="picker" role="dialog" aria-label="Choisir l’accord">
      <div className="picker-head">
        <b>Choisir l’accord</b>
        <button className="pill" onClick={onClose}>
          Annuler
        </button>
      </div>
      <div className="seg" role="group" aria-label="Majeur ou mineur">
        <button className={`seg-btn${!minor ? " on" : ""}`} onClick={() => setMinor(false)} aria-pressed={!minor}>
          Majeur
        </button>
        <button className={`seg-btn${minor ? " on" : ""}`} onClick={() => setMinor(true)} aria-pressed={minor}>
          Mineur
        </button>
      </div>
      <div className="picker-grid">
        {Array.from({ length: 12 }, (_, root) => {
          const c = { root, minor };
          const flatAlt = [1, 3, 6, 8, 10].includes(root) ? rootName(root, true) : null;
          return (
            <button key={root} className={`picker-key${initial && initial.root === root && initial.minor === minor ? " on" : ""}`} onClick={() => onPick(c)} data-testid={`pick-${chordName(c, false)}`}>
              <span>{chordName(c, false)}</span>
              {flatAlt && <small>{flatAlt + (minor ? "m" : "")}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
