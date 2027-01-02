# The database

Postgres 17: on Supabase for staging and production, on the Codespace for development. **The SQL files in `supabase/migrations` own it.** Django reads and writes rows, but never makes or
changes a table, and `makemigrations` is never used. The access rule of a table then sits next to the table, in the same
file, where a reviewer sees both.

## Schemas

| Schema | Holds | Who reads it |
|---|---|---|
| `app` | A lender's own business: users, borrowers, loans, repayments, plans, payments. Also places and CredTeller's staff | Each kind of person, through access rules |
| `register` | The shared register: people, their loans at every lender, checks, disputes | **Nobody.** Only its own functions |
| `private` | Helpers, sessions, codes, limits, background work | Functions only |
| `audit` | What was done, by whom, with the old and new value | Written by functions, read through access rules |
| `public` | Nothing. It is closed | — |

## Roles

`credteller_api` signs in, owns nothing and can read nothing. For each request it becomes one of these, for one transaction:

| Role | Who | Can reach |
|---|---|---|
| `ct_public` | Not signed in | Only the few functions for signing in, plans and the website, for counting requests, and for whether background work goes well |
| `ct_lender` | A lender's user | Rows of their own lender |
| `ct_borrower` | A borrower on their own page | Their own record, through functions |
| `ct_staff` | CredTeller staff and sales reps | What their role allows; never a lender's private papers |
| `ct_worker` | Background work and payment notices | Only the functions of that work |

`credteller/core/db.py` is the only code that switches. It sets `ct.actor_id`, `ct.company_id`, `ct.session_id` and `ct.visitor` for the
transaction; `private.actor_id()`, `private.company_id()` and `private.session_id()` read them.

## Every new table

```sql
create table app.follow_up (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references app.company (id),
  loan_id uuid not null,
  -- …
  created_at timestamptz not null default now(),
  -- The loan must be the same lender's. Without company_id here, a row could point at another lender's loan.
  foreign key (company_id, loan_id) references app.loan (company_id, id)
);
create index on app.follow_up (company_id, loan_id);

alter table app.follow_up enable row level security, force row level security;
create policy lender on app.follow_up for all to ct_lender
  using (company_id = (select private.company_id()))
  with check (company_id = (select private.company_id()));
grant select, insert on app.follow_up to ct_lender;

create constraint trigger must_be_written_down after insert or update or delete on app.follow_up
  deferrable initially deferred for each row when (pg_catalog.current_setting('role') like 'ct\_%')
  execute function private.must_be_written_down();
```

- `company_id` on every row that belongs to a lender, first in its indexes, and part of every reference between them.
- `using` says which rows can be seen; `with check` says which can be written. Always both.
- A table with a `branch_id` adds `and branch_id in (select private.my_branches())` to both. Then a user sees and writes only in the branches they work
  in, also when the code forgets it.
- Grant the least: no `delete` on anything about money (D49), `update` only on the columns that may change.
- Rows that never change (repayments, reports, audit) also get the trigger `private.forbid_change()`.
- The same pull request adds tests to `supabase/tests/`: the lender sees theirs, another lender sees nothing and can't write,
  staff, borrowers and visitors get what the table above says. `001_every_table.test.sql` already fails when a table forgets
  its access rules.

## Who writes, and where the rules live

- **Python commands** (`credteller/<part>/commands.py`) hold the business rules and change rows through the ORM, inside the
  request's transaction, with the access rules on. One command for each thing a person can do.
- **SQL functions** only where a request must reach further than its own lender, or where two requests at the same moment must
  not both win: the network check with its counting (R8, R12), sending to the register (R15), counting SMS (R26), adding what
  was paid for (R17), receipt numbers and IDs (F20).
- Such a function is `security definer`, has `set search_path = ''`, names everything in full, types too (`pg_catalog.uuid`),
  checks the caller itself, and can be run only by the role that needs it.
- The API's roles make nothing in the database, also no temporary tables, functions or types.

## The record

`audit.entry` says what was done: who, when, from which internet address, what, the old and the new value, and why. It only grows: a trigger refuses every
change, also to whoever keeps the database.

- **A command writes a line for each thing it changes,** in the same transaction, with `private.write_down`. Who it was and at
  which lender comes from the session, and can't be given.
- **Only named fields.** A migration that brings a command adds its kind to `audit.kind`, with the fields that may be in a line. Any other
  field is refused, and the usual names of a password, a code, a token or a NIN are refused for a kind. A full NIN that someone typed in a text is taken out: a net for
  accidents, not a promise, so an endpoint never sends a text there that is meant to hold one.
- A line about a changed role, or an invitation sent again, also has the name, which the database puts in: once the role is taken away or the invitation
  cancelled, nobody could tell which one it was.
- **No change without a line.** Every table in `app` has the trigger `must_be_written_down`: when one of the API's roles changed
  something and the transaction wrote no line, the database undoes all of it at the end. It asks for one line, not for the right one: that
  is for the command's own test.
- A new password, joining (as staff or at a lender) and a new authenticator app write their own line, because nobody is signed in yet.
- The owner reads the lines of their business. A branch manager, whose role approves loans, reads those with one of their own branches: a command gives
  the branch of what it changes. A line without one, such as about a user or a role, is the owner's only, and the database refuses a branch there. Staff with the right to it read those of the
  staff. Nobody reads the internet address through the API: its roles have no right to that column.

## The register

The most important wall in the system. A lender's loan lives in `app`. When it goes to the network, a function writes what the
network needs, and nothing more, to `register`: the person, amounts, dates and status.

- A check calls one function. It verifies the consent, the lender's own standing and the checks that are left, takes one
  check, writes the check down, and gives back the summary of R8, all in one transaction. A result can't be shown without
  being counted, or counted twice.
- The summary is made of counts and dates. The function has no column for a lender's name, so no mistake in a screen can show
  one.
- NINs are found through a keyed code (HMAC-SHA-256) and stored encrypted. The key is in Supabase's vault, not in a table.
- "Not on the network" and "is on the network, but you have no checks left" are the only other answers. Both are limited, so
  that nobody can go through a list of NINs.

## Migrations

1. One change in each pull request, named `<UTC time>_m<milestone>_<what>.sql`. A merged file is never edited; fix it with a
   new one.
2. **Add first, remove later.** The new database must work with the code that is still running: add a column, deploy the code
   that uses it, and only in a later release remove the old one. This is also what makes going back safe.
3. Fill large tables in small steps in a background job, not in the migration.
4. CI runs every migration on a new database, then the tests, the linter and Supabase's security advisor. The deployment runs
   the same files on staging, and only later on production.

## Types

| What | Type |
|---|---|
| Money | `bigint`, whole shillings, with a check that it isn't negative where it can't be |
| A rate | `numeric(9,4)`, in percent |
| A moment | `timestamptz`, stored in UTC, shown in Africa/Kampala |
| A due date | `date`, the day in Kampala |
| A phone number | `text`, like `+256772123456` |
| A name of someone or something | `app.name`: one line, with nothing around it, 200 characters at most |
| A choice | `text` with a `check`, so that a new choice is a small migration |
| An id | `uuid`. People see the lender's own numbers (F20), never these |
