import type {
  HierarchicalReason,
  HierarchicalStatus,
  Ticket
} from '../types/index.ts';
import {
  buildWhatsAppClickToChatUrl,
  normalizePhoneNumber
} from '../services/whatsappService.ts';
import {
  type CanonicalReportStatus,
  normalizeCanonicalReportStatus
} from '../services/woLifecycleService.ts';
import {
  formatInstallerStatusDisplay,
  resolveUnifiedStatusVisual
} from '../components/common/Badge.tsx';
import { formatJakartaTimeOnly } from '../services/workSessionService.ts';
import { isMeaningfulAddressValue } from './addressFormatter.ts';

export interface ExtractedCustomerContact {
  raw: string;
  label: string;
  telHref: string;
  waUrl: string;
  normalizedDigits: string;
}

const EMPTY_CONTACT_VALUES = new Set(['-', '--', 'n/a', 'na', 'null', 'undefined', 'kosong', 'none']);

function cleanRawContact(val: unknown): string {
  if (val === null || val === undefined) return '';
  const trimmed = String(val).trim();
  if (!trimmed || EMPTY_CONTACT_VALUES.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

/**
 * Extracts real, deduplicated customer phone contacts strictly from existing Ticket fields.
 * Never fabricates placeholder numbers or synthetic fields like subscriptionId.
 */
export function extractCustomerContacts(ticket?: Partial<Ticket> | null): ExtractedCustomerContact[] {
  if (!ticket) return [];

  const candidates: Array<{ label: string; value: unknown }> = [
    { label: 'Utama', value: ticket.customerPhone },
    { label: 'Kontak 1', value: ticket.customerContact1 },
    { label: 'Kontak 2', value: ticket.customerContact2 },
    { label: 'Kontak 3', value: ticket.customerContact3 }
  ];

  const seen = new Set<string>();
  const results: ExtractedCustomerContact[] = [];

  for (const item of candidates) {
    const raw = cleanRawContact(item.value);
    if (!raw) continue;
    const digitsOnly = raw.replace(/\D/g, '');
    const normDigits = normalizePhoneNumber(raw);
    const dedupeKey = normDigits || digitsOnly || raw.toLowerCase();
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const telCleaned = raw.replace(/[^\d+]/g, '');
    const telHref = telCleaned.length >= 6 ? `tel:${telCleaned}` : '';
    const waObj = buildWhatsAppClickToChatUrl(
      raw,
      `Halo ${ticket.customerName || 'Pelanggan'}, saya teknisi terkait penanganan WO ${ticket.woNumber || ''}.`
    );

    results.push({
      raw,
      label: item.label,
      telHref,
      waUrl: waObj.url || '',
      normalizedDigits: normDigits
    });
  }

  return results;
}

export interface CompletedStatusHierarchyResolution {
  availableStatuses: HierarchicalStatus[];
  defaultStatus: HierarchicalStatus | null;
  isConfigured: boolean;
  hasAnyReasons: boolean;
}

export function getActiveReasonsForStatus(status?: HierarchicalStatus | null): HierarchicalReason[] {
  if (!status || !Array.isArray(status.reasons)) return [];
  return status.reasons
    .filter(r => r && r.active !== false && (r as { isActive?: boolean }).isActive !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
}

/**
 * Resolves active Level-1 Completed statuses and their Level-2 reasons strictly
 * from configured `hierarchicalStatuses` without inventing hardcoded IDs/codes.
 */
export function resolveCompletedStatusHierarchy(
  hierarchicalStatuses: readonly HierarchicalStatus[] | null | undefined
): CompletedStatusHierarchyResolution {
  const activeStatuses = (hierarchicalStatuses || [])
    .filter(s => s && s.active !== false && (s as { isActive?: boolean }).isActive !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const completeStatuses = activeStatuses.filter(s => {
    const canonicalByCode = normalizeCanonicalReportStatus(s.code);
    const canonicalByName = normalizeCanonicalReportStatus(s.name);
    return canonicalByCode === 'COMPLETE' || canonicalByName === 'COMPLETE';
  });

  const defaultStatus = completeStatuses[0] || null;
  const hasAnyReasons = completeStatuses.some(s => getActiveReasonsForStatus(s).length > 0);

  return {
    availableStatuses: completeStatuses,
    defaultStatus,
    isConfigured: completeStatuses.length > 0,
    hasAnyReasons
  };
}

export type UnsuccessOptionKey = 'pending' | 'reschedule' | 'cancel';

export interface UnsuccessCategoryOption {
  key: UnsuccessOptionKey;
  title: string;
  description: string;
  flowType: 'progress_report';
  matchedStatus: HierarchicalStatus | null;
  reasons: HierarchicalReason[];
  isConfigured: boolean;
}

export interface SemanticStatusToneStyles {
  cardSelected: string;
  cardIdle: string;
  iconSelected: string;
  iconIdle: string;
  radioSelected: string;
  badge: string;
  accentText: string;
  focusRing: string;
  dot: string;
}

const SEMANTIC_UNSUCCESS_STYLES: Record<UnsuccessOptionKey, SemanticStatusToneStyles> = {
  pending: {
    cardSelected:
      'bg-[#FFFBEB]/95 dark:bg-amber-950/55 border-[#FBBF24] dark:border-amber-400 text-[#B45309] dark:text-amber-100 shadow-[0_2px_10px_-2px_rgba(217,119,6,0.2)]',
    cardIdle:
      'bg-[var(--theme-surface-soft)] dark:bg-[#1E1238] border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-primary)] dark:text-[#E8DDFF] hover:border-[#FBBF24]/80',
    iconSelected: 'bg-[#D97706] dark:bg-amber-500 text-white shadow-[0_0_8px_rgba(217,119,6,0.45)]',
    iconIdle: 'bg-[#FFFBEB] dark:bg-amber-950/60 text-[#B45309] dark:text-amber-300',
    radioSelected: 'bg-[#D97706] dark:bg-amber-500 border-[#D97706] dark:border-amber-400 text-white',
    badge:
      'bg-[#FFFBEB]/95 dark:bg-amber-950/65 text-[#B45309] dark:text-amber-200 border-[#FBBF24]/90 dark:border-amber-400/60 shadow-[0_2px_8px_-2px_rgba(217,119,6,0.22)]',
    accentText: 'text-[#B45309] dark:text-amber-300',
    focusRing: 'focus:ring-[#D97706] dark:focus:ring-amber-400',
    dot: 'bg-[#D97706] shadow-[0_0_6px_rgba(217,119,6,0.85)] dark:bg-amber-400'
  },
  reschedule: {
    cardSelected:
      'bg-[#EFF6FF]/95 dark:bg-sky-950/55 border-[#60A5FA] dark:border-sky-400 text-[#1D4ED8] dark:text-sky-100 shadow-[0_2px_10px_-2px_rgba(37,99,235,0.22)]',
    cardIdle:
      'bg-[var(--theme-surface-soft)] dark:bg-[#1E1238] border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-primary)] dark:text-[#E8DDFF] hover:border-[#60A5FA]/80',
    iconSelected: 'bg-[#2563EB] dark:bg-sky-500 text-white shadow-[0_0_8px_rgba(37,99,235,0.45)]',
    iconIdle: 'bg-[#EFF6FF] dark:bg-sky-950/60 text-[#1D4ED8] dark:text-sky-300',
    radioSelected: 'bg-[#2563EB] dark:bg-sky-500 border-[#2563EB] dark:border-sky-400 text-white',
    badge:
      'bg-[#EFF6FF]/95 dark:bg-sky-950/65 text-[#1D4ED8] dark:text-sky-200 border-[#60A5FA]/85 dark:border-sky-400/60 shadow-[0_2px_8px_-2px_rgba(37,99,235,0.24)]',
    accentText: 'text-[#1D4ED8] dark:text-sky-300',
    focusRing: 'focus:ring-[#2563EB] dark:focus:ring-sky-400',
    dot: 'bg-[#2563EB] shadow-[0_0_6px_rgba(37,99,235,0.85)] dark:bg-sky-400'
  },
  cancel: {
    cardSelected:
      'bg-[#FFF1F2]/95 dark:bg-rose-950/60 border-[#FB7185] dark:border-rose-400 text-[#BE123C] dark:text-rose-100 shadow-[0_2px_10px_-2px_rgba(225,29,72,0.22)]',
    cardIdle:
      'bg-[var(--theme-surface-soft)] dark:bg-[#1E1238] border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-primary)] dark:text-[#E8DDFF] hover:border-[#FB7185]/80',
    iconSelected: 'bg-[#E11D48] dark:bg-rose-600 text-white shadow-[0_0_8px_rgba(225,29,72,0.45)]',
    iconIdle: 'bg-[#FFF1F2] dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300',
    radioSelected: 'bg-[#E11D48] dark:bg-rose-500 border-[#E11D48] dark:border-rose-400 text-white',
    badge:
      'bg-[#FFF1F2]/95 dark:bg-rose-950/70 text-[#BE123C] dark:text-rose-200 border-[#FB7185]/85 dark:border-rose-400/60 shadow-[0_2px_8px_-2px_rgba(225,29,72,0.22)]',
    accentText: 'text-[#BE123C] dark:text-rose-300',
    focusRing: 'focus:ring-[#E11D48] dark:focus:ring-rose-400',
    dot: 'bg-[#E11D48] shadow-[0_0_6px_rgba(225,29,72,0.85)] dark:bg-rose-400'
  }
};

export function getUnsuccessOptionSemanticStyles(key: UnsuccessOptionKey): SemanticStatusToneStyles {
  return SEMANTIC_UNSUCCESS_STYLES[key] || SEMANTIC_UNSUCCESS_STYLES.pending;
}

export function getReportStatusSurfaceTint(rawStatus?: string | null): string {
  const canonical = normalizeCanonicalReportStatus(rawStatus);
  if (canonical === 'COMPLETE') {
    return 'border-l-4 border-l-[#059669] dark:border-l-emerald-400';
  }
  if (canonical === 'PENDING') {
    return 'border-l-4 border-l-[#D97706] dark:border-l-amber-400';
  }
  if (canonical === 'RESCHEDULE') {
    return 'border-l-4 border-l-[#2563EB] dark:border-l-sky-400';
  }
  if (canonical === 'CANCEL') {
    return 'border-l-4 border-l-[#E11D48] dark:border-l-rose-400';
  }
  return '';
}

/**
 * Resolves the 3 Unsuccess workflow options (`Pending`, `Reschedule`, `Cancel`)
 * against the active `hierarchicalStatuses` configuration.
 * Kendala lapangan is reported through `Pending` + Level-2 Reason + Remarks.
 */
export function resolveUnsuccessCategories(
  hierarchicalStatuses: readonly HierarchicalStatus[] | null | undefined
): UnsuccessCategoryOption[] {
  const activeStatuses = (hierarchicalStatuses || [])
    .filter(s => s && s.active !== false && (s as { isActive?: boolean }).isActive !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const findByCanonical = (target: 'PENDING' | 'RESCHEDULE' | 'CANCEL'): HierarchicalStatus | null => {
    return (
      activeStatuses.find(
        s =>
          normalizeCanonicalReportStatus(s.code) === target ||
          normalizeCanonicalReportStatus(s.name) === target
      ) || null
    );
  };

  const pendingStatus = findByCanonical('PENDING');
  const rescheduleStatus = findByCanonical('RESCHEDULE');
  const cancelStatus = findByCanonical('CANCEL');

  return [
    {
      key: 'pending',
      title: 'Pending',
      description: 'Pekerjaan tertunda atau terkendala di lapangan (termasuk kendala teknis, akses lokasi, atau material).',
      flowType: 'progress_report',
      matchedStatus: pendingStatus,
      reasons: getActiveReasonsForStatus(pendingStatus),
      isConfigured: Boolean(pendingStatus && getActiveReasonsForStatus(pendingStatus).length > 0)
    },
    {
      key: 'reschedule',
      title: 'Reschedule',
      description: 'Kunjungan perlu dijadwalkan ulang sesuai ketersediaan pelanggan atau kondisi teknis.',
      flowType: 'progress_report',
      matchedStatus: rescheduleStatus,
      reasons: getActiveReasonsForStatus(rescheduleStatus),
      isConfigured: Boolean(rescheduleStatus && getActiveReasonsForStatus(rescheduleStatus).length > 0)
    },
    {
      key: 'cancel',
      title: 'Cancel',
      description: 'Pekerjaan dibatalkan di lapangan berdasarkan permintaan pelanggan atau validasi kondisi lokasi.',
      flowType: 'progress_report',
      matchedStatus: cancelStatus,
      reasons: getActiveReasonsForStatus(cancelStatus),
      isConfigured: Boolean(cancelStatus && getActiveReasonsForStatus(cancelStatus).length > 0)
    }
  ];
}

export interface LocationExtraMeta {
  cluster: string;
  homepass: string;
  fatCode: string;
  fdtCode: string;
  rtRw: string;
  blokNomor: string;
}

function pickRecordString(
  record: Record<string, unknown> | undefined,
  keys: string[]
): string {
  if (!record || typeof record !== 'object') return '';
  for (const [rawKey, rawVal] of Object.entries(record)) {
    const norm = rawKey.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (keys.includes(norm) && isMeaningfulAddressValue(rawVal)) {
      return String(rawVal).trim();
    }
  }
  return '';
}

export function extractLocationExtraMeta(ticket?: Partial<Ticket> | null): LocationExtraMeta {
  if (!ticket) {
    return { cluster: '', homepass: '', fatCode: '', fdtCode: '', rtRw: '', blokNomor: '' };
  }
  const raw = (ticket as { rawColumns?: Record<string, unknown> }).rawColumns;
  const add = ticket.additionalFields as Record<string, unknown> | undefined;

  const cluster = isMeaningfulAddressValue(ticket.clusterName)
    ? String(ticket.clusterName).trim()
    : pickRecordString(raw, ['cluster', 'clustername']) ||
      pickRecordString(add, ['cluster', 'clustername']);

  const hpId = isMeaningfulAddressValue(ticket.homepassDetailId)
    ? String(ticket.homepassDetailId).trim()
    : pickRecordString(raw, ['homepassid', 'homepassdetailid', 'homepass']) ||
      pickRecordString(add, ['homepassid', 'homepassdetailid', 'homepass']);
  const hpType = isMeaningfulAddressValue(ticket.homepassType)
    ? String(ticket.homepassType).trim()
    : '';
  const homepass = [hpId, hpType].filter(Boolean).join(' · ');

  const fatCode = isMeaningfulAddressValue(ticket.fatCode || ticket.fat)
    ? String(ticket.fatCode || ticket.fat).trim()
    : '';
  const fdtCode = isMeaningfulAddressValue(ticket.fdtCode || ticket.fdt)
    ? String(ticket.fdtCode || ticket.fdt).trim()
    : '';

  const rt = pickRecordString(raw, ['rt']) || pickRecordString(add, ['rt']);
  const rw = pickRecordString(raw, ['rw']) || pickRecordString(add, ['rw']);
  const rtrwDirect = pickRecordString(raw, ['rtrw']) || pickRecordString(add, ['rtrw']);
  const rtRw = rtrwDirect || (rt || rw ? `RT ${rt || '-'} / RW ${rw || '-'}` : '');

  const blok = pickRecordString(raw, ['blok', 'block']) || pickRecordString(add, ['blok', 'block']);
  const nomor =
    pickRecordString(raw, ['norumah', 'nomorrumah', 'housenumber']) ||
    pickRecordString(add, ['norumah', 'nomorrumah', 'housenumber']);
  const blokNomor = [blok ? `Blok ${blok.replace(/^blok\s+/i, '')}` : '', nomor ? `No. ${nomor.replace(/^no\.?\s*/i, '')}` : '']
    .filter(Boolean)
    .join(' ');

  return { cluster, homepass, fatCode, fdtCode, rtRw, blokNomor };
}

export function formatFullviewTimeValue(iso?: string | null): string {
  if (!iso || !String(iso).trim()) return '-';
  const formatted = formatJakartaTimeOnly(iso);
  return formatted && formatted !== '-' ? `${formatted} WIB` : '-';
}

export type WorkOrderDisplayRole = 'installer' | 'leader' | 'dispatch' | 'super_admin';

export interface WorkOrderHeaderBadgeSpec {
  status: string;
  variant: 'wo_installer' | 'report';
  displayRole?: WorkOrderDisplayRole;
}

export interface WorkOrderHeaderStatusBadgesResolution {
  primaryWorkStatus: WorkOrderHeaderBadgeSpec;
  secondaryReportStatus: Exclude<CanonicalReportStatus, 'NONE'> | null;
  hasDuplicateStatusSuppressed: boolean;
}

/**
 * Presentation-layer deduplication for WO Detail & card status headers.
 * Prevents rendering redundant duplicate badges (e.g. `[COMPLETE]` + `[COMPLETE]`)
 * when `statusWOInstaller` and `canonicalReport` express the same terminal/report outcome,
 * while preserving both badges when they represent distinct operational states
 * (e.g. `IN PROGRESS` alongside a previous `PENDING` report) and keeping source fields intact.
 */
export function resolveWorkOrderHeaderStatusBadges(params: {
  statusWOInstaller?: string | null;
  canonicalReport?: CanonicalReportStatus | null;
  displayRole?: WorkOrderDisplayRole;
}): WorkOrderHeaderStatusBadgesResolution {
  const installerStatusRaw = String(params.statusWOInstaller || '').trim();
  const reportStatus =
    params.canonicalReport && params.canonicalReport !== 'NONE'
      ? params.canonicalReport
      : null;

  if (!reportStatus) {
    return {
      primaryWorkStatus: {
        status: installerStatusRaw || 'Assigned',
        variant: 'wo_installer',
        displayRole: params.displayRole
      },
      secondaryReportStatus: null,
      hasDuplicateStatusSuppressed: false
    };
  }

  const formattedInstaller = formatInstallerStatusDisplay(installerStatusRaw, params.displayRole);
  const installerVisual = resolveUnifiedStatusVisual(formattedInstaller, 'wo_installer');
  const reportVisual = resolveUnifiedStatusVisual(reportStatus, 'report');
  const installerCanonical = normalizeCanonicalReportStatus(installerStatusRaw);

  const isSameVisualLabel =
    installerVisual.label !== '-' && installerVisual.label === reportVisual.label;
  const isSameCanonicalOutcome =
    installerCanonical !== 'NONE' && installerCanonical === reportStatus;

  if (isSameVisualLabel || isSameCanonicalOutcome) {
    return {
      primaryWorkStatus: {
        status: reportStatus,
        variant: 'report'
      },
      secondaryReportStatus: null,
      hasDuplicateStatusSuppressed: true
    };
  }

  return {
    primaryWorkStatus: {
      status: installerStatusRaw || 'Assigned',
      variant: 'wo_installer',
      displayRole: params.displayRole
    },
    secondaryReportStatus: reportStatus,
    hasDuplicateStatusSuppressed: false
  };
}
