'use client';

import { useState, type ReactNode } from 'react';

import { api } from '@credteller/account';
import type { OneStaffUser, StaffRole } from '@credteller/api-client';
import { firstName } from '@credteller/core/text';
import { Banner, Select } from '@credteller/ui';

import { whatChanges } from '../staff-words.ts';
import { WithReason, type WithReasonProps } from './with-reason.tsx';

export interface ChangeProps extends Pick<WithReasonProps, 'confirm' | 'onDone' | 'onChanged' | 'onClose'> {
  user: OneStaffUser;
  /** The one they have. */
  role: StaffRole;
}

/** Figma, Admin 32. Its field "Starts" has one choice, so it is said in words. */
export function ChangeRole({ user, role: now, ...common }: ChangeProps): ReactNode {
  const [chosen, setChosen] = useState('');
  const first = firstName(user.name);
  const role = user.roles.find(({ id }) => id === chosen);
  // It worked, but the answer got lost. Or another main admin gave it meanwhile. Sending it again is right in both.
  const hasIt = role?.id === now.id;
  return (
    <WithReason
      {...common}
      title={`Change ${user.name}'s role`}
      does="Change role"
      chosen={chosen}
      notYet={!role}
      send={(reason, key) => api('changeStaffRole', { path: { id: user.id }, body: { role: chosen, reason }, key })}
      after={
        <>
          {/* Always there, because a screen reader only reads out what changes in it. */}
          <div role="status">
            <Banner title={`What changes for ${first}`}>
              {!role
                ? 'Nothing yet. Choose another role.'
                : hasIt
                  ? `${first} has this role now.`
                  : whatChanges(first, now, role)}
            </Banner>
          </div>
          <p className="ct-body-default text-text-secondary">
            {user.status === 'off'
              ? `${first}'s access stays off. This counts when you turn it on again.`
              : `It starts at once. ${first} is signed out, and gets an email.`}
          </p>
        </>
      }
    >
      {(busy) => (
        <>
          <p className="ct-body-default text-text-secondary">Now: {now.name}</p>
          <Select
            label="New role"
            placeholder="Choose"
            options={user.roles
              .filter(({ id }) => id !== now.id || id === chosen)
              .map(({ id, name }) => ({ value: id, label: name }))}
            disabled={busy}
            value={chosen}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
          />
        </>
      )}
    </WithReason>
  );
}

/** Figma, Admin 33. What goes back to a queue comes with the queues. */
export function TurnOff({ user, ...common }: Omit<ChangeProps, 'role'>): ReactNode {
  const first = firstName(user.name);
  return (
    <WithReason
      {...common}
      title={`Turn off ${user.name}'s access?`}
      does="Turn off access"
      send={(reason, key) => api('turnOffStaff', { path: { id: user.id }, body: { reason }, key })}
    >
      {() => (
        <p className="ct-body-default text-text-secondary">
          {first} is signed out at once and can&apos;t sign in again. Everything {first} did stays in the audit log. You
          can turn it on again later.
        </p>
      )}
    </WithReason>
  );
}

/** Not drawn. It follows 33. */
export function TurnOn({ user, role, ...common }: ChangeProps): ReactNode {
  const first = firstName(user.name);
  return (
    <WithReason
      {...common}
      title={`Turn on ${user.name}'s access?`}
      does="Turn on access"
      send={(reason, key) => api('turnOnStaff', { path: { id: user.id }, body: { reason }, key })}
    >
      {() => (
        <p className="ct-body-default text-text-secondary">
          {first} can sign in again with the role {role.name}, and gets an email.
        </p>
      )}
    </WithReason>
  );
}

/** Not drawn. It follows 33. */
export function TakeAppAway({ user, ...common }: Omit<ChangeProps, 'role'>): ReactNode {
  const first = firstName(user.name);
  return (
    <WithReason
      {...common}
      title={`Take ${user.name}'s app away?`}
      does="Take the app away"
      send={(reason, key) => api('takeAppAway', { path: { id: user.id }, body: { reason }, key })}
    >
      {() => (
        <>
          <Banner tone="warning" title={`Call ${first} first`}>
            Be sure that it is {first} who asks, on a number that you know. An email or a message isn&apos;t enough.
          </Banner>
          <p className="ct-body-default text-text-secondary">
            The app and the written-down codes stop working at once, and {first} is signed out everywhere. {first} then
            gets in with the password and a code by email, and sets up the app again.
          </p>
          <p className="ct-body-default text-text-secondary">
            Ask {first} about the password too. It has to be the one of the last time that {first} signed in: one that
            was chosen since then stops working with the app, and only whoever looks after CredTeller&apos;s database
            can help.
          </p>
        </>
      )}
    </WithReason>
  );
}
