'use client';

import type { ReactNode } from 'react';

import { OpenedLink } from '@credteller/account';

import { LENDER } from '../../lender.ts';
import { ownStep } from '../own-step.tsx';

export const Opened = (): ReactNode => <OpenedLink kind={LENDER} ownStep={ownStep} />;
