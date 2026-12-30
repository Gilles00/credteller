'use client';

import { type ReactNode, useEffect, useState } from 'react';

import { type Answer, type Health, createApi } from '@credteller/api-client';
import { wordsFor } from '@credteller/core/words';
import { Banner } from '@credteller/ui';

const api = createApi('/api/v1');

/** The proof of M0.11. It goes again before the merge. */
export function ApiProof(): ReactNode {
  const [answer, setAnswer] = useState<Answer<Health>>();
  useEffect(() => {
    void api('health').then(setAnswer);
  }, []);
  if (!answer) return null;
  if (!answer.ok) {
    const { title, text } = wordsFor(answer.code);
    return (
      <Banner tone="error" title={title}>
        {text}
      </Banner>
    );
  }
  return (
    <Banner tone="success" title={`The API works: ${answer.data.environment}, database ${answer.data.database}`} />
  );
}
