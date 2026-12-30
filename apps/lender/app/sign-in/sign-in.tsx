'use client';

import type { ReactNode } from 'react';

import { SignIn as Shared } from '@credteller/account';

import { LENDER } from '../lender.ts';
import { ownStep } from './own-step.tsx';

export const SignIn = ({ to }: { to: string }): ReactNode => <Shared kind={LENDER} to={to} ownStep={ownStep} />;
