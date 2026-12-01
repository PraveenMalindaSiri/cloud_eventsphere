import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { GetCommand, PutCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import {
  databaseConfig,
  documentClient,
  createStore,
} from '../../services/reservation/src/store.ts';
import { createReservationService } from '../../services/reservation/src/domain.ts';
import {
  reservationId,
  capacityTable,
  reservationTable,
} from '../../services/reservation/src/model.ts';
import {
  initialCapacity,
  seedInventory,
} from '../../services/reservation/src/seed.ts';

test('guarded real DynamoDB transactions, contention, durable idempotency and scoped cleanup', async () => {
  assert.equal(
    process.env.RESERVATION_LOCAL_TEST,
    '1',
    'Use local:infra -- test:reservation',
  );
  assert.equal(process.env.DYNAMODB_ENDPOINT, 'http://127.0.0.1:4566');
  assert(!process.env.AWS_LAMBDA_FUNCTION_NAME);
  const client = documentClient(databaseConfig(process.env)),
    store = createStore(client);
  const run = randomUUID(),
    now = new Date().toISOString(),
    clock = () => new Date(now);
  const rows = [],
    reservations = [],
    outcomes = [],
    cleanup = [];
  const get = async (table, key) =>
    (
      await client.send(
        new GetCommand({ TableName: table, Key: key, ConsistentRead: true }),
        { abortSignal: AbortSignal.timeout(2500) },
      )
    ).Item;
  const catalogue = {
    async get(eventId) {
      return {
        eventId,
        title: 'Synthetic integration event',
        description: 'Injected test dependency; not a live Catalogue call.',
        venue: 'Test',
        startsAt: '2099-01-01T00:00:00.000Z',
      };
    },
  };
  const service = createReservationService({ store, catalogue, clock });
  async function inventory(total) {
    const row = initialCapacity(randomUUID(), total, now);
    await client.send(
      new PutCommand({
        TableName: capacityTable,
        Item: row,
        ConditionExpression: 'attribute_not_exists(eventId)',
      }),
      { abortSignal: AbortSignal.timeout(2500) },
    );
    rows.push(row);
    return row;
  }
  function request(row, subject, key, quantity = 1) {
    const principal = { subject: `test-${run}-${subject}`, role: 'attendee' },
      idempotencyKey = `test-${run}-${key}`;
    const reservationKey = reservationId(principal.subject, idempotencyKey);
    if (!reservations.some((r) => r.id === reservationKey))
      reservations.push({ id: reservationKey, subject: principal.subject });
    return {
      principal,
      input: { eventId: row.eventId, quantity, idempotencyKey },
      id: reservationKey,
    };
  }
  const confirm = (r) => service.confirm(r.principal, r.input);
  try {
    for (let round = 0; round < 3; round++) {
      const row = await inventory(1),
        a = request(row, 'a', `race-${round}-a`),
        b = request(row, 'b', `race-${round}-b`);
      const result = await Promise.allSettled([confirm(a), confirm(b)]);
      assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(
        result.find((r) => r.status === 'rejected').reason.code,
        'CAPACITY_EXHAUSTED',
      );
      const stored = await Promise.all(
        [a, b].map((r) => get(reservationTable, { reservationId: r.id })),
      );
      assert.equal(stored.filter(Boolean).length, 1);
      assert.equal(
        (await get(capacityTable, { eventId: row.eventId })).remainingCapacity,
        0,
      );
      outcomes.push({
        case: 'final-place race',
        eventId: row.eventId,
        confirmations: stored.filter(Boolean).length,
        remaining: 0,
      });
    }
    const row = await inventory(5),
      r = request(row, 'duplicate', 'same-key', 2);
    const repeated = await Promise.all([
      confirm(r),
      confirm(r),
      confirm(r),
      confirm(r),
    ]);
    repeated.forEach((value) => assert.deepEqual(value, repeated[0]));
    assert.deepEqual(await confirm(r), repeated[0]);
    assert.equal(
      (await get(capacityTable, { eventId: row.eventId })).remainingCapacity,
      3,
    );
    assert(
      (await get(reservationTable, { reservationId: r.id })).quantity === 2,
    );
    await assert.rejects(
      service.confirm(r.principal, { ...r.input, quantity: 3 }),
      (e) => e.code === 'IDEMPOTENCY_CONFLICT',
    );
    outcomes.push({
      case: 'four concurrent identical + sequential replay + conflicting reuse',
      eventId: row.eventId,
      confirmations: 1,
      remaining: 3,
    });
    const independent = await inventory(2),
      a = request(independent, 'one', 'shared-text'),
      b = request(independent, 'two', 'shared-text');
    const both = await Promise.all([confirm(a), confirm(b)]);
    assert.notEqual(both[0].reservationId, both[1].reservationId);
    assert.equal(
      (await get(capacityTable, { eventId: independent.eventId }))
        .remainingCapacity,
      0,
    );
    assert(
      (await get(reservationTable, { reservationId: a.id })) &&
        (await get(reservationTable, { reservationId: b.id })),
    );
    await assert.rejects(
      service.own(b.principal, a.id),
      (e) => e.code === 'NOT_FOUND',
    );
    outcomes.push({
      case: 'same key text for two attendees',
      eventId: independent.eventId,
      confirmations: 2,
      remaining: 0,
    });
    const seedRow = await inventory(3),
      seedRequest = request(seedRow, 'seed', 'preserve', 2);
    await confirm(seedRequest);
    const reseed = await seedInventory(client, [seedRow]);
    assert.equal(reseed.unchanged, 1);
    assert.equal(
      (await get(capacityTable, { eventId: seedRow.eventId }))
        .remainingCapacity,
      1,
    );
    const denied = request(seedRow, 'exhausted', 'no-partial', 2);
    await assert.rejects(
      confirm(denied),
      (e) => e.code === 'CAPACITY_EXHAUSTED',
    );
    assert.equal(
      await get(reservationTable, { reservationId: denied.id }),
      undefined,
    );
    assert.equal(
      (await get(capacityTable, { eventId: seedRow.eventId }))
        .remainingCapacity,
      1,
    );
    outcomes.push({
      case: 'consumed seed preservation and insufficient transaction rollback',
      eventId: seedRow.eventId,
      remaining: 1,
      noFailedReservation: true,
    });
  } finally {
    for (const row of reservations) {
      try {
        const current = await get(reservationTable, { reservationId: row.id });
        if (current) {
          assert.equal(current.createdAt, now);
          assert.equal(current.attendeeSubject, row.subject);
          await client.send(
            new DeleteCommand({
              TableName: reservationTable,
              Key: { reservationId: row.id },
              ConditionExpression:
                'createdAt = :now AND attendeeSubject = :subject',
              ExpressionAttributeValues: {
                ':now': now,
                ':subject': row.subject,
              },
            }),
            { abortSignal: AbortSignal.timeout(2500) },
          );
        }
        assert.equal(
          await get(reservationTable, { reservationId: row.id }),
          undefined,
        );
        cleanup.push({ table: reservationTable, id: row.id, absent: true });
      } catch {
        cleanup.push({ table: reservationTable, id: row.id, absent: false });
      }
    }
    for (const row of rows) {
      try {
        await client.send(
          new DeleteCommand({
            TableName: capacityTable,
            Key: { eventId: row.eventId },
            ConditionExpression: 'createdAt = :now',
            ExpressionAttributeValues: { ':now': now },
          }),
          { abortSignal: AbortSignal.timeout(2500) },
        );
        assert.equal(
          await get(capacityTable, { eventId: row.eventId }),
          undefined,
        );
        cleanup.push({ table: capacityTable, id: row.eventId, absent: true });
      } catch {
        cleanup.push({ table: capacityTable, id: row.eventId, absent: false });
      }
    }
    client.destroy();
    const evidence = {
      run,
      catalogueDependency: 'injected test double; actual DynamoDB transactions',
      outcomes,
      cleanup,
    };
    await writeFile(
      '.local/terraform/reservation-integration.json',
      JSON.stringify(evidence, null, 2) + '\n',
    );
    console.log(JSON.stringify(evidence));
    assert(
      cleanup.every((row) => row.absent),
      'Temporary test rows remain; see exact IDs in evidence',
    );
  }
});
