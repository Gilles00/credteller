# The clock calls the API

How the database tells the API that background work waits. Only these two speak it: `private.call_worker()` in the database makes the call, and
`apps/api/credteller/core/jobs.py` checks it. No app passes it on. How the work itself goes:
[jobs-and-services.md](../architecture/jobs-and-services.md).

```
POST /internal/jobs/nightly
Content-Type: application/json
X-CredTeller-Job: 1798520400;0b0f6f0e-6c0e-4a53-9a43-0c1f5a0f3a55;<signature>

{"queue": "nightly"}
```

| Part | What it is |
|---|---|
| The address | The queue in which work waits. The body names the same one, so that the signature covers it |
| `X-CredTeller-Job` | Three parts with `;` between them: the time in seconds since 1970, a one-time value (a new UUID), and the signature |
| The signature | HMAC-SHA-256, in hex, over `credteller-job;<time>;<one-time value>;<the body, byte for byte>` |
| The key | At least 32 characters. In Supabase's vault as `job_signing_key`, and at the API in `JOB_SIGNING_KEYS`, where two can stand while it is being changed |

A call is good for 5 minutes, and once. It never holds the key, or anything about a person or a lender.

| Answer | When |
|---|---|
| 200 `{"done": 3, "failed": 0}` | How many pieces this call did, and how many went wrong. Those come back by themselves |
| 404 `NOT_FOUND` | No signature, a wrong one, one that is too old or was used before, or a queue that doesn't exist. All the same, so that a stranger learns nothing |
| 429 `TOO_MANY_REQUESTS` | Too many calls without a good signature from one address. A signed one is never counted |

The address itself is no secret: another method than POST gets 405, like everywhere.

Nobody has to send a call again: the clock looks every minute, and calls for as long as work waits. A code that is put in has a call made at once
(`private.call_queue`).
