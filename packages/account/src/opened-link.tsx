'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { AccountPage, Banner, Button, Link, buttonClasses } from '@credteller/ui';

import { AfterCode, type AfterCodeProps } from './after-code.tsx';
import { TroubleBanner, troubleOf, type Trouble } from './trouble.tsx';
import { useOneAtATime } from './waiting.ts';

/**
 * The link in the email with a code. What proves it stands after the #, which a browser never sends, and goes to the API only
 * after a tap: a program that looks into emails opens links too, and must not use it up. Not drawn in Figma: the nearest is
 * Lender sign-up 2c.
 */
export function OpenedLink({ kind, ownStep }: Pick<AfterCodeProps, 'kind' | 'ownStep'>): ReactNode {
  const router = useRouter();
  const [trouble, setTrouble] = useState<Trouble>();
  const oneAtATime = useOneAtATime();
  const [busy, run] = oneAtATime;
  // The link did work, and then the next step took too long.
  const [late, setLate] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const ended = trouble?.code === 'CODE_ENDED';
  const restart = (problem?: Trouble): void => {
    setTrouble(problem);
    if (problem) {
      setLate(true);
      return;
    }
    setLeaving(true);
  };
  useEffect(() => {
    if (leaving && !busy) router.push('/sign-in'); // Once the step has ended, which takes the cookie of this one.
  }, [leaving, busy, router]);
  // A newer link, opened in the same tab, changes only what stands after the #.
  useEffect(() => {
    const another = (): void => {
      setTrouble(undefined);
      setLate(false);
    };
    window.addEventListener('hashchange', another);
    return () => {
      window.removeEventListener('hashchange', another);
    };
  }, []);
  return (
    <AfterCode kind={kind} to="/" onRestart={restart} oneAtATime={oneAtATime} ownStep={ownStep}>
      {(goOn) => (
        <AccountPage
          title="Continue to CredTeller"
          action={
            ended ? (
              <Link href="/sign-in" className={buttonClasses('primary', 'default')}>
                Sign in
              </Link>
            ) : (
              <Button type="submit" loading={busy || leaving}>
                Continue
              </Button>
            )
          }
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              const answer = await kind.calls.link(window.location.hash.slice(1));
              if (answer.ok) return goOn(answer.data);
              // Nobody types a link, so half a one is as good as none.
              setTrouble(troubleOf(answer.fields.proof ? { ...answer, code: 'CODE_ENDED' } : answer));
              return undefined;
            });
          }}
        >
          {ended ? null : (
            <p className="ct-body-default text-text-secondary">You opened the link, so there is no code to type.</p>
          )}
          {ended && !late ? (
            <Banner tone="error" title="That link doesn't work">
              It works once, for 15 minutes, and only in the browser where you asked for it. You can type the code there
              too.
            </Banner>
          ) : trouble ? (
            <TroubleBanner trouble={trouble} />
          ) : null}
        </AccountPage>
      )}
    </AfterCode>
  );
}
