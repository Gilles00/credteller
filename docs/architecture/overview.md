# How CredTeller is built

Decisions D74 to D86 in [the specification](../mvp-spec/README.md) say what was chosen and what is still a proposal.

## The parts

```mermaid
flowchart LR
  subgraph people [People]
    L[Lenders and their users]
    B[Borrowers]
    S[CredTeller staff and sales reps]
    V[Lenders' own software]
  end
  subgraph vercel [Vercel]
    LA[apps/lender<br/>installs on a phone]
    WA[apps/web<br/>website and borrower page]
    CA[apps/console<br/>staff and sales reps]
    API[apps/api<br/>Django]
  end
  subgraph supabase [Supabase]
    DB[(Postgres<br/>access rules on every table)]
    ST[(Private files)]
    Q[Queue and clock]
  end
  L --> LA --> API
  B --> WA --> API
  S --> CA --> API
  V -->|API key| API
  API --> DB
  API -->|short signed links| ST
  Q -->|signed calls| API
  API --> P[Pesapal]
  API --> M[SMS and email companies]
```

- **One door.** Only Django talks to Supabase. Supabase's own web API, its sign-in service and its live updates are switched
  off, so there is one place to protect, and one place to look when something goes wrong.
- **Three web apps, not one.** A lender's phone never downloads a staff screen, and each app has its own sign-in cookie.
- **The browser talks to its own app only.** `/api/v1/…` is passed on to Django by Vercel. No other site can use the cookie,
  and there is nothing to open up for other sites (no CORS).
- **Django is plain.** No Django admin and no Django sign-in tables. CredTeller's staff use the console, where every look at
  private data is recorded.

## Where the code goes

```
apps/api/         Python: Django, one folder for each part of the product
apps/lender/      TypeScript: Loan management and Network only, on phones and computers, also without internet
apps/web/         TypeScript: the website, the legal pages and the borrower's own page
apps/console/     TypeScript: CredTeller staff and sales reps
packages/account/ TypeScript shared by the lender app and the console: signing in, and reading from the API for who is signed in
packages/api-client/ TypeScript shared by the apps: the calls of the API and their types, made from docs/contracts
packages/core/    TypeScript shared by the apps: security headers, settings, the words for errors, money, dates, phone numbers
packages/ui/      TypeScript shared by the apps: the theme from Figma and the components (see them at /components in the console)
supabase/         SQL: migrations, and the tests of the access rules
docs/contracts/   the API, and the shared examples for money
design/tokens/    colours, type and spacing, from Figma
scripts/          small helpers for developers and CI
```

Release 2 adds `apps/mobile/` (Flutter). It uses the same API, the same words and the same money examples.

## One request, step by step

1. Vercel's firewall stops floods and known attacks.
2. The app gives the page a new nonce, and passes `/api/v1/…` on to Django with the visitor's address, signed, so that
   limits count the visitor and not the app.
3. Django checks the host, the size, where the request comes from, the session, and the limits.
4. Django opens **one transaction**, switches to the role of that kind of person (`ct_lender`, `ct_borrower`, `ct_staff`,
   `ct_public`) and says which person and which lender.
5. The command checks the role, the plan and the branch, then changes the rows, the audit line and the queue together. Either
   all of it is saved or none of it.
6. The database's access rules check every row once more.
7. The answer is JSON, or an error with a fixed code and no private words.

## Money

- Whole shillings (`bigint`) everywhere. No decimals, in no language.
- Two small modules with the same rules: `apps/api/credteller/money/` (Python, the one that counts) and
  `packages/core/src/money.ts` (TypeScript, for what the lender sees while typing and without internet). A Python
  server and a phone can't share one program, so they share the **examples** (D81).
- The 14 examples of [19](../mvp-spec/19-money-rules.md) become `docs/contracts/money/examples.json` in M4. Both modules, and
  later the Flutter one, must give every answer in it, plus thousands of random loans on which both must agree.
- The server works everything out again. What the phone sends is what the lender typed, never a total.

## If CredTeller has to leave Supabase or Vercel

The hosting can change later (D85). So the parts that belong to one company are kept small and in one place each:

| Used from | What | How it would move |
|---|---|---|
| Supabase | Postgres | Any Postgres 17. All tables, access rules and functions are plain SQL in `supabase/migrations`; only the files with `extensions` in their name are Supabase's |
| Supabase | Files | One Python module makes the signed links; any storage that speaks S3 can replace it |
| Supabase | Queue, clock and calls (`pgmq`, `pg_cron`, `pg_net`), and the vault for two settings | Extensions that can be installed on any Postgres, behind a few functions in `private` |
| Vercel | Runs Django and Next.js | Both also run on an ordinary Linux server |

Two things follow. CredTeller has its **own sign-in** ([sign-in.md](sign-in.md)), and nothing in the apps uses Supabase's
libraries.

## Limits of the platform that shape the design

| Limit | What we do |
|---|---|
| A request to a Vercel function can carry 4.5 MB | Photos, forms and spreadsheets go straight from the browser to private storage with a signed link that works for 5 minutes. Our own API refuses more than 1 MB |
| A function stops after a set time (we set 60 seconds) | Long work is cut into small pieces in a queue ([jobs-and-services.md](jobs-and-services.md)) |
| There is no server that is always on | Supabase's clock wakes the work up |
| Connections to the database are shared (the transaction pooler) | Nothing is ever set for longer than one transaction, and a test checks it |
| Functions change their address on the internet | If Pesapal or the SMS company only accepts known addresses, Vercel's fixed addresses are needed (ask them in M7) |

## Region

`dub1` on Vercel and `eu-west-1` on Supabase (both Ireland). Measured from a phone in Uganda on 29 December 2026 (M0.10), the middle and the slowest time of 12:

| | MTN, 5G | Airtel |
|---|---|---|
| Dublin, an empty answer | 456 ms, 493 ms | 450 ms, 561 ms |
| Paris, an empty answer | 437 ms, 446 ms | 445 ms, 664 ms |
| Frankfurt, an empty answer | 445 ms, 592 ms | 458 ms, 679 ms |
| Dublin, with the API and the database | 492 ms, 755 ms | 623 ms, 922 ms |

No city is really faster: each request enters Vercel's network in Cape Town, and goes to Europe from there. So Dublin stays. Most of the time is the way there and back,
so a screen asks the API once and not several times in a row. A cheap phone on slow 3G is measured in M14.3.

The two must be in the same city, because each request goes to the database several times. **The region of a Supabase project
can't be changed later,** so `credteller-production` is made in `eu-west-1` too (M14).
