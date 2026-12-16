# EventSphere

EventSphere retains its independent catalogue, reservation and ticketing services, attendee-registration trigger and React frontend. Backend Lambdas use Node 24/x86_64; development tooling uses Node 26.

GitHub provides automated CI. Deployment and teardown are scripted manual PowerShell operations, run only with current AWS authorization.

Read the [student operator guide](docs/phases/phase-08/G/OPERATOR_GUIDE.md). Source-ZIP readers can use its identical [included copy](docs/aws-session.md). The guide covers private setup, the single local state, confirmation, frontend publication, failures and data loss during teardown.

```powershell
npm ci
npm run check
npm run package:lambda:built
npm run check:terraform
```

The two cloud entry points, to run only after review/authorization, are:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Deploy.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\Destroy.ps1
```

`npm run dev` is a frontend-only non-production preview, with no cloud deployment. See [architecture/security](docs/aws-pilot.md), [hosting design](docs/frontend-hosting.md), [CI](docs/ci-cd.md), and [project status](docs/PROJECT_STATUS.md).

Phase 8F receipts record scoped application/support removal. Phase 8G is offline implementation; live deployment, business checks and teardown with the new commands remain pending. The assignment reference brief remains missing, so requirements compliance is not claimed from health or build results.
