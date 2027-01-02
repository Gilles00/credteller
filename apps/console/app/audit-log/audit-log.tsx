'use client';

import { Clock, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { ShowMore, api, goToSignIn, useRead, useReadPages } from '@credteller/account';
import type { Failure, StaffAuditLog, StaffLines } from '@credteller/api-client';
import { forAFile, dayAndTime } from '@credteller/core/when';
import { wordsFor } from '@credteller/core/words';
import {
  Banner,
  Button,
  DataTable,
  DidNotLoad,
  EmptyList,
  Filters,
  LINK,
  Link,
  Loading,
  SearchField,
  type Column,
} from '@credteller/ui';

import { ConsoleFrame } from '../console-frame.tsx';
import { fileOf, readAll, save, type Asked } from './file.ts';
import { aboutOf, detailsOf, pageOf, whatOf, type Line } from './line-words.ts';

/** Figma, Admin 15. */
export function AuditLogPage(): ReactNode {
  const [typed, setTyped] = useState('');
  const [only, setOnly] = useState<Only>('all');
  const [failure, setFailure] = useState<Failure>();
  return (
    <ConsoleFrame
      page="auditLog"
      around={() => ({
        detail: "Every admin action, settings change, payment, suspension and NIN reveal. It can't be edited.",
        action: <Export typed={typed} only={only} onFailure={setFailure} />,
      })}
    >
      {() => (
        <>
          {failure ? (
            <Banner tone="error" title="The file wasn't made">
              {wordsFor(failure.code).text}
            </Banner>
          ) : null}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
            <div className="lg:w-81">
              <SearchField label="Name of a member of staff" value={typed} onChange={setTyped} />
            </div>
            <Filters legend="Which lines" options={CHIPS} value={only} onChange={setOnly} />
          </div>
          <Lines typed={typed} only={only} />
        </>
      )}
    </ConsoleFrame>
  );
}

type Only = 'all' | StaffLines;
const CHIPS: readonly { value: Only; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'users', label: 'Users' },
];

// Who did it isn't for this person to know. No line has that today.
const NOT_KNOWN = 'Not known';

// As many as the API takes in one question.
const MOST_PEOPLE = 30;

type Found = { asked: Asked } | 'nobody' | 'too many';

/** What was typed stays in this browser. Only the ids of who has that name go to the API. */
function find(people: StaffAuditLog['people'], typed: string, only: Only): Found {
  const text = typed.trim().toLowerCase();
  const chip = only === 'all' ? {} : { only };
  if (text === '') return { asked: chip };
  const person = people.filter(({ name }) => name.toLowerCase().includes(text)).map(({ id }) => id);
  if (person.length === 0) return 'nobody';
  return person.length > MOST_PEOPLE ? 'too many' : { asked: { ...chip, person } };
}

const usePeople = () =>
  useRead(['audit-log-people'], (signal) => api('staffAuditLog', { query: { lines: 1 }, signal }));

/** The text as it is when someone stops typing for a moment, so that not every letter asks the API. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(text);
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);
  return settled;
}

interface SearchProps {
  typed: string;
  only: Only;
}

function Lines({ typed, only }: SearchProps): ReactNode {
  const { data, error, refetch } = usePeople();
  const settled = useSettled(typed);
  if (!data) {
    return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
  }
  const found = find(data.people, settled, only);
  if (found === 'nobody') {
    return (
      <div role="status">
        <EmptyList icon={Search} title="Nobody found" className="pt-8">
          Nobody of the staff has this name. Check what you typed.
        </EmptyList>
      </div>
    );
  }
  if (found === 'too many') {
    return (
      <div role="status">
        <EmptyList icon={Search} title="Too many people" className="pt-8">
          More than {MOST_PEOPLE} people have this in their name. Type more of it.
        </EmptyList>
      </div>
    );
  }
  return <LineList asked={found.asked} />;
}

function LineList({ asked }: { asked: Asked }): ReactNode {
  const read = useReadPages(['audit-log', asked], (after, signal) =>
    api('staffAuditLog', { query: { ...asked, ...(after === undefined ? {} : { after }) }, signal }),
  );
  if (!read.pages) {
    const { error, refetch } = read;
    return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
  }
  const columns: Column<Line>[] = [
    { key: 'when', header: 'When', cell: ({ at }) => <span className="whitespace-nowrap">{dayAndTime(at)}</span> },
    {
      key: 'who',
      header: 'Admin',
      cell: (line) => (
        <span className="block min-w-32">
          <Who line={line} />
        </span>
      ),
    },
    {
      key: 'what',
      header: 'Action',
      cell: ({ action }) => <span className="ct-body-default-medium">{whatOf(action)}</span>,
    },
    { key: 'details', header: 'Details', cell: (line) => <Details line={line} /> },
  ];
  return (
    <>
      <DataTable
        label="Audit log"
        columns={columns}
        rows={read.pages.flatMap(({ lines }) => lines)}
        rowKey={({ id }) => id}
        empty={
          asked.person ? (
            <EmptyList icon={Search} title="Nothing found" className="pt-8">
              Nothing was done by or to who has this name.
            </EmptyList>
          ) : (
            <EmptyList icon={Clock} title="Nothing yet" className="pt-8">
              Each thing that staff do in this console shows here, with who did it and when.
            </EmptyList>
          )
        }
        phoneRow={(line) => ({
          title: whatOf(line.action),
          detail: [dayAndTime(line.at), `by ${line.who ?? 'someone not known'}`, aboutOf(line), ...detailsOf(line)]
            .filter(Boolean)
            .join(' · '),
          href: pageOf(line),
        })}
      />
      <ShowMore {...read} />
    </>
  );
}

/** What someone did themselves has no name in Details, so theirs leads to the user. */
function Who({ line }: { line: Line }): ReactNode {
  const page = aboutOf(line) === undefined ? pageOf(line) : undefined;
  return page ? (
    <Link href={page} className={LINK}>
      {line.who}
    </Link>
  ) : (
    (line.who ?? NOT_KNOWN)
  );
}

function Details({ line }: { line: Line }): ReactNode {
  const [about, page, rest] = [aboutOf(line), pageOf(line), detailsOf(line).join(' · ')];
  return (
    <span className="wrap-anywhere">
      {about && page ? (
        <Link href={page} className={LINK}>
          {about}
        </Link>
      ) : (
        about
      )}
      {about && rest ? ' · ' : null}
      {rest}
    </span>
  );
}

/** Every line that the page would show, not only those that are on the screen. */
function Export({ typed, only, onFailure }: SearchProps & { onFailure: (failure?: Failure) => void }): ReactNode {
  const { data } = usePeople();
  const [busy, setBusy] = useState(false);
  const found = data ? find(data.people, typed, only) : 'nobody';
  const asked = typeof found === 'string' ? undefined : found.asked;
  const make = async (what: Asked): Promise<void> => {
    setBusy(true);
    onFailure(undefined);
    const answer = await readAll(what);
    if (!answer.ok && answer.code === 'NOT_SIGNED_IN') {
      goToSignIn(); // Nothing of the list stays on the screen.
      return;
    }
    setBusy(false);
    if (answer.ok) save(`audit-log-${forAFile(new Date().toISOString()).slice(0, 10)}.csv`, fileOf(answer.data));
    else onFailure(answer);
  };
  return (
    <Button
      variant="secondary"
      className="shrink-0"
      loading={busy}
      disabled={!asked}
      onClick={() => {
        if (asked) void make(asked);
      }}
    >
      Export CSV
    </Button>
  );
}
