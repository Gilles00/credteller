'use client';

import { UserCog } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import {
  TroubleBanner,
  api,
  troubleOf,
  useConfirm,
  useForget,
  useOnceKey,
  useOneAtATime,
  useRead,
  type Trouble,
} from '@credteller/account';
import type { Failure, LenderAccess, Roles, SaveRole } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import {
  Banner,
  Button,
  Card,
  DidNotLoad,
  EmptyList,
  Input,
  Link,
  Loading,
  Segments,
  Select,
  buttonClasses,
  cn,
  useMessage,
} from '@credteller/ui';

import { LenderFrame } from '../../../lender-frame.tsx';
import { useMe, type Me } from '../../../me.ts';
import { Sure } from '../../sure.tsx';
import { ROLES } from '../../users-and-roles.tsx';
import { FEATURES } from '../../users/user-words.ts';
import { HELP, inShort, kindOf, levelsFor, planOf, whoHasIt, type Feature, type Role } from '../role-words.ts';

const NOTHING = Object.fromEntries(FEATURES.map(({ feature }) => [feature, 'no'])) as LenderAccess;
const NAME = 'Type a name, on one line.';

/** Figma, Users and roles 10 and 12. Without an id it makes a role. For the owner only: nothing is asked for anyone else. */
export function RolePage({ id }: { id?: string }): ReactNode {
  const { me } = useMe();
  return me?.is_owner ? <ForTheOwner id={id} /> : <LenderFrame page="users">{() => null}</LenderFrame>;
}

function ForTheOwner({ id }: { id: string | undefined }): ReactNode {
  // Not kept: a change begins with what is true now, and never with what was true at an earlier visit. Under a name of its own,
  // so that `done` below doesn't empty the page before the next one is there.
  const { data, error, refetch } = useRead(['roles of one page'], (signal) => api('roles', { signal }), {
    keep: false,
    again: false,
  });
  const role = data?.roles.find((one) => one.id === id);
  const formId = useId();
  const [busy, run] = useOneAtATime();
  const title = id === undefined ? 'Create a role' : role?.name;
  const ready = data && (id === undefined || role);
  return (
    <LenderFrame
      page="users"
      around={() => ({
        back: { href: ROLES, label: 'Back' },
        ...(title === undefined ? {} : { title, heading: title }),
        ...(role ? { detail: `${role.ready_made ? 'Ready-made role' : kindOf(role)} · ${whoHasIt(role)}` } : {}),
        ...(id === undefined ? { detail: 'Choose what this role can see and what it can change.' } : {}),
        ...(ready
          ? {
              action: (
                <div className="flex shrink-0 flex-col gap-2 lg:flex-row-reverse lg:gap-3">
                  <Button type="submit" form={formId} loading={busy}>
                    Save role
                  </Button>
                  <Link href={ROLES} className={buttonClasses('secondary')}>
                    Cancel
                  </Link>
                </div>
              ),
            }
          : {}),
      })}
    >
      {(me) =>
        ready ? (
          <RoleForm me={me} all={data} role={role} formId={formId} busy={busy} run={run} onChanged={refetch} />
        ) : data ? (
          <EmptyList
            icon={UserCog}
            title="This role isn't there any more"
            actions={
              <Link href={ROLES} className={buttonClasses()}>
                See the roles
              </Link>
            }
          >
            It was changed or taken away.
          </EmptyList>
        ) : error ? (
          <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad>
        ) : (
          <Loading />
        )
      }
    </LenderFrame>
  );
}

interface RoleFormProps {
  me: Me;
  all: Roles;
  /** Not there for a new one. */
  role: Role | undefined;
  formId: string;
  busy: boolean;
  run: ReturnType<typeof useOneAtATime>[1];
  onChanged: () => void;
}

function RoleForm({ me, all, role, formId, busy, run, onChanged }: RoleFormProps): ReactNode {
  const [name, setName] = useState(role?.name ?? '');
  const [access, setAccess] = useState<LenderAccess>(role?.access ?? NOTHING);
  const [from, setFrom] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [trouble, setTrouble] = useState<Trouble>();
  const [taking, setTaking] = useState(false);
  const { keyFor } = useOnceKey();
  const form = useRef<HTMLFormElement>(null);
  const forget = useForget();
  const router = useRouter();
  const say = useMessage();
  const confirm = useConfirm({
    start: () => api('startConfirm'),
    confirm: (typed) => api('confirm', { body: { typed } }),
  });

  // The buttons can be far below it, on a phone.
  useEffect(() => {
    if (trouble) form.current?.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' });
  }, [trouble]);

  const done = (text: string): void => {
    // Whoever has the role can do something else now, and its name is on their page.
    for (const key of ['roles', 'users', 'user']) forget([key]);
    say(text);
    router.push(ROLES);
  };
  const wrongName = (text: string): void => {
    setWrong(text);
    // So that a screen reader reads out why.
    form.current?.querySelector<HTMLElement>('input[type=text]')?.focus();
  };
  const refused = (failure: Failure): void => {
    if (failure.code === 'ROLE_NAME_IN_USE') {
      const { title, text } = wordsFor(failure.code);
      wrongName(`${title}. ${text}`);
    } else if (failure.fields['name']) wrongName(NAME);
    else {
      setTrouble(troubleOf(failure));
      // It can be changed or gone. Then the page says so.
      if (failure.code === 'CONFLICT' || failure.code === 'VALIDATION_FAILED') onChanged();
    }
  };
  const save = (): void => {
    setWrong(undefined);
    setTrouble(undefined);
    if (name.trim() === '') {
      wrongName(NAME);
      return;
    }
    const levels = Object.fromEntries(all.features.map((feature) => [feature, access[feature]]));
    const body: SaveRole = { name: name.trim(), access: levels };
    run(async () => {
      const answer = await confirm.sure<{ id: string }>(() =>
        role
          ? api('changeRole', { path: { id: role.id }, body, key: keyFor(body) })
          : api('makeRole', { body, key: keyFor(body) }),
      );
      if (answer === 'stopped') return undefined;
      if (answer.ok) {
        done(role ? 'The role is changed' : 'The role is there');
        return 'leaving';
      }
      refused(answer);
      return undefined;
    });
  };

  const includes = (feature: Feature): boolean => all.features.includes(feature);
  return (
    <>
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start lg:gap-6">
        <form
          ref={form}
          id={formId}
          noValidate
          className="flex min-w-0 flex-col gap-4 lg:gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          {trouble ? <TroubleBanner trouble={trouble} /> : null}
          <section className={CARD}>
            <h2 className="ct-heading-h4 mb-3 max-lg:sr-only">Role</h2>
            <div className={cn('grid gap-4 lg:items-start lg:gap-3', role ? undefined : 'lg:grid-cols-2')}>
              <Input
                label="Name"
                type="text"
                autoComplete="off"
                maxLength={100}
                readOnly={busy}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setWrong(undefined);
                }}
                error={wrong}
              />
              {role ? null : (
                <Select
                  label="Start from"
                  placeholder="Choose a role"
                  options={all.roles.map((one) => ({ value: one.id, label: one.name }))}
                  disabled={busy}
                  value={from}
                  onChange={(event) => {
                    setFrom(event.target.value);
                    setAccess(all.roles.find((one) => one.id === event.target.value)?.access ?? NOTHING);
                  }}
                />
              )}
            </div>
          </section>
          <section className={CARD}>
            <h2 className="ct-heading-h4 mb-4 lg:mb-3">What it can do</h2>
            <div className="flex flex-col gap-3">
              {FEATURES.filter(({ feature }) => includes(feature)).map(({ feature, name: called }) => {
                const help = HELP[feature];
                return (
                  <div key={feature} className="flex items-center justify-between gap-3">
                    <span aria-hidden className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="ct-body-default">{called}</span>
                      {help ? (
                        <span
                          id={`${formId}-${feature}`}
                          className={cn(
                            'ct-caption-default text-text-secondary',
                            help.alsoOnPhone ? undefined : 'max-lg:hidden',
                          )}
                        >
                          {help.text}
                        </span>
                      ) : null}
                    </span>
                    <Segments
                      legend={called}
                      describedBy={help ? `${formId}-${feature}` : undefined}
                      options={levelsFor(feature)}
                      value={access[feature]}
                      disabled={busy}
                      onChange={(level) => {
                        setAccess((now) => ({ ...now, [feature]: level }));
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        </form>
        <div className="flex min-w-0 flex-col gap-4 lg:gap-6">
          <Card className="max-lg:hidden">
            <h2 className="ct-heading-h4 mb-3">In short</h2>
            <p className="ct-body-default wrap-anywhere text-text-secondary">{inShort(name, access, all.features)}</p>
          </Card>
          {me.plan === 'network-only' ? (
            <Banner title={`Only what ${planOf(me)} includes`}>
              Loan management adds collections, applications, loans and reports to every role.
            </Banner>
          ) : (
            <Banner title="Users and roles stay with you">Only the owner can add users and change roles.</Banner>
          )}
          {role && !role.ready_made ? (
            <TakeAway
              role={role}
              disabled={busy}
              onTake={() => {
                setTaking(true);
              }}
            />
          ) : null}
        </div>
      </div>
      {role && taking ? (
        <Sure
          title={`Take away ${role.name}?`}
          does="Take away"
          send={(key) => api('takeRoleAway', { path: { id: role.id }, key })}
          confirm={confirm}
          onDone={() => {
            done('The role is taken away');
          }}
          onChanged={onChanged}
          onClose={() => {
            setTaking(false);
          }}
        >
          {/* Someone can get it meanwhile. Then the answer above this says so. */}
          <p className="ct-body-default text-text-secondary">
            {role.users + role.users_off > 0
              ? whoHasIt(role) + '.'
              : role.made_from === null
                ? "Nobody has this role. It can't be undone."
                : `Nobody has this role. The ready-made ${role.made_from} is there again.`}
          </p>
        </Sure>
      ) : null}
      {confirm.dialog}
    </>
  );
}

// A card on a desktop, and nothing around it on a phone.
const CARD = 'lg:rounded-lg lg:border lg:border-border-default lg:bg-surface-card lg:p-6';

/** Not drawn. Only for a role that the owner made or changed. */
function TakeAway({ role, disabled, onTake }: { role: Role; disabled: boolean; onTake: () => void }): ReactNode {
  const someone = role.users + role.users_off > 0;
  return (
    <Card>
      <h2 className="ct-heading-h4 mb-3">Take this role away</h2>
      <p className="ct-body-default text-text-secondary">
        {someone
          ? `${whoHasIt(role)}. Give them another role first.`
          : 'Nobody has this role, so you can take it away.'}
      </p>
      {someone ? null : (
        <Button variant="secondary" className="mt-4" disabled={disabled} onClick={onTake}>
          Take away
        </Button>
      )}
    </Card>
  );
}
