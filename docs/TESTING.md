# Testing

Results below are from real runs on 21 December 2026, against PostgreSQL 16 on Linux with Node.js 22. They were **not** run against Supabase or Vercel; see "Not tested yet".

## Automated tests

| Command | Result |
|---|---|
| `npm run lint` | No errors or warnings |
| `npm run typecheck` | No errors |
| `npm test` | 106 of 106 passed (unit and integration) |
| `npm run build` | Succeeded, also from a clean install without a `.env` file |
| `npm run test:e2e` | 19 of 19 passed (Chromium, production build) |

Integration tests use a real, separate PostgreSQL database built from the migration files. Nothing in the database layer is mocked.

| Area | File | Covers |
|---|---|---|
| Validation, policy, security | `tests/unit` | Mobile formats, rotation order, signatures, sessions, backoff, month arithmetic |
| Distribution | `integration/distribution.test.ts` | Mandatory providers, fairness, rotation after reconnecting, skipping, each pending reason, retries, database-level rules |
| Concurrency | `integration/concurrency.test.ts` | See below |
| Payments | `integration/payments.test.ts` | Activation, reset, duplicates, failures, late failures, ten kinds of rejected webhook |
| Notifications | `integration/notifications.test.ts` | Failure, retry, attempt limit, ten workers at once, dead worker |
| API | `integration/api.test.ts` | Status codes, rate limits, dashboard numbers, search, paging, authorization |
| Browser | `e2e/app.spec.ts` | Form, live dashboard update without navigation, every test tool, filters, layout at 360, 768 and 1280 px |

## Concurrency outcomes

| Scenario | Result |
|---|---|
| 10 simultaneous Service 1 leads | 10 allocated; quota used by Providers 1 to 4: 10, 7, 7, 6 |
| 20 simultaneous Service 2 leads | 10 allocated, 10 pending (Provider 5 reached its quota) |
| 60 simultaneous mixed leads | All saved, no deadlock errors, no quota above 10 |
| 15 identical enquiries | 1 accepted, 14 rejected |
| 40 leads while 3 payments reset quotas | Every integrity check passed |
| 20 leads as the month rolls over | One new period per provider, history kept |
| 10 simultaneous retries of one pending lead | 3 assignments, quota used once |
| 20 simultaneous webhooks for one payment | 1 processed, 19 acknowledged as duplicates, one reset |

Pending leads are the correct outcome when a mandatory provider has no quota left.

## Do the tests notice broken code?

Protections were removed one at a time to check:

| Removed | Tests that failed |
|---|---|
| Row locks in allocation | 7 |
| "Payment already succeeded" check | 3 |
| Lock when claiming notifications | 1 |

## Manual checks

- **Two server processes, one database:** 40 simultaneous leads split across both gave 19 allocated and 21 pending. Quota used (57) equalled assignments (57), and no provider passed 10.
- **Server killed with SIGKILL during 30 simultaneous leads:** 26 connections were lost. The 5 leads already committed were complete and there were no partial allocations. After a restart the data was identical, and the 15 undelivered notifications were sent once new enquiries arrived. For this check, claim times were moved back to skip the 60 second wait.
- **Browser bundle:** `.next/static` contained neither the secret values nor their variable names.
- **Migrations:** applied through Prisma's own schema engine (its WebAssembly build); a second run applied nothing. The seed was run twice with no changes the second time.

## Not tested yet

- `prisma migrate deploy` itself: the development environment could not download Prisma's native engine, so the same migrations were applied with the WebAssembly build of that engine.
- Supabase's connection pooler, TLS to Supabase, and Vercel. Run the smoke test in the README after deploying.
- Browsers other than Chromium.

## Known issues

- `npm audit` reports high-severity advisories in `effect`, a dependency of the Prisma command-line tool. The tool runs during installs, builds and migrations, not while serving requests. The suggested fix is a downgrade to Prisma 6, so it was not applied.

## Reproduce

```bash
# .env needs TEST_DATABASE_URL: a separate database with "test" in its name. It is wiped.
npm run lint && npm run typecheck && npm test
npx playwright install chromium
npm run build && npm run test:e2e
```
