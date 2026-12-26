// Crea un enlace de demostración con clics INVENTADOS para ver el panel con datos.
import { loadConfig } from '../src/server/config.ts';
import { openStore } from '../src/server/db.ts';
import { hashKey, newManageKey, randomSlug } from '../src/server/security.ts';

const config = loadConfig();
const store = openStore(config.dbPath);
const DAY = 86_400_000;
const now = Date.now();

const slug = `demo-${randomSlug(4)}`;
const key = newManageKey();
store.createLink({
  slug,
  url: 'https://example.com/campana-de-ejemplo',
  password_hash: null,
  manage_hash: hashKey(key),
  created_at: now - 45 * DAY,
  expires_at: now + 30 * DAY,
});
const link = store.findLink(slug)!;

function pick<T>(options: [T, number][]): T {
  let roll = Math.random() * options.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [value, weight] of options) if ((roll -= weight) < 0) return value;
  return options[0]![0];
}

for (let day = 44; day >= 0; day--) {
  const volume = Math.round((8 + Math.random() * 30) * (1 + (44 - day) / 60));
  for (let i = 0; i < volume; i++) {
    const device = pick([['mobile', 62], ['desktop', 33], ['tablet', 5]]);
    store.recordClick(link.id, {
      ts: now - day * DAY - Math.floor(Math.random() * DAY * 0.9),
      country: pick([['ES', 45], ['MX', 18], ['AR', 11], ['CO', 8], ['US', 7], ['CL', 5], ['PE', 3], ['FR', 2], ['ZZ', 1]]),
      device,
      browser: pick([['Chrome', 62], ['Safari', 24], ['Firefox', 7], ['Microsoft Edge', 7]]),
      os:
        device === 'desktop'
          ? pick([['Windows', 70], ['macOS', 22], ['Linux', 8]])
          : pick([['Android', 68], ['iOS', 32]]),
      referrer: pick([['', 40], ['instagram.com', 25], ['google.com', 18], ['t.co', 10], ['linkedin.com', 7]]),
      isBot: Math.random() < 0.04,
    });
  }
}
store.close();
console.log(`Enlace de demostración (datos inventados): ${config.baseUrl}/${slug}`);
console.log(`Panel: ${config.baseUrl}/panel/${slug}#k=${key}`);
