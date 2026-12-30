import type { Answer, NextStep } from '@credteller/api-client';

/** Who gets in with these pages. Each app has its own, so that none of them carries the pages or the words of another. */
export interface Kind {
  calls: {
    code: (code: string) => Promise<Answer<NextStep>>;
    link: (proof: string) => Promise<Answer<NextStep>>;
    forgotPassword: (email: string) => Promise<Answer<NextStep>>;
    newPassword: (password: string, ticket: string | undefined) => Promise<Answer<NextStep>>;
  };
  /** How many characters a password has at least. The API decides. */
  shortestPassword: number;
  emailLabel: string;
  /** The page of the code from the email. */
  code: {
    label: string;
    sentTo: (email: string) => string;
    note: string;
    /** For who can't get their codes. */
    lost?: string;
  };
  /** Under the field of a forgotten password. */
  whoHasPassword?: string;
}
