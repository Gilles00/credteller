// The words for what goes wrong, by the API's code: the one place where the apps get them. They are Figma's, from the flow
// "Empty, loading and error screens", steps 5 to 8. The work item M0.11 names the ones that aren't drawn.
import type { FailureCode } from '@credteller/api-client';

export interface Words {
  readonly title: string;
  /** One line of plain words. */
  readonly text: string;
}

const OUR_SIDE: Words = { title: 'Something went wrong on our side', text: 'Try again in a few minutes.' };

const WORDS: Readonly<Record<FailureCode, Words>> = {
  NO_ANSWER: { title: "CredTeller didn't answer", text: 'Check your internet.' },
  NOT_SIGNED_IN: { title: 'You were signed out', text: 'Sign in again to go on.' },
  NOT_ALLOWED: { title: "You can't open this", text: 'Ask the person who gave you access if you need it.' },
  NOT_FOUND: { title: "We couldn't find this", text: 'Check the address, or go back and open it again.' },
  VALIDATION_FAILED: { title: 'Something needs a change', text: 'Check what you typed and try again.' },
  CONFLICT: { title: 'This was changed a moment ago', text: 'Open it again to see how it is now.' },
  TOO_LARGE: { title: 'This is too large to send', text: 'Make it smaller and try again.' },
  TOO_MANY_REQUESTS: { title: 'That was too soon', text: 'Wait a little and try again.' },
  LOCKED: { title: 'Too many wrong tries', text: 'Wait a quarter of an hour and try again.' },
  WRONG_PASSWORD: { title: 'That email or password is wrong', text: 'Check them and try again.' },
  WRONG_CODE: { title: 'That code is wrong', text: 'Check the email and try again.' },
  WRONG_APP_CODE: {
    title: 'That code is wrong',
    text: 'Type the one that the app shows now, or one that you wrote down.',
  },
  WRONG_OWN_PASSWORD: { title: 'That password is wrong', text: 'Check it and try again.' },
  CODE_ENDED: { title: 'That code has ended', text: 'Ask for a new one, and use it in this browser.' },
  INVITATION_ENDED: {
    title: "This invitation doesn't work any more",
    text: "Do you have a password already? Then sign in. If that doesn't work, tap “Forgot your password?” there, or ask the person who invited you for a new invitation.",
  },
  LEAKED_PASSWORD: { title: 'This password is known from a leak', text: 'Choose another one.' },
  NOT_CONFIRMED: { title: 'Is it still you?', text: 'Show it once more to go on.' },
  NO_USERS_LEFT: { title: "You've used all your users", text: 'Make room for one more first.' },
  EMAIL_IN_USE: { title: 'Someone here has this email already', text: 'Each person needs their own.' },
  ROLE_NAME_IN_USE: { title: 'There is a role with this name already', text: 'Choose another name.' },
  ROLE_IN_USE: { title: 'Someone still has this role', text: 'Give them another role first.' },
  TOO_MANY_ROLES: { title: 'You have as many roles as you can make', text: 'Take one away that nobody has.' },
  UNAVAILABLE: OUR_SIDE,
  INTERNAL: OUR_SIDE,
  // The app asked in a wrong way. The person can't repair that, and did nothing wrong.
  BAD_REQUEST: OUR_SIDE,
  METHOD_NOT_ALLOWED: OUR_SIDE,
};

/** Always words, also for a code that this app doesn't know. */
export function wordsFor(code: string | undefined): Words {
  return code !== undefined && Object.hasOwn(WORDS, code) ? WORDS[code as FailureCode] : OUR_SIDE;
}
