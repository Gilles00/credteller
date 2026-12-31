'use client';

import { MonitorSmartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { api, useConfirm, useForget, useRead } from '@credteller/account';
import type { OneUser } from '@credteller/api-client';
import { firstName } from '@credteller/core/text';
import { day, dayAndTime } from '@credteller/core/when';
import { wordsFor } from '@credteller/core/words';
import { Button, Card, DidNotLoad, Facts, Icon, Loading, Tag, useMessage } from '@credteller/ui';

import { LenderFrame } from '../../../lender-frame.tsx';
import { useMe, type Me } from '../../../me.ts';
import { PAGES } from '../../../pages.ts';
import { FEATURES, branchesInside, branchesOf, levelOf, statusOf } from '../user-words.ts';
import { ChangeRole } from './change-role.tsx';
import { SignOutPhone, TurnOff, TurnOn } from './turn-off.tsx';

type Phone = OneUser['phones'][number];
type Opened = 'role' | 'off' | 'on' | Phone;

/** Figma, Users and roles 6, with the pop-ups 7 and 8. For the owner only: nothing is asked for anyone else. */
export function UserPage({ id }: { id: string }): ReactNode {
  const { me } = useMe();
  return me?.is_owner ? <ForTheOwner id={id} /> : <LenderFrame page="users">{() => null}</LenderFrame>;
}

function ForTheOwner({ id }: { id: string }): ReactNode {
  // Not kept: a change begins with what is true now, and never with what was true at an earlier visit.
  const {
    data: user,
    error,
    refetch,
  } = useRead(['user', id], (signal) => api('user', { path: { id }, signal }), {
    keep: false,
  });
  const forget = useForget();
  const [opened, setOpened] = useState<Opened>();
  const router = useRouter();
  const say = useMessage();
  const confirm = useConfirm({
    start: () => api('startConfirm'),
    confirm: (typed) => api('confirm', { body: { typed } }),
  });
  const close = (): void => {
    setOpened(undefined);
  };
  const canChange = user?.status === 'active' || user?.status === 'paused';

  return (
    <LenderFrame
      page="users"
      around={(me) => ({
        back: { href: PAGES.users.href, label: 'Back' },
        ...(user
          ? {
              title: user.name,
              heading: user.name,
              detail: `${user.role} at ${branchesInside(user, me)} · added ${day(user.added_at)} by ${me.owner}`,
            }
          : {}),
        ...(canChange
          ? {
              action: (
                <div className="flex shrink-0 flex-col gap-2 lg:flex-row-reverse lg:gap-3">
                  <Button
                    onClick={() => {
                      setOpened('role');
                    }}
                  >
                    Change role or branch
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setOpened('off');
                    }}
                  >
                    Turn off access
                  </Button>
                </div>
              ),
            }
          : {}),
        ...(user?.status === 'off'
          ? {
              action: (
                <div className="flex shrink-0 flex-col gap-2 lg:flex-row-reverse lg:gap-3">
                  <Button
                    onClick={() => {
                      setOpened('on');
                    }}
                  >
                    Turn on access
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setOpened('role');
                    }}
                  >
                    Change role or branch
                  </Button>
                </div>
              ),
            }
          : {}),
      })}
    >
      {(me) => {
        if (!user) {
          return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
        }
        const common = { user, confirm, onChanged: refetch, onClose: close };
        const backToTheList = (text: string): void => {
          forget(['users']);
          say(text);
          router.push(PAGES.users.href);
        };
        return (
          <>
            <About user={user} me={me} onSignOut={setOpened} />
            {opened === 'role' ? (
              <ChangeRole
                {...common}
                me={me}
                onDone={() => {
                  backToTheList(`${firstName(user.name)}'s role is changed`);
                }}
              />
            ) : null}
            {opened === 'off' ? (
              <TurnOff
                {...common}
                onDone={() => {
                  backToTheList(`${firstName(user.name)}'s access is off`);
                }}
              />
            ) : null}
            {opened === 'on' ? (
              <TurnOn
                {...common}
                me={me}
                onDone={() => {
                  // They stay here: the role or the branch may have to be another one now.
                  close();
                  forget(['users']);
                  // Not only read again: if that fails, the page would go on saying that it is off.
                  forget(['user', id]);
                  say(`${firstName(user.name)}'s access is on`);
                }}
              />
            ) : null}
            {typeof opened === 'object' ? (
              <SignOutPhone
                {...common}
                phone={opened}
                name={nameOf(opened)}
                onDone={() => {
                  close();
                  refetch();
                  say(`${firstName(user.name)} is signed out there`);
                }}
              />
            ) : null}
            {confirm.dialog}
          </>
        );
      }}
    </LenderFrame>
  );
}

const nameOf = ({ device }: Phone): string => device ?? 'A phone or computer';

// What someone did, by the name in the record. M1.7b brings the words for all of them.
const DID: Readonly<Record<string, string>> = {
  user_joined: 'Joined',
  user_new_password: 'Chose a new password',
};

function About({ user, me, onSignOut }: { user: OneUser; me: Me; onSignOut: (phone: Phone) => void }): ReactNode {
  const first = firstName(user.name);
  const { tone, label } = statusOf({ status: user.status, invitation: null });
  const did = user.latest.flatMap(({ action, at }) => {
    const what = Object.hasOwn(DID, action) ? DID[action] : undefined;
    return what ? [{ what, at }] : [];
  });
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-3 lg:items-start lg:gap-6">
      <div className="contents lg:order-2 lg:flex lg:flex-col lg:gap-6">
        <Card>
          <h2 className="ct-heading-h4 mb-4 max-lg:sr-only">Details</h2>
          <Facts
            bare
            facts={[
              { label: 'Role', value: user.role, onlyOn: 'phone' },
              { label: 'Branch', value: branchesOf(user, me), onlyOn: 'phone' },
              { label: 'Phone', value: user.phone ?? 'Not given' },
              { label: 'Email', value: user.email },
              { label: 'Branch', value: branchesOf(user, me), onlyOn: 'desktop' },
              { label: 'Signs in with', value: 'A code by email', onlyOn: 'desktop' },
              {
                label: 'Last signed in',
                value: user.last_sign_in_at === null ? 'Not yet' : dayAndTime(user.last_sign_in_at),
              },
              { label: 'Status', value: <Tag tone={tone}>{label}</Tag> },
            ]}
          />
        </Card>
        {user.phones.length > 0 ? (
          <Card className="max-lg:order-1">
            <h2 className="ct-heading-h4 mb-2">Phones signed in</h2>
            <ul className="flex flex-col">
              {user.phones.map((phone) => (
                <li
                  key={phone.id}
                  className="flex items-center gap-3 border-b border-border-default py-3 last:border-0 last:pb-0"
                >
                  <Icon icon={MonitorSmartphone} size={20} className="shrink-0 text-icon-default" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="ct-body-default-medium">{nameOf(phone)}</span>
                    <span className="ct-caption-default text-text-secondary">{dayAndTime(phone.last_used_at)}</span>
                  </span>
                  <Button
                    variant="secondary"
                    aria-label={`Sign out ${nameOf(phone)}, ${dayAndTime(phone.last_used_at)}`}
                    onClick={() => {
                      onSignOut(phone);
                    }}
                  >
                    Sign out
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        {did.length > 0 ? (
          <Card className="max-lg:hidden">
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
        <h2 className="ct-heading-h4 mb-4">
          {user.status === 'off' ? `What ${first} could do` : `What ${first} can do`}
        </h2>
        <dl className="flex flex-col gap-3">
          {FEATURES.map(({ feature, name }) => {
            const { tone: colour, label: words } = levelOf(feature, user.access[feature]);
            return (
              <div key={feature} className="flex items-center justify-between gap-3">
                <dt className="ct-body-default text-text-secondary">{name}</dt>
                <dd className="flex">
                  <Tag tone={colour}>{words}</Tag>
                </dd>
              </div>
            );
          })}
        </dl>
      </section>
    </div>
  );
}
