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
4. Look in the audit log for what was done since the phone was lost. The line of this step is there too, with their own name on it.
5. Make someone else a main admin as well.

If they forgot the password too, they choose a new one first, with "Forgot your password?" on the sign-in page.
