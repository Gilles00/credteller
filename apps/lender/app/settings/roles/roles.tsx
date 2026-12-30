'use client';

import type { ReactNode } from 'react';

import { api, useRead } from '@credteller/account';
import { wordsFor } from '@credteller/core/words';
import { DataTable, DidNotLoad, Link, Loading, buttonClasses, cn, type Column } from '@credteller/ui';

import { LenderFrame } from '../../lender-frame.tsx';
import { useMe, type Me } from '../../me.ts';
import { ROLES, UsersAndRoles } from '../users-and-roles.tsx';
import { OWNER, kindOf, planOf, whatFor, whoHasIt, type Role } from './role-words.ts';

/** Figma, Users and roles 9. For the owner only: nothing is asked for anyone else. */
export function RolesPage(): ReactNode {
  const { me } = useMe();
  return (
    <LenderFrame
      page="users"
      around={({ business }) => ({
        detail: `Who can sign in to ${business}, and what each one can do.`,
        action: (
          <Link href={`${ROLES}/new`} className={cn(buttonClasses(), 'shrink-0')}>
            Create a role
          </Link>
        ),
      })}
    >
      {(who) => (
        <>
          <UsersAndRoles current="roles" />
          {me?.is_owner ? <List me={who} /> : null}
        </>
      )}
    </LenderFrame>
  );
}

interface Row {
  key: string;
  name: string;
  kind: string;
  desktop: string;
  phone: string;
  features: string;
  users: string;
  /** Not of the owner's own role, which can't be changed. */
  href?: string;
}

function List({ me }: { me: Me }): ReactNode {
  const { data, error, refetch } = useRead(['roles'], (signal) => api('roles', { signal }));
  if (!data) {
    return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
  }
  const row = (role: Role): Row => ({
    key: role.id,
    name: role.name,
    kind: kindOf(role),
    ...whatFor(role),
    features: `${String(data.features.filter((feature) => role.access[feature] !== 'no').length)} of ${String(data.features.length)}`,
    users: whoHasIt(role),
    href: `${ROLES}/${role.id}`,
  });
  const owner: Row = {
    key: 'owner',
    name: 'Owner',
    kind: "Ready-made · can't be changed",
    ...OWNER,
    features: 'All',
    users: whoHasIt({ users: 1, users_off: 0 }),
  };
  const columns: Column<Row>[] = [
    {
      key: 'name',
      header: 'Role',
      cell: ({ name, kind }) => (
        <span className="flex flex-col gap-0.5">
          <span className="ct-body-default-medium wrap-anywhere">{name}</span>
          <span className="ct-caption-default text-text-secondary">{kind}</span>
        </span>
      ),
    },
    { key: 'for', header: 'What it is for', cell: ({ desktop }) => <span className="block max-w-100">{desktop}</span> },
    { key: 'features', header: 'Features', cell: ({ features }) => features },
    { key: 'users', header: 'Users', cell: ({ users }) => users.replace(/ users?/, '') },
    {
      key: 'open',
      header: 'Open',
      quiet: true,
      cell: ({ name, href }) =>
        href ? (
          <Link href={href} aria-label={`Open ${name}`} className={buttonClasses('secondary')}>
            Open
          </Link>
        ) : null,
    },
  ];
  return (
    <>
      <DataTable
        label="Roles"
        columns={columns}
        rows={[owner, ...data.roles.map(row)]}
        rowKey={({ key }) => key}
        phoneRow={({ name, phone, users, href }) => ({
          title: name,
          detail: phone,
          end: <span className="ct-body-default shrink-0 text-text-secondary">{users}</span>,
          href,
          arrow: true,
        })}
      />
      <p className="ct-caption-default text-text-secondary">
        A role can only use what your plan includes. You have {planOf(me)}
        {me.plan === 'loan-management' ? <span className="max-lg:hidden">, which includes everything here</span> : null}
        .
      </p>
    </>
  );
}
