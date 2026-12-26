import { useEffect, useState } from 'react';
import type { Stats } from '../../../shared/types.ts';
import { api, RequestError } from '../api.ts';
import { bare, countryName, deviceName, expiryText, formatDateTime, number } from '../format.ts';
import { forget, remember, savedLinks } from '../storage.ts';
import { DailyChart, Ranking } from './Charts.tsx';
import { CopyButton } from './CopyButton.tsx';
import { Plate } from './Plate.tsx';

function keyFor(slug: string): string {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('k');
  return fromHash ?? savedLinks().find((l) => l.slug === slug)?.key ?? '';
}

export function Panel({ slug }: { slug: string }) {
  const [key] = useState(() => keyFor(slug));
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<RequestError | null>(null);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api
      .stats(slug, key, days, controller.signal)
      .then((result) => {
        remember({ slug, key });
        setStats(result);
        setError(null);
        setLoading(false);
      })
      .catch((e: RequestError) => {
        if (controller.signal.aborted) return;
        setError(e);
        setLoading(false);
      });
    return () => controller.abort();
  }, [slug, key, days, version]);

  const remove = async () => {
    try {
      await api.remove(slug, key);
      forget(slug);
      window.location.assign('/');
    } catch (e) {
      setError(e as RequestError);
      setConfirming(false);
    }
  };

  if (!stats) {
    return (
      <main>
        {error ? (
          <section className="empty">
            <h1>No se pueden ver estas estadísticas</h1>
            <p>{error.message} Abre el panel con el enlace privado que copiaste al crear el enlace.</p>
            <a className="button solid" href="/">Volver al inicio</a>
          </section>
        ) : (
          <p className="muted" role="status">Cargando estadísticas…</p>
        )}
      </main>
    );
  }

  const { link } = stats;
  return (
    <main>
      <section className="sign compact">
        <h1>
          <a href={link.shortUrl} target="_blank" rel="noreferrer">{bare(link.shortUrl)}</a>
        </h1>
        <p className="from">{link.url}</p>
        <p className="meta">
          <Plate link={link} />
          <span>{expiryText(link)}</span>
          <span>Creado el {formatDateTime(link.createdAt)}</span>
        </p>
        <div className="actions">
          <CopyButton text={link.shortUrl} label="Copiar enlace" className="button solid" />
          <CopyButton text={window.location.origin + `/panel/${slug}#k=${key}`} label="Copiar enlace privado del panel" />
        </div>
      </section>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Periodo">
          {[7, 30, 90].map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
              {n} días
            </button>
          ))}
        </div>
        <button type="button" className="button" onClick={() => setVersion((v) => v + 1)} disabled={loading}>
          {loading ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>
      {error && <p className="error" role="alert">{error.message}</p>}

      <dl className="figures">
        <div><dt>Clics en {stats.days} días</dt><dd>{number.format(stats.period)}</dd></div>
        <div><dt>Clics desde el inicio</dt><dd>{number.format(stats.total)}</dd></div>
        <div><dt>Bots en el periodo (aparte)</dt><dd>{number.format(stats.bots)}</dd></div>
        <div><dt>Último clic</dt><dd className="small">{stats.lastClickAt ? formatDateTime(stats.lastClickAt) : 'Ninguno todavía'}</dd></div>
      </dl>

      <section className="block" aria-busy={loading}>
        <h2>Clics por día</h2>
        <DailyChart series={stats.series} />
      </section>

      <div className="rankings">
        <Ranking title="Países" rows={stats.countries} name={countryName} />
        <Ranking title="Dispositivos" rows={stats.devices} name={deviceName} />
        <Ranking title="Origen" rows={stats.referrers} name={(k) => k || 'Directo o desconocido'} />
        <Ranking title="Navegadores" rows={stats.browsers} name={(k) => k} />
        <Ranking title="Sistemas" rows={stats.systems} name={(k) => k} />
      </div>

      <section className="danger">
        {confirming ? (
          <>
            <p>Se borrarán el enlace y todas sus estadísticas. No se puede deshacer.</p>
            <button type="button" className="button destructive" onClick={remove}>Borrar definitivamente</button>
            <button type="button" className="button" onClick={() => setConfirming(false)}>Cancelar</button>
          </>
        ) : (
          <button type="button" className="text-button stop-text" onClick={() => setConfirming(true)}>
            Borrar enlace
          </button>
        )}
      </section>
    </main>
  );
}
