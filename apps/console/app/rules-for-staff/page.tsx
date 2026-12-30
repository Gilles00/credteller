import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Brand } from '@credteller/ui';

// A draft: Gordon hasn't read it yet (docs/delivery/work-items/m1/M1.4-staff-sign-in.md, Questions). Someone reads it before they
// have a password, so it asks for no session and holds nothing about anyone.
const RULES: readonly { title: string; rules: readonly string[] }[] = [
  {
    title: "Borrowers' private lives",
    rules: [
      "Open a borrower's record only when the borrower calls us, or when there is a dispute. Write down why.",
      'When a borrower calls, ask the two questions first. Say nothing about the record until both answers are right.',
      'CredTeller keeps a list of who opened a record, and when.',
      'Never look up your family, friends or neighbours, or yourself.',
      'Talk about a record only with the borrower, and with colleagues who need it for their work. Not at home, and not after you have left CredTeller.',
      "Don't take photos or screenshots of it, and don't send it on with WhatsApp or your own email.",
      'Never tell a lender anything about another lender, not even a name.',
    ],
  },
  {
    title: 'Money',
    rules: [
      'Never take money from a lender or a borrower, in cash or on your phone. Lenders pay inside CredTeller.',
      "Don't take gifts or favours from them.",
      "Don't check or decide anything for family, friends or people you do business with. Ask a colleague to do it.",
      "Are you a lender's sales rep? Then don't check or decide anything about that lender. Ask a colleague to do it.",
    ],
  },
  {
    title: 'Signing in',
    rules: [
      'Your password and your codes are only for you. Nobody at CredTeller ever asks for them.',
      'Choose a password that you use nowhere else.',
      "Never type a lender's password or code, also not when they ask you to.",
      'Lock your phone and your computer when you walk away.',
    ],
  },
  {
    title: 'Visits and calls',
    rules: [
      'Let a lender sign up by themselves. You can sit beside them, but they type and they agree.',
      "Write down what a lender needs, and never a borrower's name.",
      'Say what a plan costs and does as CredTeller shows it. Promise nothing else.',
    ],
  },
  {
    title: 'When something goes wrong',
    rules: [
      'Is your phone lost, does someone know your password, or did something go to the wrong person? Tell a Main admin at once, also when you are not sure.',
      'Did you see someone break these rules? Tell a Main admin that too.',
      'If you break these rules, CredTeller can stop your access.',
    ],
  },
];

export const metadata: Metadata = { title: 'Rules for staff · CredTeller' };

export default function Page(): ReactNode {
  return (
    <main className="min-h-dvh bg-surface-card px-4 py-6 text-text-primary lg:bg-surface-page lg:p-8">
      <Brand />
      <article className="flex flex-col gap-6 pt-6 lg:mx-auto lg:max-w-160 lg:rounded-xl lg:border lg:border-border-default lg:bg-surface-card lg:p-8 lg:shadow-2">
        <header className="flex flex-col gap-3">
          <h1 className="ct-heading-h2">Rules for staff</h1>
          <p className="ct-body-default text-text-secondary">
            For everyone who works for CredTeller, sales reps too. They protect borrowers, lenders and you.
          </p>
        </header>
        {RULES.map(({ title, rules }) => (
          <section key={title} className="flex flex-col gap-3">
            <h2 className="ct-heading-h4">{title}</h2>
            <ul className="ct-body-default flex list-disc flex-col gap-2 pl-5">
              {rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </section>
        ))}
      </article>
    </main>
  );
}
