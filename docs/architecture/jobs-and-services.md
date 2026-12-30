# Background work and other companies

## Background work

There is no server that is always on. Supabase's clock (`pg_cron`) starts the work, a queue in the database (`pgmq`) holds it,
and Django does it.

```mermaid
sequenceDiagram
  participant C as Clock (pg_cron)
  participant Q as Queue (pgmq)
  participant D as Django /internal/jobs
  C->>Q: put the day's work in, in small pieces
  C->>D: every minute, when work waits: a signed call. For a code at once
  loop up to 20 pieces
    D->>Q: take one, hidden from others for 2 minutes
    D->>D: do it and take it out of the queue, in one transaction as ct_worker
  end
  Note over D,Q: It went wrong? Again after 1, 5 and 30 minutes and 2 hours. After 5 tries it goes to a list that staff see
```

- Work is put in the queue **in the same transaction** as what caused it. A saved repayment always has its receipt waiting, and
  a repayment that failed never sends one.
- Doing a piece and taking it out of the queue is one transaction, so what it changes in the database is there once or not at all. What leaves
  CredTeller (an SMS, an email) can't be undone, so that needs its own protection against going out twice.
- The call is signed (HMAC over the time, a one-time value and the body: [jobs.md](../contracts/jobs.md)), works for 5 minutes and only once. `/internal/` can't
  be reached through the apps.
- Only the clock has calls made, and `private.put_message` for a code, which can't wait a minute. The database refuses anyone else who puts one in the list of
  calls (`net.http_request_queue`), or changes it.
- Work that asks another company something (`ASKS` in `jobs.py`) does that outside any transaction, so that it keeps no connection from others while it waits.
  What came of it is written down in the transaction that takes the piece out of the queue. When that breaks off, the company is asked again.
- A piece whose kind of work was taken away while it waited goes to the list of failures, and holds nothing up.
- Night work (late interest, adding up every loan, data health) is cut into one piece for each lender.
- Each try writes when it started and ended, and what kind of error it was, never its words (`private.job_run`). `private.late_jobs()` names the
  work that didn't go well for too long. `private.work_health()` is all that everyone may know: is work late, and is there work in the list of
  failures that nobody looked at, each yes or no.
- A piece holds ids and numbers, never a name, a phone number or a NIN. The database adds the lender and the person of the session itself.

**A new kind of work** needs a row in `private.job`, its own queue when it may not wait for the others, a Python function with the same name in
`HANDLERS` (`credteller/core/jobs.py`), and the right to put it in for the one function that causes it. Work that someone who isn't signed in can cause
gets its own queue and a limit on how much may wait: more than about 1,200 pieces in one queue take over an hour, which counts as late. Its failures may not change the public alarm,
or must do so in the same way whether or not we know the phone number or email address: otherwise the alarm tells a stranger who is known.

| Milestone | Work it brings |
|---|---|
| M1 | Codes, invitations, cleaning up old sessions |
| M4 | Late interest, the nightly test that every loan adds up |
| M6 | Receipts, reminders, "Was this paid?" |
| M7 | Asking Pesapal, plans that end, SMS that run low |
| M9 | Sending to the network, data health, steps, flags, notices to borrowers |
| M10 | Spreadsheets and lists by API |
| M12, M13 | Commission, follow-ups, large downloads, closing accounts |

## Files

1. The app asks for a link. The server checks the role and says yes to one file, of one type and size.
2. The browser makes the photo smaller, takes out where it was made, and sends it **straight to private storage**.
3. The server opens it from there: is it really a JPEG, PNG, WebP or PDF, by its content? It writes a new, clean copy without
   hidden details, and deletes the one that was sent. Until then nobody can open it.
4. Opening a file gives a link that works for 1 minute, and only after the role check. ID copies have their own bucket and
   their own key, and each opening is written down (D48).

File names are random. No bucket is public.

## Pesapal

[09](../mvp-spec/09-architecture-and-security.md) has the steps. What the code must do:

- **Never believe the browser or the notice.** Both only say "ask me". The server asks Pesapal for the status itself.
- Add what was paid for once: the payment row is locked, its state goes from *waiting* to *paid* one time, and the checks or SMS
  are added in the same transaction.
- Compare the reference, the amount and the currency with our own order before adding anything.
- The demo account everywhere but production. Which one is used comes from the environment, and the start fails when production
  has the demo address, or another environment has the live one.

## SMS and email

- One Python module for each, with a small set of actions (`send`, `status`), so that a company can be changed. In development
  and in tests nothing is sent: `http://localhost:8000/dev/email` shows the emails, and opening it does the work that waits, because no clock calls there.
- **Email carries every code and invitation (D83),** so it has two companies behind its module, and changes to the second by itself when
  codes stop arriving (R28). A code goes straight away, never behind a queue of notices.
- **One way in:** a database function that knows why calls `private.put_message`. No role of the API may run that itself. The message waits in `private.message`, and the
  queue holds only its number. The table says what became of it: sent, arrived, didn't arrive, or not sent, and why. After 30 days it goes.
- **A code or a link is never in the table,** the queue or a log. The API works both out from `secret_id` and the kind of message, with a key that the database doesn't have. So an
  invitation's code is no good for signing in.
- **What became of it:** the clock has the companies asked, every minute about the last 15 minutes and every 15 minutes about the last day (`ask_news`). They never call us, because
  a public address for that would be one more door. "Didn't arrive" is only what a company says itself.
- **The other company comes first** for 5 minutes when one doesn't take a message, and for an hour when 3 people got nothing from it in the last 10 minutes. Only people who got an
  email from us in the last 30 days count, because anyone can type an address that doesn't work. A company comes last only when another one can take over. We are told at most once an
  hour. Three is right for the 180 emails a day of now: look at it again when that number grows.
- **Limits** count when a worker gets a message to send: 10 an hour for one address, and for all together what the free plan takes in a day, of which notices get half. One internet address gets a quarter. No more
  than 500 codes wait at one time.
- **SMS is only for borrowers,** and the lender pays for it. It isn't needed before M7.
- Staging sends only to addresses and numbers on a list (`EMAIL_ONLY_TO`), so that a test can never reach a real person, and so that nobody else can sign in
  there.
- The SMS is counted, or turned into an email, in the same transaction that puts it in the queue (R26).
- Words in a message come from fixed texts. From what a person typed only names go in, as plain text, and `_name` in `messages/words.py` leaves out what could mislead: links, phone
  numbers, new sentences, a template's signs and what can't be seen.
- Until launch the free plan of an email company is enough (Q20), and only staging needs it. The SMS company (Q42) can wait until M7.

## Papers and spreadsheets

- PDFs are made by Python (ReportLab), because the tools that turn web pages into PDFs need programs that Vercel doesn't have.
- Excel files from lenders are read by a reader that can't run anything in them, with a limit on size, rows and how far a
  packed file can grow. In files we make, a cell that starts with `=`, `+`, `-` or `@` is written as text, so that a name can't
  become a formula.

## Watching over it

Errors go to **Sentry**, on its free plan, with the data in the US (M0.9). `credteller/core/problems.py` puts each message together from a fixed list:
the kind of error, the places in the code, the route's pattern, the version and the request's id. An error's own words, the values of variables,
addresses and bodies are never read, and a test names every field that may leave. All copies of the API together tell the same problem twice an
hour and 120 problems in a day, to stay within the plan. Only when the database can't be reached does each copy count by itself: 20 in a day. When Sentry is slow or away, nobody waits longer than 2 seconds for it, and no connection
to the database is held meanwhile. Sentry's own package isn't used: it collects all of those unless each
is switched off, and sends from a thread that Vercel stops.

The apps don't know Sentry. They tell the API (`POST /v1/problems`): which app, the kind of error, and the places in the app's own built files. The
API refuses any other field, so an error's words or an address can't come along by accident (`packages/core/src/problems.ts`). Anyone can write to that address, so what the apps tell
has an allowance of its own, 40 in a day and 5 for one visitor, and never uses up the API's. When the database can't count, only the API goes on telling.

Work is late when the clock's work didn't go well for too long, or when a piece could be taken for an hour and nobody did. The second one also shows
that the calls to the API fail. Work in the list of failures raises the alarm until a person has looked at it: until the console can do that, with
`update private.failed_work set seen_at = now() where id = …` in Supabase's SQL editor. Never delete the row: it says what went wrong. While that
alarm is on, a second failure sends no new message, so look at it the same day.

From M14.5 an outside check opens `/v1/health`, `/v1/health/late` and `/v1/health/failed` every minute, and sends a message when one of them doesn't answer 200. Late
and failed have an address each, so that one alarm doesn't hide the other. Until then nobody is
told: on staging, open the two addresses. Staff see jobs that failed, payments that wait and messages that didn't arrive in the console.
