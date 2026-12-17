import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  buildMonthlyScheduleCalendarGrid,
  calculatePreviewCutiDays,
  computeCoverageAlerts,
  extractInstallerLeaveConflict,
  formatRosterTeamTitle,
  getRosterOffGroupForDateClient,
  getStaffRoleBadgeMeta,
  mapStaffNotificationToNotificationItem,
  validateOverrideReason,
  validateProfileAccountForm
} from '../src/utils/staffLeaveHelpers.ts';
import { buildRosterExcelBuffer } from '../src/utils/rosterExcelExport.ts';
import { DEFAULT_NAVIGATION_CONFIG } from '../src/constants/defaultNavigationConfig.ts';
import { DEFAULT_STANDALONE_MENUS, DEFAULT_SUBMENU_ITEMS } from '../src/constants/defaultConfig.ts';
import { migrateLegacyMenuLabel } from '../src/utils/navigationDocSanitizer.ts';
import { ICON_REGISTRY } from '../src/components/layout/sidebar/iconRegistry.ts';
import { canRoleNavigateToTab } from '../src/components/notification/useNotificationCenter.ts';
import type {
  LeaveRosterResponse,
  StaffLeaveScheduleRule,
  StaffNationalHoliday,
  StaffNotification,
  StaffWorkSchedule
} from '../src/types/staffLeave.ts';

const ROOT = process.cwd();
const readRepoFile = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('calculatePreviewCutiDays returns 0 for LIBUR/IZIN/SAKIT and deducts CUTI excluding holidays, APPROVED auto schedules, and fixed off-days without pool-index math', () => {
  const user = { role: 'installer', contractor: 'Mitra Alpha', area: 'Jakarta Selatan' };
  const rotatingRule: StaffLeaveScheduleRule = {
    id: 'rule-rot',
    ruleName: 'Rotasi Teknisi',
    scopeType: 'global',
    weeklyOffDays: 1,
    rotationMode: 'rotating',
    fixedWeekdays: [0],
    rotationCycleDays: 7,
    minActiveStaff: 2,
    maxConcurrentOff: 2,
    respectNationalHolidays: true,
    isActive: true,
    priority: 100
  };
  const fixedRule: StaffLeaveScheduleRule = {
    ...rotatingRule,
    id: 'rule-fixed',
    rotationMode: 'fixed',
    fixedWeekdays: [0] // Minggu libur tetap
  };
  const holidays: StaffNationalHoliday[] = [
    {
      id: 'hol-1',
      holidayDate: '2026-08-17',
      name: 'Hari Kemerdekaan RI',
      holidayType: 'national_holiday',
      isPaidLeave: true,
      deductAnnualQuota: false,
      applicableRoles: [],
      isActive: true
    }
  ];
  const existingSchedules: Array<Pick<StaffWorkSchedule, 'scheduleDate' | 'status' | 'source'>> = [
    { scheduleDate: '2026-08-18', status: 'APPROVED', source: 'auto' },
    { scheduleDate: '2026-08-19', status: 'SUPERSEDED', source: 'auto' }
  ];

  // LIBUR / IZIN / SAKIT tidak memotong cuti
  for (const nonCuti of ['LIBUR', 'IZIN', 'SAKIT'] as const) {
    const res = calculatePreviewCutiDays({
      leaveType: nonCuti,
      startDate: '2026-08-17',
      endDate: '2026-08-20',
      user,
      rules: [rotatingRule],
      holidays,
      existingSchedules
    });
    assert.equal(res.deductibleDays, 0);
    assert.equal(res.totalCalendarDays, 4);
  }

  // CUTI mode rotating: tidak memakai rumus indeks pool, hanya mengecualikan libur nasional + APPROVED source='auto'
  const rotRes = calculatePreviewCutiDays({
    leaveType: 'CUTI',
    startDate: '2026-08-16', // Minggu (tidak dikecualikan pada rotating mode kecuali ada baris auto)
    endDate: '2026-08-20',
    user,
    rules: [rotatingRule],
    holidays,
    existingSchedules
  });
  assert.deepEqual(rotRes.excludedHolidayDates, ['2026-08-17']);
  assert.deepEqual(rotRes.excludedAutoScheduleDates, ['2026-08-18']);
  assert.deepEqual(rotRes.excludedWeeklyOffDates, []);
  assert.deepEqual(rotRes.deductibleDates, ['2026-08-16', '2026-08-19', '2026-08-20']);
  assert.equal(rotRes.deductibleDays, 3);

  // CUTI mode fixed: Minggu (2026-08-16) ikut dikecualikan
  const fixedRes = calculatePreviewCutiDays({
    leaveType: 'CUTI',
    startDate: '2026-08-16',
    endDate: '2026-08-20',
    user,
    rules: [fixedRule],
    holidays,
    existingSchedules
  });
  assert.deepEqual(fixedRes.excludedWeeklyOffDates, ['2026-08-16']);
  assert.deepEqual(fixedRes.deductibleDates, ['2026-08-19', '2026-08-20']);
  assert.equal(fixedRes.deductibleDays, 2);
});

test('validateProfileAccountForm and validateOverrideReason enforce field & minimum length rules', () => {
  const missingPassword = validateProfileAccountForm({
    name: 'Budi Santoso',
    phone: '08123456789',
    email: 'budi@morajaws.id',
    username: 'budi.santoso',
    currentPassword: ''
  });
  assert.equal(missingPassword.valid, false);
  if (!missingPassword.valid) assert.equal(missingPassword.field, 'currentPassword');

  const badUsername = validateProfileAccountForm({
    name: 'Budi Santoso',
    phone: '08123456789',
    email: 'budi@morajaws.id',
    username: 'budi santoso!',
    currentPassword: 'SecretPassword123'
  });
  assert.equal(badUsername.valid, false);
  if (!badUsername.valid) assert.equal(badUsername.field, 'username');

  const validProfile = validateProfileAccountForm({
    name: 'Budi Santoso',
    phone: '08123456789',
    email: 'budi@morajaws.id',
    username: 'budi.santoso',
    currentPassword: 'SecretPassword123'
  });
  assert.equal(validProfile.valid, true);

  assert.equal(validateOverrideReason('    ').valid, false);
  assert.equal(validateOverrideReason('abcd').valid, false);
  const okOverride = validateOverrideReason('  Darurat piket area selatan  ');
  assert.equal(okOverride.valid, true);
  if (okOverride.valid) {
    assert.equal(okOverride.cleanReason, 'Darurat piket area selatan');
  }
});

test('buildMonthlyScheduleCalendarGrid and computeCoverageAlerts build Monday-first grid and detect staffing breaches', () => {
  // Agustus 2026: tanggal 1 = Sabtu (Senin-pertama membutuhkan 5 sel padding Juli: 27..31)
  const grid = buildMonthlyScheduleCalendarGrid('2026-08');
  assert.equal(grid.length % 7, 0);
  assert.equal(grid[0].weekday, 1); // Monday first
  assert.equal(grid[0].inCurrentMonth, false);
  assert.equal(grid.filter(c => c.inCurrentMonth).length, 31);

  const rule: StaffLeaveScheduleRule = {
    id: 'rule-cov',
    ruleName: 'Coverage Standard',
    scopeType: 'global',
    weeklyOffDays: 1,
    rotationMode: 'rotating',
    fixedWeekdays: [0],
    rotationCycleDays: 7,
    minActiveStaff: 2,
    maxConcurrentOff: 2,
    respectNationalHolidays: true,
    isActive: true,
    priority: 100
  };

  const schedules: StaffWorkSchedule[] = [
    {
      id: 's1',
      requestId: 'r1',
      userId: 'u1',
      scheduleDate: '2026-08-10',
      leaveType: 'LIBUR',
      deductsQuota: false,
      status: 'APPROVED',
      source: 'auto'
    },
    {
      id: 's2',
      requestId: 'r2',
      userId: 'u2',
      scheduleDate: '2026-08-10',
      leaveType: 'CUTI',
      deductsQuota: true,
      status: 'APPROVED',
      source: 'leave_request'
    },
    {
      id: 's3',
      requestId: 'r3',
      userId: 'u3',
      scheduleDate: '2026-08-10',
      leaveType: 'SAKIT',
      deductsQuota: false,
      status: 'APPROVED',
      source: 'leader_schedule'
    },
    {
      id: 's4',
      requestId: 'r4',
      userId: 'u4',
      scheduleDate: '2026-08-11',
      leaveType: 'LIBUR',
      deductsQuota: false,
      status: 'APPROVED',
      source: 'auto'
    }
  ];

  // 4 total active staff, 3 off on 2026-08-10 => active=1 (< minActiveStaff 2) AND off=3 (> maxConcurrentOff 2)
  // On 2026-08-11 => off=1, active=3 => healthy (hasWarning=false)
  const alerts = computeCoverageAlerts({
    yearMonth: '2026-08',
    schedules,
    staffList: [
      { id: 'u1', role: 'installer', contractor: 'Mitra Alpha', area: 'Jakarta Selatan', active: true },
      { id: 'u2', role: 'installer', contractor: 'Mitra Alpha', area: 'Jakarta Selatan', active: true },
      { id: 'u3', role: 'installer', contractor: 'Mitra Alpha', area: 'Jakarta Selatan', active: true },
      { id: 'u4', role: 'installer', contractor: 'Mitra Alpha', area: 'Jakarta Selatan', active: true }
    ],
    rules: [rule]
  });

  const day10 = alerts.find(a => a.date === '2026-08-10');
  const day11 = alerts.find(a => a.date === '2026-08-11');
  assert.ok(day10);
  assert.equal(day10.offCount, 3);
  assert.equal(day10.activeCount, 1);
  assert.equal(day10.hasWarning, true);
  assert.equal(day10.warningReasons.length, 2);

  assert.ok(day11);
  assert.equal(day11.offCount, 1);
  assert.equal(day11.activeCount, 3);
  assert.equal(day11.hasWarning, false);
  assert.equal(day11.warningReasons.length, 0);
});

test('mapStaffNotificationToNotificationItem and canRoleNavigateToTab route notifications safely by role', () => {
  const pendingReqNotif: StaffNotification = {
    id: 'notif-1',
    userId: 'leader-1',
    notificationType: 'leave_request_submitted',
    title: 'Pengajuan Cuti Baru',
    message: 'Teknisi A mengajukan cuti 2 hari.',
    entityType: 'staff_leave_request',
    entityId: 'req-123',
    targetTab: 'staff_leave_schedule',
    severity: 'warning',
    isRead: false,
    isDismissed: false,
    createdAt: '2026-08-10T03:00:00.000Z',
    updatedAt: '2026-08-10T03:00:00.000Z'
  };

  const decisionNotif: StaffNotification = {
    id: 'notif-2',
    userId: 'inst-1',
    notificationType: 'leave_request_approved',
    title: 'Pengajuan Disetujui',
    message: 'Cuti Anda telah disetujui.',
    entityType: 'staff_leave_request',
    entityId: 'req-123',
    targetTab: 'my_profile',
    severity: 'success',
    isRead: true,
    isDismissed: false,
    createdAt: '2026-08-10T04:00:00.000Z',
    updatedAt: '2026-08-10T04:00:00.000Z'
  };

  const mappedLeader = mapStaffNotificationToNotificationItem(pendingReqNotif, 'leader');
  assert.equal(mappedLeader.id, 'staff_notif:notif-1');
  assert.equal(mappedLeader.category, 'leave_schedule');
  assert.equal(mappedLeader.isServerBacked, true);
  assert.equal(mappedLeader.isRead, false);
  assert.equal(mappedLeader.navigationTarget.tab, 'staff_leave_schedule');

  const mappedInstaller = mapStaffNotificationToNotificationItem(decisionNotif, 'installer');
  assert.equal(mappedInstaller.navigationTarget.tab, 'my_profile');
  assert.equal(mappedInstaller.navigationTarget.profileSubTab, 'cuti_izin');
  assert.equal(mappedInstaller.isRead, true);

  assert.equal(canRoleNavigateToTab('installer', 'my_profile'), true);
  assert.equal(canRoleNavigateToTab('leader', 'my_profile'), true);
  assert.equal(canRoleNavigateToTab('super_admin', 'my_profile'), true);
  assert.equal(canRoleNavigateToTab('installer', 'staff_leave_schedule'), false);
  assert.equal(canRoleNavigateToTab('leader', 'staff_leave_schedule'), true);
  assert.equal(canRoleNavigateToTab('dispatch', 'staff_leave_schedule'), true);
  assert.equal(canRoleNavigateToTab('super_admin', 'staff_leave_schedule'), true);
  assert.equal(canRoleNavigateToTab('leader', 'schedule'), false);
  assert.equal(canRoleNavigateToTab('dispatch', 'schedule_calendar'), false);
});

test('extractInstallerLeaveConflict parses 409 single and bulk INSTALLER_ON_LEAVE payloads', () => {
  const single409 = extractInstallerLeaveConflict(
    {
      success: false,
      httpStatus: 409,
      code: 'INSTALLER_ON_LEAVE',
      error: 'Teknisi Andi sedang CUTI pada 2026-08-18.',
      details: {
        code: 'INSTALLER_ON_LEAVE',
        installerId: 'u-andi',
        installerName: 'Andi',
        leaveType: 'CUTI',
        scheduleDate: '2026-08-18',
        workOrderId: 'wo-1',
        woNumber: 'WO-2026-001'
      }
    },
    { installerId: 'u-andi', installerName: 'Andi', scheduleDate: '2026-08-18' }
  );
  assert.equal(single409.isConflict, true);
  assert.equal(single409.conflict?.leaveType, 'CUTI');
  assert.equal(single409.conflict?.woNumber, 'WO-2026-001');

  const bulk409 = extractInstallerLeaveConflict(
    {
      success: false,
      failed: [
        {
          id: 'wo-2',
          woNumber: 'WO-2026-002',
          code: 'INSTALLER_ON_LEAVE',
          error: 'Teknisi Budi sedang LIBUR.',
          details: {
            code: 'INSTALLER_ON_LEAVE',
            installerId: 'u-budi',
            installerName: 'Budi',
            leaveType: 'LIBUR',
            scheduleDate: '2026-08-19'
          }
        }
      ]
    },
    { installerId: 'u-budi', installerName: 'Budi' }
  );
  assert.equal(bulk409.isConflict, true);
  assert.equal(bulk409.conflict?.leaveType, 'LIBUR');
  assert.equal(bulk409.conflict?.workOrderId, 'wo-2');

  const nonConflict = extractInstallerLeaveConflict({
    success: false,
    httpStatus: 403,
    code: 'FORBIDDEN',
    error: 'Akses ditolak'
  });
  assert.equal(nonConflict.isConflict, false);
  assert.equal(nonConflict.conflict, null);
});

test('Structural invariants: staff_leave_schedule IDs, nav counts, super_admin-only override modal, and migration 026 unregistered', () => {
  assert.equal(
    DEFAULT_NAVIGATION_CONFIG.standaloneMenus.some(m => m.id === 'staff_leave_schedule') ||
      DEFAULT_NAVIGATION_CONFIG.submenuItems.some(m => m.id === 'staff_leave_schedule'),
    true
  );
  assert.equal(
    DEFAULT_SUBMENU_ITEMS.some(m => m.id === 'staff_leave_schedule'),
    true
  );
  assert.equal(
    DEFAULT_STANDALONE_MENUS.some(m => m.id === 'schedule' || m.id === 'schedule_calendar') ||
      DEFAULT_SUBMENU_ITEMS.some(m => m.id === 'schedule' || m.id === 'schedule_calendar'),
    false
  );
  assert.ok(ICON_REGISTRY.staff_leave_schedule);

  const installerNavSrc = readRepoFile('src/components/layout/InstallerBottomNav.tsx');
  const leaderNavSrc = readRepoFile('src/components/layout/LeaderBottomNav.tsx');
  const appSrc = readRepoFile('src/App.tsx');
  const overrideModalSrc = readRepoFile('src/components/tickets/LeaveOverrideConfirmModal.tsx');
  const migrationRunnerSrc = readRepoFile('server/migrationRunner.ts');

  // Installer keeps 4 tabs and no sidebar; Leader keeps 5 tabs
  const installerIds = [...installerNavSrc.matchAll(/id:\s*'([^']+)'/g)].map(m => m[1]);
  const leaderIds = [...leaderNavSrc.matchAll(/id:\s*'([^']+)'/g)].map(m => m[1]);
  assert.equal(installerIds.length, 4);
  assert.equal(leaderIds.length, 5);
  assert.match(appSrc, /!isInstaller &&/);

  // Override input and confirm action strictly gated by super_admin
  assert.match(overrideModalSrc, /userRole === 'super_admin'/);
  assert.match(overrideModalSrc, /if \(!isSuperAdmin \|\| submitting\) return/);

  // Migration 026 MUST NOT be executed or registered in migrationRunner.ts
  assert.doesNotMatch(migrationRunnerSrc, /026_staff_leave_and_schedule_system/);

  // Simplified 4-tab nav order ('Roster', 'Persetujuan', 'Kalender', 'Pengaturan'), legacy label migration, & PersonalRosterStrip
  const scheduleViewSrc = readRepoFile('src/components/leave/StaffLeaveScheduleView.tsx');
  const rosterTabSrc = readRepoFile('src/components/leave/LeaveRosterTab.tsx');
  const headerSrc = readRepoFile('src/components/leave/ScheduleHeader.tsx');
  const kpiSrc = readRepoFile('src/components/leave/ScheduleKpiSummary.tsx');
  const approvalPanelSrc = readRepoFile('src/components/leave/LeaveApprovalPanel.tsx');
  const calendarPanelSrc = readRepoFile('src/components/leave/ScheduleCalendarPanel.tsx');
  const settingsPanelSrc = readRepoFile('src/components/leave/ScheduleSettingsPanel.tsx');
  const settingsModalSrc = readRepoFile('src/components/leave/StaffLeaveSettingsModal.tsx');
  const previewModalSrc = readRepoFile('src/components/leave/AutoSchedulePreviewModal.tsx');
  const personalStripSrc = readRepoFile('src/components/leave/PersonalRosterStrip.tsx');
  const myProfileSrc = readRepoFile('src/components/profile/MyProfileView.tsx');

  // Task A: Menu label renamed to 'Jadwal' while preserving ID 'staff_leave_schedule'
  const navScheduleItem = DEFAULT_NAVIGATION_CONFIG.submenuItems.find(m => m.id === 'staff_leave_schedule');
  const subScheduleItem = DEFAULT_SUBMENU_ITEMS.find(m => m.id === 'staff_leave_schedule');
  assert.equal(navScheduleItem?.name, 'Jadwal');
  assert.equal(subScheduleItem?.label, 'Jadwal');
  assert.equal(migrateLegacyMenuLabel('staff_leave_schedule', 'Cuti & Jadwal Staf'), 'Jadwal');
  assert.equal(migrateLegacyMenuLabel('staff_leave_schedule', 'Cuti & Jadwal'), 'Jadwal');
  assert.equal(migrateLegacyMenuLabel('staff_leave_schedule', 'Jadwal Tim Lapangan'), 'Jadwal Tim Lapangan');
  assert.match(headerSrc, />\s*Jadwal\s*</);

  // Task B & H: Modular 4-tab structure
  assert.match(scheduleViewSrc, /useState<WorkspaceTab>\('roster'\)/);
  assert.doesNotMatch(scheduleViewSrc, /Atur & Auto-Generate/);
  assert.doesNotMatch(scheduleViewSrc, /'direct_auto'/);

  const idxRoster = scheduleViewSrc.indexOf("label: 'Roster'");
  const idxApprovals = scheduleViewSrc.indexOf("label: 'Persetujuan'");
  const idxCalendar = scheduleViewSrc.indexOf("label: 'Kalender'");
  const idxSettings = scheduleViewSrc.indexOf("label: 'Pengaturan'");
  assert.ok(idxRoster > 0 && idxApprovals > idxRoster && idxCalendar > idxApprovals && idxSettings > idxCalendar);

  assert.match(kpiSrc, /Staf Aktif/);
  assert.match(kpiSrc, /Staf Libur Hari Ini/);
  assert.match(kpiSrc, /Pengajuan Menunggu/);
  assert.match(kpiSrc, /Coverage Operasional/);

  assert.match(rosterTabSrc, /Pengaturan Libur Staff/);
  assert.match(rosterTabSrc, /Generate Jadwal/);
  assert.match(rosterTabSrc, /md:hidden/); // Mobile card roster layout
  assert.match(rosterTabSrc, /min-h-\[44px\]/); // Touch targets on mobile
  assert.match(scheduleViewSrc, /autoPreviewSchedules/);
  assert.match(scheduleViewSrc, /AutoSchedulePreviewResponse/);
  assert.match(scheduleViewSrc, /autoPublishSchedules/);
  assert.match(scheduleViewSrc, /LeaveRosterTab/);
  assert.match(scheduleViewSrc, /ScheduleHeader/);
  assert.match(scheduleViewSrc, /ScheduleKpiSummary/);
  assert.match(scheduleViewSrc, /LeaveApprovalPanel/);
  assert.match(scheduleViewSrc, /ScheduleCalendarPanel/);
  assert.match(scheduleViewSrc, /ScheduleSettingsPanel/);
  assert.match(scheduleViewSrc, /StaffLeaveSettingsModal/);
  assert.match(scheduleViewSrc, /AutoSchedulePreviewModal/);

  // Task D, E, F assertions
  assert.match(approvalPanelSrc, /Alasan Penolakan \(Wajib\)/);
  assert.match(settingsModalSrc, /Aturan Jadwal/);
  assert.match(settingsModalSrc, /Pembagian Tim/);
  assert.match(settingsModalSrc, /Penerapan Jadwal/);
  assert.match(previewModalSrc, /Coverage Sebelum vs Sesudah/);
  assert.match(previewModalSrc, /confirmPublishChecked/);
  assert.match(personalStripSrc, /md:hidden/);
  assert.match(myProfileSrc, /PersonalRosterStrip/);
});

test('Client roster cycle helper & styled .xlsx export round-trip parse cleanly', () => {
  assert.equal(getRosterOffGroupForDateClient('2026-12-01'), 3);
  assert.equal(getRosterOffGroupForDateClient('2026-12-02'), 3);
  assert.equal(getRosterOffGroupForDateClient('2026-12-03'), 4);
  assert.equal(getRosterOffGroupForDateClient('2026-12-05'), 1);
  assert.equal(getRosterOffGroupForDateClient('2026-12-07'), 2);
  assert.equal(
    formatRosterTeamTitle('PT Alpha - Jakarta', '2026-12'),
    'TEAM DEDICATED PT ALPHA - JAKARTA DESEMBER 2026'
  );

  const sampleRoster: LeaveRosterResponse = {
    month: '2026-12',
    year: 2026,
    monthNumber: 12,
    monthLabel: 'DESEMBER',
    teamLabel: 'PT ALPHA - JAKARTA',
    selectedContractor: 'PT Alpha',
    selectedArea: 'Jakarta',
    minActiveStaff: 2,
    canEdit: true,
    isSelfOnly: false,
    publicationStatus: 'PARTIAL',
    expectedCycleOffCount: 2,
    publishedAutoOffCount: 1,
    unpublishedCycleOffCount: 1,
    isMonthPublished: false,
    dates: [
      {
        dateStr: '2026-12-01',
        dayOfMonth: 1,
        weekday: 2,
        dayNameShort: 'Sel',
        offGroup: 3,
        isHoliday: false,
        holidayName: null,
        holidayType: null
      },
      {
        dateStr: '2026-12-02',
        dayOfMonth: 2,
        weekday: 3,
        dayNameShort: 'Rab',
        offGroup: 3,
        isHoliday: false,
        holidayName: null,
        holidayType: null
      }
    ],
    holidays: [],
    staffRows: [
      {
        userId: 'u1',
        name: 'Budi Santoso',
        username: 'budi',
        role: 'installer',
        contractorId: 'ctr-1',
        contractor: 'PT Alpha',
        area: 'Jakarta',
        leaveGroup: 3,
        cells: [
          {
            date: '2026-12-01',
            code: 'OFF',
            isManualOverride: false,
            isProtected: false,
            isHoliday: false,
            holidayName: null,
            source: 'cycle'
          },
          {
            date: '2026-12-02',
            code: 'CUTI',
            isManualOverride: false,
            isProtected: true,
            isHoliday: false,
            holidayName: null,
            source: 'leave_request'
          }
        ]
      }
    ],
    dailySummary: [
      {
        date: '2026-12-01',
        totalStaff: 1,
        offCount: 1,
        activeCount: 0,
        activePercentage: 0,
        minActiveStaff: 2,
        isBelowMinActive: true
      },
      {
        date: '2026-12-02',
        totalStaff: 1,
        offCount: 1,
        activeCount: 0,
        activePercentage: 0,
        minActiveStaff: 2,
        isBelowMinActive: true
      }
    ],
    availableTeams: []
  };

  const xlsxBytes = buildRosterExcelBuffer(sampleRoster);
  assert.ok(xlsxBytes.byteLength > 500);
  const workbook = XLSX.read(xlsxBytes, { type: 'array', cellStyles: true });
  assert.ok(workbook.SheetNames.includes('Tabel Libur'));
  const sheet = workbook.Sheets['Tabel Libur'];
  assert.equal(sheet['A1']?.v, 'TEAM DEDICATED PT ALPHA - JAKARTA DESEMBER 2026');
  assert.equal(sheet['A3']?.v, 'NO');
  assert.equal(sheet['B3']?.v, 'NAMA');
  assert.equal(sheet['C3']?.v, 'GRUP');
  assert.equal(sheet['D3']?.v, 'Sel');
  assert.equal(sheet['D4']?.v, 1);
  assert.equal(sheet['B5']?.v, 'Budi Santoso');
  assert.equal(sheet['C5']?.v, 'G3');
  assert.equal(sheet['D5']?.v, 'OFF');
  assert.equal(sheet['E5']?.v, 'CUTI');
  // Trailing ROLE column (col index 3 + 2 = 5 -> F)
  assert.equal(sheet['F3']?.v, 'ROLE');
  assert.equal(sheet['F5']?.v, 'INSTALLER');
});

test('getStaffRoleBadgeMeta maps primary MoraJaws roles and unknown roles cleanly without throwing', () => {
  assert.equal(getStaffRoleBadgeMeta('super_admin').label, 'SUPER ADMIN');
  assert.equal(getStaffRoleBadgeMeta('leader').label, 'LEADER');
  assert.equal(getStaffRoleBadgeMeta('dispatch').label, 'DISPATCH');
  assert.equal(getStaffRoleBadgeMeta('installer').label, 'INSTALLER');
  assert.equal(getStaffRoleBadgeMeta('management_data').label, 'MANAGEMENT DATA');
  assert.equal(getStaffRoleBadgeMeta('it_support').label, 'IT SUPPORT');
  assert.equal(getStaffRoleBadgeMeta('custom_supervisor').label, 'CUSTOM SUPERVISOR');
  assert.equal(getStaffRoleBadgeMeta('').label, 'STAFF');
});

test('UI Revision: Read-Only Installer indicator, National Holiday header colors strictly gated on col.isHoliday, and 3D tactile buttons', () => {
  const rosterTabSrc = readRepoFile('src/components/leave/LeaveRosterTab.tsx');
  const scheduleViewSrc = readRepoFile('src/components/leave/StaffLeaveScheduleView.tsx');
  const settingsPanelSrc = readRepoFile('src/components/leave/ScheduleSettingsPanel.tsx');
  const headerSrc = readRepoFile('src/components/leave/ScheduleHeader.tsx');
  const approvalPanelSrc = readRepoFile('src/components/leave/LeaveApprovalPanel.tsx');
  const settingsModalSrc = readRepoFile('src/components/leave/StaffLeaveSettingsModal.tsx');
  const combinedScheduleSrc = [
    scheduleViewSrc,
    headerSrc,
    approvalPanelSrc,
    settingsPanelSrc,
    settingsModalSrc
  ].join('\n');
  const indexCssSrc = readRepoFile('src/index.css');

  // 1. Role authorization read-only banner/badge for Installers under Superadmin & non-Installer exclusion in modals
  assert.match(rosterTabSrc, /READ ONLY — MANAGED BY LEADER/);
  assert.match(rosterTabSrc, /manageableRosterRows/);
  assert.match(settingsPanelSrc, /READ ONLY — MANAGED BY LEADER/);
  assert.match(scheduleViewSrc, /manageableStaff/);
  assert.match(scheduleViewSrc, /availableAutoRoleOptions/);

  // 2. National Holiday header design tokens gated strictly on col.isHoliday (never ordinary weekday === 0 Sunday)
  assert.match(rosterTabSrc, /#FCE7EF/);
  assert.match(rosterTabSrc, /#F9A8D4/);
  assert.match(rosterTabSrc, /#DC2626/);
  assert.match(rosterTabSrc, /#DB2777/);
  assert.match(rosterTabSrc, /LIBUR NASIONAL/);
  assert.match(rosterTabSrc, /col\.isHoliday\s*\?/);

  // 3. 3D button system tokens present across index.css, LeaveRosterTab, and modular Schedule components
  for (const btnClass of ['btn-3d-primary', 'btn-3d-lilac', 'btn-3d-secondary', 'btn-3d-danger', 'btn-3d-success', 'btn-3d-icon']) {
    assert.ok(indexCssSrc.includes(`.${btnClass}`), `Expected .${btnClass} in src/index.css`);
    assert.ok(rosterTabSrc.includes(btnClass), `Expected ${btnClass} used in LeaveRosterTab.tsx`);
  }
  assert.ok(indexCssSrc.includes('html:not(.dark) .btn-3d-primary'), 'Expected Light Mode 3D button style');
  assert.ok(indexCssSrc.includes(':focus-visible'), 'Expected accessible focus-visible style on 3D buttons');
  assert.ok(combinedScheduleSrc.includes('btn-3d-primary'));
  assert.ok(combinedScheduleSrc.includes('btn-3d-lilac'));
  assert.ok(combinedScheduleSrc.includes('btn-3d-danger'));
  assert.ok(combinedScheduleSrc.includes('btn-3d-icon'));
});


