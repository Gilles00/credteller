# Security

What is worth stealing here: who owes money and to whom, NINs and ID photos, and the money side (plans, checks, SMS). Most
attacks on systems like this come from people who have an account, so the rules inside matter as much as the wall outside.

"Now" = in the code today, with a test. "M…" = the milestone that builds it, and that can't close without its test.

## Attacks, and what stops them

| Attack | What stops it | When |
|---|---|---|
| **SQL injection** | Every query is one fixed text, with values sent apart from it. A test reads the code and fails when a query is built from a value; the linter (`S608`) and CodeQL look again. If one still slipped in, it would run with the rights of that one person: no other lender's rows, no tables to change, 5 seconds at most | Now |
| **Reaching another lender's data** by changing an id | Row-level security on every table, in the database, also when the code forgets a filter. A test for each table | Now, then each table |
| **Finding out who lent to a person** | The register has no reader. One function answers with counts (R8). Its answer has no place for a name | M9 |
| **Trying a list of NINs** | Consent is needed for each check; limits for each user, lender and day; the same answer and time for "unknown"; staff see unusual numbers | M9, M11 |
| **Putting a script in a page** (XSS) | React shows text as text; HTML from text is refused by the linter; a new nonce for each page, so that no other script runs | Now |
| **Another site using someone's sign-in** (CSRF) | The cookie belongs to one app, `SameSite`, and a check of where the request comes from | Now |
| **Guessing passwords and codes** | 5 tries, counted in the database for the person and not only the address; slow hashing; leaked passwords refused; a second step | M1 |
| **Making us or a lender pay for SMS** | No sign-in, sign-up or invitation sends an SMS (D83). For the rest: limits for each number, lender and day; only Ugandan numbers at first; a stop button | M1, M7 |
| **Using up our emails, or filling someone's inbox** | Limits for each email address, internet address and day; the same answer whether the address is known or not | M1 |
| **Stealing a session** | Page code can't read the cookie; the database holds only hashes; short lives; one phone can be signed out | Now; one phone M1.8 |
| **A cashier acting as the owner** | Role, plan and branch are checked on the server for each request, fresh. An endpoint that doesn't say who may open it, and what each method needs, stops the app from starting | Now; the plan M7 |
| **A false payment notice** | We always ask Pesapal ourselves, and compare amount, currency and reference | M7 |
| **Paying once, getting twice** | Each payment, check, repayment and SMS has one id and is counted once, with the row locked | M4 to M9 |
| **A dangerous file** | Type by content, size, a clean copy, random names, private buckets, links that end | M2 |
| **A body that breaks the code behind it**: nested without end, half characters, another encoding, a very long list | One reader for all JSON refuses the first two and reads only UTF-8 (`credteller/core/parsers.py`). A list is a `ShortList`, which counts before it looks (`credteller/core/fields.py`), and an endpoint for something small says how small (`most_bytes`) | Now, a rule for review |
| **A formula in a spreadsheet** | Written as text in what we make (`packages/core/src/csv.ts`), never run in what we read | Now; the other files M10, M13 |
| **The server opening an address someone gave it** (SSRF) | The API never opens an address that a user typed. Map links are only shown | Now, a rule for review |
| **A secret in the code** | Gitleaks reads every commit; GitHub refuses a push with a known kind of key; only names of settings are in the repository; development needs no secret at all | Now |
| **Reading the public code to find a weak place** | Nothing depends on the code being unknown. The specification, CodeQL's results and every secret are not public. Strangers can't push, merge or start a check | Now |
| **A weak setting in production** | The start fails: debug, a short key, `*` as host, an unchecked database connection, or a database user with more rights | Now |
| **A package with a hole, or a hijacked one** | [dependencies.md](dependencies.md) | Now |
| **The pipeline itself** | Actions pinned to a commit, the least rights in each job, no secret in a pull request's run, `zizmor`, and Gordon's **Approve** before production | Now |
| **A coding agent that is misled** by words on a page, in a package or in an issue, or makes a mistake | Until launch: its keys reach CredTeller's own repositories and Supabase organisation, end after 90 days, and everyone in the data is made up. Vercel's key reaches Gordon's other projects there too: the rule in `AGENTS.md` is all that stops that. Before real people come in, the keys are taken back | Now, M14 |
| **Private words in an error report** at another company | Each message is made from a fixed list of fields: never an error's own words, a value, an address or a body. A test names every field. What an app tells is refused when it has any other field. That stops accidents: someone who wants to can still write words in the shape of a file's name, but only words they already know | Now |
| **A staff member looking around** | NINs are hidden; showing one needs a right and a reason and is written down; staff have no way to a lender's private papers | M2, M11 |
| **Losing the data** | Daily copies, one kept with another company, and a practice of putting one back | M14 |
| **A flood of requests** | Vercel's firewall, limits in the API, a 5-second stop on each query, "attack mode" by hand | Now; the firewall M0.10, M14 |

## Which check runs when

| When | Checks |
|---|---|
| Every pull request | Ruff with security rules, Bandit, mypy, ESLint, TypeScript; tests of the access rules and the API; Supabase's security advisor; Gitleaks; OSV, `pip-audit` and `pnpm audit`; CodeQL; zizmor |
| Every morning | OSV on all lockfiles, and packages that fell behind |
| Every deployment | The right database by name; the settings; the health, version and environment of each app |
| Every milestone | The `security-reviewer` goes through the milestone's attacks in the table above |
| Before launch | Someone from outside tries to break in, above all the network check and the files. [Ask Vercel first](https://vercel.com/docs/limits/fair-use-guidelines): it doesn't allow such a test without its yes |

## Secrets

| Secret | Lives in | Changed |
|---|---|---|
| Password of `credteller_api` | Vercel, for each environment (Sensitive). Made with `pnpm db:role-password`, so that Supabase never sees it | Every 6 months, or when someone leaves |
| `DJANGO_SECRET_KEY`, from which codes and links in emails are worked out too | Vercel (Sensitive) | Every year; the old one stands in `DJANGO_SECRET_KEY_OLD` for 3 days, as long as an invitation is good. If it got out: for no time at all, and who is invited gets a new one |
| `VISITOR_SIGNING_KEYS` of the API, `VISITOR_SIGNING_KEY` of the apps | Vercel (Sensitive), the same value | Every year; two work at the same time during the change |
| `JOB_SIGNING_KEYS` of the API, `job_signing_key` of the clock | Vercel (Sensitive) and Supabase's vault, the same value | Every year; two work at the same time during the change |
| `SENTRY_DSN` of the API. It can only send errors, never read them | Vercel (Sensitive) | When someone misuses it |
| `EMAIL_KEY_BREVO`, `EMAIL_KEY_MAILJET`. Who has one can send in our name | Vercel (Sensitive) | Every year |
| Pesapal and SMS keys | Vercel (Sensitive) | Every year |
| Key for NINs | Supabase's vault | Only with a plan: every NIN's code must be made again |
| The coding agents' keys for GitHub, Supabase and Vercel | Gordon's Codespaces secrets, until launch | Every 90 days, with an end date |
| Database addresses for migrations, and the Vercel token | GitHub Environments, one set for each | Every 90 days, with an end date |

Never in the code, a document, a screenshot, a chat or an email. When one gets out: change it first, then find out how.

## When something goes wrong

1. **Stop it:** the network switch (Admin 19), a lender's suspension, turning off a key, or going back to the last version
   ([ci-cd.md](../delivery/ci-cd.md)).
2. **Write down** the times and what you see. Don't delete anything.
3. **Change** every secret that could have been seen.
4. **Tell** the people it touches, and the Personal Data Protection Office. The steps are in
   [06](../mvp-spec/06-consent-and-data-protection.md), and must be ready before launch.
5. **Learn:** one page on what happened, and a test that would have caught it.
