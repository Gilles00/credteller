// Makes a password for credteller_api without Supabase ever seeing it, once for each environment: `pnpm db:role-password`.
// It puts the password in a file that Git ignores, never in the terminal or a log, to hand on through a pipe. The
// statement for Supabase holds only a one-way check value, so no log, history or chat keeps the password.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const b64 = (bytes) => bytes.toString('base64');

/** What Postgres stores for a password (RFC 7677): enough to check it, not enough to find it. */
export function scramVerifier(password, salt = randomBytes(16), rounds = 4096) {
  const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
  const hmac = (text) => createHmac('sha256', salted).update(text).digest();
  const stored = createHash('sha256').update(hmac('Client Key')).digest();
  return `SCRAM-SHA-256$${rounds}:${b64(salt)}$${b64(stored)}:${b64(hmac('Server Key'))}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const password = randomBytes(30).toString('base64url');
  const statement = `alter role credteller_api with password '${scramVerifier(password)}';`;
  const file = '.env.role-password';
  try {
    writeFileSync(file, password, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') {
      console.error(`${file} is already there. Move it away first: it may hold a password from before.`);
      process.exit(1);
    }
    throw error;
  }
  console.log(`
1. The password is in ${file}, which Git ignores. Open it in your editor, not with cat: that would leave it in the terminal.
   Use it only to paste into Vercel's Sensitive field, never in a chat or a log. Delete the file when Vercel has it: rm ${file}

2. Run this in the SQL editor of the Supabase project you are setting up:

   ${statement}
`);
}
