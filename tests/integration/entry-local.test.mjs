import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import {
  GetCommand,
  DeleteCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  databaseConfig,
  documentClient,
  createStore,
} from '../../services/ticketing/src/store.ts';
import {
  candidateSet,
  digest,
  publicTickets,
} from '../../services/ticketing/src/model.ts';
import { createTicketing } from '../../services/ticketing/src/domain.ts';

test(
  'real local atomic entry races, rollback, ambiguity, legacy/redelivery and verified exact cleanup',
  { timeout: 90000 },
  async () => {
    assert.equal(
      process.env.TICKETING_LOCAL_TEST,
      '1',
      'Use local:infra -- test:entry',
    );
    assert.equal(process.env.DYNAMODB_ENDPOINT, 'http://127.0.0.1:4566');
    const config = databaseConfig(process.env),
      db = documentClient(config),
      store = createStore(db, config.table, config.entryTable);
    const owned = [],
      staff = {
        subject: 'synthetic-entry-staff-' + randomUUID(),
        groups: ['venue-staff'],
      },
      now = new Date().toISOString();
    const report = {
      scenarios: [],
      ticketSets: [],
      entries: [],
      cleanupVerified: false,
    };
    const get = async (table, key) =>
      (
        await db.send(
          new GetCommand({ TableName: table, Key: key, ConsistentRead: true }),
        )
      ).Item;
    async function fixture(legacy = false, wrapped = store) {
      const reservationId = 'res_' + digest(randomUUID()),
        eventId = randomUUID(),
        owner = 'synthetic-entry-owner-' + randomUUID();
      const event = {
        eventId: 'ev_' + digest(['ReservationConfirmed', 1, reservationId]),
        eventType: 'ReservationConfirmed',
        schemaVersion: 1,
        occurredAt: now,
        correlationId: reservationId,
        data: { reservationId, eventId, quantity: 3, attendeeSubject: owner },
      };
      const row = candidateSet(event, new Date(now));
      if (legacy) for (const t of row.tickets) delete t.status;
      owned.push(row);
      await store.insert(row, AbortSignal.timeout(3000));
      const service = createTicketing({ store: wrapped });
      return {
        row,
        event,
        service,
        accept: (
          i = 0,
          key = randomUUID(),
          principal = staff,
          body = { eventId },
        ) =>
          service.entry(
            principal,
            reservationId,
            row.tickets[i].ticketId,
            body,
            key,
          ),
      };
    }
    try {
      const f = await fixture(),
        key = randomUUID(),
        first = await f.accept(0, key);
      assert.equal(first.replayed, false);
      assert.deepEqual(await f.accept(0, key), { ...first, replayed: true });
      for (const args of [
        [0, randomUUID()],
        [0, key, { subject: 'synthetic-other-staff', groups: ['venue-staff'] }],
        [0, key, staff, { eventId: randomUUID() }],
      ])
        await assert.rejects(
          f.accept(...args),
          (e) => e.code === 'ALREADY_USED',
        );
      const before = await get(config.table, {
          reservationId: f.row.reservationId,
        }),
        ledger = await get(config.entryTable, { ticketId: first.ticketId });
      assert.equal(ledger.staffSubject, staff.subject);
      assert.equal(ledger.operationDigest.length, 64);
      assert(!JSON.stringify(ledger).includes(key));
      assert.deepEqual(await f.service.issue(f.event), before);
      assert.deepEqual(
        await get(config.entryTable, { ticketId: first.ticketId }),
        ledger,
      );
      const dto = publicTickets(
        await f.service.own(
          { subject: f.event.data.attendeeSubject, role: 'attendee' },
          f.row.reservationId,
        ),
      );
      assert.equal(dto.tickets[0].status, 'used');
      assert.equal(dto.tickets[1].status, 'issued');
      report.scenarios.push(
        'acceptance/replay/fresh-key/other-staff/changed-body; attendee status; issuance redelivery preserves used state and ledger',
      );
      for (let round = 0; round < 3; round++) {
        const race = await fixture(),
          outcomes = await Promise.allSettled([race.accept(), race.accept()]);
        assert.equal(
          outcomes.filter((r) => r.status === 'fulfilled').length,
          1,
        );
        assert.equal(
          outcomes.find((r) => r.status === 'rejected').reason.code,
          'ALREADY_USED',
        );
        assert(
          await get(config.entryTable, {
            ticketId: race.row.tickets[0].ticketId,
          }),
        );
        const different = await fixture();
        await Promise.all([different.accept(0), different.accept(1)]);
        const state = await get(config.table, {
          reservationId: different.row.reservationId,
        });
        assert.deepEqual(
          state.tickets.map((t) => t.status),
          ['used', 'used', 'issued'],
        );
        for (const i of [0, 1])
          assert(
            await get(config.entryTable, {
              ticketId: different.row.tickets[i].ticketId,
            }),
          );
      }
      report.scenarios.push(
        'three same-ticket races: one winner; three same-set different-ticket races: both winners, no lost update',
      );
      const legacy = await fixture(true);
      await legacy.accept();
      const legacyState = await get(config.table, {
        reservationId: legacy.row.reservationId,
      });
      assert.equal(legacyState.tickets[0].status, 'used');
      assert.equal(legacyState.tickets[1].status, undefined);
      report.scenarios.push(
        'legacy conditional nested update leaves other legacy tickets untouched',
      );
      const ambiguous = await fixture(false, {
        ...store,
        async accept(...args) {
          await store.accept(...args);
          throw Error('Injected lost committed response');
        },
      });
      assert.equal((await ambiguous.accept()).replayed, true);
      report.scenarios.push(
        'actual committed transaction plus injected timeout reconciles original receipt',
      );
      const rollback = await fixture(),
        r = rollback.row,
        t = r.tickets[0],
        entry = {
          ticketId: t.ticketId,
          reservationId: r.reservationId,
          eventId: r.source.data.eventId,
          acceptedAt: now,
          staffSubject: staff.subject,
          operationDigest: digest(randomUUID()),
        };
      // Force the second action to fail on an absent record. The valid first
      // action must not mark the ticket used when the ledger Put rolls back.
      const failingStore = createStore(
        {
          async send(c, options) {
            if (c instanceof TransactWriteCommand)
              c.input.TransactItems[1].Put.ConditionExpression =
                'attribute_exists(ticketId)';
            return db.send(c, options);
          },
        },
        config.table,
        config.entryTable,
      );
      await assert.rejects(
        failingStore.accept(r, 0, entry, AbortSignal.timeout(3000)),
      );
      assert.deepEqual(
        await get(config.table, { reservationId: r.reservationId }),
        r,
      );
      assert.equal(
        await get(config.entryTable, { ticketId: t.ticketId }),
        undefined,
      );
      // An invalid ticket/source condition must not insert a ledger record either.
      await assert.rejects(
        store.accept(
          { ...r, sourceFingerprint: '0'.repeat(64) },
          0,
          entry,
          AbortSignal.timeout(3000),
        ),
      );
      assert.deepEqual(
        await get(config.table, { reservationId: r.reservationId }),
        r,
      );
      assert.equal(
        await get(config.entryTable, { ticketId: t.ticketId }),
        undefined,
      );
      report.scenarios.push(
        'real transaction cancellation in either action leaves no partial ticket/ledger write',
      );
    } finally {
      try {
        for (const row of owned) {
          for (const t of row.tickets) {
            const e = await get(config.entryTable, { ticketId: t.ticketId });
            if (e) {
              assert.equal(e.reservationId, row.reservationId);
              assert.equal(e.staffSubject, staff.subject);
              await db.send(
                new DeleteCommand({
                  TableName: config.entryTable,
                  Key: { ticketId: t.ticketId },
                  ConditionExpression:
                    'reservationId = :r AND staffSubject = :s AND operationDigest = :d',
                  ExpressionAttributeValues: {
                    ':r': row.reservationId,
                    ':s': staff.subject,
                    ':d': e.operationDigest,
                  },
                }),
              );
              report.entries.push(t.ticketId);
            }
            assert.equal(
              await get(config.entryTable, { ticketId: t.ticketId }),
              undefined,
            );
          }
          const current = await get(config.table, {
            reservationId: row.reservationId,
          });
          if (current) {
            assert.deepEqual(
              current.tickets.map((t) => t.ticketId),
              row.tickets.map((t) => t.ticketId),
            );
            await db.send(
              new DeleteCommand({
                TableName: config.table,
                Key: { reservationId: row.reservationId },
                ConditionExpression:
                  'sourceFingerprint = :f AND issuedAt = :time',
                ExpressionAttributeValues: {
                  ':f': row.sourceFingerprint,
                  ':time': row.issuedAt,
                },
              }),
            );
          }
          assert.equal(
            await get(config.table, { reservationId: row.reservationId }),
            undefined,
          );
          report.ticketSets.push(row.reservationId);
        }
        report.cleanupVerified = true;
      } finally {
        await writeFile(
          '.local/terraform/entry-integration.json',
          JSON.stringify(report, null, 2) + '\n',
        );
        db.destroy();
      }
    }
    console.log(
      `PASS entry scenarios: ${report.scenarios.length}; exact cleanup ${report.ticketSets.length} ticket sets/${report.entries.length} entries; no queue/control/reservation writes`,
    );
  },
);
