import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import formbody from '@fastify/formbody';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import {
  ALIAS_PATTERN,
  PASSWORD_MAX,
  PASSWORD_MIN,
  URL_MAX,
  type CreatedLink,
  type CreateLinkBody,
  type LinkInfo,
  type LinkSummary,
} from '../shared/types.ts';
import type { Config } from './config.ts';
import type { LinkRow, Store } from './db.ts';
import { messagePage, passwordPage } from './pages.ts';
import { hashKey, hashPassword, ipBucket, keyMatches, newManageKey, randomSlug, verifyPassword } from './security.ts';
import { buildStats, isTimeZone } from './stats.ts';
import { describeAgent, referrerHost, UNKNOWN, type CountryLookup } from './visitor.ts';

export interface AppDeps {
  config: Config;
  store: Store;
  lookupCountry: CountryLookup;
  logger?: boolean;
}

const RESERVED = new Set(['api', 'panel', 'assets', 'admin', 'static', 'health', 'login']);
const MAX_EXPIRY = 10 * 365 * 86_400_000;

class HttpError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function buildApp({ config, store, lookupCountry, logger = false }: AppDeps) {
  const secure = config.baseUrl.startsWith('https:');
  const options: FastifyServerOptions = {
    // Ni la IP ni las cabeceras de los visitantes acaban en los registros.
    logger: logger && {
      serializers: { req: (req) => ({ method: req.method, url: req.url }) },
    },
    // Se confía en N saltos contando desde el servidor; con 0 se ignora X-Forwarded-For.
    trustProxy: config.trustProxy ? (_address, hop) => hop < config.trustProxy : false,
    bodyLimit: 32 * 1024,
  };
  const app = Fastify(options);

  const cspDirectives = {
    'default-src': ["'self'"],
    'img-src': ["'self'", 'data:'],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'upgrade-insecure-requests': secure ? [] : null,
  };
  await app.register(helmet, {
    contentSecurityPolicy: { directives: cspDirectives },
    strictTransportSecurity: secure,
  });
  await app.register(formbody);
  await app.register(rateLimit, {
    global: true,
    max: config.rateLimit.global,
    timeWindow: 60_000,
    keyGenerator: (req) => ipBucket(req.ip),
    errorResponseBuilder: (_req, context) =>
      new HttpError(
        context.statusCode,
        'rate_limited',
        `Demasiadas peticiones. Vuelve a intentarlo en ${Math.ceil(context.ttl / 1000)} s.`,
      ),
  });

  const sendPage = (reply: FastifyReply, status: number, html: string) =>
    reply.code(status).header('cache-control', 'no-store').type('text/html; charset=utf-8').send(html);

  app.setErrorHandler((error: FastifyError | HttpError, req, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) req.log.error(error);
    const invalid = 'validation' in error && Boolean(error.validation);
    const message = invalid
      ? 'Revisa los datos enviados.'
      : status >= 500
        ? 'Error del servidor. Inténtalo de nuevo.'
        : error instanceof HttpError
          ? error.message
          : 'Petición no válida.';
    const code = error instanceof HttpError ? error.code : invalid ? 'invalid_request' : 'error';
    if (req.url.startsWith('/api/')) return reply.code(status).send({ error: code, message });
    return sendPage(reply, status, messagePage(status === 429 ? 'Vas muy deprisa' : 'No se pudo abrir', message, 'works'));
  });

  app.setNotFoundHandler({ preHandler: app.rateLimit() }, (req, reply) => {
    if (req.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'not_found', message: 'No existe.' });
    }
    return notFound(reply);
  });

  const notFound = (reply: FastifyReply) =>
    sendPage(reply, 404, messagePage('Este enlace no existe', 'Comprueba que está bien escrito.', 'stop'));

  const isExpired = (row: LinkRow) => row.expires_at !== null && row.expires_at <= Date.now();

  const toInfo = (row: LinkRow): LinkInfo => ({
    slug: row.slug,
    shortUrl: `${config.baseUrl}/${row.slug}`,
    url: row.url,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    hasPassword: row.password_hash !== null,
    status: isExpired(row) ? 'expired' : 'active',
  });

  function parseDestination(value: string): string {
    let url: URL;
    try {
      url = new URL(value.trim());
    } catch {
      throw new HttpError(400, 'invalid_url', 'Escribe una dirección completa, por ejemplo https://ejemplo.com.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new HttpError(400, 'invalid_url', 'Solo se pueden acortar direcciones http y https.');
    }
    if (url.username || url.password) {
      throw new HttpError(400, 'invalid_url', 'Quita el usuario y la contraseña de la dirección.');
    }
    if (url.host === new URL(config.baseUrl).host) {
      throw new HttpError(400, 'invalid_url', 'Esa dirección ya es un enlace de Atajo.');
    }
    if (url.href.length > URL_MAX) {
      throw new HttpError(400, 'invalid_url', 'La dirección es demasiado larga.');
    }
    return url.href;
  }

  /** El enlace solo se devuelve a quien tiene su clave de gestión. */
  function authorize(req: FastifyRequest<{ Params: { slug: string } }>): LinkRow {
    const key = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(req.headers.authorization ?? '')?.[1];
    const row = store.findLink(req.params.slug);
    if (!key || !row || !keyMatches(key, row.manage_hash)) {
      throw new HttpError(404, 'not_found', 'No hay ningún enlace con ese código y esa clave.');
    }
    return row;
  }

  app.get('/api/health', { config: { rateLimit: false } }, async () => ({ ok: true }));

  app.post<{ Body: CreateLinkBody }>(
    '/api/links',
    {
      config: { rateLimit: { max: config.rateLimit.create, timeWindow: 60_000 } },
      schema: {
        body: {
          type: 'object',
          required: ['url'],
          additionalProperties: false,
          properties: {
            url: { type: 'string', minLength: 1, maxLength: URL_MAX },
            alias: { type: 'string', maxLength: 64 },
            password: { type: 'string', maxLength: PASSWORD_MAX },
            expiresAt: { type: ['integer', 'null'] },
          },
        },
      },
    },
    async (req, reply) => {
      const url = parseDestination(req.body.url);
      const alias = req.body.alias?.trim() || undefined;
      const password = req.body.password || undefined;
      const expiresAt = req.body.expiresAt ?? null;
      const now = Date.now();

      if (alias && (!ALIAS_PATTERN.test(alias) || RESERVED.has(alias.toLowerCase()))) {
        throw new HttpError(400, 'invalid_alias', 'El alias admite de 3 a 32 letras, números, guiones o guiones bajos.');
      }
      if (password && password.length < PASSWORD_MIN) {
        throw new HttpError(400, 'invalid_password', `La contraseña necesita al menos ${PASSWORD_MIN} caracteres.`);
      }
      if (expiresAt !== null && (expiresAt <= now || expiresAt > now + MAX_EXPIRY)) {
        throw new HttpError(400, 'invalid_expiry', 'La caducidad tiene que ser una fecha futura (máximo 10 años).');
      }

      const manageKey = newManageKey();
      const base = {
        url,
        password_hash: password ? await hashPassword(password) : null,
        manage_hash: hashKey(manageKey),
        created_at: now,
        expires_at: expiresAt,
      };

      let slug = alias ?? randomSlug();
      let created = store.createLink({ ...base, slug });
      for (let attempt = 0; !created && !alias && attempt < 5; attempt++) {
        slug = randomSlug(7);
        created = store.createLink({ ...base, slug });
      }
      if (!created) throw new HttpError(409, 'alias_taken', 'Ese alias ya está en uso. Prueba con otro.');

      const body: CreatedLink = { ...toInfo(store.findLink(slug)!), manageKey };
      return reply.code(201).send(body);
    },
  );

  app.post<{ Body: { links: { slug: string; key: string }[] } }>(
    '/api/links/summary',
    {
      schema: {
        body: {
          type: 'object',
          required: ['links'],
          properties: {
            links: {
              type: 'array',
              maxItems: 100,
              items: {
                type: 'object',
                required: ['slug', 'key'],
                properties: { slug: { type: 'string', maxLength: 32 }, key: { type: 'string', maxLength: 128 } },
              },
            },
          },
        },
      },
    },
    async (req) => {
      const links: LinkSummary[] = [];
      for (const { slug, key } of req.body.links) {
        const row = store.findLink(slug);
        if (row && keyMatches(key, row.manage_hash)) {
          links.push({ ...toInfo(row), clicks: store.totals(row.id, 0).total });
        }
      }
      return { links };
    },
  );

  app.get<{ Params: { slug: string }; Querystring: { days: number; tz: string } }>(
    '/api/links/:slug/stats',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            days: { type: 'integer', enum: [7, 30, 90], default: 30 },
            tz: { type: 'string', maxLength: 64, default: 'UTC' },
          },
        },
      },
    },
    async (req, reply) => {
      const row = authorize(req);
      const { days, tz } = req.query;
      reply.header('cache-control', 'no-store');
      return buildStats(store, row, toInfo(row), days, isTimeZone(tz) ? tz : 'UTC');
    },
  );

  app.delete<{ Params: { slug: string } }>('/api/links/:slug', async (req, reply) => {
    store.deleteLink(authorize(req).id);
    return reply.code(204).send();
  });

  function redirect(req: FastifyRequest, reply: FastifyReply, row: LinkRow, referrer: string, status: 302 | 303) {
    // HEAD lo usan los comprobadores de enlaces: no es un clic.
    if (req.method !== 'HEAD') {
      const header = config.countryHeader ? req.headers[config.countryHeader] : undefined;
      const fromCdn = typeof header === 'string' && /^[A-Za-z]{2}$/.test(header) ? header.toUpperCase() : null;
      try {
        store.recordClick(row.id, {
          ts: Date.now(),
          country: fromCdn ?? lookupCountry(req.ip) ?? UNKNOWN,
          referrer,
          ...describeAgent(req.headers['user-agent'] ?? ''),
        });
      } catch (error) {
        // Si fallan las estadísticas, el visitante llega igualmente a su destino.
        req.log.error(error);
      }
    }
    return reply
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'strict-origin-when-cross-origin')
      .header('x-robots-tag', 'noindex')
      .redirect(row.url, status);
  }

  /** Responde si el enlace no se puede abrir; si no, devuelve la fila. */
  function openable(slug: string, reply: FastifyReply): LinkRow | null {
    const row = ALIAS_PATTERN.test(slug) ? store.findLink(slug) : undefined;
    if (!row) {
      notFound(reply);
      return null;
    }
    if (isExpired(row)) {
      sendPage(reply, 410, messagePage('Este enlace ha caducado', 'Pide uno nuevo a quien te lo envió.', 'works'));
      return null;
    }
    return row;
  }

  // El navegador aplica form-action también al destino de la redirección tras el POST.
  const gate = (reply: FastifyReply, status: number, slug: string, referrer: string, error?: string) => {
    // Se parte de la política de helmet y solo se relaja esa directiva.
    const csp = String(reply.getHeader('content-security-policy')).replace(
      "form-action 'self'",
      "form-action 'self' https: http:",
    );
    reply.header('content-security-policy', csp).header('referrer-policy', 'same-origin');
    return sendPage(reply, status, passwordPage(slug, referrer, error));
  };

  app.get<{ Params: { slug: string } }>('/:slug', async (req, reply) => {
    const row = openable(req.params.slug, reply);
    if (!row) return reply;
    const referrer = referrerHost(req.headers.referer);
    if (row.password_hash) return gate(reply, 200, row.slug, referrer);
    return redirect(req, reply, row, referrer, 302);
  });

  app.post<{ Params: { slug: string }; Body: { password?: unknown; ref?: unknown } | undefined }>(
    '/:slug',
    { config: { rateLimit: { max: config.rateLimit.unlock, timeWindow: 60_000 } } },
    async (req, reply) => {
      const row = openable(req.params.slug, reply);
      if (!row) return reply;
      const ref = typeof req.body?.ref === 'string' && req.body.ref ? referrerHost(`https://${req.body.ref}`) : '';
      if (row.password_hash) {
        const password = req.body?.password;
        const ok =
          typeof password === 'string' &&
          password.length <= PASSWORD_MAX &&
          (await verifyPassword(password, row.password_hash));
        if (!ok) return gate(reply, 401, row.slug, ref, 'Contraseña incorrecta.');
      }
      return redirect(req, reply, row, ref, 303);
    },
  );

  const serverFile = (path: string) => fileURLToPath(new URL(path, import.meta.url));
  const css = await readFile(serverFile('./pages.css'));
  const font = await readFile(
    fileURLToPath(import.meta.resolve('@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2')),
  );
  app.get('/_/pages.css', async (_req, reply) => reply.type('text/css; charset=utf-8').send(css));
  app.get('/_/overpass.woff2', async (_req, reply) =>
    reply.header('cache-control', 'public, max-age=31536000, immutable').type('font/woff2').send(font),
  );

  const webRoot = serverFile('../../dist/web');
  if (existsSync(webRoot)) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false, index: false });
    const spa = async (_req: FastifyRequest, reply: FastifyReply) => reply.sendFile('index.html');
    app.get('/', spa);
    app.get('/panel/:slug', spa);
  }

  return app;
}
