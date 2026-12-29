// The visitor's address reaches the API, signed, through a real app. apps/api/tests/test_visitor.py checks the rest.
import { createServer, type IncomingMessage } from 'node:http';

import { expect, test } from '@playwright/test';

test('the app passes a request on with a signed address, also when the visitor wrote one', async ({
  request,
  isMobile,
}) => {
  test.skip(isMobile, 'one server on one port: once is enough');
  const received: { headers: IncomingMessage['headers']; url: string | undefined; body: string }[] = [];
  const api = createServer((incoming, answer) => {
    let body = '';
    incoming.on('data', (part: Buffer) => (body += part.toString()));
    incoming.on('end', () => {
      received.push({ headers: incoming.headers, url: incoming.url, body });
      answer.setHeader('Content-Security-Policy', "default-src 'none'");
      answer.end('{}');
    });
  });
  // The address was fixed when the app was built. If this port is taken, stop `pnpm api:dev` first.
  const port = Number(new URL(process.env.API_ORIGIN ?? 'http://127.0.0.1:8000').port);
  await new Promise<void>((resolve, reject) => api.once('error', reject).listen(port, '127.0.0.1', resolve));
  try {
    const answer = await request.post('/api/v1/things?page=2', {
      data: { amount: 5000 },
      headers: {
        'X-CredTeller-Visitor': 'forged',
        x_credteller_visitor: 'forged',
        x_forwarded_for: '192.0.2.1',
        'X-Forwarded-For': '203.0.113.9',
        'Idempotency-Key': 'k',
      },
    });
    expect(answer.headers()['content-security-policy']).toBe("default-src 'none'");
    expect(JSON.stringify(answer.headers())).not.toContain('credteller');
    expect((await request.get('/_next/image?url=%2Fapi%2Fv1%2Fpicture&w=64&q=75')).status()).toBe(400);
    expect(received).toHaveLength(1);
    // A strange way to write the same address must not carry the visitor's own header to the API either.
    for (const path of ['/api//v1/things', '/api/v%31/things', '/API/v1/things', '/api/v1/../v1/things']) {
      await request.get(path, { headers: { 'X-CredTeller-Visitor': 'forged' } });
    }
  } finally {
    await new Promise((resolve) => api.close(resolve));
  }
  expect(received[0]).toMatchObject({ url: '/v1/things?page=2', body: '{"amount":5000}' });
  expect(received[0]?.headers['idempotency-key']).toBe('k');
  expect(received[0]?.headers['x-credteller-visitor']).toMatch(/^\d{10};203\.0\.113\.9;[0-9a-f]{64}$/);
  for (const { headers } of received) expect(Object.keys(headers).join()).not.toContain('_');
  for (const { headers } of received) expect(headers['x-credteller-visitor']).not.toBe('forged');
});
