// What a new password must have (Figma, Lender sign-up 3 and 19). The API decides, with the same three rules and words
// (apps/api/credteller/accounts/passwords.py), and also refuses one that is known from a leak.

export interface PasswordRule {
  words: string;
  met: boolean;
}

export function passwordRules(password: string, shortest = 8): PasswordRule[] {
  // The same letters are the same password, whatever keyboard wrote them. One sign can stand for a whole sentence, and stays
  // one sign.
  const plain = password.normalize('NFKC');
  const length = Math.min(Array.from(plain).length, Array.from(password).length);
  return [
    { words: `At least ${String(shortest)} characters`, met: length >= shortest },
    { words: 'At least one number', met: /\p{Nd}/u.test(plain) },
    { words: 'At least one letter', met: /\p{L}/u.test(plain) },
  ];
}

/** What is still missing, as sentences. Nothing when the password is good enough to send. */
export function missingIn(password: string, shortest?: number): string {
  return passwordRules(password, shortest)
    .filter(({ met }) => !met)
    .map(({ words }) => `${words}.`)
    .join(' ');
}
