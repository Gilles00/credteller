'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import {
  TroubleBanner,
  api,
  troubleOf,
  useOnceKey,
  useOneAtATime,
  type Confirm,
  type Trouble,
} from '@credteller/account';
import type { Failure, NewUser, Users } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { Banner, Button, Dialog, Input, Select } from '@credteller/ui';

import type { Me } from '../../me.ts';
import { NoUsersLeft } from './no-users-left.tsx';
import { everyBranch, roleText, roleTitle } from './user-words.ts';

const FIELDS = ['name', 'phone', 'email', 'role', 'branches'] as const;
type FieldName = (typeof FIELDS)[number];
type Wrong = Partial<Record<FieldName, string | undefined>>;

// Under the field. The API's own words are for a developer.
const WRONG: Readonly<Record<FieldName, string>> = {
  name: 'Type their full name, on one line.',
  phone: 'Type a phone number, such as 0772 640 318, or leave it empty.',
  email: 'Type their email address, such as name@example.com.',
  role: 'Choose a role.',
  branches: 'Choose where they work.',
};
const EVERY = 'every';

export interface AddUserProps {
  me: Me;
  roles: Users['roles'];
  most: number;
  /** All places are taken already. */
  full: boolean;
  confirm: Confirm;
  onSent: (to: { name: string; email: string }) => void;
  /** Something is different from what the list says. */
  onChanged: () => void;
  onClose: () => void;
}

/** Figma, Users and roles 2, and 2a when no place is left. What was typed stays. */
export function AddUser({ me, roles, most, full, confirm, onSent, onChanged, onClose }: AddUserProps): ReactNode {
  const [typed, setTyped] = useState({ name: '', phone: '', email: '', role: '' });
  const [branch, setBranch] = useState(me.branches.length === 1 ? EVERY : '');
  const [wrong, setWrong] = useState<Wrong>({});
  const [trouble, setTrouble] = useState<Trouble>();
  const [noRoom, setNoRoom] = useState(false);
  // As it was when this opened: the list is read again meanwhile, and that may not take away what is being typed.
  const [wasFull] = useState(full);
  // The email comes before the phone number on a phone, and after it on a desktop, as in Figma. Also for the keyboard.
  const [emailFirst] = useState(() => !window.matchMedia('(min-width: 1024px)').matches);
  const [busy, run] = useOneAtATime();
  const { keyFor, worked } = useOnceKey();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // The first field that is wrong gets the cursor, so that a screen reader reads out why.
  useEffect(() => {
    if (Object.values(wrong).some(Boolean)) form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [wrong]);

  if (wasFull || noRoom) {
    return (
      <NoUsersLeft
        most={most}
        onTurnOff={onClose}
        onClose={() => {
          if (wasFull) onClose();
          else setNoRoom(false);
        }}
      />
    );
  }

  const forget = (field: FieldName): void => {
    setWrong((now) => ({ ...now, [field]: undefined }));
  };
  const change = (field: keyof typeof typed) => (event: { target: { value: string } }) => {
    setTyped((now) => ({ ...now, [field]: event.target.value }));
    if (wrong[field]) forget(field);
  };
  const refused = (failure: Failure): void => {
    if (failure.code === 'NO_USERS_LEFT') {
      setNoRoom(true);
      onChanged();
    } else if (failure.code === 'EMAIL_IN_USE') {
      const { title, text } = wordsFor(failure.code);
      setWrong({ email: `${title}. ${text}` });
      // It can be the invitation of a moment ago, whose answer was lost.
      onChanged();
    } else {
      const named = FIELDS.filter((field) => failure.fields[field]);
      setWrong(Object.fromEntries(named.map((field) => [field, WRONG[field]])));
      if (named.length === 0) setTrouble(troubleOf(failure));
      // A role or a branch that isn't there any more.
      else if (named.some((field) => field === 'role' || field === 'branches')) onChanged();
    }
  };

  const send = (): void => {
    const [name, phone, email] = [typed.name.trim(), typed.phone.trim(), typed.email.trim()];
    const missing: Wrong = {
      ...(name === '' ? { name: WRONG.name } : {}),
      ...(email === '' ? { email: WRONG.email } : {}),
      ...(typed.role === '' ? { role: WRONG.role } : {}),
      ...(branch === '' ? { branches: WRONG.branches } : {}),
    };
    setWrong(missing);
    setTrouble(undefined);
    if (Object.keys(missing).length > 0) return;
    const body: NewUser = {
      name,
      email,
      ...(phone === '' ? {} : { phone }),
      role: typed.role,
      branches: branch === EVERY ? me.branches.map(({ id }) => id) : [branch],
    };
    run(async () => {
      const answer = await confirm.sure(() => api('inviteUser', { body, key: keyFor(body) }));
      if (answer === 'stopped') return undefined;
      if (answer.ok) {
        worked();
        onSent({ name, email });
      } else refused(answer);
      return undefined;
    });
  };

  const role = roles.find(({ id }) => id === typed.role);
  const [first, second] = me.branches;
  const every = everyBranch(me);
  const where =
    branch === EVERY ? (second ? every.toLowerCase() : first?.name) : me.branches.find(({ id }) => id === branch)?.name;
  const emailField = (
    <div className="col-span-2">
      <Input
        label="Email"
        type="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        readOnly={busy}
        value={typed.email}
        onChange={change('email')}
        error={wrong.email}
      />
    </div>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title="Add a user"
      primary={
        <Button type="submit" form={formId} loading={busy}>
          Send invitation
        </Button>
      }
      secondary={
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      }
    >
      <p className="ct-body-default text-text-secondary">
        We send the invitation and every sign-in code to this email.
      </p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <form
        ref={form}
        id={formId}
        noValidate
        className="grid grid-cols-2 items-start gap-3 lg:gap-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <div className="max-lg:col-span-2">
          <Input
            label="Full name"
            autoComplete="off"
            maxLength={100}
            readOnly={busy}
            value={typed.name}
            onChange={change('name')}
            error={wrong.name}
          />
        </div>
        {emailFirst ? emailField : null}
        <div className="max-lg:col-span-2">
          <Input
            label="Phone number (optional)"
            type="tel"
            autoComplete="off"
            maxLength={30}
            readOnly={busy}
            value={typed.phone}
            onChange={change('phone')}
            error={wrong.phone}
          />
        </div>
        {emailFirst ? null : emailField}
        <div className="min-w-0">
          <Select
            label="Role"
            placeholder="Choose"
            options={roles.map(({ id, name }) => ({ value: id, label: name }))}
            disabled={busy}
            value={typed.role}
            onChange={change('role')}
            error={wrong.role}
          />
        </div>
        <div className="min-w-0">
          <Select
            label="Branch"
            placeholder="Choose"
            options={[
              ...(second ? me.branches.map(({ id, name }) => ({ value: id, label: name })) : []),
              { value: EVERY, label: every },
            ]}
            disabled={busy}
            value={branch}
            onChange={(event) => {
              setBranch(event.target.value);
              if (wrong.branches) forget('branches');
            }}
            error={wrong.branches}
          />
        </div>
      </form>
      {role ? <Banner title={roleTitle(role.name)}>{roleText(role.access, where)}</Banner> : null}
    </Dialog>
  );
}
