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
  ImportJobSummary,
  ImportHistoryRecord,
  ImportRowErrorRecord,
  ImportMergePreviewSummary
} from '../../types/index.ts';
import { MASTER_CANONICAL_FIELDS, isValidWoNumber } from '../../services/woFieldMappingEngine';
import { ALLOWED_IMPORT_WHITELIST } from '../../services/importWhitelistCore';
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
  listImportHistory,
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
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Eye,
  ArrowLeft,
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

const REQUIRED_FIELD_PILLS = [
  'WO Number',
  'Customer ID',
  'Nama Pelanggan',
  'Alamat',
  'Area/Cluster',
  'Tanggal Appointment',
  'FDT / FAT',
  'Kontraktor'
];

export const TextToTableImporter: React.FC<TextToTableImporterProps> = ({ onImportSuccess }) => {
  const { isCompactUI } = useResponsiveViewport();
  const {
    headerMappings,
    tickets,
    auditLogs,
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

  const [isPullingFromSheets, setIsPullingFromSheets] = useState(false);
  const [rawText, setRawText] = useState('');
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
  const [showTextEditor, setShowTextEditor] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [sourceFileName, setSourceFileName] = useState('Belum ada berkas');
  const [sourceFormatDetected, setSourceFormatDetected] = useState<string>('xlsx');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isExecutingImport, setIsExecutingImport] = useState(false);
  const [contractorEnrollNotice, setContractorEnrollNotice] = useState<string | null>(null);
  const [batchSize, setBatchSize] = useState<number>(500);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const [previewPageSize] = useState<number>(50);
  const [activeImportJob, setActiveImportJob] = useState<ImportJobSummary | null>(null);
  const [importPhaseLabel, setImportPhaseLabel] = useState<string>('');
  const [recentImportJobs, setRecentImportJobs] = useState<ImportJobSummary[]>([]);
  const [importHistoryRecords, setImportHistoryRecords] = useState<ImportHistoryRecord[]>([]);
  const [isJobRunnerActive, setIsJobRunnerActive] = useState<boolean>(false);
  const [showJobResultModal, setShowJobResultModal] = useState<boolean>(false);
  const [showJobErrorsModal, setShowJobErrorsModal] = useState<boolean>(false);
  const [jobErrorRows, setJobErrorRows] = useState<ImportRowErrorRecord[]>([]);
  const [isLoadingJobErrors, setIsLoadingJobErrors] = useState<boolean>(false);
  const [isOpeningBatchWo, setIsOpeningBatchWo] = useState<boolean>(false);
  const [isPreparingRepair, setIsPreparingRepair] = useState<boolean>(false);
  const [unimportedLocalErrorRows, setUnimportedLocalErrorRows] = useState<ParsedRowData[]>([]);
  const [mergePreview, setMergePreview] = useState<ImportMergePreviewSummary | null>(null);
  const [isLoadingMergePreview, setIsLoadingMergePreview] = useState<boolean>(false);
  const [showIgnoredHeadersDetail, setShowIgnoredHeadersDetail] = useState<boolean>(false);
  const jobAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const batchConfirmSectionRef = useRef<HTMLDivElement>(null);
  const postImportPanelRef = useRef<HTMLDivElement>(null);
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
  const [duplicatePolicy, setDuplicatePolicy] = useState<'skip' | 'update_allowed'>('skip');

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
      return { total: 0, valid: 0, duplicate: 0, error: 0, validPct: '0.0' };
    }
    const rows = parseResult.parsedRows;
    const total = parseResult.totalDetected || rows.length;
    const valid = rows.filter(r => r.isValid && !r.isDuplicate).length;
    const duplicate = rows.filter(r => r.isDuplicate || r.statusType === 'WO DUPLIKAT').length;
    const error = rows.filter(r => !r.isValid && !r.isDuplicate && r.statusType !== 'WO DUPLIKAT').length;
    const validPct = total > 0 ? ((valid / total) * 100).toFixed(1) : '0.0';
    return { total, valid, duplicate, error, validPct };
  }, [parseResult]);

  // Read-only backend customer-merge preview (zero DB writes)
  useEffect(() => {
    if (!parseResult || parseResult.parsedRows.length === 0) {
      setMergePreview(parseResult?.mergePreview ?? null);
      setIsLoadingMergePreview(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoadingMergePreview(true);
      try {
        const previewRows = parseResult.parsedRows.slice(0, 2000).map(r => ({
          rowNumber: r.rowIndex + 1,
          woNumber: r.mapped.woNumber || '',
          idCustomer: r.mapped.idCustomer || r.mapped.customerId || '',
          mapped: r.mapped,
          isValid: r.isValid,
          isDuplicate: r.isDuplicate
        }));
        const ignored = parseResult.ignoredHeaders || parseResult.unrecognizedHeaders || [];
        const preview = await previewEnterpriseImport({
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
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [parseResult]);

  // Real Recent Import History merged from DB import_history, tickets, and auditLogs
  const recentImportBatches = useMemo(() => {
    const batchMap = new Map<
      string,
      { key: string; label: string; timeLabel: string; sortTs: number; performer: string; count: number; statusLabel: string }
    >();

    importHistoryRecords.forEach(h => {
      const ts = new Date(h.createdAt).getTime() || 0;
      batchMap.set(`hist_${h.jobId}`, {
        key: `hist_${h.jobId}`,
        label: h.sourceFile || h.importName || h.jobId,
        timeLabel: h.createdAt,
        sortTs: ts,
        performer: h.importedBy || 'Superadmin',
        count: h.successCount || 0,
        statusLabel:
          h.status === 'completed'
            ? 'TERSIMPAN'
            : h.status === 'cancelled'
            ? 'DIBATALKAN'
            : h.status === 'completed_with_errors'
            ? 'SELESAI (ERROR)'
            : 'GAGAL'
      });
    });

    tickets.forEach(t => {
      if (t.isArchived) return;
      if (!t.fileName && !t.importDate && !t.dateUpload) return;
      const fName = (t.fileName || `Import_${t.importDate || t.date}`).trim();
      const dKey = (t.dateUpload || t.importDate || t.date || '').slice(0, 16);
      const mapKey = `${fName}__${dKey}`;
      const ts = new Date(t.importedAt || t.createdAt || t.date || Date.now()).getTime() || 0;
      const existing = batchMap.get(mapKey);
      if (existing) {
        existing.count += 1;
        if (ts > existing.sortTs) existing.sortTs = ts;
      } else {
        batchMap.set(mapKey, {
          key: mapKey,
          label: fName,
          timeLabel: t.importedAt || t.createdAt || t.dateUpload || t.importDate || t.date,
          sortTs: ts,
          performer: t.agentId || 'Superadmin / Data',
          count: 1,
          statusLabel: 'TERSIMPAN'
        });
      }
    });

    auditLogs
      .filter(l => l.entity === 'import_batch' || String(l.action || '').toUpperCase().includes('IMPORT'))
      .forEach(l => {
        const ts = new Date(l.timestamp).getTime() || 0;
        const mapKey = `audit_${l.id}`;
        const matchWoCount = String(l.details || '').match(/(\d+)\s*(?:WO|tiket|baris|sukses)/i);
        batchMap.set(mapKey, {
          key: mapKey,
          label: l.entityId && l.entityId !== 'bulk' ? l.entityId : l.action,
          timeLabel: l.timestamp,
          sortTs: ts,
          performer: l.performedBy || 'Operator',
          count: matchWoCount ? Number(matchWoCount[1]) : 0,
          statusLabel: 'SUKSES'
        });
      });

    return Array.from(batchMap.values())
      .sort((a, b) => b.sortTs - a.sortTs)
      .slice(0, 6);
  }, [importHistoryRecords, tickets, auditLogs]);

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

  // Unique detected ticket categories in preview
  const detectedTicketCategories: string[] = useMemo(() => {
    if (!parseResult) return [];
    const set = new Set(
      parseResult.parsedRows
        .map(r => r.mapped.ticketCategory)
        .filter((c): c is string => Boolean(c && typeof c === 'string'))
    );
    return Array.from(set).sort();
  }, [parseResult]);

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
      const [jobs, history] = await Promise.all([listImportJobs(10), listImportHistory(15)]);
      setRecentImportJobs(jobs);
      setImportHistoryRecords(history);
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
    let list = tickets.filter(t => !t.isArchived);
    if (exportContractor !== 'ALL') {
      list = list.filter(t => t.contactorName === exportContractor);
    }
    if (exportStatus !== 'ALL') {
      if (exportStatus === 'UNASSIGNED') list = list.filter(t => !t.installerName);
      else if (exportStatus === 'ASSIGNED') list = list.filter(t => Boolean(t.installerName));
      else list = list.filter(t => t.statusWOAgent === exportStatus || t.statusWOInstaller === exportStatus);
    }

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

  const existingWos = tickets.map(t => t.woNumber);

  const handleParse = (textToParse?: string, shouldScrollToConfirm = false) => {
    const text = textToParse !== undefined ? textToParse : rawText;
    if (!text.trim()) {
      showToast('Masukkan data teks/tabel atau unggah file Excel/CSV/JSON terlebih dahulu.', 'warning', 'Data Kosong');
      return;
    }
    const fmt = detectImportFormat(text, sourceFileName !== 'Belum ada berkas' ? sourceFileName : undefined);
    setSourceFormatDetected(fmt);
    const result = parseWorkOrderText(text, {
      customMappings: headerMappings,
      existingWoNumbers: existingWos,
      contractors,
      coverageAreas
    });
    setParseResult(result);
    setImportReport(null);
    setUnimportedLocalErrorRows([]);
    setStatusFilter('ALL');
    setPreviewPage(1);
    if (shouldScrollToConfirm) {
      setTimeout(() => {
        batchConfirmSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 90);
    }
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
          const result = parseWorkOrderFile(buffer, {
            customMappings: headerMappings,
            existingWoNumbers: existingWos,
            contractors,
            coverageAreas
          });
          setParseResult(result);
          setImportReport(null);
          setUnimportedLocalErrorRows([]);
          showToast(`Berkas "${file.name}" terbaca (${result.parsedRows.length} baris).`, 'success', 'Berkas Diparsing');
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
          handleParse(text);
          showToast(`Berkas "${file.name}" berhasil dibaca.`, 'success', 'Berkas Diparsing');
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
    setImportReport(null);
    setUnimportedLocalErrorRows([]);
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
    setShowConfirmModal(false);
  };

  const handleDeleteRow = (rowIndex: number) => {
    if (!parseResult) return;
    const updatedRows = parseResult.parsedRows.filter(r => r.rowIndex !== rowIndex);
    const validCount = updatedRows.filter(r => r.isValid).length;
    const problematicCount = updatedRows.length - validCount;
    setParseResult({
      ...parseResult,
      totalDetected: updatedRows.length,
      validCount,
      problematicCount,
      duplicateCount: updatedRows.filter(r => r.isDuplicate).length,
      parsedRows: updatedRows
    });
  };

  const handleStartEditRow = (row: ParsedRowData) => {
    setEditingRowIndex(row.rowIndex);
    setEditingRowData({ ...(row.mapped as any) });
  };

  const handleSaveEditRow = (rowIndex: number) => {
    if (!parseResult) return;
    const updatedRows = parseResult.parsedRows.map(r => {
      if (r.rowIndex !== rowIndex) return r;
      const updatedMapped = { ...r.mapped, ...editingRowData };
      const woVal = (updatedMapped.woNumber || '').trim().toUpperCase();
      const isDup = existingWos.includes(woVal);

      const emptyCols: string[] = [];
      const formatErrs: string[] = [];
      const probCols: string[] = [];

      const custId = (updatedMapped.idCustomer || updatedMapped.customerId || '').trim();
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

      if (!(updatedMapped.streetName || '').trim()) {
        emptyCols.push('Street Name');
        probCols.push('Street Name');
      }

      if (!(updatedMapped.clusterName || '').trim()) {
        emptyCols.push('Cluster Name');
        probCols.push('Cluster Name');
      }

      if (!(updatedMapped.fatCode || updatedMapped.fat || '').trim()) {
        emptyCols.push('FAT');
        probCols.push('FAT');
      }

      if (!(updatedMapped.fdtCode || updatedMapped.fdt || '').trim()) {
        emptyCols.push('FDT');
        probCols.push('FDT');
      }

      const phone = (updatedMapped.customerPhone || updatedMapped.customerContact1 || '').trim().replace(/\D/g, '');
      if (!phone) {
        emptyCols.push('Customer Phone');
        probCols.push('Customer Phone');
      } else if (phone.length < 8) {
        formatErrs.push('Customer Phone tidak valid (minimal 8 digit)');
        probCols.push('Customer Phone');
      }

      if (!(updatedMapped.contactorName || updatedMapped.contractorName || '').trim()) {
        emptyCols.push('Contractor Name');
        probCols.push('Contractor Name');
      }

      if (!(updatedMapped.area || '').trim()) {
        emptyCols.push('Area');
        probCols.push('Area');
      }

      const dateVal = (updatedMapped.appointmentDate || '').trim();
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
        }
      }

      let statusType: 'VALID' | 'DATA KOSONG' | 'HEADER TIDAK DITEMUKAN' | 'FORMAT TIDAK VALID' | 'WO DUPLIKAT';
      const validationErrors: string[] = [];

      if (isDup) {
        statusType = 'WO DUPLIKAT';
        validationErrors.push(`Nomor WO ${woVal} sudah terdaftar di database Supabase PostgreSQL`);
      } else if (emptyCols.length > 0) {
        statusType = 'DATA KOSONG';
        validationErrors.push(`Kolom wajib kosong: ${emptyCols.join(', ')}`);
      } else if (formatErrs.length > 0) {
        statusType = 'FORMAT TIDAK VALID';
        validationErrors.push(...formatErrs);
      } else {
        statusType = 'VALID';
      }

      const isValid = statusType === 'VALID' && !isDup;

      return {
        ...r,
        mapped: updatedMapped,
        isValid,
        statusType,
        problematicColumns: probCols,
        isDuplicate: isDup,
        validationErrors
      };
    });

    setParseResult({
      ...parseResult,
      validCount: updatedRows.filter(r => r.isValid && !r.isDuplicate).length,
      problematicCount: updatedRows.filter(r => !r.isValid).length,
      duplicateCount: updatedRows.filter(r => r.isDuplicate).length,
      parsedRows: updatedRows
    });
    setEditingRowIndex(null);
  };

  const finalizeImportJobOutcome = async (job: ImportJobSummary, enrolledNewCount = 0) => {
    setActiveImportJob(job);
    saveLastImportJobId(currentUser.id, job.id);
    syncImportJobIdToUrl(job.id);
    setImportReport({
      imported: job.successfulRows,
      duplicates: job.duplicateRows,
      failed: job.failedRows,
      error: job.errorSummary || undefined,
      enrolledContractors: enrolledNewCount,
      newContractors: enrolledNewCount
    });

    await refreshImportMonitorState();

    if (job.successfulRows > 0 || (job.updatedRows || 0) > 0) {
      await Promise.all([
        refreshActiveTickets().catch(() => {}),
        refreshKpiSummary({ silent: true }).catch(() => {})
      ]);
    }

    if (job.status === 'cancelled') {
      showToast(
        `Job impor dibatalkan aman (${job.successfulRows} WO yang sudah diproses tetap tersimpan).`,
        'warning',
        'Import Dibatalkan'
      );
      return;
    }

    if (job.status === 'failed' && job.successfulRows === 0) {
      showToast(
        job.errorSummary || 'Gagal memproses batch impor ke database. Periksa Data Gagal atau coba ulang.',
        'error',
        'Import Gagal'
      );
      return;
    }

    if (job.status === 'completed_with_errors' || job.failedRows > 0) {
      showToast(
        `${job.successfulRows} WO berhasil tersimpan, ${job.duplicateRows} duplikat dilewati, ${job.failedRows} gagal. Gunakan menu aksi di panel Hasil Import.`,
        'warning',
        'Import Selesai dengan Catatan'
      );
      setParseResult(null);
      setRawText('');
      window.setTimeout(() => {
        postImportPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 120);
      return;
    }

    showToast(
      `${job.successfulRows} Work Order terkonfirmasi tersimpan permanen di database.${job.duplicateRows > 0 ? ` (${job.duplicateRows} duplikat diabaikan)` : ''}`,
      'success',
      'Batch Import Selesai'
    );
    setParseResult(null);
    setRawText('');
    window.setTimeout(() => {
      postImportPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 120);
  };

  const handleExecuteImport = async () => {
    if (!parseResult || parseResult.parsedRows.length === 0) return;

    if (parseResult.headerCheckPassed === false) {
      showToast(
        `Proses import dihentikan: Header wajib tidak ditemukan (${parseResult.missingMandatoryHeaders?.join(', ')}).`,
        'error',
        'Header Wajib Tidak Ditemukan'
      );
      return;
    }

    const rowsToImport = parseResult.parsedRows.filter(r => r.isValid && !r.isDuplicate);
    const localInvalidRows = parseResult.parsedRows.filter(r => !r.isValid && !r.isDuplicate);
    setUnimportedLocalErrorRows(localInvalidRows);

    if (rowsToImport.length === 0) {
      showToast(
        'Tidak ada baris data valid yang siap diimpor. Semua baris ditolak karena data kosong, format tidak valid, atau nomor WO duplikat.',
        'warning',
        'Tidak Ada Data Valid'
      );
      return;
    }

    let enrolledNewCount = 0;
    if (autoRegisterNewContractors) {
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
    setShowConfirmModal(false);

    try {
      const stagedPayload = rowsToImport.map((r, idx) => ({
        rowNumber: idx + 1,
        raw: r.raw,
        mapped: {
          ...r.mapped,
          fileName: sourceFileName
        }
      }));

      const finalJob = await executeEnterpriseAsyncImport({
        importName: sourceFileName,
        sourceFile: sourceFileName,
        sourceFormat: sourceFormatDetected,
        templateType: templateSignature,
        duplicatePolicy,
        autoRegisterContractors: autoRegisterNewContractors,
        batchSize,
        rows: stagedPayload,
        validationMode: templateSignature === 'ASSIGNED_TEKNISI' ? 'standard' : 'strict',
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
    setShowJobResultModal(true);
    try {
      const fresh = await getImportJobDetail(activeImportJob.id);
      setActiveImportJob(fresh);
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
      setShowJobResultModal(false);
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
        existingWoNumbers: tickets.map(t => t.woNumber),
        contractors,
        coverageAreas
      });

      if (repaired.rehydratedCount === 0) {
        if (activeImportJob.canRetry || activeImportJob.hasFailedBatches) {
          setShowJobErrorsModal(false);
          setShowJobResultModal(false);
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

      setParseResult(repaired.parseResult);
      setSourceFileName(`Perbaikan_${activeImportJob.sourceFile || 'Import.xlsx'}`);
      setDuplicatePolicy('skip');
      setStatusFilter(repaired.parseResult.problematicCount > 0 ? 'ERROR' : 'ALL');
      setPreviewPage(1);
      setShowJobErrorsModal(false);
      setShowJobResultModal(false);
      showToast(
        `${repaired.rehydratedCount} baris gagal dimuat ke tabel preview perbaikan. Baris yang sudah berhasil tidak akan diimpor ulang.`,
        'info',
        'Siap Diperbaiki & Import Ulang'
      );
      window.setTimeout(() => {
        batchConfirmSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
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
      {/* TAB 1: IMPORT WORK ORDER (STITCH SCREENSHOT 2 LAYOUT)        */}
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

          {/* Top Header Card */}
          <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="space-y-2 min-w-0 flex-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:border-transparent dark:bg-gradient-to-b dark:from-[#6b103b] dark:to-[#480123] dark:text-white dark:shadow-[0_2px_0_#260112] whitespace-nowrap">
                    SUPERADMIN ONLY
                  </span>
                  <span className="font-mono text-[11px] font-bold tracking-wider uppercase text-[var(--theme-text-secondary)] dark:text-[#CABDE8] truncate">
                    {sourceFileName !== 'Belum ada berkas' ? `${sourceFileName} • ` : ''}
                    {parseResult ? 'STAGING VALIDATION' : 'WOFIELD MAPPING ENGINE'}
                  </span>
                </div>

                <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
                  Import Data Work Order (WO)
                </h2>

                <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] max-w-2xl leading-relaxed">
                  Unggah berkas CSV/Excel, sinkronisasi Google Sheets, atau gunakan Text-to-Table deterministik untuk validasi massal sebelum masuk ke antrean dispatch FTTH.
                </p>
              </div>

              {/* 4 Action Buttons matching Stitch Screenshot 2 */}
              <div className="flex flex-wrap items-center gap-2.5 shrink-0 lg:max-w-[420px] lg:justify-end">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-3d-primary min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>+ Upload File CSV / Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncFromGoogleSheetsNow}
                  disabled={isPullingFromSheets}
                  className="btn-3d-primary min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  title={
                    googleSheetsConfig.spreadsheetId
                      ? `Tarik data terkini dari Google Sheet: ${googleSheetsConfig.sheetName}`
                      : 'Lihat status integrasi Google Sheets'
                  }
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isPullingFromSheets ? 'animate-spin' : ''}`} />
                  <span>{isPullingFromSheets ? 'Menyinkronkan...' : 'Sync Google Sheets'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadBlankTemplate('master_46')}
                  className="btn-3d-lilac min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Template</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetWorkspace}
                  className="btn-3d-lilac min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {/* MoraJaws Catalog Utility Strip */}
            <div className="pt-3 border-t border-[var(--theme-border)] dark:border-[#3b1d78] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMappingCatalog(!showMappingCatalog)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                    showMappingCatalog ? 'tactile-chip-active' : 'tactile-chip text-[var(--theme-text-secondary)] dark:text-[#E9D5FF]'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Katalog {ALLOWED_IMPORT_WHITELIST.length} Kolom Whitelist</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowTextEditor(!showTextEditor)}
                className="btn-3d-lilac px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Mode Paste Text-to-Table</span>
                {showTextEditor || rawText ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Drag-and-Drop Dropzone Well */}
          <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-4">
            <div
              onDragOver={e => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDropFile}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 flex flex-col items-center justify-center text-center transition-all cursor-pointer ${
                isDragOver
                  ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)] dark:bg-[#2a154b] scale-[0.998]'
                  : 'border-[var(--theme-primary-border)] dark:border-[#4b386b] bg-[var(--theme-bg)] dark:bg-[#160d29] hover:border-[var(--theme-primary)] dark:hover:border-[#7135B5]'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#261942] border border-[var(--theme-border)] dark:border-[#4b386b] shadow-[0_3px_0_#D2DAEA] dark:shadow-[0_3px_0_#160d29] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center mb-3">
                <Upload className="w-5 h-5" />
              </div>

              <h3 className="font-display text-sm sm:text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                Tarik &amp; Lepas Berkas CSV atau Excel (.xlsx) di Sini
              </h3>

              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-1">
                Berkas aktif saat ini:{' '}
                <strong className="font-mono text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{sourceFileName}</strong>
                {parseResult && (
                  <span className="ml-1 font-mono tabular-nums">
                    ({validationSummary.total} baris terdeteksi)
                  </span>
                )}
              </p>

              {/* Canonical Required Field Pills */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 mt-4">
                {REQUIRED_FIELD_PILLS.map(fieldLabel => (
                  <span
                    key={fieldLabel}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] shadow-[0_1.5px_0_var(--theme-border)] dark:shadow-none"
                  >
                    {fieldLabel}
                  </span>
                ))}
              </div>
            </div>

            {/* Integrated Text-to-Table Editor (auto-open when text loaded or toggled) */}
            {(showTextEditor || Boolean(rawText.trim())) && (
              <div className="pt-2 space-y-2.5 animate-in fade-in duration-150">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-1.5">
                    <ClipboardPaste className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                    <span>Editor Text-to-Table (Paste dari Excel / Pipe-Separated)</span>
                  </span>
                  <span className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                    Customer ID wajib 7 digit (^[0-9]&#123;7&#125;$)
                  </span>
                </div>

                <textarea
                  rows={5}
                  placeholder="|WO Number|Customer Name|ID Customer|Customer Phone|Area|Cluster Name|Contactor Name|Slot Time|Ticket Category|&#10;|WO20267399330|Haji Sulaiman|7399330|081299883344|Jakarta Selatan|Grand Melati Residence|PT Mitra Jaringan Solusi|09:00 - 11:00 WIB|New Installation FTTH|"
                  value={rawText}
                  onChange={e => {
                    setRawText(e.target.value);
                    setSourceFileName('Text_Input.txt');
                  }}
                  className="tactile-debossed-input w-full p-3 font-mono text-xs bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl text-[var(--theme-text-primary)] dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[var(--theme-primary)]/30 dark:focus:ring-[#7135B5]/30"
                />

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {rawText && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText('');
                        setParseResult(null);
                        setSourceFileName('Belum ada berkas');
                      }}
                      className="btn-3d-lilac px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Kosongkan Teks
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleParse(undefined, true)}
                    disabled={!rawText.trim()}
                    className="btn-3d-primary px-4 py-2 disabled:opacity-40 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>1. Periksa Data</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Post-Import Result Summary & 5-Action Workflow Card */}
          {activeImportJob && (
            <div
              ref={postImportPanelRef}
              data-testid="post-import-action-panel"
              className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-4 border-2 border-[var(--theme-primary-border)] dark:border-[#5b35b1]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                        activeImportJob.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700'
                          : activeImportJob.status === 'completed_with_errors'
                          ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700'
                          : activeImportJob.status === 'failed' || activeImportJob.status === 'cancelled'
                          ? 'bg-rose-100 text-[#BA1A1A] border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700'
                          : 'bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border-[var(--theme-primary-border)] dark:bg-purple-950/70 dark:text-[#DAB9FF] dark:border-purple-700'
                      }`}
                    >
                      {activeImportJob.status === 'completed'
                        ? 'IMPORT SELESAI'
                        : activeImportJob.status === 'completed_with_errors'
                        ? 'SELESAI DENGAN DATA GAGAL'
                        : activeImportJob.status === 'failed'
                        ? 'IMPORT GAGAL'
                        : activeImportJob.status === 'cancelled'
                        ? 'DIBATALKAN'
                        : 'SEDANG MEMPROSES'}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      {activeImportJob.id}
                    </span>
                  </div>
                  <h3 className="font-display text-sm sm:text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white truncate">
                    Ringkasan Hasil Import: {activeImportJob.sourceFile}
                  </h3>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                    Status terverifikasi langsung dari backend database · Template {activeImportJob.templateType}
                  </p>
                </div>
              </div>

              {/* Real Backend Counts Only */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                  <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Total Diproses</div>
                  <div className="font-mono text-lg font-extrabold tabular-nums text-[var(--theme-text-primary)] dark:text-white">
                    {activeImportJob.totalRows.toLocaleString('id-ID')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                  <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">WO Baru Tersimpan</div>
                  <div className="font-mono text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {activeImportJob.successfulRows.toLocaleString('id-ID')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
                  <div className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">WO Diperbarui</div>
                  <div className="font-mono text-lg font-extrabold tabular-nums text-sky-700 dark:text-sky-300">
                    {(activeImportJob.updatedRows || 0).toLocaleString('id-ID')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--theme-primary-soft)]/80 dark:bg-purple-950/40 border border-[var(--theme-primary-border)] dark:border-purple-800">
                  <div className="text-[10px] font-bold uppercase text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">Duplikat Dilewati</div>
                  <div className="font-mono text-lg font-extrabold tabular-nums text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                    {activeImportJob.duplicateRows.toLocaleString('id-ID')}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 col-span-2 sm:col-span-1">
                  <div className="text-[10px] font-bold uppercase text-[#BA1A1A] dark:text-rose-300">Data Gagal</div>
                  <div className="font-mono text-lg font-extrabold tabular-nums text-[#BA1A1A] dark:text-rose-300">
                    {(activeImportJob.failedRows + unimportedLocalErrorRows.length).toLocaleString('id-ID')}
                  </div>
                </div>
              </div>

              {activeImportJob.errorSummary && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-[#BA1A1A] dark:text-rose-200">
                  <strong>Catatan Backend:</strong> {activeImportJob.errorSummary}
                </div>
              )}

              {/* 5 Action Buttons — Safely cleared above Mobile Bottom Nav */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleOpenJobResultModal()}
                  className="btn-3d-lilac min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span>Lihat Hasil Import</span>
                </button>

                <button
                  type="button"
                  disabled={
                    isOpeningBatchWo ||
                    activeImportJob.successfulRows + (activeImportJob.updatedRows || 0) === 0
                  }
                  onClick={() => void handleViewImportedBatchWo()}
                  className="btn-3d-emerald min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {isOpeningBatchWo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Lihat WO Berhasil Diimport</span>
                </button>

                <button
                  type="button"
                  disabled={
                    activeImportJob.failedRows === 0 &&
                    activeImportJob.duplicateRows === 0 &&
                    unimportedLocalErrorRows.length === 0
                  }
                  onClick={() => void handleOpenJobErrorsModal()}
                  className="btn-3d-lilac min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <FileWarning className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 shrink-0" />
                  <span>Lihat Data Gagal</span>
                </button>

                <button
                  type="button"
                  disabled={
                    isPreparingRepair ||
                    isJobRunnerActive ||
                    (activeImportJob.failedRows === 0 &&
                      !activeImportJob.canRetry &&
                      !activeImportJob.hasFailedBatches &&
                      unimportedLocalErrorRows.length === 0)
                  }
                  onClick={() => void handleRepairAndReimportFailed()}
                  className="btn-3d-crimson min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {isPreparingRepair ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Wrench className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Perbaiki dan Import Ulang</span>
                </button>

                <button
                  type="button"
                  onClick={handleBackToWoDatabase}
                  className="btn-3d-primary min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>Kembali ke Database WO</span>
                </button>
              </div>
            </div>
          )}

          {/* Enterprise Live Batch Monitor Panel */}
          <ImportJobMonitorPanel
            activeJob={activeImportJob}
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
              saveLastImportJobId(currentUser.id, job.id);
              syncImportJobIdToUrl(job.id);
              void handleRefreshJobDetail(job.id);
            }}
          />

          {/* 4 Validation KPI Bento Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {/* Total Baris */}
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`card-3d-lavender text-left rounded-2xl p-4 flex flex-col justify-between min-h-[116px] transition-all cursor-pointer ${
                statusFilter === 'ALL' && parseResult ? 'ring-2 ring-[var(--theme-primary)] dark:ring-[#DAB9FF]' : 'hover:border-[#94A3B8] dark:hover:border-[#a78bfa]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                  TOTAL BARIS
                </span>
                <span className="w-8 h-8 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-3xl font-extrabold tabular-nums text-[var(--theme-text-primary)] dark:text-white leading-none my-1">
                {validationSummary.total}
              </div>
              <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                {parseResult ? '100% terbaca sistem' : 'Menunggu berkas / teks'}
              </div>
            </button>

            {/* Siap Import / Valid */}
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'VALID' ? 'ALL' : 'VALID')}
              className={`card-3d-lavender text-left rounded-2xl p-4 flex flex-col justify-between min-h-[116px] transition-all cursor-pointer ${
                statusFilter === 'VALID' ? 'ring-2 ring-[#2E7D8B] dark:ring-[#DAB9FF]' : 'hover:border-[#94A3B8] dark:hover:border-[#a78bfa]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                  SIAP IMPORT / VALID
                </span>
                <span className="w-8 h-8 rounded-xl bg-[var(--theme-secondary-soft)] dark:bg-[#2e1459] text-[#2E7D8B] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-3xl font-extrabold tabular-nums text-[#2E7D8B] dark:text-[#DAB9FF] leading-none my-1">
                {validationSummary.valid}
              </div>
              <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                {validationSummary.validPct}% lolos validasi
              </div>
            </button>

            {/* Duplikat / Peringatan */}
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'DUPLICATE' ? 'ALL' : 'DUPLICATE')}
              className={`card-3d-lavender text-left rounded-2xl p-4 flex flex-col justify-between min-h-[116px] transition-all cursor-pointer ${
                statusFilter === 'DUPLICATE' ? 'ring-2 ring-[var(--theme-primary)] dark:ring-[#DAB9FF]' : 'hover:border-[#94A3B8] dark:hover:border-[#a78bfa]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                  DUPLIKAT / PERINGATAN
                </span>
                <span className="w-8 h-8 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-3xl font-extrabold tabular-nums text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] leading-none my-1">
                {validationSummary.duplicate}
              </div>
              <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                WO sudah terdaftar
              </div>
            </button>

            {/* Error Format / Kosong */}
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'ERROR' ? 'ALL' : 'ERROR')}
              className={`card-3d-lavender text-left rounded-2xl p-4 flex flex-col justify-between min-h-[116px] transition-all cursor-pointer ${
                statusFilter === 'ERROR' ? 'ring-2 ring-[#BA1A1A] dark:ring-rose-400' : 'hover:border-rose-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#BA1A1A] dark:text-rose-300">
                  ERROR FORMAT / KOSONG
                </span>
                <span className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-[#BA1A1A] dark:text-rose-300 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-4 h-4" />
                </span>
              </div>
              <div className="font-display text-3xl font-extrabold tabular-nums text-[#BA1A1A] dark:text-rose-300 leading-none my-1">
                {validationSummary.error}
              </div>
              <div className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                Perlu perbaikan kolom
              </div>
            </button>
          </div>

          {/* Katalog Master Canonical Fields */}
          {showMappingCatalog && (
            <div className="card-3d-lavender rounded-2xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[var(--theme-border)] dark:border-[#3b1d78] pb-2.5">
                <div>
                  <h4 className="font-display font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                    <Database className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                    <span>Katalog Master Canonical Field WOFieldMappingEngine ({MASTER_CANONICAL_FIELDS.length} Master Fields)</span>
                  </h4>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                    Strict Whitelist {ALLOWED_IMPORT_WHITELIST.length} kolom resmi: Jadwal, ID Pelanggan, Lokasi, Perangkat Jaringan (OLT/FDT/FAT/Homepass), Kontraktor, Area, dan Status Agen. Kolom di luar whitelist diabaikan otomatis.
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
                    key: 'dataType',
                    label: 'Tipe Data',
                    priority: 'secondary',
                    numeric: true,
                    sortable: true,
                    render: f => <span className="text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">{f.dataType}</span>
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

          {/* Import Status Banner */}
          {importReport && (
            <div
              className={`p-4 rounded-2xl text-xs flex items-center gap-3 border ${
                importReport.imported === 0 && ((importReport.failed ?? 0) > 0 || Boolean(importReport.error))
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : (importReport.failed ?? 0) > 0
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {(importReport.failed ?? 0) > 0 || (importReport.imported === 0 && Boolean(importReport.error)) ? (
                <AlertCircle
                  className={`w-5 h-5 shrink-0 ${
                    importReport.imported === 0 ? 'text-rose-600' : 'text-amber-600'
                  }`}
                />
              ) : (
                <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
              )}
              <div>
                <p className="font-display font-bold text-sm">
                  {importReport.imported === 0 && ((importReport.failed ?? 0) > 0 || Boolean(importReport.error))
                    ? 'Import Gagal Disimpan ke Database'
                    : (importReport.failed ?? 0) > 0
                    ? 'Import Parsial — Sebagian WO Gagal Disimpan'
                    : 'Proses Import Berhasil!'}
                </p>
                <p className="mt-0.5">
                  {importReport.imported > 0 && (
                    <>
                      {importReport.imported} tiket baru terkonfirmasi tersimpan di database ({importReport.distributedCount ?? 0} terdistribusi ke Leader
                      {(importReport.undistributedCount ?? 0) > 0 ? `, ${importReport.undistributedCount} Belum Terdistribusi` : ''}).
                    </>
                  )}
                  {(importReport.failed ?? 0) > 0 && (
                    <span className="block mt-1 font-semibold">
                      {importReport.failed} WO gagal disimpan dan tetap dipertahankan pada tabel preview agar dapat dicoba ulang.
                    </span>
                  )}
                  {importReport.error && (
                    <span className="block mt-1 font-medium">
                      Detail: {importReport.error}
                    </span>
                  )}
                  {importReport.enrolledContractors !== undefined && importReport.enrolledContractors > 0 && (
                    <span className="font-medium text-emerald-900 dark:text-emerald-200">
                      {' '}{importReport.enrolledContractors} kategori kontraktor ({importReport.newContractors || 0} baru) telah terdaftar di Master Data.
                    </span>
                  )}
                  {importReport.duplicates > 0 && (
                    <span className="block mt-1 text-amber-700 dark:text-amber-300 font-medium">
                      {importReport.duplicates} tiket dengan nomor WO yang sama (duplikat) otomatis ditolak demi menjaga keunikan data.
                    </span>
                  )}
                </p>
              </div>
            </div>
          )}

          {/* Parse Preview Section */}
          {parseResult && (
            <>
              <div className="card-3d-lavender rounded-2xl p-5 sm:p-6 space-y-4">
                {/* Header + 4 Status Filter Pills */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">
                  <div>
                    <h3 className="font-display text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">
                      Preview &amp; Validasi Data WO
                    </h3>
                    <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                      Periksa status setiap baris sebelum mengeksekusi penyimpanan ke database produksi.
                    </p>
                  </div>

                  {/* Status Filter Tabs: Semua / Valid / Duplikat / Error */}
                  <div className="mj-tactile-tab-bar p-1 inline-flex flex-wrap items-center gap-1 self-start lg:self-auto">
                    <button
                      type="button"
                      onClick={() => setStatusFilter('ALL')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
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
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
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
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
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
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                        statusFilter === 'ERROR'
                          ? 'btn-3d-crimson'
                          : 'text-[#BA1A1A] dark:text-rose-300 hover:bg-white/75 dark:hover:bg-[#261942]'
                      }`}
                    >
                      Error ({validationSummary.error})
                    </button>
                  </div>
                </div>

                {/* Critical Alert: Missing Mandatory Headers */}
                {(!parseResult.headerCheckPassed || (parseResult.missingMandatoryHeaders && parseResult.missingMandatoryHeaders.length > 0)) && (
                  <div className="p-4 bg-rose-50 dark:bg-rose-950/60 border-2 border-rose-400 dark:border-rose-800 rounded-xl text-rose-900 dark:text-rose-200 text-xs flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-[#BA1A1A] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h5 className="font-bold text-sm text-[#BA1A1A] dark:text-rose-300">
                        HEADER WAJIB TIDAK DITEMUKAN - PROSES IMPORT DIHENTIKAN!
                      </h5>
                      <p>
                        Setiap baris data wajib memiliki 9 kolom: <strong>Customer ID, WO Number, Street Name, Cluster Name, FAT, FDT, Customer Phone, Contractor Name, Area</strong> serta <strong>Appointment Date</strong> yang valid.
                      </p>
                      <div className="mt-2 p-2 bg-rose-100 dark:bg-rose-900/60 rounded-lg font-mono font-bold text-[#BA1A1A] dark:text-rose-200">
                        Header wajib yang bermasalah / hilang: {parseResult.missingMandatoryHeaders?.join(', ')}
                      </div>
                    </div>
                  </div>
                )}

                {/* Whitelist Ignored Headers Notification */}
                {((parseResult.ignoredHeaders && parseResult.ignoredHeaders.length > 0) || parseResult.unrecognizedHeaders.length > 0) && (() => {
                  const ignoredList = parseResult.ignoredHeaders && parseResult.ignoredHeaders.length > 0
                    ? parseResult.ignoredHeaders
                    : parseResult.unrecognizedHeaders;
                  return (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-800 dark:text-amber-300 text-xs flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0">
                        <Info className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-semibold">
                            Header di Luar Whitelist Diabaikan Otomatis ({ignoredList.length} kolom):
                          </p>
                          <p className="mt-0.5 text-[11px] opacity-90">
                            Hanya 22 kolom whitelist resmi yang diproses. Kolom tambahan tidak disimpan ke database dan tidak menghalangi import.
                          </p>
                          {showIgnoredHeadersDetail && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {ignoredList.map((h, i) => (
                                <span
                                  key={`${h}-${i}`}
                                  className="px-1.5 py-0.5 bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 rounded text-[10.5px] font-mono"
                                >
                                  {h}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowIgnoredHeadersDetail(prev => !prev)}
                        className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-[10.5px] font-bold shrink-0 cursor-pointer"
                      >
                        {showIgnoredHeadersDetail ? 'Sembunyikan' : 'Lihat Daftar'}
                      </button>
                    </div>
                  );
                })()}

                {/* Server Read-Only Customer Merge Preview Strip */}
                {(isLoadingMergePreview || mergePreview) && (
                  <div className="p-3.5 rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                        <Database className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                        <span>Pratinjau Merge Berbasis ID Customer (Non-Destruktif)</span>
                      </div>
                      {isLoadingMergePreview && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Menganalisis record aktif...</span>
                        </span>
                      )}
                    </div>
                    {mergePreview && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                        <div className="p-2 rounded-lg bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                          <div className="text-[var(--theme-text-muted)]">ID Customer Cocok</div>
                          <div className="font-mono font-extrabold tabular-nums text-sm text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                            {mergePreview.matchedCustomerIdCount}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                          <div className="text-[var(--theme-text-muted)]">WO Aktif Cocok</div>
                          <div className="font-mono font-extrabold tabular-nums text-sm text-[var(--theme-text-primary)] dark:text-white">
                            {mergePreview.matchedWoCount}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                          <div className="text-[var(--theme-text-muted)]">Field Kosong Diisi</div>
                          <div className="font-mono font-extrabold tabular-nums text-sm text-emerald-700 dark:text-emerald-300">
                            {mergePreview.fieldsToFillCount}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                          <div className="text-[var(--theme-text-muted)]">Field Terisi Dijaga</div>
                          <div className="font-mono font-extrabold tabular-nums text-sm text-[#2E7D8B] dark:text-[#9BE2E7]">
                            {mergePreview.unchangedPopulatedFieldsCount}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                          <div className="text-[var(--theme-text-muted)]">WO Duplikat</div>
                          <div className="font-mono font-extrabold tabular-nums text-sm text-amber-700 dark:text-amber-300">
                            {mergePreview.duplicateWoCount}
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                          <div className="text-[var(--theme-text-muted)]">Header Diabaikan</div>
                          <div className="font-mono font-extrabold tabular-nums text-sm text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                            {mergePreview.ignoredHeadersCount}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Detected & Auto-Enrolled Contractors */}
                {parseResult.detectedContractors && parseResult.detectedContractors.length > 0 && (
                  <div className="p-4 rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] bg-[var(--theme-bg)] dark:bg-[#160d29] space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[var(--theme-border)] dark:border-[#3b1d78]">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--theme-primary-soft)] to-[var(--theme-secondary-soft)] dark:from-[#7135B5] dark:to-[#58149C] border border-[var(--theme-primary-border)] dark:border-transparent text-[var(--theme-primary-deep)] dark:text-white flex items-center justify-center shrink-0">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div>
                          <h5 className="font-bold text-[var(--theme-text-primary)] dark:text-white text-xs flex items-center gap-2 flex-wrap">
                            <span>Kategori Kontraktor Terdeteksi ({parseResult.detectedContractors.length} Mitra)</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] bg-[var(--theme-primary-soft)] dark:bg-[#35105E] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-primary-border)] dark:border-transparent font-bold">
                              Auto-Enrolled
                            </span>
                          </h5>
                          <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                            Mitra baru otomatis terdaftar ke Master Data MoraJaws saat import dieksekusi.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex items-center gap-2 bg-white dark:bg-[#1e1238] px-3 py-1.5 rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78]">
                          <span className="text-[11px] font-semibold text-[var(--theme-text-primary)] dark:text-white">
                            Auto-register Mitra Baru:
                          </span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={autoRegisterNewContractors}
                              onChange={e => setAutoRegisterNewContractors(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4 bg-[#CBD5E1] dark:bg-[#342b4e] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-[#CBD5E1] after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-[var(--theme-primary)] dark:peer-checked:bg-[#58149C]"></div>
                          </label>
                          <span className={`text-[10px] font-bold ${autoRegisterNewContractors ? 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]' : 'text-[var(--theme-text-muted)]'}`}>
                            {autoRegisterNewContractors ? 'ON' : 'OFF'}
                          </span>
                        </div>

                        {parseResult.detectedContractors.some(c => c.isNew) && (
                          <button
                            type="button"
                            onClick={handleEnrollContractorsNow}
                            className="btn-3d-emerald px-3 py-1.5 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Daftarkan Sekarang</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {contractorEnrollNotice && (
                      <div className="p-2.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2 font-medium">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{contractorEnrollNotice}</span>
                      </div>
                    )}

                    <div className={`grid grid-cols-1 ${isCompactUI ? '' : 'sm:grid-cols-2 lg:grid-cols-3'} gap-3`}>
                      {parseResult.detectedContractors.map((c, cIdx) => (
                        <div
                          key={`detected-contractor-card-${c.id || c.name}-${cIdx}`}
                          className={`p-3 rounded-xl border text-xs bg-white dark:bg-[#1e1238] ${
                            c.isNew
                              ? 'border-emerald-300 dark:border-emerald-800 ring-1 ring-emerald-400/30'
                              : 'border-[var(--theme-border)] dark:border-[#3b1d78]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <div className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate" title={c.name}>
                              {c.name}
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                c.isNew
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
                              }`}
                            >
                              {c.isNew ? 'Baru' : 'Terdaftar'}
                            </span>
                          </div>
                          <div className="space-y-1 text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                            <div className="flex items-center justify-between">
                              <span className="text-[var(--theme-text-muted)]">Kode Vendor:</span>
                              <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">[{c.code}]</span>
                            </div>
                            <div className="flex items-start justify-between gap-1">
                              <span className="text-[var(--theme-text-muted)] shrink-0">Cakupan Area:</span>
                              <span className="font-medium text-[var(--theme-text-primary)] dark:text-white text-right truncate">
                                {c.coverageAreas.length > 0 ? c.coverageAreas.join(', ') : 'Semua Area'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between pt-1 border-t border-[var(--theme-border)] dark:border-[#3b1d78]">
                              <span className="text-[var(--theme-text-muted)]">Alokasi WO:</span>
                              <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">{c.woCount} Work Orders</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Responsive Preview Table (Paginated 50 rows/page; filters & sorting live in table headers) */}
                <ResponsiveDataTable<ParsedRowData>
                  data={paginatedPreviewRows}
                  getRowKey={row => String(row.rowIndex)}
                  maxTableHeightClass="max-h-96"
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
                  headerActions={
                    <div className="flex flex-wrap items-center gap-2">
                      {detectedTicketCategories.length > 0 && (
                        <select
                          aria-label="Filter Kategori Tiket"
                          value={previewCategoryFilter}
                          onChange={e => setPreviewCategoryFilter(e.target.value)}
                          className="tactile-debossed-input px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-[#1e1238] border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-lg text-[var(--theme-text-primary)] dark:text-white cursor-pointer"
                        >
                          <option value="ALL">Kategori: Semua ({detectedTicketCategories.length})</option>
                          {detectedTicketCategories.map((cat: string) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      )}
                      <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-mono tabular-nums">
                        Hal. <span className="font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{safePreviewPage}/{totalPreviewPages}</span> • <span className="font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{paginatedPreviewRows.length}</span>/{displayedPreviewRows.length} baris
                      </span>
                    </div>
                  }
                  getRowClassName={row =>
                    !row.isValid || row.isDuplicate ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                  }
                  mobileTitle={row => (
                    <span className="font-mono">
                      Baris #{row.rowIndex + 1} · {row.mapped.woNumber || '[WO Kosong]'}
                    </span>
                  )}
                  mobileSubtitle={row => row.mapped.customerName || row.mapped.contactorName || row.mapped.contractorName || undefined}
                  mobileStatus={row => {
                    const status = row.statusType || (row.isDuplicate ? 'WO DUPLIKAT' : row.isValid ? 'VALID' : 'DATA KOSONG');
                    if (status === 'VALID') {
                      return (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--theme-secondary-soft)] text-[#2E7D8B] dark:bg-emerald-950 dark:text-emerald-300 border border-[var(--theme-primary-border)] dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" /> VALID
                        </span>
                      );
                    }
                    if (status === 'WO DUPLIKAT') {
                      return (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-purple-300 border border-[var(--theme-primary-border)] dark:border-purple-800">
                          <AlertTriangle className="w-3 h-3" /> WO DUPLIKAT
                        </span>
                      );
                    }
                    if (status === 'HEADER TIDAK DITEMUKAN') {
                      return (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-purple-300 border border-[var(--theme-primary-border)] dark:border-purple-800">
                          <ShieldAlert className="w-3 h-3" /> HEADER TIDAK DITEMUKAN
                        </span>
                      );
                    }
                    if (status === 'DATA KOSONG') {
                      return (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                          <AlertCircle className="w-3 h-3" /> DATA KOSONG
                        </span>
                      );
                    }
                    return (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                        <AlertCircle className="w-3 h-3" /> FORMAT TIDAK VALID
                      </span>
                    );
                  }}
                  columns={
                    [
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
                        label: 'PELANGGAN',
                        priority: 'primary',
                        sortable: true,
                        headerControl: {
                          kind: 'search',
                          value: previewCustomerSearch,
                          onChange: setPreviewCustomerSearch,
                          placeholder: 'Cari nama / ID 7 digit...'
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
                                value={editingRowData.customerPhone || ''}
                                onChange={e => setEditingRowData({ ...editingRowData, customerPhone: e.target.value })}
                                placeholder="Telepon"
                                className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-28 text-xs bg-white dark:bg-[#160d29]"
                              />
                            </div>
                          ) : (
                            <div>
                              <div className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                                {row.mapped.customerName || <span className="text-[#BA1A1A]">[Nama Kosong]</span>}
                              </div>
                              <div className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                                <span className={row.mapped.idCustomer?.length === 7 ? 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-semibold' : 'text-[#BA1A1A] font-bold'}>
                                  {row.mapped.idCustomer || '[ID Kosong]'}
                                </span>
                                {' · '}
                                {row.mapped.customerPhone || '[No HP Kosong]'}
                              </div>
                            </div>
                          )
                      },
                      {
                        key: 'areaCluster',
                        label: 'AREA / CLUSTER & MITRA',
                        priority: 'secondary',
                        sortable: true,
                        headerControl: {
                          kind: 'search',
                          value: previewAreaSearch,
                          onChange: setPreviewAreaSearch,
                          placeholder: 'Cari area, cluster, mitra...'
                        },
                        render: row =>
                          editingRowIndex === row.rowIndex ? (
                            <div className="space-y-1">
                              <input
                                type="text"
                                value={editingRowData.area || ''}
                                onChange={e => setEditingRowData({ ...editingRowData, area: e.target.value })}
                                placeholder="Area"
                                className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-32 text-xs bg-white dark:bg-[#160d29]"
                              />
                              <input
                                type="text"
                                value={editingRowData.clusterName || ''}
                                onChange={e => setEditingRowData({ ...editingRowData, clusterName: e.target.value })}
                                placeholder="Cluster"
                                className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-32 text-xs bg-white dark:bg-[#160d29]"
                              />
                              <input
                                type="text"
                                value={editingRowData.contactorName || ''}
                                onChange={e => setEditingRowData({ ...editingRowData, contactorName: e.target.value })}
                                placeholder="Kontraktor"
                                className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-32 text-xs bg-white dark:bg-[#160d29]"
                              />
                            </div>
                          ) : (
                            <div>
                              <div className="font-medium text-[var(--theme-text-primary)] dark:text-white">
                                {row.mapped.area || <span className="text-[#BA1A1A] font-bold">[Area Kosong]</span>}
                                {row.mapped.clusterName ? ` / ${row.mapped.clusterName}` : ''}
                              </div>
                              <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                                {row.mapped.contactorName || row.mapped.contractorName || '[Mitra Kosong]'}
                                {(row.mapped.fatCode || row.mapped.fdtCode) && ` · ${row.mapped.fatCode || row.mapped.fdtCode}`}
                              </div>
                            </div>
                          )
                      },
                      {
                        key: 'appointmentDate',
                        label: 'TANGGAL JANJI',
                        priority: 'secondary',
                        sortable: true,
                        headerControl: {
                          kind: 'date',
                          exactDate: previewExactDate,
                          dateFrom: previewDateFrom,
                          dateTo: previewDateTo,
                          supportsExactDate: true,
                          onChangeDates: next => {
                            setPreviewExactDate(next.exactDate);
                            setPreviewDateFrom(next.dateFrom);
                            setPreviewDateTo(next.dateTo);
                          }
                        },
                        render: row =>
                          editingRowIndex === row.rowIndex ? (
                            <input
                              type="date"
                              value={editingRowData.appointmentDate || ''}
                              onChange={e => setEditingRowData({ ...editingRowData, appointmentDate: e.target.value })}
                              className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-auto text-xs bg-white dark:bg-[#160d29]"
                            />
                          ) : (
                            <div>
                              <div className="font-semibold text-[var(--theme-text-primary)] dark:text-[#E9D5FF] font-mono tabular-nums">
                                {row.mapped.appointmentDate || <span className="text-[#BA1A1A] font-bold">[Kosong]</span>}
                              </div>
                              {row.mapped.slotTime && (
                                <div className="text-[10.5px] text-[var(--theme-text-muted)]">{row.mapped.slotTime}</div>
                              )}
                            </div>
                          )
                      },
                      {
                        key: 'status',
                        label: 'STATUS VALIDASI',
                        priority: 'hidden_mobile',
                        sortable: true,
                        headerControl: {
                          kind: 'select',
                          value: statusFilter,
                          defaultValue: 'ALL',
                          allLabel: 'Semua Status',
                          options: [
                            { value: 'VALID', label: 'Valid' },
                            { value: 'DUPLICATE', label: 'WO Duplikat' },
                            { value: 'ERROR', label: 'Error / Kosong' }
                          ],
                          onChange: val => setStatusFilter(val as 'ALL' | 'VALID' | 'DUPLICATE' | 'ERROR')
                        },
                        render: row => {
                          const status = row.statusType || (row.isDuplicate ? 'WO DUPLIKAT' : row.isValid ? 'VALID' : 'DATA KOSONG');
                          return status === 'VALID' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-[var(--theme-secondary-soft)] text-[#2E7D8B] dark:bg-emerald-950 dark:text-emerald-300 border border-[var(--theme-primary-border)] dark:border-emerald-800 whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#2E7D8B] dark:bg-emerald-400" />
                              VALID
                            </span>
                          ) : status === 'WO DUPLIKAT' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-purple-300 border border-[var(--theme-primary-border)] dark:border-purple-800 whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--theme-primary)] dark:bg-[#A380FE]" />
                              WO DUPLIKAT
                            </span>
                          ) : status === 'HEADER TIDAK DITEMUKAN' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-purple-950 dark:text-purple-300 border border-[var(--theme-primary-border)] dark:border-purple-800 whitespace-nowrap">
                              <ShieldAlert className="w-3 h-3" />
                              HEADER HILANG
                            </span>
                          ) : status === 'DATA KOSONG' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800 whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              DATA KOSONG
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 text-[#BA1A1A] dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-800 whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#BA1A1A]" />
                              ERROR FORMAT
                            </span>
                          );
                        }
                      },
                      {
                        key: 'problematicColumns',
                        label: 'KETERANGAN',
                        priority: 'primary',
                        render: row =>
                          row.isValid && !row.isDuplicate ? (
                            <span className="text-[11px] font-medium text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                              Siap diproses ke sistem dispatch
                            </span>
                          ) : (
                            <div className={`text-[11px] font-semibold max-w-xs ${row.isDuplicate ? 'text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]' : 'text-[#BA1A1A] dark:text-rose-300'}`}>
                              {row.validationErrors[0] || (row.problematicColumns?.length ? `Periksa: ${row.problematicColumns.join(', ')}` : 'Perlu perbaikan kolom')}
                            </div>
                          )
                      },
                      {
                        key: 'streetName',
                        label: 'ALAMAT',
                        priority: 'secondary',
                        sortable: true,
                        render: row =>
                          editingRowIndex === row.rowIndex ? (
                            <input
                              type="text"
                              value={editingRowData.streetName || ''}
                              onChange={e => setEditingRowData({ ...editingRowData, streetName: e.target.value })}
                              placeholder="Alamat / Street Name"
                              className="p-1 border border-[var(--theme-border)] rounded-lg w-full sm:w-44 text-xs bg-white dark:bg-[#160d29]"
                            />
                          ) : (
                            <span className="max-w-[180px] block truncate text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                              {row.mapped.streetName || <span className="text-[#BA1A1A] font-bold">[Kosong]</span>}
                            </span>
                          )
                      }
                    ] as ResponsiveColumn<ParsedRowData>[]
                  }
                  getRowActions={row =>
                    editingRowIndex === row.rowIndex
                      ? [
                          {
                            id: 'save',
                            label: 'Simpan Perbaikan',
                            icon: <Check className="w-3.5 h-3.5" />,
                            tone: 'success',
                            onClick: () => handleSaveEditRow(row.rowIndex)
                          },
                          {
                            id: 'cancel',
                            label: 'Batal Edit',
                            icon: <X className="w-3.5 h-3.5" />,
                            onClick: () => setEditingRowIndex(null)
                          }
                        ]
                      : [
                          {
                            id: 'edit',
                            label: 'Edit Baris',
                            icon: <Edit className="w-3.5 h-3.5" />,
                            onClick: () => handleStartEditRow(row)
                          },
                          {
                            id: 'delete',
                            label: 'Hapus Baris',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            tone: 'danger',
                            onClick: () => handleDeleteRow(row.rowIndex)
                          }
                        ]
                  }
                  renderDesktopActions={row =>
                    editingRowIndex === row.rowIndex ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSaveEditRow(row.rowIndex)}
                          className="btn-3d-emerald px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                          title="Simpan perbaikan data"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>Simpan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRowIndex(null)}
                          className="btn-3d-lilac px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer"
                          title="Batalkan edit"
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
                          title="Edit data baris ini"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.rowIndex)}
                          className="btn-3d-icon p-1.5 text-[#BA1A1A] hover:text-[#BA1A1A] cursor-pointer"
                          title="Hapus baris data ini"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )
                  }
                />

                {totalPreviewPages > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--theme-border)] dark:border-[#3b1d78] text-xs">
                    <span className="font-mono text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] tabular-nums">
                      Menampilkan baris {(safePreviewPage - 1) * previewPageSize + 1}–{Math.min(safePreviewPage * previewPageSize, displayedPreviewRows.length)} dari {displayedPreviewRows.length.toLocaleString('id-ID')}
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
                      <span className="px-2.5 py-1 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] font-mono text-[11px] font-bold tabular-nums text-[var(--theme-text-primary)] dark:text-white">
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

              {/* Bottom Batch Confirmation Card (Stitch Screenshot 2 Style) */}
              <div
                ref={batchConfirmSectionRef}
                className="card-3d-lavender rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 scroll-mt-20"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] border border-[var(--theme-primary-border)] dark:border-[#5b35b1] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-display font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white">
                      Konfirmasi Eksekusi Batch
                    </h4>
                    <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] mt-0.5">
                      Hanya <strong className="font-mono text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">{validationSummary.valid} baris berstatus VALID</strong> yang akan diproses ke sistem dispatch &amp; Supabase PostgreSQL.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={
                      parseResult.headerCheckPassed === false ||
                      (parseResult.missingMandatoryHeaders && parseResult.missingMandatoryHeaders.length > 0) ||
                      validationSummary.valid === 0
                    }
                    onClick={() => setShowConfirmModal(true)}
                    className="btn-3d-primary min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Proses &amp; Simpan {validationSummary.valid} WO Valid</span>
                  </button>

                  <button
                    type="button"
                    disabled={validationSummary.error + validationSummary.duplicate === 0}
                    onClick={handleDownloadErrorReport}
                    className="btn-3d-lilac min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <FileWarning className="w-3.5 h-3.5" />
                    <span>Unduh Laporan Error</span>
                  </button>

                  {rawText.trim() && (
                    <button
                      type="button"
                      onClick={() => handleParse()}
                      className="btn-3d-lilac min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Periksa Ulang</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleResetWorkspace}
                    className="btn-3d-crimson min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Batalkan Batch</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Riwayat Import Terakhir Card (100% Real Data from Tickets & AuditLogs) */}
          <div className="card-3d-lavender rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-extrabold text-sm text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                <span>Riwayat Import Terakhir</span>
              </h4>
              <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                LOG SUPERADMIN &amp; DATA
              </span>
            </div>

            {recentImportBatches.length === 0 ? (
              <div className="p-5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] text-center text-xs text-[var(--theme-text-muted)] dark:text-[#A79BC0] flex flex-col items-center gap-1.5">
                <Inbox className="w-5 h-5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] opacity-75" />
                <span>Belum ada riwayat batch import yang tercatat pada database aktif saat ini.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {recentImportBatches.map(batch => (
                  <div
                    key={batch.key}
                    className="p-3.5 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#261942] border border-[var(--theme-border)] dark:border-[#4b386b] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-bold text-xs text-[var(--theme-text-primary)] dark:text-white truncate">
                          {batch.label}
                        </div>
                        <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0] truncate">
                          {new Date(batch.timeLabel).toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}{' '}
                          • oleh {batch.performer}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <span className="inline-block px-2 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase bg-[var(--theme-secondary-soft)] text-[#2E7D8B] dark:bg-emerald-950/70 dark:text-emerald-300 border border-[var(--theme-primary-border)] dark:border-emerald-800">
                        {batch.statusLabel}
                      </span>
                      {batch.count > 0 && (
                        <div className="text-xs font-extrabold font-mono tabular-nums text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                          {batch.count} WO Masuk
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Confirmation Modal */}
          {parseResult && (
            <ResponsiveModal
              isOpen={showConfirmModal}
              onClose={() => {
                if (!isExecutingImport) setShowConfirmModal(false);
              }}
              closeOnBackdropClick={!isExecutingImport}
              size="md"
              mobileVariant="sheet"
              zIndexClass="z-70"
              icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
              title="Konfirmasi Import Work Order"
              subtitle="Periksa ringkasan validasi sebelum data disimpan permanen ke database"
              footer={
                <div className="w-full flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <button
                    type="button"
                    disabled={isExecutingImport}
                    onClick={() => setShowConfirmModal(false)}
                    className="btn-3d-lilac px-4 py-2 rounded-xl cursor-pointer font-bold disabled:opacity-50 text-xs min-h-[38px]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={isExecutingImport}
                    onClick={async () => {
                      if (importInFlightRef.current || isExecutingImport) return;
                      importInFlightRef.current = true;
                      setIsExecutingImport(true);
                      try {
                        await withFloatingLoading('importer_confirm', 'Mengimpor Work Order ke database...', () =>
                          handleExecuteImport()
                        );
                      } finally {
                        importInFlightRef.current = false;
                        setIsExecutingImport(false);
                      }
                    }}
                    className={`btn-3d-emerald px-5 py-2.5 rounded-xl font-bold flex items-center justify-center gap-2 cursor-pointer text-xs disabled:opacity-60 disabled:cursor-not-allowed min-h-[38px] ${
                      isExecutingImport ? 'mj-btn-loading' : ''
                    }`}
                  >
                    {isExecutingImport ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Menyimpan ke Database...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span>Konfirmasi &amp; Simpan ({validationSummary.valid} WO Valid)</span>
                      </>
                    )}
                  </button>
                </div>
              }
            >
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div className="p-2.5 bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl">
                    <div className="text-[10.5px] text-[var(--theme-text-muted)]">Total Baris Dibaca</div>
                    <div className="text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white">{parseResult.parsedRows.length}</div>
                  </div>
                  <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl">
                    <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300">Baris Valid</div>
                    <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300">
                      {validationSummary.valid}
                    </div>
                  </div>
                  <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl">
                    <div className="text-[10.5px] text-amber-700 dark:text-amber-300">Gagal Validasi</div>
                    <div className="text-base font-extrabold text-amber-700 dark:text-amber-300">{parseResult.problematicCount}</div>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-primary-soft)] dark:bg-[#2a154b] border border-[var(--theme-primary-border)] dark:border-[#5b35b1] rounded-xl">
                    <div className="text-[10.5px] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">Kontraktor Baru</div>
                    <div className="text-base font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      {parseResult.detectedContractors?.filter(c => c.isNew).length || newContractorsFound.length}
                    </div>
                  </div>
                  <div className="p-2.5 bg-[var(--theme-secondary-soft)] dark:bg-purple-950/40 border border-[var(--theme-primary-border)] dark:border-purple-800 rounded-xl">
                    <div className="text-[10.5px] text-[#2E7D8B] dark:text-purple-300">Kontraktor Terdaftar</div>
                    <div className="text-base font-extrabold text-[#2E7D8B] dark:text-purple-300">
                      {parseResult.detectedContractors?.filter(c => !c.isNew).length || 0}
                    </div>
                  </div>
                  <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl">
                    <div className="text-[10.5px] text-[#BA1A1A] dark:text-rose-300">Data Duplikat</div>
                    <div className="text-base font-extrabold text-[#BA1A1A] dark:text-rose-300">{parseResult.duplicateCount}</div>
                  </div>
                </div>

                <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160d29] rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-1.5 text-xs">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--theme-text-muted)]">File Sumber:</span>
                    <span className="font-mono font-bold text-[var(--theme-text-primary)] dark:text-white truncate">{sourceFileName}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--theme-text-muted)]">Operator:</span>
                    <span className="font-bold text-[var(--theme-text-primary)] dark:text-white truncate">{currentUser.name} ({currentUser.role})</span>
                  </div>
                </div>

                {((parseResult.ignoredHeaders && parseResult.ignoredHeaders.length > 0) || (parseResult.unrecognizedHeaders && parseResult.unrecognizedHeaders.length > 0)) && (() => {
                  const ignoredModalList = parseResult.ignoredHeaders && parseResult.ignoredHeaders.length > 0
                    ? parseResult.ignoredHeaders
                    : parseResult.unrecognizedHeaders;
                  return (
                    <div className="p-3 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs space-y-1">
                      <div className="font-bold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Header Di Luar Whitelist Diabaikan ({ignoredModalList.length}):</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {ignoredModalList.map((h, i) => (
                          <span key={`${h}-${i}`} className="px-1.5 py-0.5 bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 rounded text-[10.5px] font-mono">
                            {h}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {((parseResult.detectedContractors && parseResult.detectedContractors.length > 0) || newContractorsFound.length > 0) && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                        <span>Daftar Kontraktor Terdeteksi:</span>
                      </span>
                      <span className="text-[11px] text-[var(--theme-text-muted)]">
                        {parseResult.detectedContractors?.length || newContractorsFound.length} Mitra
                      </span>
                    </div>
                    <div className="max-h-36 overflow-y-auto p-2.5 bg-[var(--theme-bg)] dark:bg-[#160d29] rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] flex flex-wrap gap-1.5">
                      {parseResult.detectedContractors && parseResult.detectedContractors.length > 0
                        ? parseResult.detectedContractors.map((c, cIdx) => (
                            <span
                              key={`modal-detected-cont-${c.id || c.name}-${cIdx}`}
                              className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 ${
                                c.isNew
                                  ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                                  : 'bg-[var(--theme-primary-soft)] dark:bg-[#2e1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]'
                              }`}
                            >
                              <span>{c.name}</span>
                              {c.isNew && <span className="font-bold text-[9.5px] text-emerald-600 dark:text-emerald-400 uppercase">(Baru)</span>}
                              <span className="text-[10px] opacity-75">· {c.woCount || 1} WO</span>
                            </span>
                          ))
                        : newContractorsFound.map((c: any, cIdx: number) => (
                            <span
                              key={`modal-new-cont-${c.name}-${cIdx}`}
                              className="px-2 py-1 rounded-lg text-[11px] font-medium bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1"
                            >
                              <span>{c.name}</span>
                              <span className="font-bold text-[9.5px] uppercase">(Baru)</span>
                              <span className="text-[10px] opacity-75">· {c.woCount} WO</span>
                            </span>
                          ))}
                    </div>
                  </div>
                )}

                <div className="p-3 bg-[var(--theme-primary-soft)]/70 dark:bg-[#2a154b] border border-[var(--theme-primary-border)] dark:border-[#5b35b1] rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
                      <span className="font-bold text-[var(--theme-text-primary)] dark:text-white text-xs">
                        Pendaftaran Otomatis Kontraktor Baru
                      </span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={autoRegisterNewContractors}
                        onChange={e => setAutoRegisterNewContractors(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-[#CBD5E1] dark:bg-[#342b4e] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-[#CBD5E1] after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--theme-primary)] dark:peer-checked:bg-[#58149C]"></div>
                    </label>
                  </div>
                  <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                    {autoRegisterNewContractors
                      ? 'Aktif — Kontraktor yang belum ada di master data akan langsung didaftarkan otomatis saat import disimpan.'
                      : 'Nonaktif — Kontraktor baru tidak ditambahkan ke Master Database.'}
                  </p>
                </div>

                <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160d29] rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--theme-text-primary)] dark:text-white text-xs">
                      Ukuran Batch Pemrosesan (Asynchronous Staging):
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      {Math.ceil(validationSummary.valid / batchSize)} batch
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[100, 250, 500].map(sizeOpt => (
                      <button
                        key={sizeOpt}
                        type="button"
                        onClick={() => setBatchSize(sizeOpt)}
                        className={`py-2 px-3 rounded-xl border text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                          batchSize === sizeOpt
                            ? 'bg-white dark:bg-[#1e1238] border-[var(--theme-primary)] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] ring-1 ring-[var(--theme-primary)]/30'
                            : 'bg-[var(--theme-bg)] dark:bg-[#160d29] border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                        }`}
                      >
                        {sizeOpt} WO / batch
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160d29] rounded-xl border border-[var(--theme-border)] dark:border-[#3b1d78] space-y-2">
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white text-xs block">
                    Kebijakan Duplikasi Nomor WO:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label
                      className={`p-2.5 rounded-xl border text-[11px] cursor-pointer flex items-center gap-2 transition-colors ${
                        duplicatePolicy === 'skip'
                          ? 'bg-white dark:bg-[#1e1238] border-[var(--theme-primary)] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] ring-1 ring-[var(--theme-primary)]/30'
                          : 'bg-[var(--theme-bg)] dark:bg-[#160d29] border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="dupPolicy"
                        checked={duplicatePolicy === 'skip'}
                        onChange={() => setDuplicatePolicy('skip')}
                        className="text-[var(--theme-primary-deep)]"
                      />
                      <span>Lewati Duplikat (Skip)</span>
                    </label>
                    <label
                      className={`p-2.5 rounded-xl border text-[11px] cursor-pointer flex items-center gap-2 transition-colors ${
                        duplicatePolicy === 'update_allowed'
                          ? 'bg-white dark:bg-[#1e1238] border-[var(--theme-primary)] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] ring-1 ring-[var(--theme-primary)]/30'
                          : 'bg-[var(--theme-bg)] dark:bg-[#160d29] border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="dupPolicy"
                        checked={duplicatePolicy === 'update_allowed'}
                        onChange={() => setDuplicatePolicy('update_allowed')}
                        className="text-[var(--theme-primary-deep)]"
                      />
                      <span>Perbarui WO (Update)</span>
                    </label>
                  </div>
                </div>
              </div>
            </ResponsiveModal>
          )}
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
                          tickets.filter(t => {
                            if (t.isArchived || t.isDeleted) return false;
                            if (exportContractor !== 'ALL' && t.contactorName !== exportContractor) return false;
                            if (exportStatus === 'UNASSIGNED' && t.installerName) return false;
                            if (exportStatus === 'ASSIGNED' && !t.installerName) return false;
                            if (exportStatus === 'Closed' && t.statusWOAgent !== 'Closed') return false;
                            return true;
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

      {/* Modal 1: Lihat Hasil Import (Detail Ringkasan & Per-Batch) */}
      {showJobResultModal && activeImportJob && (
        <ResponsiveModal
          isOpen={showJobResultModal}
          onClose={() => setShowJobResultModal(false)}
          title="Detail Hasil Import Excel"
          subtitle={`${activeImportJob.sourceFile} • ${activeImportJob.id}`}
          size="xl"
          footer={
            <div className="flex flex-wrap items-center justify-end gap-2">
              {activeImportJob.successfulRows + (activeImportJob.updatedRows || 0) > 0 && (
                <button
                  type="button"
                  disabled={isOpeningBatchWo}
                  onClick={() => void handleViewImportedBatchWo()}
                  className="btn-3d-emerald min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Lihat WO Berhasil Diimport</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowJobResultModal(false)}
                className="btn-3d-lilac min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Status Akhir</div>
                <div className="font-mono font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-0.5 uppercase">
                  {activeImportJob.status}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78]">
                <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Template / Format</div>
                <div className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] mt-0.5">
                  {activeImportJob.templateType} ({activeImportJob.sourceFormat})
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] col-span-2 sm:col-span-1">
                <div className="text-[10px] font-bold uppercase text-[var(--theme-text-muted)]">Total / Sukses / Gagal</div>
                <div className="font-mono font-extrabold text-[var(--theme-text-primary)] dark:text-white mt-0.5 tabular-nums">
                  {activeImportJob.totalRows} / {activeImportJob.successfulRows} / {activeImportJob.failedRows}
                </div>
              </div>
            </div>

            {activeImportJob.batches && activeImportJob.batches.length > 0 && (
              <div className="border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl overflow-hidden">
                <div className="px-3.5 py-2 bg-[var(--theme-bg)] dark:bg-[#160d29] border-b border-[var(--theme-border)] dark:border-[#3b1d78] font-bold text-[var(--theme-text-primary)] dark:text-white">
                  Rincian Pemrosesan Per Batch ({activeImportJob.batches.length} Batch)
                </div>
                <div className="overflow-x-auto max-h-64">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-white dark:bg-[#1e1238] border-b border-[var(--theme-border)] dark:border-[#3b1d78] text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                      <tr>
                        <th className="px-3 py-2 font-bold">Batch</th>
                        <th className="px-3 py-2 font-bold">Baris</th>
                        <th className="px-3 py-2 font-bold">Status</th>
                        <th className="px-3 py-2 font-bold text-right">Sukses</th>
                        <th className="px-3 py-2 font-bold text-right">Duplikat</th>
                        <th className="px-3 py-2 font-bold text-right">Gagal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--theme-border)] dark:divide-[#3b1d78]">
                      {activeImportJob.batches.map(b => (
                        <tr key={b.id} className="bg-white/70 dark:bg-[#160d29]/60">
                          <td className="px-3 py-2 font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                            #{b.batchNumber}
                          </td>
                          <td className="px-3 py-2 font-mono text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                            {b.startRow}–{b.endRow}
                          </td>
                          <td className="px-3 py-2 font-mono uppercase">{b.status}</td>
                          <td className="px-3 py-2 font-mono text-right text-emerald-700 dark:text-emerald-300 font-bold">
                            {b.successfulRows}
                          </td>
                          <td className="px-3 py-2 font-mono text-right text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                            {b.duplicateRows}
                          </td>
                          <td className="px-3 py-2 font-mono text-right text-[#BA1A1A] dark:text-rose-300 font-bold">
                            {b.failedRows}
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
