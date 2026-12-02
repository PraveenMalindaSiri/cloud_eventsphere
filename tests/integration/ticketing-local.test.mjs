import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GetCommand, PutCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import {
  SQSClient,
  GetQueueAttributesCommand,
  SendMessageCommand,
  ReceiveMessageCommand,
  DeleteMessageCommand,
  ChangeMessageVisibilityCommand,
} from '@aws-sdk/client-sqs';
import {
  databaseConfig,
  documentClient,
  createStore,
} from '../../services/reservation/src/store.ts';
import { createReservationService } from '../../services/reservation/src/domain.ts';
import { reservationId } from '../../services/reservation/src/model.ts';
import {
  initialCapacity,
  seedInventory,
} from '../../services/reservation/src/seed.ts';
import {
  createPublisher,
  publisherStore,
  sqsSender,
} from '../../services/reservation/src/publisher.ts';
import { confirmedEvent } from '../../services/reservation/src/publication.ts';
import { createTicketing } from '../../services/ticketing/src/domain.ts';
import { createStore as ticketStore } from '../../services/ticketing/src/store.ts';
import { runLocalPublisher } from '../../scripts/issuance-local.mjs';
import {
  localControl,
  pauseLocalSchedule,
  setLocalMapping,
} from '../../scripts/local-issuance-controls.mjs';
import {
  localEndpoint,
  localRequest,
} from '../../scripts/localstack-client.mjs';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await delay(1000);
  }
  throw Error('Bounded local integration wait expired');
}
test(
  'real LocalStack publication, SQS mapping, durable ticket issuance and exact cleanup',
  { timeout: 300000 },
  async () => {
    assert.equal(
      process.env.TICKETING_LOCAL_TEST,
      '1',
      'Use local:infra -- test:ticketing',
    );
    assert.equal(process.env.DYNAMODB_ENDPOINT, 'http://127.0.0.1:4566');
    const config = databaseConfig(process.env),
      db = documentClient(config),
      sqs = new SQSClient({
        region: 'us-east-1',
        endpoint: 'http://127.0.0.1:4566',
        credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
        maxAttempts: 1,
        useQueueUrlAsEndpoint: false,
        requestHandler: { requestTimeout: 3000, connectionTimeout: 700 },
      });
    const out = {
      publisher_lambda_name: 'eventsphere-local-reservation-publisher',
      ticket_mapping_id: process.env.TICKETING_MAPPING_ID,
      source_queue_arn: process.env.RESERVATION_QUEUE_ARN,
      schedule_name: process.env.TICKETING_SCHEDULE_NAME,
      schedule_group_name: process.env.TICKETING_SCHEDULE_GROUP,
    };
    const queue =
        'http://127.0.0.1:4566/000000000000/eventsphere-local-reservation-confirmed',
      dlq = queue + '-dlq',
      capacity = 'eventsphere-local-reservation-capacity',
      reservations = 'eventsphere-local-reservations',
      tickets = 'eventsphere-local-ticket-sets';
    assert.equal(process.env.RESERVATION_QUEUE_URL, queue);
    assert.equal(process.env.TICKETING_TABLE_NAME, tickets);
    const run = randomUUID(),
      now = new Date().toISOString(),
      rows = [],
      ids = [],
      messages = new Set(),
      evidence = { run, checks: [], cleanup: [], schedulerAutomatic: false };
    const checkpoint = () =>
      writeFile(
        '.local/terraform/ticketing-integration.json',
        JSON.stringify(
          {
            ...evidence,
            now,
            inventoryIds: rows.map((r) => r.eventId),
            reservationIds: ids,
            messageIds: [...messages],
          },
          null,
          2,
        ) + '\n',
      );
    const get = async (table, key) =>
      (
        await db.send(
          new GetCommand({ TableName: table, Key: key, ConsistentRead: true }),
          { abortSignal: AbortSignal.timeout(3000) },
        )
      ).Item;
    const ps = publisherStore(db, reservations);
    const attr = async (q) =>
      (
        await sqs.send(
          new GetQueueAttributesCommand({
            QueueUrl: q,
            AttributeNames: ['All'],
          }),
        )
      ).Attributes;
    const pending = () => ps.pending(AbortSignal.timeout(3000));
    let restore,
      mappingOriginal,
      controlled = false;
    const service = createReservationService({
      store: createStore(db),
      catalogue: {
        async get(eventId) {
          return {
            eventId,
            startsAt: '2099-01-01T00:00:00.000Z',
            title: 'Synthetic integration',
            description:
              'Injected Catalogue dependency; real database/queue/functions',
            venue: 'Test',
          };
        },
      },
      clock: () => new Date(now),
    });
    async function booking(total, quantity, label) {
      const row = initialCapacity(randomUUID(), total, now);
      rows.push(row);
      await checkpoint();
      await db.send(
        new PutCommand({
          TableName: capacity,
          Item: row,
          ConditionExpression: 'attribute_not_exists(eventId)',
        }),
      );
      const principal = { subject: 'test-' + run, role: 'attendee' },
        input = {
          eventId: row.eventId,
          quantity,
          idempotencyKey: 'test-' + run + '-' + label,
        },
        id = reservationId(principal.subject, input.idempotencyKey);
      ids.push(id);
      await checkpoint();
      const confirmed = await service.confirm(principal, input);
      return { row, principal, input, id, confirmed };
    }
    async function send(event) {
      const m = await sqs.send(
        new SendMessageCommand({
          QueueUrl: queue,
          MessageBody: JSON.stringify(event),
        }),
      );
      messages.add(m.MessageId);
      await checkpoint();
      return m.MessageId;
    }
    async function receive(q) {
      const m =
        (
          await sqs.send(
            new ReceiveMessageCommand({
              QueueUrl: q,
              MaxNumberOfMessages: 5,
              WaitTimeSeconds: 1,
              MessageSystemAttributeNames: ['ApproximateReceiveCount'],
            }),
          )
        ).Messages ?? [];
      for (const row of m)
        if (!messages.has(row.MessageId)) {
          await sqs.send(
            new ChangeMessageVisibilityCommand({
              QueueUrl: q,
              ReceiptHandle: row.ReceiptHandle,
              VisibilityTimeout: 0,
            }),
          );
          throw Error('Unrecorded message encountered; left intact');
        }
      return m;
    }
    try {
      restore = await pauseLocalSchedule(out);
      assert.equal(
        (await pending()).length,
        0,
        'Existing backlog: do not consume unrelated work',
      );
      for (const q of [queue, dlq]) {
        const a = await attr(q);
        assert.equal(a.ApproximateNumberOfMessages, '0');
        assert.equal(a.ApproximateNumberOfMessagesNotVisible, '0');
      }
      const a = await attr(queue),
        d = await attr(dlq);
      assert.equal(a.VisibilityTimeout, '90');
      assert.equal(a.MessageRetentionPeriod, '345600');
      assert.equal(d.MessageRetentionPeriod, '1209600');
      assert.equal(a.SqsManagedSseEnabled, 'true');
      assert.equal(Number(JSON.parse(a.RedrivePolicy).maxReceiveCount), 5);
      assert.deepEqual(JSON.parse(d.RedriveAllowPolicy), {
        redrivePermission: 'byQueue',
        sourceQueueArns: [out.source_queue_arn],
      });
      const mapping = await localControl(
        'lambda',
        '/2015-03-31/event-source-mappings/' + out.ticket_mapping_id,
      );
      mappingOriginal = mapping.State === 'Enabled';
      assert.equal(mapping.BatchSize, 5);
      assert.equal(mapping.MaximumBatchingWindowInSeconds, 0);
      assert.deepEqual(mapping.FunctionResponseTypes, [
        'ReportBatchItemFailures',
      ]);
      assert.equal(mapping.ScalingConfig.MaximumConcurrency, 2);
      controlled = true;
      await setLocalMapping(out, false);
      const b = await booking(3, 2, 'first');
      assert.equal(b.confirmed.publicationState, 'PENDING');
      assert.equal(
        (await get(capacity, { eventId: b.row.eventId })).remainingCapacity,
        1,
      );
      const failInput = {
        ...b.input,
        idempotencyKey: 'test-' + run + '-denied',
      };
      const failed = reservationId(
        b.principal.subject,
        failInput.idempotencyKey,
      );
      ids.push(failed);
      await assert.rejects(
        service.confirm(b.principal, failInput),
        (e) => e.code === 'CAPACITY_EXHAUSTED',
      );
      assert.equal(
        await get(reservations, { reservationId: failed }),
        undefined,
      );
      assert.equal(
        (await get(capacity, { eventId: b.row.eventId })).remainingCapacity,
        1,
      );
      await until(async () =>
        (await pending()).some((r) => r.reservationId === b.id),
      );
      const failure = await createPublisher({
        store: ps,
        send: async () => {
          throw Error('injected send failure');
        },
      })();
      assert.equal(failure.retry, 1);
      assert.equal(
        (await get(reservations, { reservationId: b.id })).publicationState,
        'PENDING',
      );
      const event = confirmedEvent(b.confirmed);
      const ambiguous = await createPublisher({
        store: {
          ...ps,
          mark: async () => {
            throw Error('injected lost marking response');
          },
        },
        send: sqsSender(sqs, queue),
      })();
      assert.equal(ambiguous.retry, 1);
      assert.equal((await runLocalPublisher(out)).sent, 1);
      // Record IDs from the two real publications before enabling delivery. Bodies stay private.
      const publications =
        (
          await sqs.send(
            new ReceiveMessageCommand({
              QueueUrl: queue,
              MaxNumberOfMessages: 5,
              WaitTimeSeconds: 1,
            }),
          )
        ).Messages ?? [];
      assert.equal(publications.length, 2);
      for (const m of publications) {
        assert.deepEqual(JSON.parse(m.Body), event);
        messages.add(m.MessageId);
        await sqs.send(
          new ChangeMessageVisibilityCommand({
            QueueUrl: queue,
            ReceiptHandle: m.ReceiptHandle,
            VisibilityTimeout: 0,
          }),
        );
      }
      assert.equal(
        await get(tickets, { reservationId: b.id }),
        undefined,
        'Paused mapping delays tickets without losing booking',
      );
      await setLocalMapping(out, true);
      const issued = await until(() => get(tickets, { reservationId: b.id }));
      assert.equal(issued.tickets.length, 2);
      assert.equal(new Set(issued.tickets.map((t) => t.ticketId)).size, 2);
      await send(event);
      await delay(3000);
      assert.deepEqual(await get(tickets, { reservationId: b.id }), issued);
      assert.equal(
        (await service.confirm(b.principal, b.input)).publicationState,
        'SENT',
      );
      assert.equal((await seedInventory(db, [b.row])).unchanged, 1);
      assert.equal(
        (await get(capacity, { eventId: b.row.eventId })).remainingCapacity,
        1,
      );
      const execute = promisify(execFile);
      const inspect = await execute(
        process.execPath,
        ['scripts/local-deploy.mjs', 'publication:inspect', b.id],
        { windowsHide: true, timeout: 15000 },
      );
      assert(inspect.stdout.includes('"publicationState":"SENT"'));
      await execute(
        process.execPath,
        ['scripts/local-deploy.mjs', 'publication:requeue', b.id],
        { windowsHide: true, timeout: 15000 },
      );
      assert.equal(
        (await get(reservations, { reservationId: b.id })).publicationState,
        'PENDING',
      );
      await until(async () =>
        (await pending()).some((r) => r.reservationId === b.id),
      );
      assert.equal((await runLocalPublisher(out)).sent, 1);
      await delay(2000);
      assert.deepEqual(await get(tickets, { reservationId: b.id }), issued);
      evidence.checks.push(
        'atomic pending/rollback; injected send and mark failure; stable real publications; actual mapping delayed recovery; durable duplicates/replay/reseed',
      );
      // Exercise the deployed consumer with actual received messages, expediting visibility only for our IDs.
      await setLocalMapping(out, false);
      await until(async () => {
        const x = await attr(queue);
        return (
          x.ApproximateNumberOfMessages === '0' &&
          x.ApproximateNumberOfMessagesNotVisible === '0'
        );
      });
      const good = await send(event),
        bad = await send({ ...event, data: { ...event.data, quantity: 1 } }),
        invalid = await send({ ...event, schemaVersion: 2 });
      let batch = [];
      await until(async () => {
        batch.push(...(await receive(queue)));
        return batch.length === 3;
      });
      async function invoke(batch) {
        const r = await localRequest(localEndpoint('http://127.0.0.1:4566'), {
          service: 'lambda',
          method: 'POST',
          path: '/2015-03-31/functions/eventsphere-local-ticketing/invocations',
          body: JSON.stringify({
            Records: batch.map((m) => ({
              messageId: m.MessageId,
              eventSource: 'aws:sqs',
              eventSourceARN: out.source_queue_arn,
              body: m.Body,
            })),
          }),
          rawResponse: true,
          timeoutMs: 20000,
        });
        assert(!r.headers['x-amz-function-error']);
        return JSON.parse(r.body);
      }
      const result = await invoke(batch);
      assert.deepEqual(
        result.batchItemFailures.map((f) => f.itemIdentifier).sort(),
        [bad, invalid].sort(),
      );
      for (const m of batch) {
        if (m.MessageId === good)
          await sqs.send(
            new DeleteMessageCommand({
              QueueUrl: queue,
              ReceiptHandle: m.ReceiptHandle,
            }),
          );
        else
          await sqs.send(
            new ChangeMessageVisibilityCommand({
              QueueUrl: queue,
              ReceiptHandle: m.ReceiptHandle,
              VisibilityTimeout: 0,
            }),
          );
      }
      const dead = new Set();
      await until(async () => {
        const retry = await receive(queue);
        if (retry.length) {
          const r = await invoke(retry);
          assert.equal(r.batchItemFailures.length, retry.length);
          for (const m of retry)
            await sqs.send(
              new ChangeMessageVisibilityCommand({
                QueueUrl: queue,
                ReceiptHandle: m.ReceiptHandle,
                VisibilityTimeout: 0,
              }),
            );
        }
        for (const m of await receive(dlq)) {
          assert([bad, invalid].includes(m.MessageId));
          dead.add(m.MessageId);
          await sqs.send(
            new DeleteMessageCommand({
              QueueUrl: dlq,
              ReceiptHandle: m.ReceiptHandle,
            }),
          );
        }
        return dead.size === 2;
      }, 45000);
      assert.deepEqual(await get(tickets, { reservationId: b.id }), issued);
      evidence.checks.push(
        'deployed direct consumer partial failures; real SQS retries/redrive with expedited visibility; exact DLQ deletes',
      );
      const malformedId = reservationId(
        b.principal.subject,
        'test-' + run + '-malformed',
      );
      ids.push(malformedId);
      await checkpoint();
      await db.send(
        new PutCommand({
          TableName: reservations,
          Item: {
            ...b.confirmed,
            reservationId: malformedId,
            quantity: 0,
            pendingKey: now + '#' + malformedId,
          },
          ConditionExpression: 'attribute_not_exists(reservationId)',
        }),
      );
      await until(async () =>
        (await pending()).some((r) => r.reservationId === malformedId),
      );
      assert.equal((await runLocalPublisher(out)).blocked, 1);
      const blocked = await get(reservations, { reservationId: malformedId });
      assert.equal(blocked.publicationState, 'BLOCKED');
      assert.equal(blocked.quantity, 0);
      assert.equal(blocked.pendingKey, undefined);
      const concurrent = await booking(2, 1, 'concurrent'),
        committed = confirmedEvent(concurrent.confirmed),
        real = ticketStore(db, tickets);
      const ambiguousService = createTicketing({
        store: {
          ...real,
          async insert(row, signal) {
            await real.insert(row, signal);
            throw Error('injected lost write response after real insert');
          },
        },
      });
      const winners = await Promise.all([
        ambiguousService.issue(committed),
        ambiguousService.issue(committed),
        ambiguousService.issue(committed),
      ]);
      winners.forEach((w) => assert.deepEqual(w, winners[0]));
      assert.deepEqual(
        await get(tickets, { reservationId: concurrent.id }),
        winners[0],
      );
      assert.equal((await runLocalPublisher(out)).sent, 1);
      evidence.checks.push(
        'deployed quarantine retains invalid business fields; real conditional ticket inserts with concurrent/ambiguous-response reconciliation',
      );
      await setLocalMapping(out, true);
      await restore();
      restore = undefined;
      const scheduled = await booking(1, 1, 'scheduled');
      // No manual publisher invocation here: this separately proves Scheduler -> publisher -> mapping.
      const automatic = await until(
        () => get(tickets, { reservationId: scheduled.id }),
        100000,
      );
      assert.equal(automatic.tickets.length, 1);
      evidence.schedulerAutomatic = true;
      evidence.checks.push(
        'actual Scheduler automatic invocation and SQS consumer issuance',
      );
    } finally {
      try {
        if (controlled) {
          // Stop creating new work during cleanup; preserve original settings afterward.
          if (!restore) restore = await pauseLocalSchedule(out);
          await setLocalMapping(out, true);
          await until(async () => {
            const a = await attr(queue),
              d = await attr(dlq);
            return [a, d].every(
              (x) =>
                x.ApproximateNumberOfMessages === '0' &&
                x.ApproximateNumberOfMessagesNotVisible === '0',
            );
          }, 30000);
          for (const id of ids) {
            for (const table of [reservations, tickets]) {
              const item = await get(table, { reservationId: id });
              if (item) {
                assert.equal(
                  table === reservations
                    ? item.attendeeSubject
                    : item.source.data.attendeeSubject,
                  'test-' + run,
                );
                await db.send(
                  new DeleteCommand({
                    TableName: table,
                    Key: { reservationId: id },
                    ConditionExpression:
                      table === reservations
                        ? 'attendeeSubject = :owner'
                        : '#source.#data.attendeeSubject = :owner',
                    ExpressionAttributeNames:
                      table === tickets
                        ? { '#source': 'source', '#data': 'data' }
                        : undefined,
                    ExpressionAttributeValues: { ':owner': 'test-' + run },
                  }),
                );
              }
              assert.equal(await get(table, { reservationId: id }), undefined);
              evidence.cleanup.push({ table, id, absent: true });
            }
          }
          for (const row of rows) {
            await db.send(
              new DeleteCommand({
                TableName: capacity,
                Key: { eventId: row.eventId },
                ConditionExpression: 'createdAt = :now',
                ExpressionAttributeValues: { ':now': now },
              }),
            );
            assert.equal(
              await get(capacity, { eventId: row.eventId }),
              undefined,
            );
            evidence.cleanup.push({
              table: capacity,
              id: row.eventId,
              absent: true,
            });
          }
        }
      } finally {
        await checkpoint();
        if (controlled) await setLocalMapping(out, mappingOriginal ?? true);
        if (restore) await restore();
        db.destroy();
        sqs.destroy();
        await checkpoint();
        console.log(JSON.stringify(evidence));
      }
    }
  },
);
