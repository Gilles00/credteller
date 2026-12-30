'use client';

import type { ReactNode } from 'react';

import { ForgotPassword } from '@credteller/account';

import { LENDER } from '../lender.ts';
import { ownStep } from '../sign-in/own-step.tsx';

export const Forgot = ({ to }: { to: string }): ReactNode => <ForgotPassword kind={LENDER} to={to} ownStep={ownStep} />;
