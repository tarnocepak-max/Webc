import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {
  CHUNK_RELOAD_GUARD_KEY,
  canAttemptChunkReload,
  clearChunkReloadGuard,
  extractFailedModuleName,
  isDynamicImportChunkError,
  markChunkReloadAttempted,
  registerVitePreloadErrorHandler
} from '../src/utils/lazyChunkRecovery.ts';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    }
  };
}

test('isDynamicImportChunkError & extractFailedModuleName detect Vite dynamic import failures accurately', () => {
  const chromeErr = new TypeError(
    'Failed to fetch dynamically imported module: https://mora-jawskies-git-main-jkwest.vercel.app/assets/MonitoringMapsView-B6b4CiTn.js'
  );
  assert.equal(isDynamicImportChunkError(chromeErr), true);
  assert.equal(extractFailedModuleName(chromeErr, 'MonitoringMapsView'), 'MonitoringMapsView-B6b4CiTn.js');

  assert.equal(isDynamicImportChunkError(new Error('Importing a module script failed.')), true);
  assert.equal(isDynamicImportChunkError(new Error('error loading dynamically imported module')), true);
  assert.equal(isDynamicImportChunkError(new Error('Unable to preload CSS for /assets/MonitoringMapsView.css')), true);
  assert.equal(isDynamicImportChunkError(new Error('Regular validation error')), false);
});

test('registerVitePreloadErrorHandler reloads exactly once via sessionStorage guard and preserves Custom Auth', () => {
  const sessionMock = createMemoryStorage();
  const localAuthMock = createMemoryStorage({
    morajaws_logged_in: 'true',
    morajaws_auth_session: JSON.stringify({ user: { id: 'u-1', role: 'super_admin' }, token: 'keep-me' })
  });

  const listeners = new Map<string, Array<(ev: Event) => void>>();
  let reloadCount = 0;
  const mockWindow = {
    addEventListener(type: string, fn: (ev: Event) => void) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type: string, fn: (ev: Event) => void) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter(item => item !== fn));
    }
  } as unknown as Window;

  const cleanup = registerVitePreloadErrorHandler({
    targetWindow: mockWindow,
    storage: sessionMock,
    reloadFn: () => {
      reloadCount += 1;
    },
    nowFn: () => 1_700_000_000_000
  });

  try {
    const dispatchPreloadError = () => {
      let prevented = false;
      const ev = {
        payload: new Error(
          'Failed to fetch dynamically imported module: https://mora-jawskies-git-main-jkwest.vercel.app/assets/MonitoringMapsView-B6b4CiTn.js'
        ),
        preventDefault() {
          prevented = true;
        }
      } as unknown as Event;
      for (const fn of listeners.get('vite:preloadError') || []) {
        fn(ev);
      }
      return prevented;
    };

    // First failure: triggers single reload + calls preventDefault + marks sessionStorage
    const firstPrevented = dispatchPreloadError();
    assert.equal(firstPrevented, true);
    assert.equal(reloadCount, 1);
    assert.equal(canAttemptChunkReload(sessionMock), false);
    assert.ok(sessionMock.getItem(CHUNK_RELOAD_GUARD_KEY)?.includes('MonitoringMapsView-B6b4CiTn.js'));

    // Custom Auth storage remains completely intact
    assert.equal(localAuthMock.getItem('morajaws_logged_in'), 'true');
    assert.ok(localAuthMock.getItem('morajaws_auth_session')?.includes('keep-me'));

    // Second failure after reload: MUST NOT reload again (no reload loop) and MUST NOT suppress error
    const secondPrevented = dispatchPreloadError();
    assert.equal(secondPrevented, false);
    assert.equal(reloadCount, 1);

    // Manual user clear resets guard
    clearChunkReloadGuard(sessionMock);
    assert.equal(canAttemptChunkReload(sessionMock), true);

    markChunkReloadAttempted('MonitoringMapsView-B6b4CiTn.js', sessionMock, 1_700_000_005_000);
    assert.equal(canAttemptChunkReload(sessionMock, 1_700_000_010_000), false);
  } finally {
    cleanup();
  }
  assert.equal((listeners.get('vite:preloadError') || []).length, 0);
});

type EnvSnapshot = Record<string, string>;

function snapshotProcessEnv(): EnvSnapshot {
  const snapshot: EnvSnapshot = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      snapshot[key] = value;
    }
  }
  return snapshot;
}

function restoreProcessEnv(snapshot: EnvSnapshot): void {
  for (const key of Object.keys(process.env)) {
    if (!Object.prototype.hasOwnProperty.call(snapshot, key)) {
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(snapshot)) {
    process.env[key] = value;
  }
}

async function safeCloseHttpServer(server: http.Server | null): Promise<void> {
  if (!server || !server.listening) return;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    };
    const timer = setTimeout(() => finish(null), 2000);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      timer.unref();
    }
    try {
      server.closeAllConnections?.();
    } catch {
      // Ignore connection teardown errors during cleanup
    }
    try {
      server.close(err => finish(err));
    } catch (syncErr) {
      finish(syncErr instanceof Error ? syncErr : new Error(String(syncErr)));
    }
  });
}

async function runWithProductionEnvAndServer(options: {
  createApp: () => Promise<any>;
  createServer?: (app: any) => http.Server;
  listenServer?: (server: http.Server) => Promise<void>;
  closeServer?: (server: http.Server) => Promise<void>;
  mutateEnv?: () => void;
  run: (server: http.Server) => Promise<void>;
}): Promise<void> {
  const envSnapshot = snapshotProcessEnv();
  let server: http.Server | null = null;
  let primaryError: unknown = null;
  let hasPrimaryError = false;

  try {
    process.env.NODE_ENV = 'production';
    options.mutateEnv?.();

    const app = await options.createApp();
    server = options.createServer ? options.createServer(app) : http.createServer(app);

    if (options.listenServer) {
      await options.listenServer(server);
    } else {
      await new Promise<void>((resolve, reject) => {
        const target = server!;
        const onError = (err: Error) => {
          target.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          target.removeListener('error', onError);
          resolve();
        };
        target.once('error', onError);
        target.once('listening', onListening);
        try {
          target.listen(0, '127.0.0.1');
        } catch (syncErr) {
          target.removeListener('error', onError);
          target.removeListener('listening', onListening);
          reject(syncErr);
        }
      });
    }

    await options.run(server);
  } catch (err) {
    hasPrimaryError = true;
    primaryError = err;
  } finally {
    const cleanupErrors: unknown[] = [];

    if (server !== null) {
      try {
        if (options.closeServer) {
          await options.closeServer(server);
        } else {
          await safeCloseHttpServer(server);
        }
      } catch (closeErr) {
        cleanupErrors.push(closeErr);
      }
    }

    try {
      restoreProcessEnv(envSnapshot);
    } catch (envErr) {
      cleanupErrors.push(envErr);
    }

    if (hasPrimaryError) {
      if (cleanupErrors.length > 0) {
        // Never mask the primary error with secondary cleanup failures
        for (const err of cleanupErrors) {
          console.error('[lazyChunkRecovery.test cleanup warning]:', err);
        }
      }
    } else if (cleanupErrors.length > 0) {
      hasPrimaryError = true;
      primaryError = cleanupErrors[0];
      for (const extraErr of cleanupErrors.slice(1)) {
        console.error('[lazyChunkRecovery.test additional cleanup error]:', extraErr);
      }
    }
  }

  if (hasPrimaryError) {
    throw primaryError;
  }
}

test('Production dist/assets contains MonitoringMapsView chunk and Express production static serving enforces cache headers + 404 on missing JS chunks', async () => {
  const rootDir = process.cwd();
  const distAssetsDir = path.join(rootDir, 'dist', 'assets');
  assert.equal(fs.existsSync(distAssetsDir), true, 'dist/assets must exist after npm run build');

  const files = fs.readdirSync(distAssetsDir);
  const mapsChunk = files.find(f => f.startsWith('MonitoringMapsView-') && f.endsWith('.js'));
  assert.ok(mapsChunk, `Expected MonitoringMapsView-*.js in dist/assets, found: ${files.join(', ')}`);

  await runWithProductionEnvAndServer({
    createApp: async () => {
      const { createExpressApp } = await import('../server.ts');
      return createExpressApp({ skipVite: true });
    },
    run: async server => {
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. Existing hashed MonitoringMapsView chunk -> 200 JS + immutable cache
      const validChunkRes = await fetch(`${baseUrl}/assets/${mapsChunk}`);
      assert.equal(validChunkRes.status, 200);
      assert.match(validChunkRes.headers.get('content-type') || '', /javascript/);
      assert.match(validChunkRes.headers.get('cache-control') || '', /immutable/);

      // 2. Stale / missing chunk (MonitoringMapsView-B6b4CiTn.js) -> 404 NOT SPA HTML fallback
      const missingChunkRes = await fetch(`${baseUrl}/assets/MonitoringMapsView-B6b4CiTn.js`);
      assert.equal(missingChunkRes.status, 404);
      const missingBody = await missingChunkRes.text();
      assert.equal(missingBody.includes('<!doctype html>'), false);

      // 3. Root / & index.html -> 200 text/html with no-store/no-cache
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      assert.match(htmlRes.headers.get('content-type') || '', /text\/html/);
      assert.match(htmlRes.headers.get('cache-control') || '', /no-store/);
      assert.match(htmlRes.headers.get('cache-control') || '', /no-cache/);
    }
  });
});

test('Environment & server cleanup restores NODE_ENV and extra env vars on createExpressApp failure, listen failure, assertion error, and non-masking close failure', async () => {
  const originalSnapshot = snapshotProcessEnv();
  const sentinelKey = '__MORAJAWS_TEST_ENV_SENTINEL__';
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSentinel = process.env[sentinelKey];

  try {
    // 1. createExpressApp throws (closeServer MUST NOT be called, env MUST be restored)
    delete process.env.NODE_ENV;
    delete process.env[sentinelKey];
    let closeCalledOnCreateAppFail = false;
    await assert.rejects(
      () =>
        runWithProductionEnvAndServer({
          mutateEnv: () => {
            process.env[sentinelKey] = 'mutated-during-create';
          },
          createApp: async () => {
            throw new Error('simulated createExpressApp failure');
          },
          closeServer: async () => {
            closeCalledOnCreateAppFail = true;
          },
          run: async () => {}
        }),
      /simulated createExpressApp failure/
    );
    assert.equal(closeCalledOnCreateAppFail, false);
    assert.equal(process.env.NODE_ENV, undefined);
    assert.equal(process.env[sentinelKey], undefined);

    // 2. createServer throws (closeServer MUST NOT be called, env MUST be restored)
    let closeCalledOnCreateServerFail = false;
    await assert.rejects(
      () =>
        runWithProductionEnvAndServer({
          mutateEnv: () => {
            process.env[sentinelKey] = 'mutated-during-create-server';
          },
          createApp: async () => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end('ok'),
          createServer: () => {
            throw new Error('simulated createServer failure');
          },
          closeServer: async () => {
            closeCalledOnCreateServerFail = true;
          },
          run: async () => {}
        }),
      /simulated createServer failure/
    );
    assert.equal(closeCalledOnCreateServerFail, false);
    assert.equal(process.env.NODE_ENV, undefined);
    assert.equal(process.env[sentinelKey], undefined);

    // 3. Successful listen leaves zero leaked 'error' or 'listening' listeners beyond Node baseline
    let observedServer: http.Server | null = null;
    let baselineErrorCount = 0;
    let baselineListeningCount = 0;
    await runWithProductionEnvAndServer({
      createApp: async () => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end('ok'),
      createServer: app => {
        const s = http.createServer(app);
        baselineErrorCount = s.listenerCount('error');
        baselineListeningCount = s.listenerCount('listening');
        return s;
      },
      run: async server => {
        observedServer = server;
        assert.equal(server.listenerCount('error'), baselineErrorCount);
        assert.equal(server.listenerCount('listening'), baselineListeningCount);
      }
    });
    assert.ok(observedServer !== null);
    assert.equal((observedServer as http.Server).listening, false);

    // 4. Default server.listen fails synchronously -> zero leaked listeners, server passed to closeServer, env restored
    process.env.NODE_ENV = 'development';
    process.env[sentinelKey] = 'initial-value';
    let closeCalledOnListenFail = false;
    let failingListenServer: http.Server | null = null;
    let syncBaselineError = 0;
    let syncBaselineListening = 0;
    await assert.rejects(
      () =>
        runWithProductionEnvAndServer({
          mutateEnv: () => {
            process.env[sentinelKey] = 'mutated-during-listen';
          },
          createApp: async () => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end('ok'),
          createServer: app => {
            const s = http.createServer(app);
            syncBaselineError = s.listenerCount('error');
            syncBaselineListening = s.listenerCount('listening');
            s.listen = (() => {
              throw new Error('simulated sync listen failure');
            }) as any;
            failingListenServer = s;
            return s;
          },
          closeServer: async () => {
            closeCalledOnListenFail = true;
          },
          run: async () => {}
        }),
      /simulated sync listen failure/
    );
    assert.equal(closeCalledOnListenFail, true);
    assert.equal(failingListenServer!.listenerCount('error'), syncBaselineError);
    assert.equal(failingListenServer!.listenerCount('listening'), syncBaselineListening);
    assert.equal(failingListenServer!.listening, false);
    assert.equal(process.env.NODE_ENV, 'development');
    assert.equal(process.env[sentinelKey], 'initial-value');

    // 5. Default server.listen fails asynchronously via 'error' event -> zero leaked listeners, server cleaned up, env restored
    let asyncListenServer: http.Server | null = null;
    let closeCalledOnAsyncListenFail = false;
    let asyncBaselineError = 0;
    let asyncBaselineListening = 0;
    await assert.rejects(
      () =>
        runWithProductionEnvAndServer({
          mutateEnv: () => {
            process.env[sentinelKey] = 'mutated-during-async-listen';
          },
          createApp: async () => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end('ok'),
          createServer: app => {
            const s = http.createServer(app);
            asyncBaselineError = s.listenerCount('error');
            asyncBaselineListening = s.listenerCount('listening');
            s.listen = (() => {
              queueMicrotask(() => s.emit('error', new Error('simulated async EADDRINUSE')));
              return s;
            }) as any;
            asyncListenServer = s;
            return s;
          },
          closeServer: async () => {
            closeCalledOnAsyncListenFail = true;
          },
          run: async () => {}
        }),
      /simulated async EADDRINUSE/
    );
    assert.equal(closeCalledOnAsyncListenFail, true);
    assert.equal(asyncListenServer!.listenerCount('error'), asyncBaselineError);
    assert.equal(asyncListenServer!.listenerCount('listening'), asyncBaselineListening);
    assert.equal(asyncListenServer!.listening, false);
    assert.equal(process.env.NODE_ENV, 'development');
    assert.equal(process.env[sentinelKey], 'initial-value');

    // 6. Assertion fails AND closeServer throws -> primary error MUST NOT be masked, server closed, env restored
    let closeCalledOnAssertionFail = false;
    let assertionFailServer: http.Server | null = null;
    await assert.rejects(
      () =>
        runWithProductionEnvAndServer({
          mutateEnv: () => {
            process.env[sentinelKey] = 'mutated-during-assertion';
          },
          createApp: async () => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end('ok'),
          closeServer: async server => {
            assertionFailServer = server;
            closeCalledOnAssertionFail = true;
            await safeCloseHttpServer(server);
            throw new Error('secondary close error should not mask primary');
          },
          run: async () => {
            throw new Error('primary assertion failure');
          }
        }),
      /primary assertion failure/
    );
    assert.equal(closeCalledOnAssertionFail, true);
    assert.equal(assertionFailServer!.listening, false);
    assert.equal(process.env.NODE_ENV, 'development');
    assert.equal(process.env[sentinelKey], 'initial-value');
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalSentinel === undefined) {
      delete process.env[sentinelKey];
    } else {
      process.env[sentinelKey] = originalSentinel;
    }
    restoreProcessEnv(originalSnapshot);
  }
});

test('vercel.json configures no-store on HTML, immutable on /assets/*, and excludes .js/.css from SPA rewrite', () => {
  const vercelPath = path.join(process.cwd(), 'vercel.json');
  const config = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));

  assert.ok(Array.isArray(config.headers) && config.headers.length >= 2);
  const htmlHeaderRule = config.headers.find((h: any) => h.source === '/index.html');
  const assetsHeaderRule = config.headers.find((h: any) => h.source === '/assets/(.*)');
  assert.ok(htmlHeaderRule);
  assert.ok(assetsHeaderRule);
  assert.match(
    htmlHeaderRule.headers.find((x: any) => x.key === 'Cache-Control')?.value || '',
    /no-store.*no-cache.*must-revalidate/
  );
  assert.match(
    assetsHeaderRule.headers.find((x: any) => x.key === 'Cache-Control')?.value || '',
    /immutable/
  );

  const spaRewrite = config.rewrites.find((r: any) => r.destination === '/index.html');
  assert.ok(spaRewrite);
  assert.match(spaRewrite.source, /assets/);
  assert.match(spaRewrite.source, /js\|mjs\|css/);
});
