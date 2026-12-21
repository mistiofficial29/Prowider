# Technical interview walkthrough

Explain the actual code, not a memorized claim. Open VS Code and follow this order.

## 1. 60-second introduction

Prowider is a small lead distribution system. A public customer form accepts an enquiry. The backend normalizes the mobile number, saves the enquiry, and assigns it to exactly three eligible providers. The system uses PostgreSQL transactions and row locks so concurrent enquiries cannot use the same available quota twice. The eight providers share one protected dashboard, updated automatically through polling. Payment confirmations are simulated with signed webhooks. Failed notifications are retried separately from allocation.

## 2. Files to show

| File                                | Explain                                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| prisma/schema.prisma and migrations | Tables, unique keys and database constraints.                                                   |
| src/lib/validation.ts               | Shared validation and normalization. The DB is the final authority.                             |
| src/services/allocation-policy.ts   | Pure rule/rotation decision independent of UI and DB.                                           |
| src/services/lead-distribution.ts   | One transaction writes the enquiry, 3 assignments, quota, cursor and outbox; otherwise pending. |
| src/services/quota.ts               | Provider locks in a deterministic order; shared quota across services; rollover.                |
| src/services/payment-webhook.ts     | Event uniqueness, payment row lock, status check and one quota reset.                           |
| src/services/notification.ts        | Durable outbox, SKIP LOCKED claims, retry and recovery.                                         |
| src/lib/security.ts                 | HMAC session and webhook signatures, constant-time comparison, expiry and same-origin checks.   |
| src/app/api                         | Thin HTTP routes; server-side authorization checks and centralized errors.                      |
| src/services/dashboard.ts           | Database-backed overview, eight provider summaries, search/filter/page queries.                 |
| src/hooks/use-dashboard.ts          | TanStack Query polls without whole-page refresh.                                                |
| tests/integration and tests/e2e     | Concurrency, rollback, webhook idempotency, API protection and actual browser flows.            |

## 3. Likely technical questions

**What does a transaction guarantee?** All related changes succeed together or roll back. If the notification row cannot be created, there is no half-assigned enquiry or consumed quota. A non-eligible enquiry is intentionally committed as pending, not a database error.

**Why do you need a unique DB constraint as well as frontend validation?** A frontend check cannot protect concurrent requests. The normalized number and service form a database unique key. Two concurrent writes compete at the database, so only one can insert.

**How is rotation fair?** The optional provider list is ordered. The current cursor is loaded and locked, the allocation walks the ring and skips ineligible providers, then persists the next index only if all three assignments commit.

**Why lock providers when different services are requested?** Provider 1 serves Services 1 and 3; both consume the same monthly quota. Locking the same provider rows in order prevents the two service transactions from double-spending its remaining places. Payment resets use the same locking convention.

**What happens when a mandatory provider cannot accept?** The enquiry is pending with a reason, and quota and rotation remain unchanged. It is not allocated incorrectly or assigned to only two providers.

**Why use a payment webhook?** A browser success message is untrusted. The server checks the HMAC of the exact raw payload plus timestamp. It verifies amount and currency and uses unique event IDs plus payment state to prevent resetting quota twice even when different events refer to one payment.

**What if notifications fail?** The outbox row exists from the allocation transaction. Delivery is after commit, and workers claim rows atomically using SKIP LOCKED. Failure changes notification state only, not the assigned lead. Recovery is at-least-once rather than a promise of exactly-once delivery to an external email provider.

**How did you protect private data?** Both pages and API routes check the evaluator session. The HMAC-signed session has an expiry. Cookie is HttpOnly, SameSite=Strict, Secure in production, and private writes reject cross-origin requests. A database-backed rate limit protects login. The shared password and stateless logout are appropriate only for this mini evaluation, not real provider identity management.

**Why PostgreSQL and Prisma?** Relational joins, unique constraints, row locking and transactions match the problem. Prisma is used for typed queries; raw parameterized SQL is used where precise lock behavior or efficiency matters.

**Why polling instead of WebSockets?** Near-real-time updates work with serverless hosting without an extra persistent connection service. Polling every 2.5 seconds is simple and reliable for an eight-provider demo. It adds read traffic, so a larger product would use event-driven updates or adaptive polling.

**How does deployment work?** The stateless Next server connects through PostgreSQL pooling. Migration and seed use a session connection. Every server shares database state, so restarting does not reset allocations. Cloud deployment requires validating both the database URL and APP_URL.

**What would you improve in production?** Individual provider roles, authorization per provider, revocable sessions, a scheduled outbox worker, monitoring, retention policy, cursor-based pagination or aggregates for larger tables, and real gateway/email integrations.

## 4. Live demo sequence

1. Open public enquiry in one tab; sign in to dashboard in another.
2. Submit Service 1 with a fresh synthetic number. Show the three cards and live quota update.
3. Resubmit same number and service: duplicate. Select a different service: accepted.
4. On Test Tools, generate simultaneous mixed-service leads and run integrity checks.
5. Exhaust or deactivate a mandatory provider; show pending reason; reactivate/refill, retry pending.
6. Simulate invalid signature and failed payment. Then successful payment and duplicate webhook: one reset.
7. Fail notifications and retry; show assignments unchanged.
8. Sign out and show private API/page access is gone.

Be honest about the actual verification result in TESTING.md, and do not claim deployment before a live URL is tested.
