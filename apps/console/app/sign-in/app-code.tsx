'use client';

import { ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { TroubleBanner, api, troubleOf, type StepProps, type Trouble } from '@credteller/account';
import { wordsFor } from '@credteller/core/words';
import { AccountPage, Button, CODE_LENGTH, CodeField, Input, LINK, Note } from '@credteller/ui';

// Five groups of four (private.new_spare_codes).
const WRITTEN_LENGTH = 20;

export interface AppCodeProps extends StepProps {
  ticket: string | undefined;
}

/**
 * A main admin gets in with the code of their authenticator app, and never with an email alone. Figma, Admin 60b with "Use my
 * authenticator app instead". For a lost phone one of the codes works that they wrote down.
 */
export function AppCode({ ticket, goOn, onRestart, onBack, oneAtATime: [busy, run] }: AppCodeProps): ReactNode {
  const [writtenDown, setWrittenDown] = useState(false);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  const typed = (text: string): void => {
    setCode(text);
    setWrong(undefined);
  };

  const send = (): void => {
    const bare = code.replaceAll(/[ -]/g, '');
    // Half a one would count as a wrong try.
    if (bare.length < (writtenDown ? WRITTEN_LENGTH : CODE_LENGTH)) {
      setWrong(writtenDown ? 'Type the whole code: 5 groups of 4.' : `Type all ${String(CODE_LENGTH)} digits.`);
      return;
    }
    run(async () => {
      setWrong(undefined);
      setTrouble(undefined);
      const answer = await api('staffSignInApp', { body: { code: bare, ...(ticket === undefined ? {} : { ticket }) } });
      if (answer.ok) return goOn({ next: answer.data.next, businesses: [] });
      const { title, text } = wordsFor(answer.code);
      if (answer.code === 'CODE_ENDED') onRestart(troubleOf(answer));
      else if (answer.code === 'WRONG_APP_CODE') setWrong(`${title}. ${text}`);
      else setTrouble(troubleOf(answer));
      return undefined;
    });
  };

  return (
    <AccountPage
      title="Enter your code"
      back={{ label: 'Change email', onBack }}
      action={
        <Button type="submit" loading={busy}>
          Sign in
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <p className="ct-body-default text-text-secondary">
        {writtenDown
          ? 'Type one of the codes that you wrote down when you set up the app. Each works once.'
          : 'Open your authenticator app, and type the 6-digit code that it shows for CredTeller.'}
      </p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {writtenDown ? (
        <Input
          label="Code that you wrote down"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          maxLength={40}
          readOnly={busy}
          value={code}
          onChange={(event) => {
            typed(event.target.value);
          }}
          error={wrong}
        />
      ) : (
        <CodeField label="Code from your authenticator app" autoFocus value={code} onChange={typed} error={wrong} />
      )}
      <div className="flex">
        <button
          type="button"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            typed('');
            setWrittenDown(!writtenDown);
          }}
          className={LINK}
        >
          {writtenDown ? 'Use my authenticator app instead' : 'I lost my phone'}
        </button>
      </div>
      <Note icon={ShieldCheck}>Never give this code to anyone, not even to someone from CredTeller.</Note>
    </AccountPage>
  );
}
