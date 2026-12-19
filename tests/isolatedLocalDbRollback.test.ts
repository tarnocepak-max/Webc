import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ISOLATED_ENV_KEYS,
  OPERATIONAL_DB_FILE,
  captureEnvSnapshot,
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

function setKnownPreSetupEnv(): void {
  process.env.NODE_ENV = 'development';
  process.env.ALLOW_LOCAL_JSON_MODE = 'false';
  process.env.ALLOW_LOCAL_JSON_DB = 'false';
  process.env.LOCAL_JSON_DB_PATH = '/tmp/pre-existing-path.json';
  process.env.SUPABASE_URL = 'https://example-pre-setup.supabase.co';
  process.env.VITE_SUPABASE_URL = 'https://example-pre-setup.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'pre-setup-service-role-placeholder';
  delete process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_ANON_KEY = 'pre-setup-anon-placeholder';
  delete process.env.VITE_SUPABASE_ANON_KEY;
  process.env.DATABASE_URL = 'postgres://localhost:5432/pre_setup';
  process.env.VERCEL = '1';
  process.env.VERCEL_ENV = 'preview';
  delete process.env.AWS_LAMBDA_FUNCTION_NAME;
  process.env.VERCEL_REGION = 'sin1';
}

test('Scenario 1: Supabase reset fails after tempDir & env mutation -> env restored exactly, tempDir removed, primary error preserved', () => {
  const outerSnapshot = captureEnvSnapshot();
  const operationalHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);

  try {
    setKnownPreSetupEnv();
    const envBefore = readEnvMap(ISOLATED_ENV_KEYS);
    let createdTempDir: string | null = null;
    let sawMutatedEnv = false;
    const primaryErr = new Error('simulated resetSupabaseBackendClientForTesting failure');

    let caught: unknown = null;
    try {
      setupIsolatedLocalDb({
        prefix: 'morajaws-rollback-s1-',
        deps: {
          mkdtempSync(prefix) {
            createdTempDir = fs.mkdtempSync(prefix);
            return createdTempDir;
          },
          resetSupabaseClient() {
            sawMutatedEnv =
              process.env.NODE_ENV === 'test' &&
              process.env.ALLOW_LOCAL_JSON_MODE === 'true' &&
              process.env.ALLOW_LOCAL_JSON_DB === 'true' &&
              process.env.LOCAL_JSON_DB_PATH === path.join(createdTempDir!, 'test_db.json') &&
              process.env.SUPABASE_URL === undefined &&
              process.env.VITE_SUPABASE_URL === undefined &&
              process.env.SUPABASE_SERVICE_ROLE_KEY === undefined &&
              process.env.SUPABASE_ANON_KEY === undefined &&
              process.env.DATABASE_URL === undefined &&
              process.env.VERCEL === undefined &&
              process.env.VERCEL_ENV === undefined &&
              process.env.VERCEL_REGION === undefined;
            throw primaryErr;
          }
        }
      });
    } catch (err) {
      caught = err;
    }

    assert.equal(caught, primaryErr, 'Primary error instance must be preserved');
    assert.ok(createdTempDir !== null, 'tempDir must have been created before Supabase reset failed');
    assert.equal(sawMutatedEnv, true, 'Environment must have been mutated before Supabase reset ran');
    assert.deepEqual(
      readEnvMap(ISOLATED_ENV_KEYS),
      envBefore,
      'All isolated environment variables must match exact pre-setup values'
    );
    assert.equal(fs.existsSync(createdTempDir!), false, 'Temporary directory must be deleted on rollback');
    assert.equal(computeFileSha256(OPERATIONAL_DB_FILE), operationalHashBefore);
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 2: Temporary DB initialization fails after partial artifact creation -> env restored, partial artifact & tempDir removed, primary error preserved', () => {
  const outerSnapshot = captureEnvSnapshot();
  const operationalHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);

  try {
    setKnownPreSetupEnv();
    const envBefore = readEnvMap(ISOLATED_ENV_KEYS);
    let createdTempDir: string | null = null;
    let createdPartialDbFile: string | null = null;
    let resetCalledAfterInitFail = false;
    const primaryErr = new Error('simulated temporary DB initialization failure');

    let caught: unknown = null;
    try {
      setupIsolatedLocalDb({
        prefix: 'morajaws-rollback-s2-',
        deps: {
          mkdtempSync(prefix) {
            createdTempDir = fs.mkdtempSync(prefix);
            return createdTempDir;
          },
          initTempDb(tempDbFile) {
            createdPartialDbFile = tempDbFile;
            fs.writeFileSync(tempDbFile, '{"partial":', 'utf8');
            assert.equal(fs.existsSync(tempDbFile), true, 'Partial DB artifact should exist before throw');
            assert.equal(process.env.LOCAL_JSON_DB_PATH, tempDbFile);
            throw primaryErr;
          },
          resetSupabaseClient() {
            resetCalledAfterInitFail = true;
          }
        }
      });
    } catch (err) {
      caught = err;
    }

    assert.equal(caught, primaryErr, 'Primary DB init error must be preserved');
    assert.equal(resetCalledAfterInitFail, false, 'resetSupabaseClient must not run after initTempDb throws');
    assert.ok(createdTempDir !== null);
    assert.ok(createdPartialDbFile !== null);
    assert.equal(fs.existsSync(createdPartialDbFile!), false, 'Partial DB file must be removed');
    assert.equal(fs.existsSync(createdTempDir!), false, 'Temporary directory must be removed');
    assert.deepEqual(
      readEnvMap(ISOLATED_ENV_KEYS),
      envBefore,
      'Environment variables must be restored after DB init failure'
    );
    assert.equal(computeFileSha256(OPERATIONAL_DB_FILE), operationalHashBefore);
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 3a: Setup fails AND both restoreEnv and rmSync fail -> primary error preserved, both cleanup failures reported explicitly (callback + attached cleanupErrors)', () => {
  const outerSnapshot = captureEnvSnapshot();

  try {
    setKnownPreSetupEnv();
    let createdTempDir: string | null = null;
    const primaryErr = new Error('primary setup failure (supabase reset)');
    const envCleanupErr = new Error('secondary restoreEnv failure');
    const rmCleanupErr = new Error('secondary rmSync EACCES failure');
    const reported: Array<{ failure: IsolatedDbCleanupFailure; primaryError: unknown }> = [];

    let caught: (Error & { cleanupErrors?: IsolatedDbCleanupFailure[] }) | null = null;
    try {
      setupIsolatedLocalDb({
        prefix: 'morajaws-rollback-s3a-',
        deps: {
          mkdtempSync(prefix) {
            createdTempDir = fs.mkdtempSync(prefix);
            return createdTempDir;
          },
          resetSupabaseClient() {
            throw primaryErr;
          },
          restoreEnv() {
            throw envCleanupErr;
          },
          rmSync() {
            throw rmCleanupErr;
          },
          onCleanupError(failure, primaryError) {
            reported.push({ failure, primaryError });
          }
        }
      });
    } catch (err) {
      caught = err as Error & { cleanupErrors?: IsolatedDbCleanupFailure[] };
    } finally {
      if (createdTempDir && fs.existsSync(createdTempDir)) {
        fs.rmSync(createdTempDir, { recursive: true, force: true });
      }
      restoreEnvSnapshot(outerSnapshot);
    }

    assert.equal(caught, primaryErr, 'Primary setup error must NOT be replaced by cleanup errors');
    assert.equal(reported.length, 2, 'Both cleanup failures must be reported explicitly');
    assert.equal(reported[0].failure.step, 'restoreEnv');
    assert.equal(reported[0].failure.error, envCleanupErr);
    assert.equal(reported[0].primaryError, primaryErr);
    assert.equal(reported[1].failure.step, 'removeTempDir');
    assert.equal(reported[1].failure.error, rmCleanupErr);
    assert.equal(reported[1].primaryError, primaryErr);

    assert.ok(Array.isArray(caught?.cleanupErrors), 'cleanupErrors must be attached to primary error');
    assert.equal(caught!.cleanupErrors!.length, 2);
    assert.equal(caught!.cleanupErrors![0].step, 'restoreEnv');
    assert.equal(caught!.cleanupErrors![0].error, envCleanupErr);
    assert.equal(caught!.cleanupErrors![1].step, 'removeTempDir');
    assert.equal(caught!.cleanupErrors![1].error, rmCleanupErr);
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 3b: Default reporter logs cleanup errors to console.error (no silent catch) AND detects leftover tempDir when rmSync does not remove it', () => {
  const outerSnapshot = captureEnvSnapshot();
  const originalConsoleError = console.error;
  const logged: unknown[][] = [];

  try {
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };

    setKnownPreSetupEnv();
    let createdTempDir: string | null = null;
    const primaryErr = new Error('primary setup error with silent rmSync');

    let caught: (Error & { cleanupErrors?: IsolatedDbCleanupFailure[] }) | null = null;
    try {
      setupIsolatedLocalDb({
        prefix: 'morajaws-rollback-s3b-',
        deps: {
          mkdtempSync(prefix) {
            createdTempDir = fs.mkdtempSync(prefix);
            return createdTempDir;
          },
          resetSupabaseClient() {
            throw primaryErr;
          },
          rmSync() {
            // Simulate rmSync returning without actually deleting tempDir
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

    assert.equal(caught, primaryErr);
    assert.ok(logged.length >= 1, 'Default reporter MUST emit cleanup failure to console.error');
    const serializedLog = String(logged[0][0]);
    assert.match(serializedLog, /CLEANUP ERROR during removeTempDir/);
    assert.match(serializedLog, /primary error preserved/);

    assert.ok(Array.isArray(caught?.cleanupErrors));
    assert.equal(caught!.cleanupErrors!.length, 1);
    assert.equal(caught!.cleanupErrors![0].step, 'removeTempDir');
    assert.match(
      String((caught!.cleanupErrors![0].error as Error)?.message || ''),
      /still exists after rollback/
    );
  } finally {
    console.error = originalConsoleError;
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 3c: cleanup() runs every step when multiple fail, does not swallow rmSync failure, and reports secondary errors explicitly', async () => {
  const outerSnapshot = captureEnvSnapshot();

  try {
    setKnownPreSetupEnv();
    const envBefore = readEnvMap(ISOLATED_ENV_KEYS);
    const reported: IsolatedDbCleanupFailure[] = [];
    const primaryCleanupErr = new Error('primary beforeRestore cleanup error');
    const rmErr = new Error('secondary rmSync failure during cleanup()');

    const iso = setupIsolatedLocalDb({
      prefix: 'morajaws-rollback-s3c-',
      deps: {
        rmSync() {
          throw rmErr;
        },
        onCleanupError(failure) {
          reported.push(failure);
        }
      }
    });

    const createdTempDir = iso.tempDir;
    let caught: (Error & { cleanupErrors?: IsolatedDbCleanupFailure[] }) | null = null;
    try {
      await iso.cleanup({
        skipOperationalHashCheck: true,
        beforeRestore() {
          throw primaryCleanupErr;
        }
      });
    } catch (err) {
      caught = err as Error & { cleanupErrors?: IsolatedDbCleanupFailure[] };
    } finally {
      if (fs.existsSync(createdTempDir)) {
        fs.rmSync(createdTempDir, { recursive: true, force: true });
      }
    }

    assert.equal(caught, primaryCleanupErr);
    assert.deepEqual(
      readEnvMap(ISOLATED_ENV_KEYS),
      envBefore,
      'restoreEnv must still run even when beforeRestore and rmSync fail'
    );
    assert.equal(reported.length, 1);
    assert.equal(reported[0].step, 'removeTempDir');
    assert.equal(reported[0].error, rmErr);
    assert.equal(caught?.cleanupErrors?.[0].error, rmErr);
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 3d: cleanup() surfaces rmSync failure directly when no earlier cleanup step fails', async () => {
  const outerSnapshot = captureEnvSnapshot();

  try {
    setKnownPreSetupEnv();
    const rmErr = new Error('standalone rmSync failure on normal cleanup');
    const iso = setupIsolatedLocalDb({
      prefix: 'morajaws-rollback-s3d-',
      deps: {
        rmSync() {
          throw rmErr;
        }
      }
    });

    const createdTempDir = iso.tempDir;
    try {
      await assert.rejects(
        () => iso.cleanup({ skipOperationalHashCheck: true }),
        err => err === rmErr
      );
    } finally {
      if (fs.existsSync(createdTempDir)) {
        fs.rmSync(createdTempDir, { recursive: true, force: true });
      }
    }
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});

test('Scenario 4: Normal setup succeeds -> handle usable, env configured for isolated test, cleanup restores env & removes tempDir, operational DB unchanged', async () => {
  const outerSnapshot = captureEnvSnapshot();
  const operationalHashBefore = computeFileSha256(OPERATIONAL_DB_FILE);

  try {
    setKnownPreSetupEnv();
    const envBefore = readEnvMap(ISOLATED_ENV_KEYS);

    const iso = setupIsolatedLocalDb({ prefix: 'morajaws-rollback-s4-' });
    try {
      assert.ok(fs.existsSync(iso.tempDir), 'tempDir must exist during active isolated session');
      assert.equal(path.dirname(iso.tempDir), path.resolve(os.tmpdir()));
      assert.equal(process.env.NODE_ENV, 'test');
      assert.equal(process.env.LOCAL_JSON_DB_PATH, iso.tempDbFile);
      assert.equal(process.env.ALLOW_LOCAL_JSON_MODE, 'true');
      assert.equal(process.env.ALLOW_LOCAL_JSON_DB, 'true');
      assert.equal(process.env.SUPABASE_URL, undefined);
      assert.equal(process.env.VITE_SUPABASE_URL, undefined);
      assert.equal(process.env.SUPABASE_SERVICE_ROLE_KEY, undefined);
      assert.equal(process.env.SUPABASE_SECRET_KEY, undefined);
      assert.equal(process.env.SUPABASE_ANON_KEY, undefined);
      assert.equal(process.env.VITE_SUPABASE_ANON_KEY, undefined);
      assert.equal(process.env.DATABASE_URL, undefined);
      assert.equal(process.env.VERCEL, undefined);
      assert.equal(process.env.VERCEL_ENV, undefined);
      assert.equal(process.env.AWS_LAMBDA_FUNCTION_NAME, undefined);
      assert.equal(process.env.VERCEL_REGION, undefined);

      // Handle is usable for isolated JSON DB reads/writes
      const payload = { ok: true, tickets: [{ id: 'iso-ticket-1' }] };
      fs.writeFileSync(iso.tempDbFile, JSON.stringify(payload), 'utf8');
      assert.deepEqual(JSON.parse(fs.readFileSync(iso.tempDbFile, 'utf8')), payload);

      // captureDb/restoreDb round-trip works
      const db: Record<string, any> = { tickets: [] };
      const sessions: any[] = [];
      db.sessions = sessions;
      iso.captureDb(db, sessions);
      db.tickets.push({ id: 'mutated' });
      db.extraKey = 'temp';
      sessions.push({ id: 'sess-1' });

      await iso.cleanup({ label: 'isolatedLocalDbRollback-scenario4' });

      assert.deepEqual(db.tickets, []);
      assert.equal('extraKey' in db, false);
      assert.deepEqual(sessions, []);
      assert.equal(db.sessions, sessions);
    } finally {
      if (fs.existsSync(iso.tempDir)) {
        fs.rmSync(iso.tempDir, { recursive: true, force: true });
      }
    }

    assert.equal(fs.existsSync(iso.tempDir), false, 'tempDir must be removed after normal cleanup');
    assert.deepEqual(
      readEnvMap(ISOLATED_ENV_KEYS),
      envBefore,
      'Environment variables must match pre-setup values after normal cleanup'
    );
    assert.equal(
      computeFileSha256(OPERATIONAL_DB_FILE),
      operationalHashBefore,
      'Operational DB SHA-256 must remain unchanged'
    );
  } finally {
    restoreEnvSnapshot(outerSnapshot);
  }
});
