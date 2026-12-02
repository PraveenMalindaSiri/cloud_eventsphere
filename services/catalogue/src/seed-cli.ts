import fixtures from '../../../data/catalogue-events.json' with { type: 'json' };
import { seedFixtures } from './seed.js';
import { decodeCursor } from './events.js';
import {
  createRepository,
  databaseConfig,
  documentClient,
} from './repository.js';

async function main() {
  if (process.argv.length !== 2 || process.env.AWS_LAMBDA_FUNCTION_NAME)
    throw new Error('Seed is a host-only action without arbitrary targets');
  const config = databaseConfig(process.env);
  const client = documentClient(config);
  try {
    const result = await seedFixtures(client, fixtures, config.table);
    console.log(JSON.stringify({ seed: result }));
    if (result.conflicts.length || result.failed.length) {
      process.exitCode = 1;
      return;
    }
    const expected = new Set(
      fixtures
        .filter((event) => event.publicationStatus === 'published')
        .map((event) => event.eventId),
    );
    const repository = createRepository(client, 3000, config.table);
    const deadline = Date.now() + 10000;
    do {
      const seen = new Set<string>();
      let cursor: string | null = null;
      for (let page = 0; page < 10; page++) {
        const result = await repository.list(
          20,
          decodeCursor(cursor ?? undefined),
        );
        result.items.forEach((event) => seen.add(event.eventId));
        cursor = result.nextCursor;
        if (!cursor || Date.now() >= deadline) break;
      }
      if ([...expected].every((id) => seen.has(id))) {
        console.log('Published fixture index visibility confirmed');
        return;
      }
      if (Date.now() >= deadline)
        throw new Error('Published index visibility deadline exceeded');
      await new Promise((resolve) => setTimeout(resolve, 300));
    } while (Date.now() < deadline);
    throw new Error('Published index visibility deadline exceeded');
  } finally {
    client.destroy();
  }
}
main().catch(() => {
  console.error(
    'Seed failed safely; inspect the owned table/configuration. No existing rows were overwritten.',
  );
  process.exitCode = 1;
});
