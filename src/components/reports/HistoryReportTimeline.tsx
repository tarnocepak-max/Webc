import React, { useEffect, useId, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  MessageSquare,
  MessageSquareText,
  ShieldCheck,
  User,
  UserCheck
} from 'lucide-react';
import { StatusApprovalBadge, StatusBadge } from '../common/Badge';
import { getReportStatusSurfaceTint } from '../../utils/fullviewWorkflow';
import {
  createInitialTimelineExpansionState,
  formatHistoryTimestampFullWib,
  HistoryReportTimelineEntry,
  reconcileTimelineExpandedState,
  TimelineExpansionState,
  toggleTimelineCardState
} from '../../utils/historyReportTimelineHelpers';

interface HistoryReportTimelineProps {
  entries: HistoryReportTimelineEntry[];
  contextKey: string;
  emptyTitle?: string;
  emptyDescription?: string;
  maxHeightClassName?: string;
}

export const HistoryReportTimeline: React.FC<HistoryReportTimelineProps> = ({
  entries,
  contextKey,
  emptyTitle = 'Belum ada riwayat laporan untuk WO ini.',
  emptyDescription = 'Riwayat versi laporan teknisi dan status verifikasi Dispatch akan muncul secara otomatis di sini.',
  maxHeightClassName
}) => {
  const instancePrefix = useId();
  const [expansionState, setExpansionState] = useState<TimelineExpansionState>(() =>
    createInitialTimelineExpansionState(entries, contextKey)
  );

  useEffect(() => {
    setExpansionState(prev => reconcileTimelineExpandedState(prev, entries, contextKey));
  }, [entries, contextKey]);

  const handleToggleCard = (stableKey: string) => {
    setExpansionState(prev => toggleTimelineCardState(prev, stableKey));
  };

  if (!entries || entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--theme-primary-border)] dark:border-[#35105E] bg-white/75 dark:bg-[#160D29]/70 px-4 py-5 text-center space-y-1.5">
        <div className="mx-auto w-9 h-9 rounded-xl bg-[var(--theme-primary-softer)] dark:bg-[#2A194B] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center">
          <FileSpreadsheet className="w-4 h-4" />
        </div>
        <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-[#f5eeff]">{emptyTitle}</div>
        <p className="text-[11px] text-[#64748B] dark:text-[#A79BC0] max-w-md mx-auto">
          {emptyDescription}
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="history-report-timeline"
      className={`relative pl-6 sm:pl-7 space-y-3 overflow-x-hidden ${maxHeightClassName || ''}`}
    >
      {/* Continuous Vertical Timeline Rail */}
      {entries.length > 1 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-[10px] sm:left-[11px] top-4 bottom-4 w-[2px] rounded-full bg-gradient-to-b from-[#8B5CF6]/70 via-[#C4B5FD]/65 to-[#DDD6FE]/45 dark:from-[#8B5CF6]/65 dark:via-[#5B289B]/55 dark:to-[#35105E]/40"
        />
      )}

      {entries.map((entry, idx) => {
        const isExpanded = Boolean(expansionState.expandedByKey[entry.stableKey]);
        const panelId = `${instancePrefix}-panel-${idx}`;
        const headerId = `${instancePrefix}-header-${idx}`;
        const statusTint = getReportStatusSurfaceTint(entry.reportStatus);

        return (
          <article
            key={entry.stableKey}
            data-testid="history-version-card"
            data-version={`v${entry.versionNumber}`}
            data-expanded={isExpanded ? 'true' : 'false'}
            className="relative min-w-0"
          >
            {/* Timeline Node Marker */}
            <span
              aria-hidden="true"
              className={`absolute -left-6 sm:-left-7 top-3.5 w-[22px] h-[22px] sm:w-6 sm:h-6 rounded-full flex items-center justify-center z-10 transition-colors ${
                entry.isLatest
                  ? 'bg-[var(--theme-primary)] text-white ring-4 ring-[var(--theme-primary-softer)] shadow-[0_2px_8px_rgba(var(--theme-primary-rgb),0.35)] dark:bg-[#7135B5] dark:ring-[#1E1238]'
                  : 'bg-[var(--theme-primary-softer)] text-[var(--theme-primary-deep)] border border-[#C9B7F2] ring-4 ring-white/90 dark:bg-[#2A194B] dark:text-[#DAB9FF] dark:border-[#4B386B] dark:ring-[#1E1238]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  entry.isLatest ? 'bg-white' : 'bg-[var(--theme-primary)] dark:bg-[#DAB9FF]'
                }`}
              />
            </span>

            {/* Collapsible Version Card */}
            <div
              className={`rounded-2xl border overflow-hidden transition-all duration-200 min-w-0 bg-white/90 backdrop-blur-md border-[#E4D8F8] shadow-[0_8px_22px_-8px_rgba(88,20,156,0.14),inset_0_1px_0_rgba(255,255,255,0.95)] dark:bg-[#1E1238]/95 dark:border-[#35105E] dark:shadow-[0_10px_24px_-8px_rgba(0,0,0,0.45)] ${statusTint}`}
            >
              {/* Always-Visible Touch-Friendly Card Header */}
              <button
                id={headerId}
                type="button"
                aria-expanded={isExpanded}
                aria-controls={panelId}
                onClick={() => handleToggleCard(entry.stableKey)}
                className={`w-full min-h-[48px] px-3 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-2.5 text-left cursor-pointer select-none transition-colors bg-gradient-to-r from-[#F5EFFF]/95 via-[#F8F4FF]/90 to-[#EDE6FE]/95 hover:from-[#EEE4FF] hover:to-[#E5DAFD] dark:from-[#261646] dark:via-[#21133E] dark:to-[#29174B] dark:hover:from-[#2D1B52] dark:hover:to-[#321E5A] ${
                  isExpanded
                    ? 'border-b border-[#E4D8F8]/90 dark:border-[#35105E]'
                    : 'border-b border-[#EFE7FC]/80 dark:border-[#35105E]/70'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold tracking-tight shrink-0 ${
                        entry.isLatest
                          ? 'bg-[var(--theme-primary)] text-white shadow-xs dark:bg-[#7135B5] dark:text-white'
                          : 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:bg-[#2A194B] dark:text-[#DAB9FF] dark:border-[#4B386B]'
                      }`}
                    >
                      v{entry.versionNumber}
                    </span>

                    {entry.actionType && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[10px] font-extrabold uppercase tracking-wide border shrink-0 ${
                          entry.actionType === 'VERIFIED'
                            ? 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/65 dark:text-sky-200 dark:border-sky-700/60'
                            : entry.actionType === 'REVISION_REQUESTED'
                            ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/65 dark:text-rose-200 dark:border-rose-700/60'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/65 dark:text-emerald-200 dark:border-emerald-700/60'
                        }`}
                      >
                        {entry.actionType}
                      </span>
                    )}

                    <span
                      title={entry.timestampFullWib}
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[var(--theme-text-secondary)] dark:text-[#C5B3DF] tabular-nums"
                    >
                      <Clock className="w-3 h-3 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                      <span>{entry.timestampShortWib}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 min-w-0 text-xs font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff]">
                    <User className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
                    <span className="truncate">{entry.installerDisplay}</span>
                  </div>
                </div>

                <span
                  aria-hidden="true"
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-white/80 border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] shadow-2xs dark:bg-[#160D29]/80 dark:border-[#4B386B] dark:text-[#DAB9FF]"
                >
                  {isExpanded ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {/* Card Body: Expanded vs Collapsed */}
              <div id={panelId} role="region" aria-labelledby={headerId}>
                {!isExpanded ? (
                  /* COMPACT COLLAPSED SUMMARY */
                  <div className="px-3 py-2.5 sm:px-4 space-y-1.5 text-[11.5px] bg-white/75 dark:bg-[#160D29]/70 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <StatusBadge status={entry.reportStatus} variant="report" size="xs" />
                      <StatusApprovalBadge
                        status={entry.approvalStatus}
                        dispatchApprovalStatus={entry.dispatchApprovalStatus}
                        woAgentStatus={entry.statusWo}
                        reportStatus={entry.reportStatus}
                        size="xs"
                      />
                      {entry.reasonReport &&
                        entry.reasonReport.toUpperCase() !== entry.reportStatus.toUpperCase() && (
                          <span className="text-[11px] font-semibold text-[#334155] dark:text-[#E8DDFF] truncate max-w-full">
                            {entry.reasonReport}
                          </span>
                        )}
                    </div>

                    {(entry.hasRemarksDispatch || entry.hasRemarks || entry.hasPicDispatch) && (
                      <div className="space-y-1 min-w-0">
                        {entry.hasRemarksDispatch && (
                          <p
                            className={`text-[11px] break-words font-medium ${
                              entry.remarksDispatchType === 'revision'
                                ? 'text-[#9B2C37] dark:text-rose-300'
                                : entry.remarksDispatchType === 'verified'
                                ? 'text-[#0369A1] dark:text-sky-300'
                                : 'text-[#047857] dark:text-emerald-300'
                            }`}
                            title={entry.remarksDispatch}
                          >
                            {entry.actionType ? `[${entry.actionType}] ` : 'Dispatch: '}
                            &ldquo;{entry.remarksDispatch}&rdquo;
                          </p>
                        )}
                        {(entry.hasRemarks || entry.hasPicDispatch) && (
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#C4B5D6] min-w-0">
                            {entry.hasRemarks && (
                              <p className="min-w-0 flex-1 truncate italic" title={entry.remarksInstaller}>
                                Installer: &ldquo;{entry.remarksInstaller}&rdquo;
                              </p>
                            )}
                            {entry.hasPicDispatch && (
                              <span className="inline-flex items-center gap-1 shrink-0 font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                                <UserCheck className="w-3 h-3 shrink-0" />
                                <span>PIC: {entry.picDispatch}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  /* EXPANDED FULL VERSION DETAILS */
                  <div className="px-3 py-3 sm:px-4 space-y-2.5 text-xs bg-white/70 dark:bg-[#160D29]/75 min-w-0">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* 1. Report Installer */}
                      <div className="rounded-xl p-2.5 bg-[#FAF7FF]/90 dark:bg-[#1E1238] border border-[#EAE0FA] dark:border-[#35105E] space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#6E5C94] dark:text-[#A79BC0]">
                          <ClipboardCheck className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                          <span>Report Installer</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <StatusBadge status={entry.reportStatus} variant="report" size="xs" />
                          {entry.reasonReport &&
                            entry.reasonReport.toUpperCase() !== entry.reportStatus.toUpperCase() && (
                              <span className="font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff] break-words">
                                {entry.reasonReport}
                              </span>
                            )}
                        </div>
                      </div>

                      {/* 2. PIC Dispatch */}
                      <div className="rounded-xl p-2.5 bg-[#FAF7FF]/90 dark:bg-[#1E1238] border border-[#EAE0FA] dark:border-[#35105E] space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#6E5C94] dark:text-[#A79BC0]">
                          <UserCheck className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                          <span>PIC Dispatch</span>
                        </div>
                        <div className="font-semibold text-[var(--theme-text-primary)] dark:text-[#f5eeff] break-words">
                          {entry.hasPicDispatch ? entry.picDispatch : 'Menunggu review Dispatch'}
                          {entry.actorUsername && (
                            <span className="ml-1.5 font-mono text-[10.5px] font-normal text-[#64748B] dark:text-[#A79BC0]">
                              @{entry.actorUsername}
                            </span>
                          )}
                          {entry.actorRole && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)] dark:bg-[#2A194B] text-[9.5px] font-bold uppercase text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                              {entry.actorRole}
                            </span>
                          )}
                        </div>
                        {entry.approvalTimestamp && (
                          <div className="font-mono text-[10px] text-[#64748B] dark:text-[#A79BC0] tabular-nums">
                            {formatHistoryTimestampFullWib(entry.approvalTimestamp)}
                          </div>
                        )}
                      </div>

                      {/* 3. Approval Dispatch */}
                      <div className="rounded-xl p-2.5 bg-[#FAF7FF]/90 dark:bg-[#1E1238] border border-[#EAE0FA] dark:border-[#35105E] space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#6E5C94] dark:text-[#A79BC0]">
                          <ShieldCheck className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                          <span>Approval Dispatch</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <StatusApprovalBadge
                            status={entry.approvalStatus}
                            dispatchApprovalStatus={entry.dispatchApprovalStatus}
                            woAgentStatus={entry.statusWo}
                            reportStatus={entry.reportStatus}
                            size="xs"
                          />
                          {entry.previousStatus && entry.newStatus && (
                            <span className="font-mono text-[10px] text-[#64748B] dark:text-[#C5B3DF]">
                              {entry.previousStatus} → {entry.newStatus}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 4. Remarks Dispatch */}
                      <div
                        data-testid="history-remarks-dispatch"
                        className={`rounded-xl p-2.5 border space-y-1 min-w-0 ${
                          entry.hasRemarksDispatch && entry.remarksDispatchType === 'revision'
                            ? 'bg-[#FFF5F6]/90 dark:bg-rose-950/35 border-[#F4C7CE] dark:border-rose-800/55'
                            : entry.hasRemarksDispatch && entry.remarksDispatchType === 'verified'
                            ? 'bg-[#F0F9FF]/90 dark:bg-sky-950/35 border-[#BAE6FD] dark:border-sky-800/55'
                            : entry.hasRemarksDispatch && entry.remarksDispatchType === 'approval'
                            ? 'bg-[#F2FBF7]/90 dark:bg-emerald-950/30 border-[#BDE8D3] dark:border-emerald-800/50'
                            : 'bg-[#FAF7FF]/90 dark:bg-[#1E1238] border-[#EAE0FA] dark:border-[#35105E]'
                        }`}
                      >
                        <div
                          className={`flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider ${
                            entry.hasRemarksDispatch && entry.remarksDispatchType === 'revision'
                              ? 'text-[#BE123C] dark:text-rose-300'
                              : entry.hasRemarksDispatch && entry.remarksDispatchType === 'verified'
                              ? 'text-[#0369A1] dark:text-sky-300'
                              : entry.hasRemarksDispatch && entry.remarksDispatchType === 'approval'
                              ? 'text-[#047857] dark:text-emerald-300'
                              : 'text-[#6E5C94] dark:text-[#A79BC0]'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span>Remarks Dispatch</span>
                        </div>
                        <p
                          className={`text-[11.5px] leading-relaxed break-words whitespace-pre-wrap ${
                            entry.hasRemarksDispatch
                              ? entry.remarksDispatchType === 'revision'
                                ? 'font-medium text-[#881337] dark:text-rose-100'
                                : entry.remarksDispatchType === 'verified'
                                ? 'font-medium text-[#0C4A6E] dark:text-sky-100'
                                : 'font-medium text-[#065F46] dark:text-emerald-100'
                              : 'text-[var(--theme-text-muted)] dark:text-[#A79BC0] italic'
                          }`}
                        >
                          {entry.hasRemarksDispatch ? entry.remarksDispatch : 'Tidak ada remarks Dispatch (histori lama)'}
                        </p>
                      </div>
                    </div>

                    {/* 5. Remarks Installer */}
                    <div
                      data-testid="history-remarks-installer"
                      className="rounded-xl p-2.5 bg-[#F8F4FF]/85 dark:bg-[#1E1238] border border-[var(--theme-primary-border)] dark:border-[#35105E] space-y-1 min-w-0"
                    >
                      <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#6E5C94] dark:text-[#A79BC0]">
                        <MessageSquareText className="w-3.5 h-3.5 text-[var(--theme-primary)] dark:text-[#DAB9FF] shrink-0" />
                        <span>Remarks Installer</span>
                      </div>
                      <p
                        className={`text-[11.5px] leading-relaxed break-words whitespace-pre-wrap ${
                          entry.hasRemarks
                            ? 'text-[var(--theme-text-primary)] dark:text-[#E8DDFF]'
                            : 'text-[var(--theme-text-muted)] dark:text-[#A79BC0] italic'
                        }`}
                      >
                        {entry.hasRemarks ? entry.remarksInstaller : 'Tidak ada remarks tambahan.'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};
