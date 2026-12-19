import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  createIsolatedBackupFixtures,
  listenHttpServer,
  runWithBackupTestLifecycle,
  type IsolatedBackupFixtures
} from '../scripts/test_backup_download_endpoint.ts';
import type { IsolatedLocalDbContext } from './helpers/isolatedLocalDb.ts';

function createStubIsoContext(options: {
  tempDir: string;
  onCleanup?: () => Promise<void> | void;
}): IsolatedLocalDbContext {
  return {
    tempDir: options.tempDir,
    tempDbFile: path.join(options.tempDir, 'test_db.json'),
    operationalDbFile: path.resolve('data/morajaws_database.json'),
    operationalHashBefore: null,
    envSnapshot: { keys: [], values: {} },
    dbSnapshot: null,
    captureDb() {
      return {
        keys: [],
        values: {},
        hasSessionsField: false,
        sessionsFieldSameRef: false,
        sessionsFieldClone: undefined,
        sessions: []
      };
    },
    async cleanup() {
      try {
        await options.onCleanup?.();
      } finally {
        fs.rmSync(options.tempDir, { recursive: true, force: true });
      }
    }
  };
}

test('Scenario 1: temp directory created, fixture write fails -> primary error preserved and temp dir removed', () => {
  let createdTempDir: string | null = null;
  let writeAttempts = 0;

  assert.throws(
    () =>
      createIsolatedBackupFixtures({
        mkdtempSync(prefix) {
          createdTempDir = fs.mkdtempSync(prefix);
          return createdTempDir;
        },
        writeFileSync(filePath, data, encoding) {
          writeAttempts += 1;
          if (writeAttempts === 2) {
            throw new Error('simulated fixture write failure on corrupt_size_fixture.json');
          }
          if (encoding) {
            fs.writeFileSync(filePath, data, encoding);
          } else {
            fs.writeFileSync(filePath, data);
          }
        }
      }),
    /simulated fixture write failure on corrupt_size_fixture\.json/
  );

  assert.ok(createdTempDir !== null, 'tempDir should have been created before write failure');
  assert.equal(writeAttempts, 2);
  assert.equal(fs.existsSync(createdTempDir!), false, 'tempDir must be cleaned up after mid-write failure');
});

test('Scenario 1b: fixture write failure AND rmSync cleanup failure -> primary write error is NOT masked', () => {
  let rmCalled = false;

  assert.throws(
    () =>
      createIsolatedBackupFixtures({
        mkdtempSync() {
          return path.join(os.tmpdir(), 'morajaws-backup-fixture-virtual-');
        },
        writeFileSync() {
          throw new Error('primary fixture write error');
        },
        rmSync() {
          rmCalled = true;
          throw new Error('secondary fixture rmSync error');
        }
      }),
    /primary fixture write error/
  );

  assert.equal(rmCalled, true);
});

test('Scenario 2: fixture created, isolated DB setup fails -> primary error preserved, fixture cleaned up, DB/server cleanup not called', async () => {
  let createdFixtureDir: string | null = null;
  let fixtureCleanupCount = 0;
  let isoCleanupCount = 0;
  let closeServerCount = 0;

  await assert.rejects(
    () =>
      runWithBackupTestLifecycle({
        createFixtures: () => {
          const fixtures = createIsolatedBackupFixtures();
          createdFixtureDir = fixtures.tempDir;
          return {
            ...fixtures,
            cleanup() {
              fixtureCleanupCount += 1;
              fixtures.cleanup();
            }
          };
        },
        setupIsolatedDb: () => {
          throw new Error('simulated isolated DB setup failure');
        },
        createApp: async () => {
          throw new Error('createApp should never be called when setupIsolatedDb fails');
        },
        closeServer: async () => {
          closeServerCount += 1;
        },
        run: async () => {}
      }),
    /simulated isolated DB setup failure/
  );

  assert.ok(createdFixtureDir !== null);
  assert.equal(fixtureCleanupCount, 1);
  assert.equal(isoCleanupCount, 0);
  assert.equal(closeServerCount, 0);
  assert.equal(fs.existsSync(createdFixtureDir!), false, 'fixture tempDir must be removed');
});

test('Scenario 3: isolated DB created, createExpressApp fails -> primary error preserved, DB and fixture cleaned up, closeServer not called', async () => {
  let fixtureTempDir: string | null = null;
  let isoTempDir: string | null = null;
  let fixtureCleanupCount = 0;
  let isoCleanupCount = 0;
  let closeServerCount = 0;

  await assert.rejects(
    () =>
      runWithBackupTestLifecycle({
        createFixtures: () => {
          const fixtures = createIsolatedBackupFixtures();
          fixtureTempDir = fixtures.tempDir;
          return {
            ...fixtures,
            cleanup() {
              fixtureCleanupCount += 1;
              fixtures.cleanup();
            }
          };
        },
        setupIsolatedDb: () => {
          isoTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morajaws-test-iso-scenario3-'));
          return createStubIsoContext({
            tempDir: isoTempDir,
            onCleanup() {
              isoCleanupCount += 1;
            }
          });
        },
        createApp: async () => {
          throw new Error('simulated createExpressApp failure');
        },
        closeServer: async () => {
          closeServerCount += 1;
        },
        run: async () => {}
      }),
    /simulated createExpressApp failure/
  );

  assert.equal(fixtureCleanupCount, 1);
  assert.equal(isoCleanupCount, 1);
  assert.equal(closeServerCount, 0, 'uncreated server must not be forced to clean up');
  assert.equal(fs.existsSync(fixtureTempDir!), false);
  assert.equal(fs.existsSync(isoTempDir!), false);
});

test('Scenario 4: server created, listen fails (async error & sync throw) -> primary error preserved, server/DB/fixture cleaned up, zero dangling listeners', async () => {
  for (const mode of ['async', 'sync'] as const) {
    let fixtureTempDir: string | null = null;
    let isoTempDir: string | null = null;
    let createdServer: http.Server | null = null;
    let baselineError = 0;
    let baselineListening = 0;
    let fixtureCleanupCount = 0;
    let isoCleanupCount = 0;
    let closeServerCount = 0;

    const expectedMsg =
      mode === 'async' ? 'simulated async listen EADDRINUSE' : 'simulated sync listen throw';

    await assert.rejects(
      () =>
        runWithBackupTestLifecycle({
          createFixtures: () => {
            const fixtures = createIsolatedBackupFixtures();
            fixtureTempDir = fixtures.tempDir;
            return {
              ...fixtures,
              cleanup() {
                fixtureCleanupCount += 1;
                fixtures.cleanup();
              }
            };
          },
          setupIsolatedDb: () => {
            isoTempDir = fs.mkdtempSync(path.join(os.tmpdir(), `morajaws-test-iso-s4-${mode}-`));
            return createStubIsoContext({
              tempDir: isoTempDir,
              onCleanup() {
                isoCleanupCount += 1;
              }
            });
          },
          createApp: async () => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end('ok'),
          createServer: app => {
            const server = http.createServer(app);
            baselineError = server.listenerCount('error');
            baselineListening = server.listenerCount('listening');
            server.listen = (() => {
              if (mode === 'sync') {
                throw new Error(expectedMsg);
              }
              queueMicrotask(() => server.emit('error', new Error(expectedMsg)));
              return server;
            }) as typeof server.listen;
            createdServer = server;
            return server;
          },
          closeServer: async () => {
            closeServerCount += 1;
          },
          run: async () => {}
        }),
      new RegExp(expectedMsg)
    );

    assert.ok(createdServer !== null);
    assert.equal(createdServer!.listenerCount('error'), baselineError);
    assert.equal(createdServer!.listenerCount('listening'), baselineListening);
    assert.equal(createdServer!.listening, false);
    assert.equal(closeServerCount, 1);
    assert.equal(isoCleanupCount, 1);
    assert.equal(fixtureCleanupCount, 1);
    assert.equal(fs.existsSync(fixtureTempDir!), false);
    assert.equal(fs.existsSync(isoTempDir!), false);
  }
});

test('Scenario 5: assertion fails AND all cleanups fail -> primary assertion error preserved, all created resources attempted cleanup, no temp artifacts left', async () => {
  let fixtureTempDir: string | null = null;
  let isoTempDir: string | null = null;
  let createdServer: http.Server | null = null;
  let baselineError = 0;
  let baselineListening = 0;
  let closeServerCalled = false;
  let isoCleanupCalled = false;
  let fixtureCleanupCalled = false;
  let postFlightCalled = false;

  await assert.rejects(
    () =>
      runWithBackupTestLifecycle({
        createFixtures: (): IsolatedBackupFixtures => {
          const fixtures = createIsolatedBackupFixtures();
          fixtureTempDir = fixtures.tempDir;
          return {
            ...fixtures,
            cleanup() {
              fixtureCleanupCalled = true;
              fixtures.cleanup();
              throw new Error('secondary fixture cleanup error');
            }
          };
        },
        setupIsolatedDb: () => {
          isoTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morajaws-test-iso-scenario5-'));
          return createStubIsoContext({
            tempDir: isoTempDir,
            onCleanup() {
              isoCleanupCalled = true;
              throw new Error('secondary isolated DB cleanup error');
            }
          });
        },
        createApp: async () => (_req: http.IncomingMessage, res: http.ServerResponse) => res.end('ok'),
        createServer: app => {
          const server = http.createServer(app);
          baselineError = server.listenerCount('error');
          baselineListening = server.listenerCount('listening');
          return server;
        },
        closeServer: async server => {
          createdServer = server;
          closeServerCalled = true;
          await new Promise<void>(resolve => {
            server.closeAllConnections?.();
            server.close(() => resolve());
          });
          throw new Error('secondary server close error');
        },
        postFlightCheck: () => {
          postFlightCalled = true;
          throw new Error('secondary post-flight error');
        },
        run: async ({ server }) => {
          assert.equal(server.listenerCount('error'), baselineError);
          assert.equal(server.listenerCount('listening'), baselineListening);
          throw new Error('primary assertion failure must remain visible');
        }
      }),
    /primary assertion failure must remain visible/
  );

  assert.equal(closeServerCalled, true);
  assert.equal(isoCleanupCalled, true);
  assert.equal(fixtureCleanupCalled, true);
  assert.equal(postFlightCalled, true);
  assert.ok(createdServer !== null);
  assert.equal((createdServer as http.Server).listening, false);
  assert.equal(fs.existsSync(fixtureTempDir!), false);
  assert.equal(fs.existsSync(isoTempDir!), false);
});

test('listenHttpServer removes error & listening listeners on successful bind', async () => {
  const server = http.createServer((_req, res) => res.end('ok'));
  const baselineError = server.listenerCount('error');
  const baselineListening = server.listenerCount('listening');
  try {
    await listenHttpServer(server);
    assert.equal(server.listening, true);
    assert.equal(server.listenerCount('error'), baselineError);
    assert.equal(server.listenerCount('listening'), baselineListening);
  } finally {
    if (server.listening) {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }
});
