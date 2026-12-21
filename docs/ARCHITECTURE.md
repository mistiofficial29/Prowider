# Architecture

One Next.js application. Pages and API routes run on the Node.js runtime and share state only through PostgreSQL, so any number of instances can run at once.

## Lead allocation

```mermaid
sequenceDiagram
  participant C as Customer
  participant A as API
  participant DB as PostgreSQL
  participant N as Notifications
  C->>A: POST /api/enquiries
  A->>A: Validate, normalize mobile number
  A->>DB: BEGIN, insert enquiry (ON CONFLICT DO NOTHING)
  alt already exists
    A-->>C: 409
  else new
    A->>DB: Lock rotation cursor for the service
    A->>DB: Lock providers in id order, then their quota periods
    A->>A: Decide (pure function)
    alt allocated
      A->>DB: Use quota for 3, insert 3 assignments and 3 notifications, move cursor
    else not possible
      A->>DB: Record the pending reason
    end
    A->>DB: COMMIT
    A-->>C: 201 ALLOCATED or PENDING
    A->>N: After the response: deliver notifications
  end
```

The quota update repeats the limit in its `WHERE` clause and must change exactly three rows; otherwise the transaction rolls back.

## Payment webhook

```mermaid
sequenceDiagram
  participant G as Gateway
  participant A as API
  participant DB as PostgreSQL
  G->>A: Signed event
  A->>A: Verify timestamp and HMAC on the raw body
  A->>DB: BEGIN, lock provider, then payment
  A->>A: Check amount and currency
  A->>DB: Insert event (unique event id)
  alt event id already stored, or payment already SUCCESS
    A-->>G: 200, duplicate true, nothing changed
  else payment.success
    A->>DB: Payment SUCCESS, subscription ACTIVE, provider active, new quota period
    A-->>G: 200
  else payment.failed
    A->>DB: Payment FAILED, subscription FAILED
    A-->>G: 200
  end
```

`SUCCESS` is final. A `FAILED` payment can still become `SUCCESS`, because gateways do confirm some payments late.

## Notification recovery

```mermaid
stateDiagram-v2
  [*] --> PENDING: written with the assignment
  PENDING --> PROCESSING: claimed
  PROCESSING --> SENT: delivered
  PROCESSING --> FAILED: error stored, retry time set
  FAILED --> PROCESSING: due, or manual retry
  PROCESSING --> PROCESSING: claim older than 60 s is taken over
```

Workers claim rows with `FOR UPDATE SKIP LOCKED` and a status change in one statement, so two workers never claim the same row. The final update also matches the attempt number, so a slow worker cannot overwrite a newer attempt.

**Guarantee:** at-least-once. If a server dies after an email is sent but before that is recorded, it is sent again. A real email adapter should pass the notification id as an idempotency key. Adapters implement `NotificationAdapter` in `src/services/notification.ts`; only the simulated one exists.

**What drives delivery:** Next.js `after()` runs it when the response is done. `after()` is best effort, which is why the outbox exists: anything missed is picked up after a later enquiry or by manual retry.

## Concurrency protection

Every writer takes locks in this order, skipping those it does not need:

1. Enquiry row
2. Rotation cursor of the service
3. Provider rows, ascending id
4. Current quota periods, ascending provider id
5. Payment row

A cycle of waiting, and so a deadlock, needs two writers taking locks in different orders.

| Race                              | Outcome                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| Two identical enquiries           | The second waits on the unique index, then inserts nothing: 409                      |
| Two leads for one service         | They queue on the cursor, so rotation stays exact                                    |
| Service 1 and Service 3 leads     | They queue on Provider 1, so its shared quota stays exact                            |
| Lead and payment for one provider | They queue on the provider; the lead uses the old period or the new one, never a mix |
| Two retries of one pending lead   | The second sees `ALLOCATED` and stops                                                |
| Many copies of one webhook        | One is processed; the others are acknowledged as duplicates                          |

## Security

Secrets are read only on the server (`server-only` modules). Evaluator sessions are HMAC-signed, HttpOnly, SameSite=Strict cookies that expire after 4 hours; every test-tool route checks them, and writes also check the `Origin`. Rate limits are atomic counters in PostgreSQL. Errors are translated centrally in `src/lib/http.ts`. The content security policy allows inline scripts because Next.js needs them without per-request nonces.

## Trade-offs

See [Design decisions](../README.md#design-decisions-and-trade-offs) and [Known limitations](../README.md#known-limitations).

## Evaluator access

The shared dashboard and testing page check the signed session on the server before rendering private content. All dashboard data APIs and subscription creation authorize every request independently. The public enquiry route requires no login. Mutating private API requests require a same-origin Origin header, and login attempts are limited in the database. Cookies are HttpOnly and SameSite=Strict, and Secure in production. A failed authorization triggers a browser reload to discard cached lead data. Test payment creation passes the session only to the server-configured application origin; it never signs a webhook based on a user-supplied host. Logout clears the browser cookie; stateless tokens expire after four hours.
