# When something goes wrong

What to do by hand, step by step, for whoever keeps CredTeller running.

## The only main admin lost the phone and the written-down codes

Nobody can sign in as a main admin then, and nobody in the console can help. With two main admins this doesn't happen: the other one opens **Users**, the person, and takes the app away.

1. Be sure that it is them. Call them on the number that you know, or see them. Never do this for an email or a message alone: whoever reads their email would get in with it.
2. Open the project of that environment in [Supabase](https://supabase.com/dashboard), **SQL Editor**, and run this with their address and the reason:

   ```sql
   select private.app_is_lost('name@example.com', 'Lost the phone and the codes. Called on the number we know.');
   ```

   `true`: it is done. `false`: no active main admin with an app has this address, and nothing changed.
3. They are signed out everywhere and get an email. They sign in with their password and a code by email, scan the picture with the new phone, and write down the eight codes.
4. Look at what was done in their name since the phone was lost. The line of step 2 is there too, with their own name on it.

   ```sql
   select at, action, about_id, ip, reason from audit.entry
   where staff_user_id = (select id from app.staff_user where email = 'name@example.com')
   order by at desc limit 200;
   ```

5. Make someone else a main admin as well.

## A main admin lost the phone and has no password that works

They forgot it, or they chose a new one and didn't sign in with the app since: that one stops together with the app. Until they have an app again, they can't choose another with a code by email, because whoever reads their
email would get in with that alone. So also with two main admins, this is done by hand.

1. Be sure that it is them, as above. Ask who else can read their email. If anyone can, they change the password of their email first.
2. Take the app away as above, or on the page of that person. Then run:

   ```sql
   select private.may_choose_password('name@example.com', 'Forgot the password too. Called on the number we know.');
   ```

   `true`: they have an hour. `false`: they have an app, or the address is wrong.
3. Stay on the phone with them until they are in. They choose a password with "Forgot your password?" on the sign-in page, scan the picture with the new phone, and write down the eight codes. If a code comes that they
   didn't ask for, stop: somebody else is trying. Turn off their access on their page, or take the app away again.
