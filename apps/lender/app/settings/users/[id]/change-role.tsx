'use client';

import { useId, useState, type ReactNode } from 'react';

import {
  TroubleBanner,
  api,
  troubleOf,
  useOnceKey,
  useOneAtATime,
  useRead,
  type Confirm,
  type Trouble,
} from '@credteller/account';
import type { OneUser } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { Banner, Button, Dialog, DidNotLoad, Loading, Select } from '@credteller/ui';

import type { Me } from '../../../me.ts';
import { branchesOf, everyBranch, firstName, whatChanges } from '../user-words.ts';

const EVERY = 'every';
// Some of the branches, more than one: only what they have already.
const AS_NOW = 'now';

export interface ChangeRoleProps {
  me: Me;
  user: OneUser;
  confirm: Confirm;
  onDone: () => void;
  /** Something is different from what the page says. */
  onChanged: () => void;
  onClose: () => void;
}

function branchNow({ branches, branch_ids: ids }: OneUser, me: Me): string {
  if (branches === null || ids.length === me.branches.length) return EVERY;
  return ids.length === 1 ? (ids[0] ?? AS_NOW) : AS_NOW;
}

/** Figma, Users and roles 7. */
export function ChangeRole({ me, user, confirm, onDone, onChanged, onClose }: ChangeRoleProps): ReactNode {
  const { data, error, refetch } = useRead(['users'], (signal) => api('users', { signal }));
  const [role, setRole] = useState(user.role_id);
  const [branch, setBranch] = useState(() => branchNow(user, me));
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, run] = useOneAtATime();
  const { keyFor } = useOnceKey();
  const formId = useId();
  const first = firstName(user.name);
  const now = branchesOf(user, me);

  // The one they have can be one that isn't given any more.
  const roles = [
    ...(data && !data.roles.some(({ id }) => id === user.role_id)
      ? [{ id: user.role_id, name: user.role, access: user.access }]
      : []),
    ...(data?.roles ?? []),
  ];
  const chosen = roles.find(({ id }) => id === role);
  const [, second] = me.branches;
  const where =
    branch === AS_NOW ? now : branch === EVERY ? everyBranch(me) : me.branches.find(({ id }) => id === branch)?.name;
  const same = role === user.role_id && branch === branchNow(user, me);

  const save = (): void => {
    if (same) {
      onClose();
      return;
    }
    const branches =
      branch === AS_NOW ? user.branch_ids : branch === EVERY ? me.branches.map(({ id }) => id) : [branch];
    const body = { role, branches };
    run(async () => {
      setTrouble(undefined);
      const answer = await confirm.sure(() => api('changeUser', { path: { id: user.id }, body, key: keyFor(body) }));
      if (answer === 'stopped') return undefined;
      if (answer.ok) onDone();
      else {
        setTrouble(troubleOf(answer));
        // A role, a branch or a user that isn't there any more.
        if (answer.code === 'CONFLICT' || answer.code === 'VALIDATION_FAILED') {
          onChanged();
          refetch();
        }
      }
      return undefined;
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title={`Change ${first}'s role`}
      primary={
        <Button type="submit" form={formId} loading={busy} disabled={!data}>
          Change role
        </Button>
      }
      secondary={
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      }
    >
      <p className="ct-body-default text-text-secondary">
        Now: {user.role} at {now}.
      </p>
      {trouble ? <TroubleBanner trouble={trouble} /> : null}
      {data ? (
        <>
          <form
            id={formId}
            className="grid grid-cols-2 items-start gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <div className="min-w-0">
              <Select
                label="New role"
                options={roles.map(({ id, name }) => ({ value: id, label: name }))}
                disabled={busy}
                value={role}
                onChange={(event) => {
                  setRole(event.target.value);
                }}
              />
            </div>
            <div className="min-w-0">
              <Select
                label="Branch"
                options={[
                  ...(branchNow(user, me) === AS_NOW ? [{ value: AS_NOW, label: now }] : []),
                  ...(second ? me.branches.map(({ id, name }) => ({ value: id, label: name })) : []),
                  { value: EVERY, label: everyBranch(me) },
                ]}
                disabled={busy}
                value={branch}
                onChange={(event) => {
                  setBranch(event.target.value);
                }}
              />
            </div>
          </form>
          {/* Always there, because a screen reader only reads out what changes in it. */}
          <div role="status">
            <Banner title={`What changes for ${first}`}>
              {same || !chosen || !where
                ? 'Nothing yet. Choose another role or branch.'
                : whatChanges(first, user.access, chosen.access, { from: now, to: where })}
            </Banner>
          </div>
        </>
      ) : error ? (
        <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad>
      ) : (
        <Loading />
      )}
    </Dialog>
  );
}
