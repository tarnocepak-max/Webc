export interface FormattedSlotTimeResult {
  label: string;
  isEmpty: boolean;
}

const EMPTY_SLOT_TOKENS = new Set([
  '',
  '-',
  '--',
  '---',
  'n/a',
  'na',
  'none',
  'nil',
  'null',
  'undefined',
  'kosong',
  'tidak ada',
  'belum tersedia',
  'belum diatur'
]);

const HIDDEN_MAINTENANCE_WORK_TYPE_RE = /^maintenance[\s_-]*(?:complaint|request)s?$/i;

function padTwoDigits(rawHour: string): string {
  const num = parseInt(rawHour, 10);
  if (!Number.isFinite(num)) return rawHour;
  return String(num).padStart(2, '0');
}

/**
 * Formats an existing Ticket.slotTime string into a clean, readable WIB label
 * (e.g. "13:00 - 15:00" -> "13.00 – 15.00 WIB") without fabricating missing hours.
 */
export function formatInstallerSlotTimeBadge(
  slotTime?: string | null
): FormattedSlotTimeResult {
  if (slotTime === null || slotTime === undefined) {
    return { label: 'Slot belum tersedia', isEmpty: true };
  }

  const trimmed = String(slotTime).replace(/\s+/g, ' ').trim();
  if (!trimmed || EMPTY_SLOT_TOKENS.has(trimmed.toLowerCase())) {
    return { label: 'Slot belum tersedia', isEmpty: true };
  }

  const rangeMatch = trimmed.match(
    /^(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})(?:\s*wib)?$/i
  );
  if (rangeMatch) {
    const start = `${padTwoDigits(rangeMatch[1])}.${rangeMatch[2]}`;
    const end = `${padTwoDigits(rangeMatch[3])}.${rangeMatch[4]}`;
    return { label: `${start} – ${end} WIB`, isEmpty: false };
  }

  const singleTimeMatch = trimmed.match(/^(\d{1,2})[:.](\d{2})(?:\s*wib)?$/i);
  if (singleTimeMatch) {
    const time = `${padTwoDigits(singleTimeMatch[1])}.${singleTimeMatch[2]}`;
    return { label: `${time} WIB`, isEmpty: false };
  }

  return { label: trimmed, isEmpty: false };
}

/**
 * Returns the Work Type label to display on the Installer Ticket Card,
 * suppressing "Maintenance Complaint" and "Maintenance Request" strictly at the UI card level
 * without mutating underlying Ticket or database values.
 */
export function getVisibleInstallerCardWorkType(
  ticketCategory?: string | null,
  appointmentType?: string | null
): string | null {
  const rawCategory = String(ticketCategory || '').trim();
  const rawApptType = String(appointmentType || '').trim();
  const candidate = rawCategory || rawApptType || 'New Installation';

  if (HIDDEN_MAINTENANCE_WORK_TYPE_RE.test(candidate)) {
    return null;
  }

  return candidate;
}
