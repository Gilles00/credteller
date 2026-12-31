// What became of an invitation by email: the same for a lender's users and for CredTeller's staff.
import type { User } from '@credteller/api-client';
import type { TagTone } from '@credteller/ui';

export type Invitation = NonNullable<User['invitation']>;

const BACK: Readonly<Record<string, string>> = {
  no_such_address: 'No such address',
  bounced: 'The mailbox refused it',
};

/** For the row "What happened". */
export function whatHappened({ delivery, reason }: Pick<Invitation, 'delivery' | 'reason'>): string {
  switch (delivery) {
    case 'waiting':
      return 'On its way';
    case 'sent':
      return 'Sent';
    case 'arrived':
      return 'Arrived';
    case 'ended':
      return 'The 3 days are over';
    case 'not_sent':
      return "We couldn't send it";
    default:
      return (reason !== null && Object.hasOwn(BACK, reason) ? BACK[reason] : undefined) ?? 'It came back';
  }
}

export interface Status {
  tone: TagTone;
  label: string;
  /** For a phone, what is worth a word more. */
  more?: string;
}

/** The tag of someone who is invited. */
export function invitedStatus(invitation: Invitation | null): Status {
  if (invitation === null) return { tone: 'info', label: 'Invited' };
  switch (invitation.delivery) {
    case 'did_not_arrive':
      return { tone: 'error', label: 'Did not arrive', more: whatHappened(invitation).toLowerCase() };
    case 'not_sent':
      return { tone: 'error', label: 'Not sent' };
    case 'ended':
      return { tone: 'warning', label: 'Invited', more: 'the link has ended' };
    case 'waiting':
      return { tone: 'info', label: 'Invited', more: 'email on its way' };
    default:
      return { tone: 'info', label: 'Invited', more: 'email sent' };
  }
}
