# API

All responses are JSON and sent with `Cache-Control: no-store`.

```json
{ "success": true, "message": "Enquiry submitted successfully", "data": {} }
{ "success": false, "message": "Please check the submitted details", "code": "VALIDATION_ERROR", "fieldErrors": { "city": "City is required" } }
```

Any endpoint can return `500 INTERNAL_ERROR` or `503 SERVICE_UNAVAILABLE` (database unreachable). Details are logged on the server, never returned. Request bodies are limited to 16 KB (`400 PAYLOAD_TOO_LARGE`).

## Public endpoints

### POST /api/enquiries

Saves an enquiry and distributes it. No authentication. Limit: 240 per minute per IP.

```json
{
  "customerName": "Asha Demo",
  "mobileNumber": "99999 99999",
  "city": "Pune",
  "serviceId": 1,
  "description": "Need a quote for my home"
}
```

| Status                  | Meaning                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------- |
| 201                     | Saved. `data`: `{ "enquiryId": "…", "allocationStatus": "ALLOCATED" }`, or `"PENDING"` |
| 400 `VALIDATION_ERROR`  | Invalid fields or unknown service; see `fieldErrors`                                   |
| 400 `INVALID_JSON`      | Body is not JSON                                                                       |
| 409 `DUPLICATE_ENQUIRY` | This mobile number already asked for this service                                      |
| 429 `RATE_LIMITED`      | See the `Retry-After` header                                                           |

## Protected dashboard and subscription endpoints

All four endpoints require a valid signed evaluator session; otherwise they return 401 without any customer records. POST /api/subscribe also needs a same-origin Origin header.

### GET /api/dashboard

Overview totals, the service list, and all providers. No parameters.

```json
{
  "data": {
    "generatedAt": "2026-12-21T21:00:00.000Z",
    "overview": {
      "totalEnquiries": 2,
      "allocatedEnquiries": 2,
      "pendingEnquiries": 0,
      "totalAssignments": 6,
      "activeProviders": 8,
      "totalProviders": 8,
      "availableQuota": 74
    },
    "services": [{ "id": 1, "name": "Service 1" }],
    "providers": [
      {
        "id": 1,
        "name": "Provider 1",
        "isActive": true,
        "services": ["Service 1", "Service 3"],
        "quotaLimit": 10,
        "usedQuota": 2,
        "remainingQuota": 8,
        "periodEnd": "…",
        "totalLeads": 2,
        "subscriptionStatus": "NONE",
        "subscriptionExpiresAt": null,
        "renewalPending": false,
        "recentLeads": []
      }
    ]
  }
}
```

### GET /api/providers

Only the `providers` array from above.

### GET /api/leads

Newest first; filtered and paged in the database.

| Parameter                 | Values                                | Default     |
| ------------------------- | ------------------------------------- | ----------- |
| `status`                  | `ALLOCATED`, `PENDING`                | `ALLOCATED` |
| `search`                  | Part of a name, mobile number or city |             |
| `serviceId`, `providerId` | Numeric id                            | all         |
| `page`                    | 1 or more                             | 1           |
| `pageSize`                | 10, 25, 50                            | 10          |

`data`: `{ "items": [Lead], "page": 1, "pageSize": 10, "total": 13, "totalPages": 2 }`. Invalid parameters return 400.

### POST /api/subscribe

Creates a pending subscription and payment. It never activates anything. Limit: 60 per minute per IP.

Body: `{ "providerId": 1 }`. Any other field, such as an amount or status, is rejected.

| Status          | Meaning                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 201             | Created. `data`: `{ "externalPaymentId": "pay_…", "amount": 99900, "currency": "INR", "status": "PENDING", "reused": false, … }` |
| 200             | An unpaid request already exists and is returned (`"reused": true`)                                                              |
| 400 / 404 / 429 | Invalid body / unknown provider / rate limited                                                                                   |

## Payment gateway endpoint

### POST /api/webhook/payment-success

Called by the payment gateway. Authenticated by signature.

| Header                | Value                                                                     |
| --------------------- | ------------------------------------------------------------------------- |
| `x-webhook-timestamp` | Unix time in seconds, within 5 minutes                                    |
| `x-webhook-signature` | Hex HMAC-SHA256 of `<timestamp>.<raw body>` with `PAYMENT_WEBHOOK_SECRET` |

```json
{
  "eventId": "evt_unique_id",
  "eventType": "payment.success",
  "paymentId": "pay_…",
  "amount": 99900,
  "currency": "INR"
}
```

`eventType` is `payment.success` or `payment.failed`. `amount` is in minor units.

| Status                                 | Meaning                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| 200                                    | Handled. `data.duplicate` is `true` when nothing changed                        |
| 400 `VALIDATION_ERROR`, `INVALID_JSON` | Signed correctly but malformed                                                  |
| 400 `PAYMENT_MISMATCH`                 | Amount or currency differs from the stored payment                              |
| 403 `INVALID_SIGNATURE`                | Missing, wrong or expired signature                                             |
| 404 `NOT_FOUND`                        | Unknown payment                                                                 |
| 429 `RATE_LIMITED`                     | More than 60 rejected calls per minute from one IP; valid calls are not limited |

```bash
BODY='{"eventId":"evt_1","eventType":"payment.success","paymentId":"pay_...","amount":99900,"currency":"INR"}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$PAYMENT_WEBHOOK_SECRET" | sed 's/^.* //')
curl -X POST "$APP_URL/api/webhook/payment-success" -H "x-webhook-timestamp: $TS" -H "x-webhook-signature: $SIG" -d "$BODY"
```

## Evaluator endpoints

All need the session cookie (`401 UNAUTHENTICATED` without it). Writes also need a same-origin `Origin` header (`403 FORBIDDEN`).

| Method and path                      | Body                                                                 | Action                                                                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/api/test-tools/session`       | `{ "password": "…" }`                                                | Signs in; sets a signed HttpOnly, SameSite=Strict cookie for 4 hours (Secure in production). 401 if wrong, 429 after 10 failures in 15 minutes |
| DELETE `/api/test-tools/session`     |                                                                      | Signs out                                                                                                                                      |
| POST `/api/test-tools/leads`         | `{ "count": 1 \| 10 \| 20, "service": 1 \| 2 \| 3 \| "mixed" }`      | Sends overlapping enquiries                                                                                                                    |
| POST `/api/test-tools/duplicates`    | `{ "mode": "same-service" \| "different-services", "serviceId": 1 }` | Tests the duplicate rule                                                                                                                       |
| POST `/api/test-tools/payments`      | `{ "scenario": "…", "providerId": 1 }`                               | `success`, `failed`, `duplicate`, `concurrent-duplicate`, `invalid-signature`, `renew-all`                                                     |
| PATCH `/api/test-tools/providers`    | `{ "providerId": 1, "isActive": false }`                             | Changes a provider's status                                                                                                                    |
| POST `/api/test-tools/pending`       |                                                                      | Retries up to 50 pending leads, oldest first                                                                                                   |
| POST `/api/test-tools/notifications` | `{ "serviceId": 1 }`                                                 | Creates a lead whose notifications fail once                                                                                                   |
| PUT `/api/test-tools/notifications`  |                                                                      | Retries failed notifications now                                                                                                               |
| GET `/api/test-tools/integrity`      |                                                                      | Runs the integrity checks                                                                                                                      |
| GET `/api/test-tools/state`          |                                                                      | Pending leads, notifications, payment events, audit log                                                                                        |

Test runs return `{ title, passed, durationMs, summary, checks, responses, quotaChanges }`. A failed check is still HTTP 200 with `"passed": false`.
