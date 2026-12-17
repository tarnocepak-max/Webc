/**
 * Shared MoraJaws WO Lifecycle & KPI Aggregation Engine (Server-Side)
 *
 * Single authoritative source for:
 * - Operational WIB date filtering (Today vs Future vs Backlog)
 * - Canonical Assignment, Check-in (LiveChat PROGRESS), Report Status (PENDING/COMPLETE/RESCHEDULE/CANCEL),
 *   Approval Status (BUTUH APPROVAL / APPROVED / REVISION / REJECTED), and Closed state classification
 * - 13 Dashboard KPI categories + Vendor, Area, Leader, Installer breakdowns
 * - Append-only History Progress Report extraction
 */

import {
  type CanonicalReportStatus,
  type CanonicalApprovalStatus,
  type DispatchApprovalWoAgentStatus,
  type DispatchApprovalOutcome,
  type WOKpiFilterKey,
  normalizeDispatchWoAgentStatusCanonical,
  getDispatchApprovalOutcomeLabelCanonical,
  isValidGeoCoordPairCanonical,
  getStrictAppointmentDateCanonical,
  isTicketAssignedCanonical,
  isTicketCheckedInCanonical,
  hasValidHousePhotoCheckInCanonical,
  normalizeCanonicalReportStatusCanonical,
  getTicketCanonicalReportStatusCanonical,
  getTicketCanonicalApprovalStatusCanonical,
  getTicketDispatchWoAgentOutcomeCanonical,
  isTicketClosedCanonical,
  isFieldRequestedWoCanonical,
  isTicketUnmappedDistributionCanonical,
  matchesKpiFilterCanonical,
  computeKpiSummaryCanonical,
  computeKpiCountsFromScopedCanonical,
  computeFieldDispatchCountsCanonical,
  computeSharedOperationalMetricsCanonical,
  dedupeTicketsByCanonicalIdCanonical,
  matchesContractorAndAreaFilterCanonical,
  filterTicketsForKpiDrilldownCanonical,
  ALL_WO_KPI_FILTER_KEYS,
  VALID_WO_KPI_FILTER_KEYS,
  buildKpiDrilldownPayloadCanonical
} from '../shared/woKpiEngine.ts';

export type {
  CanonicalReportStatus,
  CanonicalApprovalStatus,
  DispatchApprovalWoAgentStatus,
  DispatchApprovalOutcome,
  WOKpiFilterKey
};

export {
  computeKpiCountsFromScopedCanonical,
  computeFieldDispatchCountsCanonical,
  computeSharedOperationalMetricsCanonical,
  dedupeTicketsByCanonicalIdCanonical,
  matchesContractorAndAreaFilterCanonical,
  filterTicketsForKpiDrilldownCanonical,
  ALL_WO_KPI_FILTER_KEYS,
  VALID_WO_KPI_FILTER_KEYS,
  buildKpiDrilldownPayloadCanonical
};

export function normalizeDispatchWoAgentStatus(rawValue: unknown): DispatchApprovalWoAgentStatus | null {
  return normalizeDispatchWoAgentStatusCanonical(rawValue);
}

export function getDispatchApprovalOutcomeLabel(status: DispatchApprovalWoAgentStatus): DispatchApprovalOutcome {
  return getDispatchApprovalOutcomeLabelCanonical(status);
}

export function isValidGeoCoordPairServer(lat: unknown, lng: unknown): boolean {
  return isValidGeoCoordPairCanonical(lat, lng);
}

export function getTicketAppointmentDateServer(ticket: any): string {
  return getStrictAppointmentDateCanonical(ticket) || '';
}

export function isTicketAssigned(ticket: any): boolean {
  return isTicketAssignedCanonical(ticket);
}

export function isTicketCheckedIn(ticket: any): boolean {
  return isTicketCheckedInCanonical(ticket);
}

export function hasValidHousePhotoCheckIn(ticket: any): boolean {
  return hasValidHousePhotoCheckInCanonical(ticket);
}

export function normalizeCanonicalReportStatus(rawValue: any): CanonicalReportStatus {
  return normalizeCanonicalReportStatusCanonical(rawValue);
}

export function getTicketCanonicalReportStatus(ticket: any): CanonicalReportStatus {
  return getTicketCanonicalReportStatusCanonical(ticket);
}

export function getTicketCanonicalApprovalStatus(ticket: any): CanonicalApprovalStatus {
  return getTicketCanonicalApprovalStatusCanonical(ticket);
}

export function getTicketDispatchWoAgentOutcome(ticket: any): DispatchApprovalWoAgentStatus | null {
  return getTicketDispatchWoAgentOutcomeCanonical(ticket);
}

export function isTicketClosed(ticket: any): boolean {
  return isTicketClosedCanonical(ticket);
}

export function isFieldRequestedWo(ticket: any): boolean {
  return isFieldRequestedWoCanonical(ticket);
}

export function isTicketUnmappedDistribution(ticket: any): boolean {
  return isTicketUnmappedDistributionCanonical(ticket);
}

export function matchesKpiFilter(ticket: any, filterKey: WOKpiFilterKey): boolean {
  return matchesKpiFilterCanonical(ticket, filterKey);
}

export function computeKpiSummary(
  scopedTickets: any[],
  options: {
    dateWIB: string;
    scopeRole: string;
    contractorFilter?: string;
    areaFilter?: string;
  }
) {
  return computeKpiSummaryCanonical(scopedTickets, options);
}

export function extractProgressReportHistoryFromTickets(tickets: any[]): any[] {
  const items: any[] = [];
  (tickets || []).forEach(t => {
    if (!t || t.isDeleted) return;
    const reports = Array.isArray(t.progressReports) ? t.progressReports : [];
    const totalVersions = reports.length;
    const approvalHistList = Array.isArray(t.approvalHistory) ? t.approvalHistory : [];
    const verificationHistList = Array.isArray(t.verificationHistory) ? t.verificationHistory : [];

    reports.forEach((rep: any, idx: number) => {
      if (!rep) return;
      const versionNumber =
        typeof rep.versionNumber === 'number' && Number.isFinite(rep.versionNumber) && rep.versionNumber > 0
          ? rep.versionNumber
          : totalVersions - idx;
      const isLatest = idx === 0;
      const repApproval =
        isLatest && t.approvalStatus === 'APPROVED'
          ? 'APPROVED'
          : rep.approvalStatus ||
            (isLatest ? t.approvalStatus : undefined) ||
            'BUTUH APPROVAL';
      const canonicalReport = normalizeCanonicalReportStatus(
        rep.reportStatusLabel || rep.reportStatus || t.reportStatusLabel
      );

      const approvedOutcome = getTicketDispatchWoAgentOutcome(t);
      const repOutcome =
        normalizeDispatchWoAgentStatus(rep.finalWoStatus) ||
        normalizeDispatchWoAgentStatus(rep.dispatchApprovalStatus) ||
        (repApproval === 'APPROVED' ? approvedOutcome || 'Done' : null);

      const matchingApprovalHist =
        repApproval === 'APPROVED'
          ? approvalHistList.find(
              (ah: any) =>
                ah &&
                (ah.timestamp === rep.approvedAt ||
                  (isLatest && ah.timestamp === t.approvedAt) ||
                  ah.reportVersionNumber === versionNumber)
            ) || (isLatest ? approvalHistList[0] : undefined)
          : undefined;

      const actionType =
        repApproval === 'APPROVED'
          ? 'APPROVED'
          : repApproval === 'REJECTED' || repApproval === 'REVISI'
          ? 'REVISION_REQUESTED'
          : 'REPORT_SUBMITTED';

      const approvalTs =
        rep.approvedAt ||
        rep.rejectedAt ||
        (isLatest
          ? repApproval === 'APPROVED'
            ? t.approvedAt
            : repApproval === 'REJECTED' || repApproval === 'REVISI'
            ? t.rejectedAt
            : undefined
          : undefined);

      items.push({
        id: rep.id || `${t.id}_v${versionNumber}`,
        ticketId: t.id,
        woNumber: t.woNumber || t.workOrderNumber || '',
        appointmentDate: rep.appointmentDate || getTicketAppointmentDateServer(t),
        slotTime: rep.slotTime || t.slotTime || '',
        customerName: t.customerName || '',
        installerName: rep.installerName || rep.submittedBy || t.installerName || '-',
        installerId: rep.submittedById || t.installerId || undefined,
        vendorName: t.contactorName || t.contractorName || '-',
        area: t.area || '-',
        leaderName: t.leaderName || '-',
        versionNumber,
        reportStatus: canonicalReport !== 'NONE' ? canonicalReport : (rep.reportStatusLabel || rep.reportStatus || '-'),
        reasonReport: rep.reasonReportLabel || rep.reasonReport || '',
        rootCause: rep.rootcauseLabel || rep.rootCause || '',
        remarks: rep.remarksReport || rep.remarks || t.remarksWOInstaller || '-',
        submittedAt: rep.timestamp || t.updatedAt || t.createdAt,
        submittedBy: rep.submittedBy || t.installerName || '-',
        approvalStatus:
          repApproval === 'APPROVED'
            ? 'APPROVED'
            : repApproval === 'REJECTED' || repApproval === 'REVISI'
            ? 'REVISION / REJECTED'
            : 'WAITING APPROVAL',
        dispatchApprovalStatus:
          rep.dispatchApprovalStatus ||
          (repApproval === 'APPROVED' && repOutcome ? getDispatchApprovalOutcomeLabel(repOutcome) : undefined),
        ticketResult:
          rep.ticketResult || (repApproval === 'APPROVED' ? 'Closed' : undefined),
        dispatchApprover:
          rep.approvedBy ||
          rep.rejectedBy ||
          (isLatest && (repApproval === 'APPROVED' ? t.approvedBy : repApproval === 'REJECTED' || repApproval === 'REVISI' ? t.rejectedBy : undefined)),
        dispatchApproverId:
          rep.approvedById ||
          rep.rejectedById ||
          (isLatest && (repApproval === 'APPROVED' ? t.approvedById : t.rejectedById)),
        approvalTimestamp: approvalTs,
        approvalNotes:
          rep.approvalNotes ||
          (isLatest && repApproval === 'APPROVED' ? t.approvalNotes : undefined),
        revisionReason:
          rep.revisionReason ||
          rep.rejectionReason ||
          (isLatest && (repApproval === 'REJECTED' || repApproval === 'REVISI')
            ? t.rejectionReason
            : undefined),
        finalWoStatus:
          repApproval === 'APPROVED'
            ? repOutcome || 'Done'
            : normalizeDispatchWoAgentStatus(rep.finalWoStatus) || t.statusWOAgent || 'In Progress',
        actionType,
        previousStatus:
          rep.previousStatus ||
          matchingApprovalHist?.previousStatus ||
          (actionType === 'APPROVED' || actionType === 'REVISION_REQUESTED' ? 'BUTUH APPROVAL' : undefined),
        newStatus:
          rep.newStatus ||
          matchingApprovalHist?.newStatus ||
          (actionType === 'APPROVED' ? 'APPROVED' : actionType === 'REVISION_REQUESTED' ? 'REJECTED' : undefined),
        actorUserId:
          rep.actorUserId ||
          matchingApprovalHist?.actorUserId ||
          rep.approvedById ||
          rep.rejectedById ||
          undefined,
        actorUsername:
          rep.actorUsername ||
          matchingApprovalHist?.actorUsername ||
          undefined,
        actorRole:
          rep.actorRole ||
          matchingApprovalHist?.actorRole ||
          (actionType !== 'REPORT_SUBMITTED' ? 'dispatch' : rep.userRole || 'installer')
      });
    });

    // Emit dedicated VERIFIED entries from verificationHistory
    verificationHistList.forEach((vh: any, idx: number) => {
      if (!vh || vh.actionType !== 'VERIFIED') return;
      const verTimestamp = vh.timestamp || t.technicalReport?.verifiedAt || t.updatedAt || t.createdAt;
      const canonicalReport = normalizeCanonicalReportStatus(t.reportStatusLabel || t.statusWOInstaller);
      items.push({
        id: vh.id || `ver_${t.id}_${idx}`,
        ticketId: t.id,
        woNumber: vh.woNumber || t.woNumber || t.workOrderNumber || '',
        appointmentDate: getTicketAppointmentDateServer(t),
        slotTime: t.slotTime || '',
        customerName: t.customerName || '',
        installerName: t.technicalReport?.submittedBy || t.installerName || '-',
        installerId: t.installerId || undefined,
        vendorName: t.contactorName || t.contractorName || '-',
        area: t.area || '-',
        leaderName: t.leaderName || '-',
        versionNumber: totalVersions > 0 ? totalVersions : 1,
        reportStatus: canonicalReport !== 'NONE' ? canonicalReport : 'COMPLETE',
        reasonReport: t.reasonReportLabel || t.technicalReport?.workResult || 'Verifikasi Laporan Teknis',
        rootCause: t.rootcauseLabel || t.technicalReport?.rootCause || '',
        remarks: vh.remarks || t.verificationNotes || t.technicalReport?.verificationNotes || '-',
        submittedAt: verTimestamp,
        submittedBy: vh.actorName || vh.actorUsername || 'Dispatch',
        approvalStatus: 'VERIFIED',
        dispatchApprovalStatus: 'VERIFIED',
        dispatchApprover: vh.actorName || vh.actorUsername || t.technicalReport?.verifiedBy,
        dispatchApproverId: vh.actorUserId || t.technicalReport?.verifiedById,
        approvalTimestamp: verTimestamp,
        approvalNotes: vh.remarks,
        verificationNotes: vh.remarks,
        finalWoStatus: t.statusWOAgent || 'In Progress',
        actionType: 'VERIFIED',
        previousStatus: vh.previousStatus || 'BELUM VERIFIKASI',
        newStatus: vh.newStatus || 'TERVERIFIKASI',
        actorUserId: vh.actorUserId,
        actorUsername: vh.actorUsername,
        actorRole: vh.actorRole || 'dispatch'
      });
    });

    // Legacy fallback if technicalReport was verified without verificationHistory
    if (
      t.technicalReport?.verifiedByDispatch &&
      !verificationHistList.some((vh: any) => vh && vh.actionType === 'VERIFIED')
    ) {
      const verTs = t.technicalReport.verifiedAt || t.updatedAt || t.createdAt;
      const verRemarks = t.technicalReport.verificationNotes || t.verificationNotes || '';
      items.push({
        id: `ver_legacy_${t.id}`,
        ticketId: t.id,
        woNumber: t.woNumber || t.workOrderNumber || '',
        appointmentDate: getTicketAppointmentDateServer(t),
        slotTime: t.slotTime || '',
        customerName: t.customerName || '',
        installerName: t.technicalReport.submittedBy || t.installerName || '-',
        installerId: t.installerId || undefined,
        vendorName: t.contactorName || t.contractorName || '-',
        area: t.area || '-',
        leaderName: t.leaderName || '-',
        versionNumber: totalVersions > 0 ? totalVersions : 1,
        reportStatus: normalizeCanonicalReportStatus(t.reportStatusLabel) !== 'NONE' ? normalizeCanonicalReportStatus(t.reportStatusLabel) : 'COMPLETE',
        reasonReport: t.technicalReport.workResult || 'Verifikasi Laporan Teknis',
        rootCause: t.technicalReport.rootCause || '',
        remarks: verRemarks || t.technicalReport.technicalDescription || '-',
        submittedAt: verTs,
        submittedBy: t.technicalReport.verifiedBy || 'Dispatch',
        approvalStatus: 'VERIFIED',
        dispatchApprovalStatus: 'VERIFIED',
        dispatchApprover: t.technicalReport.verifiedBy,
        dispatchApproverId: t.technicalReport.verifiedById,
        approvalTimestamp: verTs,
        approvalNotes: verRemarks || undefined,
        verificationNotes: verRemarks || undefined,
        finalWoStatus: t.statusWOAgent || 'In Progress',
        actionType: 'VERIFIED',
        previousStatus: 'BELUM VERIFIKASI',
        newStatus: 'TERVERIFIKASI',
        actorUserId: t.technicalReport.verifiedById,
        actorRole: 'dispatch'
      });
    }

    // TechnicalReport-only approved tickets with no progressReports array
    if (reports.length === 0 && approvalHistList.length > 0) {
      approvalHistList.forEach((ah: any, idx: number) => {
        if (!ah) return;
        items.push({
          id: ah.id || `app_legacy_${t.id}_${idx}`,
          ticketId: t.id,
          woNumber: t.woNumber || t.workOrderNumber || '',
          appointmentDate: getTicketAppointmentDateServer(t),
          slotTime: t.slotTime || '',
          customerName: t.customerName || '',
          installerName: t.technicalReport?.submittedBy || t.installerName || '-',
          installerId: t.installerId || undefined,
          vendorName: t.contactorName || t.contractorName || '-',
          area: t.area || '-',
          leaderName: t.leaderName || '-',
          versionNumber: ah.reportVersionNumber || 1,
          reportStatus: ah.reportStatusLabel || 'COMPLETE',
          reasonReport: t.reasonReportLabel || t.technicalReport?.workResult || '',
          rootCause: t.rootcauseLabel || '',
          remarks: ah.approvalNotes || t.remarksWOInstaller || '-',
          submittedAt: ah.timestamp || t.approvedAt || t.updatedAt,
          submittedBy: ah.approvedBy || t.approvedBy || '-',
          approvalStatus: 'APPROVED',
          dispatchApprovalStatus: ah.dispatchApprovalStatus || t.dispatchApprovalStatus,
          ticketResult: ah.ticketResult || 'Closed',
          dispatchApprover: ah.approvedBy,
          dispatchApproverId: ah.actorUserId || ah.approvedById,
          approvalTimestamp: ah.timestamp,
          approvalNotes: ah.approvalNotes,
          finalWoStatus: ah.woAgentStatus || t.statusWOAgent || 'Done',
          actionType: ah.actionType || 'APPROVED',
          previousStatus: ah.previousStatus || 'BUTUH APPROVAL',
          newStatus: ah.newStatus || 'APPROVED',
          actorUserId: ah.actorUserId || ah.approvedById,
          actorUsername: ah.actorUsername,
          actorRole: ah.actorRole || 'dispatch'
        });
      });
    }
  });

  return items.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
}
