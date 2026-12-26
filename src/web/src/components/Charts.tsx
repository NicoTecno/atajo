import { useState } from 'react';
import type { Bucket } from '../../../shared/types.ts';
import { clicks, formatDay, number } from '../format.ts';

/** Tope del eje: un número redondo cuya mitad también sea entera. */
function niceMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  const step = [1, 2, 4, 6, 8, 10].find((s) => s * power >= value) ?? 10;
  return Math.max(2, step * power);
}

export function DailyChart({ series }: { series: Bucket[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...series.map((s) => s.clicks)));
  const point = active === null ? null : series[active];
  const ticks = [0, Math.floor((series.length - 1) / 2), series.length - 1];

  return (
    <>
      <div className="chart">
        <div className="y-axis" aria-hidden="true">
          <span>{number.format(max)}</span>
          <span>{number.format(max / 2)}</span>
          <span>0</span>
        </div>
        <div
          className="plot"
          tabIndex={0}
          role="group"
          aria-label="Clics por día. Usa las flechas para recorrerlos."
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (!move) return;
            e.preventDefault();
            setActive((i) => Math.min(series.length - 1, Math.max(0, (i ?? series.length) + move)));
          }}
        >
          {series.map((s, i) => (
            <div key={s.key} className={`column ${active === i ? 'on' : ''}`} onPointerEnter={() => setActive(i)}>
              <div className="bar" style={{ height: `${(s.clicks / max) * 100}%` }} />
            </div>
          ))}
          {point && (
            <div
              className="tooltip"
              style={{ left: `${((active! + 0.5) / series.length) * 100}%`, translate: `${-(active! + 0.5) / series.length * 100}%` }}
            >
              <strong>{clicks(point.clicks)}</strong>
              <span>{formatDay(point.key)}</span>
            </div>
          )}
        </div>
        <div className="x-axis" aria-hidden="true">
          {ticks.map((i) => (
            <span key={i}>{formatDay(series[i]!.key)}</span>
          ))}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{point ? `${formatDay(point.key)}: ${clicks(point.clicks)}` : ''}</p>
      <details>
        <summary>Ver como tabla</summary>
        <table>
          <thead>
            <tr><th scope="col">Día</th><th scope="col">Clics</th></tr>
          </thead>
          <tbody>
            {[...series].reverse().map((s) => (
              <tr key={s.key}><td>{formatDay(s.key)}</td><td>{number.format(s.clicks)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

export function Ranking({ title, rows, name }: { title: string; rows: Bucket[]; name: (key: string) => string }) {
  const [all, setAll] = useState(false);
  const total = rows.reduce((sum, r) => sum + r.clicks, 0);
  const max = Math.max(1, ...rows.map((r) => r.clicks));

  return (
    <section className="ranking">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="muted">Sin clics en este periodo.</p>
      ) : (
        <ol>
          {(all ? rows : rows.slice(0, 6)).map((row) => (
            <li key={row.key}>
              <span className="name">{name(row.key)}</span>
              <span className="value">
                {number.format(row.clicks)}
                <small>{Math.round((row.clicks / total) * 100)} %</small>
              </span>
              <span className="track" aria-hidden="true">
                <span style={{ width: `${(row.clicks / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {rows.length > 6 && (
        <button type="button" className="text-button" onClick={() => setAll(!all)}>
          {all ? 'Ver menos' : `Ver los ${rows.length}`}
        </button>
      )}
    </section>
  );
}
