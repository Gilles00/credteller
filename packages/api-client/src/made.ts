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

export const LevelValues = ['no', 'see', 'change'] as const;
/** What a person may do with a feature. A client treats a level it doesn't know as no */
export type Level = (typeof LevelValues)[number];

export type Me = {
  readonly name: string;
  /** The name of the role */
  readonly role: string;
  /** Only the owner manages users and roles */
  readonly is_owner: boolean;
  /** The name of the owner, who can change the role */
  readonly owner: string;
  readonly business: string;
  /** Where this person works. All of them for the owner */
  readonly branches: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  readonly access: LenderAccess;
};

/** The role's level for each feature, within the plan */
export type LenderAccess = {
  readonly collections: Level;
  readonly borrowers: Level;
  readonly applications: Level;
  readonly approve: Level;
  readonly loans: Level;
  readonly late_loans: Level;
  readonly checks: Level;
  readonly network: Level;
  readonly reports: Level;
  readonly loan_settings: Level;
  readonly billing: Level;
};

export type StaffMe = {
  readonly name: string;
  /** The name of the role */
  readonly role: string;
  /** Only a main admin manages staff and their roles */
  readonly is_main_admin: boolean;
  /** The name of a main admin, who can change the role */
  readonly main_admin: string;
  readonly access: StaffAccess;
  /** What is given one by one, next to the levels */
  readonly rights: readonly StaffRight[];
};

/** The role's level for each feature */
export type StaffAccess = {
  readonly lenders: Level;
  readonly verification: Level;
  readonly network: Level;
  readonly disputes: Level;
  readonly consent_audit: Level;
  readonly flags: Level;
  readonly payments: Level;
  readonly plans: Level;
  readonly free_access: Level;
  readonly rules: Level;
  readonly places: Level;
  readonly sales_reps: Level;
  readonly lender_feedback: Level;
  readonly audit_log: Level;
};

export const StaffRightValues = ['see_full_nin', 'suspend_lender', 'turn_network_off', 'work_as_sales_rep'] as const;
export type StaffRight = (typeof StaffRightValues)[number];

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
  'LOCKED',
  'WRONG_PASSWORD',
  'WRONG_CODE',
  'CODE_ENDED',
  'LEAKED_PASSWORD',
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
  /** Who is signed in at a lender, and what they may do */
  readonly me: {
    readonly answer: Me;
  };
  /** A lender's user signs out on this phone */
  readonly signOut: {
    readonly answer: undefined;
  };
  /** Who of CredTeller's staff is signed in, and what they may do */
  readonly staffMe: {
    readonly answer: StaffMe;
  };
  /** Staff sign out on this computer */
  readonly staffSignOut: {
    readonly answer: undefined;
  };
}

export const ADDRESSES = {
  health: ['GET', '/health'],
  workLate: ['GET', '/health/late'],
  workFailed: ['GET', '/health/failed'],
  tellProblem: ['POST', '/problems'],
  me: ['GET', '/me'],
  signOut: ['POST', '/sign-out'],
  staffMe: ['GET', '/staff/me'],
  staffSignOut: ['POST', '/staff/sign-out'],
} as const satisfies Record<keyof Calls, readonly [string, string]>;
