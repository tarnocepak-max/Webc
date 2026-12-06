export type WoVerificationActionType = 'VERIFIED' | 'APPROVED' | 'REVISION_REQUESTED';

export interface MandatoryRemarksValidationResult {
  valid: boolean;
  trimmed: string;
  error?: string;
}

export const MANDATORY_REMARKS_PLACEHOLDER =
  'Masukkan alasan atau keterangan verifikasi/approval WO...';

export function validateMandatoryRemarks(raw: unknown): MandatoryRemarksValidationResult {
  if (raw === null || raw === undefined || typeof raw !== 'string') {
    return {
      valid: false,
      trimmed: '',
      error: 'Remarks wajib diisi sebelum melanjutkan tindakan verifikasi atau approval WO.'
    };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      trimmed: '',
      error: 'Remarks wajib diisi dan tidak boleh kosong atau hanya berisi spasi.'
    };
  }
  return {
    valid: true,
    trimmed
  };
}

export function extractMandatoryRemarksFromBody(body: any): MandatoryRemarksValidationResult {
  if (!body || typeof body !== 'object') {
    return validateMandatoryRemarks(undefined);
  }
  const raw =
    body.remarks !== undefined
      ? body.remarks
      : body.notes !== undefined
      ? body.notes
      : body.reason;
  return validateMandatoryRemarks(raw);
}

export function hasExplicitRemarksInBody(body: any): boolean {
  if (!body || typeof body !== 'object') return false;
  return body.remarks !== undefined || body.notes !== undefined || body.reason !== undefined;
}

export type PersistedWoRemarksSource = 'dispatch_verification_remarks' | 'existing_approval_remarks';

export interface PersistedWoRemarksResolution {
  found: boolean;
  source: PersistedWoRemarksSource | null;
  remarks: string;
  historyId?: string;
}

function normalizePersistedRemarkString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined') {
    return null;
  }
  return trimmed;
}

/**
 * Resolves valid, persisted Dispatch Verification Remarks (Condition A) or
 * existing Approval Remarks (Condition B) strictly from the target WO record.
 * Never accepts unsaved/local drafts or remarks belonging to another WO.
 */
export function resolvePersistedWoRemarks(
  ticket: any,
  expectedTicketId?: string
): PersistedWoRemarksResolution {
  if (!ticket || typeof ticket !== 'object') {
    return { found: false, source: null, remarks: '' };
  }

  if (expectedTicketId) {
    const cleanExpected = String(expectedTicketId).trim();
    const ticketId = String(ticket.id || '').trim();
    const woNumber = String(ticket.woNumber || '').trim();
    if (cleanExpected && ticketId !== cleanExpected && woNumber !== cleanExpected) {
      return { found: false, source: null, remarks: '' };
    }
  }

  const verificationHistory = Array.isArray(ticket.verificationHistory) ? ticket.verificationHistory : [];
  const matchingVerifiedEntry = verificationHistory.find((entry: any) => {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.actionType && entry.actionType !== 'VERIFIED') return false;
    if (entry.ticketId && ticket.id && String(entry.ticketId).trim() !== String(ticket.id).trim()) {
      return false;
    }
    if (entry.woNumber && ticket.woNumber && String(entry.woNumber).trim() !== String(ticket.woNumber).trim()) {
      return false;
    }
    return Boolean(normalizePersistedRemarkString(entry.remarks));
  });

  // Condition A: Persisted Dispatch Verification Remarks
  const topVerificationNotes = normalizePersistedRemarkString(ticket.verificationNotes);
  if (topVerificationNotes) {
    return {
      found: true,
      source: 'dispatch_verification_remarks',
      remarks: topVerificationNotes,
      historyId: matchingVerifiedEntry?.id
    };
  }

  const techVerificationNotes = normalizePersistedRemarkString(ticket.technicalReport?.verificationNotes);
  if (techVerificationNotes && (ticket.technicalReport?.verifiedByDispatch || matchingVerifiedEntry || techVerificationNotes.length > 0)) {
    return {
      found: true,
      source: 'dispatch_verification_remarks',
      remarks: techVerificationNotes,
      historyId: matchingVerifiedEntry?.id
    };
  }

  const verifiedEntryRemarks = normalizePersistedRemarkString(matchingVerifiedEntry?.remarks);
  if (verifiedEntryRemarks) {
    return {
      found: true,
      source: 'dispatch_verification_remarks',
      remarks: verifiedEntryRemarks,
      historyId: matchingVerifiedEntry?.id
    };
  }

  // Condition B: Persisted Approval Remarks (from prior approval / reopen snapshot)
  const approvalHistory = Array.isArray(ticket.approvalHistory) ? ticket.approvalHistory : [];
  const matchingApprovedEntry = approvalHistory.find((entry: any) => {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.approvalStatus && String(entry.approvalStatus).trim().toUpperCase() !== 'APPROVED') {
      return false;
    }
    return Boolean(normalizePersistedRemarkString(entry.approvalNotes));
  });

  const topApprovalNotes = normalizePersistedRemarkString(ticket.approvalNotes);
  if (topApprovalNotes) {
    return {
      found: true,
      source: 'existing_approval_remarks',
      remarks: topApprovalNotes,
      historyId: matchingApprovedEntry?.id
    };
  }

  const approvedEntryRemarks = normalizePersistedRemarkString(matchingApprovedEntry?.approvalNotes);
  if (approvedEntryRemarks) {
    return {
      found: true,
      source: 'existing_approval_remarks',
      remarks: approvedEntryRemarks,
      historyId: matchingApprovedEntry?.id
    };
  }

  const reopenHistory = Array.isArray(ticket.reopenHistory) ? ticket.reopenHistory : [];
  const matchingReopenEntry = reopenHistory.find((entry: any) =>
    Boolean(normalizePersistedRemarkString(entry?.previousApprovalNotes))
  );
  const reopenApprovalNotes = normalizePersistedRemarkString(matchingReopenEntry?.previousApprovalNotes);
  if (reopenApprovalNotes) {
    return {
      found: true,
      source: 'existing_approval_remarks',
      remarks: reopenApprovalNotes,
      historyId: matchingReopenEntry?.id || matchingApprovedEntry?.id
    };
  }

  const closeNotes = normalizePersistedRemarkString(ticket.closeNotes);
  const hasApprovalContext = Boolean(
    ticket.approvedAt ||
      ticket.closedAt ||
      approvalHistory.length > 0 ||
      reopenHistory.length > 0
  );
  if (closeNotes && hasApprovalContext) {
    return {
      found: true,
      source: 'existing_approval_remarks',
      remarks: closeNotes,
      historyId: matchingApprovedEntry?.id
    };
  }

  return { found: false, source: null, remarks: '' };
}

