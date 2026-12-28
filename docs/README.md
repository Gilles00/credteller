# Documents

| Folder | Answers |
|---|---|
| [mvp-spec/](mvp-spec/README.md) | **What** CredTeller does: every flow, rule, screen and decision. A private repository of its own, so on GitHub this link leads nowhere |
| [architecture/](architecture/overview.md) | **How** it is built and protected |
| [contracts/](contracts/README.md) | What the parts say to each other, exactly |
| [delivery/](delivery/roadmap/README.md) | **When** each part is built, and how it reaches the people who use it |

## I'm working on…

| …this | Read first |
|---|---|
| Any work item | `pnpm status`, [AGENTS.md](../AGENTS.md), then only the files that the item names |
| A table, an access rule or a migration | [architecture/database.md](architecture/database.md), [mvp-spec/07-data-model.md](mvp-spec/07-data-model.md) |
| Sign-in, sessions, codes, roles | [architecture/sign-in.md](architecture/sign-in.md), [mvp-spec/02-users-and-roles.md](mvp-spec/02-users-and-roles.md) |
| An amount of money | [mvp-spec/19-money-rules.md](mvp-spec/19-money-rules.md), [architecture/overview.md](architecture/overview.md) › Money |
| The network, a check | [mvp-spec/05-network-rules.md](mvp-spec/05-network-rules.md), [architecture/database.md](architecture/database.md) › The register |
| Working without internet | [architecture/offline.md](architecture/offline.md) |
| Pesapal, SMS, email, files, PDFs, background work | [architecture/jobs-and-services.md](architecture/jobs-and-services.md) |
| A screen | The Figma steps in the work item, [mvp-spec/12-design-foundations.md](mvp-spec/12-design-foundations.md), [design/tokens](../design/tokens/README.md) |
| A new package or a newer version | [architecture/dependencies.md](architecture/dependencies.md) |
| Security of anything | [architecture/security.md](architecture/security.md) |
| CI, staging, production, going back | [delivery/ci-cd.md](delivery/ci-cd.md) |
| Tests | [delivery/testing.md](delivery/testing.md) |
| The review of a change, before it is merged | [delivery/reviews.md](delivery/reviews.md) |
