# The two reviews

Done before a pull request is merged, by a helper that didn't write the code. A reviewer never edits.

| Review | When | What it looks for |
|---|---|---|
| Review | Every change of code | [reviewer.md](../../.claude/agents/reviewer.md) |
| Security review | It touches access rules, sign-in, payments, files, the network check, background jobs or CI | [security-reviewer.md](../../.claude/agents/security-reviewer.md) |

- **Claude Code** has both as the agents `reviewer` and `security-reviewer`.
- **Codex and OpenCode** read the same two files: give the text below the second `---` to a subagent. If that isn't possible, read only the difference
  with `develop`, as if someone else wrote it, and answer the questions in the file yourself.
