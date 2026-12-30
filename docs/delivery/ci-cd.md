# From a change to the people who use it

```mermaid
flowchart LR
  A[Codespace<br/>feature branch] -->|pull request| B[Checks]
  B -->|ci-ok, merged| C[develop]
  C -->|by itself| D[Staging]
  D -->|release pull request,<br/>Gordon merges| E[main]
  E -->|Gordon presses Approve| F[Production]
```

Nobody deploys by hand, and no computer holds a key to production. **Until launch the coding agents hold keys to staging**
([accounts.md](setup/accounts.md), step 2): they make its projects and settings, read its logs and repair it. Its tables still change only through
the pipeline, because a table changed by hand stops the next deployment.

## Environments

| | Development | Staging | Production |
|---|---|---|---|
| For | Building | Trying the next release, showing it | Real lenders |
| Branch | Any, with a pull request | `develop` | `main` |
| Web apps and API | Codespace, and a Vercel preview of the apps when you ask for one | Four Vercel projects of its own | Four Vercel projects of its own |
| Database | On the Codespace, and `credteller-dev` on Supabase | `credteller-staging`, on Supabase | `credteller-production`, on Supabase |
| New migrations | `pnpm db:start` by the developer | By the pipeline | By the pipeline |
| Plans | Free | Free | Paid, from M14 |
| Pesapal | Demo | Demo | Live |
| Email and SMS | Shown on a page, not sent | Sent only to a list of our own addresses and numbers | Sent |
| People in it | Made up | Made up | Real |
| Who can open it | You | Anyone with the address, but only people on the list can sign in | Everyone, from M14 |

Production is made at launch (M14). Until then a merge to `main` runs the checks, and the deployment says that production "isn't set up
yet". M10 adds `sandbox` for makers of loan software: the code of production with made-up people.

**For a preview of the apps, push the commit to a branch called `preview/…`:** `git push origin HEAD:preview/m4-3`. Other branches get none: each push to one
would make up to three deployments that nobody looks at. A merge to `develop` makes four. Vercel Pro gives [6,000 a day](https://vercel.com/docs/limits) for the whole
account; the free plan, until 30 December 2026, gave 100. When the day's number is used up, a deployment stops with "Resource is limited", and the version
before stays live: run the failed jobs again when there is room. Delete the branch when you have seen enough.

**A preview talks to staging's API.** So a pull request that changes the API and a screen together is tried in the Codespace, and on
staging after the merge. The API has no previews of its own: a preview would need a database that is open to every branch.

## What happens to a pull request

`ci.yml` runs only what the change touches, and `ci-ok` is the one check that GitHub asks for.

| Job | Checks |
|---|---|
| docs | Links, and that every feature and screen is in a milestone |
| api | Ruff, mypy, Bandit, `pip-audit`; a new database with every migration; the access rules; Supabase's security advisor; the API |
| web | `pnpm audit`, the contract, that it takes nothing away and that the apps' types are made from it, ESLint, TypeScript, unit tests, the build, every app opened in Chrome, and signing in there with the real API and a new database |
| security | Secrets in the code or its history, known holes in every lockfile, safe workflows |

`codeql.yml` reads the code for security mistakes at the same time. A false alarm is left out there by its rule and its file, with the reason, once Gordon says so; it is dismissed in the Security tab too. `security.yml` runs every morning.

**The repository is public, and so are the logs of these checks.** They never show a secret, and for CodeQL only a number; the results
are in the Security tab, which only we see. Nobody outside can start a check without Gordon's yes, and a pull request never gets a secret.

## What a deployment does

`deploy.yml`, in this order. It stops at the first problem, and the version that was running stays:

1. **Is this the right database?** It carries its own name, and that must be `credteller-staging` or `credteller-production`.
2. **Migrations**, first shown, then applied. They only add ([database.md](../architecture/database.md)), so the running code keeps
   working. Then Supabase's security advisor.
3. **The API**, built by Vercel. A missing or weak setting stops the build.
4. **The three web apps.**
   Right after each of these four the pipeline looks whether the new version is live and works (`scripts/live.mjs`): the API's health check, and for an app
   also its first page. If it doesn't work and the version before did, that one is put back, usually within a minute or two, and the run stops: the apps
   after it stay as they were. When the version before is no better, or the pipeline isn't let in (401, 403 or 429), the new one stays live with a warning, the
   apps after it get theirs, and the check at the end decides. The run's message says which version is live.
5. **The check:** each app opens, reaches the API and the database, and says that it runs this commit in this environment.

An environment that isn't set up yet is skipped with a notice, so the checks work from the first day.

A merge runs every test, also of what it doesn't change, because the whole commit is deployed. The newest commit of the branch is always deployed once
its checks pass; when several merges come close together, GitHub leaves out those in between.

## A release

1. Open a pull request from `develop` to `main`, called `release: 2026-12-23`, with what is in it in plain words.
2. Look at staging one last time, on a phone. Not on a Friday, and not on a market day morning.
3. Merge it (with a merge commit, not squashed). The checks run once more on `main`.
4. In the run on the Actions page press **Review deployments → production-approval → Approve and deploy**. Until then nothing changes in
   production. GitHub offers this button while the repository is public. On a private one it needs GitHub's Enterprise plan, and then the
   merge is the approval: nothing reaches `main` without a pull request and `ci-ok`.
5. Watch the check, then open the app.

**Something urgent:** branch `hotfix/…` from `main`, pull request to `main`, then merge `main` back into `develop`.

## Going back

| What is wrong | Do |
|---|---|
| The new version of an app or the API | Vercel → the project → Deployments → the one before → **Instant Rollback**. The API and the apps that belong together. Seconds, and the database stays. An older one can be chosen too |
| A migration | Don't undo it. The old code works with the new database. Write a new migration that repairs it |
| The network shows something it shouldn't | Console → Network → turn it off. Then look |
| Data was damaged | Stop writing (the "being updated" page), then put a copy back ([security.md](../architecture/security.md)) |

After going back, revert the pull request too. Otherwise the next release brings the problem back.

**Then make a version live by hand, once.** After an Instant Rollback Vercel builds new versions, but no longer puts them on the project's address. When the
repaired version is built: Vercel → the project → Deployments → that version → **Promote**. From then on it goes by itself again. Practised on staging's
website on 29 December 2026: back in 3.5 seconds, forward in 3.2.

**When the pipeline went back by itself,** read why in the run. If the new version was good after all, or repairs something that can't wait, make it live
by hand with **Promote**, and run the failed jobs again for the apps after it.

**A version keeps the settings it was made with.** After a new password for `credteller_api` the API's version before still has the old one, and can't reach
the database. So deploy twice after a new password: from then on going back works.

## Fixing a red check

Read its log, and run the same command in the Codespace. Fix the cause. Never skip a test, lower a limit or add an exception to make
it green. A test that fails now and then is a problem to fix, not to repeat.

## Settings by name

| Name | Where | Secret |
|---|---|---|
| `DATABASE_ADMIN_URL`, `VERCEL_TOKEN` | GitHub Environments `staging` and `production`, each its own. `production-approval` holds nothing | Yes |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID_api`, `_web`, `_lender`, `_console`, `APP_ORIGINS` | The same Environments, as variables | No |
| `APP_ENV`, `DJANGO_ALLOWED_HOSTS` | Vercel, the API's project of that environment | No |
| `DATABASE_URL`, `DJANGO_SECRET_KEY` | The same, marked Sensitive | Yes |
| `VISITOR_SIGNING_KEYS` | The API's project, marked Sensitive. The key of the apps; two with a comma while it is being changed | Yes |
| `JOB_SIGNING_KEYS` | The API's project, marked Sensitive. The same key is in Supabase's vault as `job_signing_key`; two with a comma while it is being changed | Yes |
| `SENTRY_DSN` | The API's project, marked Sensitive. Where errors are told. Production doesn't start without it | Yes |
| `VISITOR_SIGNING_KEY` | The three web projects and their previews, marked Sensitive | Yes |
| `API_ORIGIN` | Vercel, the three web projects of that environment, and their previews | No |

Development has no secrets.
