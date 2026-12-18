// Diagramme de doigté (SVG) : 6 cordes verticales, 4 cases, sillet épais en 1re position,
// sinon numéro de la première case à gauche. Barré en bande arrondie, ronds pour les autres doigts,
// o / x au-dessus des cordes à vide / non jouées.
import { baseFret, type Voicing } from "../theory/voicings";

const FRETS = 4;
const W = 84;
const H = 100;
const LEFT = 16;
const RIGHT = 8;
const TOP = 18;
const BOTTOM = 6;
const sx = (W - LEFT - RIGHT) / 5;
const fy = (H - TOP - BOTTOM) / FRETS;

export function ChordDiagram({ v, label }: { v: Voicing; label: string }) {
  const base = baseFret(v);
  const x = (s: number) => LEFT + s * sx;
  const y = (fret: number) => TOP + (fret - base + 0.5) * fy;
  return (
    <svg className="diagram" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Doigté ${label}`}>
      {base > 1 && (
        <text x={LEFT - 6} y={TOP + fy * 0.5 + 4} className="dg-fret" textAnchor="end">
          {base}
        </text>
      )}
      {Array.from({ length: FRETS + 1 }, (_, i) => (
        <line key={`f${i}`} x1={LEFT} x2={W - RIGHT} y1={TOP + i * fy} y2={TOP + i * fy} className={i === 0 && base === 1 ? "dg-nut" : "dg-line"} />
      ))}
      {Array.from({ length: 6 }, (_, s) => (
        <line key={`s${s}`} x1={x(s)} x2={x(s)} y1={TOP} y2={H - BOTTOM} className="dg-line" />
      ))}
      {v.barre > 0 && <rect x={x(v.barreFrom) - 5} y={y(v.barre) - 5} width={x(5) - x(v.barreFrom) + 10} height={10} rx={5} className="dg-dot" />}
      {v.frets.map((f, s) => {
        if (f < 0) return <text key={s} x={x(s)} y={TOP - 6} className="dg-mark" textAnchor="middle">×</text>;
        if (f === 0) return <circle key={s} cx={x(s)} cy={TOP - 9} r={3.2} className="dg-open" />;
        if (v.barre > 0 && f === v.barre && s >= v.barreFrom) return null;
        return <circle key={s} cx={x(s)} cy={y(f)} r={5} className="dg-dot" />;
      })}
    </svg>
  );
}
