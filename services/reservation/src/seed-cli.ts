import fixtures from '../../../data/reservation-capacity.json' with { type: 'json' };
import { databaseConfig, documentClient } from './store.js';
import { seedInventory } from './seed.js';
async function main() {
  if (process.argv.length !== 2 || process.env.AWS_LAMBDA_FUNCTION_NAME)
    throw new Error('Host-only scoped seed');
  const client = documentClient(databaseConfig(process.env));
  try {
    const result = await seedInventory(client, fixtures);
    console.log(JSON.stringify({ inventorySeed: result }));
    if (result.failed.length || result.conflicts.length) process.exitCode = 1;
  } finally {
    client.destroy();
  }
}
main().catch(() => {
  console.error(
    'Inventory seed failed safely; no existing counters were reset.',
  );
  process.exitCode = 1;
});
