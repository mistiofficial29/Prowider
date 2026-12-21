# Database

PostgreSQL, managed by Prisma migrations. All timestamps are `timestamptz` and handled in UTC. The first migration creates the tables; the second adds rules that Prisma's schema language cannot express.

## Tables

| Table                     | Purpose                                                                 |
| ------------------------- | ----------------------------------------------------------------------- |
| `service`, `provider`     | The three services and eight providers                                  |
| `provider_service`        | Which provider offers which service                                     |
| `allocation_rule`         | Mandatory or optional, and the rotation order, per service and provider |
| `rotation_state`          | One round-robin cursor per service                                      |
| `enquiry`                 | Customer requests, with status and pending reason                       |
| `lead_assignment`         | One row per provider that received an enquiry                           |
| `provider_quota_period`   | Monthly quota windows; exactly one is current per provider              |
| `subscription`, `payment` | Subscription requests and their payments                                |
| `payment_event`           | Every accepted webhook event and what it did                            |
| `notification`            | Outbox: one row per assignment and channel                              |
| `audit_log`               | Operational events: ids and outcomes, no customer details               |
| `rate_limit`              | Request counters shared by all server instances                         |

Foreign keys use `ON DELETE RESTRICT`, so history cannot disappear by accident.

## Constraints that carry the business rules

| Rule                                                  | Enforced by                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------------- |
| One enquiry per mobile number and service             | `UNIQUE (mobile_number, service_id)`; numbers are stored as `+91XXXXXXXXXX` |
| No provider gets a lead twice                         | `UNIQUE (enquiry_id, provider_id)`                                          |
| Quota between 0 and the limit                         | `CHECK (used_quota >= 0)`, `CHECK (used_quota <= quota_limit)`              |
| One current quota period per provider                 | Partial unique index `WHERE is_current`                                     |
| One active subscription per provider                  | Partial unique index `WHERE status = 'ACTIVE'`                              |
| Allocated means three assignments, pending means none | Deferred constraint trigger, checked at commit                              |
| Rules only for services the provider offers           | Composite foreign key from `allocation_rule` to `provider_service`          |
| An assignment uses its own provider's quota           | Composite foreign key `(quota_period_id, provider_id)`                      |
| An event is processed once                            | `UNIQUE (external_event_id)`                                                |
| One notification per assignment and channel           | `UNIQUE (lead_assignment_id, channel)`                                      |

The trigger is deferred because the enquiry is written before its assignments. It checks the finished result, not the steps.

## Indexes

Besides the unique indexes: assignments by `(provider_id, assigned_at)`, `quota_period_id` and `assigned_at`; enquiries by `(allocation_status, created_at)`, `allocated_at` and `service_id`; notifications by `(status, next_retry_at)`; payments, events and audit rows by owner or date. Text search uses `ILIKE '%…%'`, which scans the table: fine here, but a large system should add trigram indexes.

## Persistent rotation

`rotation_state.next_index` is the position in the optional list, ordered by `allocation_rule.rotation_order`, where the next search starts. It is updated in the allocation transaction, so a rolled-back or pending lead never moves it.

## Quota periods

- `used_quota` counts leads in one period. Lifetime totals come from `lead_assignment`.
- The seed creates one period per provider, starting when it first runs.
- When a period has ended, the next allocation involving that provider closes it and opens the one covering today. Until then the dashboard shows it as unused.
- A verified successful payment closes the current period early and opens a new one with 0 used.

## Transaction boundaries

| Transaction        | Contents                                                                              |
| ------------------ | ------------------------------------------------------------------------------------- |
| Submit enquiry     | Insert, locks, quota, three assignments, three notifications, rotation, status, audit |
| Retry pending lead | The same, after locking the existing enquiry                                          |
| Payment event      | Event, payment, subscription, provider status, quota period, audit                    |
| Subscribe          | Subscription and payment                                                              |
| Provider status    | Provider and audit                                                                    |
| Notification claim | One statement; delivery happens outside any transaction                               |

Transactions use READ COMMITTED with explicit row locks. PostgreSQL deadlock and serialization errors are retried up to four attempts, with backoff.
