# Accounts and settings, once

**Gordon does steps 1 and 2.** They accept terms or make keys, and that is enough to start building. **The coding agent does the rest** with
those keys, when it comes to M0.1 and M0.10, and asks Gordon for what has no command. Write no password or key in this repository or in a
chat. Everything here is free, except Vercel.

| | Plan now | Pay before |
|---|---|---|
| GitHub | Free, with a public repository | The code becomes private (step 6) |
| Vercel | Pro, since 30 December 2026: the free plan stopped after 100 deployments a day | Paid |
| Supabase | Free, for staging only | The first real person's data. A free database has no daily copies |
| Email | The free plan of an email company, from M1 | Launch |

Until all the paid plans are on, **every person and every loan in CredTeller is made up.**

## 1. GitHub: one public and one private repository

This repository is public, so everyone can read it, and what was public once can stay public in someone's copy. The product specification
holds the business plan and open questions, so it goes to a **private** repository of its own. Both are free.

On [github.com/new](https://github.com/new) make two empty repositories (no README, no licence): **`credteller`**, public, and
**`credteller-spec`**, private. In your GitHub **Settings → Emails**, tick "Keep my email addresses private" and "Block command line pushes
that expose my email". Then in Terminal on your Mac, the specification first:

```bash
cd ~/Development/Github/Credteller/docs/mvp-spec
git init -b main
git config user.name "Gordon"
git config user.email "44195911+Gilles00@users.noreply.github.com"
git add . && git commit -m "docs: specification 0.19"
git remote add origin https://github.com/Gilles00/credteller-spec.git
git push -u origin main
```

Then the code:

```bash
cd ~/Development/Github/Credteller
git init -b main
git config user.name "Gordon"
git config user.email "44195911+Gilles00@users.noreply.github.com"
git add .
git status --short | grep -i -E 'mvp-spec|\.env$|\.env\.local|DS_Store'   # must show nothing
git commit -m "chore: prepare credteller for development"
git remote add origin https://github.com/Gilles00/credteller.git
git push -u origin main
git switch -c develop
git push -u origin develop
```

In **Figma → Share**: only people you invited. The file's address is in this repository.

Then, in the **Settings** of `credteller` (the agent does this in M0.1):

1. **General**: default branch `develop`. Switch off Wikis, Issues and Discussions. Pull Requests: allow squash and merge commits; delete
   branches after merging.
2. **Rules → Rulesets → New branch ruleset** for `main` and `develop`: no deletion, no force push, a pull request is required, and the
   check **`ci-ok`** is required.
3. **Environments**, three of them:

   | Name | Setting |
   |---|---|
   | `staging` | Only the branch `develop` can deploy |
   | `production-approval` | Required reviewer: you. Only `main`. Untick "Allow administrators to bypass" |
   | `production` | Only `main` |

4. **Advanced Security**: switch on Dependabot alerts and security updates, private vulnerability reporting, and secret protection with
   push protection. Leave CodeQL's "default setup" off, because `codeql.yml` does it.
5. **Actions → General**: "Require approval for all external contributors", and workflow permissions "Read repository contents".

**Check:** the Actions page is green for `develop`. Staging says "isn't set up yet"; that is right.

## 2. The keys for the agents, and your cloud computer

Claude Code, Codex and OpenCode share these keys, so each can work on GitHub, Supabase, Vercel and Figma without asking you. Make each on its own
website, with an end date of 90 days. Put it in GitHub → your **Settings → Codespaces → New secret**, for the repository `credteller` only, and
nowhere else.

| Name of the secret | Where you make it | What to choose |
|---|---|---|
| `GH_TOKEN` | GitHub → Settings → Developer settings → Personal access tokens → Fine-grained | **Only** `credteller` and `credteller-spec`. Read and write: Actions, Administration, Contents, Environments, Pull requests, Secrets, Variables, Workflows. Read: Code scanning alerts, Commit statuses, Dependabot alerts, Secret scanning alerts |
| `SUPABASE_ACCESS_TOKEN` | In CredTeller's own Supabase account: first a new organisation `CredTeller`, on the Free plan. Then [your access tokens](https://supabase.com/dashboard/account/tokens) | All projects in the organisation **`CredTeller` only**, with every permission. Not `supabase login`: that key opens the whole account |
| `VERCEL_TOKEN` | Vercel → Account Settings → Tokens | Your team. It reaches **every** project in that team, because the four projects don't exist yet |
| `FIGMA_TOKEN` | Figma → Settings → Security → Personal access tokens | Reading files is enough. It is sent as the header `X-Figma-Token` |
| `SENTRY_TOKEN` | Sentry → Loomatic Systems → Settings → Developer Settings → Custom Integrations → `credteller-agent` → Tokens | Project and Team: Read & Write. Issue & Event and Organization: Read. It reaches every project there, so touch only `credteller-api` |
| `CLOUDFLARE_TOKEN` | Cloudflare → My Profile → API Tokens → Create Custom Token | The zone `credteller.com` **only**. Zone → DNS: Edit. Zone → Zone: Read. For the domain's records (M1.1) |

A new secret reaches the Codespace when it starts again: stop it on [your list](https://github.com/codespaces) and open it.

Those for Supabase and Vercel can wait until M0.10. **A key that got out:** delete it on the same page, and make a new one.

Then make the Codespace: [cloud-development.md](cloud-development.md). It has its own database, and one command puts the three agents on it.

**Check:** `pnpm status` says "GitHub: yes". **Now start an agent and say "continue".**

## 3. Supabase, for staging (M0.10)

> CredTeller has a Supabase account of its own. It may have
> [two free projects at work at one time](https://supabase.com/pricing): `credteller-dev` is the first, and `credteller-staging` takes the second.

`credteller-dev`, in the same organisation, is for **development**. It is never renamed or used as staging: `credteller-staging` is a project of
its own.

In the organisation `CredTeller` make a project **`credteller-staging`**, region
**West EU (Ireland)**, with a random password that is written only to a file that Git ignores. In the project:

1. **Settings → Data API**: turn it **off**. **Authentication → Sign In / Providers**: turn off new sign-ups, and every provider.
   CredTeller uses neither.
2. **Settings → Database**: **Enforce SSL** on.
3. **SQL Editor**, once, so that no script can mistake this database for another:

   ```sql
   comment on database postgres is 'credteller-staging';
   ```

4. **SQL Editor**, once the first deployment has gone through: tell the clock where the API is, and give it the key of `JOB_SIGNING_KEYS` in step 4.
   Without them no background work is done, and `cron.job_run_details` says so:

   ```sql
   select vault.create_secret('https://credteller-api-staging.vercel.app', 'api_origin');
   select vault.create_secret('<the key>', 'job_signing_key');
   ```

5. **Connect → Session pooler**: copy the address (port 5432) and put the password in it. This is `DATABASE_ADMIN_URL` in step 5.

A free project sleeps after about a week with little use. Then a deployment stops with an error, and **Resume project** in Supabase's
dashboard wakes it, with everything still in it.

6. **SQL Editor**, once email works (step 9) and staff can sign in to the console and set up their authenticator app there (M1.4, steps 3 and 4): invite the first main admin, who adds everyone else in the console. On staging only an address on the list
   `EMAIL_ONLY_TO` gets the email. The link works for 3 days. Too late, or a wrong address? Run it again: that works until a main admin has joined.

   ```sql
   select private.invite_first_main_admin('<name>', '<email address>');
   ```

## 4. Vercel, for staging (M0.10)

On your Vercel account make **four projects**, with these names and root directories. Connect web, lender and console to the GitHub repository
(**Settings → Git**), for previews ([ci-cd.md](../ci-cd.md) › Environments), with Vercel's comments off and **Git Fork Protection** on. The API stays unconnected: it has no
previews. Only branches called `preview/…` get one (`git.deploymentEnabled` in `apps/*/vercel.json`), and `develop` and `main` are deployed by the pipeline.

| Project | Root directory | Gives |
|---|---|---|
| `credteller-api-staging` | `apps/api` | The API |
| `credteller-web-staging` | `apps/web` | Website and borrower page |
| `credteller-lender-staging` | `apps/lender` | Lender app |
| `credteller-console-staging` | `apps/console` | Staff and sales reps |

The first build may fail, because the settings are still missing. In each project: **Functions** region Dublin, and leave **Deployment
Protection** as it is (previews are behind Vercel's sign-in, the project's own address is open).

In each project, **Settings → Environment Variables**: "Automatically expose System Environment Variables" **off**. With it Vercel adds public variables with the
commit's words and author, and an app refuses to be built with a public variable that it doesn't know.

**Environment variables:**

| Project | Name | Value | For |
|---|---|---|---|
| api | `APP_ENV` | `staging` | Production |
| api | `DATABASE_URL` (Sensitive) | See below | Production |
| api | `DJANGO_SECRET_KEY` (Sensitive) | `openssl rand -base64 60` | Production |
| api | `VISITOR_SIGNING_KEYS` (Sensitive) | `openssl rand -hex 32` | Production |
| api | `JOB_SIGNING_KEYS` (Sensitive) | `openssl rand -hex 32`, another one than the line above | Production |
| api | `SENTRY_DSN` (Sensitive) | See step 8. Staging starts without it, production doesn't | Production |
| api | `EMAIL_CARRIERS`, `EMAIL_FROM`, `EMAIL_KEY_BREVO` (Sensitive), `EMAIL_KEY_MAILJET` (Sensitive), `EMAIL_ONLY_TO` (Sensitive) | See step 9. Staging starts without them | Production |
| web, lender, console | `VISITOR_SIGNING_KEY` (Sensitive) | The same value | Production **and Preview** |
| api | `DJANGO_ALLOWED_HOSTS` | `credteller-api-staging.vercel.app` | Production |
| web, lender, console | `API_ORIGIN` | `https://credteller-api-staging.vercel.app` | Production **and Preview** |

"Production" here is Vercel's word for a project's main address. Staging and production are separate projects, so staging can never read
production's secrets. Use the addresses that Vercel really gave you.

**The firewall:** in each of the three **web** projects, **Firewall → Configure → New Rule**: *if* the path starts with `/`, *then* rate limit,
fixed window, 60 seconds, 3000 requests, counted by IP address, and answer with 429. It counts every page and picture, and a phone company puts
many people behind one address, so it stays far above the limits of the API. The free plan allows
[one such rule in each project](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting), and that is enough. **Not in the API's
project:** all visitors reach it through the apps, from Vercel's own addresses, so a rule there would stop everyone at once. The API counts by
itself. To change the key of the visitor's address: put the new one next to the old one in the API, then in the apps, then take the old one out.

**`DATABASE_URL`:** the first deployment makes the database user `credteller_api`, which has no password yet. So do step 5, let the pipeline
run once (the API step fails), then run `pnpm db:role-password` in the Codespace. It makes a password and a line for Supabase's
**SQL Editor**. Run the line there. Then **Connect → Transaction pooler** (port 6543), and put in the user `credteller_api.<project ref>` and
the new password. Save it in Vercel, and run the pipeline again. From then on it goes by itself.

## 5. GitHub gets the keys to staging (M0.10)

**Settings → Environments → `staging`**:

| Kind | Name | Value |
|---|---|---|
| Secret | `DATABASE_ADMIN_URL` | From step 3 |
| Secret | `VERCEL_TOKEN` | A second key from Vercel → Account Settings → Tokens: 90 days. Gordon makes it, or the agent with `vercel tokens create` |
| Variable | `VERCEL_ORG_ID` | Vercel → Settings → General → Team ID |
| Variable | `VERCEL_PROJECT_ID_api`, `VERCEL_PROJECT_ID_web`, `VERCEL_PROJECT_ID_lender`, `VERCEL_PROJECT_ID_console` | Each project's ID |
| Variable | `APP_ORIGINS` | The addresses of web, lender and console, with a space between them |

A secret of an environment is given only to a job on its own branch. A pull request, also one from a stranger, never gets one.

**Check:** merge something small to `develop`. A few minutes later the Actions page is green, and staging shows it.

**Staging can be opened by anyone who knows its address.** It holds made-up people only, search engines are told to stay away, and from M1
codes go only to email addresses on a list, so nobody else can sign in.

## 6. When the code becomes private

Decided by Gordon, 29 December 2026: shortly before launch (M14.5), when the milestones are nearly done. Until then it is public, for what GitHub gives a public
repository for free. The switch is in **Settings → General → Danger Zone**. What changes:

| | Public, free (now) | Private, free | Private, with GitHub Pro |
|---|---|---|---|
| Who can read the code | Everyone | You, and who you invite | You, and who you invite |
| Rules that protect `main` and `develop` | Yes | **No** | Yes |
| Separate secrets for staging and production | Yes | **No**, so nothing can be deployed | Yes |
| The "Approve" button before production | Yes | No | No. The merge to `main` is the approval |
| CodeQL in the Security tab, push protection for secrets | Yes | No. CodeQL's results are in the run | No. The same |
| Checks (Actions) | No limit | A free amount each month | More each month |

- **So go private together with [GitHub Pro](https://github.com/pricing), not before.** The workflows already work in both.
- **Going private doesn't take back** what was public. [Copies that people made stay public](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility).
  That is why the specification and every secret stay out from the first day.
- Before the switch, look at the list of forks, and delete those that are yours: a fork stays public.
- After it, no more changes from outsiders come in, and the approval of their checks isn't needed.
- The two repositories can become one then: take `docs/mvp-spec/` out of `.gitignore`.

## 7. Production, at launch (M14)

Not now. When the first real lender is near:

0. **Take back the agents' keys** of step 2, and make new ones that reach staging only. From here on no agent and no computer has a key to
   production, and `main` is merged by Gordon.
1. **Pay first:** [Supabase Pro](https://supabase.com/pricing). Vercel is on Pro already.
2. Do steps 3 to 5 again with `production` in place of `staging`: a Supabase project `credteller-production` in an organisation of its own,
   four Vercel projects, and the environment `production` in GitHub. Its own passwords, and nothing copied from staging.
3. The domain is `credteller.com`, at Cloudflare since 30 December 2026: that name for the website, `app.` for lenders, `console.` for staff, `api.`. Email from that domain.
   Each project has one address, and the others redirect to it: with two, the pipeline stops before it deploys (`scripts/live.mjs`).
4. The questions for the lawyer and the accountant, in the specification under "Before launch". The hosting can still change at this
   point: [overview.md](../../architecture/overview.md) says how.

## 8. Other companies, when their milestone comes

| Company | Milestone | Now |
|---|---|---|
| [Sentry](https://sentry.io/signup/), for errors | M0.9 | The free plan. The organisation is Loomatic Systems, with its data in the **US**: it can't move later. In it a project `credteller-api` (Python, Django). In the project's own **Settings → Security & Privacy**: "Prevent Storing of IP Addresses" on. Touch no other project. The address under **Client Keys (DSN)** is `SENTRY_DSN` |
| [HetrixTools](https://hetrixtools.com/), for the outside check | M14.5, with the domain: it refuses `vercel.app` addresses | The free plan; the account is there. Every minute, from three places: the three apps, and the API's `/v1/health`, `/v1/health/late` and `/v1/health/failed`. Only the answer 200 counts as up. Each place asks each time, so this needs Vercel's paid plan. Sign in at least once every 90 days, or it stops |
| Email (Q20): Brevo and Mailjet | M1, and only for staging. In development emails are shown on a page | Step 9 |
| Pesapal's demo keys (Q30) | M7 | You have a demo account |
| SMS (Q42) | M7. No code and no invitation needs an SMS | Nothing |

## 9. Email, for staging (M1.1)

Two companies, both free, so that a code still arrives when one is down. [Mailjet](https://www.mailjet.com/pricing/) comes first: it can leave the links in an
email alone. [Brevo](https://www.brevo.com/features/email-api/) is the reserve: each link leads past Brevo first, it can add an invisible picture that says who opened the email, and
its documentation names no switch for either. In its settings, take what there is to track less.

1. **The sender** is `staging@credteller.com`. The whole domain is confirmed at both companies, with records in Cloudflare, so it needs no mailbox.
   Does Brevo still want to send a code to that address? Then turn on **Email Routing** for the domain in Cloudflare, and let `staging@credteller.com` go to a mailbox of yours. The
   agent's key can't do that. Tell the agent, because Cloudflare adds a line to the one SPF record.
2. **Mailjet:** make an account. **Account settings → Sender domains**: add `credteller.com`, and choose the way with DNS records. **API key management**: the public and the private key. A
   domain counts only for the key with which it was confirmed.
3. **Brevo:** make an account. **Senders & domains → Domains**: add `credteller.com`, and choose the way by hand, so that Brevo gets no access to Cloudflare. **SMTP & API → API keys**: make
   one with the name `credteller-staging`. **Security → Authorized IPs**:
   [switch the blocking off for API keys](https://help.brevo.com/hc/en-us/articles/5740111683858-Authorize-and-block-IP-addresses-for-API-and-SMTP-security). Vercel calls from another address each time, and Brevo would refuse it after a
   while.

   **Give the agent the DNS records that both pages show** (names and values: they are public, and no secret). It puts them in Cloudflare, together with one SPF and one DMARC record
   for both. Then press the button to check on both pages.

   **Done on 30 December 2026,** with DMARC on `p=reject`: another company that sends for us needs its DKIM records first, or its emails are refused. Email Routing is on too: what people send to `staging@credteller.com` goes to Gordon.
4. **Vercel**, project `credteller-api-staging`, for Production:

   | Name | Value |
   |---|---|
   | `EMAIL_CARRIERS` | `mailjet,brevo` |
   | `EMAIL_FROM` | `staging@credteller.com` |
   | `EMAIL_KEY_MAILJET` (Sensitive) | The API key and the secret key, with a colon between them and no space |
   | `EMAIL_KEY_BREVO` (Sensitive) | The API key. It begins with `xkeysib-`. The one that begins with `xsmtpsib-` is for SMTP, and doesn't work here |
   | `EMAIL_ONLY_TO` (Sensitive) | Who may get email from staging: your own addresses in small letters, with commas between them. `name+anything@…` counts as `name@…`, so one mailbox can play many people |

   No SMTP settings: the API talks to both companies over HTTPS, which also tells it what became of an email.

5. The next merge to `develop` uses them. Sooner: **Actions →** the last run of `develop` **→ Re-run all jobs**. A wrong setting stops the deployment and says which.

**Check:** an agent puts one message in for an address on the list. It arrives within 10 seconds.
