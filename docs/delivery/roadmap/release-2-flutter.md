# Release 2 · The Flutter apps

Starts when release 1 has worked for lenders for a while. **No new screens are needed:** the phone screens in Figma are made for
the PWA and for Flutter (D14). What the first lenders say decides the order below.

| Milestone | What |
|---|---|
| R2.1 Foundation | `apps/mobile`: newest stable Flutter, the theme from `design/tokens`, API calls made from the same contract, the checks in CI, test versions sent to phones by the pipeline |
| R2.2 Signing in | The same sessions, with the token in the phone's safe storage; fingerprint or face instead of the PIN |
| R2.3 Every day | Collections, loans, borrowers, applications, with the camera and without internet. The money rules in Dart must pass the same examples file |
| R2.4 The rest for lenders | The network, plans, SMS, reports, settings; notifications on the phone |
| R2.5 Sales reps and borrowers | If they ask for it: both work well in the browser |
| R2.6 In the stores | Google Play first, because most lenders have Android; then Apple |

## What release 1 does so that this is easy

- Everything goes through the API. A web app has no secret way in.
- `/v1` only adds. An installed app can't be updated for people, so an old one must keep working. From R2.1, CI refuses a change that
  would break it.
- The server says the oldest version it still accepts, so that a dangerous old app can be stopped with a message.
- The words of errors are chosen from codes, and money, dates and phone numbers follow examples that every app must pass.
- The queue for work without internet has a written format ([offline.md](../../architecture/offline.md)), not one that only a browser
  understands.

**Paying in the apps:** the stores have rules about paying for digital services inside an app. Check them before R2.4; the safe
start is that plans are bought on the web.
