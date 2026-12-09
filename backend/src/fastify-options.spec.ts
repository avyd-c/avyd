import { FastifyAdapter } from '@nestjs/platform-fastify';
import {
  FASTIFY_TRUST_PROXY_HOPS,
  buildFastifyAdapter,
} from './fastify-options';

/**
 * Resolves `req.ip` through the production adapter for one synthetic request.
 * Each call builds a fresh adapter so tests never share server state.
 */
async function ipFor(headers: Record<string, string>): Promise<string> {
  const adapter: FastifyAdapter = buildFastifyAdapter();
  adapter.getInstance().get('/ip', (request) => ({ ip: request.ip }));
  const response = await adapter
    .getInstance()
    .inject({ method: 'GET', url: '/ip', headers });
  const body: unknown = JSON.parse(response.payload);
  await adapter.close();
  return (body as { ip: string }).ip;
}

describe('fastify-options (per-client throttle buckets behind Nginx, #136)', () => {
  it('trusts exactly the single Nginx hop, no more', () => {
    // `true` would resolve req.ip to the spoofable left-most X-Forwarded-For
    // entry; a count of 1 resolves it to the entry Nginx appended.
    expect(FASTIFY_TRUST_PROXY_HOPS).toBe(1);
  });

  it('ignores a spoofed X-Forwarded-For prefix and keeps the entry Nginx appended', async () => {
    await expect(
      ipFor({ 'x-forwarded-for': '198.51.100.9, 203.0.113.7' }),
    ).resolves.toBe('203.0.113.7');
  });

  it('gives two clients behind Nginx different req.ip values (different throttle buckets)', async () => {
    const first = await ipFor({ 'x-forwarded-for': '203.0.113.7' });
    const second = await ipFor({ 'x-forwarded-for': '203.0.113.8' });

    expect(first).toBe('203.0.113.7');
    expect(second).toBe('203.0.113.8');
  });

  it('falls back to the socket address with no proxy headers (direct local dev)', async () => {
    await expect(ipFor({})).resolves.toBe('127.0.0.1');
  });
});
