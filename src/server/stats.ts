import type { Bucket, LinkInfo, Stats } from '../shared/types.ts';
import type { LinkRow, Store } from './db.ts';

const DAY = 86_400_000;
const SLOT = 900_000;

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function buildStats(
  store: Store,
  row: LinkRow,
  link: LinkInfo,
  days: number,
  timeZone: string,
  now = Date.now(),
): Stats {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = Date.parse(format.format(now));
  const keys = Array.from({ length: days }, (_, i) =>
    new Date(today - (days - 1 - i) * DAY).toISOString().slice(0, 10),
  );
  const byDay = new Map(keys.map((k) => [k, 0]));
  // Primer instante del primer día en la zona pedida (ninguna se desvía más de 14 h de UTC).
  let since = today - (days - 1) * DAY - 14 * 3_600_000;
  while (format.format(since) < keys[0]!) since += SLOT;
  for (const { slot, clicks } of store.slots(row.id, since)) {
    const day = format.format(slot * SLOT);
    const current = byDay.get(day);
    if (current !== undefined) byDay.set(day, current + clicks);
  }

  const totals = store.totals(row.id, since);
  const series: Bucket[] = keys.map((key) => ({ key, clicks: byDay.get(key)! }));

  return {
    link,
    days,
    total: totals.total,
    period: totals.period,
    bots: totals.bots,
    lastClickAt: totals.last,
    series,
    countries: store.breakdown('country', row.id, since),
    devices: store.breakdown('device', row.id, since),
    browsers: store.breakdown('browser', row.id, since),
    systems: store.breakdown('os', row.id, since),
    referrers: store.breakdown('referrer', row.id, since),
  };
}
