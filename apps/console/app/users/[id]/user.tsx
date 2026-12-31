'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { api, useForget, useRead } from '@credteller/account';
import type { OneStaffUser, StaffRole } from '@credteller/api-client';
import { firstName } from '@credteller/core/text';
import { day, dayAndTime } from '@credteller/core/when';
import { wordsFor } from '@credteller/core/words';
import { Button, Card, DidNotLoad, Facts, Loading, Tag, useMessage } from '@credteller/ui';

import { ConsoleFrame } from '../../console-frame.tsx';
import { useMe } from '../../me.ts';
import { PAGES } from '../../pages.ts';
import { useStaffConfirm } from '../confirm.ts';
import { DID, FEATURES, levelOf, rightsOf, statusOf } from '../staff-words.ts';
import { ChangeRole, TakeAppAway, TurnOff, TurnOn } from './changes.tsx';
import { MyApp } from './my-app.tsx';

/** Figma, Admin 31, with the pop-ups 32 and 33. For a main admin only: nothing is asked for anyone else. */
export function UserPage({ id }: { id: string }): ReactNode {
  const { me } = useMe();
  return me?.is_main_admin ? <ForAMainAdmin id={id} /> : <ConsoleFrame page="users">{() => null}</ConsoleFrame>;
}

function ForAMainAdmin({ id }: { id: string }): ReactNode {
  // Not kept: a change begins with what is true now, and never with what was true at an earlier visit.
  const {
    data: user,
    error,
    refetch,
  } = useRead(['staff-user', id], (signal) => api('staffUser', { path: { id }, signal }), { keep: false });
  const forget = useForget();
  const [opened, setOpened] = useState<'role' | 'off' | 'on' | 'app'>();
  const [changed, setChanged] = useState(false);
  const say = useMessage();
  const confirm = useStaffConfirm();
  const role = user?.roles.find(({ id: one }) => one === user.role_id);
  const button = (what: 'role' | 'off' | 'on', label: string, first: boolean): ReactNode => (
    <Button
      variant={first ? 'primary' : 'secondary'}
      onClick={() => {
        setOpened(what);
      }}
    >
      {label}
    </Button>
  );
  const off = user?.status === 'off';

  return (
    <ConsoleFrame
      page="users"
      around={() => ({
        back: { href: PAGES.users.href, label: 'Back' },
        ...(user && role
          ? {
              title: user.name,
              heading: user.is_me ? `${user.name} (you)` : user.name,
              detail: `${role.name} · added ${day(user.added_at)}${user.added_by === null ? '' : ` by ${user.added_by}`}`,
            }
          : {}),
        // Nobody changes themselves.
        ...(user && role && !user.is_me
          ? {
              action: (
                <div className="flex shrink-0 flex-col gap-2 lg:flex-row-reverse lg:gap-3">
                  {off ? button('on', 'Turn on access', true) : button('role', 'Change role', true)}
                  {off ? button('role', 'Change role', false) : button('off', 'Turn off access', false)}
                </div>
              ),
            }
          : {}),
      })}
    >
      {() => {
        if (!user || !role) {
          return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
        }
        const first = firstName(user.name);
        const common = {
          user,
          role,
          confirm,
          onChanged: refetch,
          onClose: () => {
            setOpened(undefined);
          },
        };
        const done = (text: string) => () => {
          setOpened(undefined);
          setChanged(true);
          forget(['staff']);
          // Not only read again: if that fails, the page would go on saying what was true before.
          forget(['staff-user', id]);
          say(text);
        };
        return (
          <>
            <About
              user={user}
              role={role}
              changed={changed}
              app={
                user.is_me ? (
                  <MyApp confirm={confirm} />
                ) : user.has_app ? (
                  <TheirApp
                    first={first}
                    onTake={() => {
                      setOpened('app');
                    }}
                  />
                ) : null
              }
            />
            {opened === 'role' ? <ChangeRole {...common} onDone={done(`${first}'s role is changed`)} /> : null}
            {opened === 'off' ? <TurnOff {...common} onDone={done(`${first}'s access is off`)} /> : null}
            {opened === 'on' ? <TurnOn {...common} onDone={done(`${first}'s access is on`)} /> : null}
            {opened === 'app' ? <TakeAppAway {...common} onDone={done(`${first}'s app is taken away`)} /> : null}
            {confirm.dialog}
          </>
        );
      }}
    </ConsoleFrame>
  );
}

/** Not drawn. The phone is lost, and so are the written-down codes. */
function TheirApp({ first, onTake }: { first: string; onTake: () => void }): ReactNode {
  return (
    <Card>
      <h2 className="ct-heading-h4 mb-4">Authenticator app</h2>
      <div className="flex flex-col gap-4">
        <p className="ct-body-default text-text-secondary">
          When {first} loses the phone and has no written-down codes either, take the app away. Then {first} can set it
          up on another phone.
        </p>
        <Button variant="secondary" onClick={onTake}>
          Take the app away
        </Button>
      </div>
    </Card>
  );
}

interface AboutProps {
  /** The card about the authenticator app. */
  app: ReactNode;
  user: OneStaffUser;
  role: StaffRole;
  /** It is here again after a change. The button that had the focus is gone, so the title of what changed gets it. */
  changed: boolean;
}

function About({ user, role, changed, app }: AboutProps): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (changed) heading.current?.focus();
  }, [changed]);
  const first = firstName(user.name);
  const { tone, label } = statusOf({ status: user.status, invitation: null });
  const did = user.latest.flatMap(({ action, at }) => {
    const what = Object.hasOwn(DID, action) ? DID[action] : undefined;
    return what ? [{ what, at }] : [];
  });
  const rights = rightsOf(role);
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-3 lg:items-start lg:gap-6">
      <div className="contents lg:order-2 lg:flex lg:flex-col lg:gap-6">
        <Card>
          <h2 className="ct-heading-h4 mb-4 max-lg:sr-only">Details</h2>
          <Facts
            bare
            facts={[
              { label: 'Role', value: role.name, onlyOn: 'phone' },
              { label: 'Phone', value: user.phone ?? 'Not given' },
              { label: 'Email', value: user.email },
              { label: 'Signs in with', value: role.is_main_admin ? 'Password and the app' : 'Password and a code' },
              {
                label: 'Last signed in',
                value: user.last_sign_in_at === null ? 'Not yet' : dayAndTime(user.last_sign_in_at),
              },
              { label: 'Status', value: <Tag tone={tone}>{label}</Tag> },
            ]}
          />
        </Card>
        {app}
        {did.length > 0 ? (
          <Card className="max-lg:order-1">
            <h2 className="ct-heading-h4 mb-4">Latest actions</h2>
            <ul className="flex flex-col gap-3">
              {did.map(({ what, at }) => (
                <li key={what + at} className="flex flex-col gap-0.5">
                  <span className="ct-body-default-medium">{what}</span>
                  <span className="ct-caption-default text-text-secondary">{dayAndTime(at)}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
      <section className="lg:order-1 lg:col-span-2 lg:rounded-lg lg:border lg:border-border-default lg:bg-surface-card lg:p-6">
        <h2 ref={heading} tabIndex={-1} className="ct-heading-h4 mb-4 outline-none">
          {user.status === 'off' ? `What ${first} could do` : `What ${first} can do`}
        </h2>
        <dl className="flex flex-col gap-3">
          {FEATURES.map(({ feature, name }) => {
            const { tone: colour, label: words } = levelOf(role.access[feature]);
            return (
              <div key={feature} className="flex items-center justify-between gap-3">
                <dt className="ct-body-default text-text-secondary">{name}</dt>
                <dd className="flex shrink-0">
                  <Tag tone={colour}>{words}</Tag>
                </dd>
              </div>
            );
          })}
          {rights.map((right) => (
            <div key={right} className="flex items-center justify-between gap-3">
              <dt className="ct-body-default text-text-secondary">{right}</dt>
              <dd className="flex shrink-0">
                <Tag tone="success">Yes</Tag>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
