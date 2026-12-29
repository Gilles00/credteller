# Working without internet

The lender app keeps working in a place with no signal (R15). It installs from the browser as a PWA.

## What works without internet

| Works | Waits for internet |
|---|---|
| Open the app, today's list, own borrowers and loans that were loaded before | Checking a borrower on the network |
| Record a repayment, a new loan, an application, a follow-up, photos | Approving above the limit, paying CredTeller, reports, users and settings |
| See the receipt, marked "Saved, waiting to send" | Sending the receipt by SMS or email |

## How

1. **The app's own files** are kept by a service worker, version by version. The everyday screens are pages that need nothing
   from the server to open. This has to be true from the first loan screen (M4), so a work item for one of those screens says
   "opens without internet" and has a test for it.
2. **What the lender can see** is a copy in the browser's database (IndexedDB): only the user's own branches, the last 90 days
   and what is still open. It is refreshed when there is internet.
3. **What the lender does** goes into a queue on the phone first, always, also with internet. Each entry has an id made on the
   phone, what was typed, and the version of the row that the user saw.
4. **Sending** goes in order, one at a time for each loan. The server keeps the id with the result in the same transaction, so
   sending again gives the same answer and changes nothing. It keeps them for **30 days**. So the app never sends an entry that is older than that by
   itself: it asks the user to look whether it is there already (M8).
5. **When two people changed the same thing:** repayments never fight, because each is a new row; the same amount on the same
   day asks the owner (F49). For details of a person, the server refuses an old version and the user chooses.
6. **"Sent" shows only after the server said so.** Before that it says "Waiting", with the number that is waiting.

## Protecting what is on the phone

- NINs, names, phone numbers and photos in the copy are encrypted (AES-GCM, the browser's own Web Crypto). The key is made by
  the server for that phone and session, and can't be taken out of the browser by a script.
- Signing out, five wrong PINs, or the server saying that the session ended, deletes the key and the copy. With something still
  waiting, the app warns first.
- ID copies are never kept. One taken without internet is encrypted, sent when possible, then deleted.
- Honest limit: someone who holds an unlocked phone with the app open can see what its user can see. The PIN and the short list
  make that smaller; nothing makes it zero.

## Known traps

- iPhones clear a website's saved data after 7 days without use, unless the app was added to the home screen. So the app asks to
  be installed before it lets someone work without internet on an iPhone, and never keeps anything only on the phone longer
  than it must.
- A new version must be able to send the queue of the old one. A test keeps a queue from the last release and sends it.
- The phone's clock can be wrong. The server keeps its own time next to the phone's, and warns when they are far apart.
