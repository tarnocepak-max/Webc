/**
 * Shared MoraJaws App Flow Helpers (Server & Adapter)
 *
 * Implements:
 * 1. Automatic WO Distribution to Leader:
 *    Match Contractor/Vendor + Area first, then fallback to Contractor-level Leader.
 *    Never select a random Leader fallback; otherwise mark as Belum Terdistribusi
 *    ('unmapped_contractor' or 'unmapped_leader') with clear reason.
 * 3. Scope matching helpers for Contractor & Area.
 * 4. Supabase ticket_messages normalization (readBy, category, timestamp).
 */

import {
  isScopeTextMatchCanonical,
  doesContractorScopeMatchCanonical,
  doesAreaScopeMatchCanonical
} from '../shared/woKpiEngine.ts';

export interface AutoDistributionOutcome {
  matched: boolean;
  distributionStatus:
    | 'distributed'
    | 'unmapped_contractor'
    | 'unmapped_leader'
    | 'coverage_mismatch'
    | 'schedule_not_available';
  distributionNotes: string;
  contractorId?: string;
  contractorName?: string;
  contactorName?: string;
  leaderId?: string;
  leaderName?: string;
  leaderContact?: string;
  corlapName?: string;
}

function norm(val?: string | null): string {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isContractorMatch(a?: string | null, b?: string | null): boolean {
  return isScopeTextMatchCanonical(a, b);
}

export function isAreaMatch(a?: string | null, b?: string | null): boolean {
  return isScopeTextMatchCanonical(a, b);
}

export interface ContractorScopeInput {
  userContractorId?: string | null;
  userContractorName?: string | null;
  targetContractorId?: string | null;
  targetContractorName?: string | null;
}

/**
 * Matches contractor scope using canonical strict rules (ID-first, no substring matching, fail-closed).
 */
export function doesContractorScopeMatch(input: ContractorScopeInput): boolean {
  return doesContractorScopeMatchCanonical(input);
}

/**
 * Matches Area scope using canonical strict identity (exact match, fail-closed on empty/ambiguous area).
 */
export function doesAreaScopeMatch(userArea?: string | null, targetArea?: string | null): boolean {
  return doesAreaScopeMatchCanonical(userArea, targetArea);
}

export function formatScopeLabel(contractorName?: string | null, contractorId?: string | null): string {
  const name = String(contractorName || '').trim();
  const id = String(contractorId || '').trim();
  if (name && id && norm(name) !== norm(id)) return `${name} (${id})`;
  return name || id || '-';
}

function userMatchesContractor(
  user: any,
  contractorObj: any | undefined,
  rawContractorName: string
): boolean {
  const uContrId = user?.contractorId || user?.contractor_id;
  const uContrName = user?.contractor;

  if (contractorObj) {
    if (
      doesContractorScopeMatchCanonical({
        userContractorId: uContrId,
        userContractorName: uContrName,
        targetContractorId: contractorObj.id,
        targetContractorName: contractorObj.name
      })
    ) {
      return true;
    }
    const cCode = norm(contractorObj.code);
    if (!uContrId && cCode && norm(uContrName) === cCode) {
      return true;
    }
    if (norm(uContrId) && norm(contractorObj.id)) {
      return false;
    }
  }

  if (rawContractorName) {
    return doesContractorScopeMatchCanonical({
      userContractorId: uContrId,
      userContractorName: uContrName,
      targetContractorName: rawContractorName
    });
  }

  return false;
}

/**
 * Resolves the authoritative Leader for an imported Work Order.
 * Priority:
 *  1) Active Leader matching Contractor AND Area
 *  2) Active Contractor-level Leader matching Contractor (preferring designated contractor leaderId/leaderName or leader without area restriction, then deterministic Contractor Leader)
 *  3) Never select a random leader across contractors; return unmapped_contractor / unmapped_leader ('Belum Terdistribusi')
 */
export function resolveLeaderForWorkOrder(
  ticket: any,
  users: any[] = [],
  contractors: any[] = []
): AutoDistributionOutcome {
  const rawContractorName = String(
    ticket?.contactorName || ticket?.contractorName || ticket?.contractor_name || ''
  ).trim();
  const rawContractorId = String(ticket?.contractorId || ticket?.contractor_id || '').trim();
  const rawArea = String(ticket?.area || '').trim();

  if (!rawContractorName && !rawContractorId) {
    return {
      matched: false,
      distributionStatus: 'unmapped_contractor',
      distributionNotes: 'Belum Terdistribusi: Contractor/Vendor pada Work Order kosong.'
    };
  }

  const activeContractors = (contractors || []).filter(
    c => c && c.active !== false && !c.isArchived
  );

  const matchedContractor = activeContractors.find(c => {
    if (rawContractorId && norm(c.id) === norm(rawContractorId)) return true;
    if (rawContractorName) {
      if (norm(c.name) === norm(rawContractorName)) return true;
      if (c.code && norm(c.code) === norm(rawContractorName)) return true;
      if (isContractorMatch(c.name, rawContractorName)) return true;
    }
    return false;
  });

  const activeLeaders = (users || []).filter(
    u => u && u.role === 'leader' && u.active !== false && !u.isDeleted
  );

  // Filter active leaders belonging to this contractor
  const contractorLeaders = activeLeaders
    .filter(u => userMatchesContractor(u, matchedContractor, rawContractorName))
    .sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));

  if (!matchedContractor && contractorLeaders.length === 0) {
    return {
      matched: false,
      distributionStatus: 'unmapped_contractor',
      distributionNotes: `Belum Terdistribusi: Contractor/Vendor "${rawContractorName || rawContractorId}" tidak dikenali dalam Master Contractor.`
    };
  }

  const canonicalContractorName = matchedContractor?.name || rawContractorName;
  const canonicalContractorId = matchedContractor?.id || rawContractorId || undefined;

  // Priority 1: Match Contractor AND Area
  if (rawArea) {
    const areaMatchedLeader = contractorLeaders.find(u => u.area && isAreaMatch(u.area, rawArea));
    if (areaMatchedLeader) {
      return {
        matched: true,
        distributionStatus: 'distributed',
        distributionNotes: `Terdistribusi otomatis ke Leader ${areaMatchedLeader.name} (Contractor: ${canonicalContractorName}, Area: ${areaMatchedLeader.area || rawArea}).`,
        contractorId: canonicalContractorId,
        contractorName: canonicalContractorName,
        contactorName: canonicalContractorName,
        leaderId: areaMatchedLeader.id,
        leaderName: areaMatchedLeader.name,
        leaderContact: areaMatchedLeader.phone || undefined,
        corlapName: areaMatchedLeader.name
      };
    }
  }

  // Priority 2: Fallback to Contractor-level Leader
  let contractorLeader: any = null;
  if (matchedContractor?.leaderId || matchedContractor?.leaderName) {
    contractorLeader = contractorLeaders.find(
      u =>
        (matchedContractor.leaderId && u.id === matchedContractor.leaderId) ||
        (matchedContractor.leaderName && norm(u.name) === norm(matchedContractor.leaderName))
    ) || null;
  }
  if (!contractorLeader) {
    // Prefer leader without area restriction first, otherwise first active leader in contractor
    contractorLeader =
      contractorLeaders.find(u => !String(u.area || '').trim()) ||
      contractorLeaders[0] ||
      null;
  }

  if (contractorLeader) {
    return {
      matched: true,
      distributionStatus: 'distributed',
      distributionNotes: `Terdistribusi otomatis ke Contractor Leader ${contractorLeader.name} (${canonicalContractorName}).`,
      contractorId: canonicalContractorId,
      contractorName: canonicalContractorName,
      contactorName: canonicalContractorName,
      leaderId: contractorLeader.id,
      leaderName: contractorLeader.name,
      leaderContact: contractorLeader.phone || undefined,
      corlapName: contractorLeader.name
    };
  }

  // Fallback if contractor record has leaderName configured (even without matching user object) — keep traceable
  if (matchedContractor?.leaderName && String(matchedContractor.leaderName).trim()) {
    return {
      matched: true,
      distributionStatus: 'distributed',
      distributionNotes: `Terdistribusi ke Contractor Leader ${matchedContractor.leaderName} (${canonicalContractorName}).`,
      contractorId: canonicalContractorId,
      contractorName: canonicalContractorName,
      contactorName: canonicalContractorName,
      leaderId: matchedContractor.leaderId || undefined,
      leaderName: matchedContractor.leaderName.trim(),
      corlapName: matchedContractor.leaderName.trim()
    };
  }

  return {
    matched: false,
    distributionStatus: 'unmapped_leader',
    distributionNotes: `Belum Terdistribusi: Contractor "${canonicalContractorName}" belum memiliki akun Leader aktif.`,
    contractorId: canonicalContractorId,
    contractorName: canonicalContractorName,
    contactorName: canonicalContractorName
  };
}


/**
 * Normalizes a Supabase ticket_messages row into the canonical TicketMessage shape.
 */
export function mapSupabaseMessageToModel(row: any): any {
  if (!row) return null;
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const readBy: string[] = Array.from(
    new Set(
      (Array.isArray(payload.readBy)
        ? payload.readBy
        : row.sender_id
        ? [String(row.sender_id)]
        : []
      )
        .filter((x: any) => typeof x === 'string' && x.trim().length > 0)
        .map((x: string) => x.trim())
    )
  );
  const rawDelivered = Array.isArray(payload.deliveredTo) ? payload.deliveredTo : [];
  const deliveredTo: string[] = Array.from(
    new Set(
      [...rawDelivered, ...readBy, ...(row.sender_id ? [String(row.sender_id)] : [])]
        .filter((x: any) => typeof x === 'string' && x.trim().length > 0)
        .map((x: string) => x.trim())
    )
  );
  const rawCategory = payload.category ?? row.category;
  const normalizedCategory =
    typeof rawCategory === 'string' && rawCategory.trim().length > 0 ? rawCategory.trim() : undefined;

  return {
    id: String(row.id || ''),
    ...(payload.clientMessageId ? { clientMessageId: String(payload.clientMessageId) } : {}),
    ticketId: String(row.ticket_id || row.ticketId || ''),
    woNumber: String(row.wo_number || row.woNumber || ''),
    senderId: String(row.sender_id || row.senderId || ''),
    senderName: String(row.sender_name || row.senderName || ''),
    senderRole: row.sender_role || row.senderRole || 'installer',
    text: String(row.message_text ?? row.text ?? ''),
    category: normalizedCategory,
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    timestamp: row.created_at || row.timestamp || new Date().toISOString(),
    updatedAt: payload.updatedAt || row.created_at || row.timestamp || new Date().toISOString(),
    deliveredTo,
    deliveredAt: payload.deliveredAt && typeof payload.deliveredAt === 'object' ? payload.deliveredAt : undefined,
    readBy,
    readAt: payload.readAt && typeof payload.readAt === 'object' ? payload.readAt : undefined,
    isCheckIn: Boolean(payload.isCheckIn)
  };
}
