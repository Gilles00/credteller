# CredTeller

A loan book for small money lenders in Uganda, and a network that shows them what a borrower already owes elsewhere,
before they lend. A Loomatic Systems product.

> The code is public to read. It is not open source: no licence to use, copy or change it is given. © 2026 Loomatic Systems.

| Part | Built with |
|---|---|
| Server (`apps/api`) | Python 3.14, Django 6.1, Django REST framework, on Vercel |
| Web apps (`apps/web`, `apps/lender`, `apps/console`) | TypeScript 7, Next.js 16, on Vercel. The lender app installs on a phone (PWA) |
| Database, files, queue and clock (`supabase/`) | Supabase: Postgres 17 with row-level security, private storage. Everyone signs in with an email, through Django |
| Phone apps | Flutter, in release 2 |

## Start here

| You want to… | Read |
|---|---|
| Know what CredTeller does | [docs/mvp-spec/README.md](docs/mvp-spec/README.md), in the private repository `credteller-spec` |
| See the milestones | [docs/delivery/roadmap/README.md](docs/delivery/roadmap/README.md) |
| Set up the accounts, once (Gordon) | [docs/delivery/setup/accounts.md](docs/delivery/setup/accounts.md) |
| Write code, in the cloud | [docs/delivery/setup/cloud-development.md](docs/delivery/setup/cloud-development.md) |
| Understand how it is built | [docs/architecture/overview.md](docs/architecture/overview.md) |
| Work here with Claude Code, Codex or OpenCode, and change between them | [cloud-development.md](docs/delivery/setup/cloud-development.md) › The three agents. Their rules: [AGENTS.md](AGENTS.md) |

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | The three web apps, on ports 3000, 3001 and 3002 |
| `pnpm api:dev` | The database and the API, on port 8000. The emails it would send are on `localhost:8000/dev/email` |
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | The quick checks of the web side |
| `pnpm e2e` | Builds the three apps and opens them in Chrome, as CI does |
| `pnpm api:lint`, `pnpm api:test` | Every check of the API |
| `pnpm db:test` | The database's own tests, then the API's tests with a real database |
| `pnpm db:start`, `pnpm db:reset` | The development database: start it with new migrations, or empty it |
| `pnpm docs:check` | Links, and that every feature is in one milestone |
| `pnpm codegen` | Makes the apps' types and calls from the contract. After each change of it |
| `pnpm contracts:breaking` | Whether the contract takes something away that `develop` has |
| `pnpm versions` | Packages that have a newer stable release |
| `pnpm status` | Where the last person or agent stopped, and what comes next |
| `pnpm agents:setup` | Once for each Codespace: installs the three coding agents, and lets them work without questions |
