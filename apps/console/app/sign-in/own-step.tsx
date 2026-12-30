import type { ReactNode } from 'react';

import type { StepProps } from '@credteller/account';
import type { NextStep } from '@credteller/api-client';

import { AppCode } from './app-code.tsx';

/** What only staff have: the authenticator app of a main admin. Setting it up follows (M1.4, step 4). */
export const ownStep = ({ next, ticket }: NextStep, props: StepProps): ReactNode =>
  next === 'app' ? <AppCode ticket={ticket} {...props} /> : undefined;
