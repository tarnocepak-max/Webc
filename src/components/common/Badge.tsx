import React from 'react';
import { CalendarClock, CheckCircle2, Clock, FileText, RotateCcw, ShieldAlert } from 'lucide-react';
import {
  Ticket,
  WhatsAppConfirmationStatus,
  TicketStatusWOAgent,
  TicketStatusWOInstaller,
  WOApprovalStatus,
  UserRole
} from '../../types';
import { resolveTechnicianReportStatus } from '../../services/woLifecycleService';

export type StatusBadgeVariant =
  | 'auto'
  | 'assignment'
  | 'checkin'
  | 'report'
  | 'approval'
  | 'wo_agent'
  | 'wo_installer';

export type NeonStatusToneKey =
  | 'blue_neon'
  | 'amber_neon'
  | 'emerald_neon'
  | 'crimson_neon'
  | 'violet_glass'
  | 'slate_neutral'
  | 'slate_closed';

export interface NeonToneStyle {
  tone: NeonStatusToneKey;
  container: string;
  dot: string;
}

export interface UnifiedStatusVisualResolution {
  label: string;
  tone: NeonStatusToneKey;
  style: string;
  dot?: string;
}

export interface ApprovalOutcomeContext {
  dispatchApprovalStatus?: string | null;
  woAgentStatus?: string | null;
  reportStatus?: string | null;
}

export function formatInstallerStatusDisplay(rawStatus?: string | null, displayRole?: string): string {
  const clean = String(rawStatus || '').trim();
  const upper = clean.toUpperCase();
  if (displayRole === 'installer' && (upper === 'ASSIGNED' || upper === 'SUDAH ASSIGN')) {
    return 'REQUESTED';
  }
  return clean || 'Unassigned';
}

export const UNIFIED_NEON_TONES: Record<NeonStatusToneKey, NeonToneStyle> = {
  // RESCHEDULE -> Blue Neon (Biru)
  blue_neon: {
    tone: 'blue_neon',
    container:
      'bg-[#EFF6FF]/95 text-[#1D4ED8] border-[#60A5FA]/85 shadow-[0_2px_10px_-2px_rgba(37,99,235,0.26),0_0_0_1px_rgba(59,130,246,0.10),inset_0_1px_0_rgba(255,255,255,0.92)] dark:bg-sky-950/65 dark:text-sky-200 dark:border-sky-400/60 dark:shadow-[0_0_12px_-1px_rgba(56,189,248,0.34),inset_0_1px_0_rgba(186,230,253,0.18)]',
    dot: 'bg-[#2563EB] shadow-[0_0_6px_rgba(37,99,235,0.85)] dark:bg-sky-400 dark:shadow-[0_0_7px_rgba(56,189,248,0.95)]'
  },
  // PENDING / BUTUH APPROVAL -> Amber Neon (Kuning)
  amber_neon: {
    tone: 'amber_neon',
    container:
      'bg-[#FFFBEB]/95 text-[#B45309] border-[#FBBF24]/90 shadow-[0_2px_10px_-2px_rgba(217,119,6,0.24),0_0_0_1px_rgba(245,158,11,0.10),inset_0_1px_0_rgba(255,255,255,0.92)] dark:bg-amber-950/65 dark:text-amber-200 dark:border-amber-400/60 dark:shadow-[0_0_12px_-1px_rgba(251,191,36,0.32),inset_0_1px_0_rgba(253,230,138,0.18)]',
    dot: 'bg-[#D97706] shadow-[0_0_6px_rgba(217,119,6,0.85)] dark:bg-amber-400 dark:shadow-[0_0_7px_rgba(251,191,36,0.95)]'
  },
  // DONE / COMPLETE / APPROVED -> Emerald Neon (Hijau)
  emerald_neon: {
    tone: 'emerald_neon',
    container:
      'bg-[#ECFDF5]/95 text-[#047857] border-[#34D399]/85 shadow-[0_2px_10px_-2px_rgba(16,185,129,0.24),0_0_0_1px_rgba(16,185,129,0.10),inset_0_1px_0_rgba(255,255,255,0.92)] dark:bg-emerald-950/65 dark:text-emerald-200 dark:border-emerald-400/60 dark:shadow-[0_0_12px_-1px_rgba(52,211,153,0.32),inset_0_1px_0_rgba(167,243,208,0.18)]',
    dot: 'bg-[#059669] shadow-[0_0_6px_rgba(5,150,105,0.85)] dark:bg-emerald-400 dark:shadow-[0_0_7px_rgba(52,211,153,0.95)]'
  },
  // CANCEL / REJECTED / REVISION -> Crimson Neon (Merah)
  crimson_neon: {
    tone: 'crimson_neon',
    container:
      'bg-[#FFF1F2]/95 text-[#BE123C] border-[#FB7185]/85 shadow-[0_2px_10px_-2px_rgba(225,29,72,0.24),0_0_0_1px_rgba(244,63,94,0.10),inset_0_1px_0_rgba(255,255,255,0.92)] dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-400/60 dark:shadow-[0_0_12px_-1px_rgba(251,113,133,0.34),inset_0_1px_0_rgba(254,205,211,0.16)]',
    dot: 'bg-[#E11D48] shadow-[0_0_6px_rgba(225,29,72,0.85)] dark:bg-rose-400 dark:shadow-[0_0_7px_rgba(251,113,133,0.95)]'
  },
  // Intermediate operational progress (ASSIGNED / IN PROGRESS / CHECK-IN / ON SITE / EN ROUTE)
  violet_glass: {
    tone: 'violet_glass',
    container:
      'bg-[#F3F0FF]/92 text-[var(--theme-primary-deep)] border-[#A78BFA]/75 shadow-[0_2px_8px_-2px_rgba(var(--theme-primary-rgb),0.20),inset_0_1px_0_rgba(255,255,255,0.90)] dark:bg-[#2E1459]/75 dark:text-[#E9D5FF] dark:border-[#A380FE]/55 dark:shadow-[0_0_10px_-1px_rgba(163,128,254,0.28),inset_0_1px_0_rgba(238,219,255,0.15)]',
    dot: 'bg-[var(--theme-primary)] shadow-[0_0_5px_rgba(var(--theme-primary-rgb),0.75)] dark:bg-[#C084FC] dark:shadow-[0_0_6px_rgba(192,132,252,0.85)]'
  },
  // Neutral / Unassigned / Empty
  slate_neutral: {
    tone: 'slate_neutral',
    container:
      'bg-[var(--theme-surface-soft)]/92 text-[var(--theme-text-secondary)] border-[#CBD5E1]/85 shadow-[0_1px_4px_-1px_rgba(var(--theme-text-rgb),0.08),inset_0_1px_0_rgba(255,255,255,0.90)] dark:bg-slate-800/75 dark:text-slate-300 dark:border-slate-600/70 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
    dot: 'bg-[var(--theme-text-muted)] dark:bg-slate-400'
  },
  // Closed WO State
  slate_closed: {
    tone: 'slate_closed',
    container:
      'bg-[var(--theme-text-primary)] text-white border-[#3B506B] shadow-[0_2px_8px_-2px_rgba(var(--theme-text-rgb),0.28),inset_0_1px_0_rgba(255,255,255,0.20)] dark:bg-slate-900/90 dark:text-slate-100 dark:border-slate-500/60 dark:shadow-[0_0_8px_rgba(148,163,184,0.18),inset_0_1px_0_rgba(255,255,255,0.12)]',
    dot: 'bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.75)]'
  }
};

export function getNeonBadgeToneClasses(tone: NeonStatusToneKey): NeonToneStyle {
  return UNIFIED_NEON_TONES[tone] || UNIFIED_NEON_TONES.slate_neutral;
}

function buildVisual(
  label: string,
  tone: NeonStatusToneKey,
  showDot = true
): UnifiedStatusVisualResolution {
  const palette = getNeonBadgeToneClasses(tone);
  return {
    label,
    tone: palette.tone,
    style: palette.container,
    dot: showDot ? palette.dot : undefined
  };
}

function resolveOutcomeCategoryFromValue(rawValue?: string | null): 'DONE' | 'PENDING' | 'RESCHEDULE' | 'CANCEL' | null {
  const u = String(rawValue || '').trim().toUpperCase();
  if (!u || u === '-' || u === 'NONE') return null;
  if (u.includes('CANCEL') || u.includes('FAILED') || u.includes('BATAL')) return 'CANCEL';
  if (u.includes('RESCHEDULE') || u === 'RESCH') return 'RESCHEDULE';
  if (u.includes('PENDING') || u.includes('TERTUNDA') || u.includes('KENDALA')) return 'PENDING';
  if (
    u.includes('DONE') ||
    u.includes('COMPLETE') ||
    u.includes('INSTALLED') ||
    u.includes('RESOLVED') ||
    u.includes('BERHASIL')
  ) {
    return 'DONE';
  }
  return null;
}

export function resolveUnifiedStatusVisual(
  rawStatus?: string | null,
  variant: StatusBadgeVariant = 'auto',
  context?: ApprovalOutcomeContext
): UnifiedStatusVisualResolution {
  const s = String(rawStatus || '').trim();
  const u = s.toUpperCase();

  if (!s || u === '-' || u === 'NONE') {
    return buildVisual('-', 'slate_neutral', false);
  }

  // 1. Compound Dispatch Approval Outcomes (highest specificity)
  if (u === 'APPROVED - DONE' || u === 'APPROVED-DONE') {
    return buildVisual('APPROVED - DONE', 'emerald_neon');
  }
  if (u === 'APPROVED - PENDING' || u === 'APPROVED-PENDING') {
    return buildVisual('APPROVED - PENDING', 'amber_neon');
  }
  if (u === 'APPROVED - RESCHEDULE' || u === 'APPROVED-RESCHEDULE') {
    return buildVisual('APPROVED - RESCHEDULE', 'blue_neon');
  }
  if (u === 'APPROVED - CANCEL' || u === 'APPROVED-CANCEL' || u === 'APPROVED - CANCELLED') {
    return buildVisual('APPROVED - CANCEL', 'crimson_neon');
  }

  // 2. Plain APPROVED with optional Dispatch / WO Agent / Report context
  if (u === 'APPROVED') {
    const explicitDispatch = String(context?.dispatchApprovalStatus || '').trim();
    const explicitUpper = explicitDispatch.toUpperCase();
    const outcome =
      resolveOutcomeCategoryFromValue(explicitDispatch) ||
      resolveOutcomeCategoryFromValue(context?.woAgentStatus) ||
      resolveOutcomeCategoryFromValue(context?.reportStatus);

    if (outcome === 'RESCHEDULE') {
      return buildVisual('APPROVED - RESCHEDULE', 'blue_neon');
    }
    if (outcome === 'PENDING') {
      return buildVisual('APPROVED - PENDING', 'amber_neon');
    }
    if (outcome === 'CANCEL') {
      return buildVisual('APPROVED - CANCEL', 'crimson_neon');
    }
    if (explicitUpper === 'APPROVED - DONE') {
      return buildVisual('APPROVED - DONE', 'emerald_neon');
    }
    return buildVisual('APPROVED', 'emerald_neon');
  }

  if (u === 'VERIFIED' || u === 'TERVERIFIKASI') {
    return buildVisual('VERIFIED', 'blue_neon');
  }

  // 3. Waiting Approval & Revision / Rejected
  if (
    u === 'BUTUH APPROVAL' ||
    u === 'WAITING APPROVAL' ||
    u === 'PENDING APPROVAL' ||
    u === 'MENUNGGU APPROVAL' ||
    u === 'MENUNGGU QC DISPATCH'
  ) {
    const label = u === 'WAITING APPROVAL' ? 'WAITING APPROVAL' : 'BUTUH APPROVAL';
    return buildVisual(label, 'amber_neon');
  }

  if (
    u === 'REJECTED' ||
    u === 'REVISI' ||
    u === 'REVISION' ||
    u === 'REVISION / REJECTED' ||
    u === 'PERLU REVISI'
  ) {
    return buildVisual('REVISION / REJECTED', 'crimson_neon');
  }

  // 4. CLOSED
  if (u === 'CLOSED' || u === 'WO CLOSED') {
    return buildVisual('CLOSED', 'slate_closed');
  }

  // 5. CANCEL -> Crimson Neon
  if (
    u === 'CANCEL' ||
    u === 'CANCELLED' ||
    u === 'CANCELED' ||
    u === 'FAILED / CANCELLED' ||
    u === 'FAILED' ||
    u === 'BATAL'
  ) {
    if (variant === 'wo_installer' && u === 'FAILED / CANCELLED') {
      return buildVisual('FAILED / CANCELLED', 'crimson_neon');
    }
    if (variant === 'wo_agent' && (u === 'CANCELLED' || u === 'CANCELED')) {
      return buildVisual('CANCELLED', 'crimson_neon');
    }
    return buildVisual('CANCEL', 'crimson_neon');
  }

  // 6. RESCHEDULE -> Blue Neon
  if (u.includes('RESCHEDULE') || u === 'RESCH') {
    return buildVisual('RESCHEDULE', 'blue_neon');
  }

  // 7. PENDING -> Amber Neon
  if (u === 'PENDING' || u === 'PENDING TECHNICAL' || u.includes('TERTUNDA')) {
    if (variant === 'wo_installer' && u === 'PENDING TECHNICAL') {
      return buildVisual('PENDING TECHNICAL', 'amber_neon');
    }
    return buildVisual('PENDING', 'amber_neon');
  }

  // 8. DONE / COMPLETE -> Emerald Neon
  if (
    u === 'DONE' ||
    u === 'COMPLETE' ||
    u === 'COMPLETED' ||
    u === 'INSTALLED' ||
    u === 'RESOLVED' ||
    u === 'SELESAI' ||
    u === 'CHECK-OUT'
  ) {
    if (u === 'SELESAI' || u === 'CHECK-OUT') {
      return buildVisual('CHECK-OUT', 'emerald_neon');
    }
    if (variant === 'wo_installer' && (u === 'COMPLETED' || u === 'INSTALLED')) {
      return buildVisual(u, 'emerald_neon');
    }
    if (variant === 'wo_agent' && (u === 'DONE' || u === 'RESOLVED')) {
      return buildVisual(u, 'emerald_neon');
    }
    return buildVisual(u === 'DONE' ? 'DONE' : u === 'RESOLVED' ? 'RESOLVED' : 'COMPLETE', 'emerald_neon');
  }

  // 9. Intermediate Operational Progress -> Violet Glass
  if (u === 'ASSIGNED' || u === 'SUDAH ASSIGN' || u === 'REQUESTED') {
    return buildVisual(u === 'REQUESTED' ? 'REQUESTED' : 'ASSIGNED', 'violet_glass');
  }
  if (
    u === 'CHECK-IN' ||
    u === 'SUDAH CHECK-IN' ||
    u === 'PROGRESS' ||
    u === 'IN PROGRESS' ||
    u === 'ON SITE' ||
    u === 'EN ROUTE' ||
    u === 'SEDANG DIKERJAKAN'
  ) {
    const label =
      variant === 'checkin'
        ? 'CHECK-IN · PROGRESS'
        : u === 'IN PROGRESS'
        ? 'IN PROGRESS'
        : u === 'PROGRESS'
        ? 'PROGRESS'
        : u;
    return buildVisual(label, 'violet_glass');
  }

  // 10. UNASSIGNED / BELUM CHECK-IN -> Neutral Slate Glass
  if (u === 'UNASSIGNED' || u === 'BELUM ASSIGN' || u === 'BELUM CHECK-IN' || u === 'BELUM TERDISTRIBUSI') {
    return buildVisual(u, 'slate_neutral');
  }

  return buildVisual(u, 'slate_neutral', false);
}

export const UNIFIED_BADGE_BASE_CLASS =
  'inline-flex items-center gap-1 sm:gap-1.5 font-bold uppercase tracking-wide tabular-nums border rounded-full whitespace-nowrap max-w-full min-w-0 shrink-0 transition-all duration-200 backdrop-blur-sm';

interface StatusBadgeProps {
  status?: string | null;
  variant?: StatusBadgeVariant;
  size?: 'xs' | 'sm';
  className?: string;
  displayRole?: 'installer' | 'leader' | 'dispatch' | 'super_admin';
  dispatchApprovalStatus?: string | null;
  woAgentStatus?: string | null;
  reportStatus?: string | null;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  variant = 'auto',
  size = 'xs',
  className = '',
  displayRole,
  dispatchApprovalStatus,
  woAgentStatus,
  reportStatus
}) => {
  const effectiveStatus = formatInstallerStatusDisplay(status, displayRole);
  const { label, style, dot } = resolveUnifiedStatusVisual(effectiveStatus || '-', variant, {
    dispatchApprovalStatus,
    woAgentStatus,
    reportStatus
  });
  const sizeClass =
    size === 'sm'
      ? 'px-2.5 py-1 text-[11px] leading-[15px]'
      : 'px-2 sm:px-2.5 py-0.5 text-[9.5px] sm:text-[10px] leading-[13px] sm:leading-[14px]';

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${sizeClass} ${style} ${className}`}>
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-200 ${dot}`} />}
      <span className="truncate">{label}</span>
    </span>
  );
};

export const StatusAgentBadge: React.FC<{
  status: TicketStatusWOAgent | string;
  size?: 'xs' | 'sm';
  className?: string;
}> = ({ status, size = 'xs', className = '' }) => {
  const norm = String(status || '').trim() || 'Pending';
  const { label, style, dot } = resolveUnifiedStatusVisual(norm, 'wo_agent');
  const sizeClass =
    size === 'sm'
      ? 'px-2.5 py-1 text-[11px] leading-[15px]'
      : 'px-2 sm:px-2.5 py-0.5 text-[9.5px] sm:text-[10px] leading-[13px] sm:leading-[14px]';

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${sizeClass} ${style} ${className}`}>
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-200 ${dot}`} />}
      <span className="truncate">{label}</span>
    </span>
  );
};

export const StatusInstallerBadge: React.FC<{
  status: TicketStatusWOInstaller | string;
  displayRole?: 'installer' | 'leader' | 'dispatch' | 'super_admin';
  size?: 'xs' | 'sm';
  className?: string;
}> = ({ status, displayRole, size = 'xs', className = '' }) => {
  const norm = formatInstallerStatusDisplay(status, displayRole);
  const { label, style, dot } = resolveUnifiedStatusVisual(norm, 'wo_installer');
  const sizeClass =
    size === 'sm'
      ? 'px-2.5 py-1 text-[11px] leading-[15px]'
      : 'px-2 sm:px-2.5 py-0.5 text-[9.5px] sm:text-[10px] leading-[13px] sm:leading-[14px]';

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${sizeClass} ${style} ${className}`}>
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-200 ${dot}`} />}
      <span className="truncate">{label}</span>
    </span>
  );
};

export const StatusWhatsAppBadge: React.FC<{ status: WhatsAppConfirmationStatus }> = ({ status }) => {
  const configs: Record<WhatsAppConfirmationStatus, { label: string; tone: NeonStatusToneKey }> = {
    'not_prepared': { label: 'NOT PREPARED', tone: 'slate_neutral' },
    'ready': { label: 'READY', tone: 'blue_neon' },
    'opened_in_whatsapp': { label: 'OPENED', tone: 'amber_neon' },
    'awaiting_confirmation': { label: 'AWAITING CONFIRMATION', tone: 'violet_glass' },
    'confirmed': { label: 'CONFIRMED', tone: 'emerald_neon' },
    'reschedule_requested': { label: 'RESCHEDULE', tone: 'blue_neon' },
    'unreachable': { label: 'UNREACHABLE', tone: 'crimson_neon' },
    'invalid_number': { label: 'INVALID PHONE', tone: 'crimson_neon' },
    'cancelled': { label: 'CANCELLED', tone: 'slate_neutral' }
  };

  const item = configs[status] || configs.not_prepared;
  const palette = getNeonBadgeToneClasses(item.tone);

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} px-2 sm:px-2.5 py-0.5 text-[9.5px] sm:text-[10px] leading-[13px] sm:leading-[14px] ${palette.container}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${palette.dot}`} />
      <span className="truncate">{item.label}</span>
    </span>
  );
};

export const StatusApprovalBadge: React.FC<{
  status?: WOApprovalStatus | string | null;
  dispatchApprovalStatus?: string | null;
  woAgentStatus?: string | null;
  reportStatus?: string | null;
  size?: 'xs' | 'sm';
  className?: string;
}> = ({
  status,
  dispatchApprovalStatus,
  woAgentStatus,
  reportStatus,
  size = 'xs',
  className = ''
}) => {
  const primaryRaw = String(status || '').trim();
  const secondaryRaw = String(dispatchApprovalStatus || '').trim();
  if ((!primaryRaw || primaryRaw === 'NONE') && (!secondaryRaw || secondaryRaw === 'NONE')) {
    return null;
  }

  const effectivePrimary =
    primaryRaw && primaryRaw.toUpperCase() !== 'NONE'
      ? primaryRaw
      : secondaryRaw;

  const { label, style, dot } = resolveUnifiedStatusVisual(effectivePrimary, 'approval', {
    dispatchApprovalStatus: secondaryRaw || undefined,
    woAgentStatus,
    reportStatus
  });

  const sizeClass =
    size === 'sm'
      ? 'px-2.5 py-1 text-[11px] leading-[15px]'
      : 'px-2 sm:px-2.5 py-0.5 text-[9.5px] sm:text-[10px] leading-[13px] sm:leading-[14px]';

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${sizeClass} ${style} ${className}`}>
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-200 ${dot}`} />}
      <span className="truncate">{label}</span>
    </span>
  );
};

// ============================================================================
// UNIFIED 3D ROLE BADGE DESIGN SYSTEM
// ============================================================================

export type UnifiedRoleBadgeToneKey =
  | 'super_admin'
  | 'dispatch'
  | 'leader'
  | 'installer'
  | 'default';

export interface UnifiedRoleBadgeToneStyle {
  tone: UnifiedRoleBadgeToneKey;
  defaultLabel: string;
  container: string;
  dot: string;
}

export interface UnifiedRoleBadgeVisualResolution {
  roleKey: UnifiedRoleBadgeToneKey;
  label: string;
  baseClass: string;
  sizeClass: string;
  containerClass: string;
  dotClass: string;
}

export const UNIFIED_ROLE_BADGE_BASE_CLASS =
  'inline-flex items-center gap-1.5 rounded-full border font-bold normal-case tracking-[0.01em] whitespace-nowrap max-w-full min-w-0 shrink-0 transition-all duration-150 select-none';

export const UNIFIED_ROLE_BADGE_SIZE_CLASSES: Record<'xs' | 'sm', string> = {
  sm: 'px-2.5 py-1 min-h-[24px] text-[10.5px] leading-[14px]',
  xs: 'px-2 py-0.5 min-h-[20px] text-[9.5px] leading-[13px]'
};

export const UNIFIED_ROLE_BADGE_TONES: Record<UnifiedRoleBadgeToneKey, UnifiedRoleBadgeToneStyle> = {
  // Superadmin: Deep Purple Gradient + White Text + Light Lavender Dot + Purple Border & 3D Shadow
  super_admin: {
    tone: 'super_admin',
    defaultLabel: 'Superadmin',
    container:
      'bg-gradient-to-b from-[#715FD6] to-[#5145A6] text-white border-[#41358C] shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_1.5px_0_#372C7A,0_3px_8px_-2px_rgba(81,69,166,0.34)] dark:from-[#7C3AED] dark:to-[#58149C] dark:text-white dark:border-[#A78BFA]/55 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_1.5px_0_#2F0A57,0_3px_8px_-2px_rgba(88,20,156,0.45)]',
    dot: 'bg-[#EDE9FE] shadow-[0_0_4px_rgba(255,255,255,0.65)] dark:bg-[#E9D5FF]'
  },
  // Dispatch: Deep Teal Gradient + White Text + Light Mint Dot + Teal Border & 3D Shadow
  dispatch: {
    tone: 'dispatch',
    defaultLabel: 'Dispatch',
    container:
      'bg-gradient-to-b from-[#348998] to-[#236572] text-white border-[#1A505B] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_1.5px_0_#15434C,0_3px_8px_-2px_rgba(35,101,114,0.32)] dark:from-[#0F766E] dark:to-[#115E59] dark:text-white dark:border-[#2DD4BF]/50 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1.5px_0_#07312E,0_3px_8px_-2px_rgba(15,118,110,0.42)]',
    dot: 'bg-[#D8F0F0] shadow-[0_0_4px_rgba(216,240,240,0.65)] dark:bg-[#CCFBF1]'
  },
  // Leader Area: Soft Lavender Surface + Purple Text + Purple Dot + Lavender Dimensional Border & Soft 3D Shadow
  leader: {
    tone: 'leader',
    defaultLabel: 'Leader Area',
    container:
      'bg-gradient-to-b from-[#F7F4FF] to-[#EAE5FF] text-[#5145A6] border-[#C5BBEF] shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_1.5px_0_#BEB3EC,0_3px_6px_-2px_rgba(81,69,166,0.16)] dark:from-[#3D1D72] dark:to-[#2B1255] dark:text-[#E9D5FF] dark:border-[#8B5CF6]/55 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_1.5px_0_#190934,0_3px_8px_-2px_rgba(0,0,0,0.40)]',
    dot: 'bg-[#6657C8] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.45)] dark:bg-[#D8B4FE]'
  },
  // Installer: Soft Mint Surface + Deep Teal Text + Teal Dot + Mint Dimensional Border & Soft 3D Shadow
  installer: {
    tone: 'installer',
    defaultLabel: 'Installer',
    container:
      'bg-gradient-to-b from-[#F2FCFC] to-[#D8F0F0] text-[#1D5E6B] border-[#9AD2D6] shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_1.5px_0_#8CC8CD,0_3px_6px_-2px_rgba(30,94,107,0.15)] dark:from-[#154A4C] dark:to-[#0F3638] dark:text-[#A7F3D0] dark:border-[#2DD4BF]/45 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_1.5px_0_#082426,0_3px_8px_-2px_rgba(0,0,0,0.40)]',
    dot: 'bg-[#217787] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.45)] dark:bg-[#5EEAD4]'
  },
  // Unknown / Other Role Fallback: Consistent 3D Soft Slate Pill
  default: {
    tone: 'default',
    defaultLabel: 'User',
    container:
      'bg-gradient-to-b from-[#F8FAFC] to-[#E2E8F0] text-[#334155] border-[#CBD5E1] shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_1.5px_0_#B8C4D4,0_3px_6px_-2px_rgba(51,65,85,0.12)] dark:from-[#2A2044] dark:to-[#1E1635] dark:text-[#D9CCF2] dark:border-[#4C3C78] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1.5px_0_#110B22,0_3px_8px_-2px_rgba(0,0,0,0.35)]',
    dot: 'bg-[#64748B] dark:bg-[#A79BC0]'
  }
};

export function resolveUnifiedRoleBadgeVisual(
  role?: UserRole | string | null,
  customLabel?: string,
  size: 'xs' | 'sm' = 'sm'
): UnifiedRoleBadgeVisualResolution {
  const raw = String(role || '').trim();
  const norm = raw.toLowerCase().replace(/[\s-]+/g, '_');

  let toneKey: UnifiedRoleBadgeToneKey = 'default';
  if (norm === 'super_admin' || norm === 'superadmin') {
    toneKey = 'super_admin';
  } else if (norm === 'dispatch' || norm === 'dispatch_ops') {
    toneKey = 'dispatch';
  } else if (norm === 'leader' || norm === 'leader_area') {
    toneKey = 'leader';
  } else if (norm === 'installer') {
    toneKey = 'installer';
  }

  const palette = UNIFIED_ROLE_BADGE_TONES[toneKey];
  const fallbackLabel = raw ? raw.replace(/_/g, ' ') : palette.defaultLabel;
  const label =
    customLabel && customLabel.trim()
      ? customLabel.trim()
      : toneKey === 'default'
      ? fallbackLabel
      : palette.defaultLabel;

  return {
    roleKey: toneKey,
    label,
    baseClass: UNIFIED_ROLE_BADGE_BASE_CLASS,
    sizeClass: UNIFIED_ROLE_BADGE_SIZE_CLASSES[size],
    containerClass: palette.container,
    dotClass: palette.dot
  };
}

export interface RoleBadgeProps {
  role?: UserRole | string | null;
  label?: string;
  size?: 'xs' | 'sm';
  interactive?: boolean;
  className?: string;
  title?: string;
}

export const RoleBadge: React.FC<RoleBadgeProps> = ({
  role,
  label,
  size = 'sm',
  interactive = false,
  className = '',
  title
}) => {
  const visual = resolveUnifiedRoleBadgeVisual(role, label, size);
  const interactiveClass = interactive
    ? 'hover:-translate-y-[0.5px] hover:brightness-[1.03] active:translate-y-[0.5px] cursor-pointer'
    : '';

  return (
    <span
      data-role-badge={visual.roleKey}
      title={title || visual.label}
      className={`${visual.baseClass} ${visual.sizeClass} ${visual.containerClass} ${interactiveClass} ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-150 ${visual.dotClass}`}
      />
      <span>{visual.label}</span>
    </span>
  );
};

export interface StatusReportTeknisiBadgeProps {
  ticket: Ticket | null | undefined;
  showPrefixLabel?: boolean;
  size?: 'xs' | 'sm';
  className?: string;
}

export const StatusReportTeknisiBadge: React.FC<StatusReportTeknisiBadgeProps> = ({
  ticket,
  showPrefixLabel = true,
  size = 'xs',
  className = ''
}) => {
  const resolved = resolveTechnicianReportStatus(ticket);
  const palette = getNeonBadgeToneClasses(resolved.tone);

  const IconComp =
    resolved.key === 'REPORT_SUBMITTED'
      ? CheckCircle2
      : resolved.key === 'REPORT_PENDING'
      ? Clock
      : resolved.key === 'REPORT_RESCHEDULE'
      ? CalendarClock
      : resolved.key === 'REPORT_UNSUCCESS'
      ? ShieldAlert
      : resolved.key === 'REPORT_REVISION'
      ? RotateCcw
      : FileText;

  const badgeSizeClass =
    size === 'sm'
      ? 'px-2.5 py-1 text-[10.5px] leading-[15px]'
      : 'px-2 sm:px-2.5 py-0.5 text-[10px] leading-[14px]';

  return (
    <div
      data-testid="status-report-teknisi-badge"
      data-report-status-key={resolved.key}
      title={resolved.detail}
      className={`inline-flex flex-wrap items-center gap-1.5 max-w-full ${className}`.trim()}
    >
      {showPrefixLabel && (
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#cabde8] whitespace-nowrap">
          STATUS REPORT TEKNISI
        </span>
      )}
      <span
        className={`${UNIFIED_BADGE_BASE_CLASS} ${badgeSizeClass} ${palette.container}`}
      >
        <IconComp className="w-3 h-3 shrink-0" />
        <span className="truncate">{resolved.label}</span>
      </span>
    </div>
  );
};



