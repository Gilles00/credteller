# Milestones

**Release 1 (the MVP): M0 to M14, with every feature of [the specification](../../mvp-spec/README.md), on the web and as an app
installed from the browser. Release 2: the Flutter apps** ([release-2-flutter.md](release-2-flutter.md)).

| Milestone | When it is finished, people can… | Items | Figma screens |
|---|---|---|---|
| [M0 Foundation](m0.md) | …change something and see it on staging, safely and by itself | 11 | 9 |
| [M1 Signing in, users and roles](m1.md) | …sign in with an email, and see only what their role allows | 10 | 43 |
| [M2 Places, sign-up and verification](m2.md) | …sign up as a lender and be checked by CredTeller | 8 | 49 |
| [M3 Borrowers, consent and documents](m3.md) | …keep borrowers, consent forms, photos and papers | 6 | 26 |
| [M4 Loans and the money rules](m4.md) | …record any loan and repayment, and trust the sums | 8 | 39 |
| [M5 Applications, security and ending a loan](m5.md) | …go from "I need money" to the last thing given back | 7 | 31 |
| [M6 Collections and cash](m6.md) | …see who should pay today, and close the day | 7 | 22 |
| [M7 Plans, payments and SMS](m7.md) | …pay CredTeller, and buy and send SMS | 7 | 49 |
| [M8 Working without internet](m8.md) | …work in a village with no signal | 5 | 1 |
| [M9 The network](m9.md) | …check a borrower, and share their own loans | 8 | 42 |
| [M10 Network only, spreadsheets and the API](m10.md) | …use only the network, from their own system | 6 | 19 |
| [M11 Borrowers and disputes](m11.md) | …see their own record as a borrower, and say it is wrong | 6 | 39 |
| [M12 Sales reps and commission](m12.md) | …bring in lenders, and earn from it | 4 | 27 |
| [M13 Reports, help and leaving](m13.md) | …print seven reports, get help, take everything out | 5 | 20 |
| [M14 Testing and launch](m14.md) | …trust it with real debts | 8 | — |

A screen counts once here, and is drawn for a phone and a desktop. `pnpm docs:check` fails when a flow (F1 to F64), a rule (R1 to
R28) or one of the 416 screens is in no milestone, or a flow or rule is in two.

## The order, and what can go side by side

```mermaid
flowchart LR
  M0 --> M1 --> M2 --> M3 --> M4
  M4 --> M5
  M4 --> M6 --> M8
  M2 --> M7
  M6 --> M9
  M7 --> M9
  M9 --> M10
  M9 --> M11
  M7 --> M12
  M6 --> M13
  M5 --> M14
  M8 --> M14
  M10 --> M14
  M11 --> M14
  M12 --> M14
  M13 --> M14
```

- One person: from M0 to M14, in order.
- Two people: after M4, one takes M5, M6 and M8, the other M7, M9 and M12. They share no tables, except through commands.
- The money and the everyday work come before the network, because the network is only as good as the loans that lenders record.

## What is needed from other people, and when

Nothing below stops the building. Each open question has a default in the specification, and that is what gets built.

| What | Needed by |
|---|---|
| The public and the private repository, and the Codespace ([accounts.md](../setup/accounts.md) steps 1 and 2) | M0, now |
| The free Supabase and Vercel projects for staging (steps 3 to 5) | M0.10 |
| The free plan of an email company, for staging | M1 |
| Pesapal's demo account, and an SMS company | M7 |
| Gordon's answer to Q46: a borrower with no email | M11 |
| The lawyer, the accountant, the authorities, real prices, the addresses on our domain and the paid plans | M14 |

## How a milestone goes

1. **Open it:** newest stable packages (`pnpm versions`), its questions answered, and a [work item](../work-items/README.md) for each
   row of its table. Until launch the agent goes on without waiting; Gordon can change them at any time.
2. **Build it:** one item, one branch, one small pull request at a time. Everything merged is on staging within minutes.
3. **Close it:** the *Finished when* list is true on staging, the `security-reviewer` tried the milestone's attacks, and Gordon used it
   on his phone.

**Status** in the tables: TODO, BUILT, IN PROGRESS, IN REVIEW, DONE, or BLOCKED (with the question). **Size** compares items with each
other: S is one small pull request, M is two or three, L is four or more, and gets letters (`M4.3a`, `M4.3b`).

## Until launch

There is no production, and nothing costs money. Staging runs on free plans, and **everyone in it is made up**: a free project can be stopped
without notice and has no copies. Production is made in M14 with the same pipeline that staging has used since M0.10, first empty and closed to
search engines. Real lenders come only after that.
