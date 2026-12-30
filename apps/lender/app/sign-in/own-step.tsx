import type { ReactNode } from 'react';

import type { StepProps } from '@credteller/account';
import type { NextStep } from '@credteller/api-client';

import { ChooseBusiness } from './choose-business.tsx';

/** What only lenders have after the code: which business, when someone works at more than one. */
export const ownStep = ({ next, ticket, businesses }: NextStep, props: StepProps): ReactNode =>
  next === 'choose' ? <ChooseBusiness ticket={ticket} businesses={businesses} {...props} /> : undefined;
