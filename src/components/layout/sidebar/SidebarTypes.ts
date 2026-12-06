import React from 'react';
import { NavCategoryConfig, NavSubmenuItem, StandaloneMenuItem as StandaloneMenuConfig } from '../../../types/index.ts';

export type BadgeColor = 'rose' | 'amber' | 'emerald' | 'purple';

export interface SidebarBadgeInfo {
  text: string | number;
  color: BadgeColor;
  exact?: boolean;
}

export interface WorkspaceCategoryWithSubmenus extends NavCategoryConfig {
  submenus: NavSubmenuItem[];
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

export type { StandaloneMenuConfig, NavSubmenuItem };
