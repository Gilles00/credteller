import { api, useConfirm, type Confirm } from '@credteller/account';

/** "Is it still you?" for who is signed in to the console. */
export const useStaffConfirm = (): Confirm =>
  useConfirm({
    start: () => api('staffStartConfirm'),
    confirm: (typed) => api('staffConfirm', { body: { typed } }),
  });
