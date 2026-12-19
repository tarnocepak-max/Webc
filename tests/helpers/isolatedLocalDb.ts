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

export async function closeHttpServer(server: http.Server | null | undefined): Promise<void> {
  if (!server) return;
  if (!server.listening) return;
  await new Promise<void>(resolve => {
    const timer = setTimeout(() => resolve(), 2000);
    if (typeof (timer as any).unref === 'function') (timer as any).unref();
    try {
      server.closeAllConnections?.();
    } catch {}
    server.close(() => {
      clearTimeout(timer);
      resolve();
    });
  });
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
}): IsolatedLocalDbContext {
  const prefix = options?.prefix || 'morajaws-test-db-';
  const operationalDbFile = options?.operationalDbFile || OPERATIONAL_DB_FILE;
  const envSnapshot = captureEnvSnapshot(options?.extraEnvKeys || []);
  const operationalHashBefore = computeFileSha256(operationalDbFile);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const tempDbFile = path.join(tempDir, 'test_db.json');

  try {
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

    resetSupabaseBackendClientForTesting();
  } catch (err) {
    try {
      restoreEnvSnapshot(envSnapshot);
    } catch {}
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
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

      try {
        if (cleanupOpts?.beforeRestore) {
          await cleanupOpts.beforeRestore();
        }
      } finally {
        try {
          await closeHttpServer(cleanupOpts?.server);
        } finally {
          try {
            if (targetDb && targetSessions && dbSnapshot) {
              restoreDbAndSessions(
                targetDb,
                targetSessions,
                dbSnapshot,
                cleanupOpts?.invalidateGlobalConfigCache
              );
            }
            if (cleanupOpts?.afterRestore) {
              await cleanupOpts.afterRestore();
            }
          } finally {
            resetSupabaseBackendClientForTesting();
            restoreEnvSnapshot(envSnapshot);
            try {
              fs.rmSync(tempDir, { recursive: true, force: true });
            } catch {}
          }
        }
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
