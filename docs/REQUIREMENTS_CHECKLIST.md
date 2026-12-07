# Requirements checklist

Current Stage D source adds UI clarity, attendee/organiser registration with immutable initial intent, individual identifier-only QR and staff camera scanning before explicit existing entry validation. Offline behavior/security/lifecycle checks are distinct from the historical cloud acceptance below. Stage D real email, membership/immutability, multi-device camera and hosted layout checks are pending a fresh exact plan/acceptance session. No new business service/table/API, AWS operation, LocalStack retirement or CI/CD is included. See [current status](PROJECT_STATUS.md).

Historical Stage C checkpoint: Phase 8A Stage C passed hosted acceptance, then its separately approved exact teardown removed the three frontend objects and 91 owned resources. Owned absence and zero-resource/zero-output state are verified with lineage/history, source, evidence, private inputs and LocalStack preserved. Historical acceptance proved separate account pages, trusted-owner history with 10-to-12 pagination, two-account isolation, automatic tickets, partial/full use and operator browser/email observations. See [current status](PROJECT_STATUS.md) and [booking history](booking-history.md). Past/unknown/failure fixtures are offline evidence; ticket use does not prove attendance. No general cleanup or CI/CD has begun; prior results below remain historical.

Phase 8A Stage B applied the approved 91-creation plan and published the reviewed
frontend through private S3/CloudFront. Hosted HTTP/protocol/business checks and
operator browser/email acceptance passed. The separately approved three-object/
91-resource teardown is complete; owned absence and retained zero-resource state
with preserved lineage/history were verified. Prior acceptance remains historical.
Prior offline verification passed 150 tests.
See PROJECT_STATUS.md and frontend-hosting.md for current
scope. Earlier deployment/teardown statements below preserve their recorded history.

Basis: the user-supplied Phase 1 requirements summary dated 28 November 2026.
The source assignment DOCX is absent from the repository. Verify this mapping
against it when supplied. Health/readiness checks do not satisfy business,
security, persistence or cloud requirements. IDs below are local tracking IDs.

| ID  | Requirement                                                                                                                                                                                                                                                   | Current status and evidence                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B01 | Fictional EventSphere pilot replacing a slow/overselling monolith; synthetic data only                                                                                                                                                                        | Six published/two draft deterministic fixtures plus 14 bounded organiser acceptance events; synthetic data only                                                                                                          |
| B02 | Browser plus at least three separately deployable Catalogue, Reservation, Ticketing services                                                                                                                                                                  | Three APIs, publisher and registration support were deployed/hash-verified in the accepted 91-resource Phase 8A pilot; its exact approved teardown is now complete                                                       |
| B03 | Attendee, organiser, venue-staff roles; own reservations/tickets and own organiser events                                                                                                                                                                     | Hosted role/owner denials and verified-email attendee-only signup passed; all owned pool users/groups were removed by the separately approved teardown                                                                   |
| B04 | Persist events, capacity/reservations, tickets and entry records with exclusive service ownership                                                                                                                                                             | Five-table persistence and exact known-row strong reads passed before all owned table data was removed by approved teardown; historical evidence remains                                                                 |
| B05 | Browse -> reserve capacity -> obtain ticket -> validate entry -> updated status                                                                                                                                                                               | Actual hosted organiser create/capacity/publish -> attendee booking -> automatic tickets -> staff entry -> used status after reload passed; repeat entry and cross-attendee access denied                                |
| B06 | Consume a separately deployed service API and an external/instructor-approved mock API; optional payment only sandbox/mock                                                                                                                                    | Reservation consumes deployed Catalogue HTTP; real AWS Open-Meteo and current-weather UI passed; offline provider timeout/malformed/unavailable/recovery evidence is separate                                            |
| B07 | Interface and core services deployed to AWS; lightweight deployment sufficient                                                                                                                                                                                | AWS backend and private S3/CloudFront HTTPS UI deployed and accepted, then all three frontend objects and 91 resources removed after separate approval; zero-resource state/history retained                             |
| B08 | 500 concurrent portal users as production design assumption                                                                                                                                                                                                   | No load evidence; not a mandatory test load                                                                                                                                                                              |
| B09 | Explain controls for 99.9% monthly availability, four-hour RTO, one-hour RPO                                                                                                                                                                                  | Not yet designed/proven                                                                                                                                                                                                  |
| T1  | Component/deployment diagrams, data flows, responsibilities; justified hosting/storage/identity/communication; pilot/production trade-offs; no ECDWA1 design required                                                                                         | Current browsing data-flow/ownership and index trade-offs documented; broader diagrams/justification pending                                                                                                             |
| T2  | Working journey; REST verbs/routes/status/JSON/validation/errors; versioned OpenAPI with auth/schemas/examples; backend API consumption; external/mock success, timeout, malformed and unavailable handling; reproducible source/dependencies                 | 15 OpenAPI paths plus ReservationConfirmed v1 schema; combined AWS journeys/registration/pagination/weather passed; bounded provider failure/recovery verified with offline fixtures                                     |
| T3  | Identity, TLS, server-side roles/record ownership, negative cross-attendee/cross-organiser checks; input/secret/service/database protection; redacted evidence                                                                                                | Live missing/invalid/ID-token, role 403, owner 404 and foreign cursor 400 checks passed; attendee-only email signup/unconfirmed denial and exclusive table/IAM boundaries verified                                       |
| T4  | Confirmed-reservation event triggers issuance/notification; queue schema/publisher/consumer; retries/duplicates/order/eventual consistency; final-place race; single accepted entry; explicit capacity-failure compensation/recovery; transaction limitations | Real AWS automatic issuance, final-place/capacity contention, same/competing/different-ticket entry and post-entry committed redelivery passed; no cancellation framework added                                          |
| T5  | Bounded timeouts/retries, controlled failure/user response/recovery; protect retried non-idempotent operations; actual representative backup restore; production scaling/Multi-AZ/DR discussion                                                               | Bounded HTTP/SDK/domain deadlines and uncertainty reconciliation tested; insufficient transaction has no partial write; backup/distributed recovery pending                                                              |
| T6  | Repeatable permitted workload at three increasing loads; dataset/environment/tool/duration/concurrency; latency/throughput/errors/resource metrics; scripts/results/bottlenecks; limits of 500-user conclusions                                               | Not implemented; no load generator or performance evidence                                                                                                                                                               |
| T7  | Structured logs, health, useful metric/alert; correlation across reservation/issuance; diagnose T5 failure; no sensitive logs                                                                                                                                 | Generated UUID/safe route logs, endpoint host/port and liveness; safe event/reservation/message correlation implemented; metrics/alerts pending                                                                          |
| T8  | Unit/integration/API/end-to-end/manual tests; happy/invalid/unauthorised/exhausted/race/dependency/duplicate/re-entry cases; expected vs actual results/gaps/reproducibility and real deployment checks                                                       | Stage A 150 offline tests plus Phase 8A hosted HTTP/OAuth/business/strong-read checks and operator-observed browser/email, keyboard, narrow layout and actual 200% zoom; exhaustive audit/performance proof remains open |
| D1  | 4,000-5,000-word PDF excluding references/appendices; Harvard references and university AI rules                                                                                                                                                              | Not prepared; verify against source brief                                                                                                                                                                                |
| D2  | Source ZIP/README/deployment evidence                                                                                                                                                                                                                         | Clean source ZIP, reproducible seed/deploy commands and local evidence available; full AWS/assignment deliverables pending                                                                                               |
| D3  | 10-15 slides; 15-minute combined presentation/demo/viva                                                                                                                                                                                                       | Not prepared                                                                                                                                                                                                             |
| D4  | Marking: design 20%, implementation 40%, testing/results 20%, presentation/viva 20%                                                                                                                                                                           | Supplied summary only; source verification pending                                                                                                                                                                       |

Chosen direction: public Git/private npm workspaces, React/TypeScript/Fastify,
Node 26.13.1/npm 12.2.3 development, Node 24 backend deployment, Terraform and
API Gateway REST for local and planned AWS deployment. Active localstack-aws
uses 4566/4510-4559 with persistence unchanged/disabled. Catalogue resources are
extended in place with an event table/index and retained after deployed list/detail,
pagination/error/privacy, seed idempotence, native/Lambda reads, Vite proxy and a
no-change plan. Earlier health-stack destroy/recreate checks passed. This does not establish AWS deployment or backup/restore.
Cognito authentication now has real AWS verification; local mode still has no identity replacement.
Catalogue, Reservation and Ticketing persistence and queue ownership are implemented;
Phase 7 entry also passed combined live AWS acceptance before the separately
approved teardown. CI/CD remains open. Offline UI previews supplement the prior
operator-assisted checks; physical keyboard traversal/native zoom and a broader
accessibility audit remain manual.
See PROJECT_STATUS.md and infra/local/README.md for current evidence and limitations.

Intended submission: **29 January 2027**, correcting the brief's reported printed
year; official schedule and timezone govern. Phase-only evidence/reference
material stays ignored and is not part of the public source ZIP.

Phase 4 baseline inspection found the active LocalStack instance empty while the
retained state describes the previous 16-resource Catalogue deployment. The user approved 28 creations to reconstruct only owned Catalogue resources and
add Reservation. The resulting 28-resource deployment, fixtures and no-change plan
were verified; no prior data edits or backup restore is claimed. See current PROJECT_STATUS.md.

Phase 5 Stage B applied the exact approved 35-creation plan with unreserved concurrency (-1); scoped live auth/API/data tests passed and a no-change plan was obtained. The user subsequently approved the exact 35-deletion teardown; owned-resource absence and zero-resource Terraform state were verified. State/history/source/evidence are retained; synthetic cloud users/data were deleted. Local owned tables were already absent before this phase and were not recovered/reseeded. See current PROJECT_STATUS.md and aws-pilot.md.

Phase 6 Stage A recovered the absent local baseline through a reviewed 52-creation
plan, exercised actual Scheduler/SQS/Lambda/durable tickets and exact cleanup, and
produced a 59-creation AWS plan without applying. Read current PROJECT_STATUS.md
and ticket-issuance.md for injected-versus-real checks and Stage B/manual gaps.

Phase 6 Stage B deployed the exact approved 59-resource plan. Real Cognito/API
assertions, automatic issuance before manual invocation, same ticket IDs/capacity
on replay/redelivery, bounded mapping recovery, operator pending/ready/reload and
final sign-out passed. The exact 59-deletion teardown was then approved and
executed; retained state owns zero resources and source/history remain.
Current source/COMPLETION distinguish live AWS checks from earlier injected/local
failure tests. No entry/500-user/backup-restore completion is claimed.

## User-requested registration improvement

Phase 7B follow-up added attendee-only classic Hosted UI signup with verified
email and a separate fixed-group post-confirmation function. This is a chosen
user-facing improvement, not a new assignment requirement. The follow-up's own
offline evidence did not establish live AWS behaviour.
The organiser More owned events query suffix is corrected and covered through
the actual application boundary offline. Existing owner/version, booking,
issuance and entry requirements/limits remain. Real email, trigger IAM, group
assignment and browser registration subsequently passed the reviewed Phase 7C session.

**Historical Stage B status, before teardown approval:** Phase 7C Stage B completed the combined pilot acceptance after an independently approved five-permission correction. At that stopping point, the final infrastructure plan had 81 no-ops; a fresh 81-deletion teardown awaited separate approval. Seven known synthetic pool accounts and all test rows remained. LocalStack was unchanged. This describes the earlier retained deployment, not the current status.

**Historical Phase 7C teardown status:** Phase 7C teardown is complete after separate exact-plan approval: 81 destroyed, owned-resource absence including Cognito domain verified, zero-resource state retained with unchanged lineage/advanced serial. Earlier deployment-retained/teardown-pending statements are historical. LocalStack, source, evidence, operator identity/access key and unrelated resources are preserved. No later phase was started. See PROJECT_STATUS.md for the current scope and limits.
