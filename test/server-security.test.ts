import { describe, expect, test } from 'bun:test';
import { createServerHandler, extractBearerToken, isAuthorizedRequest } from '../src/server';

describe('server auth helpers', () => {
  test('extracts bearer tokens', () => {
    expect(extractBearerToken(new Headers({ authorization: 'Bearer secret-token' }))).toBe(
      'secret-token'
    );
  });

  test('rejects malformed auth headers', () => {
    expect(extractBearerToken(new Headers({ authorization: 'Token nope' }))).toBeNull();
  });

  test('authorizes only exact bearer matches', () => {
    const req = new Request('http://127.0.0.1:19000/v1/meta', {
      headers: { authorization: 'Bearer secret-token' },
    });
    expect(isAuthorizedRequest(req, 'secret-token')).toBe(true);
    expect(isAuthorizedRequest(req, 'other-token')).toBe(false);
  });
});

describe('server handler security', () => {
  const handler = createServerHandler({
    authToken: 'secret-token',
    startTime: Date.now(),
    state: {
      profileId: 'demo-us',
      runtimeInstanceId: 'demo-us-1',
      pid: 12345,
      controlPort: 19000,
      cdpPort: 19001,
      authToken: 'secret-token',
      stateFile: '/tmp/demo-us-1.json',
      startedAt: new Date().toISOString(),
      status: 'healthy',
    },
    browserManager: {
      async isHealthy() {
        return true;
      },
      async close() {}
    } as any,
    async onShutdown() {},
    runWorker() {
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ ok: true })),
        stderr: new Uint8Array(),
      };
    },
  });

  test('health output is redacted', async () => {
    const response = await handler(new Request('http://127.0.0.1:19000/health'));
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.cdpPort).toBeUndefined();
    expect(json.profileId).toBeUndefined();
  });

  test('preflight requests are rejected', async () => {
    const response = await handler(
      new Request('http://127.0.0.1:19000/v1/stop', { method: 'OPTIONS' })
    );
    expect(response.status).toBe(403);
  });

  test('tokenless stop is rejected', async () => {
    const response = await handler(
      new Request('http://127.0.0.1:19000/v1/stop', { method: 'POST' })
    );
    expect(response.status).toBe(401);
  });

  test('tokenless capture is rejected', async () => {
    const response = await handler(
      new Request('http://127.0.0.1:19000/v1/capture/full-page', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'content-type': 'application/json' },
      })
    );
    expect(response.status).toBe(401);
  });
});
