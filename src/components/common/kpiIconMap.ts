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
 * Tone styling following MoraJaws Night & Light mode design tokens:
 * - Accent card borders/highlights are reserved ONLY for actionable attention states (warning / danger when value > 0)
 * - Neutral / Info / Success stay calm and legible with WCAG AA sublabel contrast
 */
export function getKpiToneStyles(tone: KpiTone, isActionActive = false): KpiToneStyles {
  switch (tone) {
    case 'warning':
      return {
        iconBg: 'bg-[#FFF2D9] dark:bg-amber-950/65',
        iconText: 'text-[#9D661F] dark:text-amber-200',
        badgeCls:
          'bg-[#FFF2D9] text-[#8A5616] border-[#F2CF95] dark:bg-amber-950/75 dark:text-amber-200 dark:border-amber-700/70',
        valueText: isActionActive
          ? 'text-[#9D661F] dark:text-amber-300'
          : 'text-[var(--theme-text-primary)] dark:text-white',
        borderHover: 'hover:border-[#D99B43] dark:hover:border-amber-500/70',
        cardBorder: isActionActive
          ? 'border-[#F2CF95] dark:border-amber-700/75 bg-[#FFFDF7] dark:bg-amber-950/20'
          : 'border-[var(--theme-primary-border)] dark:border-[#4A258D]/70 bg-white/95 dark:bg-[#241145]/85',
        barColor: 'bg-amber-500 dark:bg-amber-400'
      };
    case 'danger':
      return {
        iconBg: 'bg-[#FCE9EB] dark:bg-rose-950/65',
        iconText: 'text-[#9B2C37] dark:text-rose-200',
        badgeCls:
          'bg-[#FCE9EB] text-[#9B2C37] border-[#F3C5CA] dark:bg-rose-950/75 dark:text-rose-200 dark:border-rose-700/70',
        valueText: isActionActive
          ? 'text-[#9B2C37] dark:text-rose-300'
          : 'text-[var(--theme-text-primary)] dark:text-white',
        borderHover: 'hover:border-[#D45B66] dark:hover:border-rose-500/70',
        cardBorder: isActionActive
          ? 'border-[#F3C5CA] dark:border-rose-700/75 bg-[#FFF9FA] dark:bg-rose-950/20'
          : 'border-[var(--theme-primary-border)] dark:border-[#4A258D]/70 bg-white/95 dark:bg-[#241145]/85',
        barColor: 'bg-rose-600 dark:bg-rose-400'
      };
    case 'success':
      return {
        iconBg: 'bg-[#E4F5EC] dark:bg-emerald-950/60',
        iconText: 'text-[#1E7A57] dark:text-emerald-300',
        badgeCls:
          'bg-[#E4F5EC] text-[#1E7A57] border-[#B7E4CC] dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800/60',
        valueText: 'text-[var(--theme-text-primary)] dark:text-white',
        borderHover: 'hover:border-[var(--theme-secondary)] dark:hover:border-[#A380FE]/65',
        cardBorder:
          'border-[var(--theme-primary-border)] dark:border-[#4A258D]/70 bg-white/95 dark:bg-[#241145]/85',
        barColor: 'bg-emerald-600 dark:bg-emerald-400'
      };
    case 'info':
      return {
        iconBg: 'bg-[var(--theme-secondary-soft)] dark:bg-[#2E1459]',
        iconText: 'text-[#246A77] dark:text-[#DAB9FF]',
        badgeCls:
          'bg-[var(--theme-secondary-soft)] text-[#246A77] border-[var(--theme-primary-border)] dark:bg-[#2E1459] dark:text-[#DAB9FF] dark:border-[#5B35B1]',
        valueText: 'text-[var(--theme-text-primary)] dark:text-white',
        borderHover: 'hover:border-[var(--theme-secondary)] dark:hover:border-[#A380FE]/65',
        cardBorder:
          'border-[var(--theme-primary-border)] dark:border-[#4A258D]/70 bg-white/95 dark:bg-[#241145]/85',
        barColor: 'bg-[#2E7D8B] dark:bg-[#A380FE]'
      };
    case 'neutral':
    default:
      return {
        iconBg: 'bg-[var(--theme-primary-soft)] dark:bg-[#2E1459]',
        iconText: 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]',
        badgeCls:
          'bg-[var(--theme-bg-secondary)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] dark:bg-[#261942] dark:text-[#CEC0E8] dark:border-[#4A258D]',
        valueText: 'text-[var(--theme-text-primary)] dark:text-white',
        borderHover: 'hover:border-[var(--theme-secondary)] dark:hover:border-[#A380FE]/65',
        cardBorder:
          'border-[var(--theme-primary-border)] dark:border-[#4A258D]/70 bg-white/95 dark:bg-[#241145]/85',
        barColor: 'bg-[var(--theme-primary)] dark:bg-[#A380FE]'
      };
  }
}
