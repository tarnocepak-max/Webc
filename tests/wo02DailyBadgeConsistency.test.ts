import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { Ticket, User } from '../src/types/index.ts';
import {
  buildTicketMyRepublicWoAssignedPayload,
  countTicketMyRepublicWoAssigned,
  countTicketMyRepublicWoAssignedToday
} from '../src/services/ticketMyRepublicHelpers.ts';
import { buildAndroidBottomNavItems } from '../src/components/layout/AndroidBottomNav.tsx';
import { DynamicCurvedBottomNav } from '../src/components/layout/DynamicCurvedBottomNav.tsx';
import { Sidebar } from '../src/components/layout/Sidebar.tsx';
import { AppContext } from '../src/context/AppContext.tsx';
import { UIConfigContext } from '../src/context/UIConfigContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { OfflineSyncProvider } from '../src/context/OfflineSyncContext.tsx';
import { DEFAULT_ROLE_PERMISSIONS, hasPermission } from '../src/services/authService.ts';
import { DEFAULT_NAVIGATION_DOC, DEFAULT_UI_CONFIG } from '../src/constants/defaultConfig.ts';
import { normalizeNavigationDoc } from '../src/utils/navigationDocSanitizer.ts';

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: overrides.id || 'wo-id-1',
    woNumber: overrides.woNumber || 'WO-20261208-001',
    ticketDate: '2026-12-01',
    appointmentDate: '2026-12-10',
    date: '2026-12-01',
    customerName: 'Customer Test',
    customerPhone: '08123456789',
    idCustomer: 'CUST-001',
    customerId: 'CUST-001',
    streetName: 'Jl. Merdeka No. 1',
    area: 'Jakarta Selatan',
    clusterName: 'Kemang',
    slotTime: '09:00 - 11:00',
    ticketCategory: 'New Installation',
    contractorId: 'ctr-alpha',
    contractorName: 'PT Alpha Fiber',
    contactorName: 'PT Alpha Fiber',
    statusWOAgent: 'Assigned',
    statusWOInstaller: 'Assigned',
    installerId: 'inst-1',
    installerName: 'Teknisi 1',
    statusWhatsApp: 'ready',
    approvalStatus: 'NONE',
    isDeleted: false,
    isArchived: false,
    createdAt: '2026-12-01T01:00:00.000Z',
    updatedAt: '2026-12-08T01:00:00.000Z',
    ...overrides
  };
}

function renderSidebarWithAppValue(options: {
  role: 'super_admin' | 'dispatch' | 'leader' | 'installer';
  sidebarState?: 'expanded' | 'minimized';
  woAssignedTodayCount: number | null;
  ticketMyRepublicCount: number;
  staffAccessMode?: 'NORMAL' | 'LEAVE_RESTRICTED';
  tickets?: Ticket[];
}) {
  const {
    role,
    sidebarState = 'expanded',
    woAssignedTodayCount,
    ticketMyRepublicCount,
    staffAccessMode = 'NORMAL',
    tickets = []
  } = options;
  const user: User = {
    id: `usr_${role}`,
    name: `User ${role}`,
    username: `mock_${role}`,
    role,
    active: true
  };
  const perms = DEFAULT_ROLE_PERMISSIONS[role] || [];
  const permSet = new Set<string>(perms);
  const doc = normalizeNavigationDoc(DEFAULT_NAVIGATION_DOC);

  const mockAppValue: any = {
    currentUser: user,
    users: [user],
    contractors: [],
    coverageAreas: [],
    headerMappings: [],
    rootCauseCategories: [],
    tickets,
    scopedTickets: tickets,
    overdueSummary: {
      totalOverdue: 0,
      criticalCount: 0,
      highCount: 0,
      warningCount: 0,
      overdueTickets: []
    },
    todayWIB: '2026-12-08',
    logout: () => {},
    setIsSessionModalOpen: () => {},
    setIsChangePasswordModalOpen: () => {},
    hasPermission: (p: string) => permSet.has(p),
    rolePermissions: { ...DEFAULT_ROLE_PERMISSIONS },
    totalLiveChatUnreadCount: 0,
    ticketMyRepublicCount,
    woAssignedTodayCount,
    isWoAssignedTodayLoading: false,
    woAssignedTodayError: null,
    woAssignedTodayDateWIB: '2026-12-08',
    refreshWoAssignedTodayCount: async () => woAssignedTodayCount,
    applyWoAssignedTodayCount: () => {},
    staffAccessMode
  };

  const mockUiConfigValue: any = {
    isMobileView: false,
    config: DEFAULT_UI_CONFIG,
    navCategories: doc.categories,
    standaloneMenus: doc.standaloneMenus,
    submenuItems: doc.submenuItems,
    accordionSettings: doc.accordionSettings
  };

  return renderToStaticMarkup(
    React.createElement(ToastProvider, {
      children: React.createElement(OfflineSyncProvider, {
        children: React.createElement(UIConfigContext.Provider, {
          value: mockUiConfigValue,
          children: React.createElement(AppContext.Provider, {
            value: mockAppValue,
            children: React.createElement(Sidebar, {
              activeTab: 'dashboard',
              onNavigate: () => {},
              sidebarState,
              onChangeState: () => {}
            })
          })
        })
      })
    })
  );
}

test('WO-02.1–3: Sidebar (expanded & mini) and AndroidBottomNav render exact totalAssignedToday matching WO Assigned daily payload, never aggregate totalAssigned', () => {
  const todayWIB = '2026-12-08';
  const dataset: Ticket[] = [
    // Assigned today (2026-12-08 WIB)
    makeTicket({
      id: 'wo-t1',
      woNumber: 'WO-T1',
      assignedAt: '2026-12-07T17:00:00.000Z' // 2026-12-08 00:00 WIB
    }),
    // Reassigned today (old assignedAt, new reassignedAt today)
    makeTicket({
      id: 'wo-t2',
      woNumber: 'WO-T2',
      assignedAt: '2026-12-05T03:00:00.000Z',
      reassignedAt: '2026-12-08T16:59:59.000Z' // 2026-12-08 23:59:59 WIB
    }),
    // Duplicate of wo-t1 must deduplicate
    makeTicket({
      id: 'wo-t1',
      woNumber: 'WO-T1',
      assignedAt: '2026-12-07T17:00:00.000Z'
    }),
    // Assigned yesterday (must count in aggregate totalAssigned, NOT totalAssignedToday)
    makeTicket({
      id: 'wo-y1',
      woNumber: 'WO-Y1',
      assignedAt: '2026-12-07T16:59:59.000Z', // 2026-12-07 23:59:59 WIB
      appointmentDate: '2026-12-08',
      updatedAt: '2026-12-08T08:00:00.000Z'
    }),
    // Assigned tomorrow (00:00 WIB next day)
    makeTicket({
      id: 'wo-tm1',
      woNumber: 'WO-TM1',
      assignedAt: '2026-12-08T17:00:00.000Z' // 2026-12-09 00:00 WIB
    }),
    // Unassigned, deleted, archived (must be excluded)
    makeTicket({
      id: 'wo-u1',
      woNumber: 'WO-U1',
      statusWOInstaller: 'Unassigned',
      installerName: '',
      assignedAt: '2026-12-08T05:00:00.000Z'
    }),
    makeTicket({
      id: 'wo-del1',
      woNumber: 'WO-DEL1',
      isDeleted: true,
      assignedAt: '2026-12-08T05:00:00.000Z'
    }),
    makeTicket({
      id: 'wo-arch1',
      woNumber: 'WO-ARCH1',
      isArchived: true,
      assignedAt: '2026-12-08T05:00:00.000Z'
    })
  ];

  const aggregateCount = countTicketMyRepublicWoAssigned(dataset, dataset, 'super_admin');
  const dailyHelperCount = countTicketMyRepublicWoAssignedToday(dataset, dataset, 'super_admin', todayWIB);
  const payload = buildTicketMyRepublicWoAssignedPayload(
    dataset,
    { role: 'super_admin', id: 'sa-1' },
    { page: 1, limit: 25 },
    todayWIB
  );

  // Aggregate is 4 (t1, t2, y1, tm1), daily WIB is strictly 2 (t1, t2)
  assert.equal(aggregateCount, 4);
  assert.equal(payload.totalAssigned, 4);
  assert.equal(dailyHelperCount, 2);
  assert.equal(payload.totalAssignedToday, 2);

  for (const role of ['super_admin', 'dispatch'] as const) {
    for (const sidebarState of ['expanded', 'minimized'] as const) {
      const sidebarHtml = renderSidebarWithAppValue({
        role,
        sidebarState,
        woAssignedTodayCount: payload.totalAssignedToday,
        ticketMyRepublicCount: aggregateCount, // deliberately different aggregate!
        tickets: dataset
      });
      assert.ok(
        sidebarHtml.includes(`aria-label="${payload.totalAssignedToday} work order aktif"`),
        `Sidebar (${role}, ${sidebarState}) must show daily count ${payload.totalAssignedToday}, not aggregate ${aggregateCount}`
      );
      assert.equal(
        sidebarHtml.includes(`aria-label="${aggregateCount} work order aktif"`),
        false,
        `Sidebar (${role}, ${sidebarState}) must NOT fall back to aggregate ${aggregateCount}`
      );
    }

    const navItems = buildAndroidBottomNavItems({
      role,
      hasPermission: (p) => hasPermission(role, p),
      woAssignedTodayCount: payload.totalAssignedToday,
      butuhApprovalCount: 0,
      unreadMessages: 0,
      isMenuOpen: false,
      onNavigate: () => {},
      onToggleMenu: () => {}
    });
    const tiketWoItem = navItems.find((i) => i.id === 'tickets');
    assert.ok(tiketWoItem);
    assert.equal(tiketWoItem.badge, payload.totalAssignedToday);
    assert.equal(tiketWoItem.exactBadge, true);

    const bottomNavHtml = renderToStaticMarkup(
      React.createElement(DynamicCurvedBottomNav, {
        items: navItems,
        activeId: 'tickets',
        isHidden: false
      })
    );
    assert.ok(bottomNavHtml.includes(`>${payload.totalAssignedToday}<`));
    assert.equal(bottomNavHtml.includes(`>${aggregateCount}<`), false);
  }
});

test('WO-02.4–6: Count updates after assignment/reassignment/unassign/delete and resets cleanly on 00:00 WIB rollover', () => {
  const initialPool: Ticket[] = [
    makeTicket({ id: 'wo-1', woNumber: 'WO-1', assignedAt: '2026-12-08T02:00:00.000Z' }),
    makeTicket({ id: 'wo-2', woNumber: 'WO-2', assignedAt: '2026-12-06T02:00:00.000Z' }),
    makeTicket({ id: 'wo-3', woNumber: 'WO-3', statusWOInstaller: 'Unassigned', installerName: '' })
  ];
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(initialPool, { role: 'dispatch', id: 'd-1' }, {}, '2026-12-08')
      .totalAssignedToday,
    1
  );

  // Assign wo-3 today -> 2
  const afterAssign = initialPool.map((t) =>
    t.id === 'wo-3'
      ? { ...t, statusWOInstaller: 'Assigned' as const, installerName: 'Teknisi 3', assignedAt: '2026-12-08T04:00:00.000Z' }
      : t
  );
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(afterAssign, { role: 'dispatch', id: 'd-1' }, {}, '2026-12-08')
      .totalAssignedToday,
    2
  );

  // Reassign wo-2 today -> 3
  const afterReassign = afterAssign.map((t) =>
    t.id === 'wo-2' ? { ...t, installerName: 'Teknisi 9', reassignedAt: '2026-12-08T09:00:00.000Z' } : t
  );
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(afterReassign, { role: 'super_admin', id: 'sa-1' }, {}, '2026-12-08')
      .totalAssignedToday,
    3
  );

  // Delete wo-1 -> 2
  const afterDelete = afterReassign.map((t) => (t.id === 'wo-1' ? { ...t, isDeleted: true } : t));
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(afterDelete, { role: 'super_admin', id: 'sa-1' }, {}, '2026-12-08')
      .totalAssignedToday,
    2
  );

  // Unassign wo-3 -> 1
  const afterUnassign = afterDelete.map((t) =>
    t.id === 'wo-3' ? { ...t, statusWOInstaller: 'Unassigned' as const, installerName: '' } : t
  );
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(afterUnassign, { role: 'super_admin', id: 'sa-1' }, {}, '2026-12-08')
      .totalAssignedToday,
    1
  );

  // Midnight rollover to 2026-12-09 WIB -> 0
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(afterUnassign, { role: 'super_admin', id: 'sa-1' }, {}, '2026-12-09')
      .totalAssignedToday,
    0
  );
});

test('WO-02.7–9: RBAC blocks leader, installer, and LEAVE_RESTRICTED dispatch; API error/null never falls back to aggregate count or fake 0', () => {
  const tickets = [
    makeTicket({ id: 'wo-a1', woNumber: 'WO-A1', assignedAt: '2026-12-08T03:00:00.000Z' }),
    makeTicket({ id: 'wo-a2', woNumber: 'WO-A2', assignedAt: '2026-12-08T04:00:00.000Z' })
  ];

  // Leader & Installer receive 0 from helpers and no badge in nav builders
  assert.equal(countTicketMyRepublicWoAssignedToday(tickets, tickets, 'leader', '2026-12-08'), 0);
  assert.equal(countTicketMyRepublicWoAssignedToday(tickets, tickets, 'installer', '2026-12-08'), 0);
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(tickets, { role: 'leader', id: 'l-1' }, {}, '2026-12-08')
      .totalAssignedToday,
    0
  );
  assert.equal(
    buildTicketMyRepublicWoAssignedPayload(tickets, { role: 'installer', id: 'i-1' }, {}, '2026-12-08')
      .totalAssignedToday,
    0
  );

  for (const role of ['leader', 'installer'] as const) {
    const navItems = buildAndroidBottomNavItems({
      role,
      hasPermission: (p) => hasPermission(role, p),
      woAssignedTodayCount: 99,
      butuhApprovalCount: 0,
      unreadMessages: 0,
      isMenuOpen: false,
      onNavigate: () => {},
      onToggleMenu: () => {}
    });
    const tiketWoItem = navItems.find((i) => i.id === 'tickets');
    assert.ok(tiketWoItem);
    assert.equal(tiketWoItem.badge, undefined, `${role} must NEVER see WO Assigned daily badge`);
  }

  // Leader & LEAVE_RESTRICTED dispatch never see ticket badge in Sidebar
  const leaderSidebarHtml = renderSidebarWithAppValue({
    role: 'leader',
    woAssignedTodayCount: 99,
    ticketMyRepublicCount: 999
  });
  assert.equal(leaderSidebarHtml.includes('work order aktif'), false);

  const leaveDispatchSidebarHtml = renderSidebarWithAppValue({
    role: 'dispatch',
    staffAccessMode: 'LEAVE_RESTRICTED',
    woAssignedTodayCount: 15,
    ticketMyRepublicCount: 999
  });
  assert.equal(leaveDispatchSidebarHtml.includes('work order aktif'), false);

  // When daily count is null (API error or still loading), Sidebar & BottomNav must NOT fall back to aggregate count (ticketMyRepublicCount)
  const nullSidebarHtml = renderSidebarWithAppValue({
    role: 'super_admin',
    woAssignedTodayCount: null,
    ticketMyRepublicCount: 420
  });
  assert.equal(nullSidebarHtml.includes('420 work order aktif'), false);
  assert.equal(nullSidebarHtml.includes('>420<'), false);

  const nullNavItems = buildAndroidBottomNavItems({
    role: 'super_admin',
    hasPermission: (p) => hasPermission('super_admin', p),
    woAssignedTodayCount: null,
    butuhApprovalCount: 0,
    unreadMessages: 0,
    isMenuOpen: false,
    onNavigate: () => {},
    onToggleMenu: () => {}
  });
  assert.equal(nullNavItems.find((i) => i.id === 'tickets')?.badge, undefined);

  // Static architecture contracts: single shared state, strict payload validation, no duplicate fetch in TicketsTable
  const supabaseDbSrc = fs.readFileSync(path.resolve('src/services/supabaseDb.ts'), 'utf8');
  const ticketsTableSrc = fs.readFileSync(path.resolve('src/components/tickets/TicketsTable.tsx'), 'utf8');
  const sidebarSrc = fs.readFileSync(path.resolve('src/components/layout/Sidebar.tsx'), 'utf8');
  const bottomNavSrc = fs.readFileSync(path.resolve('src/components/layout/AndroidBottomNav.tsx'), 'utf8');
  const appCtxSrc = fs.readFileSync(path.resolve('src/context/AppContext.tsx'), 'utf8');
  const bundleSrc = fs.readFileSync(path.resolve('api/_server.mjs'), 'utf8');

  assert.equal(supabaseDbSrc.includes('json.totalAssignedToday ?? 0'), false);
  assert.ok(supabaseDbSrc.includes("code: 'INVALID_PAYLOAD'"));
  assert.equal(ticketsTableSrc.includes('supabaseDb.fetchTicketMyRepublicAssigned('), false);
  assert.equal(sidebarSrc.includes('ticketMyRepublicCount'), false);
  assert.equal(bottomNavSrc.includes('ticketMyRepublicCount'), false);
  assert.equal(bottomNavSrc.includes('totalActiveTickets'), false);
  assert.ok(appCtxSrc.includes('refreshWoAssignedTodayCount'));
  assert.ok(appCtxSrc.includes('applyWoAssignedTodayCount'));
  assert.ok(ticketsTableSrc.includes("woAssignedTodayCount === null && woAssignedTodayError ? (\n                '—'"));

  // Generated Vercel API bundle must stay in sync with WO-01/WO-02 server implementation
  assert.ok(bundleSrc.includes('totalAssignedToday'));
  assert.ok(bundleSrc.includes('isTicketAssignedTodayWIB'));
  assert.ok(bundleSrc.includes('getTicketLatestAssignmentTimestamp'));
});
