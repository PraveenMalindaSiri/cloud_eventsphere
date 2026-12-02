# ReservationConfirmed v1

Reservation produces the exact envelope defined in reservation-confirmed-v1.json;
Ticketing independently validates it. The maximum UTF-8 body is 8 KiB. No tokens,
raw idempotency keys, request headers or event descriptions are transmitted.

The envelope eventId is `ev_` plus SHA256 of JSON.stringify of
`["ReservationConfirmed",1,reservationId]`. The nested data.eventId is the Catalogue
UUID. correlationId must equal data.reservationId; occurredAt is the original
canonical UTC confirmation time. Both validators enforce these semantic constraints
in addition to the schema. quantity is an integer from 1 through 10.

The producer constructs the payload from a strongly reread committed confirmation.
Retries retain the identity, owner, quantity and original time. The consumer hashes
the full canonical envelope (fixed property order) and conditionally inserts one
ticket-set item. Equivalent object key order is harmless; conflicting facts for
the same reservation fail without changing the original tickets.

Standard SQS delivery is at least once. Duplicates and concurrency reuse persisted
ticket IDs; this is not exactly-once delivery. Different reservations are independent
and have no order requirement. Cancellation/amendment ordering is outside v1.
