import { createApi } from '@credteller/api-client';

/** The one way of this app to the API: through its own address. */
export const api = createApi('/api/v1');
