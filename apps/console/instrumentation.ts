import type { Instrumentation } from 'next';

export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  // Next also builds this file for a runtime without Node.js, which we don't use.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { tellFromServer } = await import('@credteller/core/problems-server');
  await tellFromServer('console', error, request.headers, process.env);
};
