import { fileURLToPath } from 'node:url';
import Bowser from 'bowser';
import { isbot } from 'isbot';
import { open, type CountryResponse, type Reader } from 'maxmind';

export type CountryLookup = (ip: string) => string;

export const UNKNOWN = 'ZZ';

export async function createCountryLookup(): Promise<CountryLookup> {
  const file = fileURLToPath(
    import.meta.resolve('@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb'),
  );
  // La base usa un esquema plano { country_code }, distinto del de MaxMind.
  const reader = (await open(file)) as unknown as Reader<CountryResponse & { country_code?: string }>;
  return (ip) => {
    try {
      return reader.get(ip)?.country_code ?? UNKNOWN;
    } catch {
      return UNKNOWN;
    }
  };
}

export function describeAgent(userAgent: string) {
  const unknown = { device: 'other', browser: 'Otro', os: 'Otro' };
  if (!userAgent) return { ...unknown, isBot: true };
  const isBot = isbot(userAgent);
  try {
    const parsed = Bowser.parse(userAgent);
    const type = parsed.platform.type;
    return {
      device: type === 'mobile' || type === 'tablet' || type === 'desktop' ? type : 'other',
      browser: parsed.browser.name || 'Otro',
      os: parsed.os.name || 'Otro',
      isBot,
    };
  } catch {
    return { ...unknown, isBot };
  }
}

/** Solo el dominio de origen; la ruta completa puede contener datos personales. */
export function referrerHost(referrer: string | undefined): string {
  if (!referrer) return '';
  try {
    const { protocol, hostname } = new URL(referrer);
    return protocol === 'http:' || protocol === 'https:' ? hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
}
