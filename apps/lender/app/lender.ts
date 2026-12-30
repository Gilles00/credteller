import { api, type Kind } from '@credteller/account';

/** How a lender's users get in: the calls, and the words of Figma, Lender sign-up 15 to 19. */
export const LENDER: Kind = {
  calls: {
    signIn: (email, password) => api('signIn', { body: { email, ...(password === '' ? {} : { password }) } }),
    code: (code) => api('signInCode', { body: { code } }),
    link: (proof) => api('signInLink', { body: { proof } }),
    forgotPassword: (email) => api('forgotPassword', { body: { email } }),
    newPassword: (password, ticket) => api('newPassword', { body: { password, ...(ticket ? { ticket } : {}) } }),
    forget: () => api('signInForget'),
  },
  shortestPassword: 8,
  emailLabel: 'Your email',
  signIn: {
    title: 'Sign in to CredTeller',
    text: 'Use your email.',
    needsPassword: false,
    note: 'Owners enter their password, then a code. Other users only need the code.',
  },
  code: {
    title: 'Enter your sign-in code',
    label: 'The 6-digit code from the email',
    sentTo: (email) => `Enter the 6-digit code we sent to ${email}, or tap the link in the email.`,
    note: "The code and the link work once, for 15 minutes. Can't find it? Check your spam folder.",
    // The page for it, Figma 20, comes with M1.9.
    lost: 'Call CredTeller. We help you to get back in.',
  },
  whoHasPassword: 'Only owners have a password. Other users sign in with a code.',
};
