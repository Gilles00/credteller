# Packages and versions

**Newest stable releases, never old ones, and never one that came out this week (D77).** Many attacks now come through a
package that was taken over; nearly all are found within days. So a release waits 7 days before it can be installed. A fix for
a known hole doesn't wait.

## How this is kept, without anyone having to remember

| Rule | What keeps it |
|---|---|
| Stable only: no alpha, beta or release candidate | Exact versions in `pyproject.toml` and `pnpm-workspace.yaml`; `scripts/versions.mjs` offers only stable ones |
| At least 7 days old, also for packages inside packages | `exclude-newer = "7 days"` (uv), `minimumReleaseAge` (pnpm), `cooldown` (Dependabot) |
| The same versions everywhere | `uv.lock` and `pnpm-lock.yaml`; CI and Vercel install exactly those |
| Never old | Dependabot opens a pull request every Monday. Every morning a check fails when a package has been behind for more than 45 days |
| One program that isn't a package: `oasdiff`, for the contract | `scripts/contract-breaking.mjs` has its version and its sum; the same morning check looks at it |
| No known holes | OSV, `pip-audit` and `pnpm audit` on every pull request; OSV every morning. Security updates come at once |
| No surprises while installing | No install scripts, no packages from Git or a web address, and none published in a less trusted way than before (pnpm) |
| GitHub Actions | Pinned to a full commit |

**A new package** needs, in the pull request: what it does that we shouldn't write ourselves, its licence, how old it is and
who looks after it. Fewer is safer: the API starts with 5, and the web apps with 4 (one is the font).

**At the start of each milestone:** `pnpm versions`, take what is listed, and let CI decide. Read the notes of a new main
version first.

**Django:** 6.1 now. When 6.2 comes out, move to it: it is a version with long support. Don't skip main versions.

## In use on 30 December 2026

Every one is the newest stable release that is 7 days old, except the Vercel CLI: its newer versions bring about 340 packages along (`@vercel/cli-support`), next to the key that
can deploy. Leave that part out on purpose first (`ignoredOptionalDependencies`), and see that staging still deploys.

| Part | Version |
|---|---|
| Python · uv | 3.14 · the newest in CI |
| Django · Django REST framework · drf-spectacular | 6.1.4 · 3.18.3 · 0.30.0 |
| psycopg · structlog | 3.3.10 · 26.1.0 |
| Hashing passwords (argon2-cffi) | 25.1.0 — MIT licence, what Django itself asks for Argon2id |
| pytest · Ruff · mypy · Bandit · pip-audit | 9.2.0 · 0.17.8 · 2.5.0 · 1.9.4 · 2.10.1 |
| Node.js · pnpm · Turborepo | 26 (long support) · 12.29.0 · 2.11.17 |
| TypeScript · Next.js · React · Tailwind CSS | 7.1.2 · 16.5.3 · 19.3.1 · 4.3.5 |
| Icons (lucide-react) | 1.95.0 — ISC licence, the Lucide set Figma uses |
| Data from the API in the lender app (@tanstack/react-query) | 5.108.9 — MIT licence. What was read, reading it anew, trying again, and later the work without internet |
| The picture that an authenticator app scans, in the console (qr) | 0.7.2 — MIT or Apache-2.0 licence, needs no other package. Our tests read the picture back with it |
| Vitest · Playwright · ESLint · Prettier | 5.1.2 · 1.66.1 · 10.17.0 · 3.10.3 |
| Postgres · Supabase CLI · Vercel CLI | 17 · 3.6.0 · 69.2.0 |

The lockfiles are the truth; this table is a photograph. One exception: `typescript-eslint` still needs TypeScript 6 for itself
(`pnpm-workspace.yaml` says when to remove that).

## Planned, each decided in its milestone

| For | Likely | Milestone |
|---|---|---|
| Phone numbers | `phonenumbers` | M1 |
| Pictures: check and clean | `pillow` | M2 |
| PDFs | `reportlab` | M4 |
| Data in the apps without internet | `idb`, `serwist` | M8 |
| Reading and writing Excel | `python-calamine`, `openpyxl` | M4, M13 |
