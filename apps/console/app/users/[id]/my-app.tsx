'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Sure, TroubleBanner, api, troubleOf, useOneAtATime, useRead } from '@credteller/account';
import type { Confirm, Trouble } from '@credteller/account';
import { wordsFor } from '@credteller/core/words';
import { Banner, Button, Card, Dialog, DidNotLoad, Loading, useMessage } from '@credteller/ui';

import { CodesToWrite, useWritten } from '../../codes.tsx';
import { MY_APP } from '../../my-app-notice.tsx';

/**
 * One's own authenticator app, on one's own page: new codes for a lost phone, and another phone. Not drawn in Figma. Only a
 * main admin opens this page, and each of them has an app.
 */
export function MyApp({ confirm }: { confirm: Confirm }): ReactNode {
  const { data, error, refetch } = useRead([MY_APP], (signal) => api('myApp', { signal }));
  const [opened, setOpened] = useState<'codes' | 'phone'>();
  const [codes, setCodes] = useState<readonly string[]>();
  // No answer came: the old codes can have stopped already.
  const [lost, setLost] = useState(false);
  const [stopped, setStopped] = useState(false);
  const say = useMessage();
  const close = (): void => {
    setOpened(undefined);
  };
  return (
    <Card>
      <h2 className="ct-heading-h4 mb-4">Your authenticator app</h2>
      {data ? (
        <div className="flex flex-col gap-4">
          {stopped ? (
            <Banner tone="warning" title="The codes that you just wrote down don’t work">
              Others were made since, such as on another page. Throw these away. If you don’t have the others on paper,
              make new ones.
            </Banner>
          ) : null}
          <p className="ct-body-default text-text-secondary">{howMany(data.codes_left, data.codes_seen)}</p>
          <div className="flex flex-col gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setLost(false);
                setOpened('codes');
              }}
            >
              Make new codes
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setOpened('phone');
              }}
            >
              Use another phone
            </Button>
          </div>
        </div>
      ) : error ? (
        <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad>
      ) : (
        <Loading rows={2} />
      )}
      {opened === 'codes' ? (
        <Sure
          title="Make new codes?"
          does="Make new codes"
          confirm={confirm}
          send={async () => {
            const answer = await api('newSpareCodes');
            if (answer.ok) {
              setStopped(false);
              setCodes(answer.data.write_down);
            }
            setLost((before) => before || (!answer.ok && MAY_BE_DONE.has(answer.code)));
            return answer;
          }}
          onDone={close}
          onChanged={refetch}
          onClose={close}
        >
          <p className="ct-body-default text-text-secondary">
            You get eight new codes for when you lose your phone. The ones that you wrote down before stop working. Have
            a pen and paper ready: we show them only once.
          </p>
          {lost ? (
            <p className="ct-body-medium text-text-primary">
              The codes that you wrote down before may have stopped already. Try again until you see the new ones.
            </p>
          ) : null}
        </Sure>
      ) : null}
      {codes ? (
        <NewCodes
          codes={codes}
          confirm={confirm}
          onDone={(work) => {
            setCodes(undefined);
            refetch(); // Also for the notice above the page, which reads the same.
            setStopped(!work);
            if (work) say('Your new codes work now');
          }}
        />
      ) : null}
      {opened === 'phone' ? (
        <Sure
          title="Use another phone?"
          does="Sign out and go on"
          confirm={confirm}
          send={() => api('otherPhone')}
          onDone={() => {
            // Loads the page anew, as signing out does.
            window.location.replace('/sign-in');
          }}
          onChanged={refetch}
          onClose={close}
        >
          <p className="ct-body-default text-text-secondary">
            The app on your old phone and your written-down codes stop working at once, and you are signed out
            everywhere. Then you sign in with your password and a code by email, and set up the app on the other phone.
          </p>
          <p className="ct-body-default text-text-secondary">
            Without your password you can&apos;t get in again by yourself, so be sure that you know it.
          </p>
        </Sure>
      ) : null}
    </Card>
  );
}

const MAY_BE_DONE: ReadonlySet<string> = new Set(['NO_ANSWER', 'UNAVAILABLE']);

const howMany = (left: number, seen: boolean): string => {
  if (left === 0) return 'You have no codes left for when you lose your phone.';
  const codes = left === 1 ? 'one code' : `${String(left)} codes`;
  return seen
    ? `You have ${codes} left for when you lose your phone.`
    : `There ${left === 1 ? 'is' : 'are'} ${codes} for when you lose your phone, but you didn't tell us that you wrote them down.`;
};

interface NewCodesProps {
  codes: readonly string[];
  confirm: Confirm;
  /** False: others were made since, such as on another page, and these stopped. */
  onDone: (work: boolean) => void;
}

function NewCodes({ codes, confirm, onDone }: NewCodesProps): ReactNode {
  const written = useWritten();
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  // Not the box to tick, which comes after the codes: a screen reader begins here.
  const first = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  return (
    <Dialog
      open
      onClose={written.refuse}
      busy={busy}
      title="Write these codes down"
      primary={
        <Button
          loading={busy}
          onClick={() => {
            if (!written.written) {
              written.refuse();
              return;
            }
            run(async () => {
              setTrouble(undefined);
              // A new key for each try: with the same one the API would repeat its answer, and not look at the codes again.
              const answer = await confirm.sure(() =>
                api('sawSpareCodes', { body: { code: codes[0] ?? '' }, key: crypto.randomUUID() }),
              );
              if (answer === 'stopped') return undefined;
              if (answer.ok || answer.code === 'CONFLICT') {
                written.finish();
                onDone(answer.ok);
              } else setTrouble(troubleOf(answer));
              return undefined;
            });
          }}
        >
          Done
        </Button>
      }
    >
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <p ref={first} tabIndex={-1} className="ct-body-default text-text-secondary outline-none">
        If you lose your phone, one of these codes gets you in instead. Each works once. Write them on paper, keep it in
        a safe place, away from your phone, and throw the old ones away.
      </p>
      <CodesToWrite codes={codes} busy={busy} written={written} />
    </Dialog>
  );
}
