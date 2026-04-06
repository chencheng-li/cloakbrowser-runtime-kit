import { randomBytes } from 'crypto';
import { existsSync, unlinkSync } from 'fs';
import { createServer } from 'net';
import path from 'path';
import { BrowserManager } from './browser-manager';
import {
  ensureDir,
  getCurrentPointerPath,
  getProfileConfig,
  getStateFileForInstance,
  type RuntimeDefaults,
  type RuntimeInstanceState,
  writeJsonFile,
} from './config';

export function getArgValue(flag: string): string | undefined {
  const entry = process.argv.find((value) => value.startsWith(`${flag}=`));
  return entry?.slice(flag.length + 1);
}

export function extractBearerToken(headers: Headers): string | null {
  const raw = headers.get('authorization');
  if (!raw) return null;
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
}

export function isAuthorizedRequest(req: Request, authToken: string): boolean {
  return extractBearerToken(req.headers) === authToken;
}

export async function findAvailablePort(
  requestedPort?: number
): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', (error) => reject(error));
    server.listen(
      {
        host: '127.0.0.1',
        port: requestedPort ?? 0,
        exclusive: true,
      },
      () => {
        const address = server.address();
        if (!address || typeof address === 'string') {
          server.close(() => reject(new Error('Failed to resolve port')));
          return;
        }
        const { port } = address;
        server.close((error) => {
          if (error) reject(error);
          else resolve(port);
        });
      }
    );
  });
}

interface ServerHandlerDeps {
  authToken: string;
  startTime: number;
  state: RuntimeInstanceState;
  browserManager: BrowserManager;
  onShutdown: () => Promise<void>;
  runWorker: (payload: Record<string, unknown>) => {
    exitCode: number | null;
    stdout: Uint8Array;
    stderr: Uint8Array;
  };
}

function readWorkerFailure(worker: { stdout: Uint8Array; stderr: Uint8Array }): string {
  return (
    new TextDecoder().decode(worker.stderr).trim() ||
    new TextDecoder().decode(worker.stdout).trim()
  );
}

function readWorkerJson<T>(worker: { stdout: Uint8Array }): T {
  return JSON.parse(new TextDecoder().decode(worker.stdout)) as T;
}

export function createServerHandler(deps: ServerHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);

    if (req.method === 'OPTIONS') {
      return Response.json({ error: 'Cross-origin browser access is disabled.' }, { status: 403 });
    }

    if (url.pathname === '/health' && req.method === 'GET') {
      const healthy = await deps.browserManager.isHealthy();
      return Response.json({
        status: healthy ? 'healthy' : 'unhealthy',
        uptimeSeconds: Math.floor((Date.now() - deps.startTime) / 1000),
      });
    }

    if (!isAuthorizedRequest(req, deps.authToken)) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (url.pathname === '/v1/meta' && req.method === 'GET') {
      return Response.json({
        profileId: deps.state.profileId,
        runtimeInstanceId: deps.state.runtimeInstanceId,
        controlPort: deps.state.controlPort,
        cdpPort: deps.state.cdpPort,
        startedAt: deps.state.startedAt,
        status: deps.state.status,
      });
    }

    if (url.pathname === '/v1/stop' && req.method === 'POST') {
      await deps.onShutdown();
      return Response.json({ ok: true });
    }

    if (url.pathname === '/v1/page/open' && req.method === 'POST') {
      const body = (await req.json()) as { url: string };
      const worker = deps.runWorker({
        action: 'open',
        cdpPort: deps.state.cdpPort,
        url: body.url,
      });
      if (worker.exitCode !== 0) {
        return Response.json({ error: readWorkerFailure(worker) }, { status: 500 });
      }
      return Response.json(readWorkerJson(worker));
    }

    if (url.pathname === '/v1/capture/full-page' && req.method === 'POST') {
      const body = (await req.json()) as { pageUrl?: string };
      const worker = deps.runWorker({
        action: 'capture-full-page',
        cdpPort: deps.state.cdpPort,
        profileId: deps.state.profileId,
        pageUrl: body.pageUrl,
      });
      if (worker.exitCode !== 0) {
        return Response.json({ error: readWorkerFailure(worker) }, { status: 500 });
      }
      return Response.json(readWorkerJson(worker));
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  };
}

async function main() {
  const profileId = getArgValue('--profile-id');
  if (!profileId) {
    throw new Error('Usage: server.ts --profile-id=<profile-id>');
  }

  const configPath = getArgValue('--config-path');
  const requestedControlPort = getArgValue('--control-port');
  const requestedCdpPort = getArgValue('--cdp-port');
  const runtimeInstanceId =
    getArgValue('--runtime-instance-id') ||
    `${profileId}-${Date.now()}-${randomBytes(3).toString('hex')}`;
  const authToken = getArgValue('--auth-token') || randomBytes(24).toString('hex');

  const { profile, defaults } = getProfileConfig(profileId, configPath);
  const controlPort = await findAvailablePort(
    requestedControlPort ? parseInt(requestedControlPort, 10) : undefined
  );
  const cdpPort = await findAvailablePort(
    requestedCdpPort ? parseInt(requestedCdpPort, 10) : undefined
  );
  const stateFile =
    getArgValue('--state-file') ||
    getStateFileForInstance(runtimeInstanceId, defaults);
  const currentPointerPath = getCurrentPointerPath(profileId, defaults);

  ensureDir(defaults.stateRoot);
  ensureDir(defaults.logRoot);

  const browserManager = new BrowserManager();
  await browserManager.launch({
    profile,
    defaults,
    cdpPort,
  });

  const state: RuntimeInstanceState = {
    profileId,
    runtimeInstanceId,
    pid: process.pid,
    controlPort,
    cdpPort,
    authToken,
    stateFile,
    startedAt: new Date().toISOString(),
    status: 'healthy',
  };

  writeJsonFile(stateFile, state);
  writeJsonFile(currentPointerPath, {
    profileId,
    runtimeInstanceId,
    stateFile,
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    state.status = 'stopping';
    writeJsonFile(stateFile, state);
    await browserManager.close();
    try {
      unlinkSync(stateFile);
    } catch {
      // Ignore missing state files.
    }
    try {
      if (existsSync(currentPointerPath)) {
        unlinkSync(currentPointerPath);
      }
    } catch {
      // Ignore missing pointers.
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  const handler = createServerHandler({
    authToken,
    startTime: Date.now(),
    state,
    browserManager,
    onShutdown: shutdown,
    runWorker: (payload) =>
      Bun.spawnSync(['node', path.join(import.meta.dir, 'worker.mjs')], {
        stdin: new TextEncoder().encode(JSON.stringify(payload)),
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...process.env },
      }),
  });

  Bun.serve({
    hostname: '127.0.0.1',
    port: controlPort,
    fetch: handler,
  });
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
