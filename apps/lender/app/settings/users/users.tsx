'use client';

import { useState, type ReactNode } from 'react';

import { SendAgain, api, useConfirm, useRead, type Confirm } from '@credteller/account';
import type { User, Users } from '@credteller/api-client';
import { firstName } from '@credteller/core/text';
import { dayAndTime } from '@credteller/core/when';
import { wordsFor } from '@credteller/core/words';
import {
  Banner,
  Button,
  Card,
  DataTable,
  DidNotLoad,
  Link,
  Loading,
  Tag,
  buttonClasses,
  type Column,
} from '@credteller/ui';

import { LenderFrame } from '../../lender-frame.tsx';
import type { Me } from '../../me.ts';
import { PAGES } from '../../pages.ts';
import { UsersAndRoles } from '../users-and-roles.tsx';
import { AddUser } from './add-user.tsx';
import { branchesInside, branchesOf, statusOf } from './user-words.ts';

/** Figma, Users and roles 1, 3 and 11, with the pop-ups 2, 2a and 3a. For the owner only. */
export function UsersPage(): ReactNode {
  const [adding, setAdding] = useState(false);
  return (
    <LenderFrame
      page="users"
      around={(me) => ({
        detail: `Who can sign in to ${me.business}, and what each one can do.`,
        action: (
          <Button
            className="shrink-0"
            onClick={() => {
              setAdding(true);
            }}
          >
            Add a user
          </Button>
        ),
      })}
    >
      {(me) => <Everyone me={me} adding={adding} setAdding={setAdding} />}
    </LenderFrame>
  );
}

/** What was just done, said above the list. */
type News = { sent: { name: string; email: string } } | { cancelled: string };

interface EveryoneProps {
  me: Me;
  adding: boolean;
  setAdding: (adding: boolean) => void;
}

function Everyone({ me, adding, setAdding }: EveryoneProps): ReactNode {
  const { data, error, refetch } = useRead(['users'], (signal) => api('users', { signal }));
  const confirm = useConfirm({
    start: () => api('startConfirm'),
    confirm: (typed) => api('confirm', { body: { typed } }),
  });
  const [news, setNews] = useState<News>();
  const [opened, setOpened] = useState<User>();

  if (!data) {
    return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
  }
  const { places } = data;
  const done = (what?: News): void => {
    setAdding(false);
    setOpened(undefined);
    if (what) setNews(what);
    refetch();
  };
  const common: { me: Me; most: number; confirm: Confirm; onChanged: () => void } = {
    me,
    most: places.most,
    confirm,
    onChanged: refetch,
  };
  return (
    <>
      {/* Always there, because a screen reader only reads out what changes in it. */}
      <div role="status" className={news ? undefined : 'sr-only'}>
        {news ? <NewsBanner news={news} most={places.most} /> : null}
      </div>
      <UsersAndRoles current="users" />
      <Places places={places} />
      <UserList
        me={me}
        users={data.users}
        onOpen={(user) => {
          setNews(undefined);
          setOpened(user);
        }}
      />
      {adding ? (
        <AddUser
          {...common}
          roles={data.roles}
          full={places.used >= places.most}
          onSent={(sent) => {
            done({ sent });
          }}
          onClose={() => {
            done();
          }}
        />
      ) : null}
      {opened?.invitation ? (
        <SendAgain
          name={opened.name}
          invitation={opened.invitation}
          again={(body, key) => api('inviteAgain', { path: { id: opened.id }, body, key })}
          cancel={(key) => api('cancelInvitation', { path: { id: opened.id }, key })}
          note={`${firstName(opened.name)} still takes one of your ${String(places.most)} users.`}
          confirm={confirm}
          onChanged={refetch}
          onSent={(email) => {
            done({ sent: { name: opened.name, email } });
          }}
          onCancelled={() => {
            done({ cancelled: opened.name });
          }}
          onClose={() => {
            setOpened(undefined);
          }}
        />
      ) : null}
      {confirm.dialog}
    </>
  );
}

function NewsBanner({ news, most }: { news: News; most: number }): ReactNode {
  if ('cancelled' in news) {
    return (
      <Banner tone="success" title="The invitation is cancelled">
        {firstName(news.cancelled)} can&apos;t join any more, and there is room for someone else.
      </Banner>
    );
  }
  const { name, email } = news.sent;
  const first = firstName(name);
  return (
    <Banner tone="success" title={`Invitation sent to ${name}`}>
      <span className="wrap-anywhere">
        Sent by email to {email}. The link works once, for 3 days. {first} takes one of your {most} users.
      </span>
    </Banner>
  );
}

const count = (number: number, one: string, more: string): string => `${String(number)} ${number === 1 ? one : more}`;

function Places({ places: { used, most, each_branch, branches } }: Pick<Users, 'places'>): ReactNode {
  return (
    <Card className="lg:px-6 lg:py-4">
      <div className="flex items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1 lg:gap-0.5">
          <h2 className="ct-body-large-medium">
            {used} of {count(most, 'user', 'users')}
          </h2>
          <p className="ct-caption-default text-text-secondary lg:ct-body-default">
            Your plan has {count(each_branch, 'user', 'users')} for each branch, and you have{' '}
            {count(branches, 'branch', 'branches')}. You are one of them.
            {used >= most ? ' To add someone, turn off a user, change plan or add a branch.' : ''}
          </p>
        </div>
        <Link href={PAGES.plans.href} className={`${buttonClasses('secondary')} max-lg:hidden`}>
          See plans
        </Link>
      </div>
    </Card>
  );
}

interface UserListProps {
  me: Me;
  users: readonly User[];
  onOpen: (user: User) => void;
}

function UserList({ me, users, onOpen }: UserListProps): ReactNode {
  const nameOf = ({ id, name }: User): string => (id === me.id ? `${name} (you)` : name);
  const tagOf = (user: User): ReactNode => {
    const { tone, label } = statusOf(user);
    return <Tag tone={tone}>{label}</Tag>;
  };
  // Who is invited has a pop-up here, and who joined a page. The owner has My account (M1.8).
  const pageOf = ({ id, is_owner: owner, status }: User): string | undefined =>
    owner || status === 'invited' ? undefined : `${PAGES.users.href}/${id}`;
  const columns: Column<User>[] = [
    {
      key: 'name',
      header: 'Name',
      cell: (user) => (
        <span className="flex flex-col gap-0.5">
          <span className="ct-body-default-medium">{nameOf(user)}</span>
          {user.phone ? <span className="ct-caption-default text-text-secondary">{user.phone}</span> : null}
        </span>
      ),
    },
    { key: 'role', header: 'Role', cell: ({ role }) => role },
    { key: 'branch', header: 'Branch', cell: (user) => branchesOf(user, me) },
    {
      key: 'last',
      header: 'Last signed in',
      cell: ({ last_sign_in_at: last }) => (last === null ? 'Not yet' : dayAndTime(last)),
    },
    { key: 'status', header: 'Status', cell: tagOf },
    {
      key: 'open',
      header: 'Open',
      quiet: true,
      cell: (user) =>
        pageOf(user) ? (
          <Link href={pageOf(user) ?? ''} aria-label={`Open ${user.name}`} className={buttonClasses('secondary')}>
            Open
          </Link>
        ) : user.invitation ? (
          <Button
            variant="secondary"
            aria-label={`Open ${user.name}`}
            onClick={() => {
              onOpen(user);
            }}
          >
            Open
          </Button>
        ) : null,
    },
  ];
  return (
    <DataTable
      label="Everyone who can sign in"
      columns={columns}
      rows={users}
      rowKey={({ id }) => id}
      phoneRow={(user) => {
        const place = branchesInside(user, me);
        return {
          title: nameOf(user),
          detail: [user.role, place, statusOf(user).more].filter(Boolean).join(' · '),
          end: tagOf(user),
          href: pageOf(user),
          ...(user.invitation
            ? {
                onSelect: () => {
                  onOpen(user);
                },
              }
            : {}),
        };
      }}
    />
  );
}
