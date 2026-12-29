import type { Instrumentation } from 'next';

import { tellRequestErrors } from '@credteller/core/request-errors';

export const onRequestError: Instrumentation.onRequestError = tellRequestErrors('console');
