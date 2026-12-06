import React, { useEffect, useMemo, useRef } from 'react';
import { BarChart3, UserCheck, ArrowRightLeft, FileText, MapPin } from 'lucide-react';
import { useBottomNavVisibility } from '../../hooks/useModalLayer';
import { DynamicCurvedBottomNav, DynamicCurvedNavItem } from './DynamicCurvedBottomNav';
import { formatLeaderUnsignBadge } from '../../services/assignmentClientHelpers';

export type LeaderTabType =
  | 'progress_dashboard'
  | 'wo_assignment'
  | 'reassign_wo'
  | 'contractor_recap'
  | 'monitoring_maps';

interface LeaderBottomNavProps {
  activeTab: LeaderTabType;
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
        id: 'progress_dashboard',
        label: 'Progress WO',
        mobileLabel: 'Progress',
        icon: BarChart3,
        onClick: () => onTabChange('progress_dashboard'),
        badge: 'LIVE',
        badgeToneClass: 'bg-[#218A63] dark:bg-[#16A36A] text-white',
        badgeGlow: true
      },
      {
        id: 'wo_assignment',
        label: 'Assign WO',
        mobileLabel: 'Assign',
        icon: UserCheck,
        onClick: () => onTabChange('wo_assignment'),
        badge: formatLeaderUnsignBadge(unassignedCount),
        badgeToneClass: 'bg-[#D45B66] dark:bg-[#ba1a1a] text-white'
      },
      {
        id: 'reassign_wo',
        label: 'Reassign WO',
        mobileLabel: 'Reassign',
        icon: ArrowRightLeft,
        onClick: () => onTabChange('reassign_wo')
      },
      {
        id: 'contractor_recap',
        label: 'Rekap WO',
        mobileLabel: 'Rekap',
        icon: FileText,
        onClick: () => onTabChange('contractor_recap')
      },
      {
        id: 'monitoring_maps',
        label: 'Maps',
        mobileLabel: 'Maps',
        icon: MapPin,
        onClick: () => onTabChange('monitoring_maps')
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
