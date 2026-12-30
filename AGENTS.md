# Rules for everyone who writes code here, people and agents

CredTeller holds what people owe. A mistake can cost a lender money, or give away a borrower's private life. **Correct
and private first, then fast.**

## 1. Carry on where the last one stopped

Claude Code, Codex and OpenCode take turns here. None of them knows what another one did: only the files know. When Gordon says
**"continue"**, or doesn't say where to begin:

1. Run `pnpm status` (without pnpm: `node scripts/status.mjs`; without Node: read the item in `docs/delivery/work-items/` whose status is
   IN PROGRESS). It fetches what others pushed, and shows the branch, the work item with its *Progress* and **Next**, the last commits, the pull
   request, and what isn't saved.
2. On the branch of a work item, go on with its **Next**. Changes that aren't committed are the last agent's work: read them with
   `git diff`, and finish them. Never throw them away.
3. On `develop`, take the unfinished branch that `pnpm status` names. Is there none? Start the item it names as next.
4. Say in two lines where the work stands and what you do now. Then do it, without waiting for a yes.

**You can be cut off at any moment, without a warning.** So do this after every step, never only at the end:

- Tick the step under *Progress*. Write **Next** as one exact sentence for someone who wasn't here: the file, what is still wrong or missing, and
  the command that shows it.
- Commit that together with the code, and push. Half a step is saved as `wip: …`; the merge makes one commit of them all.
- Put what Gordon answered or decided in the work item at once. Nothing that matters may be only in your chat or your own memory.

One agent at a time in one folder.

## 2. Where the truth is

1. `docs/mvp-spec/` says **what** to build: the decisions (D1…) and questions (Q1…) are in its `README.md` and
   `11-open-questions-and-risks.md`. It is a **private** repository of its own, in that folder. If the folder is empty, stop:
   `docs/delivery/setup/cloud-development.md` says how to get it.
   An open question has a default next to it: build that, and say so in the pull request. The questions for a lawyer or an
   accountant wait until launch (D85) and stop nothing.
2. `docs/contracts/` says exactly what the parts say to each other. Change it first, then the code.
3. `docs/architecture/` says **how** it is built and protected.
4. Figma says how it looks: file `LDbwZZgL9M9dP4fWa5pqqA`. Each work item names its page and steps.
5. `docs/delivery/` has the milestones, the work items and the pipeline.

When two of them disagree, or something is missing: take the simplest answer that fits the rest, write it under **Questions** in the work
item, and go on. Ask Gordon first only when it can't be undone, costs money, or changes what CredTeller does for people.

## 3. Rules that are never broken

1. **A lender only ever reaches their own rows.** Every table has row-level security, on and forced, in the same
   migration that makes it, with a test that another lender gets nothing (`docs/architecture/database.md`).
2. **Nobody reads the register.** Only its own database functions do, and they answer with the summary of rule R8. No
   answer, log, error or screen ever names another lender.
3. **No SQL built from values.** Use the ORM, or one fixed text with separate values. `tests/test_static_rules.py` fails
   on anything else.
4. **The browser talks only to its own app,** and only Django talks to Supabase. No Supabase key in an app, ever.
5. **The server decides.** Role, plan and branch are checked on every request. Hiding a button protects nothing.
6. **Money is whole shillings,** worked out in one place on each side, and both pass the same examples
   (`docs/mvp-spec/19-money-rules.md`).
7. **Nothing about money is deleted.** It is cancelled with a reason; the database refuses a delete.
8. **Sending the same thing twice does it once:** repayments, payments, checks, SMS.
9. **No secret and no real person's data** in code, tests, logs, screenshots, a commit or a chat. An application's secrets live only in
   Vercel and GitHub Environments. Your own keys are section 5.
10. **This repository is public.** Never copy text from the specification into it, an issue or a pull request: name the
    number (F28, R26, D83) instead. Never describe a weak place here before it is repaired.
11. **Stable releases only,** at least 7 days old, in the lockfile. A new package needs a reason in the pull request
    (`docs/architecture/dependencies.md`).
12. **Screens come from Figma.** A state that isn't drawn takes the nearest pattern that is, and goes under **Questions**.
    Colours, spacing and type come from `design/tokens`, never typed by hand.
13. **Plain words on screens,** copied from Figma: no codes, no jargon. The shared register is "the network".

## 4. How work goes

1. Take one work item from the current milestone (`docs/delivery/work-items/`). No item yet? Write it first, from
   `TEMPLATE.md`.
2. Branch from `develop`: `feat/m4-3-repayment-plan`, `fix/…`, `docs/…`.
3. Work in this order: contract, tests for what must **not** happen, migration, API, screens.
4. Save after every step, as in section 1.
5. A pull request does one thing, below about 400 changed lines. A migration goes in its own pull request.
6. Before it is merged, go through [the reviews](docs/delivery/reviews.md) that fit the change, and repair what they find.
7. `ci-ok` must be green. Never switch a check off, skip a test or lower a limit to get there: it is how the next agent knows that the
   last one left everything working.
8. **Until launch you merge your own pull requests** to `develop` (`gh pr merge --squash --delete-branch`), which puts them on staging. The
   last commit before that sets the item to DONE, in its file and in the milestone's table. Then go on with the next item. A release to `main`
   is made when Gordon asks for it.

Commits: `feat(loans): record a repayment`, with `Refs: M4.3`. The author is
`Gordon <44195911+Gilles00@users.noreply.github.com>`, GitHub's address that hides the real one, with no co-author line for an
agent.

## 5. GitHub, Supabase and Vercel

**Until launch you may do everything there that CredTeller needs,** without asking: make and change projects, settings, environments, secrets,
deployments and databases. There is no production, and everyone in CredTeller is made up (D84, D87).

- `gh`, `supabase` and `vercel` are on the Codespace and signed in by `GH_TOKEN`, `SUPABASE_ACCESS_TOKEN` and `VERCEL_TOKEN`. `pnpm status` says
  which are there. `CLOUDFLARE_TOKEN` is for the records of our domain `credteller.com`, through Cloudflare's API. Never print one, and hand a secret on through a pipe or a file that Git ignores.
- Use a `.env` file whenever you need it, like any developer. Never show what is in it: not in a chat, a log, a commit or a command's output.
- Those accounts also hold Gordon's **other products**. Touch only what is named `credteller…`, and never name
  the others in CredTeller's documents, code or pull requests.
- A change to staging's database is a migration, and goes there with the pipeline. Changed by hand, the next deployment stops. Reading, made-up
  people and settings are free.
- What you set up by hand goes in `docs/delivery/setup/accounts.md`, or in the work item, so that the next agent knows that it is there.
- Only Gordon pays, accepts terms, and makes or takes back the keys.

This ends when production is made (M14.5).

## 6. Finished means

- The work item's **Done when** list and its part of `docs/mvp-spec/20-checklists-for-developers.md` are all true.
- Tests pass here and in CI, with one for another lender, a wrong role, and signed out.
- Screens match Figma at 393 and 1440 wide, with their empty, loading and error states, and pass the accessibility check.
- The documents say what the code now does.
