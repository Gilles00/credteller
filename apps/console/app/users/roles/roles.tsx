'use client';

import type { ReactNode } from 'react';

import { api, useRead } from '@credteller/account';
import type { StaffRole } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { DataTable, DidNotLoad, Link, Loading, buttonClasses, cn, type Column } from '@credteller/ui';

import { ConsoleFrame } from '../../console-frame.tsx';
import { ROLES, UsersAndRoles } from '../tabs.tsx';
import { howMany, kindOf, whatFor, whoHasIt } from './role-words.ts';

/** Figma, Admin 34. For a main admin only. */
export function RolesPage(): ReactNode {
  return (
    <ConsoleFrame
      page="users"
      around={() => ({
        detail: 'CredTeller staff who can open this console, and what each one can do. Lenders manage their own users.',
        action: (
          <Link href={`${ROLES}/new`} className={cn(buttonClasses(), 'shrink-0')}>
            Create a role
          </Link>
        ),
      })}
    >
      {() => (
        <>
          <UsersAndRoles current="roles" />
          <List />
        </>
      )}
    </ConsoleFrame>
  );
}

const COLUMNS: readonly Column<StaffRole>[] = [
  {
    key: 'name',
    header: 'Role',
    cell: (role) => (
      <span className="flex flex-col gap-0.5">
        <span className="ct-body-default-medium wrap-anywhere">{role.name}</span>
        <span className="ct-caption-default text-text-secondary">{kindOf(role)}</span>
      </span>
    ),
  },
  { key: 'for', header: 'What it is for', cell: (role) => <span className="block max-w-100">{whatFor(role)}</span> },
  { key: 'features', header: 'Features', cell: howMany },
  { key: 'users', header: 'Users', cell: (role) => whoHasIt(role).replace(/ users?/, '') },
  {
    key: 'open',
    header: 'Open',
    quiet: true,
    cell: ({ id, name }) => (
      <Link href={`${ROLES}/${id}`} aria-label={`Open ${name}`} className={buttonClasses('secondary')}>
        Open
      </Link>
    ),
  },
];

function List(): ReactNode {
  const { data, error, refetch } = useRead(['staff-roles'], (signal) => api('staffRoles', { signal }));
  if (!data) {
    return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
  }
  return (
    <>
      <DataTable
        label="Roles"
        columns={COLUMNS}
        rows={data.roles}
        rowKey={({ id }) => id}
        phoneRow={(role) => ({
          title: role.name,
          detail: whatFor(role),
          end: <span className="ct-body-default shrink-0 text-text-secondary">{whoHasIt(role)}</span>,
          href: `${ROLES}/${role.id}`,
        })}
      />
      <p className="ct-caption-default text-text-secondary">
        There is always at least one Main admin. We suggest two, in case one is away.
      </p>
    </>
  );
}
