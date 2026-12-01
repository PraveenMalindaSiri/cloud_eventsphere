# Synthetic Catalogue fixtures

`catalogue-events.json` contains eight invented events: six published, two drafts,
stable UUIDs, synthetic organisers, bounded text and canonical UTC dates.
The first two published events share a start time to exercise the UUID tie-breaker.
No personal data or external image/API dependencies.

After building/deploying:

```powershell
npm run local:infra -- seed
npm run local:infra -- seed
```

The command validates all fixtures before writes and this stack's table outputs.
Conditional inserts create absent IDs. Matching records remain unchanged;
conflicting contents are reported without overwriting. Partial failures exit
nonzero with counts/IDs. Index visibility polling is bounded. Observed first run:
inserted 8; second: inserted 0/unchanged 8, no conflicts/failures.

No reset/clear/scan/delete action. Preserve unrelated/user-modified rows.
Terraform owns the table/index, not application rows. Explicit stack removal
would delete its data; ordinary checks retain them.
