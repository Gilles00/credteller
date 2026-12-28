// Makes a password for credteller_api without Supabase ever seeing it, once for each environment: `pnpm db:role-password`.
// In a terminal it prints the password. For an agent it puts it in a file that Git ignores, to hand on through a pipe. The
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
  if (!process.stdout.isTTY) {
    const file = '.env.role-password';
    writeFileSync(file, password, { mode: 0o600 });
    console.log(`The password is in ${file}. Don't print it; delete the file when Vercel has it.\n${statement}`);
  } else {
    console.log(`
1. The password. Save it in your password manager; it isn't shown again:

   ${password}

2. Run this in the SQL editor of the Supabase project you are setting up:

   ${statement}

3. Clear this terminal when both are done (Cmd+K).
`);
  }
}
