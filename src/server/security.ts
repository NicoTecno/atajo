import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { isIPv6 } from 'node:net';

// Sin 0/O, 1/l/I: el código se puede dictar o copiar a mano sin errores.
const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomSlug(length = 6): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

export function newManageKey(): string {
  return randomBytes(24).toString('base64url');
}

export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function keyMatches(key: string, hash: string): boolean {
  return timingSafeEqual(Buffer.from(hashKey(key), 'hex'), Buffer.from(hash, 'hex'));
}

// Uno de los perfiles que recomienda OWASP para scrypt: N=2^15, r=8, p=3.
const COST = { logN: 15, r: 8, p: 3 };
// Hashes creados antes de guardar el coste junto a ellos.
const LEGACY_COST = { logN: 15, r: 8, p: 1 };

function derive(password: string, salt: Buffer, { logN, r, p }: typeof COST): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const options = { N: 2 ** logN, r, p, maxmem: 64 * 1024 * 1024 };
    scrypt(password.normalize('NFKC'), salt, 32, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** Formato: logN:r:p.sal.clave, para poder subir el coste sin invalidar las contraseñas existentes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  const cost = `${COST.logN}:${COST.r}:${COST.p}`;
  return `${cost}.${salt.toString('base64url')}.${key.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('.');
  const [logN = 0, r = 0, p = 0] = parts.length === 3 ? parts.shift()!.split(':').map(Number) : Object.values(LEGACY_COST);
  const [salt, key] = parts;
  if (!salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await derive(password, Buffer.from(salt, 'base64url'), { logN, r, p });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Clave del límite de peticiones. En IPv6 un solo cliente suele disponer de un
 * /64 completo, así que se limita por prefijo para que no pueda rotar direcciones.
 */
export function ipBucket(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  const [head = '', tail] = ip.split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':') + '::/64';
}
