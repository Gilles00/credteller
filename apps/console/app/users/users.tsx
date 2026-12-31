'use client';

import { Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { SendAgain, api, useRead } from '@credteller/account';
import type { StaffRole, StaffUser, StaffUsers } from '@credteller/api-client';
import { firstName } from '@credteller/core/text';
import { dayAndTime } from '@credteller/core/when';
import { wordsFor } from '@credteller/core/words';
import {
  Banner,
  Button,
  DataTable,
  DidNotLoad,
  EmptyList,
  Filters,
  Link,
  Loading,
  SearchField,
  Tag,
  buttonClasses,
  type Column,
} from '@credteller/ui';

import { ConsoleFrame } from '../console-frame.tsx';
import { PAGES } from '../pages.ts';
import { AddUser } from './add-user.tsx';
import { useStaffConfirm } from './confirm.ts';
import { isFound, statusOf, worksOn } from './staff-words.ts';
import { UsersAndRoles } from './tabs.tsx';

/** Figma, Admin 28 and 30, with the pop-up 29. For a main admin only. */
export function UsersPage(): ReactNode {
  const [adding, setAdding] = useState(false);
  return (
    <ConsoleFrame
      page="users"
      around={() => ({
        detail: 'CredTeller staff who can open this console, and what each one can do. Lenders manage their own users.',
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
      {() => (
        <>
          <UsersAndRoles current="users" />
          <Everyone adding={adding} setAdding={setAdding} />
        </>
      )}
    </ConsoleFrame>
  );
}

/** What was just done, said above the list. */
type News = { sent: string } | { cancelled: string };

function Everyone({ adding, setAdding }: { adding: boolean; setAdding: (adding: boolean) => void }): ReactNode {
  const { data, error, refetch } = useRead(['staff'], (signal) => api('staffUsers', { signal }));
  const confirm = useStaffConfirm();
  const [news, setNews] = useState<News>();
  const [opened, setOpened] = useState<StaffUser>();

  if (!data) {
    return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
  }
  const done = (what?: News): void => {
    setAdding(false);
    setOpened(undefined);
    if (what) setNews(what);
    refetch();
  };
  return (
    <>
      {/* Always there, because a screen reader only reads out what changes in it. */}
      <div role="status" className={news ? undefined : 'sr-only'}>
        {news ? <NewsBanner news={news} /> : null}
      </div>
      <StaffList
        {...data}
        onOpen={(user) => {
          setNews(undefined);
          setOpened(user);
        }}
      />
      {adding ? (
        <AddUser
          roles={data.roles}
          confirm={confirm}
          onChanged={refetch}
          onSent={(name) => {
            done({ sent: name });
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
          again={(body, key) => api('inviteStaffAgain', { path: { id: opened.id }, body, key })}
          cancel={(key) => api('cancelStaffInvitation', { path: { id: opened.id }, key })}
          confirm={confirm}
          onChanged={refetch}
          onSent={() => {
            done({ sent: opened.name });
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

function NewsBanner({ news }: { news: News }): ReactNode {
  if ('cancelled' in news) {
    return (
      <Banner tone="success" title="The invitation is cancelled">
        {firstName(news.cancelled)} can&apos;t join with it any more.
      </Banner>
    );
  }
  return (
    <Banner tone="success" title={`Invitation sent to ${news.sent}`}>
      The link works once, for 3 days. {firstName(news.sent)} can&apos;t see anything until the password is set.
    </Banner>
  );
}

type Which = 'all' | StaffUser['status'];
const WHICH: readonly { value: Which; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'invited', label: 'Invited' },
  { value: 'off', label: 'Access off' },
];

function StaffList({ users, roles, onOpen }: StaffUsers & { onOpen: (user: StaffUser) => void }): ReactNode {
  const [typed, setTyped] = useState('');
  const [which, setWhich] = useState<Which>('all');
  const roleOf = (user: StaffUser): StaffRole | undefined => roles.find(({ id }) => id === user.role_id);
  const roleName = (user: StaffUser): string => roleOf(user)?.name ?? '';
  const works = (user: StaffUser): string => {
    const role = roleOf(user);
    return role ? worksOn(role) : '';
  };
  const nameOf = ({ is_me: me, name }: StaffUser): string => (me ? `${name} (you)` : name);
  // Who is invited has a pop-up here, and who joined a page.
  const pageOf = ({ id, status }: StaffUser): string | undefined =>
    status === 'invited' ? undefined : `${PAGES.users.href}/${id}`;
  const tagOf = (user: StaffUser): ReactNode => {
    const { tone, label } = statusOf(user);
    return <Tag tone={tone}>{label}</Tag>;
  };
  const found = users.filter((user) => isFound(typed, user, roleName(user)));
  const inGroup = (group: Which): StaffUser[] => found.filter(({ status }) => group === 'all' || status === group);
  const shown = inGroup(which);

  const columns: Column<StaffUser>[] = [
    {
      key: 'name',
      header: 'Name',
      cell: (user) => (
        <span className="flex flex-col gap-0.5">
          <span className="ct-body-default-medium">{nameOf(user)}</span>
          <span className="ct-caption-default text-text-secondary wrap-anywhere">{user.email}</span>
        </span>
      ),
    },
    { key: 'role', header: 'Role', cell: roleName },
    { key: 'works', header: 'Works on', cell: works },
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
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
        <div className="lg:w-81">
          <SearchField label="Name, phone, email or role" value={typed} onChange={setTyped} />
        </div>
        <Filters
          legend="Which users"
          options={WHICH.map(({ value, label }) => ({ value, label: `${label} ${String(inGroup(value).length)}` }))}
          value={which}
          onChange={setWhich}
        />
      </div>
      {/* Says how many are left while someone types, for who can't see the list become shorter. */}
      <p role="status" className="sr-only">
        {typed.trim() === '' && which === 'all'
          ? ''
          : `${String(shown.length)} ${shown.length === 1 ? 'user' : 'users'} found`}
      </p>
      <DataTable
        label="CredTeller staff"
        columns={columns}
        rows={shown}
        rowKey={({ id }) => id}
        empty={
          <EmptyList icon={Search} title="Nobody found" className="pt-8">
            Check what you typed, or choose All.
          </EmptyList>
        }
        phoneRow={(user) => ({
          title: nameOf(user),
          detail: [roleName(user), statusOf(user).more ?? works(user)].filter(Boolean).join(' · '),
          end: tagOf(user),
          href: pageOf(user),
          ...(user.invitation
            ? {
                onSelect: () => {
                  onOpen(user);
                },
              }
            : {}),
        })}
      />
    </>
  );
}
