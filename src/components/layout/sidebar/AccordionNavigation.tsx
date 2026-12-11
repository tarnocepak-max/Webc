import React from 'react';
import { ChevronDown } from 'lucide-react';
import { AccordionSubmenu } from './AccordionSubmenu';
import { StandaloneMenuItem } from './StandaloneMenuItem';
import {
  SIDEBAR_FOCUS_RING_CLASS,
  SidebarBadgeInfo,
  WorkspaceCategoryWithSubmenus
} from './SidebarTypes';

interface AccordionNavigationProps {
  categories: WorkspaceCategoryWithSubmenus[];
  activeTab: string;
  openGroups: Record<string, boolean>;
  isDrawerMode: boolean;
  onToggleGroup: (groupId: string, mode?: 'accordion' | 'static') => void;
  onItemClick: (id: string) => void;
  resolveIcon: (iconNameOrId?: string, fallbackIconName?: string) => React.ElementType;
  getBadge: (itemId: string, defaultBadge?: string | number) => SidebarBadgeInfo | null;
  isSubmenuActive: (subId: string, activeTab: string) => boolean;
}

export const AccordionNavigation: React.FC<AccordionNavigationProps> = ({
  categories,
  activeTab,
  openGroups,
  isDrawerMode,
  onToggleGroup,
  onItemClick,
  resolveIcon,
  getBadge,
  isSubmenuActive
}) => {
  if (!categories.length) return null;

  return (
    <div className="space-y-1.5" data-testid="sidebar-workspace-accordions">
      {categories.map(cat => {
        if (!cat || !Array.isArray(cat.submenus) || cat.submenus.length === 0) {
          return null;
        }

        if (cat.displayMode === 'standalone' && cat.submenus.length === 1) {
          const singleSub = cat.submenus[0];
          const SingleIcon = resolveIcon(singleSub.id, singleSub.icon);
          const isSingleActive = isSubmenuActive(singleSub.id, activeTab);
          const singleBadge = getBadge(singleSub.id, singleSub.badge);

          return (
            <div key={cat.id} data-group-id={cat.id} data-nav-mode="standalone">
              <StandaloneMenuItem
                id={singleSub.id}
                categoryId={cat.id}
                colorKey={cat.colorKey}
                label={singleSub.label}
                icon={SingleIcon}
                isActive={isSingleActive}
                isMiniMode={false}
                isDrawerMode={isDrawerMode}
                badgeInfo={singleBadge}
                onClick={onItemClick}
              />
            </div>
          );
        }

        const CatIcon = resolveIcon(cat.id, cat.icon);
        const isAccordionMode = cat.mode !== 'static';
        const isOpen = isAccordionMode ? !!openGroups[cat.id] : true;
        const hasActiveChild = cat.submenus.some(sub => isSubmenuActive(sub.id, activeTab));
        const panelId = `sidebar-accordion-panel-${cat.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

        return (
          <div
            key={cat.id}
            className="space-y-1"
            data-group-id={cat.id}
            data-nav-mode={isAccordionMode ? 'accordion' : 'static'}
          >
            {isAccordionMode ? (
              <button
                type="button"
                onClick={() => onToggleGroup(cat.id, 'accordion')}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className={`group w-full flex items-center justify-between gap-2 px-2.5 ${
                  isDrawerMode ? 'min-h-[44px] h-[44px]' : 'min-h-[38px] h-[38px]'
                } rounded-[10px] text-[12px] font-semibold cursor-pointer transition-colors duration-150 ${SIDEBAR_FOCUS_RING_CLASS} ${
                  hasActiveChild
                    ? 'bg-[var(--sb-soft)]/60 text-[var(--sb-text-primary)]'
                    : isOpen || hasActiveChild
                    ? 'text-[var(--sb-text-primary)] hover:bg-[var(--sb-soft)]/70'
                    : 'text-[var(--sb-text-secondary)] hover:bg-[var(--sb-soft)]/70 hover:text-[var(--sb-text-primary)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <CatIcon
                    aria-hidden="true"
                    strokeWidth={1.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`w-5 h-5 shrink-0 transition-colors duration-150 ${
                      hasActiveChild
                        ? 'text-[var(--sb-primary)]'
                        : 'text-[var(--sb-text-secondary)] group-hover:text-[var(--sb-text-primary)]'
                    }`}
                  />
                  <span className="truncate text-left" title={cat.name}>
                    {cat.name}
                  </span>
                  {hasActiveChild && !isOpen && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[var(--sb-primary)] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <ChevronDown
                  aria-hidden="true"
                  strokeWidth={1.75}
                  className={`mj-sb-chevron w-4 h-4 shrink-0 transition-transform duration-200 ease-out ${
                    hasActiveChild
                      ? 'text-[var(--sb-primary)]'
                      : 'text-[var(--sb-text-secondary)] group-hover:text-[var(--sb-text-primary)]'
                  } ${isOpen ? 'rotate-180' : 'rotate-0'}`}
                />
              </button>
            ) : (
              <div className="w-full flex items-center gap-2.5 px-2.5 pt-2 pb-1 text-[12px] font-semibold text-[var(--sb-text-secondary)]">
                <CatIcon
                  aria-hidden="true"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`w-5 h-5 shrink-0 ${
                    hasActiveChild ? 'text-[var(--sb-primary)]' : 'text-[var(--sb-text-secondary)]'
                  }`}
                />
                <span className="truncate" title={cat.name}>
                  {cat.name}
                </span>
              </div>
            )}

            <div
              id={panelId}
              className={`mj-sb-accordion-panel grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
              }`}
              inert={!isOpen}
              aria-hidden={!isOpen}
            >
              <div className="overflow-hidden">
                <div
                  className={`space-y-0.5 pl-2.5 pr-1 ml-2 border-l py-1 transition-colors duration-200 ${
                    hasActiveChild
                      ? 'border-[var(--theme-primary-border)] dark:border-white/25'
                      : 'border-[var(--theme-sb-border)] dark:border-white/[0.10]'
                  }`}
                >
                  {cat.submenus.map(sub => {
                    const SubIcon = resolveIcon(sub.id, sub.icon);
                    const isActive = isSubmenuActive(sub.id, activeTab);
                    const badgeInfo = getBadge(sub.id, sub.badge);

                    return (
                      <AccordionSubmenu
                        key={sub.id}
                        id={sub.id}
                        categoryId={cat.id}
                        label={sub.label}
                        icon={SubIcon}
                        isActive={isActive}
                        isHighlighted={sub.highlight}
                        isDrawerMode={isDrawerMode}
                        badgeInfo={badgeInfo}
                        onClick={onItemClick}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
