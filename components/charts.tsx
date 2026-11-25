'use client';
import { fmtH, sc40 } from '@/lib/scoring/core';

const W = 560, H = 230, L = 48, B = 34, T = 12, R = 16;

function axes(x0: number, x1: number, total: number, X: (v: number) => number, Y: (h: number) => number, step: number) {
  const out: React.ReactNode[] = [];
  for (let v = x0; v <= x1 + 1e-9; v += step) out.push(<g key={`x${v}`}><line className="grid" x1={X(v)} y1={T} x2={X(v)} y2={H - B} /><text x={X(v)} y={H - B + 16} textAnchor="middle">{+v.toFixed(1)}</text></g>);
  [0, 0.25, 0.5, 0.75, 1].forEach((f) => out.push(<g key={`y${f}`}><line className="grid" x1={L} y1={Y(total * f)} x2={W - R} y2={Y(total * f)} /><text x={L - 6} y={Y(total * f) + 4} textAnchor="end">{Math.round(total * f)}</text></g>));
  return out;
}

// hours left at each score on the buyer's scale, as repeats are dropped (frontier only)
export function PlanChart({ front, dots, scale }: { front: [number, number][]; dots: { t: number; score: number; hours: number; leads: number }[]; scale: number }) {
  if (front.length < 2) return <p className="hint">Dropping repeats cannot raise this set further: there is no curve to draw.</p>;
  const total = front[0][1], now = front[0][0], top = Math.min(scale, front.at(-1)![0]);
  const x0 = Math.floor(now), x1 = Math.min(scale, Math.max(x0 + 2, Math.ceil(top)));
  const X = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - R), Y = (h: number) => T + (1 - h / total) * (H - T - B);
  const thin = front.filter((_, i) => i % Math.max(1, Math.floor(front.length / 300)) === 0 || i === front.length - 1);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Hours left at each score on the buyer's scale">
      {axes(x0, x1, total, X, Y, x1 - x0 > 8 ? 2 : 1)}
      <path className="line" d={thin.map(([v, h], i) => `${i ? 'L' : 'M'}${X(Math.min(v, x1)).toFixed(1)},${Y(h).toFixed(1)}`).join('')} />
      <circle className="now" cx={X(now)} cy={Y(total)} r={6}><title>{`As submitted: ${sc40(now)} / 40 · ${fmtH(total)}`}</title></circle>
      {dots.filter((d) => d.score <= x1).map((d) => <circle key={d.t} className="pt" cx={X(d.score)} cy={Y(d.hours)} r={4.5}><title>{`${d.t} / 40: remove ${d.leads} leads · ${fmtH(d.hours)} left`}</title></circle>)}
      <text x={(L + W - R) / 2} y={H - 2} textAnchor="middle">Score on the buyer&apos;s scale (of 40)</text>
    </svg>
  );
}

// hours kept at each internal /10 score
export function MenuChart({ curve, total }: { curve: [number, number][]; total: number }) {
  if (!curve.length) return null;
  const x0 = Math.floor(curve[0][0] * 2) / 2, X = (v: number) => L + ((v - x0) / (10 - x0)) * (W - L - R), Y = (h: number) => T + (1 - h / total) * (H - T - B);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Hours kept at each diversity score">
      {axes(Math.ceil(x0), 10, total, X, Y, 10 - x0 > 6 ? 2 : 1)}
      <path className="line" d={curve.map(([v, h], i) => `${i ? 'L' : 'M'}${X(Math.min(v, 10)).toFixed(1)},${Y(h).toFixed(1)}`).join('')} />
      <text x={(L + W - R) / 2} y={H - 2} textAnchor="middle">Diversity score (of 10)</text>
    </svg>
  );
}

export function UsageChart({ days }: { days: { date: string; hours: number; cumulative: number }[] }) {
  if (!days.length) return null;
  const Wd = 720, Hd = 240, t0 = Date.parse(days[0].date), t1 = Math.max(Date.parse(days.at(-1)!.date), t0 + 864e5), top = days.at(-1)!.cumulative, ymax = Math.ceil(top / 500) * 500 || 1;
  const X = (d: string) => 56 + ((Date.parse(d) - t0) / (t1 - t0)) * (Wd - 76), Y = (h: number) => 14 + (1 - h / ymax) * (Hd - 48);
  let path = `M${X(days[0].date)},${Y(0)}`, prev = 0;
  days.forEach((d) => { path += `L${X(d.date)},${Y(prev)}L${X(d.date)},${Y(d.cumulative)}`; prev = d.cumulative; });
  return (
    <svg className="chart" viewBox={`0 0 ${Wd} ${Hd}`} role="img" aria-label="Distinct hours processed, cumulative">
      {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line className="grid" x1={56} x2={Wd - 20} y1={Y(ymax * f)} y2={Y(ymax * f)} /><text x={50} y={Y(ymax * f) + 4} textAnchor="end">{Math.round(ymax * f)}</text></g>)}
      <path className="line" d={path} />
      {days.map((d) => <circle key={d.date} className="pt" cx={X(d.date)} cy={Y(d.cumulative)} r={4}><title>{`${d.date}: ${fmtH(d.hours)} that day, ${fmtH(d.cumulative)} total`}</title></circle>)}
    </svg>
  );
}
