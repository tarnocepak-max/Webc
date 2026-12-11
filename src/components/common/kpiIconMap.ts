import React from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileWarning,
  Hourglass,
  Inbox,
  Layers,
  Lock,
  RotateCcw,
  UserCheck,
  UserX,
  XCircle
} from 'lucide-react';
import type { KpiIconName, KpiTone, StatusFamily } from '../../constants/kpiDefinitions.ts';

export const KPI_ICON_MAP: Record<KpiIconName, React.ComponentType<{ className?: string }>> = {
  layers: Layers,
  user_x: UserX,
  user_check: UserCheck,
  clock: Clock,
  activity: Activity,
  file_warning: FileWarning,
  check_circle: CheckCircle2,
  calendar_clock: CalendarClock,
  x_circle: XCircle,
  clipboard_check: ClipboardCheck,
  rotate_ccw: RotateCcw,
  lock: Lock,
  alert_triangle: AlertTriangle,
  camera: Camera,
  clipboard_list: ClipboardList,
  hourglass: Hourglass,
  inbox: Inbox
};

type FamilyToneSlot = 'ok' | 'warn' | 'bad' | 'info' | 'idle';

function mapKpiToneToSlot(tone: KpiTone): FamilyToneSlot {
  switch (tone) {
    case 'success':
      return 'ok';
    case 'warning':
      return 'warn';
    case 'danger':
      return 'bad';
    case 'info':
      return 'info';
    case 'neutral':
    default:
      return 'idle';
  }
}

const REPORT_CARD_TOKEN_MAP: Record<
  FamilyToneSlot,
  {
    surface: string;
    iconBg: string;
    iconText: string;
    valueText: string;
    badgeCls: string;
    barColor: string;
    cornerTagCls: string;
  }
> = {
  ok: {
    surface: 'mj-kpi-report mj-badge-report-ok',
    iconBg: 'mj-kpi-report-tile',
    iconText: 'text-[var(--mj-report-tile-icon)]',
    valueText: 'mj-kpi-report-value',
    badgeCls: 'mj-kpi-report-tag',
    barColor: 'bg-[var(--mj-report-ok)]',
    cornerTagCls: 'mj-kpi-report-tag rounded-full'
  },
  warn: {
    surface: 'mj-kpi-report mj-badge-report-warn',
    iconBg: 'mj-kpi-report-tile',
    iconText: 'text-[var(--mj-report-tile-icon-warn)]',
    valueText: 'mj-kpi-report-value',
    badgeCls: 'mj-kpi-report-tag',
    barColor: 'bg-[var(--mj-report-warn)]',
    cornerTagCls: 'mj-kpi-report-tag rounded-full'
  },
  bad: {
    surface: 'mj-kpi-report mj-badge-report-bad',
    iconBg: 'mj-kpi-report-tile',
    iconText: 'text-[var(--mj-report-tile-icon)]',
    valueText: 'mj-kpi-report-value',
    badgeCls: 'mj-kpi-report-tag',
    barColor: 'bg-[var(--mj-report-bad)]',
    cornerTagCls: 'mj-kpi-report-tag rounded-full'
  },
  info: {
    surface: 'mj-kpi-report mj-badge-report-info',
    iconBg: 'mj-kpi-report-tile',
    iconText: 'text-[var(--mj-report-tile-icon)]',
    valueText: 'mj-kpi-report-value',
    badgeCls: 'mj-kpi-report-tag',
    barColor: 'bg-[var(--mj-report-info)]',
    cornerTagCls: 'mj-kpi-report-tag rounded-full'
  },
  idle: {
    surface: 'mj-kpi-report mj-badge-report-idle',
    iconBg: 'mj-kpi-report-tile',
    iconText: 'text-[var(--mj-report-tile-icon)]',
    valueText: 'mj-kpi-report-value',
    badgeCls: 'mj-kpi-report-tag',
    barColor: 'bg-[var(--mj-report-idle)]',
    cornerTagCls: 'mj-kpi-report-tag rounded-full'
  }
};

const VERIFY_CARD_TOKEN_MAP: Record<
  FamilyToneSlot,
  {
    surface: string;
    accent: string;
    iconBg: string;
    fgText: string;
    badgeCls: string;
    borderHover: string;
    barColor: string;
    cornerTagCls: string;
  }
> = {
  ok: {
    surface: 'mj-kpi-verify mj-badge-verify-ok',
    accent: 'border-l-4 border-l-[var(--mj-verify-ok)]',
    iconBg: 'mj-kpi-verify-tile',
    fgText: 'text-[var(--mj-verify-ok)]',
    badgeCls: 'bg-[var(--mj-verify-ok-bg)] text-[var(--mj-verify-ok)] border-[var(--mj-verify-ok-border)]',
    borderHover: '',
    barColor: 'bg-[var(--mj-verify-ok)]',
    cornerTagCls: 'bg-[var(--mj-verify-ok-bg)] text-[var(--mj-verify-ok)] border border-[var(--mj-verify-ok-edge)] rounded-md'
  },
  warn: {
    surface: 'mj-kpi-verify mj-badge-verify-warn',
    accent: 'border-l-4 border-l-[var(--mj-verify-warn)]',
    iconBg: 'mj-kpi-verify-tile',
    fgText: 'text-[var(--mj-verify-warn)]',
    badgeCls: 'bg-[var(--mj-verify-warn-bg)] text-[var(--mj-verify-warn)] border-[var(--mj-verify-warn-border)]',
    borderHover: '',
    barColor: 'bg-[var(--mj-verify-warn)]',
    cornerTagCls: 'bg-[var(--mj-verify-warn-bg)] text-[var(--mj-verify-warn)] border border-[var(--mj-verify-warn-edge)] rounded-md'
  },
  bad: {
    surface: 'mj-kpi-verify mj-badge-verify-bad',
    accent: 'border-l-4 border-l-[var(--mj-verify-bad)]',
    iconBg: 'mj-kpi-verify-tile',
    fgText: 'text-[var(--mj-verify-bad)]',
    badgeCls: 'bg-[var(--mj-verify-bad-bg)] text-[var(--mj-verify-bad)] border-[var(--mj-verify-bad-border)]',
    borderHover: '',
    barColor: 'bg-[var(--mj-verify-bad)]',
    cornerTagCls: 'bg-[var(--mj-verify-bad-bg)] text-[var(--mj-verify-bad)] border border-[var(--mj-verify-bad-edge)] rounded-md'
  },
  info: {
    surface: 'mj-kpi-verify mj-badge-verify-info',
    accent: 'border-l-4 border-l-[var(--mj-verify-info)]',
    iconBg: 'mj-kpi-verify-tile',
    fgText: 'text-[var(--mj-verify-info)]',
    badgeCls: 'bg-[var(--mj-verify-info-bg)] text-[var(--mj-verify-info)] border-[var(--mj-verify-info-border)]',
    borderHover: '',
    barColor: 'bg-[var(--mj-verify-info)]',
    cornerTagCls: 'bg-[var(--mj-verify-info-bg)] text-[var(--mj-verify-info)] border border-[var(--mj-verify-info-edge)] rounded-md'
  },
  idle: {
    surface: 'mj-kpi-verify mj-badge-verify-idle',
    accent: 'border-l-4 border-l-[var(--mj-verify-idle)]',
    iconBg: 'mj-kpi-verify-tile',
    fgText: 'text-[var(--mj-verify-idle)]',
    badgeCls: 'bg-[var(--mj-verify-idle-bg)] text-[var(--mj-verify-idle)] border-[var(--mj-verify-idle-border)]',
    borderHover: '',
    barColor: 'bg-[var(--mj-verify-idle)]',
    cornerTagCls: 'bg-[var(--mj-verify-idle-bg)] text-[var(--mj-verify-idle)] border border-[var(--mj-verify-idle-edge)] rounded-md'
  }
};

export interface KpiToneStyles {
  iconBg: string;
  iconText: string;
  badgeCls: string;
  valueText: string;
  borderHover: string;
  cardBorder: string;
  barColor: string;
  family: StatusFamily;
  cardSurface: string;
  cardAccent: string;
  iconShape: string;
  labelText: string;
  sublabelText: string;
  chevronText: string;
  cornerTag?: 'Report' | 'Verified';
  cornerTagCls: string;
}

/**
 * Tone styling backed by canonical MoraJaws Status Family CSS tokens (--mj-report-*, --mj-verify-*, --mj-*):
 * - report: soft glossy tint gradient (30%->13%->22%) with top diagonal sheen, circular glossy icon tile, base+72% primary-text value & 'Report' marker, primary-text label.
 * - verification: calm tint gradient (14%->7%), 4px left accent bar, rounded-md tinted icon tile, verify-colored value, 'Verified' marker.
 * - work: flat neutral card with thin dashed outline and neutral icon tile.
 */
export function getKpiToneStyles(
  tone: KpiTone,
  isActionActive = false,
  family: StatusFamily = 'work'
): KpiToneStyles {
  const slot = mapKpiToneToSlot(tone);

  if (family === 'report') {
    const r = REPORT_CARD_TOKEN_MAP[slot];
    return {
      family: 'report',
      iconBg: r.iconBg,
      iconText: r.iconText,
      iconShape: 'rounded-full',
      badgeCls: r.badgeCls,
      valueText: r.valueText,
      labelText: 'text-[var(--mj-text-primary)]',
      sublabelText: 'text-[var(--mj-text-secondary)]',
      chevronText: r.valueText,
      borderHover: '',
      cardBorder: r.surface,
      cardSurface: r.surface,
      cardAccent: '',
      barColor: r.barColor,
      cornerTag: 'Report',
      cornerTagCls: r.cornerTagCls
    };
  }

  if (family === 'verification') {
    const v = VERIFY_CARD_TOKEN_MAP[slot];
    return {
      family: 'verification',
      iconBg: v.iconBg,
      iconText: v.fgText,
      iconShape: 'rounded-md',
      badgeCls: v.badgeCls,
      valueText: v.fgText,
      labelText: 'text-[var(--mj-text-primary)]',
      sublabelText: 'text-[var(--mj-text-secondary)]',
      chevronText: v.fgText,
      borderHover: v.borderHover,
      cardBorder: `${v.surface} ${v.accent}`,
      cardSurface: v.surface,
      cardAccent: v.accent,
      barColor: v.barColor,
      cornerTag: 'Verified',
      cornerTagCls: v.cornerTagCls
    };
  }

  const workBadgeCls =
    isActionActive && tone === 'warning'
      ? 'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border-[var(--mj-status-warning-border)]'
      : isActionActive && tone === 'danger'
      ? 'bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)] border-[var(--mj-status-danger-border)]'
      : 'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] border-[var(--mj-border-default)]';

  return {
    family: 'work',
    iconBg: 'bg-[var(--mj-surface-subtle)] border border-[var(--mj-border-subtle)]',
    iconText: 'text-[var(--mj-text-secondary)]',
    iconShape: 'rounded-lg',
    badgeCls: workBadgeCls,
    valueText: 'text-[var(--mj-text-primary)]',
    labelText: 'text-[var(--mj-text-secondary)]',
    sublabelText: 'text-[var(--mj-text-muted)]',
    chevronText: 'text-[var(--mj-text-secondary)]',
    borderHover: 'hover:border-[var(--mj-border-accent)]',
    cardBorder: 'mj-kpi-work',
    cardSurface: 'mj-kpi-work',
    cardAccent: '',
    barColor: 'bg-[var(--mj-border-accent)]',
    cornerTag: undefined,
    cornerTagCls: ''
  };
}

