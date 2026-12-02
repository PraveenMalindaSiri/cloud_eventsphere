// Host-only, exact-ID operator recovery. Never part of either Lambda entry path.
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { databaseConfig, documentClient } from './store.js';
import { confirmationRow } from './model.js';
async function main() {
  const [operation, id] = process.argv.slice(2);
  if (
    !['inspect', 'requeue'].includes(operation ?? '') ||
    !/^res_[a-f0-9]{64}$/.test(id ?? '') ||
    process.argv.length !== 4 ||
    process.env.AWS_LAMBDA_FUNCTION_NAME
  )
    throw Error(
      'Use guarded publication:inspect|publication:requeue with one reservation ID',
    );
  const config = databaseConfig(process.env),
    client = documentClient(config);
  try {
    const row = (
      await client.send(
        new GetCommand({
          TableName: config.reservationTable,
          Key: { reservationId: id },
          ConsistentRead: true,
        }),
        { abortSignal: AbortSignal.timeout(2500) },
      )
    ).Item;
    if (!row) throw Error('Reservation not found');
    let valid = true;
    try {
      confirmationRow(row);
    } catch {
      valid = false;
    }
    if (operation === 'inspect')
      console.log(
        JSON.stringify({
          reservationId: id,
          publicationState: row.publicationState ?? 'LEGACY',
          businessAndMarkerValid: valid,
          diagnostic:
            row.publicationError === 'INVALID_CONFIRMATION'
              ? 'INVALID_CONFIRMATION'
              : undefined,
        }),
      );
    else {
      if (!valid || !['SENT', 'BLOCKED'].includes(row.publicationState))
        throw Error(
          'Only valid SENT/BLOCKED records can be explicitly requeued; invalid business data requires separately reviewed repair',
        );
      await client.send(
        new UpdateCommand({
          TableName: config.reservationTable,
          Key: { reservationId: id },
          UpdateExpression:
            'SET publicationState = :pending, pendingKey = :key REMOVE publishedAt, publicationError',
          ConditionExpression:
            'publicationState = :prior AND fingerprint = :hash AND createdAt = :time',
          ExpressionAttributeValues: {
            ':pending': 'PENDING',
            ':key': row.createdAt + '#' + id,
            ':prior': row.publicationState,
            ':hash': row.fingerprint,
            ':time': row.createdAt,
          },
        }),
        { abortSignal: AbortSignal.timeout(2500) },
      );
      console.log(
        JSON.stringify({ reservationId: id, publicationState: 'PENDING' }),
      );
    }
  } catch {
    console.error(
      'Publication operation failed; no business data was corrected',
    );
    process.exitCode = 1;
  } finally {
    client.destroy();
  }
}
void main().catch(() => {
  console.error('Publication operation failed safely');
  process.exitCode = 1;
});
