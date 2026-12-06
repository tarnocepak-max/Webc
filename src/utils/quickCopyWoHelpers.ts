import type { Ticket } from '../types/index.ts';
import { isEmptyImportValue } from '../services/importWhitelistCore.ts';
import {
  decodeHtmlAndBreaks,
  formatWorkOrderAddress,
  isMeaningfulAddressValue
} from './addressFormatter.ts';

export interface QuickCopyWoData {
  woNumber: string;
  customerName: string;
  idCustomer: string;
  address: string;
}

export type QuickCopyFieldKey = 'woNumber' | 'customerName' | 'idCustomer' | 'address' | 'all';

const EMPTY_SCALAR_PLACEHOLDERS = new Set([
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
  'belum ada',
  'belum tersedia'
]);

function cleanScalarField(value: unknown): string {
  if (isEmptyImportValue(value)) return '';
  const str = decodeHtmlAndBreaks(value)
    .replace(/\s+/g, ' ')
    .trim();
  if (!str || isEmptyImportValue(str)) return '';
  if (EMPTY_SCALAR_PLACEHOLDERS.has(str.toLowerCase())) return '';
  return str;
}

function resolveFirstNonEmptyScalar(
  record: Record<string, unknown>,
  keys: readonly string[]
): string {
  for (const key of keys) {
    const cleaned = cleanScalarField(record[key]);
    if (cleaned) return cleaned;
  }
  return '';
}

/**
 * Resolves the complete, untruncated customer address string for display & clipboard copy.
 * Combines formatted primary address lines and additional locations (e.g. cluster/landmark),
 * falling back cleanly to raw Ticket address fields without truncating or omitting parts.
 */
export function extractCompleteQuickCopyAddress(
  ticket?: Partial<Ticket> | Record<string, unknown> | null
): string {
  if (!ticket || typeof ticket !== 'object') return '';

  const formatted = formatWorkOrderAddress(ticket as Partial<Ticket>);
  if (formatted.hasAddress) {
    const parts: string[] = [];
    const seenNormalized = new Set<string>();

    const pushUniquePart = (rawPart: string) => {
      const normalizedSingleLine = rawPart
        .replace(/\r?\n+/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!isMeaningfulAddressValue(normalizedSingleLine)) return;
      const dedupeKey = normalizedSingleLine.toLowerCase();
      if (seenNormalized.has(dedupeKey)) return;
      seenNormalized.add(dedupeKey);
      parts.push(normalizedSingleLine);
    };

    for (const line of formatted.lines) {
      pushUniquePart(line);
    }
    for (const extraLoc of formatted.additionalLocations) {
      pushUniquePart(extraLoc);
    }

    if (parts.length > 0) {
      return parts.join(', ');
    }
  }

  const record = ticket as Record<string, unknown>;
  const fallbackCandidates = [
    record.streetName,
    record.address,
    record.streetAlternatif,
    record.clusterName,
    record.area,
    record.city,
    record.postalCode
  ];

  const fallbackParts: string[] = [];
  const seenFallback = new Set<string>();
  for (const candidate of fallbackCandidates) {
    const cleaned = cleanScalarField(candidate);
    if (!cleaned || !isMeaningfulAddressValue(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seenFallback.has(key)) continue;
    seenFallback.add(key);
    fallbackParts.push(cleaned);
  }

  return fallbackParts.join(', ');
}

/**
 * Extracts the 4 core Quick Copy fields strictly from existing open Ticket Fullview data.
 */
export function extractQuickCopyWoData(
  ticket?: Partial<Ticket> | Record<string, unknown> | null
): QuickCopyWoData {
  if (!ticket || typeof ticket !== 'object') {
    return {
      woNumber: '',
      customerName: '',
      idCustomer: '',
      address: ''
    };
  }

  const record = ticket as Record<string, unknown>;

  return {
    woNumber: resolveFirstNonEmptyScalar(record, ['woNumber', 'workOrderNumber']),
    customerName: resolveFirstNonEmptyScalar(record, ['customerName', 'endUserName']),
    idCustomer: resolveFirstNonEmptyScalar(record, ['idCustomer', 'customerId']),
    address: extractCompleteQuickCopyAddress(ticket)
  };
}

/**
 * Formats all non-empty Quick Copy fields in the exact required order:
 * WO Number: [WO Number]
 * Customer Name: [Customer Name]
 * ID Customer: [ID Customer]
 * Alamat: [Alamat]
 *
 * Empty fields are omitted cleanly so no blank labels appear.
 */
export function formatQuickCopyAllText(data: QuickCopyWoData): string {
  const lines: string[] = [];

  if (data.woNumber) {
    lines.push(`WO Number: ${data.woNumber}`);
  }
  if (data.customerName) {
    lines.push(`Customer Name: ${data.customerName}`);
  }
  if (data.idCustomer) {
    lines.push(`ID Customer: ${data.idCustomer}`);
  }
  if (data.address) {
    lines.push(`Alamat: ${data.address}`);
  }

  return lines.join('\n');
}

/**
 * Safe clipboard copy helper with textarea fallback for constrained iframe / mobile WebViews.
 */
export async function copyTextToClipboardSafe(text: string): Promise<boolean> {
  if (!text) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return Boolean(copied);
    } catch {
      return false;
    }
  }

  return false;
}
