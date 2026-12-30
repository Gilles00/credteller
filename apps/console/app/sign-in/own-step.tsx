import type { ReactNode } from 'react';

import type { StepProps } from '@credteller/account';
import type { NextStep } from '@credteller/api-client';

import { AppCode } from './app-code.tsx';
import { SetUpApp } from './set-up-app.tsx';

/** What only staff have: the authenticator app of a main admin. */
export function ownStep({ next, ticket }: NextStep, props: StepProps): ReactNode {
  if (next === 'app') return <AppCode ticket={ticket} {...props} />;
  if (next === 'set_up_app') return <SetUpApp ticket={ticket} {...props} />;
  return undefined;
}
