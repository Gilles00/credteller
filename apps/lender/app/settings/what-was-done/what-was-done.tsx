'use client';

import { History } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { ShowMore, api, useReadPages } from '@credteller/account';
import type { LenderLines } from '@credteller/api-client';
import { inARow } from '@credteller/core/text';
import { dayAndTime } from '@credteller/core/when';
import { wordsFor } from '@credteller/core/words';
import { DataTable, DidNotLoad, EmptyList, Filters, LINK, Link, Loading, type Column } from '@credteller/ui';

import { LenderFrame } from '../../lender-frame.tsx';
import type { Me } from '../../me.ts';
import { everyBranch } from '../users/user-words.ts';
import { aboutOf, detailsOf, pageOf, whatOf, type Line } from './line-words.ts';

/** Figma, Settings and reports 18. For the owner, and for who approves loans: the lines of their branches. */
export function WhatWasDonePage(): ReactNode {
  return (
    <LenderFrame
      page="whatWasDone"
      around={(me) => ({
        detail: `${me.is_owner ? everyBranch(me) : inARow(me.branches.map(({ name }) => name))}. For the owner and branch managers.`,
      })}
    >
      {(me) => <Lines me={me} />}
    </LenderFrame>
  );
}

// Who did it isn't for this person to know. No line has that today.
const NOT_KNOWN = 'Not known';

type Only = 'everything' | LenderLines;
const CHIPS: readonly { value: Only; label: string }[] = [
  { value: 'everything', label: 'Everything' },
  { value: 'cancelled_or_changed', label: 'Cancelled or changed' },
  { value: 'users', label: 'Users' },
];

function Lines({ me }: { me: Me }): ReactNode {
  const [only, setOnly] = useState<Only>('everything');
  return (
    <>
      <Filters
        legend="Which lines"
        // What was done to users is the owner's to know.
        options={CHIPS.filter(({ value }) => value !== 'users' || me.is_owner)}
        value={only}
        onChange={setOnly}
      />
      <LineList key={only} me={me} only={only} />
    </>
  );
}

function LineList({ me, only }: { me: Me; only: Only }): ReactNode {
  const read = useReadPages(['what-was-done', only], (after, signal) =>
    api('whatWasDone', {
      query: { ...(after === undefined ? {} : { after }), ...(only === 'everything' ? {} : { only }) },
      signal,
    }),
  );
  if (!read.pages) {
    const { error, refetch } = read;
    return error ? <DidNotLoad onRetry={refetch}>{wordsFor(error.failure.code).text}</DidNotLoad> : <Loading />;
  }
  const columns: Column<Line>[] = [
    {
      key: 'when',
      header: 'When',
      cell: ({ at }) => <span className="ct-body-default-medium whitespace-nowrap">{dayAndTime(at)}</span>,
    },
    { key: 'who', header: 'Who', cell: (line) => <Who line={line} /> },
    { key: 'what', header: 'What', cell: ({ action }) => whatOf(action) },
    { key: 'details', header: 'Details', cell: (line) => <Details line={line} me={me} /> },
  ];
  return (
    <>
      <DataTable
        label="What was done"
        columns={columns}
        rows={read.pages.flatMap(({ lines }) => lines)}
        rowKey={({ id }) => id}
        empty={
          <EmptyList icon={History} title="Nothing yet" className="pt-8">
            {me.is_owner
              ? 'Each change in your business shows here, with who made it and when.'
              : 'Each change at your branch shows here, with who made it and when.'}
          </EmptyList>
        }
        phoneRow={(line) => ({
          title: whatOf(line.action),
          detail: [dayAndTime(line.at), `by ${line.who ?? 'someone not known'}`, aboutOf(line), ...detailsOf(line, me)]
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

function Details({ line, me }: { line: Line; me: Me }): ReactNode {
  const [about, page, rest] = [aboutOf(line), pageOf(line), detailsOf(line, me).join(' · ')];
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
