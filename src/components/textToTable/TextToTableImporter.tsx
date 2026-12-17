import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { useAnimation } from '../../context/AnimationContext';
import {
  parseWorkOrderText,
  parseWorkOrderFile,
  detectImportFormat,
  detectTemplateSignature
} from '../../services/textToTableParser';
import {
  TextToTableResult,
  ParsedRowData,
  ImportMode,
  ImportJobSummary,
  ImportRowErrorRecord,
  ImportMergePreviewSummary,
  Ticket
} from '../../types/index.ts';
import { isExcludedTicketCanonical } from '../../../shared/woKpiEngine';
import { MASTER_CANONICAL_FIELDS, isValidWoNumber } from '../../services/woFieldMappingEngine';
import {
  ALLOWED_IMPORT_WHITELIST,
  buildImportHeaderInspection,
  normalizeWoKeyForCompare,
  resolveInstallerForUpdateImport,
  stripAssignmentFieldsFromPayload
} from '../../services/importWhitelistCore';
import { parseAppointmentDate } from '../../services/appointmentDateParser';
import {
  executeEnterpriseAsyncImport,
  runPendingBatchesLoop,
  retryFailedImportBatches,
  cancelImportJob,
  downloadImportErrorsCsv,
  getImportJobDetail,
  getImportJobErrors,
  getSavedActiveImportJobId,
  getLastImportJobId,
  saveLastImportJobId,
  getImportJobIdFromUrl,
  syncImportJobIdToUrl,
  buildRepairParseResultFromErrors,
  listImportJobs,
  previewEnterpriseImport
} from '../../services/enterpriseImportService';
import { ImportJobMonitorPanel } from './ImportJobMonitorPanel';
import {
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Edit,
  Info,
  ShieldAlert,
  Sliders,
  Database,
  Building2,
  Upload,
  AlertTriangle,
  ShieldCheck,
  Check,
  Download,
  FileDown,
  Wrench,
  RefreshCw,
  History,
  Calendar,
  Lock,
  Unlock,
  X,
  RotateCcw,
  FileWarning,
  ClipboardPaste,
  ChevronLeft,
  ChevronRight,
  Eye,
  ArrowRight,
  PlusCircle,
  UserCheck,
  Loader2
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useToast } from '../../context/ToastContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';
import { supabaseDb, type SoftDeleteOperationState } from '../../services/supabaseDb';

interface TextToTableImporterProps {
  onImportSuccess: () => void;
}

/**
 * Filter ekspor TextToTableImporter:
 * - CHAR-22: mengecualikan tiket `isArchived || isDeleted` via `isExcludedTicketCanonical`
 * - KI-04: filter ASSIGNED/UNASSIGNED tetap memakai `!t.installerName` / `Boolean(t.installerName)` hingga perbaikan engine diputuskan
 */
export function filterTicketsForTextToTableExport(
  tickets: Ticket[],
  { exportContractor, exportStatus }: { exportContractor: string; exportStatus: string }
): Ticket[] {
  let list = tickets.filter(t => !isExcludedTicketCanonical(t));
  if (exportContractor !== 'ALL') {
    list = list.filter(t => t.contactorName === exportContractor);
  }
  if (exportStatus !== 'ALL') {
    if (exportStatus === 'UNASSIGNED') list = list.filter(t => !t.installerName);
    else if (exportStatus === 'ASSIGNED') list = list.filter(t => Boolean(t.installerName));
    else list = list.filter(t => t.statusWOAgent === exportStatus || t.statusWOInstaller === exportStatus);
  }
  return list;
}

export const TextToTableImporter: React.FC<TextToTableImporterProps> = ({ onImportSuccess }) => {
  const { isCompactUI } = useResponsiveViewport();
  const {
    headerMappings,
    tickets,
    users,
    contractors,
    coverageAreas,
    currentUser,
    autoRegisterContractors,
    googleSheetsConfig,
    syncGoogleSheetsNow,
    deleteImportedTicketsByDate,
    refreshActiveTickets,
    refreshKpiSummary,
    loadTicketsForImportJob,
    clearAllWoDrilldowns
  } = useApp();

  const { showToast } = useToast();
  const { withFloatingLoading } = useAnimation();

  const [importMode, setImportMode] = useState<ImportMode>('new');
  const [isPullingFromSheets, setIsPullingFromSheets] = useState(false);
  const [rawText, setRawText] = useState('');
  const [lastParsedRawText, setLastParsedRawText] = useState('');
  const [lastUploadedBuffer, setLastUploadedBuffer] = useState<ArrayBuffer | null>(null);
  const [lastInputMethod, setLastInputMethod] = useState<'file' | 'text' | null>(null);
  const [parseResult, setParseResult] = useState<TextToTableResult | null>(null);
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const [editingRowData, setEditingRowData] = useState<Record<string, string>>({});
  const [importReport, setImportReport] = useState<{
    imported: number;
    duplicates: number;
    failed?: number;
    error?: string;
    enrolledContractors?: number;
    newContractors?: number;
    distributedCount?: number;
    undistributedCount?: number;
  } | null>(null);
  const [showMappingCatalog, setShowMappingCatalog] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [sourceFileName, setSourceFileName] = useState('Belum ada berkas');
  const [sourceFormatDetected, setSourceFormatDetected] = useState<string>('xlsx');
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [showProcessResultModal, setShowProcessResultModal] = useState(false);
  const [hasSessionImportActivity, setHasSessionImportActivity] = useState(false);
  const [isExecutingImport, setIsExecutingImport] = useState(false);
  const [contractorEnrollNotice, setContractorEnrollNotice] = useState<string | null>(null);
  const [batchSize, setBatchSize] = useState<number>(100);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const [previewPageSize] = useState<number>(50);
  const [activeImportJob, setActiveImportJob] = useState<ImportJobSummary | null>(null);
  const [importPhaseLabel, setImportPhaseLabel] = useState<string>('');
  const [recentImportJobs, setRecentImportJobs] = useState<ImportJobSummary[]>([]);
  const [isJobRunnerActive, setIsJobRunnerActive] = useState<boolean>(false);
  const [showJobErrorsModal, setShowJobErrorsModal] = useState<boolean>(false);
  const [jobErrorRows, setJobErrorRows] = useState<ImportRowErrorRecord[]>([]);
  const [isLoadingJobErrors, setIsLoadingJobErrors] = useState<boolean>(false);
  const [isOpeningBatchWo, setIsOpeningBatchWo] = useState<boolean>(false);
  const [isPreparingRepair, setIsPreparingRepair] = useState<boolean>(false);
  const [unimportedLocalErrorRows, setUnimportedLocalErrorRows] = useState<ParsedRowData[]>([]);
  const [mergePreview, setMergePreview] = useState<ImportMergePreviewSummary | null>(null);
  const [isLoadingMergePreview, setIsLoadingMergePreview] = useState<boolean>(false);
  const [showIgnoredHeadersDetail, setShowIgnoredHeadersDetail] = useState<boolean>(false);
  const [showHeaderInspectionPanel, setShowHeaderInspectionPanel] = useState<boolean>(true);
  const jobAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInFlightRef = useRef(false);
  const purgeInFlightRef = useRef(false);

  // Top Tab Switcher: Import vs Export vs Riwayat & Hapus
  const [mainTab, setMainTab] = useState<'import' | 'export' | 'history_delete'>('import');

  // Role visibility check: Deleting imported data is strictly restricted to Superadmin
  const canDeleteImportedData = currentUser.role === 'super_admin';

  useEffect(() => {
    if (!canDeleteImportedData && mainTab === 'history_delete') {
      setMainTab('import');
    }
  }, [canDeleteImportedData, mainTab]);

  // Export State & Filters
  const [exportFormat, setExportFormat] = useState<'full_46' | 'korlap_template' | 'teknisi_template'>('full_46');
  const [exportContractor, setExportContractor] = useState('ALL');
  const [exportStatus, setExportStatus] = useState('ALL');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // History & Deletion by Date (7 Days retention)
  const [selectedPurgeDate, setSelectedPurgeDate] = useState<string>('');
  const [purgeReason, setPurgeReason] = useState<string>('');
  const [purgeConfirmPhrase, setPurgeConfirmPhrase] = useState<string>('');
  const [showPurgeModal, setShowPurgeModal] = useState<boolean>(false);
  const [dateToPurge, setDateToPurge] = useState<string | null>(null);
  const [purgeCount, setPurgeCount] = useState<number>(0);
  const [isPurging, setIsPurging] = useState<boolean>(false);
  const [purgeProgressOp, setPurgeProgressOp] = useState<SoftDeleteOperationState | null>(null);
  const [purgeProgressLabel, setPurgeProgressLabel] = useState<string>('');
  const [purgeModalError, setPurgeModalError] = useState<string | null>(null);
  const [interruptedPurgeOp, setInterruptedPurgeOp] = useState<SoftDeleteOperationState | null>(null);

  useEffect(() => {
    if (!canDeleteImportedData || mainTab !== 'history_delete') return;
    let cancelled = false;
    const loadActiveOps = async () => {
      try {
        const storedOpId = sessionStorage.getItem('morajaws_active_soft_delete_op');
        if (storedOpId) {
          const st = await supabaseDb.getSoftDeleteOperationStatus(storedOpId);
          if (!cancelled && st.success && st.operation && st.operation.mode === 'import_purge') {
            if (['preparing', 'processing', 'partial'].includes(st.operation.status)) {
              setInterruptedPurgeOp(st.operation);
              return;
            }
          }
        }
        const listRes = await supabaseDb.getActiveSoftDeleteOperations();
        if (!cancelled && listRes.success) {
          const pending = listRes.operations.find(
            o => o.mode === 'import_purge' && (o.status === 'preparing' || o.status === 'processing')
          );
          if (pending) setInterruptedPurgeOp(pending);
        }
      } catch {}
    };
    void loadActiveOps();
    return () => {
      cancelled = true;
    };
  }, [canDeleteImportedData, mainTab]);

  // Policies
  const [autoRegisterNewContractors, setAutoRegisterNewContractors] = useState<boolean>(true);

  // Preview & catalog filters (embedded inside table headers)
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'DUPLICATE' | 'ERROR'>('ALL');
  const [previewCategoryFilter, setPreviewCategoryFilter] = useState<string>('ALL');
  const [previewWoSearch, setPreviewWoSearch] = useState<string>('');
  const [previewCustomerSearch, setPreviewCustomerSearch] = useState<string>('');
  const [previewAreaSearch, setPreviewAreaSearch] = useState<string>('');
  const [previewExactDate, setPreviewExactDate] = useState<string>('');
  const [previewDateFrom, setPreviewDateFrom] = useState<string>('');
  const [previewDateTo, setPreviewDateTo] = useState<string>('');
  const [previewSort, setPreviewSort] = useState<SortState>({ column: null, direction: null });

  const [catalogFieldSearch, setCatalogFieldSearch] = useState<string>('');
  const [catalogLabelSearch, setCatalogLabelSearch] = useState<string>('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<string>('ALL');
  const [catalogRequiredFilter, setCatalogRequiredFilter] = useState<string>('ALL');
  const [catalogSort, setCatalogSort] = useState<SortState>({ column: null, direction: null });

  // Validation counts derived strictly from parseResult
  const validationSummary = useMemo(() => {
    if (!parseResult) {
      return {
        total: 0,
        valid: 0,
        duplicate: 0,
        error: 0,
        notFound: 0,
        invalidInstaller: 0,
        validPct: '0.0'
      };
    }
    const rows = parseResult.parsedRows;
    const total = parseResult.totalDetected || rows.length;
    const valid = rows.filter(r => r.isValid && !r.isDuplicate).length;
    const duplicate = rows.filter(r => r.isDuplicate || r.statusType === 'WO DUPLIKAT').length;
    const error = rows.filter(r => !r.isValid && !r.isDuplicate && r.statusType !== 'WO DUPLIKAT').length;
    const notFound = rows.filter(r => r.statusType === 'WO TIDAK DITEMUKAN').length;
    const invalidInstaller = rows.filter(r => r.statusType === 'INSTALLER TIDAK VALID').length;
    const validPct = total > 0 ? ((valid / total) * 100).toFixed(1) : '0.0';
    return { total, valid, duplicate, error, notFound, invalidInstaller, validPct };
  }, [parseResult]);

  // Read-only backend preview when Modal 1 Preview is opened (zero DB writes)
  useEffect(() => {
    if (!showPreviewModal || !parseResult || parseResult.parsedRows.length === 0) {
      if (!parseResult || parseResult.parsedRows.length === 0) {
        setMergePreview(null);
      }
      setIsLoadingMergePreview(false);
      return;
    }

    const effectiveMode = parseResult.importMode || importMode;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoadingMergePreview(true);
      try {
        const previewRows = parseResult.parsedRows.slice(0, 2000).map(r => ({
          rowNumber: r.rowIndex + 1,
          woNumber: r.mapped.woNumber || '',
          idCustomer: r.mapped.idCustomer || r.mapped.customerId || '',
          raw: r.raw,
          mapped:
            effectiveMode === 'new'
              ? stripAssignmentFieldsFromPayload(r.mapped)
              : r.mapped,
          isValid: r.isValid,
          isDuplicate: r.isDuplicate
        }));
        const ignored = parseResult.ignoredHeaders || parseResult.unrecognizedHeaders || [];
        const preview = await previewEnterpriseImport({
          importMode: effectiveMode,
          rows: previewRows,
          ignoredHeaders: ignored,
          signal: controller.signal
        });
        if (!controller.signal.aborted) {
          setMergePreview(preview);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError' && !controller.signal.aborted) {
          setMergePreview(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingMergePreview(false);
        }
      }
    }, 120);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [showPreviewModal, parseResult, importMode]);

  // Detect New Contractors from parsed rows
  const newContractorsFound = useMemo(() => {
    if (!parseResult) return [];
    const existingNames = new Set(contractors.map(c => c.name.trim().toLowerCase()));
    const uniqueMap = new Map<string, { name: string; area?: string; woCount: number }>();
    parseResult.parsedRows.forEach(r => {
      const name = (r.mapped.contactorName || r.mapped.contractorName || '').trim();
      if (name && !existingNames.has(name.toLowerCase())) {
        const item = uniqueMap.get(name.toLowerCase());
        if (item) {
          item.woCount += 1;
        } else {
          uniqueMap.set(name.toLowerCase(), { name, area: r.mapped.area, woCount: 1 });
        }
      }
    });
    return Array.from(uniqueMap.values());
  }, [parseResult, contractors]);

  const catalogCategoryOptions = useMemo(
    () =>
      Array.from(new Set(MASTER_CANONICAL_FIELDS.map(f => f.category).filter(Boolean)))
        .sort()
        .map(c => ({ value: c, label: c })),
    []
  );

  const filteredCatalogFields = useMemo(() => {
    const qField = catalogFieldSearch.trim().toLowerCase();
    const qLabel = catalogLabelSearch.trim().toLowerCase();
    const list = MASTER_CANONICAL_FIELDS.filter(f => {
      if (qField && !f.canonicalField.toLowerCase().includes(qField)) return false;
      if (qLabel && !f.displayLabel.toLowerCase().includes(qLabel)) return false;
      if (catalogCategoryFilter !== 'ALL' && f.category !== catalogCategoryFilter) return false;
      if (catalogRequiredFilter === 'REQUIRED' && !f.required) return false;
      if (catalogRequiredFilter === 'OPTIONAL' && f.required) return false;
      return true;
    });
    return sortDataArray(list, catalogSort.column, catalogSort.direction, (row, key) => {
      if (key === 'required') return row.required ? 'Wajib' : 'Opsional';
      return (row as any)[key];
    });
  }, [catalogFieldSearch, catalogLabelSearch, catalogCategoryFilter, catalogRequiredFilter, catalogSort]);

  // Filtered & sorted rows for pre-import table preview
  const displayedPreviewRows = useMemo(() => {
    if (!parseResult) return [];
    const qWo = previewWoSearch.trim().toLowerCase();
    const qCust = previewCustomerSearch.trim().toLowerCase();
    const qArea = previewAreaSearch.trim().toLowerCase();
    const filtered = parseResult.parsedRows.filter(row => {
      if (statusFilter === 'VALID' && (!row.isValid || row.isDuplicate)) return false;
      if (statusFilter === 'DUPLICATE' && !row.isDuplicate && row.statusType !== 'WO DUPLIKAT') return false;
      if (statusFilter === 'ERROR' && (row.isValid || row.isDuplicate || row.statusType === 'WO DUPLIKAT')) return false;

      if (previewCategoryFilter !== 'ALL') {
        if ((row.mapped.ticketCategory || '') !== previewCategoryFilter) return false;
      }
      if (qWo && !(row.mapped.woNumber || '').toLowerCase().includes(qWo)) return false;
      if (qCust) {
        const custHay = [row.mapped.customerName, row.mapped.idCustomer, row.mapped.customerPhone]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!custHay.includes(qCust)) return false;
      }
      if (qArea) {
        const areaHay = [
          row.mapped.area,
          row.mapped.clusterName,
          row.mapped.contactorName || row.mapped.contractorName,
          row.mapped.ticketCategory
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!areaHay.includes(qArea)) return false;
      }
      const appt = (row.mapped.appointmentDate || '').trim();
      if (previewExactDate && appt !== previewExactDate) return false;
      if (previewDateFrom && (!appt || appt < previewDateFrom)) return false;
      if (previewDateTo && (!appt || appt > previewDateTo)) return false;
      return true;
    });

    return sortDataArray(filtered, previewSort.column, previewSort.direction, (row, key) => {
      if (key === 'rowIndex') return row.rowIndex;
      if (key === 'woNumber') return row.mapped.woNumber || null;
      if (key === 'customer') return row.mapped.customerName || null;
      if (key === 'areaCluster') return row.mapped.area || row.mapped.contactorName || null;
      if (key === 'appointmentDate') return row.mapped.appointmentDate || null;
      if (key === 'status') return row.statusType || (row.isDuplicate ? 'WO DUPLIKAT' : row.isValid ? 'VALID' : 'DATA KOSONG');
      if (key === 'streetName') return row.mapped.streetName || null;
      return null;
    });
  }, [
    parseResult,
    statusFilter,
    previewCategoryFilter,
    previewWoSearch,
    previewCustomerSearch,
    previewAreaSearch,
    previewExactDate,
    previewDateFrom,
    previewDateTo,
    previewSort
  ]);

  const totalPreviewPages = useMemo(
    () => Math.max(1, Math.ceil(displayedPreviewRows.length / previewPageSize)),
    [displayedPreviewRows.length, previewPageSize]
  );

  const safePreviewPage = Math.min(previewPage, totalPreviewPages);

  const paginatedPreviewRows = useMemo(() => {
    const start = (safePreviewPage - 1) * previewPageSize;
    return displayedPreviewRows.slice(start, start + previewPageSize);
  }, [displayedPreviewRows, safePreviewPage, previewPageSize]);

  useEffect(() => {
    setPreviewPage(1);
  }, [
    statusFilter,
    previewCategoryFilter,
    previewWoSearch,
    previewCustomerSearch,
    previewAreaSearch,
    previewExactDate,
    previewDateFrom,
    previewDateTo,
    previewSort,
    parseResult?.totalDetected
  ]);

  const refreshImportMonitorState = useCallback(async () => {
    if (currentUser.role !== 'super_admin' && currentUser.role !== 'dispatch') return;
    try {
      const jobs = await listImportJobs(10);
      setRecentImportJobs(jobs);
      const urlJobId = getImportJobIdFromUrl();
      const savedActiveId = getSavedActiveImportJobId();
      const lastUserJobId = getLastImportJobId(currentUser.id);
      const candidateJobId = urlJobId || savedActiveId || lastUserJobId;
      if (candidateJobId && !activeImportJob) {
        const detail = await getImportJobDetail(candidateJobId).catch(() => null);
        if (detail) {
          setActiveImportJob(detail);
          syncImportJobIdToUrl(detail.id);
        }
      }
    } catch {
      // silent background check
    }
  }, [currentUser.role, currentUser.id, activeImportJob]);

  useEffect(() => {
    void refreshImportMonitorState();
  }, [refreshImportMonitorState]);

  // Resilient background polling when a job is still staging/queued/processing (e.g., after reload or timeout)
  useEffect(() => {
    if (!activeImportJob || isJobRunnerActive) return;
    if (
      activeImportJob.status !== 'staging' &&
      activeImportJob.status !== 'queued' &&
      activeImportJob.status !== 'processing'
    ) {
      return;
    }

    let cancelled = false;
    const pollTimer = window.setInterval(async () => {
      try {
        const detail = await getImportJobDetail(activeImportJob.id);
        if (cancelled) return;
        setActiveImportJob(detail);
        if (
          detail.status === 'completed' ||
          detail.status === 'completed_with_errors' ||
          detail.status === 'failed' ||
          detail.status === 'cancelled'
        ) {
          saveLastImportJobId(currentUser.id, detail.id);
          syncImportJobIdToUrl(detail.id);
          void refreshImportMonitorState();
          if (detail.successfulRows > 0 || detail.updatedRows > 0) {
            void refreshActiveTickets().catch(() => {});
            void refreshKpiSummary({ silent: true }).catch(() => {});
          }
        }
      } catch {
        // transient poll error ignored; next tick retries
      }
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
    };
  }, [activeImportJob, isJobRunnerActive, currentUser.id, refreshImportMonitorState, refreshActiveTickets, refreshKpiSummary]);

  const handleEnrollContractorsNow = () => {
    if (!parseResult || !parseResult.detectedContractors) return;
    const toRegister = parseResult.detectedContractors.map(c => ({
      id: c.id,
      name: c.name,
      code: c.code,
      coverageAreas: c.coverageAreas,
      leaderName: c.leaderName,
      phone: c.phone,
      email: c.email || `ops@${c.code.toLowerCase()}.morajaws.net`,
      active: true,
      createdAt: new Date().toISOString()
    }));

    const result = autoRegisterContractors(toRegister);
    const msg = `Berhasil mendaftarkan ${result.addedCount} kontraktor baru dan memperbarui ${result.updatedCount} kontraktor di Master Data!`;
    setContractorEnrollNotice(msg);
    showToast(msg, 'success', 'Mitra Terdaftar');
    setTimeout(() => setContractorEnrollNotice(null), 4000);
  };

  const handleSyncFromGoogleSheetsNow = async () => {
    if (!googleSheetsConfig.spreadsheetId) {
      showToast(
        'Google Sheets belum terhubung. Buka tab Setup -> Database & Sync -> Google Sheets Live Sync untuk menautkan spreadsheet.',
        'info',
        'Google Sheets Belum Terkonfigurasi'
      );
      return;
    }

    setIsPullingFromSheets(true);
    try {
      const res = await syncGoogleSheetsNow('import_only');
      if (res.success) {
        setImportReport({
          imported: res.pulledCount || 0,
          duplicates: 0,
          enrolledContractors: res.newContractorsCount || 0,
          newContractors: res.newContractorsCount || 0
        });
        showToast(
          `Sinkronisasi Google Sheets selesai (${res.pulledCount || 0} WO ditarik).`,
          'success',
          'Sync Google Sheets Berhasil'
        );
      } else {
        showToast(res.message || 'Gagal sinkronisasi data dari Google Sheets.', 'error', 'Sync Gagal');
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal sinkronisasi data dari Google Sheets.', 'error', 'Sync Gagal');
    } finally {
      setIsPullingFromSheets(false);
    }
  };

  const handleExportFile = (fileType: 'xlsx' | 'csv') => {
    const list = filterTicketsForTextToTableExport(tickets, { exportContractor, exportStatus });

    if (list.length === 0) {
      setExportNotice('Tidak ada data tiket yang cocok dengan filter untuk diekspor.');
      showToast('Tidak ada data tiket yang cocok dengan filter untuk diekspor.', 'warning', 'Data Kosong');
      setTimeout(() => setExportNotice(null), 3000);
      return;
    }

    let rows: Record<string, any>[] = [];
    if (exportFormat === 'korlap_template') {
      rows = list.map(t => ({
        'WO Number': t.woNumber,
        'ID Customer': t.idCustomer,
        'Customer Name': t.customerName,
        'Customer Phone': t.customerPhone,
        'Area': t.area,
        'Cluster Name': t.clusterName,
        'Street Name': t.streetName,
        'Contactor Name': t.contactorName,
        'Leader Name': t.leaderName || '',
        'Slot Time': t.slotTime,
        'Status WO Agent': t.statusWOAgent,
        'Date': t.date,
        'Catatan Korlap': t.remarksAgent || ''
      }));
    } else if (exportFormat === 'teknisi_template') {
      rows = list.map(t => ({
        'WO Number': t.woNumber,
        'ID Customer': t.idCustomer,
        'Customer Name': t.customerName,
        'Customer Phone': t.customerPhone,
        'Contactor Name': t.contactorName,
        'Installer Name': t.installerName || '',
        'Slot Time': t.slotTime,
        'FAT Code': t.fatCode || '',
        'Port FAT': t.fatPort || '',
        'Status WO Installer': t.statusWOInstaller,
        'Remarks WO Installer': t.remarksWOInstaller || ''
      }));
    } else {
      rows = list.map(t => ({
        'No': t.id,
        'WO Number': t.woNumber,
        'Ticket Number': t.ticketNumber || '',
        'Date': t.appointmentDate || '',
        'Appointment Date': t.appointmentDate || '',
        'ID Customer': t.idCustomer,
        'Customer Name': t.customerName,
        'Customer Phone': t.customerPhone || '',
        'Customer Phone2': t.customerContact2 || '',
        'Area': t.area || '',
        'Cluster Name': t.clusterName || '',
        'Street Name': t.streetName || '',
        'Contactor Name': t.contactorName || '',
        'Installer Name': t.installerName || '',
        'Slot Time': t.slotTime || '',
        'FDT Code': t.fdtCode || '',
        'FAT Code': t.fatCode || '',
        'Ticket Category': t.ticketCategory || '',
        'Status WO Agent': t.statusWOAgent || '',
        'Status WO Installer': t.statusWOInstaller || '',
        'Remarks WO Installer': t.remarksWOInstaller || '',
        'Remarks Agent': t.remarksAgent || '',
        'Date Upload': t.dateUpload || '',
        'File Name': t.fileName || '',
        'Agent ID': t.agentId || ''
      }));
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Work_Orders');

    const fileName = `MoraJaws_WO_Export_${exportFormat}_${new Date().toISOString().slice(0, 10)}.${fileType}`;
    XLSX.writeFile(wb, fileName, { bookType: fileType });
    setExportNotice(`Berhasil mengekspor ${rows.length} data Work Order ke ${fileName}`);
    showToast(`Berhasil mengekspor ${rows.length} data Work Order ke ${fileName}`, 'success', 'Export Berhasil');
    setTimeout(() => setExportNotice(null), 4000);
  };

  const handleDownloadBlankTemplate = (type: 'master_46' | 'korlap' | 'teknisi') => {
    let rows: Record<string, any>[] = [];
    let sheetName = 'Template';
    let fileName = '';

    if (type === 'korlap') {
      sheetName = 'Template_WO_Korlap';
      fileName = 'Template_WO_Korlap.xlsx';
      rows = [
        {
          'WO Number': 'WO20267399340',
          'ID Customer': '7399340',
          'Customer Name': 'Contoh Pelanggan Korlap',
          'Customer Phone': '081299881122',
          'Area': 'Jakarta Selatan',
          'Cluster Name': 'Cluster Cendana',
          'Street Name': 'Jl. Cendana No. 10',
          'Contactor Name': 'PT Mitra Jaringan Solusi',
          'Leader Name': 'Hendra Gunawan (Leader MJS)',
          'Slot Time': '09:00 - 11:00 WIB',
          'Status WO Agent': 'Assigned',
          'Date': '2026-10-19',
          'Catatan Korlap': 'Prioritas pagi'
        }
      ];
    } else if (type === 'teknisi') {
      sheetName = 'Template_Assigned_Teknisi';
      fileName = 'Template_Assigned_Teknisi.xlsx';
      rows = [
        {
          'WO Number': 'WO20267399341',
          'ID Customer': '7399341',
          'Customer Name': 'Contoh Pelanggan Teknisi',
          'Customer Phone': '081299883344',
          'Contactor Name': 'PT Mitra Jaringan Solusi',
          'Installer Name': 'Andi Saputra',
          'Slot Time': '11:00 - 13:00 WIB',
          'FAT Code': 'FAT-JS-015-02',
          'Port FAT': '3',
          'Status WO Installer': 'Assigned',
          'Remarks WO Installer': 'Material dropcore siap'
        }
      ];
    } else {
      sheetName = 'WHITELIST_WO_22';
      fileName = 'Template_Import_WO_Whitelist_22_Kolom.xlsx';
      const sampleValues: Record<string, string> = {
        'Date': '2026-11-29',
        'ID Customer': '7399350',
        'WO Number': 'WO20267399350',
        'Customer Name': 'Budi Santoso',
        'Customer Phone': '081299885566',
        'Customer Phone2': '081299885577',
        'Customer Phone3': '',
        'Contactor Name': 'PT Mitra Jaringan Solusi',
        'Area': 'Jakarta Selatan',
        'Slot Time': '09:00 - 11:00 WIB',
        'Street Name': 'Jl. Kenanga No. 15',
        'Street Alternatif': 'Sebelah Apotek Kenanga',
        'Cluster Name': 'Grand Melati Residence',
        'FDT Code': 'FDT-JS-015',
        'FAT Code': 'FAT-JS-015-02',
        'Ticket Category': 'New Installation FTTH',
        'Date Report Agent': '2026-11-28',
        'Status WO Agent': 'Pending',
        'Instalation Type': 'Aerial FTTH',
        'Homepass Type': 'Residence',
        'Homepass ID': 'HP-JKS-001234',
        'OLT Code': 'OLT-JKS-01'
      };
      const templateRow: Record<string, string> = {};
      ALLOWED_IMPORT_WHITELIST.forEach(spec => {
        templateRow[spec.header] = sampleValues[spec.header] ?? '';
      });
      rows = [templateRow];
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, fileName);
    setExportNotice(`Template blank "${fileName}" berhasil diunduh.`);
    showToast(`Template "${fileName}" berhasil diunduh.`, 'success', 'Template Diunduh');
    setTimeout(() => setExportNotice(null), 4000);
  };

  // Download Excel Error Report for non-valid / duplicate rows
  const handleDownloadErrorReport = () => {
    if (!parseResult) return;
    const problematicRows = parseResult.parsedRows.filter(r => !r.isValid || r.isDuplicate);
    if (problematicRows.length === 0) {
      showToast('Tidak ada baris duplikat atau error untuk diunduh.', 'info', 'Semua Baris Valid');
      return;
    }

    const rows = problematicRows.map(r => ({
      'Baris': r.rowIndex + 1,
      'Status Validasi': r.statusType || (r.isDuplicate ? 'WO DUPLIKAT' : 'ERROR'),
      'WO Number': r.mapped.woNumber || '',
      'Customer ID': r.mapped.idCustomer || '',
      'Nama Pelanggan': r.mapped.customerName || '',
      'Kontraktor': r.mapped.contactorName || r.mapped.contractorName || '',
      'Area': r.mapped.area || '',
      'Appointment Date': r.mapped.appointmentDate || '',
      'Kolom Bermasalah': (r.problematicColumns || []).join(', '),
      'Detail Keterangan': (r.validationErrors || []).join(' | ')
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan_Error_Validasi');
    const fileName = `MoraJaws_Laporan_Error_Import_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, fileName);
    showToast(`Laporan ${rows.length} baris bermasalah diunduh ke ${fileName}.`, 'success', 'Laporan Error Diunduh');
  };

  const canImport = currentUser.role === 'super_admin';

  if (!canImport) {
    return (
      <div className="card-3d-lavender rounded-2xl p-8 text-center max-w-lg mx-auto space-y-4 my-8">
        <div className="w-12 h-12 bg-rose-100 dark:bg-rose-950/60 text-[#BA1A1A] dark:text-rose-300 rounded-2xl flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white text-base">
          Akses Ditolak: Otoritas Import Work Order Dibatasi
        </h3>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-relaxed">
          Berdasarkan App Flow MoraJaws, proses import Work Order (Text-to-Table, XLSX, CSV)
          hanya dapat dilakukan oleh peran <strong>Superadmin</strong>.
        </p>
        <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-medium">
          Akun Anda: <span className="font-bold capitalize text-[var(--theme-text-primary)] dark:text-white">{currentUser.name} ({currentUser.role})</span>. Akses import ditolak pada level UI dan Backend Server.
        </div>
      </div>
    );
  }

  const existingWos = useMemo(
    () => tickets.filter(t => !t.isArchived && !t.isDeleted).map(t => t.woNumber),
    [tickets]
  );

  const handleSelectImportMode = (nextMode: ImportMode) => {
    if (nextMode === importMode) return;
    setImportMode(nextMode);
    setImportReport(null);
    setUnimportedLocalErrorRows([]);
    setEditingRowIndex(null);
    setStatusFilter('ALL');
    setPreviewPage(1);

    if (lastInputMethod === 'file' && lastUploadedBuffer) {
      const result = parseWorkOrderFile(lastUploadedBuffer, {
        customMappings: headerMappings,
        existingWoNumbers: existingWos,
        contractors,
        coverageAreas,
        users,
        importMode: nextMode
      });
      setParseResult(result);
    } else if (rawText.trim()) {
      const result = parseWorkOrderText(rawText, {
        customMappings: headerMappings,
        existingWoNumbers: existingWos,
        contractors,
        coverageAreas,
        users,
        importMode: nextMode
      });
      setParseResult(result);
      setLastParsedRawText(rawText);
    }
  };

  const handleParse = (
    textToParse?: string,
    openPreviewAfter = false,
    modeOverride?: ImportMode
  ): TextToTableResult | null => {
    const text = textToParse !== undefined ? textToParse : rawText;
    const activeMode = modeOverride ?? importMode;
    if (!text.trim()) {
      showToast('Masukkan data teks/tabel atau unggah file Excel/CSV terlebih dahulu.', 'warning', 'Data Kosong');
      return null;
    }
    const fmt = detectImportFormat(text, sourceFileName !== 'Belum ada berkas' ? sourceFileName : undefined);
    setSourceFormatDetected(fmt);
    if (sourceFileName === 'Belum ada berkas') {
      setSourceFileName('Input_Text_to_Table.txt');
    }
    const result = parseWorkOrderText(text, {
      customMappings: headerMappings,
      existingWoNumbers: existingWos,
      contractors,
      coverageAreas,
      users,
      importMode: activeMode
    });
    setLastInputMethod('text');
    setLastUploadedBuffer(null);
    setLastParsedRawText(text);
    setParseResult(result);
    setImportReport(null);
    setUnimportedLocalErrorRows([]);
    setStatusFilter('ALL');
    setPreviewPage(1);
    if (openPreviewAfter) {
      setShowPreviewModal(true);
    }
    return result;
  };

  const handleProceedToPreview = () => {
    if (rawText.trim() && (!parseResult || lastInputMethod === 'text' && rawText !== lastParsedRawText)) {
      const result = handleParse(rawText, true);
      if (!result) return;
      return;
    }
    if (!parseResult || parseResult.parsedRows.length === 0) {
      if (rawText.trim()) {
        handleParse(rawText, true);
        return;
      }
      showToast('Silakan unggah file Excel atau tempel data Text-to-Table terlebih dahulu.', 'warning', 'Belum Ada Data');
      return;
    }
    setPreviewPage(1);
    setShowPreviewModal(true);
  };

  const processUploadedFile = (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (
      !lowerName.endsWith('.xlsx') &&
      !lowerName.endsWith('.xls') &&
      !lowerName.endsWith('.csv') &&
      !lowerName.endsWith('.txt') &&
      !lowerName.endsWith('.json')
    ) {
      showToast('Format file harus .xlsx, .xls, .csv, .txt, atau .json.', 'error', 'Format Tidak Didukung');
      return;
    }

    setSourceFileName(file.name);
    setStatusFilter('ALL');
    setPreviewPage(1);
    const reader = new FileReader();

    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      setSourceFormatDetected('xlsx');
      reader.onload = event => {
        const buffer = event.target?.result as ArrayBuffer;
        if (buffer) {
          setLastUploadedBuffer(buffer);
          setLastInputMethod('file');
          setRawText('');
          setLastParsedRawText('');
          const result = parseWorkOrderFile(buffer, {
            customMappings: headerMappings,
            existingWoNumbers: existingWos,
            contractors,
            coverageAreas,
            users,
            importMode
          });
          setParseResult(result);
          setImportReport(null);
          setUnimportedLocalErrorRows([]);
          showToast(
            `Berkas "${file.name}" siap dipreview (${result.parsedRows.length} baris).`,
            'success',
            'Berkas Terbaca'
          );
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = event => {
        const text = event.target?.result as string;
        if (text) {
          setRawText(text);
          const fmt = detectImportFormat(text, file.name);
          setSourceFormatDetected(fmt);
          handleParse(text, false);
          showToast(`Berkas "${file.name}" siap dipreview.`, 'success', 'Berkas Terbaca');
        }
      };
      reader.readAsText(file);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processUploadedFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  const handleResetWorkspace = () => {
    setParseResult(null);
    setRawText('');
    setLastParsedRawText('');
    setLastUploadedBuffer(null);
    setLastInputMethod(null);
    setImportReport(null);
    setUnimportedLocalErrorRows([]);
    setMergePreview(null);
    setStatusFilter('ALL');
    setPreviewCategoryFilter('ALL');
    setPreviewWoSearch('');
    setPreviewCustomerSearch('');
    setPreviewAreaSearch('');
    setPreviewExactDate('');
    setPreviewDateFrom('');
    setPreviewDateTo('');
    setPreviewSort({ column: null, direction: null });
    setEditingRowIndex(null);
    setSourceFileName('Belum ada berkas');
    setShowPreviewModal(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCloseProcessResultModal = () => {
    if (isJobRunnerActive || isExecutingImport) return;
    setShowProcessResultModal(false);
    const terminalStatuses = new Set(['completed', 'completed_with_errors', 'failed', 'cancelled']);
    if (activeImportJob && terminalStatuses.has(activeImportJob.status)) {
      handleResetWorkspace();
    }
  };

  const handleDeleteRow = (rowIndex: number) => {
    if (!parseResult) return;
    const updatedRows = parseResult.parsedRows.filter(r => r.rowIndex !== rowIndex);
    const validCount = updatedRows.filter(r => r.isValid && !r.isDuplicate).length;
    const duplicateCount = updatedRows.filter(r => r.isDuplicate).length;
    const problematicCount = updatedRows.filter(r => !r.isValid && !r.isDuplicate).length;
    const inspection = buildImportHeaderInspection({
      rawHeaders: parseResult.detectedHeaders || [],
      rows: updatedRows,
      importMode: parseResult.importMode || importMode
    });
    setParseResult({
      ...parseResult,
      totalDetected: updatedRows.length,
      validCount,
      problematicCount,
      duplicateCount,
      notFoundCount: updatedRows.filter(r => r.statusType === 'WO TIDAK DITEMUKAN').length,
      invalidInstallerCount: updatedRows.filter(r => r.statusType === 'INSTALLER TIDAK VALID').length,
      readyToImportCount: validCount,
      sourceProfile: inspection.sourceProfile,
      headerMappingInspection: inspection.headerMappingInspection,
      mappingConflicts: inspection.mappingConflicts,
      hasMappingConflicts: inspection.hasMappingConflicts,
      parsedRows: updatedRows
    });
  };

  const handleStartEditRow = (row: ParsedRowData) => {
    setEditingRowIndex(row.rowIndex);
    setEditingRowData({ ...(row.mapped as any) });
  };

  const handleSaveEditRow = (rowIndex: number) => {
    if (!parseResult) return;
    const activeMode = parseResult.importMode || importMode;
    const existingSet = new Set(existingWos.map(w => normalizeWoKeyForCompare(w)).filter(Boolean));
    const seenOtherWos = new Set(
      parseResult.parsedRows
        .filter(other => other.rowIndex !== rowIndex && !other.isDuplicate)
        .map(other => normalizeWoKeyForCompare(other.mapped.woNumber || ''))
        .filter(Boolean)
    );

    const updatedRows = parseResult.parsedRows.map(r => {
      if (r.rowIndex !== rowIndex) return r;
      let updatedMapped: Record<string, any> = { ...r.mapped, ...editingRowData };
      if (activeMode === 'new') {
        updatedMapped = stripAssignmentFieldsFromPayload(updatedMapped);
      }

      const woVal = String(updatedMapped.woNumber || '').trim().toUpperCase();
      updatedMapped.woNumber = woVal;
      const canonWo = normalizeWoKeyForCompare(woVal);

      const emptyCols: string[] = [];
      const formatErrs: string[] = [];
      const probCols: string[] = [];
      let isDup = false;
      let dupReason = '';
      let isWoNotFound = false;
      let woNotFoundReason = '';
      let installerErrorReason = '';
      let installerStatus: ParsedRowData['installerStatus'] = 'none';

      if (activeMode === 'update') {
        if (!woVal) {
          emptyCols.push('WO Number');
          probCols.push('WO Number');
        } else if (!isValidWoNumber(woVal)) {
          formatErrs.push('WO Number tidak valid');
          probCols.push('WO Number');
        } else if (seenOtherWos.has(canonWo)) {
          isDup = true;
          dupReason = `Nomor WO ${woVal} duplikat dalam file impor`;
          probCols.push('WO Number');
        } else if (!existingSet.has(canonWo)) {
          isWoNotFound = true;
          woNotFoundReason = `Nomor WO ${woVal} tidak ditemukan di database WO aktif`;
          probCols.push('WO Number');
        }

        const custId = String(updatedMapped.idCustomer || updatedMapped.customerId || '').trim();
        if (custId && !/^\d{7}$/.test(custId)) {
          formatErrs.push('Customer ID harus 7 digit numerik');
          probCols.push('Customer ID');
        }

        const phone = String(updatedMapped.customerPhone || updatedMapped.customerContact1 || '')
          .trim()
          .replace(/\D/g, '');
        if (phone && phone.length < 8) {
          formatErrs.push('Customer Phone tidak valid (minimal 8 digit)');
          probCols.push('Customer Phone');
        }

        const dateVal = String(updatedMapped.appointmentDate || '').trim();
        if (dateVal) {
          const parsedDate = parseAppointmentDate(dateVal);
          if (!parsedDate.isValid || !parsedDate.date) {
            formatErrs.push(parsedDate.error || `Format Appointment Date "${dateVal}" tidak valid`);
            probCols.push('Appointment Date');
          } else {
            updatedMapped.appointmentDate = parsedDate.date;
            updatedMapped.date = parsedDate.date;
          }
        }

        const incomingInstaller = String(updatedMapped.installerName || '').trim();
        if (incomingInstaller) {
          const res = resolveInstallerForUpdateImport(incomingInstaller, users, {
            contractorName: updatedMapped.contactorName || updatedMapped.contractorName
          });
          if (res.status === 'matched' && res.installer) {
            installerStatus = 'matched';
            updatedMapped.installerName = res.installer.name;
            updatedMapped.installerId = res.installer.id;
            updatedMapped.installerUid = res.installer.id;
            updatedMapped.assignedTo = res.installer.id;
            updatedMapped.assignedToUid = res.installer.id;
          } else if (res.status !== 'empty') {
            installerStatus = res.status;
            installerErrorReason = res.reason || `Installer '${incomingInstaller}' tidak valid`;
            probCols.push('Installer Name');
          }
        } else {
          delete updatedMapped.installerName;
          delete updatedMapped.installerId;
          delete updatedMapped.installerUid;
          delete updatedMapped.assignedTo;
          delete updatedMapped.assignedToUid;
        }
      } else {
        isDup = Boolean(canonWo && (existingSet.has(canonWo) || seenOtherWos.has(canonWo)));
        if (isDup) {
          dupReason = `Nomor WO ${woVal} sudah terdaftar di sistem atau duplikat di file`;
          probCols.push('WO Number');
        }

        const custId = String(updatedMapped.idCustomer || updatedMapped.customerId || '').trim();
        if (!custId) {
          emptyCols.push('Customer ID');
          probCols.push('Customer ID');
        } else if (!/^\d{7}$/.test(custId)) {
          formatErrs.push('Customer ID harus 7 digit numerik');
          probCols.push('Customer ID');
        }

        if (!woVal) {
          emptyCols.push('WO Number');
          probCols.push('WO Number');
        } else if (!isValidWoNumber(woVal)) {
          formatErrs.push('WO Number tidak valid');
          probCols.push('WO Number');
        }

        if (!String(updatedMapped.streetName || '').trim()) {
          emptyCols.push('Street Name');
          probCols.push('Street Name');
        }

        if (!String(updatedMapped.clusterName || '').trim()) {
          emptyCols.push('Cluster Name');
          probCols.push('Cluster Name');
        }

        if (!String(updatedMapped.fatCode || updatedMapped.fat || '').trim()) {
          emptyCols.push('FAT');
          probCols.push('FAT');
        }

        if (!String(updatedMapped.fdtCode || updatedMapped.fdt || '').trim()) {
          emptyCols.push('FDT');
          probCols.push('FDT');
        }

        const phone = String(
          updatedMapped.customerPhone || updatedMapped.customerContact1 || updatedMapped.customerContact2 || ''
        )
          .trim()
          .replace(/\D/g, '');
        if (!phone) {
          emptyCols.push('Customer Phone');
          probCols.push('Customer Phone');
        } else if (phone.length < 8) {
          formatErrs.push('Customer Phone tidak valid (minimal 8 digit)');
          probCols.push('Customer Phone');
        }

        const isMyRepSource = parseResult.sourceProfile === 'myrepublic' || parseResult.sourceProfile === 'mixed';
        const hasContractorHdr = (parseResult.detectedHeaders || []).some(h => {
          const lh = h.trim().toLowerCase();
          return lh === 'contactor name' || lh === 'contractor name' || lh === 'contractor' || lh === 'vendor' || lh === 'mitra';
        });
        if ((!isMyRepSource || hasContractorHdr) && !String(updatedMapped.contactorName || updatedMapped.contractorName || '').trim()) {
          emptyCols.push('Contractor Name');
          probCols.push('Contractor Name');
        }

        if (!String(updatedMapped.area || '').trim()) {
          emptyCols.push('Area');
          probCols.push('Area');
        }

        const dateVal = String(updatedMapped.appointmentDate || '').trim();
        if (!dateVal) {
          emptyCols.push('Appointment Date');
          probCols.push('Appointment Date');
        } else {
          const parsedDate = parseAppointmentDate(dateVal);
          if (!parsedDate.isValid || !parsedDate.date) {
            formatErrs.push(parsedDate.error || `Format Appointment Date "${dateVal}" tidak valid`);
            probCols.push('Appointment Date');
          } else {
            updatedMapped.appointmentDate = parsedDate.date;
            updatedMapped.date = parsedDate.date;
          }
        }
      }

      let statusType: ParsedRowData['statusType'];
      const validationErrors: string[] = [];

      if (r.mappingConflictErrors && r.mappingConflictErrors.length > 0) {
        statusType = 'FORMAT TIDAK VALID';
        validationErrors.push(...r.mappingConflictErrors);
      } else if (isDup) {
        statusType = 'WO DUPLIKAT';
        validationErrors.push(dupReason || `Nomor WO ${woVal} duplikat`);
      } else if (emptyCols.length > 0) {
        statusType = 'DATA KOSONG';
        validationErrors.push(`Kolom wajib kosong: ${emptyCols.join(', ')}`);
      } else if (isWoNotFound) {
        statusType = 'WO TIDAK DITEMUKAN';
        validationErrors.push(woNotFoundReason);
      } else if (installerErrorReason) {
        statusType = 'INSTALLER TIDAK VALID';
        validationErrors.push(installerErrorReason);
      } else if (formatErrs.length > 0) {
        statusType = 'FORMAT TIDAK VALID';
        validationErrors.push(...formatErrs);
      } else {
        statusType = 'VALID';
      }

      const isValid = statusType === 'VALID' && !isDup;

      return {
        ...r,
        mapped: updatedMapped as any,
        isValid,
        statusType,
        problematicColumns: Array.from(new Set(probCols)),
        isDuplicate: isDup,
        installerStatus,
        validationErrors
      };
    });

    const validCount = updatedRows.filter(r => r.isValid && !r.isDuplicate).length;
    setParseResult({
      ...parseResult,
      validCount,
      problematicCount: updatedRows.filter(r => !r.isValid && !r.isDuplicate).length,
      duplicateCount: updatedRows.filter(r => r.isDuplicate).length,
      notFoundCount: updatedRows.filter(r => r.statusType === 'WO TIDAK DITEMUKAN').length,
      invalidInstallerCount: updatedRows.filter(r => r.statusType === 'INSTALLER TIDAK VALID').length,
      readyToImportCount: validCount,
      parsedRows: updatedRows
    });
    setEditingRowIndex(null);
  };

  const finalizeImportJobOutcome = async (job: ImportJobSummary, enrolledNewCount = 0) => {
    setActiveImportJob(job);
    saveLastImportJobId(currentUser.id, job.id);
    syncImportJobIdToUrl(job.id);
    setImportReport({
      imported: job.importMode === 'update' ? job.updatedRows || job.successfulRows : job.successfulRows,
      duplicates: job.duplicateRows,
      failed: job.failedRows,
      error: job.errorSummary || undefined,
      enrolledContractors: enrolledNewCount,
      newContractors: enrolledNewCount
    });

    await refreshImportMonitorState();

    if (job.failedRows > 0 || job.duplicateRows > 0) {
      getImportJobErrors(job.id, 100, 0)
        .then(rows => setJobErrorRows(rows))
        .catch(() => {});
    } else {
      setJobErrorRows([]);
    }

    if (job.successfulRows > 0 || (job.updatedRows || 0) > 0) {
      await Promise.all([
        refreshActiveTickets().catch(() => {}),
        refreshKpiSummary({ silent: true }).catch(() => {})
      ]);
    }

    if (job.status === 'cancelled') {
      showToast(
        `Proses impor dibatalkan aman (${job.successfulRows + (job.updatedRows || 0)} WO yang sudah selesai tetap tersimpan).`,
        'warning',
        'Import Dibatalkan'
      );
      return;
    }

    if (job.status === 'failed' && job.successfulRows === 0 && (job.updatedRows || 0) === 0) {
      showToast(
        job.errorSummary || 'Gagal memproses batch impor ke database. Periksa catatan error atau coba ulang.',
        'error',
        'Import Gagal'
      );
      return;
    }

    const modeActionText = job.importMode === 'update' ? 'diperbarui' : 'dibuat';
    const countDone = job.importMode === 'update' ? (job.updatedRows || job.successfulRows) : job.successfulRows;

    if (job.status === 'completed_with_errors' || job.failedRows > 0) {
      showToast(
        `${countDone} WO berhasil ${modeActionText}, ${job.duplicateRows} duplikat dilewati, ${job.failedRows} gagal.`,
        'warning',
        'Import Selesai dengan Catatan'
      );
      return;
    }

    showToast(
      `${countDone} Work Order berhasil ${modeActionText} di database.${job.duplicateRows > 0 ? ` (${job.duplicateRows} duplikat diabaikan)` : ''}`,
      'success',
      job.importMode === 'update' ? 'Update WO Selesai' : 'Import WO Baru Selesai'
    );
  };

  const handleExecuteImport = async () => {
    if (!parseResult || parseResult.parsedRows.length === 0) return;

    const activeMode: ImportMode = parseResult.importMode || importMode;
    const effectiveDuplicatePolicy: 'skip' | 'update_allowed' =
      activeMode === 'update' ? 'update_allowed' : 'skip';

    if (parseResult.headerCheckPassed === false) {
      showToast(
        `Proses import dihentikan: Header wajib tidak ditemukan (${parseResult.missingMandatoryHeaders?.join(', ')}).`,
        'error',
        'Header Wajib Tidak Ditemukan'
      );
      return;
    }

    const activeConflicts =
      parseResult.mappingConflicts && parseResult.mappingConflicts.length > 0
        ? parseResult.mappingConflicts
        : mergePreview?.mappingConflicts || [];
    if (parseResult.hasMappingConflicts || mergePreview?.hasMappingConflicts || activeConflicts.length > 0) {
      const conflictSummary = activeConflicts
        .slice(0, 3)
        .map(c => `${c.targetFieldLabel} (${c.sourceHeaders.join(' vs ')})`)
        .join('; ');
      showToast(
        `Proses import diblokir karena konflik nilai pada mapping header: ${conflictSummary || 'Periksa inspeksi header pada Modal Preview'}.`,
        'error',
        'Konflik Mapping Header Terdeteksi'
      );
      return;
    }

    const rowsToImport = parseResult.parsedRows.filter(r => r.isValid && !r.isDuplicate);
    const localInvalidRows = parseResult.parsedRows.filter(r => !r.isValid && !r.isDuplicate);
    setUnimportedLocalErrorRows(localInvalidRows);

    if (rowsToImport.length === 0) {
      showToast(
        activeMode === 'update'
          ? 'Tidak ada baris valid untuk diperbarui. Periksa WO Number atau Installer Name pada Preview.'
          : 'Tidak ada baris data valid yang siap diimpor. Periksa data atau nomor WO duplikat.',
        'warning',
        'Tidak Ada Data Valid'
      );
      return;
    }

    let enrolledNewCount = 0;
    if (activeMode === 'new' && autoRegisterNewContractors) {
      const contractorsToRegister = newContractorsFound.length > 0
        ? newContractorsFound.map((c: { name: string; area?: string; woCount: number }) => {
            const code = c.name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'MTR';
            return {
              id: 'ctr-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
              name: c.name,
              code,
              coverageAreas: c.area ? [c.area] : [],
              phone: '',
              email: '',
              active: true,
              createdAt: new Date().toISOString()
            };
          })
        : (parseResult.detectedContractors?.filter(c => c.isNew) || []).map(c => ({
            id: c.id || ('ctr-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4)),
            name: c.name,
            code: c.code || 'MTR',
            coverageAreas: c.coverageAreas || [],
            phone: c.phone || '',
            email: c.email || '',
            active: true,
            createdAt: new Date().toISOString()
          }));

      if (contractorsToRegister.length > 0) {
        const regRes = autoRegisterContractors(contractorsToRegister);
        enrolledNewCount = regRes.addedCount;
      }
    }

    const templateSignature = detectTemplateSignature(parseResult.detectedHeaders || []);
    const controller = new AbortController();
    jobAbortRef.current = controller;
    setIsJobRunnerActive(true);
    setHasSessionImportActivity(true);
    setJobErrorRows([]);
    setImportPhaseLabel(
      activeMode === 'update'
        ? 'Menyiapkan batch pembaruan Work Order...'
        : 'Menyiapkan staging Work Order baru...'
    );
    setShowPreviewModal(false);
    setShowProcessResultModal(true);

    try {
      const stagedPayload = rowsToImport.map((r, idx) => {
        const cleanMapped =
          activeMode === 'new'
            ? stripAssignmentFieldsFromPayload({ ...r.mapped, fileName: sourceFileName })
            : { ...r.mapped, fileName: sourceFileName };
        const cleanRaw =
          activeMode === 'new' && r.raw
            ? stripAssignmentFieldsFromPayload(r.raw)
            : r.raw;
        return {
          rowNumber: idx + 1,
          raw: cleanRaw,
          mapped: cleanMapped
        };
      });

      const finalJob = await executeEnterpriseAsyncImport({
        importMode: activeMode,
        importName: sourceFileName,
        sourceFile: sourceFileName,
        sourceFormat: sourceFormatDetected,
        templateType: templateSignature,
        duplicatePolicy: effectiveDuplicatePolicy,
        autoRegisterContractors: activeMode === 'new' ? autoRegisterNewContractors : false,
        batchSize,
        rows: stagedPayload,
        validationMode: activeMode === 'update' || templateSignature === 'ASSIGNED_TEKNISI' ? 'standard' : 'strict',
        signal: controller.signal,
        onJobUpdate: (jobUpdate, label) => {
          setActiveImportJob(jobUpdate);
          if (label) setImportPhaseLabel(label);
        }
      });

      await finalizeImportJobOutcome(finalJob, enrolledNewCount);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showToast(err?.message || 'Gagal menjalankan batch import asinkron.', 'error', 'Import Gagal');
      }
      await refreshImportMonitorState();
    } finally {
      setIsJobRunnerActive(false);
      jobAbortRef.current = null;
    }
  };

  const handleResumeImportJob = async (jobId: string) => {
    const controller = new AbortController();
    jobAbortRef.current = controller;
    setIsJobRunnerActive(true);
    setHasSessionImportActivity(true);
    setShowProcessResultModal(true);
    try {
      const finalJob = await runPendingBatchesLoop(jobId, {
        signal: controller.signal,
        onJobUpdate: (jobUpdate, label) => {
          setActiveImportJob(jobUpdate);
          if (label) setImportPhaseLabel(label);
        }
      });
      await finalizeImportJobOutcome(finalJob, 0);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showToast(err?.message || 'Gagal melanjutkan import job.', 'error', 'Resume Gagal');
      }
    } finally {
      setIsJobRunnerActive(false);
      jobAbortRef.current = null;
    }
  };

  const handleRetryFailedImportJob = async (jobId: string) => {
    const controller = new AbortController();
    jobAbortRef.current = controller;
    setIsJobRunnerActive(true);
    setHasSessionImportActivity(true);
    setShowProcessResultModal(true);
    try {
      const finalJob = await retryFailedImportBatches(jobId, {
        signal: controller.signal,
        onJobUpdate: (jobUpdate, label) => {
          setActiveImportJob(jobUpdate);
          if (label) setImportPhaseLabel(label);
        }
      });
      await finalizeImportJobOutcome(finalJob, 0);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showToast(err?.message || 'Gagal mengulang batch yang gagal.', 'error', 'Retry Gagal');
      }
    } finally {
      setIsJobRunnerActive(false);
      jobAbortRef.current = null;
    }
  };

  const handleCancelActiveJob = async (jobId: string) => {
    try {
      jobAbortRef.current?.abort();
      const cancelled = await cancelImportJob(jobId);
      setActiveImportJob(cancelled);
      setImportPhaseLabel('Job dibatalkan dengan aman.');
      await refreshImportMonitorState();
      showToast('Batch import dibatalkan dengan aman.', 'warning', 'Import Dibatalkan');
    } catch (err: any) {
      showToast(err?.message || 'Gagal membatalkan job.', 'error');
    }
  };

  const handleRefreshJobDetail = async (jobId: string) => {
    try {
      const detail = await getImportJobDetail(jobId);
      setActiveImportJob(detail);
      await refreshImportMonitorState();
    } catch (err: any) {
      showToast(err?.message || 'Gagal memuat ulang status job.', 'error');
    }
  };

  const handleDownloadJobErrorsCsv = async (jobId: string) => {
    try {
      await downloadImportErrorsCsv(jobId);
      showToast('Laporan error CSV berhasil diunduh.', 'success', 'Error CSV Diunduh');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunduh laporan error CSV.', 'error');
    }
  };

  const handleOpenJobResultModal = async () => {
    if (!activeImportJob) return;
    setHasSessionImportActivity(true);
    setShowProcessResultModal(true);
    try {
      const fresh = await getImportJobDetail(activeImportJob.id);
      setActiveImportJob(fresh);
      if (fresh.failedRows > 0 || fresh.duplicateRows > 0) {
        getImportJobErrors(fresh.id, 100, 0)
          .then(rows => setJobErrorRows(rows))
          .catch(() => {});
      }
    } catch {
      // keep existing activeImportJob snapshot
    }
  };

  const handleViewImportedBatchWo = async () => {
    if (!activeImportJob) return;
    const totalSaved = (activeImportJob.successfulRows || 0) + (activeImportJob.updatedRows || 0);
    if (totalSaved === 0) {
      showToast('Belum ada WO yang berhasil disimpan pada batch ini.', 'info', 'Tidak Ada WO Tersimpan');
      return;
    }
    setIsOpeningBatchWo(true);
    try {
      const res = await loadTicketsForImportJob(activeImportJob.id, {
        sourceFile: activeImportJob.sourceFile,
        templateType: activeImportJob.templateType,
        importedAt: activeImportJob.completedAt || activeImportJob.updatedAt,
        totalRows: activeImportJob.totalRows,
        successfulRows: activeImportJob.successfulRows,
        updatedRows: activeImportJob.updatedRows,
        duplicateRows: activeImportJob.duplicateRows,
        failedRows: activeImportJob.failedRows
      });
      if (!res.success) {
        showToast(res.error || 'Gagal memuat WO hasil batch import.', 'error', 'Gagal Memuat WO');
        return;
      }
      setShowProcessResultModal(false);
      setShowJobErrorsModal(false);
      onImportSuccess();
    } finally {
      setIsOpeningBatchWo(false);
    }
  };

  const handleOpenJobErrorsModal = async () => {
    if (!activeImportJob) return;
    setShowJobErrorsModal(true);
    setIsLoadingJobErrors(true);
    try {
      const rows = await getImportJobErrors(activeImportJob.id, 500, 0);
      setJobErrorRows(rows);
    } catch (err: any) {
      setJobErrorRows([]);
      showToast(err?.message || 'Gagal memuat daftar error batch dari database.', 'error');
    } finally {
      setIsLoadingJobErrors(false);
    }
  };

  const handleDownloadJobErrorsXlsx = () => {
    if (!activeImportJob) return;
    const exportRows = [
      ...jobErrorRows.map(e => ({
        'Sumber': 'Server Batch',
        'Baris': e.rowNumber,
        'Batch': e.batchNumber ?? '-',
        'WO Number': e.woNumber || '-',
        'Kode Error': e.errorCode,
        'Keterangan': e.errorMessage
      })),
      ...unimportedLocalErrorRows.map(r => ({
        'Sumber': 'Validasi Lokal (Belum Terkirim)',
        'Baris': r.rowIndex + 1,
        'Batch': '-',
        'WO Number': r.mapped?.woNumber || '-',
        'Kode Error': r.statusType || 'FORMAT TIDAK VALID',
        'Keterangan': (r.validationErrors || []).join(' | ')
      }))
    ];
    if (exportRows.length === 0) {
      showToast('Tidak ada data gagal atau duplikat untuk diekspor.', 'info');
      return;
    }
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data_Gagal_Import');
    XLSX.writeFile(wb, `MoraJaws_Data_Gagal_${activeImportJob.id}.xlsx`);
    showToast(`${exportRows.length} baris catatan error diekspor ke XLSX.`, 'success', 'Export Berhasil');
  };

  const handleRepairAndReimportFailed = async () => {
    if (!activeImportJob) return;
    const jobMode: ImportMode = activeImportJob.importMode === 'update' ? 'update' : importMode;
    setIsPreparingRepair(true);
    try {
      const serverErrors =
        activeImportJob.failedRows > 0 || activeImportJob.duplicateRows > 0
          ? await getImportJobErrors(activeImportJob.id, 500, 0)
          : [];
      setJobErrorRows(serverErrors);

      const repaired = buildRepairParseResultFromErrors({
        serverErrors,
        localFailedRows: unimportedLocalErrorRows,
        existingWoNumbers: existingWos,
        contractors,
        coverageAreas,
        importMode: jobMode,
        users
      });

      if (repaired.rehydratedCount === 0) {
        if (activeImportJob.canRetry || activeImportJob.hasFailedBatches) {
          setShowJobErrorsModal(false);
          setShowProcessResultModal(false);
          await handleRetryFailedImportJob(activeImportJob.id);
          return;
        }
        showToast(
          'Tidak ditemukan baris gagal yang dapat dimuat ulang untuk diperbaiki.',
          'info',
          'Tidak Ada Data Gagal'
        );
        return;
      }

      setImportMode(jobMode);
      setParseResult(repaired.parseResult);
      setSourceFileName(`Perbaikan_${activeImportJob.sourceFile || 'Import.xlsx'}`);
      setStatusFilter(repaired.parseResult.problematicCount > 0 ? 'ERROR' : 'ALL');
      setPreviewPage(1);
      setShowJobErrorsModal(false);
      setShowProcessResultModal(false);
      setShowPreviewModal(true);
      showToast(
        `${repaired.rehydratedCount} baris gagal dimuat ke Modal Preview perbaikan.`,
        'info',
        'Siap Diperbaiki & Import Ulang'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal memuat baris gagal untuk diperbaiki.', 'error');
    } finally {
      setIsPreparingRepair(false);
    }
  };

  const handleBackToWoDatabase = () => {
    clearAllWoDrilldowns();
    syncImportJobIdToUrl(null);
    onImportSuccess();
  };

  return (
    <div className="space-y-5 pb-24 sm:pb-6">
      {/* Top 3D Tactile Tab Ribbon: Import vs Export vs Riwayat & Hapus */}
      <div className="mj-tactile-tab-bar p-1.5 inline-flex flex-wrap items-center gap-1.5 text-xs max-w-full">
        <button
          type="button"
          onClick={() => setMainTab('import')}
          className={`px-4 py-2 min-h-[38px] rounded-lg flex items-center gap-2 transition-all cursor-pointer ${
            mainTab === 'import'
              ? 'btn-3d-primary font-bold'
              : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-semibold hover:bg-white/75 dark:hover:bg-[#261942]'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Import Work Order</span>
        </button>

        <button
          type="button"
          onClick={() => setMainTab('export')}
          className={`px-4 py-2 min-h-[38px] rounded-lg flex items-center gap-2 transition-all cursor-pointer ${
            mainTab === 'export'
              ? 'btn-3d-primary font-bold'
              : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-semibold hover:bg-white/75 dark:hover:bg-[#261942]'
          }`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Work Order &amp; Template</span>
        </button>

        {canDeleteImportedData && (
          <button
            type="button"
            onClick={() => setMainTab('history_delete')}
            className={`px-4 py-2 min-h-[38px] rounded-lg flex items-center gap-2 transition-all cursor-pointer ${
              mainTab === 'history_delete'
                ? 'btn-3d-maroon font-bold'
                : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-semibold hover:bg-white/75 dark:hover:bg-[#261942]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Riwayat &amp; Hapus Data Import (7 Hari)</span>
          </button>
        )}
      </div>

      {/* ============================================================ */}
      {/* TAB 1: IMPORT WORK ORDER (FOCUSED & 2-MODAL WORKFLOW)        */}
      {/* ============================================================ */}
      {mainTab === 'import' && (
        <div className="space-y-5">
          {/* Hidden File Input */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept=".xlsx,.xls,.csv,.txt,.json"
            className="hidden"
            id="file-upload-input"
          />

          {/* Interrupted / Active Background Job Monitor (only shown when actively running or interrupted needing recovery) */}
          {(hasSessionImportActivity ||
            recentImportJobs.some(
              j =>
                j.status === 'processing' ||
                j.status === 'queued' ||
                j.status === 'paused' ||
                j.status === 'failed' ||
                j.hasFailedBatches
            )) && (
            <ImportJobMonitorPanel
              activeJob={hasSessionImportActivity ? activeImportJob : null}
              phaseLabel={importPhaseLabel}
              isBusy={isJobRunnerActive}
              recentJobs={recentImportJobs}
              onResumeJob={handleResumeImportJob}
              onCancelJob={handleCancelActiveJob}
              onRetryFailed={handleRetryFailedImportJob}
              onDownloadErrors={handleDownloadJobErrorsCsv}
              onRefreshJob={handleRefreshJobDetail}
              onSelectJob={job => {
                setActiveImportJob(job);
                setHasSessionImportActivity(true);
                saveLastImportJobId(currentUser.id, job.id);
                syncImportJobIdToUrl(job.id);
                void handleOpenJobResultModal();
              }}
            />
          )}

          {/* Main Focused Import Workspace Card */}
          <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-5">
            {/* Compact Header & Utility Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">
              <div className="min-w-0">
                <h2 className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
                  Import Work Order (WO)
                </h2>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-0.5">
                  Pilih mode import, masukkan data via Excel atau Text-to-Table, lalu tinjau di Preview sebelum diproses.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadBlankTemplate('master_46')}
                  className="btn-3d-lilac min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Template Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncFromGoogleSheetsNow}
                  disabled={isPullingFromSheets}
                  className="btn-3d-lilac min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title={
                    googleSheetsConfig.spreadsheetId
                      ? `Tarik data terkini dari Google Sheet: ${googleSheetsConfig.sheetName}`
                      : 'Tarik data dari Google Sheets'
                  }
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isPullingFromSheets ? 'animate-spin' : ''}`} />
                  <span>{isPullingFromSheets ? 'Sync...' : 'Sync Sheets'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMappingCatalog(!showMappingCatalog)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                    showMappingCatalog ? 'btn-3d-primary' : 'btn-3d-lilac'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>{ALLOWED_IMPORT_WHITELIST.length} Kolom</span>
                </button>

                {activeImportJob && (
                  <button
                    type="button"
                    onClick={() => void handleOpenJobResultModal()}
                    className="btn-3d-lilac min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Hasil Terakhir</span>
                  </button>
                )}
              </div>
            </div>

            {/* 1. Pemilihan Mode: Import WO Baru vs Update WO */}
            <div className="space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                1. Pilih Mode Import
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleSelectImportMode('new')}
                  aria-pressed={importMode === 'new'}
                  data-testid="mode-import-new"
                  className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3.5 ${
                    importMode === 'new'
                      ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)]/90 dark:bg-[#2a154b] shadow-[0_4px_0_rgba(113,53,181,0.2)] ring-2 ring-[var(--theme-primary)]/20'
                      : 'border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29] hover:border-[var(--theme-primary)]/60'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                      importMode === 'new'
                        ? 'bg-[var(--theme-primary)] text-white border-[var(--theme-primary-deep)]'
                        : 'bg-white dark:bg-[#261942] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-border)] dark:border-[#4b386b]'
                    }`}
                  >
                    <PlusCircle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-extrabold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white">
                        Import WO Baru
                      </span>
                      {importMode === 'new' && (
                        <CheckCircle2 className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1 leading-relaxed">
                      Memasukkan Work Order baru ke database tanpa installer. Kolom <strong>Installer Name</strong> diabaikan penuh.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectImportMode('update')}
                  aria-pressed={importMode === 'update'}
                  data-testid="mode-import-update"
                  className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3.5 ${
                    importMode === 'update'
                      ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)]/90 dark:bg-[#2a154b] shadow-[0_4px_0_rgba(113,53,181,0.2)] ring-2 ring-[var(--theme-primary)]/20'
                      : 'border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29] hover:border-[var(--theme-primary)]/60'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                      importMode === 'update'
                        ? 'bg-[var(--theme-primary)] text-white border-[var(--theme-primary-deep)]'
                        : 'bg-white dark:bg-[#261942] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border-[var(--theme-border)] dark:border-[#4b386b]'
                    }`}
                  >
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-extrabold text-sm sm:text-base text-[var(--theme-text-primary)] dark:text-white">
                        Update WO
                      </span>
                      {importMode === 'update' && (
                        <CheckCircle2 className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1 leading-relaxed">
                      Memperbarui WO yang sudah ada via <strong>WO Number</strong>. Kolom <strong>Installer Name</strong> valid ikut diperbarui.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* 2. Dua Area Input Dominan: Upload Excel & Text-to-Table */}
            <div className="space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                2. Pilih Sumber Data (Upload Excel atau Text-to-Table)
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                {/* Area Input 1: Upload File Excel */}
                <div
                  onDragOver={e => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={handleDropFile}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`rounded-2xl border-2 border-dashed p-6 sm:p-7 min-h-[250px] flex flex-col items-center justify-center text-center transition-all cursor-pointer ${
                    isDragOver
                      ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)] dark:bg-[#2a154b] scale-[0.996]'
                      : lastInputMethod === 'file' && parseResult
                      ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-[var(--theme-primary-border)] dark:border-[#4b386b] bg-[var(--theme-bg)] dark:bg-[#160d29] hover:border-[var(--theme-primary)] dark:hover:border-[#8648F5]'
                  }`}
                >
                  <div className="w-14 h-14 rounded-2xl bg-white dark:bg-[#261942] border border-[var(--theme-border)] dark:border-[#4b386b] shadow-[0_4px_0_#D2DAEA] dark:shadow-[0_4px_0_#160d29] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center mb-4">
                    <FileSpreadsheet className="w-7 h-7" />
                  </div>

                  <h3 className="font-display text-base sm:text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    Upload File Excel / CSV
                  </h3>

                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1.5 max-w-xs leading-relaxed">
                    Tarik &amp; lepas file <span className="font-mono font-semibold">.xlsx, .xls, .csv</span> ke area ini atau klik untuk memilih berkas.
                  </p>

                  <div className="mt-4">
                    <span className="btn-3d-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{lastInputMethod === 'file' && parseResult ? 'Ganti File Excel' : 'Pilih File Excel'}</span>
                    </span>
                  </div>

                  {lastInputMethod === 'file' && sourceFileName !== 'Belum ada berkas' && (
                    <div className="mt-3 px-3 py-1.5 rounded-xl bg-white dark:bg-[#1e1238] border border-emerald-300 dark:border-emerald-800 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 max-w-full truncate">
                      {sourceFileName} • {validationSummary.total.toLocaleString('id-ID')} baris
                    </div>
                  )}
                </div>

                {/* Area Input 2: Text-to-Table */}
                <div
                  className={`rounded-2xl border-2 p-5 sm:p-6 min-h-[250px] flex flex-col justify-between gap-3 transition-all ${
                    lastInputMethod === 'text' && rawText.trim()
                      ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)]/30 dark:bg-[#21123b]'
                      : 'border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-white dark:bg-[#261942] border border-[var(--theme-border)] dark:border-[#4b386b] shadow-[0_3px_0_#D2DAEA] dark:shadow-[0_3px_0_#160d29] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                        <ClipboardPaste className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-base sm:text-lg font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                          Text-to-Table
                        </h3>
                        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-0.5">
                          Tempel (paste) langsung tabel dari Excel, CSV, atau format pipe <code className="font-mono">|col|</code>.
                        </p>
                      </div>
                    </div>

                    {rawText.trim() && (
                      <button
                        type="button"
                        onClick={handleResetWorkspace}
                        className="btn-3d-lilac px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>

                  <textarea
                    rows={6}
                    aria-label="Input Text-to-Table Work Order"
                    placeholder={
                      importMode === 'update'
                        ? '|WO Number|Area|Cluster Name|Installer Name|\n|WO20267399330|Jakarta Selatan|Grand Melati Residence|Andi Saputra|'
                        : '|WO Number|ID Customer|Customer Name|Customer Phone|Area|Cluster Name|Street Name|FAT Code|FDT Code|Contactor Name|Date|\n|WO20267399330|7399330|Budi Santoso|081299883344|Jakarta Selatan|Grand Melati Residence|Jl. Melati No. 1|FAT-01|FDT-01|PT Mitra Jaringan Solusi|2026-11-29|'
                    }
                    value={rawText}
                    onChange={e => {
                      const val = e.target.value;
                      setRawText(val);
                      if (val.trim()) {
                        setLastInputMethod('text');
                        setLastUploadedBuffer(null);
                        setSourceFileName('Input_Text_to_Table.txt');
                      } else if (lastInputMethod === 'text') {
                        setLastInputMethod(null);
                        setParseResult(null);
                        setSourceFileName('Belum ada berkas');
                      }
                    }}
                    className="tactile-debossed-input w-full flex-1 min-h-[140px] p-3 font-mono text-xs bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl text-[var(--theme-text-primary)] dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[var(--theme-primary)]/30 dark:focus:ring-[#8648F5]/30 resize-y"
                  />
                </div>
              </div>
            </div>

            {/* 3. Bar Informasi Data Terdeteksi & Tombol Lanjutkan ke Preview */}
            {(parseResult || rawText.trim()) && (
              <div className="p-4 rounded-2xl bg-[var(--theme-bg)] dark:bg-[#160d29] border-2 border-[var(--theme-primary-border)] dark:border-[#5b35b1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-0.5 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-extrabold">
                      {importMode === 'update' ? 'Mode: Update WO' : 'Mode: Import WO Baru'}
                    </span>
                    <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                      {sourceFileName !== 'Belum ada berkas' ? sourceFileName : 'Input Text-to-Table'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-mono tabular-nums">
                    {parseResult
                      ? `${validationSummary.total.toLocaleString('id-ID')} baris terdeteksi (${validationSummary.valid.toLocaleString('id-ID')} valid, ${validationSummary.duplicate.toLocaleString('id-ID')} duplikat, ${validationSummary.error.toLocaleString('id-ID')} gagal validasi)`
                      : `${Math.max(0, rawText.trim().split(/\r?\n/).filter(l => l.trim()).length - 1)} estimasi baris data siap divalidasi di Preview`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleResetWorkspace}
                    className="btn-3d-lilac min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleProceedToPreview}
                    data-testid="proceed-to-preview-btn"
                    className="btn-3d-primary min-h-[42px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Lanjutkan ke Preview</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Google Sheets / Sync Info Banner (only shown if triggered via Sync Sheets) */}
            {importReport && !showProcessResultModal && !activeImportJob && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Sinkronisasi selesai: <strong>{importReport.imported}</strong> Work Order diproses.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setImportReport(null)}
                  className="text-[11px] font-bold underline cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            )}
          </div>

          {/* Katalog Kolom Whitelist (Hanya tampil jika tombol Katalog diklik) */}
          {showMappingCatalog && (
            <div className="card-3d-lavender rounded-2xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[var(--theme-border)] dark:border-[#3b1d78] pb-2.5">
                <div>
                  <h4 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                    <Database className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                    <span>Katalog Kolom Import ({MASTER_CANONICAL_FIELDS.length} Kolom Whitelist)</span>
                  </h4>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                    Import WO Baru hanya memproses {ALLOWED_IMPORT_WHITELIST.length} kolom resmi ini. Mode Update WO juga membaca kolom Installer Name.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMappingCatalog(false)}
                  className="btn-3d-lilac px-3 py-1 rounded-lg text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </div>

              <ResponsiveDataTable
                data={filteredCatalogFields}
                getRowKey={f => f.canonicalField}
                maxTableHeightClass="max-h-72"
                sortKey={catalogSort.column}
                sortDirection={catalogSort.direction}
                onSort={key =>
                  setCatalogSort(prev => ({
                    column: key,
                    direction: prev.column === key ? getNextSortDirection(prev.direction) : 'asc'
                  }))
                }
                activeFilterCount={
                  (catalogFieldSearch.trim() ? 1 : 0) +
                  (catalogLabelSearch.trim() ? 1 : 0) +
                  (catalogCategoryFilter !== 'ALL' ? 1 : 0) +
                  (catalogRequiredFilter !== 'ALL' ? 1 : 0) +
                  (catalogSort.direction ? 1 : 0)
                }
                onResetFilters={() => {
                  setCatalogFieldSearch('');
                  setCatalogLabelSearch('');
                  setCatalogCategoryFilter('ALL');
                  setCatalogRequiredFilter('ALL');
                  setCatalogSort({ column: null, direction: null });
                }}
                mobileTitle={f => <span className="font-mono text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{f.canonicalField}</span>}
                mobileSubtitle={f => f.displayLabel}
                mobileStatus={f =>
                  f.required ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300">
                      Wajib
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border border-[var(--theme-border)] dark:border-transparent dark:bg-[#261942] dark:text-[#CABDE8]">
                      Opsional
                    </span>
                  )
                }
                columns={[
                  {
                    key: 'index',
                    label: '#',
                    priority: 'hidden_mobile',
                    numeric: true,
                    render: (_f, i) => <span className="text-[var(--theme-text-muted)]">{i + 1}</span>
                  },
                  {
                    key: 'canonicalField',
                    label: 'Canonical Field',
                    priority: 'primary',
                    numeric: true,
                    sortable: true,
                    headerControl: {
                      kind: 'search',
                      value: catalogFieldSearch,
                      onChange: setCatalogFieldSearch,
                      placeholder: 'Cari field...'
                    },
                    render: f => <span className="font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{f.canonicalField}</span>
                  },
                  {
                    key: 'displayLabel',
                    label: 'Display Label',
                    priority: 'primary',
                    sortable: true,
                    headerControl: {
                      kind: 'search',
                      value: catalogLabelSearch,
                      onChange: setCatalogLabelSearch,
                      placeholder: 'Cari display label...'
                    },
                    render: f => <span className="text-[var(--theme-text-primary)] dark:text-white">{f.displayLabel}</span>
                  },
                  {
                    key: 'category',
                    label: 'Kategori',
                    priority: 'secondary',
                    sortable: true,
                    headerControl: {
                      kind: 'select',
                      value: catalogCategoryFilter,
                      defaultValue: 'ALL',
                      allLabel: 'Semua Kategori',
                      options: catalogCategoryOptions,
                      onChange: setCatalogCategoryFilter
                    },
                    render: f => <span className="capitalize text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">{f.category}</span>
                  },
                  {
                    key: 'required',
                    label: 'Wajib',
                    priority: 'hidden_mobile',
                    sortable: true,
                    headerControl: {
                      kind: 'select',
                      value: catalogRequiredFilter,
                      defaultValue: 'ALL',
                      allLabel: 'Semua',
                      options: [
                        { value: 'REQUIRED', label: 'Wajib' },
                        { value: 'OPTIONAL', label: 'Opsional' }
                      ],
                      onChange: setCatalogRequiredFilter
                    },
                    render: f =>
                      f.required ? (
                        <span className="text-[#BA1A1A] font-bold">Wajib</span>
                      ) : (
                        <span className="text-[var(--theme-text-muted)]">Opsional</span>
                      )
                  },
                  {
                    key: 'aliases',
                    label: 'Alias Terverifikasi',
                    priority: 'secondary',
                    render: f => (
                      <span className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] max-w-xs block truncate">
                        {f.aliases.join(', ')}
                      </span>
                    )
                  }
                ]}
              />
            </div>
          )}

          {/* ============================================================ */}
          {/* MODAL 1 — PREVIEW IMPORT (WAJIB SEBELUM EKSEKUSI)            */}
          {/* ============================================================ */}
          {parseResult && (() => {
            const activePreviewMode: ImportMode = parseResult.importMode || importMode;
            const willActionCount =
              activePreviewMode === 'update'
                ? mergePreview?.willUpdateCount ?? validationSummary.valid
                : mergePreview?.willCreateCount ?? validationSummary.valid;
            const hasInstallerColumnInFile =
              activePreviewMode === 'update' &&
              ((parseResult.detectedHeaders || []).some(h => h.toLowerCase().includes('installer')) ||
                parseResult.parsedRows.some(r => Boolean(r.mapped?.installerName)));

            const previewColumns: ResponsiveColumn<ParsedRowData>[] = [
              {
                key: 'rowIndex',
                label: 'NO',
                priority: 'hidden_mobile',
                numeric: true,
                sortable: true,
                render: row => (
                  <span className="font-mono text-[var(--theme-text-muted)] dark:text-[#A79BC0] font-bold">
                    {String(row.rowIndex + 1).padStart(2, '0')}
                  </span>
                )
              },
              {
                key: 'woNumber',
                label: 'WO NUMBER',
                priority: 'primary',
                numeric: true,
                sortable: true,
                headerControl: {
                  kind: 'search',
                  value: previewWoSearch,
                  onChange: setPreviewWoSearch,
                  placeholder: 'Cari WO Number...'
                },
                render: row =>
                  editingRowIndex === row.rowIndex ? (
                    <input
                      type="text"
                      value={editingRowData.woNumber || ''}
                      onChange={e => setEditingRowData({ ...editingRowData, woNumber: e.target.value })}
                      className="p-1.5 border border-[var(--theme-border)] rounded-lg w-full sm:w-32 text-xs bg-white dark:bg-[#160d29]"
                    />
                  ) : (
                    <span
                      className={`font-mono font-bold ${
                        !row.isValid && !row.isDuplicate ? 'text-[#BA1A1A] dark:text-rose-300' : 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
                      }`}
                    >
                      {row.mapped.woNumber || <span className="text-[#BA1A1A] font-bold">[Kosong]</span>}
                    </span>
                  )
              },
              {
                key: 'customer',
                label: 'ID & CUSTOMER NAME',
                priority: 'primary',
                sortable: true,
                headerControl: {
                  kind: 'search',
                  value: previewCustomerSearch,
                  onChange: setPreviewCustomerSearch,
                  placeholder: 'Cari nama / ID...'
                },
                render: row =>
                  editingRowIndex === row.rowIndex ? (
                    <div className="space-y-1">
                      <input
                        type="text"
                        maxLength={7}
                        value={editingRowData.idCustomer || ''}
                        onChange={e => setEditingRowData({ ...editingRowData, idCustomer: e.target.value })}
                        placeholder="ID 7 digit"
                        className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-28 text-xs bg-white dark:bg-[#160d29]"
                      />
                      <input
                        type="text"
                        value={editingRowData.customerName || ''}
                        onChange={e => setEditingRowData({ ...editingRowData, customerName: e.target.value })}
                        placeholder="Customer Name"
                        className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-32 text-xs bg-white dark:bg-[#160d29]"
                      />
                    </div>
                  ) : (
                    <div>
                      <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                        {row.mapped.customerName || (activePreviewMode === 'update' ? <span className="text-[var(--theme-text-muted)]">-</span> : <span className="text-[#BA1A1A]">[Nama Kosong]</span>)}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                        {row.mapped.idCustomer || (activePreviewMode === 'update' ? '-' : '[ID Kosong]')}
                      </div>
                    </div>
                  )
              },
              {
                key: 'areaCluster',
                label: 'AREA & CLUSTER',
                priority: 'secondary',
                sortable: true,
                headerControl: {
                  kind: 'search',
                  value: previewAreaSearch,
                  onChange: setPreviewAreaSearch,
                  placeholder: 'Cari area / cluster...'
                },
                render: row =>
                  editingRowIndex === row.rowIndex ? (
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={editingRowData.area || ''}
                        onChange={e => setEditingRowData({ ...editingRowData, area: e.target.value })}
                        placeholder="Area"
                        className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-28 text-xs bg-white dark:bg-[#160d29]"
                      />
                      <input
                        type="text"
                        value={editingRowData.clusterName || ''}
                        onChange={e => setEditingRowData({ ...editingRowData, clusterName: e.target.value })}
                        placeholder="Cluster Name"
                        className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-28 text-xs bg-white dark:bg-[#160d29]"
                      />
                    </div>
                  ) : (
                    <div>
                      <div className="font-medium text-[var(--theme-text-primary)] dark:text-white">
                        {row.mapped.area || (activePreviewMode === 'update' ? '-' : <span className="text-[#BA1A1A] font-bold">[Area Kosong]</span>)}
                      </div>
                      <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                        {row.mapped.clusterName || '-'}
                      </div>
                    </div>
                  )
              },
              {
                key: 'scheduleNetwork',
                label: 'JADWAL & JARINGAN',
                priority: 'secondary',
                render: row => (
                  <div className="space-y-0.5 text-[11px]">
                    <div className="font-mono text-[var(--theme-text-primary)] dark:text-white">
                      {row.mapped.appointmentDate || <span className="text-[var(--theme-text-muted)]">-</span>}
                      {row.mapped.slotTime ? ` · ${row.mapped.slotTime}` : ''}
                    </div>
                    <div className="font-mono text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                      {[row.mapped.fdtCode ? `FDT: ${row.mapped.fdtCode}` : '', row.mapped.fatCode ? `FAT: ${row.mapped.fatCode}` : '']
                        .filter(Boolean)
                        .join(' · ') || '-'}
                    </div>
                    {row.mapped.streetName && (
                      <div className="text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] truncate max-w-[200px]" title={row.mapped.streetName}>
                        {row.mapped.streetName}
                      </div>
                    )}
                  </div>
                )
              }
            ];

            if (activePreviewMode === 'update') {
              previewColumns.push({
                key: 'installerName',
                label: 'INSTALLER NAME',
                priority: 'primary',
                render: row =>
                  editingRowIndex === row.rowIndex ? (
                    <input
                      type="text"
                      value={editingRowData.installerName || ''}
                      onChange={e => setEditingRowData({ ...editingRowData, installerName: e.target.value })}
                      placeholder="Installer Name (opsional)"
                      className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-32 text-xs bg-white dark:bg-[#160d29]"
                    />
                  ) : row.mapped.installerName ? (
                    <span
                      className={`font-semibold text-xs ${
                        row.statusType === 'INSTALLER TIDAK VALID'
                          ? 'text-[#BA1A1A] dark:text-rose-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {row.mapped.installerName}
                    </span>
                  ) : (
                    <span className="text-[11px] italic text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                      {hasInstallerColumnInFile ? 'Kosong (tetap)' : 'Dipertahankan'}
                    </span>
                  )
              });
            }

            previewColumns.push(
              {
                key: 'status',
                label: 'STATUS VALIDASI',
                priority: 'primary',
                sortable: true,
                headerControl: {
                  kind: 'select',
                  value: statusFilter,
                  defaultValue: 'ALL',
                  allLabel: 'Semua Status',
                  options: [
                    { value: 'VALID', label: 'Valid' },
                    { value: 'DUPLICATE', label: 'Duplikat' },
                    { value: 'ERROR', label: 'Gagal Validasi' }
                  ],
                  onChange: val => setStatusFilter(val as 'ALL' | 'VALID' | 'DUPLICATE' | 'ERROR')
                },
                render: row => {
                  const status = row.statusType || (row.isDuplicate ? 'WO DUPLIKAT' : row.isValid ? 'VALID' : 'DATA KOSONG');
                  if (status === 'VALID') {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--theme-secondary-soft)] text-[#2E7D8B] dark:bg-emerald-950 dark:text-emerald-300 border border-[var(--theme-primary-border)] dark:border-emerald-800 whitespace-nowrap">
                        VALID
                      </span>
                    );
                  }
                  if (status === 'WO DUPLIKAT') {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-purple-300 border border-[var(--theme-primary-border)] dark:border-purple-800 whitespace-nowrap">
                        WO DUPLIKAT
                      </span>
                    );
                  }
                  if (status === 'WO TIDAK DITEMUKAN') {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800 whitespace-nowrap">
                        WO TIDAK DITEMUKAN
                      </span>
                    );
                  }
                  if (status === 'INSTALLER TIDAK VALID') {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800 whitespace-nowrap">
                        INSTALLER TIDAK VALID
                      </span>
                    );
                  }
                  if (status === 'HEADER TIDAK DITEMUKAN') {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800 whitespace-nowrap">
                        HEADER HILANG
                      </span>
                    );
                  }
                  if (status === 'DATA KOSONG') {
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800 whitespace-nowrap">
                        DATA KOSONG
                      </span>
                    );
                  }
                  return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-800 whitespace-nowrap">
                      FORMAT TIDAK VALID
                    </span>
                  );
                }
              },
              {
                key: 'problematicColumns',
                label: 'KETERANGAN',
                priority: 'secondary',
                render: row =>
                  row.isValid && !row.isDuplicate ? (
                    <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                      {activePreviewMode === 'update'
                        ? row.mapped.installerName
                          ? `Siap update + assign ${row.mapped.installerName}`
                          : 'Siap update field WO'
                        : 'Siap dibuat (tanpa installer)'}
                    </span>
                  ) : (
                    <span
                      className={`text-[11px] font-semibold block max-w-xs ${
                        row.isDuplicate ? 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]' : 'text-[#BA1A1A] dark:text-rose-300'
                      }`}
                    >
                      {row.validationErrors[0] || (row.problematicColumns?.length ? `Periksa: ${row.problematicColumns.join(', ')}` : 'Perlu perbaikan kolom')}
                    </span>
                  )
              }
            );

            return (
              <ResponsiveModal
                isOpen={showPreviewModal}
                onClose={() => {
                  if (!isExecutingImport && !isJobRunnerActive) {
                    setEditingRowIndex(null);
                    setShowPreviewModal(false);
                  }
                }}
                closeOnBackdropClick={!isExecutingImport && !isJobRunnerActive}
                size="2xl"
                mobileVariant="sheet"
                zIndexClass="z-70"
                icon={<Eye className="w-5 h-5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />}
                title={`Preview Import — ${activePreviewMode === 'update' ? 'Update WO' : 'Import WO Baru'}`}
                subtitle={`Sumber: ${sourceFileName} • Mode ${activePreviewMode === 'update' ? 'Update WO' : 'Import WO Baru'} aktif`}
                footer={
                  <div className="w-full flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {validationSummary.error + validationSummary.duplicate > 0 && (
                        <button
                          type="button"
                          onClick={handleDownloadErrorReport}
                          className="btn-3d-lilac min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileWarning className="w-3.5 h-3.5" />
                          <span>Unduh Baris Error</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isExecutingImport || isJobRunnerActive}
                        onClick={() => {
                          setEditingRowIndex(null);
                          setShowPreviewModal(false);
                        }}
                        className="btn-3d-lilac min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Batal
                      </button>

                      <button
                        type="button"
                        disabled={isExecutingImport || isJobRunnerActive}
                        onClick={() => {
                          setEditingRowIndex(null);
                          setShowPreviewModal(false);
                        }}
                        className="btn-3d-lilac min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Kembali / Edit</span>
                      </button>

                      <button
                        type="button"
                        disabled={
                          isExecutingImport ||
                          isJobRunnerActive ||
                          parseResult.headerCheckPassed === false ||
                          (parseResult.missingMandatoryHeaders && parseResult.missingMandatoryHeaders.length > 0) ||
                          Boolean(parseResult.hasMappingConflicts || mergePreview?.hasMappingConflicts) ||
                          validationSummary.valid === 0
                        }
                        onClick={async () => {
                          if (importInFlightRef.current || isExecutingImport || isJobRunnerActive) return;
                          importInFlightRef.current = true;
                          setIsExecutingImport(true);
                          try {
                            await withFloatingLoading('importer_confirm', 'Memproses Work Order ke database...', () =>
                              handleExecuteImport()
                            );
                          } finally {
                            importInFlightRef.current = false;
                            setIsExecutingImport(false);
                          }
                        }}
                        data-testid="modal-execute-import-btn"
                        className={`btn-3d-emerald min-h-[40px] px-5 py-2 rounded-xl font-bold flex items-center justify-center gap-2 cursor-pointer text-xs disabled:opacity-45 disabled:cursor-not-allowed ${
                          isExecutingImport ? 'mj-btn-loading' : ''
                        }`}
                      >
                        {isExecutingImport ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Check className="w-4 h-4 stroke-[3]" />
                        )}
                        <span>
                          Proses Import ({validationSummary.valid.toLocaleString('id-ID')} WO)
                        </span>
                      </button>
                    </div>
                  </div>
                }
              >
                <div className="space-y-4 text-xs">
                  {/* Informasi Utama Preview */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <div className="p-2.5 rounded-xl bg-[var(--theme-primary-soft)]/70 dark:bg-[#2a154b] border border-[var(--theme-primary-border)] dark:border-[#5b35b1]">
                      <div className="text-[10px] font-bold uppercase text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">Mode Import</div>
                      <div className="text-xs sm:text-sm font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-0.5 truncate">
                        {activePreviewMode === 'update' ? 'Update WO' : 'Import WO Baru'}
                      </div>
                      <div className="text-[10px] text-[var(--theme-text-muted)] truncate" title={sourceFileName}>
                        {sourceFileName}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                      <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Total Terdeteksi</div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-[var(--theme-text-primary)] dark:text-white">
                        {validationSummary.total.toLocaleString('id-ID')}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800">
                      <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">WO Valid</div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                        {validationSummary.valid.toLocaleString('id-ID')}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[var(--theme-primary-soft)]/60 dark:bg-purple-950/35 border border-[var(--theme-primary-border)] dark:border-purple-800">
                      <div className="text-[10px] font-bold uppercase text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">Duplikat</div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                        {validationSummary.duplicate.toLocaleString('id-ID')}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800">
                      <div className="text-[10px] font-bold uppercase text-[#BA1A1A] dark:text-rose-300">Gagal Validasi</div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-[#BA1A1A] dark:text-rose-300">
                        {validationSummary.error.toLocaleString('id-ID')}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800">
                      <div className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">
                        {activePreviewMode === 'update' ? 'Akan Diperbarui' : 'Akan Dibuat'}
                      </div>
                      <div className="text-base font-extrabold font-mono tabular-nums text-sky-700 dark:text-sky-300">
                        {isLoadingMergePreview ? '...' : willActionCount.toLocaleString('id-ID')}
                      </div>
                    </div>
                  </div>

                  {/* Missing Mandatory Headers Alert */}
                  {(!parseResult.headerCheckPassed || (parseResult.missingMandatoryHeaders && parseResult.missingMandatoryHeaders.length > 0)) && (
                    <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border-2 border-rose-400 dark:border-rose-800 rounded-xl text-rose-900 dark:text-rose-200 flex items-start gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-[#BA1A1A] shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="font-bold text-[#BA1A1A] dark:text-rose-300">
                          Header Wajib Tidak Ditemukan — Import Dihentikan
                        </div>
                        <div className="font-mono font-bold text-[11px]">
                          Header bermasalah / hilang: {parseResult.missingMandatoryHeaders?.join(', ')}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mapping Conflict Alert (Blocking Execution) */}
                  {(parseResult.hasMappingConflicts || mergePreview?.hasMappingConflicts) && (() => {
                    const conflictsToRender =
                      parseResult.mappingConflicts && parseResult.mappingConflicts.length > 0
                        ? parseResult.mappingConflicts
                        : mergePreview?.mappingConflicts || [];
                    return (
                      <div
                        data-testid="mapping-conflict-banner"
                        className="p-3.5 bg-rose-50 dark:bg-rose-950/70 border-2 border-rose-500 dark:border-rose-700 rounded-xl text-rose-950 dark:text-rose-100 flex items-start gap-2.5"
                      >
                        <ShieldAlert className="w-5 h-5 text-[#BA1A1A] dark:text-rose-300 shrink-0 mt-0.5" />
                        <div className="space-y-1.5 min-w-0">
                          <div className="font-bold text-[#BA1A1A] dark:text-rose-300">
                            Konflik Mapping Header Terdeteksi — Proses Import Diblokir
                          </div>
                          <p className="text-[11px] text-rose-900 dark:text-rose-200">
                            Ditemukan kolom berbeda yang memetakan ke target field yang sama dengan nilai bertentangan. Perbaiki sumber data sebelum memproses import.
                          </p>
                          <div className="space-y-1">
                            {conflictsToRender.map((c, idx) => (
                              <div
                                key={`${c.canonicalKey}-${idx}`}
                                className="p-2 rounded-lg bg-white/80 dark:bg-[#1e1238] border border-rose-200 dark:border-rose-800 text-[11px] font-mono"
                              >
                                <span className="font-bold text-[#BA1A1A] dark:text-rose-300">{c.targetFieldLabel}</span>
                                {' · Kolom: '}
                                <span className="font-semibold">{c.sourceHeaders.join(' vs ')}</span>
                                {' · Nilai: '}
                                <span>{c.sampleValues.join(' vs ')}</span>
                                {c.conflictingRowNumbers?.length > 0 && ` (${c.conflictingRowNumbers.length} baris)`}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Mode rule note & batch options */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                      <ShieldCheck className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
                      {activePreviewMode === 'new' ? (
                        <span>
                          Mode <strong>Import WO Baru</strong>: Installer Name diabaikan agar WO masuk berstatus Unassigned.
                        </span>
                      ) : (
                        <span>
                          Mode <strong>Update WO</strong>: Matching berdasarkan <strong>WO Number</strong>; kolom Installer Name kosong tidak menghapus teknisi lama.
                        </span>
                      )}
                      {parseResult.sourceProfile && parseResult.sourceProfile !== 'custom' && (
                        <span className="px-2 py-0.5 rounded-lg bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-bold text-[10px]">
                          Format: {parseResult.sourceProfile === 'myrepublic' ? 'Order_MYREP' : parseResult.sourceProfile === 'morajaws' ? 'MoraJaws Standard' : 'Hybrid'}
                        </span>
                      )}
                      {parseResult.headerMappingInspection && parseResult.headerMappingInspection.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowHeaderInspectionPanel(prev => !prev)}
                          className="px-2 py-0.5 rounded-lg bg-sky-100 dark:bg-sky-900/50 text-sky-900 dark:text-sky-200 font-bold text-[10px] cursor-pointer"
                        >
                          {showHeaderInspectionPanel ? 'Sembunyikan' : 'Lihat'} Inspeksi Mapping ({parseResult.headerMappingInspection.length} kolom)
                        </button>
                      )}
                      {((parseResult.ignoredHeaders && parseResult.ignoredHeaders.length > 0) || parseResult.unrecognizedHeaders.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setShowIgnoredHeadersDetail(prev => !prev)}
                          className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 font-bold text-[10px] cursor-pointer"
                        >
                          {(parseResult.ignoredHeaders || parseResult.unrecognizedHeaders).length} header diabaikan
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {activePreviewMode === 'new' && newContractorsFound.length > 0 && (
                        <button
                          type="button"
                          onClick={handleEnrollContractorsNow}
                          className="btn-3d-emerald px-2.5 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer"
                        >
                          Daftar {newContractorsFound.length} Mitra Baru
                        </button>
                      )}
                      {activePreviewMode === 'new' && (
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoRegisterNewContractors}
                            onChange={e => setAutoRegisterNewContractors(e.target.checked)}
                            className="rounded border-[var(--theme-border)]"
                          />
                          <span>Auto-daftar mitra</span>
                        </label>
                      )}
                      <select
                        aria-label="Ukuran batch import"
                        value={batchSize}
                        onChange={e => setBatchSize(Number(e.target.value))}
                        className="tactile-debossed-input px-2.5 py-1 rounded-lg border border-[var(--theme-border)] dark:border-[#3b1d78] bg-white dark:bg-[#1e1238] text-[11px] font-mono font-bold text-[var(--theme-text-primary)] dark:text-white cursor-pointer"
                      >
                        <option value={100}>100 WO/batch</option>
                        <option value={250}>250 WO/batch</option>
                        <option value={500}>500 WO/batch</option>
                      </select>
                    </div>
                  </div>

                  {contractorEnrollNotice && (
                    <div className="p-2.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 text-xs font-medium">
                      {contractorEnrollNotice}
                    </div>
                  )}

                  {showIgnoredHeadersDetail && ((parseResult.ignoredHeaders && parseResult.ignoredHeaders.length > 0) || parseResult.unrecognizedHeaders.length > 0) && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap gap-1">
                      {(parseResult.ignoredHeaders && parseResult.ignoredHeaders.length > 0
                        ? parseResult.ignoredHeaders
                        : parseResult.unrecognizedHeaders
                      ).map((h, i) => (
                        <span
                          key={`${h}-${i}`}
                          className="px-1.5 py-0.5 bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 rounded text-[10.5px] font-mono"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Header Mapping Inspection Panel (Terpusat) */}
                  {showHeaderInspectionPanel &&
                    parseResult.headerMappingInspection &&
                    parseResult.headerMappingInspection.length > 0 && (() => {
                      const items = parseResult.headerMappingInspection || [];
                      const mappedCount = items.filter(i => i.mappingStatus === 'mapped').length;
                      const unmappedCount = items.filter(i => i.mappingStatus === 'unmapped').length;
                      const invalidHeaderCount = items.filter(i => i.mappingStatus === 'invalid').length;
                      const conflictHeaderCount = items.filter(i => i.mappingStatus === 'conflict').length;
                      const processedTargets = Array.from(
                        new Set(
                          items
                            .filter(i => (i.mappingStatus === 'mapped' || i.mappingStatus === 'invalid') && !i.isIgnoredInMode)
                            .map(i => i.targetFieldLabel)
                        )
                      );
                      return (
                        <div
                          data-testid="header-mapping-inspection-panel"
                          className="rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] bg-white/80 dark:bg-[#180f2e] overflow-hidden"
                        >
                          <div className="px-3 py-2 bg-[var(--theme-bg)] dark:bg-[#1f133b] border-b border-[var(--theme-border)] dark:border-[#3b1d78] flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white">
                              <Sliders className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                              <span>Inspeksi Mapping Header ({items.length} Kolom)</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                              <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                                Mapped: {mappedCount}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                Unmapped: {unmappedCount}
                              </span>
                              {invalidHeaderCount > 0 && (
                                <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                                  Invalid: {invalidHeaderCount}
                                </span>
                              )}
                              {conflictHeaderCount > 0 && (
                                <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-[#BA1A1A] dark:text-rose-300">
                                  Conflict: {conflictHeaderCount}
                                </span>
                              )}
                            </div>
                          </div>

                          {processedTargets.length > 0 && (
                            <div className="px-3 py-1.5 border-b border-[var(--theme-border)]/60 dark:border-[#3b1d78]/60 text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] flex flex-wrap items-center gap-1">
                              <span className="font-bold text-[var(--theme-text-primary)] dark:text-white mr-1">
                                Field Diproses ({activePreviewMode === 'new' ? 'Import WO Baru' : 'Update WO'}):
                              </span>
                              {processedTargets.map(label => (
                                <span
                                  key={label}
                                  className="px-1.5 py-0.5 rounded bg-[var(--theme-primary-soft)]/70 dark:bg-[#2a154b] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-mono text-[10px]"
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="max-h-44 overflow-auto">
                            <table className="w-full text-left border-collapse text-[11px]">
                              <thead className="sticky top-0 bg-[var(--theme-bg)] dark:bg-[#1f133b] text-[10px] uppercase text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                                <tr>
                                  <th className="py-1.5 px-2.5 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">Header Sumber</th>
                                  <th className="py-1.5 px-2.5 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">Target Field MoraJaws</th>
                                  <th className="py-1.5 px-2.5 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">Sample Value</th>
                                  <th className="py-1.5 px-2.5 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">Status Mapping</th>
                                  <th className="py-1.5 px-2.5 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">Status Validasi</th>
                                </tr>
                              </thead>
                              <tbody>
                                {items.map((item, idx) => (
                                  <tr
                                    key={`${item.sourceHeader}-${idx}`}
                                    className="border-b border-[var(--theme-border)]/50 dark:border-[#3b1d78]/40 last:border-b-0"
                                  >
                                    <td className="py-1.5 px-2.5 font-mono font-semibold text-[var(--theme-text-primary)] dark:text-white">
                                      {item.sourceHeader}
                                    </td>
                                    <td className="py-1.5 px-2.5 font-medium text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                                      {item.targetFieldLabel}
                                    </td>
                                    <td className="py-1.5 px-2.5 font-mono text-[10.5px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] max-w-[160px] truncate" title={item.sampleValue}>
                                      {item.sampleValue || '-'}
                                    </td>
                                    <td className="py-1.5 px-2.5">
                                      <span
                                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          item.mappingStatus === 'mapped'
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                            : item.mappingStatus === 'conflict'
                                            ? 'bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300'
                                            : item.mappingStatus === 'invalid'
                                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                        }`}
                                      >
                                        {item.mappingStatus === 'mapped'
                                          ? 'Mapped'
                                          : item.mappingStatus === 'conflict'
                                          ? 'Conflict'
                                          : item.mappingStatus === 'invalid'
                                          ? 'Invalid'
                                          : 'Unmapped'}
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2.5 text-[10.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                                      {item.validationStatus}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })()}

                  {/* Filter Tabs + Row Count */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="mj-tactile-tab-bar p-1 inline-flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setStatusFilter('ALL')}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          statusFilter === 'ALL'
                            ? 'btn-3d-primary'
                            : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:bg-white/75 dark:hover:bg-[#261942]'
                        }`}
                      >
                        Semua ({validationSummary.total})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('VALID')}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          statusFilter === 'VALID'
                            ? 'btn-3d-primary'
                            : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:bg-white/75 dark:hover:bg-[#261942]'
                        }`}
                      >
                        Valid ({validationSummary.valid})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('DUPLICATE')}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          statusFilter === 'DUPLICATE'
                            ? 'btn-3d-primary'
                            : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:bg-white/75 dark:hover:bg-[#261942]'
                        }`}
                      >
                        Duplikat ({validationSummary.duplicate})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('ERROR')}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          statusFilter === 'ERROR'
                            ? 'btn-3d-crimson'
                            : 'text-[#BA1A1A] dark:text-rose-300 hover:bg-white/75 dark:hover:bg-[#261942]'
                        }`}
                      >
                        Gagal ({validationSummary.error})
                      </button>
                    </div>

                    <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#CABDE8] tabular-nums">
                      Hal. <strong>{safePreviewPage}/{totalPreviewPages}</strong> • {paginatedPreviewRows.length}/{displayedPreviewRows.length} baris
                    </span>
                  </div>

                  {/* Paginated Preview Table (50 baris/halaman) */}
                  <ResponsiveDataTable<ParsedRowData>
                    data={paginatedPreviewRows}
                    getRowKey={row => String(row.rowIndex)}
                    maxTableHeightClass="max-h-[45vh]"
                    sortKey={previewSort.column}
                    sortDirection={previewSort.direction}
                    onSort={key =>
                      setPreviewSort(prev => ({
                        column: key,
                        direction: prev.column === key ? getNextSortDirection(prev.direction) : 'asc'
                      }))
                    }
                    activeFilterCount={
                      (statusFilter !== 'ALL' ? 1 : 0) +
                      (previewCategoryFilter !== 'ALL' ? 1 : 0) +
                      (previewWoSearch.trim() ? 1 : 0) +
                      (previewCustomerSearch.trim() ? 1 : 0) +
                      (previewAreaSearch.trim() ? 1 : 0) +
                      (previewExactDate || previewDateFrom || previewDateTo ? 1 : 0) +
                      (previewSort.direction ? 1 : 0)
                    }
                    onResetFilters={() => {
                      setStatusFilter('ALL');
                      setPreviewCategoryFilter('ALL');
                      setPreviewWoSearch('');
                      setPreviewCustomerSearch('');
                      setPreviewAreaSearch('');
                      setPreviewExactDate('');
                      setPreviewDateFrom('');
                      setPreviewDateTo('');
                      setPreviewSort({ column: null, direction: null });
                    }}
                    getRowClassName={row =>
                      !row.isValid || row.isDuplicate ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                    }
                    mobileTitle={row => (
                      <span className="font-mono">
                        #{row.rowIndex + 1} · {row.mapped.woNumber || '[WO Kosong]'}
                      </span>
                    )}
                    mobileSubtitle={row =>
                      [
                        row.mapped.customerName,
                        row.mapped.area,
                        activePreviewMode === 'update' && row.mapped.installerName
                          ? `Teknisi: ${row.mapped.installerName}`
                          : undefined
                      ]
                        .filter(Boolean)
                        .join(' • ') || undefined
                    }
                    mobileStatus={row => (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          row.statusType === 'VALID'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : row.isDuplicate
                            ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-[#DAB9FF]'
                            : 'bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300'
                        }`}
                      >
                        {row.statusType || (row.isValid ? 'VALID' : 'ERROR')}
                      </span>
                    )}
                    columns={previewColumns}
                    getRowActions={row =>
                      editingRowIndex === row.rowIndex
                        ? [
                            {
                              id: 'save',
                              label: 'Simpan',
                              icon: <Check className="w-3.5 h-3.5" />,
                              tone: 'success',
                              onClick: () => handleSaveEditRow(row.rowIndex)
                            },
                            {
                              id: 'cancel',
                              label: 'Batal',
                              icon: <X className="w-3.5 h-3.5" />,
                              onClick: () => setEditingRowIndex(null)
                            }
                          ]
                        : [
                            {
                              id: 'edit',
                              label: 'Edit',
                              icon: <Edit className="w-3.5 h-3.5" />,
                              onClick: () => handleStartEditRow(row)
                            },
                            {
                              id: 'delete',
                              label: 'Hapus',
                              icon: <Trash2 className="w-3.5 h-3.5" />,
                              tone: 'danger',
                              onClick: () => handleDeleteRow(row.rowIndex)
                            }
                          ]
                    }
                    renderDesktopActions={row =>
                      editingRowIndex === row.rowIndex ? (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleSaveEditRow(row.rowIndex)}
                            className="btn-3d-emerald px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRowIndex(null)}
                            className="btn-3d-lilac px-2 py-1 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleStartEditRow(row)}
                            className="btn-3d-icon p-1.5 cursor-pointer"
                            title="Edit baris"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.rowIndex)}
                            className="btn-3d-icon p-1.5 text-[#BA1A1A] cursor-pointer"
                            title="Hapus baris"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )
                    }
                  />

                  {/* Pagination Footer */}
                  {totalPreviewPages > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#3b1d78]">
                      <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] tabular-nums">
                        Baris {(safePreviewPage - 1) * previewPageSize + 1}–{Math.min(safePreviewPage * previewPageSize, displayedPreviewRows.length)} dari {displayedPreviewRows.length.toLocaleString('id-ID')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePreviewPage <= 1}
                          onClick={() => setPreviewPage(p => Math.max(1, p - 1))}
                          className="btn-3d-lilac px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>Sebelumnya</span>
                        </button>
                        <span className="px-2.5 py-1 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] font-mono text-[11px] font-bold tabular-nums">
                          {safePreviewPage} / {totalPreviewPages}
                        </span>
                        <button
                          type="button"
                          disabled={safePreviewPage >= totalPreviewPages}
                          onClick={() => setPreviewPage(p => Math.min(totalPreviewPages, p + 1))}
                          className="btn-3d-lilac px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <span>Berikutnya</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </ResponsiveModal>
            );
          })()}
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: HISTORY & DELETE IMPORT (7-DAY RETENTION - SUPERADMIN) */}
      {/* ============================================================ */}
      {mainTab === 'history_delete' && canDeleteImportedData && (
        <div className="space-y-5">
          <div className="card-3d-lavender rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--theme-border)] dark:border-[#3b1d78] pb-4">
              <div>
                <h3 className="font-display text-sm sm:text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-[#BA1A1A]" />
                  <span>Riwayat &amp; Hapus Data Import per Tanggal</span>
                </h3>
                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1">
                  Filter dan hapus data tiket hasil import berdasarkan tanggal import. Batas rentang data yang dapat dihapus adalah <strong>maksimal 7 hari kalender</strong> sejak data diimpor.
                </p>
              </div>

              <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl text-amber-800 dark:text-amber-300 text-xs font-bold">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Aturan Retensi: Maksimal 7 Hari</span>
              </div>
            </div>

            {interruptedPurgeOp && (
              <div className="p-3.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-amber-900 dark:text-amber-200">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Proses Hapus Data Import Belum Selesai ({interruptedPurgeOp.importDate || '-'})</span>
                  </div>
                  <p className="text-[11px] mt-0.5">
                    Progres tersimpan di server: <strong>{interruptedPurgeOp.succeededCount + interruptedPurgeOp.alreadyDeletedCount}</strong> dari <strong>{interruptedPurgeOp.totalCount} WO</strong> sudah diproses. Lanjutkan sisa batch tanpa mengulang dari awal.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isPurging}
                    onClick={async () => {
                      if (!interruptedPurgeOp || purgeInFlightRef.current || isPurging) return;
                      const opTargetDate = interruptedPurgeOp.importDate || selectedPurgeDate || new Date().toISOString().slice(0, 10);
                      setDateToPurge(opTargetDate);
                      setPurgeCount(interruptedPurgeOp.totalCount);
                      setPurgeReason(interruptedPurgeOp.reason);
                      setPurgeConfirmPhrase('HAPUS IMPORT');
                      setPurgeProgressOp(interruptedPurgeOp);
                      setPurgeProgressLabel(interruptedPurgeOp.stageLabel);
                      setPurgeModalError(null);
                      setShowPurgeModal(true);
                      purgeInFlightRef.current = true;
                      setIsPurging(true);
                      try {
                        const res = await deleteImportedTicketsByDate(opTargetDate, interruptedPurgeOp.reason, {
                          operationId: interruptedPurgeOp.operationId,
                          onProgress: (op, label) => {
                            setPurgeProgressOp(op);
                            setPurgeProgressLabel(label);
                          }
                        });
                        if (res.success) {
                          setInterruptedPurgeOp(null);
                          setShowPurgeModal(false);
                          setDateToPurge(null);
                          setPurgeProgressOp(null);
                        } else if (res.operation) {
                          setInterruptedPurgeOp(res.needsResume ? res.operation : null);
                          setPurgeProgressOp(res.operation);
                          setPurgeModalError(res.error || 'Sebagian proses terhenti.');
                        }
                      } finally {
                        purgeInFlightRef.current = false;
                        setIsPurging(false);
                      }
                    }}
                    className="btn-3d-crimson px-3.5 py-1.5 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Lanjutkan Proses Tersisa</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPurging}
                    onClick={() => {
                      try {
                        sessionStorage.removeItem('morajaws_active_soft_delete_op');
                      } catch {}
                      setInterruptedPurgeOp(null);
                    }}
                    className="btn-3d-lilac px-2.5 py-1.5 text-xs font-bold rounded-xl cursor-pointer disabled:opacity-40"
                  >
                    Abaikan
                  </button>
                </div>
              </div>
            )}

            <div className="p-4 bg-[var(--theme-bg)] dark:bg-[#160d29] rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  Pilih / Filter Tanggal Import untuk Dihapus
                </label>
                <input
                  type="date"
                  value={selectedPurgeDate}
                  onChange={e => setSelectedPurgeDate(e.target.value)}
                  className="tactile-debossed-input w-full px-3 py-2 text-xs border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl bg-white dark:bg-[#1e1238] text-[var(--theme-text-primary)] dark:text-white"
                />
              </div>

              {selectedPurgeDate && (
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const count = tickets.filter(t => (t.importDate === selectedPurgeDate || t.date === selectedPurgeDate) && !t.isArchived && !t.isDeleted).length;
                      if (count === 0) {
                        showToast(`Tidak ada data tiket hasil import pada tanggal ${selectedPurgeDate}.`, 'info');
                        return;
                      }
                      const today = new Date();
                      today.setHours(0, 0, 0, 0);
                      const target = new Date(selectedPurgeDate);
                      target.setHours(0, 0, 0, 0);
                      const diffDays = Math.round((today.getTime() - target.getTime()) / (1000 * 60 * 60 * 24));

                      if (diffDays > 7) {
                        showToast(`Tanggal ${selectedPurgeDate} berjarak ${diffDays} hari lalu (melebihi batas retensi 7 hari). Data terkunci dan tidak dapat dihapus massal.`, 'error');
                        return;
                      }

                      setDateToPurge(selectedPurgeDate);
                      setPurgeCount(count);
                      setPurgeReason('');
                      setPurgeConfirmPhrase('');
                      setPurgeProgressOp(null);
                      setPurgeProgressLabel('');
                      setPurgeModalError(null);
                      setShowPurgeModal(true);
                    }}
                    className="btn-3d-crimson px-4 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Data Tanggal Ini</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPurgeDate('')}
                    className="btn-3d-lilac px-3 py-2 text-xs rounded-xl font-bold cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-extrabold text-[var(--theme-text-secondary)] dark:text-[#CABDE8] uppercase tracking-wider">
                Daftar Tanggal Import Tersimpan di Sistem
              </h4>

              {(() => {
                const dateMap: Record<string, number> = {};
                for (const t of tickets) {
                  if (t.isArchived || t.isDeleted) continue;
                  const d = t.importDate || t.date || new Date().toISOString().slice(0, 10);
                  dateMap[d] = (dateMap[d] || 0) + 1;
                }

                const sortedDates = Object.keys(dateMap).sort((a, b) => b.localeCompare(a));
                const today = new Date();
                today.setHours(0, 0, 0, 0);

                if (sortedDates.length === 0) {
                  return (
                    <div className="p-6 text-center text-[var(--theme-text-muted)] italic text-xs border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl">
                      Belum ada data tiket yang tersimpan di sistem.
                    </div>
                  );
                }

                return (
                  <div className="border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl overflow-hidden divide-y divide-[var(--theme-border)] dark:divide-[#3b1d78]">
                    {sortedDates.map(dateStr => {
                      const count = dateMap[dateStr];
                      const target = new Date(dateStr);
                      target.setHours(0, 0, 0, 0);
                      const diffDays = Math.round((today.getTime() - target.getTime()) / (1000 * 60 * 60 * 24));
                      const isEligible = diffDays >= 0 && diffDays <= 7;

                      return (
                        <div
                          key={dateStr}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 odd:bg-white even:bg-[var(--theme-surface-soft)] dark:odd:bg-transparent dark:even:bg-transparent hover:bg-[var(--theme-bg-secondary)] dark:hover:bg-[#160d29] transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                isEligible
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600'
                                  : 'bg-[var(--theme-bg)] dark:bg-[#261942] text-[var(--theme-text-muted)]'
                              }`}
                            >
                              <Calendar className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="font-bold text-[var(--theme-text-primary)] dark:text-white text-xs flex items-center gap-2 flex-wrap">
                                <span className="font-mono">{dateStr}</span>
                                {isEligible ? (
                                  <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                                    <Unlock className="w-3 h-3" />
                                    <span>Dalam Rentang 7 Hari ({diffDays === 0 ? 'Hari Ini' : `${diffDays} hari lalu`})</span>
                                  </span>
                                ) : (
                                  <span className="text-[10px] bg-[var(--theme-bg)] dark:bg-[#261942] text-[var(--theme-text-muted)] dark:text-[#A79BC0] px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                                    <Lock className="w-3 h-3" />
                                    <span>Terkunci ({diffDays} hari lalu, &gt; 7 hari)</span>
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-0.5">
                                Total {count} data Work Order tersimpan pada tanggal ini.
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-auto">
                            {isEligible ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setDateToPurge(dateStr);
                                  setPurgeCount(count);
                                  setPurgeReason('');
                                  setPurgeConfirmPhrase('');
                                  setPurgeProgressOp(null);
                                  setPurgeProgressLabel('');
                                  setPurgeModalError(null);
                                  setShowPurgeModal(true);
                                }}
                                className="btn-3d-crimson px-3 py-1.5 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus Data Import ({count} WO)</span>
                              </button>
                            ) : (
                              <span
                                title="Data telah melewati batas retensi 7 hari kalender dan dilindungi dari penghapusan massal"
                                className="px-3 py-1.5 bg-[var(--theme-bg)] dark:bg-[#160d29] text-[var(--theme-text-muted)] text-xs rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] flex items-center gap-1.5 cursor-not-allowed"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>Terkunci (Proteksi Audit)</span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Deleting Imported Data by Date - Strictly Superadmin */}
      {dateToPurge && canDeleteImportedData && (
        <ResponsiveModal
          isOpen={showPurgeModal}
          onClose={() => {
            if (isPurging) return;
            setShowPurgeModal(false);
            setDateToPurge(null);
          }}
          size="sm"
          mobileVariant="sheet"
          zIndexClass="z-70"
          icon={<Trash2 className="w-5 h-5 text-[#BA1A1A]" />}
          title="Konfirmasi Hapus Data Import"
          subtitle={
            <>
              Tanggal Import: <span className="font-semibold text-[#BA1A1A] dark:text-rose-400">{dateToPurge}</span>
            </>
          }
          footer={
            <div className="w-full flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isPurging}
                onClick={() => {
                  if (isPurging) return;
                  setShowPurgeModal(false);
                  setDateToPurge(null);
                }}
                className="btn-3d-lilac px-3.5 py-1.5 text-xs font-bold rounded-xl cursor-pointer disabled:opacity-40"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isPurging || !purgeReason.trim() || purgeReason.trim().length < 5 || purgeConfirmPhrase.trim() !== 'HAPUS IMPORT'}
                onClick={async () => {
                  if (!dateToPurge || purgeInFlightRef.current || isPurging) return;
                  purgeInFlightRef.current = true;
                  setIsPurging(true);
                  setPurgeModalError(null);
                  const resumeOpId =
                    purgeProgressOp &&
                    purgeProgressOp.importDate === dateToPurge &&
                    (purgeProgressOp.status === 'processing' || purgeProgressOp.status === 'preparing')
                      ? purgeProgressOp.operationId
                      : undefined;
                  try {
                    const res = await withFloatingLoading(`importer_purge_${dateToPurge}`, 'Menghapus data import...', () =>
                      deleteImportedTicketsByDate(dateToPurge, purgeReason.trim(), {
                        operationId: resumeOpId,
                        onProgress: (op, label) => {
                          setPurgeProgressOp(op);
                          setPurgeProgressLabel(label);
                        }
                      })
                    );
                    if (res.success) {
                      setInterruptedPurgeOp(null);
                      setShowPurgeModal(false);
                      setDateToPurge(null);
                      setPurgeProgressOp(null);
                    } else {
                      if (res.operation) {
                        setPurgeProgressOp(res.operation);
                        if (res.needsResume) setInterruptedPurgeOp(res.operation);
                      }
                      setPurgeModalError(res.error || 'Gagal menghapus sebagian atau seluruh data import.');
                    }
                  } finally {
                    purgeInFlightRef.current = false;
                    setIsPurging(false);
                  }
                }}
                className={`btn-3d-crimson px-4 py-2 disabled:opacity-40 font-bold rounded-xl flex items-center gap-1.5 text-xs cursor-pointer ${
                  isPurging ? 'mj-btn-loading' : ''
                }`}
              >
                {isPurging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>
                  {isPurging
                    ? purgeProgressOp
                      ? `Memproses ${purgeProgressOp.processedCount}/${purgeProgressOp.totalCount} WO...`
                      : 'Menghapus di Database...'
                    : purgeProgressOp && (purgeProgressOp.status === 'processing' || purgeProgressOp.status === 'preparing')
                    ? `Lanjutkan Hapus (${purgeProgressOp.totalCount - purgeProgressOp.processedCount} Sisa WO)`
                    : `Ya, Hapus Data Import (${purgeCount} WO)`}
                </span>
              </button>
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-900 dark:text-rose-200 leading-relaxed text-[11px]">
              Tindakan ini akan menghapus (soft delete) <strong>{purgeCount} Work Order</strong> yang diimpor pada tanggal {dateToPurge} secara bertahap per batch. Penghapusan ini dicatat pada audit log resmi.
            </div>

            {purgeProgressOp && (
              <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-[var(--theme-text-primary)] dark:text-white">
                  <span>{purgeProgressLabel || purgeProgressOp.stageLabel}</span>
                  <span className="font-mono">
                    {purgeProgressOp.processedCount}/{purgeProgressOp.totalCount} WO
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--theme-border)] dark:bg-[#2a174f] overflow-hidden">
                  <div
                    className="h-full bg-[#BA1A1A] dark:bg-rose-500 transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((purgeProgressOp.processedCount || 0) / Math.max(1, purgeProgressOp.totalCount)) * 100
                        )
                      )}%`
                    }}
                  />
                </div>
              </div>
            )}

            {purgeModalError && (
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 rounded-xl text-rose-800 dark:text-rose-200 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#BA1A1A]" />
                <span>{purgeModalError}</span>
              </div>
            )}

            <div>
              <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                Alasan Penghapusan (Wajib diisi):
              </label>
              <textarea
                rows={2}
                disabled={isPurging}
                placeholder="misal: Salah input file import, data duplikat dari vendor..."
                value={purgeReason}
                onChange={e => setPurgeReason(e.target.value)}
                className="tactile-debossed-input w-full p-2.5 border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] text-[var(--theme-text-primary)] dark:text-white disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                Ketik <span className="font-mono text-[#BA1A1A] font-bold">HAPUS IMPORT</span> untuk konfirmasi:
              </label>
              <input
                type="text"
                disabled={isPurging}
                placeholder="HAPUS IMPORT"
                value={purgeConfirmPhrase}
                onChange={e => setPurgeConfirmPhrase(e.target.value)}
                className="tactile-debossed-input w-full px-3 py-2 border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] text-[var(--theme-text-primary)] dark:text-white font-mono disabled:opacity-60"
              />
            </div>
          </div>
        </ResponsiveModal>
      )}

      {/* ============================================================ */}
      {/* TAB 2: EXPORT WORK ORDER & TEMPLATES                         */}
      {/* ============================================================ */}
      {mainTab === 'export' && (
        <div className="space-y-5">
          <div className="card-3d-lavender rounded-2xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] dark:from-[#7135B5] dark:to-[#58149C] border border-[var(--theme-primary-border)] dark:border-transparent text-[var(--theme-primary-deep)] dark:text-white flex items-center justify-center font-bold shadow-[0_2px_0_#D2DAEA] dark:shadow-[0_2px_0_#35105E] shrink-0">
                  <Download className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-sm sm:text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                    Pusat Ekspor Data Work Order &amp; Template Blank Lapangan
                  </h3>
                  <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-0.5">
                    Ekspor seluruh data Work Order ke format Excel (.xlsx) atau CSV deterministik, serta unduh template penugasan Korlap &amp; Teknisi.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">Total Tiket Tersimpan:</span>
                <span className="px-3 py-1 rounded-full bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] font-mono font-bold text-xs text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-primary-border)] dark:border-[#5b35b1]">
                  {tickets.filter(t => !t.isArchived && !t.isDeleted).length} WO
                </span>
              </div>
            </div>

            {exportNotice && (
              <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{exportNotice}</span>
              </div>
            )}

            <div className={`grid grid-cols-1 ${isCompactUI ? '' : 'lg:grid-cols-3'} gap-6 pt-5 text-xs`}>
              {/* Card 1: Format Template Ekspor */}
              <div className="space-y-3">
                <label className="block font-extrabold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider text-[11px]">
                  1. Pilih Format Kolom Ekspor:
                </label>
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setExportFormat('full_46')}
                    className={`w-full text-left p-3.5 rounded-xl border flex items-start gap-3 transition-all cursor-pointer ${
                      exportFormat === 'full_46'
                        ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-text-primary)] dark:text-white ring-2 ring-[var(--theme-primary)]/30 dark:ring-[#7135B5]/30'
                        : 'border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29] hover:border-[#94A3B8] dark:hover:border-[#a78bfa] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                    }`}
                  >
                    <FileSpreadsheet className="w-5 h-5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] mt-0.5 shrink-0" />
                    <div>
                      <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Format Master 46 Kolom</div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                        Sesuai standar template BASE_DATA_WO (semua field identitas, teknis, jadwal, mitra).
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportFormat('korlap_template')}
                    className={`w-full text-left p-3.5 rounded-xl border flex items-start gap-3 transition-all cursor-pointer ${
                      exportFormat === 'korlap_template'
                        ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/30'
                        : 'border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29] hover:border-[#94A3B8] dark:hover:border-[#a78bfa] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                    }`}
                  >
                    <Building2 className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Template WO Korlap</div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                        Format ringkas koordinator: WO Number, ID Cust, Lokasi, Mitra, Leader, Slot Time.
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportFormat('teknisi_template')}
                    className={`w-full text-left p-3.5 rounded-xl border flex items-start gap-3 transition-all cursor-pointer ${
                      exportFormat === 'teknisi_template'
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 ring-2 ring-emerald-500/30'
                        : 'border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29] hover:border-[#94A3B8] dark:hover:border-[#a78bfa] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                    }`}
                  >
                    <Wrench className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                      <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Template Assigned Teknisi</div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                        Format penugasan teknisi: WO Number, FAT/Port, Installer Name, Slot Time, Status.
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Card 2: Filter Data yang Diekspor */}
              <div className="space-y-3">
                <label className="block font-extrabold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider text-[11px]">
                  2. Filter Data Work Order:
                </label>
                <div className="space-y-3 p-4 rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29]">
                  <div>
                    <label className="block text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-bold mb-1">
                      Filter Mitra Kontraktor:
                    </label>
                    <select
                      value={exportContractor}
                      onChange={e => setExportContractor(e.target.value)}
                      className="tactile-debossed-input w-full px-3 py-2 rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] bg-white dark:bg-[#1e1238] text-[var(--theme-text-primary)] dark:text-white font-semibold"
                    >
                      <option value="ALL">Semua Mitra Kontraktor</option>
                      {contractors.map((c, cIdx) => (
                        <option key={`export-contractor-${c.id || c.name}-${cIdx}`} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-bold mb-1">
                      Filter Status Penugasan:
                    </label>
                    <select
                      value={exportStatus}
                      onChange={e => setExportStatus(e.target.value)}
                      className="tactile-debossed-input w-full px-3 py-2 rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] bg-white dark:bg-[#1e1238] text-[var(--theme-text-primary)] dark:text-white font-semibold"
                    >
                      <option value="ALL">Semua Status</option>
                      <option value="UNASSIGNED">Belum Ditugaskan ke Teknisi</option>
                      <option value="ASSIGNED">Sudah Ditugaskan ke Teknisi</option>
                      <option value="Closed">Closed (Selesai)</option>
                    </select>
                  </div>

                  <div className="pt-2 border-t border-[var(--theme-border)] dark:border-[#3b1d78] text-[11.5px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                    <div>
                      WO Siap Ekspor:{' '}
                      <strong className="text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-mono font-bold">
                        {
                          filterTicketsForTextToTableExport(tickets, {
                            exportContractor,
                            exportStatus
                          }).length
                        }{' '}
                        data
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleExportFile('xlsx')}
                    className="btn-3d-emerald py-2.5 px-3 font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Ekspor Excel (.xlsx)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportFile('csv')}
                    className="btn-3d-primary py-2.5 px-3 font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Ekspor CSV (.csv)</span>
                  </button>
                </div>
              </div>

              {/* Card 3: Download Blank Templates */}
              <div className="space-y-3">
                <label className="block font-extrabold text-[var(--theme-text-primary)] dark:text-white uppercase tracking-wider text-[11px]">
                  3. Unduh Template Blank:
                </label>
                <div className="space-y-2.5 p-4 rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29]">
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                    Unduh file spreadsheet template kosong berheader resmi untuk diisi secara offline sebelum diimpor kembali:
                  </p>

                  <button
                    type="button"
                    onClick={() => handleDownloadBlankTemplate('master_46')}
                    className="btn-3d-lilac w-full text-left p-2.5 rounded-xl flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <FileDown className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                      <div>
                        <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Template Import Whitelist WO</div>
                        <div className="text-[10px] text-[var(--theme-text-muted)]">22 Kolom Whitelist resmi MoraJaws</div>
                      </div>
                    </div>
                    <Download className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadBlankTemplate('korlap')}
                    className="btn-3d-lilac w-full text-left p-2.5 rounded-xl flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <FileDown className="w-4 h-4 text-amber-600" />
                      <div>
                        <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Template WO Korlap</div>
                        <div className="text-[10px] text-[var(--theme-text-muted)]">Untuk bulk assign Leader / Korlap</div>
                      </div>
                    </div>
                    <Download className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadBlankTemplate('teknisi')}
                    className="btn-3d-lilac w-full text-left p-2.5 rounded-xl flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <FileDown className="w-4 h-4 text-emerald-600" />
                      <div>
                        <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">Template Assigned Teknisi</div>
                        <div className="text-[10px] text-[var(--theme-text-muted)]">Untuk bulk assign teknisi di lapangan</div>
                      </div>
                    </div>
                    <Download className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 2 — PROSES & HASIL IMPORT                              */}
      {/* ============================================================ */}
      {showProcessResultModal && (() => {
        const isProcessingActive =
          isExecutingImport ||
          isJobRunnerActive ||
          (activeImportJob != null &&
            (activeImportJob.status === 'staging' ||
              activeImportJob.status === 'queued' ||
              activeImportJob.status === 'processing'));
        const jobMode: ImportMode = activeImportJob?.importMode || importMode;
        const jobSucceededCount =
          jobMode === 'update'
            ? activeImportJob?.updatedRows || activeImportJob?.successfulRows || 0
            : activeImportJob?.successfulRows || 0;
        const totalFailedCombined =
          (activeImportJob?.failedRows || 0) + unimportedLocalErrorRows.length;
        const hasAnyError =
          totalFailedCombined > 0 || (activeImportJob?.duplicateRows || 0) > 0;
        const progressPct = Math.min(100, Math.max(0, activeImportJob?.progressPercent || (isProcessingActive ? 5 : 100)));

        return (
          <ResponsiveModal
            isOpen={showProcessResultModal}
            onClose={handleCloseProcessResultModal}
            closeOnBackdropClick={!isProcessingActive}
            size="lg"
            mobileVariant="sheet"
            zIndexClass="z-70"
            icon={
              isProcessingActive ? (
                <Loader2 className="w-5 h-5 animate-spin text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
              ) : activeImportJob?.status === 'failed' ? (
                <AlertCircle className="w-5 h-5 text-[#BA1A1A]" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              )
            }
            title={
              isProcessingActive
                ? `Memproses ${jobMode === 'update' ? 'Update WO' : 'Import WO Baru'}...`
                : activeImportJob?.status === 'cancelled'
                ? 'Proses Import Dibatalkan'
                : activeImportJob?.status === 'failed'
                ? 'Import Gagal Diproses'
                : `Hasil ${jobMode === 'update' ? 'Update WO' : 'Import WO Baru'}`
            }
            subtitle={activeImportJob?.sourceFile || sourceFileName}
            footer={
              <div className="w-full flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {!isProcessingActive && activeImportJob && (activeImportJob.failedRows + activeImportJob.duplicateRows > 0) && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadJobErrorsCsv(activeImportJob.id)}
                      className="btn-3d-lilac min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Error CSV</span>
                    </button>
                  )}

                  {!isProcessingActive && activeImportJob && hasAnyError && (
                    <button
                      type="button"
                      onClick={() => void handleOpenJobErrorsModal()}
                      className="btn-3d-lilac min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileWarning className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
                      <span>Detail Error</span>
                    </button>
                  )}

                  {!isProcessingActive &&
                    activeImportJob &&
                    (activeImportJob.failedRows > 0 ||
                      activeImportJob.canRetry ||
                      activeImportJob.hasFailedBatches ||
                      unimportedLocalErrorRows.length > 0) && (
                      <button
                        type="button"
                        disabled={isPreparingRepair}
                        onClick={() => void handleRepairAndReimportFailed()}
                        className="btn-3d-crimson min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        <span>Perbaiki &amp; Ulangi</span>
                      </button>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  {isProcessingActive && activeImportJob?.canCancel && (
                    <button
                      type="button"
                      onClick={() => void handleCancelActiveJob(activeImportJob.id)}
                      className="btn-3d-crimson min-h-[38px] px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Batalkan Aman
                    </button>
                  )}

                  {!isProcessingActive && activeImportJob && jobSucceededCount > 0 && (
                    <button
                      type="button"
                      disabled={isOpeningBatchWo}
                      onClick={() => void handleViewImportedBatchWo()}
                      className="btn-3d-emerald min-h-[38px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isOpeningBatchWo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                      )}
                      <span>Lihat WO Berhasil Diimport</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isProcessingActive}
                    onClick={handleCloseProcessResultModal}
                    className="btn-3d-primary min-h-[38px] px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {isProcessingActive ? 'Sedang Memproses...' : 'Tutup'}
                  </button>
                </div>
              </div>
            }
          >
            <div className="space-y-4 text-xs">
              {isProcessingActive ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-[var(--theme-text-primary)] dark:text-white">
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                        <span>{importPhaseLabel || 'Memproses staging dan batch import...'}</span>
                      </div>
                      <span className="font-mono font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] tabular-nums">
                        {progressPct.toFixed(0)}%
                      </span>
                    </div>

                    <div className="w-full h-3 rounded-full bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78] overflow-hidden">
                      <div
                        className="h-full transition-all duration-300 rounded-full bg-gradient-to-r from-[var(--theme-primary-deep)] via-[var(--theme-primary)] to-[#2E7D8B]"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--theme-text-secondary)] dark:text-[#CABDE8] tabular-nums">
                      <span>
                        Baris diproses: <strong>{(activeImportJob?.processedRows || 0).toLocaleString('id-ID')}</strong> /{' '}
                        {(activeImportJob?.totalRows || validationSummary.valid).toLocaleString('id-ID')}
                      </span>
                      {activeImportJob && (
                        <span>
                          Batch {activeImportJob.completedBatches}/{activeImportJob.totalBatches} •{' '}
                          {activeImportJob.status.toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ) : activeImportJob ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                      <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Total Diproses</div>
                      <div className="font-mono text-lg font-extrabold tabular-nums text-[var(--theme-text-primary)] dark:text-white">
                        {activeImportJob.totalRows.toLocaleString('id-ID')}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800">
                      <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                        {jobMode === 'update' ? 'Berhasil Diperbarui' : 'Berhasil Dibuat'}
                      </div>
                      <div className="font-mono text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {jobSucceededCount.toLocaleString('id-ID')}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-[var(--theme-primary-soft)]/70 dark:bg-purple-950/35 border border-[var(--theme-primary-border)] dark:border-purple-800">
                      <div className="text-[10px] font-bold uppercase text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">Duplikat / Dilewati</div>
                      <div className="font-mono text-lg font-extrabold tabular-nums text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                        {activeImportJob.duplicateRows.toLocaleString('id-ID')}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800">
                      <div className="text-[10px] font-bold uppercase text-[#BA1A1A] dark:text-rose-300">Gagal / Tidak Ditemukan</div>
                      <div className="font-mono text-lg font-extrabold tabular-nums text-[#BA1A1A] dark:text-rose-300">
                        {totalFailedCombined.toLocaleString('id-ID')}
                      </div>
                    </div>
                  </div>

                  {activeImportJob.errorSummary && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-[#BA1A1A] dark:text-rose-200">
                      <strong>Ringkasan Error:</strong> {activeImportJob.errorSummary}
                    </div>
                  )}

                  {(jobErrorRows.length > 0 || unimportedLocalErrorRows.length > 0) && (
                    <div className="border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2 bg-[var(--theme-bg)] dark:bg-[#160d29] border-b border-[var(--theme-border)] dark:border-[#3b1d78] font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center justify-between gap-2">
                        <span>Daftar Error / Baris Dilewati</span>
                        <button
                          type="button"
                          onClick={handleBackToWoDatabase}
                          className="text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] hover:underline cursor-pointer"
                        >
                          Ke Database WO
                        </button>
                      </div>
                      <div className="max-h-48 overflow-y-auto divide-y divide-[var(--theme-border)] dark:divide-[#3b1d78]">
                        {jobErrorRows.slice(0, 8).map(err => (
                          <div key={err.id} className="px-3.5 py-2 bg-white/70 dark:bg-[#1e1238]/60 flex items-start justify-between gap-3 text-[11px]">
                            <div>
                              <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white">
                                Baris #{err.rowNumber} · {err.woNumber || '-'}
                              </span>
                              <div className="text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">{err.errorMessage}</div>
                            </div>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300 shrink-0">
                              {err.errorCode}
                            </span>
                          </div>
                        ))}
                        {unimportedLocalErrorRows.slice(0, 8).map(r => (
                          <div key={`res-loc-${r.rowIndex}`} className="px-3.5 py-2 bg-amber-50/40 dark:bg-amber-950/20 flex items-start justify-between gap-3 text-[11px]">
                            <div>
                              <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white">
                                Baris #{r.rowIndex + 1} · {r.mapped?.woNumber || '-'}
                              </span>
                              <div className="text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                                {(r.validationErrors || []).join(' | ')}
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 shrink-0">
                              {r.statusType || 'INVALID'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </ResponsiveModal>
        );
      })()}

      {/* Modal 2: Lihat Data Gagal / Error */}
      {showJobErrorsModal && activeImportJob && (
        <ResponsiveModal
          isOpen={showJobErrorsModal}
          onClose={() => setShowJobErrorsModal(false)}
          title="Daftar Data Gagal & Duplikat"
          subtitle={`${activeImportJob.sourceFile} • ${activeImportJob.failedRows} gagal, ${activeImportJob.duplicateRows} duplikat`}
          size="xl"
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <div className="flex flex-wrap items-center gap-2">
                {activeImportJob.failedRows + activeImportJob.duplicateRows > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadJobErrorsCsv(activeImportJob.id)}
                    className="btn-3d-lilac min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Error CSV</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadJobErrorsXlsx}
                  className="btn-3d-lilac min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Error XLSX</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(activeImportJob.failedRows > 0 ||
                  activeImportJob.canRetry ||
                  activeImportJob.hasFailedBatches ||
                  unimportedLocalErrorRows.length > 0) && (
                  <button
                    type="button"
                    disabled={isPreparingRepair}
                    onClick={() => void handleRepairAndReimportFailed()}
                    className="btn-3d-crimson min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Perbaiki dan Import Ulang</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowJobErrorsModal(false)}
                  className="btn-3d-primary min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            {isLoadingJobErrors ? (
              <div className="py-10 flex items-center justify-center gap-2 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-semibold">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Memuat catatan error dari backend...</span>
              </div>
            ) : jobErrorRows.length === 0 && unimportedLocalErrorRows.length === 0 ? (
              <div className="p-6 text-center rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                Tidak ada rincian baris gagal atau duplikat yang tersimpan pada batch ini.
              </div>
            ) : (
              <div className="border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[var(--theme-bg)] dark:bg-[#160d29] border-b border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 font-bold">Baris</th>
                        <th className="px-3 py-2 font-bold">WO Number</th>
                        <th className="px-3 py-2 font-bold">Kode</th>
                        <th className="px-3 py-2 font-bold">Alasan Gagal / Catatan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#3b1d78]">
                      {jobErrorRows.map(err => (
                        <tr key={err.id} className="bg-white/80 dark:bg-[#1e1238]/60">
                          <td className="px-3 py-2 font-mono text-[var(--theme-text-secondary)] dark:text-[#CABDE8] whitespace-nowrap">
                            #{err.rowNumber}{err.batchNumber ? ` (B${err.batchNumber})` : ''}
                          </td>
                          <td className="px-3 py-2 font-mono font-bold text-[var(--theme-text-primary)] dark:text-white whitespace-nowrap">
                            {err.woNumber || '-'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                err.errorCode === 'WO_DUPLICATE'
                                  ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-[#DAB9FF]'
                                  : 'bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300'
                              }`}
                            >
                              {err.errorCode}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[var(--theme-text-primary)] dark:text-[#E9D5FF]">{err.errorMessage}</td>
                        </tr>
                      ))}
                      {unimportedLocalErrorRows.map(r => (
                        <tr key={`local-err-${r.rowIndex}`} className="bg-amber-50/40 dark:bg-amber-950/20">
                          <td className="px-3 py-2 font-mono text-[var(--theme-text-secondary)] dark:text-[#CABDE8] whitespace-nowrap">
                            #{r.rowIndex + 1} (Lokal)
                          </td>
                          <td className="px-3 py-2 font-mono font-bold text-[var(--theme-text-primary)] dark:text-white whitespace-nowrap">
                            {r.mapped?.woNumber || '-'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              {r.statusType || 'INVALID'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[var(--theme-text-primary)] dark:text-[#E9D5FF]">
                            {(r.validationErrors || []).join(' | ') || 'Format kolom wajib tidak valid'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </ResponsiveModal>
      )}
    </div>
  );
};
