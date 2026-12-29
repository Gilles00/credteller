'use client';

import { type ReactNode, useState } from 'react';

const PLACES = [
  ['Dublin, empty', '/zz-speed/dublin'],
  ['Paris, empty', '/zz-speed/paris'],
  ['Frankfurt, empty', '/zz-speed/frankfurt'],
  ['Dublin, with API and database', '/api/v1/health'],
] as const;
const ROUNDS = 12;

interface Row {
  name: string;
  middle: number;
  slowest: number;
  way: string;
  failed: number;
}

async function once(path: string): Promise<{ ms: number; way: string; ok: boolean }> {
  const start = performance.now();
  try {
    const answer = await fetch(path, { cache: 'no-store' });
    await answer.text();
    const id = answer.headers.get('x-vercel-id') ?? '';
    return { ms: performance.now() - start, way: id.split('::').slice(0, -1).join(' > '), ok: answer.ok };
  } catch {
    return { ms: performance.now() - start, way: '', ok: false };
  }
}

export function Speed(): ReactNode {
  const [rows, setRows] = useState<Row[]>([]);
  const [state, setState] = useState('Press Start. It takes about half a minute.');

  async function start(): Promise<void> {
    setRows([]);
    // The first two rounds only wake everything up.
    const seen = PLACES.map(() => [] as { ms: number; way: string; ok: boolean }[]);
    for (let round = 0; round < ROUNDS + 2; round += 1) {
      setState(`Measuring: ${String(round + 1)} of ${String(ROUNDS + 2)}`);
      for (const [i, [, path]] of PLACES.entries()) {
        const result = await once(path);
        if (round >= 2) seen[i]?.push(result);
      }
    }
    setRows(
      PLACES.map(([name], i) => {
        const good = (seen[i] ?? []).filter((r) => r.ok);
        const times = good.map((r) => Math.round(r.ms)).sort((a, b) => a - b);
        return {
          name,
          middle: times[Math.floor(times.length / 2)] ?? 0,
          slowest: times.at(-1) ?? 0,
          way: good.at(-1)?.way ?? '',
          failed: ROUNDS - good.length,
        };
      }),
    );
    setState('Done. Take a screenshot.');
  }

  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Speed test</h1>
      <p className="my-4">{state}</p>
      <button className="rounded border px-6 py-3 font-bold" onClick={() => void start()} type="button">
        Start
      </button>
      <ul>
        {rows.map((row) => (
          <li className="my-4" key={row.name}>
            <strong>{row.name}</strong>
            <br />
            middle {row.middle} ms, slowest {row.slowest} ms, failed {row.failed}
            <br />
            {row.way}
          </li>
        ))}
      </ul>
    </main>
  );
}
