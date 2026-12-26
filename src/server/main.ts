import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openStore } from './db.ts';
import { createCountryLookup } from './visitor.ts';

const config = loadConfig();
const store = openStore(config.dbPath);
const app = await buildApp({ config, store, lookupCountry: await createCountryLookup(), logger: true });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    store.close();
    process.exit(0);
  });
}

await app.listen({ port: config.port, host: config.host });
