import React, { useMemo } from 'react';
import { KpiFreshnessStatus, Ticket, WOKpiFilterKey, WOKpiSummary } from '../../types/index.ts';
import { TotalWoDonutActionItem, TotalWoDonutIndicator } from './TotalWoDonutIndicator';

export interface WoDistributionMixCardProps {
  counts: WOKpiSummary['counts'];
  tickets?: Ticket[];
  freshnessStatus?: KpiFreshnessStatus;
  isLoading?: boolean;
  activeFilterKey?: WOKpiFilterKey | null;
  onDrillDown: (filterKey: WOKpiFilterKey, filters?: { contractor?: string; area?: string }) => void;
}

export const WoDistributionMixCard: React.FC<WoDistributionMixCardProps> = ({
  counts,
  tickets,
  freshnessStatus = 'LIVE',
  isLoading = false,
  activeFilterKey = null,
  onDrillDown
}) => {
  const actionItems: TotalWoDonutActionItem[] = useMemo(
    () => [
      {
        label: 'Checked-In',
        count: counts.checkedInProgress,
        dot: 'bg-[var(--mj-status-info-dot)]',
        filter: 'checked_in_progress'
      },
      {
        label: 'Approved Done',
        count: counts.approvedDone,
        dot: 'bg-[var(--mj-status-success-dot)]',
        filter: 'approved_done'
      },
      {
        label: 'Butuh Approval',
        count: counts.butuhApproval,
        dot: 'bg-[var(--mj-brand-primary)]',
        filter: 'butuh_approval'
      },
      {
        label: 'Revisi / Unassigned',
        count: counts.revisionRejected + counts.unassigned,
        dot: 'bg-[var(--mj-status-warning-dot)]',
        filter: 'revision_unassigned'
      }
    ],
    [counts.approvedDone, counts.butuhApproval, counts.checkedInProgress, counts.revisionRejected, counts.unassigned]
  );

  return (
    <TotalWoDonutIndicator
      testId="wo-distribution-mix"
      className="card-3d-lavender"
      actionButtonClassName="min-h-[40px]"
      title="WO Distribution Mix"
      badgeLabel="Today"
      totalWo={counts.totalToday}
      completedCount={counts.approvedDone ?? 0}
      counts={counts}
      tickets={tickets}
      freshnessStatus={freshnessStatus}
      isLoading={isLoading}
      onTotalClick={() => onDrillDown('total_today')}
      isTotalSelected={activeFilterKey === 'total_today'}
      actionItems={actionItems}
      activeFilterKey={activeFilterKey}
      onActionDrillDown={filterKey => onDrillDown(filterKey)}
    />
  );
};

