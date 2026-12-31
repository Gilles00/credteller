'use client';

import { UserCog } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import {
  TroubleBanner,
  api,
  troubleOf,
  useForget,
  useOnceKey,
  useOneAtATime,
  useRead,
  type Trouble,
} from '@credteller/account';
import type { NewStaffRole, StaffRight, StaffRole, StaffRoles } from '@credteller/api-client';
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
  type Segment,
} from '@credteller/ui';

import { ConsoleFrame } from '../../../console-frame.tsx';
import { useMe } from '../../../me.ts';
import { WithReason } from '../../[id]/with-reason.tsx';
import { useStaffConfirm } from '../../confirm.ts';
import { FEATURES, roleText } from '../../staff-words.ts';
import { ROLES } from '../../tabs.tsx';
import { EXTRA, HELP, NOTHING, NO_OR_YES, inShort, kindOf, levelsFor, whoHasIt } from '../role-words.ts';

const NAME = 'Type a name, on one line.';

/** Figma, Admin 35. Without an id it makes a role. For a main admin only: nothing is asked for anyone else. */
export function RolePage({ id }: { id?: string }): ReactNode {
  const { me } = useMe();
  return me?.is_main_admin ? <ForAMainAdmin id={id} /> : <ConsoleFrame page="users">{() => null}</ConsoleFrame>;
}

function ForAMainAdmin({ id }: { id: string | undefined }): ReactNode {
  // Not kept: a change begins with what is true now, and never with what was true at an earlier visit. Under a name of its own,
  // so that `done` below doesn't empty the page before the next one is there.
  const { data, error, refetch } = useRead(['staff-roles of one page'], (signal) => api('staffRoles', { signal }), {
    keep: false,
    again: false,
  });
  const role = data?.roles.find((one) => one.id === id);
  const formId = useId();
  const [busy, run] = useOneAtATime();
  const title = id === undefined ? 'Create a role' : role?.name;
  const ready = data && (id === undefined || role);
  return (
    <ConsoleFrame
      page="users"
      around={() => ({
        back: { href: ROLES, label: 'Back' },
        ...(title === undefined ? {} : { title, heading: title }),
        ...(role ? { detail: `${kindOf(role)} · ${whoHasIt(role)}` } : {}),
        ...(id === undefined ? { detail: 'Choose what this role can see and what it can change.' } : {}),
        ...(ready && !role?.is_main_admin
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
      {() => {
        if (role?.is_main_admin) return <MainAdmin role={role} />;
        if (ready) {
          return <RoleForm all={data} role={role} formId={formId} busy={busy} run={run} onChanged={refetch} />;
        }
        if (data) {
          return (
            <EmptyList
              icon={UserCog}
              title="This role isn't there any more"
              actions={
                <Link href={ROLES} className={buttonClasses()}>
                  See the roles
                </Link>
              }
            >
              It was taken away.
            </EmptyList>
          );
        }
        return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
      }}
    </ConsoleFrame>
  );
}

const Stays = (): ReactNode => (
  <Banner title="Users and roles stay with Main admins">No other role can add users or change what they can do.</Banner>
);

/** Not drawn. Nobody can change this one, so there is nothing to choose. */
const MainAdmin = ({ role }: { role: StaffRole }): ReactNode => (
  <>
    <Card>
      <h2 className="ct-heading-h4 mb-3">What it can do</h2>
      <p className="ct-body-default text-text-secondary">{roleText(role)}</p>
    </Card>
    <Stays />
  </>
);

interface RoleFormProps {
  all: StaffRoles;
  /** Not there for a new one. */
  role: StaffRole | undefined;
  formId: string;
  busy: boolean;
  run: ReturnType<typeof useOneAtATime>[1];
  onChanged: () => void;
}

function RoleForm({ all, role, formId, busy, run, onChanged }: RoleFormProps): ReactNode {
  const [version] = useState(role?.version ?? '');
  const [name, setName] = useState(role?.name ?? '');
  const [access, setAccess] = useState(role?.access ?? NOTHING);
  const [rights, setRights] = useState<readonly StaffRight[]>(role?.rights ?? []);
  const [from, setFrom] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [needsFlags, setNeedsFlags] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const [asking, setAsking] = useState<'save' | 'take away'>();
  const { keyFor } = useOnceKey();
  const form = useRef<HTMLFormElement>(null);
  const forget = useForget();
  const router = useRouter();
  const say = useMessage();
  const confirm = useStaffConfirm();

  // The buttons can be far below it, on a phone.
  useEffect(() => {
    if (trouble || needsFlags) form.current?.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' });
  }, [trouble, needsFlags]);

  const done = (text: string): void => {
    // Whoever has the role can do something else now, and its name is on their page.
    for (const key of ['staff-roles', 'staff', 'staff-user']) forget([key]);
    say(text);
    router.push(ROLES);
  };
  const wrongName = (text: string): void => {
    setWrong(text);
    // So that a screen reader reads out why.
    form.current?.querySelector<HTMLElement>('input[type=text]')?.focus();
  };
  const onlySeen = (level: 'no' | 'see' | 'change'): 'no' | 'see' => (level === 'no' ? 'no' : 'see');
  const body: NewStaffRole = {
    name: name.trim(),
    // There is nothing to change in these two.
    access: { ...access, network: onlySeen(access.network), audit_log: onlySeen(access.audit_log) },
    rights: EXTRA.map(({ right }) => right).filter((right) => rights.includes(right)),
  };
  // Another main admin changed it since this page was opened, and the API refuses what is sent from here. When it is what is
  // chosen here, it is this change, of which the answer got lost: sending it again is right.
  const changed = !!role && role.version !== version && !isSame(role, body);
  const make = (): void => {
    run(async () => {
      const answer = await confirm.sure(() => api('makeStaffRole', { body, key: keyFor(body) }));
      if (answer === 'stopped') return undefined;
      if (answer.ok) {
        done('The role is there');
        return 'leaving';
      }
      if (answer.code === 'ROLE_NAME_IN_USE') {
        const { title, text } = wordsFor(answer.code);
        wrongName(`${title}. ${text}`);
      } else if (answer.fields.name) wrongName(NAME);
      else setTrouble(troubleOf(answer));
      return undefined;
    });
  };
  const save = (): void => {
    const suspends = rights.includes('suspend_lender') && access.flags !== 'change';
    setWrong(undefined);
    setTrouble(undefined);
    setNeedsFlags(suspends);
    if (body.name === '') wrongName(NAME);
    else if (suspends || changed) return;
    else if (role) setAsking('save');
    else make();
  };
  const asked = {
    confirm,
    onChanged,
    onClose: () => {
      setAsking(undefined);
    },
  };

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
          {changed ? (
            <Banner tone="warning" title="This role was changed a moment ago">
              What you chose here isn&apos;t saved. Go back and open the role again to see how it is now.
            </Banner>
          ) : null}
          {needsFlags ? (
            <Banner tone="error" title="Suspend a lender needs Change on Flags">
              Choose Change for Flags, or No for Suspend a lender.
            </Banner>
          ) : null}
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
                  options={all.roles
                    .filter((one) => !one.is_main_admin)
                    .map((one) => ({ value: one.id, label: one.name }))}
                  disabled={busy}
                  value={from}
                  onChange={(event) => {
                    const start = all.roles.find((one) => one.id === event.target.value);
                    setFrom(event.target.value);
                    setAccess(start?.access ?? NOTHING);
                    setRights(start?.rights ?? []);
                    setNeedsFlags(false);
                  }}
                />
              )}
            </div>
          </section>
          <section className={CARD}>
            <h2 className="ct-heading-h4 mb-4 lg:mb-3">What it can do</h2>
            <div className="flex flex-col gap-3">
              {FEATURES.map(({ feature, name: called }) => (
                <Choice
                  key={feature}
                  name={called}
                  help={HELP[feature]}
                  options={levelsFor(feature)}
                  value={access[feature]}
                  disabled={busy}
                  onChange={(level) => {
                    setAccess((now) => ({ ...now, [feature]: level }));
                    setNeedsFlags(false);
                  }}
                />
              ))}
            </div>
          </section>
          <section className={CARD}>
            <h2 className="ct-heading-h4 mb-4 lg:mb-3">Extra rights</h2>
            <div className="flex flex-col gap-3">
              {EXTRA.map(({ right, name: called, help }) => (
                <Choice
                  key={right}
                  name={called}
                  help={help}
                  options={NO_OR_YES}
                  value={rights.includes(right) ? 'yes' : 'no'}
                  disabled={busy}
                  onChange={(yes) => {
                    setRights((now) => [...now.filter((one) => one !== right), ...(yes === 'yes' ? [right] : [])]);
                    setNeedsFlags(false);
                  }}
                />
              ))}
            </div>
          </section>
        </form>
        <div className="flex min-w-0 flex-col gap-4 lg:gap-6">
          <Card className="max-lg:hidden">
            <h2 className="ct-heading-h4 mb-3">In short</h2>
            <p className="ct-body-default wrap-anywhere text-text-secondary">
              {inShort(name, { access, rights: body.rights })}
            </p>
          </Card>
          <Stays />
          {role?.ready_made === null ? (
            <TakeAway
              role={role}
              disabled={busy}
              onTake={() => {
                setAsking('take away');
              }}
            />
          ) : null}
        </div>
      </div>
      {role && asking === 'save' ? (
        <WithReason
          {...asked}
          title={`Change ${role.name}?`}
          does="Save role"
          chosen={JSON.stringify(body)}
          notYet={changed}
          send={(reason, key) =>
            api('saveStaffRole', { path: { id: role.id }, body: { ...body, reason, version }, key })
          }
          onDone={() => {
            done('The role is changed');
          }}
        >
          {() => <p className="ct-body-default text-text-secondary">{whoHears(role)}</p>}
        </WithReason>
      ) : null}
      {role && asking === 'take away' ? (
        <WithReason
          {...asked}
          title={`Take away ${role.name}?`}
          does="Take away"
          send={(reason, key) => api('takeStaffRoleAway', { path: { id: role.id }, body: { reason }, key })}
          onDone={() => {
            done('The role is taken away');
          }}
        >
          {/* Someone can get it meanwhile. Then the answer above this says so. */}
          {() => (
            <p className="ct-body-default text-text-secondary">
              {role.users + role.users_off > 0 ? `${whoHasIt(role)}.` : "Nobody has this role. It can't be undone."}
            </p>
          )}
        </WithReason>
      ) : null}
      {confirm.dialog}
    </>
  );
}

/** The same name, levels and rights. The API gives the rights in another order than they are chosen. */
const isSame = (one: Can, other: Can): boolean =>
  one.name === other.name &&
  FEATURES.every(({ feature }) => one.access[feature] === other.access[feature]) &&
  EXTRA.every(({ right }) => one.rights.includes(right) === other.rights.includes(right));
interface Can {
  name: string;
  access: { readonly [feature in keyof StaffRole['access']]?: string };
  rights: readonly StaffRight[];
}

const whoHears = ({ users, users_off: off }: StaffRole): string =>
  users + off === 0
    ? 'Nobody has this role yet.'
    : `${whoHasIt({ users, users_off: off })}. The change works at once. Everyone who can sign in with this role hears it by email, at most once an hour.`;

// A card on a desktop, and nothing around it on a phone.
const CARD = 'lg:rounded-lg lg:border lg:border-border-default lg:bg-surface-card lg:p-6';

interface ChoiceProps<Value extends string> {
  name: string;
  help: string;
  options: readonly Segment<Value>[];
  value: Value;
  disabled: boolean;
  onChange: (value: Value) => void;
}

function Choice<Value extends string>({ name, help, ...segments }: ChoiceProps<Value>): ReactNode {
  const helpId = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <span aria-hidden className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="ct-body-default">{name}</span>
        <span id={helpId} className="ct-caption-default text-text-secondary">
          {help}
        </span>
      </span>
      <Segments legend={name} describedBy={helpId} {...segments} />
    </div>
  );
}

interface TakeAwayProps {
  role: StaffRole;
  disabled: boolean;
  onTake: () => void;
}

/** Not drawn: as the lender's. Only for a role that a main admin made. */
function TakeAway({ role, disabled, onTake }: TakeAwayProps): ReactNode {
  const someone = role.users + role.users_off > 0;
  return (
    <Card>
      <h2 className="ct-heading-h4 mb-3">Take this role away</h2>
      <p className="ct-body-default text-text-secondary">
        {someone
          ? `${whoHasIt(role)}. Give them another role first. When someone is only invited, cancel the invitation.`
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
