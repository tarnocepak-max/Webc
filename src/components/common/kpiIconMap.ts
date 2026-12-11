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
import type { KpiIconName, KpiTone } from '../../constants/kpiDefinitions';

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

export interface KpiToneStyles {
  iconBg: string;
  iconText: string;
  badgeCls: string;
  valueText: string;
  borderHover: string;
  cardBorder: string;
  barColor: string;
}

/**
 * Tone styling backed by canonical MoraJaws light/dark CSS tokens (--mj-*):
 * - KPI numeric values always use normal primary text color (--mj-text-primary).
 * - Semantic color is confined to icon containers, badges, indicator bars,
 *   and restrained card border/tint strictly when actionable (warning / danger with value > 0).
 */
export function getKpiToneStyles(tone: KpiTone, isActionActive = false): KpiToneStyles {
  const neutralCard =
    'border-[var(--mj-border-subtle)] bg-[var(--mj-surface-card)]';
  const neutralHover = 'hover:border-[var(--mj-border-accent)]';
  const normalValue = 'text-[var(--mj-text-primary)]';

  switch (tone) {
    case 'warning':
      return {
        iconBg: 'bg-[var(--mj-status-warning-bg)]',
        iconText: 'text-[var(--mj-status-warning-text)]',
        badgeCls:
          'bg-[var(--mj-status-warning-bg)] text-[var(--mj-status-warning-text)] border-[var(--mj-status-warning-border)]',
        valueText: normalValue,
        borderHover: isActionActive
          ? 'hover:border-[var(--mj-status-warning)]'
          : neutralHover,
        cardBorder: isActionActive
          ? 'border-[var(--mj-status-warning-border)] bg-[var(--mj-status-warning-surface)]'
          : neutralCard,
        barColor: 'bg-[var(--mj-status-warning)]'
      };
    case 'danger':
      return {
        iconBg: 'bg-[var(--mj-status-danger-bg)]',
        iconText: 'text-[var(--mj-status-danger-text)]',
        badgeCls:
          'bg-[var(--mj-status-danger-bg)] text-[var(--mj-status-danger-text)] border-[var(--mj-status-danger-border)]',
        valueText: normalValue,
        borderHover: isActionActive
          ? 'hover:border-[var(--mj-status-danger)]'
          : neutralHover,
        cardBorder: isActionActive
          ? 'border-[var(--mj-status-danger-border)] bg-[var(--mj-status-danger-surface)]'
          : neutralCard,
        barColor: 'bg-[var(--mj-status-danger)]'
      };
    case 'success':
      return {
        iconBg: 'bg-[var(--mj-status-success-bg)]',
        iconText: 'text-[var(--mj-status-success-text)]',
        badgeCls:
          'bg-[var(--mj-status-success-bg)] text-[var(--mj-status-success-text)] border-[var(--mj-status-success-border)]',
        valueText: normalValue,
        borderHover: neutralHover,
        cardBorder: neutralCard,
        barColor: 'bg-[var(--mj-status-success)]'
      };
    case 'info':
      return {
        iconBg: 'bg-[var(--mj-status-info-bg)]',
        iconText: 'text-[var(--mj-status-info-text)]',
        badgeCls:
          'bg-[var(--mj-status-info-bg)] text-[var(--mj-status-info-text)] border-[var(--mj-status-info-border)]',
        valueText: normalValue,
        borderHover: neutralHover,
        cardBorder: neutralCard,
        barColor: 'bg-[var(--mj-status-info)]'
      };
    case 'neutral':
    default:
      return {
        iconBg: 'bg-[var(--mj-brand-tint-bg)]',
        iconText: 'text-[var(--mj-brand-tint-text)]',
        badgeCls:
          'bg-[var(--mj-surface-subtle)] text-[var(--mj-text-secondary)] border-[var(--mj-border-default)]',
        valueText: normalValue,
        borderHover: neutralHover,
        cardBorder: neutralCard,
        barColor: 'bg-[var(--mj-brand-primary)] dark:bg-[var(--mj-brand-accent)]'
      };
  }
}
