# Requirements checklist

Source: the workspace initialisation prompt. The assignment DOCX and discussion
backup were absent during initialisation; **check the source brief before treating
this as a complete or authoritative assignment mapping**. Health scaffolding does
not satisfy business, security, persistence or cloud requirements.

| Requirement                                                                | Current status                                                                             |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| React/TypeScript browser foundation and three independent services         | Implemented locally, health diagnostics only                                               |
| Complete attendee/organiser/venue-staff browser journey                    | Not implemented                                                                            |
| Catalogue event/publication and organiser ownership                        | Not implemented                                                                            |
| Reservation authoritative capacity and safe concurrent reservations        | Not implemented                                                                            |
| Ticket issuance and entry-validation records                               | Not implemented                                                                            |
| Persistence, private resource ownership and service data isolation         | Boundaries documented; persistence/ownership controls not implemented                      |
| API/OpenAPI and service integration                                        | Three health routes contracted; business APIs/events/integration not implemented           |
| Roles, authentication, authorisation, TLS and security evidence            | Not implemented; native local HTTP only                                                    |
| Async messaging, duplicate protection and idempotency                      | Not implemented                                                                            |
| Repeated-entry prevention and competing-request correctness                | Not implemented                                                                            |
| Retry, DLQ handling, recovery and failure isolation                        | Not implemented                                                                            |
| Resilience, backup and restore evidence                                    | Not implemented or tested                                                                  |
| Three load levels with repeatable performance evidence                     | Not implemented or tested; exact levels need brief                                         |
| Logs, correlation and metrics                                              | Minimal per-request IDs/logs only; distributed correlation/metrics pending                 |
| Unit tests                                                                 | No business unit suite; foundation checks do not establish business coverage               |
| Integration tests                                                          | Technical app/adapter checks and local HTTP smoke only; business/cloud integration pending |
| End-to-end tests                                                           | Diagnostic browser verification only if recorded; automated business suite pending         |
| Performance tests                                                          | Not implemented                                                                            |
| AWS deployment verification and reproducibility via IaC                    | Not implemented; no account access or deployment in this task                              |
| Tear down/recreate for viva, restoration demonstration                     | Not implemented                                                                            |
| Final deliverables: source, report, evidence, diagrams, demo/viva material | Scaffold source/docs only; full deliverables and exact rubric need brief                   |

Submission year is **2027**; intended date **29 January 2027**, subject to the
official university schedule. CI/CD, cloud routing/stack topology and local cloud
emulation decisions remain open. TypeScript is the accepted scaffold backend
default from this prompt; only one backend implementation was created.
