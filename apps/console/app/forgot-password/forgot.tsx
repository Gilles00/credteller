'use client';

import type { ReactNode } from 'react';

import { ForgotPassword } from '@credteller/account';

import { STAFF } from '../staff.ts';
import { ownStep } from '../sign-in/own-step.tsx';

export const Forgot = ({ to }: { to: string }): ReactNode => <ForgotPassword kind={STAFF} to={to} ownStep={ownStep} />;
