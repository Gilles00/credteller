'use client';

import encodeQR from 'qr';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

import { TroubleBanner, api, troubleOf, useRead, type StepProps, type Trouble } from '@credteller/account';
import { AccountPage, Button, CODE_LENGTH, Checkbox, CodeField, LINK, Loading, Note } from '@credteller/ui';

type Ticket = string | undefined;

const MAY_WORK = {
  title: 'Your app may be set up already',
  text: 'Sign in again. If we then ask for a code from your app, it works, but you have no codes for a lost phone yet.',
};

/**
 * A main admin sets up their authenticator app before anything else, once: the picture to scan, a code to prove it, and then
 * the codes for a lost phone. Not drawn in Figma: the pattern of Admin 60b.
 */
export function SetUpApp({ ticket, ...step }: StepProps & { ticket: Ticket }): ReactNode {
  const [codes, setCodes] = useState<readonly string[]>();
  if (codes) return <WriteDown codes={codes} {...step} />;
  return (
    <Prove
      ticket={ticket}
      onCodes={(those) => {
        // They are signed in, and see these only now. Nothing may take them away.
        step.onIn();
        setCodes(those);
      }}
      {...step}
    />
  );
}

/** The button that was tapped is gone. Without this a screen reader says nothing of the new page. */
function useSaidFirst(): RefObject<HTMLParagraphElement | null> {
  const first = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  return first;
}

const inFours = (text: string): string => text.match(/.{1,4}/g)?.join(' ') ?? text;

/** Dark on light, whatever colours the computer is set to: some apps can't read it the other way round. */
function Picture({ address }: { address: string }): ReactNode {
  const [size, dark] = useMemo(() => {
    const rows = encodeQR(address, 'raw', { ecc: 'medium', border: 4 });
    const squares = rows.flatMap((row, y) => row.map((on, x) => (on ? `M${String(x)} ${String(y)}h1v1h-1z` : '')));
    return [rows.length, squares.join('')];
  }, [address]);
  return (
    <svg
      role="img"
      aria-label="Picture to scan with your authenticator app"
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      shapeRendering="crispEdges"
      className="size-52 self-center bg-surface-card fill-current text-text-primary forced-color-adjust-none"
    >
      <path d={dark} />
    </svg>
  );
}

interface ProveProps extends StepProps {
  ticket: Ticket;
  onCodes: (codes: readonly string[]) => void;
}

function Prove({ ticket, onCodes, goOn, onRestart, onBack, oneAtATime: [busy, run] }: ProveProps): ReactNode {
  const given = ticket === undefined ? {} : { ticket };
  const { data, error, refetch } = useRead(
    ['new-app', ticket],
    (signal) => api('staffNewApp', { body: given, signal }),
    { keep: false, again: false }, // People go to their app and come back, and it stays the same.
  );
  const failure = data ? undefined : error?.failure;
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  // No answer came to a code. It can have been right, and then the step is over.
  const lost = useRef(false);
  const first = useSaidFirst();
  const ended = failure?.code === 'CODE_ENDED' ? failure : undefined;
  useEffect(() => {
    if (ended) onRestart(troubleOf(ended));
  });

  const send = (): void => {
    if (code.length < CODE_LENGTH) {
      setWrong(`Type all ${String(CODE_LENGTH)} digits.`);
      return;
    }
    run(async () => {
      setWrong(undefined);
      setTrouble(undefined);
      const answer = await api('staffSignInApp', { body: { code, ...given } });
      if (answer.ok) {
        const { next, write_down: codes } = answer.data;
        if (codes.length === 0) return goOn({ next, businesses: [] });
        onCodes(codes);
      } else if (answer.code === 'CODE_ENDED')
        onRestart({ ...troubleOf(answer), ...(lost.current ? { words: MAY_WORK } : {}) });
      // Not the usual words: they have written nothing down yet.
      else if (answer.code === 'WRONG_APP_CODE') setWrong('That code is wrong. Type the one that the app shows now.');
      else {
        lost.current ||= answer.code === 'NO_ANSWER';
        setTrouble(troubleOf(answer));
      }
      return undefined;
    });
  };

  return (
    <AccountPage
      title="Set up your authenticator app"
      back={{ label: 'Change email', onBack }}
      action={
        <Button type="submit" loading={busy || (!data && !failure)}>
          {failure ? 'Try again' : 'Go on'}
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        if (data) send();
        else if (failure) refetch();
      }}
    >
      <p ref={first} tabIndex={-1} className="ct-body-default text-text-secondary outline-none">
        A main admin signs in with a code from an app on their phone. You set it up once. Open an authenticator app,
        such as Google Authenticator, and scan this picture with it.
      </p>
      {failure ? <TroubleBanner trouble={troubleOf(failure)} /> : null}
      {data ? (
        <>
          <Picture address={data.address} />
          {/* A phone can't scan its own screen. */}
          <a href={data.address} className={`${LINK} self-center lg:hidden`}>
            My app is on this phone
          </a>
          <div className="flex flex-col gap-1">
            <p className="ct-body-default text-text-secondary">Can’t scan it? Type this key in the app:</p>
            {/* A browser that translates a page sends its words away. */}
            <p translate="no" className="ct-body-medium ct-tabular text-balance text-text-primary">
              {inFours(data.secret)}
            </p>
          </div>
          <p className="ct-body-default text-text-secondary">
            Then type the 6-digit code that the app shows for CredTeller.
          </p>
          {trouble ? <TroubleBanner trouble={trouble} /> : null}
          <CodeField
            label="Code from your authenticator app"
            value={code}
            onChange={(digits) => {
              setCode(digits);
              setWrong(undefined);
            }}
            error={wrong}
          />
          <Note icon={ShieldCheck}>
            Never show this picture or this key to anyone, not even to someone from CredTeller.
          </Note>
        </>
      ) : failure ? null : (
        <Loading rows={3} />
      )}
    </AccountPage>
  );
}

function WriteDown({ codes, goOn, oneAtATime: [busy, run] }: StepProps & { codes: readonly string[] }): ReactNode {
  const [written, setWritten] = useState(false);
  const [notWritten, setNotWritten] = useState(false);
  const first = useSaidFirst();
  const whyId = useId();
  const leaves = useRef(false);
  useEffect(() => {
    leaves.current = written;
  }, [written]);
  // Before the codes can be seen, so that no tap on Back comes first.
  useLayoutEffect(() => {
    // Only their hashes are kept, so nobody can show them again. The browser asks before it closes or loads anew, and the
    // way back leads here again: this page stands twice in its history. Who is quicker than that is asked by the browser,
    // because the pages before this one are loaded anew: their links to signing in are plain ones. Safari on an iPhone doesn't ask.
    const ask = (event: BeforeUnloadEvent): void => {
      if (!leaves.current) event.preventDefault();
    };
    const back = (): void => {
      if (leaves.current) return;
      window.history.pushState(null, '');
      setNotWritten(true);
    };
    window.history.pushState(null, '');
    window.addEventListener('beforeunload', ask);
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('beforeunload', ask);
      window.removeEventListener('popstate', back);
    };
  }, []);
  return (
    <AccountPage
      title="Write these codes down"
      action={
        <Button type="submit" loading={busy}>
          Go on
        </Button>
      }
      onSubmit={(event) => {
        event.preventDefault();
        setNotWritten(!written);
        if (written) run(() => Promise.resolve(goOn({ next: 'signed_in', businesses: [] })));
      }}
    >
      <p ref={first} tabIndex={-1} className="ct-body-default text-text-secondary outline-none">
        Your app works now. If you lose your phone, one of these codes gets you in instead. Each works once. We show
        them only now, so write them on paper and keep it in a safe place, away from your phone.
      </p>
      <ol
        translate="no"
        className="ct-body-medium ct-tabular flex flex-col gap-2 rounded-lg border border-border-default p-4 text-text-primary"
      >
        {codes.map((one) => (
          <li key={one}>{one}</li>
        ))}
      </ol>
      <div className="flex flex-col items-start">
        <Checkbox
          label="I have written them down"
          checked={written}
          disabled={busy}
          onChange={(event) => {
            setWritten(event.target.checked);
            setNotWritten(false);
          }}
          aria-invalid={notWritten || undefined}
          {...(notWritten ? { 'aria-describedby': whyId } : {})}
        />
        {notWritten ? (
          <p id={whyId} role="alert" className="ct-caption-default pb-3 text-status-error-text">
            Write them down first, and then tick this box.
          </p>
        ) : null}
      </div>
      <Note icon={ShieldCheck}>Never give these codes to anyone, not even to someone from CredTeller.</Note>
    </AccountPage>
  );
}
