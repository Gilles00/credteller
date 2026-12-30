import { api, type Kind } from '@credteller/account';

/** As Figma writes it: the first letters, and where the email goes. */
function masked(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, Math.max(1, Math.min(3, at - 1)))}•••${email.slice(at)}`;
}

/** How CredTeller's staff get in: the calls, and the words of Figma, Admin 60 to 60b and Sales rep 13 to 13b. */
export const STAFF: Kind = {
  calls: {
    signIn: (email, password) => api('staffSignIn', { body: { email, password } }),
    code: (code) => api('staffSignInCode', { body: { code } }),
    link: (proof) => api('staffSignInLink', { body: { proof } }),
    forgotPassword: (email) => api('staffForgotPassword', { body: { email } }),
    newPassword: (password, ticket) => api('staffNewPassword', { body: { password, ...(ticket ? { ticket } : {}) } }),
    forget: () => api('staffSignInForget'),
  },
  shortestPassword: 12,
  emailLabel: 'Email',
  signIn: {
    title: 'CredTeller staff',
    text: 'For CredTeller staff and sales reps only.',
    needsPassword: true,
  },
  code: {
    title: 'Enter your code',
    label: 'Code',
    sentTo: (email) => `We sent a 6-digit code to ${masked(email)}. You can also tap the link in the email.`,
    note: 'The code works once, for 15 minutes. Never give it to anyone, not even to someone from CredTeller.',
  },
};
