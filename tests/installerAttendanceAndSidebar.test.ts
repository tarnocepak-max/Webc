import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildInstallerAttendanceMonitoringSnapshot,
  getInstallerAttendanceHistoryData,
  getInstallerAttendanceMonitoringData,
  isValidAttendanceDateRange,
  type AttendanceBackendContext,
  type StaffAttendanceRow,
  type StaffPresenceRow
} from '../server/staffAttendanceService.ts';

const root = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

function createTestContext(): AttendanceBackendContext {
  const localUsers = [
    {
      id: 'inst-a1',
      userId: 'USR-A1',
      name: 'Budi Santoso',
      username: 'budi_alpha',
      role: 'installer',
      contractorId: 'ctr-alpha',
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      phone: '08120001',
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-a2',
      userId: 'USR-A2',
      name: 'Candra Wijaya',
      username: 'candra_alpha',
      role: 'installer',
      contractorId: 'ctr-alpha',
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      phone: '08120002',
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-a3-bandung',
      userId: 'USR-A3',
      name: 'Dedi Bandung',
      username: 'dedi_bandung',
      role: 'installer',
      contractorId: 'ctr-alpha',
      contractor: 'PT Alpha Fiber',
      area: 'Bandung',
      phone: '08120003',
      active: true,
      isDeleted: false
    },
    {
      id: 'inst-b1',
      userId: 'USR-B1',
      name: 'Eko Beta',
      username: 'eko_beta',
      role: 'installer',
      contractorId: 'ctr-beta',
      contractor: 'PT Beta Net',
      area: 'Jakarta Selatan',
      phone: '08120004',
      active: true,
      isDeleted: false
    },
    {
      id: 'leader-1',
      userId: 'LDR-1',
      name: 'Leader Alpha Jaksel',
      username: 'leader_alpha',
      role: 'leader',
      contractorId: 'ctr-alpha',
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      active: true,
      isDeleted: false
    }
  ];

  const localAttendanceRows: StaffAttendanceRow[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      userId: 'inst-a1',
      attendanceDate: '2026-12-08',
      checkInAt: '2026-12-08T01:15:00.000Z',
      latitude: -6.261493,
      longitude: 106.8106,
      gpsAccuracy: 12.4,
      selfiePath: 'inst-a1/2026-12-08/selfie_1.jpg',
      selfieMimeType: 'image/jpeg',
      selfieSizeBytes: 24500
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      userId: 'inst-b1',
      attendanceDate: '2026-12-08',
      checkInAt: '2026-12-08T01:30:00.000Z',
      latitude: -6.25,
      longitude: 106.8,
      gpsAccuracy: 8.5,
      selfiePath: 'inst-b1/2026-12-08/selfie_2.jpg',
      selfieMimeType: 'image/jpeg',
      selfieSizeBytes: 22000
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      userId: 'inst-a1',
      attendanceDate: '2026-12-07',
      checkInAt: '2026-12-07T01:05:00.000Z',
      latitude: 0, // Invalid 0,0 coordinate must not be exposed
      longitude: 0,
      gpsAccuracy: null,
      selfiePath: 'inst-a1/2026-12-07/selfie_3.jpg',
      selfieMimeType: 'image/jpeg',
      selfieSizeBytes: 21000
    }
  ];

  const localPresenceRows: StaffPresenceRow[] = [
    {
      userId: 'inst-a1',
      lastActiveAt: '2026-12-08T02:00:00.000Z',
      isExplicitlyOffline: false,
      lastSource: 'heartbeat'
    }
  ];

  return {
    isSupabaseMode: false,
    isLocalJsonModeAllowed: true,
    localUsers,
    localAttendanceRows,
    localPresenceRows
  };
}

test('Leader attendance monitoring strictly scopes by Vendor/Contractor and Area and hides other vendors/areas', async () => {
  const ctx = createTestContext();
  const leaderActor = {
    id: 'leader-1',
    role: 'leader',
    contractorId: 'ctr-alpha',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // Even if tampered query attempts to filter by PT Beta Net or Bandung, server enforces Leader scope
  const res = await getInstallerAttendanceMonitoringData({
    ctx,
    actor: leaderActor,
    filters: {
      dateFrom: '2026-12-08',
      dateTo: '2026-12-08',
      contractor: 'PT Beta Net',
      area: 'Bandung'
    },
    now: new Date('2026-12-08T02:01:00.000Z')
  });

  assert.equal(res.success, true);
  assert.deepEqual(
    res.scopedRoster?.map(r => r.userId),
    ['inst-a1', 'inst-a2']
  );
  // Filtered out because Bandung/Beta are not in scopedRoster
  assert.equal(res.records?.length, 0);

  // Unfiltered for Leader returns exact 2 scoped installers on 2026-12-08
  const scopedRes = await getInstallerAttendanceMonitoringData({
    ctx,
    actor: leaderActor,
    filters: { dateFrom: '2026-12-08', dateTo: '2026-12-08' },
    now: new Date('2026-12-08T02:01:00.000Z')
  });

  assert.equal(scopedRes.success, true);
  assert.equal(scopedRes.summary?.totalInstaller, 2);
  assert.equal(scopedRes.summary?.hadir, 1);
  assert.equal(scopedRes.summary?.belumCheckIn, 1);
  assert.equal(scopedRes.summary?.selesai, 0);
  assert.equal(scopedRes.summary?.izinSakit, null);

  const budi = scopedRes.records?.find(r => r.userId === 'inst-a1');
  const candra = scopedRes.records?.find(r => r.userId === 'inst-a2');
  assert.equal(budi?.attendanceStatus, 'HADIR');
  assert.equal(budi?.checkOutAt, null);
  assert.equal(budi?.workDurationMinutes, null);
  assert.equal(budi?.selfiePath, null); // Leader does not receive private selfie URL
  assert.equal(budi?.selfieViewUrl, null);
  assert.equal(budi?.isOnline, true);

  assert.equal(candra?.attendanceStatus, 'BELUM CHECK-IN');
  assert.equal(candra?.checkInAt, null);
});

test('Superadmin gets global visibility & selfie URLs while Installer and Dispatch are denied (403)', async () => {
  const ctx = createTestContext();

  const superRes = await getInstallerAttendanceMonitoringData({
    ctx,
    actor: { id: 'sa-1', role: 'super_admin' },
    filters: { dateFrom: '2026-12-08', dateTo: '2026-12-08' },
    now: new Date('2026-12-08T02:01:00.000Z')
  });

  assert.equal(superRes.success, true);
  assert.equal(superRes.summary?.totalInstaller, 4);
  assert.equal(superRes.summary?.hadir, 2);
  assert.equal(superRes.summary?.belumCheckIn, 2);
  const budi = superRes.records?.find(r => r.userId === 'inst-a1');
  assert.ok(budi?.selfieViewUrl?.includes('/api/attendance/selfie'));

  for (const forbiddenRole of ['installer', 'dispatch']) {
    const deniedList = await getInstallerAttendanceMonitoringData({
      ctx,
      actor: { id: 'u-x', role: forbiddenRole },
      filters: { dateFrom: '2026-12-08', dateTo: '2026-12-08' }
    });
    assert.equal(deniedList.success, false);
    assert.equal(deniedList.statusCode, 403);

    const deniedHistory = await getInstallerAttendanceHistoryData({
      ctx,
      actor: { id: 'u-x', role: forbiddenRole },
      installerId: 'inst-a1'
    });
    assert.equal(deniedHistory.success, false);
    assert.equal(deniedHistory.statusCode, 403);
  }
});

test('Concurrent filters, date range history, cross-scope rejection, and honest status rules hold', async () => {
  const ctx = createTestContext();
  const leaderActor = {
    id: 'leader-1',
    role: 'leader',
    contractorId: 'ctr-alpha',
    contractor: 'PT Alpha Fiber',
    area: 'Jakarta Selatan'
  };

  // Cross-scope installer history access is rejected with 403
  const crossScopeHistory = await getInstallerAttendanceHistoryData({
    ctx,
    actor: leaderActor,
    installerId: 'inst-b1',
    dateFrom: '2026-12-07',
    dateTo: '2026-12-08'
  });
  assert.equal(crossScopeHistory.success, false);
  assert.equal(crossScopeHistory.statusCode, 403);
  assert.equal(crossScopeHistory.code, 'FORBIDDEN_SCOPE');

  // Same-scope installer multi-day history (2026-12-07..2026-12-08)
  const historyRes = await getInstallerAttendanceHistoryData({
    ctx,
    actor: leaderActor,
    installerId: 'inst-a1',
    dateFrom: '2026-12-07',
    dateTo: '2026-12-08',
    now: new Date('2026-12-08T02:01:00.000Z')
  });
  assert.equal(historyRes.success, true);
  assert.equal(historyRes.summary?.totalDays, 2);
  assert.equal(historyRes.summary?.hadirDays, 2);
  assert.equal(historyRes.summary?.belumCheckInDays, 0);
  assert.equal(historyRes.summary?.selesaiDays, 0);
  assert.equal(historyRes.capabilities?.checkOutSupported, false);
  assert.equal(historyRes.capabilities?.leaveStatusSupported, false);

  // 0,0 coordinates on 2026-12-07 must be sanitized to null rather than plotted
  const dec7 = historyRes.records?.find(r => r.attendanceDate === '2026-12-07');
  assert.equal(dec7?.latitude, null);
  assert.equal(dec7?.longitude, null);

  // Simultaneous multi-filter snapshot: date range + status + search
  const snap = buildInstallerAttendanceMonitoringSnapshot({
    actor: { id: 'sa-1', role: 'super_admin' },
    users: ctx.localUsers || [],
    attendanceRows: ctx.localAttendanceRows || [],
    presenceRows: ctx.localPresenceRows || [],
    dates: ['2026-12-07', '2026-12-08'],
    filters: {
      contractor: 'PT Alpha Fiber',
      area: 'Jakarta Selatan',
      status: 'BELUM CHECK-IN',
      search: 'candra'
    }
  });
  assert.equal(snap.records.length, 2); // Candra unchecked on both Dec 7 and Dec 8
  assert.equal(snap.summary.totalInstaller, 1);
  assert.equal(snap.summary.belumCheckIn, 2);
  assert.equal(snap.summary.hadir, 0);
  assert.ok(snap.records.every(r => r.attendanceStatus === 'BELUM CHECK-IN'));

  // Date range validation guards
  const inverted = isValidAttendanceDateRange('2026-12-10', '2026-12-08');
  assert.equal(inverted.valid, false);
  const tooLarge = isValidAttendanceDateRange('2026-10-01', '2026-12-08');
  assert.equal(tooLarge.valid, false);
});

test('UI & Backend integration preserve read-only attendance monitoring and Data Installer workflow', () => {
  const serverSrc = read('server.ts');
  assert.match(serverSrc, /app\.get\('\/api\/installers\/attendance'/);
  assert.match(serverSrc, /app\.get\('\/api\/installers\/:id\/attendance-history'/);
  assert.match(serverSrc, /actor\.role !== 'super_admin' && actor\.role !== 'leader'/);

  const mgmtSrc = read('src/components/users/ManagementInstallerView.tsx');
  assert.match(mgmtSrc, /Data Installer/);
  assert.match(mgmtSrc, /Absensi Installer/);
  assert.match(mgmtSrc, /<InstallerAttendanceTab/);
  assert.match(mgmtSrc, /handleOpenCreateModal/); // Existing Data Installer functionality preserved

  const attTabSrc = read('src/components/users/InstallerAttendanceTab.tsx');
  assert.match(attTabSrc, /Mode Pemantauan Read-Only/);
  assert.match(attTabSrc, /Belum terintegrasi/);
  assert.equal(/update|delete|manipulate/i.test(attTabSrc.replace(/updateCheck|updated/gi, '')), false);
});

test('Sidebar rocket mark and category palette satisfy 7-category color redesign and purple-lilac rocket identity', async () => {
  const { resolveNavCategoryPalette } = await import('../src/components/layout/sidebar/navIconPalette.ts');

  assert.equal(resolveNavCategoryPalette('dashboard').key, 'dashboard');
  assert.equal(resolveNavCategoryPalette('contractor_field_ops').key, 'contractor');
  assert.equal(resolveNavCategoryPalette('tickets').key, 'tickets');
  assert.equal(resolveNavCategoryPalette('wo_assignment', 'contractor_field_ops').key, 'contractor');
  assert.equal(resolveNavCategoryPalette('installer_mgmt', 'contractor_field_ops').key, 'installer_mgmt');
  assert.equal(resolveNavCategoryPalette('monitoring_maps', 'contractor_field_ops').key, 'monitoring_maps');
  assert.equal(resolveNavCategoryPalette('history_progress', 'reports_analytics').key, 'reports');
  assert.equal(resolveNavCategoryPalette('contractor_recap', 'contractor_field_ops').key, 'reports');
  assert.equal(resolveNavCategoryPalette('settings', 'system_admin').key, 'admin');

  const rocketSrc = read('src/components/common/branding/MoraRocketMark.tsx');
  assert.match(rocketSrc, /#7135B5/);
  assert.match(rocketSrc, /#8B5CF6/);
  assert.match(rocketSrc, /#A380FE/);
  assert.match(rocketSrc, /#DAB9FF/);
  assert.match(rocketSrc, /#FB923C/);
  assert.match(rocketSrc, /#F97316/);
  assert.match(rocketSrc, /#FDE047/);
  assert.doesNotMatch(rocketSrc, /#(22D3EE|06B6D4|14B8A6|A5F3FC|5EEAD4|2DD4BF)/i);

  const sidebarLogoSrc = read('src/components/common/branding/MoraSidebarLogo.tsx');
  assert.match(sidebarLogoSrc, /from-\[#230E3D\]/);
  assert.match(sidebarLogoSrc, /#A380FE/);
  assert.match(sidebarLogoSrc, /#DAB9FF/);
  assert.doesNotMatch(sidebarLogoSrc, /#22D3EE/i);
});
