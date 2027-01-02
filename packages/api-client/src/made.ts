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

export type SignIn = {
  readonly email: string;
  /** Only owners and staff have one */
  readonly password?: string;
};

export type ForgotPassword = {
  readonly email: string;
};

export type TypedCode = {
  readonly code: string;
};

export type OpenedLink = {
  readonly proof: string;
};

export type Users = {
  readonly places: {
    /** Who is active or invited. The owner is one of them */
    readonly used: number;
    readonly most: number;
    /** How many the plan gives for each branch */
    readonly each_branch: number;
    readonly branches: number;
  };
  readonly users: readonly User[];
  /** The ones that the owner can give */
  readonly roles: readonly {
    readonly id: string;
    readonly name: string;
    readonly access: LenderAccess;
  }[];
};

export type Roles = {
  /** What the plan has. A role can't get another one */
  readonly features: readonly (
    | 'collections'
    | 'borrowers'
    | 'applications'
    | 'approve'
    | 'loans'
    | 'late_loans'
    | 'checks'
    | 'network'
    | 'reports'
    | 'loan_settings'
    | 'billing'
  )[];
  readonly roles: readonly {
    readonly id: string;
    readonly name: string;
    readonly access: LenderAccess;
    /** The same for every lender. A change makes a copy */
    readonly ready_made: boolean;
    /** The name of the ready-made role that this lender changed into this one */
    readonly made_from: string | null;
    /** Who has it: active, invited or paused */
    readonly users: number;
    /** Who is off and still has it */
    readonly users_off: number;
  }[];
};

export type SaveRole = {
  readonly name: string;
  /** One that isn't there is a no */
  readonly access: {
    readonly collections?: 'no' | 'see' | 'change';
    readonly borrowers?: 'no' | 'see' | 'change';
    readonly applications?: 'no' | 'see' | 'change';
    readonly approve?: 'no' | 'change';
    readonly loans?: 'no' | 'see' | 'change';
    readonly late_loans?: 'no' | 'see' | 'change';
    readonly checks?: 'no' | 'change';
    readonly network?: 'no' | 'see' | 'change';
    readonly reports?: 'no' | 'see';
    readonly loan_settings?: 'no' | 'see' | 'change';
    readonly billing?: 'no' | 'see' | 'change';
  };
};

export type SavedRole = {
  readonly id: string;
};

export type User = {
  readonly id: string;
  readonly name: string;
  /** With the middle hidden, such as 0772 ••• 318 */
  readonly phone: string | null;
  readonly is_owner: boolean;
  /** The name of the role */
  readonly role: string;
  /** The names of the branches. Null: all of them */
  readonly branches: readonly string[] | null;
  /** paused: over the number of users in the plan. A client shows one that it does not know as off */
  readonly status: 'invited' | 'active' | 'off' | 'paused';
  readonly last_sign_in_at: string | null;
  /** Only of who is invited */
  readonly invitation: {
    readonly email: string;
    readonly sent_at: string;
    /** waiting: we are sending it. sent: we did. arrived: the email company says so. did_not_arrive: it says that too, and `reason` why. not_sent: it didn't leave, and we don't say why. ended: the 3 days are over */
    readonly delivery: 'waiting' | 'sent' | 'arrived' | 'did_not_arrive' | 'not_sent' | 'ended';
    /** Such as no_such_address or bounced. A client has words for one that it doesn't know */
    readonly reason: string | null;
  } | null;
};

export type NewUser = {
  readonly name: string;
  readonly email: string;
  /** To call them. As people write it: 0772 640 318, or with + and the country */
  readonly phone?: string;
  /** One of `roles` */
  readonly role: string;
  /** Where they work */
  readonly branches: readonly string[];
};

export type OneUser = {
  readonly id: string;
  readonly name: string;
  /** What they sign in with */
  readonly email: string;
  /** With the middle hidden, such as 0772 ••• 318 */
  readonly phone: string | null;
  /** The name of the role */
  readonly role: string;
  readonly role_id: string;
  readonly access: LenderAccess;
  /** The names of the branches. Null: all of them */
  readonly branches: readonly string[] | null;
  readonly branch_ids: readonly string[];
  /** paused: over the number of users in the plan. A client shows one that it does not know as off */
  readonly status: 'active' | 'off' | 'paused';
  readonly added_at: string;
  readonly last_sign_in_at: string | null;
  /** Where they are signed in now. The one that was used last comes first */
  readonly phones: readonly {
    readonly id: string;
    /** Such as Chrome on Android. Null: not known */
    readonly device: string | null;
    readonly last_used_at: string;
  }[];
  /** The last three things that they did */
  readonly latest: readonly {
    /** Such as user_joined. A client leaves out one that it does not know */
    readonly action: string;
    readonly at: string;
  }[];
};

export type ChangeUser = {
  /** One of `roles`, or the one they have */
  readonly role: string;
  /** Where they work from now on */
  readonly branches: readonly string[];
};

export type InvitedUser = {
  readonly id: string;
};

export type InviteAgain = {
  /** The same one, or the corrected one */
  readonly email: string;
};

export type Invitation = {
  readonly name: string;
  /** Where the code goes */
  readonly email: string;
  readonly business: string;
  /** The name of the role */
  readonly role: string;
  /** The names of the branches. Null: all of them */
  readonly branches: readonly string[] | null;
  /** The name of the owner */
  readonly added_by: string;
};

export type CodeSent = {
  /** After how many seconds another one can be asked for */
  readonly wait: number;
};

export type StaffInvitation = {
  readonly name: string;
  /** The name of the role */
  readonly role: string;
};

export type Join = {
  /** The one of the link */
  readonly proof: string;
  readonly password: string;
};

export type ChosenBusiness = {
  /** One of `businesses` */
  readonly id: string;
  /** The one that came with `choose`. Without it the answer is CODE_ENDED */
  readonly ticket?: string;
};

export type NewPassword = {
  readonly password: string;
  /** The one that came with `new_password`. Without it the answer is CODE_ENDED */
  readonly ticket?: string;
};

export type NextStep = {
  /** code: type the one from the email. app: the one of the authenticator app. set_up_app: a main admin has none yet. choose: one of the businesses. new_password: set it now. signed_in: done */
  readonly next: 'code' | 'app' | 'set_up_app' | 'choose' | 'new_password' | 'signed_in';
  /** Only with `choose` */
  readonly businesses: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  /** Only with `new_password`, `choose`, `app` and `set_up_app`, which need it back. An app keeps it in the memory of the page and nowhere else, so that nobody goes on from there once the page is gone */
  readonly ticket?: string;
};

export type Ticket = {
  /** The one that came with `set_up_app`. Without it the answer is CODE_ENDED */
  readonly ticket?: string;
};

export type AppCode = {
  /** Six digits, or one that was written down */
  readonly code: string;
  /** The one that came with `app` or `set_up_app`. Without it the answer is CODE_ENDED */
  readonly ticket?: string;
};

export type SignedInWithApp = {
  readonly next: 'signed_in';
  /** Codes for a lost phone, each good for once. Only after the first code of a new app */
  readonly write_down: readonly string[];
};

export type NewApp = {
  /** For the picture to scan */
  readonly address: string;
  /** The same to type by hand */
  readonly secret: string;
};

export type HowToConfirm = {
  /** password: their own. code: the one from the email. app: the one of the authenticator app */
  readonly how: 'password' | 'code' | 'app';
};

export type Typed = {
  readonly typed: string;
};

export const LevelValues = ['no', 'see', 'change'] as const;
/** What a person may do with a feature. A client treats a level it doesn't know as no */
export type Level = (typeof LevelValues)[number];

export type Me = {
  /** Of this person at this business. When it is another one than before, an app loads anew and keeps nothing */
  readonly id: string;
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

export const LenderActionValues = [
  'user_invited',
  'user_invited_again',
  'user_invitation_cancelled',
  'user_joined',
  'user_new_password',
  'user_changed',
  'user_turned_off',
  'user_turned_on',
  'user_phone_signed_out',
  'role_made',
  'role_changed',
  'role_taken_away',
] as const;
/** Each kind of line about a lender. A client has words for one that it doesn't know */
export type LenderAction = (typeof LenderActionValues)[number];

export const LenderLinesValues = ['cancelled_or_changed', 'users'] as const;
/** The chips of What was done */
export type LenderLines = (typeof LenderLinesValues)[number];

export const StaffActionValues = [
  'staff_invited',
  'staff_invited_again',
  'staff_invitation_cancelled',
  'staff_joined',
  'staff_new_password',
  'staff_may_choose_password',
  'staff_new_app',
  'staff_app_taken_away',
  'staff_other_phone',
  'staff_new_codes',
  'staff_role_changed',
  'staff_turned_off',
  'staff_turned_on',
  'staff_role_made',
  'staff_role_edited',
  'staff_role_taken_away',
] as const;
/** Each kind of line about CredTeller's staff. A client has words for one that it doesn't know */
export type StaffAction = (typeof StaffActionValues)[number];

export const StaffLinesValues = ['users'] as const;
/** The chips of the audit log */
export type StaffLines = (typeof StaffLinesValues)[number];

/** Whom or what a line is about */
export type LineAbout = {
  /** As it was called then, when the line says so. Null: it has no name any more */
  readonly name: string | null;
  /** The id of its page. Null: there is none, or not for this person */
  readonly opens: string | null;
};

/** The fields that changed, by their names in the record, such as role. An email is only there when an invitation was sent again */
export type LineValues = Readonly<Record<string, string | number | boolean | readonly string[] | null>>;

export type WhatWasDone = {
  readonly lines: readonly {
    readonly id: string;
    readonly at: string;
    /** The name of who did it. Null: this person can't know it */
    readonly who: string | null;
    readonly action: LenderAction;
    readonly about: LineAbout;
    readonly old: LineValues;
    readonly new: LineValues;
    readonly reason: string | null;
  }[];
  /** The mark for the next page. Null: this is the last one */
  readonly next: string | null;
};

export type StaffAuditLog = {
  /** Everyone of the staff, for the search */
  readonly people: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  readonly lines: readonly {
    readonly id: string;
    readonly at: string;
    /** The name of who did it. Null: this person can't know it */
    readonly who: string | null;
    readonly action: StaffAction;
    readonly about: LineAbout;
    readonly old: LineValues;
    readonly new: LineValues;
    readonly reason: string | null;
  }[];
  /** The mark for the next page. Null: this is the last one */
  readonly next: string | null;
};

export type StaffMe = {
  /** Of this member of staff. When it is another one than before, an app loads anew and keeps nothing */
  readonly id: string;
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

export type MyApp = {
  /** Written-down codes that still work */
  readonly codes_left: number;
  /** They said that they have these codes on paper */
  readonly codes_seen: boolean;
  /** Main admins whose access is on, with the one who asks */
  readonly main_admins: number;
};

export type SeenSpareCodes = {
  /** One of the codes that were on the page, to say which ones. It is not used up */
  readonly code: string;
};

export type NewSpareCodes = {
  /** Codes for a lost phone, each good for once */
  readonly write_down: readonly string[];
};

export type StaffUsers = {
  readonly users: readonly StaffUser[];
  readonly roles: readonly StaffRole[];
};

export type StaffRole = {
  readonly id: string;
  readonly name: string;
  /** Which of the ready-made roles it is, whatever its name is by now: main_admin, verification_officer, disputes_and_consent_officer, finance_officer, support, sales_rep or viewer. Null: a main admin made it */
  readonly ready_made: string | null;
  /** Has everything. Nobody can change it */
  readonly is_main_admin: boolean;
  readonly access: StaffAccess;
  readonly rights: readonly StaffRight[];
  /** Who has it: active or invited */
  readonly users: number;
  /** Who is off and still has it */
  readonly users_off: number;
  /** Another one after every change, to send with the next. Null: the role of a main admin */
  readonly version: string | null;
};

export type StaffUser = {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** With the middle hidden, such as 0772 ••• 318 */
  readonly phone: string | null;
  /** The one who asks */
  readonly is_me: boolean;
  /** One of `roles` */
  readonly role_id: string;
  readonly status: 'invited' | 'active' | 'off';
  readonly last_sign_in_at: string | null;
  /** Only of who is invited. The same as in User */
  readonly invitation: {
    readonly email: string;
    readonly sent_at: string;
    readonly delivery: 'waiting' | 'sent' | 'arrived' | 'did_not_arrive' | 'not_sent' | 'ended';
    readonly reason: string | null;
  } | null;
};

export type OneStaffUser = {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  /** With the middle hidden, such as 0772 ••• 318 */
  readonly phone: string | null;
  /** The one who asks. They can't change themselves */
  readonly is_me: boolean;
  /** One of `roles` */
  readonly role_id: string;
  readonly status: 'active' | 'off';
  readonly added_at: string;
  /** The name of who invited them. Null: the first main admin */
  readonly added_by: string | null;
  readonly last_sign_in_at: string | null;
  /** They have an authenticator app. Only then it can be taken away */
  readonly has_app: boolean;
  /** The last three things that they did */
  readonly latest: readonly {
    /** A client has words for one that it doesn't know */
    readonly action: string;
    readonly at: string;
  }[];
  readonly roles: readonly StaffRole[];
};

export type NewStaff = {
  readonly name: string;
  readonly email: string;
  /** To call them, never to sign in with. As people write it */
  readonly phone?: string;
  readonly role: string;
};

export type Reason = {
  /** For the record. The person doesn't get to see it */
  readonly reason: string;
};

export type ChangeStaffRole = {
  readonly role: string;
  /** For the record. The person doesn't get to see it */
  readonly reason: string;
};

export type StaffRoles = {
  readonly roles: readonly StaffRole[];
};

export type NewStaffRole = {
  readonly name: string;
  readonly access: NewStaffAccess;
  /** Those that aren't there are a no. suspend_lender needs change on flags */
  readonly rights: readonly StaffRight[];
};

export type SaveStaffRole = {
  readonly name: string;
  readonly access: NewStaffAccess;
  /** Those that aren't there are a no. suspend_lender needs change on flags */
  readonly rights: readonly StaffRight[];
  /** For the record. Who has the role doesn't get to see it */
  readonly reason: string;
  /** The one of the role when the page was opened. When someone else changed the role since: CONFLICT */
  readonly version: string;
};

/** One that isn't there is a no */
export type NewStaffAccess = {
  readonly lenders?: 'no' | 'see' | 'change';
  readonly verification?: 'no' | 'see' | 'change';
  readonly network?: 'no' | 'see';
  readonly disputes?: 'no' | 'see' | 'change';
  readonly consent_audit?: 'no' | 'see' | 'change';
  readonly flags?: 'no' | 'see' | 'change';
  readonly payments?: 'no' | 'see' | 'change';
  readonly plans?: 'no' | 'see' | 'change';
  readonly free_access?: 'no' | 'see' | 'change';
  readonly rules?: 'no' | 'see' | 'change';
  readonly places?: 'no' | 'see' | 'change';
  readonly sales_reps?: 'no' | 'see' | 'change';
  readonly lender_feedback?: 'no' | 'see' | 'change';
  readonly audit_log?: 'no' | 'see';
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
  'WRONG_APP_CODE',
  'WRONG_OWN_PASSWORD',
  'CODE_ENDED',
  'INVITATION_ENDED',
  'LEAKED_PASSWORD',
  'NOT_CONFIRMED',
  'NO_USERS_LEFT',
  'EMAIL_IN_USE',
  'ROLE_NAME_IN_USE',
  'ROLE_IN_USE',
  'TOO_MANY_ROLES',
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
  /** Everyone who can sign in at this lender, and how many more can be added */
  readonly users: {
    readonly answer: Users;
  };
  /** Add a user, who gets an invitation by email */
  readonly inviteUser: {
    readonly body: NewUser;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: InvitedUser;
  };
  /** The roles of this lender, and how many users have each */
  readonly roles: {
    readonly answer: Roles;
  };
  /** Make a role */
  readonly makeRole: {
    readonly body: SaveRole;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: SavedRole;
  };
  /** Change what a role is called and what it can do */
  readonly changeRole: {
    readonly path: {
      /** The one of the role */
      readonly id: string;
    };
    readonly body: SaveRole;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: SavedRole;
  };
  /** Take away a role that nobody has */
  readonly takeRoleAway: {
    readonly path: {
      /** The one of the role */
      readonly id: string;
    };
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** One user, with what they can do, where they are signed in and what they did last */
  readonly user: {
    readonly path: {
      /** The one of the user */
      readonly id: string;
    };
    readonly answer: OneUser;
  };
  /** Give a user another role, or other branches */
  readonly changeUser: {
    readonly path: {
      /** The one of the user */
      readonly id: string;
    };
    readonly body: ChangeUser;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Turn off the access of a user, which frees the place */
  readonly turnOffUser: {
    readonly path: {
      /** The one of the user */
      readonly id: string;
    };
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Turn the access of a user on again, which takes a place */
  readonly turnOnUser: {
    readonly path: {
      /** The one of the user */
      readonly id: string;
    };
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Sign a user out on one phone */
  readonly signOutPhone: {
    readonly path: {
      /** The one of the user */
      readonly id: string;
      /** One of `phones` */
      readonly phone: string;
    };
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Send the invitation again, perhaps to another address */
  readonly inviteAgain: {
    readonly path: {
      /** The one of the user */
      readonly id: string;
    };
    readonly body: InviteAgain;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Take an invitation back, which frees the place */
  readonly cancelInvitation: {
    readonly path: {
      /** The one of the user */
      readonly id: string;
    };
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** What was done in the business, the newest first */
  readonly whatWasDone: {
    readonly query?: {
      /** The mark for the next page: `next` of the page before. New lines come in above it, so none is missing or there twice */
      readonly after?: string;
      /** How many lines at most */
      readonly lines?: number;
      /** One chip of the page. Without it, everything */
      readonly only?: LenderLines;
      /** Only what was done at this branch. Nothing for one that isn't theirs */
      readonly branch?: string;
    };
    readonly answer: WhatWasDone;
  };
  /** Who of CredTeller's staff is signed in, and what they may do */
  readonly staffMe: {
    readonly answer: StaffMe;
  };
  /** What a main admin has to know about their own authenticator app */
  readonly myApp: {
    readonly answer: MyApp;
  };
  /** Move one's own authenticator app to another phone */
  readonly otherPhone: {
    readonly answer: undefined;
  };
  /** Eight new codes to write down, for when one's own phone is lost */
  readonly newSpareCodes: {
    readonly answer: NewSpareCodes;
  };
  /** I have the codes on paper */
  readonly sawSpareCodes: {
    readonly body: SeenSpareCodes;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** CredTeller's staff, and the roles */
  readonly staffUsers: {
    readonly answer: StaffUsers;
  };
  /** Add someone to the staff, who gets an invitation by email */
  readonly inviteStaff: {
    readonly body: NewStaff;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: InvitedUser;
  };
  /** One member of staff, with what they did last */
  readonly staffUser: {
    readonly path: {
      /** The one of this member of staff */
      readonly id: string;
    };
    readonly answer: OneStaffUser;
  };
  /** Give a member of staff another role */
  readonly changeStaffRole: {
    readonly path: {
      /** The one of this member of staff */
      readonly id: string;
    };
    readonly body: ChangeStaffRole;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Turn off the access of a member of staff */
  readonly turnOffStaff: {
    readonly path: {
      /** The one of this member of staff */
      readonly id: string;
    };
    readonly body: Reason;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Take away the authenticator app of a main admin who lost the phone */
  readonly takeAppAway: {
    readonly path: {
      /** The one of this member of staff */
      readonly id: string;
    };
    readonly body: Reason;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Turn the access of a member of staff on again */
  readonly turnOnStaff: {
    readonly path: {
      /** The one of this member of staff */
      readonly id: string;
    };
    readonly body: Reason;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Send the invitation again, perhaps to another address */
  readonly inviteStaffAgain: {
    readonly path: {
      /** The one of this member of staff */
      readonly id: string;
    };
    readonly body: InviteAgain;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** Take an invitation back */
  readonly cancelStaffInvitation: {
    readonly path: {
      /** The one of this member of staff */
      readonly id: string;
    };
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** The roles of CredTeller's staff, and how many have each */
  readonly staffRoles: {
    readonly answer: StaffRoles;
  };
  /** Make a role */
  readonly makeStaffRole: {
    readonly body: NewStaffRole;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: SavedRole;
  };
  /** Change a role's name, levels and rights */
  readonly saveStaffRole: {
    readonly path: {
      /** The one of the role */
      readonly id: string;
    };
    readonly body: SaveStaffRole;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: SavedRole;
  };
  /** Take away a role that nobody has */
  readonly takeStaffRoleAway: {
    readonly path: {
      /** The one of the role */
      readonly id: string;
    };
    readonly body: Reason;
    /** The Idempotency-Key: one UUID for each thing that the person does, the same for each try. */
    readonly key: string;
    readonly answer: undefined;
  };
  /** What CredTeller's staff did, the newest first */
  readonly staffAuditLog: {
    readonly query?: {
      /** The mark for the next page: `next` of the page before. New lines come in above it, so none is missing or there twice */
      readonly after?: string;
      /** How many lines at most */
      readonly lines?: number;
      /** One chip of the page. Without it, everything */
      readonly only?: StaffLines;
      /** Only what these people did, or what was about them: each is one of `people`. What someone types in the search stays in their browser */
      readonly person?: readonly string[];
    };
    readonly answer: StaffAuditLog;
  };
  /** Staff sign out on this computer */
  readonly staffSignOut: {
    readonly answer: undefined;
  };
  /** A lender's user wants to get in */
  readonly signIn: {
    readonly body: SignIn;
    readonly answer: NextStep;
  };
  /** The code from the email */
  readonly signInCode: {
    readonly body: TypedCode;
    readonly answer: NextStep;
  };
  /** The link from the email */
  readonly signInLink: {
    readonly body: OpenedLink;
    readonly answer: NextStep;
  };
  /** Which business, for who has more than one */
  readonly signInBusiness: {
    readonly body: ChosenBusiness;
    readonly answer: NextStep;
  };
  /** Someone at a lender stops half way */
  readonly signInForget: {
    readonly answer: undefined;
  };
  /** A code to set a new password with */
  readonly forgotPassword: {
    readonly body: ForgotPassword;
    readonly answer: NextStep;
  };
  /** The new password */
  readonly newPassword: {
    readonly body: NewPassword;
    readonly answer: NextStep;
  };
  /** Whom this invitation is for */
  readonly invitation: {
    readonly body: OpenedLink;
    readonly answer: Invitation;
  };
  /** Send the code for joining to the address that was invited */
  readonly invitationCode: {
    readonly body: OpenedLink;
    readonly answer: CodeSent;
  };
  /** Someone of CredTeller's staff wants to get in */
  readonly staffSignIn: {
    readonly body: SignIn;
    readonly answer: NextStep;
  };
  /** The code from the email */
  readonly staffSignInCode: {
    readonly body: TypedCode;
    readonly answer: NextStep;
  };
  /** The link from the email */
  readonly staffSignInLink: {
    readonly body: OpenedLink;
    readonly answer: NextStep;
  };
  /** Someone of CredTeller's staff stops half way */
  readonly staffSignInForget: {
    readonly answer: undefined;
  };
  /** Whom this invitation is for */
  readonly staffInvitation: {
    readonly body: OpenedLink;
    readonly answer: StaffInvitation;
  };
  /** Who was invited chooses a password */
  readonly staffJoin: {
    readonly body: Join;
    readonly answer: undefined;
  };
  /** A code to set a new password with */
  readonly staffForgotPassword: {
    readonly body: ForgotPassword;
    readonly answer: NextStep;
  };
  /** The new password */
  readonly staffNewPassword: {
    readonly body: NewPassword;
    readonly answer: NextStep;
  };
  /** The code of a main admin's authenticator app */
  readonly staffSignInApp: {
    readonly body: AppCode;
    readonly answer: SignedInWithApp;
  };
  /** What the authenticator app of a main admin has to scan */
  readonly staffNewApp: {
    readonly body?: Ticket;
    readonly answer: NewApp;
  };
  /** A lender's user is asked again, before something important */
  readonly startConfirm: {
    readonly answer: HowToConfirm;
  };
  /** What they typed */
  readonly confirm: {
    readonly body: Typed;
    readonly answer: undefined;
  };
  /** Someone of CredTeller's staff is asked again, before something important */
  readonly staffStartConfirm: {
    readonly answer: HowToConfirm;
  };
  /** What they typed */
  readonly staffConfirm: {
    readonly body: Typed;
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
  users: ['GET', '/users'],
  inviteUser: ['POST', '/users'],
  roles: ['GET', '/roles'],
  makeRole: ['POST', '/roles'],
  changeRole: ['POST', '/roles/{id}'],
  takeRoleAway: ['POST', '/roles/{id}/take-away'],
  user: ['GET', '/users/{id}'],
  changeUser: ['POST', '/users/{id}/role'],
  turnOffUser: ['POST', '/users/{id}/turn-off'],
  turnOnUser: ['POST', '/users/{id}/turn-on'],
  signOutPhone: ['POST', '/users/{id}/phones/{phone}/sign-out'],
  inviteAgain: ['POST', '/users/{id}/invitation'],
  cancelInvitation: ['POST', '/users/{id}/invitation/cancel'],
  whatWasDone: ['GET', '/what-was-done'],
  staffMe: ['GET', '/staff/me'],
  myApp: ['GET', '/staff/me/app'],
  otherPhone: ['POST', '/staff/me/app/other-phone'],
  newSpareCodes: ['POST', '/staff/me/app/codes'],
  sawSpareCodes: ['POST', '/staff/me/app/codes/seen'],
  staffUsers: ['GET', '/staff/users'],
  inviteStaff: ['POST', '/staff/users'],
  staffUser: ['GET', '/staff/users/{id}'],
  changeStaffRole: ['POST', '/staff/users/{id}/role'],
  turnOffStaff: ['POST', '/staff/users/{id}/turn-off'],
  takeAppAway: ['POST', '/staff/users/{id}/take-app-away'],
  turnOnStaff: ['POST', '/staff/users/{id}/turn-on'],
  inviteStaffAgain: ['POST', '/staff/users/{id}/invitation'],
  cancelStaffInvitation: ['POST', '/staff/users/{id}/invitation/cancel'],
  staffRoles: ['GET', '/staff/roles'],
  makeStaffRole: ['POST', '/staff/roles'],
  saveStaffRole: ['POST', '/staff/roles/{id}'],
  takeStaffRoleAway: ['POST', '/staff/roles/{id}/take-away'],
  staffAuditLog: ['GET', '/staff/audit-log'],
  staffSignOut: ['POST', '/staff/sign-out'],
  signIn: ['POST', '/sign-in'],
  signInCode: ['POST', '/sign-in/code'],
  signInLink: ['POST', '/sign-in/link'],
  signInBusiness: ['POST', '/sign-in/business'],
  signInForget: ['POST', '/sign-in/forget'],
  forgotPassword: ['POST', '/forgot-password'],
  newPassword: ['POST', '/new-password'],
  invitation: ['POST', '/invitation'],
  invitationCode: ['POST', '/invitation/code'],
  staffSignIn: ['POST', '/staff/sign-in'],
  staffSignInCode: ['POST', '/staff/sign-in/code'],
  staffSignInLink: ['POST', '/staff/sign-in/link'],
  staffSignInForget: ['POST', '/staff/sign-in/forget'],
  staffInvitation: ['POST', '/staff/invitation'],
  staffJoin: ['POST', '/staff/join'],
  staffForgotPassword: ['POST', '/staff/forgot-password'],
  staffNewPassword: ['POST', '/staff/new-password'],
  staffSignInApp: ['POST', '/staff/sign-in/app'],
  staffNewApp: ['POST', '/staff/sign-in/app/new'],
  startConfirm: ['POST', '/confirm/start'],
  confirm: ['POST', '/confirm'],
  staffStartConfirm: ['POST', '/staff/confirm/start'],
  staffConfirm: ['POST', '/staff/confirm'],
} as const satisfies Record<keyof Calls, readonly [string, string]>;
