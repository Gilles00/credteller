import { api } from '@credteller/account';
import type { Answer, Calls } from '@credteller/api-client';
import { csv } from '@credteller/core/csv';
import { forAFile } from '@credteller/core/when';

import { aboutOf, detailsOf, whatOf, type Line } from './line-words.ts';

/** What the page asks for, without the mark. */
export type Asked = Omit<NonNullable<Calls['staffAuditLog']['query']>, 'after' | 'lines'>;

// The most that the API gives at once.
const LINES = 500;

/** Reads every page, and not only what the screen shows. One that fails ends it: half a file would look like all of it. */
export async function readAll(asked: Asked): Promise<Answer<Line[]>> {
  const all: Line[] = [];
  let after: string | undefined;
  for (;;) {
    const answer = await api('staffAuditLog', {
      query: { ...asked, lines: LINES, ...(after === undefined ? {} : { after }) },
    });
    if (!answer.ok) return answer;
    all.push(...answer.data.lines);
    if (answer.data.next === null) return { ok: true, data: all };
    after = answer.data.next;
  }
}

/** The columns of the page (Figma, Admin 15). */
export const fileOf = (lines: readonly Line[]): string =>
  csv([
    ['When', 'Admin', 'Action', 'Details'],
    ...lines.map((line) => [
      forAFile(line.at),
      line.who ?? '',
      whatOf(line.action),
      [aboutOf(line), ...detailsOf(line)].filter(Boolean).join(' · '),
    ]),
  ]);

export function save(name: string, text: string): void {
  const address = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  URL.revokeObjectURL(address);
}
