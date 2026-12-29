// Tells the API which visitor a request came from. The API sees only the app that passes the request on, so the app says
// it, with a signature that nobody else can make. apps/api/credteller/core/visitor.py checks it.
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

import { SettingError } from './env.ts';

const HEADER = 'x-credteller-visitor';
const NAME = 'VISITOR_SIGNING_KEY';

type Environment = Readonly<Record<string, string | undefined>>;

/** Stops the build when the key is missing or short. Only an app whose API is on the same computer does without it. */
export function checkVisitorKey(environment: Environment): void {
  const key = environment[NAME]?.trim() ?? '';
  const online = environment.API_ORIGIN?.trim().startsWith('https://') ?? false;
  if (online && key === '') throw new SettingError(`${NAME} is not set`);
  if (key !== '' && key.length < 32) throw new SettingError(`${NAME} must be at least 32 characters`);
}

/**
 * The visitor's headers, with their address signed. What the visitor wrote in our own header is always taken out.
 * Vercel writes `x-forwarded-for` itself, so a visitor can't choose it.
 */
export function withVisitor(headers: Headers, environment: Environment, now = Date.now()): Headers {
  const result = new Headers(headers);
  result.delete(HEADER);
  // Python's web servers read `x_a` and `x-a` as one name, so a name like that could pass for one of ours.
  for (const name of [...result.keys()]) if (name.includes('_')) result.delete(name);
  const key = environment[NAME]?.trim() ?? '';
  const address = headers.get('x-forwarded-for')?.trim() ?? '';
  if (key === '' || isIP(address) === 0) return result;
  const what = `${String(Math.floor(now / 1000))};${address}`;
  const signature = createHmac('sha256', key).update(`credteller-visitor;${what}`).digest('hex');
  result.set(HEADER, `${what};${signature}`);
  return result;
}
