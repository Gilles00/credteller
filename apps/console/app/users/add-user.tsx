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
import type { Failure, NewStaff, StaffRole } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { Banner, Button, Dialog, Input, Select } from '@credteller/ui';

import { roleText } from './staff-words.ts';

const FIELDS = ['name', 'phone', 'email', 'role'] as const;
type FieldName = (typeof FIELDS)[number];
type Wrong = Partial<Record<FieldName, string | undefined>>;

// Under the field. The API's own words are for a developer.
const WRONG: Readonly<Record<FieldName, string>> = {
  name: 'Type their full name, on one line.',
  phone: 'Type a phone number, such as 0772 640 318, or leave it empty.',
  email: 'Type their email address, such as name@example.com.',
  role: 'Choose a role.',
};

export interface AddUserProps {
  roles: readonly StaffRole[];
  confirm: Confirm;
  onSent: (name: string) => void;
  /** Something is different from what the list says. */
  onChanged: () => void;
  onClose: () => void;
}

/** Figma, Admin 29. What was typed stays. */
export function AddUser({ roles, confirm, onSent, onChanged, onClose }: AddUserProps): ReactNode {
  const [typed, setTyped] = useState<Record<FieldName, string>>({ name: '', phone: '', email: '', role: '' });
  const [wrong, setWrong] = useState<Wrong>({});
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  const { keyFor, worked } = useOnceKey();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  // The first field that is wrong gets the cursor, so that a screen reader reads out why.
  useEffect(() => {
    if (Object.values(wrong).some(Boolean)) form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [wrong]);

  const change = (field: FieldName) => (event: { target: { value: string } }) => {
    setTyped((now) => ({ ...now, [field]: event.target.value }));
    if (wrong[field]) setWrong((now) => ({ ...now, [field]: undefined }));
  };
  const refused = (failure: Failure): void => {
    if (failure.code === 'EMAIL_IN_USE') {
      const { title, text } = wordsFor(failure.code);
      setWrong({ email: `${title}. ${text}` });
      // It can be the invitation of a moment ago, whose answer was lost.
      onChanged();
      return;
    }
    const named = FIELDS.filter((field) => failure.fields[field]);
    setWrong(Object.fromEntries(named.map((field) => [field, WRONG[field]])));
    if (named.length === 0) setTrouble(troubleOf(failure));
    // A role that isn't there any more.
    else if (named.includes('role')) onChanged();
  };

  const send = (): void => {
    const [name, phone, email] = [typed.name.trim(), typed.phone.trim(), typed.email.trim()];
    const missing: Wrong = {
      ...(name === '' ? { name: WRONG.name } : {}),
      ...(email === '' ? { email: WRONG.email } : {}),
      ...(typed.role === '' ? { role: WRONG.role } : {}),
    };
    setWrong(missing);
    setTrouble(undefined);
    if (Object.keys(missing).length > 0) return;
    const body: NewStaff = { name, email, ...(phone === '' ? {} : { phone }), role: typed.role };
    run(async () => {
      const answer = await confirm.sure(() => api('inviteStaff', { body, key: keyFor(body) }));
      if (answer === 'stopped') return undefined;
      if (answer.ok) {
        worked();
        onSent(name);
      } else refused(answer);
      return undefined;
    });
  };

  const role = roles.find(({ id }) => id === typed.role);
  const common = { autoComplete: 'off', readOnly: busy };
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
      <p className="ct-body-default text-text-secondary">They get an email with a link to set their password.</p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      <form
        ref={form}
        id={formId}
        noValidate
        className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2 lg:gap-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <div className="lg:col-span-2">
          <Input
            {...common}
            label="Full name"
            maxLength={100}
            value={typed.name}
            onChange={change('name')}
            error={wrong.name}
          />
        </div>
        <Input
          {...common}
          label="Phone number (optional)"
          type="tel"
          maxLength={30}
          value={typed.phone}
          onChange={change('phone')}
          error={wrong.phone}
        />
        <Input
          {...common}
          label="Email"
          type="email"
          autoCapitalize="none"
          spellCheck={false}
          value={typed.email}
          onChange={change('email')}
          error={wrong.email}
        />
        <div className="min-w-0 lg:col-span-2">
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
      </form>
      {role ? <Banner title={`What ${role.name} can do`}>{roleText(role)}</Banner> : null}
    </Dialog>
  );
}
