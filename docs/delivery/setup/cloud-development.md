# Developing in the cloud

The work happens on a computer at GitHub (a **Codespace**), so nothing heavy is installed on the Mac: no Docker, no Postgres, no Node
packages. You use it in the browser, or in VS Code on the Mac, which then is only a window.

A personal GitHub account has free hours each month: [120 core hours on Free and 180 on Pro](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces),
which is 60 or 90 hours on the smallest machine, the one we use. It stops by itself after 30 minutes without use.

## Once

1. Make the keys: [accounts.md](accounts.md), step 2.
2. In the repository: **Code → Codespaces → Create codespace on develop**. GitHub asks whether it may also open the private repository
   `credteller-spec`: say yes. The first time takes several minutes: it installs Node, Python, Postgres and Chrome there, and the packages
   of the lockfiles.
3. In its terminal: `pnpm status`, then `pnpm db:test`. When both answer, you are ready.
4. `pnpm agents:setup`. It installs Claude Code, Codex and OpenCode, and the commands of GitHub and Vercel. Then it asks whether Codex and
   OpenCode may work without questions, and says what that turns off. Type yes.
5. Open a new terminal, and sign in to each agent: `claude`, `codex login --device-auth`, `opencode auth login`.

Steps 4 and 5 are needed again in each new Codespace.

The development database is on the Codespace itself. It is yours alone, holds made-up people, and needs no password.

## The three agents

Claude Code, Codex and OpenCode work on the same files, follow the same [AGENTS.md](../../../AGENTS.md), and use the same keys. **When one has reached its limit,
start another in the same Codespace and say:**

> continue

It reads where the last one stopped, also what that one hadn't saved yet, and goes on with the next step. Nothing has to be explained again. Let only one work
at a time.

| Agent | Start it with | Working without questions |
|---|---|---|
| Codex | `codex` | Your yes in `pnpm agents:setup` |
| OpenCode | `opencode` | The same yes. It asks little by itself |
| Claude Code | `claude --dangerously-skip-permissions` | Take the part `"permissions"` out of `.claude/settings.json` yourself. No agent may change its own permissions, so none did it for you |

**This is for the Codespace.** On your Mac `pnpm agents:setup` refuses to run, because an agent without questions can reach every file you have there.

**On the web** (claude.ai/code, or Codex in ChatGPT) an agent sees only what was pushed, and not what an agent in the Codespace left unsaved. Give it the
repository `credteller-spec` too, or it doesn't know what to build. The checks that need a database then run in CI.

## Every day

```bash
git switch develop && git pull
git -C docs/mvp-spec pull         # the specification, from its own repository
git switch -c feat/m1-2-sessions
pnpm status                       # where the work stands

pnpm api:dev                      # the database and the API, port 8000
pnpm dev                          # the three apps, ports 3000 to 3002

pnpm db:test                      # access rules and API, on a throwaway database
pnpm lint && pnpm typecheck && pnpm test
git push -u origin HEAD           # then open the pull request
```

The tab **Ports** has a link for each app. Open it on a real phone too: make the port "Public" for a moment, with made-up data only, and
private again after.

**Stop it** when you are done (Code → Codespaces → ⋯ → Stop), and **delete it** when its branch is merged. What isn't pushed is lost
with it, and so is its database.

## The development database

| Command | What it does |
|---|---|
| `pnpm db:start` | Starts it, and applies new migrations. `pnpm api:dev` does this by itself |
| `pnpm db:reset` | Empties it and applies every migration again. Needed after you change a migration that isn't merged yet |
| `pnpm db:query 'select 1'` | Reads. It can't change anything |

It is made to look like Supabase: the same version, the same limits for the user `postgres`, and the same queue and clock. Two things differ. The
clock starts nothing by itself, and a call to the API is only written down (`net.http_request_queue`). CI tests every pull request on Supabase's
own image, and staging is a real Supabase project.

## Changing the specification

It is a separate, private repository in the folder `docs/mvp-spec`, and Git ignores it here. Commit and push it from inside that folder.
**Never copy its text into this repository, an issue or a pull request:** those are public.

## On the Mac, without heavy things

Reading, documents and small changes to text need only Git. Tests can always be left to CI: push the branch, and read the result in the
pull request. If you ever want to run the apps there, you need Node 26, pnpm and uv, about 1.5 GB with the packages. Never Docker.

## When something doesn't work

| What you see | Do |
|---|---|
| "The specification isn't here yet" | The Codespace may not open the private repository. Make a new Codespace and say yes to it, or run `gh auth login` and then `git clone https://github.com/Gilles00/credteller-spec docs/mvp-spec` |
| "…changed after it was applied here" | `pnpm db:reset` |
| `ERR_PNPM_NO_MATURE_MATCHING_VERSION` | The version is younger than 7 days. Take the one before, or wait |
| `pnpm dev`, `test`, `typecheck`, `build` or `e2e`: "Exec format error" | A Codespace from before 31 December 2026. Once: `sudo node "$(npm root -g)/pnpm/install.js"` |
| An agent says that it has no access to GitHub, Supabase or Vercel | `pnpm status` shows which key is missing. A secret that you added later needs a stop and start of the Codespace. An old key: make a new one (accounts.md, step 2) |
| `codex`, `gh` or another command isn't found | `pnpm agents:setup`, then a new terminal |
| An agent stopped in the middle, and the Codespace is gone | What it pushed is safe. `pnpm status` in a new Codespace names its branch |
| Staging's deployment can't reach its database | A free Supabase project sleeps after about a week with little use. Open it in the dashboard, and **Resume project** |
