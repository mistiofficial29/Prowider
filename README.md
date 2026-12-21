# Prowider: lead generation and automatic distribution

Customers submit an enquiry for a service. Prowider saves it and, in the same database transaction, assigns it to exactly three providers under fixed rules. Built for the Prowider Full Stack Developer practical assignment.

**Live demo:** Not published yet. See [Windows setup and deployment](docs/START_HERE.md).

| Page               | Purpose                                                                   |
| ------------------ | ------------------------------------------------------------------------- |
| `/request-service` | Public enquiry form                                                       |
| `/dashboard`       | Evaluator-only common dashboard for all eight providers, quotas and leads |
| `/test-tools`      | Password-protected panel that tests the whole system                      |

Start with [Windows setup and submission](docs/START_HERE.md) and [interview walkthrough](docs/INTERVIEW.md). More detail: [API](docs/API.md), [database](docs/DATABASE.md), [architecture](docs/ARCHITECTURE.md), [testing](docs/TESTING.md).

## The problem and the objectives

Sharing leads looks simple until many customers submit at once. Then a careless system gives a provider an 11th lead, assigns a lead to two providers instead of three, or accepts the same enquiry twice. The assignment asks for a small system that stays correct in those cases, resets quotas from a verified payment webhook, survives failed notifications, and shows changes without a page refresh.

## Features

- Enquiry form with shared client and server validation; one enquiry per mobile number and service, enforced by the database
- Mandatory providers plus a persistent round-robin for the remaining places
- Leads that cannot be allocated are kept as pending, with the reason, and can be retried
- Protected dashboard with search, filters, server-side paging and 2.5 second polling
- Server-checked evaluator session, signed HttpOnly cookie, expiry, logout, same-origin writes and login rate limiting
- Subscriptions activated only by a signed, idempotent webhook
- Notification outbox with automatic and manual retry (**simulated email; nothing is really sent**)
- Test panel covering concurrency, payments, failures and integrity checks

## Technology

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS 4, PostgreSQL, Prisma 7 with the `pg` driver adapter, Zod, TanStack Query, Vitest and Playwright. One application, no separate backend.

## Architecture

```mermaid
flowchart LR
  F[Enquiry form] -->|POST /api/enquiries| A[Allocation service]
  G[Payment gateway, simulated] -->|signed webhook| W[Webhook service]
  A -->|one transaction| DB[(PostgreSQL)]
  W -->|one transaction| DB
  A -.->|after commit| N[Notification dispatcher]
  N --> DB
  D[Dashboard] -->|polls every 2.5 s| Q[Read queries]
  Q --> DB
```

Route handlers in `src/app/api` only parse, authorize and respond. Business logic is in `src/services`. The allocation decision itself is a pure function in `allocation-policy.ts`.

```text
prisma/            schema, migrations, seed
src/app/           pages and API routes
src/components/    ui, forms, dashboard, testing
src/services/      allocation, quota, subscription, webhook, notification, integrity, test tools
src/lib/           database, validation, security, errors, rate limiting
tests/             unit, integration, e2e
docs/              API, DATABASE, ARCHITECTURE, TESTING
```

## Database design

```mermaid
erDiagram
  SERVICE ||--o{ PROVIDER_SERVICE : "offered through"
  PROVIDER ||--o{ PROVIDER_SERVICE : offers
  PROVIDER_SERVICE ||--o| ALLOCATION_RULE : "configured by"
  SERVICE ||--|| ROTATION_STATE : "has cursor"
  SERVICE ||--o{ ENQUIRY : "requested in"
  ENQUIRY ||--o{ LEAD_ASSIGNMENT : "0 or 3"
  PROVIDER ||--o{ LEAD_ASSIGNMENT : receives
  PROVIDER ||--o{ PROVIDER_QUOTA_PERIOD : has
  PROVIDER_QUOTA_PERIOD ||--o{ LEAD_ASSIGNMENT : counts
  LEAD_ASSIGNMENT ||--o{ NOTIFICATION : queues
  PROVIDER ||--o{ SUBSCRIPTION : has
  SUBSCRIPTION ||--o{ PAYMENT : "paid by"
  PAYMENT ||--o{ PAYMENT_EVENT : records
```

`audit_log` and `rate_limit` stand alone. Tables, constraints and indexes are explained in [docs/DATABASE.md](docs/DATABASE.md).

## Lead distribution

| Service   | Always receives   | Takes turns             |
| --------- | ----------------- | ----------------------- |
| Service 1 | Provider 1        | two of 2, 3, 4          |
| Service 2 | Provider 5        | two of 6, 7, 8          |
| Service 3 | Providers 1 and 4 | one of 2, 3, 5, 6, 7, 8 |

These rules are rows in `allocation_rule`, not code.

**Rotation.** `rotation_state` stores one cursor per service. Allocation walks the ring from the cursor, skips providers that are inactive or out of quota, and saves the position after the last one chosen. For Service 1 that gives 2+3, 4+2, 3+4, and repeats. The cursor moves only when an allocation commits, and survives restarts because it is a database row.

**Pending.** A mandatory provider is never replaced. If one is inactive or out of quota, or too few optional providers are left, the enquiry is saved as `PENDING` with a reason, no assignments and no quota used. An evaluator can retry pending leads, oldest first, from the test panel.

**Quota.** Each provider has 10 leads per monthly period, shared across its services. A new period starts when the month ends (handled inside the next allocation, so no scheduled job is needed) or when a **verified successful payment** arrives, which starts a fresh month at 0 used. A paid reset can therefore give a provider more than 10 leads in one calendar month: that is what the assignment's "quota should be reset to 10" means. Old periods and assignments are never deleted. A provider does not need a subscription to receive its first 10 leads.

## Concurrency and transactions

Each allocation is one PostgreSQL transaction that locks rows in a fixed order: enquiry, rotation cursor, providers by id, quota periods. Two leads for the same service queue on the cursor; leads for different services queue on the providers they share. Because everyone locks in the same order they wait rather than deadlock. Payments, status changes and month rollover take the same provider lock.

Behind the locks, the database has its own guards: unique constraints, `CHECK (used_quota <= quota_limit)`, and a deferred trigger that refuses to commit an allocated enquiry without exactly three assignments. Nothing depends on application memory, so it works across many server instances.

## Webhook security and idempotency

`POST /api/webhook/payment-success` expects `x-webhook-timestamp` and `x-webhook-signature`, an HMAC-SHA256 of `timestamp.rawBody`. The signature is checked in constant time before the body is parsed, and timestamps more than 5 minutes off are rejected. Amount and currency must match the stored payment.

Two guards stop double processing: `payment_event.external_event_id` is unique, and `SUCCESS` is a final payment state checked under a row lock. So neither a repeated event nor a new event for the same payment can reset the quota again, and a late failure cannot undo a success. Repeats get HTTP 200 with `duplicate: true`, so a gateway stops resending.

## Notification recovery

Notification rows are written in the allocation transaction and delivered after it commits, so a failed email can never lose a lead. Failures store the error and a retry time (30 s, doubling, 5 automatic attempts). Later enquiries also pick up notifications that are due, and the test panel can retry immediately. Delivery is at-least-once.

## Install and run

You need Node.js 22.12 or newer and a PostgreSQL database.

```bash
npm ci
npm run setup:env        # interactive; creates .env with unique secrets
npm run db:migrate       # creates the tables
npm run db:seed          # adds services, providers and rules; safe to repeat
npm run dev              # http://localhost:3000
```

### Supabase setup

1. Create a project at supabase.com. Choose the region closest to your Vercel region: this repo sets Vercel to Dublin (`dub1`), so pick **West EU (Ireland)**. An allocation makes about a dozen database calls, so distance matters.
2. Click **Connect** and copy two connection strings, replacing the password placeholder:
   - **Transaction pooler** (port 6543) into `DATABASE_URL`. It suits serverless, where many short-lived instances connect.
   - **Session pooler** (port 5432) into `DIRECT_URL`. Migrations need a session connection. (The "direct connection" is IPv6-only on the free plan, so it often fails.)
3. If the password contains special characters, URL-encode them.
4. Run `npm run setup:env` to enter both connection URLs and generate distinct secrets and a strong evaluator password. If needed, add the downloaded database root CA PEM as `DATABASE_CA_CERT` in `.env`. Remote connections verify certificates.
5. Run `npm run db:migrate`, then `npm run db:seed`.

Row level security is on with no policies, so Supabase's public Data API cannot read these tables. The app connects as the table owner.

## Tests

Set `TEST_DATABASE_URL` to a separate database whose name contains `test`. **It is wiped on every run.**

```bash
npm run lint
npm run format:check
npm run typecheck
npm run test:unit             # no database needed
npm run test:integration      # isolated PostgreSQL required
npx playwright install chromium
npm run build && npm run test:e2e
```

## Deployment

1. Push this repository to GitHub.
2. From your computer, with the Supabase URLs in `.env`, run `npm run db:migrate` and `npm run db:seed` once.
3. Import the repository in Vercel. Before deploying, add the populated app variables from `.env`, excluding `DIRECT_URL` and `TEST_DATABASE_URL`. Include the database CA if required; do not upload the .env file itself.
4. Deploy, set `APP_URL` to the real address (for example `https://your-app.vercel.app`), and redeploy.
5. Smoke test: open all three pages, sign in to `/test-tools`, then run _Generate 20 leads at once_, _10 webhooks at once_, _Invalid signatures_ and _Run integrity checks_.

For later schema changes, run `npm run db:migrate` before deploying the code that needs them. Restarts and redeploys never touch stored data.

## Using the test panel

Sign in with the evaluator password (shared separately). The dashboard and test panel share the same session. Lead and payment tests go through the actual HTTP endpoints, and every pass or fail is computed from the responses and the database. When a mandatory provider reaches 10 leads, new ones become pending: that is correct. _Pay for all providers_ sends eight signed webhooks to refill the quotas; _Retry pending leads_ then allocates the waiting ones.

## Design decisions and trade-offs

- **Row locks instead of serializable transactions.** Leads for one service are allocated one at a time. That limits throughput but gives exact rotation, and avoids retry storms under load.
- **Polling instead of WebSockets.** It works on serverless hosting without another service, at the cost of up to 2.5 s delay and steady read traffic.
- **Exact counts in the dashboard queries.** Simple and always right. At a large scale they would need summary tables.
- **An unpaid subscription request is reused,** so repeated clicks do not create many payments.
- **A successful payment reactivates an inactive provider.** A real product would separate "suspended by an admin" from "not subscribed".

## Known limitations

- The common dashboard is evaluator-only. There is one shared evaluator password and a 4-hour stateless session; no individual provider accounts, per-user audit identity, or server-side session revocation. Logout clears the browser cookie. Rotate the session secret to invalidate all outstanding sessions. Use synthetic data only.
- Email and the payment gateway are simulated.
- Automatic notification retries run when new enquiries arrive. With no traffic, failures wait for the manual retry; production should add a scheduled job.
- Pending leads are retried by an evaluator, not automatically when quota returns. A new lead can therefore be allocated before an older pending one.
- Mobile numbers must be Indian (10 digits starting 6 to 9, optional +91 or 0).
- Remote database TLS verifies the server certificate. A provider-specific CA may be required; configure it instead of disabling verification.
- The dashboard provides near-real-time polling, not WebSockets. Production cloud behavior requires a deployed smoke test.
