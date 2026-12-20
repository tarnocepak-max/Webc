import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { TicketsTable } from '../src/components/tickets/TicketsTable.tsx';
import { AppContext } from '../src/context/AppContext.tsx';
import { ToastProvider } from '../src/context/ToastContext.tsx';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/authService.ts';

function renderTicketsTable(options: {
  role?: 'super_admin' | 'dispatch';
  woAssignedTodayCount?: number | null;
  woAssignedTodayError?: string | null;
  isWoAssignedTodayLoading?: boolean;
}) {
  const {
    role = 'super_admin',
    woAssignedTodayCount = 7,
    woAssignedTodayError = null,
    isWoAssignedTodayLoading = false
  } = options;
  const perms = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] || []);

  const mockAppValue: any = {
    tickets: [],
    scopedTickets: [],
    currentUser: {
      id: `usr_${role}`,
      name: `User ${role}`,
      username: `test_${role}`,
      role,
      active: true
    },
    todayWIB: '2026-12-08',
    reopenTicket: async () => ({ success: true }),
    activeKpiDrilldown: null,
    setActiveKpiDrilldown: () => {},
    isProgressiveHydrating: false,
    woAssignedTodayCount,
    isWoAssignedTodayLoading,
    woAssignedTodayError,
    woAssignedTodayDateWIB: '2026-12-08',
    refreshWoAssignedTodayCount: async () => woAssignedTodayCount,
    applyWoAssignedTodayCount: () => {},
    revalidateWoView: async () => {},
    refreshKpiSummary: async () => {},
    woMutationVersion: 0,
    hasPermission: (p: string) => perms.has(p),
    toast: {
      success: () => {},
      error: () => {},
      info: () => {},
      warning: () => {}
    }
  };

  return renderToStaticMarkup(
    React.createElement(ToastProvider, {
      children: React.createElement(AppContext.Provider, {
        value: mockAppValue,
        children: React.createElement(TicketsTable, {})
      })
    })
  );
}

test('WO-03: Ticket MyRepublic tab order is WO Assigned first, WO Today second, while default active tab stays WO Today', () => {
  const html = renderTicketsTable({ role: 'super_admin', woAssignedTodayCount: 14 });

  const tablistMatch = html.match(/<div[^>]*role="tablist"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(tablistMatch, 'Expected role="tablist" container in TicketsTable output');

  const tablistHtml = tablistMatch[1];
  const tabs = [...tablistHtml.matchAll(/<button[^>]*role="tab"[^>]*>([\s\S]*?)<\/button>/g)];
  assert.equal(tabs.length, 2, 'Expected strictly 2 tabs in Ticket MyRepublic tablist');

  // Visual order: 1. WO Assigned, 2. WO Today
  assert.ok(tabs[0][1].includes('<span>WO Assigned</span>'), 'First tab must be WO Assigned');
  assert.ok(tabs[1][1].includes('<span>WO Today</span>'), 'Second tab must be WO Today');

  // Default active tab preserved: WO Today (approval_today) is selected, WO Assigned is unselected
  assert.ok(tabs[0][0].includes('aria-selected="false"'), 'WO Assigned must NOT be default active tab');
  assert.ok(tabs[1][0].includes('aria-selected="true"'), 'WO Today must remain default active tab');

  // Daily count badge rendered on WO Assigned tab from woAssignedTodayCount
  assert.ok(tabs[0][1].includes('data-testid="ticket-myrepublic-wo-assigned-badge"'));
  assert.ok(tabs[0][1].includes('aria-label="14 WO di-assign hari ini (WIB)"'));
  assert.ok(tabs[0][1].includes('>14<'));
});

test('WO-03: Source preserves default approval_today state, error placeholder, and responsive wrapping classes', () => {
  const src = fs.readFileSync(path.resolve('src/components/tickets/TicketsTable.tsx'), 'utf8');
  assert.ok(
    src.includes("useState<TicketMyRepublicSubTab>('approval_today')"),
    'Default activeSubTab must remain approval_today'
  );
  assert.ok(src.indexOf('<span>WO Assigned</span>') < src.indexOf('<span>WO Today</span>'));
  assert.ok(src.includes('flex flex-wrap items-center gap-2'));
  assert.ok(src.includes('whitespace-nowrap shrink-0'));

  // Error state with null count renders em-dash rather than fallback aggregate count
  const errHtml = renderTicketsTable({
    role: 'dispatch',
    woAssignedTodayCount: null,
    woAssignedTodayError: 'Network error'
  });
  assert.ok(errHtml.includes('data-error="true"'));
  assert.ok(errHtml.includes('>—<'));
});
