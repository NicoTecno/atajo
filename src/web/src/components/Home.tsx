import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ALIAS_PATTERN,
  PASSWORD_MAX,
  PASSWORD_MIN,
  URL_MAX,
  type CreatedLink,
  type LinkSummary,
} from '../../../shared/types.ts';
import { api, RequestError } from '../api.ts';
import { bare, clicks, expiryText } from '../format.ts';
import { panelPath, remember, savedLinks, type SavedLink } from '../storage.ts';
import { CopyButton } from './CopyButton.tsx';
import { Plate } from './Plate.tsx';

const HOUR = 3_600_000;
const EXPIRY = [
  { value: '', label: 'Nunca' },
  { value: String(HOUR), label: 'En 1 hora' },
  { value: String(24 * HOUR), label: 'En 1 día' },
  { value: String(7 * 24 * HOUR), label: 'En 7 días' },
  { value: String(30 * 24 * HOUR), label: 'En 30 días' },
  { value: 'custom', label: 'En una fecha concreta' },
];

export function Home() {
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [links, setLinks] = useState<(LinkSummary & SavedLink)[] | null>(null);
  const [listError, setListError] = useState('');

  const refresh = useCallback(async () => {
    const saved = savedLinks();
    if (saved.length === 0) return setLinks([]);
    try {
      const found = new Map((await api.summary(saved)).links.map((l) => [l.slug, l]));
      setLinks(saved.flatMap((s) => (found.has(s.slug) ? [{ ...found.get(s.slug)!, ...s }] : [])));
      setListError('');
    } catch (error) {
      setListError((error as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  return (
    <main>
      <section className="sign" aria-labelledby="title">
        <h1 id="title">Acorta un enlace y mira quién llega</h1>
        <p className="lead">Cuenta los clics por país y dispositivo. Ponle fecha de caducidad o contraseña si quieres.</p>
        <ShortenForm
          onCreated={(link) => {
            remember({ slug: link.slug, key: link.manageKey });
            setCreated(link);
            void refresh();
          }}
        />
        {created && <Result link={created} />}
      </section>

      <section className="links" aria-labelledby="links-title">
        <h2 id="links-title">Tus enlaces</h2>
        {listError && <p className="error" role="alert">{listError}</p>}
        {links?.length === 0 && (
          <p className="muted">Aquí aparecerán los enlaces que crees desde este navegador, con sus clics.</p>
        )}
        {links && links.length > 0 && (
          <ul>
            {links.map((link) => (
              <li key={link.slug}>
                <div className="link-main">
                  <a className="short" href={panelPath(link)}>
                    {bare(link.shortUrl)}
                  </a>
                  <span className="destination">{link.url}</span>
                  <span className="meta">
                    <Plate link={link} />
                    {link.expiresAt !== null && <span>{expiryText(link)}</span>}
                  </span>
                </div>
                <span className="count">{clicks(link.clicks)}</span>
                <div className="actions">
                  <CopyButton text={link.shortUrl} label="Copiar" />
                  <a className="button" href={panelPath(link)}>
                    Estadísticas
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function ShortenForm({ onCreated }: { onCreated: (link: CreatedLink) => void }) {
  const [url, setUrl] = useState('');
  const [alias, setAlias] = useState('');
  const [password, setPassword] = useState('');
  const [expiry, setExpiry] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const full = /^[a-z][a-z0-9+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    let expiresAt: number | null = null;
    if (expiry === 'custom') expiresAt = new Date(date).getTime();
    else if (expiry) expiresAt = Date.now() + Number(expiry);
    if (expiresAt !== null && !(expiresAt > Date.now())) {
      return setError({ field: 'expiry', message: 'Elige una fecha y hora futuras.' });
    }
    setBusy(true);
    try {
      const link = await api.create({
        url: full,
        alias: alias.trim() || undefined,
        password: password || undefined,
        expiresAt,
      });
      onCreated(link);
      setUrl('');
      setAlias('');
      setPassword('');
      setExpiry('');
      setDate('');
    } catch (e) {
      const code = e instanceof RequestError ? e.code : '';
      const field =
        { invalid_url: 'url', invalid_alias: 'alias', alias_taken: 'alias', invalid_password: 'password', invalid_expiry: 'expiry' }[
          code
        ] ?? 'form';
      setError({ field, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const invalid = (field: string) =>
    error?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'form-error' } : {};

  return (
    <form onSubmit={submit}>
      <label className="sr-only" htmlFor="url">Dirección larga</label>
      <div className="url-row">
        <input
          id="url"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={URL_MAX}
          placeholder="Pega aquí la dirección larga"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          {...invalid('url')}
        />
        <button type="submit" disabled={busy}>
          {busy ? 'Acortando…' : 'Acortar enlace'}
        </button>
      </div>

      <div className="options">
        <div>
          <label htmlFor="alias">Alias (opcional)</label>
          <input
            id="alias"
            type="text"
            autoCapitalize="none"
            spellCheck={false}
            pattern={ALIAS_PATTERN.source.slice(1, -1).replace('_-', '_\\-')}
            title="De 3 a 32 letras, números, guiones o guiones bajos"
            placeholder="mi-oferta"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            {...invalid('alias')}
          />
        </div>
        <div>
          <label htmlFor="expiry">Caduca</label>
          <select id="expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)} {...invalid('expiry')}>
            {EXPIRY.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        {expiry === 'custom' && (
          <div>
            <label htmlFor="date">Fecha y hora</label>
            <input id="date" type="datetime-local" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        )}
        <div>
          <label htmlFor="password">Contraseña (opcional)</label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...invalid('password')}
          />
        </div>
      </div>
      {error && (
        <p className="form-error" id="form-error" role="alert">
          {error.message}
        </p>
      )}
    </form>
  );
}

function Result({ link }: { link: CreatedLink }) {
  const saved = { slug: link.slug, key: link.manageKey };
  return (
    <div className="result" role="status" key={link.slug}>
      <p className="from">{link.url}</p>
      <p className="to">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 19 18 6M8 5h11v11" />
        </svg>
        <a href={link.shortUrl} target="_blank" rel="noreferrer">
          {bare(link.shortUrl)}
        </a>
      </p>
      <div className="actions">
        <CopyButton text={link.shortUrl} label="Copiar enlace" className="button solid" />
        <a className="button" href={panelPath(saved)}>Ver estadísticas</a>
        <CopyButton text={window.location.origin + panelPath(saved)} label="Copiar enlace privado del panel" />
      </div>
      <p className="note">
        El enlace privado del panel es la única forma de ver las estadísticas desde otro navegador. Guárdalo si te
        importan.
      </p>
    </div>
  );
}
