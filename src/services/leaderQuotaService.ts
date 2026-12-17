import { Ticket, User } from '../types/index.ts';
import { authenticatedFetch, getAuthHeaders } from './authService';
import { getTicketAppointmentDate, matchesWODateRange, validateWODateRange } from './appointmentDateParser';
import { apiFetchJson, DEFAULT_API_TIMEOUT_MS, HEAVY_API_TIMEOUT_MS } from '../utils/apiClient';

export interface LeaderQuotaConfig {
  contractorName: string;
  defaultMaxDailyQuota: number;
  enforceStrictLimit: boolean;
  customInstallerLimits: Record<string, number>;
  updatedBy?: string;
  updatedAt?: string;
}

export interface AssignmentFeedEntry {
  id: string;
  ticketId?: string;
  workOrderId?: string;
  woNumber: string;
  contractorName?: string;
  leaderName?: string;
  previousInstallerName?: string;
  newInstallerName?: string;
  installerName?: string;
  slotTime?: string;
  appointmentDate?: string;
  sourceAction?: string;
  previousStatus?: string;
  newStatus?: string;
  reason?: string;
  performedBy?: string;
  performedByRole?: string;
  timestamp: string;
  createdAt?: string;
}

export type SlotIndex = 1 | 2 | 3 | 4;

export interface SlotMatrixCell {
  slotIndex: SlotIndex;
  slotCode: `S${SlotIndex}`;
  slotLabel: string;
  slotWindow: string;
  state: 'ok' | 'assigned' | 'free' | 'locked';
  woNumber?: string;
  shortWoCode?: string;
  customerName?: string;
  ticketId?: string;
  ticket?: Ticket;
}

export interface TechnicianCapacitySummary {
  installer: User;
  assignedCount: number;
  completedCount: number;
  maxLimit: number;
  hasCustomLimit: boolean;
  remainingSlots: number;
  utilizationPct: number;
  isFull: boolean;
  liveStatusLabel: string;
  liveLocationLabel: string;
  liveTone: 'onsite' | 'enroute' | 'inprogress' | 'standby';
  slots: SlotMatrixCell[];
}

export interface AutoBalanceAssignment {
  ticket: Ticket;
  installer: User;
  slotIndex: SlotIndex | null;
}

export interface AutoBalancePlanResult {
  planned: AutoBalanceAssignment[];
  skipped: Array<{ ticket: Ticket; reason: string }>;
}

export const STANDARD_SLOT_DEFINITIONS: Array<{
  index: SlotIndex;
  code: `S${SlotIndex}`;
  label: string;
  windowLabel: string;
}> = [
  { index: 1, code: 'S1', label: 'Slot 1 (09:00 - 11:00)', windowLabel: '09:00 - 11:00 WIB' },
  { index: 2, code: 'S2', label: 'Slot 2 (11:00 - 13:00)', windowLabel: '11:00 - 13:00 WIB' },
  { index: 3, code: 'S3', label: 'Slot 3 (13:00 - 15:00)', windowLabel: '13:00 - 15:00 WIB' },
  { index: 4, code: 'S4', label: 'Slot 4 (15:00 - 17:00)', windowLabel: '15:00 - 17:00 WIB' }
];

export const DEFAULT_LEADER_QUOTA_CONFIG: LeaderQuotaConfig = {
  contractorName: '',
  defaultMaxDailyQuota: 4,
  enforceStrictLimit: true,
  customInstallerLimits: {}
};

export function normalizeSlotIndex(slotTime?: string | null): SlotIndex | null {
  const s = String(slotTime || '').toLowerCase().trim();
  if (!s) return null;
  if (s === '1' || s === 's1' || s.includes('slot 1') || s.includes('09:00') || s.includes('08:00') || s.includes('09.00')) return 1;
  if (s === '2' || s === 's2' || s.includes('slot 2') || s.includes('11:00') || s.includes('10:00') || s.includes('11.00')) return 2;
  if (s === '3' || s === 's3' || s.includes('slot 3') || s.includes('13:00') || s.includes('14:00') || s.includes('13.00')) return 3;
  if (s === '4' || s === 's4' || s.includes('slot 4') || s.includes('15:00') || s.includes('16:00') || s.includes('15.00')) return 4;
  return null;
}

export function formatSlotBadgeLabel(slotTime?: string | null): string {
  const idx = normalizeSlotIndex(slotTime);
  if (idx) {
    const def = STANDARD_SLOT_DEFINITIONS.find(d => d.index === idx);
    if (def) return def.label;
  }
  return String(slotTime || 'Standar Operasional').trim();
}

export function buildShortWoCode(woNumber?: string | null): string {
  const raw = String(woNumber || '').trim();
  if (!raw) return '#WO';
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 3) {
    return `#${digits.slice(-3)}`;
  }
  return `#${raw.slice(-4).toUpperCase()}`;
}

export function normalizeQuotaKeySlug(contractorName?: string): string {
  const raw = String(contractorName || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const slug = (raw || 'default').slice(0, 42);
  return `leader_quota_config_${slug}`;
}

export async function fetchLeaderQuotaConfig(contractorName?: string): Promise<{
  success: boolean;
  config: LeaderQuotaConfig;
  key?: string;
  version?: number;
  isPersistedInDb?: boolean;
  latencyMs?: number;
  error?: string;
}> {
  const started = performance.now();
  const qs = contractorName ? `?contractor=${encodeURIComponent(contractorName)}` : '';
  const res = await apiFetchJson<any>(`/api/leader/quota-config${qs}`, {
    headers: getAuthHeaders(),
    timeoutMs: DEFAULT_API_TIMEOUT_MS,
    fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: DEFAULT_API_TIMEOUT_MS })
  });
  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  const json = res.data;
  if (!res.ok || !json?.success) {
    return {
      success: false,
      config: { ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: contractorName || '' },
      latencyMs,
      error: res.error || json?.error || `Gagal memuat konfigurasi kuota (${res.status})`
    };
  }
  return {
    success: true,
    config: {
      ...DEFAULT_LEADER_QUOTA_CONFIG,
      ...(json.config || {}),
      customInstallerLimits: { ...(json.config?.customInstallerLimits || {}) }
    },
    key: json.key,
    version: json.version,
    isPersistedInDb: json.isPersistedInDb,
    latencyMs
  };
}

export interface QuotaAccessResolution {
  canFetch: boolean;
  contractorScope: string;
  sendQueryContractor: boolean;
  unavailableReason: string | null;
}

export function resolveLeaderQuotaAccess(
  user?: Pick<User, 'role' | 'contractor'> | null,
  selectedSuperAdminContractor?: string | null
): QuotaAccessResolution {
  if (!user) {
    return {
      canFetch: false,
      contractorScope: '',
      sendQueryContractor: false,
      unavailableReason: 'Sesi pengguna tidak tersedia.'
    };
  }
  if (user.role === 'super_admin') {
    const scope = String(selectedSuperAdminContractor || user.contractor || '').trim();
    return {
      canFetch: true,
      contractorScope: scope,
      sendQueryContractor: Boolean(scope),
      unavailableReason: null
    };
  }
  if (user.role === 'leader') {
    const boundContractor = String(user.contractor || '').trim();
    if (!boundContractor) {
      return {
        canFetch: false,
        contractorScope: '',
        sendQueryContractor: false,
        unavailableReason: 'Identitas kontraktor akun Leader belum terikat. Kapasitas kuota teknisi tidak tersedia.'
      };
    }
    return {
      canFetch: true,
      contractorScope: boundContractor,
      sendQueryContractor: false,
      unavailableReason: null
    };
  }
  return {
    canFetch: false,
    contractorScope: '',
    sendQueryContractor: false,
    unavailableReason: 'Akses kapasitas kuota teknisi tidak tersedia untuk peran ini.'
  };
}

export async function fetchLeaderTechnicianCapacity(contractorName?: string): Promise<{
  success: boolean;
  config: LeaderQuotaConfig;
  key?: string;
  version?: number;
  isPersistedInDb?: boolean;
  readOnly?: boolean;
  status?: number;
  code?: string;
  latencyMs?: number;
  error?: string;
}> {
  const started = performance.now();
  const cleanContractor = String(contractorName || '').trim();
  const qs = cleanContractor ? `?contractor=${encodeURIComponent(cleanContractor)}` : '';
  const res = await apiFetchJson<any>(`/api/leader/technician-capacity${qs}`, {
    headers: getAuthHeaders(),
    timeoutMs: DEFAULT_API_TIMEOUT_MS,
    fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: DEFAULT_API_TIMEOUT_MS })
  });
  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  const json = res.data;
  if (!res.ok || !json?.success) {
    return {
      success: false,
      config: { ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' },
      readOnly: true,
      status: res.status,
      code: typeof json?.code === 'string' ? json.code : res.code,
      latencyMs,
      error: res.error || json?.error || `Gagal memuat kapasitas kuota teknisi (${res.status})`
    };
  }
  return {
    success: true,
    config: {
      ...DEFAULT_LEADER_QUOTA_CONFIG,
      ...(json.config || {}),
      customInstallerLimits: { ...(json.config?.customInstallerLimits || {}) }
    },
    key: json.key,
    version: json.version,
    isPersistedInDb: json.isPersistedInDb,
    readOnly: true,
    status: res.status,
    latencyMs
  };
}

export async function saveLeaderQuotaConfig(config: LeaderQuotaConfig): Promise<{
  success: boolean;
  config?: LeaderQuotaConfig;
  version?: number;
  error?: string;
}> {
  const res = await apiFetchJson<any>('/api/leader/quota-config', {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(config),
    timeoutMs: DEFAULT_API_TIMEOUT_MS,
    fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: DEFAULT_API_TIMEOUT_MS })
  });
  const json = res.data;
  if (!res.ok || !json?.success) {
    return {
      success: false,
      error: res.error || json?.error || `Gagal menyimpan konfigurasi kuota (${res.status})`
    };
  }
  return {
    success: true,
    config: json.config,
    version: json.version
  };
}

export async function fetchLeaderAssignmentFeed(options?: {
  contractor?: string;
  action?: string;
  limit?: number;
}): Promise<{ success: boolean; feed: AssignmentFeedEntry[]; error?: string }> {
  const params = new URLSearchParams();
  if (options?.contractor) params.set('contractor', options.contractor);
  if (options?.action) params.set('action', options.action);
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetchJson<any>(`/api/leader/assignment-feed${qs}`, {
    headers: getAuthHeaders(),
    timeoutMs: DEFAULT_API_TIMEOUT_MS,
    fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: DEFAULT_API_TIMEOUT_MS })
  });
  const json = res.data;
  if (!res.ok || !json?.success) {
    return {
      success: false,
      feed: [],
      error: res.error || json?.error || `Gagal memuat riwayat reassign (${res.status})`
    };
  }
  return {
    success: true,
    feed: Array.isArray(json.feed) ? json.feed : []
  };
}

export async function executeBulkReassignApi(payload: {
  ticketIds: string[];
  newInstallerName: string;
  newInstallerId?: string;
  reason: string;
  leaveOverride?: boolean;
  leaveOverrideReason?: string;
}): Promise<{
  success: boolean;
  partialSuccess?: boolean;
  count?: number;
  failedCount?: number;
  reassigned?: any[];
  failed?: Array<{ id: string; woNumber?: string; error: string; code?: string; details?: any }>;
  code?: string;
  httpStatus?: number;
  details?: any;
  message?: string;
  error?: string;
}> {
  const cleanIds = Array.from(new Set((payload.ticketIds || []).map(id => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length > 20) {
    const startRes = await apiFetchJson<any>('/api/work-orders/bulk-operations/start', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        jobType: 'bulk_reassign',
        ticketIds: cleanIds,
        newInstallerName: payload.newInstallerName,
        newInstallerId: payload.newInstallerId,
        reason: payload.reason,
        leaveOverride: payload.leaveOverride,
        leaveOverrideReason: payload.leaveOverrideReason,
        chunkSize: 16,
        idempotencyKey: `breassign_${cleanIds.length}_${Date.now().toString(36)}`
      }),
      timeoutMs: HEAVY_API_TIMEOUT_MS,
      idempotent: false,
      maxRetries: 0,
      fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: HEAVY_API_TIMEOUT_MS })
    });
    if (!startRes.ok || !startRes.data?.success || !startRes.data?.job) {
      return {
        success: false,
        count: 0,
        failedCount: cleanIds.length,
        code: typeof startRes.data?.code === 'string' ? startRes.data.code : startRes.code,
        httpStatus: startRes.status,
        error: startRes.error || startRes.data?.error || 'Gagal memulai job bulk reassign.'
      };
    }

    let latestJob = startRes.data.job;
    const reassigned: any[] = [];
    const failedMap = new Map<string, { id: string; woNumber?: string; error: string; code?: string }>();
    let loops = 0;
    let gatewayRecoveries = 0;

    while ((latestJob.status === 'queued' || latestJob.status === 'processing') && loops < 400) {
      loops++;
      const stepRes = await apiFetchJson<any>(`/api/work-orders/bulk-operations/${encodeURIComponent(latestJob.id)}/step`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({}),
        timeoutMs: 28_000,
        idempotent: false,
        maxRetries: 0,
        fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 28_000 })
      });

      if (stepRes.ok && stepRes.data?.success && stepRes.data?.job) {
        gatewayRecoveries = 0;
        latestJob = stepRes.data.job;
        for (const t of stepRes.data.updatedTickets || []) {
          reassigned.push({ workOrder: t });
        }
        for (const e of stepRes.data.errors || []) {
          if (e?.ticketId) {
            failedMap.set(e.ticketId, { id: e.ticketId, error: e.error, code: e.code });
          }
        }
        if (!stepRes.data.inProgress) break;
        continue;
      }

      if (stepRes.status === 409) {
        await new Promise(resolve => setTimeout(resolve, 750 + Math.floor(Math.random() * 450)));
        const stRes = await apiFetchJson<any>(`/api/work-orders/bulk-operations/${encodeURIComponent(latestJob.id)}`, {
          headers: getAuthHeaders(),
          timeoutMs: 15_000,
          fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 15_000 })
        });
        if (stRes.ok && stRes.data?.success && stRes.data?.job) {
          latestJob = stRes.data.job;
          if (!['queued', 'processing'].includes(latestJob.status)) break;
          continue;
        }
      }

      if (stepRes.timedOut || stepRes.status === 0 || stepRes.status === 502 || stepRes.status === 503 || stepRes.status === 504) {
        let reconciledJob: any = null;
        for (let poll = 0; poll < 3; poll++) {
          const delayMs = Math.min(8000, 900 * Math.pow(2, poll)) + Math.floor(Math.random() * 350);
          await new Promise(resolve => setTimeout(resolve, delayMs));
          const stRes = await apiFetchJson<any>(`/api/work-orders/bulk-operations/${encodeURIComponent(latestJob.id)}`, {
            headers: getAuthHeaders(),
            timeoutMs: 15_000,
            fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 15_000 })
          });
          if (stRes.ok && stRes.data?.success && stRes.data?.job) {
            reconciledJob = stRes.data.job;
            for (const it of stRes.data.items || []) {
              if (it.status === 'failed' && it.error) {
                failedMap.set(it.ticketId, { id: it.ticketId, woNumber: it.woNumber, error: it.error, code: it.code });
              }
            }
            break;
          }
        }
        if (reconciledJob) {
          latestJob = reconciledJob;
          if (!['queued', 'processing'].includes(latestJob.status)) break;
          gatewayRecoveries++;
          if (gatewayRecoveries < 4) continue;
        }
      }

      return {
        success: false,
        partialSuccess: reassigned.length > 0,
        count: latestJob.succeededItems || reassigned.length,
        failedCount: latestJob.failedItems || failedMap.size,
        reassigned,
        failed: Array.from(failedMap.values()),
        code: typeof stepRes.data?.code === 'string' ? stepRes.data.code : stepRes.code,
        httpStatus: stepRes.status,
        error: stepRes.error || stepRes.data?.error || 'Bulk reassign terputus pada salah satu batch.'
      };
    }

    if ((latestJob.failedItems || 0) > failedMap.size) {
      const failPage = await apiFetchJson<any>(
        `/api/work-orders/bulk-operations/${encodeURIComponent(latestJob.id)}/items?filter=failed&limit=200`,
        {
          headers: getAuthHeaders(),
          timeoutMs: 15_000,
          fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 15_000 })
        }
      );
      if (failPage.ok && failPage.data?.success && Array.isArray(failPage.data.items)) {
        for (const it of failPage.data.items) {
          if (it?.ticketId && !failedMap.has(it.ticketId)) {
            failedMap.set(it.ticketId, {
              id: it.ticketId,
              woNumber: it.woNumber,
              error: it.error || 'Gagal mengalihkan Work Order.',
              code: it.code
            });
          }
        }
      }
    }

    const failedArr = Array.from(failedMap.values());
    const succeededCount = typeof latestJob.succeededItems === 'number' ? latestJob.succeededItems : reassigned.length;
    const failedCount = typeof latestJob.failedItems === 'number' ? latestJob.failedItems : failedArr.length;
    return {
      success: failedCount === 0 && succeededCount > 0,
      partialSuccess: failedCount > 0 && succeededCount > 0,
      count: succeededCount,
      failedCount,
      reassigned,
      failed: failedArr,
      message:
        failedCount === 0
          ? `${succeededCount} WO berhasil dialihkan.`
          : `${succeededCount} berhasil dialihkan, ${failedCount} gagal.`
    };
  }

  const res = await apiFetchJson<any>('/api/tickets/bulk-reassign', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
    timeoutMs: HEAVY_API_TIMEOUT_MS,
    fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: HEAVY_API_TIMEOUT_MS })
  });
  const json = res.data;
  if (!res.ok || !json?.success) {
    const failedArr = Array.isArray(json?.failed) ? json.failed : [];
    const leaveDetail =
      json?.details ||
      failedArr.find((f: any) => f?.code === 'INSTALLER_ON_LEAVE' && f?.details)?.details;
    return {
      success: false,
      partialSuccess: Boolean(json?.partialSuccess),
      count: typeof json?.count === 'number' ? json.count : Array.isArray(json?.reassigned) ? json.reassigned.length : 0,
      failedCount: typeof json?.failedCount === 'number' ? json.failedCount : failedArr.length,
      reassigned: Array.isArray(json?.reassigned) ? json.reassigned : [],
      failed: failedArr,
      code: typeof json?.code === 'string' ? json.code : res.code,
      httpStatus: res.status,
      details: leaveDetail,
      message: json?.message,
      error: res.error || json?.error || json?.message || `Bulk reassign gagal (${res.status})`
    };
  }
  return json;
}

export function buildTechnicianCapacitySummaries(params: {
  installers: User[];
  todayTickets: Ticket[];
  quotaConfig: LeaderQuotaConfig;
  targetDate: string;
}): TechnicianCapacitySummary[] {
  const { installers, todayTickets, quotaConfig, targetDate } = params;
  const norm = (v?: string | null) => String(v || '').trim().toLowerCase();

  return installers.map(inst => {
    const instTickets = todayTickets.filter(t => {
      if (norm(t.installerName) !== norm(inst.name)) return false;
      if (targetDate) {
        const d = getTicketAppointmentDate(t);
        if (d && d !== targetDate) return false;
      }
      return t.statusWOInstaller !== 'Failed / Cancelled';
    });

    const hasCustomLimit = typeof quotaConfig.customInstallerLimits?.[inst.name] === 'number';
    const maxLimit = hasCustomLimit
      ? quotaConfig.customInstallerLimits[inst.name]
      : (quotaConfig.defaultMaxDailyQuota || 4);

    const assignedCount = instTickets.length;
    const completedCount = instTickets.filter(
      t =>
        t.statusWOInstaller === 'Completed' ||
        t.statusWOInstaller === 'Installed' ||
        t.statusWOAgent === 'Done' ||
        t.statusWOAgent === 'Closed'
    ).length;

    const remainingSlots = Math.max(0, maxLimit - assignedCount);
    const isFull = assignedCount >= maxLimit;
    const utilizationPct = maxLimit > 0 ? Math.min(100, Math.round((assignedCount / maxLimit) * 100)) : 0;

    // Live status derived from active assigned tickets
    const onSiteTicket = instTickets.find(t => t.statusWOInstaller === 'On Site');
    const enRouteTicket = instTickets.find(t => t.statusWOInstaller === 'En Route');
    const assignedTicket = instTickets.find(t => t.statusWOInstaller === 'Assigned');

    let liveStatusLabel = 'Standby';
    let liveLocationLabel = inst.area || 'Basecamp';
    let liveTone: 'onsite' | 'enroute' | 'inprogress' | 'standby' = 'standby';

    if (onSiteTicket) {
      liveStatusLabel = 'On Site';
      liveLocationLabel = onSiteTicket.clusterName || onSiteTicket.area || liveLocationLabel;
      liveTone = 'onsite';
    } else if (enRouteTicket) {
      liveStatusLabel = 'En Route';
      liveLocationLabel = enRouteTicket.clusterName || enRouteTicket.area || liveLocationLabel;
      liveTone = 'enroute';
    } else if (assignedTicket) {
      liveStatusLabel = 'Terjadwal';
      liveLocationLabel = assignedTicket.clusterName || assignedTicket.area || liveLocationLabel;
      liveTone = 'inprogress';
    }

    // Build deterministic 4-slot matrix S1-S4
    const assignedBySlot = new Map<SlotIndex, Ticket>();
    const unslottedTickets: Ticket[] = [];

    instTickets.forEach(t => {
      const idx = normalizeSlotIndex(t.slotTime);
      if (idx && !assignedBySlot.has(idx)) {
        assignedBySlot.set(idx, t);
      } else {
        unslottedTickets.push(t);
      }
    });

    // Place any overflow/unslotted tickets into free slot positions strictly for visibility
    if (unslottedTickets.length > 0) {
      for (const def of STANDARD_SLOT_DEFINITIONS) {
        if (!assignedBySlot.has(def.index) && unslottedTickets.length > 0) {
          const extra = unslottedTickets.shift();
          if (extra) assignedBySlot.set(def.index, extra);
        }
      }
    }

    const slots: SlotMatrixCell[] = STANDARD_SLOT_DEFINITIONS.map(def => {
      const ticket = assignedBySlot.get(def.index);
      if (ticket) {
        const isDone =
          ticket.statusWOInstaller === 'Completed' ||
          ticket.statusWOInstaller === 'Installed' ||
          Boolean(ticket.checkOutAt);
        return {
          slotIndex: def.index,
          slotCode: def.code,
          slotLabel: def.label,
          slotWindow: def.windowLabel,
          state: isDone ? 'ok' : 'assigned',
          woNumber: ticket.woNumber,
          shortWoCode: buildShortWoCode(ticket.woNumber),
          customerName: ticket.customerName,
          ticketId: ticket.id,
          ticket
        };
      }
      return {
        slotIndex: def.index,
        slotCode: def.code,
        slotLabel: def.label,
        slotWindow: def.windowLabel,
        state: isFull && quotaConfig.enforceStrictLimit ? 'locked' : 'free'
      };
    });

    return {
      installer: inst,
      assignedCount,
      completedCount,
      maxLimit,
      hasCustomLimit,
      remainingSlots,
      utilizationPct,
      isFull,
      liveStatusLabel,
      liveLocationLabel,
      liveTone,
      slots
    };
  });
}

export function computeAutoBalancePlan(params: {
  targetTickets: Ticket[];
  installers: User[];
  existingTodayTickets: Ticket[];
  quotaConfig: LeaderQuotaConfig;
}): AutoBalancePlanResult {
  const { targetTickets, installers, existingTodayTickets, quotaConfig } = params;
  const norm = (v?: string | null) => String(v || '').trim().toLowerCase();

  // Mutable working state per installer
  const tracker = installers
    .filter(u => u.role === 'installer' && u.active !== false && !u.isArchived)
    .map(inst => {
      const currentTickets = existingTodayTickets.filter(
        t => norm(t.installerName) === norm(inst.name) && t.statusWOInstaller !== 'Failed / Cancelled'
      );
      const occupiedSlots = new Set<SlotIndex>();
      currentTickets.forEach(t => {
        const sIdx = normalizeSlotIndex(t.slotTime);
        if (sIdx) occupiedSlots.add(sIdx);
      });
      const maxLimit =
        quotaConfig.customInstallerLimits?.[inst.name] || quotaConfig.defaultMaxDailyQuota || 4;
      return {
        installer: inst,
        count: currentTickets.length,
        maxLimit,
        occupiedSlots
      };
    });

  const planned: AutoBalanceAssignment[] = [];
  const skipped: Array<{ ticket: Ticket; reason: string }> = [];

  for (const ticket of targetTickets) {
    if (ticket.installerName && ticket.installerName.trim()) {
      skipped.push({ ticket, reason: 'Sudah memiliki teknisi aktif.' });
      continue;
    }

    const reqSlot = normalizeSlotIndex(ticket.slotTime);
    const woArea = norm(ticket.area);

    // Filter eligible candidates respecting quota & area
    const eligible = tracker.filter(item => {
      if (item.count >= item.maxLimit) return false;
      const instArea = norm(item.installer.area);
      if (woArea && instArea && !woArea.includes(instArea) && !instArea.includes(woArea)) {
        return false;
      }
      return true;
    });

    if (eligible.length === 0) {
      skipped.push({
        ticket,
        reason: 'Semua teknisi cakupan area telah mencapai batas kuota harian.'
      });
      continue;
    }

    // Prefer candidates without a collision in the same appointment slot, then least-loaded
    eligible.sort((a, b) => {
      const aBusyInSlot = reqSlot && a.occupiedSlots.has(reqSlot) ? 1 : 0;
      const bBusyInSlot = reqSlot && b.occupiedSlots.has(reqSlot) ? 1 : 0;
      if (aBusyInSlot !== bBusyInSlot) return aBusyInSlot - bBusyInSlot;
      if (a.count !== b.count) return a.count - b.count;
      return a.installer.name.localeCompare(b.installer.name);
    });

    const chosen = eligible[0];
    chosen.count += 1;
    if (reqSlot) chosen.occupiedSlots.add(reqSlot);

    planned.push({
      ticket,
      installer: chosen.installer,
      slotIndex: reqSlot
    });
  }

  return { planned, skipped };
}

export interface LeaderDateRangeFetchResult {
  success: boolean;
  tickets: Ticket[];
  startDate: string;
  endDate: string;
  error?: string;
  cancelled?: boolean;
}

/**
 * Fetches scoped Work Orders within an inclusive appointment_date range via Supabase-backed API.
 * Enforces date-range validation and server-side RBAC scoping.
 */
export async function fetchLeaderWorkOrdersByDateRange(params: {
  startDate?: string | null;
  endDate?: string | null;
  signal?: AbortSignal;
}): Promise<LeaderDateRangeFetchResult> {
  const validation = validateWODateRange(params.startDate, params.endDate);
  if (!validation.valid) {
    return {
      success: false,
      tickets: [],
      startDate: validation.startDate,
      endDate: validation.endDate,
      error: validation.error || 'Rentang tanggal tidak valid.'
    };
  }

  const query = new URLSearchParams();
  if (validation.startDate) query.set('appointmentDateFrom', validation.startDate);
  if (validation.endDate) query.set('appointmentDateTo', validation.endDate);
  query.set('lightweight', 'true');

  const res = await apiFetchJson<{
    success?: boolean;
    data?: Ticket[];
    error?: string | { message?: string };
  }>(`/api/supabase/work-orders?${query.toString()}`, {
    method: 'GET',
    timeoutMs: HEAVY_API_TIMEOUT_MS,
    signal: params.signal,
    fetchImpl: (url, init) => authenticatedFetch(url, init)
  });

  if (res.cancelled) {
    return {
      success: false,
      tickets: [],
      startDate: validation.startDate,
      endDate: validation.endDate,
      cancelled: true
    };
  }

  if (!res.ok || !res.data?.success) {
    const errMsg =
      typeof res.data?.error === 'string'
        ? res.data.error
        : res.data?.error?.message || res.error || 'Gagal mencari Work Order berdasarkan rentang tanggal.';
    return {
      success: false,
      tickets: [],
      startDate: validation.startDate,
      endDate: validation.endDate,
      error: errMsg
    };
  }

  const list = Array.isArray(res.data.data) ? res.data.data : [];
  return {
    success: true,
    tickets: list,
    startDate: validation.startDate,
    endDate: validation.endDate
  };
}

/**
 * Reconciles a server-fetched date-range snapshot with live Global System Sync tickets
 * so active search results are never overwritten back to today's default while reflecting live updates.
 */
export function reconcileDateRangeTickets(params: {
  searchedTickets: Ticket[] | null;
  liveTickets: Ticket[];
  startDate?: string | null;
  endDate?: string | null;
  seenInLiveIds?: Set<string>;
}): Ticket[] {
  const { searchedTickets, liveTickets, startDate, endDate, seenInLiveIds } = params;
  const cleanStart = String(startDate || '').trim();
  const cleanEnd = String(endDate || '').trim();
  if (!cleanStart && !cleanEnd) return [];

  const liveById = new Map<string, Ticket>();
  for (const t of liveTickets || []) {
    if (!t || !t.id) continue;
    liveById.set(t.id, t);
    if (seenInLiveIds) {
      seenInLiveIds.add(t.id);
    }
  }

  const mergedById = new Map<string, Ticket>();

  // 1. Keep searched server rows, overlaid with live Global Sync / optimistic mutations when available
  for (const t of searchedTickets || []) {
    if (!t || !t.id) continue;
    const liveVersion = liveById.get(t.id);
    if (liveVersion) {
      if (!liveVersion.isDeleted && !liveVersion.isArchived && matchesWODateRange(liveVersion, cleanStart, cleanEnd)) {
        mergedById.set(t.id, liveVersion);
      }
      continue;
    }
    // If previously tracked in liveTickets and subsequently removed by delta sync (deleted/archived), omit it
    if (seenInLiveIds && seenInLiveIds.has(t.id)) {
      continue;
    }
    if (!t.isDeleted && !t.isArchived && matchesWODateRange(t, cleanStart, cleanEnd)) {
      mergedById.set(t.id, t);
    }
  }

  // 2. Include any newly arrived/imported live tickets falling within the active date range
  for (const t of liveTickets || []) {
    if (!t || !t.id || t.isDeleted || t.isArchived) continue;
    if (mergedById.has(t.id)) continue;
    if (matchesWODateRange(t, cleanStart, cleanEnd)) {
      mergedById.set(t.id, t);
    }
  }

  return Array.from(mergedById.values());
}

