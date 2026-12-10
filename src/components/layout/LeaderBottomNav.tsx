import React, { useEffect, useMemo, useRef } from 'react';
import { UserCheck, LineChart, HardHat, PieChart, SlidersHorizontal } from 'lucide-react';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';
import { DynamicCurvedBottomNav, DynamicCurvedNavItem } from './DynamicCurvedBottomNav';
import { formatLeaderUnsignBadge } from '../../services/assignmentClientHelpers';

export type LeaderTabType =
  | 'wo_assignment'
  | 'progress_dashboard'
  | 'installer_mgmt'
  | 'contractor_recap'
  | 'quota_settings';

interface LeaderBottomNavProps {
  activeTab: LeaderTabType | null;
  onTabChange: (tab: LeaderTabType) => void;
  unassignedCount?: number;
}

export const LeaderBottomNav: React.FC<LeaderBottomNavProps> = ({
  activeTab,
  onTabChange,
  unassignedCount = 0
}) => {
  const { isHidden } = useBottomNavVisibility();
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (navRef.current) {
      (navRef.current as HTMLElement & { inert?: boolean }).inert = isHidden;
    }
  }, [isHidden]);

  const items: DynamicCurvedNavItem[] = useMemo(
    () => [
      {
        id: 'wo_assignment',
        label: 'Assign WO',
        icon: UserCheck,
        onClick: () => onTabChange('wo_assignment'),
        badge: formatLeaderUnsignBadge(unassignedCount),
        badgeToneClass: 'bg-[#D45B66] dark:bg-[#ba1a1a] text-white'
      },
      {
        id: 'progress_dashboard',
        label: 'Progress',
        icon: LineChart,
        onClick: () => onTabChange('progress_dashboard')
      },
      {
        id: 'installer_mgmt',
        label: 'Technicians',
        mobileLabel: 'Techs',
        icon: HardHat,
        onClick: () => onTabChange('installer_mgmt')
      },
      {
        id: 'contractor_recap',
        label: 'WO Recap',
        mobileLabel: 'Recap',
        icon: PieChart,
        onClick: () => onTabChange('contractor_recap')
      },
      {
        id: 'quota_settings',
        label: 'Quota',
        icon: SlidersHorizontal,
        onClick: () => onTabChange('quota_settings')
      }
    ],
    [unassignedCount, onTabChange]
  );

  return (
    <nav
      ref={navRef}
      aria-label="Navigasi Utama Leader"
      aria-hidden={isHidden}
      data-testid="leader-bottom-nav"
      data-hidden={isHidden ? 'true' : 'false'}
      className="fixed bottom-[max(0.65rem,env(safe-area-inset-bottom))] inset-x-0 z-40 px-3 sm:px-4 pointer-events-none select-none overflow-visible"
    >
      <DynamicCurvedBottomNav
        items={items}
        activeId={activeTab}
        isHidden={isHidden}
        touchSize="default"
        maxWidthClass="max-w-xl"
      />
    </nav>
  );
};
