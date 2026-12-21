import { Ticket, User, Contractor, CoverageArea, TicketMessage, AuditLog, WOKpiSummary, ProgressReportHistoryItem, OverdueSummaryMetrics, WoClassificationSummary, RealtimeConnectionState, RealtimeDiagnosticLog, RealtimeStatusInfo, BulkRescheduleResponse, RescheduleJobState, RescheduleImportParsedRowInput, RescheduleImportPreviewResponse } from '../types';
import { authenticatedFetch, getAuthHeaders, getClientSessionIdentityKey, tryRefreshMoraJawsSession } from './authService';
import type {
  TicketMyRepublicDailyMonitoringResult,
  TicketMyRepublicWoAssignedResult
} from './ticketMyRepublicHelpers';
import { apiFetchJson, DEFAULT_API_TIMEOUT_MS, HEAVY_API_TIMEOUT_MS } from '../utils/apiClient';
import { validateMandatoryRemarks } from '../utils/verificationRemarksHelpers';

// ==============================================================================
// MORAJAWS SUPABASE REPOSITORY LAYER (SECURE BACKEND PROXY ADAPTER)
// Strictly eliminates all direct browser-to-Supabase connections.
// Every database operation routes through the Express backend proxy:
// - Authorization: Bearer <token> is strictly attached to all requests.
// - Realtime subscriptions use Server-Sent Events (SSE) via /api/supabase/realtime/stream.
// - Backend enforces all RBAC, role scopes, and data sanitization.
// ==============================================================================

export interface SupabaseErrorPayload {
  code: string;
  message: string;
  httpStatus?: number;
  details?: any;
  hint?: string;
  table?: string;
  operation?: string;
  isSchemaError?: boolean;
  isDuplicate?: boolean;
  isNotFound?: boolean;
}

export interface SupabaseResponse<T = any> {
  success: boolean;
  partialSuccess?: boolean;
  data?: T;
  updatedAt?: string | null;
  setting?: any;
  error?: SupabaseErrorPayload;
}

export type SoftDeleteOperationStatus =
  | 'preparing'
  | 'processing'
  | 'completed'
  | 'partial'
  | 'failed';

export interface SoftDeleteOperationState {
  operationId: string;
  fingerprint: string;
  mode: 'import_purge' | 'bulk_soft_delete';
  importDate?: string;
  status: SoftDeleteOperationStatus;
  stageLabel: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  reason: string;
  totalCount: number;
  processedCount: number;
  succeededCount: number;
  alreadyDeletedCount: number;
  protectedCount: number;
  notFoundCount: number;
  failedCount: number;
  chunkSize: number;
  nextIndex: number;
  targetIds: string[];
  deletedIds: string[];
  alreadyDeletedIds: string[];
  failedItems: Array<{ id: string; woNumber?: string; code: string; error: string }>;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  lastError?: string | null;
}

export type BulkOperationJobType = 'bulk_verify' | 'bulk_approve' | 'bulk_reassign';

export interface BulkOperationJobRecord {
  id: string;
  jobType: BulkOperationJobType;
  status: 'queued' | 'processing' | 'completed' | 'completed_with_errors' | 'failed' | 'cancelled';
  chunkSize: number;
  totalItems: number;
  processedItems: number;
  succeededItems: number;
  failedItems: number;
  skippedItems: number;
  totalBatches: number;
  completedBatches: number;
  retryCount: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface BulkOperationItemSummary {
  itemIndex: number;
  ticketId: string;
  woNumber?: string | null;
  status: string;
  code?: string | null;
  error?: string | null;
}

export interface WorkOrderExportCursorPage {
  tickets: Ticket[];
  count: number;
  hasMore: boolean;
  nextCursor: { createdAt: string; id: string } | null;
  operationalDateWIB?: string;
}

export interface WorkOrderExportQueryParams {
  mode?: 'all' | 'report_data' | 'overdue' | 'exception';
  limit?: number;
  includeArchived?: boolean;
  search?: string;
  area?: string;
  contractor?: string;
  statusWOAgent?: string;
  statusWOInstaller?: string;
  appointmentDate?: string;
  appointmentDateFrom?: string;
  appointmentDateTo?: string;
}

async function fetchJsonSafe(
  url: string,
  init: RequestInit = {},
  timeoutMs = 25_000,
  options?: { idempotent?: boolean; maxRetries?: number }
): Promise<{ ok: boolean; status: number; json: any; networkError?: string; networkCode?: string; timedOut?: boolean; cancelled?: boolean }> {
  const result = await apiFetchJson<any>(url, {
    ...init,
    timeoutMs,
    idempotent: options?.idempotent,
    maxRetries: options?.maxRetries,
    fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs })
  });

  if (result.ok) {
    return { ok: true, status: result.status, json: result.data };
  }

  if (result.status === 0 || result.timedOut || result.cancelled || result.isHtmlError) {
    return {
      ok: false,
      status: result.status,
      json: result.data,
      timedOut: Boolean(result.timedOut),
      cancelled: Boolean(result.cancelled),
      networkCode: result.code || 'NETWORK_ERROR',
      networkError: result.error || 'Gagal menghubungi backend Supabase proxy'
    };
  }

  return {
    ok: false,
    status: result.status,
    json: result.data
  };
}

function normalizeProxyError(
  status: number,
  json: any,
  operation: string,
  table: string,
  fallbackMessage: string
): SupabaseErrorPayload {
  const rawErr = json && typeof json === 'object' ? json.error : undefined;
  if (rawErr && typeof rawErr === 'object') {
    return {
      code: String(rawErr.code || json?.code || `HTTP_${status}`),
      message: String(rawErr.message || json?.message || fallbackMessage),
      httpStatus: Number(rawErr.httpStatus || status),
      details: rawErr.details,
      hint: rawErr.hint,
      table: rawErr.table || table,
      operation: rawErr.operation || operation,
      isSchemaError: Boolean(rawErr.isSchemaError),
      isDuplicate: Boolean(rawErr.isDuplicate),
      isNotFound: Boolean(rawErr.isNotFound)
    };
  }
  if (typeof rawErr === 'string' && rawErr.trim()) {
    return {
      code: String(json?.code || `HTTP_${status}`),
      message: rawErr.trim(),
      httpStatus: status,
      table,
      operation
    };
  }
  if (json && typeof json === 'object' && typeof json.message === 'string' && json.message.trim()) {
    return {
      code: String(json.code || `HTTP_${status}`),
      message: json.message.trim(),
      httpStatus: status,
      table,
      operation
    };
  }
  return {
    code: `HTTP_${status}`,
    message: `${fallbackMessage} (HTTP ${status})`,
    httpStatus: status,
    table,
    operation
  };
}

export function formatSupabaseErrorMessage(err: any, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  const baseMsg = typeof err.message === 'string' && err.message.trim() ? err.message.trim() : fallback;
  const metaParts: string[] = [];
  if (err.httpStatus) metaParts.push(`HTTP ${err.httpStatus}`);
  if (err.code && err.code !== `HTTP_${err.httpStatus}`) metaParts.push(`Code: ${err.code}`);
  if (err.table) metaParts.push(`Tabel: ${err.table}`);
  if (err.operation) metaParts.push(`Operasi: ${err.operation}`);
  const suffix = metaParts.length > 0 ? ` [${metaParts.join(' | ')}]` : '';
  const hint = typeof err.hint === 'string' && err.hint.trim() ? ` (${err.hint.trim()})` : '';
  return `${baseMsg}${suffix}${hint}`;
}

export interface WorkOrderFilterOptions {
  area?: string;
  contractorId?: string;
  contractor?: string;
  installerName?: string;
  statusWOAgent?: string;
  statusWOInstaller?: string;
  appointmentDate?: string;
  search?: string;
  includeArchived?: boolean;
  includeDeleted?: boolean;
  limit?: number;
  offset?: number;
  page?: number;
  lightweight?: boolean;
}

export interface RealtimeSubscriptionOptions {
  table?: 'work_orders' | 'ticket_messages' | 'progress_reports' | 'audit_logs' | 'users' | 'app_settings' | 'roles' | 'contractors' | 'coverage_areas' | 'wa_templates' | 'system_operational_date' | 'installer_tracking' | 'presence' | 'livechat_ephemeral' | 'staff_access';
  event?: 'INSERT' | 'UPDATE' | 'DELETE' | 'TYPING' | 'PRESENCE_UPDATE' | 'DELIVERY_RECEIPT' | 'READ_RECEIPT' | 'ACCESS_REVOKED' | '*';
  filter?: string;
  onPayload: (payload: any) => void;
  onError?: (error: any) => void;
}

// In-Memory Sandbox Mock Store for isolated local testing
const SANDBOX_STORE = {
  workOrders: new Map<string, Ticket>(),
  messages: new Map<string, TicketMessage>(),
  auditLogs: new Array<AuditLog>()
};

export class SupabaseRepository {
  private static instance: SupabaseRepository;

  private constructor() {}

  public static getInstance(): SupabaseRepository {
    if (!SupabaseRepository.instance) {
      SupabaseRepository.instance = new SupabaseRepository();
    }
    return SupabaseRepository.instance;
  }

  // ---------------------------------------------------------------------------
  // WORK ORDER OPERATIONS VIA EXPRESS BACKEND PROXY
  // ---------------------------------------------------------------------------

  /**
   * CREATE: Insert a work order via Express Backend Proxy
   */
  async createWorkOrder(ticket: Ticket, isSandbox = false): Promise<SupabaseResponse<Ticket>> {
    if (isSandbox || ticket.id?.startsWith('migration_sandbox') || ticket.woNumber?.startsWith('SANDBOX-')) {
      const id = ticket.id || `migration_sandbox_${Date.now()}`;
      if (Array.from(SANDBOX_STORE.workOrders.values()).some(t => t.woNumber.toUpperCase() === ticket.woNumber.toUpperCase())) {
        return {
          success: false,
          error: {
            code: '23505',
            isDuplicate: true,
            message: `Duplikasi terdeteksi: Nomor WO ${ticket.woNumber} sudah ada.`
          }
        };
      }
      const newTicket: Ticket = {
        ...ticket,
        id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      SANDBOX_STORE.workOrders.set(id, newTicket);
      return { success: true, data: newTicket };
    }

    const { ok, status, json, networkError } = await fetchJsonSafe('/api/supabase/work-orders', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(ticket)
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'INSERT', 'work_orders', 'Gagal membuat Work Order di Supabase')
      };
    }
    return json;
  }

  /**
   * GET BY ID: Retrieve single work order via Express Backend Proxy
   */
  async getWorkOrderById(id: string, isSandbox = false): Promise<SupabaseResponse<Ticket | null>> {
    if (isSandbox || id.startsWith('migration_sandbox')) {
      const t = SANDBOX_STORE.workOrders.get(id);
      if (!t) {
        return {
          success: false,
          error: { code: 'PGRST116', isNotFound: true, message: `Work Order ${id} tidak ditemukan.` }
        };
      }
      return { success: true, data: t };
    }

    const { ok, status, json, networkError } = await fetchJsonSafe(`/api/supabase/work-orders/${encodeURIComponent(id)}`, {
      headers: getAuthHeaders()
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal mengambil detail Work Order')
      };
    }
    return json;
  }

  /**
   * GET LIST: Retrieve work orders with server-side RBAC scoping
   */
  async getWorkOrders(options: WorkOrderFilterOptions = {}, isSandbox = false): Promise<SupabaseResponse<Ticket[]>> {
    if (isSandbox) {
      let list = Array.from(SANDBOX_STORE.workOrders.values());
      if (!options.includeDeleted) list = list.filter(t => !t.isDeleted);
      if (!options.includeArchived) list = list.filter(t => !t.isArchived);
      if (options.area) list = list.filter(t => t.area === options.area);
      if (options.installerName) list = list.filter(t => t.installerName === options.installerName);
      if (options.appointmentDate) list = list.filter(t => t.appointmentDate === options.appointmentDate);
      return { success: true, data: list };
    }

    const qs = new URLSearchParams();
    Object.entries(options).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    });
    const { ok, status, json, networkError } = await fetchJsonSafe(`/api/supabase/work-orders?${qs.toString()}`, {
      headers: getAuthHeaders()
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal mengambil daftar Work Order')
      };
    }
    return json;
  }

  /**
   * PAGINATED GET: Retrieve a single page of Work Orders with server/DB-level filtering & projection
   */
  async getWorkOrdersPaginated(
    options: WorkOrderFilterOptions & { phase?: 'critical' | 'full'; sortBy?: string; sortDir?: 'asc' | 'desc' } = {}
  ): Promise<{
    success: boolean;
    tickets: Ticket[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    serverTime?: string;
    error?: string;
    httpStatus?: number;
  }> {
    try {
      const qs = new URLSearchParams();
      qs.set('phase', options.phase || 'critical');
      qs.set('page', String(options.page || 1));
      qs.set('limit', String(options.limit || 100));
      if (options.area) qs.set('area', options.area);
      if (options.contractor) qs.set('contractor', options.contractor);
      if (options.statusWOAgent) qs.set('statusWOAgent', options.statusWOAgent);
      if (options.statusWOInstaller) qs.set('statusWOInstaller', options.statusWOInstaller);
      if (options.appointmentDate) qs.set('appointmentDate', options.appointmentDate);
      if (options.search) qs.set('search', options.search);
      if (options.includeArchived) qs.set('includeArchived', 'true');
      if (options.sortBy) qs.set('sortBy', options.sortBy);
      if (options.sortDir) qs.set('sortDir', options.sortDir);

      const { ok, status, json, networkError } = await fetchJsonSafe(
        `/api/work-orders/progressive?${qs.toString()}`,
        { headers: getAuthHeaders() },
        25_000,
        { maxRetries: 1 }
      );
      if (networkError) {
        return {
          success: false,
          tickets: [],
          total: 0,
          page: options.page || 1,
          limit: options.limit || 100,
          totalPages: 1,
          error: networkError
        };
      }
      if (!ok || !json?.success) {
        return {
          success: false,
          tickets: [],
          total: 0,
          page: options.page || 1,
          limit: options.limit || 100,
          totalPages: 1,
          httpStatus: status,
          error: json?.error?.message || json?.error || `Gagal memuat data WO (${status})`
        };
      }
      return {
        success: true,
        tickets: Array.isArray(json.tickets) ? json.tickets : [],
        total: Number(json.total || 0),
        page: Number(json.page || 1),
        limit: Number(json.limit || 100),
        totalPages: Number(json.totalPages || 1),
        serverTime: json.serverTime
      };
    } catch (err: any) {
      return {
        success: false,
        tickets: [],
        total: 0,
        page: options.page || 1,
        limit: options.limit || 100,
        totalPages: 1,
        error: err?.message || 'Koneksi jaringan bermasalah saat memuat Work Order.'
      };
    }
  }

  /**
   * UPLOAD ASSET: Uploads image/signature/document via /api/storage/adapter/upload (Supabase Storage + public.attachments)
   * with 401 refresh, timeout, HTML guard, bounded retry on transient network/5xx errors, and explicit failure reporting.
   */
  async uploadAssetToStorage(params: {
    fileName: string;
    fileData: string;
    mimeType: string;
    fileCategory: 'image_report' | 'wo_document' | 'chat_attachment' | 'user_profile';
    relatedWoNumber?: string;
    ticketId?: string;
    maxRetries?: number;
  }): Promise<{
    success: boolean;
    downloadUrl?: string;
    storagePath?: string;
    fileId?: string;
    error?: string;
    httpStatus?: number;
  }> {
    const maxRetries = Math.min(2, Math.max(0, params.maxRetries ?? 1));
    let lastError = 'Gagal mengunggah lampiran.';
    let lastStatus = 0;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const { ok, status, json, networkError } = await fetchJsonSafe(
        '/api/storage/adapter/upload',
        {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            fileName: params.fileName,
            fileData: params.fileData,
            mimeType: params.mimeType,
            fileCategory: params.fileCategory,
            relatedWoNumber: params.relatedWoNumber,
            ticketId: params.ticketId
          })
        },
        HEAVY_API_TIMEOUT_MS
      );

      lastStatus = status;
      if (ok && json?.success && json?.downloadUrl) {
        return {
          success: true,
          downloadUrl: json.downloadUrl,
          storagePath: json.metadata?.filePath,
          fileId: json.metadata?.fileId
        };
      }

      if (networkError) {
        lastError = networkError;
      } else {
        lastError =
          status === 401
            ? 'Sesi login telah berakhir. Silakan login kembali.'
            : json?.error?.message || json?.error || `Upload gagal (${status})`;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          return { success: false, error: lastError, httpStatus: status };
        }
      }

      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
      }
    }

    return { success: false, error: lastError, httpStatus: lastStatus || undefined };
  }

  /**
   * UPDATE: Partial update of a work order via Express Backend Proxy
   */
  async updateWorkOrder(id: string, updates: Partial<Ticket>, isSandbox = false): Promise<SupabaseResponse<Ticket>> {
    if (isSandbox || id.startsWith('migration_sandbox')) {
      const existing = SANDBOX_STORE.workOrders.get(id);
      if (!existing) {
        return {
          success: false,
          error: { code: 'PGRST116', isNotFound: true, message: `Work order ${id} tidak ditemukan.` }
        };
      }
      const updated: Ticket = {
        ...existing,
        ...updates,
        updatedAt: new Date().toISOString()
      };
      SANDBOX_STORE.workOrders.set(id, updated);
      return { success: true, data: updated };
    }

    const { ok, status, json, networkError } = await fetchJsonSafe(`/api/supabase/work-orders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(updates)
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'UPDATE', 'work_orders', 'Gagal memperbarui Work Order di Supabase')
      };
    }
    return json;
  }

  /**
   * SOFT DELETE: Mark work order as deleted (Restricted to Superadmin)
   */
  async deleteWorkOrder(id: string, reason?: string, deletedBy?: string, isSandbox = false): Promise<SupabaseResponse<Ticket>> {
    if (isSandbox || id.startsWith('migration_sandbox')) {
      const existing = SANDBOX_STORE.workOrders.get(id);
      if (!existing) {
        return {
          success: false,
          error: { code: 'PGRST116', isNotFound: true, message: `Work order ${id} tidak ditemukan.` }
        };
      }
      const deleted: Ticket = {
        ...existing,
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy: deletedBy || 'Tester',
        deletionReason: reason || 'Sandbox Soft Delete'
      };
      SANDBOX_STORE.workOrders.set(id, deleted);
      return { success: true, data: deleted };
    }

    const { ok, status, json, networkError } = await fetchJsonSafe(`/api/supabase/work-orders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      body: JSON.stringify({ reason, deletedBy })
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'DELETE', 'work_orders', 'Gagal menghapus Work Order di Supabase')
      };
    }
    return json;
  }

  /**
   * ARCHIVE: Move work order to archive via Express Backend Proxy
   */
  async archiveWorkOrder(id: string, archivedBy?: string, isSandbox = false): Promise<SupabaseResponse<Ticket>> {
    if (isSandbox || id.startsWith('migration_sandbox')) {
      const existing = SANDBOX_STORE.workOrders.get(id);
      if (!existing) {
        return {
          success: false,
          error: { code: 'PGRST116', isNotFound: true, message: `Work order ${id} tidak ditemukan.` }
        };
      }
      const archived: Ticket = {
        ...existing,
        isArchived: true,
        archivedAt: new Date().toISOString(),
        archivedBy: archivedBy || 'Tester'
      };
      SANDBOX_STORE.workOrders.set(id, archived);
      return { success: true, data: archived };
    }

    const { ok, status, json, networkError } = await fetchJsonSafe(`/api/supabase/work-orders/${encodeURIComponent(id)}/archive`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ archivedBy })
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'ARCHIVE', 'work_orders', 'Gagal mengarsipkan Work Order')
      };
    }
    return json;
  }

  /**
   * RESTORE: Restore an archived or soft-deleted work order via Express Backend Proxy
   */
  async restoreWorkOrder(id: string, restoredBy?: string, isSandbox = false): Promise<SupabaseResponse<Ticket>> {
    if (isSandbox || id.startsWith('migration_sandbox')) {
      const existing = SANDBOX_STORE.workOrders.get(id);
      if (!existing) {
        return {
          success: false,
          error: { code: 'PGRST116', isNotFound: true, message: `Work order ${id} tidak ditemukan.` }
        };
      }
      const restored: Ticket = {
        ...existing,
        isArchived: false,
        isDeleted: false,
        archivedAt: undefined,
        archivedBy: undefined,
        deletedAt: undefined,
        deletedBy: undefined,
        deletionReason: undefined,
        updatedAt: new Date().toISOString()
      };
      SANDBOX_STORE.workOrders.set(id, restored);
      return { success: true, data: restored };
    }

    const { ok, status, json, networkError } = await fetchJsonSafe(`/api/supabase/work-orders/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ restoredBy })
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'RESTORE', 'work_orders', 'Gagal memulihkan Work Order')
      };
    }
    return json;
  }

  /**
   * LIST SOFT-DELETED WORK ORDERS: Strictly Superadmin-authorized backend endpoint
   */
  async getDeletedWorkOrders(
    options: { search?: string; limit?: number } = {},
    isSandbox = false
  ): Promise<SupabaseResponse<Ticket[]>> {
    if (isSandbox) {
      const q = String(options.search || '').trim().toLowerCase();
      let list = Array.from(SANDBOX_STORE.workOrders.values()).filter(t => t.isDeleted === true);
      if (q) {
        list = list.filter(t =>
          String(t.woNumber || '').toLowerCase().includes(q) ||
          String(t.customerName || '').toLowerCase().includes(q) ||
          String(t.idCustomer || t.customerId || '').toLowerCase().includes(q) ||
          String(t.contactorName || t.contractorName || '').toLowerCase().includes(q) ||
          String(t.area || '').toLowerCase().includes(q) ||
          String(t.deletedBy || '').toLowerCase().includes(q)
        );
      }
      list.sort((a, b) => String(b.deletedAt || b.updatedAt || '').localeCompare(String(a.deletedAt || a.updatedAt || '')));
      return { success: true, data: list.slice(0, options.limit || 200) };
    }

    const qs = new URLSearchParams();
    if (options.search && options.search.trim()) qs.set('search', options.search.trim());
    if (options.limit) qs.set('limit', String(options.limit));
    const url = `/api/supabase/work-orders/deleted${qs.toString() ? `?${qs.toString()}` : ''}`;

    const { ok, status, json, networkError } = await fetchJsonSafe(url, {
      headers: getAuthHeaders()
    });
    if (networkError) {
      return {
        success: false,
        error: { code: 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal mengambil daftar WO terhapus')
      };
    }
    return json;
  }

  /**
   * BATCH WRITE / BULK IMPORT: Chunked persistence with accurate partial-failure reporting & HTTP verification
   */
  async batchCreateWorkOrders(
    tickets: Ticket[],
    batchId?: string,
    isSandbox = false,
    options?: { chunkSize?: number }
  ): Promise<SupabaseResponse<any>> {
    if (!Array.isArray(tickets) || tickets.length === 0) {
      return {
        success: true,
        data: {
          totalSubmitted: 0,
          imported: 0,
          skippedDuplicates: 0,
          invalidCount: 0,
          failedCount: 0,
          partialSuccess: false,
          importedWoNumbers: [],
          failedWoNumbers: [],
          duplicateInFileWoNumbers: [],
          duplicateExistingWoNumbers: [],
          invalidRows: [],
          failedErrors: []
        }
      };
    }

    if (isSandbox) {
      const summary = {
        totalSubmitted: tickets.length,
        imported: 0,
        skippedDuplicates: 0,
        invalidCount: 0,
        failedCount: 0,
        partialSuccess: false,
        importedWoNumbers: [] as string[],
        failedWoNumbers: [] as string[],
        duplicateInFile: [] as string[],
        duplicateExisting: [] as string[],
        duplicateInFileWoNumbers: [] as string[],
        duplicateExistingWoNumbers: [] as string[],
        invalidRows: [] as Array<{ index: number; reason: string; rawWo?: string }>,
        failedErrors: [] as string[]
      };

      const seenInBatch = new Set<string>();

      for (const t of tickets) {
        const norm = String(t.woNumber || '').trim().toUpperCase().replace(/\s+/g, '');
        if (!norm || norm.length < 3) {
          summary.invalidCount++;
          continue;
        }
        if (seenInBatch.has(norm)) {
          summary.skippedDuplicates++;
          summary.duplicateInFile.push(norm);
          summary.duplicateInFileWoNumbers.push(norm);
          continue;
        }
        seenInBatch.add(norm);

        const existsInStore = Array.from(SANDBOX_STORE.workOrders.values()).some(
          x => String(x.woNumber || '').trim().toUpperCase().replace(/\s+/g, '') === norm
        );

        if (existsInStore) {
          summary.skippedDuplicates++;
          summary.duplicateExisting.push(norm);
          summary.duplicateExistingWoNumbers.push(norm);
          continue;
        }

        const id = t.id || `migration_sandbox_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;
        SANDBOX_STORE.workOrders.set(id, { ...t, id, importBatchId: batchId || `sandbox_batch_${Date.now()}` });
        summary.importedWoNumbers.push(norm);
        summary.imported++;
      }

      return { success: true, data: summary };
    }

    const chunkSize = Math.max(10, Math.min(100, options?.chunkSize || 60));
    const aggregated = {
      totalSubmitted: tickets.length,
      imported: 0,
      skippedDuplicates: 0,
      invalidCount: 0,
      failedCount: 0,
      partialSuccess: false,
      importedWoNumbers: [] as string[],
      failedWoNumbers: [] as string[],
      duplicateInFileWoNumbers: [] as string[],
      duplicateExistingWoNumbers: [] as string[],
      invalidRows: [] as Array<{ index: number; reason: string; rawWo?: string }>,
      failedErrors: [] as string[]
    };
    let lastErrorPayload: SupabaseErrorPayload | undefined;

    for (let offset = 0; offset < tickets.length; offset += chunkSize) {
      const chunk = tickets.slice(offset, offset + chunkSize);
      const chunkLabel = `Chunk ${Math.floor(offset / chunkSize) + 1}`;
      const chunkWoList = chunk.map(c => String(c?.woNumber || c?.workOrderNumber || '').trim().toUpperCase()).filter(Boolean);

      const { ok, status, json, networkError } = await fetchJsonSafe(
        '/api/supabase/work-orders/bulk-import',
        {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ tickets: chunk, batchId })
        },
        28_000
      );

      if (networkError) {
        aggregated.failedCount += chunk.length;
        aggregated.failedWoNumbers.push(...chunkWoList);
        aggregated.failedErrors.push(`${chunkLabel}: ${networkError}`);
        lastErrorPayload = { code: 'NETWORK_ERROR', message: networkError };
        continue;
      }

      const d = json?.data;
      if (d && typeof d === 'object') {
        aggregated.imported += Number(d.imported || 0);
        aggregated.skippedDuplicates += Number(d.skippedDuplicates || 0);
        aggregated.invalidCount += Number(d.invalidCount || 0);
        aggregated.failedCount += Number(d.failedCount || 0);
        if (Array.isArray(d.importedWoNumbers)) {
          aggregated.importedWoNumbers.push(...d.importedWoNumbers);
        }
        if (Array.isArray(d.failedWoNumbers)) {
          aggregated.failedWoNumbers.push(...d.failedWoNumbers);
        }
        if (Array.isArray(d.duplicateInFileWoNumbers)) {
          aggregated.duplicateInFileWoNumbers.push(...d.duplicateInFileWoNumbers);
        }
        if (Array.isArray(d.duplicateExistingWoNumbers)) {
          aggregated.duplicateExistingWoNumbers.push(...d.duplicateExistingWoNumbers);
        }
        if (Array.isArray(d.invalidRows)) {
          aggregated.invalidRows.push(
            ...d.invalidRows.map((ir: any) => ({ ...ir, index: offset + Number(ir.index || 0) }))
          );
        }
        if (Array.isArray(d.failedErrors)) {
          aggregated.failedErrors.push(...d.failedErrors);
        }
      }

      if (!ok || !json || json.success !== true) {
        const errPayload = normalizeProxyError(status, json, 'BULK_IMPORT', 'work_orders', `${chunkLabel} gagal disimpan ke database`);
        lastErrorPayload = errPayload;
        // If backend failed without structured per-row breakdown (e.g., 502/503/504/401/403), count whole chunk as failed
        if (!d || (Number(d.failedCount || 0) === 0 && Number(d.imported || 0) === 0 && Number(d.invalidCount || 0) === 0 && Number(d.skippedDuplicates || 0) === 0)) {
          aggregated.failedCount += chunk.length;
          aggregated.failedWoNumbers.push(...chunkWoList);
          aggregated.failedErrors.push(`${chunkLabel}: ${errPayload.message}`);
        }
      }
    }

    const totalInvalidOrFailed = aggregated.failedCount + (aggregated.invalidCount > 0 && aggregated.imported === 0 && aggregated.skippedDuplicates === 0 ? aggregated.invalidCount : 0);
    const hasErrors = aggregated.failedCount > 0 || aggregated.failedErrors.length > 0 || (aggregated.invalidCount > 0 && aggregated.imported === 0 && aggregated.skippedDuplicates === 0);
    aggregated.partialSuccess = aggregated.imported > 0 && (aggregated.failedCount > 0 || aggregated.failedErrors.length > 0);

    return {
      success: !hasErrors && totalInvalidOrFailed === 0,
      partialSuccess: aggregated.partialSuccess,
      data: aggregated,
      ...(hasErrors
        ? {
            error: lastErrorPayload || {
              code: aggregated.partialSuccess ? 'PARTIAL_IMPORT_FAILURE' : 'BULK_IMPORT_FAILED',
              message: aggregated.failedErrors[0] || aggregated.invalidRows[0]?.reason || `${aggregated.failedCount} Work Order gagal disimpan.`
            }
          }
        : {})
    };
  }

  // ---------------------------------------------------------------------------
  // USER MANAGEMENT VIA EXPRESS BACKEND PROXY
  // ---------------------------------------------------------------------------

  async getUsers(includeDeleted = false): Promise<SupabaseResponse<User[]>> {
    const { ok, status, json, networkError } = await fetchJsonSafe(`/api/supabase/users?includeDeleted=${includeDeleted}`, {
      headers: getAuthHeaders()
    });
    if (networkError) {
      return { success: false, error: { code: 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return { success: false, error: normalizeProxyError(status, json, 'SELECT', 'users', 'Gagal memuat pengguna') };
    }
    return json;
  }

  private async runProxyRequest<T = any>(
    url: string,
    init: RequestInit,
    operation: string,
    table: string,
    fallbackMessage: string,
    timeoutMs: number = DEFAULT_API_TIMEOUT_MS
  ): Promise<SupabaseResponse<T>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(url, init, timeoutMs);
    if (networkError) {
      return {
        success: false,
        error: {
          code: networkCode || 'NETWORK_ERROR',
          message: networkError,
          table,
          operation
        }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, operation, table, fallbackMessage)
      };
    }
    return json;
  }

  async getUserById(id: string): Promise<SupabaseResponse<User | null>> {
    return this.runProxyRequest(`/api/supabase/users/${encodeURIComponent(id)}`, {}, 'SELECT', 'users', 'Gagal memuat detail pengguna');
  }

  async createUser(user: Partial<User>): Promise<SupabaseResponse<User>> {
    return this.runProxyRequest('/api/supabase/users', { method: 'POST', body: JSON.stringify(user) }, 'INSERT', 'users', 'Gagal membuat pengguna');
  }

  async updateUser(id: string, updates: Partial<User>): Promise<SupabaseResponse<User>> {
    return this.runProxyRequest(`/api/supabase/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(updates) }, 'UPDATE', 'users', 'Gagal memperbarui pengguna');
  }

  async deleteUser(id: string, reason: string): Promise<SupabaseResponse<any>> {
    return this.runProxyRequest(`/api/supabase/users/${encodeURIComponent(id)}`, { method: 'DELETE', body: JSON.stringify({ reason }) }, 'DELETE', 'users', 'Gagal menghapus pengguna');
  }

  async resetUserPassword(id: string): Promise<SupabaseResponse<any>> {
    return this.runProxyRequest(`/api/supabase/users/${encodeURIComponent(id)}/reset-password`, { method: 'POST' }, 'RESET_PASSWORD', 'users', 'Gagal reset password pengguna');
  }

  // ---------------------------------------------------------------------------
  // CONTRACTORS & COVERAGE AREAS VIA EXPRESS BACKEND PROXY
  // ---------------------------------------------------------------------------

  async getContractors(): Promise<SupabaseResponse<Contractor[]>> {
    return this.runProxyRequest('/api/supabase/contractors', {}, 'SELECT', 'contractors', 'Gagal memuat kontraktor');
  }

  async createContractor(contractor: Partial<Contractor>): Promise<SupabaseResponse<Contractor>> {
    return this.runProxyRequest('/api/supabase/contractors', { method: 'POST', body: JSON.stringify(contractor) }, 'INSERT', 'contractors', 'Gagal menyimpan kontraktor');
  }

  async updateContractor(id: string, updates: Partial<Contractor>): Promise<SupabaseResponse<Contractor>> {
    return this.runProxyRequest(`/api/supabase/contractors/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(updates) }, 'UPDATE', 'contractors', 'Gagal memperbarui kontraktor');
  }

  async deleteContractor(id: string): Promise<SupabaseResponse<boolean>> {
    return this.runProxyRequest(`/api/supabase/contractors/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'DELETE', 'contractors', 'Gagal menghapus kontraktor');
  }

  async getCoverageAreas(): Promise<SupabaseResponse<CoverageArea[]>> {
    return this.runProxyRequest('/api/supabase/coverage-areas', {}, 'SELECT', 'coverage_areas', 'Gagal memuat area coverage');
  }

  async createCoverageArea(area: Partial<CoverageArea>): Promise<SupabaseResponse<CoverageArea>> {
    return this.runProxyRequest('/api/supabase/coverage-areas', { method: 'POST', body: JSON.stringify(area) }, 'INSERT', 'coverage_areas', 'Gagal menyimpan area coverage');
  }

  async updateCoverageArea(id: string, updates: Partial<CoverageArea>): Promise<SupabaseResponse<CoverageArea>> {
    return this.runProxyRequest(`/api/supabase/coverage-areas/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(updates) }, 'UPDATE', 'coverage_areas', 'Gagal memperbarui area coverage');
  }

  async deleteCoverageArea(id: string): Promise<SupabaseResponse<boolean>> {
    return this.runProxyRequest(`/api/supabase/coverage-areas/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'DELETE', 'coverage_areas', 'Gagal menghapus area coverage');
  }

  async getWaTemplates(): Promise<SupabaseResponse<any[]>> {
    return this.runProxyRequest('/api/supabase/wa-templates', {}, 'SELECT', 'wa_templates', 'Gagal memuat template WhatsApp');
  }

  async saveWaTemplate(template: any): Promise<SupabaseResponse<any>> {
    return this.runProxyRequest('/api/supabase/wa-templates', { method: 'POST', body: JSON.stringify(template) }, 'UPSERT', 'wa_templates', 'Gagal menyimpan template WhatsApp');
  }

  async deleteWaTemplate(id: string): Promise<SupabaseResponse<boolean>> {
    return this.runProxyRequest(`/api/supabase/wa-templates/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'DELETE', 'wa_templates', 'Gagal menghapus template WhatsApp');
  }

  // ---------------------------------------------------------------------------
  // APP CONFIGURATION & AUDIT LOGS VIA EXPRESS BACKEND PROXY
  // ---------------------------------------------------------------------------

  async getAppSetting(key: string): Promise<SupabaseResponse<any>> {
    return this.runProxyRequest(`/api/supabase/settings/${encodeURIComponent(key)}`, {}, 'SELECT', 'app_settings', `Gagal memuat pengaturan "${key}"`);
  }

  async saveAppSetting(key: string, value: any, description?: string): Promise<SupabaseResponse<boolean>> {
    return this.runProxyRequest(
      `/api/supabase/settings/${encodeURIComponent(key)}`,
      { method: 'POST', body: JSON.stringify({ value, description }) },
      'UPSERT',
      'app_settings',
      `Gagal menyimpan pengaturan "${key}"`
    );
  }

  async getAuditLogs(limit = 100): Promise<SupabaseResponse<AuditLog[]>> {
    return this.runProxyRequest(`/api/supabase/audit-logs?limit=${limit}`, {}, 'SELECT', 'audit_logs', 'Gagal memuat audit log');
  }

  async markTicketMessagesDelivered(
    ticketId: string
  ): Promise<SupabaseResponse<{ updatedIds?: string[]; deliveredAt?: string }>> {
    return this.runProxyRequest(
      `/api/tickets/${encodeURIComponent(ticketId)}/messages/delivered`,
      { method: 'POST', headers: getAuthHeaders() },
      'UPDATE',
      'ticket_messages',
      'Gagal menandai pesan sudah diterima',
      15_000
    );
  }

  async markTicketMessagesRead(
    ticketId: string
  ): Promise<SupabaseResponse<{ updatedIds?: string[]; readAt?: string }>> {
    return this.runProxyRequest(
      `/api/tickets/${encodeURIComponent(ticketId)}/messages/read`,
      { method: 'POST', headers: getAuthHeaders() },
      'UPDATE',
      'ticket_messages',
      'Gagal menandai pesan sudah dibaca',
      15_000
    );
  }

  async getLiveChatUnreadSummary(): Promise<{
    success: boolean;
    totalUnreadMessages?: number;
    unreadTicketsCount?: number;
    unreadByTicket?: Record<string, number>;
    error?: any;
  }> {
    const { ok, status, json, networkError } = await fetchJsonSafe(
      '/api/livechat/unread-summary',
      { headers: getAuthHeaders(), cache: 'no-store' },
      15_000
    );
    if (networkError) {
      return { success: false, error: { code: 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'ticket_messages', 'Gagal memuat ringkasan unread')
      };
    }
    return json;
  }

  // ---------------------------------------------------------------------------
  // TRACKED CHUNKED SOFT DELETE & IMPORT PURGE OPERATIONS (ZERO-TIMEOUT)
  // ---------------------------------------------------------------------------

  async startImportPurgeOperation(payload: {
    importDate: string;
    reason: string;
    operationId?: string;
    chunkSize?: number;
  }): Promise<{
    success: boolean;
    reused?: boolean;
    operation?: SoftDeleteOperationState;
    code?: string;
    error?: string;
    timedOut?: boolean;
  }> {
    const { ok, status, json, networkError, networkCode, timedOut } = await fetchJsonSafe(
      '/api/tickets/import-purge/start',
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      },
      HEAVY_API_TIMEOUT_MS
    );
    if (networkError) {
      return { success: false, timedOut, code: networkCode || 'NETWORK_ERROR', error: networkError };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        code: json?.code || `HTTP_${status}`,
        error: json?.error || json?.message || `Gagal memulai penghapusan data import (${status})`
      };
    }
    return {
      success: true,
      reused: Boolean(json.reused),
      operation: json.operation
    };
  }

  async startBulkSoftDeleteOperation(payload: {
    ticketIds: string[];
    reason: string;
    operationId?: string;
    chunkSize?: number;
  }): Promise<{
    success: boolean;
    reused?: boolean;
    operation?: SoftDeleteOperationState;
    code?: string;
    error?: string;
    timedOut?: boolean;
  }> {
    const { ok, status, json, networkError, networkCode, timedOut } = await fetchJsonSafe(
      '/api/tickets/bulk-delete/start',
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      },
      HEAVY_API_TIMEOUT_MS
    );
    if (networkError) {
      return { success: false, timedOut, code: networkCode || 'NETWORK_ERROR', error: networkError };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        code: json?.code || `HTTP_${status}`,
        error: json?.error || json?.message || `Gagal memulai penghapusan massal Work Order (${status})`
      };
    }
    return {
      success: true,
      reused: Boolean(json.reused),
      operation: json.operation
    };
  }

  async stepSoftDeleteOperation(
    operationId: string,
    chunkSize = 80
  ): Promise<{
    success: boolean;
    inProgress?: boolean;
    operation?: SoftDeleteOperationState;
    code?: string;
    error?: string;
    timedOut?: boolean;
    isNetworkError?: boolean;
  }> {
    const { ok, status, json, networkError, networkCode, timedOut } = await fetchJsonSafe(
      '/api/tickets/soft-delete-op/step',
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ operationId, chunkSize })
      },
      HEAVY_API_TIMEOUT_MS
    );
    if (networkError) {
      return {
        success: false,
        timedOut,
        isNetworkError: true,
        code: networkCode || 'NETWORK_ERROR',
        error: networkError
      };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        operation: json?.operation,
        code: json?.code || `HTTP_${status}`,
        error: json?.error || json?.message || `Gagal memproses batch penghapusan (${status})`
      };
    }
    return {
      success: true,
      inProgress: Boolean(json.inProgress),
      operation: json.operation
    };
  }

  async getSoftDeleteOperationStatus(operationId: string): Promise<{
    success: boolean;
    operation?: SoftDeleteOperationState;
    code?: string;
    error?: string;
  }> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/tickets/soft-delete-op/${encodeURIComponent(operationId)}`,
      { headers: getAuthHeaders() },
      15_000,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, code: networkCode || 'NETWORK_ERROR', error: networkError };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        code: json?.code || `HTTP_${status}`,
        error: json?.error || `Operasi penghapusan tidak ditemukan (${status})`
      };
    }
    return { success: true, operation: json.operation };
  }

  async getActiveSoftDeleteOperations(): Promise<{
    success: boolean;
    operations: SoftDeleteOperationState[];
    error?: string;
  }> {
    const { ok, status, json, networkError } = await fetchJsonSafe(
      '/api/tickets/soft-delete-op/active',
      { headers: getAuthHeaders() },
      15_000,
      { maxRetries: 1 }
    );
    if (networkError || !ok || !json?.success) {
      return {
        success: false,
        operations: [],
        error: networkError || json?.error || `Gagal memuat operasi aktif (${status})`
      };
    }
    return {
      success: true,
      operations: Array.isArray(json.operations) ? json.operations : []
    };
  }

  // ---------------------------------------------------------------------------
  // WO LIFECYCLE: KPI SUMMARY, DISPATCH APPROVAL / REVISION, PROGRESS HISTORY
  // ---------------------------------------------------------------------------

  async fetchDashboardKpiSummary(
    params?: {
      date?: string;
      contractor?: string;
      area?: string;
    },
    options?: { signal?: AbortSignal }
  ): Promise<SupabaseResponse<WOKpiSummary> & { aborted?: boolean }> {
    const search = new URLSearchParams();
    if (params?.date) search.set('date', params.date);
    if (params?.contractor) search.set('contractor', params.contractor);
    if (params?.area) search.set('area', params.area);
    const qs = search.toString();
    const { ok, status, json, networkError, networkCode, cancelled } = await fetchJsonSafe(
      `/api/dashboard/kpi-summary${qs ? `?${qs}` : ''}`,
      { signal: options?.signal, headers: { 'Cache-Control': 'no-cache' } },
      DEFAULT_API_TIMEOUT_MS
    );
    if (cancelled) {
      return { success: false, aborted: true };
    }
    if (networkError) {
      return {
        success: false,
        error: { code: networkCode || 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal memuat ringkasan KPI dashboard')
      };
    }
    return { success: true, data: json.summary || json.data };
  }

  async fetchDashboardKpiDrilldown(
    params: import('../types/index.ts').WOKpiDrilldownParams,
    options?: { signal?: AbortSignal }
  ): Promise<SupabaseResponse<import('../types/index.ts').WOKpiDrilldownResult> & { aborted?: boolean }> {
    const search = new URLSearchParams();
    search.set('filterKey', params.filterKey);
    if (params.date) search.set('date', params.date);
    if (params.contractor && params.contractor !== 'ALL') search.set('contractor', params.contractor);
    if (params.area && params.area !== 'ALL') search.set('area', params.area);
    if (params.installerName) search.set('installerName', params.installerName);
    if (params.search && params.search.trim()) search.set('search', params.search.trim());
    if (params.sortBy) search.set('sortBy', params.sortBy);
    if (params.sortDir) search.set('sortDir', params.sortDir);
    if (typeof params.page === 'number' && params.page > 0) search.set('page', String(params.page));
    if (params.limit !== undefined) search.set('limit', String(params.limit));

    const { ok, status, json, networkError, networkCode, cancelled } = await fetchJsonSafe(
      `/api/work-orders/kpi-drilldown?${search.toString()}`,
      {
        signal: options?.signal,
        headers: {
          'Cache-Control': 'no-cache'
        }
      },
      DEFAULT_API_TIMEOUT_MS
    );

    if (cancelled) {
      return { success: false, aborted: true };
    }
    if (networkError) {
      return {
        success: false,
        error: { code: networkCode || 'NETWORK_ERROR', message: networkError }
      };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(
          status,
          json,
          'SELECT',
          'work_orders',
          'Gagal memuat daftar Work Order KPI dari Supabase'
        )
      };
    }

    return {
      success: true,
      data: {
        tickets: Array.isArray(json.tickets) ? json.tickets : [],
        total: Number(json.total || 0),
        totalUnfiltered: Number(json.totalUnfiltered ?? json.total ?? 0),
        page: Number(json.page || 1),
        limit: json.limit === 'ALL' ? 'ALL' : Number(json.limit || 25),
        totalPages: Number(json.totalPages || 1),
        filterKey: json.filterKey || params.filterKey,
        dateWIB: json.dateWIB || params.date || '',
        contractorFilter: json.contractorFilter || params.contractor || 'ALL',
        areaFilter: json.areaFilter || params.area || 'ALL',
        installerName: json.installerName,
        scopeRole: json.scopeRole || '',
        dataCompleteness: json.dataCompleteness === 'INCOMPLETE' ? 'INCOMPLETE' : 'COMPLETE',
        serverTime: json.serverTime
      }
    };
  }

  async verifyWorkOrderReport(
    ticketId: string,
    remarks: string
  ): Promise<SupabaseResponse<Ticket> & { historyEntryId?: string }> {
    const check = validateMandatoryRemarks(remarks);
    if (!check.valid) {
      return {
        success: false,
        error: { code: 'MANDATORY_REMARKS_REQUIRED', message: check.error || 'Remarks wajib diisi.' }
      };
    }
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/${encodeURIComponent(ticketId)}/verify-report`,
      {
        method: 'POST',
        body: JSON.stringify({ remarks: check.trimmed })
      },
      25_000
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'VERIFY', 'work_orders', 'Gagal memverifikasi laporan WO')
      };
    }
    return { success: true, data: json.ticket || json.data, historyEntryId: json.historyEntryId };
  }

  async startBulkOperationJob(payload: {
    jobType: BulkOperationJobType;
    ticketIds: string[];
    remarks?: string;
    woAgentStatus?: 'Done' | 'Pending' | 'Reschedule' | 'Cancel';
    remarksAgent?: string;
    newInstallerName?: string;
    newInstallerId?: string;
    reason?: string;
    leaveOverride?: boolean;
    leaveOverrideReason?: string;
    chunkSize?: number;
    idempotencyKey?: string;
  }): Promise<SupabaseResponse<{ job: BulkOperationJobRecord; reused?: boolean }>> {
    const cleanIds = Array.from(new Set((payload.ticketIds || []).map(id => String(id || '').trim()).filter(Boolean)));
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      '/api/work-orders/bulk-operations/start',
      {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          ticketIds: cleanIds
        })
      },
      25_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'INSERT', 'bulk_operation_jobs', 'Gagal memulai operasi bulk')
      };
    }
    return { success: true, data: { job: json.job as BulkOperationJobRecord, reused: Boolean(json.reused) } };
  }

  async stepBulkOperationJob(
    jobId: string
  ): Promise<
    SupabaseResponse<{
      job: BulkOperationJobRecord;
      inProgress: boolean;
      updatedTickets: Ticket[];
      errors: Array<{ ticketId: string; code: string; error: string }>;
    }> & { isTimeoutOrGateway?: boolean; httpStatus?: number }
  > {
    const { ok, status, json, networkError, networkCode, timedOut } = await fetchJsonSafe(
      `/api/work-orders/bulk-operations/${encodeURIComponent(jobId)}/step`,
      {
        method: 'POST',
        body: JSON.stringify({})
      },
      28_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError || status === 504 || status === 502 || status === 503) {
      return {
        success: false,
        isTimeoutOrGateway: Boolean(timedOut || status === 504 || status === 502 || status === 503 || networkError),
        httpStatus: status,
        error: networkError
          ? { code: timedOut ? 'REQUEST_TIMEOUT' : networkCode || 'NETWORK_ERROR', message: networkError, httpStatus: status }
          : normalizeProxyError(status, json, 'UPDATE', 'bulk_operation_jobs', `Koneksi batch terputus (HTTP ${status})`)
      };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        httpStatus: status,
        error: normalizeProxyError(status, json, 'UPDATE', 'bulk_operation_jobs', 'Gagal memproses batch operasi bulk')
      };
    }
    return {
      success: true,
      data: {
        job: json.job as BulkOperationJobRecord,
        inProgress: Boolean(json.inProgress),
        updatedTickets: Array.isArray(json.updatedTickets) ? json.updatedTickets : [],
        errors: Array.isArray(json.errors) ? json.errors : []
      }
    };
  }

  async getBulkOperationJobStatus(
    jobId: string
  ): Promise<SupabaseResponse<{ job: BulkOperationJobRecord; items: BulkOperationItemSummary[] }>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/bulk-operations/${encodeURIComponent(jobId)}`,
      {},
      15_000,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'bulk_operation_jobs', 'Gagal membaca status operasi bulk')
      };
    }
    return {
      success: true,
      data: {
        job: json.job as BulkOperationJobRecord,
        items: Array.isArray(json.items) ? json.items : []
      }
    };
  }

  async fetchBulkOperationJobItems(
    jobId: string,
    options?: { filter?: 'all' | 'succeeded' | 'failed' | 'ineligible'; limit?: number; offset?: number }
  ): Promise<
    SupabaseResponse<{
      items: BulkOperationItemSummary[];
      total: number;
      hasMore: boolean;
    }>
  > {
    const qs = new URLSearchParams();
    if (options?.filter) qs.set('filter', options.filter);
    if (options?.limit) qs.set('limit', String(options.limit));
    if (typeof options?.offset === 'number') qs.set('offset', String(options.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/bulk-operations/${encodeURIComponent(jobId)}/items${suffix}`,
      {},
      15_000,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'bulk_operation_items', 'Gagal memuat detail item operasi bulk')
      };
    }
    return {
      success: true,
      data: {
        items: Array.isArray(json.items) ? json.items : [],
        total: Number(json.total || 0),
        hasMore: Boolean(json.hasMore)
      }
    };
  }

  async listActiveBulkOperationJobs(onlyActive: boolean = true): Promise<SupabaseResponse<BulkOperationJobRecord[]>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/bulk-operations/active?onlyActive=${onlyActive ? 'true' : 'false'}`,
      {},
      15_000,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'bulk_operation_jobs', 'Gagal memuat daftar pekerjaan bulk')
      };
    }
    return { success: true, data: Array.isArray(json.jobs) ? json.jobs : [] };
  }

  async retryFailedBulkOperationJob(jobId: string): Promise<SupabaseResponse<{ job: BulkOperationJobRecord; retriedCount: number }>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/bulk-operations/${encodeURIComponent(jobId)}/retry-failed`,
      { method: 'POST', body: JSON.stringify({}) },
      20_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'UPDATE', 'bulk_operation_jobs', 'Gagal mengulang item yang gagal')
      };
    }
    return {
      success: true,
      data: { job: json.job as BulkOperationJobRecord, retriedCount: Number(json.retriedCount || 0) }
    };
  }

  private async runChunkedBulkReportJob(
    startPayload: Parameters<SupabaseRepository['startBulkOperationJob']>[0],
    operationName: string
  ): Promise<
    SupabaseResponse<Ticket[]> & {
      succeededCount?: number;
      failedCount?: number;
      errors?: Array<{ ticketId: string; error: string; code: string }>;
      job?: BulkOperationJobRecord;
    }
  > {
    const startRes = await this.startBulkOperationJob(startPayload);
    if (!startRes.success || !startRes.data?.job) {
      return {
        success: false,
        succeededCount: 0,
        failedCount: startPayload.ticketIds.length,
        error: startRes.error
      };
    }

    let latestJob = startRes.data.job;
    const updatedMap = new Map<string, Ticket>();
    const errorMap = new Map<string, { ticketId: string; error: string; code: string }>();
    let loops = 0;
    let consecutiveGatewayErrors = 0;

    while ((latestJob.status === 'queued' || latestJob.status === 'processing') && loops < 400) {
      loops++;
      const stepRes = await this.stepBulkOperationJob(latestJob.id);
      if (stepRes.success && stepRes.data) {
        consecutiveGatewayErrors = 0;
        latestJob = stepRes.data.job;
        for (const t of stepRes.data.updatedTickets) {
          if (t?.id) updatedMap.set(t.id, t);
        }
        for (const e of stepRes.data.errors) {
          if (e?.ticketId) errorMap.set(e.ticketId, e);
        }
        if (!stepRes.data.inProgress) break;
        continue;
      }

      if (stepRes.isTimeoutOrGateway) {
        // Reconcile persisted job checkpoint with exponential backoff + jitter before stepping again
        let reconciled: BulkOperationJobRecord | null = null;
        for (let poll = 0; poll < 3; poll++) {
          const delayMs = Math.min(8000, 900 * Math.pow(2, poll)) + Math.floor(Math.random() * 350);
          await new Promise(resolve => setTimeout(resolve, delayMs));
          const stRes = await this.getBulkOperationJobStatus(latestJob.id);
          if (stRes.success && stRes.data?.job) {
            reconciled = stRes.data.job;
            for (const it of stRes.data.items || []) {
              if (it.status === 'failed' && it.error) {
                errorMap.set(it.ticketId, {
                  ticketId: it.ticketId,
                  code: it.code || 'BATCH_ITEM_ERROR',
                  error: it.error
                });
              }
            }
            break;
          }
        }
        if (reconciled) {
          latestJob = reconciled;
          if (!['queued', 'processing'].includes(latestJob.status)) break;
          consecutiveGatewayErrors++;
          if (consecutiveGatewayErrors < 4) continue;
        }
        return {
          success: updatedMap.size > 0 && latestJob.failedItems === 0,
          partialSuccess: updatedMap.size > 0,
          data: Array.from(updatedMap.values()),
          succeededCount: latestJob.succeededItems,
          failedCount: latestJob.failedItems,
          errors: Array.from(errorMap.values()),
          job: latestJob,
          error: stepRes.error || { code: 'REQUEST_TIMEOUT', message: `${operationName} terputus sementara di batch ke-${latestJob.completedBatches}.` }
        };
      }

      if (stepRes.httpStatus === 409) {
        const delayMs = 800 + Math.floor(Math.random() * 400);
        await new Promise(resolve => setTimeout(resolve, delayMs));
        const stRes = await this.getBulkOperationJobStatus(latestJob.id);
        if (stRes.success && stRes.data?.job) {
          latestJob = stRes.data.job;
          continue;
        }
      }

      return {
        success: false,
        data: Array.from(updatedMap.values()),
        succeededCount: latestJob.succeededItems,
        failedCount: latestJob.failedItems,
        errors: Array.from(errorMap.values()),
        job: latestJob,
        error: stepRes.error
      };
    }

    // Reconcile final failed items from persistent job if any failed items weren't collected in memory (e.g. recovered 504 batch)
    if (latestJob.failedItems > errorMap.size) {
      const failedItemsRes = await this.fetchBulkOperationJobItems(latestJob.id, { filter: 'failed', limit: 200 });
      if (failedItemsRes.success && failedItemsRes.data?.items) {
        for (const it of failedItemsRes.data.items) {
          if (it.status === 'failed' && !errorMap.has(it.ticketId)) {
            errorMap.set(it.ticketId, {
              ticketId: it.ticketId,
              code: it.code || 'BATCH_ITEM_ERROR',
              error: it.error || 'Gagal memproses Work Order.'
            });
          }
        }
      }
    }

    const updatedTickets = Array.from(updatedMap.values());
    const errors = Array.from(errorMap.values());
    return {
      success: latestJob.failedItems === 0 && latestJob.succeededItems > 0,
      partialSuccess: latestJob.failedItems > 0 && latestJob.succeededItems > 0,
      data: updatedTickets,
      succeededCount: latestJob.succeededItems,
      failedCount: latestJob.failedItems,
      errors,
      job: latestJob
    };
  }

  async bulkVerifyWorkOrderReports(
    ticketIds: string[],
    remarks: string
  ): Promise<
    SupabaseResponse<Ticket[]> & {
      succeededCount?: number;
      failedCount?: number;
      errors?: Array<{ ticketId: string; error: string; code: string }>;
    }
  > {
    const check = validateMandatoryRemarks(remarks);
    if (!check.valid) {
      return {
        success: false,
        error: { code: 'MANDATORY_REMARKS_REQUIRED', message: check.error || 'Remarks wajib diisi.' }
      };
    }
    const cleanIds = Array.from(new Set((ticketIds || []).map(id => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length > 20) {
      return this.runChunkedBulkReportJob(
        {
          jobType: 'bulk_verify',
          ticketIds: cleanIds,
          remarks: check.trimmed,
          chunkSize: 16,
          idempotencyKey: `bverify_${cleanIds.length}_${Date.now().toString(36)}`
        },
        'Bulk Verifikasi WO'
      );
    }

    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/bulk-verify-report`,
      {
        method: 'POST',
        body: JSON.stringify({ ticketIds: cleanIds, remarks: check.trimmed })
      },
      HEAVY_API_TIMEOUT_MS
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    const updatedTickets = Array.isArray(json?.updatedTickets) ? json.updatedTickets : [];
    if (!ok && updatedTickets.length === 0) {
      return {
        success: false,
        succeededCount: 0,
        failedCount: json?.failedCount ?? cleanIds.length,
        errors: json?.errors,
        error: normalizeProxyError(status, json, 'BULK_VERIFY', 'work_orders', 'Gagal memverifikasi WO secara massal')
      };
    }
    return {
      success: Boolean(json?.success),
      partialSuccess: status === 207 || (updatedTickets.length > 0 && (json?.failedCount || 0) > 0),
      data: updatedTickets,
      succeededCount: json?.succeededCount ?? updatedTickets.length,
      failedCount: json?.failedCount ?? 0,
      errors: json?.errors
    };
  }

  async bulkApproveWorkOrderReports(
    ticketIds: string[],
    remarks: string,
    options?: {
      woAgentStatus?: 'Done' | 'Pending' | 'Reschedule' | 'Cancel';
      remarksAgent?: string;
    }
  ): Promise<
    SupabaseResponse<Ticket[]> & {
      succeededCount?: number;
      failedCount?: number;
      errors?: Array<{ ticketId: string; error: string; code: string }>;
    }
  > {
    const check = validateMandatoryRemarks(remarks);
    if (!check.valid) {
      return {
        success: false,
        error: { code: 'MANDATORY_REMARKS_REQUIRED', message: check.error || 'Remarks wajib diisi.' }
      };
    }
    const cleanIds = Array.from(new Set((ticketIds || []).map(id => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length > 20) {
      return this.runChunkedBulkReportJob(
        {
          jobType: 'bulk_approve',
          ticketIds: cleanIds,
          remarks: check.trimmed,
          woAgentStatus: options?.woAgentStatus,
          remarksAgent: options?.remarksAgent,
          chunkSize: 16,
          idempotencyKey: `bapprove_${cleanIds.length}_${Date.now().toString(36)}`
        },
        'Bulk Approval WO'
      );
    }

    const payload: Record<string, any> = {
      ticketIds: cleanIds,
      remarks: check.trimmed,
      notes: check.trimmed
    };
    if (options?.woAgentStatus) {
      payload.woAgentStatus = options.woAgentStatus;
      payload.statusWOAgent = options.woAgentStatus;
    }
    if (options?.remarksAgent !== undefined) {
      payload.remarksAgent = options.remarksAgent.trim();
    }
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/bulk-approve-report`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      HEAVY_API_TIMEOUT_MS
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    const updatedTickets = Array.isArray(json?.updatedTickets) ? json.updatedTickets : [];
    if (!ok && updatedTickets.length === 0) {
      return {
        success: false,
        succeededCount: 0,
        failedCount: json?.failedCount ?? cleanIds.length,
        errors: json?.errors,
        error: normalizeProxyError(status, json, 'BULK_APPROVE', 'work_orders', 'Gagal menyetujui WO secara massal')
      };
    }
    return {
      success: Boolean(json?.success),
      partialSuccess: status === 207 || (updatedTickets.length > 0 && (json?.failedCount || 0) > 0),
      data: updatedTickets,
      succeededCount: json?.succeededCount ?? updatedTickets.length,
      failedCount: json?.failedCount ?? 0,
      errors: json?.errors
    };
  }

  async approveWorkOrderReport(
    ticketId: string,
    notes: string,
    options?: {
      woAgentStatus?: 'Done' | 'Pending' | 'Reschedule' | 'Cancel';
      remarksAgent?: string;
      remarksSource?: string;
      referencedHistoryId?: string;
      reusedExistingRemarks?: boolean;
    }
  ): Promise<SupabaseResponse<Ticket> & { historyEntryId?: string }> {
    const check = validateMandatoryRemarks(notes);
    if (!check.valid) {
      return {
        success: false,
        error: { code: 'MANDATORY_REMARKS_REQUIRED', message: check.error || 'Remarks wajib diisi.' }
      };
    }
    const payload: Record<string, any> = {
      remarks: check.trimmed,
      notes: check.trimmed
    };
    if (options?.woAgentStatus) {
      payload.woAgentStatus = options.woAgentStatus;
      payload.statusWOAgent = options.woAgentStatus;
    }
    if (options?.remarksAgent !== undefined) {
      payload.remarksAgent = options.remarksAgent.trim();
    }
    if (options?.remarksSource) {
      payload.remarksSource = options.remarksSource;
    }
    if (options?.referencedHistoryId) {
      payload.referencedHistoryId = options.referencedHistoryId;
    }
    if (options?.reusedExistingRemarks !== undefined) {
      payload.reusedExistingRemarks = options.reusedExistingRemarks;
    }
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/${encodeURIComponent(ticketId)}/approve-report`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      25_000
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'APPROVE', 'work_orders', 'Gagal menyetujui laporan WO')
      };
    }
    return { success: true, data: json.ticket || json.data, historyEntryId: json.historyEntryId };
  }

  async requestWorkOrderRevision(
    ticketId: string,
    reason: string
  ): Promise<SupabaseResponse<Ticket> & { historyEntryId?: string }> {
    const check = validateMandatoryRemarks(reason);
    if (!check.valid) {
      return {
        success: false,
        error: { code: 'MANDATORY_REMARKS_REQUIRED', message: check.error || 'Remarks wajib diisi.' }
      };
    }
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/${encodeURIComponent(ticketId)}/request-revision`,
      {
        method: 'POST',
        body: JSON.stringify({ remarks: check.trimmed, reason: check.trimmed })
      },
      25_000
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'REVISION', 'work_orders', 'Gagal meminta revisi laporan WO')
      };
    }
    return { success: true, data: json.ticket || json.data, historyEntryId: json.historyEntryId };
  }

  async submitKendalaReport(
    ticketId: string,
    payload: {
      reasonId?: string;
      reasonLabel: string;
      description: string;
      fileData: string;
      fileName: string;
      mimeType: string;
      targetInstallerStatus?: 'Pending Technical' | 'Failed / Cancelled';
    }
  ): Promise<SupabaseResponse<Ticket> & { kendalaReport?: any; messageEntry?: any }> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/tickets/${encodeURIComponent(ticketId)}/kendala-report`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      HEAVY_API_TIMEOUT_MS
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'KENDALA_REPORT', 'work_orders', 'Gagal mengirim laporan kendala')
      };
    }
    return {
      success: true,
      data: json.ticket || json.data,
      kendalaReport: json.kendalaReport,
      messageEntry: json.message
    };
  }

  async reopenWorkOrderTicket(
    ticketId: string,
    reason: string
  ): Promise<SupabaseResponse<Ticket> & { message?: string }> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/${encodeURIComponent(ticketId)}/reopen`,
      {
        method: 'POST',
        body: JSON.stringify({ reason })
      },
      25_000
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(
          status,
          json,
          'UPDATE',
          'work_orders',
          'Gagal membuka kembali ticket (Re-open Ticket)'
        )
      };
    }
    return {
      success: true,
      data: json.ticket || json.data,
      message: json.message
    };
  }

  async rescheduleWorkOrderAppointment(
    ticketId: string,
    payload: { appointmentDate: string; reason?: string; idempotencyKey?: string }
  ): Promise<
    SupabaseResponse<Ticket> & {
      newTicket?: Ticket;
      oldTicket?: Ticket;
      oldAppointmentDate?: string | null;
      newAppointmentDate?: string;
      operationalDateWIB?: string;
    }
  > {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/${encodeURIComponent(ticketId)}/reschedule-appointment`,
      {
        method: 'POST',
        body: JSON.stringify({
          appointmentDate: payload.appointmentDate,
          reason: payload.reason || '',
          ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {})
        })
      },
      25_000
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(
          status,
          json,
          'UPDATE',
          'work_orders',
          'Gagal memproses reschedule Overdue Work Order'
        )
      };
    }
    const newTicket = json.newTicket || json.ticket || json.data;
    const oldTicket = json.oldTicket;
    return {
      success: true,
      data: newTicket,
      newTicket,
      oldTicket,
      oldAppointmentDate: json.oldAppointmentDate ?? null,
      newAppointmentDate: json.newAppointmentDate,
      operationalDateWIB: json.operationalDateWIB
    };
  }

  async bulkRescheduleWorkOrderAppointments(payload: {
    ticketIds: string[];
    appointmentDate: string;
    reason?: string;
    slotTime?: string;
    idempotencyKey?: string;
  }): Promise<SupabaseResponse<BulkRescheduleResponse>> {
    const cleanTicketIds = Array.from(
      new Set((payload.ticketIds || []).map(id => String(id || '').trim()).filter(Boolean))
    );
    const { ok, status, json, networkError, networkCode, timedOut } = await fetchJsonSafe(
      '/api/work-orders/bulk-reschedule-appointment',
      {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: cleanTicketIds,
          appointmentDate: payload.appointmentDate,
          reason: payload.reason || '',
          ...(payload.slotTime ? { slotTime: payload.slotTime } : {}),
          ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {})
        })
      },
      HEAVY_API_TIMEOUT_MS,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError) {
      return {
        success: false,
        error: {
          code: timedOut ? 'REQUEST_TIMEOUT' : networkCode || 'NETWORK_ERROR',
          message: timedOut
            ? 'Permintaan Bulk Reschedule melebihi batas waktu. Gunakan tombol muat ulang atau coba ulangi untuk memeriksa hasil yang sudah tersimpan.'
            : networkError
        }
      };
    }
    if (!ok || !json || typeof json.totalSelected !== 'number' || !Array.isArray(json.results)) {
      return {
        success: false,
        error: normalizeProxyError(
          status,
          json,
          'UPDATE',
          'work_orders',
          'Gagal memproses Bulk Reschedule Overdue Work Order'
        )
      };
    }
    const responseData = json as BulkRescheduleResponse;
    return {
      success: true,
      partialSuccess: Boolean(responseData.partialSuccess),
      data: responseData
    };
  }

  async startRescheduleJob(payload: {
    ticketIds: string[];
    appointmentDate: string;
    reason?: string;
    slotTime?: string;
    idempotencyKey?: string;
    jobId?: string;
    chunkSize?: number;
  }): Promise<SupabaseResponse<{ job: RescheduleJobState; reused?: boolean }>> {
    const cleanTicketIds = Array.from(
      new Set((payload.ticketIds || []).map(id => String(id || '').trim()).filter(Boolean))
    );
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      '/api/work-orders/reschedule-jobs/start',
      {
        method: 'POST',
        body: JSON.stringify({
          ticketIds: cleanTicketIds,
          appointmentDate: payload.appointmentDate,
          reason: payload.reason || '',
          ...(payload.slotTime ? { slotTime: payload.slotTime } : {}),
          ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
          ...(payload.jobId ? { jobId: payload.jobId } : {}),
          ...(payload.chunkSize ? { chunkSize: payload.chunkSize } : {})
        })
      },
      20_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'INSERT', 'reschedule_jobs', 'Gagal memulai job Bulk Reschedule')
      };
    }
    return {
      success: true,
      data: { job: json.job as RescheduleJobState, reused: Boolean(json.reused) }
    };
  }

  async stepRescheduleJob(
    jobId: string,
    options?: { chunkSize?: number }
  ): Promise<
    SupabaseResponse<{
      job: RescheduleJobState;
      inProgress: boolean;
      chunkNewTickets: Ticket[];
      chunkOldTickets: Ticket[];
    }> & { isTimeoutOrGateway?: boolean; httpStatus?: number }
  > {
    const { ok, status, json, networkError, networkCode, timedOut } = await fetchJsonSafe(
      `/api/work-orders/reschedule-jobs/${encodeURIComponent(jobId)}/step`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...(options?.chunkSize ? { chunkSize: options.chunkSize } : {})
        })
      },
      28_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError || status === 504 || status === 502 || status === 503) {
      return {
        success: false,
        isTimeoutOrGateway: Boolean(timedOut || status === 504 || status === 502 || status === 503 || networkError),
        httpStatus: status,
        error: networkError
          ? { code: timedOut ? 'REQUEST_TIMEOUT' : networkCode || 'NETWORK_ERROR', message: networkError, httpStatus: status }
          : normalizeProxyError(status, json, 'UPDATE', 'reschedule_jobs', 'Koneksi batch terputus (HTTP ' + status + ')')
      };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        httpStatus: status,
        error: normalizeProxyError(status, json, 'UPDATE', 'reschedule_jobs', 'Gagal memproses batch Bulk Reschedule')
      };
    }
    return {
      success: true,
      data: {
        job: json.job as RescheduleJobState,
        inProgress: Boolean(json.inProgress),
        chunkNewTickets: Array.isArray(json.chunkNewTickets) ? json.chunkNewTickets : [],
        chunkOldTickets: Array.isArray(json.chunkOldTickets) ? json.chunkOldTickets : []
      }
    };
  }

  async getRescheduleJobStatus(jobId: string): Promise<SupabaseResponse<RescheduleJobState>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/reschedule-jobs/${encodeURIComponent(jobId)}`,
      {},
      15_000,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'reschedule_jobs', 'Gagal mengambil status job Bulk Reschedule')
      };
    }
    return { success: true, data: json.job as RescheduleJobState };
  }

  async fetchRescheduleJobItems(
    jobId: string,
    options?: { filter?: 'all' | 'succeeded' | 'failed' | 'ineligible'; limit?: number; offset?: number }
  ): Promise<
    SupabaseResponse<{
      items: RescheduleJobState['results'];
      total: number;
      hasMore: boolean;
    }>
  > {
    const qs = new URLSearchParams();
    if (options?.filter) qs.set('filter', options.filter);
    if (options?.limit) qs.set('limit', String(options.limit));
    if (typeof options?.offset === 'number') qs.set('offset', String(options.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/reschedule-jobs/${encodeURIComponent(jobId)}/items${suffix}`,
      {},
      15_000,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'bulk_operation_items', 'Gagal memuat item hasil job reschedule')
      };
    }
    return {
      success: true,
      data: {
        items: Array.isArray(json.items) ? json.items : [],
        total: Number(json.total || 0),
        hasMore: Boolean(json.hasMore)
      }
    };
  }

  async listActiveRescheduleJobs(onlyActive: boolean = true): Promise<SupabaseResponse<RescheduleJobState[]>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/reschedule-jobs/active?onlyActive=${onlyActive ? 'true' : 'false'}`,
      {},
      15_000,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'reschedule_jobs', 'Gagal memuat daftar Reschedule Job aktif')
      };
    }
    return { success: true, data: Array.isArray(json.jobs) ? json.jobs : [] };
  }

  async retryFailedRescheduleJob(jobId: string): Promise<SupabaseResponse<{ job: RescheduleJobState; reused?: boolean }>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/reschedule-jobs/${encodeURIComponent(jobId)}/retry-failed`,
      {
        method: 'POST',
        body: JSON.stringify({})
      },
      20_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'INSERT', 'reschedule_jobs', 'Gagal membuat job retry WO gagal')
      };
    }
    return {
      success: true,
      data: { job: json.job as RescheduleJobState, reused: Boolean(json.reused) }
    };
  }

  async previewOverdueImportReschedule(payload: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
  }): Promise<SupabaseResponse<RescheduleImportPreviewResponse>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      '/api/work-orders/overdue-import/preview',
      {
        method: 'POST',
        body: JSON.stringify({
          fileName: payload.fileName,
          rows: payload.rows
        })
      },
      25_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.summary) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal memvalidasi file Import Reschedule')
      };
    }
    return { success: true, data: json as RescheduleImportPreviewResponse };
  }

  async startOverdueImportReschedule(payload: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
    reason?: string;
    idempotencyKey?: string;
    jobId?: string;
    chunkSize?: number;
  }): Promise<SupabaseResponse<{ job: RescheduleJobState; preview?: RescheduleImportPreviewResponse; reused?: boolean }>> {
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      '/api/work-orders/overdue-import/start',
      {
        method: 'POST',
        body: JSON.stringify({
          fileName: payload.fileName,
          rows: payload.rows,
          reason: payload.reason || '',
          ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
          ...(payload.jobId ? { jobId: payload.jobId } : {}),
          ...(payload.chunkSize ? { chunkSize: payload.chunkSize } : {})
        })
      },
      25_000,
      { idempotent: false, maxRetries: 0 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success || !json?.job) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'INSERT', 'reschedule_jobs', 'Gagal memulai Import Reschedule Massal')
      };
    }
    return {
      success: true,
      data: {
        job: json.job as RescheduleJobState,
        preview: json.preview as RescheduleImportPreviewResponse | undefined,
        reused: Boolean(json.reused)
      }
    };
  }

  async fetchProgressReportHistory(params?: {
    search?: string;
    reportStatus?: string;
    approvalStatus?: string;
    contractor?: string;
    area?: string;
    dateFrom?: string;
    dateTo?: string;
    ticketId?: string;
  }): Promise<SupabaseResponse<ProgressReportHistoryItem[]>> {
    const search = new URLSearchParams();
    if (params?.search) search.set('search', params.search);
    if (params?.reportStatus) search.set('reportStatus', params.reportStatus);
    if (params?.approvalStatus) search.set('approvalStatus', params.approvalStatus);
    if (params?.contractor) search.set('contractor', params.contractor);
    if (params?.area) search.set('area', params.area);
    if (params?.dateFrom) search.set('dateFrom', params.dateFrom);
    if (params?.dateTo) search.set('dateTo', params.dateTo);
    if (params?.ticketId) search.set('ticketId', params.ticketId);
    const qs = search.toString();
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/progress-history${qs ? `?${qs}` : ''}`,
      {},
      DEFAULT_API_TIMEOUT_MS,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'wo_progress_report_history', 'Gagal memuat History Progress Report')
      };
    }
    return { success: true, data: json.data || [] };
  }

  async fetchOverdueWorkOrders(params?: {
    search?: string;
    contractor?: string;
    area?: string;
    leader?: string;
    installer?: string;
    durationBucket?: string;
    statusWOAgent?: string;
    statusWOInstaller?: string;
    sort?: 'asc' | 'desc';
  }): Promise<
    SupabaseResponse<{
      tickets: Ticket[];
      summary: OverdueSummaryMetrics;
      todayWIB: string;
      total: number;
    }>
  > {
    const search = new URLSearchParams();
    if (params?.search) search.set('search', params.search);
    if (params?.contractor && params.contractor !== 'ALL') search.set('contractor', params.contractor);
    if (params?.area && params.area !== 'ALL') search.set('area', params.area);
    if (params?.leader && params.leader !== 'ALL') search.set('leader', params.leader);
    if (params?.installer && params.installer !== 'ALL') search.set('installer', params.installer);
    if (params?.durationBucket && params.durationBucket !== 'ALL') search.set('durationBucket', params.durationBucket);
    if (params?.statusWOAgent && params.statusWOAgent !== 'ALL') search.set('statusWOAgent', params.statusWOAgent);
    if (params?.statusWOInstaller && params.statusWOInstaller !== 'ALL') search.set('statusWOInstaller', params.statusWOInstaller);
    if (params?.sort) search.set('sort', params.sort);
    const qs = search.toString();
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/overdue${qs ? `?${qs}` : ''}`,
      {},
      DEFAULT_API_TIMEOUT_MS,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal memuat daftar Overdue WO')
      };
    }
    return {
      success: true,
      data: {
        tickets: Array.isArray(json.tickets) ? json.tickets : [],
        summary: json.summary,
        todayWIB: json.todayWIB,
        total: Number(json.total || 0)
      }
    };
  }

  async fetchTicketMyRepublicDaily(
    params?: {
      search?: string;
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
      page?: number;
      limit?: number | 'ALL';
    },
    signal?: AbortSignal
  ): Promise<SupabaseResponse<TicketMyRepublicDailyMonitoringResult & { serverTime?: string }>> {
    const search = new URLSearchParams();
    if (params?.search) search.set('search', params.search);
    if (params?.sortBy) search.set('sortBy', params.sortBy);
    if (params?.sortDir) search.set('sortDir', params.sortDir);
    if (typeof params?.page === 'number' && params.page > 0) search.set('page', String(params.page));
    if (params?.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();
    const { ok, status, json, networkError, networkCode, cancelled } = await fetchJsonSafe(
      `/api/work-orders/ticket-myrepublic${qs ? `?${qs}` : ''}`,
      signal ? { signal } : {},
      DEFAULT_API_TIMEOUT_MS
    );
    if (cancelled) {
      return { success: false, error: { code: 'ABORTED', message: 'Permintaan dibatalkan.' } };
    }
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal memuat monitoring Ticket MyRepublic')
      };
    }
    return {
      success: true,
      data: {
        tickets: Array.isArray(json.tickets) ? json.tickets : [],
        total: Number(json.total || 0),
        totalAuthorizedToday: Number(json.totalAuthorizedToday || 0),
        page: Number(json.page || 1),
        limit: json.limit === 'ALL' ? 'ALL' : Number(json.limit || 25),
        totalPages: Number(json.totalPages || 1),
        summary: json.summary,
        operationalDateWIB: json.operationalDateWIB,
        wibRange: json.wibRange,
        roleScope: json.roleScope,
        serverTime: json.serverTime
      }
    };
  }

  async fetchTicketMyRepublicAssigned(
    params?: {
      search?: string;
      area?: string;
      contractor?: string;
      cluster?: string;
      installer?: string;
      tanggalWo?: string;
      tanggalWoFrom?: string;
      tanggalWoTo?: string;
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
      page?: number;
      limit?: number | 'ALL';
    },
    signal?: AbortSignal
  ): Promise<SupabaseResponse<TicketMyRepublicWoAssignedResult & { operationalDateWIB?: string; serverTime?: string }>> {
    const search = new URLSearchParams();
    if (params?.search) search.set('search', params.search);
    if (params?.area && params.area !== 'ALL') search.set('area', params.area);
    if (params?.contractor && params.contractor !== 'ALL') search.set('contractor', params.contractor);
    if (params?.cluster && params.cluster !== 'ALL') search.set('cluster', params.cluster);
    if (params?.installer && params.installer !== 'ALL') search.set('installer', params.installer);
    if (params?.tanggalWoFrom) search.set('tanggalWoFrom', params.tanggalWoFrom);
    if (params?.tanggalWoTo) search.set('tanggalWoTo', params.tanggalWoTo);
    if (!params?.tanggalWoFrom && !params?.tanggalWoTo && params?.tanggalWo) {
      search.set('tanggalWo', params.tanggalWo);
    }
    if (params?.sortBy) search.set('sortBy', params.sortBy);
    if (params?.sortDir) search.set('sortDir', params.sortDir);
    if (typeof params?.page === 'number' && params.page > 0) search.set('page', String(params.page));
    if (params?.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();

    const { ok, status, json, networkError, networkCode, cancelled } = await fetchJsonSafe(
      `/api/work-orders/ticket-myrepublic/assigned${qs ? `?${qs}` : ''}`,
      signal ? { signal } : {},
      DEFAULT_API_TIMEOUT_MS
    );
    if (cancelled) {
      return { success: false, error: { code: 'ABORTED', message: 'Permintaan dibatalkan.' } };
    }
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal memuat WO Assigned Ticket MyRepublic')
      };
    }
    if (
      typeof json.totalAssignedToday !== 'number' ||
      !Number.isFinite(json.totalAssignedToday) ||
      json.totalAssignedToday < 0
    ) {
      return {
        success: false,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Respons server tidak menyertakan totalAssignedToday yang valid.'
        }
      };
    }
    return {
      success: true,
      data: {
        tickets: Array.isArray(json.tickets) ? json.tickets : [],
        total: Number(json.total || 0),
        totalAssigned: Number(json.totalAssigned || 0),
        totalAssignedToday: Math.trunc(json.totalAssignedToday),
        page: Number(json.page || 1),
        limit: json.limit === 'ALL' ? 'ALL' : Number(json.limit || 25),
        totalPages: Number(json.totalPages || 1),
        facets: {
          areas: Array.isArray(json.facets?.areas) ? json.facets.areas : [],
          contractors: Array.isArray(json.facets?.contractors) ? json.facets.contractors : [],
          clusters: Array.isArray(json.facets?.clusters) ? json.facets.clusters : [],
          installers: Array.isArray(json.facets?.installers) ? json.facets.installers : []
        },
        roleScope: json.roleScope || 'ALL_ASSIGNED',
        operationalDateWIB: json.operationalDateWIB,
        serverTime: json.serverTime
      }
    };
  }

  async fetchWoClassifications(category?: string): Promise<
    SupabaseResponse<{
      todayWIB: string;
      summary: WoClassificationSummary;
      overdueSummary: OverdueSummaryMetrics;
      exceptionTickets: Ticket[];
      tickets: Ticket[];
    }>
  > {
    const qs = category ? `?category=${encodeURIComponent(category)}` : '';
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/classifications${qs}`,
      {},
      DEFAULT_API_TIMEOUT_MS,
      { maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json || json.success !== true) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal memuat klasifikasi WO')
      };
    }
    return {
      success: true,
      data: {
        todayWIB: json.todayWIB,
        summary: json.summary,
        overdueSummary: json.overdueSummary,
        exceptionTickets: Array.isArray(json.exceptionTickets) ? json.exceptionTickets : [],
        tickets: Array.isArray(json.tickets) ? json.tickets : []
      }
    };
  }

  // ---------------------------------------------------------------------------
  // SECURE REALTIME SUBSCRIPTION VIA BACKEND SERVER-SENT EVENTS (SSE)
  // True state machine, exponential backoff + jitter, 45s heartbeat watchdog,
  // Last-Event-ID resume, sanitized ring-buffer logs, & reconnect hooks.
  // ---------------------------------------------------------------------------
  private sseListeners = new Set<RealtimeSubscriptionOptions>();
  private sseAbortController: AbortController | null = null;
  private sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private sseWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private sseActiveToken: string | null = null;
  private sseConnecting = false;
  private sseReconnectAttempt = 0;
  private sseConnectionState: RealtimeConnectionState = 'disconnected';
  private sseLastEventId: string | null = null;
  private sseLastConnectedAt: string | null = null;
  private sseLastEventAt: string | null = null;
  private sseLastHeartbeatAt: string | null = null;
  private sseBridgeStatus: string | null = null;
  private sseHasConnectedBefore = false;
  private sseWasDisconnected = false;
  private sseDiagnosticLogs: RealtimeDiagnosticLog[] = [];
  private sseStatusSubscribers = new Set<(status: RealtimeStatusInfo) => void>();
  private sseReconnectSubscribers = new Set<() => void>();
  private sseBrowserListenersAttached = false;
  private realtimeTransport: 'sse' | 'delta_polling' = 'sse';
  private recommendedPollMs = 10000;
  private capabilityCheckedToken: string | null = null;
  private capabilityCheckPromise: Promise<'sse' | 'delta_polling'> | null = null;

  private sanitizeDiagnosticText(input: string): string {
    return String(input || '')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .replace(/(token|password|secret|key)=([^&\s]+)/gi, '$1=[REDACTED]')
      .slice(0, 220);
  }

  public addRealtimeLog(level: 'info' | 'warn' | 'error', event: string, detail: string) {
    const entry: RealtimeDiagnosticLog = {
      id: `rlog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      level,
      event,
      detail: this.sanitizeDiagnosticText(detail)
    };
    this.sseDiagnosticLogs = [entry, ...this.sseDiagnosticLogs].slice(0, 80);
    this.emitRealtimeStatus();
  }

  public getRealtimeTransport(): 'sse' | 'delta_polling' {
    return this.realtimeTransport;
  }

  public setTransportHintFromServer(transport?: 'sse' | 'delta_polling', sseSupported?: boolean, pollMs?: number) {
    if (typeof pollMs === 'number' && pollMs >= 5000) {
      this.recommendedPollMs = pollMs;
    }
    const wantsPolling = transport === 'delta_polling' || sseSupported === false;
    if (wantsPolling) {
      const currentToken = getClientSessionIdentityKey();
      if (currentToken) this.capabilityCheckedToken = currentToken;
      const changed = this.realtimeTransport !== 'delta_polling';
      this.realtimeTransport = 'delta_polling';
      this.sseBridgeStatus = 'delta_polling';
      if (changed || this.sseConnectionState === 'connecting' || this.sseConnectionState === 'disconnected') {
        this.teardownMultiplexedSse(false);
        this.sseReconnectAttempt = 0;
        this.sseHasConnectedBefore = true;
        this.sseLastConnectedAt = this.sseLastConnectedAt || new Date().toISOString();
        this.setRealtimeConnectionState('connected');
        if (changed || this.sseDiagnosticLogs.every(l => l.event !== 'DELTA_POLLING_MODE')) {
          this.addRealtimeLog(
            'info',
            'DELTA_POLLING_MODE',
            `Runtime serverless terdeteksi — sinkronisasi dialihkan ke Delta Polling (${Math.round(this.recommendedPollMs / 1000)}s).`
          );
        }
      }
    }
  }

  public setDeltaPollingSyncOutcome(ok: boolean, details?: { eventAt?: string; error?: string; attempt?: number }) {
    if (this.realtimeTransport !== 'delta_polling') return;
    if (ok) {
      const nowIso = details?.eventAt || new Date().toISOString();
      this.sseReconnectAttempt = 0;
      this.sseLastHeartbeatAt = nowIso;
      if (!this.sseLastConnectedAt) this.sseLastConnectedAt = nowIso;
      this.sseLastEventAt = nowIso;
      this.sseBridgeStatus = 'delta_polling';
      this.setRealtimeConnectionState('connected');
    } else {
      this.sseReconnectAttempt = details?.attempt ?? (this.sseReconnectAttempt + 1);
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.setRealtimeConnectionState('disconnected');
      } else {
        this.setRealtimeConnectionState('reconnecting');
      }
      if (details?.error) {
        this.addRealtimeLog('warn', 'DELTA_POLL_RETRY', details.error);
      }
    }
  }

  public dispatchExternalRealtimeEvent(eventPayload: {
    table: string;
    eventType: string;
    record: any;
    timestamp?: string;
    source?: string;
  }) {
    if (!eventPayload) return;
    this.sseLastEventAt = eventPayload.timestamp || new Date().toISOString();
    for (const sub of Array.from(this.sseListeners)) {
      if (
        (!sub.table || eventPayload.table === sub.table || (eventPayload as any).entity === sub.table) &&
        (!sub.event || sub.event === '*' || eventPayload.eventType === sub.event)
      ) {
        try {
          sub.onPayload(eventPayload);
        } catch {}
      }
    }
    this.emitRealtimeStatus();
  }

  public getRealtimeStatus(): RealtimeStatusInfo {
    return {
      state: this.sseConnectionState,
      transport: this.realtimeTransport,
      recommendedPollMs: this.recommendedPollMs,
      reconnectAttempt: this.sseReconnectAttempt,
      lastEventId: this.sseLastEventId,
      lastConnectedAt: this.sseLastConnectedAt,
      lastEventAt: this.sseLastEventAt,
      lastHeartbeatAt: this.sseLastHeartbeatAt,
      bridgeStatus: this.sseBridgeStatus,
      logs: this.sseDiagnosticLogs
    };
  }

  private emitRealtimeStatus() {
    const snapshot = this.getRealtimeStatus();
    for (const cb of Array.from(this.sseStatusSubscribers)) {
      try {
        cb(snapshot);
      } catch {}
    }
  }

  private setRealtimeConnectionState(next: RealtimeConnectionState) {
    if (this.sseConnectionState === next) return;
    this.sseConnectionState = next;
    if (next === 'reconnecting' || next === 'disconnected') {
      if (this.sseHasConnectedBefore) {
        this.sseWasDisconnected = true;
      }
    }
    this.emitRealtimeStatus();
  }

  public subscribeRealtimeStatus(cb: (status: RealtimeStatusInfo) => void): () => void {
    this.sseStatusSubscribers.add(cb);
    try {
      cb(this.getRealtimeStatus());
    } catch {}
    return () => {
      this.sseStatusSubscribers.delete(cb);
    };
  }

  public subscribeReconnect(cb: () => void): () => void {
    this.sseReconnectSubscribers.add(cb);
    return () => {
      this.sseReconnectSubscribers.delete(cb);
    };
  }

  private attachBrowserOnlineListeners() {
    if (this.sseBrowserListenersAttached || typeof window === 'undefined') return;
    this.sseBrowserListenersAttached = true;

    window.addEventListener('offline', () => {
      this.addRealtimeLog('warn', 'BROWSER_OFFLINE', 'Koneksi jaringan perangkat terputus.');
      this.teardownMultiplexedSse(false);
      this.setRealtimeConnectionState('disconnected');
    });

    window.addEventListener('online', () => {
      if (this.sseListeners.size === 0) return;
      this.addRealtimeLog('info', 'BROWSER_ONLINE', 'Jaringan perangkat kembali aktif. Menyambungkan ulang sinkronisasi...');
      this.sseReconnectAttempt = 0;
      if (this.realtimeTransport === 'delta_polling') {
        this.setRealtimeConnectionState('connected');
        for (const cb of Array.from(this.sseReconnectSubscribers)) {
          try { cb(); } catch {}
        }
        return;
      }
      this.ensureMultiplexedSse(true);
    });

    window.addEventListener('morajaws:auth-changed', () => {
      const nextToken = getClientSessionIdentityKey() || '';
      if (!nextToken) {
        this.capabilityCheckedToken = null;
        this.capabilityCheckPromise = null;
        this.teardownMultiplexedSse(true);
        return;
      }
      if (this.sseListeners.size > 0 && nextToken !== this.sseActiveToken) {
        this.capabilityCheckedToken = null;
        this.capabilityCheckPromise = null;
        this.addRealtimeLog('info', 'AUTH_TOKEN_ROTATED', 'Token sesi diperbarui. Menyambungkan ulang sinkronisasi...');
        this.sseReconnectAttempt = 0;
        this.teardownMultiplexedSse(true);
        this.ensureMultiplexedSse(true);
      }
    });
  }

  public reconnectRealtimeNow() {
    if (this.sseListeners.size === 0) return;
    this.addRealtimeLog('info', 'MANUAL_RECONNECT', 'Permintaan sinkronisasi ulang manual dari pengguna.');
    this.sseReconnectAttempt = 0;
    if (this.realtimeTransport === 'delta_polling') {
      this.setRealtimeConnectionState('connecting');
      for (const cb of Array.from(this.sseReconnectSubscribers)) {
        try { cb(); } catch {}
      }
      this.setRealtimeConnectionState('connected');
      return;
    }
    this.teardownMultiplexedSse(false);
    this.ensureMultiplexedSse(true);
  }

  private resetHeartbeatWatchdog(abortController: AbortController) {
    if (this.sseWatchdogTimer) {
      clearTimeout(this.sseWatchdogTimer);
    }
    this.sseWatchdogTimer = setTimeout(() => {
      if (this.sseAbortController === abortController && !abortController.signal.aborted) {
        this.addRealtimeLog('warn', 'HEARTBEAT_TIMEOUT', 'Tidak menerima heartbeat SSE dalam 45 detik. Memicu reconnect...');
        abortController.abort();
      }
    }, 45000);
  }

  private async resolveRealtimeTransportCapability(authHeaders: Record<string, string>, currentToken: string): Promise<'sse' | 'delta_polling'> {
    if (this.capabilityCheckedToken === currentToken) {
      return this.realtimeTransport;
    }
    if (this.capabilityCheckPromise) {
      return this.capabilityCheckPromise;
    }

    this.capabilityCheckPromise = (async () => {
      try {
        const { ok, json } = await fetchJsonSafe('/api/realtime/status', { headers: authHeaders }, 6000);
        if (ok && json?.success) {
          this.capabilityCheckedToken = currentToken;
          if (typeof json.recommendedPollMs === 'number' && json.recommendedPollMs >= 5000) {
            this.recommendedPollMs = json.recommendedPollMs;
          }
          if (json.sseSupported === false || json.recommendedTransport === 'delta_polling') {
            this.realtimeTransport = 'delta_polling';
            this.sseBridgeStatus = 'delta_polling';
            return 'delta_polling';
          }
          this.realtimeTransport = 'sse';
          return 'sse';
        }
      } catch {}
      return this.realtimeTransport;
    })().finally(() => {
      this.capabilityCheckPromise = null;
    });

    return this.capabilityCheckPromise;
  }

  private ensureMultiplexedSse(isImmediateReconnect: boolean = false) {
    this.attachBrowserOnlineListeners();
    if (this.sseListeners.size === 0) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setRealtimeConnectionState('disconnected');
      return;
    }

    const authHeaders = getAuthHeaders();
    const currentToken = getClientSessionIdentityKey() || '';
    if (!currentToken) {
      this.setRealtimeConnectionState('disconnected');
      return;
    }

    // If token changed, tear down old stream so new user gets clean scoped stream
    if (this.sseActiveToken && this.sseActiveToken !== currentToken) {
      this.teardownMultiplexedSse(true);
    }

    if (this.realtimeTransport === 'delta_polling') {
      this.sseActiveToken = currentToken;
      this.sseBridgeStatus = 'delta_polling';
      this.sseHasConnectedBefore = true;
      if (!this.sseLastConnectedAt) this.sseLastConnectedAt = new Date().toISOString();
      this.setRealtimeConnectionState('connected');
      return;
    }

    if (this.sseConnecting || this.sseAbortController) return;

    if (this.sseReconnectTimer) {
      clearTimeout(this.sseReconnectTimer);
      this.sseReconnectTimer = null;
    }

    this.sseConnecting = true;
    this.sseActiveToken = currentToken;
    this.setRealtimeConnectionState(
      isImmediateReconnect || this.sseHasConnectedBefore ? 'reconnecting' : 'connecting'
    );

    const abortController = new AbortController();
    this.sseAbortController = abortController;

    const runStream = async () => {
      let abortedByWatchdogOrError = false;
      let switchedToDeltaPolling = false;
      let immediateServerlessFallback = false;
      try {
        // Negotiate transport capability before opening an SSE connection
        const chosenTransport = await this.resolveRealtimeTransportCapability(authHeaders, currentToken);
        if (abortController.signal.aborted || this.sseListeners.size === 0) {
          return;
        }
        if (chosenTransport === 'delta_polling') {
          switchedToDeltaPolling = true;
          this.setTransportHintFromServer('delta_polling', false, this.recommendedPollMs);
          return;
        }

        const headers: Record<string, string> = {
          ...authHeaders,
          Accept: 'text/event-stream'
        };
        if (this.sseLastEventId) {
          headers['Last-Event-ID'] = this.sseLastEventId;
        }

        let response = await fetch('/api/supabase/realtime/stream', {
          credentials: 'include',
          headers,
          signal: abortController.signal
        });

        if (response.status === 401 && getClientSessionIdentityKey()) {
          const refreshed = await tryRefreshMoraJawsSession();
          if (refreshed && !abortController.signal.aborted) {
            const refreshedHeaders: Record<string, string> = {
              ...getAuthHeaders(),
              Accept: 'text/event-stream'
            };
            if (this.sseLastEventId) {
              refreshedHeaders['Last-Event-ID'] = this.sseLastEventId;
            }
            this.sseActiveToken = getClientSessionIdentityKey();
            response = await fetch('/api/supabase/realtime/stream', {
              credentials: 'include',
              headers: refreshedHeaders,
              signal: abortController.signal
            });
          } else {
            return;
          }
        }

        if (!response.ok || !response.body) {
          if (response.status === 504 || response.status === 502 || response.status === 404) {
            immediateServerlessFallback = true;
            throw new Error(`SSE gateway timeout (HTTP ${response.status})`);
          }
          throw new Error(`Koneksi SSE ditolak oleh server (Status: ${response.status})`);
        }

        this.resetHeartbeatWatchdog(abortController);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!abortController.signal.aborted && this.sseListeners.size > 0) {
          const { done, value } = await reader.read();
          if (done) break;

          // Every received frame or keepalive comment resets the 45s heartbeat watchdog
          this.resetHeartbeatWatchdog(abortController);
          const nowChunkIso = new Date().toISOString();
          this.sseLastHeartbeatAt = nowChunkIso;

          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';

          for (const block of blocks) {
            const lines = block.split('\n');
            const idLine = lines.find(l => l.startsWith('id:'));
            if (idLine) {
              const evtId = idLine.slice(3).trim();
              if (evtId) this.sseLastEventId = evtId;
            }
            const dataLines = lines
              .filter(line => line.startsWith('data:'))
              .map(line => line.slice(5).trim());
            if (dataLines.length === 0) {
              this.emitRealtimeStatus();
              continue;
            }
            const rawJson = dataLines.join('\n');
            try {
              const eventPayload = JSON.parse(rawJson);
              this.sseLastEventAt = eventPayload?.timestamp || nowChunkIso;

              if (eventPayload?.type === 'SERVERLESS_DELTA_MODE' || eventPayload?.transport === 'delta_polling') {
                switchedToDeltaPolling = true;
                this.setTransportHintFromServer(
                  'delta_polling',
                  false,
                  Number(eventPayload.recommendedPollMs) || 10000
                );
                return;
              }

              if (eventPayload?.type === 'CONNECTED') {
                const wasReconnect = this.sseWasDisconnected || this.sseReconnectAttempt > 0;
                this.sseHasConnectedBefore = true;
                this.sseWasDisconnected = false;
                this.sseReconnectAttempt = 0;
                this.sseLastConnectedAt = nowChunkIso;
                if (eventPayload.bridgeStatus) {
                  this.sseBridgeStatus = String(eventPayload.bridgeStatus);
                }
                this.setRealtimeConnectionState('connected');
                this.addRealtimeLog(
                  'info',
                  wasReconnect ? 'SSE_RECONNECTED' : 'SSE_CONNECTED',
                  wasReconnect
                    ? 'Stream SSE tersambung kembali. Menjalankan delta catch-up...'
                    : 'Stream SSE aktif & terverifikasi.'
                );
                if (wasReconnect) {
                  for (const cb of Array.from(this.sseReconnectSubscribers)) {
                    try {
                      cb();
                    } catch {}
                  }
                }
                continue;
              }

              for (const sub of Array.from(this.sseListeners)) {
                if (
                  (!sub.table || eventPayload.table === sub.table || eventPayload.entity === sub.table) &&
                  (!sub.event || sub.event === '*' || eventPayload.eventType === sub.event)
                ) {
                  try {
                    sub.onPayload(eventPayload);
                  } catch {}
                }
              }
              this.emitRealtimeStatus();
            } catch {}
          }
        }
      } catch (err: any) {
        abortedByWatchdogOrError = true;
        if (this.sseListeners.size > 0) {
          const msg = err?.name === 'AbortError' ? 'Stream timeout / dibatalkan untuk reconnect.' : (err?.message || String(err));
          this.addRealtimeLog('warn', 'SSE_DISCONNECTED', msg);
          for (const sub of Array.from(this.sseListeners)) {
            sub.onError?.(err instanceof Error ? err : new Error(msg));
          }
        }
      } finally {
        if (this.sseWatchdogTimer) {
          clearTimeout(this.sseWatchdogTimer);
          this.sseWatchdogTimer = null;
        }
        this.sseConnecting = false;
        if (this.sseAbortController === abortController) {
          this.sseAbortController = null;
        }

        const shouldRetry =
          !switchedToDeltaPolling &&
          this.realtimeTransport !== 'delta_polling' &&
          this.sseListeners.size > 0 &&
          (typeof navigator === 'undefined' || navigator.onLine !== false) &&
          (!abortController.signal.aborted || abortedByWatchdogOrError) &&
          Boolean(getClientSessionIdentityKey());

        if (shouldRetry) {
          const attempt = this.sseReconnectAttempt;
          this.sseReconnectAttempt = attempt + 1;

          // On gateway 502/504/404 or after 2 failed SSE attempts, switch immediately to adaptive Delta Polling
          if (immediateServerlessFallback || this.sseReconnectAttempt >= 2) {
            this.setTransportHintFromServer('delta_polling', false, 10000);
            this.addRealtimeLog(
              'info',
              'SSE_FALLBACK_DELTA_POLLING',
              immediateServerlessFallback
                ? 'Serverless/gateway SSE tidak didukung (502/504) — beralih langsung ke Delta Polling adaptif.'
                : 'SSE gagal berulang kali — beralih otomatis ke mode Delta Polling adaptif.'
            );
            for (const cb of Array.from(this.sseReconnectSubscribers)) {
              try {
                cb();
              } catch {}
            }
            return;
          }

          this.setRealtimeConnectionState('reconnecting');
          const baseDelay = Math.min(30000, 1500 * Math.pow(2, attempt));
          const jitter = Math.floor(Math.random() * 750);
          const delayMs = baseDelay + jitter;
          if (this.sseReconnectTimer) clearTimeout(this.sseReconnectTimer);
          this.addRealtimeLog('info', 'SSE_RETRY_SCHEDULED', `Percobaan ulang #${attempt + 1} dalam ${(delayMs / 1000).toFixed(1)}s`);
          this.sseReconnectTimer = setTimeout(() => {
            this.sseReconnectTimer = null;
            this.ensureMultiplexedSse(true);
          }, delayMs);
        } else if (
          !switchedToDeltaPolling &&
          this.realtimeTransport !== 'delta_polling' &&
          (this.sseListeners.size === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false))
        ) {
          this.setRealtimeConnectionState('disconnected');
        }
      }
    };

    void runStream();
  }

  private teardownMultiplexedSse(resetState: boolean = true) {
    if (this.sseReconnectTimer) {
      clearTimeout(this.sseReconnectTimer);
      this.sseReconnectTimer = null;
    }
    if (this.sseWatchdogTimer) {
      clearTimeout(this.sseWatchdogTimer);
      this.sseWatchdogTimer = null;
    }
    if (this.sseAbortController) {
      this.sseAbortController.abort();
      this.sseAbortController = null;
    }
    this.sseConnecting = false;
    this.sseActiveToken = null;
    if (resetState) {
      this.sseReconnectAttempt = 0;
      this.sseHasConnectedBefore = false;
      this.sseWasDisconnected = false;
      this.setRealtimeConnectionState('disconnected');
    }
  }

  async getTicketMessagesPaginated(
    ticketIdOrWo: string,
    options?: { limit?: number; before?: string; beforeId?: string; includeCount?: boolean }
  ): Promise<{
    success: boolean;
    messages: TicketMessage[];
    hasMore: boolean;
    nextCursor: string | null;
    nextCursorCreatedAt?: string | null;
    nextCursorId?: string | null;
    isComplete?: boolean;
    truncated?: boolean;
    totalMessagesCount?: number | null;
    countSource?: 'server_exact' | 'unknown';
    countIsExact?: boolean;
    hasProgressTrigger?: boolean;
    code?: string;
    error?: string;
  }> {
    const qs = new URLSearchParams();
    if (options?.limit) qs.set('limit', String(options.limit));
    if (options?.before) qs.set('before', String(options.before));
    if (options?.beforeId) qs.set('beforeId', String(options.beforeId));
    if (options?.includeCount !== undefined) qs.set('includeCount', options.includeCount ? 'true' : 'false');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const { ok, status, json, networkError } = await fetchJsonSafe(
      `/api/tickets/${encodeURIComponent(ticketIdOrWo)}/messages${suffix}`,
      {},
      15_000,
      { maxRetries: 0 }
    );
    if (networkError) {
      return {
        success: false,
        messages: [],
        hasMore: false,
        nextCursor: null,
        nextCursorCreatedAt: null,
        nextCursorId: null,
        isComplete: false,
        truncated: false,
        error: networkError
      };
    }
    if (!ok || !json) {
      return {
        success: false,
        messages: [],
        hasMore: false,
        nextCursor: null,
        nextCursorCreatedAt: null,
        nextCursorId: null,
        isComplete: false,
        truncated: false,
        code: json?.code,
        error: json?.error || `Gagal mengambil pesan (${status})`
      };
    }
    return {
      success: true,
      messages: Array.isArray(json.messages) ? json.messages : [],
      hasMore: Boolean(json.hasMore),
      nextCursor: typeof json.nextCursor === 'string' && json.nextCursor ? json.nextCursor : null,
      nextCursorCreatedAt:
        typeof json.nextCursorCreatedAt === 'string' && json.nextCursorCreatedAt
          ? json.nextCursorCreatedAt
          : null,
      nextCursorId: typeof json.nextCursorId === 'string' && json.nextCursorId ? json.nextCursorId : null,
      isComplete: json.isComplete === true,
      truncated: json.truncated === true,
      ...(json.totalMessagesCount !== undefined
        ? {
            totalMessagesCount:
              typeof json.totalMessagesCount === 'number' ? json.totalMessagesCount : null,
            countSource: json.countSource === 'server_exact' ? 'server_exact' : 'unknown',
            countIsExact: json.countIsExact === true
          }
        : {}),
      hasProgressTrigger: Boolean(json.hasProgressTrigger)
    };
  }

  async exportWorkOrdersCursorPage(
    params?: WorkOrderExportQueryParams & { cursorCreatedAt?: string; cursorId?: string }
  ): Promise<SupabaseResponse<WorkOrderExportCursorPage>> {
    const qs = new URLSearchParams();
    if (params?.mode) qs.set('mode', params.mode);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.includeArchived) qs.set('includeArchived', 'true');
    if (params?.search) qs.set('search', params.search);
    if (params?.area && params.area !== 'ALL') qs.set('area', params.area);
    if (params?.contractor && params.contractor !== 'ALL') qs.set('contractor', params.contractor);
    if (params?.statusWOAgent && params.statusWOAgent !== 'ALL') qs.set('statusWOAgent', params.statusWOAgent);
    if (params?.statusWOInstaller && params.statusWOInstaller !== 'ALL') qs.set('statusWOInstaller', params.statusWOInstaller);
    if (params?.appointmentDate) qs.set('appointmentDate', params.appointmentDate);
    if (params?.appointmentDateFrom) qs.set('appointmentDateFrom', params.appointmentDateFrom);
    if (params?.appointmentDateTo) qs.set('appointmentDateTo', params.appointmentDateTo);
    if (params?.cursorCreatedAt && params?.cursorId) {
      qs.set('cursorCreatedAt', params.cursorCreatedAt);
      qs.set('cursorId', params.cursorId);
    }

    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const { ok, status, json, networkError, networkCode } = await fetchJsonSafe(
      `/api/work-orders/export${suffix}`,
      {},
      25_000,
      { idempotent: true, maxRetries: 1 }
    );
    if (networkError) {
      return { success: false, error: { code: networkCode || 'NETWORK_ERROR', message: networkError } };
    }
    if (!ok || !json?.success) {
      return {
        success: false,
        error: normalizeProxyError(status, json, 'SELECT', 'work_orders', 'Gagal mengekspor halaman Work Order')
      };
    }
    return {
      success: true,
      data: {
        tickets: Array.isArray(json.tickets) ? json.tickets : [],
        count: Number(json.count || 0),
        hasMore: Boolean(json.hasMore),
        nextCursor: json.nextCursor || null,
        operationalDateWIB: json.operationalDateWIB
      }
    };
  }

  async exportAllWorkOrdersCursor(
    params?: WorkOrderExportQueryParams & {
      pageSize?: number;
      onPageLoaded?: (info: { page: number; loadedCount: number }) => void;
    }
  ): Promise<SupabaseResponse<{ tickets: Ticket[]; pagesFetched: number; operationalDateWIB?: string }>> {
    const pageSize = Math.min(1000, Math.max(100, Number(params?.pageSize || 500) || 500));
    const collected: Ticket[] = [];
    const seenIds = new Set<string>();
    let cursorCreatedAt: string | undefined;
    let cursorId: string | undefined;
    let pagesFetched = 0;
    let operationalDateWIB: string | undefined;
    const MAX_PAGES = 200;

    while (pagesFetched < MAX_PAGES) {
      let pageRes = await this.exportWorkOrdersCursorPage({
        ...params,
        limit: pageSize,
        cursorCreatedAt,
        cursorId
      });

      if (!pageRes.success && pageRes.error && (pageRes.error.httpStatus === 502 || pageRes.error.httpStatus === 503 || pageRes.error.httpStatus === 504)) {
        for (let attempt = 0; attempt < 2; attempt++) {
          const delayMs = 800 * Math.pow(2, attempt) + Math.floor(Math.random() * 300);
          await new Promise(resolve => setTimeout(resolve, delayMs));
          pageRes = await this.exportWorkOrdersCursorPage({
            ...params,
            limit: pageSize,
            cursorCreatedAt,
            cursorId
          });
          if (pageRes.success) break;
        }
      }

      if (!pageRes.success || !pageRes.data) {
        return {
          success: false,
          error: pageRes.error || { code: 'EXPORT_FAILED', message: 'Gagal mengunduh halaman data export.' }
        };
      }

      pagesFetched++;
      if (pageRes.data.operationalDateWIB) {
        operationalDateWIB = pageRes.data.operationalDateWIB;
      }
      for (const t of pageRes.data.tickets) {
        const key = String(t?.id || t?.woNumber || '');
        if (!key || seenIds.has(key)) continue;
        seenIds.add(key);
        collected.push(t);
      }
      params?.onPageLoaded?.({ page: pagesFetched, loadedCount: collected.length });

      if (!pageRes.data.hasMore || !pageRes.data.nextCursor) {
        break;
      }
      cursorCreatedAt = pageRes.data.nextCursor.createdAt;
      cursorId = pageRes.data.nextCursor.id;
    }

    return {
      success: true,
      data: {
        tickets: collected,
        pagesFetched,
        operationalDateWIB
      }
    };
  }

  /**
   * Subscribes to real-time events via shared multiplexed backend SSE stream or serverless delta-polling coordinator.
   * Completely avoids browser direct connection to Supabase database.
   * Backend enforces all authentication, role permissions, and scoped event filtering.
   */
  subscribeToChanges(options: RealtimeSubscriptionOptions): () => void {
    this.sseListeners.add(options);
    this.ensureMultiplexedSse();

    return () => {
      this.sseListeners.delete(options);
      if (this.sseListeners.size === 0) {
        this.teardownMultiplexedSse(true);
      }
    };
  }
}

export const supabaseDb = SupabaseRepository.getInstance();
