import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { GetCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import {
  databaseConfig as catConfig,
  documentClient as catDb,
  createRepository,
} from '../../services/catalogue/src/repository.ts';
import { createManagementStore } from '../../services/catalogue/src/management-store.ts';
import { createManagement } from '../../services/catalogue/src/management.ts';
import { createReadiness } from '../../services/catalogue/src/private-client.ts';
import { buildApp as catApp } from '../../services/catalogue/src/app.ts';
import {
  databaseConfig,
  documentClient,
  createStore,
} from '../../services/reservation/src/store.ts';
import { createCapacityManagement } from '../../services/reservation/src/capacity-management.ts';
import { createOwnerProof } from '../../services/reservation/src/private-client.ts';
import { createReservationService } from '../../services/reservation/src/domain.ts';
import { parseCatalogueEvent } from '../../services/reservation/src/catalogue.ts';
import { confirmedEvent } from '../../services/reservation/src/publication.ts';
import { unavailable } from '../../services/reservation/src/model.ts';
import { buildApp as resApp } from '../../services/reservation/src/app.ts';
import {
  databaseConfig as ticketConfig,
  documentClient as ticketDb,
  createStore as ticketStore,
} from '../../services/ticketing/src/store.ts';
import { createTicketing } from '../../services/ticketing/src/domain.ts';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
test(
  'real local organiser storage, explicit private HTTP fixtures, capacity/booking races and complete entry workflow',
  { timeout: 120000 },
  async () => {
    assert.equal(
      process.env.ORGANISER_LOCAL_TEST,
      '1',
      'Use local:infra -- test:management',
    );
    assert.equal(process.env.DYNAMODB_ENDPOINT, 'http://127.0.0.1:4566');
    const cc = catConfig(process.env),
      rc = databaseConfig(process.env),
      tc = ticketConfig(process.env),
      cdb = catDb(cc),
      rdb = documentClient(rc),
      tdb = ticketDb(tc),
      events = createManagementStore(cdb, cc.table),
      bookingStore = createStore(rdb, rc),
      tickets = ticketStore(tdb, tc.table, tc.entryTable);
    const run = randomUUID(),
      a = { subject: 'synthetic-organiser-a-' + run, groups: ['organiser'] },
      b = { subject: 'synthetic-organiser-b-' + run, groups: ['organiser'] },
      attendee = { subject: 'synthetic-attendee-' + run, groups: ['attendee'] },
      staff = { subject: 'synthetic-staff-' + run, groups: ['venue-staff'] };
    const fields = {
        title: 'Synthetic ' + run,
        description:
          'Host-only fixture; synthetic authenticated principals, actual storage and fixture HTTP',
        venue: 'Synthetic hall',
        startsAt: new Date(Date.now() + 86400000 * 14).toISOString(),
      },
      owned = [],
      bookings = [],
      httpCalls = [],
      entryKeys = [];
    const journal = {
      run,
      identity:
        'host fixture verifiers and synthetic subjects; not live Cognito',
      privateHttp:
        'actual HTTP through host fixture apps; socket transport mapped from validated local gateway origins only',
      issuance:
        'trusted direct ReservationConfirmed consumer domain; no SQS publication in this test',
      checks: [],
      cleanup: [],
      controls:
        'owned schedule paused/restored by wrapper; no queue purge or unrelated row scan',
    };
    let catOrigin = '',
      resOrigin = '';
    const principal = async (header) => {
      if (header === 'Bearer synthetic.a.access') return a;
      if (header === 'Bearer synthetic.b.access') return b;
      throw Error('Fixture accepts only labelled principals');
    };
    // Network adapters are injected only in this host test. Runtime clients retain
    // fixed production/local origin validation and have no identity bypass setting.
    const transport = (kind) => (url, options, cb) => {
      const u = new URL(url);
      assert.equal(u.origin, 'http://127.0.0.1:4566');
      assert(u.pathname.startsWith('/_aws/execute-api/'));
      assert.equal(options.headers.Authorization, 'Bearer synthetic.a.access');
      const path = u.pathname.slice(u.pathname.indexOf('/api/v1/'));
      httpCalls.push({ kind, path });
      return http.request(
        (kind === 'catalogue' ? catOrigin : resOrigin) + path,
        options,
        cb,
      );
    };
    const base = process.env.CATALOGUE_GATEWAY_BASE_URL,
      env = {
        DEPLOYMENT_ENV: 'local',
        CATALOGUE_GATEWAY_BASE_URL: base,
        RESERVATION_GATEWAY_BASE_URL: base,
      };
    const management = createManagement({
        store: events,
        readiness: createReadiness(env, transport('reservation')),
      }),
      capacity = createCapacityManagement({
        store: bookingStore,
        catalogue: createOwnerProof(env, transport('catalogue')),
      });
    const repository = createRepository(cdb, 3000, cc.table),
      catalogue = {
        async get(id, signal) {
          const r = await fetch(catOrigin + '/api/v1/catalogue/events/' + id, {
            signal,
          });
          if (r.status === 404) return;
          assert.equal(r.status, 200);
          return parseCatalogueEvent(await r.json(), id);
        },
      },
      reservation = createReservationService({
        store: bookingStore,
        catalogue,
      }),
      ticketing = createTicketing({ store: tickets });
    const ca = catApp({
        mode: 'aws',
        management,
        repository,
        authenticate: principal,
      }),
      ra = resApp({
        mode: 'aws',
        management: capacity,
        service: reservation,
        authenticate: principal,
      });
    const get = async (db, table, key) =>
      (
        await db.send(
          new GetCommand({ TableName: table, Key: key, ConsistentRead: true }),
        )
      ).Item;
    async function draft(p = a) {
      const e = await management.create(p, fields);
      owned.push(e);
      return e;
    }
    const configure = (e, total, version, state = 'open') =>
      capacity.put(
        a,
        e.eventId,
        { totalCapacity: total, state, expectedVersion: version },
        'Bearer synthetic.a.access',
      );
    try {
      catOrigin = await ca.listen({ host: '127.0.0.1', port: 0 });
      resOrigin = await ra.listen({ host: '127.0.0.1', port: 0 });
      const e = await draft(),
        other = await draft(b);
      assert.equal(await repository.get(e.eventId), undefined);
      for (const op of [
        () => management.own(b, e.eventId),
        () => management.edit(b, e.eventId, { ...fields, expectedVersion: 1 }),
        () =>
          management.publish(
            b,
            e.eventId,
            { expectedVersion: 1 },
            'Bearer synthetic.b.access',
          ),
      ])
        await assert.rejects(op(), (err) => err.code === 'NOT_FOUND');
      assert.equal(
        (await management.own(b, other.eventId)).organiserId,
        b.subject,
      );
      await assert.rejects(
        configure({ ...e, eventId: other.eventId }, 10, 0),
        (err) => err.code === 'NOT_FOUND',
      );
      const edited = await Promise.allSettled([
        management.edit(a, e.eventId, {
          ...fields,
          title: 'Winner one',
          expectedVersion: 1,
        }),
        management.edit(a, e.eventId, {
          ...fields,
          title: 'Winner two',
          expectedVersion: 1,
        }),
      ]);
      assert.equal(edited.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(
        edited.find((r) => r.status === 'rejected').reason.code,
        'VERSION_CONFLICT',
      );
      await assert.rejects(
        management.publish(
          a,
          e.eventId,
          { expectedVersion: 2 },
          'Bearer synthetic.a.access',
        ),
        (err) => err.code === 'NOT_READY',
      );
      const initial = await Promise.allSettled([
        configure(e, 10, 0),
        configure(e, 10, 0),
      ]);
      assert.equal(initial.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal((await capacity.get(a, e.eventId)).configurationVersion, 1);
      await assert.rejects(
        capacity.get(b, e.eventId),
        (err) => err.code === 'NOT_FOUND',
      );
      await assert.rejects(
        capacity.put(
          b,
          e.eventId,
          { totalCapacity: 20, state: 'open', expectedVersion: 1 },
          'Bearer synthetic.b.access',
        ),
        (err) => err.code === 'NOT_FOUND',
      );
      const beforePublish = httpCalls.length,
        published = await management.publish(
          a,
          e.eventId,
          { expectedVersion: 2 },
          'Bearer synthetic.a.access',
        );
      assert.equal(httpCalls[beforePublish].kind, 'reservation');
      assert.equal(
        httpCalls.length,
        beforePublish + 1,
        'Publish capacity read must not recurse into Catalogue',
      );
      assert.deepEqual(
        await management.publish(
          a,
          e.eventId,
          { expectedVersion: 2 },
          'Bearer synthetic.a.access',
        ),
        published,
      );
      assert.equal(httpCalls.length, beforePublish + 1);
      let publishedVisible = false;
      const publicDeadline = Date.now() + 15000;
      while (Date.now() < publicDeadline) {
        if (
          (await repository.list(20)).items.some(
            (item) => item.eventId === e.eventId,
          )
        ) {
          publishedVisible = true;
          break;
        }
        await delay(200);
      }
      assert(
        publishedVisible,
        'Published organiser event must appear through the public GSI',
      );
      assert.deepEqual(Object.keys(await repository.get(e.eventId)).sort(), [
        'description',
        'eventId',
        'startsAt',
        'title',
        'venue',
      ]);
      const deadline = Date.now() + 15000;
      let visible = false;
      while (Date.now() < deadline) {
        const page = await management.list(a, { limit: '1' });
        if (page.items.some((x) => x.eventId === e.eventId)) {
          visible = true;
          break;
        }
        await delay(200);
      }
      assert(visible, 'Owned GSI must become queryable');
      assert.equal(
        (await management.list(b, {})).items.some(
          (x) => x.eventId === e.eventId,
        ),
        false,
      );
      const confirmed = await reservation.confirm(attendee, {
        eventId: e.eventId,
        quantity: 3,
        idempotencyKey: 'workflow-' + run,
      });
      bookings.push(confirmed);
      const issued = await ticketing.issue(confirmedEvent(confirmed));
      entryKeys.push(
        ...issued.tickets.map((t) => ({
          ticketId: t.ticketId,
          reservationId: confirmed.reservationId,
        })),
      );
      const accepted = await ticketing.entry(
        staff,
        confirmed.reservationId,
        issued.tickets[0].ticketId,
        { eventId: e.eventId },
        'entry-' + run,
      );
      assert.equal(accepted.replayed, false);
      assert.equal(
        (
          await ticketing.entry(
            staff,
            confirmed.reservationId,
            issued.tickets[0].ticketId,
            { eventId: e.eventId },
            'entry-' + run,
          )
        ).replayed,
        true,
      );
      await assert.rejects(
        ticketing.entry(
          staff,
          confirmed.reservationId,
          issued.tickets[0].ticketId,
          { eventId: e.eventId },
          'fresh-' + run,
        ),
        (err) => err.code === 'ALREADY_USED',
      );
      const used = await ticketing.own(attendee, confirmed.reservationId);
      assert.equal(used.tickets[0].status, 'used');
      assert.equal(used.tickets[1].status, 'issued');
      assert.deepEqual(await ticketing.issue(confirmedEvent(confirmed)), used);
      assert.equal((await configure(e, 12, 1)).remainingCapacity, 9);
      await assert.rejects(
        configure(e, 2, 2),
        (err) => err.code === 'CONFIGURATION_CONFLICT',
      );
      assert.equal((await configure(e, 12, 2, 'closed')).remainingCapacity, 9);
      await assert.rejects(
        reservation.confirm(attendee, {
          eventId: e.eventId,
          quantity: 1,
          idempotencyKey: 'closed-' + run,
        }),
        (err) => err.code === 'CAPACITY_EXHAUSTED',
      );
      assert.equal((await configure(e, 12, 3, 'open')).remainingCapacity, 9);
      journal.checks.push(
        'create/edit ownership and stale race; conditional capacity creation; point-in-time publish/non-recursion/replay; public draft privacy; complete HTTP-backed browse/reserve/direct issue/entry/replay/status/redelivery; capacity consumption/shrink/close/reopen',
      );
      for (let round = 0; round < 3; round++) {
        const race = await draft();
        await configure(race, 10, 0);
        await management.publish(
          a,
          race.eventId,
          { expectedVersion: 1 },
          'Bearer synthetic.a.access',
        );
        const outcomes = await Promise.allSettled([
          reservation.confirm(attendee, {
            eventId: race.eventId,
            quantity: 6,
            idempotencyKey: 'race-' + round + '-' + run,
          }),
          configure(race, 5, 1),
        ]);
        const booked =
          outcomes[0].status === 'fulfilled' ? outcomes[0].value : undefined;
        if (booked) bookings.push(booked);
        const r = await capacity.get(a, race.eventId);
        assert(
          r.remainingCapacity >= 0 && r.remainingCapacity <= r.totalCapacity,
        );
        assert.equal(r.totalCapacity - r.remainingCapacity, booked ? 6 : 0);
        assert.equal(
          outcomes.filter((r) => r.status === 'fulfilled').length,
          1,
          'Reduction vs booking: only the compatible winner commits',
        );
      }
      journal.checks.push(
        'three real booking-vs-capacity-reduction races: no overselling, negative count or lost decrement',
      );
      for (let round = 0; round < 3; round++) {
        const race = await draft();
        await configure(race, 10, 0);
        await management.publish(
          a,
          race.eventId,
          { expectedVersion: 1 },
          'Bearer synthetic.a.access',
        );
        const request = {
          eventId: race.eventId,
          quantity: 2,
          idempotencyKey: 'compatible-' + round + '-' + run,
        };
        const result = await Promise.allSettled([
          reservation.confirm(attendee, request),
          configure(race, 8, 1),
        ]);
        const booking =
          result[0].status === 'fulfilled'
            ? result[0].value
            : await reservation.confirm(attendee, request);
        bookings.push(booking);
        // A transaction conflict may make the single configuration attempt
        // uncertain. Explicitly reconcile GET, then decide on a fresh write.
        const current = await capacity.get(a, race.eventId);
        if (current.configurationVersion === 1) await configure(race, 8, 1);
        const final = await capacity.get(a, race.eventId);
        assert.equal(final.configurationVersion, 2);
        assert.equal(final.totalCapacity, 8);
        assert.equal(final.remainingCapacity, 6);
      }
      journal.checks.push(
        'three compatible booking-vs-shrink races: both changes retained; explicit GET reconciliation if configuration conflicted',
      );
      const uncertainUpdate = createCapacityManagement({
        store: {
          ...bookingStore,
          async configure(...args) {
            await bookingStore.configure(...args);
            throw unavailable();
          },
        },
        catalogue: createOwnerProof(env, transport('catalogue')),
      });
      await assert.rejects(
        uncertainUpdate.put(
          a,
          e.eventId,
          { totalCapacity: 13, state: 'open', expectedVersion: 4 },
          'Bearer synthetic.a.access',
        ),
        (err) => err.code === 'DEPENDENCY_UNAVAILABLE',
      );
      const reconciled = await capacity.get(a, e.eventId);
      assert.equal(reconciled.configurationVersion, 5);
      assert.equal(reconciled.totalCapacity, 13);
      assert.equal(reconciled.remainingCapacity, 10);
      await assert.rejects(
        configure(e, 13, 4),
        (err) => err.code === 'CONFIGURATION_CONFLICT',
      );
      assert.deepEqual(await capacity.get(a, e.eventId), reconciled);
      journal.checks.push(
        'actual committed arithmetic update with injected lost response: GET reveals version 5; stale repeat cannot add delta twice',
      );
      // Simulate a lost response only after an actual initial Put. Reconcile GET;
      // another version-0 request must never reset remaining capacity.
      const ambiguous = await draft(),
        uncertain = createCapacityManagement({
          store: {
            ...bookingStore,
            async initialise(...args) {
              await bookingStore.initialise(...args);
              throw Error('Injected lost committed initial response');
            },
          },
          catalogue: createOwnerProof(env, transport('catalogue')),
        });
      await assert.rejects(
        uncertain.put(
          a,
          ambiguous.eventId,
          { totalCapacity: 7, state: 'open', expectedVersion: 0 },
          'Bearer synthetic.a.access',
        ),
      );
      assert.equal(
        (await capacity.get(a, ambiguous.eventId)).configurationVersion,
        1,
      );
      await assert.rejects(
        configure(ambiguous, 50, 0),
        (err) => err.code === 'CONFIGURATION_CONFLICT',
      );
      journal.checks.push(
        'actual committed initialisation with injected lost response: GET reconciliation, no version-0 reset',
      );
    } finally {
      try {
        for (const key of entryKeys) {
          const ledger = await get(tdb, tc.entryTable, {
            ticketId: key.ticketId,
          });
          if (ledger) {
            assert.equal(ledger.staffSubject, staff.subject);
            await tdb.send(
              new DeleteCommand({
                TableName: tc.entryTable,
                Key: { ticketId: key.ticketId },
                ConditionExpression:
                  'reservationId = :r AND staffSubject = :s AND operationDigest = :d',
                ExpressionAttributeValues: {
                  ':r': key.reservationId,
                  ':s': staff.subject,
                  ':d': ledger.operationDigest,
                },
              }),
            );
          }
          assert.equal(
            await get(tdb, tc.entryTable, { ticketId: key.ticketId }),
            undefined,
          );
          journal.cleanup.push({
            table: tc.entryTable,
            key: { ticketId: key.ticketId },
            absent: true,
          });
        }
        for (const booking of bookings) {
          for (const table of [tc.table, rc.reservationTable]) {
            const row = await get(table === tc.table ? tdb : rdb, table, {
              reservationId: booking.reservationId,
            });
            if (row) {
              assert.equal(
                table === tc.table
                  ? row.source.data.attendeeSubject
                  : row.attendeeSubject,
                attendee.subject,
              );
              await (table === tc.table ? tdb : rdb).send(
                new DeleteCommand({
                  TableName: table,
                  Key: { reservationId: booking.reservationId },
                  ConditionExpression:
                    table === tc.table
                      ? 'sourceFingerprint = :value'
                      : 'attendeeSubject = :value',
                  ExpressionAttributeValues: {
                    ':value':
                      table === tc.table
                        ? row.sourceFingerprint
                        : attendee.subject,
                  },
                }),
              );
            }
            assert.equal(
              await get(table === tc.table ? tdb : rdb, table, {
                reservationId: booking.reservationId,
              }),
              undefined,
            );
            journal.cleanup.push({
              table,
              key: { reservationId: booking.reservationId },
              absent: true,
            });
          }
        }
        for (const e of owned) {
          const cap = await get(rdb, rc.capacityTable, { eventId: e.eventId });
          if (cap) {
            assert.equal(cap.organiserId, e.organiserId);
            await rdb.send(
              new DeleteCommand({
                TableName: rc.capacityTable,
                Key: { eventId: e.eventId },
                ConditionExpression:
                  'organiserId = :owner AND createdAt = :time',
                ExpressionAttributeValues: {
                  ':owner': e.organiserId,
                  ':time': cap.createdAt,
                },
              }),
            );
          }
          assert.equal(
            await get(rdb, rc.capacityTable, { eventId: e.eventId }),
            undefined,
          );
          journal.cleanup.push({
            table: rc.capacityTable,
            key: { eventId: e.eventId },
            absent: true,
          });
          await cdb.send(
            new DeleteCommand({
              TableName: cc.table,
              Key: { eventId: e.eventId },
              ConditionExpression: 'organiserId = :owner AND createdAt = :time',
              ExpressionAttributeValues: {
                ':owner': e.organiserId,
                ':time': e.createdAt,
              },
            }),
          );
          assert.equal(
            await get(cdb, cc.table, { eventId: e.eventId }),
            undefined,
          );
          journal.cleanup.push({
            table: cc.table,
            key: { eventId: e.eventId },
            absent: true,
          });
        }
        journal.cleanupVerified = true;
      } finally {
        await writeFile(
          '.local/terraform/management-integration.json',
          JSON.stringify({ ...journal, httpCalls }, null, 2) + '\n',
        );
        await Promise.all([ca.close(), ra.close()]);
        cdb.destroy();
        rdb.destroy();
        tdb.destroy();
      }
    }
    console.log(
      JSON.stringify({
        checks: journal.checks,
        cleanupKeys: journal.cleanup.length,
        cleanupVerified: journal.cleanupVerified,
        privateHttpCalls: httpCalls.length,
      }),
    );
  },
);
