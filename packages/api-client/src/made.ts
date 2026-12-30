// Made from docs/contracts/http/openapi.yaml by `pnpm codegen`. Never change it by hand: CI makes it again and compares.

export type Health = {
  readonly status: 'ok' | 'unavailable';
  readonly environment: string;
  /** The Git commit that is running */
  readonly version: string;
  readonly database: 'ok' | 'unavailable';
};

export type WorkHealth = {
  readonly status: 'ok' | 'trouble';
};

export type AppProblem = {
  readonly app: 'web' | 'lender' | 'console';
  readonly side: 'browser' | 'server';
  /** The name of the kind of error, such as TypeError. Never its words */
  readonly kind: string;
  /** Where in the app's own built files, the place that broke first */
  readonly places: readonly {
    readonly file: string;
    readonly line: number;
    readonly column: number;
  }[];
};

export const ErrorCodeValues = [
  'BAD_REQUEST',
  'TOO_LARGE',
  'NOT_SIGNED_IN',
  'NOT_ALLOWED',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'CONFLICT',
  'VALIDATION_FAILED',
  'TOO_MANY_REQUESTS',
  'INTERNAL',
  'UNAVAILABLE',
] as const;
/** Screens choose their words from the code. A client treats a code it doesn't know as INTERNAL. */
export type ErrorCode = (typeof ErrorCodeValues)[number];

/** Every error, as application/problem+json */
export type Problem = {
  readonly title: string;
  readonly status: number;
  readonly code: ErrorCode;
  readonly detail?: string;
  /** What to change, by field name */
  readonly fields?: Readonly<Record<string, readonly string[]>>;
};

/** Every call by its name: what it needs, and what it answers when all is well. */
export interface Calls {
  /** Whether this deployment is alive and reaches its database */
  readonly health: {
    readonly answer: Health;
  };
  /** Whether background work is on time */
  readonly workLate: {
    readonly answer: WorkHealth;
  };
  /** Whether background work was given up that nobody has looked at yet */
  readonly workFailed: {
    readonly answer: WorkHealth;
  };
  /** An app tells that something broke in it */
  readonly tellProblem: {
    readonly body: AppProblem;
    readonly answer: undefined;
  };
}

export const ADDRESSES = {
  health: ['GET', '/health'],
  workLate: ['GET', '/health/late'],
  workFailed: ['GET', '/health/failed'],
  tellProblem: ['POST', '/problems'],
} as const satisfies Record<keyof Calls, readonly [string, string]>;
