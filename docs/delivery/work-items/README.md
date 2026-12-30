# Work items

One item, one thing that can be finished and tried. It says what to read, what to build and when it is done, so that a person or an agent
who was not there can do it, or go on with it.

- One file for each row of the milestone's table: `m4/M4.3-record-a-loan.md`. A large row (L) gets letters: `M4.3a`, `M4.3b`, each a pull request
  below about 400 changed lines.
- They are written when the milestone opens, from [TEMPLATE.md](TEMPLATE.md) and the milestone's table, in one pull request. M0's and M1's are here. Until launch the
  agent goes on with the first one without waiting; Gordon can change any of them at any time.
- **Status:** TODO, IN PROGRESS (with the first commit), IN REVIEW (the pull request is open), DONE (in the commit that is merged), or BLOCKED (with the
  question, or the item it waits for).
- **Progress and Next** are the handover to the next agent: Claude Code, Codex or OpenCode, whichever has time left. They are saved after every step,
  because an agent can be cut off at any moment. `pnpm status` shows them.
- **Next** is one exact sentence. Not "go on with the tests", but "`test_lock_after_five` in `tests/test_sign_in.py` still fails: the
  count isn't saved when the request is refused; run `pnpm db:test`".
- A question goes in the item, with the answer that was built meanwhile. Gordon's answer goes there too, and in the specification when it is a decision.
