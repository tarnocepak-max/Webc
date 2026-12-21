import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { resetSupabaseBackendClientForTesting } from '../../server/supabaseClient.ts';

export const OPERATIONAL_DB_FILE = path.resolve('data/morajaws_database.json');

export const ISOLATED_ENV_KEYS = [
  'ALLOW_LOCAL_JSON_MODE',
  'ALLOW_LOCAL_JSON_DB',
  'LOCAL_JSON_DB_PATH',
  'NODE_ENV',
  'SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_ANON_KEY',
  'VITE_SUPABASE_ANON_KEY',
  'DATABASE_URL',
  'VERCEL',
  'VERCEL_ENV',
  'AWS_LAMBDA_FUNCTION_NAME',
  'VERCEL_REGION'
] as const;

export interface EnvSnapshot {
  keys: string[];
  values: Record<string, string | undefined>;
}

export interface DbAndSessionsSnapshot {
  keys: string[];
  values: Record<string, any>;
  hasSessionsField: boolean;
  sessionsFieldSameRef: boolean;
  sessionsFieldClone: any;
  sessions: any[];
}

export function cloneJsonSafe<T>(value: T): T {
  if (value === undefined) return undefined as T;
  return JSON.parse(JSON.stringify(value));
}

export function computeFileSha256(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function captureEnvSnapshot(extraKeys: readonly string[] = []): EnvSnapshot {
  const keys = Array.from(new Set([...ISOLATED_ENV_KEYS, ...extraKeys]));
  const values: Record<string, string | undefined> = {};
  for (const key of keys) {
    values[key] = process.env[key];
  }
  return { keys, values };
}

export function restoreEnvSnapshot(snapshot: EnvSnapshot): void {
  for (const key of snapshot.keys) {
    const val = snapshot.values[key];
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
}

export function snapshotDbAndSessions(db: Record<string, any>, serverSessions: any[]): DbAndSessionsSnapshot {
  const hasSessionsField = Object.prototype.hasOwnProperty.call(db, 'sessions');
  const sessionsFieldSameRef = hasSessionsField && db.sessions === serverSessions;
  const sessionsFieldClone =
    hasSessionsField && !sessionsFieldSameRef ? cloneJsonSafe(db.sessions) : undefined;

  const keys = Object.keys(db).filter(k => k !== 'sessions');
  const values: Record<string, any> = {};
  for (const key of keys) {
    values[key] = cloneJsonSafe(db[key]);
  }

  return {
    keys,
    values,
    hasSessionsField,
    sessionsFieldSameRef,
    sessionsFieldClone,
    sessions: cloneJsonSafe(serverSessions)
  };
}

export function restoreDbAndSessions(
  db: Record<string, any>,
  serverSessions: any[],
  snapshot: DbAndSessionsSnapshot,
  invalidateGlobalConfigCache?: (key?: string) => void
): void {
  // Remove any keys added during the test run
  for (const currentKey of Object.keys(db)) {
    if (currentKey === 'sessions') continue;
    if (!Object.prototype.hasOwnProperty.call(snapshot.values, currentKey)) {
      delete db[currentKey];
    }
  }
  // Restore original keys
  for (const key of snapshot.keys) {
    db[key] = cloneJsonSafe(snapshot.values[key]);
  }

  // Restore SERVER_SESSIONS in place so module references remain valid
  serverSessions.length = 0;
  serverSessions.push(...cloneJsonSafe(snapshot.sessions));

  if (snapshot.hasSessionsField) {
    db.sessions = snapshot.sessionsFieldSameRef
      ? serverSessions
      : cloneJsonSafe(snapshot.sessionsFieldClone);
  } else {
    delete db.sessions;
  }

  if (typeof invalidateGlobalConfigCache === 'function') {
    invalidateGlobalConfigCache();
  }
}

export interface CloseHttpServerOptions {
  timeoutMs?: number;
}

const DEFAULT_CLOSE_SERVER_TIMEOUT_MS = 2000;

export async function closeHttpServer(
  server: http.Server | null | undefined,
  options?: CloseHttpServerOptions
): Promise<void> {
  if (!server) return;
  if (!server.listening) return;

  const rawTimeout = options?.timeoutMs;
  const timeoutMs =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? rawTimeout
      : DEFAULT_CLOSE_SERVER_TIMEOUT_MS;

  await new Promise<void>((resolve, reject) => {
    const closeErrors: unknown[] = [];
    let settled = false;

    const onError = (err: Error) => {
      if (settled) return;
      closeErrors.push(err);
    };

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.removeListener('error', onError);

      if (err !== undefined && err !== null) {
        closeErrors.push(err);
      }

      if (closeErrors.length === 0) {
        resolve();
      } else if (closeErrors.length === 1) {
        reject(closeErrors[0]);
      } else {
        reject(
          new AggregateError(
            closeErrors,
            `HTTP server cleanup failed with ${closeErrors.length} errors`
          )
        );
      }
    };

    const timer = setTimeout(() => {
      finish(new Error(`Timed out closing HTTP server after ${timeoutMs}ms`));
    }, timeoutMs);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      timer.unref();
    }

    server.on('error', onError);

    if (typeof server.closeAllConnections === 'function') {
      try {
        server.closeAllConnections();
      } catch (closeAllErr) {
        closeErrors.push(closeAllErr);
      }
    }

    try {
      server.close(closeErr => {
        finish(closeErr);
      });
    } catch (syncCloseErr) {
      finish(syncCloseErr);
    }
  });
}

export type IsolatedDbCleanupStep =
  | 'restoreEnv'
  | 'removeTempDir'
  | 'resetSupabaseClient'
  | 'closeServer'
  | 'restoreDb'
  | 'beforeRestore'
  | 'afterRestore'
  | 'attachCleanupErrors';

export interface IsolatedDbCleanupFailure {
  step: IsolatedDbCleanupStep;
  error: unknown;
}

export interface IsolatedLocalDbSetupDeps {
  mkdtempSync?: (prefix: string) => string;
  rmSync?: (targetPath: string, options?: fs.RmOptions) => void;
  existsSync?: (targetPath: string) => boolean;
  resetSupabaseClient?: () => void;
  restoreEnv?: (snapshot: EnvSnapshot) => void;
  initTempDb?: (tempDbFile: string, tempDir: string) => void;
  onCleanupError?: (failure: IsolatedDbCleanupFailure, primaryError: unknown) => void;
}

function defaultReportCleanupError(
  failure: IsolatedDbCleanupFailure,
  primaryError: unknown
): void {
  console.error(
    `[isolatedLocalDb][CLEANUP ERROR during ${failure.step} - primary error preserved]:`,
    failure.error,
    { primaryError }
  );
}

function writeReporterFallback(
  step: IsolatedDbCleanupStep,
  reporterErr: unknown,
  originalCleanupError: unknown,
  primaryError: unknown
): void {
  const message = `[isolatedLocalDb][CLEANUP REPORTER ERROR during ${step}]:`;
  try {
    console.error(message, reporterErr, { originalCleanupError, primaryError });
  } catch (consoleErr) {
    process.stderr.write(
      `${message} ${String(reporterErr)} | originalCleanupError=${String(originalCleanupError)} | primaryError=${String(primaryError)} | consoleError=${String(consoleErr)}\n`
    );
  }
}

function reportCleanupFailures(
  failures: readonly IsolatedDbCleanupFailure[],
  primaryError: unknown,
  onCleanupError: (failure: IsolatedDbCleanupFailure, primaryError: unknown) => void
): void {
  for (const failure of failures) {
    try {
      onCleanupError(failure, primaryError);
    } catch (reporterErr) {
      writeReporterFallback(failure.step, reporterErr, failure.error, primaryError);
    }
  }
}

function attachCleanupErrors(
  primaryError: unknown,
  failures: readonly IsolatedDbCleanupFailure[],
  onCleanupError: (failure: IsolatedDbCleanupFailure, primaryError: unknown) => void
): void {
  if (failures.length === 0) return;

  const reportAttachFailure = (reason: unknown) => {
    reportCleanupFailures(
      [{ step: 'attachCleanupErrors', error: reason }],
      primaryError,
      onCleanupError
    );
  };

  if (typeof primaryError !== 'object' || primaryError === null) {
    reportAttachFailure(
      new TypeError(
        `Cannot attach cleanupErrors to non-object primary error (${primaryError === null ? 'null' : typeof primaryError})`
      )
    );
    return;
  }

  try {
    const target = primaryError as { cleanupErrors?: unknown };
    const descriptor = Object.getOwnPropertyDescriptor(target, 'cleanupErrors');

    if (!descriptor) {
      if (!Object.isExtensible(primaryError)) {
        reportAttachFailure(
          new TypeError('Cannot attach cleanupErrors to non-extensible primary error')
        );
        return;
      }
      Object.defineProperty(target, 'cleanupErrors', {
        value: [...failures],
        enumerable: true,
        configurable: true,
        writable: true
      });
      return;
    }

    const isDataDescriptor = 'value' in descriptor;
    const existing = isDataDescriptor && Array.isArray(descriptor.value) ? descriptor.value : [];
    const merged = [...existing, ...failures];

    if (descriptor.configurable) {
      Object.defineProperty(target, 'cleanupErrors', {
        value: merged,
        enumerable: true,
        configurable: true,
        writable: true
      });
      return;
    }

    if (isDataDescriptor && descriptor.writable) {
      Object.defineProperty(target, 'cleanupErrors', {
        value: merged
      });
      return;
    }

    reportAttachFailure(
      new TypeError(
        'Cannot modify existing non-configurable/non-writable cleanupErrors property on primary error'
      )
    );
  } catch (attachErr) {
    reportAttachFailure(attachErr);
  }
}

export interface IsolatedLocalDbContext {
  tempDir: string;
  tempDbFile: string;
  operationalDbFile: string;
  operationalHashBefore: string | null;
  envSnapshot: EnvSnapshot;
  dbSnapshot: DbAndSessionsSnapshot | null;
  captureDb: (db: Record<string, any>, serverSessions: any[]) => DbAndSessionsSnapshot;
  cleanup: (options?: {
    server?: http.Server | null;
    db?: Record<string, any> | null;
    serverSessions?: any[] | null;
    invalidateGlobalConfigCache?: (key?: string) => void;
    beforeRestore?: () => void | Promise<void>;
    afterRestore?: () => void | Promise<void>;
    label?: string;
    skipOperationalHashCheck?: boolean;
  }) => Promise<void>;
}

/**
 * Creates an isolated temporary JSON database environment backed by os.tmpdir().
 * Never touches data/morajaws_database.json and asserts its SHA-256 is unchanged on cleanup.
 */
export function setupIsolatedLocalDb(options?: {
  prefix?: string;
  extraEnvKeys?: readonly string[];
  operationalDbFile?: string;
  deps?: IsolatedLocalDbSetupDeps;
}): IsolatedLocalDbContext {
  const prefix = options?.prefix || 'morajaws-test-db-';
  const operationalDbFile = options?.operationalDbFile || OPERATIONAL_DB_FILE;
  const deps = options?.deps;
  const mkdtempSync = deps?.mkdtempSync ?? (targetPrefix => fs.mkdtempSync(targetPrefix));
  const rmSync = deps?.rmSync ?? ((targetPath, rmOptions) => fs.rmSync(targetPath, rmOptions));
  const existsSync = deps?.existsSync ?? (targetPath => fs.existsSync(targetPath));
  const resetSupabaseClient = deps?.resetSupabaseClient ?? resetSupabaseBackendClientForTesting;
  const restoreEnv = deps?.restoreEnv ?? restoreEnvSnapshot;
  const onCleanupError = deps?.onCleanupError ?? defaultReportCleanupError;

  const envSnapshot = captureEnvSnapshot(options?.extraEnvKeys || []);
  const operationalHashBefore = computeFileSha256(operationalDbFile);
  const tempDir = mkdtempSync(path.join(os.tmpdir(), prefix));
  let tempDbFile = '';

  try {
    tempDbFile = path.join(tempDir, 'test_db.json');
    process.env.NODE_ENV = 'test';
    process.env.LOCAL_JSON_DB_PATH = tempDbFile;
    process.env.ALLOW_LOCAL_JSON_MODE = 'true';
    process.env.ALLOW_LOCAL_JSON_DB = 'true';
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.DATABASE_URL;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    delete process.env.VERCEL_REGION;

    if (deps?.initTempDb) {
      deps.initTempDb(tempDbFile, tempDir);
    }

    resetSupabaseClient();
  } catch (err) {
    const cleanupFailures: IsolatedDbCleanupFailure[] = [];

    try {
      restoreEnv(envSnapshot);
    } catch (cleanupErr) {
      cleanupFailures.push({ step: 'restoreEnv', error: cleanupErr });
    }

    try {
      rmSync(tempDir, { recursive: true, force: true });
      if (existsSync(tempDir)) {
        cleanupFailures.push({
          step: 'removeTempDir',
          error: new Error(`Temporary directory still exists after rollback: ${tempDir}`)
        });
      }
    } catch (cleanupErr) {
      cleanupFailures.push({ step: 'removeTempDir', error: cleanupErr });
    }

    if (cleanupFailures.length > 0) {
      reportCleanupFailures(cleanupFailures, err, onCleanupError);
      attachCleanupErrors(err, cleanupFailures, onCleanupError);
    }

    throw err;
  }

  let capturedDb: Record<string, any> | null = null;
  let capturedSessions: any[] | null = null;
  let dbSnapshot: DbAndSessionsSnapshot | null = null;

  const ctx: IsolatedLocalDbContext = {
    tempDir,
    tempDbFile,
    operationalDbFile,
    operationalHashBefore,
    envSnapshot,
    get dbSnapshot() {
      return dbSnapshot;
    },
    captureDb(db, serverSessions) {
      capturedDb = db;
      capturedSessions = serverSessions;
      dbSnapshot = snapshotDbAndSessions(db, serverSessions);
      return dbSnapshot;
    },
    async cleanup(cleanupOpts) {
      const targetDb = cleanupOpts?.db ?? capturedDb;
      const targetSessions = cleanupOpts?.serverSessions ?? capturedSessions;
      const cleanupFailures: IsolatedDbCleanupFailure[] = [];
      const recordFailure = (step: IsolatedDbCleanupStep, error: unknown) => {
        cleanupFailures.push({ step, error });
      };

      try {
        if (cleanupOpts?.beforeRestore) {
          await cleanupOpts.beforeRestore();
        }
      } catch (err) {
        recordFailure('beforeRestore', err);
      }

      try {
        await closeHttpServer(cleanupOpts?.server);
      } catch (err) {
        recordFailure('closeServer', err);
      }

      try {
        if (targetDb && targetSessions && dbSnapshot) {
          restoreDbAndSessions(
            targetDb,
            targetSessions,
            dbSnapshot,
            cleanupOpts?.invalidateGlobalConfigCache
          );
        }
      } catch (err) {
        recordFailure('restoreDb', err);
      }

      try {
        if (cleanupOpts?.afterRestore) {
          await cleanupOpts.afterRestore();
        }
      } catch (err) {
        recordFailure('afterRestore', err);
      }

      try {
        resetSupabaseClient();
      } catch (err) {
        recordFailure('resetSupabaseClient', err);
      }

      try {
        restoreEnv(envSnapshot);
      } catch (err) {
        recordFailure('restoreEnv', err);
      }

      try {
        rmSync(tempDir, { recursive: true, force: true });
        if (existsSync(tempDir)) {
          recordFailure(
            'removeTempDir',
            new Error(`Temporary directory still exists after cleanup: ${tempDir}`)
          );
        }
      } catch (err) {
        recordFailure('removeTempDir', err);
      }

      if (cleanupFailures.length > 0) {
        const primaryFailure = cleanupFailures[0];
        const secondaryFailures = cleanupFailures.slice(1);
        if (secondaryFailures.length > 0) {
          reportCleanupFailures(secondaryFailures, primaryFailure.error, onCleanupError);
          attachCleanupErrors(primaryFailure.error, secondaryFailures, onCleanupError);
        }
        throw primaryFailure.error;
      }

      if (!cleanupOpts?.skipOperationalHashCheck) {
        const operationalHashAfter = computeFileSha256(operationalDbFile);
        const label = cleanupOpts?.label || prefix;
        assert.equal(
          operationalHashAfter,
          operationalHashBefore,
          `Operational ${operationalDbFile} SHA-256 MUST remain unchanged after ${label}`
        );
      }
    }
  };

  return ctx;
}
