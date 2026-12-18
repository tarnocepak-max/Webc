import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Ticket, WOKpiFilterKey } from '../../types';
import { DashboardKpiSummaryCards } from './DashboardKpiSummaryCards';
import { OpsCommandHero, OpsCommandViewTab } from './OpsCommandHero';
import { SlaAnalyticsAccordion } from './SlaAnalyticsAccordion';
import { StitchLeaderCommandHub } from '../portals/StitchLeaderCommandHub';
import { resolveCrossMenuKpiTarget } from '../../utils/kpiNavigationHelpers';

interface DashboardOverviewProps {
  onNavigate: (tab: string) => void;
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onOpenWhatsApp?: (ticket: Ticket) => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  onNavigate,
  onSelectTicket,
  onOpenWhatsApp
}) => {
  const {
    currentUser,
    todayWIB,
    kpiContractorFilter,
    kpiAreaFilter,
    setActiveKpiDrilldown,
    setActiveImportBatchFilter,
    setKpiContractorFilter,
    setKpiAreaFilter,
    hasPermission
  } = useApp();

  const [activeCommandView, setActiveCommandView] = useState<OpsCommandViewTab>('overview');
  const [isSlaAccordionOpen, setIsSlaAccordionOpen] = useState<boolean>(false);
  const [hasOpenedSlaAccordion, setHasOpenedSlaAccordion] = useState<boolean>(false);

  const canViewSlaEngine =
    currentUser?.role === 'super_admin' ||
    currentUser?.role === 'dispatch' ||
    currentUser?.role === 'leader';

  const handleToggleSlaAccordion = () => {
    setIsSlaAccordionOpen(prev => {
      const next = !prev;
      if (next) setHasOpenedSlaAccordion(true);
      return next;
    });
  };

  const handleKpiDrillDown = (
    filterKey: WOKpiFilterKey,
    filters?: { contractor?: string; area?: string; installerName?: string }
  ) => {
    const resolvedContractor =
      filters?.contractor ?? (kpiContractorFilter !== 'ALL' ? kpiContractorFilter : undefined);
    const resolvedArea =
      filters?.area ?? (kpiAreaFilter !== 'ALL' ? kpiAreaFilter : undefined);

    setActiveImportBatchFilter(null);
    if (filters?.contractor) {
      setKpiContractorFilter(filters.contractor);
    }
    if (filters?.area) {
      setKpiAreaFilter(filters.area);
    }
    setActiveKpiDrilldown({
      filterKey,
      dateWIB: todayWIB,
      contractor: resolvedContractor,
      area: resolvedArea,
      installerName: filters?.installerName
    });

    const targetMenu = resolveCrossMenuKpiTarget({
      role: currentUser?.role,
      filterKey,
      hasPermission
    });
    onNavigate(targetMenu);
  };

  if (currentUser?.role === 'leader') {
    return (
      <div className="mj-page-enter">
        <StitchLeaderCommandHub
          onNavigate={onNavigate}
          onSelectTicket={onSelectTicket}
          onOpenWhatsApp={onOpenWhatsApp}
          onDrillDown={handleKpiDrillDown}
        />
      </div>
    );
  }

  const isMonitoringPriorityRole =
    currentUser?.role === 'super_admin' || currentUser?.role === 'dispatch';

  return (
    <div className="space-y-4 sm:space-y-5 mj-page-enter">
      {/* Stitch 3D Tactile Ops Command Header & 3-Tab Operational Workspace */}
      <OpsCommandHero
        activeView={activeCommandView}
        onChangeView={setActiveCommandView}
        onNavigate={onNavigate}
        onSelectTicket={onSelectTicket}
        onOpenWhatsApp={onOpenWhatsApp}
        onDrillDown={handleKpiDrillDown}
        overviewTopSlot={
          isMonitoringPriorityRole ? (
            <DashboardKpiSummaryCards
              sectionMode="unified_compact"
              defaultPerspective="vendor"
              hideErrorBanner
              onDrillDown={handleKpiDrillDown}
              onOpenHistoryReport={() => onNavigate('history_progress')}
              onSelectTicket={onSelectTicket}
              onOpenVerificationDesk={() => setActiveCommandView('verification')}
            />
          ) : undefined
        }
      />

      {activeCommandView === 'overview' && (
        <>
          {/* Fallback KPI view for non-priority roles if any reach DashboardOverview */}
          {!isMonitoringPriorityRole && (
            <DashboardKpiSummaryCards
              sectionMode="full"
              defaultPerspective="vendor"
              hideErrorBanner
              onDrillDown={handleKpiDrillDown}
              onOpenHistoryReport={() => onNavigate('history_progress')}
            />
          )}

          {/* SLA Analytics & Vendor Telemetry Accordion (Closed by default) */}
          {canViewSlaEngine && (
            <SlaAnalyticsAccordion
              isOpen={isSlaAccordionOpen}
              hasOpened={hasOpenedSlaAccordion}
              onToggle={handleToggleSlaAccordion}
              onNavigate={onNavigate}
              onSelectTicket={onSelectTicket}
            />
          )}
        </>
      )}
    </div>
  );
};
