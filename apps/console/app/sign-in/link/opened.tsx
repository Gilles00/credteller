'use client';

import type { ReactNode } from 'react';

import { OpenedLink } from '@credteller/account';

import { STAFF } from '../../staff.ts';
import { ownStep } from '../own-step.tsx';

export const Opened = (): ReactNode => <OpenedLink kind={STAFF} ownStep={ownStep} />;
