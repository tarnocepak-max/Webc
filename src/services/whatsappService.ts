import { Ticket } from '../types/index.ts';
import { decodeHtmlAndBreaks, formatWorkOrderAddress } from '../utils/addressFormatter.ts';

/**
 * Normalizes phone numbers to Indonesian international format (E.164 without '+').
 * Examples:
 * - '081234567890' -> '6281234567890'
 * - '+62 812-3456-7890' -> '6281234567890'
 * - '6281234567890' -> '6281234567890'
 * - '81234567890' -> '6281234567890'
 */
export function normalizePhoneNumber(phone: string | undefined | null): string {
  if (!phone) return '';
  // Strip everything except digits
  let digits = String(phone).replace(/\D/g, '');

  if (digits.startsWith('0')) {
    digits = '62' + digits.substring(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  } else if (!digits.startsWith('62') && digits.length >= 8) {
    // If entered without country code but looks like ID mobile
    digits = '62' + digits;
  }

  return digits;
}

export function isValidPhoneNumber(phone: string): boolean {
  const normalized = normalizePhoneNumber(phone);
  // Indonesian numbers usually 628... and total 10 to 14 digits
  return /^62[2-9]\d{7,12}$/.test(normalized);
}

export interface RenderTemplateResult {
  renderedText: string;
  missingVariables: string[];
  hasWarnings: boolean;
}

/**
 * Replaces {{variable}} placeholders with ticket values.
 * Never outputs 'null', 'undefined', or 'N/A'.
 */
export function renderWhatsAppMessage(templateBody: string | undefined | null, ticket: Partial<Ticket>): RenderTemplateResult {
  if (typeof templateBody !== 'string') {
    console.warn('[WhatsAppService] renderWhatsAppMessage received non-string templateBody:', typeof templateBody);
    return {
      renderedText: '',
      missingVariables: [],
      hasWarnings: true
    };
  }
  const safeTicket: Partial<Ticket> = ticket && typeof ticket === 'object' ? ticket : {};
  const missingVariables: string[] = [];
  const formattedAddress = formatWorkOrderAddress(safeTicket);
  const cleanPrimaryAddress =
    formattedAddress.formattedSingleLine || decodeHtmlAndBreaks(typeof safeTicket.streetName === 'string' ? safeTicket.streetName : '');
  const cleanAdditionalLoc =
    formattedAddress.additionalLocations.length > 0
      ? formattedAddress.additionalLocations.join(' · ')
      : decodeHtmlAndBreaks(typeof safeTicket.streetAlternatif === 'string' ? safeTicket.streetAlternatif : '');

  const strOrEmpty = (v: unknown): string => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return '';
  };

  // Map possible placeholder variations
  const varMap: Record<string, string> = {
    customer_name: strOrEmpty(safeTicket.customerName),
    customer_id: strOrEmpty(safeTicket.idCustomer),
    customer_phone: strOrEmpty(safeTicket.customerPhone),
    wo_number: strOrEmpty(safeTicket.woNumber),
    ticket_number: strOrEmpty(safeTicket.ticketNumber) || strOrEmpty(safeTicket.woNumber),
    ticket_category: strOrEmpty(safeTicket.ticketCategory),
    slot_time: strOrEmpty(safeTicket.slotTime),
    street_name: cleanPrimaryAddress,
    formatted_address: formattedAddress.copyText || cleanPrimaryAddress,
    full_address: formattedAddress.copyText || cleanPrimaryAddress,
    street_alternatif: cleanAdditionalLoc,
    cluster_name: decodeHtmlAndBreaks(strOrEmpty(safeTicket.clusterName)),
    area: decodeHtmlAndBreaks(strOrEmpty(safeTicket.area)),
    contractor_name: strOrEmpty(safeTicket.contactorName || safeTicket.contractorName),
    contactor_name: strOrEmpty(safeTicket.contactorName || safeTicket.contractorName),
    installer_name: strOrEmpty(safeTicket.installerName),
    installer_phone: strOrEmpty((safeTicket as any).installerContact || (safeTicket as any).installerPhone),
    leader_name: strOrEmpty(safeTicket.leaderName),
    date: strOrEmpty(safeTicket.appointmentDate),
    appointment_date: strOrEmpty(safeTicket.appointmentDate),
    fdt_code: strOrEmpty(safeTicket.fdtCode),
    fat_code: strOrEmpty(safeTicket.fatCode)
  };

  // Add any custom fields safely
  if (safeTicket.additionalFields && typeof safeTicket.additionalFields === 'object') {
    Object.entries(safeTicket.additionalFields).forEach(([k, v]) => {
      if (typeof k === 'string' && k.trim()) {
        varMap[k.toLowerCase()] = strOrEmpty(v);
      }
    });
  }

  const rendered = templateBody.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, varName: string) => {
    const key = String(varName || '').toLowerCase();
    const val = varMap[key];
    if (typeof val !== 'string' || val.trim() === '') {
      missingVariables.push(varName);
      // Clean fallback: empty string instead of undefined/null
      return '';
    }
    return val;
  });

  return {
    renderedText: rendered,
    missingVariables: Array.from(new Set(missingVariables)),
    hasWarnings: missingVariables.length > 0
  };
}

/**
 * Generates official click-to-chat WhatsApp URL
 * https://wa.me/628xxxxxxxxxx?text=...
 */
export function buildWhatsAppClickToChatUrl(phone: string, messageText: string): { url: string; error?: string } {
  const normalizedPhone = normalizePhoneNumber(phone);

  if (!isValidPhoneNumber(normalizedPhone)) {
    return {
      url: '',
      error: `Nomor telepon tidak valid untuk WhatsApp Indonesia (${phone || 'Kosong'}). Pastikan diawali 08/628 dan minimal 10 digit.`
    };
  }

  const encodedMessage = encodeURIComponent(messageText);
  const url = `https://wa.me/${normalizedPhone}?text=${encodedMessage}`;
  return { url };
}
