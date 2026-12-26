export interface Config {
  port: number;
  host: string;
  baseUrl: string;
  dbPath: string;
  trustProxy: number;
  countryHeader: string | null;
  rateLimit: { global: number; create: number; unlock: number };
}

function int(value: string | undefined, fallback: number, min = 0): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) throw new Error(`Valor de configuración no válido: ${value}`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = int(env.PORT, 3000);
  return {
    port,
    host: env.HOST || '127.0.0.1',
    baseUrl: new URL(env.BASE_URL || `http://localhost:${port}`).origin,
    dbPath: env.DB_PATH || 'data/atajo.db',
    trustProxy: int(env.TRUST_PROXY, 0),
    countryHeader: env.COUNTRY_HEADER?.toLowerCase() || null,
    rateLimit: {
      global: int(env.RATE_LIMIT_GLOBAL, 120, 1),
      create: int(env.RATE_LIMIT_CREATE, 10, 1),
      unlock: int(env.RATE_LIMIT_UNLOCK, 8, 1),
    },
  };
}
