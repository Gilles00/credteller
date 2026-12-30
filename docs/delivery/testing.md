# Tests

A feature is finished when its lines in [the checklists](../mvp-spec/20-checklists-for-developers.md) are all a yes. These tests are
how we know.

| Kind | Where | Proves |
|---|---|---|
| The code's own rules | `apps/api/tests/test_static_rules.py` | No SQL built from values, every endpoint says who may open it |
| Access rules | `supabase/tests/` (pgTAP) | Each table, for each kind of person: what they see, what they can write, what they can't |
| Commands and endpoints | `apps/api/tests/` (pytest), on a real Postgres | It does the right thing, once, and refuses the wrong person |
| Money | `docs/contracts/money/` | Python and TypeScript agree on every example and on random loans |
| Shared TypeScript | `packages/*/src/*.test.ts` (Vitest) | Dates, money, phone numbers, security headers |
| Screens | `apps/*/e2e/` (Playwright, Chrome, 393 and 1440 wide) | The main path of each flow, the empty and error screens, no script errors, accessible |
| Screens with the real API | `apps/*/e2e/with-the-api.spec.ts`, on a new database with made-up people (`scripts/e2e-api.sh`; in CI the apps share one, one after the other) | The app, the API and the database fit together: few, because the others make up the API's answers and are quicker. A new password is looked up in the list of leaked ones, so that company has to answer |
| Without internet | the same, with the connection cut | Nothing lost, nothing twice |

## For every table

| Who | See | Add | Change | Delete |
|---|---|---|---|---|
| The lender's user, right role and branch | ✓ | ✓ | if allowed | never for money |
| The lender's user, other branch or role | ✗ | ✗ | ✗ | ✗ |
| Another lender's user | ✗ | ✗, also with this lender's id | ✗ | ✗ |
| Staff | only what [02](../mvp-spec/02-users-and-roles.md) says | ✗ | ✗ | ✗ |
| Borrower, visitor, `credteller_api` before it switches | ✗ | ✗ | ✗ | ✗ |

## For every endpoint that changes something

Signed out · another lender · wrong role · other branch · plan without it · sent twice · two at the same moment · a value that is
missing, too long or below zero.

## Data

Made-up people only, from §11 of the checklists, in development and staging. **A copy of production is never used for testing.** A test
makes what it needs and leaves nothing behind. A test never waits for the clock: the date is given to it.
