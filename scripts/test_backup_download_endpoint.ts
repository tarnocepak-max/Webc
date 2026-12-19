import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type { ServerUser } from '../server.ts';
import {
  setupIsolatedLocalDb,
  closeHttpServer,
  type IsolatedLocalDbContext
} from '../tests/helpers/isolatedLocalDb.ts';

const BACKUP_FILE_NAME = 'morajaws_production_firestore_backup.json';
const PRIMARY_BACKUP_FILE = path.resolve(process.cwd(), 'data', BACKUP_FILE_NAME);
const FALLBACK_BACKUP_FILE = path.resolve(process.cwd(), BACKUP_FILE_NAME);
const OPERATIONAL_DB_FILE = path.resolve(process.cwd(), 'data', 'morajaws_database.json');

const TARGET_CHECKSUM = 'c4b0b42c78f634735f1eb361947e641d096e13b9d071d8654fa13bfb5b1ab876';
const TARGET_SIZE = 1055520;

type TestStatus = 'PASS' | 'FAIL' | 'NOT RUN' | 'BLOCKED';

interface TestResult {
  id: string;
  category: 'endpoint' | 'fixture_artifact';
  name: string;
  status: TestStatus;
  expected: string;
  actual: string;
  details?: string;
}

interface FileIntegritySnapshot {
  path: string;
  exists: boolean;
  size: number | null;
  mtimeMs: number | null;
  mtimeIso: string | null;
  sha256: string | null;
}

export interface IsolatedBackupFixtures {
  tempDir: string;
  validFixturePath: string;
  validFixtureSize: number;
  validFixtureSha256: string;
  missingFixturePath: string;
  wrongSizeFixturePath: string;
  wrongChecksumFixturePath: string;
  cleanup: () => void;
}

export interface BackupFixtureFsDeps {
  mkdtempSync?: (prefix: string) => string;
  writeFileSync?: (
    filePath: string,
    data: Buffer | string,
    encoding?: BufferEncoding
  ) => void;
  rmSync?: (targetPath: string, options?: fs.RmOptions) => void;
  existsSync?: (targetPath: string) => boolean;
}

export interface BackupTestLifecycleOptions<TApp = any> {
  createFixtures: () => IsolatedBackupFixtures;
  setupIsolatedDb: () => IsolatedLocalDbContext;
  createApp: (context: { fixtures: IsolatedBackupFixtures; iso: IsolatedLocalDbContext }) => Promise<TApp>;
  createServer?: (app: TApp) => http.Server;
  listenServer?: (server: http.Server) => Promise<void>;
  closeServer?: (server: http.Server) => Promise<void>;
  postFlightCheck?: () => void | Promise<void>;
  existsSync?: (targetPath: string) => boolean;
  label?: string;
  run: (context: {
    fixtures: IsolatedBackupFixtures;
    iso: IsolatedLocalDbContext;
    server: http.Server;
  }) => Promise<void>;
}

function captureFileIntegrity(filePath: string): FileIntegritySnapshot {
  if (!fs.existsSync(filePath)) {
    return {
      path: filePath,
      exists: false,
      size: null,
      mtimeMs: null,
      mtimeIso: null,
      sha256: null
    };
  }
  const stat = fs.statSync(filePath);
  const buffer = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    path: filePath,
    exists: true,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    mtimeIso: stat.mtime.toISOString(),
    sha256
  };
}

function assertIntegrityUnchanged(
  label: string,
  before: FileIntegritySnapshot,
  after: FileIntegritySnapshot
): void {
  if (
    before.exists !== after.exists ||
    before.size !== after.size ||
    before.mtimeMs !== after.mtimeMs ||
    before.sha256 !== after.sha256
  ) {
    throw new Error(
      `FATAL INTEGRITY DRIFT on ${label} (${before.path}): before=${JSON.stringify(before)} after=${JSON.stringify(after)}`
    );
  }
}

export function createIsolatedBackupFixtures(deps?: BackupFixtureFsDeps): IsolatedBackupFixtures {
  const mkdtempSync = deps?.mkdtempSync ?? (prefix => fs.mkdtempSync(prefix));
  const writeFileSync =
    deps?.writeFileSync ??
    ((filePath, data, encoding) => {
      if (encoding) {
        fs.writeFileSync(filePath, data, encoding);
      } else {
        fs.writeFileSync(filePath, data);
      }
    });
  const rmSync = deps?.rmSync ?? ((targetPath, options) => fs.rmSync(targetPath, options));

  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'morajaws-backup-fixture-'));

  try {
    const validPayload = JSON.stringify(
      {
        fixture: 'morajaws_backup_download_isolated_test',
        version: 1,
        collections: {
          users: [{ id: 'fixture-user-1', role: 'super_admin' }],
          tickets: []
        }
      },
      null,
      2
    );
    const validBuffer = Buffer.from(validPayload, 'utf8');
    const validFixturePath = path.join(tempDir, 'valid_backup_fixture.json');
    writeFileSync(validFixturePath, validBuffer);

    const validFixtureSha256 = crypto.createHash('sha256').update(validBuffer).digest('hex');
    const validFixtureSize = validBuffer.length;

    // Missing file path inside tempDir (intentionally never created)
    const missingFixturePath = path.join(tempDir, 'missing_backup_fixture.json');

    // Wrong-size corrupt fixture inside tempDir
    const wrongSizeFixturePath = path.join(tempDir, 'corrupt_size_fixture.json');
    writeFileSync(wrongSizeFixturePath, '{"corrupted":true,"tampered":"invalid_size_fixture"}', 'utf8');

    // Same-size wrong-checksum corrupt fixture inside tempDir
    const wrongChecksumBuffer = Buffer.from(validBuffer);
    const lastByteIdx = wrongChecksumBuffer.length - 1;
    wrongChecksumBuffer[lastByteIdx] = wrongChecksumBuffer[lastByteIdx] === 0x7d ? 0x20 : 0x7d;
    const wrongChecksumFixturePath = path.join(tempDir, 'corrupt_checksum_fixture.json');
    writeFileSync(wrongChecksumFixturePath, wrongChecksumBuffer);

    return {
      tempDir,
      validFixturePath,
      validFixtureSize,
      validFixtureSha256,
      missingFixturePath,
      wrongSizeFixturePath,
      wrongChecksumFixturePath,
      cleanup() {
        rmSync(tempDir, { recursive: true, force: true });
      }
    };
  } catch (primaryErr) {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch (cleanupErr) {
      console.error('[CLEANUP WARNING - fixture setup error preserved]:', cleanupErr);
    }
    throw primaryErr;
  }
}

export async function listenHttpServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    try {
      server.listen(0, '127.0.0.1');
    } catch (syncErr) {
      server.removeListener('error', onError);
      server.removeListener('listening', onListening);
      reject(syncErr);
    }
  });
}

export async function runWithBackupTestLifecycle<TApp = any>(
  options: BackupTestLifecycleOptions<TApp>
): Promise<void> {
  const existsSync = options.existsSync ?? (targetPath => fs.existsSync(targetPath));
  const label = options.label ?? 'test_backup_download_endpoint';

  let fixtures: IsolatedBackupFixtures | null = null;
  let iso: IsolatedLocalDbContext | null = null;
  let server: http.Server | null = null;
  let primaryError: unknown = null;
  let hasPrimaryError = false;

  try {
    fixtures = options.createFixtures();
    iso = options.setupIsolatedDb();
    const app = await options.createApp({ fixtures, iso });
    server = options.createServer ? options.createServer(app) : http.createServer(app as any);

    if (options.listenServer) {
      await options.listenServer(server);
    } else {
      await listenHttpServer(server);
    }

    await options.run({ fixtures, iso, server });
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
          await closeHttpServer(server);
        }
      } catch (err) {
        cleanupErrors.push(err);
      }
    }

    if (iso !== null) {
      try {
        await iso.cleanup({ server: null, label });
      } catch (err) {
        cleanupErrors.push(err);
      }
    }

    if (fixtures !== null) {
      try {
        fixtures.cleanup();
        if (existsSync(fixtures.tempDir)) {
          cleanupErrors.push(new Error(`Temp fixture directory still exists: ${fixtures.tempDir}`));
        }
      } catch (err) {
        cleanupErrors.push(err);
      }
    }

    if (options.postFlightCheck) {
      try {
        await options.postFlightCheck();
      } catch (err) {
        cleanupErrors.push(err);
      }
    }

    if (hasPrimaryError) {
      for (const cErr of cleanupErrors) {
        console.error('[CLEANUP WARNING - primary error preserved]:', cErr);
      }
    } else if (cleanupErrors.length > 0) {
      hasPrimaryError = true;
      primaryError = cleanupErrors[0];
      for (const extraErr of cleanupErrors.slice(1)) {
        console.error('[ADDITIONAL CLEANUP ERROR]:', extraErr);
      }
    }
  }

  if (hasPrimaryError) {
    throw primaryError;
  }
}

function resolveExistingProductionBackupPath(): string | null {
  if (fs.existsSync(PRIMARY_BACKUP_FILE)) return PRIMARY_BACKUP_FILE;
  if (fs.existsSync(FALLBACK_BACKUP_FILE)) return FALLBACK_BACKUP_FILE;
  return null;
}

async function loginUser(
  baseUrl: string,
  username: string,
  password: string
): Promise<{ token: string; role: string } | null> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  if (!res.ok) {
    return null;
  }
  const data = await res.json();
  return { token: data.token, role: data.user?.role };
}

function formatSnapshot(snap: FileIntegritySnapshot): string {
  if (!snap.exists) return 'ABSENT';
  return `${snap.size} bytes, mtime=${snap.mtimeIso}, sha256=${snap.sha256}`;
}

async function runTestSuite(): Promise<number> {
  console.log('================================================================');
  console.log('TEST SUITE: GET /api/admin/backup/download (ISOLATED & SAFE)');
  console.log('================================================================\n');

  const results: TestResult[] = [];
  const record = (entry: TestResult) => {
    results.push(entry);
    console.log(`[TEST ${entry.id}] [${entry.status}] ${entry.name}`);
    console.log(`         Expected: ${entry.expected}`);
    console.log(`         Actual:   ${entry.actual}`);
    if (entry.details) {
      console.log(`         Details:  ${entry.details}`);
    }
    console.log('');
  };

  // Pre-flight read-only integrity snapshots (operational DB & both backup locations)
  const preDbSnap = captureFileIntegrity(OPERATIONAL_DB_FILE);
  const prePrimaryBackupSnap = captureFileIntegrity(PRIMARY_BACKUP_FILE);
  const preFallbackBackupSnap = captureFileIntegrity(FALLBACK_BACKUP_FILE);
  const existingBackupPath = resolveExistingProductionBackupPath();
  const existingBackupSnap = existingBackupPath ? captureFileIntegrity(existingBackupPath) : null;

  console.log(`[PRE-FLIGHT] Operational DB:  ${formatSnapshot(preDbSnap)}`);
  console.log(`[PRE-FLIGHT] Primary Backup:  ${formatSnapshot(prePrimaryBackupSnap)}`);
  console.log(`[PRE-FLIGHT] Fallback Backup: ${formatSnapshot(preFallbackBackupSnap)}\n`);

  let superAdminUsername = '';
  const superAdminPassword = 'BackupAdminPassword123!';
  let leaderUsername = '';
  const leaderPassword = 'BackupLeaderPassword123!';

  await runWithBackupTestLifecycle({
    label: 'test_backup_download_endpoint',
    createFixtures: () => createIsolatedBackupFixtures(),
    setupIsolatedDb: () => setupIsolatedLocalDb({ prefix: 'morajaws-backup-endpoint-' }),
    createApp: async ({ fixtures, iso }) => {
      // -----------------------------------------------------------------------
      // Isolated Backup Fixture Artifact Checks (purely in os.tmpdir())
      // -----------------------------------------------------------------------
      const validSnap = captureFileIntegrity(fixtures.validFixturePath);
      const validFixtureOk =
        validSnap.exists &&
        validSnap.size === fixtures.validFixtureSize &&
        validSnap.sha256 === fixtures.validFixtureSha256;
      record({
        id: 'FIXTURE-1',
        category: 'fixture_artifact',
        name: 'Isolated valid backup fixture created in os.tmpdir() with verified size & SHA-256',
        status: validFixtureOk ? 'PASS' : 'FAIL',
        expected: `${fixtures.validFixtureSize} bytes, sha256=${fixtures.validFixtureSha256}`,
        actual: formatSnapshot(validSnap)
      });

      const missingExists = fs.existsSync(fixtures.missingFixturePath);
      record({
        id: 'FIXTURE-2',
        category: 'fixture_artifact',
        name: 'Isolated missing fixture path in os.tmpdir() does not exist (no production rename)',
        status: !missingExists ? 'PASS' : 'FAIL',
        expected: 'exists=false',
        actual: `exists=${missingExists}`
      });

      const wrongSizeSnap = captureFileIntegrity(fixtures.wrongSizeFixturePath);
      const wrongSizeOk = wrongSizeSnap.exists && wrongSizeSnap.size !== fixtures.validFixtureSize;
      record({
        id: 'FIXTURE-3',
        category: 'fixture_artifact',
        name: 'Isolated corrupt-size fixture created in os.tmpdir() (no production overwrite)',
        status: wrongSizeOk ? 'PASS' : 'FAIL',
        expected: `exists=true, size != ${fixtures.validFixtureSize}`,
        actual: `exists=${wrongSizeSnap.exists}, size=${wrongSizeSnap.size}`
      });

      const wrongChecksumSnap = captureFileIntegrity(fixtures.wrongChecksumFixturePath);
      const wrongChecksumOk =
        wrongChecksumSnap.exists &&
        wrongChecksumSnap.size === fixtures.validFixtureSize &&
        wrongChecksumSnap.sha256 !== fixtures.validFixtureSha256;
      record({
        id: 'FIXTURE-4',
        category: 'fixture_artifact',
        name: 'Isolated corrupt-checksum fixture created in os.tmpdir() (same size, mismatched SHA-256)',
        status: wrongChecksumOk ? 'PASS' : 'FAIL',
        expected: `size=${fixtures.validFixtureSize}, sha256 != ${fixtures.validFixtureSha256}`,
        actual: `size=${wrongChecksumSnap.size}, sha256=${wrongChecksumSnap.sha256}`
      });

      // -----------------------------------------------------------------------
      // Isolated Express Server + Temp DB (never touches port 3000 or Supabase)
      // -----------------------------------------------------------------------
      const serverMod = await import('../server.ts');
      const authMod = await import('../server/customAuthService.ts');
      const { createExpressApp, db, SERVER_SESSIONS } = serverMod;
      iso.captureDb(db, SERVER_SESSIONS);

      const runTag = Date.now().toString(36);
      superAdminUsername = `sa_backup_${runTag}`;
      leaderUsername = `leader_backup_${runTag}`;

      const [saHash, leaderHash] = await Promise.all([
        authMod.hashPasswordWithBcrypt(superAdminPassword),
        authMod.hashPasswordWithBcrypt(leaderPassword)
      ]);

      const saUser: ServerUser = {
        id: `usr-sa-backup-${runTag}`,
        name: 'Backup Test Super Admin',
        username: superAdminUsername,
        email: `${superAdminUsername}@morajaws.test`,
        role: 'super_admin',
        active: true,
        passwordHash: saHash,
        sessionVersion: 1,
        mustChangePassword: false,
        createdAt: new Date().toISOString()
      };

      const leaderUser: ServerUser = {
        id: `usr-leader-backup-${runTag}`,
        name: 'Backup Test Leader',
        username: leaderUsername,
        email: `${leaderUsername}@morajaws.test`,
        role: 'leader',
        active: true,
        passwordHash: leaderHash,
        sessionVersion: 1,
        mustChangePassword: false,
        createdAt: new Date().toISOString()
      };

      db.users = [saUser, leaderUser];
      db.tickets = [];
      db.sessions = SERVER_SESSIONS;

      return createExpressApp({ skipVite: true });
    },
    postFlightCheck: () => {
      // Post-flight read-only integrity checks
      const postDbSnap = captureFileIntegrity(OPERATIONAL_DB_FILE);
      const postPrimaryBackupSnap = captureFileIntegrity(PRIMARY_BACKUP_FILE);
      const postFallbackBackupSnap = captureFileIntegrity(FALLBACK_BACKUP_FILE);

      console.log(`[POST-FLIGHT] Operational DB:  ${formatSnapshot(postDbSnap)}`);
      console.log(`[POST-FLIGHT] Primary Backup:  ${formatSnapshot(postPrimaryBackupSnap)}`);
      console.log(`[POST-FLIGHT] Fallback Backup: ${formatSnapshot(postFallbackBackupSnap)}\n`);

      assertIntegrityUnchanged('data/morajaws_database.json', preDbSnap, postDbSnap);
      assertIntegrityUnchanged(`data/${BACKUP_FILE_NAME}`, prePrimaryBackupSnap, postPrimaryBackupSnap);
      assertIntegrityUnchanged(BACKUP_FILE_NAME, preFallbackBackupSnap, postFallbackBackupSnap);
    },
    run: async ({ server }) => {
      const address = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${address.port}`;

    // TEST 1: Akses tanpa autentikasi -> HTTP 401 (UNAUTHENTICATED)
    const res1 = await fetch(`${baseUrl}/api/admin/backup/download`);
    const body1 = await res1.json().catch(() => ({}));
    record({
      id: '1',
      category: 'endpoint',
      name: 'Akses tanpa autentikasi ditolak',
      status: res1.status === 401 && body1.code === 'UNAUTHENTICATED' ? 'PASS' : 'FAIL',
      expected: 'HTTP 401 (UNAUTHENTICATED)',
      actual: `HTTP ${res1.status} (${body1.code || 'NO_CODE'})`,
      details: body1.error
    });

    // TEST 2: Pengguna non-Super Admin (leader) -> HTTP 403 (REQUIRE_BACKUP_PERMISSION)
    const leaderAuth = await loginUser(baseUrl, leaderUsername, leaderPassword);
    if (!leaderAuth) throw new Error('Gagal login akun test leader di isolated DB');
    const res2 = await fetch(`${baseUrl}/api/admin/backup/download`, {
      headers: { Authorization: `Bearer ${leaderAuth.token}` }
    });
    const body2 = await res2.json().catch(() => ({}));
    record({
      id: '2',
      category: 'endpoint',
      name: 'Akses non-Super Admin ditolak',
      status: res2.status === 403 && body2.code === 'REQUIRE_BACKUP_PERMISSION' ? 'PASS' : 'FAIL',
      expected: 'HTTP 403 (REQUIRE_BACKUP_PERMISSION)',
      actual: `HTTP ${res2.status} (${body2.code || 'NO_CODE'})`,
      details: body2.error
    });

    // Authenticate isolated Super Admin
    const adminAuth = await loginUser(baseUrl, superAdminUsername, superAdminPassword);
    if (!adminAuth) throw new Error('Gagal login akun test super_admin di isolated DB');

    // TEST 3B: Query parameter ?token=... wajib ditolak -> HTTP 401 (QUERY_TOKEN_FORBIDDEN)
    const res3b = await fetch(`${baseUrl}/api/admin/backup/download?token=${encodeURIComponent(adminAuth.token)}`);
    const body3b = await res3b.json().catch(() => ({}));
    record({
      id: '3B',
      category: 'endpoint',
      name: 'Akses via query parameter ?token=... ditolak',
      status: res3b.status === 401 && body3b.code === 'QUERY_TOKEN_FORBIDDEN' ? 'PASS' : 'FAIL',
      expected: 'HTTP 401 (QUERY_TOKEN_FORBIDDEN)',
      actual: `HTTP ${res3b.status} (${body3b.code || 'NO_CODE'})`,
      details: body3b.error
    });

    // TEST 3, 6, 7: Authenticated Super Admin download (ONLY read-only if real backup exists & matches target)
    const realBackupValid =
      existingBackupSnap !== null &&
      existingBackupSnap.exists &&
      existingBackupSnap.size === TARGET_SIZE &&
      existingBackupSnap.sha256 === TARGET_CHECKSUM;

    if (realBackupValid) {
      const res3 = await fetch(`${baseUrl}/api/admin/backup/download`, {
        headers: { Authorization: `Bearer ${adminAuth.token}` }
      });
      const contentType = res3.headers.get('content-type');
      const contentDisp = res3.headers.get('content-disposition');
      const contentLength = res3.headers.get('content-length');
      const downloadedBuffer = Buffer.from(await res3.arrayBuffer());
      const downloadedHash = crypto.createHash('sha256').update(downloadedBuffer).digest('hex');

      const pass3 =
        res3.status === 200 &&
        (contentType?.includes('application/json') ?? false) &&
        (contentDisp?.includes('attachment') ?? false) &&
        (contentDisp?.includes(BACKUP_FILE_NAME) ?? false);
      record({
        id: '3',
        category: 'endpoint',
        name: 'Super Admin terautentikasi menerima file attachment',
        status: pass3 ? 'PASS' : 'FAIL',
        expected: 'HTTP 200 dengan Content-Type application/json & Content-Disposition attachment',
        actual: `HTTP ${res3.status}, Type: ${contentType}, Disp: ${contentDisp}`,
        details: `Content-Length header: ${contentLength}`
      });

      record({
        id: '6',
        category: 'endpoint',
        name: 'Ukuran file hasil unduhan sesuai target/fixture',
        status: downloadedBuffer.length === TARGET_SIZE ? 'PASS' : 'FAIL',
        expected: `${TARGET_SIZE} bytes`,
        actual: `${downloadedBuffer.length} bytes`
      });

      record({
        id: '7',
        category: 'endpoint',
        name: 'SHA-256 file unduhan cocok dengan target/fixture',
        status: downloadedHash === TARGET_CHECKSUM ? 'PASS' : 'FAIL',
        expected: TARGET_CHECKSUM,
        actual: downloadedHash
      });
    } else {
      const reason = existingBackupPath
        ? `File backup produksi (${existingBackupPath}) tidak cocok dengan target checksum/ukuran; tidak dimodifikasi oleh test.`
        : 'File backup produksi tidak tersedia dan endpoint /api/admin/backup/download di server.ts meng-hardcode path, ukuran (1055520), dan SHA-256 tanpa mekanisme override test-only. Tidak membuat file palsu di lokasi produksi.';

      record({
        id: '3',
        category: 'endpoint',
        name: 'Super Admin terautentikasi menerima file attachment',
        status: 'NOT RUN',
        expected: 'HTTP 200 dengan Content-Type application/json & Content-Disposition attachment',
        actual: 'NOT RUN (no configurable fixture path on endpoint)',
        details: reason
      });

      record({
        id: '6',
        category: 'endpoint',
        name: 'Ukuran file hasil unduhan sesuai target/fixture',
        status: 'NOT RUN',
        expected: `${TARGET_SIZE} bytes (or configurable fixture size)`,
        actual: 'NOT RUN (no configurable fixture path on endpoint)',
        details: reason
      });

      record({
        id: '7',
        category: 'endpoint',
        name: 'SHA-256 file unduhan cocok dengan target/fixture',
        status: 'NOT RUN',
        expected: `${TARGET_CHECKSUM} (or configurable fixture SHA-256)`,
        actual: 'NOT RUN (no configurable fixture path on endpoint)',
        details: reason
      });
    }

    // TEST 4: File tidak ditemukan -> HTTP 404 (BACKUP_FILE_NOT_FOUND)
    // Strictly read-only: NEVER rename or delete an existing backup file!
    if (!existingBackupPath) {
      const res4 = await fetch(`${baseUrl}/api/admin/backup/download`, {
        headers: { Authorization: `Bearer ${adminAuth.token}` }
      });
      const body4 = await res4.json().catch(() => ({}));
      record({
        id: '4',
        category: 'endpoint',
        name: 'Penolakan saat file tidak ditemukan pada server',
        status: res4.status === 404 && body4.code === 'BACKUP_FILE_NOT_FOUND' ? 'PASS' : 'FAIL',
        expected: 'HTTP 404 (BACKUP_FILE_NOT_FOUND)',
        actual: `HTTP ${res4.status} (${body4.code || 'NO_CODE'})`,
        details: `${body4.error || ''} (Read-only check: no production backup file existed, zero rename/unlink performed)`
      });
    } else {
      record({
        id: '4',
        category: 'endpoint',
        name: 'Penolakan saat file tidak ditemukan pada server',
        status: 'NOT RUN',
        expected: 'HTTP 404 (BACKUP_FILE_NOT_FOUND)',
        actual: 'NOT RUN (real backup file exists; endpoint lacks configurable path override)',
        details:
          'Dilarang me-rename/menghapus file backup produksi. Endpoint /api/admin/backup/download belum mendukung override path khusus test.'
      });
    }

    // TEST 5: Checksum/ukuran tidak cocok -> HTTP 409 (INTEGRITY_SIZE_MISMATCH / INTEGRITY_CHECKSUM_MISMATCH)
    // Always NOT RUN unless endpoint supports test-only path override (never write dummy/corrupt files to production path!)
    record({
      id: '5',
      category: 'endpoint',
      name: 'Pembatalan unduhan saat integritas ukuran/checksum tidak cocok',
      status: 'NOT RUN',
      expected: 'HTTP 409 (INTEGRITY_SIZE_MISMATCH / INTEGRITY_CHECKSUM_MISMATCH)',
      actual: 'NOT RUN (endpoint hardcodes backup path/size/SHA-256 without test-only override)',
      details:
        'Fixture korup (ukuran & checksum) telah diisolasi di os.tmpdir(), namun server.ts tidak menyediakan konfigurasi path backup khusus test sehingga endpoint tidak dapat diarahkan tanpa mengubah production source.'
    });
    }
  });

  // Deduplication check: ensure no duplicate test IDs
  const seenIds = new Set<string>();
  for (const r of results) {
    if (seenIds.has(r.id)) {
      throw new Error(`Duplicate test result ID detected: ${r.id}`);
    }
    seenIds.add(r.id);
  }

  const countByStatus = (status: TestStatus, category?: TestResult['category']) =>
    results.filter(r => r.status === status && (!category || r.category === category)).length;

  console.log('================================================================');
  console.log('RINGKASAN HASIL PENGUJIAN');
  console.log('================================================================');
  for (const r of results) {
    console.log(`[${r.category.toUpperCase()}][TEST ${r.id}] [${r.status}] ${r.name}`);
  }
  console.log('----------------------------------------------------------------');
  console.log(
    `ENDPOINT: PASS=${countByStatus('PASS', 'endpoint')} | FAIL=${countByStatus('FAIL', 'endpoint')} | NOT RUN=${countByStatus('NOT RUN', 'endpoint')} | BLOCKED=${countByStatus('BLOCKED', 'endpoint')}`
  );
  console.log(
    `FIXTURE:  PASS=${countByStatus('PASS', 'fixture_artifact')} | FAIL=${countByStatus('FAIL', 'fixture_artifact')} | NOT RUN=${countByStatus('NOT RUN', 'fixture_artifact')} | BLOCKED=${countByStatus('BLOCKED', 'fixture_artifact')}`
  );
  console.log('================================================================');

  return countByStatus('FAIL') > 0 ? 1 : 0;
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  runTestSuite()
    .then(code => {
      process.exitCode = code;
    })
    .catch(err => {
      console.error('Fatal test error:', err);
      process.exitCode = 1;
    });
}
