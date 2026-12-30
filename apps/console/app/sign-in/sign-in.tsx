'use client';

import type { ReactNode } from 'react';

import { SignIn as Shared } from '@credteller/account';

import { STAFF } from '../staff.ts';
import { ownStep } from './own-step.tsx';

export const SignIn = ({ to }: { to: string }): ReactNode => <Shared kind={STAFF} to={to} ownStep={ownStep} />;
