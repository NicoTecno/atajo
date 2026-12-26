import type { LinkInfo } from '../../shared/types.ts';

export const number = new Intl.NumberFormat('es');
const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const shortDay = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const regions = new Intl.DisplayNames(['es'], { type: 'region' });

export const formatDateTime = (ts: number) => dateTime.format(ts);
export const formatDay = (key: string) => shortDay.format(Date.parse(key));
export const bare = (url: string) => url.replace(/^https?:\/\//, '');
export const clicks = (n: number) => `${number.format(n)} ${n === 1 ? 'clic' : 'clics'}`;

export function countryName(code: string): string {
  if (code === 'ZZ') return 'Sin identificar';
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

export const deviceName = (key: string) =>
  ({ mobile: 'Móvil', desktop: 'Ordenador', tablet: 'Tableta', other: 'Otro' })[key] ?? key;

export function expiryText(link: LinkInfo): string {
  if (link.expiresAt === null) return 'No caduca';
  return `${link.status === 'expired' ? 'Caducó' : 'Caduca'} el ${formatDateTime(link.expiresAt)}`;
}
