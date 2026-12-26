import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { describe, test } from 'node:test';
import { buildApp } from '../src/server/app.ts';
import { loadConfig } from '../src/server/config.ts';
import { openStore } from '../src/server/db.ts';
import { ipBucket, verifyPassword, hashPassword } from '../src/server/security.ts';
import { createCountryLookup } from '../src/server/visitor.ts';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

async function setup(env: Record<string, string> = {}) {
  const store = openStore(':memory:');
  const app = await buildApp({
    config: loadConfig({
      BASE_URL: 'http://atajo.test',
      RATE_LIMIT_CREATE: '100',
      RATE_LIMIT_UNLOCK: '100',
      ...env,
    }),
    store,
    lookupCountry: (ip) => (ip.startsWith('203.') ? 'ES' : 'ZZ'),
  });
  const create = async (body: Record<string, unknown> = {}) => {
    const res = await app.inject({ method: 'POST', url: '/api/links', payload: { url: 'https://example.com/x', ...body } });
    return { res, body: res.json() };
  };
  const stats = async (slug: string, key: string) =>
    (
      await app.inject({
        url: `/api/links/${slug}/stats?days=7&tz=Europe/Madrid`,
        headers: { authorization: `Bearer ${key}` },
      })
    ).json();
  const unlock = (slug: string, password: string) =>
    app.inject({
      method: 'POST',
      url: `/${slug}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': WINDOWS },
      payload: new URLSearchParams({ password }).toString(),
    });
  return { app, store, create, stats, unlock };
}

describe('crear enlaces', () => {
  test('devuelve el enlace corto y una clave de gestión', async () => {
    const { create } = await setup();
    const { res, body } = await create();
    assert.equal(res.statusCode, 201);
    assert.match(body.shortUrl, /^http:\/\/atajo\.test\/[A-Za-z0-9]{6}$/);
    assert.equal(body.manageKey.length, 32);
    assert.equal(body.hasPassword, false);
  });

  test('rechaza destinos peligrosos o en bucle', async () => {
    const { create } = await setup();
    for (const url of ['javascript:alert(1)', 'data:text/html,hola', 'ftp://x.com', 'nada', 'http://atajo.test/abc', 'https://a:b@x.com']) {
      const { res, body } = await create({ url });
      assert.equal(res.statusCode, 400, url);
      assert.equal(body.error, 'invalid_url', url);
    }
  });

  test('valida alias, contraseña y caducidad', async () => {
    const { create } = await setup();
    assert.equal((await create({ alias: 'mi-alias' })).res.statusCode, 201);
    assert.equal((await create({ alias: 'mi-alias' })).res.statusCode, 409);
    assert.equal((await create({ alias: 'api' })).body.error, 'invalid_alias');
    assert.equal((await create({ alias: 'a/b' })).body.error, 'invalid_alias');
    assert.equal((await create({ password: '12' })).body.error, 'invalid_password');
    assert.equal((await create({ expiresAt: Date.now() - 1 })).body.error, 'invalid_expiry');
  });
});

describe('redirección y estadísticas', () => {
  test('redirige y cuenta por país, dispositivo y origen', async () => {
    const { app, create, stats } = await setup();
    const { body } = await create();
    const res = await app.inject({
      url: `/${body.slug}`,
      remoteAddress: '203.0.113.5',
      headers: { 'user-agent': IPHONE, referer: 'https://www.instagram.com/p/privado?u=1' },
    });
    assert.equal(res.statusCode, 302);
    assert.equal(res.headers.location, 'https://example.com/x');
    assert.equal(res.headers['cache-control'], 'no-store');
    await app.inject({ url: `/${body.slug}`, headers: { 'user-agent': WINDOWS } });
    await app.inject({ url: `/${body.slug}`, headers: { 'user-agent': 'Googlebot/2.1' } });
    await app.inject({ method: 'HEAD', url: `/${body.slug}`, headers: { 'user-agent': WINDOWS } });

    const s = await stats(body.slug, body.manageKey);
    assert.equal(s.total, 2);
    assert.equal(s.period, 2);
    assert.equal(s.bots, 1);
    assert.equal(s.series.length, 7);
    assert.equal(s.series.at(-1).clicks, 2);
    assert.deepEqual(s.countries, [{ key: 'ES', clicks: 1 }, { key: 'ZZ', clicks: 1 }]);
    assert.deepEqual(s.devices, [{ key: 'desktop', clicks: 1 }, { key: 'mobile', clicks: 1 }]);
    assert.ok(s.referrers.some((r: { key: string }) => r.key === 'instagram.com'));
  });

  test('las estadísticas exigen la clave correcta', async () => {
    const { app, create } = await setup();
    const { body } = await create();
    const url = `/api/links/${body.slug}/stats`;
    assert.equal((await app.inject({ url })).statusCode, 404);
    assert.equal((await app.inject({ url, headers: { authorization: 'Bearer mala' } })).statusCode, 404);
  });

  test('borrar elimina el enlace y sus clics', async () => {
    const { app, create } = await setup();
    const { body } = await create();
    await app.inject({ url: `/${body.slug}` });
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/links/${body.slug}`,
      headers: { authorization: `Bearer ${body.manageKey}` },
    });
    assert.equal(res.statusCode, 204);
    assert.equal((await app.inject({ url: `/${body.slug}` })).statusCode, 404);
  });

  test('el resumen solo incluye enlaces con clave válida', async () => {
    const { app, create } = await setup();
    const a = (await create()).body;
    const b = (await create()).body;
    const res = await app.inject({
      method: 'POST',
      url: '/api/links/summary',
      payload: { links: [{ slug: a.slug, key: a.manageKey }, { slug: b.slug, key: 'mala' }] },
    });
    assert.deepEqual(res.json().links.map((l: { slug: string }) => l.slug), [a.slug]);
  });
});

describe('caducidad y contraseña', () => {
  test('un enlace caducado responde 410 y no cuenta', async (t) => {
    const { app, create, stats } = await setup();
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const { body } = await create({ expiresAt: Date.now() + 1000 });
    t.mock.timers.tick(2000);
    const res = await app.inject({ url: `/${body.slug}` });
    assert.equal(res.statusCode, 410);
    assert.match(res.body, /ha caducado/);
    assert.equal((await stats(body.slug, body.manageKey)).total, 0);
  });

  test('pide la contraseña, rechaza la mala y acepta la buena', async () => {
    const { app, create, stats, unlock } = await setup();
    const { body } = await create({ password: 'secreta' });

    const gate = await app.inject({ url: `/${body.slug}` });
    assert.equal(gate.statusCode, 200);
    assert.doesNotMatch(gate.body, /example\.com/);
    assert.equal(gate.headers.location, undefined);
    const csp = String(gate.headers['content-security-policy']);
    assert.match(csp, /form-action 'self' https: http:/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);

    const wrong = await unlock(body.slug, 'otra');
    assert.equal(wrong.statusCode, 401);
    assert.equal(wrong.headers.location, undefined);

    const right = await unlock(body.slug, 'secreta');
    assert.equal(right.statusCode, 303);
    assert.equal(right.headers.location, 'https://example.com/x');
    assert.equal((await stats(body.slug, body.manageKey)).total, 1);
  });

  test('las contraseñas se guardan con scrypt y sal', async () => {
    const a = await hashPassword('secreta');
    assert.notEqual(a, await hashPassword('secreta'));
    assert.ok(!a.includes('secreta'));
    assert.ok(await verifyPassword('secreta', a));
    assert.ok(!(await verifyPassword('Secreta', a)));
    assert.match(a, /^15:8:3\./);
  });

  test('las contraseñas guardadas con el coste anterior siguen valiendo', async () => {
    const salt = randomBytes(16);
    const key = scryptSync('secreta', salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const legacy = `${salt.toString('base64url')}.${key.toString('base64url')}`;
    assert.ok(await verifyPassword('secreta', legacy));
    assert.ok(!(await verifyPassword('otra', legacy)));
  });
});

describe('límite de peticiones', () => {
  test('frena la creación y las pruebas de contraseña por IP', async () => {
    const { app, create, unlock } = await setup({ RATE_LIMIT_CREATE: '2', RATE_LIMIT_UNLOCK: '3' });
    const { body } = await create({ password: 'secreta' });
    await create();
    const limited = await create();
    assert.equal(limited.res.statusCode, 429);
    assert.equal(limited.body.error, 'rate_limited');
    assert.ok(limited.res.headers['retry-after']);
    // Otra IP no se ve afectada.
    const other = await app.inject({
      method: 'POST',
      url: '/api/links',
      remoteAddress: '198.51.100.9',
      payload: { url: 'https://example.com' },
    });
    assert.equal(other.statusCode, 201);

    for (let i = 0; i < 3; i++) assert.equal((await unlock(body.slug, 'no')).statusCode, 401);
    assert.equal((await unlock(body.slug, 'secreta')).statusCode, 429);
  });

  test('X-Forwarded-For no sirve para saltarse el límite sin proxy de confianza', async () => {
    const { app } = await setup({ RATE_LIMIT_CREATE: '1' });
    const send = (ip: string) =>
      app.inject({ method: 'POST', url: '/api/links', headers: { 'x-forwarded-for': ip }, payload: { url: 'https://example.com' } });
    assert.equal((await send('1.1.1.1')).statusCode, 201);
    assert.equal((await send('2.2.2.2')).statusCode, 429);
  });

  test('con un proxy de confianza se usa la IP que este añade', async () => {
    const { app } = await setup({ RATE_LIMIT_CREATE: '1', TRUST_PROXY: '1' });
    const send = (forwarded: string) =>
      app.inject({ method: 'POST', url: '/api/links', headers: { 'x-forwarded-for': forwarded }, payload: { url: 'https://example.com' } });
    assert.equal((await send('1.1.1.1')).statusCode, 201);
    assert.equal((await send('2.2.2.2')).statusCode, 201);
    // Lo que el cliente anteponga a la cabecera no cuenta.
    assert.equal((await send('9.9.9.9, 1.1.1.1')).statusCode, 429);
  });

  test('IPv6 se agrupa por /64', () => {
    assert.equal(ipBucket('2001:db8:1:2:aaaa::1'), ipBucket('2001:db8:1:2:bbbb::2'));
    assert.notEqual(ipBucket('2001:db8:1:2::1'), ipBucket('2001:db8:1:3::1'));
    assert.equal(ipBucket('::ffff:10.0.0.1'), '10.0.0.1');
  });
});

test('la base de países reconoce una IP pública', async () => {
  const lookup = await createCountryLookup();
  assert.equal(lookup('8.8.8.8'), 'US');
  assert.equal(lookup('127.0.0.1'), 'ZZ');
});
