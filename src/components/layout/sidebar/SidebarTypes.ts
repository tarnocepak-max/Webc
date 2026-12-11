import React from 'react';
import { NavCategoryConfig, NavSubmenuItem, StandaloneMenuItem as StandaloneMenuConfig } from '../../../types/index.ts';

export type BadgeColor = 'rose' | 'amber' | 'purple';

export function normalizeSidebarBadgeColor(rawColor?: string | null): BadgeColor {
  if (rawColor === 'rose' || rawColor === 'amber') {
    return rawColor;
  }
  return 'purple';
}

export interface SidebarBadgeInfo {
  text: string | number;
  color: BadgeColor;
  exact?: boolean;
  ariaLabel?: string;
}

export interface WorkspaceCategoryWithSubmenus extends NavCategoryConfig {
  submenus: NavSubmenuItem[];
  colorKey?: string;
  displayMode?: 'accordion' | 'standalone';
}

export const SIDEBAR_MINI_TOOLTIP_ID = 'sidebar-mini-floating-tooltip';

export interface FloatingTooltipState {
  triggerId?: string;
  label: string;
  badgeText?: string | number;
  top: number;
  left: number;
}

export type TooltipHoverHandler = (
  e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
  label: string,
  badgeText?: string | number,
  triggerId?: string
) => void;

export type TooltipLeaveHandler = () => void;

export function formatSidebarBadgeText(badge: SidebarBadgeInfo): string {
  if (!badge.exact) {
    if (typeof badge.text === 'number' && badge.text > 99) {
      return '99+';
    }
    if (typeof badge.text === 'string') {
      const trimmed = badge.text.trim();
      if (/^\d+$/.test(trimmed) && Number(trimmed) > 99) {
        return '99+';
      }
    }
  }
  return String(badge.text);
}

export function resolveSidebarBadgeAriaLabel(
  itemId: string,
  badge: SidebarBadgeInfo,
  itemLabel?: string
): string {
  if (badge.ariaLabel && badge.ariaLabel.trim()) {
    return badge.ariaLabel.trim();
  }
  const rawText = String(badge.text).trim();
  const numericMatch = rawText.match(/^(\d+)/);
  const count = numericMatch ? Number(numericMatch[1]) : null;

  if (itemId === 'verification_desk' && count !== null) {
    return `${count} menunggu verifikasi`;
  }
  if (itemId === 'contact_centre' && count !== null) {
    return `${count} pesan belum dibaca`;
  }
  if ((itemId === 'wo_assignment' || itemId === 'leader_portal') && count !== null) {
    return `${count} work order belum di-assign`;
  }
  if (itemId === 'overdue_wo' && count !== null) {
    return `${count} work order overdue`;
  }
  if (itemId === 'tickets' && count !== null) {
    return `${count} work order aktif`;
  }
  if (itemLabel) {
    return `${rawText} ${itemLabel}`.trim();
  }
  return rawText;
}

export const SIDEBAR_FOCUS_RING_CLASS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sb-ring)]';

export type { StandaloneMenuConfig, NavSubmenuItem };
