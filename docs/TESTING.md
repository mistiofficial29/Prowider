# Verification and technical evaluation

These results were obtained during the review of the uploaded assignment on **22 December 2026 (IST)**. Tests ran against a real disposable PostgreSQL 19 test instance on Linux, Node.js 24.24.0 and Chromium. The test database was separate from the application database. No cloud deployment has been claimed.

## Automated checks

| Command                    | Observed result                                                               |
| -------------------------- | ----------------------------------------------------------------------------- |
| `npm ci`                   | Dependencies installed; Prisma Client generated                               |
| `npm run db:migrate`       | Both PostgreSQL migrations applied; repeat reported no pending migrations     |
| `npm run db:seed`          | 3 services, 8 providers, 16 provider-service mappings and 16 allocation rules |
| `npm run lint`             | Passed                                                                        |
| `npm run format:check`     | Passed                                                                        |
| `npm run typecheck`        | Passed                                                                        |
| `npm run test:unit`        | 41/41 passed (3 files)                                                        |
| `npm run test:integration` | 70/70 passed (5 files, actual database)                                       |
| `npm run build`            | Production build succeeded                                                    |
| `npm run test:e2e`         | 33/33 passed on production server with Chromium                               |

**Total: 144 automated tests passed.** The environment's system Chromium launcher was broken and the normal Playwright browser download failed. An actual Chromium binary installed in a temporary directory was used through the documented CHROMIUM_PATH option and the suite was rerun successfully. This alternative browser is not a project dependency.

## What the tests actually cover

| Area                     | Evidence                                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Functional correctness   | Mandatory providers P1/P5/P1+P4; exact 3 assignments; fair rotation; duplicate mobile/service and allowed different service; pending reasons.                                                   |
| Database architecture    | Real migrations; foreign keys, unique constraints, quota CHECK, deferred assignment-count trigger; forced failure of notification insertion rolled back enquiry, assignments, quota and cursor. |
| Backend reliability      | 15 duplicate submissions concurrently; 20 simultaneous Service 2 enquiries; 60 concurrent mixed enquiries; rollover, retries, provider activation change races and concurrent payment resets.   |
| API and authorization    | Validation, response codes, rate limits; missing, forged and expired session rejection; same-origin checks; private dashboard, providers, leads and subscription APIs; webhook validation.      |
| Payment reliability      | Successful/failed/late payments; duplicate event ID and different ID referencing same payment; 20 concurrent webhook attempts; one quota reset.                                                 |
| Notification reliability | Outbox failure; repeated retries; concurrent workers; abandoned processing claim recovery; no duplicate assignment.                                                                             |
| Frontend                 | Public validation, shared login, logout, subscription pending state, live dashboard updates across tabs, filters, pagination, all test tools and feedback.                                      |
| Layout                   | Browser assertions at 360, 390, 768, 1024 and 1440px for home, request form, dashboard, tools and login; no horizontal document overflow.                                                       |
| Scalability              | Multi-instance runtime check and shared row locks; small pg connection pools, indexes, persistent rotation, bounded retries and server-side pagination.                                         |
| Source quality           | ESLint, strict TypeScript, Prettier; business logic split from routes and forms.                                                                                                                |
| Deployment reliability   | Local production build and server boot; two processes share one database; restart retained records. Cloud hosting, TLS/cloud pooler and public URL are not yet verified.                        |
| Documentation            | README, START_HERE, API, DATABASE, ARCHITECTURE and INTERVIEW walkthrough.                                                                                                                      |

## Actual inspected database evidence

After the final successful E2E suite (rerun after dependency changes), a read-only PostgreSQL query returned:

| Metric                      | Value |
| --------------------------- | ----: |
| Services                    |     3 |
| Providers                   |     8 |
| Allocated enquiries         |    22 |
| Pending enquiries           |    17 |
| Assignments                 |    66 |
| Total historical quota used |    66 |
| Over-quota periods          |     0 |
| Notification records        |    66 |
| Payment event records       |    13 |

All allocated enquiries had exactly three assignments. These values are from synthetic test data, not preloaded demo records. The shipped project contains the schema and seed, not this test database.

Independent runtime check against the separate freshly seeded application database:

- Ran two production Next.js server instances against a shared PostgreSQL database.
- Sent 20 concurrent mixed-service enquiries split between both servers. All 20 saved; 17 allocated, 3 pending, 51 assignments, 51 total quota used, 0 over-quota periods.
- Sent the same existing request to each instance. Both returned HTTP 409.
- Verified unauthenticated dashboard, provider and lead API GET requests returned HTTP 401.
- Signed in: HTTP 200; observed Secure, HttpOnly and SameSite cookies; same signed session accepted across both instances.
- Stopped both processes; connection failed while offline; started one again. Actual database counters and rotation cursors were identical, signed session still valid and integrity report passed.
- Captured actual browser screenshots in `docs/verification`. Dashboard screenshot uses synthetic customer names only.

## Dependency audit, secret checks and limitations

The first dependency audit found high-severity advisories in transitive Prisma tooling dependencies (Effect and mysql2). Compatible same-major versions are now pinned through npm overrides; the subsequent full `npm audit --json` and production-only audit both reported **0 vulnerabilities**. All automated tests passed again after these dependency overrides. This is the output of an npm audit at review time, not a guarantee that all future vulnerabilities are absent.

- Confirmed .env is ignored; it is excluded from the delivered archive. Generated client, dependency directory, test traces and build outputs are also excluded. Scanned .next/static for the actual temporary evaluator password and signing-secret values; no matches were found.
- Local test credentials in tests are obvious test fixtures, not deployed credentials. The setup wizard generates fresh application secrets; keep them private.
- Shared password + stateless signed session is deliberate for this evaluator assignment. It is not individual provider access control. Browser logout deletes its cookie; the token expires after four hours. If a token were stolen it is not individually revocable before expiration.
- Exact aggregate counts and offset pagination are sensible for the mini app but may become costly at large scale.
- Notification delivery is a simulation. Automatic retry runs on subsequent traffic; with no traffic, use the manual retry button. A real service should use a scheduled worker and an idempotent delivery provider.
- Payment is simulated, as requested; there is no real money movement.
- Production database TLS/cloud connection settings, live URL, and browser behavior outside Chromium must be verified after publishing. The user must provide their own cloud accounts and credentials.

A GitHub Actions verification workflow is included for future pushes; it has not run on GitHub because the repository is not yet published.

## Reproduce

Follow `docs/START_HERE.md`. Only integration/E2E tests wipe the database in TEST_DATABASE_URL. The application database is not touched by the test suite.

```bash
npm run lint
npm run format:check
npm run typecheck
npm run test:unit
npm run test:integration
npm run build
npx playwright install chromium
npm run test:e2e
npm run db:inspect
```

The final command prints counts and quotas without customer phone numbers or names.
