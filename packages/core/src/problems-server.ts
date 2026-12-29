// The same for what breaks on an app's own server. Apart from problems.ts, because a browser has no signing key.
import { originFrom } from './env.ts';
import { type AppName, problemFrom } from './problems.ts';
import { withVisitor } from './visitor.ts';

const DEADLINE_MS = 2000;

type Environment = Readonly<Record<string, string | undefined>>;
type RequestHeaders = Readonly<Record<string, string | string[] | undefined>>;

/** For `onRequestError` in an app's `instrumentation.ts`. Never throws. */
export async function tellFromServer(
  app: AppName,
  error: unknown,
  headers: RequestHeaders,
  environment: Environment,
): Promise<void> {
  try {
    const address = headers['x-forwarded-for'];
    // The API counts for each visitor. Without the address all visitors of this server would share one count.
    const sent = withVisitor(
      new Headers(typeof address === 'string' ? { 'x-forwarded-for': address } : {}),
      environment,
    );
    sent.delete('x-forwarded-for');
    sent.set('Content-Type', 'application/json');
    await fetch(`${originFrom(environment, 'API_ORIGIN')}/v1/problems`, {
      method: 'POST',
      headers: sent,
      body: JSON.stringify(problemFrom(error, app, 'server')),
      signal: AbortSignal.timeout(DEADLINE_MS),
    });
  } catch {
    // The API is away, or slow. The outside check tells us that.
  }
}
