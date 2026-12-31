# Signing in

**Everyone with an account signs in with an email address (D83). CredTeller has its own sign-in for that, inside Django (D79).** No code goes
by SMS. Supabase keeps the database, the files and the queue, but its sign-in service is not used. With email only, it would have been
possible. Django is still the better place:

| CredTeller needs (from the specification) | Supabase Auth | In Django |
|---|---|---|
| Five wrong codes lock that person for 15 minutes (D16) | [Counts tries by internet address](https://supabase.com/docs/guides/auth/rate-limits), not by person | A counter on the account |
| A user who is turned off, or whose role changed, is out on the next tap (R18) | A sign-in stays good until its token ends, an hour by default | Read fresh on each request |
| Lenders out after 12 hours without use, staff after 30 minutes | [Only on the paid plan](https://supabase.com/docs/guides/auth/sessions), and one setting for everyone | Ours to choose, at no cost |
| Passwords known from a leak are refused | [Only on the paid plan](https://supabase.com/docs/guides/auth/password-security) | One small call |
| Lenders' users, staff and borrowers are kept apart | One list for the whole project | Three tables |
| It can move to another hosting (D85) | One more service to replace | Moves with the database |

An email company is needed either way: Supabase's own sender [writes only to members of our team](https://supabase.com/docs/guides/auth/testing-auth-flows).

Nothing here is new cryptography. Passwords use Django's own hashers with Argon2id, random values come from Python's `secrets`,
and authenticator codes follow the standard (RFC 6238).

## Sessions

- After sign-in the server makes a random 256-bit token. The browser keeps it in a cookie; the database keeps only its hash.
- The cookie is `__Host-ct`, `Secure`, `HttpOnly` and `SameSite=Lax`, so page code can't read it and it belongs to one app.
  The server looks for that exact name, and not with `request.COOKIES`, which changes names. Two of them are nobody's.
- Each request reads the session, the user, the role and the plan **fresh**. Turning a user off, or changing a role, works on
  their next tap.
- A new token is made at sign-in, and after the second step. The old one of that browser stops right after it. A lender's user whose role changes needs no new token: it is read again for the
  next request.
- A request first holds on to its session (`private.hold_session`), and then does its work, in one transaction. So a sign-out or a turning off either waits
  until that work is done, or stops it. Requests that come later queue behind it. Waiting longer than 5 seconds, it fails and changes nothing, and can be
  tried again. A request that already started finishes with the role it started with.
- What ends sessions takes the lock `private.sessions_lock` of that person alone, before it touches any of their rows, and doesn't call `hold_session`. Only
  `private.end_old_session` doesn't: it takes out one row, by its token.
- Unused for 12 hours (lenders) or 30 minutes (staff): signed out. After 30 days, always. When it was last used is written down once a minute at most.
- One function starts every session: `private.start_session`. It holds the row of the person, so that turning them off waits for it, and then ends it too.
- One function answers whose token it is and what they may do: `private.who_is_it`. Turning someone off deletes their sessions in the same transaction, and so
  does turning them on again. None comes back.
- The list of phones (F57) is this table. Signing one out deletes its row.
- Release 2: the Flutter app sends the same kind of token in the `Authorization` header and keeps it in the phone's safe
  storage.

## Requests from other sites

A request that changes something must have `Sec-Fetch-Site: same-origin`, or an `Origin` that is the app itself, and be JSON. `Sec-Fetch-Site` doesn't say which app it is, so an `Origin` that is another app of ours in `APP_ORIGINS` is refused next to it. An address that isn't in there, such as that of a preview, counts as the app itself: `same-origin` says that the page and the API have the same one.
Together with `SameSite` this replaces Django's form token. A browser that sends neither header is refused. This is looked at before anything else
(`credteller/core/origin.py`), for every endpoint. One that has to take a change from elsewhere says in `from_anywhere` why that does no harm.

## Codes and links

- The endpoints are in the contract: `/sign-in`, `/sign-in/code`, `/sign-in/link`, `/sign-in/business`, `/forgot-password` and `/new-password`, and the same below `/staff`, except for the business.
  Each answer says what comes `next`. The code is in `credteller/accounts/sign_in.py`.
- Who asks gets a cookie for that browser, `__Host-ct-in`, with the same protection as that of the session. The database keeps its hash. Without it no code and no link works.
- Each step is a transaction of its own: a try is saved before anyone looks whether it is right, and nobody holds a connection while a password is hashed.
- A right code or password opens the next step, a new password, the choice of a business or the authenticator app, only for the page where it was typed. The answer gives that page a `ticket`, which it keeps in its
  memory and has to give back (`credteller/accounts/ticket.py`). So the next one at a shared computer can't go on from there, however the page was left. "Change email" also ends the step
  (`/sign-in/forget`), and it ends by itself 15 minutes after the code or the password.
- 6 digits, stored nowhere: the API works them out from a random id, with a key that isn't in the database (`credteller/messages/codes.py`). One use, 15 minutes, a new one after 45
  seconds, and it only works in the browser that asked for it.
- 5 wrong tries lock that account for 15 minutes, counted in the database, so that many computers at once don't help. The count
  goes up **before** the code is compared. A right password is taken back in a transaction of its own (`private.password_was_right`), before anything else can fail. Codes, passwords and the authenticator app share one count (`private.sign_in_try`). A right one leaves the count
  as if it never was, and nothing else does: not even getting in. So who knows a password can't try codes for ever, and a stranger who counts along can't see
  that an address let someone in. It starts again after 15 minutes without a try.
- The page answers with the same words and in the same time whether the email or the NIN is known or not (R25). So everything also happens for an address that
  nobody has: the count, the lock, the challenge (`private.login_challenge`), the message and its piece of work. That message goes to `nobody@credteller.invalid`:
  `private.message_to_send` stops it, it doesn't count for the day, and what was typed is not kept.
- A code can only be right when its email went out. So nobody can guess at codes without using up the emails that one address and one day may have.
- Limits also count for each internet address, for each email address, and for the whole system in one day. One internet address can ask
  for 45 codes in a day, a quarter of what we can send, and for 45 more by who typed a right password. This stops someone from filling a person's inbox, and from using up
  the day's emails alone. We hear it when half of them are gone. Everything that is asked counts, and not only what is sent, because otherwise the count would tell who is known.
- The request for an email address is taken back once someone gets in with it. Who asked and didn't get in yet, or typed something wrong, stays in the count for an hour.
  That shows that somebody asked, and not whether anybody has the address.
- Links in emails need one tap on **Continue**, so that a mail scanner that opens the link doesn't use it up.

## Invitations

Lenders' users and staff join by a link in an email (D69). It works once, for 3 days.
`private.user_invitation` holds the ones that wait, at most one for each person: a new one takes the place of the old one. When the person's
`status` or address changes, theirs is gone, and doesn't come back.

- The link is worked out from the id of that row, as for a code. So nothing in the database opens it, and a database function can send one by itself.
- `private.send_invitation` is the only way to send one, for a function that has checked who asks. No role of the API can run it.
- The page of the link (`apps/console/app/join`) shows at once whom it is for (`/staff/invitation`): looking uses nothing up. The code is in `credteller/accounts/invitations.py`, which looks at the proof in the link before it
  looks for the invitation.
- **Staff** choose a password with it (`/staff/join`), and then sign in like everyone else. The link itself signs nobody in, so whoever it was passed on to doesn't get in: the
  code goes to the address of the person who was invited. That person gets their account back with "Forgot your password?", which ends the other password.
- **Lenders' users** are invited by the owner, who is asked again first: `private.invite_user`, `private.invite_again` and `private.cancel_invitation`. Each holds the row of the lender or of the
  person, so that of two at the same moment one gets the last place. Whatever else takes a place, or makes fewer of them, has to hold the row of the lender first. An invitation counts as a place
  (`private.places_of`). Cancelling takes the person's row away: they never got in, and the record keeps who it was.
- They join with the link and then a code to the same address (`private.start_join`). The code is one of signing in, with the same tries, lock and browser: `private.login_challenge` with the purpose
  `join`. When it is right they are a user, and signed in (`private.join_lender`). A link that was sent again, cancelled or too old meanwhile joins nobody, also with a right code.
- When the email company says that an invitation didn't arrive, the owner gets an email about it. When we didn't send it ourselves, the list says only that, and not why.
- Invitations, codes for joining and codes for signing in each have a count of their own for one address (`private.counted_as`), and invitations one for each lender. So nobody uses up the codes
  of someone who works elsewhere, or sees that they do. Emails that only tell something have a count too. An invitation that was replaced or cancelled while it still waited isn't sent;
  one that a worker has in hand may still leave, and counts. The record of an invitation doesn't have the phone number, on purpose: `private.message` and the record outlive the person's row.
- **The first main admin** has nobody who can invite them. Who keeps the database runs `private.invite_first_main_admin(name, email)`. It refuses as soon as a main admin has
  joined, also when that one is turned off.

## Changing a user

For the owner only, who is asked again first. Nobody changes the owner's row this way, so nobody changes their own role or turns themselves off.

- `private.change_user` gives another role or other branches. It ends no session: the next request reads both again.
  Who works at all branches and gets that same list keeps all of them, also one that comes later. Who is off can be changed too, and stays off.
- `private.turn_off_user` turns access off. It takes `private.sessions_lock` of that person and then their row, and so does `private.set_new_password`. The other way round, the two
  could wait for each other. Who is invited is cancelled instead, and never turned off.
- `private.turn_on_user` turns it on again, with the role and branches of before. It holds the row of the lender first, as an invitation does, because it takes a place.
  They sign in from the beginning: what was half done before is over.
- `private.sign_out_phone` ends one session of a user. Not one of the owner's own: a request shares the lock on those, and can't want it alone.
- `private.my_user` and `private.phones_of` are what the page of a user shows. `private.session.device` says what someone signed in with, like "Chrome on Android": the
  API picks it from a short list of its own (`credteller/core/device.py`), and what the browser says of itself is never kept.

## Roles of a lender

For the owner only, who is asked again first. The owner has no role in the table, so nobody can change it, and "Users and roles" is no feature that a role can have.

- `private.save_role` makes a role, or changes one. A ready-made role is the same for every lender, so the first change makes a copy for this lender
  (`app.role.made_from`) and gives it to everyone there who had the ready-made one, also who is off. The ready-made one is hidden for that lender while there is a copy.
  Who has 50 of their own makes no new one, and can still change the ready-made ones.
- A role only gets features of the plan (`private.features_of`, which M7 changes together with `in_the_plan` in
  `credteller/core/access.py`). What the plan lost keeps its level and doesn't work: each request looks at the plan too.
- `private.take_role_away` takes away one of the lender's own, when nobody has it. Who is off counts too, because they have it again when they are turned on. After
  a copy, the ready-made role is there again. Its name is never free for another role.
- Whoever gives, copies or takes away a role holds the row of the lender first. Otherwise someone could get a role at the moment that it goes.

## Staff

For a main admin only, who is asked again first. A lender's owner has none of these functions, and staff have no row in a lender's tables, so they never count in a plan.

- Every change begins with `private.hold_staff`: one at a time for all of CredTeller. The second one doesn't wait, and hears that someone else is busy (`busy`). Two main
  admins who turn each other off each hold on to their own session, so waiting would be waiting in a circle. **Whatever else lets staff end the sessions of other staff has to
  begin with it too.**
- Nobody changes their own row, and who asks is still a main admin once they have that lock. So one always stays.
- `private.invite_staff`, `private.invite_staff_again` and `private.cancel_staff_invitation` are as for a lender's users. When an invitation came back, the main admin who sent it gets an email.
- `private.change_staff_role`, `private.turn_off_staff` and `private.turn_on_staff` need a reason, for the record. The person gets an email that doesn't say why. The first two sign them out
  everywhere: a trigger
  on `status` and `role_id` does it, whoever changes them. Who is turned on has the role, the password and the app of before, and signs in from the beginning.
- `private.save_staff_role` makes and changes a role, and `private.take_staff_role_away` takes one away that a main admin made and nobody has. A change works on the next request of
  everyone who has the role, needs a reason and the version of the role that the page showed (`changed_since` when someone else changed it), and sends each of them at most one email an hour. Nobody changes the role of a main admin, and no role made here can become one.
- When a main admin lost the phone and the written-down codes, another main admin takes the app away (`private.take_app_away`), with a reason. The codes, every session and what was half done
  go with it. Then only the password with a code by email lets them in, and they set up an app before anything else, as the first time. Until they have, a forgotten password can't be changed (`private.app_gone`), and a password that was never used with the app goes with it: whoever only reads their email would get in with that.
  `private.may_choose_password` gives them an hour for a new one. Call someone before you make them a main admin again, too. `private.other_phone` does the same for oneself, after
  asking again, and `private.my_new_codes` makes eight new codes. `private.saw_my_codes` says that they have them on paper, with one of them to show which, and until then the console asks for it, because the answer with the codes can get lost. When there is nobody else: [the runbook](../delivery/runbook.md).
- The endpoints are below `/staff/users`, `/staff/roles` and `/staff/me/app`, and the code is in `credteller/accounts/staff.py`, `staff_roles.py` and `staff_app.py`. `busy` is CONFLICT there, and trying again helps.
- `app.staff_role.ready_made` says which of the seven ready-made roles it is, also when it has another name.

## The second step

| Who | First | Second |
|---|---|---|
| Lender's user | Email | Code by email |
| Owner | Email and password | Code by email |
| Staff, sales rep | Email and password | Code by email |
| Main admin | Email and password | Authenticator app |
| Borrower | NIN | Code by email, or by SMS to the trusted number (R25) when there is no email. Q46 decides whether that SMS stays |

Asked again, even when signed in, before: showing a NIN, changing the email, new API keys, users and roles, taking the
records out, closing the account, and an admin's change of prices or free access.

**The authenticator app** (RFC 6238: six digits, a new one every 30 seconds, one step early or late is fine). `private.authenticator` says who has one, and its
secret is in Supabase's vault. It leaves the database to be scanned, and never again once a code proved it. The database checks each code itself (`private.try_app`). A code works once.

- A main admin without an app gets in with a code by email that once, and sets the app up before anything else. From then on email never lets them in alone.
- The page draws the picture itself (`qr`), so the secret goes to nobody else. It stays in the memory of that page only, until the first right code.
- With the first right code they get 8 codes to write down, for a lost phone. Each has 80 bits and works once, and only its hash is kept (`private.spare_code`).
- Wrong ones count together with wrong passwords and codes.
- The endpoints: `/staff/sign-in/app/new` gives what the app scans, and `/staff/sign-in/app` takes a code.
- Staff whose role changes are signed out everywhere. So who becomes a main admin sets the app up before anything else.

**Asked again** means: the app for a main admin, the password for who has one, and a code by email for everyone else (`private.ask_again`, `private.try_again`,
`private.was_right_again`). It is good for 10 minutes, in that session only (`private.session.confirmed_at`), and signing in counts too. An endpoint looks once, before it does anything. Wrong ones have a count of
their own for each person, so a stranger who locks an email address doesn't stop who is signed in, and the other way round.
So have the emails: ten in an hour to sign in with, and ten to be asked again.

An endpoint for something important names those of its methods that are: `asks_again = frozenset({"post"})` (`credteller/core/views.py`). Who has to show it again hears NOT_CONFIRMED, asks `/confirm/start` what to type, sends that to
`/confirm`, and sends the first request again. For staff the same below `/staff`. The code is in `credteller/accounts/confirm.py`. One person gets at most 20 of these emails in a day, and one lender 45.

What someone types there may be a password. So only what can be a code of the app goes to the database, and everything else is compared in the API, as in signing in.

**Email is the only way in, so it is watched.** A second email company stands ready behind the same Python module, and CredTeller changes to it
when most codes of the last 10 minutes didn't arrive (R28). Main admins don't depend on email. An owner who can't open their email any more
is let back in by two staff members (F57).

Passwords: at least 8 characters for owners and 12 for staff, with a letter and a number, and never one that is known from a leak. Only the first five
characters of its hash are sent to the leak service (Have I Been Pwned), so the password can't be known from it. When that service doesn't answer, no new password is set, and
it can be tried again; signing in never needs it. Each hash takes 46 MB and about a tenth of a second, and at most four are made at once in one server. They are in `private.password`, and not in the table of the users,
where a later right to read could show them. One email address has one password, also when it owns two businesses. A new one signs that address out everywhere, with whoever is getting in at that moment, and
an old one that was still being compared is worth nothing.

## The PIN

It hides the screen after 5 minutes (F57). It is not a second password: it is checked on the phone, 5 wrong tries sign the user
out, and what is saved on the phone is encrypted ([offline.md](offline.md)).
