# Contracts

What the parts say to each other. **Change the contract first, then the code, in the same pull request.** Tests compare the two.

| File | What it fixes | From |
|---|---|---|
| [http/openapi.yaml](http/openapi.yaml) | Every address of the API: who may use it, what it takes, what it answers, its errors | M0 |
| [jobs.md](jobs.md) | How the database's clock calls the API when background work waits | M0 |
| `money/examples.json` | Loans with every amount worked out. Python, TypeScript and later Dart must give the same | M4 |
| `offline/queue.md` | What waits on a phone, and how it is sent | M8 |
| `public-api/openapi.yaml` | The part for lenders' own software ([08](../mvp-spec/08-api-and-spreadsheet-upload.md)) | M10 |

## Rules of the API

- JSON, `snake_case`, UTF-8. Money as whole shillings (`"amount_ugx": 150000`). A day as `2026-12-23`, a moment in UTC as
  `2026-12-23T09:30:00Z`. Phone numbers as `+256772123456`.
- **Within `/v1` a change only adds.** Taking away or renaming needs `/v2`. `pnpm contracts:breaking` compares with `develop`, and CI stops what takes
  something away. A new value in an answer, such as a new error code, is adding: a client treats a value it doesn't know as unknown.
- Each address says who may use it, its limit, its errors, and for one that changes something, the id that makes sending twice safe
  (`Idempotency-Key`), or why it is safe without one (`x-safe-twice`).
- A list comes in pages, with a mark for the next page.
- A NIN is never in an address, only in the body, and never in full in an answer unless that is the purpose of the call.
- An answer has only what the screen needs. Never "everything we have".
- Errors are `application/problem+json` with a code from `ErrorCode`. The app chooses the words, from Figma, in one place: `packages/core/src/words.ts`.

## How the apps use it

`pnpm codegen` makes `packages/api-client/src/made.ts` from `openapi.yaml`: a type for everything that is said, and every call by its `operationId`. Run it
after each change of the contract and commit the two together. CI makes it again and stops when it differs, so changing it by hand is no use.

```ts
const api = createApi('/api/v1'); // In a browser. It only talks to its own app.
// On an app's own server: createApi('https://…/v1', headers), with new headers for the visitor as problems-server.ts makes them.
const answer = await api('tellProblem', { body });
if (!answer.ok) show(wordsFor(answer.code)); // It never throws. NO_ANSWER: no internet, or nobody answered in time.
// answer.wait: after how many seconds to try again, when the API said so (LOCKED, TOO_MANY_REQUESTS).
```

A page of the lender app or the console reads through one place, `packages/account/src/data.tsx`:

```ts
const { data, error, refetch } = useWhoIsIt((signal) => api('me', { signal })); // Who is signed in. Anything else: useRead(['its name'], …).
// Data: show it, whatever the error. None yet: <Loading />, or with an error <DidNotLoad onRetry={…}> and wordsFor(error.failure.code).text.
```

It tries twice more when nobody answered, unless that took long. What was read is in memory only: a refusal takes it away, the pages to sign in empty it, and any other error leaves it on the
screen. Whoever isn't signed in any more goes to the sign-in page and then back. A page stands inside `LenderFrame`, which gives it `me`: who is signed in and what they may do. It asks with
`useWhoIsIt`, never with `useRead`: when someone else signed in at the same browser, that loads the app anew, so that nothing of the one before is left. The page
itself starts with `onlySignedIn` on the server, so that a browser without a session gets nothing of it.

- A call or a field that the contract doesn't have doesn't compile, and an app can't use `fetch` by itself (ESLint).
- A call that changes something asks for `key`: one `crypto.randomUUID()` for each thing that the person does, and the same one for each new try.
- `scripts/codegen.mjs` knows only the parts of OpenAPI that the contract uses, and stops at any other. Teach it the new part, with a test.
