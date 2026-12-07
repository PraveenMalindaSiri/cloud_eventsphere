# Synthetic Catalogue fixtures

`catalogue-events.json` contains eight invented events: six published, two drafts,
stable UUIDs, synthetic organisers, bounded text and canonical UTC dates.
The first two published events share a start time to exercise the UUID tie-breaker.
No personal data or external image/API dependencies.

Only after an approved AWS deployment and current data-operation authorisation:

```powershell
npm run aws:infra -- seed
npm run aws:infra -- seed
```

The command validates all fixtures before writes and this stack's table outputs.
Conditional inserts create absent IDs. Matching records remain unchanged;
conflicting contents are reported without overwriting. Partial failures exit
nonzero with counts/IDs. Index visibility polling is bounded. Observed first run:
inserted 8; second: inserted 0/unchanged 8, no conflicts/failures.

No reset/clear/scan/delete action. Preserve unrelated/user-modified rows.
Terraform owns the table/index, not application rows. Explicit stack removal
would delete its data; ordinary checks retain them.

## Reservation inventory

reservation-capacity.json owns setup counters for the same six published event IDs;
Catalogue never stores capacity. Totals are 12/20/8/15/4/0; the last event is a valid
sold-out advisory response. After approved AWS deployment and current authorisation, run npm run aws:infra -- seed. It inserts
only absent rows and preserves consumed remainingCapacity, open/closed state and
timestamps on valid matching rows. Static total/identity conflicts are reported;
reservations are untouched. No reset/delete-all.

Historical retired emulator database tests used separate random synthetic inventory and reservation
IDs, a test-double Catalogue client and exact conditional cleanup. Main fixtures
were never decremented/reset by those tests. Future real HTTP consumption must be verified
separately through the deployed availability read.
