import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {
  ISOLATED_ENV_KEYS,
  OPERATIONAL_DB_FILE,
  captureEnvSnapshot,
  closeHttpServer,
  computeFileSha256,
  restoreEnvSnapshot,
  setupIsolatedLocalDb,
  type IsolatedDbCleanupFailure
} from './helpers/isolatedLocalDb.ts';

function readEnvMap(keys: readonly string[]): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const key of keys) {
    out[key] = process.env[key];
  }
  return out;
}

async function listenEphemeral(server: http.Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
}

test('Scenario 1: closeAllConnections fails while server.close succeeds -> server closes, failure surfaced, tempDir removed', async () => {
  const outerSnapshot = captureEnvSnapshot();
  const operationalHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);

  try {
    const envBefore = readEnvMap(ISOLATED_ENV_KEYS);
    const iso = setupIsolatedLocalDb({ prefix: 'morajaws-http-cleanup-s1-' });
    const server = http.createServer((_req, res) => res.end('ok'));
    await listenEphemeral(server);
    assert.equal(server.listening, true);

    const baselineErrorListeners = server.listenerCount('error');
    const closeAllErr = new Error('simulated closeAllConnections failure');
    const origClose = server.close.bind(server);
    let closeCalled = false;

    server.closeAllConnections = () => {
      throw closeAllErr;
    };
    server.close = ((cb?: (err?: Error) => void) => {
      closeCalled = true;
      return origClose(cb);
    }) as typeof server.close;

    let caught: unknown = null;
    try {
      await iso.cleanup({
        server,
        label: 'httpServerCleanupAudit-scenario1'
      });
    } catch (err) {
      caught = err;
    } finally {
      if (server.listening) {
        await new Promise<void>(resolve => origClose(() => resolve()));
      }
      if (fs.existsSync(iso.tempDir)) {
        fs.rmSync(iso.tempDir, { recursive: true, force: true });
      }
    }

    assert.equal(closeCalled, true, 'server.close() MUST still be called when closeAllConnections throws');
    assert.equal(server.listening, false, 'HTTP server must be closed');
    assert.equal(server.listenerCount('error'), baselineErrorListeners, 'error listener must be removed');
    assert.equal(caught, closeAllErr, 'closeAllConnections failure MUST be surfaced, not swallowed');
    assert.equal(fs.existsSync(iso.tempDir), false, 'tempDir MUST be removed despite closeAllConnections error');
    assert.deepEqual(readEnvMap(ISOLATED_ENV_KEYS), envBefore, 'env MUST be restored');
    assert.equal(computeFileSha256(OPERATIONAL_DB_FILE), operationalHashBefore);
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 2: closeAllConnections and server.close both fail -> both errors preserved, no unhandled rejection, no double settlement', async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', onUnhandled);

  try {
    // 2a: async close callback error + duplicate callback call
    {
      const server = http.createServer((_req, res) => res.end('ok'));
      await listenEphemeral(server);
      const origClose = server.close.bind(server);
      const baselineErrorListeners = server.listenerCount('error');
      const closeAllErr = new Error('simulated closeAllConnections failure (2a)');
      const closeCbErr = new Error('simulated server.close callback failure (2a)');
      let callbackInvocations = 0;

      server.closeAllConnections = () => {
        throw closeAllErr;
      };
      server.close = ((cb?: (err?: Error) => void) => {
        return origClose(() => {
          callbackInvocations += 1;
          cb?.(closeCbErr);
          // Attempt duplicate settlement
          cb?.(new Error('duplicate callback error that must be ignored'));
        });
      }) as typeof server.close;

      let caught: unknown = null;
      try {
        await closeHttpServer(server, { timeoutMs: 250 });
      } catch (err) {
        caught = err;
      } finally {
        if (server.listening) {
          await new Promise<void>(resolve => origClose(() => resolve()));
        }
      }

      assert.ok(caught instanceof AggregateError, 'Multiple close errors MUST be preserved in AggregateError');
      const agg = caught as AggregateError;
      assert.equal(agg.errors.length, 2, 'Exactly two errors must be recorded (duplicate callback ignored)');
      assert.equal(agg.errors[0], closeAllErr);
      assert.equal(agg.errors[1], closeCbErr);
      assert.equal(callbackInvocations, 1);
      assert.equal(server.listening, false);
      assert.equal(server.listenerCount('error'), baselineErrorListeners);
    }

    // 2b: synchronous server.close throw + closeAllConnections throw + emitted error event
    {
      const server = http.createServer((_req, res) => res.end('ok'));
      await listenEphemeral(server);
      const origClose = server.close.bind(server);
      const baselineErrorListeners = server.listenerCount('error');
      const closeAllErr = new Error('simulated closeAllConnections failure (2b)');
      const emittedErr = new Error('simulated error event during close (2b)');
      const syncCloseErr = new Error('simulated sync server.close throw (2b)');

      server.closeAllConnections = () => {
        throw closeAllErr;
      };
      server.close = ((cb?: (err?: Error) => void) => {
        server.emit('error', emittedErr);
        // Schedule late callback to ensure settled guard prevents double settlement
        queueMicrotask(() => cb?.(new Error('late callback after sync throw')));
        throw syncCloseErr;
      }) as typeof server.close;

      let caught: unknown = null;
      try {
        await closeHttpServer(server, { timeoutMs: 250 });
      } catch (err) {
        caught = err;
      } finally {
        if (server.listening) {
          await new Promise<void>(resolve => origClose(() => resolve()));
        }
      }

      assert.ok(caught instanceof AggregateError);
      const agg = caught as AggregateError;
      assert.deepEqual(agg.errors, [closeAllErr, emittedErr, syncCloseErr]);
      assert.equal(server.listenerCount('error'), baselineErrorListeners);
    }

    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(unhandled.length, 0, 'Must produce zero unhandled rejections');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});

test('Scenario 3: server.close callback never completes -> bounded timeout failure reported and listeners cleaned up', async () => {
  const server = http.createServer((_req, res) => res.end('ok'));
  await listenEphemeral(server);
  const origClose = server.close.bind(server);
  const baselineErrorListeners = server.listenerCount('error');
  const closeAllErr = new Error('closeAllConnections failed before hang');
  let lateCallbackRef: ((err?: Error) => void) | undefined;

  server.closeAllConnections = () => {
    throw closeAllErr;
  };
  server.close = ((cb?: (err?: Error) => void) => {
    lateCallbackRef = cb;
    // Intentionally never call cb
    return server;
  }) as typeof server.close;

  const startedAt = Date.now();
  let caught: unknown = null;
  try {
    await closeHttpServer(server, { timeoutMs: 50 });
  } catch (err) {
    caught = err;
  } finally {
    // Late callback after timeout must be a safe no-op
    lateCallbackRef?.(new Error('late callback error after timeout'));
    server.close = origClose;
    if (server.listening) {
      await new Promise<void>(resolve => origClose(() => resolve()));
    }
  }
  const elapsedMs = Date.now() - startedAt;

  assert.ok(elapsedMs < 1000, `Expected short bounded timeout, got ${elapsedMs}ms`);
  assert.equal(server.listenerCount('error'), baselineErrorListeners, 'error listener must be cleaned up on timeout');
  assert.ok(caught instanceof AggregateError, 'Must preserve both closeAllConnections error and timeout error');
  const agg = caught as AggregateError;
  assert.equal(agg.errors.length, 2);
  assert.equal(agg.errors[0], closeAllErr);
  assert.match(String((agg.errors[1] as Error)?.message || ''), /Timed out closing HTTP server after 50ms/);

  // Also test standalone timeout with no closeAllConnections error
  const server2 = http.createServer((_req, res) => res.end('ok'));
  await listenEphemeral(server2);
  const origClose2 = server2.close.bind(server2);
  const baselineErrorListeners2 = server2.listenerCount('error');
  server2.close = (() => server2) as typeof server2.close;

  let caught2: unknown = null;
  try {
    await closeHttpServer(server2, { timeoutMs: 40 });
  } catch (err) {
    caught2 = err;
  } finally {
    server2.close = origClose2;
    if (server2.listening) {
      await new Promise<void>(resolve => origClose2(() => resolve()));
    }
  }
  assert.ok(caught2 instanceof Error);
  assert.match((caught2 as Error).message, /Timed out closing HTTP server after 40ms/);
  assert.equal(server2.listenerCount('error'), baselineErrorListeners2);
});

test('Scenario 4: attachCleanupErrors on non-extensible & non-object primary errors -> primary preserved, cleanup and attach failures reported', () => {
  const outerSnapshot = captureEnvSnapshot();
  try {
    // 4a: non-extensible Error
    {
      const primaryError = Object.preventExtensions(new Error('primary setup failure'));
      const rmErr = new Error('simulated rmSync failure');
      const reported: Array<{ failure: IsolatedDbCleanupFailure; primaryError: unknown }> = [];
      let createdTempDir: string | null = null;

      let caught: unknown = null;
      try {
        setupIsolatedLocalDb({
          prefix: 'morajaws-http-cleanup-s4a-',
          deps: {
            mkdtempSync(prefix) {
              createdTempDir = fs.mkdtempSync(prefix);
              return createdTempDir;
            },
            resetSupabaseClient() {
              throw primaryError;
            },
            rmSync() {
              throw rmErr;
            },
            onCleanupError(failure, pErr) {
              reported.push({ failure, primaryError: pErr });
            }
          }
        });
      } catch (err) {
        caught = err;
      } finally {
        if (createdTempDir && fs.existsSync(createdTempDir)) {
          fs.rmSync(createdTempDir, { recursive: true, force: true });
        }
      }

      assert.equal(caught, primaryError, 'Primary non-extensible error MUST be preserved');
      assert.equal(reported.length, 2, 'Both cleanup failure and attach failure must be reported');
      assert.equal(reported[0].failure.step, 'removeTempDir');
      assert.equal(reported[0].failure.error, rmErr);
      assert.equal(reported[0].primaryError, primaryError);
      assert.equal(reported[1].failure.step, 'attachCleanupErrors');
      assert.match(String((reported[1].failure.error as Error)?.message || ''), /non-extensible/);
    }

    // 4b: non-object primary errors (string & null)
    for (const primitiveErr of ['string primary error', null] as const) {
      const rmErr = new Error(`rm failure for ${String(primitiveErr)}`);
      const reported: IsolatedDbCleanupFailure[] = [];
      let createdTempDir: string | null = null;

      let caught: unknown = 'UNSET';
      try {
        setupIsolatedLocalDb({
          prefix: 'morajaws-http-cleanup-s4b-',
          deps: {
            mkdtempSync(prefix) {
              createdTempDir = fs.mkdtempSync(prefix);
              return createdTempDir;
            },
            resetSupabaseClient() {
              throw primitiveErr;
            },
            rmSync() {
              throw rmErr;
            },
            onCleanupError(failure) {
              reported.push(failure);
            }
          }
        });
      } catch (err) {
        caught = err;
      } finally {
        if (createdTempDir && fs.existsSync(createdTempDir)) {
          fs.rmSync(createdTempDir, { recursive: true, force: true });
        }
      }

      assert.equal(caught, primitiveErr, 'Primitive/null primary error MUST be preserved');
      assert.equal(reported.length, 2);
      assert.equal(reported[0].step, 'removeTempDir');
      assert.equal(reported[0].error, rmErr);
      assert.equal(reported[1].step, 'attachCleanupErrors');
      assert.match(String((reported[1].error as Error)?.message || ''), /non-object/);
    }
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 5: primary error has non-writable / non-configurable cleanupErrors property (and throwing getter) -> primary preserved, cleanup and attach failures reported', () => {
  const outerSnapshot = captureEnvSnapshot();
  try {
    // 5a: non-writable, non-configurable data property
    {
      const primaryError = new Error('primary setup failure with locked cleanupErrors');
      const existingSentinel = Object.freeze([{ step: 'beforeRestore', error: 'existing' }]);
      Object.defineProperty(primaryError, 'cleanupErrors', {
        value: existingSentinel,
        writable: false,
        configurable: false,
        enumerable: true
      });
      const rmErr = new Error('secondary rmSync failure');
      const reported: IsolatedDbCleanupFailure[] = [];
      let createdTempDir: string | null = null;

      let caught: unknown = null;
      try {
        setupIsolatedLocalDb({
          prefix: 'morajaws-http-cleanup-s5a-',
          deps: {
            mkdtempSync(prefix) {
              createdTempDir = fs.mkdtempSync(prefix);
              return createdTempDir;
            },
            resetSupabaseClient() {
              throw primaryError;
            },
            rmSync() {
              throw rmErr;
            },
            onCleanupError(failure) {
              reported.push(failure);
            }
          }
        });
      } catch (err) {
        caught = err;
      } finally {
        if (createdTempDir && fs.existsSync(createdTempDir)) {
          fs.rmSync(createdTempDir, { recursive: true, force: true });
        }
      }

      assert.equal(caught, primaryError, 'Primary error MUST NOT be replaced by defineProperty TypeError');
      assert.equal((primaryError as { cleanupErrors?: unknown }).cleanupErrors, existingSentinel);
      assert.equal(reported.length, 2);
      assert.equal(reported[0].step, 'removeTempDir');
      assert.equal(reported[0].error, rmErr);
      assert.equal(reported[1].step, 'attachCleanupErrors');
      assert.match(String((reported[1].error as Error)?.message || ''), /non-configurable\/non-writable/);
    }

    // 5b: non-configurable throwing getter
    {
      const primaryError = new Error('primary setup failure with throwing cleanupErrors getter');
      Object.defineProperty(primaryError, 'cleanupErrors', {
        configurable: false,
        get() {
          throw new Error('getter explosion');
        }
      });
      const rmErr = new Error('secondary rmSync failure (getter case)');
      const reported: IsolatedDbCleanupFailure[] = [];
      let createdTempDir: string | null = null;

      let caught: unknown = null;
      try {
        setupIsolatedLocalDb({
          prefix: 'morajaws-http-cleanup-s5b-',
          deps: {
            mkdtempSync(prefix) {
              createdTempDir = fs.mkdtempSync(prefix);
              return createdTempDir;
            },
            resetSupabaseClient() {
              throw primaryError;
            },
            rmSync() {
              throw rmErr;
            },
            onCleanupError(failure) {
              reported.push(failure);
            }
          }
        });
      } catch (err) {
        caught = err;
      } finally {
        if (createdTempDir && fs.existsSync(createdTempDir)) {
          fs.rmSync(createdTempDir, { recursive: true, force: true });
        }
      }

      assert.equal(caught, primaryError);
      assert.equal(reported.length, 2);
      assert.equal(reported[0].step, 'removeTempDir');
      assert.equal(reported[0].error, rmErr);
      assert.equal(reported[1].step, 'attachCleanupErrors');
    }
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 6: reporter throws during multiple cleanup failures -> subsequent failures still reported, reporter error reported via fallback, primary error preserved', () => {
  const outerSnapshot = captureEnvSnapshot();
  const originalConsoleError = console.error;
  const originalStderrWrite = process.stderr.write;

  try {
    // 6a: onCleanupError throws on every failure, console.error fallback captures both
    {
      const fallbackLogs: unknown[][] = [];
      console.error = (...args: unknown[]) => {
        fallbackLogs.push(args);
      };

      const primaryError = new Error('primary setup failure (s6a)');
      const envErr = new Error('cleanup failure 1: restoreEnv');
      const rmErr = new Error('cleanup failure 2: removeTempDir');
      const reporterErr1 = new Error('reporter boom 1');
      const reporterErr2 = new Error('reporter boom 2');
      const seenSteps: string[] = [];
      let createdTempDir: string | null = null;

      let caught: (Error & { cleanupErrors?: IsolatedDbCleanupFailure[] }) | null = null;
      try {
        setupIsolatedLocalDb({
          prefix: 'morajaws-http-cleanup-s6a-',
          deps: {
            mkdtempSync(prefix) {
              createdTempDir = fs.mkdtempSync(prefix);
              return createdTempDir;
            },
            resetSupabaseClient() {
              throw primaryError;
            },
            restoreEnv() {
              throw envErr;
            },
            rmSync() {
              throw rmErr;
            },
            onCleanupError(failure) {
              seenSteps.push(failure.step);
              if (failure.step === 'restoreEnv') throw reporterErr1;
              throw reporterErr2;
            }
          }
        });
      } catch (err) {
        caught = err as Error & { cleanupErrors?: IsolatedDbCleanupFailure[] };
      } finally {
        if (createdTempDir && fs.existsSync(createdTempDir)) {
          fs.rmSync(createdTempDir, { recursive: true, force: true });
        }
      }

      assert.equal(caught, primaryError, 'Reporter error MUST NOT replace primary error');
      assert.deepEqual(seenSteps, ['restoreEnv', 'removeTempDir'], 'Subsequent cleanup failure MUST still be reported');
      assert.equal(fallbackLogs.length, 2, 'Both reporter errors must be emitted via console.error fallback');
      assert.match(String(fallbackLogs[0][0]), /CLEANUP REPORTER ERROR during restoreEnv/);
      assert.equal(fallbackLogs[0][1], reporterErr1);
      assert.match(String(fallbackLogs[1][0]), /CLEANUP REPORTER ERROR during removeTempDir/);
      assert.equal(fallbackLogs[1][1], reporterErr2);
      assert.equal(caught?.cleanupErrors?.length, 2);
    }

    // 6b: console.error itself throws -> process.stderr.write fallback captures reporter error safely
    {
      const stderrChunks: string[] = [];
      console.error = () => {
        throw new Error('console.error unavailable');
      };
      process.stderr.write = ((chunk: string | Uint8Array) => {
        stderrChunks.push(String(chunk));
        return true;
      }) as typeof process.stderr.write;

      const primaryError = new Error('primary setup failure (s6b)');
      const rmErr = new Error('cleanup failure: removeTempDir (s6b)');
      let createdTempDir: string | null = null;

      let caught: unknown = null;
      try {
        setupIsolatedLocalDb({
          prefix: 'morajaws-http-cleanup-s6b-',
          deps: {
            mkdtempSync(prefix) {
              createdTempDir = fs.mkdtempSync(prefix);
              return createdTempDir;
            },
            resetSupabaseClient() {
              throw primaryError;
            },
            rmSync() {
              throw rmErr;
            },
            onCleanupError() {
              throw new Error('reporter exploded too');
            }
          }
        });
      } catch (err) {
        caught = err;
      } finally {
        if (createdTempDir && fs.existsSync(createdTempDir)) {
          fs.rmSync(createdTempDir, { recursive: true, force: true });
        }
      }

      assert.equal(caught, primaryError);
      assert.equal(stderrChunks.length, 1);
      assert.match(stderrChunks[0], /CLEANUP REPORTER ERROR during removeTempDir/);
      assert.match(stderrChunks[0], /reporter exploded too/);
      assert.match(stderrChunks[0], /console\.error unavailable/);
    }
  } finally {
    console.error = originalConsoleError;
    process.stderr.write = originalStderrWrite;
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 7: normal cleanup closes HTTP server, supports repeated/not-listening calls, restores env, removes tempDir, leaves operational DB unchanged', async () => {
  const outerSnapshot = captureEnvSnapshot();
  const operationalHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);

  try {
    const envBefore = readEnvMap(ISOLATED_ENV_KEYS);
    const iso = setupIsolatedLocalDb({ prefix: 'morajaws-http-cleanup-s7-' });
    const neverListened = http.createServer((_req, res) => res.end('noop'));
    const server = http.createServer((_req, res) => res.end('ok'));

    await closeHttpServer(null);
    await closeHttpServer(undefined);
    await closeHttpServer(neverListened);

    await listenEphemeral(server);
    assert.equal(server.listening, true);

    await iso.cleanup({
      server,
      label: 'httpServerCleanupAudit-scenario7'
    });

    assert.equal(server.listening, false, 'HTTP server must be closed');
    // Repeated close call must be a clean no-op
    await closeHttpServer(server);
    assert.equal(fs.existsSync(iso.tempDir), false, 'tempDir must be removed');
    assert.deepEqual(readEnvMap(ISOLATED_ENV_KEYS), envBefore, 'env must be restored');
    assert.equal(computeFileSha256(OPERATIONAL_DB_FILE), operationalHashBefore, 'operational DB must remain unchanged');
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});
