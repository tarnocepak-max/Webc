import React from 'react';
import { NavCategoryConfig, NavSubmenuItem, StandaloneMenuItem as StandaloneMenuConfig } from '../../../types/index.ts';
import type { NavColorCategoryKey } from './navIconPalette';

export type BadgeColor = 'rose' | 'amber' | 'emerald' | 'purple';

export interface SidebarBadgeInfo {
  text: string | number;
  color: BadgeColor;
  exact?: boolean;
}

export interface WorkspaceCategoryWithSubmenus extends NavCategoryConfig {
  submenus: NavSubmenuItem[];
  colorKey?: NavColorCategoryKey;
  displayMode?: 'accordion' | 'standalone';
}

export interface FloatingTooltipState {
  label: string;
  badgeText?: string | number;
  top: number;
  left: number;
}

export type TooltipHoverHandler = (
  e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
  label: string,
  badgeText?: string | number
) => void;

export type TooltipLeaveHandler = () => void;

export const SIDEBAR_FOCUS_RING_CLASS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sb-ring)]';

export type { StandaloneMenuConfig, NavSubmenuItem };
