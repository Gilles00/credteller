'use client';

import type { ReactNode } from 'react';

import { Sure, api, useRead, type SureProps } from '@credteller/account';
import type { OneUser } from '@credteller/api-client';
import { firstName } from '@credteller/core/text';
import { Banner } from '@credteller/ui';

import type { Me } from '../../../me.ts';
import { branchesInside } from '../user-words.ts';

interface CommonProps extends Pick<SureProps, 'confirm' | 'onDone' | 'onChanged' | 'onClose'> {
  user: OneUser;
}

/** Figma, Users and roles 8. Who takes over the loans comes with M6.6. */
export function TurnOff({ user, ...common }: CommonProps): ReactNode {
  const { data } = useRead(['users'], (signal) => api('users', { signal }));
  const first = firstName(user.name);
  return (
    <Sure
      {...common}
      title={`Turn off ${first}'s access?`}
      does="Turn off access"
      send={(key) => api('turnOffUser', { path: { id: user.id }, key })}
    >
      <p className="ct-body-default text-text-secondary">
        {first} is signed out at once and can&apos;t sign in again. It frees one of your{' '}
        {data ? `${String(data.places.most)} ` : ''}users. You can turn it on again later.
      </p>
      <Banner tone="warning" title={`${first}'s work stays`}>
        Loans, receipts and notes keep the name {user.name}.
      </Banner>
    </Sure>
  );
}

/** Not drawn. It follows 8. */
export function TurnOn({ user, me, ...common }: CommonProps & { me: Me }): ReactNode {
  const first = firstName(user.name);
  return (
    <Sure
      {...common}
      title={`Turn on ${first}'s access?`}
      does="Turn on access"
      send={(key) => api('turnOnUser', { path: { id: user.id }, key })}
    >
      <p className="ct-body-default text-text-secondary">
        {first} can sign in again with a code by email, as {user.role} at {branchesInside(user, me)}. It takes one of
        your users.
      </p>
    </Sure>
  );
}

/** Not drawn for the owner. It follows Settings and reports 15b. */
export function SignOutPhone({
  user,
  phone,
  name,
  ...common
}: CommonProps & { phone: OneUser['phones'][number]; name: string }): ReactNode {
  const first = firstName(user.name);
  return (
    <Sure
      {...common}
      title={`Sign out ${first} there?`}
      does="Sign out"
      send={(key) => api('signOutPhone', { path: { id: user.id, phone: phone.id }, key })}
    >
      <p className="ct-body-default text-text-secondary">
        {name}. {first} can sign in again with a code. Is the phone lost or stolen, and does it open the email too? Then
        turn off access instead.
      </p>
    </Sure>
  );
}
