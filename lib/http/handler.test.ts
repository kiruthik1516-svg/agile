import { afterEach, describe, expect, it } from 'vitest';
import { withApi } from './handler.js';

const originalKey = process.env.SERVICE_API_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.SERVICE_API_KEY;
  else process.env.SERVICE_API_KEY = originalKey;
});

describe('withApi', () => {
  it('wraps successful responses in the standard data envelope', async () => {
    process.env.SERVICE_API_KEY = 'test-secret';
    const route = withApi({ roles: ['mentor'], handler: async () => ({ ok: true }) });
    const response = await route(new Request('http://local.test/api', { headers: { 'x-api-key': 'test-secret', 'x-caller-role': 'mentor' } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { ok: true } });
    expect(response.headers.get('x-request-id')).toBeTruthy();
  });

  it('rejects missing and invalid service keys without invoking the route', async () => {
    process.env.SERVICE_API_KEY = 'test-secret';
    const route = withApi({ roles: ['mentor'], handler: async () => ({ ok: true }) });
    const response = await route(new Request('http://local.test/api'));
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe('UNAUTHORIZED');
  });

  it('rejects roles not enabled on the route', async () => {
    process.env.SERVICE_API_KEY = 'test-secret';
    const route = withApi({ roles: ['mentor'], handler: async () => ({ ok: true }) });
    const response = await route(new Request('http://local.test/api', { headers: { 'x-api-key': 'test-secret', 'x-caller-role': 'intern' } }));
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
  });

  it('returns a configuration error when the service key is not set', async () => {
    delete process.env.SERVICE_API_KEY;
    const route = withApi({ roles: ['mentor'], handler: async () => ({ ok: true }) });
    const response = await route(new Request('http://local.test/api', { headers: { 'x-api-key': 'test-secret' } }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('SERVICE_NOT_CONFIGURED');
  });
});