import React from 'react';
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Minus,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  XCircle
} from 'lucide-react';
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

/** Canonical 6 semantic status tones backed by --mj-status-* tokens */
export type SemanticStatusToneKey =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'assigned'
  | 'closed';

/** Legacy tone union retained for backward compatibility across existing consumers */
export type NeonStatusToneKey =
  | 'slate_neutral'
  | 'violet_glass'
  | 'cyan_neon'
  | 'fuchsia_neon'
  | 'indigo_neon'
  | 'orange_neon'
  | 'lime_neon'
  | 'pink_neon'
  | 'emerald_neon'
  | 'amber_neon'
  | 'blue_neon'
  | 'crimson_neon'
  | 'slate_closed';

export interface NeonToneStyle {
  tone: NeonStatusToneKey;
  semanticTone: SemanticStatusToneKey;
  container: string;
  dot: string;
}

export interface UnifiedStatusVisualResolution {
  label: string;
  tone: NeonStatusToneKey;
  style: string;
  dot?: string;
  hidden?: boolean;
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

export const SEMANTIC_STATUS_TONES: Record<
  SemanticStatusToneKey,
  { container: string; dot: string }
> = {
  // COMPLETE / DONE / APPROVED -> Success (Emerald)
  success: {
    container:
      'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border-[var(--mj-status-success-border)]',
    dot: 'bg-[var(--mj-status-success-dot)]'
  },
  // PENDING / BUTUH APPROVAL -> Warning (Amber)
  warning: {
    container:
      'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border-[var(--mj-status-warning-border)]',
    dot: 'bg-[var(--mj-status-warning-dot)]'
  },
  // CANCEL / FAILED / REVISION / REJECTED -> Danger (Rose/Red)
  danger: {
    container:
      'bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)] border-[var(--mj-status-danger-border)]',
    dot: 'bg-[var(--mj-status-danger-dot)]'
  },
  // RESCHEDULE / CHECK-IN / EN ROUTE / IN PROGRESS -> Info (Blue)
  info: {
    container:
      'bg-[var(--mj-status-info-bg)] text-[var(--mj-status-info-text)] border-[var(--mj-status-info-border)]',
    dot: 'bg-[var(--mj-status-info-dot)]'
  },
  // ASSIGNED / REQUESTED -> Purple / Lilac (Brand)
  assigned: {
    container:
      'bg-[var(--mj-status-assigned-bg)] text-[var(--mj-status-assigned-text)] border-[var(--mj-status-assigned-border)]',
    dot: 'bg-[var(--mj-status-assigned-dot)]'
  },
  // CLOSED / UNASSIGNED / NEUTRAL -> Slate
  closed: {
    container:
      'bg-[var(--mj-status-closed-bg)] text-[var(--mj-status-closed-text)] border-[var(--mj-status-closed-border)]',
    dot: 'bg-[var(--mj-status-closed-dot)]'
  }
};

export const LEGACY_TONE_ALIAS_MAP: Record<NeonStatusToneKey, SemanticStatusToneKey> = {
  emerald_neon: 'success',
  lime_neon: 'success',
  amber_neon: 'warning',
  orange_neon: 'warning',
  crimson_neon: 'danger',
  pink_neon: 'danger',
  blue_neon: 'info',
  cyan_neon: 'info',
  fuchsia_neon: 'info',
  indigo_neon: 'info',
  violet_glass: 'assigned',
  slate_closed: 'closed',
  slate_neutral: 'closed'
};

function aliasTone(tone: NeonStatusToneKey): NeonToneStyle {
  const semanticTone = LEGACY_TONE_ALIAS_MAP[tone];
  const base = SEMANTIC_STATUS_TONES[semanticTone];
  return {
    tone,
    semanticTone,
    container: base.container,
    dot: base.dot
  };
}

export const UNIFIED_NEON_TONES: Record<NeonStatusToneKey, NeonToneStyle> = {
  slate_neutral: aliasTone('slate_neutral'),
  violet_glass: aliasTone('violet_glass'),
  cyan_neon: aliasTone('cyan_neon'),
  fuchsia_neon: aliasTone('fuchsia_neon'),
  indigo_neon: aliasTone('indigo_neon'),
  orange_neon: aliasTone('orange_neon'),
  lime_neon: aliasTone('lime_neon'),
  pink_neon: aliasTone('pink_neon'),
  emerald_neon: aliasTone('emerald_neon'),
  amber_neon: aliasTone('amber_neon'),
  blue_neon: aliasTone('blue_neon'),
  crimson_neon: aliasTone('crimson_neon'),
  slate_closed: aliasTone('slate_closed')
};

export function getSemanticBadgeToneClasses(tone: SemanticStatusToneKey) {
  return SEMANTIC_STATUS_TONES[tone] || SEMANTIC_STATUS_TONES.closed;
}

export function getNeonBadgeToneClasses(tone: NeonStatusToneKey): NeonToneStyle {
  return UNIFIED_NEON_TONES[tone] || UNIFIED_NEON_TONES.slate_neutral;
}

function getStatusIndicatorIcon(
  tone: NeonStatusToneKey,
  label: string
): React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }> {
  const semantic = LEGACY_TONE_ALIAS_MAP[tone] || 'closed';
  const upper = label.toUpperCase();
  if (semantic === 'success') return CheckCircle2;
  if (semantic === 'warning') return Clock;
  if (semantic === 'danger') {
    return upper.includes('REVIS') || upper.includes('REJECT') ? RotateCcw : XCircle;
  }
  if (semantic === 'info') {
    return upper.includes('RESCH') ? CalendarClock : Activity;
  }
  if (semantic === 'assigned') return UserCheck;
  return upper.includes('CLOSED') ? Lock : Minus;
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
    if (explicitUpper === 'APPROVED - DONE' || outcome === 'DONE') {
      return buildVisual('APPROVED - DONE', 'emerald_neon');
    }
    return buildVisual('APPROVED', 'lime_neon');
  }

  // Suppressed WO VERIFIED badge (history actionType/text & proof chips remain unaffected)
  if (u === 'VERIFIED' || u === 'TERVERIFIKASI') {
    return {
      label: '',
      tone: 'slate_neutral',
      style: '',
      hidden: true
    };
  }

  // 3. Waiting Approval -> Orange Neon & Revision / Rejected -> Pink Neon
  if (
    u === 'BUTUH APPROVAL' ||
    u === 'WAITING APPROVAL' ||
    u === 'PENDING APPROVAL' ||
    u === 'MENUNGGU APPROVAL' ||
    u === 'MENUNGGU QC DISPATCH'
  ) {
    const label = u === 'WAITING APPROVAL' ? 'WAITING APPROVAL' : 'BUTUH APPROVAL';
    return buildVisual(label, 'orange_neon');
  }

  if (
    u === 'REJECTED' ||
    u === 'REVISI' ||
    u === 'REVISION' ||
    u === 'REVISION / REJECTED' ||
    u === 'PERLU REVISI'
  ) {
    return buildVisual('REVISION / REJECTED', 'pink_neon');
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

  // 9. Operational progress states with distinct colors
  if (u === 'ASSIGNED' || u === 'SUDAH ASSIGN' || u === 'REQUESTED') {
    return buildVisual(u === 'REQUESTED' ? 'REQUESTED' : 'ASSIGNED', 'violet_glass');
  }
  if (u === 'EN ROUTE') {
    const label = variant === 'checkin' ? 'CHECK-IN · PROGRESS' : 'EN ROUTE';
    return buildVisual(label, 'cyan_neon');
  }
  if (u === 'ON SITE' || u === 'CHECK-IN' || u === 'SUDAH CHECK-IN') {
    const label = variant === 'checkin' ? 'CHECK-IN · PROGRESS' : u;
    return buildVisual(label, 'fuchsia_neon');
  }
  if (u === 'PROGRESS' || u === 'IN PROGRESS' || u === 'SEDANG DIKERJAKAN') {
    const label =
      variant === 'checkin'
        ? 'CHECK-IN · PROGRESS'
        : u === 'IN PROGRESS'
        ? 'IN PROGRESS'
        : u === 'PROGRESS'
        ? 'PROGRESS'
        : u;
    return buildVisual(label, 'indigo_neon');
  }

  // 10. UNASSIGNED / BELUM CHECK-IN -> Neutral Slate Glass
  if (u === 'UNASSIGNED' || u === 'BELUM ASSIGN' || u === 'BELUM CHECK-IN' || u === 'BELUM TERDISTRIBUSI') {
    return buildVisual(u, 'slate_neutral');
  }

  return buildVisual(u, 'slate_neutral', false);
}

export const UNIFIED_BADGE_BASE_CLASS =
  'inline-flex items-center gap-1 font-semibold uppercase tracking-[0.02em] tabular-nums border rounded-full whitespace-nowrap max-w-full min-w-0 shrink-0 transition-colors duration-150';

const STATUS_BADGE_SIZE_CLASSES: Record<'xs' | 'sm', string> = {
  sm: 'px-2.5 py-1 text-[11px] sm:text-xs leading-[15px]',
  xs: 'px-2 py-0.5 text-[11px] leading-[15px]'
};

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
  const visual = resolveUnifiedStatusVisual(effectiveStatus || '-', variant, {
    dispatchApprovalStatus,
    woAgentStatus,
    reportStatus
  });
  if (visual.hidden || !visual.label) {
    return null;
  }
  const { label, style, dot, tone } = visual;
  const IconComp = dot ? getStatusIndicatorIcon(tone, label) : null;

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${STATUS_BADGE_SIZE_CLASSES[size]} ${style} ${className}`}>
      {IconComp && <IconComp aria-hidden className="w-3 h-3 shrink-0" />}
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
  const visual = resolveUnifiedStatusVisual(norm, 'wo_agent');
  if (visual.hidden || !visual.label) {
    return null;
  }
  const { label, style, dot, tone } = visual;
  const IconComp = dot ? getStatusIndicatorIcon(tone, label) : null;

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${STATUS_BADGE_SIZE_CLASSES[size]} ${style} ${className}`}>
      {IconComp && <IconComp aria-hidden className="w-3 h-3 shrink-0" />}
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
  const visual = resolveUnifiedStatusVisual(norm, 'wo_installer');
  if (visual.hidden || !visual.label) {
    return null;
  }
  const { label, style, dot, tone } = visual;
  const IconComp = dot ? getStatusIndicatorIcon(tone, label) : null;

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${STATUS_BADGE_SIZE_CLASSES[size]} ${style} ${className}`}>
      {IconComp && <IconComp aria-hidden className="w-3 h-3 shrink-0" />}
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
  const IconComp = getStatusIndicatorIcon(item.tone, item.label);

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${STATUS_BADGE_SIZE_CLASSES.xs} ${palette.container}`}>
      <IconComp aria-hidden className="w-3 h-3 shrink-0" />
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

  const visual = resolveUnifiedStatusVisual(effectivePrimary, 'approval', {
    dispatchApprovalStatus: secondaryRaw || undefined,
    woAgentStatus,
    reportStatus
  });
  if (visual.hidden || !visual.label) {
    return null;
  }
  const { label, style, dot, tone } = visual;
  const IconComp = dot ? getStatusIndicatorIcon(tone, label) : null;

  return (
    <span className={`${UNIFIED_BADGE_BASE_CLASS} ${STATUS_BADGE_SIZE_CLASSES[size]} ${style} ${className}`}>
      {IconComp && <IconComp aria-hidden className="w-3 h-3 shrink-0" />}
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
  sm: 'px-2.5 py-1 min-h-[24px] text-[11px] leading-[14px]',
  xs: 'px-2 py-0.5 min-h-[22px] text-[11px] leading-[14px]'
};

export const UNIFIED_ROLE_BADGE_TONES: Record<UnifiedRoleBadgeToneKey, UnifiedRoleBadgeToneStyle> = {
  // Superadmin: Brand Purple fill with crisp white text
  super_admin: {
    tone: 'super_admin',
    defaultLabel: 'Superadmin',
    container:
      'bg-[var(--mj-brand-primary)] text-white border-[var(--mj-brand-dark)] dark:border-[var(--mj-border-accent)]',
    dot: 'bg-[var(--mj-brand-soft)]'
  },
  // Dispatch: Semantic Info tint + thin border
  dispatch: {
    tone: 'dispatch',
    defaultLabel: 'Dispatch',
    container:
      'bg-[var(--mj-status-info-bg)] text-[var(--mj-status-info-text)] border-[var(--mj-status-info-border)]',
    dot: 'bg-[var(--mj-status-info-dot)]'
  },
  // Leader Area: Brand Lilac tint + thin border
  leader: {
    tone: 'leader',
    defaultLabel: 'Leader Area',
    container:
      'bg-[var(--mj-status-assigned-bg)] text-[var(--mj-status-assigned-text)] border-[var(--mj-status-assigned-border)]',
    dot: 'bg-[var(--mj-status-assigned-dot)]'
  },
  // Installer: Semantic Success tint + thin border
  installer: {
    tone: 'installer',
    defaultLabel: 'Installer',
    container:
      'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border-[var(--mj-status-success-border)]',
    dot: 'bg-[var(--mj-status-success-dot)]'
  },
  // Unknown / Other Role Fallback: Neutral Slate
  default: {
    tone: 'default',
    defaultLabel: 'User',
    container:
      'bg-[var(--mj-status-closed-bg)] text-[var(--mj-status-closed-text)] border-[var(--mj-status-closed-border)]',
    dot: 'bg-[var(--mj-status-closed-dot)]'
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

  const badgeSizeClass = STATUS_BADGE_SIZE_CLASSES[size];

  return (
    <div
      data-testid="status-report-teknisi-badge"
      data-report-status-key={resolved.key}
      title={resolved.detail}
      className={`inline-flex flex-wrap items-center gap-1.5 max-w-full ${className}`.trim()}
    >
      {showPrefixLabel && (
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mj-text-muted)] whitespace-nowrap">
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



