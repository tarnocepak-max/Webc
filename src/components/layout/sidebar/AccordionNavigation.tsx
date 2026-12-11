import React from 'react';
import { ChevronDown, Settings } from 'lucide-react';
import { AccordionSubmenu } from './AccordionSubmenu';
import { StandaloneMenuItem } from './StandaloneMenuItem';
import {
  SIDEBAR_FOCUS_RING_CLASS,
  SidebarBadgeInfo,
  WorkspaceCategoryWithSubmenus
} from './SidebarTypes';
import { ColoredNavIcon } from './ColoredNavIcon';
import { resolveNavCategoryPalette } from './navIconPalette';

interface AccordionNavigationProps {
  categories: WorkspaceCategoryWithSubmenus[];
  activeTab: string;
  openGroups: Record<string, boolean>;
  isDrawerMode: boolean;
  onToggleGroup: (groupId: string, mode?: 'accordion' | 'static') => void;
  onItemClick: (id: string) => void;
  resolveIcon: (iconName?: string) => React.ElementType;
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
          const SingleIcon = resolveIcon(singleSub.icon);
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

        const CatIcon = cat.id === 'system_admin' ? Settings : resolveIcon(cat.icon);
        const isAccordionMode = cat.mode !== 'static';
        const isOpen = isAccordionMode ? !!openGroups[cat.id] : true;
        const hasActiveChild = cat.submenus.some(sub => isSubmenuActive(sub.id, activeTab));
        const catPalette = resolveNavCategoryPalette(cat.id, cat.id, cat.colorKey);
        const isSystemAdmin = cat.id === 'system_admin';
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
                className={
                  isSystemAdmin
                    ? `group relative overflow-hidden w-full flex items-center justify-between gap-2 px-2.5 ${
                        isDrawerMode ? 'min-h-[44px] py-2' : 'py-2'
                      } rounded-[12px] text-xs font-bold uppercase tracking-[0.04em] cursor-pointer border transition-colors duration-200 ${SIDEBAR_FOCUS_RING_CLASS} ${
                        isOpen || hasActiveChild
                          ? 'bg-[var(--theme-sb-soft-end)] border-[var(--theme-sb-border)] text-[var(--sb-text-primary)] dark:bg-[#35105E]/70 dark:border-[#7135B5]/55 dark:text-white'
                          : 'bg-[var(--theme-sb-soft)] border-[var(--theme-sb-border)] text-[var(--sb-text-primary)] hover:bg-[var(--theme-sb-soft-hover)] dark:bg-[#22123F]/75 dark:border-[#35105E]/80 dark:text-[#CEC0E8] dark:hover:bg-[#2D1754] dark:hover:text-white'
                      }`
                    : `group w-full flex items-center justify-between gap-2 px-2.5 ${
                        isDrawerMode ? 'min-h-[44px] py-2' : 'py-2'
                      } rounded-[12px] text-xs font-bold uppercase tracking-[0.04em] cursor-pointer border transition-all duration-200 ${SIDEBAR_FOCUS_RING_CLASS} ${
                        hasActiveChild
                          ? `backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.72)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${catPalette.accordionActiveTriggerClass}`
                          : `border-transparent text-[var(--sb-text-secondary)] dark:text-[#CEC0E8] hover:text-[var(--sb-text-primary)] dark:hover:text-white hover:-translate-y-[0.5px] ${catPalette.hoverRowClass}`
                      }`
                }
              >
                {isSystemAdmin && (isOpen || hasActiveChild) && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--sb-primary)] dark:bg-[#A380FE]"
                  />
                )}
                <div className="flex items-center gap-2 min-w-0">
                  {isSystemAdmin ? (
                    <span
                      className={`w-5 h-5 rounded-[6.5px] flex items-center justify-center shrink-0 bg-[var(--theme-sb-bg)] border border-[var(--theme-sb-border)] transition-colors duration-200 ${
                        isOpen || hasActiveChild
                          ? 'dark:bg-[#2A174B] dark:border-[#58289C]/60'
                          : 'dark:bg-[#281744] dark:border-[rgba(185,154,255,0.18)] dark:group-hover:bg-[#311B52] dark:group-hover:border-[rgba(220,197,255,0.30)]'
                      }`}
                    >
                      <CatIcon
                        aria-hidden="true"
                        strokeWidth={2.1}
                        className={`w-[12.5px] h-[12.5px] text-[var(--sb-primary)] transition-colors duration-200 ${
                          isOpen || hasActiveChild
                            ? 'dark:text-[#D8B4FE]'
                            : 'dark:text-[#B99AFF] dark:group-hover:text-[#DCC5FF]'
                        }`}
                      />
                    </span>
                  ) : (
                    <ColoredNavIcon
                      icon={CatIcon}
                      itemId={cat.id}
                      categoryId={cat.id}
                      colorKey={cat.colorKey}
                      isActive={hasActiveChild}
                      variant="accordion"
                    />
                  )}
                  <span className="truncate" title={cat.name}>
                    {cat.name}
                  </span>
                  {!isSystemAdmin && hasActiveChild && !isOpen && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${catPalette.accordionAccentDotClass} shrink-0 shadow-[0_0_6px_rgba(var(--theme-sb-rgb),0.45)]`}
                      aria-hidden="true"
                    />
                  )}
                </div>
                <ChevronDown
                  className={`mj-sb-chevron w-3.5 h-3.5 shrink-0 transition-transform duration-200 ease-out ${
                    isSystemAdmin
                      ? 'text-[var(--sb-primary)] dark:text-[#D8B4FE]'
                      : 'opacity-75 group-hover:opacity-100'
                  } ${isOpen ? 'rotate-180' : 'rotate-0'}`}
                />
              </button>
            ) : (
              <div className="w-full flex items-center gap-2 px-2.5 pt-2 pb-1 text-xs font-bold uppercase tracking-[0.04em] text-[var(--sb-text-secondary)] dark:text-[#A78BFA]">
                <ColoredNavIcon
                  icon={CatIcon}
                  itemId={cat.id}
                  categoryId={cat.id}
                  colorKey={cat.colorKey}
                  isActive={hasActiveChild}
                  variant="accordion"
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
                    isSystemAdmin
                      ? 'border-[var(--theme-sb-border)] dark:border-white/[0.12]'
                      : hasActiveChild
                      ? 'border-[var(--theme-primary-border)] dark:border-white/25'
                      : 'border-[var(--theme-sb-border)] dark:border-white/[0.10]'
                  }`}
                >
                  {cat.submenus.map(sub => {
                    const SubIcon = resolveIcon(sub.icon);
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

