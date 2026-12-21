import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import {
  Ticket,
  WhatsAppTemplate,
  WorkflowRule,
  AuditLog,
  User,
  UserRole,
  TicketActivity,
  WhatsAppMessageLog,
  HeaderMapping,
  Contractor,
  CoverageArea,
  RootCauseCategory,
  TechnicalReport,
  ProgressReportEntry,
  TicketStatusWOInstaller,
  TicketMessage,
  ChatAttachment,
  CanonicalFieldConfig,
  ReportDropdownCategory,
  DataSyncStatus,
  ChatCategoryConfig,
  HierarchicalStatus,
  HierarchicalReason,
  HierarchicalRemark,
  WOApprovalStatus,
  DispatchApprovalWoAgentStatus,
  WOKpiSummary,
  WOKpiDrilldownFilter,
  ActiveImportBatchFilter,
  OverdueSummaryMetrics,
  WoClassificationSummary,
  RealtimeConnectionState,
  RealtimeStatusInfo,
  UserPresenceInfo,
  TypingIndicatorInfo,
  BulkRescheduleResponse,
  RescheduleJobState,
  RescheduleImportParsedRowInput,
  RescheduleImportPreviewResponse
} from '../types/index.ts';
import type {
  ActiveLeaveAccessInfo,
  StaffAccessMode,
  StaffLeaveAccessVerificationError,
  StaffNotification
} from '../types/staffLeave.ts';
import {
  dismissStaffNotification as dismissStaffNotificationApi,
  getStaffNotifications as getStaffNotificationsApi,
  markAllStaffNotificationsRead as markAllStaffNotificationsReadApi,
  markStaffNotificationRead as markStaffNotificationReadApi
} from '../services/staffLeaveClient.ts';
import {
  classifyWorkOrder,
  summarizeWorkOrderClassifications
} from '../services/woClassificationService';
import {
  dedupeTicketsByCanonicalId,
  isTicketInInstallerScopeCanonicalClient,
  isTicketInLeaderScopeCanonicalClient,
  isTicketVisibleToInstallerToday
} from '../services/woLifecycleService';
import { countTicketMyRepublicWoAssigned } from '../services/ticketMyRepublicHelpers';
import { shouldShowSyncLoadingToast } from '../utils/syncToastPolicy';
import { clearLoginNavigationState } from '../utils/loginLanding';
import {
  installerGpsTracker,
  buildInstallerGpsFailure,
  INSTALLER_AUTO_GPS_STAGE_LABELS
} from '../services/installerGpsTrackingService';
import { validateMandatoryRemarks } from '../utils/verificationRemarksHelpers';
import {
  AssignmentActionResult,
  ReassignActionResult,
  executeReassignWorkOrderRequest,
  formatAssignmentFailureMessage,
  isContractorScopeMatchClient,
  isTicketInLeaderScope,
  isTicketUnassignedForInitialAssign,
  resolveTargetInstallerClient
} from '../services/assignmentClientHelpers';
import {
  dedupedFetch,
  clearInFlightFetch,
  getWoCache,
  setWoCache,
  invalidateWoCache,
  getUserScopedWoKey,
  resetWoSyncEngineState,
  shouldThrottleViewRevalidation,
  markTicketEditingState,
  isTicketBeingEdited,
  mergeDeltaTickets,
  mergeProgressiveHydration,
  reconcileFullTicketSnapshot
} from '../services/woSyncEngine';
import {
  AUTH_BROADCAST_CHANNEL_NAME,
  broadcastAuthTransition,
  SessionEpochTracker,
  validateBootstrapIdentityPayload
} from '../utils/sessionIsolation';
import {
  DebouncedDomainSyncCoordinator,
  deriveGlobalSyncStatus,
  GLOBAL_AUTO_SYNC_INTERVAL_MS,
  GlobalSyncVisualStatus,
  SequenceGuard,
  shouldAdvanceWatermark
} from '../services/globalRealtimeSyncService';
import {
  applyPendingChatMetaOverlay,
  captureChatMetadataSnapshot,
  classifyHistoryResponseCompleteness,
  computeEffectiveUnreadCountsByTicket,
  computeKendalaReportReconciliation,
  computeSendTicketMessageReconciliation,
  computeSyncedTicketsMetadataFromMessages,
  computeTicketChatMetadataMonotonic,
  createProcessedChatMessageLedger,
  createTicketMessagesSnapshotStore,
  diffChangedDeltaTicketMessages,
  getAuthoritativeChatMessageCount,
  isTicketRefreshStillCurrent,
  mergeTicketMessagesSafe,
  reconcileKendalaReportMetadata,
  reconcileSendTicketMessageMetadata,
  recordMessagesWithCategoryOutcomes,
  resolvePaginationBeforeTarget,
  syncTicketsMetadataFromMessages,
  TicketChatCountInfo,
  TicketChatMetadataFields,
  toSafeMessageTimestampMs
} from '../components/chat/liveChatStateHelpers';

import {
  DEFAULT_WHATSAPP_TEMPLATES,
  DEFAULT_WORKFLOW_RULES,
  STANDARD_HEADER_MAPPINGS,
  sanitizeHeaderMappings,
  sanitizeCanonicalFields,
  DEFAULT_CONTRACTORS,
  DEFAULT_COVERAGE_AREAS,
  DEFAULT_ROOT_CAUSE_CATEGORIES,
  DEFAULT_WORK_RESULTS
} from '../constants/defaultConfig';
import { executeWorkflowsOnTicket } from '../services/workflowEngine';
import { renderWhatsAppMessage, buildWhatsAppClickToChatUrl } from '../services/whatsappService';
import {
  MASTER_CANONICAL_FIELDS,
  runWODistributionEngine,
  extractContractorsFromTickets,
  generateContractorCode,
  processRawImportWithEngine
} from '../services/woFieldMappingEngine';
import {
  extractWhitelistPayloadFromObject,
  computeNonDestructiveCustomerMerge,
  canonicalCustomerKey
} from '../services/importWhitelistCore';
import {
  Permission,
  hasPermission as checkPermission,
  DEFAULT_ROLE_PERMISSIONS,
  setDynamicRolePermissions,
  getRolePermissionsSnapshot,
  authenticatedFetch,
  tryRefreshMoraJawsSession,
  readStoredAuthCredentials,
  logoutMoraJaws
} from '../services/authService';
import { GoogleSheetsConfig, SheetSyncResult, DEFAULT_SHEETS_CONFIG } from '../types/sheets.ts';
import {
  pullRowsFromSheet,
  pushTicketsToSheet,
  getAccessToken
} from '../services/googleSheetsService.ts';
import {
  calculateDurationMinutes,
  formatWorkDuration,
  formatJakartaTimestamp
} from '../services/workSessionService';
import { useToast } from './ToastContext';
import { useAnimation } from './AnimationContext';
import {
  saveTicketsOffline,
  cacheMasterData,
  getOfflineTickets,
  clearOfflineTickets,
  getOfflineTicketsOwner
} from '../services/offlineDb';
import {
  evaluateServerConflictForOfflineMutation,
  ensureMutationIdempotencyKey
} from '../services/offlineSyncEngineHelpers';
import {
  safeLocalStorageGet,
  safeLocalStorageSet,
  safeLocalStorageRemove,
  stripBase64BlobsFromTicket
} from '../utils/safeStorage';
import {
  inspectAndMigrateLegacyTicketsStorage,
  cleanupRedundantV4Caches
} from '../services/localStorageMigration';
import { useOfflineSync, AppSyncItemOutcome } from './OfflineSyncContext';
import {
  loadReportDropdownCategoriesFromSupabase,
  INITIAL_REPORT_DROPDOWN_CATEGORIES,
  INITIAL_CHAT_CATEGORIES,
  loadChatCategoriesFromSupabase,
  INITIAL_HIERARCHICAL_DROPLISTS,
  loadHierarchicalDroplistsFromSupabase,
  reconcileDroplistData
} from '../services/supabaseConfigService';
import { supabaseDb } from '../services/supabaseDb';
import {
  bootstrapGlobalConfigs,
  saveGlobalConfig,
  getRolePermissionsFromServer,
  saveRolePermissionsToServer,
  subscribeToGlobalConfigUpdates,
  ConfigConflictError,
  GlobalConfigConflictDetails,
  getTrackedConfigVersion,
  setTrackedConfigVersion
} from '../services/globalConfigService';
import { auditAndCleanDuplicates, DuplicateAuditReport } from '../services/woDeduplicationService';

import { getJakartaDateString, getTicketAppointmentDate } from '../services/appointmentDateParser';
import { getMsUntilNextJakartaMidnight } from '../services/woDateFilterEngine';
import {
  normalizeWoNumber,
  isValidWoNumber,
  getDeterministicTicketId,
  deduplicateTicketsInMemory
} from '../services/woDeduplicationService';
import {
  getDispatchApprovalOutcomeLabel,
  getRecommendedDispatchWoAgentStatus,
  isTicketClosed,
  normalizeDispatchWoAgentStatus
} from '../services/woLifecycleService';
import {
  evaluateReportPhotoEvidenceRequirement,
  buildPhotoEvidenceIncompleteErrorMessage
} from '../utils/photoEvidenceValidation';
import type { SoftDeleteOperationState } from '../services/supabaseDb';
import {
  apiFetchJson,
  createCombinedSignal,
  createTimeoutError,
  parseSafeApiResponse,
  runBoundedConcurrency,
  formatApiTransportError,
  DEFAULT_API_TIMEOUT_MS,
  HEAVY_API_TIMEOUT_MS
} from '../utils/apiClient';

export interface LoginFlashError {
  message: string;
  actionHint?: string;
  code?: string;
  identifier?: string;
  role?: UserRole;
}

export interface PendingInstallerAuthPayload {
  user: User;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
  sessionId: string;
  sessionVersion?: number;
}

export interface PreAuthInstallerLoginPayload extends PendingInstallerAuthPayload {
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number | null;
  lastLocationAt?: string | null;
}

export interface InstallerGpsFailureState {
  reason: string;
  locationStatus: string;
  errorMessage: string;
  actionHint?: string;
  isDialogOpen: boolean;
  occurredAt: string;
}

interface AppContextType {
  // Current user & RBAC
  currentUser: User;
  isLoggedIn: boolean;
  login: (
    username: string,
    password: string,
    options?: {
      onStageChange?: (stageLabel: string) => void;
      preCapturedPosition?: GeolocationPosition | null;
      deferInstallerPortalEntry?: boolean;
    }
  ) => Promise<{
    success: boolean;
    error?: string;
    user?: User;
    pendingInstallerConfirmation?: boolean;
    pendingInstallerPayload?: PendingInstallerAuthPayload;
    errorCode?: string;
    diagnosticCode?: string;
    requestId?: string;
    technicalDetails?: string;
    actionHint?: string;
  }>;
  syncPendingInstallerOperationalData: (
    payload: PendingInstallerAuthPayload,
    options?: { syncWorkOrders?: boolean }
  ) => Promise<{
    ok: boolean;
    error?: string;
    errorCode?: string;
  }>;
  completePreAuthenticatedInstallerLogin: (
    payload: PreAuthInstallerLoginPayload
  ) => Promise<{
    success: boolean;
    error?: string;
    user?: User;
  }>;
  logout: (options?: { silentToast?: boolean; loginFlashError?: LoginFlashError | null }) => Promise<{ success: boolean; error?: string }>;
  loginFlashError: LoginFlashError | null;
  clearLoginFlashError: () => void;
  installerAutoGpsStage: string | null;
  installerAttendanceCleared: boolean;
  setInstallerAttendanceCleared: (cleared: boolean) => void;
  installerGpsFailure: InstallerGpsFailureState | null;
  installerGpsRetryBusy: boolean;
  retryInstallerGpsPairing: () => Promise<{ ok: boolean; errorMessage?: string }>;
  openInstallerGpsFailureDialog: (override?: Partial<InstallerGpsFailureState>) => void;
  closeInstallerGpsFailureDialog: () => void;
  refreshAuthSession: () => Promise<boolean>;
  users: User[];
  hasPermission: (permission: Permission) => boolean;
  rolePermissions: Record<UserRole, string[]>;
  rolePermissionsVersion: number;
  updateRolePermissions: (
    matrix: Record<string, string[]>,
    options?: { forceOverwrite?: boolean; notes?: string }
  ) => Promise<{ success: boolean; error?: string }>;
  globalConflict: GlobalConfigConflictDetails | null;
  clearGlobalConflict: () => void;
  resolveGlobalConflict: (strategy: 'reload' | 'overwrite') => Promise<void>;
  canDelete: boolean;
  canImport: boolean;
  canEditWOData: boolean;
  operationalDate: string;
  todayWIB: string;
  setOperationalDate: (
    date: string,
    options?: { isAuto?: boolean; forceOverwrite?: boolean }
  ) => Promise<{ success: boolean; error?: string }>;
  isSessionModalOpen: boolean;
  setIsSessionModalOpen: (open: boolean) => void;
  isChangePasswordModalOpen: boolean;
  setIsChangePasswordModalOpen: (open: boolean) => void;

  // WO Lifecycle KPI Summary & Drill-Down
  kpiSummary: WOKpiSummary | null;
  isKpiLoading: boolean;
  kpiError: string | null;
  kpiContractorFilter: string;
  kpiAreaFilter: string;
  setKpiContractorFilter: (v: string) => void;
  setKpiAreaFilter: (v: string) => void;
  lastKpiUpdatedAt: string | null;
  refreshKpiSummary: (opts?: {
    date?: string;
    contractor?: string;
    area?: string;
    silent?: boolean;
    force?: boolean;
    reason?: string;
    activationKey?: string;
  }) => Promise<void>;
  woMutationVersion: number;
  activateDashboardRefresh: (options: {
    tab: string;
    reason: 'initial_open' | 'tab_switch' | 'reclick' | 'scope_change' | 'filter_change';
    activationKey: string;
    force?: boolean;
  }) => Promise<void>;
  activeKpiDrilldown: WOKpiDrilldownFilter | null;
  setActiveKpiDrilldown: (val: WOKpiDrilldownFilter | null) => void;
  activeImportBatchFilter: ActiveImportBatchFilter | null;
  setActiveImportBatchFilter: (val: ActiveImportBatchFilter | null) => void;
  importBatchTickets: Ticket[];
  isLoadingImportBatchTickets: boolean;
  loadTicketsForImportJob: (
    jobId: string,
    meta?: Partial<ActiveImportBatchFilter>
  ) => Promise<{ success: boolean; tickets: Ticket[]; error?: string }>;
  clearAllWoDrilldowns: () => void;

  // Supabase PostgreSQL Real-time Sync & Connectivity
  databaseStatus: 'connected' | 'connecting' | 'offline' | 'error';
  databaseLoading: boolean;
  isDatabaseReady: boolean;
  realtimeConnectionState: RealtimeConnectionState;
  realtimeStatusInfo: RealtimeStatusInfo;
  globalSyncStatus: GlobalSyncVisualStatus;
  reconnectRealtimeNow: () => void;

  // Requirement F: Real-time Cloud Sync Status Management
  syncStatus: DataSyncStatus;
  lastSyncTime: string | null;
  syncError: string | null;
  refreshDatabaseData: (options?: { userInitiated?: boolean; silent?: boolean }) => Promise<void>;

  // User Management (Super Admin Exclusive)
  registerDispatchAccount: (data: { name: string; username: string; phone?: string; email?: string }) => { success: boolean; user?: User; error?: string };
  registerLeaderAccount: (data: { name: string; username: string; phone?: string; contractor: string; area: string; email?: string }) => { success: boolean; user?: User; error?: string };
  registerInstallerAccount: (data: { name: string; username: string; phone: string; email?: string; area?: string }) => Promise<{ success: boolean; user?: User; error?: string }>;
  toggleUserStatus: (userId: string) => { success: boolean; error?: string };
  resetUserPassword: (userId: string) => { success: boolean; newPassword?: string; error?: string };
  deleteUser: (userId: string, reason: string, permanent?: boolean) => Promise<{ success: boolean; error?: string }>;
  updateUser: (userId: string, updates: Partial<User>) => Promise<{ success: boolean; error?: string }>;
  executeComprehensiveDeduplication: () => Promise<DuplicateAuditReport>;

  // Contractors & Coverage Areas
  contractors: Contractor[];
  addContractor: (data: Omit<Contractor, 'id' | 'createdAt'>) => Promise<{ success: boolean; contractor?: Contractor; error?: string }>;
  updateContractor: (id: string, updates: Partial<Contractor>) => Promise<{ success: boolean; error?: string }>;
  deleteContractor: (contractorId: string) => Promise<{ success: boolean; error?: string }>;
  autoRegisterContractors: (contractorsToRegister: Contractor[], newCoverageAreas?: CoverageArea[]) => { addedCount: number; updatedCount: number };
  coverageAreas: CoverageArea[];
  addCoverageArea: (data: Omit<CoverageArea, 'id'>) => Promise<{ success: boolean; area?: CoverageArea; error?: string }>;
  updateCoverageArea: (id: string, updates: Partial<CoverageArea>) => Promise<{ success: boolean; error?: string }>;
  deleteCoverageArea: (areaId: string) => Promise<{ success: boolean; error?: string }>;

  // Root Causes & Technical Reports
  rootCauseCategories: RootCauseCategory[];
  workResultsList: string[];
  updateRootCauseCategories: (
    categories: RootCauseCategory[],
    options?: { forceOverwrite?: boolean }
  ) => Promise<{ success: boolean; error?: string }>;
  saveTechnicalReport: (
    ticketId: string,
    reportData: Omit<TechnicalReport, 'id' | 'ticketId' | 'submittedAt' | 'submittedBy'>
  ) => Promise<{ success: boolean; error?: string; code?: string }>;
  saveProgressReport: (
    ticketId: string,
    data: {
      reportStatus: string;
      reasonReport: string;
      rootCause?: string;
      remarksReport: string;
      reportStatusId?: string;
      reportStatusLabel?: string;
      reasonReportId?: string;
      reasonReportLabel?: string;
      rootcauseId?: string;
      rootcauseLabel?: string;
      idempotencyKey?: string;
      technicalTelemetry?: {
        opticalPowerDbm?: string;
        fatRedamanDbm?: string;
        ontSerialNumber?: string;
        dropcoreLength?: string;
        fatPort?: string;
        usedMaterials?: string;
        photos?: string[];
        photoSlots?: import('../types/index.ts').TechnicalPhotoSlot[];
        customerSignatureUrl?: string;
        customerConsentConfirmed?: boolean;
      };
    }
  ) => Promise<{
    success: boolean;
    error?: string;
    code?: string;
    errorTitle?: string;
    failureReason?: string;
    report?: ProgressReportEntry;
  }>;
  verifyTechnicalReport: (ticketId: string, remarks: string) => Promise<{ success: boolean; error?: string }>;
  bulkVerifyTechnicalReports: (
    ticketIds: string[],
    remarks: string
  ) => Promise<{
    success: boolean;
    succeededCount: number;
    failedCount: number;
    succeededIds: string[];
    failed: Array<{ ticketId: string; error: string }>;
    error?: string;
  }>;
  uploadWoPhotoEvidence: (
    ticketId: string,
    payload: {
      slotKey: import('../types/index.ts').TechnicalPhotoSlotKey;
      title: string;
      fileData: string;
      fileName: string;
      mimeType: string;
      capturedAt: string;
      latitude?: number;
      longitude?: number;
      gpsAccuracyMeters?: number;
      altitudeMeters?: number;
      headingDeg?: number;
      speedMps?: number;
      locationSource?: string;
      permissionStatus?: string;
      geotagStatus?: import('../types/index.ts').GeotagStatus;
      captureMethod?: 'camera' | 'gallery';
      badgeText?: string;
      statusTag?: string;
      clientCaptureId: string;
      woNumber?: string;
      requireLiveCamera?: boolean;
      fieldNotes?: string;
      speedtest?: import('../types/index.ts').SpeedTestMetadata;
    }
  ) => Promise<{
    success: boolean;
    photoSlot?: import('../types/index.ts').TechnicalPhotoSlot;
    houseLocation?: import('../types/index.ts').WorkOrderGeoLocation;
    fatLocation?: import('../types/index.ts').WorkOrderGeoLocation;
    ticket?: Ticket;
    error?: string;
    code?: string;
    offline?: boolean;
  }>;
  updateWoPhotoEvidenceMetadata: (
    ticketId: string,
    slotKey: import('../types/index.ts').TechnicalPhotoSlotKey,
    payload: {
      speedtest?: import('../types/index.ts').SpeedTestMetadata | null;
    }
  ) => Promise<{
    success: boolean;
    photoSlot?: import('../types/index.ts').TechnicalPhotoSlot;
    ticket?: Ticket;
    error?: string;
    code?: string;
  }>;
  checkInWorkOrder: (
    ticketId: string,
    payload: {
      latitude: number;
      longitude: number;
      gpsAccuracyMeters?: number;
      altitudeMeters?: number;
      headingDeg?: number;
      speedMps?: number;
      locationSource?: string;
      permissionStatus?: string;
      clientCaptureId?: string;
      photoSlotId?: string;
      fieldNotes?: string;
    }
  ) => Promise<{
    success: boolean;
    deduplicated?: boolean;
    ticket?: Ticket;
    error?: string;
    code?: string;
  }>;
  deleteWoPhotoEvidence: (
    ticketId: string,
    slotKey: import('../types/index.ts').TechnicalPhotoSlotKey
  ) => Promise<{
    success: boolean;
    ticket?: Ticket;
    error?: string;
  }>;
  startWorkOnTicket: (ticketId: string) => Promise<{ success: boolean; error?: string; ticket?: Ticket }>;
  approveProgressReport: (
    ticketId: string,
    notes: string,
    options?: {
      woAgentStatus?: DispatchApprovalWoAgentStatus;
      remarksAgent?: string;
      remarksSource?: string;
      referencedHistoryId?: string;
      reusedExistingRemarks?: boolean;
      ticketSnapshot?: Ticket;
    }
  ) => Promise<{ success: boolean; error?: string; code?: string; ticket?: Ticket }>;
  bulkApproveProgressReports: (
    ticketIds: string[],
    remarks: string,
    options?: { woAgentStatus?: DispatchApprovalWoAgentStatus; remarksAgent?: string }
  ) => Promise<{
    success: boolean;
    succeededCount: number;
    failedCount: number;
    succeededIds: string[];
    failed: Array<{ ticketId: string; error: string }>;
    error?: string;
  }>;
  rejectProgressReport: (ticketId: string, reason: string) => Promise<{ success: boolean; error?: string }>;
  submitKendalaReport: (
    ticketId: string,
    payload: {
      reasonId?: string;
      reasonLabel: string;
      description: string;
      fileData: string;
      fileName: string;
      mimeType: string;
      targetInstallerStatus?: 'Pending Technical' | 'Failed / Cancelled';
    }
  ) => Promise<{ success: boolean; error?: string; code?: string; ticket?: Ticket }>;

  // Report Dropdown Categories (Report Status, Reason Report, Rootcause)
  reportDropdownCategories: ReportDropdownCategory[];
  isDropdownCategoriesLoading: boolean;
  addReportDropdownCategory: (data: Omit<ReportDropdownCategory, 'id' | 'createdAt'>) => Promise<{ success: boolean; category?: ReportDropdownCategory; error?: string }>;
  updateReportDropdownCategory: (id: string, updates: Partial<ReportDropdownCategory>) => Promise<{ success: boolean; error?: string }>;
  deleteReportDropdownCategory: (id: string, permanent?: boolean) => Promise<{ success: boolean; error?: string }>;
  toggleReportDropdownCategoryActive: (id: string) => Promise<{ success: boolean; error?: string }>;


  // Ticket Operations
  tickets: Ticket[];
  scopedTickets: Ticket[];
  activeTodayTickets: Ticket[];
  scopedActiveTickets: Ticket[];
  overdueTickets: Ticket[];
  exceptionTickets: Ticket[];
  overdueSummary: OverdueSummaryMetrics;
  classificationSummary: WoClassificationSummary;
  ticketMyRepublicCount: number;
  woAssignedTodayCount: number | null;
  isWoAssignedTodayLoading: boolean;
  woAssignedTodayError: string | null;
  woAssignedTodayDateWIB: string | null;
  refreshWoAssignedTodayCount: (options?: { force?: boolean; silent?: boolean }) => Promise<number | null>;
  applyWoAssignedTodayCount: (count: number, operationalDateWIB?: string) => void;
  refreshOverdueTickets: () => Promise<void>;
  refreshActiveTickets: (options?: { userInitiated?: boolean; silent?: boolean }) => Promise<void>;
  refreshTicketById: (ticketId: string) => Promise<Ticket | null>;
  getTicketById: (id: string) => Ticket | undefined;
  createTicket: (ticket: Omit<Ticket, 'id' | 'createdAt' | 'updatedAt' | 'isArchived'>) => Promise<Ticket>;
  updateTicket: (
    id: string,
    updates: Partial<Ticket>,
    reason?: string
  ) => { success: boolean; error?: string; promise?: Promise<{ success: boolean; error?: string; code?: string }> };
  assignTicketPersonnel: (
    ticketId: string,
    leaderName?: string,
    installerName?: string,
    installerId?: string,
    slotTime?: string,
    options?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ) => Promise<AssignmentActionResult>;
  bulkAssignPersonnel: (
    ticketIds: string[],
    leaderName?: string,
    installerName?: string,
    slotTime?: string,
    remarks?: string,
    installerId?: string,
    options?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ) => Promise<AssignmentActionResult>;
  reassignTicketPersonnel: (
    ticketId: string,
    newInstallerName: string,
    reason: string,
    newInstallerId?: string,
    options?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ) => Promise<ReassignActionResult>;
  rescheduleOverdueAppointment: (
    ticketId: string,
    newAppointmentDate: string,
    reason?: string,
    idempotencyKey?: string
  ) => Promise<{
    success: boolean;
    ticket?: Ticket;
    newTicket?: Ticket;
    oldTicket?: Ticket;
    oldAppointmentDate?: string | null;
    newAppointmentDate?: string;
    error?: string;
  }>;
  bulkRescheduleOverdueAppointments: (
    ticketIds: string[],
    newAppointmentDate: string,
    options?: {
      reason?: string;
      slotTime?: string;
      idempotencyKey?: string;
      onProgress?: (job: RescheduleJobState) => void;
    }
  ) => Promise<{
    success: boolean;
    result?: BulkRescheduleResponse;
    job?: RescheduleJobState;
    needsResume?: boolean;
    error?: string;
    code?: string;
  }>;
  previewOverdueImportReschedule: (payload: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
  }) => Promise<{
    success: boolean;
    preview?: RescheduleImportPreviewResponse;
    error?: string;
    code?: string;
  }>;
  startOverdueImportReschedule: (payload: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
    reason?: string;
    idempotencyKey?: string;
    onProgress?: (job: RescheduleJobState) => void;
  }) => Promise<{
    success: boolean;
    result?: BulkRescheduleResponse;
    job?: RescheduleJobState;
    needsResume?: boolean;
    error?: string;
    code?: string;
  }>;
  resumeRescheduleJob: (
    jobId: string,
    options?: { onProgress?: (job: RescheduleJobState) => void }
  ) => Promise<{
    success: boolean;
    result?: BulkRescheduleResponse;
    job?: RescheduleJobState;
    needsResume?: boolean;
    error?: string;
    code?: string;
  }>;
  retryFailedRescheduleJob: (
    jobId: string,
    options?: { onProgress?: (job: RescheduleJobState) => void }
  ) => Promise<{
    success: boolean;
    result?: BulkRescheduleResponse;
    job?: RescheduleJobState;
    needsResume?: boolean;
    error?: string;
    code?: string;
  }>;
  fetchActiveRescheduleJobs: (onlyActive?: boolean) => Promise<RescheduleJobState[]>;
  updateTicketStatus: (ticketId: string, statusAgent?: any, statusInstaller?: any, remarks?: string) => Promise<{ success: boolean; error?: string }>;
  reopenTicket: (
    ticketId: string,
    reason: string
  ) => Promise<{ success: boolean; ticket?: Ticket; error?: string; message?: string }>;
  archiveTicket: (ticketId: string) => Promise<{ success: boolean; error?: string }>;
  restoreTicket: (ticketId: string) => Promise<{ success: boolean; data?: Ticket; error?: string }>;
  deleteTicket: (ticketId: string, reason: string, permanent?: boolean, options?: { silentToast?: boolean }) => Promise<{ success: boolean; error?: string }>;
  bulkDeleteTickets: (
    ticketIds: string[],
    reason: string,
    options?: {
      operationId?: string;
      onProgress?: (op: SoftDeleteOperationState, label: string) => void;
    }
  ) => Promise<{
    success: boolean;
    count: number;
    failedCount?: number;
    operationId?: string;
    operation?: SoftDeleteOperationState;
    needsResume?: boolean;
    error?: string;
  }>;
  deleteCustomerData: (customerId: string, reason: string) => Promise<{ success: boolean; error?: string }>;
  bulkImportTickets: (
    imported: Partial<Ticket>[],
    options?: { duplicatePolicy?: 'skip' | 'update_allowed' | 'review' }
  ) => Promise<{
    success: boolean;
    partialSuccess?: boolean;
    importedCount: number;
    updatedCount?: number;
    duplicatesIgnored: number;
    invalidCount?: number;
    failedCount?: number;
    importedWoNumbers?: string[];
    failedWoNumbers?: string[];
    rejectedDuplicates?: string[];
    distributedCount?: number;
    undistributedCount?: number;
    error?: string;
  }>;
  deleteImportedTicketsByDate: (
    importDate: string,
    reason: string,
    options?: {
      operationId?: string;
      onProgress?: (op: SoftDeleteOperationState, label: string) => void;
    }
  ) => Promise<{
    success: boolean;
    count: number;
    failedCount?: number;
    operationId?: string;
    operation?: SoftDeleteOperationState;
    needsResume?: boolean;
    error?: string;
  }>;

  // Live Chat
  ticketMessages: TicketMessage[];
  totalLiveChatUnreadCount: number;
  liveChatUnreadTicketsCount: number;
  liveChatReconnectVersion: number;
  unreadSummaryError: string | null;
  refreshLiveChatUnreadSummary: (options?: { force?: boolean }) => Promise<boolean>;
  presenceByUserId: Record<string, UserPresenceInfo>;
  typingByTicketId: Record<string, TypingIndicatorInfo[]>;
  sendTicketMessage: (ticketId: string, text: string, attachments?: ChatAttachment[], category?: string, options?: { clientMessageId?: string }) => Promise<{ success: boolean; error?: string; code?: string; message?: TicketMessage; hasProgressTrigger?: boolean }>;
  retryTicketMessage: (localMessageId: string) => Promise<{ success: boolean; error?: string; message?: TicketMessage; hasProgressTrigger?: boolean }>;
  sendTypingIndicator: (ticketId: string, isTyping: boolean) => Promise<void>;
  loadOlderTicketMessages: (ticketId: string, beforeCursor?: string, limit?: number, beforeId?: string) => Promise<{ messages: TicketMessage[]; hasMore: boolean; nextCursor: string | null; nextCursorCreatedAt?: string | null; nextCursorId?: string | null; isComplete?: boolean; truncated?: boolean; error?: string }>;
  getTicketPaginationCursor?: (ticketId: string) => { hasMore: boolean; nextCursor: string | null; nextCursorCreatedAt: string | null; nextCursorId: string | null } | null;
  uploadChatAttachment: (ticketId: string, file: File) => Promise<{ success: boolean; attachment?: ChatAttachment; error?: string }>;
  getMessagesForTicket: (ticketId: string) => TicketMessage[];
  refreshMessagesForTicket: (
    ticketId: string,
    options?: { signal?: AbortSignal }
  ) => Promise<{
    ok?: boolean;
    messages: TicketMessage[];
    hasProgressTrigger: boolean;
    hasMore?: boolean;
    nextCursor?: string | null;
    nextCursorCreatedAt?: string | null;
    nextCursorId?: string | null;
    isComplete?: boolean;
    truncated?: boolean;
    error?: string;
    aborted?: boolean;
  }>;
  markTicketMessagesAsRead: (ticketId: string) => void;
  getTicketUnreadCount: (ticketId: string) => number;
  getTicketAuthoritativeChatCount: (ticketId: string) => number | null;

  // Contact Center Chat Categories
  chatCategories: ChatCategoryConfig[];
  addChatCategory: (category: Omit<ChatCategoryConfig, 'id' | 'createdAt'>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  updateChatCategory: (id: string, updates: Partial<ChatCategoryConfig>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  deleteChatCategory: (id: string, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  toggleChatCategoryActive: (id: string, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  setTicketChatCategory: (ticketId: string, category: string) => Promise<boolean>;

  // Hierarchical Droplist Management (Level 1: Status WO -> Level 2: Reason WO -> Level 3: Remarks)
  hierarchicalStatuses: HierarchicalStatus[];
  saveHierarchicalDroplistsDirect: (
    statuses: HierarchicalStatus[],
    actionLabel?: string,
    options?: { forceOverwrite?: boolean }
  ) => Promise<{ success: boolean; error?: string }>;
  addHierarchicalStatus: (status: Omit<HierarchicalStatus, 'id' | 'reasons'>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  updateHierarchicalStatus: (id: string, updates: Partial<HierarchicalStatus>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  deleteHierarchicalStatus: (id: string, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  addHierarchicalReason: (statusId: string, reason: Omit<HierarchicalReason, 'id' | 'statusId' | 'remarks'>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  updateHierarchicalReason: (statusId: string, reasonId: string, updates: Partial<HierarchicalReason>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  deleteHierarchicalReason: (statusId: string, reasonId: string, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  moveHierarchicalReason: (fromStatusId: string, toStatusId: string, reasonId: string, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  addHierarchicalRemark: (statusId: string, reasonId: string, remark: Omit<HierarchicalRemark, 'id' | 'reasonId'>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  updateHierarchicalRemark: (statusId: string, reasonId: string, remarkId: string, updates: Partial<HierarchicalRemark>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  deleteHierarchicalRemark: (statusId: string, reasonId: string, remarkId: string, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  getReasonsForStatus: (statusName: string) => HierarchicalReason[];
  getRemarksForReason: (statusName: string, reasonName: string) => HierarchicalRemark[];
  reconcileDroplistsNow: (options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; changedCount: number; message: string }>;


  // WhatsApp Operations
  templates: WhatsAppTemplate[];
  createTemplate: (template: Omit<WhatsAppTemplate, 'id' | 'version' | 'lastUpdated'>) => Promise<{ success: boolean; data?: WhatsAppTemplate; error?: string }>;
  updateTemplate: (id: string, updates: Partial<WhatsAppTemplate>) => Promise<{ success: boolean; error?: string }>;
  deleteTemplate: (id: string) => Promise<{ success: boolean; error?: string }>;
  getWhatsAppPreviewForTicket: (ticketId: string, templateId?: string) => { text: string; url: string; error?: string; missingVars: string[] };
  recordWhatsAppOpened: (ticketId: string, url: string, messageBody: string) => void;
  recordWhatsAppConfirmed: (ticketId: string, notes: string) => void;
  recordWhatsAppReschedule: (ticketId: string, notes: string) => void;
  recordWhatsAppUnreachable: (ticketId: string, notes: string) => void;

  // Workflows
  workflowRules: WorkflowRule[];
  toggleWorkflowRule: (ruleId: string, enabled: boolean, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  updateWorkflowRule: (ruleId: string, updates: Partial<WorkflowRule>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;

  // Header Mappings & Central Canonical Field Engine
  headerMappings: HeaderMapping[];
  updateHeaderMapping: (field: string, aliases: string[], options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  canonicalFields: CanonicalFieldConfig[];
  updateCanonicalFieldConfig: (field: string, updates: Partial<CanonicalFieldConfig>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;

  // Audit Logs & Activity
  auditLogs: AuditLog[];
  addAuditLog: (action: string, entity: AuditLog['entity'], entityId: string, details: string) => void;
  ticketActivities: TicketActivity[];
  waLogs: WhatsAppMessageLog[];

  // Google Sheets Auto-Sync
  googleSheetsConfig: GoogleSheetsConfig;
  updateGoogleSheetsConfig: (updates: Partial<GoogleSheetsConfig>, options?: { forceOverwrite?: boolean }) => Promise<{ success: boolean; error?: string }>;
  syncGoogleSheetsNow: (direction?: 'both' | 'export_only' | 'import_only') => Promise<SheetSyncResult>;

  // Helpers
  leadersList: string[];
  installersList: string[];
  contractorsList: string[];
  areasList: string[];

  // Toast Notifications
  toast: {
    success: (message: string, title?: string, duration?: number) => string;
    error: (message: string, title?: string, duration?: number) => string;
    warning: (message: string, title?: string, duration?: number) => string;
    info: (message: string, title?: string, duration?: number) => string;
  };
  showToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info', title?: string, duration?: number) => string;

  // Offline Sync Center
  openOfflineSyncCenter: () => void;

  // Central Database Sync & Health
  isDataLoading: boolean;
  dataLoadError: string | null;
  loadCentralData: (options?: { userInitiated?: boolean; silent?: boolean }) => Promise<void>;
  syncStage: 'idle' | 'phase1_critical' | 'phase2_secondary' | 'phase3_background' | 'complete';
  isProgressiveHydrating: boolean;
  markTicketEditing: (ticketId: string | null | undefined, isEditing: boolean) => void;
  revalidateWoView: (viewKey: string, options?: { force?: boolean; userInitiated?: boolean; silent?: boolean }) => Promise<void>;
  loadTicketDetailOnDemand: (ticketId: string) => Promise<{ ticket?: Ticket; messages?: TicketMessage[]; activities?: any[] } | null>;
  completeMandatoryPasswordChange: (payload: {
    user: User;
    token?: string;
    accessToken?: string;
    refreshToken?: string;
    sessionId?: string;
    sessionVersion?: number;
  }) => Promise<void>;
  applyRotatedPasswordSession: (payload: {
    user: User;
    token?: string;
    accessToken?: string;
    refreshToken?: string;
    sessionId?: string;
    sessionVersion?: number;
  }) => Promise<void>;
  staffNotifications: StaffNotification[];
  staffNotificationUnreadCount: number;
  refreshStaffNotifications: () => Promise<void>;
  markStaffNotificationReadInApp: (id: string) => Promise<void>;
  markAllStaffNotificationsReadInApp: () => Promise<void>;
  dismissStaffNotificationInApp: (id: string) => Promise<void>;
  staffAccessMode: StaffAccessMode;
  activeLeaveInfo: ActiveLeaveAccessInfo | null;
  leaveAccessVerificationError: StaffLeaveAccessVerificationError | null;
  applyLeaveAccessState: (payload: {
    accessMode?: StaffAccessMode | string | null;
    activeLeave?: ActiveLeaveAccessInfo | null;
    verificationFailed?: boolean;
    error?: StaffLeaveAccessVerificationError | null;
  }) => void;
}

const STORAGE_KEYS = {
  USERS: 'morajaws_users_v4',
  TICKETS: 'morajaws_tickets_v4',
  CONTRACTORS: 'morajaws_contractors_v4',
  COVERAGE_AREAS: 'morajaws_coverage_areas_v4',
  ROOT_CAUSES: 'morajaws_root_causes_v4',
  MESSAGES: 'morajaws_messages_v4',
  TEMPLATES: 'morajaws_wa_templates_v4',
  WORKFLOWS: 'morajaws_workflows_v4',
  AUDIT: 'morajaws_audit_logs_v4',
  WA_LOGS: 'morajaws_wa_logs_v4',
  MAPPINGS: 'morajaws_mappings_v4',
  CANONICAL_FIELDS: 'morajaws_canonical_fields_v4',
  SHEETS_CONFIG: 'morajaws_sheets_config_v4'
};

// Purge legacy v1/v2/v3 sample storage keys on script evaluation (never touch morajaws_tickets_v4 before safe migration)
try {
  const legacyKeys = [
    'morajaws_users_v3', 'morajaws_tickets_v3', 'morajaws_contractors_v3',
    'morajaws_coverage_areas_v3', 'morajaws_messages_v3', 'morajaws_audit_logs_v3',
    'morajaws_wa_logs_v3', 'morajaws_users_v2', 'morajaws_tickets_v2',
    'morajaws_contractors_v2', 'morajaws_messages_v2'
  ];
  legacyKeys.forEach(k => safeLocalStorageRemove(k));
} catch (e) {}

export const normalizeContractor = (c: any): Contractor => {
  if (!c) return { id: '', name: '', code: '', coverageAreas: [], active: true, createdAt: '' };
  const rawAreas = c.coverageAreas ?? c.coverage_areas ?? [];
  const coverageAreas = Array.isArray(rawAreas) ? rawAreas.filter(Boolean).map(String) : [];
  return {
    ...c,
    id: String(c.id ?? ''),
    name: String(c.name ?? ''),
    code: String(c.code ?? ''),
    coverageAreas,
    leaderName: c.leaderName ?? c.leader_name ?? '',
    leaderPhone: c.leaderPhone ?? c.leader_phone ?? '',
    leaderEmail: c.leaderEmail ?? c.leader_email ?? ''
  };
};

export const deduplicateContractors = (list: Contractor[]): Contractor[] => {
  if (!Array.isArray(list)) return [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const result: Contractor[] = [];

  for (const raw of list) {
    if (!raw) continue;
    const c = normalizeContractor(raw);
    if (!c.name) continue;
    const cleanId = (c.id || '').trim();
    const cleanName = c.name.trim().toLowerCase();

    if (cleanId && seenIds.has(cleanId)) continue;
    if (cleanName && seenNames.has(cleanName)) continue;

    if (cleanId) seenIds.add(cleanId);
    if (cleanName) seenNames.add(cleanName);

    result.push(c);
  }
  return result;
};

export const UNAUTHENTICATED_USER: User = {
  id: '',
  name: 'Tamu',
  username: '',
  role: 'installer',
  active: false,
  createdAt: '2026-01-01T00:00:00Z'
};

export const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { toast, showToast } = useToast();
  const {
    startDataLoadingOperation,
    updateDataLoadingOperationProgress,
    completeDataLoadingOperation,
    failDataLoadingOperation,
    removeBackgroundOperation
  } = useAnimation();
  const { isOnline, enqueueChange, registerAppSyncHandler, setIsOfflineModalOpen } = useOfflineSync();
  const [isDataLoading, setIsDataLoading] = useState<boolean>(false);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [loginFlashError, setLoginFlashError] = useState<LoginFlashError | null>(null);
  const clearLoginFlashError = () => setLoginFlashError(null);
  const [installerAutoGpsStage, setInstallerAutoGpsStage] = useState<string | null>(null);
  const [installerAttendanceCleared, setInstallerAttendanceCleared] = useState<boolean>(false);
  const [installerGpsFailure, setInstallerGpsFailure] = useState<InstallerGpsFailureState | null>(null);
  const [installerGpsRetryBusy, setInstallerGpsRetryBusy] = useState<boolean>(false);
  const autoGpsAttemptKeyRef = useRef<string>('');
  const lastGpsDialogErrorKeyRef = useRef<string>('');

  const mapGpsReasonToLocationStatus = (reason?: string | null): string => {
    switch (reason) {
      case 'GPS_PERMISSION_DENIED':
      case 'PERMISSION_DENIED':
        return 'Permission Denied';
      case 'GPS_TIMEOUT':
        return 'No Signal';
      case 'GPS_POSITION_UNAVAILABLE':
      case 'GPS_COORDINATE_INVALID':
      case 'GPS_UNAVAILABLE':
        return 'GPS Disabled';
      default:
        return 'Waiting for GPS';
    }
  };

  const openInstallerGpsFailureDialog = (override?: Partial<InstallerGpsFailureState>) => {
    const snap = installerGpsTracker.getSnapshot();
    const reason = override?.reason || 'GPS_POSITION_UNAVAILABLE';
    const locationStatus = override?.locationStatus || snap.locationStatus || mapGpsReasonToLocationStatus(reason);
    const errorMessage =
      override?.errorMessage ||
      snap.errorMessage ||
      'GPS perangkat belum aktif atau belum tersinkron ke server. Aktifkan izin lokasi dan GPS lalu tekan Retry.';
    setInstallerGpsFailure({
      reason,
      locationStatus,
      errorMessage,
      actionHint:
        override?.actionHint ||
        'Data akun, draft laporan, foto, dan chat Anda tetap tersimpan aman. Aktifkan izin lokasi browser lalu tekan Retry GPS.',
      isDialogOpen: true,
      occurredAt: override?.occurredAt || new Date().toISOString()
    });
  };

  const closeInstallerGpsFailureDialog = () => {
    setInstallerGpsFailure(prev => (prev ? { ...prev, isDialogOpen: false } : null));
  };

  const notifyGpsVerificationRequiredIfNeeded = (code?: string, errMsg?: string) => {
    if (code !== 'INSTALLER_GPS_VERIFICATION_REQUIRED') return false;
    const snap = installerGpsTracker.getSnapshot();
    openInstallerGpsFailureDialog({
      reason:
        snap.locationStatus === 'Permission Denied'
          ? 'GPS_PERMISSION_DENIED'
          : snap.locationStatus === 'No Signal'
          ? 'GPS_TIMEOUT'
          : snap.locationStatus === 'GPS Disabled'
          ? 'GPS_POSITION_UNAVAILABLE'
          : 'MONITORING_SYNC_FAILED',
      locationStatus: snap.locationStatus || 'Waiting for GPS',
      errorMessage:
        errMsg ||
        'Verifikasi GPS perangkat wajib aktif sebelum melakukan aksi operasional. Aktifkan GPS lalu tekan Retry.',
      actionHint:
        'Draft, foto, dan percakapan Anda tetap aman dan tidak terhapus. Aktifkan lokasi perangkat lalu tekan Retry GPS.'
    });
    return true;
  };

  const retryInstallerGpsPairing = async (): Promise<{ ok: boolean; errorMessage?: string }> => {
    const user = currentUserRef.current;
    if (!isLoggedInRef.current || !user?.id || user.role !== 'installer') {
      return { ok: false, errorMessage: 'Sesi Installer tidak aktif.' };
    }
    if (installerGpsRetryBusy) {
      return { ok: false, errorMessage: 'Proses verifikasi ulang GPS sedang berjalan.' };
    }

    let sessionIdFromStorage: string | null = null;
    let tokenFromStorage: string | null = null;
    try {
      const rawSess = safeLocalStorageGet('morajaws_auth_session');
      if (rawSess) {
        const parsed = JSON.parse(rawSess);
        sessionIdFromStorage = parsed?.sessionId || null;
        tokenFromStorage = parsed?.accessToken || parsed?.token || null;
      }
    } catch {}

    const activeSnapSessionId = installerGpsTracker.getSnapshot().sessionId;
    const reusedSessionId = String(sessionIdFromStorage || activeSnapSessionId || '').trim() || null;

    setInstallerGpsRetryBusy(true);
    try {
      const gpsResult = await installerGpsTracker.performAutomaticInitialGpsSync({
        userId: user.id,
        role: user.role,
        sessionId: reusedSessionId,
        accessToken: tokenFromStorage,
        onStageChange: (_stageKey, label) => {
          setInstallerAutoGpsStage(label);
        }
      });
      setInstallerAutoGpsStage(null);

      if (gpsResult.ok) {
        lastGpsDialogErrorKeyRef.current = '';
        setInstallerGpsFailure(null);
        toast.success(
          'GPS perangkat terhubung dan tersinkron ke Monitoring Maps.',
          'GPS Terverifikasi',
          { withSound: true }
        );
        return { ok: true };
      }

      const nextStatus = mapGpsReasonToLocationStatus(gpsResult.reason);
      const errMsg =
        gpsResult.errorMessage ||
        'Gagal menghubungkan GPS perangkat. Pastikan izin lokasi dan GPS aktif lalu coba lagi.';
      setInstallerGpsFailure({
        reason: gpsResult.reason || 'GPS_POSITION_UNAVAILABLE',
        locationStatus: nextStatus,
        errorMessage: errMsg,
        actionHint: gpsResult.actionHint,
        isDialogOpen: true,
        occurredAt: new Date().toISOString()
      });
      return { ok: false, errorMessage: errMsg };
    } finally {
      setInstallerGpsRetryBusy(false);
    }
  };
  const [syncStage, setSyncStage] = useState<'idle' | 'phase1_critical' | 'phase2_secondary' | 'phase3_background' | 'complete'>('idle');
  const [isProgressiveHydrating, setIsProgressiveHydrating] = useState<boolean>(false);
  const lastDeltaWatermarkRef = useRef<string>(new Date().toISOString());
  const deltaRecoveryCursorRef = useRef<string | null>(null);
  const deltaRecoverySinceRef = useRef<string | null>(null);
  const deltaRecoveryAttemptsRef = useRef<number>(0);
  const deltaRecoveryStalledRef = useRef<boolean>(false);
  const syncRetryCountRef = useRef<number>(0);
  const consecutiveSyncErrorToastShownRef = useRef<boolean>(false);
  const lastRolePermVersionRef = useRef<number | null>(null);
  const lastGlobalConfigVersionRef = useRef<string | number | null>(null);
  const protectedEditNotifiedRef = useRef<Set<string>>(new Set());
  const centralBootAbortRef = useRef<AbortController | null>(null);
  const deltaSyncAbortRef = useRef<AbortController | null>(null);
  const deltaSyncRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deltaSyncInFlightRef = useRef<boolean>(false);
  const scheduleNextDeltaPollRef = useRef<(() => void) | null>(null);
  const phase3IdleTimerRef = useRef<number | null>(null);
  const syncSeqGuardRef = useRef<SequenceGuard>(new SequenceGuard());
  const explicitDataReloadRef = useRef<boolean>(false);
  const initialSyncDoneRef = useRef<boolean>(false);

  const cancelPendingDeltaRetry = () => {
    if (deltaSyncRetryTimerRef.current) {
      clearTimeout(deltaSyncRetryTimerRef.current);
      deltaSyncRetryTimerRef.current = null;
    }
  };

  const getAuthHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    try {
      const sessionStr = safeLocalStorageGet('morajaws_auth_session');
      if (sessionStr) {
        const sess = JSON.parse(sessionStr);
        if (sess.token) headers['Authorization'] = `Bearer ${sess.token}`;
      }
    } catch (e) {}
    return headers;
  };

  const hasActiveAuthSession = (): boolean =>
    Boolean(
      getAuthHeaders()['Authorization'] ||
        isLoggedInRef.current ||
        safeLocalStorageGet('morajaws_logged_in') === 'true'
    );

  // Supabase PostgreSQL Real-time Sync & Connectivity Status
  const [databaseStatus, setDatabaseStatus] = useState<'connected' | 'connecting' | 'offline' | 'error'>('connecting');
  const [databaseLoading, setDatabaseLoading] = useState<boolean>(true);
  const [isDatabaseReady, setIsDatabaseReady] = useState<boolean>(false);

  // Requirement F: Real-time Cloud Sync Lifecycle Status
  const [syncStatus, setSyncStatus] = useState<DataSyncStatus>(navigator.onLine ? 'LOADING' : 'OFFLINE');
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Global Super Admin Configs: Dynamic RBAC & 409 OCC Conflict State
  const [rolePermissions, setRolePermissions] = useState<Record<UserRole, string[]>>(() => getRolePermissionsSnapshot());
  const [rolePermissionsVersion, setRolePermissionsVersion] = useState<number>(1);
  const [globalConflict, setGlobalConflict] = useState<GlobalConfigConflictDetails | null>(null);
  const pendingGlobalMutationRef = useRef<{
    key: string;
    retry: () => Promise<{ success: boolean; error?: string }>;
  } | null>(null);

  const [users, setUsers] = useState<User[]>([]);

  const [currentUser, setCurrentUser] = useState<User>(() => {
    try {
      const stored = safeLocalStorageGet('morajaws_logged_in');
      const sessionStr = safeLocalStorageGet('morajaws_auth_session');
      if (stored === 'true' && sessionStr) {
        const session = JSON.parse(sessionStr);
        if (session && session.userId && session.role) {
          return {
            id: session.userId,
            name: session.name || session.username,
            username: session.username,
            role: session.role,
            contractor: session.contractor,
            contractorId: session.contractorId,
            area: session.area,
            email: session.email || `${session.username}@morajaws.net`,
            phone: session.phone,
            active: session.active !== false,
            createdAt: session.loginAt || new Date().toISOString()
          };
        }
      }
    } catch (e) {}
    return UNAUTHENTICATED_USER;
  });

  const [contractors, setContractors] = useState<Contractor[]>(() =>
    deduplicateContractors(DEFAULT_CONTRACTORS)
  );

  const [coverageAreas, setCoverageAreas] = useState<CoverageArea[]>(() => DEFAULT_COVERAGE_AREAS);

  const [rootCauseCategories, setRootCauseCategories] = useState<RootCauseCategory[]>(
    () => DEFAULT_ROOT_CAUSE_CATEGORIES
  );

  const workResultsList = DEFAULT_WORK_RESULTS;

  // Authoritative ticket state is hydrated strictly from Supabase PostgreSQL (never localStorage morajaws_tickets_v4)
  const [tickets, setTickets] = useState<Ticket[]>([]);

  const [ticketMessages, setTicketMessages] = useState<TicketMessage[]>([]);

  const [templates, setTemplates] = useState<WhatsAppTemplate[]>(() => DEFAULT_WHATSAPP_TEMPLATES);

  const [workflowRules, setWorkflowRules] = useState<WorkflowRule[]>(() => DEFAULT_WORKFLOW_RULES);

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [ticketActivities, setTicketActivities] = useState<TicketActivity[]>([]);

  const [waLogs, setWaLogs] = useState<WhatsAppMessageLog[]>([]);

  const [headerMappings, setHeaderMappings] = useState<HeaderMapping[]>(() => STANDARD_HEADER_MAPPINGS);

  const [reportDropdownCategories, setReportDropdownCategories] = useState<ReportDropdownCategory[]>(
    () => INITIAL_REPORT_DROPDOWN_CATEGORIES
  );

  const [isDropdownCategoriesLoading, setIsDropdownCategoriesLoading] = useState(true);

  // Contact Center Chat Categories state (hydrated from Supabase global config)
  const [chatCategories, setChatCategories] = useState<ChatCategoryConfig[]>(() => INITIAL_CHAT_CATEGORIES);

  // Hierarchical Droplists (Status -> Reason -> Remarks) state (hydrated from Supabase global config)
  const [hierarchicalStatuses, setHierarchicalStatuses] = useState<HierarchicalStatus[]>(
    () => INITIAL_HIERARCHICAL_DROPLISTS
  );

  const [canonicalFields, setCanonicalFields] = useState<CanonicalFieldConfig[]>(() => MASTER_CANONICAL_FIELDS);
  const [staffNotifications, setStaffNotifications] = useState<StaffNotification[]>([]);
  const [staffAccessMode, setStaffAccessMode] = useState<StaffAccessMode>('NORMAL');
  const [activeLeaveInfo, setActiveLeaveInfo] = useState<ActiveLeaveAccessInfo | null>(null);
  const [leaveAccessVerificationError, setLeaveAccessVerificationError] =
    useState<StaffLeaveAccessVerificationError | null>(null);
  const staffAccessModeRef = useRef<StaffAccessMode>('NORMAL');
  staffAccessModeRef.current = staffAccessMode;
  const leaveAccessVerificationErrorRef = useRef<StaffLeaveAccessVerificationError | null>(null);
  leaveAccessVerificationErrorRef.current = leaveAccessVerificationError;

  const applyLeaveAccessState = (payload: {
    accessMode?: StaffAccessMode | string | null;
    activeLeave?: ActiveLeaveAccessInfo | null;
    verificationFailed?: boolean;
    error?: StaffLeaveAccessVerificationError | null;
    roleOverride?: UserRole | string | null;
  }) => {
    const effectiveRole = String(payload.roleOverride || currentUserRef.current?.role || '')
      .trim()
      .toLowerCase();
    const isSubjectRole = effectiveRole === 'dispatch' || effectiveRole === 'installer';

    if (!isSubjectRole) {
      staffAccessModeRef.current = 'NORMAL';
      leaveAccessVerificationErrorRef.current = null;
      setStaffAccessMode('NORMAL');
      setActiveLeaveInfo(null);
      setLeaveAccessVerificationError(null);
      return;
    }

    if (payload.verificationFailed) {
      const errObj: StaffLeaveAccessVerificationError = payload.error || {
        code: 'STAFF_LEAVE_STATUS_UNAVAILABLE',
        message:
          'Sistem sementara tidak dapat memverifikasi status jadwal izin/libur Anda. Akses operasional ditahan sampai layanan pulih.'
      };
      staffAccessModeRef.current = 'NORMAL';
      leaveAccessVerificationErrorRef.current = errObj;
      setStaffAccessMode('NORMAL');
      setActiveLeaveInfo(null);
      setLeaveAccessVerificationError(errObj);
      setTickets([]);
      resetTicketMessages();
      processedChatMessageLedgerRef.current.clear();
      ticketChatCountInfoRef.current.clear();
      pendingTicketChatMetaRef.current.clear();
      partialHistoryTicketIdsRef.current.clear();
      completeHistoryTicketIdsRef.current.clear();
      ticketPaginationCursorRef.current.clear();
      setServerUnreadByTicket(null);
      installerGpsTracker.stopTracking();
      setInstallerAutoGpsStage(null);
      setInstallerGpsFailure(null);
      return;
    }

    const nextMode: StaffAccessMode =
      payload.accessMode === 'LEAVE_RESTRICTED' ? 'LEAVE_RESTRICTED' : 'NORMAL';
    staffAccessModeRef.current = nextMode;
    leaveAccessVerificationErrorRef.current = null;
    setStaffAccessMode(nextMode);
    setActiveLeaveInfo(nextMode === 'LEAVE_RESTRICTED' ? payload.activeLeave || null : null);
    setLeaveAccessVerificationError(null);

    if (nextMode === 'LEAVE_RESTRICTED') {
      setTickets([]);
      resetTicketMessages();
      processedChatMessageLedgerRef.current.clear();
      ticketChatCountInfoRef.current.clear();
      pendingTicketChatMetaRef.current.clear();
      partialHistoryTicketIdsRef.current.clear();
      completeHistoryTicketIdsRef.current.clear();
      ticketPaginationCursorRef.current.clear();
      setServerUnreadByTicket(null);
      setKpiSummary(null);
      installerGpsTracker.stopTracking();
      setInstallerAutoGpsStage(null);
      setInstallerGpsFailure(null);
    }
  };

  const mergeStaffNotificationsList = (
    prev: StaffNotification[],
    incoming: StaffNotification[]
  ): StaffNotification[] => {
    const map = new Map<string, StaffNotification>();
    for (const item of prev) {
      if (item && item.id && !item.isDismissed) {
        map.set(item.id, item);
      }
    }
    for (const item of incoming) {
      if (!item || !item.id) continue;
      if (item.isDismissed) {
        map.delete(item.id);
      } else {
        const existing = map.get(item.id);
        map.set(item.id, existing ? { ...existing, ...item } : item);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
      .slice(0, 80);
  };

  const refreshStaffNotifications = async (): Promise<void> => {
    if (!isLoggedInRef.current || !hasActiveAuthSession()) return;
    try {
      const res = await getStaffNotificationsApi({ limit: 50 });
      if (Array.isArray(res.notifications)) {
        setStaffNotifications(
          res.notifications
            .filter(n => n && n.id && !n.isDismissed)
            .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
        );
      }
    } catch {
      // Non-fatal (also handles pre-migration 503 SCHEMA_NOT_INITIALIZED silently)
    }
  };

  const markStaffNotificationReadInApp = async (id: string): Promise<void> => {
    const cleanId = String(id || '').replace(/^staff_notif:/, '').trim();
    if (!cleanId) return;
    const nowIso = new Date().toISOString();
    setStaffNotifications(prev =>
      prev.map(n => (n.id === cleanId ? { ...n, isRead: true, readAt: n.readAt || nowIso } : n))
    );
    try {
      await markStaffNotificationReadApi(cleanId);
    } catch {
      // Keep optimistic state if offline/transient
    }
  };

  const markAllStaffNotificationsReadInApp = async (): Promise<void> => {
    const nowIso = new Date().toISOString();
    setStaffNotifications(prev => prev.map(n => ({ ...n, isRead: true, readAt: n.readAt || nowIso })));
    try {
      await markAllStaffNotificationsReadApi();
    } catch {
      // Ignore transient network failures
    }
  };

  const dismissStaffNotificationInApp = async (id: string): Promise<void> => {
    const cleanId = String(id || '').replace(/^staff_notif:/, '').trim();
    if (!cleanId) return;
    setStaffNotifications(prev => prev.filter(n => n.id !== cleanId));
    try {
      await dismissStaffNotificationApi(cleanId);
    } catch {
      // Ignore transient network failures
    }
  };

  const staffNotificationUnreadCount = staffNotifications.filter(n => !n.isRead && !n.isDismissed).length;

  const inFlightAssignmentKeysRef = useRef<Set<string>>(new Set());
  const progressReportInFlightRef = useRef<Set<string>>(new Set());
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    try {
      const stored = safeLocalStorageGet('morajaws_logged_in');
      const session = safeLocalStorageGet('morajaws_auth_session');
      if (stored === 'true' && session) {
        return true;
      }
    } catch (e) {}
    return false;
  });

  const isLoggedInRef = React.useRef<boolean>(isLoggedIn);
  isLoggedInRef.current = isLoggedIn;

  const currentUserRef = React.useRef<User>(currentUser);
  currentUserRef.current = currentUser;

  const authEpochRef = useRef<SessionEpochTracker>(new SessionEpochTracker());
  const activeSessionIdRef = useRef<string | null>(readStoredAuthCredentials().sessionId || null);
  const logoutPromiseRef = useRef<Promise<{ success: boolean; error?: string }> | null>(null);
  if (authEpochRef.current.getEpoch() === 0 && (currentUser?.id || activeSessionIdRef.current)) {
    authEpochRef.current.updateIdentity({
      userId: currentUser?.id || null,
      sessionId: activeSessionIdRef.current
    });
  }

  // Debounced sanitized IndexedDB offline fallback mirror (NEVER writes unauthenticated or cross-user cache)
  useEffect(() => {
    const activeUid = isLoggedInRef.current ? currentUserRef.current?.id : '';
    if (!activeUid || !tickets || tickets.length === 0) return;
    const capturedEpoch = authEpochRef.current.getEpoch();
    const timer = window.setTimeout(() => {
      if (!authEpochRef.current.isCurrent(capturedEpoch, activeUid) || !isLoggedInRef.current) return;
      const sanitized = tickets.slice(0, 500).map(t => stripBase64BlobsFromTicket(t));
      saveTicketsOffline(sanitized, 500, activeUid).catch(e =>
        console.warn('Failed saving sanitized offline tickets to IndexedDB', e)
      );
    }, 800);
    return () => window.clearTimeout(timer);
  }, [tickets, isLoggedIn, currentUser?.id]);

  // Mirror lightweight master data catalogs into IndexedDB ONLY when authenticated
  useEffect(() => {
    if (!isLoggedIn || !currentUser?.id) return;
    cacheMasterData({
      contractors,
      users,
      coverageAreas,
      rootCauses: rootCauseCategories
    }).catch(e => console.warn('Failed caching master data to IndexedDB', e));
  }, [isLoggedIn, currentUser?.id, contractors, users, coverageAreas, rootCauseCategories]);

  // Load offline tickets from IndexedDB on startup ONLY when authenticated AND owner user ID matches
  useEffect(() => {
    async function loadFromIndexedDb() {
      try {
        const creds = readStoredAuthCredentials();
        const activeUid = creds.userId;
        if (!activeUid || safeLocalStorageGet('morajaws_logged_in') !== 'true') {
          return;
        }
        const capturedEpoch = authEpochRef.current.getEpoch();
        const [offlineList, cacheOwner] = await Promise.all([
          getOfflineTickets(),
          getOfflineTicketsOwner()
        ]);
        if (!authEpochRef.current.isCurrent(capturedEpoch, activeUid)) return;
        if (!cacheOwner || cacheOwner !== activeUid) {
          await clearOfflineTickets().catch(() => {});
          return;
        }
        if (!offlineList || offlineList.length === 0) return;
        const isOfflineStart = typeof navigator !== 'undefined' && !navigator.onLine;
        const relevantOffline = isOfflineStart
          ? offlineList
          : offlineList.filter(t => (t as any)?._offlineSyncStatus === 'pending');
        if (relevantOffline.length > 0) {
          setTickets(prev => {
            const existingMap = new Map(prev.map(t => [t.id, t]));
            relevantOffline.forEach(t => existingMap.set(t.id, stripBase64BlobsFromTicket(t)));
            return Array.from(existingMap.values());
          });
        }
      } catch (e) {
        console.warn('Failed loading offline tickets from IndexedDB', e);
      }
    }
    loadFromIndexedDb();
  }, []);

  const ticketsRef = React.useRef<Ticket[]>(tickets);
  ticketsRef.current = tickets;

  const ticketMessagesRef = React.useRef<TicketMessage[]>([]);
  const ticketMessagesStoreRef = React.useRef<ReturnType<typeof createTicketMessagesSnapshotStore> | null>(null);
  if (!ticketMessagesStoreRef.current) {
    ticketMessagesStoreRef.current = createTicketMessagesSnapshotStore([], next => {
      ticketMessagesRef.current = next;
      setTicketMessages(next);
    });
  }
  const commitTicketMessages = React.useCallback(
    (updater: (prev: TicketMessage[]) => TicketMessage[]): TicketMessage[] => {
      return ticketMessagesStoreRef.current!.apply(updater);
    },
    []
  );
  const resetTicketMessages = React.useCallback(() => {
    ticketMessagesStoreRef.current!.reset();
  }, []);

  const processedChatMessageLedgerRef = React.useRef(createProcessedChatMessageLedger());
  const ticketChatCountInfoRef = React.useRef<Map<string, TicketChatCountInfo>>(new Map());
  const pendingTicketChatMetaRef = React.useRef<Map<string, TicketChatMetadataFields>>(new Map());
  const partialHistoryTicketIdsRef = React.useRef<Set<string>>(new Set());
  const completeHistoryTicketIdsRef = React.useRef<Set<string>>(new Set());
  const ticketPaginationCursorRef = React.useRef<
    Map<string, { hasMore?: boolean; nextCursor: string | null; nextCursorCreatedAt: string | null; nextCursorId: string | null }>
  >(new Map());
  const LIVECHAT_INITIAL_HISTORY_LIMIT = 50;

  const getTicketPaginationCursor = React.useCallback((ticketId: string) => {
    const cleanId = String(ticketId || '').trim();
    if (!cleanId) return null;
    const matched = ticketsRef.current.find(t => t.id === cleanId || t.woNumber === cleanId);
    const canonicalId = matched?.id || cleanId;
    const stored =
      ticketPaginationCursorRef.current.get(canonicalId) ||
      ticketPaginationCursorRef.current.get(cleanId);
    if (!stored) return null;
    return {
      hasMore: stored.hasMore !== false,
      nextCursor: stored.nextCursor,
      nextCursorCreatedAt: stored.nextCursorCreatedAt,
      nextCursorId: stored.nextCursorId
    };
  }, []);

  const clearTicketChatState = React.useCallback((ticketId: string) => {
    const cleanId = String(ticketId || '').trim();
    if (!cleanId) return;
    processedChatMessageLedgerRef.current.deleteTicket(cleanId);
    ticketChatCountInfoRef.current.delete(cleanId);
    pendingTicketChatMetaRef.current.delete(cleanId);
    partialHistoryTicketIdsRef.current.delete(cleanId);
    completeHistoryTicketIdsRef.current.delete(cleanId);
    ticketPaginationCursorRef.current.delete(cleanId);
  }, []);

  // Prune monotonic same-tick chat metadata overlays once React has committed them to `tickets`
  useEffect(() => {
    const pending = pendingTicketChatMetaRef.current;
    if (pending.size === 0 || tickets.length === 0) return;
    const byId = new Map<string, Ticket>();
    for (const t of tickets) {
      if (t?.id) byId.set(t.id, t);
    }
    for (const [id, meta] of Array.from(pending.entries())) {
      const committed = byId.get(id);
      if (!committed) {
        pending.delete(id);
        continue;
      }
      const committedCount = Math.max(0, Number(committed.chatMessagesCount) || 0);
      const pendingCount = Math.max(0, Number(meta.chatMessagesCount) || 0);
      const committedTs = toSafeMessageTimestampMs(committed.lastMessageAt);
      const pendingTs = toSafeMessageTimestampMs(meta.lastMessageAt);
      const metaCategoryClean = String(meta.chatCategory || '').trim();
      const committedCategoryClean = String(committed.chatCategory || '').trim();
      const categoryCommitted =
        !metaCategoryClean ||
        metaCategoryClean.toUpperCase() === 'UNCLASSIFIED' ||
        committedCategoryClean === metaCategoryClean;
      if (committedCount >= pendingCount && committedTs >= pendingTs && categoryCommitted) {
        pending.delete(id);
      }
    }
  }, [tickets]);

  const buildChatBaselineTickets = React.useCallback(
    (incomingMessages: TicketMessage[], explicitTicketId?: string): Ticket[] => {
      const targetIds = new Set<string>();
      const targetWos = new Set<string>();
      if (explicitTicketId) targetIds.add(String(explicitTicketId));
      for (const m of incomingMessages) {
        if (!m) continue;
        if (m.ticketId) targetIds.add(String(m.ticketId));
        const woUpper = String(m.woNumber || '').trim().toUpperCase();
        if (woUpper) targetWos.add(woUpper);
      }
      const matched: Ticket[] = [];
      for (const t of ticketsRef.current) {
        if (!t) continue;
        const woUpper = String(t.woNumber || '').trim().toUpperCase();
        if ((t.id && targetIds.has(String(t.id))) || (woUpper && targetWos.has(woUpper))) {
          matched.push(applyPendingChatMetaOverlay(t, pendingTicketChatMetaRef.current.get(t.id)));
        }
      }
      return matched;
    },
    []
  );

  const commitChatMetadataUpdates = React.useCallback(
    (
      countInfoUpdates: ReadonlyMap<string, TicketChatCountInfo>,
      chatMetaUpdates: ReadonlyMap<string, TicketChatMetadataFields>
    ) => {
      for (const [id, info] of countInfoUpdates.entries()) {
        ticketChatCountInfoRef.current.set(id, info);
      }
      for (const [id, meta] of chatMetaUpdates.entries()) {
        pendingTicketChatMetaRef.current.set(id, meta);
      }
    },
    []
  );

  const reconcileAuthoritativeTicketCount = React.useCallback(
    (
      ticketId: string,
      response: { totalMessagesCount?: number | null; countSource?: string; countIsExact?: boolean },
      observedCount?: number
    ) => {
      if (
        response.countIsExact !== true ||
        response.countSource !== 'server_exact' ||
        typeof response.totalMessagesCount !== 'number' ||
        !Number.isFinite(response.totalMessagesCount) ||
        response.totalMessagesCount < 0
      ) {
        return;
      }
      const exactCount = Math.floor(response.totalMessagesCount);
      const metaSnap = captureChatMetadataSnapshot({
        countInfoByTicketId: ticketChatCountInfoRef.current,
        partialHistoryTicketIds: partialHistoryTicketIdsRef.current,
        completeHistoryTicketIds: completeHistoryTicketIdsRef.current
      });
      const baseline = buildChatBaselineTickets([], ticketId);
      const countInfoUpdates = new Map<string, TicketChatCountInfo>();
      const chatMetaUpdates = new Map<string, TicketChatMetadataFields>();
      for (const t of baseline) {
        if (t.id !== ticketId) continue;
        const { ticket: updated, countInfo } = computeTicketChatMetadataMonotonic(
          t,
          { chatMessagesCount: exactCount },
          {
            incomingSource: 'server_exact',
            countInfoByTicketId: metaSnap.countInfoByTicketId,
            ...(observedCount !== undefined ? { observedCount } : {})
          }
        );
        if (countInfo) countInfoUpdates.set(ticketId, countInfo);
        if (updated !== t) {
          chatMetaUpdates.set(ticketId, {
            chatMessagesCount: updated.chatMessagesCount,
            lastMessageAt: updated.lastMessageAt,
            lastMessageSnippet: updated.lastMessageSnippet,
            chatCategory: updated.chatCategory
          });
        }
      }
      commitChatMetadataUpdates(countInfoUpdates, chatMetaUpdates);
      const countInfoSnap = metaSnap.countInfoByTicketId;
      setTickets(prev =>
        prev.map(t =>
          t.id === ticketId
            ? computeTicketChatMetadataMonotonic(
                t,
                { chatMessagesCount: exactCount },
                {
                  incomingSource: 'server_exact',
                  countInfoByTicketId: countInfoSnap,
                  ...(observedCount !== undefined ? { observedCount } : {})
                }
              ).ticket
            : t
        )
      );
    },
    [buildChatBaselineTickets, commitChatMetadataUpdates]
  );

  const activeScopedLookupRef = React.useRef<{ byId: Set<string>; woToId: Map<string, string> }>({
    byId: new Set(),
    woToId: new Map()
  });

  const deliveredTriggeredRef = React.useRef<Set<string>>(new Set());
  const hasHydratedChatMessagesRef = React.useRef<boolean>(false);
  const knownChatMessageIdsRef = React.useRef<Set<string>>(new Set());
  const notifiedChatSoundIdsRef = React.useRef<Set<string>>(new Set());
  const notifiedWoEventKeysRef = React.useRef<Set<string>>(new Set());
  const prevAuthSessionKeyRef = React.useRef<string>('');
  const failedMessagePayloadsRef = React.useRef<
    Map<string, { ticketId: string; text: string; attachments: ChatAttachment[]; category?: string; clientMessageId: string }>
  >(new Map());
  const typingExpiryTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const chatRefreshGlobalSeqRef = React.useRef<number>(0);
  const chatRefreshSessionEpochRef = React.useRef<number>(0);
  const chatRefreshSeqByTicketRef = React.useRef<Map<string, number>>(new Map());
  const markingReadInFlightRef = React.useRef<Set<string>>(new Set());
  const locallyReadTicketIdsRef = React.useRef<Set<string>>(new Set());
  const unreadSummarySeqRef = React.useRef<number>(0);
  const lastUnreadSummaryFetchAtRef = React.useRef<number>(0);

  const [realtimeStatusInfo, setRealtimeStatusInfo] = useState<RealtimeStatusInfo>(() => supabaseDb.getRealtimeStatus());
  const [presenceByUserId, setPresenceByUserId] = useState<Record<string, UserPresenceInfo>>({});
  const [typingByTicketId, setTypingByTicketId] = useState<Record<string, TypingIndicatorInfo[]>>({});
  const [serverUnreadByTicket, setServerUnreadByTicket] = useState<Record<string, number> | null>(null);
  const [unreadSummaryError, setUnreadSummaryError] = useState<string | null>(null);
  const [liveChatReconnectVersion, setLiveChatReconnectVersion] = useState<number>(0);
  const serverUnreadByTicketRef = React.useRef<Record<string, number> | null>(null);
  serverUnreadByTicketRef.current = serverUnreadByTicket;
  const unreadSummaryErrorRef = React.useRef<string | null>(null);
  unreadSummaryErrorRef.current = unreadSummaryError;

  const refreshLiveChatUnreadSummary = React.useCallback(
    async (options?: { force?: boolean }): Promise<boolean> => {
      if (!hasActiveAuthSession() || !isLoggedInRef.current || currentUserRef.current?.mustChangePassword) {
        return false;
      }
      const now = Date.now();
      if (!options?.force && now - lastUnreadSummaryFetchAtRef.current < 3_000) {
        return true;
      }
      lastUnreadSummaryFetchAtRef.current = now;
      const seq = ++unreadSummarySeqRef.current;
      try {
        const res = await supabaseDb.getLiveChatUnreadSummary();
        if (seq !== unreadSummarySeqRef.current || !isLoggedInRef.current) return false;
        if (!res.success || !res.unreadByTicket || typeof res.unreadByTicket !== 'object') {
          setUnreadSummaryError(res.error?.message || 'Gagal memuat ringkasan pesan belum dibaca.');
          return false;
        }
        setServerUnreadByTicket(res.unreadByTicket);
        setUnreadSummaryError(null);
        return true;
      } catch (err: any) {
        if (seq === unreadSummarySeqRef.current && isLoggedInRef.current) {
          setUnreadSummaryError(err?.message || 'Gagal memuat ringkasan pesan belum dibaca.');
        }
        return false;
      }
    },
    []
  );

  useEffect(() => {
    const unsubStatus = supabaseDb.subscribeRealtimeStatus(info => {
      setRealtimeStatusInfo(info);
    });
    const unsubReconnect = supabaseDb.subscribeReconnect(() => {
      if (!isLoggedInRef.current || currentUserRef.current?.mustChangePassword) return;
      setLiveChatReconnectVersion(v => v + 1);
      // Coalesce with handleOnline via dedupedFetch('sync:delta') so reconnect never aborts & doubles requests
      runDeltaSync({ silent: true }).catch(() => {});
      void refreshLiveChatUnreadSummary({ force: true });
      scheduleKpiRefreshRef.current?.();
      authenticatedFetch('/api/livechat/presence')
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (data?.success && Array.isArray(data.users)) {
            const nextMap: Record<string, UserPresenceInfo> = {};
            data.users.forEach((u: UserPresenceInfo) => {
              if (u?.userId) nextMap[u.userId] = u;
            });
            setPresenceByUserId(prev => ({ ...prev, ...nextMap }));
          }
        })
        .catch(() => {});
    });
    return () => {
      unsubStatus();
      unsubReconnect();
    };
  }, [refreshLiveChatUnreadSummary]);

  const reconnectRealtimeNow = React.useCallback(() => {
    supabaseDb.reconnectRealtimeNow();
  }, []);

  React.useEffect(() => {
    const nextKey = isLoggedIn ? String(currentUser?.id || '') : '';
    if (prevAuthSessionKeyRef.current !== nextKey) {
      prevAuthSessionKeyRef.current = nextKey;
      hasHydratedChatMessagesRef.current = false;
      knownChatMessageIdsRef.current.clear();
      notifiedChatSoundIdsRef.current.clear();
      notifiedWoEventKeysRef.current.clear();
    }
  }, [isLoggedIn, currentUser?.id]);

  const notifyIncomingChatMessages = React.useCallback(
    (msgs: TicketMessage[], options?: { fromSse?: boolean; fromDelta?: boolean }) => {
      const uid = String(currentUserRef.current?.id || '').trim();
      const role = currentUserRef.current?.role;
      if (!isLoggedInRef.current || !uid || !Array.isArray(msgs) || msgs.length === 0) return;

      const lookup = activeScopedLookupRef.current;
      const freshIncoming: Array<{ message: TicketMessage; ticketId: string }> = [];
      const recencyCutoffMs = Date.now() - 5 * 60 * 1000;
      const isBackendScoped = Boolean(options?.fromSse || options?.fromDelta);

      for (const m of msgs) {
        if (!m || !m.id) continue;
        if (notifiedChatSoundIdsRef.current.has(m.id)) {
          knownChatMessageIdsRef.current.add(m.id);
          continue;
        }
        if (!options?.fromSse && knownChatMessageIdsRef.current.has(m.id)) continue;

        let resolvedId: string | undefined;
        if (m.ticketId && lookup.byId.has(m.ticketId)) {
          resolvedId = m.ticketId;
        } else if (m.woNumber) {
          resolvedId = lookup.woToId.get(String(m.woNumber).trim().toUpperCase());
        }

        if (!resolvedId) {
          const matchedTicket = ticketsRef.current.find(
            t =>
              t.id === m.ticketId ||
              (m.woNumber && String(t.woNumber || '').trim().toUpperCase() === String(m.woNumber).trim().toUpperCase())
          );

          if (matchedTicket) {
            if (matchedTicket.isDeleted || matchedTicket.isArchived) {
              knownChatMessageIdsRef.current.add(m.id);
              continue;
            }
            if (isBackendScoped && (role === 'dispatch' || role === 'super_admin' || options?.fromDelta)) {
              resolvedId = matchedTicket.id;
            } else {
              knownChatMessageIdsRef.current.add(m.id);
              continue;
            }
          } else if (isBackendScoped && m.ticketId) {
            // Backend SSE stream and /api/sync/delta already enforced strict RBAC via checkOperationalTicketAccess
            resolvedId = m.ticketId;
          } else {
            continue;
          }
        }

        knownChatMessageIdsRef.current.add(m.id);

        if (String(m.senderId || '').trim() === uid) continue;
        const readers = Array.isArray(m.readBy) ? m.readBy : [];
        if (readers.includes(uid)) continue;

        const parsedTs = Date.parse(m.timestamp);
        if (Number.isFinite(parsedTs) && parsedTs < recencyCutoffMs) continue;

        notifiedChatSoundIdsRef.current.add(m.id);
        freshIncoming.push({ message: m, ticketId: resolvedId });
      }

      if (freshIncoming.length === 0) return;

      const latest = freshIncoming[freshIncoming.length - 1];
      const targetTicket = ticketsRef.current.find(t => t.id === latest.ticketId);
      const woLabel = targetTicket?.woNumber || latest.message.woNumber || '';
      const senderLabel = latest.message.senderName || 'Tim Operasional';
      const rawSnippet =
        (latest.message.text || '').trim() ||
        (latest.message.attachments && latest.message.attachments.length > 0
          ? 'Mengirim lampiran foto'
          : 'Pesan baru');

      const bodyText =
        freshIncoming.length === 1
          ? `${senderLabel}${woLabel ? ` (${woLabel})` : ''}: ${rawSnippet}`
          : `${freshIncoming.length} pesan baru — terakhir dari ${senderLabel}${woLabel ? ` (${woLabel})` : ''}.`;

      try {
        window.dispatchEvent(
          new CustomEvent('morajaws:livechat-sound', {
            detail: {
              messageId: latest.message.id,
              ticketId: latest.ticketId,
              senderRole: latest.message.senderRole,
              recipientRole: role
            }
          })
        );
      } catch {}

      toast.info(bodyText, 'Live Chat', {
        withSound: false,
        soundCategory: 'live_chat',
        actionLabel: 'Buka Chat',
        onAction: () => {
          try {
            window.dispatchEvent(
              new CustomEvent('morajaws:open-live-chat', {
                detail: { ticketId: latest.ticketId }
              })
            );
          } catch {}
        }
      });
    },
    [toast]
  );

  const triggerDeliveryReceiptsForMessages = React.useCallback((msgs: TicketMessage[], uid?: string) => {
    const cleanUid = String(uid || currentUserRef.current?.id || '').trim();
    if (!cleanUid || !Array.isArray(msgs) || msgs.length === 0) return;

    const ticketIdsToAck = new Set<string>();
    for (const m of msgs) {
      if (!m || !m.id || !m.ticketId) continue;
      if (String(m.id).startsWith('optimistic_')) continue;
      if (String(m.senderId || '').trim() === cleanUid) continue;
      const deliveredTo = Array.isArray(m.deliveredTo) ? m.deliveredTo : [];
      if (deliveredTo.includes(cleanUid)) continue;
      const dedupeKey = `${cleanUid}:${m.id}`;
      if (deliveredTriggeredRef.current.has(dedupeKey)) continue;
      deliveredTriggeredRef.current.add(dedupeKey);
      ticketIdsToAck.add(m.ticketId);
    }

    ticketIdsToAck.forEach(tid => {
      supabaseDb
        .markTicketMessagesDelivered(tid)
        .then(res => {
          if (res?.success && res.data?.updatedIds && res.data.updatedIds.length > 0) {
            const ackIds = new Set(res.data.updatedIds);
            const ts = res.data.deliveredAt || new Date().toISOString();
            commitTicketMessages(prev =>
              prev.map(m => {
                if (!ackIds.has(m.id)) return m;
                const dTo = Array.isArray(m.deliveredTo) ? m.deliveredTo : [];
                if (dTo.includes(cleanUid)) return m;
                return {
                  ...m,
                  deliveredTo: [...dTo, cleanUid],
                  deliveredAt: { ...(m.deliveredAt || {}), [cleanUid]: ts }
                };
              })
            );
          }
        })
        .catch(() => {});
    });
  }, []);

  // Supabase Express SSE Subscriptions & Master Global Sync (10s auto-sync for all active roles)
  useEffect(() => {
    if (!isLoggedIn || !currentUser?.id || !hasActiveAuthSession()) {
      return;
    }

    let unsubWorkOrders: (() => void) | null = null;
    let unsubMessages: (() => void) | null = null;
    let unsubPresence: (() => void) | null = null;
    let unsubTyping: (() => void) | null = null;
    let unsubUsers: (() => void) | null = null;
    let unsubGlobalConfigs: (() => void) | null = null;
    let unsubRoles: (() => void) | null = null;
    let unsubContractors: (() => void) | null = null;
    let unsubCoverageAreas: (() => void) | null = null;
    let unsubOperationalDate: (() => void) | null = null;
    let unsubProgressReports: (() => void) | null = null;
    let unsubStaffAccess: (() => void) | null = null;
    let isCancelled = false;

    const handleOnline = () => {
      setIsBrowserOnline(true);
      if (isCancelled || !isLoggedInRef.current || !hasActiveAuthSession()) return;
      cancelPendingDeltaRetry();
      setSyncStatus('SYNCING');
      setDatabaseStatus('connecting');
      if (ticketsRef.current.length > 0) {
        // Non-force call coalesces with supabaseDb online reconnect subscriber via dedupedFetch('sync:delta')
        runDeltaSync({ silent: true }).catch(() => {});
        scheduleKpiRefreshRef.current?.();
      } else {
        refreshDatabaseData({ userInitiated: false, silent: true }).catch(() => {});
      }
      scheduleNextDeltaPollRef.current?.();
    };
    const handleOffline = () => {
      setIsBrowserOnline(false);
      cancelPendingDeltaRetry();
      if (deltaSyncAbortRef.current) {
        deltaSyncAbortRef.current.abort();
        deltaSyncAbortRef.current = null;
      }
      deltaSyncInFlightRef.current = false;
      setSyncStatus('OFFLINE');
      setDatabaseStatus('offline');
    };
    const handleWindowFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') {
        cancelPendingDeltaRetry();
        return;
      }
      if (isCancelled || !isLoggedInRef.current || !hasActiveAuthSession() || !navigator.onLine) return;
      if (currentUserRef.current?.mustChangePassword) return;
      scheduleNextDeltaPollRef.current?.();
      if (shouldThrottleViewRevalidation('window:focus', GLOBAL_AUTO_SYNC_INTERVAL_MS)) return;
      if (ticketsRef.current.length > 0) {
        runDeltaSync({ silent: true }).catch(() => {});
        scheduleKpiRefreshRef.current?.();
      } else {
        loadCentralData({ silent: true }).catch(() => {});
      }
    };

    const domainCoordinator = new DebouncedDomainSyncCoordinator({
      debounceMs: 380,
      onFlush: async (domains) => {
        if (isCancelled || !hasActiveAuthSession()) return;
        const tasks: Promise<any>[] = [];

        if (domains.has('operational_date')) {
          tasks.push(loadCentralData({ silent: true }).catch(() => {}));
        } else if (domains.has('work_orders')) {
          if (ticketsRef.current.length > 0) {
            tasks.push(runDeltaSync({ silent: true }).catch(() => {}));
          } else {
            tasks.push(refreshDatabaseData({ userInitiated: false, silent: true }).catch(() => {}));
          }
        }

        if (domains.has('kpi') || domains.has('work_orders') || domains.has('operational_date')) {
          setWoMutationVersion(v => v + 1);
          tasks.push(refreshKpiSummary({ silent: true, reason: 'domain_flush' }).catch(() => {}));
        }

        if (domains.has('users')) {
          tasks.push(
            supabaseDb.getUsers().then((res) => {
              if (!isCancelled && res.success && Array.isArray(res.data)) {
                setUsers(res.data);
              }
            }).catch(() => {})
          );
        }

        if (domains.has('roles')) {
          tasks.push(
            getRolePermissionsFromServer()
              .then((res) => {
                if (isCancelled) return;
                setDynamicRolePermissions(res.rolePermissions);
                setRolePermissions({ ...DEFAULT_ROLE_PERMISSIONS, ...res.rolePermissions } as Record<UserRole, string[]>);
                setRolePermissionsVersion(res.version || 1);
              })
              .catch(() => {})
          );
        }

        if (domains.has('master_data')) {
          tasks.push(
            supabaseDb.getContractors().then((res) => {
              if (!isCancelled && res.success && Array.isArray(res.data)) {
                setContractors(deduplicateContractors(res.data));
              }
            }).catch(() => {}),
            supabaseDb.getCoverageAreas().then((res) => {
              if (!isCancelled && res.success && Array.isArray(res.data)) {
                setCoverageAreas(res.data);
              }
            }).catch(() => {})
          );
        }

        await Promise.allSettled(tasks);
      }
    });

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleWindowFocusOrVisible);
    document.addEventListener('visibilitychange', handleWindowFocusOrVisible);

    if (hasActiveAuthSession()) {
      try {
        unsubWorkOrders = supabaseDb.subscribeToChanges({
          table: 'work_orders',
          onPayload: (payload) => {
            if (isCancelled || !payload) return;
            const rec = payload.record || payload.new;
            if (payload.eventType === 'ACCESS_REVOKED' && rec?.id) {
              const revokedId = String(rec.id);
              const revokedWo = String(rec.woNumber || '').trim().toUpperCase();
              setTickets(prev => prev.filter(t => t.id !== revokedId));
              commitTicketMessages(prev =>
                prev.filter(
                  m =>
                    m.ticketId !== revokedId &&
                    (!revokedWo || String(m.woNumber || '').trim().toUpperCase() !== revokedWo)
                )
              );
              clearTicketChatState(revokedId);
              return;
            }
            if (payload.eventType === 'DELETE' && rec?.id) {
              if (!isTicketBeingEdited(rec.id)) {
                setTickets(prev => prev.map(t => (t.id === rec.id ? { ...t, ...rec } : t)));
              }
              if (rec.isDeleted) {
                commitTicketMessages(prev => prev.filter(m => m.ticketId !== rec.id));
                clearTicketChatState(String(rec.id));
              }
            } else if (payload.eventType === 'UNMAPPED_DISTRIBUTION_ALERT') {
              const role = currentUserRef.current?.role;
              if (role === 'dispatch' || role === 'super_admin') {
                const count = Number(payload.undistributedCount || payload.count || 0);
                if (count > 0) {
                  toast.warning(
                    `${count} Work Order baru belum memiliki mapping Leader/Vendor aktif dan masuk ke antrean Belum Terdistribusi.`,
                    'Distribusi Leader Perlu Tindakan'
                  );
                }
              }
              scheduleKpiRefreshRef.current?.();
            } else if (rec && rec.id) {
              const activeUser = currentUserRef.current;
              const liveTodayWIB = getJakartaDateString(0);
              if (
                activeUser?.role === 'installer' &&
                (rec.isDeleted || rec.isArchived || !isTicketVisibleToInstallerToday(rec, liveTodayWIB))
              ) {
                const prunedId = String(rec.id);
                const prunedWo = String(rec.woNumber || '').trim().toUpperCase();
                setTickets(prev => prev.filter(t => t.id !== prunedId));
                commitTicketMessages(prev =>
                  prev.filter(
                    m =>
                      m.ticketId !== prunedId &&
                      (!prunedWo || String(m.woNumber || '').trim().toUpperCase() !== prunedWo)
                  )
                );
                clearTicketChatState(prunedId);
                scheduleKpiRefreshRef.current?.();
                return;
              }
              if (isTicketBeingEdited(rec.id)) {
                if (!protectedEditNotifiedRef.current.has(rec.id)) {
                  protectedEditNotifiedRef.current.add(rec.id);
                  toast.info(
                    `Ada pembaruan server untuk WO ${rec.woNumber || rec.id}. Editan Anda yang sedang aktif tetap dipertahankan.`,
                    'Sinkronisasi Terproteksi'
                  );
                }
                return;
              }
              const prevMatch = ticketsRef.current.find(t => t.id === rec.id);
              const wasPresent = Boolean(prevMatch);
              setTickets(prev => {
                const idx = prev.findIndex(t => t.id === rec.id);
                if (idx >= 0) {
                  const copy = [...prev];
                  copy[idx] = { ...copy[idx], ...rec };
                  return copy;
                }
                return [rec, ...prev];
              });
              scheduleKpiRefreshRef.current?.();

              // Real-time Work Order assignment / approval / revision audio alerts via SSE
              const actorName = String(rec.updatedBy || '').trim().toLowerCase();
              const myName = String(activeUser?.name || '').trim().toLowerCase();
              if (activeUser?.id && !rec.isDeleted && !rec.isArchived && (!actorName || actorName !== myName)) {
                const woEventKey = `${rec.id}:${rec.updatedAt || ''}:${rec.approvalStatus || ''}:${rec.installerId || rec.installerName || ''}`;
                if (!notifiedWoEventKeysRef.current.has(woEventKey)) {
                  if (activeUser.role === 'installer') {
                    if (!wasPresent) {
                      notifiedWoEventKeysRef.current.add(woEventKey);
                      toast.info(
                        `Work Order baru ditugaskan: ${rec.woNumber || rec.id} (${rec.customerName || 'Pelanggan'}).`,
                        'Penugasan WO Baru',
                        { withSound: true, soundCategory: 'wo_assignment' }
                      );
                    } else if (
                      rec.approvalStatus === 'REJECTED' &&
                      prevMatch?.approvalStatus !== 'REJECTED'
                    ) {
                      notifiedWoEventKeysRef.current.add(woEventKey);
                      toast.warning(
                        `Laporan WO ${rec.woNumber || rec.id} memerlukan revisi dari Dispatch.`,
                        'Revisi Laporan',
                        { withSound: true, soundCategory: 'important' }
                      );
                    } else if (
                      rec.approvalStatus === 'APPROVED' &&
                      prevMatch?.approvalStatus !== 'APPROVED'
                    ) {
                      notifiedWoEventKeysRef.current.add(woEventKey);
                      toast.success(
                        `Laporan WO ${rec.woNumber || rec.id} telah disetujui Dispatch (Approved).`,
                        'Laporan Disetujui',
                        { withSound: true, soundCategory: 'success' }
                      );
                    }
                  } else if (activeUser.role === 'dispatch' || activeUser.role === 'super_admin') {
                    if (
                      rec.approvalStatus === 'BUTUH APPROVAL' &&
                      prevMatch?.approvalStatus !== 'BUTUH APPROVAL'
                    ) {
                      notifiedWoEventKeysRef.current.add(woEventKey);
                      toast.warning(
                        `${rec.installerName || 'Teknisi'} mengirim laporan WO ${rec.woNumber || rec.id} untuk verifikasi QC.`,
                        'Laporan Siap Verifikasi',
                        { withSound: true, soundCategory: 'important' }
                      );
                    }
                  }
                }
              }

              // When a WO becomes newly accessible (e.g., reassignment to this Installer), fetch bounded latest messages
              if (!wasPresent && !rec.isDeleted && !rec.isArchived) {
                const recId = String(rec.id);
                fetch(
                  `/api/tickets/${encodeURIComponent(recId)}/messages?limit=${LIVECHAT_INITIAL_HISTORY_LIMIT}&includeCount=false`,
                  { credentials: 'include', headers: getAuthHeaders() }
                )
                  .then(r => (r.ok ? r.json() : null))
                  .then(data => {
                    if (!isCancelled && data?.success && Array.isArray(data.messages)) {
                      const fetchedMsgs: TicketMessage[] = data.messages;
                      const completeness = classifyHistoryResponseCompleteness(data);
                      const respHasMore = Boolean(data.hasMore);
                      const respNextCursor = typeof data.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
                      const respNextCursorCreatedAt =
                        typeof data.nextCursorCreatedAt === 'string' && data.nextCursorCreatedAt
                          ? data.nextCursorCreatedAt
                          : null;
                      const respNextCursorId =
                        typeof data.nextCursorId === 'string' && data.nextCursorId ? data.nextCursorId : null;
                      if (respHasMore && (respNextCursor || (respNextCursorCreatedAt && respNextCursorId))) {
                        if (!ticketPaginationCursorRef.current.has(recId)) {
                          ticketPaginationCursorRef.current.set(recId, {
                            hasMore: true,
                            nextCursor: respNextCursor,
                            nextCursorCreatedAt: respNextCursorCreatedAt,
                            nextCursorId: respNextCursorId
                          });
                        }
                      } else if (completeness === 'complete' || !respHasMore) {
                        ticketPaginationCursorRef.current.set(recId, {
                          hasMore: false,
                          nextCursor: null,
                          nextCursorCreatedAt: null,
                          nextCursorId: null
                        });
                      }
                      if (completeness === 'partial') {
                        partialHistoryTicketIdsRef.current.add(recId);
                        completeHistoryTicketIdsRef.current.delete(recId);
                      } else if (completeness === 'complete') {
                        completeHistoryTicketIdsRef.current.add(recId);
                        partialHistoryTicketIdsRef.current.delete(recId);
                      } else {
                        completeHistoryTicketIdsRef.current.delete(recId);
                      }
                      const staleCutoff = Date.now() - 5 * 60 * 1000;
                      fetchedMsgs.forEach(m => {
                        if (!m?.id) return;
                        const ts = Date.parse(m.timestamp);
                        if (!Number.isFinite(ts) || ts < staleCutoff) {
                          knownChatMessageIdsRef.current.add(m.id);
                        }
                      });
                      commitTicketMessages(prev => mergeTicketMessagesSafe(prev, fetchedMsgs));
                      reconcileAuthoritativeTicketCount(recId, data, fetchedMsgs.length);
                      triggerDeliveryReceiptsForMessages(fetchedMsgs);
                      notifyIncomingChatMessages(fetchedMsgs);
                    }
                  })
                  .catch(() => {});
              }
            } else {
              domainCoordinator.schedule(['work_orders', 'kpi']);
            }
          },
          onError: () => {}
        });

        unsubMessages = supabaseDb.subscribeToChanges({
          table: 'ticket_messages',
          onPayload: (payload) => {
            if (isCancelled || !payload) return;
            // Messages emitted from runDeltaSync were already diffed, merged, and notified once as a batch
            if (payload.source === 'delta_sync') return;
            const rec = payload.record || payload.new || payload;
            if (payload.eventType === 'DELIVERY_RECEIPT' && rec?.ticketId && rec?.userId) {
              const receiverId = String(rec.userId);
              const targetTicketId = String(rec.ticketId);
              const updatedIdSet = Array.isArray(rec.updatedIds) ? new Set(rec.updatedIds.map(String)) : null;
              const ts = rec.deliveredAt || payload.timestamp || new Date().toISOString();
              commitTicketMessages(prev =>
                prev.map(m => {
                  if (m.ticketId !== targetTicketId) return m;
                  if (updatedIdSet && !updatedIdSet.has(m.id)) return m;
                  const delivered = Array.isArray(m.deliveredTo) ? m.deliveredTo : [];
                  if (delivered.includes(receiverId)) return m;
                  return {
                    ...m,
                    deliveredTo: [...delivered, receiverId],
                    deliveredAt: { ...(m.deliveredAt || {}), [receiverId]: ts }
                  };
                })
              );
              return;
            }
            if (payload.eventType === 'READ_RECEIPT' && rec?.ticketId && rec?.userId) {
              const readerId = String(rec.userId);
              const targetTicketId = String(rec.ticketId);
              const updatedIdSet = Array.isArray(rec.updatedIds) ? new Set(rec.updatedIds.map(String)) : null;
              const ts = rec.readAt || payload.timestamp || new Date().toISOString();
              commitTicketMessages(prev =>
                prev.map(m => {
                  if (m.ticketId !== targetTicketId) return m;
                  if (updatedIdSet && !updatedIdSet.has(m.id)) return m;
                  const readers = Array.isArray(m.readBy) ? m.readBy : [];
                  const delivered = Array.isArray(m.deliveredTo) ? m.deliveredTo : [];
                  const nextDelivered = delivered.includes(readerId) ? delivered : [...delivered, readerId];
                  const nextReaders = readers.includes(readerId) ? readers : [...readers, readerId];
                  return {
                    ...m,
                    deliveredTo: nextDelivered,
                    deliveredAt: { ...(m.deliveredAt || {}), [readerId]: m.deliveredAt?.[readerId] || ts },
                    readBy: nextReaders,
                    readAt: { ...(m.readAt || {}), [readerId]: ts }
                  };
                })
              );
              if (readerId === currentUserRef.current?.id) {
                setServerUnreadByTicket(prev => (prev ? { ...prev, [targetTicketId]: 0 } : prev));
              }
              return;
            }
            if (rec && rec.id && payload.eventType !== 'DELETE') {
              const incomingMsg: TicketMessage = { ...rec, deliveryStatus: rec.deliveryStatus || 'sent' };
              if (incomingMsg.id) {
                knownChatMessageIdsRef.current.add(incomingMsg.id);
              }
              // Synchronously merge into burst-safe snapshot store before syncing ticket metadata
              const mergedMsgsSnapshot = commitTicketMessages(prev =>
                mergeTicketMessagesSafe(prev, [incomingMsg])
              );
              // Record ledger & compute countInfo/category outcomes strictly OUTSIDE setTickets (StrictMode purity)
              const sseMessageOutcomes = recordMessagesWithCategoryOutcomes(
                processedChatMessageLedgerRef.current,
                ticketsRef.current,
                [incomingMsg]
              );
              const metaSnapshot = captureChatMetadataSnapshot({
                countInfoByTicketId: ticketChatCountInfoRef.current,
                partialHistoryTicketIds: partialHistoryTicketIdsRef.current,
                completeHistoryTicketIds: completeHistoryTicketIdsRef.current
              });
              const sseBaselineTickets = buildChatBaselineTickets([incomingMsg]);
              const sseReconciled = computeSyncedTicketsMetadataFromMessages(
                sseBaselineTickets,
                [incomingMsg],
                mergedMsgsSnapshot,
                {
                  ...metaSnapshot,
                  messageOutcomes: sseMessageOutcomes
                }
              );
              commitChatMetadataUpdates(
                sseReconciled.countInfoUpdates,
                sseReconciled.chatMetaUpdates
              );
              setTickets(prevTickets =>
                syncTicketsMetadataFromMessages(prevTickets, [incomingMsg], mergedMsgsSnapshot, {
                  countInfoByTicketId: metaSnapshot.countInfoByTicketId,
                  messageOutcomes: sseMessageOutcomes,
                  partialHistoryTicketIds: metaSnapshot.partialHistoryTicketIds,
                  completeHistoryTicketIds: metaSnapshot.completeHistoryTicketIds,
                  mutateCountInfo: false
                })
              );
              // Clear active typing indicator for sender of incoming message
              if (incomingMsg.ticketId && incomingMsg.senderId) {
                setTypingByTicketId(prev => {
                  const list = prev[incomingMsg.ticketId];
                  if (!list || list.length === 0) return prev;
                  const nextList = list.filter(t => t.userId !== incomingMsg.senderId);
                  return { ...prev, [incomingMsg.ticketId]: nextList };
                });
              }
              // Trigger Delivered receipt & LiveChat notification sound immediately (NEVER marks readBy)
              triggerDeliveryReceiptsForMessages([incomingMsg]);
              notifyIncomingChatMessages([incomingMsg], { fromSse: true });
            }
          },
          onError: () => {}
        });

        unsubPresence = supabaseDb.subscribeToChanges({
          table: 'presence',
          onPayload: (payload) => {
            if (isCancelled || !payload) return;
            const rec: UserPresenceInfo | undefined = payload.record || payload.new;
            if (!rec?.userId) return;
            setPresenceByUserId(prev => ({ ...prev, [rec.userId]: rec }));
          }
        });

        unsubTyping = supabaseDb.subscribeToChanges({
          table: 'livechat_ephemeral',
          onPayload: (payload) => {
            if (isCancelled || !payload) return;
            const rec: TypingIndicatorInfo | undefined = payload.record || payload.new;
            if (!rec?.ticketId || !rec?.userId) return;
            if (rec.userId === currentUserRef.current?.id) return;
            const timerKey = `${rec.ticketId}:${rec.userId}`;
            const oldTimer = typingExpiryTimersRef.current.get(timerKey);
            if (oldTimer) {
              clearTimeout(oldTimer);
              typingExpiryTimersRef.current.delete(timerKey);
            }

            if (!rec.isTyping) {
              setTypingByTicketId(prev => {
                const list = prev[rec.ticketId] || [];
                const nextList = list.filter(t => t.userId !== rec.userId);
                if (nextList.length === list.length) return prev;
                return { ...prev, [rec.ticketId]: nextList };
              });
              return;
            }

            setTypingByTicketId(prev => {
              const list = (prev[rec.ticketId] || []).filter(t => t.userId !== rec.userId);
              return { ...prev, [rec.ticketId]: [...list, rec] };
            });

            const msLeft = Math.max(1000, Math.min(6000, Date.parse(rec.expiresAt) - Date.now() || 5000));
            const expTimer = setTimeout(() => {
              typingExpiryTimersRef.current.delete(timerKey);
              setTypingByTicketId(prev => {
                const list = prev[rec.ticketId] || [];
                const nextList = list.filter(t => t.userId !== rec.userId);
                if (nextList.length === list.length) return prev;
                return { ...prev, [rec.ticketId]: nextList };
              });
            }, msLeft);
            typingExpiryTimersRef.current.set(timerKey, expTimer);
          }
        });

        authenticatedFetch('/api/livechat/presence')
          .then(r => (r.ok ? r.json() : null))
          .then(data => {
            if (!isCancelled && data?.success && Array.isArray(data.users)) {
              const nextMap: Record<string, UserPresenceInfo> = {};
              data.users.forEach((u: UserPresenceInfo) => {
                if (u?.userId) nextMap[u.userId] = u;
              });
              setPresenceByUserId(prev => ({ ...prev, ...nextMap }));
            }
          })
          .catch(() => {});

        unsubUsers = supabaseDb.subscribeToChanges({
          table: 'users',
          onPayload: () => {
            if (isCancelled) return;
            domainCoordinator.schedule('users');
          }
        });

        unsubGlobalConfigs = subscribeToGlobalConfigUpdates((evt) => {
          if (isCancelled || !evt?.key) return;
          const val = evt.value;
          if (evt.key === 'hierarchical_droplists' && val) {
            const list = Array.isArray(val) ? val : val.statuses;
            if (Array.isArray(list)) setHierarchicalStatuses(list);
          } else if (evt.key === 'chat_categories' && val) {
            const list = Array.isArray(val) ? val : val.categories;
            if (Array.isArray(list)) setChatCategories(list);
          } else if (evt.key === 'report_dropdown_categories' && val) {
            const list = Array.isArray(val) ? val : val.categories;
            if (Array.isArray(list)) setReportDropdownCategories(list);
          } else if (evt.key === 'workflow_rules' && val) {
            const list = Array.isArray(val) ? val : val.rules;
            if (Array.isArray(list)) setWorkflowRules(list);
          } else if (evt.key === 'header_mappings' && val) {
            const list = Array.isArray(val) ? val : val.mappings;
            if (Array.isArray(list)) setHeaderMappings(sanitizeHeaderMappings(list));
          } else if (evt.key === 'canonical_fields' && val) {
            const list = Array.isArray(val) ? val : val.fields;
            if (Array.isArray(list)) setCanonicalFields(sanitizeCanonicalFields(list));
          } else if (evt.key === 'root_cause_categories' && val) {
            const list = Array.isArray(val) ? val : val.categories;
            if (Array.isArray(list)) setRootCauseCategories(list);
          } else if (evt.key === 'google_sheets_config' && val && typeof val === 'object') {
            setGoogleSheetsConfig(prev => ({ ...prev, ...val }));
          } else if (evt.key === 'operational_date_config' && val && typeof val === 'object') {
            const nextDate = val.isAuto || !val.operationalDate ? getJakartaDateString(0) : String(val.operationalDate);
            setTodayWIB(nextDate);
            setOperationalDateState(nextDate);
            safeLocalStorageSet('morajaws_operational_date', nextDate);
            domainCoordinator.schedule('kpi');
          } else if (evt.key === 'role_permissions' && val && typeof val === 'object') {
            setDynamicRolePermissions(val);
            setRolePermissions({ ...DEFAULT_ROLE_PERMISSIONS, ...val });
            if (typeof evt.version === 'number') {
              setRolePermissionsVersion(evt.version);
            }
          }
        });

        unsubRoles = supabaseDb.subscribeToChanges({
          table: 'roles',
          onPayload: () => {
            if (isCancelled) return;
            domainCoordinator.schedule('roles');
          }
        });

        unsubContractors = supabaseDb.subscribeToChanges({
          table: 'contractors',
          onPayload: () => {
            if (isCancelled) return;
            domainCoordinator.schedule(['master_data', 'kpi']);
          }
        });

        unsubCoverageAreas = supabaseDb.subscribeToChanges({
          table: 'coverage_areas',
          onPayload: () => {
            if (isCancelled) return;
            domainCoordinator.schedule(['master_data', 'kpi']);
          }
        });

        unsubOperationalDate = supabaseDb.subscribeToChanges({
          table: 'system_operational_date',
          onPayload: (payload) => {
            if (isCancelled || !payload) return;
            const nextWIB =
              payload.record?.operationalDate ||
              payload.record?.operationalDateWIB ||
              getJakartaDateString(0);
            setTodayWIB(nextWIB);
            setOperationalDateState(nextWIB);
            safeLocalStorageSet('morajaws_operational_date', nextWIB);
            domainCoordinator.schedule('operational_date');
          }
        });

        unsubProgressReports = supabaseDb.subscribeToChanges({
          table: 'progress_reports',
          onPayload: (payload) => {
            if (isCancelled || !payload) return;
            const rec = payload.record || payload.new;
            if (rec && rec.id && !isTicketBeingEdited(rec.id)) {
              setTickets(prev => {
                const idx = prev.findIndex(t => t.id === rec.id);
                if (idx >= 0) {
                  const copy = [...prev];
                  copy[idx] = { ...copy[idx], ...rec };
                  return copy;
                }
                return prev;
              });
            }
            domainCoordinator.schedule(['work_orders', 'kpi']);
          }
        });

        unsubStaffAccess = supabaseDb.subscribeToChanges({
          table: 'staff_access',
          onPayload: (payload) => {
            if (isCancelled || !payload) return;
            const prevMode = staffAccessModeRef.current;
            const nextMode: StaffAccessMode =
              payload.accessMode === 'LEAVE_RESTRICTED' ? 'LEAVE_RESTRICTED' : 'NORMAL';
            applyLeaveAccessState({
              accessMode: nextMode,
              activeLeave: payload.activeLeave || null,
              verificationFailed: false,
              error: null
            });
            if (prevMode === 'LEAVE_RESTRICTED' && nextMode === 'NORMAL') {
              void loadCentralData({ silent: true });
            }
          }
        });
      } catch (sseErr) {
        console.warn('[Realtime SSE] Notice attaching Supabase SSE:', sseErr);
      }
    }

    // Single-Owner Global Auto-Sync Coordinator (10-second base interval):
    // - Keeps SSE as primary realtime push and runs lightweight incremental Delta Sync every 10s as periodic catch-up & fallback.
    // - Enforces strict single-flight per session (never overlaps an in-flight delta request).
    // - Uses a single bounded exponential backoff on failures (no competing retry timers).
    // - Pauses automatically when offline, hidden, or logged out, and cleans up on unmount/logout.
    let deltaPollTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleNextDeltaPoll = () => {
      if (isCancelled || !isLoggedInRef.current || !hasActiveAuthSession()) return;
      if (deltaPollTimer) {
        clearTimeout(deltaPollTimer);
        deltaPollTimer = null;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const rtStatus = supabaseDb.getRealtimeStatus();
      const baseMs = rtStatus.transport === 'delta_polling'
        ? Math.max(5_000, rtStatus.recommendedPollMs || GLOBAL_AUTO_SYNC_INTERVAL_MS)
        : GLOBAL_AUTO_SYNC_INTERVAL_MS;
      const errStreak = syncRetryCountRef.current;
      const isContinuingRecovery =
        Boolean(deltaRecoveryCursorRef.current) &&
        !deltaRecoveryStalledRef.current &&
        errStreak === 0;
      const delayMs = errStreak > 0
        ? Math.min(120_000, baseMs * Math.pow(2, Math.min(errStreak - 1, 3))) + Math.floor(Math.random() * 1500)
        : isContinuingRecovery
        ? 1_500
        : baseMs;

      deltaPollTimer = setTimeout(async () => {
        deltaPollTimer = null;
        if (isCancelled || !isLoggedInRef.current || !hasActiveAuthSession()) return;
        const canPoll =
          (typeof navigator === 'undefined' || navigator.onLine) &&
          (typeof document === 'undefined' || document.visibilityState === 'visible') &&
          !currentUserRef.current?.mustChangePassword &&
          !deltaSyncInFlightRef.current;

        if (canPoll) {
          try {
            if (ticketsRef.current.length > 0) {
              await runDeltaSync({ silent: true });
            } else {
              await loadCentralData({ silent: true });
            }
          } catch {}
        }
        // Only schedule if an active request didn't already defer scheduling to its finally block
        if (!deltaSyncInFlightRef.current) {
          scheduleNextDeltaPoll();
        }
      }, delayMs);
    };
    scheduleNextDeltaPollRef.current = scheduleNextDeltaPoll;
    scheduleNextDeltaPoll();

    return () => {
      isCancelled = true;
      scheduleNextDeltaPollRef.current = null;
      deltaSyncInFlightRef.current = false;
      domainCoordinator.dispose();
      cancelPendingDeltaRetry();
      if (deltaPollTimer) {
        clearTimeout(deltaPollTimer);
        deltaPollTimer = null;
      }
      if (deltaSyncAbortRef.current) {
        deltaSyncAbortRef.current.abort();
        deltaSyncAbortRef.current = null;
      }
      if (centralBootAbortRef.current) {
        centralBootAbortRef.current.abort();
        centralBootAbortRef.current = null;
      }
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleWindowFocusOrVisible);
      document.removeEventListener('visibilitychange', handleWindowFocusOrVisible);
      for (const tm of typingExpiryTimersRef.current.values()) {
        clearTimeout(tm);
      }
      typingExpiryTimersRef.current.clear();
      unsubWorkOrders?.();
      unsubMessages?.();
      unsubPresence?.();
      unsubTyping?.();
      unsubUsers?.();
      unsubGlobalConfigs?.();
      unsubRoles?.();
      unsubContractors?.();
      unsubCoverageAreas?.();
      unsubOperationalDate?.();
      unsubProgressReports?.();
      unsubStaffAccess?.();
    };
  }, [isLoggedIn, currentUser?.id]);

  const wasInstallerTrackingRef = useRef<boolean>(false);

  // Non-blocking background Installer Live GPS Initialization & Synchronization (starts ONLY after Attendance clears)
  useEffect(() => {
    if (!isLoggedIn || !currentUser?.id || currentUser.role !== 'installer') {
      setInstallerAutoGpsStage(null);
      setInstallerGpsFailure(null);
      autoGpsAttemptKeyRef.current = '';
      lastGpsDialogErrorKeyRef.current = '';
      if (wasInstallerTrackingRef.current || (isLoggedIn && currentUser?.role && currentUser.role !== 'installer')) {
        installerGpsTracker.stopTracking();
      }
      wasInstallerTrackingRef.current = false;
      return;
    }
    wasInstallerTrackingRef.current = true;
    if (
      currentUser.mustChangePassword ||
      !installerAttendanceCleared ||
      staffAccessMode === 'LEAVE_RESTRICTED' ||
      Boolean(leaveAccessVerificationError)
    ) {
      setInstallerAutoGpsStage(null);
      if (staffAccessMode === 'LEAVE_RESTRICTED' || Boolean(leaveAccessVerificationError)) {
        installerGpsTracker.stopTracking();
        setInstallerGpsFailure(null);
      }
      return;
    }

    let cancelled = false;

    const ensureBackgroundGpsSync = async () => {
      let sessionIdFromStorage: string | null = null;
      let tokenFromStorage: string | null = null;
      try {
        const rawSess = safeLocalStorageGet('morajaws_auth_session');
        if (rawSess) {
          const parsed = JSON.parse(rawSess);
          sessionIdFromStorage = parsed?.sessionId || null;
          tokenFromStorage = parsed?.accessToken || parsed?.token || null;
        }
      } catch {}

      if (installerGpsTracker.isVerifiedForSession(currentUser.id, sessionIdFromStorage)) {
        if (!cancelled) {
          setInstallerAutoGpsStage(null);
          setInstallerGpsFailure(null);
        }
        return;
      }

      const attemptKey = `${currentUser.id}:${sessionIdFromStorage || 'default'}`;
      if (autoGpsAttemptKeyRef.current === attemptKey) {
        return;
      }
      autoGpsAttemptKeyRef.current = attemptKey;

      if (!cancelled) {
        setInstallerAutoGpsStage(INSTALLER_AUTO_GPS_STAGE_LABELS.checking_permission);
      }
      const gpsResult = await installerGpsTracker.performAutomaticInitialGpsSync({
        userId: currentUser.id,
        role: currentUser.role,
        sessionId: sessionIdFromStorage,
        accessToken: tokenFromStorage,
        onStageChange: (_stageKey, label) => {
          if (!cancelled) setInstallerAutoGpsStage(label);
        }
      });
      if (cancelled) return;

      setInstallerAutoGpsStage(null);

      if (!gpsResult.ok) {
        const nextLocationStatus = mapGpsReasonToLocationStatus(gpsResult.reason);
        const errMsg =
          gpsResult.errorMessage ||
          'GPS perangkat belum terhubung. Aktifkan izin lokasi atau GPS lalu tekan Retry.';
        lastGpsDialogErrorKeyRef.current = `${gpsResult.reason || 'ERROR'}:${nextLocationStatus}`;
        setInstallerGpsFailure({
          reason: gpsResult.reason || 'GPS_POSITION_UNAVAILABLE',
          locationStatus: nextLocationStatus,
          errorMessage: errMsg,
          actionHint: gpsResult.actionHint,
          isDialogOpen: true,
          occurredAt: new Date().toISOString()
        });
        toast.warning(errMsg, 'GPS Belum Terhubung', { duration: 6000 });
        return;
      }

      lastGpsDialogErrorKeyRef.current = '';
      setInstallerGpsFailure(null);
    };

    void ensureBackgroundGpsSync();

    const unsubRevokeWatch = installerGpsTracker.subscribe(snap => {
      if (cancelled || !isLoggedInRef.current || currentUserRef.current?.role !== 'installer') return;
      if (currentUserRef.current?.mustChangePassword) return;
      if (
        snap.stage === 'LOCATION_CONNECTED' &&
        snap.locationStatus === 'Location Fresh'
      ) {
        lastGpsDialogErrorKeyRef.current = '';
        setInstallerGpsFailure(null);
        return;
      }
      if (
        snap.stage === 'LOCATION_ERROR' &&
        (snap.permissionState === 'denied' ||
          snap.locationStatus === 'Permission Denied' ||
          snap.locationStatus === 'GPS Disabled' ||
          snap.locationStatus === 'No Signal')
      ) {
        const reason =
          snap.permissionState === 'denied' || snap.locationStatus === 'Permission Denied'
            ? 'GPS_PERMISSION_DENIED'
            : snap.locationStatus === 'No Signal'
            ? 'GPS_TIMEOUT'
            : 'GPS_POSITION_UNAVAILABLE';
        const errorKey = `${reason}:${snap.locationStatus}`;
        if (lastGpsDialogErrorKeyRef.current === errorKey) return;
        lastGpsDialogErrorKeyRef.current = errorKey;

        const failure = buildInstallerGpsFailure(reason, {
          errorMessage: snap.errorMessage || undefined
        });
        setInstallerGpsFailure({
          reason: failure.reason || reason,
          locationStatus: snap.locationStatus,
          errorMessage: failure.errorMessage || 'Koneksi GPS perangkat terputus.',
          actionHint: failure.actionHint,
          isDialogOpen: true,
          occurredAt: new Date().toISOString()
        });
      }
    });

    const handleAuthChanged = () => {
      if (!isLoggedInRef.current) return;
      void ensureBackgroundGpsSync();
    };

    window.addEventListener('morajaws:auth-changed', handleAuthChanged);
    return () => {
      cancelled = true;
      unsubRevokeWatch();
      window.removeEventListener('morajaws:auth-changed', handleAuthChanged);
    };
  }, [
    isLoggedIn,
    currentUser?.id,
    currentUser?.role,
    currentUser?.mustChangePassword,
    installerAttendanceCleared,
    staffAccessMode,
    leaveAccessVerificationError
  ]);

  // Explicit Supabase PostgreSQL data refresh via Express proxy
  const refreshDatabaseData = async (options?: { userInitiated?: boolean; silent?: boolean }) => {
    const isUser = options?.userInitiated !== false;
    const isSilent = options?.silent ?? !isUser;
    if (!navigator.onLine) {
      setSyncStatus('OFFLINE');
      setDatabaseStatus('offline');
      if (isUser) {
        toast.warning('Koneksi internet terputus. Menggunakan data offline lokal.', 'Mode Offline');
      }
      return;
    }
    setSyncStatus('SYNCING');
    setDatabaseStatus('connecting');
    invalidateWoCache();
    explicitDataReloadRef.current = isUser;
    try {
      await loadCentralData({ userInitiated: isUser, silent: isSilent });
    } finally {
      explicitDataReloadRef.current = false;
    }
  };

  const markTicketEditing = (ticketId: string | null | undefined, isEditing: boolean) => {
    markTicketEditingState(ticketId, isEditing);
    if (!isEditing && ticketId) {
      protectedEditNotifiedRef.current.delete(String(ticketId));
    }
  };

  const clearAllUserScopedState = (options?: { nextUserId?: string | null; nextSessionId?: string | null; preserveOfflineTickets?: boolean }) => {
    const previousUid = currentUserRef.current?.id || readStoredAuthCredentials().userId;
    authEpochRef.current.beginTransition({
      userId: options?.nextUserId || null,
      sessionId: options?.nextSessionId || null
    });
    activeSessionIdRef.current = options?.nextSessionId || null;
    initialSyncDoneRef.current = false;
    installerGpsTracker.stopTracking();
    setInstallerAutoGpsStage(null);
    setInstallerAttendanceCleared(false);
    setInstallerGpsFailure(null);
    setInstallerGpsRetryBusy(false);
    autoGpsAttemptKeyRef.current = '';
    lastGpsDialogErrorKeyRef.current = '';
    cancelPendingDeltaRetry();
    scheduleNextDeltaPollRef.current = null;
    deltaSyncInFlightRef.current = false;
    syncSeqGuardRef.current.reset();
    resetWoSyncEngineState();
    clearInFlightFetch('sync:delta');
    clearInFlightFetch('central:bootstrap');
    lastDeltaWatermarkRef.current = '';
    deltaRecoveryCursorRef.current = null;
    deltaRecoverySinceRef.current = null;
    deltaRecoveryAttemptsRef.current = 0;
    deltaRecoveryStalledRef.current = false;
    syncRetryCountRef.current = 0;
    consecutiveSyncErrorToastShownRef.current = false;
    protectedEditNotifiedRef.current.clear();

    if (centralBootAbortRef.current) {
      centralBootAbortRef.current.abort();
      centralBootAbortRef.current = null;
    }
    if (deltaSyncAbortRef.current) {
      deltaSyncAbortRef.current.abort();
      deltaSyncAbortRef.current = null;
    }
    if (kpiAbortRef.current) {
      kpiAbortRef.current.abort();
      kpiAbortRef.current = null;
    }
    if (kpiRefreshTimerRef.current) {
      clearTimeout(kpiRefreshTimerRef.current);
      kpiRefreshTimerRef.current = null;
    }
    if (phase3IdleTimerRef.current !== null) {
      clearTimeout(phase3IdleTimerRef.current);
      phase3IdleTimerRef.current = null;
    }
    kpiInFlightRef.current = null;
    dashboardActivationInFlightRef.current = null;

    setIsChangePasswordModalOpen(false);
    setUsers([]);
    setTickets([]);
    resetTicketMessages();
    setServerUnreadByTicket(null);
    setUnreadSummaryError(null);
    setStaffNotifications([]);
    staffAccessModeRef.current = 'NORMAL';
    leaveAccessVerificationErrorRef.current = null;
    setStaffAccessMode('NORMAL');
    setActiveLeaveInfo(null);
    setLeaveAccessVerificationError(null);
    setAuditLogs([]);
    setTicketActivities([]);
    setWaLogs([]);
    setPresenceByUserId({});
    setTypingByTicketId({});
    setKpiSummary(null);
    setKpiError(null);
    setLastKpiUpdatedAt(null);
    setIsKpiLoading(false);
    setActiveKpiDrilldown(null);
    setActiveImportBatchFilter(null);
    setImportBatchTickets([]);
    setKpiContractorFilter('ALL');
    setKpiAreaFilter('ALL');
    setWoMutationVersion(0);
    setLastSyncTime(null);
    setSyncError(null);

    locallyReadTicketIdsRef.current.clear();
    markingReadInFlightRef.current.clear();
    deliveredTriggeredRef.current.clear();
    hasHydratedChatMessagesRef.current = false;
    knownChatMessageIdsRef.current.clear();
    processedChatMessageLedgerRef.current.clear();
    ticketChatCountInfoRef.current.clear();
    pendingTicketChatMetaRef.current.clear();
    partialHistoryTicketIdsRef.current.clear();
    completeHistoryTicketIdsRef.current.clear();
    notifiedChatSoundIdsRef.current.clear();
    notifiedWoEventKeysRef.current.clear();
    failedMessagePayloadsRef.current.clear();
    unreadSummarySeqRef.current += 1;
    chatRefreshGlobalSeqRef.current += 1;
    chatRefreshSessionEpochRef.current += 1;
    chatRefreshSeqByTicketRef.current.clear();

    safeLocalStorageRemove(STORAGE_KEYS.MESSAGES);
    if (previousUid) {
      safeLocalStorageRemove(`morajaws_active_tab_${previousUid}`);
    }
    removeBackgroundOperation('op_load_central_data');
    removeBackgroundOperation('op_load_delta_sync');
    if (!options?.preserveOfflineTickets) {
      clearOfflineTickets().catch(() => {});
    }
  };

  const applyBootstrapHydration = (
    data: any,
    options: { isPhase2Full?: boolean; headers: Record<string, string>; requestEpoch?: number; expectedUserId?: string | null; expectedSessionId?: string | null }
  ): { aborted?: boolean; resolvedRole: UserRole; resolvedUserId: string; resolvedActive: boolean; passwordChangeRequired: boolean } => {
    const reqEpoch = options.requestEpoch ?? authEpochRef.current.getEpoch();
    const expectedUid = options.expectedUserId !== undefined
      ? options.expectedUserId
      : isLoggedInRef.current
      ? currentUserRef.current?.id || null
      : null;
    const expectedSid = options.expectedSessionId !== undefined
      ? options.expectedSessionId
      : isLoggedInRef.current
      ? activeSessionIdRef.current
      : null;

    const validation = validateBootstrapIdentityPayload({
      payload: data,
      requestEpoch: reqEpoch,
      activeEpoch: authEpochRef.current.getEpoch(),
      expectedUserId: expectedUid,
      expectedSessionId: expectedSid
    });

    const liveWIB = data?.operationalDateWIB || getJakartaDateString(0);
    if (reqEpoch === authEpochRef.current.getEpoch()) {
      setTodayWIB(liveWIB);
      setOperationalDateState(liveWIB);
      safeLocalStorageSet('morajaws_operational_date', liveWIB);
    }

    if (!validation.accepted || !validation.user) {
      if (validation.reason === 'stale_epoch') {
        return {
          aborted: true,
          resolvedRole: currentUserRef.current.role,
          resolvedUserId: currentUserRef.current.id,
          resolvedActive: currentUserRef.current.active,
          passwordChangeRequired: false
        };
      }

      const hadClientSession = Boolean(
        options.headers['Authorization'] ||
        isLoggedInRef.current ||
        safeLocalStorageGet('morajaws_logged_in') === 'true'
      );

      if (
        hadClientSession &&
        (validation.reason === 'unauthenticated_payload' ||
          validation.reason === 'user_id_mismatch' ||
          validation.reason === 'session_id_mismatch' ||
          validation.reason === 'missing_user_id')
      ) {
        clearAllUserScopedState();
        setIsLoggedIn(false);
        setCurrentUser(UNAUTHENTICATED_USER);
        safeLocalStorageSet('morajaws_logged_in', 'false');
        safeLocalStorageRemove('morajaws_auth_session');
        try {
          window.dispatchEvent(new CustomEvent('morajaws:auth-changed'));
        } catch {}
      }

      return {
        aborted: true,
        resolvedRole: UNAUTHENTICATED_USER.role,
        resolvedUserId: '',
        resolvedActive: false,
        passwordChangeRequired: false
      };
    }

    const verifiedUser = validation.user;
    if (validation.sessionId) {
      activeSessionIdRef.current = validation.sessionId;
    }
    authEpochRef.current.updateIdentity({
      userId: verifiedUser.id,
      sessionId: validation.sessionId || activeSessionIdRef.current
    });

    // Replace currentUser cleanly from verified backend identity (never merge stale fields from prior account)
    setCurrentUser({ ...verifiedUser });
    currentUserRef.current = { ...verifiedUser };
    const resolvedRole: UserRole = verifiedUser.role;
    const resolvedUserId: string = verifiedUser.id;
    const resolvedActive: boolean = verifiedUser.active !== false;

    if (data.rolePermissions && typeof data.rolePermissions === 'object') {
      setDynamicRolePermissions(data.rolePermissions);
      setRolePermissions({ ...DEFAULT_ROLE_PERMISSIONS, ...data.rolePermissions });
    }

    const passwordChangeRequired = Boolean(data.passwordChangeRequired || verifiedUser.mustChangePassword);
    const isLeaveSubject = resolvedRole === 'dispatch' || resolvedRole === 'installer';
    const leaveVerificationFailed = Boolean(isLeaveSubject && data.leaveAccessVerificationFailed);
    const resolvedAccessMode: StaffAccessMode =
      isLeaveSubject && !leaveVerificationFailed && data.staffAccessMode === 'LEAVE_RESTRICTED'
        ? 'LEAVE_RESTRICTED'
        : 'NORMAL';

    applyLeaveAccessState({
      accessMode: resolvedAccessMode,
      activeLeave: data.activeLeave || null,
      verificationFailed: leaveVerificationFailed,
      error: data.leaveAccessError || null,
      roleOverride: resolvedRole
    });

    const blockOperationalHydration =
      isLeaveSubject && (resolvedAccessMode === 'LEAVE_RESTRICTED' || leaveVerificationFailed);

    if (blockOperationalHydration) {
      setTickets([]);
      resetTicketMessages();
      setServerUnreadByTicket(null);
      setUnreadSummaryError(null);
    } else if (Array.isArray(data.tickets)) {
      const liveTodayWIB = getJakartaDateString(0);
      const hydratedTickets =
        resolvedRole === 'installer'
          ? data.tickets.filter((t: Ticket) => !t?.isDeleted && !t?.isArchived && isTicketVisibleToInstallerToday(t, liveTodayWIB))
          : data.tickets;
      if (options.isPhase2Full) {
        setTickets(prev => {
          const merged = mergeProgressiveHydration(prev, hydratedTickets);
          return resolvedRole === 'installer'
            ? merged.filter(t => !t?.isDeleted && !t?.isArchived && isTicketVisibleToInstallerToday(t, liveTodayWIB))
            : merged;
        });
        setWoCache(getUserScopedWoKey('wo:full', resolvedUserId), hydratedTickets, data.serverTime);
      } else {
        setTickets(prev => {
          const merged = prev.length > 0 ? mergeDeltaTickets(prev, hydratedTickets, []).tickets : hydratedTickets;
          return resolvedRole === 'installer'
            ? merged.filter(t => !t?.isDeleted && !t?.isArchived && isTicketVisibleToInstallerToday(t, liveTodayWIB))
            : merged;
        });
        setWoCache(getUserScopedWoKey('wo:critical', resolvedUserId), hydratedTickets, data.serverTime);
      }
    }

    if (!blockOperationalHydration) {
      if (Array.isArray(data.ticketMessages) && (!data.isCriticalMode || data.ticketMessages.length > 0)) {
        const hydratedMessages: TicketMessage[] = mergeTicketMessagesSafe([], data.ticketMessages);
        if (!hasHydratedChatMessagesRef.current) {
          hydratedMessages.forEach(m => {
            if (m?.id) knownChatMessageIdsRef.current.add(m.id);
          });
          hasHydratedChatMessagesRef.current = true;
        }
        commitTicketMessages(prev => mergeTicketMessagesSafe(prev, hydratedMessages));
        if (resolvedUserId) {
          triggerDeliveryReceiptsForMessages(hydratedMessages, resolvedUserId);
        }
      } else if (!hasHydratedChatMessagesRef.current && options.isPhase2Full) {
        hasHydratedChatMessagesRef.current = true;
      }

      if (data.unreadSummary?.unreadByTicket && typeof data.unreadSummary.unreadByTicket === 'object') {
        setServerUnreadByTicket(data.unreadSummary.unreadByTicket);
        setUnreadSummaryError(null);
      } else if (resolvedUserId && resolvedActive && !passwordChangeRequired && (options.isPhase2Full || serverUnreadByTicketRef.current === null)) {
        void refreshLiveChatUnreadSummary();
      }
    }

    if (Array.isArray(data.contractors) && data.contractors.length > 0) {
      setContractors(deduplicateContractors(data.contractors));
    }
    if (Array.isArray(data.coverageAreas) && data.coverageAreas.length > 0) {
      setCoverageAreas(data.coverageAreas);
    }
    if (Array.isArray(data.templates) && data.templates.length > 0) {
      setTemplates(
        data.templates
          .filter((tpl: any) => tpl && typeof tpl === 'object')
          .map((tpl: any) => {
            const payload = tpl.payload && typeof tpl.payload === 'object' ? tpl.payload : {};
            const resolvedBody =
              typeof tpl.messageBody === 'string'
                ? tpl.messageBody
                : typeof tpl.body === 'string'
                ? tpl.body
                : typeof payload.messageBody === 'string'
                ? payload.messageBody
                : '';
            return {
              id: String(tpl.id || payload.id || ''),
              name: typeof tpl.name === 'string' ? tpl.name : String(payload.name || ''),
              description: typeof tpl.description === 'string' ? tpl.description : String(payload.description || ''),
              category: typeof tpl.category === 'string' ? tpl.category : String(payload.category || ''),
              messageBody: resolvedBody,
              availableVariables: Array.isArray(tpl.availableVariables)
                ? tpl.availableVariables
                : Array.isArray(payload.availableVariables)
                ? payload.availableVariables
                : [],
              isDefault: typeof tpl.isDefault === 'boolean' ? tpl.isDefault : Boolean(payload.isDefault),
              active: tpl.active !== false,
              editableByRole: Array.isArray(tpl.editableByRole)
                ? tpl.editableByRole
                : Array.isArray(payload.editableByRole)
                ? payload.editableByRole
                : ['super_admin', 'dispatch', 'leader'],
              createdBy: tpl.createdBy || tpl.created_by || payload.createdBy || 'System',
              updatedBy: tpl.updatedBy || tpl.updated_by || payload.updatedBy || 'System',
              version: typeof tpl.version === 'number' ? tpl.version : typeof payload.version === 'number' ? payload.version : 1,
              lastUpdated: tpl.lastUpdated || tpl.updated_at || payload.lastUpdated || new Date().toISOString()
            } as WhatsAppTemplate;
          })
      );
    }

    if (
      !deltaRecoveryCursorRef.current &&
      data.serverTime &&
      shouldAdvanceWatermark(lastDeltaWatermarkRef.current, data.serverTime)
    ) {
      lastDeltaWatermarkRef.current = data.serverTime;
    }

    if (data.realtimeTransport || data.sseSupported === false) {
      supabaseDb.setTransportHintFromServer(
        data.realtimeTransport,
        data.sseSupported,
        Number(data.recommendedPollMs) || GLOBAL_AUTO_SYNC_INTERVAL_MS
      );
    }

    setDatabaseStatus('connected');
    setIsDatabaseReady(true);
    setSyncStatus('SAVED');
    setLastSyncTime(new Date().toISOString());
    setSyncError(null);
    syncRetryCountRef.current = 0;

    return { resolvedRole, resolvedUserId, resolvedActive, passwordChangeRequired };
  };

  const runDeltaSync = async (options?: { force?: boolean; userInitiated?: boolean; silent?: boolean }): Promise<void> => {
    if (!isLoggedInRef.current || !hasActiveAuthSession()) return;
    getAuthHeaders();
    if (currentUserRef.current?.mustChangePassword) return;
    if (!navigator.onLine) {
      cancelPendingDeltaRetry();
      setSyncStatus('OFFLINE');
      setDatabaseStatus('offline');
      return;
    }

    if (options?.force) {
      if (deltaSyncAbortRef.current) {
        deltaSyncAbortRef.current.abort();
        deltaSyncAbortRef.current = null;
      }
      deltaSyncInFlightRef.current = false;
      clearInFlightFetch('sync:delta');
    }

    return dedupedFetch('sync:delta', async () => {
      const seq = syncSeqGuardRef.current.next('sync:delta');
      const capturedEpoch = authEpochRef.current.getEpoch();
      const sessionUserId = currentUserRef.current?.id;
      const sessionIdSnapshot = activeSessionIdRef.current;
      const controller = new AbortController();
      deltaSyncAbortRef.current = controller;
      const isUser = Boolean(options?.userInitiated || explicitDataReloadRef.current);
      const isSilent = options?.silent ?? !isUser;
      const showSyncToast = shouldShowSyncLoadingToast({
        initialSyncDone: initialSyncDoneRef.current,
        userInitiated: isUser,
        hasActiveSession: hasActiveAuthSession(),
        silent: isSilent
      });
      const deltaOpId = showSyncToast
        ? startDataLoadingOperation({
            operationId: 'op_load_delta_sync',
            moduleName: 'Sinkronisasi Work Order',
            sourceName: 'Supabase Realtime Delta',
            stage: 'Menghubungkan ke database',
            loadedCount: null,
            totalCount: null,
            onRetry: () => {
              void runDeltaSync({ force: true, userInitiated: true });
            }
          })
        : null;
      const clientFetchStartMs = Date.now();
      let serverRequestId: string | null = null;
      let clientResponseMs = 0;
      let clientMergeMs = 0;
      let deltaRawMsgCount = 0;
      let deltaChangedMsgCount = 0;
      let deltaNewMsgCount = 0;
      try {
        deltaSyncInFlightRef.current = true;
        cancelPendingDeltaRetry();
        setSyncStatus('SYNCING');
        if (deltaOpId) {
          updateDataLoadingOperationProgress(deltaOpId, { stage: 'Mengambil data' });
        }
        // Subtract a 5s safety overlap window so serverless/DB clock skew never skips concurrent writes.
        // While resuming an incomplete delta recovery page, keep `since` pinned and pass `msgCursor`.
        const activeRecoveryCursor = deltaRecoveryCursorRef.current;
        const rawWatermark = lastDeltaWatermarkRef.current;
        const parsedWatermarkMs = rawWatermark ? Date.parse(rawWatermark) : NaN;
        const baseSinceIso = Number.isFinite(parsedWatermarkMs)
          ? new Date(parsedWatermarkMs - 5_000).toISOString()
          : new Date(Date.now() - 5 * 60 * 1000).toISOString();
        const sinceIso =
          activeRecoveryCursor && deltaRecoverySinceRef.current
            ? deltaRecoverySinceRef.current
            : baseSinceIso;
        const deltaParams = new URLSearchParams({ since: sinceIso });
        if (activeRecoveryCursor) {
          deltaParams.set('msgCursor', activeRecoveryCursor);
        }
        const res = await authenticatedFetch(
          `/api/sync/delta?${deltaParams.toString()}`,
          { signal: controller.signal },
          { timeoutMs: 18_000 }
        );
        serverRequestId = res.headers?.get?.('x-request-id') || null;
        const parsedDelta = await parseSafeApiResponse<any>(res, '/api/sync/delta');
        clientResponseMs = Date.now() - clientFetchStartMs;
        if (
          controller.signal.aborted ||
          !isLoggedInRef.current ||
          !hasActiveAuthSession() ||
          !authEpochRef.current.isCurrent(capturedEpoch, sessionUserId, sessionIdSnapshot) ||
          currentUserRef.current?.id !== sessionUserId ||
          !syncSeqGuardRef.current.isLatest('sync:delta', seq)
        ) {
          if (deltaOpId && (syncSeqGuardRef.current.isLatest('sync:delta', seq) || !isLoggedInRef.current)) {
            removeBackgroundOperation(deltaOpId);
          }
          return;
        }
        if (!res.ok) {
          if (res.status === 401) {
            if (deltaOpId) removeBackgroundOperation(deltaOpId);
            return;
          }
          if (res.status === 403 && parsedDelta.data?.code === 'PASSWORD_CHANGE_REQUIRED') {
            setCurrentUser(prev => ({ ...prev, mustChangePassword: true }));
            if (deltaOpId) removeBackgroundOperation(deltaOpId);
            return;
          }
          if (res.status === 403 && parsedDelta.data?.code === 'STAFF_LEAVE_ACCESS_RESTRICTED') {
            applyLeaveAccessState({
              accessMode: 'LEAVE_RESTRICTED',
              activeLeave: parsedDelta.data?.activeLeave || null,
              verificationFailed: false,
              error: null
            });
            if (deltaOpId) removeBackgroundOperation(deltaOpId);
            return;
          }
          if (res.status === 503 && parsedDelta.data?.code === 'STAFF_LEAVE_STATUS_UNAVAILABLE') {
            applyLeaveAccessState({
              verificationFailed: true,
              error: {
                code: parsedDelta.data?.code || 'STAFF_LEAVE_STATUS_UNAVAILABLE',
                message: parsedDelta.data?.error || 'Status jadwal izin/libur tidak dapat diverifikasi.',
                schemaMissing: Boolean(parsedDelta.data?.schemaMissing)
              }
            });
            if (deltaOpId) removeBackgroundOperation(deltaOpId);
            return;
          }
          if (res.status === 400 && parsedDelta.data?.code === 'INVALID_DELTA_CURSOR') {
            deltaRecoveryCursorRef.current = null;
            deltaRecoverySinceRef.current = null;
            deltaRecoveryAttemptsRef.current = 0;
            deltaRecoveryStalledRef.current = true;
            throw new Error(parsedDelta.error || 'Cursor pemulihan delta tidak valid.');
          }
          throw new Error(parsedDelta.error || `Delta sync HTTP ${res.status}`);
        }
        const data = parsedDelta.data;
        if (!data?.success) throw new Error(parsedDelta.error || data?.error || 'Delta sync gagal');

        const activeRole = currentUserRef.current?.role;
        const isDeltaLeaveSubject = activeRole === 'dispatch' || activeRole === 'installer';
        const prevLeaveMode = staffAccessModeRef.current;
        const deltaLeaveFailed = Boolean(isDeltaLeaveSubject && data.leaveAccessVerificationFailed);
        const deltaLeaveMode: StaffAccessMode =
          isDeltaLeaveSubject && !deltaLeaveFailed && data.staffAccessMode === 'LEAVE_RESTRICTED'
            ? 'LEAVE_RESTRICTED'
            : 'NORMAL';

        if (isDeltaLeaveSubject && (data.staffAccessMode || deltaLeaveFailed)) {
          applyLeaveAccessState({
            accessMode: deltaLeaveMode,
            activeLeave: data.activeLeave || null,
            verificationFailed: deltaLeaveFailed,
            error: data.leaveAccessError || null
          });
        }

        const isDeltaLeaveBlocked =
          isDeltaLeaveSubject && (deltaLeaveMode === 'LEAVE_RESTRICTED' || deltaLeaveFailed);

        if (deltaLeaveMode === 'NORMAL' && !deltaLeaveFailed && prevLeaveMode === 'LEAVE_RESTRICTED') {
          deltaRecoveryCursorRef.current = null;
          deltaRecoverySinceRef.current = null;
          deltaRecoveryAttemptsRef.current = 0;
          deltaRecoveryStalledRef.current = false;
          void loadCentralData({ silent: true });
        }

        if (deltaOpId) {
          updateDataLoadingOperationProgress(deltaOpId, {
            stage: 'Memproses data',
            loadedCount: isDeltaLeaveBlocked
              ? 0
              : (Array.isArray(data.tickets) ? data.tickets.length : 0) +
                (Array.isArray(data.ticketMessages) ? data.ticketMessages.length : 0),
            totalCount: null
          });
        }

        if (data.realtimeTransport || data.sseSupported === false) {
          supabaseDb.setTransportHintFromServer(
            data.realtimeTransport,
            data.sseSupported,
            Number(data.recommendedPollMs) || GLOBAL_AUTO_SYNC_INTERVAL_MS
          );
        }

        const liveTodayWIB = getJakartaDateString(0);
        const rawUpdatedTickets: Ticket[] =
          !isDeltaLeaveBlocked && Array.isArray(data.tickets) ? data.tickets : [];
        const updatedTickets: Ticket[] =
          activeRole === 'installer'
            ? rawUpdatedTickets.filter(t => !t?.isDeleted && !t?.isArchived && isTicketVisibleToInstallerToday(t, liveTodayWIB))
            : rawUpdatedTickets;
        const deletedIds: string[] =
          !isDeltaLeaveBlocked && Array.isArray(data.deletedIds) ? data.deletedIds : [];
        const scopedActiveIds: string[] | null =
          !isDeltaLeaveBlocked && Array.isArray(data.scopedActiveIds) ? data.scopedActiveIds : null;
        const scopedActiveIdSet = scopedActiveIds ? new Set(scopedActiveIds.map(String)) : null;
        const deltaMessages: TicketMessage[] =
          !isDeltaLeaveBlocked && Array.isArray(data.ticketMessages) ? data.ticketMessages : [];

        if (
          !isDeltaLeaveBlocked &&
          (updatedTickets.length > 0 ||
            deletedIds.length > 0 ||
            (scopedActiveIdSet !== null && activeRole === 'installer') ||
            options?.force)
        ) {
          let prunedTicketIds: string[] = [];
          setTickets(prev => {
            const merged = mergeDeltaTickets(prev, updatedTickets, deletedIds);
            let nextList = merged.tickets;
            if (activeRole === 'installer') {
              const beforeIds = new Set(nextList.map(t => t.id));
              nextList = nextList.filter(t => {
                if (!t || t.isDeleted || t.isArchived) return false;
                if (!isTicketVisibleToInstallerToday(t, liveTodayWIB)) return false;
                if (scopedActiveIdSet && !scopedActiveIdSet.has(String(t.id))) return false;
                return true;
              });
              prunedTicketIds = Array.from(beforeIds).filter(id => !nextList.some(t => t.id === id));
            }
            if (merged.skippedEditedIds.length > 0) {
              merged.skippedEditedIds.forEach(sid => {
                if (!protectedEditNotifiedRef.current.has(sid)) {
                  protectedEditNotifiedRef.current.add(sid);
                  toast.info(
                    'Perubahan database tersedia di background. Editan aktif Anda tetap dilindungi.',
                    'Sinkronisasi Terproteksi'
                  );
                }
              });
            }
            setWoCache(getUserScopedWoKey('wo:full', sessionUserId), nextList, data.serverTime || lastDeltaWatermarkRef.current);
            return nextList;
          });
          if (prunedTicketIds.length > 0) {
            const prunedSet = new Set(prunedTicketIds);
            commitTicketMessages(prev => prev.filter(m => !prunedSet.has(m.ticketId)));
            prunedTicketIds.forEach(id => clearTicketChatState(id));
          }
          if (updatedTickets.length > 0 || deletedIds.length > 0 || prunedTicketIds.length > 0) {
            scheduleKpiRefreshRef.current?.();
            updatedTickets.slice(0, 20).forEach(ut => {
              supabaseDb.dispatchExternalRealtimeEvent({
                table: 'work_orders',
                eventType: 'UPDATE',
                record: ut,
                timestamp: data.serverTime
              });
            });
            deletedIds.slice(0, 20).forEach(did => {
              supabaseDb.dispatchExternalRealtimeEvent({
                table: 'work_orders',
                eventType: 'DELETE',
                record: { id: did, isDeleted: true },
                timestamp: data.serverTime
              });
            });
          }
        }

        deltaRawMsgCount = deltaMessages.length;
        if (deltaMessages.length > 0) {
          const mergeStartMs = Date.now();
          const { newMessages, changedMessages, allChanged } = diffChangedDeltaTicketMessages(
            ticketMessagesRef.current,
            deltaMessages
          );
          deltaNewMsgCount = newMessages.length;
          deltaChangedMsgCount = allChanged.length;

          if (allChanged.length > 0) {
            // Mark already-known modified messages (e.g. receipt updates) before notifying strictly new messages
            changedMessages.forEach(m => {
              if (m?.id) knownChatMessageIdsRef.current.add(m.id);
            });
            const mergedDeltaMsgsSnapshot = commitTicketMessages(prev =>
              mergeTicketMessagesSafe(prev, allChanged)
            );
            // Record ledger & compute countInfo/category outcomes strictly OUTSIDE setTickets (StrictMode purity)
            const deltaMessageOutcomes = recordMessagesWithCategoryOutcomes(
              processedChatMessageLedgerRef.current,
              ticketsRef.current,
              allChanged
            );
            const metaSnapshot = captureChatMetadataSnapshot({
              countInfoByTicketId: ticketChatCountInfoRef.current,
              partialHistoryTicketIds: partialHistoryTicketIdsRef.current,
              completeHistoryTicketIds: completeHistoryTicketIdsRef.current
            });
            const deltaBaselineTickets = buildChatBaselineTickets(allChanged);
            const deltaReconciled = computeSyncedTicketsMetadataFromMessages(
              deltaBaselineTickets,
              allChanged,
              mergedDeltaMsgsSnapshot,
              {
                ...metaSnapshot,
                messageOutcomes: deltaMessageOutcomes
              }
            );
            commitChatMetadataUpdates(
              deltaReconciled.countInfoUpdates,
              deltaReconciled.chatMetaUpdates
            );
            setTickets(prevTickets =>
              syncTicketsMetadataFromMessages(prevTickets, allChanged, mergedDeltaMsgsSnapshot, {
                countInfoByTicketId: metaSnapshot.countInfoByTicketId,
                messageOutcomes: deltaMessageOutcomes,
                partialHistoryTicketIds: metaSnapshot.partialHistoryTicketIds,
                completeHistoryTicketIds: metaSnapshot.completeHistoryTicketIds,
                mutateCountInfo: false
              })
            );
            triggerDeliveryReceiptsForMessages(allChanged);
            void refreshLiveChatUnreadSummary();
            if (newMessages.length > 0) {
              // Notify ALL genuinely new incoming messages (never truncated to slice(-10))
              notifyIncomingChatMessages(newMessages, { fromDelta: true });
            }
            const latestEvtMsg = newMessages.length > 0 ? newMessages[newMessages.length - 1] : allChanged[allChanged.length - 1];
            supabaseDb.dispatchExternalRealtimeEvent({
              table: 'ticket_messages',
              eventType: newMessages.length > 0 ? 'INSERT' : 'UPDATE',
              record: latestEvtMsg,
              timestamp: data.serverTime,
              source: 'delta_sync'
            });
          } else if (unreadSummaryErrorRef.current) {
            void refreshLiveChatUnreadSummary();
          }
          clientMergeMs = Date.now() - mergeStartMs;
        } else if (unreadSummaryErrorRef.current) {
          void refreshLiveChatUnreadSummary();
        }

        if (data.rolePermissions && typeof data.rolePermissions === 'object') {
          setDynamicRolePermissions(data.rolePermissions);
          setRolePermissions({ ...DEFAULT_ROLE_PERMISSIONS, ...data.rolePermissions });
          if (typeof data.rolePermissionsVersion === 'number') {
            if (lastRolePermVersionRef.current !== null && lastRolePermVersionRef.current !== data.rolePermissionsVersion) {
              supabaseDb.dispatchExternalRealtimeEvent({
                table: 'roles',
                eventType: 'UPDATE',
                record: { version: data.rolePermissionsVersion },
                timestamp: data.serverTime
              });
            }
            lastRolePermVersionRef.current = data.rolePermissionsVersion;
            setRolePermissionsVersion(data.rolePermissionsVersion);
          }
        }
        if (
          data.globalConfigVersion !== undefined &&
          data.globalConfigVersion !== null &&
          lastGlobalConfigVersionRef.current !== null &&
          lastGlobalConfigVersionRef.current !== data.globalConfigVersion
        ) {
          supabaseDb.dispatchExternalRealtimeEvent({
            table: 'app_settings',
            eventType: 'UPDATE',
            record: { version: data.globalConfigVersion },
            timestamp: data.serverTime
          });
        }
        if (data.globalConfigVersion !== undefined && data.globalConfigVersion !== null) {
          lastGlobalConfigVersionRef.current = data.globalConfigVersion;
        }
        if (Array.isArray(data.staffNotifications) && data.staffNotifications.length > 0) {
          setStaffNotifications(prev => mergeStaffNotificationsList(prev, data.staffNotifications));
        }
        if (data.operationalDateWIB) {
          setTodayWIB(data.operationalDateWIB);
          setOperationalDateState(data.operationalDateWIB);
        }
        // Explicit completeness contract (fail-closed):
        // NEVER advance lastDeltaWatermarkRef if ticket_messages delta is incomplete or truncated.
        // When finishing a multi-page recovery, advance ONLY to the pinned page-1 watermarkCeiling
        // so concurrent writes during recovery are caught by the very next poll.
        const msgMeta =
          data.ticketMessagesMeta && typeof data.ticketMessagesMeta === 'object'
            ? data.ticketMessagesMeta
            : null;
        const msgIsComplete =
          data.ticketMessagesComplete === false || data.isComplete === false || msgMeta?.isComplete === false
            ? false
            : data.ticketMessagesTruncated === true || data.truncated === true || msgMeta?.truncated === true
            ? false
            : data.ticketMessagesHasMore === true || msgMeta?.hasMore === true
            ? false
            : true;
        const nextMsgCursorRaw =
          typeof data.ticketMessagesNextCursor === 'string' && data.ticketMessagesNextCursor.trim()
            ? data.ticketMessagesNextCursor.trim()
            : typeof data.nextCursor === 'string' && data.nextCursor.trim()
            ? data.nextCursor.trim()
            : typeof msgMeta?.nextCursor === 'string' && msgMeta.nextCursor.trim()
            ? msgMeta.nextCursor.trim()
            : null;
        const msgWatermarkCeiling =
          typeof msgMeta?.watermarkCeiling === 'string' && msgMeta.watermarkCeiling.trim()
            ? msgMeta.watermarkCeiling.trim()
            : null;
        const MAX_FAST_RECOVERY_PAGES = 10;

        if (msgIsComplete) {
          const safeWatermarkCandidate = activeRecoveryCursor
            ? msgWatermarkCeiling
            : msgWatermarkCeiling || data.serverTime;
          if (
            safeWatermarkCandidate &&
            shouldAdvanceWatermark(lastDeltaWatermarkRef.current, safeWatermarkCandidate)
          ) {
            lastDeltaWatermarkRef.current = safeWatermarkCandidate;
          }
          deltaRecoveryCursorRef.current = null;
          deltaRecoverySinceRef.current = null;
          deltaRecoveryAttemptsRef.current = 0;
          deltaRecoveryStalledRef.current = false;
        } else if (!nextMsgCursorRaw || nextMsgCursorRaw === activeRecoveryCursor) {
          // Missing or stalled continuation cursor: refuse to advance watermark and stop rapid loop.
          deltaRecoveryCursorRef.current = null;
          deltaRecoverySinceRef.current = null;
          deltaRecoveryAttemptsRef.current = 0;
          deltaRecoveryStalledRef.current = true;
          console.warn('[SyncDelta][Incomplete] Respons delta tidak lengkap tanpa cursor kelanjutan valid; watermark ditahan.', {
            requestId: serverRequestId,
            stalled: Boolean(nextMsgCursorRaw && nextMsgCursorRaw === activeRecoveryCursor),
            truncationReason: msgMeta?.truncationReason || null
          });
        } else {
          // Valid progressing continuation cursor: keep watermark pinned and schedule bounded continuation.
          const nextAttempts = deltaRecoveryAttemptsRef.current + 1;
          deltaRecoveryCursorRef.current = nextMsgCursorRaw;
          deltaRecoverySinceRef.current = sinceIso;
          deltaRecoveryAttemptsRef.current = nextAttempts;
          deltaRecoveryStalledRef.current = nextAttempts >= MAX_FAST_RECOVERY_PAGES;
        }
        if (deltaOpId) {
          updateDataLoadingOperationProgress(deltaOpId, { stage: 'Menyinkronkan data' });
        }
        supabaseDb.setDeltaPollingSyncOutcome(true, { eventAt: data.serverTime });
        setDatabaseStatus('connected');
        setSyncStatus('SAVED');
        setLastSyncTime(new Date().toISOString());
        setSyncError(null);
        syncRetryCountRef.current = 0;
        consecutiveSyncErrorToastShownRef.current = false;
        if (hasActiveAuthSession()) {
          initialSyncDoneRef.current = true;
        }
        if (deltaOpId) {
          completeDataLoadingOperation(deltaOpId, {
            stage: 'Memperbarui tampilan',
            loadedCount: updatedTickets.length + deltaMessages.length,
            totalCount: null
          });
        }
        if (
          typeof window !== 'undefined' &&
          (window as any).__LIVECHAT_TIMING_DEBUG__ === true
        ) {
          console.debug('[SyncDelta][ClientTiming]', {
            requestId: serverRequestId,
            fetchMs: clientResponseMs,
            mergeMs: clientMergeMs,
            totalMs: Date.now() - clientFetchStartMs,
            ticketsCount: updatedTickets.length,
            rawMsgCount: deltaRawMsgCount,
            changedMsgCount: deltaChangedMsgCount,
            newMsgCount: deltaNewMsgCount,
            isComplete: msgIsComplete,
            truncated: !msgIsComplete,
            resumedFromCursor: Boolean(activeRecoveryCursor)
          });
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          if (deltaOpId && (syncSeqGuardRef.current.isLatest('sync:delta', seq) || !isLoggedInRef.current)) {
            removeBackgroundOperation(deltaOpId);
          }
          return;
        }
        if (hasActiveAuthSession()) {
          initialSyncDoneRef.current = true;
        }
        syncRetryCountRef.current += 1;
        const errMsg = err?.message || 'Gagal sinkronisasi delta';
        if (deltaOpId) {
          failDataLoadingOperation(deltaOpId, errMsg);
        } else if (syncRetryCountRef.current >= 2 && !consecutiveSyncErrorToastShownRef.current) {
          consecutiveSyncErrorToastShownRef.current = true;
          toast.error('Gagal sinkronisasi, coba lagi');
        }
        supabaseDb.setDeltaPollingSyncOutcome(false, { error: errMsg, attempt: syncRetryCountRef.current });
        setSyncStatus('ERROR');
        setSyncError(errMsg);
        // Single backoff owner: clear any legacy retry timer and let scheduleNextDeltaPoll apply bounded exponential backoff
        cancelPendingDeltaRetry();
      } finally {
        const isOwner = deltaSyncAbortRef.current === controller;
        if (isOwner) {
          deltaSyncAbortRef.current = null;
          deltaSyncInFlightRef.current = false;
          if (
            isLoggedInRef.current &&
            hasActiveAuthSession() &&
            (typeof navigator === 'undefined' || navigator.onLine) &&
            (typeof document === 'undefined' || document.visibilityState === 'visible')
          ) {
            scheduleNextDeltaPollRef.current?.();
          }
        }
      }
    });
  };

  const revalidateWoView = async (
    viewKey: string,
    options?: { force?: boolean; userInitiated?: boolean; silent?: boolean }
  ): Promise<void> => {
    if (!hasActiveAuthSession()) return;
    if (currentUserRef.current?.mustChangePassword) return;
    if (!navigator.onLine) {
      setSyncStatus('OFFLINE');
      return;
    }
    if (!options?.force && shouldThrottleViewRevalidation(`view:${viewKey}`, 6_000)) {
      return;
    }
    const isUser = Boolean(options?.userInitiated);
    const isSilent = options?.silent ?? !isUser;
    if (ticketsRef.current.length === 0) {
      await loadCentralData({ userInitiated: isUser, silent: isSilent });
      return;
    }
    await runDeltaSync({ force: options?.force, userInitiated: isUser, silent: isSilent });
  };
  const revalidateWoViewRef = useRef(revalidateWoView);
  revalidateWoViewRef.current = revalidateWoView;

  const loadTicketDetailOnDemand = async (
    ticketId: string
  ): Promise<{ ticket?: Ticket; messages?: TicketMessage[]; activities?: any[] } | null> => {
    const cleanId = String(ticketId || '').trim();
    if (!cleanId) return null;
    if (!hasActiveAuthSession() || !navigator.onLine) return null;

    return dedupedFetch(`wo:detail:${cleanId}`, async () => {
      try {
        const res = await authenticatedFetch(
          `/api/work-orders/${encodeURIComponent(cleanId)}?include=messages,activities`
        );
        if (!res.ok) return null;
        const data = await res.json();
        if (!data?.success) return null;

        const hydratedTicket: Ticket | undefined = data.workOrder || data.ticket;
        const hydratedMessages: TicketMessage[] | undefined = Array.isArray(data.messages) ? data.messages : undefined;
        const hydratedActivities: any[] | undefined = Array.isArray(data.activities) ? data.activities : undefined;

        if (hydratedTicket && hydratedTicket.id) {
          const isEditing = isTicketBeingEdited(hydratedTicket.id);
          setTickets(prev => {
            const idx = prev.findIndex(t => t.id === hydratedTicket.id);
            if (idx >= 0) {
              const copy = [...prev];
              const curr = copy[idx];
              if (!isEditing) {
                copy[idx] = { ...curr, ...hydratedTicket };
              } else {
                // Even while the user has open draft fields in fullview, merge authoritative server photoSlots & timestamps
                const currTr: Partial<TechnicalReport> = curr.technicalReport || {};
                const hydTr: Partial<TechnicalReport> = hydratedTicket.technicalReport || {};
                const mergedTechReport: TechnicalReport | undefined =
                  curr.technicalReport || hydratedTicket.technicalReport
                    ? ({
                        ...currTr,
                        ...hydTr,
                        photoSlots: Array.isArray(hydTr.photoSlots)
                          ? hydTr.photoSlots
                          : currTr.photoSlots,
                        photos: Array.isArray(hydTr.photos)
                          ? hydTr.photos
                          : currTr.photos
                      } as TechnicalReport)
                    : undefined;
                copy[idx] = {
                  ...curr,
                  checkInAt: hydratedTicket.checkInAt || curr.checkInAt,
                  checkOutAt: hydratedTicket.checkOutAt || curr.checkOutAt,
                  houseLocation: hydratedTicket.houseLocation || curr.houseLocation,
                  fatLocation: hydratedTicket.fatLocation || curr.fatLocation,
                  photoEvidenceCount:
                    typeof hydratedTicket.photoEvidenceCount === 'number'
                      ? hydratedTicket.photoEvidenceCount
                      : curr.photoEvidenceCount,
                  technicalReport: mergedTechReport,
                  _isCriticalPartial: false
                } as unknown as Ticket;
              }
              return copy;
            }
            return [hydratedTicket, ...prev];
          });
        }

        if (hydratedMessages && hydratedMessages.length > 0) {
          commitTicketMessages(prev => mergeTicketMessagesSafe(prev, hydratedMessages));
        }

        return {
          ticket: hydratedTicket,
          messages: hydratedMessages,
          activities: hydratedActivities
        };
      } catch {
        return null;
      }
    });
  };

  const loadCentralData = async (options?: { userInitiated?: boolean; silent?: boolean }) => {
    const activeUidAtCall = currentUserRef.current?.id || readStoredAuthCredentials().userId || '';
    return dedupedFetch(`central:bootstrap::${activeUidAtCall || 'anon'}`, async () => {
      if (centralBootAbortRef.current) {
        centralBootAbortRef.current.abort();
      }
      if (phase3IdleTimerRef.current !== null) {
        clearTimeout(phase3IdleTimerRef.current);
        phase3IdleTimerRef.current = null;
      }
      const capturedEpoch = authEpochRef.current.getEpoch();
      const capturedUserId = currentUserRef.current?.id || readStoredAuthCredentials().userId || null;
      const capturedSessionId = activeSessionIdRef.current || readStoredAuthCredentials().sessionId || null;
      const bootController = new AbortController();
      centralBootAbortRef.current = bootController;

      const cachedFull = capturedUserId
        ? getWoCache<Ticket[]>(getUserScopedWoKey('wo:full', capturedUserId)) ||
          getWoCache<Ticket[]>(getUserScopedWoKey('wo:critical', capturedUserId))
        : null;
      if (cachedFull && Array.isArray(cachedFull.data) && ticketsRef.current.length === 0) {
        const liveTodayWIB = getJakartaDateString(0);
        const prehydratedTickets =
          currentUserRef.current?.role === 'installer'
            ? cachedFull.data.filter(t => t && !t.isDeleted && !t.isArchived && isTicketVisibleToInstallerToday(t, liveTodayWIB))
            : cachedFull.data;
        setTickets(prehydratedTickets);
      }

      const showBlockingSkeleton = ticketsRef.current.length === 0;
      if (showBlockingSkeleton) {
        setIsDataLoading(true);
      }
      setDatabaseLoading(true);
      setDataLoadError(null);
      setSyncStage('phase1_critical');

      const isUser = Boolean(options?.userInitiated || explicitDataReloadRef.current);
      const isSilent = options?.silent ?? !isUser;
      const shouldTrackCentralLoading = shouldShowSyncLoadingToast({
        initialSyncDone: initialSyncDoneRef.current,
        userInitiated: isUser,
        hasActiveSession: hasActiveAuthSession(),
        silent: isSilent
      });
      const centralOpId = shouldTrackCentralLoading
        ? startDataLoadingOperation({
            operationId: 'op_load_central_data',
            moduleName: 'Work Orders & Master Data',
            sourceName: 'Supabase PostgreSQL',
            stage: 'Menghubungkan ke database',
            loadedCount: null,
            totalCount: null,
            onRetry: () => {
              void loadCentralData({ userInitiated: true });
            }
          })
        : null;
      let backendTotalTickets: number | null = null;
      let centralOpFinalized = false;
      let trackedCentralOpId: string | null = centralOpId;

      const cleanupCentralOpIfOwned = () => {
        if (
          trackedCentralOpId &&
          !centralOpFinalized &&
          (centralBootAbortRef.current === bootController || centralBootAbortRef.current === null || !hasActiveAuthSession())
        ) {
          centralOpFinalized = true;
          removeBackgroundOperation(trackedCentralOpId);
        }
      };

      try {
        let resolvedRole: UserRole = currentUser.role;
        let resolvedUserId: string = currentUser.id;
        let resolvedActive: boolean = currentUser.active;
        let passwordChangeRequired = false;

        if (centralOpId) {
          updateDataLoadingOperationProgress(centralOpId, { stage: 'Mengambil data' });
        }

        // PHASE 1 — Critical Shell, RBAC, First-Paint Work Orders (light payload)
        const critRes = await authenticatedFetch('/api/bootstrap?mode=critical', {
          signal: bootController.signal
        });
        if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch)) {
          cleanupCentralOpIfOwned();
          return;
        }
        if (!critRes.ok) {
          if (critRes.status === 401) {
            cleanupCentralOpIfOwned();
            setIsDataLoading(false);
            setDatabaseLoading(false);
            return;
          }
          if (hasActiveAuthSession()) {
            initialSyncDoneRef.current = true;
          }
          if (critRes.status === 503) {
            const errData = await critRes.json().catch(() => ({}));
            setDatabaseStatus('error');
            setSyncStatus('ERROR');
            setSyncError(errData.message || 'Database authoritative Supabase PostgreSQL tidak tersedia.');
            if (centralOpId) {
              centralOpFinalized = true;
              failDataLoadingOperation(
                centralOpId,
                errData.message || 'Database authoritative Supabase PostgreSQL tidak tersedia.'
              );
            }
          } else if (centralOpId) {
            centralOpFinalized = true;
            failDataLoadingOperation(centralOpId, `Gagal memuat data (HTTP ${critRes.status}).`);
          }
          setIsDataLoading(false);
          setDatabaseLoading(false);
          return;
        }
        const refreshedHeaders = getAuthHeaders();

        const critData = await critRes.json();
        if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch)) {
          cleanupCentralOpIfOwned();
          return;
        }
        if (critData && critData.success) {
          const phase1Meta = applyBootstrapHydration(critData, {
            isPhase2Full: false,
            headers: refreshedHeaders,
            requestEpoch: capturedEpoch,
            expectedUserId: capturedUserId,
            expectedSessionId: capturedSessionId
          });
          if (phase1Meta.aborted) {
            cleanupCentralOpIfOwned();
            setIsDataLoading(false);
            setDatabaseLoading(false);
            return;
          }
          resolvedRole = phase1Meta.resolvedRole;
          resolvedUserId = phase1Meta.resolvedUserId;
          resolvedActive = phase1Meta.resolvedActive;
          passwordChangeRequired = phase1Meta.passwordChangeRequired;
          if (centralOpId) {
            updateDataLoadingOperationProgress(centralOpId, {
              stage: 'Memproses data',
              loadedCount: Array.isArray(critData.tickets) ? critData.tickets.length : null
            });
          }
        }

        // Release critical UI immediately after Phase 1
        setIsDataLoading(false);
        setDatabaseLoading(false);

        if (!refreshedHeaders['Authorization'] && !critData?.isAuthenticated && !isLoggedInRef.current) {
          cleanupCentralOpIfOwned();
          setAuditLogs([]);
          setIsDropdownCategoriesLoading(false);
          setSyncStage('complete');
          return;
        }

        const critLeaveSubject = resolvedRole === 'dispatch' || resolvedRole === 'installer';
        const critLeaveBlocked =
          critLeaveSubject &&
          (critData?.staffAccessMode === 'LEAVE_RESTRICTED' || Boolean(critData?.leaveAccessVerificationFailed));

        if (passwordChangeRequired || critLeaveBlocked) {
          if (hasActiveAuthSession()) {
            initialSyncDoneRef.current = true;
          }
          setIsDropdownCategoriesLoading(false);
          setSyncStage('complete');
          if (centralOpId) {
            centralOpFinalized = true;
            completeDataLoadingOperation(centralOpId, { stage: 'Memperbarui tampilan' });
          }
          return;
        }

        // Yield 1 animation frame so critical shell & Priority 1 rows paint smoothly before Phase 2 starts
        await new Promise<void>(resolve => {
          if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function' && document.visibilityState === 'visible') {
            window.requestAnimationFrame(() => resolve());
          } else {
            window.setTimeout(resolve, 0);
          }
        });
        if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
          cleanupCentralOpIfOwned();
          return;
        }

        // PHASE 2 — Paginated Progressive WO Hydration + Secondary Bootstrap + Global Configs (no limit=ALL, no localStorage)
        setSyncStage('phase2_secondary');
        setIsProgressiveHydrating(true);

        const activeLoadOpId = centralOpId;
        trackedCentralOpId = activeLoadOpId;

        const fetchPaginatedFullChunks = async (): Promise<{
          tickets: Ticket[];
          serverTime?: string;
          ok: boolean;
          complete: boolean;
        }> => {
          const PAGE_SIZE = 250;
          const MAX_HYDRATION_PAGES = 100; // Safe ceiling (25,000 WOs) so older WOs beyond 3,000 rows remain hydrated across refresh
          const collected: Ticket[] = [];
          let earliestServerTime: string | undefined;
          let complete = true;

          try {
            const firstRes = await authenticatedFetch(`/api/work-orders/progressive?phase=full&page=1&limit=${PAGE_SIZE}`, {
              signal: bootController.signal
            });
            if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
              return { tickets: [], ok: false, complete: false };
            }
            if (firstRes.status === 401) {
              return { tickets: [], ok: false, complete: false };
            }
            if (!firstRes.ok) return { tickets: [], ok: false, complete: false };
            const firstJson = await firstRes.json().catch(() => null);
            if (!firstJson?.success || !Array.isArray(firstJson.tickets)) {
              return { tickets: [], ok: false, complete: false };
            }
            if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
              return { tickets: [], ok: false, complete: false };
            }
            collected.push(...firstJson.tickets);
            earliestServerTime = firstJson.serverTime;

            if (typeof firstJson.total === 'number' && Number.isFinite(firstJson.total) && firstJson.total >= 0) {
              backendTotalTickets = firstJson.total;
            }
            if (activeLoadOpId) {
              updateDataLoadingOperationProgress(activeLoadOpId, {
                stage: 'Mengambil data',
                loadedCount: collected.length,
                totalCount: backendTotalTickets
              });
            }

            const rawTotalPages = Math.max(1, Number(firstJson.totalPages || 1));
            if (rawTotalPages > MAX_HYDRATION_PAGES) {
              complete = false;
            }
            const totalPages = Math.min(MAX_HYDRATION_PAGES, rawTotalPages);
            // Non-destructively overlay Page 1 onto Phase 1 critical rows so older rows are never discarded mid-stream
            setTickets(prev => mergeProgressiveHydration(prev, firstJson.tickets));

            for (let page = 2; page <= totalPages; page++) {
              if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
                complete = false;
                break;
              }
              const pageRes = await authenticatedFetch(
                `/api/work-orders/progressive?phase=full&page=${page}&limit=${PAGE_SIZE}`,
                { signal: bootController.signal }
              );
              if (!pageRes.ok) {
                complete = false;
                break;
              }
              const pageJson = await pageRes.json().catch(() => null);
              if (!pageJson?.success || !Array.isArray(pageJson.tickets)) {
                complete = false;
                break;
              }
              if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
                complete = false;
                break;
              }
              if (pageJson.tickets.length === 0) {
                if (page < totalPages) complete = false;
                break;
              }
              collected.push(...pageJson.tickets);
              setTickets(prev => mergeProgressiveHydration(prev, pageJson.tickets));
              if (activeLoadOpId) {
                updateDataLoadingOperationProgress(activeLoadOpId, {
                  stage: 'Mengambil data',
                  loadedCount: collected.length,
                  totalCount: backendTotalTickets
                });
              }
            }

            return { tickets: collected, serverTime: earliestServerTime, ok: true, complete };
          } catch {
            return { tickets: collected, serverTime: earliestServerTime, ok: false, complete: false };
          }
        };

        const phase2StartIso = new Date().toISOString();
        const [progressiveFullRes, secondaryBootRes, globalBoot] = await Promise.all([
          fetchPaginatedFullChunks(),
          authenticatedFetch('/api/bootstrap?mode=secondary', {
            signal: bootController.signal
          })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null),
          bootstrapGlobalConfigs().catch(() => null)
        ]);

        if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
          cleanupCentralOpIfOwned();
          return;
        }

        if (activeLoadOpId) {
          updateDataLoadingOperationProgress(activeLoadOpId, {
            stage: 'Menyinkronkan data',
            loadedCount: progressiveFullRes.ok ? progressiveFullRes.tickets.length : null,
            totalCount: backendTotalTickets
          });
        }

        if (secondaryBootRes && secondaryBootRes.success) {
          const p2Meta = applyBootstrapHydration(secondaryBootRes, {
            isPhase2Full: true,
            headers: refreshedHeaders,
            requestEpoch: capturedEpoch,
            expectedUserId: resolvedUserId,
            expectedSessionId: activeSessionIdRef.current
          });
          if (p2Meta.aborted) {
            cleanupCentralOpIfOwned();
            return;
          }
          resolvedRole = p2Meta.resolvedRole;
          resolvedUserId = p2Meta.resolvedUserId;
          resolvedActive = p2Meta.resolvedActive;
        }

        if (progressiveFullRes.ok && authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
          const liveTodayWIB = getJakartaDateString(0);
          const authoritativeFull =
            resolvedRole === 'installer'
              ? progressiveFullRes.tickets.filter(
                  (t: Ticket) => !t?.isDeleted && !t?.isArchived && isTicketVisibleToInstallerToday(t, liveTodayWIB)
                )
              : progressiveFullRes.tickets.filter((t: Ticket) => !t?.isDeleted);

          if (progressiveFullRes.complete) {
            setTickets(prev => reconcileFullTicketSnapshot(prev, authoritativeFull));
            setWoCache(getUserScopedWoKey('wo:full', resolvedUserId), authoritativeFull, progressiveFullRes.serverTime);
          } else if (authoritativeFull.length > 0) {
            setTickets(prev => mergeProgressiveHydration(prev, authoritativeFull));
            setWoCache(getUserScopedWoKey('wo:full', resolvedUserId), authoritativeFull, progressiveFullRes.serverTime);
          }
        }

        // Invalidate any older in-flight delta sync started before Phase 2 snapshot completed
        syncSeqGuardRef.current.next('sync:delta');

        // Advance watermark conservatively to earliest timestamp from Phase 2 start so concurrent updates are caught by next delta
        const candidateWatermarks = [
          phase2StartIso,
          progressiveFullRes.serverTime,
          secondaryBootRes?.serverTime
        ]
          .filter((w): w is string => Boolean(w) && Number.isFinite(Date.parse(w!)))
          .sort((a, b) => Date.parse(a) - Date.parse(b));
        if (candidateWatermarks.length > 0 && shouldAdvanceWatermark(lastDeltaWatermarkRef.current, candidateWatermarks[0])) {
          lastDeltaWatermarkRef.current = candidateWatermarks[0];
        }

        if (globalBoot) {
          if (globalBoot.rolePermissions && typeof globalBoot.rolePermissions === 'object') {
            setDynamicRolePermissions(globalBoot.rolePermissions);
            setRolePermissions({ ...DEFAULT_ROLE_PERMISSIONS, ...globalBoot.rolePermissions });
            setRolePermissionsVersion(globalBoot.rolePermissionsVersion || 1);
          }
          const cfgs = globalBoot.configs || {};
          if (cfgs.hierarchical_droplists) {
            const list = Array.isArray(cfgs.hierarchical_droplists)
              ? cfgs.hierarchical_droplists
              : cfgs.hierarchical_droplists.statuses;
            if (Array.isArray(list) && list.length > 0) setHierarchicalStatuses(list);
          }
          if (cfgs.chat_categories) {
            const list = Array.isArray(cfgs.chat_categories)
              ? cfgs.chat_categories
              : cfgs.chat_categories.categories;
            if (Array.isArray(list) && list.length > 0) setChatCategories(list);
          }
          if (cfgs.report_dropdown_categories) {
            const list = Array.isArray(cfgs.report_dropdown_categories)
              ? cfgs.report_dropdown_categories
              : cfgs.report_dropdown_categories.categories;
            if (Array.isArray(list) && list.length > 0) setReportDropdownCategories(list);
          }
          if (cfgs.workflow_rules) {
            const list = Array.isArray(cfgs.workflow_rules)
              ? cfgs.workflow_rules
              : cfgs.workflow_rules.rules;
            if (Array.isArray(list) && list.length > 0) setWorkflowRules(list);
          }
          if (cfgs.header_mappings) {
            const list = Array.isArray(cfgs.header_mappings)
              ? cfgs.header_mappings
              : cfgs.header_mappings.mappings;
            if (Array.isArray(list) && list.length > 0) setHeaderMappings(sanitizeHeaderMappings(list));
          }
          if (cfgs.canonical_fields) {
            const list = Array.isArray(cfgs.canonical_fields)
              ? cfgs.canonical_fields
              : cfgs.canonical_fields.fields;
            if (Array.isArray(list) && list.length > 0) setCanonicalFields(sanitizeCanonicalFields(list));
          }
          if (cfgs.root_cause_categories) {
            const list = Array.isArray(cfgs.root_cause_categories)
              ? cfgs.root_cause_categories
              : cfgs.root_cause_categories.categories;
            if (Array.isArray(list) && list.length > 0) setRootCauseCategories(list);
          }
          if (cfgs.google_sheets_config && typeof cfgs.google_sheets_config === 'object') {
            setGoogleSheetsConfig(prev => ({ ...prev, ...cfgs.google_sheets_config }));
          }
          if (globalBoot.operationalDate?.date) {
            setTodayWIB(globalBoot.operationalDate.date);
            setOperationalDateState(globalBoot.operationalDate.date);
            safeLocalStorageSet('morajaws_operational_date', globalBoot.operationalDate.date);
          }
        } else {
          const [hierData, chatCatsData, reportCatsData] = await Promise.all([
            loadHierarchicalDroplistsFromSupabase().catch(() => null),
            loadChatCategoriesFromSupabase().catch(() => null),
            loadReportDropdownCategoriesFromSupabase().catch(() => null)
          ]);
          if (bootController.signal.aborted || !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)) {
            cleanupCentralOpIfOwned();
            return;
          }
          if (Array.isArray(hierData) && hierData.length > 0) setHierarchicalStatuses(hierData);
          if (Array.isArray(chatCatsData) && chatCatsData.length > 0) setChatCategories(chatCatsData);
          if (Array.isArray(reportCatsData) && reportCatsData.length > 0) setReportDropdownCategories(reportCatsData);
        }

        // Safe legacy localStorage migration (backs up to IndexedDB & validates counts BEFORE deleting morajaws_tickets_v4)
        if (progressiveFullRes.ok && navigator.onLine && resolvedUserId) {
          try {
            const migRes = await inspectAndMigrateLegacyTicketsStorage({
              isAuthenticated: true,
              isOnline: navigator.onLine,
              userId: resolvedUserId,
              userName: currentUserRef.current?.name,
              userRole: resolvedRole,
              serverTickets: progressiveFullRes.tickets.length > 0 ? progressiveFullRes.tickets : ticketsRef.current
            });
            if (migRes.removedLegacyKey && migRes.localCount > 0) {
              console.info('[Migration] Legacy localStorage migrated:', migRes.message);
            }
          } catch (migErr) {
            console.warn('[Migration] Legacy localStorage check deferred:', migErr);
          }
        } else if (navigator.onLine) {
          cleanupRedundantV4Caches();
        }

        setIsDropdownCategoriesLoading(false);
        setIsProgressiveHydrating(false);
        if (hasActiveAuthSession()) {
          initialSyncDoneRef.current = true;
        }

        // PHASE 3 — Deferred Background Collections (Users Directory, Audit Logs) scheduled on browser idle
        setSyncStage('phase3_background');
        const runPhase3Background = () => {
          phase3IdleTimerRef.current = null;
          if (
            bootController.signal.aborted ||
            !hasActiveAuthSession() ||
            !authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId)
          ) {
            cleanupCentralOpIfOwned();
            return;
          }
          void (async () => {
            try {
              const canViewAudit = Boolean(
                resolvedUserId &&
                resolvedActive &&
                resolvedRole === 'super_admin'
              );
              const tasks: Promise<any>[] = [
                supabaseDb
                  .getUsers()
                  .then(usersRes => {
                    if (
                      !bootController.signal.aborted &&
                      authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId) &&
                      usersRes.success &&
                      Array.isArray(usersRes.data) &&
                      usersRes.data.length > 0
                    ) {
                      setUsers(usersRes.data);
                    }
                  })
                  .catch(() => {})
              ];
              if (canViewAudit) {
                tasks.push(
                  fetch('/api/supabase/audit-logs?limit=100', {
                    credentials: 'include',
                    headers: getAuthHeaders(),
                    signal: bootController.signal
                  })
                    .then(r => (r.ok ? r.json() : null))
                    .then(auditData => {
                      if (
                        !bootController.signal.aborted &&
                        authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId) &&
                        auditData &&
                        auditData.success &&
                        Array.isArray(auditData.data)
                      ) {
                        setAuditLogs(auditData.data);
                      }
                    })
                    .catch(() => {})
                );
              }
              if (resolvedUserId && resolvedActive) {
                tasks.push(
                  getStaffNotificationsApi({ limit: 50 })
                    .then(notifRes => {
                      if (
                        !bootController.signal.aborted &&
                        authEpochRef.current.isCurrent(capturedEpoch, resolvedUserId) &&
                        Array.isArray(notifRes?.notifications)
                      ) {
                        setStaffNotifications(
                          notifRes.notifications
                            .filter(n => n && n.id && !n.isDismissed)
                            .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
                        );
                      }
                    })
                    .catch(() => {})
                );
              }
              await Promise.all(tasks);
            } finally {
              if (!bootController.signal.aborted) {
                setSyncStage('complete');
                if (activeLoadOpId && !centralOpFinalized) {
                  centralOpFinalized = true;
                  if (progressiveFullRes.ok || secondaryBootRes?.success) {
                    completeDataLoadingOperation(activeLoadOpId, {
                      stage: 'Memperbarui tampilan',
                      loadedCount: progressiveFullRes.ok ? progressiveFullRes.tickets.length : ticketsRef.current.length,
                      totalCount: backendTotalTickets
                    });
                  } else {
                    failDataLoadingOperation(
                      activeLoadOpId,
                      'Gagal memuat data. Silakan coba kembali.'
                    );
                  }
                }
              }
            }
          })();
        };

        const winAny = window as any;
        if (typeof winAny.requestIdleCallback === 'function') {
          winAny.requestIdleCallback(runPhase3Background, { timeout: 600 });
        } else {
          phase3IdleTimerRef.current = window.setTimeout(runPhase3Background, 250);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || bootController.signal.aborted) {
          cleanupCentralOpIfOwned();
          return;
        }
        if (hasActiveAuthSession()) {
          initialSyncDoneRef.current = true;
        }
        console.warn('[CentralData] Sync error:', err);
        setDataLoadError(err?.message || 'Gagal memuat status sesi');
        setDatabaseStatus('error');
        setSyncStatus('ERROR');
        if (centralOpId && !centralOpFinalized) {
          centralOpFinalized = true;
          failDataLoadingOperation(centralOpId, err?.message || 'Gagal memuat status sesi');
        }
      } finally {
        if (centralBootAbortRef.current === bootController) {
          centralBootAbortRef.current = null;
        }
        setIsDataLoading(false);
        setDatabaseLoading(false);
        setIsProgressiveHydrating(false);
      }
    });
  };

  // Bootstrap from central backend on startup (silent background load)
  useEffect(() => {
    loadCentralData({ silent: true });
  }, []);

  // Cross-tab authentication synchronization (storage event + BroadcastChannel)
  useEffect(() => {
    const syncCrossTabSession = (source?: { type?: string; userId?: string | null; sessionId?: string | null }) => {
      const nextLoggedIn = safeLocalStorageGet('morajaws_logged_in') === 'true';
      const nextCreds = readStoredAuthCredentials();
      const currUid = currentUserRef.current?.id || '';
      const currSid = activeSessionIdRef.current || '';

      if (!nextLoggedIn || !nextCreds.userId) {
        if (isLoggedInRef.current || currUid) {
          clearAllUserScopedState();
          setIsLoggedIn(false);
          setCurrentUser(UNAUTHENTICATED_USER);
          setIsDataLoading(false);
          setDatabaseLoading(false);
          setIsProgressiveHydrating(false);
        }
        return;
      }

      if (
        (currUid && nextCreds.userId !== currUid) ||
        (currSid && nextCreds.sessionId && nextCreds.sessionId !== currSid) ||
        (source?.type === 'login' && source.userId && source.userId !== currUid)
      ) {
        clearAllUserScopedState({
          nextUserId: nextCreds.userId,
          nextSessionId: nextCreds.sessionId,
          preserveOfflineTickets: true
        });
        try {
          const rawSess = safeLocalStorageGet('morajaws_auth_session');
          const parsedSess = rawSess ? JSON.parse(rawSess) : null;
          if (parsedSess?.userId && parsedSess?.role) {
            const nextUser: User = {
              id: parsedSess.userId,
              name: parsedSess.name || parsedSess.username,
              username: parsedSess.username,
              role: parsedSess.role,
              contractor: parsedSess.contractor,
              contractorId: parsedSess.contractorId,
              area: parsedSess.area,
              email: parsedSess.email || `${parsedSess.username}@morajaws.net`,
              phone: parsedSess.phone,
              active: parsedSess.active !== false,
              createdAt: parsedSess.loginAt || new Date().toISOString()
            };
            setCurrentUser(nextUser);
            currentUserRef.current = nextUser;
            setIsLoggedIn(true);
            isLoggedInRef.current = true;
            void loadCentralData({ silent: true });
          }
        } catch {}
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'morajaws_logged_in' || e.key === 'morajaws_auth_session') {
        syncCrossTabSession();
      }
    };

    window.addEventListener('storage', handleStorage);
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(AUTH_BROADCAST_CHANNEL_NAME);
        bc.onmessage = (evt: MessageEvent) => {
          syncCrossTabSession(evt?.data);
        };
      }
    } catch {}
    return () => {
      window.removeEventListener('storage', handleStorage);
      try {
        bc?.close();
      } catch {}
    };
  }, []);

  // Reconcile local Work Orders & KPI whenever a background permanent deletion finishes on ANY route
  useEffect(() => {
    const handlePermDeleteCompleted = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const op = detail?.operation;
      if (!op || !Array.isArray(op.results)) return;
      const removedWoIds = new Set<string>(
        op.results
          .filter(
            (r: any) =>
              r?.category === 'work_orders' &&
              (r?.status === 'deleted' || r?.status === 'already_deleted') &&
              r?.recordId
          )
          .map((r: any) => String(r.recordId))
      );
      if (removedWoIds.size > 0) {
        setTickets(prev => {
          const next = prev.filter(t => !removedWoIds.has(String(t.id)));
          const activeUid = currentUserRef.current?.id;
          if (activeUid) {
            setWoCache(getUserScopedWoKey('wo:full', activeUid), next, new Date().toISOString());
          }
          return next;
        });
      }
      refreshKpiSummary({ silent: true }).catch(() => {});
    };
    window.addEventListener('morajaws:perm-delete-completed', handlePermDeleteCompleted);
    return () => {
      window.removeEventListener('morajaws:perm-delete-completed', handlePermDeleteCompleted);
    };
  }, []);

  // Automatically sign out to login screen when an unrecoverable TOKEN_EXPIRED / SESSION_REVOKED occurs
  useEffect(() => {
    const handleSessionExpired = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const wasActive =
        isLoggedInRef.current || safeLocalStorageGet('morajaws_logged_in') === 'true';
      const outgoingCreds = readStoredAuthCredentials();
      clearAllUserScopedState();
      setIsLoggedIn(false);
      setCurrentUser(UNAUTHENTICATED_USER);
      safeLocalStorageSet('morajaws_logged_in', 'false');
      safeLocalStorageRemove('morajaws_auth_session');
      setIsDataLoading(false);
      setDatabaseLoading(false);
      setIsProgressiveHydrating(false);

      if (wasActive) {
        toast.warning(
          detail?.message || 'Sesi login telah kedaluwarsa. Silakan login kembali.',
          'Sesi Kedaluwarsa'
        );
      }
      void logoutMoraJaws(outgoingCreds).catch(() => {});
    };

    window.addEventListener('morajaws:session-expired', handleSessionExpired);
    return () => {
      window.removeEventListener('morajaws:session-expired', handleSessionExpired);
    };
  }, []);

  // Register two-way authoritative backend sync processor with OfflineSyncContext
  useEffect(() => {
    registerAppSyncHandler(async (items, options) => {
      let successCount = 0;
      let failedCount = 0;
      let serverUnreachable = false;
      const errors: string[] = [];
      const outcomes: AppSyncItemOutcome[] = [];
      const strategy = options?.conflictStrategy || 'server_wins';
      const activeSyncUserId = currentUserRef.current?.id;

      for (const item of items) {
        if (!activeSyncUserId || !item?.user?.id || item.user.id !== activeSyncUserId) {
          outcomes.push({
            id: item.id,
            success: false,
            permanent: false,
            error: 'Item antrean milik akun berbeda; sinkronisasi dilewati demi isolasi sesi.'
          });
          failedCount++;
          continue;
        }
        try {
          const targetId = String(item.payload?.ticketId || item.entityId || '').trim();
          if (!targetId) {
            outcomes.push({ id: item.id, success: true });
            successCount++;
            continue;
          }

          // Authoritative server state check before mutating to prevent stale cache overwrites
          if (item.action === 'STATUS_CHANGE' || item.action === 'REPORT' || item.action === 'UPDATE' || item.action === 'ASSIGN') {
            const serverLookup = await supabaseDb.getWorkOrderById(targetId);
            if (!serverLookup.success && serverLookup.error?.code === 'NETWORK_ERROR') {
              serverUnreachable = true;
              const errMsg = serverLookup.error.message || 'Server tidak terjangkau';
              failedCount++;
              errors.push(errMsg);
              outcomes.push({ id: item.id, success: false, error: errMsg });
              continue;
            }
            if (serverLookup.success && serverLookup.data) {
              const conflict = evaluateServerConflictForOfflineMutation(
                serverLookup.data,
                item as any,
                strategy
              );
              if (conflict.hasConflict) {
                const reason = conflict.reason || 'Konflik data dengan pembaruan server terbaru oleh Dispatch/Leader.';
                failedCount++;
                errors.push(reason);
                outcomes.push({
                  id: item.id,
                  success: false,
                  conflict: true,
                  conflictReason: reason,
                  error: reason,
                  permanent: true
                });
                continue;
              }
            }
          }

          if (item.action === 'STATUS_CHANGE') {
            const rawPayload = item.payload?.updates || item.payload || {};
            const updates: Record<string, any> = {
              ...(rawPayload.statusAgent ? { statusWOAgent: rawPayload.statusAgent } : {}),
              ...(rawPayload.statusWOAgent ? { statusWOAgent: rawPayload.statusWOAgent } : {}),
              ...(rawPayload.statusInstaller ? { statusWOInstaller: rawPayload.statusInstaller } : {}),
              ...(rawPayload.statusWOInstaller ? { statusWOInstaller: rawPayload.statusWOInstaller } : {}),
              ...(rawPayload.remarks !== undefined ? { remarksWOInstaller: rawPayload.remarks } : {}),
              ...(rawPayload.remarksWOInstaller !== undefined ? { remarksWOInstaller: rawPayload.remarksWOInstaller } : {}),
              ...(rawPayload.workStartedAt ? { workStartedAt: rawPayload.workStartedAt } : {}),
              ...(rawPayload.workStartedBy ? { workStartedBy: rawPayload.workStartedBy } : {}),
              ...(rawPayload.workStartedById ? { workStartedById: rawPayload.workStartedById } : {}),
              ...(rawPayload.updatedAt ? { updatedAt: rawPayload.updatedAt } : {}),
              ...(rawPayload.updatedBy ? { updatedBy: rawPayload.updatedBy } : {})
            };
            const res = await supabaseDb.updateWorkOrder(targetId, updates);
            if (!res.success) {
              const errMsg = res.error?.message || `Gagal sinkronisasi status WO ${targetId}`;
              if (res.error?.code === 'NETWORK_ERROR') serverUnreachable = true;
              failedCount++;
              errors.push(errMsg);
              outcomes.push({
                id: item.id,
                success: false,
                error: errMsg,
                permanent: Boolean(res.error?.httpStatus && res.error.httpStatus >= 400 && res.error.httpStatus < 500 && res.error.httpStatus !== 408 && res.error.httpStatus !== 429)
              });
              continue;
            }
            setTickets(prev =>
              prev.map(t =>
                t.id === targetId
                  ? { ...t, ...(res.data || updates), _offlineSyncStatus: 'synced' }
                  : t
              )
            );
          } else if (item.action === 'REPORT') {
            if (item.payload?.entry) {
              const entry = item.payload.entry;
              const idempotencyKey =
                item.idempotencyKey ||
                item.payload?.idempotencyKey ||
                entry.idempotencyKey ||
                ensureMutationIdempotencyKey({
                  action: 'REPORT',
                  entityId: targetId,
                  actorId: item.user?.id,
                  createdAt: item.createdAt
                });
              const resp = await fetch(`/api/tickets/${encodeURIComponent(targetId)}/progress-report`, {
                method: 'POST',
                credentials: 'include',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                  entry: { ...entry, idempotencyKey },
                  status: entry.reportStatus || 'Completed',
                  remarks: entry.remarksReport || '',
                  reportStatusId: entry.reportStatusId,
                  reportStatusLabel: entry.reportStatusLabel,
                  reasonReportId: entry.reasonReportId,
                  reasonReportLabel: entry.reasonReportLabel,
                  idempotencyKey,
                  technicalTelemetry: item.payload?.technicalTelemetry
                })
              });
              const json = await resp.json().catch(() => null);
              if (!resp.ok || !json?.success) {
                const errMsg = json?.error || `Gagal sinkronisasi progress report WO ${targetId} (${resp.status})`;
                failedCount++;
                errors.push(errMsg);
                outcomes.push({
                  id: item.id,
                  success: false,
                  error: errMsg,
                  permanent: resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429
                });
                continue;
              }
              if (json.ticket) {
                setTickets(prev => prev.map(t => (t.id === targetId ? { ...t, ...json.ticket, _offlineSyncStatus: 'synced' } : t)));
              }
            } else if (item.payload?.report) {
              const res = await supabaseDb.updateWorkOrder(targetId, {
                technicalReport: item.payload.report,
                updatedAt: new Date().toISOString()
              });
              if (!res.success) {
                const errMsg = res.error?.message || `Gagal sinkronisasi laporan teknis WO ${targetId}`;
                if (res.error?.code === 'NETWORK_ERROR') serverUnreachable = true;
                failedCount++;
                errors.push(errMsg);
                outcomes.push({ id: item.id, success: false, error: errMsg });
                continue;
              }
              setTickets(prev =>
                prev.map(t =>
                  t.id === targetId
                    ? { ...t, ...(res.data || { technicalReport: item.payload.report }), _offlineSyncStatus: 'synced' }
                    : t
                )
              );
            }
          } else if (item.action === 'ASSIGN') {
            const resp = await fetch('/api/tickets/assign', {
              method: 'POST',
              credentials: 'include',
              headers: getAuthHeaders(),
              body: JSON.stringify({
                ticketId: targetId,
                installerName: item.payload?.installerName,
                installerId: item.payload?.installerId,
                idempotencyKey: item.idempotencyKey
              })
            });
            const json = await resp.json().catch(() => null);
            if (!resp.ok || !json?.success) {
              const errMsg = json?.error || `Gagal sinkronisasi assignment WO ${targetId}`;
              failedCount++;
              errors.push(errMsg);
              outcomes.push({
                id: item.id,
                success: false,
                error: errMsg,
                permanent: resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429
              });
              continue;
            }
          } else if (item.action === 'UPDATE') {
            const updates = item.payload?.updates || {};
            const res = await supabaseDb.updateWorkOrder(targetId, updates);
            if (!res.success) {
              const errMsg = res.error?.message || `Gagal sinkronisasi pembaruan WO ${targetId}`;
              if (res.error?.code === 'NETWORK_ERROR') serverUnreachable = true;
              failedCount++;
              errors.push(errMsg);
              outcomes.push({ id: item.id, success: false, error: errMsg });
              continue;
            }
            setTickets(prev =>
              prev.map(t =>
                t.id === targetId
                  ? { ...t, ...(res.data || updates), _offlineSyncStatus: 'synced' }
                  : t
              )
            );
          }

          outcomes.push({ id: item.id, success: true });
          successCount++;
        } catch (err: any) {
          const errMsg = err?.message || 'Error processing item ' + item.id;
          serverUnreachable = true;
          failedCount++;
          errors.push(errMsg);
          outcomes.push({ id: item.id, success: false, error: errMsg });
        }
      }
      return { successCount, failedCount, errors, outcomes, serverUnreachable };
    });
  }, [registerAppSyncHandler]);

  // Authoritative ticketMessages & operational configs live in Supabase; do not cache in localStorage
  useEffect(() => {
    safeLocalStorageRemove(STORAGE_KEYS.MESSAGES);
  }, []);

  const [googleSheetsConfig, setGoogleSheetsConfig] = useState<GoogleSheetsConfig>(() => DEFAULT_SHEETS_CONFIG);

  const assertSuperAdminConfigWrite = (moduleLabel: string): string | null => {
    if (currentUser.role !== 'super_admin') {
      const err = `Akses Ditolak: Hanya Super Admin yang berwenang mengubah konfigurasi global (${moduleLabel}).`;
      addAuditLog(
        'Unauthorized Global Config Attempt',
        'global_config',
        moduleLabel,
        `${currentUser.name} (${currentUser.role}) ditolak mengubah ${moduleLabel}`
      );
      toast.error(err, 'Otorisasi Ditolak');
      return err;
    }
    return null;
  };

  const saveAppConfigDbFirst = async <T,>(
    key: string,
    nextValue: T,
    options: {
      module: string;
      description: string;
      forceOverwrite?: boolean;
      onSuccess: (savedValue: T, version: number) => void;
      retryFactory: () => Promise<{ success: boolean; error?: string }>;
    }
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite(options.module);
    if (authErr) return { success: false, error: authErr };
    try {
      setSyncStatus('SYNCING');
      const res = await saveGlobalConfig<T>(key, nextValue, {
        module: options.module,
        description: options.description,
        expectedVersion: getTrackedConfigVersion(key),
        forceOverwrite: Boolean(options.forceOverwrite)
      });
      options.onSuccess(res.value ?? nextValue, res.version);
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      setSyncError(null);
      addAuditLog(`Global Config Saved (${options.module})`, 'global_config', key, `${options.description} (v${res.version})`);
      return { success: true };
    } catch (err: any) {
      if (err instanceof ConfigConflictError) {
        pendingGlobalMutationRef.current = { key, retry: options.retryFactory };
        setGlobalConflict(err.conflict);
        setSyncStatus('ERROR');
        toast.warning(
          `Konflik versi terdeteksi pada ${options.module}. Silakan pilih muat versi terbaru atau timpa perubahan.`,
          'Konflik Konfigurasi (409)'
        );
        return { success: false, error: err.message };
      }
      const msg = err?.message || `Gagal menyimpan ${options.module} ke database.`;
      setSyncStatus('ERROR');
      setSyncError(msg);
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  const clearGlobalConflict = () => {
    setGlobalConflict(null);
    pendingGlobalMutationRef.current = null;
  };

  const resolveGlobalConflict = async (strategy: 'reload' | 'overwrite') => {
    const conflict = globalConflict;
    if (!conflict) return;
    if (strategy === 'reload') {
      try {
        if (conflict.key === 'role_permissions') {
          const res = await getRolePermissionsFromServer();
          setDynamicRolePermissions(res.rolePermissions);
          setRolePermissions({ ...DEFAULT_ROLE_PERMISSIONS, ...res.rolePermissions } as Record<UserRole, string[]>);
          setRolePermissionsVersion(res.version || 1);
        } else {
          await loadCentralData({ userInitiated: true });
        }
        toast.info(`Konfigurasi "${conflict.key}" diperbarui dari versi terbaru di database.`, 'Versi Terbaru Dimuat');
      } catch (err: any) {
        toast.error(err?.message || 'Gagal memuat versi terbaru dari database.');
      } finally {
        clearGlobalConflict();
      }
      return;
    }

    const pending = pendingGlobalMutationRef.current;
    setGlobalConflict(null);
    if (pending) {
      pendingGlobalMutationRef.current = null;
      await pending.retry();
    }
  };

  const updateRolePermissions = async (
    matrix: Record<string, string[]>,
    options: { forceOverwrite?: boolean; notes?: string } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Role & Permission');
    if (authErr) return { success: false, error: authErr };
    try {
      setSyncStatus('SYNCING');
      const res = await saveRolePermissionsToServer(matrix, {
        expectedVersion: getTrackedConfigVersion('role_permissions') ?? rolePermissionsVersion,
        forceOverwrite: Boolean(options.forceOverwrite),
        notes: options.notes
      });
      const merged = { ...DEFAULT_ROLE_PERMISSIONS, ...res.rolePermissions } as Record<UserRole, string[]>;
      setDynamicRolePermissions(merged);
      setRolePermissions(merged);
      setRolePermissionsVersion(res.version || 1);
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Role Permissions Updated', 'global_config', 'role_permissions', `Matriks Role & Permission diperbarui (v${res.version})`);
      toast.success(`Matriks Role & Permission berhasil disimpan ke database (v${res.version}).`, 'Hak Akses Diperbarui');
      return { success: true };
    } catch (err: any) {
      if (err instanceof ConfigConflictError) {
        pendingGlobalMutationRef.current = {
          key: 'role_permissions',
          retry: () => updateRolePermissions(matrix, { ...options, forceOverwrite: true })
        };
        setGlobalConflict(err.conflict);
        setSyncStatus('ERROR');
        toast.warning('Konflik versi matriks Role & Permission terdeteksi.', 'Konflik Konfigurasi (409)');
        return { success: false, error: err.message };
      }
      const msg = err?.message || 'Gagal menyimpan matriks Role & Permission ke database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  const updateGoogleSheetsConfig = async (
    updates: Partial<GoogleSheetsConfig>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Google Sheets Sync');
    if (authErr) return { success: false, error: authErr };
    try {
      setSyncStatus('SYNCING');
      const res = await fetch('/api/sheets/config', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          ...updates,
          expectedVersion: getTrackedConfigVersion('google_sheets_config'),
          forceOverwrite: Boolean(options.forceOverwrite)
        })
      });
      const json = await res.json().catch(() => null);
      if (res.status === 409 && json?.conflict) {
        pendingGlobalMutationRef.current = {
          key: 'google_sheets_config',
          retry: () => updateGoogleSheetsConfig(updates, { forceOverwrite: true })
        };
        setGlobalConflict(json.conflict);
        setSyncStatus('ERROR');
        toast.warning('Konflik versi Google Sheets Config terdeteksi.', 'Konflik Konfigurasi (409)');
        return { success: false, error: json.error || 'Version conflict' };
      }
      if (!res.ok || !json || json.success !== true) {
        throw new Error(json?.error || `Gagal menyimpan konfigurasi Google Sheets (HTTP ${res.status}).`);
      }
      if (typeof json.version === 'number') {
        setTrackedConfigVersion('google_sheets_config', json.version);
      }
      setGoogleSheetsConfig(prev => ({ ...prev, ...(json.config || updates) }));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Google Sheets Config Updated', 'global_config', 'sheets', 'Pengaturan sinkronisasi Google Sheet disimpan ke database');
      toast.success('Pengaturan Google Sheets berhasil disimpan ke database.', 'Tersimpan');
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan konfigurasi Google Sheets ke database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  const addAuditLog = (action: string, entity: AuditLog['entity'], entityId: string, details: string) => {
    const entry: AuditLog = {
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      action,
      entity,
      entityId,
      details,
      performedBy: currentUser.name,
      userRole: currentUser.role,
      timestamp: new Date().toISOString()
    };
    setAuditLogs(prev => [entry, ...prev.slice(0, 499)]);
  };

  const [isSessionModalOpen, setIsSessionModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);

  // Live Asia/Jakarta (WIB) calendar date for automatic 00:00 WIB active WO reset
  const [todayWIB, setTodayWIB] = useState<string>(() => getJakartaDateString(0));

  // Operational schedule reference date (Asia/Jakarta WIB — always initializes to live todayWIB)
  const [operationalDate, setOperationalDateState] = useState<string>(() => getJakartaDateString(0));

  // WO Lifecycle Dashboard KPI Summary & Drill-Down State
  const [kpiSummary, setKpiSummary] = useState<WOKpiSummary | null>(null);
  const [isKpiLoading, setIsKpiLoading] = useState<boolean>(false);
  const [lastKpiUpdatedAt, setLastKpiUpdatedAt] = useState<string | null>(null);
  const [kpiError, setKpiError] = useState<string | null>(null);
  const [woMutationVersion, setWoMutationVersion] = useState<number>(0);
  const [kpiContractorFilter, setKpiContractorFilter] = useState<string>('ALL');
  const [kpiAreaFilter, setKpiAreaFilter] = useState<string>('ALL');
  const [activeKpiDrilldown, setActiveKpiDrilldown] = useState<WOKpiDrilldownFilter | null>(null);
  const [activeImportBatchFilter, setActiveImportBatchFilter] = useState<ActiveImportBatchFilter | null>(null);
  const [importBatchTickets, setImportBatchTickets] = useState<Ticket[]>([]);
  const [isLoadingImportBatchTickets, setIsLoadingImportBatchTickets] = useState<boolean>(false);

  const clearAllWoDrilldowns = React.useCallback(() => {
    setActiveKpiDrilldown(null);
    setActiveImportBatchFilter(null);
    setImportBatchTickets([]);
  }, []);

  const loadTicketsForImportJob = React.useCallback(
    async (
      jobId: string,
      meta?: Partial<ActiveImportBatchFilter>
    ): Promise<{ success: boolean; tickets: Ticket[]; error?: string }> => {
      const cleanJobId = String(jobId || '').trim();
      if (!cleanJobId) {
        return { success: false, tickets: [], error: 'Job ID import tidak valid.' };
      }
      setActiveKpiDrilldown(null);
      setIsLoadingImportBatchTickets(true);
      setActiveImportBatchFilter({
        jobId: cleanJobId,
        ...meta
      });
      try {
        const res = await fetch(
          `/api/imports/jobs/${encodeURIComponent(cleanJobId)}/work-orders?limit=3000`,
          {
            method: 'GET',
            credentials: 'include',
            headers: getAuthHeaders()
          }
        );
        const json = await res.json().catch(() => null);
        if (!res.ok || !json || json.success !== true || !Array.isArray(json.data?.tickets)) {
          const msg = json?.error?.message || json?.error || `Gagal memuat WO hasil import (HTTP ${res.status}).`;
          setImportBatchTickets([]);
          return { success: false, tickets: [], error: msg };
        }
        const loaded: Ticket[] = json.data.tickets;
        setImportBatchTickets(loaded);
        if (json.data.job) {
          setActiveImportBatchFilter(prev => ({
            ...(prev || { jobId: cleanJobId }),
            jobId: cleanJobId,
            sourceFile: json.data.job.sourceFile || prev?.sourceFile,
            templateType: json.data.job.templateType || prev?.templateType,
            importedAt: json.data.job.completedAt || json.data.job.updatedAt || prev?.importedAt,
            totalRows: json.data.job.totalRows ?? prev?.totalRows,
            successfulRows: json.data.job.successfulRows ?? prev?.successfulRows,
            updatedRows: json.data.job.updatedRows ?? prev?.updatedRows,
            duplicateRows: json.data.job.duplicateRows ?? prev?.duplicateRows,
            failedRows: json.data.job.failedRows ?? prev?.failedRows
          }));
        }
        return { success: true, tickets: loaded };
      } catch (err: any) {
        setImportBatchTickets([]);
        return {
          success: false,
          tickets: [],
          error: err?.message || 'Gagal memuat WO hasil import dari server.'
        };
      } finally {
        setIsLoadingImportBatchTickets(false);
      }
    },
    []
  );

  const kpiRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kpiAbortRef = useRef<AbortController | null>(null);
  const kpiInFlightRef = useRef<{
    dedupeKey: string;
    activationKey?: string;
    promise: Promise<void>;
  } | null>(null);
  const dashboardActivationInFlightRef = useRef<{
    key: string;
    promise: Promise<void>;
  } | null>(null);

  const refreshKpiSummary = React.useCallback(
    async (opts?: {
      date?: string;
      contractor?: string;
      area?: string;
      silent?: boolean;
      force?: boolean;
      reason?: string;
      activationKey?: string;
    }) => {
      if (!hasActiveAuthSession()) return;
      const targetDate = opts?.date || todayWIB;
      const targetContractor = opts?.contractor ?? kpiContractorFilter;
      const targetArea = opts?.area ?? kpiAreaFilter;
      const dedupeKey = [
        targetDate,
        targetContractor,
        targetArea,
        currentUser?.id || '',
        currentUser?.role || '',
        currentUser?.contractorId || '',
        currentUser?.contractor || '',
        currentUser?.area || ''
      ].join('|');

      const existing = kpiInFlightRef.current;
      if (existing) {
        if (opts?.activationKey && existing.activationKey === opts.activationKey) {
          return existing.promise;
        }
        if (!opts?.force && existing.dedupeKey === dedupeKey) {
          return existing.promise;
        }
      }

      const seq = syncSeqGuardRef.current.next('kpi');
      const capturedEpoch = authEpochRef.current.getEpoch();
      const capturedUserId = currentUserRef.current?.id || '';
      if (kpiAbortRef.current) {
        kpiAbortRef.current.abort();
      }
      const controller = new AbortController();
      kpiAbortRef.current = controller;

      if (!opts?.silent) {
        setIsKpiLoading(true);
      }

      const requestPromise = (async () => {
        try {
          const res = await supabaseDb.fetchDashboardKpiSummary(
            {
              date: targetDate,
              contractor: targetContractor,
              area: targetArea
            },
            { signal: controller.signal }
          );
          if (
            res.aborted ||
            !isLoggedInRef.current ||
            !authEpochRef.current.isCurrent(capturedEpoch, capturedUserId) ||
            !syncSeqGuardRef.current.isLatest('kpi', seq)
          ) {
            return;
          }
          if (res.success && res.data) {
            setKpiError(null);
            setKpiSummary(res.data);
            setLastKpiUpdatedAt(new Date().toISOString());
          } else if (res.error) {
            // Preserve last valid kpiSummary without updating timestamp so UI marks snapshot STALE/ERROR
            setKpiError(res.error.message || 'Gagal memuat ringkasan KPI');
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || !syncSeqGuardRef.current.isLatest('kpi', seq)) {
            return;
          }
          setKpiError(err?.message || 'Gagal memuat ringkasan KPI');
        } finally {
          if (kpiAbortRef.current === controller) {
            kpiAbortRef.current = null;
          }
          if (kpiInFlightRef.current?.promise === requestPromise) {
            kpiInFlightRef.current = null;
          }
          if (!opts?.silent && syncSeqGuardRef.current.isLatest('kpi', seq)) {
            setIsKpiLoading(false);
          }
        }
      })();

      kpiInFlightRef.current = {
        dedupeKey,
        activationKey: opts?.activationKey,
        promise: requestPromise
      };

      return requestPromise;
    },
    [
      todayWIB,
      kpiContractorFilter,
      kpiAreaFilter,
      currentUser?.id,
      currentUser?.role,
      currentUser?.contractorId,
      currentUser?.contractor,
      currentUser?.area
    ]
  );

  const activateDashboardRefresh = React.useCallback(
    async (options: {
      tab: string;
      reason: 'initial_open' | 'tab_switch' | 'reclick' | 'scope_change' | 'filter_change';
      activationKey: string;
      force?: boolean;
    }) => {
      if (!hasActiveAuthSession() || currentUserRef.current?.mustChangePassword) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('OFFLINE');
        return;
      }

      const existing = dashboardActivationInFlightRef.current;
      if (existing && existing.key === options.activationKey) {
        return existing.promise;
      }

      const runPromise = (async () => {
        await Promise.allSettled([
          refreshKpiSummary({
            force: options.force ?? true,
            silent: false,
            reason: options.reason,
            activationKey: options.activationKey
          }),
          revalidateWoViewRef.current(options.tab, {
            force: true,
            silent: true
          })
        ]);
      })();

      dashboardActivationInFlightRef.current = {
        key: options.activationKey,
        promise: runPromise
      };

      try {
        await runPromise;
      } finally {
        if (dashboardActivationInFlightRef.current?.promise === runPromise) {
          dashboardActivationInFlightRef.current = null;
        }
      }
    },
    [refreshKpiSummary]
  );

  const [woAssignedTodayCount, setWoAssignedTodayCount] = useState<number | null>(null);
  const [isWoAssignedTodayLoading, setIsWoAssignedTodayLoading] = useState<boolean>(false);
  const [woAssignedTodayError, setWoAssignedTodayError] = useState<string | null>(null);
  const [woAssignedTodayDateWIB, setWoAssignedTodayDateWIB] = useState<string | null>(null);
  const woAssignedTodayAbortRef = useRef<AbortController | null>(null);
  const woAssignedTodayInFlightRef = useRef<{
    dedupeKey: string;
    promise: Promise<number | null>;
  } | null>(null);
  const lastWoAssignedTodayFetchAtRef = useRef<number>(0);

  const applyWoAssignedTodayCount = React.useCallback((count: number, operationalDateWIB?: string) => {
    const role = currentUserRef.current?.role;
    if (role !== 'super_admin' && role !== 'dispatch') return;
    if (role === 'dispatch' && staffAccessModeRef.current === 'LEAVE_RESTRICTED') return;
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return;
    const normalized = Math.trunc(count);
    setWoAssignedTodayCount(normalized);
    setWoAssignedTodayError(null);
    setIsWoAssignedTodayLoading(false);
    if (operationalDateWIB && typeof operationalDateWIB === 'string') {
      setWoAssignedTodayDateWIB(operationalDateWIB);
    }
    lastWoAssignedTodayFetchAtRef.current = Date.now();
  }, []);

  const refreshWoAssignedTodayCount = React.useCallback(
    async (opts?: { force?: boolean; silent?: boolean }): Promise<number | null> => {
      if (!hasActiveAuthSession() || !isLoggedInRef.current || currentUserRef.current?.mustChangePassword) {
        return null;
      }
      const role = currentUserRef.current?.role;
      const isAuthorized = role === 'super_admin' || role === 'dispatch';
      const isLeaveBlocked = role === 'dispatch' && staffAccessModeRef.current === 'LEAVE_RESTRICTED';
      if (!isAuthorized || isLeaveBlocked) {
        if (woAssignedTodayAbortRef.current) {
          woAssignedTodayAbortRef.current.abort();
          woAssignedTodayAbortRef.current = null;
        }
        woAssignedTodayInFlightRef.current = null;
        setWoAssignedTodayCount(null);
        setWoAssignedTodayError(null);
        setWoAssignedTodayDateWIB(null);
        setIsWoAssignedTodayLoading(false);
        return null;
      }

      const now = Date.now();
      const dedupeKey = `${currentUserRef.current?.id || ''}|${role}|${todayWIB}`;
      const existing = woAssignedTodayInFlightRef.current;
      if (!opts?.force && existing && existing.dedupeKey === dedupeKey) {
        return existing.promise;
      }
      if (!opts?.force && now - lastWoAssignedTodayFetchAtRef.current < 2_500) {
        return null;
      }

      const seq = syncSeqGuardRef.current.next('wo_assigned_today');
      const capturedEpoch = authEpochRef.current.getEpoch();
      const capturedUserId = currentUserRef.current?.id || '';
      if (woAssignedTodayAbortRef.current) {
        woAssignedTodayAbortRef.current.abort();
      }
      const controller = new AbortController();
      woAssignedTodayAbortRef.current = controller;
      lastWoAssignedTodayFetchAtRef.current = now;

      if (!opts?.silent) {
        setIsWoAssignedTodayLoading(true);
      }

      const requestPromise = (async (): Promise<number | null> => {
        try {
          const res = await supabaseDb.fetchTicketMyRepublicAssigned(
            { page: 1, limit: 1 },
            controller.signal
          );
          if (
            controller.signal.aborted ||
            !isLoggedInRef.current ||
            !authEpochRef.current.isCurrent(capturedEpoch, capturedUserId) ||
            !syncSeqGuardRef.current.isLatest('wo_assigned_today', seq)
          ) {
            return null;
          }
          if (!res.success || !res.data) {
            if (res.error?.code === 'ABORTED') return null;
            setWoAssignedTodayError(
              res.error?.message || 'Gagal memuat jumlah WO Assigned hari ini (WIB).'
            );
            return null;
          }
          const nextCount = res.data.totalAssignedToday;
          if (typeof nextCount !== 'number' || !Number.isFinite(nextCount) || nextCount < 0) {
            setWoAssignedTodayError(
              'Respons server tidak menyertakan totalAssignedToday yang valid.'
            );
            return null;
          }
          const normalized = Math.trunc(nextCount);
          setWoAssignedTodayCount(normalized);
          setWoAssignedTodayError(null);
          if (res.data.operationalDateWIB) {
            setWoAssignedTodayDateWIB(res.data.operationalDateWIB);
          }
          return normalized;
        } catch (err: any) {
          if (
            err?.name === 'AbortError' ||
            controller.signal.aborted ||
            !syncSeqGuardRef.current.isLatest('wo_assigned_today', seq)
          ) {
            return null;
          }
          setWoAssignedTodayError(
            err?.message || 'Gagal memuat jumlah WO Assigned hari ini (WIB).'
          );
          return null;
        } finally {
          if (woAssignedTodayInFlightRef.current?.promise === requestPromise) {
            woAssignedTodayInFlightRef.current = null;
          }
          if (woAssignedTodayAbortRef.current === controller) {
            woAssignedTodayAbortRef.current = null;
          }
          if (syncSeqGuardRef.current.isLatest('wo_assigned_today', seq)) {
            setIsWoAssignedTodayLoading(false);
          }
        }
      })();

      woAssignedTodayInFlightRef.current = { dedupeKey, promise: requestPromise };
      return requestPromise;
    },
    [todayWIB]
  );

  const kpiScopeIdentityKey = isLoggedIn
    ? `${currentUser?.id || ''}|${currentUser?.role || ''}|${currentUser?.contractorId || ''}|${currentUser?.contractor || ''}|${currentUser?.area || ''}`
    : '__logged_out__';
  const prevKpiScopeIdentityRef = useRef<string>(kpiScopeIdentityKey);

  useEffect(() => {
    if (prevKpiScopeIdentityRef.current !== kpiScopeIdentityKey) {
      prevKpiScopeIdentityRef.current = kpiScopeIdentityKey;
      // Invalidate any in-flight KPI & WO Assigned daily count refresh from the previous session/role/scope
      syncSeqGuardRef.current.next('kpi');
      syncSeqGuardRef.current.next('wo_assigned_today');
      if (kpiAbortRef.current) {
        kpiAbortRef.current.abort();
        kpiAbortRef.current = null;
      }
      if (woAssignedTodayAbortRef.current) {
        woAssignedTodayAbortRef.current.abort();
        woAssignedTodayAbortRef.current = null;
      }
      kpiInFlightRef.current = null;
      woAssignedTodayInFlightRef.current = null;
      lastWoAssignedTodayFetchAtRef.current = 0;
      dashboardActivationInFlightRef.current = null;
      setWoMutationVersion(0);
      setKpiSummary(null);
      setKpiError(null);
      setLastKpiUpdatedAt(null);
      setIsKpiLoading(false);
      setWoAssignedTodayCount(null);
      setWoAssignedTodayError(null);
      setWoAssignedTodayDateWIB(null);
      setIsWoAssignedTodayLoading(false);
      setActiveKpiDrilldown(null);
      setKpiContractorFilter('ALL');
      setKpiAreaFilter('ALL');
    }
  }, [kpiScopeIdentityKey]);

  const scheduleKpiRefreshRef = useRef<(() => void) | undefined>(undefined);
  scheduleKpiRefreshRef.current = () => {
    if (kpiRefreshTimerRef.current) clearTimeout(kpiRefreshTimerRef.current);
    kpiRefreshTimerRef.current = setTimeout(() => {
      setWoMutationVersion(v => v + 1);
      refreshKpiSummary({ silent: true, reason: 'realtime_invalidation' }).catch(() => {});
      const role = currentUserRef.current?.role;
      if (
        (role === 'super_admin' || role === 'dispatch') &&
        !(role === 'dispatch' && staffAccessModeRef.current === 'LEAVE_RESTRICTED')
      ) {
        refreshWoAssignedTodayCount({ force: true, silent: true }).catch(() => {});
      }
    }, 350);
  };

  useEffect(() => {
    if (isLoggedIn && !currentUser?.mustChangePassword) {
      refreshKpiSummary().catch(() => {});
    }
    return () => {
      if (kpiRefreshTimerRef.current) {
        clearTimeout(kpiRefreshTimerRef.current);
      }
      if (kpiAbortRef.current) {
        kpiAbortRef.current.abort();
      }
      kpiInFlightRef.current = null;
    };
  }, [isLoggedIn, currentUser?.mustChangePassword, todayWIB, kpiContractorFilter, kpiAreaFilter, kpiScopeIdentityKey, refreshKpiSummary]);

  useEffect(() => {
    const role = currentUser?.role;
    const isAuthorized = role === 'super_admin' || role === 'dispatch';
    const isLeaveRestrictedUser = role === 'dispatch' && staffAccessMode === 'LEAVE_RESTRICTED';
    if (!isLoggedIn || currentUser?.mustChangePassword || !isAuthorized || isLeaveRestrictedUser) {
      syncSeqGuardRef.current.next('wo_assigned_today');
      if (woAssignedTodayAbortRef.current) {
        woAssignedTodayAbortRef.current.abort();
        woAssignedTodayAbortRef.current = null;
      }
      woAssignedTodayInFlightRef.current = null;
      setWoAssignedTodayCount(null);
      setWoAssignedTodayError(null);
      setWoAssignedTodayDateWIB(null);
      setIsWoAssignedTodayLoading(false);
      return;
    }
    refreshWoAssignedTodayCount({ force: true, silent: false }).catch(() => {});
    return () => {
      if (woAssignedTodayAbortRef.current) {
        woAssignedTodayAbortRef.current.abort();
        woAssignedTodayAbortRef.current = null;
      }
      woAssignedTodayInFlightRef.current = null;
    };
  }, [isLoggedIn, currentUser?.mustChangePassword, currentUser?.role, staffAccessMode, todayWIB, kpiScopeIdentityKey, refreshWoAssignedTodayCount]);

  const globalSyncStatus = React.useMemo(
    () =>
      deriveGlobalSyncStatus({
        isOnline: isBrowserOnline,
        syncStatus,
        isRefreshing: false,
        isProgressiveHydrating,
        realtimeConnectionState: realtimeStatusInfo.state,
        realtimeStatusInfo,
        lastSyncTime,
        lastKpiUpdatedAt,
        syncError
      }),
    [
      isBrowserOnline,
      syncStatus,
      isProgressiveHydrating,
      realtimeStatusInfo,
      lastSyncTime,
      lastKpiUpdatedAt,
      syncError
    ]
  );

  const setOperationalDate = async (
    date: string,
    options: { isAuto?: boolean; forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Tanggal Operasional');
    if (authErr) return { success: false, error: authErr };
    try {
      setSyncStatus('SYNCING');
      const res = await fetch('/api/system/operational-date', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          operationalDate: date,
          isAuto: Boolean(options.isAuto),
          expectedVersion: getTrackedConfigVersion('operational_date_config'),
          forceOverwrite: Boolean(options.forceOverwrite)
        })
      });
      const json = await res.json().catch(() => null);
      if (res.status === 409 && json?.conflict) {
        pendingGlobalMutationRef.current = {
          key: 'operational_date_config',
          retry: () => setOperationalDate(date, { ...options, forceOverwrite: true })
        };
        setGlobalConflict(json.conflict);
        setSyncStatus('ERROR');
        toast.warning('Konflik versi Tanggal Operasional terdeteksi.', 'Konflik Konfigurasi (409)');
        return { success: false, error: json.error || 'Version conflict' };
      }
      if (!res.ok || !json || json.success !== true) {
        throw new Error(json?.error || `Gagal menyimpan tanggal operasional (HTTP ${res.status}).`);
      }
      if (typeof json.version === 'number') {
        setTrackedConfigVersion('operational_date_config', json.version);
      }
      const committedDate = json.operationalDate || date;
      setTodayWIB(committedDate);
      setOperationalDateState(committedDate);
      safeLocalStorageSet('morajaws_operational_date', committedDate);
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Operational Date Updated', 'global_config', 'operational_date_config', `Tanggal operasional diatur ke ${committedDate} (v${json.version || 1})`);
      toast.success(`Tanggal operasional global diperbarui ke ${committedDate}.`, 'Tersimpan ke Database');
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan tanggal operasional ke database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  // Authoritative backend sync for today's active WOs (uses lightweight delta sync when cache exists)
  const refreshActiveTickets = async (options?: { userInitiated?: boolean; silent?: boolean }) => {
    try {
      if (!hasActiveAuthSession()) return;
      const isUser = Boolean(options?.userInitiated);
      const isSilent = options?.silent ?? !isUser;
      if (ticketsRef.current.length > 0) {
        await runDeltaSync({ force: true, userInitiated: isUser, silent: isSilent });
        return;
      }
      await loadCentralData({ userInitiated: isUser, silent: isSilent });
    } catch {}
  };

  // Multi-layer 00:00 WIB Midnight Auto-Reset Watcher (Exact Midnight Timeout + 15s Drift Check + Focus/Visibility Return Refresh)
  const lastVisibilityRefreshAtRef = useRef<number>(Date.now());
  useEffect(() => {
    let cancelled = false;
    let midnightTimer: ReturnType<typeof setTimeout> | null = null;

    const checkAndApplyJakartaRollover = (forceActiveRefresh = false) => {
      if (cancelled) return;
      const liveNowWIB = getJakartaDateString(0);
      let rolledOver = false;
      setTodayWIB(prev => {
        if (prev !== liveNowWIB) {
          rolledOver = true;
          setOperationalDateState(liveNowWIB);
          safeLocalStorageSet('morajaws_operational_date', liveNowWIB);
          if (currentUserRef.current?.role === 'installer') {
            invalidateWoCache();
            setTickets(prevTickets =>
              prevTickets.filter(t => t && !t.isDeleted && !t.isArchived && isTicketVisibleToInstallerToday(t, liveNowWIB))
            );
          }
          if (navigator.onLine) {
            lastVisibilityRefreshAtRef.current = Date.now();
            refreshActiveTickets({ silent: true }).catch(() => {});
          }
          toast.info(`Tanggal berganti ke ${liveNowWIB} (00:00 WIB). Daftar WO aktif diperbarui otomatis.`, 'Auto Reset 00:00 WIB');
          return liveNowWIB;
        }
        return prev;
      });

      if (!rolledOver && forceActiveRefresh && navigator.onLine) {
        const elapsed = Date.now() - lastVisibilityRefreshAtRef.current;
        if (elapsed >= 45_000) {
          lastVisibilityRefreshAtRef.current = Date.now();
          refreshActiveTickets({ silent: true }).catch(() => {});
          refreshKpiSummary().catch(() => {});
        }
      }
    };

    const scheduleMidnightTimeout = () => {
      if (midnightTimer) clearTimeout(midnightTimer);
      const msUntilMidnight = getMsUntilNextJakartaMidnight();
      midnightTimer = setTimeout(() => {
        checkAndApplyJakartaRollover();
        scheduleMidnightTimeout();
      }, Math.min(msUntilMidnight, 2147483647));
    };

    scheduleMidnightTimeout();

    const driftInterval = setInterval(() => checkAndApplyJakartaRollover(false), 15000);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkAndApplyJakartaRollover(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      if (midnightTimer) clearTimeout(midnightTimer);
      clearInterval(driftInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, []);

  // Authentication & Session (Phase 13E: Supabase Auth as Sole Production Mechanism)
  const login = async (
    username: string,
    password: string,
    options?: {
      onStageChange?: (stageLabel: string) => void;
      preCapturedPosition?: GeolocationPosition | null;
      deferInstallerPortalEntry?: boolean;
    }
  ): Promise<{
    success: boolean;
    error?: string;
    user?: User;
    pendingInstallerConfirmation?: boolean;
    pendingInstallerPayload?: PendingInstallerAuthPayload;
    errorCode?: string;
    diagnosticCode?: string;
    requestId?: string;
    technicalDetails?: string;
    actionHint?: string;
  }> => {
    const cleanUser = username.trim();
    if (!cleanUser) {
      return { success: false, error: 'Nama pengguna atau email wajib diisi.', errorCode: 'INVALID_INPUT' };
    }
    if (!password) {
      return { success: false, error: 'Kata sandi wajib diisi.', errorCode: 'INVALID_INPUT' };
    }

    if (!navigator.onLine) {
      return {
        success: false,
        error: 'Koneksi jaringan terputus. Pastikan perangkat Anda terhubung ke internet.',
        errorCode: 'auth/network-request-failed'
      };
    }

    // Wait for any pending backend logout revocation before initiating a new login
    if (logoutPromiseRef.current) {
      await logoutPromiseRef.current.catch(() => {});
    }

    // Isolate login transition: clear any stale user-scoped state & bump session epoch
    clearAllUserScopedState();
    setIsLoggedIn(false);
    setCurrentUser(UNAUTHENTICATED_USER);
    const loginAttemptEpoch = authEpochRef.current.getEpoch();

    setLoginFlashError(null);
    options?.onStageChange?.(INSTALLER_AUTO_GPS_STAGE_LABELS.verifying_account);

    const preCoords = options?.preCapturedPosition?.coords;
    const preGpsPayload =
      preCoords &&
      Number.isFinite(preCoords.latitude) &&
      Number.isFinite(preCoords.longitude) &&
      !(Math.abs(preCoords.latitude) < 0.000001 && Math.abs(preCoords.longitude) < 0.000001)
        ? {
            latitude: Number(preCoords.latitude.toFixed(7)),
            longitude: Number(preCoords.longitude.toFixed(7)),
            accuracy:
              Number.isFinite(preCoords.accuracy) && preCoords.accuracy >= 0
                ? Math.round(preCoords.accuracy)
                : null,
            speed:
              typeof preCoords.speed === 'number' && Number.isFinite(preCoords.speed) && preCoords.speed >= 0
                ? Number(preCoords.speed.toFixed(2))
                : null,
            heading:
              typeof preCoords.heading === 'number' && Number.isFinite(preCoords.heading) && preCoords.heading >= 0
                ? Number(preCoords.heading.toFixed(1))
                : null,
            timestamp: new Date(options?.preCapturedPosition?.timestamp || Date.now()).toISOString()
          }
        : undefined;

    const combined = createCombinedSignal(undefined, DEFAULT_API_TIMEOUT_MS);
    try {
      // Primary Production Authentication Gateway: /api/auth/login (MoraJaws Custom Auth)
      let serverRes: Response;
      try {
        serverRes = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          signal: combined.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: cleanUser,
            password,
            ...(preGpsPayload ? { gpsLocation: preGpsPayload } : {})
          })
        });
      } finally {
        combined.cleanup();
      }

      const parsed = await parseSafeApiResponse<any>(serverRes, '/api/auth/login');
      const data = parsed.data || {};

      if (!authEpochRef.current.isCurrent(loginAttemptEpoch)) {
        return {
          success: false,
          error: 'Transisi sesi login dibatalkan karena sesi berubah.',
          errorCode: 'SESSION_TRANSITION_CANCELLED'
        };
      }

      if (!parsed.ok || !data.success || !data.user?.id || !data.user?.role) {
        const errCode = parsed.code || data.code || (serverRes.status === 503 ? 'DATABASE_UNAVAILABLE' : 'MJ-AUTH-001');
        const diagnosticCode = data.diagnosticCode || (parsed.isHtml ? parsed.code : undefined);
        const requestId = parsed.requestId || data.requestId;
        const backendErrorMsg = parsed.error || data.error;

        let errorMsg = backendErrorMsg || 'Autentikasi gagal. Kredensial tidak cocok.';

        if (errCode === 'DATABASE_UNAVAILABLE' || serverRes.status === 503 || parsed.isHtml) {
          errorMsg = backendErrorMsg || 'Database authoritative Supabase PostgreSQL tidak dapat diakses saat login.';
        } else if (serverRes.status === 404 || errCode === 'auth/user-not-found' || errCode === 'ACCOUNT_NOT_FOUND') {
          errorMsg = `Nama pengguna atau email "${cleanUser}" tidak ditemukan. Hubungi Superadmin untuk mendapatkan akses MoraJaws.`;
        } else if (serverRes.status === 403 || errCode === 'auth/user-disabled' || errCode === 'ACCOUNT_DISABLED' || errCode === 'ACCOUNT_DELETED') {
          errorMsg = backendErrorMsg || 'Akun Anda telah dinonaktifkan oleh Administrator. Hubungi Super Admin.';
        } else if (serverRes.status === 429 || errCode === 'auth/too-many-requests' || errCode === 'ACCOUNT_LOCKED') {
          errorMsg = backendErrorMsg || 'Terlalu banyak percobaan login yang gagal. Akses akun ditangguhkan sementara demi keamanan.';
        } else if (errCode === 'AUTH_INVALID_CREDENTIALS' || errCode === 'INVALID_CREDENTIALS' || errCode === 'auth/wrong-password') {
          errorMsg = backendErrorMsg || 'Autentikasi gagal. Kredensial tidak cocok.';
        }

        const diagParts = [
          diagnosticCode || errCode,
          data.diagnostic?.originalCode ? `PG:${data.diagnostic.originalCode}` : null,
          data.diagnostic?.failedOperation ? `Op:${data.diagnostic.failedOperation}` : null,
          requestId ? `Ref:${requestId}` : null
        ].filter(Boolean);
        const technicalDetails = diagParts.length > 0 ? `[${diagParts.join(' | ')}] ${errorMsg}` : errorMsg;

        // Failed login must never activate any prior account
        setIsLoggedIn(false);
        setCurrentUser(UNAUTHENTICATED_USER);
        safeLocalStorageSet('morajaws_logged_in', 'false');
        safeLocalStorageRemove('morajaws_auth_session');
        return {
          success: false,
          error: errorMsg,
          errorCode: errCode,
          diagnosticCode,
          requestId,
          technicalDetails
        };
      }

      const rawUser = data.user;
      const authedUser: User = {
        ...rawUser,
        lastLoginAt: new Date().toISOString()
      };

      const accessToken = data.tokens?.accessToken || data.token;
      const refreshToken = data.tokens?.refreshToken;
      const expiresIn = data.tokens?.expiresIn;
      const expiresAt = data.tokens?.expiresAt || (expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined);
      const resolvedSessionId = data.sessionId ? String(data.sessionId) : null;

      const loginRole = authedUser.role;
      const isLoginLeaveSubject = loginRole === 'dispatch' || loginRole === 'installer';
      const loginLeaveVerificationFailed = Boolean(isLoginLeaveSubject && data.leaveAccessVerificationFailed);
      const loginAccessMode: StaffAccessMode =
        isLoginLeaveSubject && !loginLeaveVerificationFailed && data.accessMode === 'LEAVE_RESTRICTED'
          ? 'LEAVE_RESTRICTED'
          : 'NORMAL';
      const bypassInstallerGpsStep =
        loginAccessMode === 'LEAVE_RESTRICTED' || loginLeaveVerificationFailed;

      // Two-step Installer login flow: pause before GPS pairing and portal entry until user confirms
      // Skip GPS confirmation when installer is LEAVE_RESTRICTED or verification failed.
      if (
        authedUser.role === 'installer' &&
        !authedUser.mustChangePassword &&
        !bypassInstallerGpsStep &&
        options?.deferInstallerPortalEntry
      ) {
        return {
          success: true,
          user: authedUser,
          pendingInstallerConfirmation: true,
          pendingInstallerPayload: {
            user: authedUser,
            accessToken,
            refreshToken,
            expiresAt,
            sessionId: resolvedSessionId || '',
            sessionVersion: data.sessionVersion || (authedUser as any).sessionVersion || 1
          }
        };
      }

      if (authedUser.role === 'installer' && !authedUser.mustChangePassword && !bypassInstallerGpsStep) {
        options?.onStageChange?.(INSTALLER_AUTO_GPS_STAGE_LABELS.opening_portal);
      }

      authEpochRef.current.beginTransition({
        userId: authedUser.id,
        sessionId: resolvedSessionId
      });
      activeSessionIdRef.current = resolvedSessionId;

      setUsers([authedUser]);
      clearLoginNavigationState();
      setCurrentUser(authedUser);
      currentUserRef.current = authedUser;
      applyLeaveAccessState({
        accessMode: loginAccessMode,
        activeLeave: data.activeLeave || null,
        verificationFailed: loginLeaveVerificationFailed,
        error: data.leaveAccessError || null,
        roleOverride: authedUser.role
      });
      setIsLoggedIn(true);
      isLoggedInRef.current = true;

      safeLocalStorageSet('morajaws_logged_in', 'true');
      safeLocalStorageSet(
        'morajaws_auth_session',
        JSON.stringify({
          userId: authedUser.id,
          username: authedUser.username,
          role: authedUser.role,
          name: authedUser.name,
          contractor: authedUser.contractor,
          contractorId: authedUser.contractorId,
          area: authedUser.area,
          loginAt: authedUser.lastLoginAt,
          token: accessToken,
          accessToken,
          refreshToken,
          sessionId: resolvedSessionId,
          sessionVersion: data.sessionVersion || (authedUser as any).sessionVersion || 1,
          expiresAt
        })
      );
      try {
        window.dispatchEvent(new CustomEvent('morajaws:auth-changed'));
        broadcastAuthTransition({
          type: 'login',
          userId: authedUser.id,
          sessionId: resolvedSessionId
        });
      } catch (e) {}

      addAuditLog('Login Success', 'auth', authedUser.id, `Pengguna ${authedUser.name} (${authedUser.role}) berhasil login ke sistem via MoraJaws Custom Auth`);

      // Non-blocking progressive sync after login (unless user must change password first)
      if (!authedUser.mustChangePassword) {
        initialSyncDoneRef.current = false;
        void loadCentralData({ silent: true });
      } else {
        setIsDataLoading(false);
        setSyncStage('complete');
      }
      try {
        window.dispatchEvent(new CustomEvent('morajaws:event-sound', { detail: { event: 'ready' } }));
      } catch {}
      return { success: true, user: authedUser };

    } catch (err: any) {
      combined.cleanup();
      const effectiveErr = combined.didTimeout() ? createTimeoutError(DEFAULT_API_TIMEOUT_MS) : err;
      const transport = formatApiTransportError(
        effectiveErr,
        'Terjadi gangguan saat memproses autentikasi.',
        DEFAULT_API_TIMEOUT_MS
      );
      console.error('[Auth] Login exception:', err);
      return {
        success: false,
        error: transport.message,
        errorCode: transport.code === 'TIMEOUT' || transport.code === 'NETWORK_ERROR' ? transport.code : 'AUTH_EXCEPTION',
        technicalDetails: `[${transport.code}] ${transport.message}`
      };
    }
  };

  const syncPendingInstallerOperationalData = async (
    payload: PendingInstallerAuthPayload,
    options?: { syncWorkOrders?: boolean }
  ): Promise<{ ok: boolean; error?: string; errorCode?: string }> => {
    const authHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(payload.accessToken ? { Authorization: `Bearer ${payload.accessToken}` } : {})
    };
    const syncEpoch = authEpochRef.current.beginTransition({
      userId: payload.user?.id || null,
      sessionId: payload.sessionId || null
    });
    const combined = createCombinedSignal(undefined, DEFAULT_API_TIMEOUT_MS);
    try {
      const critRes = await fetch('/api/bootstrap?mode=critical', {
        method: 'GET',
        credentials: 'include',
        signal: combined.signal,
        headers: authHeaders
      });
      const critParsed = await parseSafeApiResponse<any>(critRes, '/api/bootstrap?mode=critical');
      if (!critParsed.ok || !critParsed.data?.success) {
        return {
          ok: false,
          error: critParsed.error || critParsed.data?.error || 'Gagal menyinkronkan data operasional Installer.',
          errorCode: critParsed.code || critParsed.data?.code || 'BOOTSTRAP_SYNC_FAILED'
        };
      }
      const meta = applyBootstrapHydration(critParsed.data, {
        isPhase2Full: false,
        headers: authHeaders,
        requestEpoch: syncEpoch,
        expectedUserId: payload.user?.id || null,
        expectedSessionId: payload.sessionId || null
      });
      if (meta.aborted) {
        return {
          ok: false,
          error: 'Identitas sesi Installer tidak cocok atau sudah kedaluwarsa.',
          errorCode: 'BOOTSTRAP_IDENTITY_MISMATCH'
        };
      }

      const critBlockedForLeave =
        critParsed.data?.staffAccessMode === 'LEAVE_RESTRICTED' ||
        Boolean(critParsed.data?.leaveAccessVerificationFailed);

      if (options?.syncWorkOrders && !critBlockedForLeave) {
        const woRes = await fetch('/api/work-orders/progressive?phase=full&page=1&limit=250', {
          method: 'GET',
          credentials: 'include',
          signal: combined.signal,
          headers: authHeaders
        });
        const woParsed = await parseSafeApiResponse<any>(woRes, '/api/work-orders/progressive');
        if (!woParsed.ok || !woParsed.data?.success) {
          return {
            ok: false,
            error: woParsed.error || woParsed.data?.error || 'Gagal menyinkronkan daftar Work Order Installer.',
            errorCode: woParsed.code || woParsed.data?.code || 'WORK_ORDERS_SYNC_FAILED'
          };
        }
        if (!authEpochRef.current.isCurrent(syncEpoch, payload.user?.id || null, payload.sessionId || null)) {
          return {
            ok: false,
            error: 'Sesi Installer berubah saat sinkronisasi.',
            errorCode: 'SESSION_TRANSITION_CANCELLED'
          };
        }
        const liveTodayWIB = getJakartaDateString(0);
        const rawTickets: Ticket[] = Array.isArray(woParsed.data.tickets) ? woParsed.data.tickets : [];
        const scopedToday = rawTickets.filter(
          t => t && !t.isDeleted && !t.isArchived && isTicketVisibleToInstallerToday(t, liveTodayWIB)
        );
        setTickets(scopedToday);
        setWoCache(getUserScopedWoKey('wo:full', payload.user?.id), scopedToday, woParsed.data.serverTime);
      }

      return { ok: true };
    } catch (err: any) {
      const effectiveErr = combined.didTimeout() ? createTimeoutError(DEFAULT_API_TIMEOUT_MS) : err;
      const transport = formatApiTransportError(
        effectiveErr,
        'Gagal menyinkronkan data Installer ke server.',
        DEFAULT_API_TIMEOUT_MS
      );
      return {
        ok: false,
        error: transport.message,
        errorCode: transport.code
      };
    } finally {
      combined.cleanup();
    }
  };

  const completePreAuthenticatedInstallerLogin = async (payload: PreAuthInstallerLoginPayload) => {
    if (logoutPromiseRef.current) {
      await logoutPromiseRef.current.catch(() => {});
    }
    const authedUser: User = {
      ...payload.user,
      lastLoginAt: payload.user.lastLoginAt || new Date().toISOString()
    };
    if (authedUser.role !== 'installer') {
      return { success: false, error: 'Sesi pra-verifikasi GPS hanya berlaku untuk akun Installer.' };
    }

    clearAllUserScopedState({
      nextUserId: authedUser.id,
      nextSessionId: payload.sessionId || null
    });

    if (
      !authedUser.mustChangePassword &&
      typeof payload.latitude === 'number' &&
      typeof payload.longitude === 'number' &&
      Number.isFinite(payload.latitude) &&
      Number.isFinite(payload.longitude) &&
      !installerGpsTracker.isVerifiedForSession(authedUser.id, payload.sessionId)
    ) {
      await installerGpsTracker.hydrateVerifiedLoginSessionSnapshot({
        userId: authedUser.id,
        sessionId: payload.sessionId,
        accessToken: payload.accessToken,
        latitude: payload.latitude,
        longitude: payload.longitude,
        accuracyMeters: payload.accuracyMeters ?? null,
        lastLocationAt: payload.lastLocationAt || new Date().toISOString()
      });
    }

    setLoginFlashError(null);
    setUsers([authedUser]);
    clearLoginNavigationState();
    setCurrentUser(authedUser);
    currentUserRef.current = authedUser;
    setIsLoggedIn(true);
    isLoggedInRef.current = true;

    safeLocalStorageSet('morajaws_logged_in', 'true');
    safeLocalStorageSet(
      'morajaws_auth_session',
      JSON.stringify({
        userId: authedUser.id,
        username: authedUser.username,
        role: authedUser.role,
        name: authedUser.name,
        contractor: authedUser.contractor,
        contractorId: authedUser.contractorId,
        area: authedUser.area,
        loginAt: authedUser.lastLoginAt,
        token: payload.accessToken,
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken,
        sessionId: payload.sessionId,
        sessionVersion: payload.sessionVersion || (authedUser as any).sessionVersion || 1,
        expiresAt: payload.expiresAt
      })
    );
    try {
      window.dispatchEvent(new CustomEvent('morajaws:auth-changed'));
      broadcastAuthTransition({
        type: 'login',
        userId: authedUser.id,
        sessionId: payload.sessionId
      });
    } catch {}

    addAuditLog(
      'Login Success',
      'auth',
      authedUser.id,
      `Pengguna ${authedUser.name} (${authedUser.role}) membuka sesi portal (${payload.sessionId})`
    );

    if (!authedUser.mustChangePassword) {
      initialSyncDoneRef.current = false;
      void loadCentralData({ silent: true });
    } else {
      setIsDataLoading(false);
      setSyncStage('complete');
    }
    try {
      window.dispatchEvent(new CustomEvent('morajaws:event-sound', { detail: { event: 'ready' } }));
    } catch {}
    return { success: true, user: authedUser };
  };

  const refreshAuthSession = async (): Promise<boolean> => {
    return tryRefreshMoraJawsSession();
  };

  // Authentication & Session: Pure MoraJaws Custom Authentication backed by Supabase PostgreSQL

  const logout = async (options?: { silentToast?: boolean; loginFlashError?: LoginFlashError | null }): Promise<{ success: boolean; error?: string }> => {
    if (logoutPromiseRef.current) {
      return logoutPromiseRef.current;
    }

    // 1. Capture outgoing credentials BEFORE clearing localStorage so backend revocation always targets this session
    const outgoingCredentials = readStoredAuthCredentials();

    // 2. Bump session epoch & clear all user-scoped frontend state/caches/subscriptions immediately
    setLoginFlashError(options?.loginFlashError || null);
    clearAllUserScopedState();
    setIsLoggedIn(false);
    isLoggedInRef.current = false;
    setCurrentUser(UNAUTHENTICATED_USER);
    currentUserRef.current = UNAUTHENTICATED_USER;
    setIsDataLoading(false);
    setDatabaseLoading(false);
    setIsProgressiveHydrating(false);

    safeLocalStorageSet('morajaws_logged_in', 'false');
    safeLocalStorageRemove('morajaws_auth_session');
    try {
      window.dispatchEvent(new CustomEvent('morajaws:auth-changed'));
    } catch (e) {}

    // 3. Await backend session revocation & refresh token invalidation (never call loadCentralData after logout)
    const runLogoutRevocation = async (): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = await logoutMoraJaws(outgoingCredentials);
        if (!res.ok) {
          const errMsg = res.data?.error || 'Sesi lokal dibersihkan, namun pencabutan sesi server gagal. Periksa koneksi Anda.';
          if (!options?.silentToast) {
            toast.warning(errMsg, 'Logout Parsial');
          }
          return { success: false, error: errMsg };
        }
        if (!options?.silentToast) {
          toast.info('Anda telah berhasil logout dari sistem MoraJaws.', 'Logout');
        }
        return { success: true };
      } catch (err: any) {
        const errMsg = err?.message || 'Gagal menghubungi server saat logout; sesi lokal tetap dibersihkan.';
        if (!options?.silentToast) {
          toast.warning(errMsg, 'Logout Lokal');
        }
        return { success: false, error: errMsg };
      } finally {
        logoutPromiseRef.current = null;
      }
    };

    const p = runLogoutRevocation();
    logoutPromiseRef.current = p;
    return p;
  };

  const syncRotatedPasswordSessionState = (payload: {
    user: User;
    token?: string;
    accessToken?: string;
    refreshToken?: string;
    sessionId?: string;
    sessionVersion?: number;
  }) => {
    if (!payload.user?.id) return;
    const nextUser: User = {
      ...payload.user,
      mustChangePassword: false,
      passwordChangedAt: new Date().toISOString()
    };
    setCurrentUser(nextUser);
    currentUserRef.current = nextUser;
    if (payload.sessionId) {
      activeSessionIdRef.current = payload.sessionId;
    }
    authEpochRef.current.updateIdentity({
      userId: nextUser.id,
      sessionId: payload.sessionId || activeSessionIdRef.current
    });
    try {
      const raw = safeLocalStorageGet('morajaws_auth_session');
      const prevSess = raw ? JSON.parse(raw) : {};
      const nextToken = payload.accessToken || payload.token || prevSess.token;
      safeLocalStorageSet(
        'morajaws_auth_session',
        JSON.stringify({
          ...prevSess,
          userId: nextUser.id,
          username: nextUser.username,
          role: nextUser.role,
          name: nextUser.name,
          contractor: nextUser.contractor,
          contractorId: nextUser.contractorId,
          area: nextUser.area,
          token: nextToken,
          accessToken: nextToken,
          refreshToken: payload.refreshToken || prevSess.refreshToken,
          sessionId: payload.sessionId || prevSess.sessionId,
          sessionVersion: payload.sessionVersion || prevSess.sessionVersion
        })
      );
      window.dispatchEvent(new CustomEvent('morajaws:auth-changed'));
      broadcastAuthTransition({
        type: 'session_rotated',
        userId: nextUser.id,
        sessionId: payload.sessionId || prevSess.sessionId || null
      });
    } catch {}
  };

  const applyRotatedPasswordSession = async (payload: {
    user: User;
    token?: string;
    accessToken?: string;
    refreshToken?: string;
    sessionId?: string;
    sessionVersion?: number;
  }) => {
    syncRotatedPasswordSessionState(payload);
    toast.success('Kata sandi akun berhasil diperbarui.', 'Keamanan Diperbarui');
  };

  const completeMandatoryPasswordChange = async (payload: {
    user: User;
    token?: string;
    accessToken?: string;
    refreshToken?: string;
    sessionId?: string;
    sessionVersion?: number;
  }) => {
    syncRotatedPasswordSessionState(payload);
    invalidateWoCache();
    toast.success('Kata sandi baru aktif. Memuat data operasional MoraJaws...', 'Keamanan Diperbarui');
    if (payload.user?.role !== 'installer') {
      initialSyncDoneRef.current = false;
      await loadCentralData({ silent: true });
    }
  };

  const hasPermission = (permission: Permission) => checkPermission(currentUser.role, permission);
  const canDelete = currentUser.role === 'super_admin';
  const canImport = currentUser.role === 'super_admin';
  const canEditWOData = currentUser.role === 'super_admin' || currentUser.role === 'dispatch';

  // Role Scoped Work Orders (Strict Canonical RBAC Parity with Backend `scopeTicketsForUser`)
  const scopedTickets = React.useMemo(() => {
    if (!currentUser || !currentUser.role) return [];
    const uniqueByKey = new Map<string, Ticket>();
    for (const t of tickets || []) {
      if (!t || t.isDeleted) continue;
      const key = String(t.id || t.woNumber || '').trim();
      if (!key) continue;
      uniqueByKey.set(key, t);
    }

    const deduped = Array.from(uniqueByKey.values());
    if (currentUser.role === 'super_admin' || currentUser.role === 'dispatch') {
      return deduped;
    }

    if (currentUser.role === 'leader') {
      return dedupeTicketsByCanonicalId(deduped).filter(t =>
        isTicketInLeaderScopeCanonicalClient(t, currentUser)
      );
    }

    if (currentUser.role === 'installer') {
      return dedupeTicketsByCanonicalId(deduped).filter(
        t =>
          isTicketInInstallerScopeCanonicalClient(t, currentUser) &&
          isTicketVisibleToInstallerToday(t, todayWIB)
      );
    }

    return [];
  }, [tickets, currentUser, todayWIB]);

  // Active today's Work Orders (Strict Asia/Jakarta appointmentDate === todayWIB; never createdAt)
  const activeTodayTickets = React.useMemo(() => {
    return (tickets || []).filter(t => {
      if (!t || t.isArchived || t.isDeleted) return false;
      return getTicketAppointmentDate(t) === todayWIB;
    });
  }, [tickets, todayWIB]);

  // Role-scoped AND active-today Work Orders (Auto-reset at 00:00 WIB for all staff roles; includes checked-in unfinished for Installer)
  const scopedActiveTickets = React.useMemo(() => {
    return (scopedTickets || []).filter(t => {
      if (!t || t.isArchived || t.isDeleted) return false;
      if (currentUser?.role === 'installer') {
        return isTicketVisibleToInstallerToday(t, todayWIB);
      }
      return getTicketAppointmentDate(t) === todayWIB;
    });
  }, [scopedTickets, todayWIB, currentUser?.role]);

  // Centralized WO Classification Engine (TODAY | UPCOMING | OVERDUE | COMPLETED | EXCEPTION)
  const overdueTickets = React.useMemo(() => {
    return (scopedTickets || [])
      .filter(t => {
        if (!t || t.isArchived || t.isDeleted) return false;
        return classifyWorkOrder(t, todayWIB).classification === 'OVERDUE';
      })
      .map(t => {
        const meta = classifyWorkOrder(t, todayWIB);
        return {
          ...t,
          woClassification: meta.classification,
          overdueDays: meta.overdueDays,
          overdueDurationBucket: meta.overdueDurationBucket
        };
      });
  }, [scopedTickets, todayWIB]);

  const exceptionTickets = React.useMemo(() => {
    if (currentUser?.role !== 'super_admin') {
      return [];
    }
    return (scopedTickets || [])
      .filter(t => {
        if (!t || t.isArchived || t.isDeleted) return false;
        return classifyWorkOrder(t, todayWIB).classification === 'EXCEPTION';
      })
      .map(t => ({
        ...t,
        woClassification: 'EXCEPTION' as const,
        overdueDays: 0,
        overdueDurationBucket: null
      }));
  }, [scopedTickets, todayWIB, currentUser?.role]);

  const { overdueSummary, classificationSummary } = React.useMemo(() => {
    const activePool = (scopedTickets || []).filter(t => t && !t.isArchived && !t.isDeleted);
    const summary = summarizeWorkOrderClassifications(activePool, todayWIB);
    return {
      overdueSummary: summary.overdueBreakdown,
      classificationSummary: summary
    };
  }, [scopedTickets, todayWIB]);

  // Single Source of Truth: WO Assigned Aggregate Count for Ticket MyRepublic across Dashboard, Sidebar, and Bottom Nav
  const ticketMyRepublicCount = React.useMemo(
    () => countTicketMyRepublicWoAssigned(tickets, scopedTickets, currentUser?.role),
    [tickets, scopedTickets, currentUser?.role]
  );

  const refreshOverdueTickets = async () => {
    await refreshActiveTickets();
  };



  const deleteUser = async (userId: string, reason: string, permanent: boolean = false): Promise<{ success: boolean; error?: string }> => {
    if (currentUser.role !== 'super_admin') {
      const err = 'Akses Ditolak: Hanya Super Admin yang berwenang menghapus akun pengguna.';
      addAuditLog('Unauthorized User Deletion', 'auth', userId, `${currentUser.name} (${currentUser.role}) mencoba menghapus akun pengguna`);
      toast.error(err, 'Akses Ditolak');
      return { success: false, error: err };
    }
    if (userId === currentUser.id) {
      toast.error('Anda tidak dapat menghapus akun Anda sendiri saat sedang login.', 'Gagal Hapus');
      return { success: false, error: 'Anda tidak dapat menghapus akun Anda sendiri saat sedang login.' };
    }
    const target = users.find(u => u.id === userId);
    if (!target) {
      toast.error('Pengguna tidak ditemukan.', 'Error');
      return { success: false, error: 'Pengguna tidak ditemukan.' };
    }
    if (!reason || reason.trim().length < 5) {
      toast.error('Alasan penghapusan akun wajib diisi minimal 5 karakter.', 'Validasi Gagal');
      return { success: false, error: 'Alasan penghapusan akun wajib diisi minimal 5 karakter.' };
    }

    const now = new Date().toISOString();
    const prevUsersSnapshot = users;
    if (permanent) {
      setUsers(prev => prev.filter(u => u.id !== userId));
    } else {
      const softDeleted = {
        ...target,
        isArchived: true,
        active: false,
        deletedAt: now,
        deletedBy: currentUser.name,
        deletionReason: reason
      };
      setUsers(prev => prev.map(u => (u.id === userId ? softDeleted : u)));
    }

    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.deleteUser(userId, reason);
      if (!res.success) {
        const msg = res.error?.message || 'Gagal menghapus user di Supabase PostgreSQL.';
        setUsers(prevUsersSnapshot);
        setSyncStatus('ERROR');
        toast.error(msg, 'Hapus User Gagal');
        return { success: false, error: msg };
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      if (permanent) {
        toast.warning(`Akun ${target.name} (@${target.username}) telah dihapus dari Supabase PostgreSQL.`, 'Akun Dihapus');
        addAuditLog('User Permanently Deleted', 'auth', userId, `Super Admin ${currentUser.name} menghapus akun ${target.name} (@${target.username}). Alasan: ${reason}`);
      } else {
        toast.warning(`Akun ${target.name} (@${target.username}) berhasil dinonaktifkan & ditandai terhapus di Supabase PostgreSQL.`, 'Akun Dihapus (Soft Delete)');
        addAuditLog('User Soft Deleted', 'auth', userId, `Super Admin ${currentUser.name} menonaktifkan & menandai terhapus (soft delete) akun ${target.name} (@${target.username}). Alasan: ${reason}`);
      }
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghapus user di Supabase PostgreSQL.';
      setUsers(prevUsersSnapshot);
      setSyncStatus('ERROR');
      toast.error(msg, 'Hapus User Gagal');
      return { success: false, error: msg };
    }
  };

  const updateUser = async (userId: string, updates: Partial<User>): Promise<{ success: boolean; error?: string }> => {
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) {
      return { success: false, error: 'Pengguna tidak ditemukan.' };
    }

    const norm = (val?: string | null) => String(val || '').trim().toLowerCase();
    const isAreaInScope = (a?: string | null, b?: string | null) => {
      const na = norm(a);
      const nb = norm(b);
      if (!na || !nb) return true;
      return na === nb || na.includes(nb) || nb.includes(na);
    };

    if (currentUser.role !== 'super_admin' && currentUser.id !== userId) {
      const isLeaderManagingOwnInstaller =
        currentUser.role === 'leader' &&
        targetUser.role === 'installer' &&
        isContractorScopeMatchClient(
          currentUser.contractorId,
          currentUser.contractor,
          targetUser.contractorId,
          targetUser.contractor
        ) &&
        isAreaInScope(targetUser.area, currentUser.area);

      if (!isLeaderManagingOwnInstaller) {
        const err = 'Akses Ditolak: Anda hanya dapat mengubah data Installer dalam cakupan kontraktor dan area Anda.';
        toast.error(err, 'Akses Ditolak');
        return { success: false, error: err };
      }
    }

    if (currentUser.role === 'leader' && currentUser.id !== userId) {
      if (updates.role !== undefined && updates.role !== 'installer') {
        const err = 'Akses Ditolak: Leader tidak dapat mengubah role akun Installer.';
        toast.error(err, 'Akses Ditolak');
        return { success: false, error: err };
      }
      if (
        (updates.contractor !== undefined && norm(updates.contractor) !== '') ||
        (updates.contractorId !== undefined && norm(updates.contractorId) !== '')
      ) {
        if (
          !isContractorScopeMatchClient(
            currentUser.contractorId,
            currentUser.contractor,
            updates.contractorId,
            updates.contractor
          )
        ) {
          const err = 'Akses Ditolak: Leader tidak dapat memindahkan Installer ke kontraktor lain.';
          toast.error(err, 'Cakupan Dibatasi');
          return { success: false, error: err };
        }
      }
      if (updates.area !== undefined && currentUser.area && norm(updates.area) && !isAreaInScope(updates.area, currentUser.area)) {
        const err = `Akses Ditolak: Area "${updates.area}" berada di luar cakupan area Leader (${currentUser.area}).`;
        toast.error(err, 'Cakupan Area Dibatasi');
        return { success: false, error: err };
      }
    }

    if (currentUser.role === 'super_admin' && targetUser.role !== 'installer' && updates.role === 'installer') {
      const err = 'Akses Ditolak: Superadmin tidak dapat mengubah akun staff menjadi Installer. Pendaftaran Installer dilakukan oleh Leader.';
      toast.error(err, 'Pemisahan Role');
      return { success: false, error: err };
    }

    // Name and Username uniqueness validation
    if (updates.name) {
      const cleanName = updates.name.trim().replace(/\s+/g, ' ');
      const nameTaken = users.some(
        u => u.id !== userId && !u.isDeleted && u.name.trim().replace(/\s+/g, ' ').toLowerCase() === cleanName.toLowerCase()
      );
      if (nameTaken) {
        const err = 'AKUN SUDAH TERDAFTAR – Nama atau username sudah digunakan.';
        toast.error(err, 'Validasi Gagal');
        return { success: false, error: err };
      }
    }

    if (updates.username) {
      const cleanUsername = updates.username.trim().toLowerCase().replace(/\s+/g, '');
      const usernameTaken = users.some(
        u => u.id !== userId && !u.isDeleted && u.username.trim().toLowerCase() === cleanUsername
      );
      if (usernameTaken) {
        const err = 'AKUN SUDAH TERDAFTAR – Nama atau username sudah digunakan.';
        toast.error(err, 'Validasi Gagal');
        return { success: false, error: err };
      }
    }

    const updatedUser: User = {
      ...targetUser,
      ...updates,
      name: updates.name ? updates.name.trim().replace(/\s+/g, ' ') : targetUser.name,
      username: updates.username ? updates.username.trim().toLowerCase().replace(/\s+/g, '') : targetUser.username,
      id: userId
    };

    setUsers(prev => prev.map(u => (u.id === userId ? updatedUser : u)));

    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.updateUser(userId, updatedUser);
      if (!res.success) {
        setSyncStatus('ERROR');
        const msg = res.error?.message || 'Gagal menyimpan perubahan pengguna ke Supabase PostgreSQL.';
        toast.error(msg, 'Update Gagal');
        return { success: false, error: msg };
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());

      toast.success(`Data akun ${updatedUser.name} berhasil diperbarui di Supabase PostgreSQL.`, 'Akun Diperbarui');
      addAuditLog('User Account Updated', 'auth', userId, `${currentUser.name} memperbarui profil pengguna ${updatedUser.name}`);
      return { success: true };
    } catch (err: any) {
      setSyncStatus('ERROR');
      toast.error('Gagal menyimpan perubahan pengguna: ' + (err?.message || err));
      return { success: false, error: err?.message || 'Gagal update pengguna' };
    }
  };

  const executeComprehensiveDeduplication = async (): Promise<DuplicateAuditReport> => {
    // Strict RBAC: Exclusive to Superadmin role
    if (currentUser.role !== 'super_admin') {
      const errMsg = 'Akses Ditolak: Hanya akun Superadmin yang memiliki wewenang merekonsiliasi atau menghapus duplikasi Work Order.';
      addAuditLog(
        'Unauthorized Deduplication Attempt Blocked',
        'ticket',
        'deduplication',
        `User ${currentUser.name} (${currentUser.role}) ditolak menjalankan penghapusan duplikasi dokumen WO. Otoritas eksklusif Superadmin.`
      );
      toast.error(errMsg, 'Akses Ditolak');
      return {
        totalExamined: tickets.length,
        totalValid: tickets.length,
        duplicatesFound: 0,
        duplicatesCleaned: 0,
        conflictsFound: 0,
        manualReviewList: [],
        failedCount: 0,
        cleanedTicketList: tickets,
        duplicateDocIdsToDelete: [],
        mergedMasterTickets: [],
        totalInspected: tickets.length,
        totalDuplicatesDetected: 0,
        totalDuplicatesCleaned: 0,
        totalConflicts: 0,
        totalManualReviewNeeded: 0,
        totalFailed: 0,
        conflictItems: []
      };
    }

    const report = auditAndCleanDuplicates(tickets, (action, _entity, id, details) => {
      addAuditLog(action, 'ticket', id, details);
    });
    if (report.duplicatesCleaned > 0) {
      setTickets(report.cleanedTicketList);
      if (report.mergedMasterTickets.length > 0) {
        try {
          await Promise.all(report.mergedMasterTickets.map(t => supabaseDb.updateWorkOrder(t.id, t)));
        } catch (e) {
          console.warn('[Supabase] Error saving merged master tickets:', e);
        }
      }
      if (report.duplicateDocIdsToDelete.length > 0) {
        try {
          await Promise.all(report.duplicateDocIdsToDelete.map(id => supabaseDb.deleteWorkOrder(id, 'Automated Deduplication', currentUser.name)));
        } catch (e) {
          console.warn('[Supabase] Error deleting duplicate docs:', e);
        }
      }
      addAuditLog(
        'Automated Deduplication Executed',
        'database_sync',
        'audit_clean',
        `Pembersihan duplikasi selesai: ${report.duplicatesCleaned} duplikat dibersihkan, ${report.totalValid} dokumen valid dipertahankan, ${report.conflictsFound} konflik ditandai.`
      );
      toast.success(
        `Pembersihan selesai: ${report.duplicatesCleaned} duplikasi dibersihkan dari ${report.totalExamined} dokumen.`,
        'Rekonsiliasi Sukses'
      );
    } else {
      toast.info('Database bersih! Tidak ditemukan record duplikat yang perlu dibersihkan.', 'Pemeriksaan Selesai');
    }
    return report;
  };

  const deleteCustomerData = async (customerId: string, reason: string): Promise<{ success: boolean; error?: string }> => {
    if (currentUser.role !== 'super_admin') {
      toast.error('Akses Ditolak: Hanya Super Admin yang berwenang menghapus data pelanggan.', 'Akses Ditolak');
      return { success: false, error: 'Akses Ditolak: Hanya Super Admin yang berwenang menghapus data pelanggan.' };
    }
    if (!reason || reason.trim().length < 5) {
      toast.error('Alasan penghapusan pelanggan wajib diisi minimal 5 karakter.', 'Validasi Gagal');
      return { success: false, error: 'Alasan penghapusan pelanggan wajib diisi minimal 5 karakter.' };
    }

    const now = new Date().toISOString();
    const prevSnapshots = new Map<string, Ticket>();
    const affectedTickets: Ticket[] = [];
    // Strict RBAC: deleteCustomerData MUST NOT delete or soft-delete Work Orders!
    setTickets(prev => prev.map(t => {
      const isTarget = t.idCustomer === customerId || t.customerId === customerId;
      if (!isTarget) return t;
      prevSnapshots.set(t.id, t);
      const updatedT: Ticket = {
        ...t,
        customerName: '[Data Pelanggan Dihapus]',
        customerPhone: '',
        updatedAt: now,
        updatedBy: currentUser.name
      };
      affectedTickets.push(updatedT);
      return updatedT;
    }));

    if (affectedTickets.length > 0) {
      setSyncStatus('SYNCING');
      try {
        const results = await Promise.all(
          affectedTickets.map(t => supabaseDb.updateWorkOrder(t.id, t).then(res => ({ id: t.id, res })))
        );
        const failedIds = new Set(results.filter(r => !r.res?.success).map(r => r.id));
        if (failedIds.size > 0) {
          setTickets(prev => prev.map(t => (failedIds.has(t.id) && prevSnapshots.get(t.id)) ? prevSnapshots.get(t.id)! : t));
          setSyncStatus('ERROR');
          const msg = `Gagal menganonimkan ${failedIds.size} tiket di Supabase PostgreSQL.`;
          toast.error(msg, 'Penyimpanan Gagal');
          return { success: false, error: msg };
        }
        setSyncStatus('SAVED');
        setLastSyncTime(new Date().toISOString());
        addAuditLog('Customer Data Anonymized', 'ticket', customerId, `Super Admin ${currentUser.name} menganonimkan data pelanggan ID ${customerId}. Alasan: ${reason}. Work Order tetap aktif.`);
        toast.info(`Data identitas pelanggan ID ${customerId} pada ${affectedTickets.length} tiket berhasil diproses tanpa menghapus Work Order.`, 'Data Pelanggan Diproses');
      } catch (err: any) {
        setTickets(prev => prev.map(t => prevSnapshots.get(t.id) || t));
        setSyncStatus('ERROR');
        const msg = 'Gagal menganonimkan data pelanggan: ' + (err?.message || err);
        toast.error(msg, 'Penyimpanan Gagal');
        return { success: false, error: msg };
      }
    }

    return { success: true };
  };

  // Account Registration
  const registerDispatchAccount = (data: { name: string; username: string; phone?: string; email?: string }) => {
    if (currentUser.role !== 'super_admin') {
      addAuditLog('Unauthorized Staff Registration Blocked', 'auth', 'dispatch', `Ditolak: Leader/Staf ${currentUser.name} (${currentUser.role}) mencoba mendaftarkan akun Dispatch.`);
      return { success: false, error: 'Akses Ditolak: Hanya Super Admin yang berwenang mendaftarkan akun Dispatch.' };
    }

    const cleanName = data.name.trim().replace(/\s+/g, ' ');
    const cleanUsername = data.username.trim().toLowerCase().replace(/\s+/g, '');
    if (!cleanName || !cleanUsername) {
      return { success: false, error: 'Nama lengkap dan username wajib diisi.' };
    }

    // Check uniqueness of both name and username across all registered users
    const isNameTaken = users.some(u => !u.isDeleted && u.name.trim().replace(/\s+/g, ' ').toLowerCase() === cleanName.toLowerCase());
    const isUsernameTaken = users.some(u => !u.isDeleted && u.username.trim().toLowerCase() === cleanUsername);

    if (isNameTaken || isUsernameTaken) {
      const err = 'AKUN SUDAH TERDAFTAR – Nama atau username sudah digunakan.';
      toast.error(err, 'Registrasi Ditolak');
      return { success: false, error: err };
    }

    const newUser: User = {
      id: 'u-' + Date.now(),
      name: cleanName,
      username: cleanUsername,
      email: data.email?.trim() || `${cleanUsername}@morajaws.net`,
      phone: data.phone?.trim(),
      role: 'dispatch',
      active: true,
      mustChangePassword: true,
      createdAt: new Date().toISOString()
    };

    setUsers(prev => [...prev, newUser]);
    addAuditLog('Dispatch Account Registered', 'auth', newUser.id, `Super Admin registered Dispatch account: ${newUser.name} (@${newUser.username})`);

    void supabaseDb
      .createUser(newUser)
      .then(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Gagal menyimpan akun Dispatch ke Supabase.');
        }
      })
      .catch(e => {
        console.warn('[Supabase] Error saving dispatch account:', e);
        setUsers(prev => prev.filter(u => u.id !== newUser.id));
        setSyncStatus('ERROR');
        toast.error(e?.message || 'Gagal menyimpan akun Dispatch ke database.', 'Sinkronisasi Gagal');
      });

    toast.success(`Akun Dispatch ${newUser.name} berhasil didaftarkan! Terbitkan token reset sekali pakai di Manajemen User untuk aktivasi aman.`, 'Registrasi Sukses');
    return { success: true, user: newUser };
  };

  const registerLeaderAccount = (data: { name: string; username: string; phone?: string; contractor: string; area: string; email?: string }) => {
    if (currentUser.role !== 'super_admin') {
      addAuditLog('Unauthorized Staff Registration Blocked', 'auth', 'leader', `Ditolak: Leader/Staf ${currentUser.name} (${currentUser.role}) mencoba mendaftarkan akun Leader.`);
      toast.error('Akses Ditolak: Leader tidak dapat membuat akun staf selain Installer.', 'Otoritas Dibatasi');
      return { success: false, error: 'Akses Ditolak: Pendaftaran Leader hanya dapat dilakukan oleh Super Admin.' };
    }

    const cleanName = data.name.trim().replace(/\s+/g, ' ');
    const cleanUsername = data.username.trim().toLowerCase().replace(/\s+/g, '');
    if (!cleanName || !cleanUsername) {
      return { success: false, error: 'Nama lengkap dan username wajib diisi.' };
    }

    // Check uniqueness of both name and username across all registered users
    const isNameTaken = users.some(u => !u.isDeleted && u.name.trim().replace(/\s+/g, ' ').toLowerCase() === cleanName.toLowerCase());
    const isUsernameTaken = users.some(u => !u.isDeleted && u.username.trim().toLowerCase() === cleanUsername);

    if (isNameTaken || isUsernameTaken) {
      const err = 'AKUN SUDAH TERDAFTAR – Nama atau username sudah digunakan.';
      toast.error(err, 'Registrasi Ditolak');
      return { success: false, error: err };
    }

    const contractorInput = data.contractor.trim();
    if (!contractorInput) return { success: false, error: 'Nama kontraktor wajib diisi.' };

    // Match existing contractor or auto-create new contractor vendor
    let matchedContractor = contractors.find(
      c => c.name.toLowerCase().trim() === contractorInput.toLowerCase() ||
           c.code.toLowerCase().trim() === contractorInput.toLowerCase()
    );

    if (!matchedContractor) {
      const code = generateContractorCode(contractorInput);
      matchedContractor = {
        id: 'c-' + Date.now(),
        name: contractorInput,
        code,
        coverageAreas: data.area ? [data.area] : ['Jabodetabek'],
        leaderName: cleanName,
        phone: data.phone?.trim(),
        email: data.email?.trim() || `ops@${code.toLowerCase()}.morajaws.net`,
        active: true,
        createdAt: new Date().toISOString()
      };
      setContractors(prev => [...prev, matchedContractor!]);
      const createdContractorId = matchedContractor.id;
      void supabaseDb
        .createContractor(matchedContractor)
        .then(res => {
          if (!res.success) {
            throw new Error(res.error?.message || 'Gagal menyimpan kontraktor baru ke Supabase.');
          }
        })
        .catch(e => {
          console.warn('[Supabase] Error saving contractor:', e);
          setContractors(prev => prev.filter(c => c.id !== createdContractorId));
          setSyncStatus('ERROR');
          toast.error(e?.message || 'Gagal menyimpan kontraktor baru ke database.', 'Sinkronisasi Gagal');
        });
      addAuditLog(
        'Contractor Auto-Registered with Leader',
        'ui_config',
        matchedContractor.id,
        `Kontraktor ${matchedContractor.name} (${matchedContractor.code}) didaftarkan otomatis saat membuat akun Leader ${cleanName}`
      );
    } else {
      // Ensure area is added to contractor coverage if not already there
      if (data.area && !matchedContractor.coverageAreas.some(a => a.toLowerCase() === data.area.toLowerCase())) {
        const previousContractorObj = { ...matchedContractor };
        const updatedAreas = [...matchedContractor.coverageAreas, data.area];
        const updatedContractorObj = { ...matchedContractor, coverageAreas: updatedAreas, leaderName: matchedContractor.leaderName || cleanName };
        setContractors(prev =>
          prev.map(c => c.id === matchedContractor!.id ? updatedContractorObj : c)
        );
        void supabaseDb
          .updateContractor(matchedContractor.id, updatedContractorObj)
          .then(res => {
            if (!res.success) {
              throw new Error(res.error?.message || 'Gagal memperbarui area cakupan kontraktor di Supabase.');
            }
          })
          .catch(e => {
            console.warn('[Supabase] Error updating contractor:', e);
            setContractors(prev => prev.map(c => (c.id === previousContractorObj.id ? previousContractorObj : c)));
            setSyncStatus('ERROR');
            toast.error(e?.message || 'Gagal memperbarui area kontraktor ke database.', 'Sinkronisasi Gagal');
          });
      }
    }

    const newUser: User = {
      id: 'u-' + Date.now(),
      name: cleanName,
      username: cleanUsername,
      email: data.email?.trim() || `${cleanUsername}@${matchedContractor.code.toLowerCase()}.com`,
      phone: data.phone?.trim(),
      role: 'leader',
      contractor: matchedContractor.name,
      contractorId: matchedContractor.id,
      area: data.area,
      active: true,
      mustChangePassword: true,
      createdAt: new Date().toISOString()
    };

    setUsers(prev => [...prev, newUser]);
    void supabaseDb
      .createUser(newUser)
      .then(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Gagal menyimpan akun Leader ke Supabase.');
        }
      })
      .catch(e => {
        console.warn('[Supabase] Error saving leader user:', e);
        setUsers(prev => prev.filter(u => u.id !== newUser.id));
        setSyncStatus('ERROR');
        toast.error(e?.message || 'Gagal menyimpan akun Leader ke database.', 'Sinkronisasi Gagal');
      });

    // Update contractor's leader if empty
    setContractors(prev =>
      prev.map(c => (c.id === matchedContractor!.id && !c.leaderName ? { ...c, leaderId: newUser.id, leaderName: newUser.name } : c))
    );

    addAuditLog('Leader Account Registered', 'auth', newUser.id, `Super Admin registered Leader account: ${newUser.name} for ${matchedContractor.name}`);

    toast.success(`Akun Leader ${newUser.name} berhasil didaftarkan untuk ${matchedContractor.name}! Terbitkan token reset sekali pakai untuk aktivasi aman.`, 'Registrasi Sukses');
    return { success: true, user: newUser };
  };

  const registerInstallerAccount = async (data: {
    name: string;
    username: string;
    phone: string;
    email?: string;
    area?: string;
  }): Promise<{ success: boolean; user?: User; error?: string }> => {
    // Strict RBAC Separation: ONLY Leader may register new Installer accounts within their contractor & area scope
    if (currentUser.role !== 'leader') {
      const err =
        currentUser.role === 'super_admin'
          ? 'Akses Ditolak: Pendaftaran akun Installer baru dilakukan oleh Leader melalui modul Management Installer.'
          : 'Akses Ditolak: Hanya Leader yang berwenang mendaftarkan akun Installer baru.';
      addAuditLog(
        'Unauthorized Installer Registration Blocked',
        'auth',
        'installer',
        `Ditolak: ${currentUser.name} (${currentUser.role}) mencoba mendaftarkan akun Installer.`
      );
      toast.error(err, 'Akses Ditolak');
      return { success: false, error: err };
    }

    const cleanName = data.name.trim().replace(/\s+/g, ' ');
    const cleanUsername = data.username.trim().toLowerCase().replace(/\s+/g, '');
    const cleanEmail = data.email?.trim().toLowerCase() || '';
    const cleanPhone = data.phone.trim();
    if (!cleanName || !cleanUsername || !cleanPhone) {
      return { success: false, error: 'Nama lengkap, username login, dan nomor WhatsApp wajib diisi.' };
    }

    // Check uniqueness of name, username, and email across non-deleted users
    const isNameTaken = users.some(u => !u.isDeleted && u.name.trim().replace(/\s+/g, ' ').toLowerCase() === cleanName.toLowerCase());
    const isUsernameTaken = users.some(u => !u.isDeleted && u.username.trim().toLowerCase() === cleanUsername);
    const isEmailTaken = Boolean(
      cleanEmail && users.some(u => !u.isDeleted && (u.email || '').trim().toLowerCase() === cleanEmail)
    );

    if (isNameTaken || isUsernameTaken || isEmailTaken) {
      const err = 'AKUN SUDAH TERDAFTAR – Nama, username, atau email sudah digunakan.';
      toast.error(err, 'Registrasi Ditolak');
      return { success: false, error: err };
    }

    // Contractor and Area strictly locked to Leader's authorized scope
    const contractorObj = contractors.find(c =>
      isContractorScopeMatchClient(currentUser.contractorId, currentUser.contractor, c.id, c.name)
    );
    const contractorName = (currentUser.contractor || contractorObj?.name || '').trim();
    const contractorId = currentUser.contractorId || contractorObj?.id;
    const requestedArea = (data.area || '').trim();
    const leaderArea = (currentUser.area || '').trim();

    if (!contractorName) {
      const err = 'Scope kontraktor Leader belum ditetapkan. Hubungi Superadmin sebelum mendaftarkan Installer.';
      toast.error(err, 'Scope Tidak Lengkap');
      return { success: false, error: err };
    }

    if (requestedArea && leaderArea) {
      const rLow = requestedArea.toLowerCase();
      const lLow = leaderArea.toLowerCase();
      if (rLow !== lLow && !rLow.includes(lLow) && !lLow.includes(rLow)) {
        const err = `Area "${requestedArea}" berada di luar cakupan area Leader (${leaderArea}).`;
        toast.error(err, 'Scope Area Ditolak');
        return { success: false, error: err };
      }
    }

    const assignedArea = requestedArea || leaderArea || contractorObj?.coverageAreas[0] || '';
    if (!assignedArea) {
      const err = 'Area operasional Leader belum ditetapkan. Hubungi Superadmin sebelum mendaftarkan Installer.';
      toast.error(err, 'Area Wajib Ditetapkan');
      return { success: false, error: err };
    }

    const newUser: User = {
      id: 'u-' + Date.now(),
      name: cleanName,
      username: cleanUsername,
      email: cleanEmail || `${cleanUsername}@installer.morajaws.net`,
      phone: cleanPhone,
      role: 'installer',
      contractor: contractorName,
      contractorId,
      area: assignedArea,
      active: true,
      mustChangePassword: true,
      createdAt: new Date().toISOString()
    };

    setUsers(prev => [...prev, newUser]);
    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.createUser(newUser);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menyimpan akun Installer ke Supabase.');
      }
      const persistedUser = res.data ? { ...newUser, ...res.data } : newUser;
      setUsers(prev => prev.map(u => (u.id === newUser.id ? persistedUser : u)));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Installer Account Registered', 'auth', persistedUser.id, `Leader ${currentUser.name} registered Installer: ${persistedUser.name} under ${contractorName} (${assignedArea})`);
      toast.success('BERHASIL – Akun Installer berhasil dibuat dan tersimpan ke Supabase PostgreSQL.', 'Registrasi Sukses');
      return { success: true, user: persistedUser };
    } catch (e: any) {
      console.warn('[Supabase] Error saving installer user:', e);
      setUsers(prev => prev.filter(u => u.id !== newUser.id));
      setSyncStatus('ERROR');
      const msg = e?.message || 'Gagal menyimpan akun Installer ke database.';
      toast.error(msg, 'Sinkronisasi Gagal');
      return { success: false, error: msg };
    }
  };

  const toggleUserStatus = (userId: string): { success: boolean; error?: string } => {
    if (currentUser.role !== 'super_admin') {
      toast.error('Akses Ditolak: Hanya Super Admin yang berwenang mengubah status aktif akun pengguna.', 'Akses Ditolak');
      return { success: false, error: 'Akses Ditolak: Hanya Super Admin yang berwenang mengubah status aktif akun pengguna.' };
    }
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) {
      return { success: false, error: 'Akun pengguna tidak ditemukan.' };
    }
    const previousActive = Boolean(targetUser.active);
    const nextActive = !previousActive;
    void supabaseDb
      .updateUser(targetUser.id, { active: nextActive })
      .then(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Gagal mengubah status akun di Supabase.');
        }
      })
      .catch(e => {
        console.warn('[Supabase] Error toggling user status:', e);
        setUsers(prev => prev.map(u => (u.id === targetUser.id ? { ...u, active: previousActive } : u)));
        setSyncStatus('ERROR');
        toast.error(e?.message || 'Gagal memperbarui status akun di database.', 'Sinkronisasi Gagal');
      });
    setUsers(prev =>
      prev.map(u => {
        if (u.id !== userId) return u;
        addAuditLog('User Status Changed', 'auth', u.id, `Status akun ${u.name} diubah menjadi ${nextActive ? 'Aktif' : 'Nonaktif'}`);
        toast.info(`Status akun ${u.name} diubah menjadi ${nextActive ? 'Aktif' : 'Nonaktif'}.`, 'Status Akun Diubah');
        return { ...u, active: nextActive };
      })
    );

    return { success: true };
  };

  const resetUserPassword = (userId: string): { success: boolean; newPassword?: string; error?: string } => {
    if (currentUser.role !== 'super_admin') {
      toast.error('Akses Ditolak: Hanya Super Admin yang berwenang mereset kata sandi akun pengguna.', 'Akses Ditolak');
      return { success: false, error: 'Akses Ditolak: Hanya Super Admin yang berwenang mereset kata sandi akun pengguna.' };
    }
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) {
      return { success: false, error: 'Akun pengguna tidak ditemukan.' };
    }
    const previousMustChange = Boolean(targetUser.mustChangePassword);
    void supabaseDb
      .resetUserPassword(targetUser.id)
      .then(res => {
        if (!res.success) {
          throw new Error(res.error?.message || 'Gagal mereset kata sandi pengguna di Supabase.');
        }
      })
      .catch(e => {
        console.warn('[Supabase] Error resetting user password:', e);
        setUsers(prev => prev.map(u => (u.id === targetUser.id ? { ...u, mustChangePassword: previousMustChange } : u)));
        setSyncStatus('ERROR');
        toast.error(e?.message || 'Gagal mencabut sesi / reset sandi pengguna di database.', 'Sinkronisasi Gagal');
      });
    setUsers(prev =>
      prev.map(u => {
        if (u.id !== userId) return u;
        addAuditLog('Password Reset', 'auth', u.id, `Sesi akun ${u.name} dicabut & akun diwajibkan reset kata sandi kuat (tanpa sandi default)`);
        toast.success(`Sesi akun ${u.name} dicabut. Terbitkan token reset sekali pakai agar pengguna dapat mengatur sandi baru yang kuat.`, 'Reset Sandi Aman');
        return { ...u, mustChangePassword: true };
      })
    );

    return { success: true };
  };

  // Master Contractors & Coverage Areas (Strict Super Admin DB-First)
  const addContractor = async (
    data: Omit<Contractor, 'id' | 'createdAt'>
  ): Promise<{ success: boolean; contractor?: Contractor; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Master Kontraktor');
    if (authErr) return { success: false, error: authErr };
    const newContractor: Contractor = {
      ...data,
      id: 'c-' + Date.now(),
      createdAt: new Date().toISOString()
    };
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.createContractor(newContractor);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menyimpan kontraktor ke database.');
      }
      const saved = normalizeContractor(res.data || newContractor);
      setContractors(prev => deduplicateContractors([...prev, saved]));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Contractor Added', 'global_config', saved.id, `Added contractor vendor: ${saved.name}`);
      toast.success(`Mitra kontraktor "${saved.name}" berhasil disimpan ke database.`, 'Kontraktor Ditambahkan');
      return { success: true, contractor: saved };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan kontraktor ke database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  const updateContractor = async (
    id: string,
    updates: Partial<Contractor>
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Master Kontraktor');
    if (authErr) return { success: false, error: authErr };
    const existing = contractors.find(c => c.id === id);
    if (!existing) return { success: false, error: 'Kontraktor tidak ditemukan.' };
    const updatedPayload = { ...existing, ...updates };
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.updateContractor(id, updatedPayload);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal memperbarui kontraktor di database.');
      }
      const saved = normalizeContractor(res.data || updatedPayload);
      setContractors(prev => prev.map(c => (c.id === id ? saved : c)));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Contractor Updated', 'global_config', id, `Updated contractor: ${saved.name}`);
      toast.success(`Data kontraktor "${saved.name}" diperbarui di database.`, 'Kontraktor Diperbarui');
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal memperbarui kontraktor di database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  const deleteContractor = async (contractorId: string): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Master Kontraktor');
    if (authErr) return { success: false, error: authErr };
    const target = contractors.find(c => c.id === contractorId);
    if (!target) return { success: false, error: 'Kontraktor tidak ditemukan.' };

    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.deleteContractor(contractorId);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menghapus kontraktor');
      }
      setContractors(prev => prev.filter(c => c.id !== contractorId));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Contractor Deleted', 'global_config', contractorId, `Super Admin ${currentUser.name} menghapus kontraktor ${target.name}`);
      toast.warning(`Kontraktor ${target.name} berhasil dihapus dari Supabase PostgreSQL.`, 'Kontraktor Dihapus');
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghapus kontraktor di database.';
      setSyncStatus('ERROR');
      toast.error('Gagal menghapus kontraktor di Supabase PostgreSQL: ' + msg, 'Gagal Menghapus');
      return { success: false, error: msg };
    }
  };

  const autoRegisterContractors = (
    contractorsToRegister: Contractor[],
    newCoverageAreasList: CoverageArea[] = []
  ): { addedCount: number; updatedCount: number } => {
    let addedCount = 0;
    let updatedCount = 0;

    setContractors(prev => {
      let updated = [...prev];
      contractorsToRegister.forEach(incoming => {
        if (!incoming || !incoming.name) return;
        const incomingId = (incoming.id || '').trim();
        const incomingName = incoming.name.trim().toLowerCase();
        const incomingCode = (incoming.code || '').trim().toLowerCase();

        const existingIdx = updated.findIndex(
          c => (incomingId && c.id === incomingId) ||
               c.name.trim().toLowerCase() === incomingName ||
               (incomingCode && c.code && c.code.trim().toLowerCase() === incomingCode)
        );
        if (existingIdx >= 0) {
          const ex = updated[existingIdx];
          const combinedAreas = Array.from(new Set([...(ex.coverageAreas || []), ...(incoming.coverageAreas || [])]));
          const merged = {
            ...ex,
            coverageAreas: combinedAreas,
            leaderName: ex.leaderName || incoming.leaderName,
            phone: ex.phone || incoming.phone
          };
          updated[existingIdx] = merged;
          if (currentUser.role === 'super_admin') {
            supabaseDb.updateContractor(merged.id, merged).catch(() => {});
          }
          updatedCount++;
        } else {
          updated.push(incoming);
          if (currentUser.role === 'super_admin') {
            supabaseDb.createContractor(incoming).catch(() => {});
          }
          addedCount++;
        }
      });
      return deduplicateContractors(updated);
    });

    if (newCoverageAreasList.length > 0) {
      setCoverageAreas(prev => {
        const merged = [...prev];
        newCoverageAreasList.forEach(na => {
          if (!merged.some(a => a.name.toLowerCase().trim() === na.name.toLowerCase().trim())) {
            merged.push(na);
            if (currentUser.role === 'super_admin') {
              supabaseDb.createCoverageArea(na).catch(() => {});
            }
          }
        });
        return merged;
      });
    }

    addAuditLog(
      'Contractors Registered/Enrolled',
      'ui_config',
      'contractors_batch',
      `${addedCount} kontraktor baru terdaftar, ${updatedCount} kontraktor diperbarui dari import/converter`
    );

    return { addedCount, updatedCount };
  };

  const addCoverageArea = async (
    data: Omit<CoverageArea, 'id'>
  ): Promise<{ success: boolean; area?: CoverageArea; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Master Coverage Area');
    if (authErr) return { success: false, error: authErr };
    const newArea: CoverageArea = {
      ...data,
      id: 'area-' + Date.now()
    };
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.createCoverageArea(newArea);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menyimpan coverage area ke database.');
      }
      const saved = (res.data || newArea) as CoverageArea;
      setCoverageAreas(prev => [...prev, saved]);
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Coverage Area Added', 'global_config', saved.id, `Added coverage area: ${saved.name}`);
      toast.success(`Area coverage "${saved.name}" berhasil disimpan ke database.`, 'Area Ditambahkan');
      return { success: true, area: saved };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan coverage area ke database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  const updateCoverageArea = async (
    id: string,
    updates: Partial<CoverageArea>
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Master Coverage Area');
    if (authErr) return { success: false, error: authErr };
    const existing = coverageAreas.find(a => a.id === id);
    if (!existing) return { success: false, error: 'Area coverage tidak ditemukan.' };
    const updatedPayload = { ...existing, ...updates };
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.updateCoverageArea(id, updatedPayload);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal memperbarui area coverage di database.');
      }
      const saved = (res.data || updatedPayload) as CoverageArea;
      setCoverageAreas(prev => prev.map(a => (a.id === id ? saved : a)));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Coverage Area Updated', 'global_config', id, `Updated coverage area: ${saved.name}`);
      toast.success(`Area coverage "${saved.name}" diperbarui di database.`, 'Area Diperbarui');
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal memperbarui area coverage di database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal Menyimpan ke Database');
      return { success: false, error: msg };
    }
  };

  const deleteCoverageArea = async (areaId: string): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Master Coverage Area');
    if (authErr) return { success: false, error: authErr };
    const target = coverageAreas.find(a => a.id === areaId);
    if (!target) return { success: false, error: 'Area coverage tidak ditemukan.' };

    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.deleteCoverageArea(areaId);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menghapus area coverage');
      }
      setCoverageAreas(prev => prev.filter(a => a.id !== areaId));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Coverage Area Deleted', 'global_config', areaId, `Super Admin ${currentUser.name} menghapus area ${target.name}`);
      toast.warning(`Area coverage ${target.name} berhasil dihapus dari Supabase PostgreSQL.`, 'Area Dihapus');
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghapus area coverage di database.';
      setSyncStatus('ERROR');
      toast.error('Gagal menghapus area coverage di Supabase PostgreSQL: ' + msg, 'Gagal Menghapus');
      return { success: false, error: msg };
    }
  };

  // Root Cause Management (DB-First Global Config)
  const updateRootCauseCategories = async (
    categories: RootCauseCategory[],
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const result = await saveAppConfigDbFirst(
      'root_cause_categories',
      { categories, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'root_cause_categories',
        description: `Wi-Fi Root Cause taxonomy diperbarui (${categories.length} kategori)`,
        forceOverwrite: options.forceOverwrite,
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.categories || categories;
          setRootCauseCategories(list);
        },
        retryFactory: () => updateRootCauseCategories(categories, { forceOverwrite: true })
      }
    );
    if (result.success) {
      toast.success('Katalog Root Cause berhasil disimpan ke database.', 'Root Cause Diperbarui');
    }
    return result;
  };

  // Technical Report Submission
  const saveTechnicalReport = async (
    ticketId: string,
    reportData: Omit<TechnicalReport, 'id' | 'ticketId' | 'submittedAt' | 'submittedBy'>
  ): Promise<{ success: boolean; error?: string; code?: string }> => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };

    // Installer MUST record live Camera + GPS Check-In before saving report
    if (currentUser.role === 'installer' && !ticket.checkInAt) {
      const msg = 'Anda wajib melakukan Check-In (Live Camera + GPS) terlebih dahulu sebelum menyimpan laporan.';
      toast.error(msg, 'Check-In Diperlukan');
      return { success: false, code: 'CHECK_IN_REQUIRED', error: msg };
    }

    const now = new Date().toISOString();
    const report: TechnicalReport = {
      ...reportData,
      id: 'rep-' + Date.now(),
      ticketId,
      submittedBy: currentUser.name,
      submittedAt: now
    };

    // Requirement 3.B: Auto check-out on valid technical report save
    let checkOutAtVal: string | undefined = ticket.checkOutAt;
    let workDurationMinVal: number | undefined = ticket.workDurationMinutes;
    let workDurationStrVal: string | undefined = ticket.workDurationFormatted;
    let workSessionStatusVal = ticket.workSessionStatus || (ticket.checkInAt ? 'Sedang Dikerjakan' : 'Belum Check-in');
    let updatedSessions = Array.isArray(ticket.workSessions) ? [...ticket.workSessions] : [];

    if (ticket.checkInAt && (!ticket.checkOutAt || ticket.workSessionStatus === 'Sedang Dikerjakan')) {
      checkOutAtVal = now;
      workSessionStatusVal = 'Selesai';
      const mins = calculateDurationMinutes(ticket.checkInAt, now);
      workDurationMinVal = mins;
      workDurationStrVal = formatWorkDuration(mins);

      if (updatedSessions.length > 0) {
        const last = updatedSessions[updatedSessions.length - 1];
        if (last && (last.status === 'Sedang Dikerjakan' || !last.checkOutAt)) {
          last.checkOutAt = now;
          last.status = 'Selesai';
          last.durationMinutes = mins;
          last.durationFormatted = workDurationStrVal;
        }
      } else {
        updatedSessions.push({
          sessionId: 'ws_' + Date.now(),
          checkInAt: ticket.checkInAt,
          checkOutAt: now,
          durationMinutes: mins,
          durationFormatted: workDurationStrVal,
          status: 'Selesai'
        });
      }
    }

    const prevTicketSnapshot = ticket;
    const nextInstallerStatus: TicketStatusWOInstaller = reportData.workResult === 'Tidak Berhasil'
      ? 'Failed / Cancelled'
      : reportData.workResult === 'Pekerjaan Tertunda'
      ? 'Pending Technical'
      : 'Completed';

    const updatedWithReport: Ticket = {
      ...ticket,
      technicalReport: report,
      statusWOInstaller: nextInstallerStatus,
      statusWOAgent: 'In Progress',
      approvalStatus: 'BUTUH APPROVAL',
      checkOutAt: checkOutAtVal,
      workDurationMinutes: workDurationMinVal,
      workDurationFormatted: workDurationStrVal,
      workSessionStatus: workSessionStatusVal,
      workSessions: updatedSessions,
      _offlineSyncStatus: !isOnline ? 'pending' : 'synced',
      _offlineLastModified: now,
      updatedAt: now,
      updatedBy: currentUser.name
    };

    setTickets(prev => prev.map(t => (t.id === ticketId ? updatedWithReport : t)));

    const activity: TicketActivity = {
      id: 'act-' + Date.now(),
      ticketId,
      woNumber: ticket.woNumber,
      action: 'Laporan Pekerjaan Teknisi Diserahkan',
      description: `Hasil: ${report.workResult}${report.rootCause ? ` | Catatan: ${report.rootCause}` : ''}${checkOutAtVal ? ` | Check-out: ${formatJakartaTimestamp(checkOutAtVal)} (Durasi: ${workDurationStrVal})` : ''}`,
      performedBy: currentUser.name,
      userRole: currentUser.role,
      timestamp: now
    };
    setTicketActivities(prev => [activity, ...prev]);

    addAuditLog('Technical Report Submitted', 'ticket', ticketId, `Installer ${currentUser.name} submitted technical report for WO ${ticket.woNumber} (${report.workResult})`);

    if (!isOnline) {
      enqueueChange({
        entity: 'technical_report',
        entityId: ticketId,
        action: 'REPORT',
        summary: `Laporan Teknis WO ${ticket.woNumber} (${report.workResult})`,
        payload: { ticketId, report },
        baseUpdatedAt: ticket.updatedAt,
        user: { id: currentUser.id, name: currentUser.name, role: currentUser.role }
      }).catch(e => console.warn('Offline report enqueue error', e));
      toast.warning(`Laporan teknis WO ${ticket.woNumber} tersimpan offline di antrean lokal.`, 'Laporan Offline');
      return { success: true };
    }

    // Persist report authoritatively to Supabase PostgreSQL (await confirmation before success feedback)
    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.updateWorkOrder(ticketId, updatedWithReport);
      if (!res.success) {
        const errMsg = res.error?.message || 'Error';
        setTickets(prev => prev.map(t => (t.id === ticketId ? prevTicketSnapshot : t)));
        setSyncStatus('ERROR');
        toast.error('Gagal menyimpan laporan teknis ke Supabase PostgreSQL: ' + errMsg, 'Penyimpanan Gagal');
        return { success: false, error: errMsg };
      }
      if (res.data && res.data.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...res.data } : t)));
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      toast.success(`Laporan teknis lapangan untuk WO ${ticket.woNumber} berhasil disimpan (BUTUH APPROVAL).`, 'Laporan Teknis Tersimpan');
      return { success: true };
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      setTickets(prev => prev.map(t => (t.id === ticketId ? prevTicketSnapshot : t)));
      setSyncStatus('ERROR');
      toast.error('Gagal menyimpan laporan teknis ke Supabase PostgreSQL: ' + errMsg, 'Penyimpanan Gagal');
      return { success: false, error: errMsg };
    }
  };

  const isInstallerMatch = (ticketInstaller: string | undefined, installerName: string): boolean => {
    if (!ticketInstaller || !installerName) return false;
    const tInst = String(ticketInstaller).toLowerCase().trim();
    const effInst = String(installerName).toLowerCase().trim();
    if (!tInst || !effInst) return false;
    if (tInst === effInst) return true;
    if (tInst.includes(effInst) || effInst.includes(tInst)) return true;
    const cleanEff = effInst.replace(/\(.*?\)/g, '').trim();
    if (cleanEff && (tInst.includes(cleanEff) || cleanEff.includes(tInst))) return true;
    return false;
  };

  const startWorkOnTicket = async (
    ticketId: string
  ): Promise<{ success: boolean; error?: string; ticket?: Ticket }> => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };

    // 1. Ownership validation for field technician
    if (currentUser.role === 'installer') {
      const myId = currentUser.id || '';
      const myUsername = (currentUser.username || '').toLowerCase().trim();
      const myName = (currentUser.name || '').toLowerCase().trim();
      const tInst = (ticket.installerName || '').toLowerCase().trim();

      const isMine =
        (myId && (ticket.assignedTo === myId || ticket.installerId === myId || ticket.assignedToUid === myId)) ||
        (myUsername && ticket.assignedTo?.toLowerCase() === myUsername) ||
        (myName && (tInst === myName || isInstallerMatch(ticket.installerName, myName)));

      if (!isMine) {
        return {
          success: false,
          error: 'Akses Ditolak: Anda hanya berwenang memulai pengerjaan untuk tiket yang ditugaskan kepada Anda.'
        };
      }
    }

    // 2. Check current status: if already in progress or completed, do not regress status, just open it
    const alreadyStarted =
      ticket.workStartedAt ||
      ticket.statusWOInstaller === 'On Site' ||
      ticket.statusWOInstaller === 'En Route' ||
      ticket.statusWOInstaller === 'Completed' ||
      ticket.statusWOInstaller === 'Installed' ||
      ticket.approvalStatus === 'BUTUH APPROVAL' ||
      ticket.approvalStatus === 'APPROVED';

    if (alreadyStarted) {
      return { success: true, ticket };
    }

    // 3. Mark ticket as In Progress / On Site
    const now = new Date().toISOString();
    const workStartUpdates: Partial<Ticket> = {
      statusWOInstaller: 'On Site',
      statusWOAgent: isTicketClosed(ticket) || ticket.statusWOAgent === 'Resolved' ? ticket.statusWOAgent : 'In Progress',
      workStartedAt: now,
      workStartedBy: currentUser.name,
      workStartedById: currentUser.id,
      _offlineSyncStatus: !isOnline ? 'pending' : 'synced',
      _offlineLastModified: now,
      updatedAt: now,
      updatedBy: currentUser.name
    };
    const updatedTicket: Ticket = {
      ...ticket,
      ...workStartUpdates
    };

    setTickets(prev => prev.map(t => (t.id === ticketId ? updatedTicket : t)));

    const activity: TicketActivity = {
      id: 'act-' + Date.now(),
      ticketId,
      woNumber: ticket.woNumber,
      action: 'Mulai Pengerjaan',
      description: `Teknisi ${currentUser.name} mulai mengerjakan Work Order di lokasi`,
      performedBy: currentUser.name,
      userRole: currentUser.role,
      timestamp: now
    };
    setTicketActivities(prev => [activity, ...prev]);

    addAuditLog(
      'Work Started',
      'ticket',
      ticketId,
      `Teknisi ${currentUser.name} memulai pengerjaan untuk WO ${ticket.woNumber}`
    );

    if (!isOnline) {
      enqueueChange({
        entity: 'ticket',
        entityId: ticketId,
        action: 'STATUS_CHANGE',
        summary: `Mulai Kerjakan WO ${ticket.woNumber}`,
        payload: { ticketId, updates: workStartUpdates },
        baseUpdatedAt: ticket.updatedAt,
        user: { id: currentUser.id, name: currentUser.name, role: currentUser.role }
      }).catch(e => console.warn('Offline startWork enqueue error', e));
      await saveTicketsOffline([updatedTicket]).catch(() => {});
      return { success: true, ticket: updatedTicket };
    }

    // Persist partial workStart update to Supabase PostgreSQL
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.updateWorkOrder(updatedTicket.id, workStartUpdates);
      if (!res.success) {
        // Rollback optimistic state
        setTickets(prev => prev.map(t => (t.id === ticketId ? ticket : t)));
        setSyncStatus('ERROR');
        return {
          success: false,
          error: res.error?.message || 'Gagal menyimpan status Mulai Kerjakan ke server.'
        };
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      const syncedTicket = res.data ? { ...updatedTicket, ...res.data } : updatedTicket;
      setTickets(prev => prev.map(t => (t.id === ticketId ? syncedTicket : t)));
      return { success: true, ticket: syncedTicket };
    } catch (err: any) {
      setTickets(prev => prev.map(t => (t.id === ticketId ? ticket : t)));
      setSyncStatus('ERROR');
      return {
        success: false,
        error: err?.message || 'Koneksi ke server gagal saat memulai pengerjaan.'
      };
    }
  };

  const saveProgressReport = async (
    ticketId: string,
    data: {
      reportStatus: string;
      reasonReport: string;
      rootCause?: string;
      remarksReport: string;
      reportStatusId?: string;
      reportStatusLabel?: string;
      reasonReportId?: string;
      reasonReportLabel?: string;
      rootcauseId?: string;
      rootcauseLabel?: string;
      idempotencyKey?: string;
      technicalTelemetry?: {
        opticalPowerDbm?: string;
        fatRedamanDbm?: string;
        ontSerialNumber?: string;
        dropcoreLength?: string;
        fatPort?: string;
        usedMaterials?: string;
        photos?: string[];
        photoSlots?: import('../types/index.ts').TechnicalPhotoSlot[];
        customerSignatureUrl?: string;
        customerConsentConfirmed?: boolean;
      };
    }
  ): Promise<{
    success: boolean;
    error?: string;
    code?: string;
    errorTitle?: string;
    failureReason?: string;
    report?: ProgressReportEntry;
  }> => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };

    if (progressReportInFlightRef.current.has(ticketId)) {
      return {
        success: false,
        code: 'IN_FLIGHT',
        error: 'Pengiriman laporan Check-Out sedang diproses. Mohon tunggu...'
      };
    }
    progressReportInFlightRef.current.add(ticketId);

    try {
    // 1. Strict Installer Assignment Verification & Check-in Requirement (App Flow 5)
    if (currentUser.role === 'installer') {
      const myId = currentUser.id || '';
      const myUsername = (currentUser.username || '').toLowerCase().trim();
      const myName = (currentUser.name || '').toLowerCase().trim();
      const tInst = (ticket.installerName || '').toLowerCase().trim();

      const isMine =
        (myId && (ticket.assignedTo === myId || ticket.installerId === myId || ticket.assignedToUid === myId)) ||
        (myUsername && ticket.assignedTo?.toLowerCase() === myUsername) ||
        (myName && (tInst === myName || isInstallerMatch(ticket.installerName, myName)));

      if (!isMine) {
        return {
          success: false,
          error: 'Akses Ditolak: Anda hanya berwenang menyimpan laporan untuk tiket yang di-assign kepada Anda.'
        };
      }

      if (!ticket.checkInAt) {
        const msg = 'Anda wajib melakukan Check-In (Live Camera + GPS) terlebih dahulu sebelum menyimpan laporan.';
        toast.error(msg, 'Check-In Diperlukan');
        return {
          success: false,
          code: 'CHECK_IN_REQUIRED',
          error: msg
        };
      }
      // Completed requires 3 mandatory slots; Unsuccess (Pending/Reschedule/Cancel) requires >= 4 valid slots incl. 3 mandatory
      const candidateSlots = Array.isArray(data.technicalTelemetry?.photoSlots)
        ? data.technicalTelemetry!.photoSlots!
        : (Array.isArray(ticket.technicalReport?.photoSlots) ? ticket.technicalReport!.photoSlots! : []);
      const evidenceReq = evaluateReportPhotoEvidenceRequirement(candidateSlots, data.reportStatus);
      if (!evidenceReq.isReady) {
        const msg = evidenceReq.errorMessage || buildPhotoEvidenceIncompleteErrorMessage(evidenceReq.evaluation);
        return {
          success: false,
          code: 'PHOTO_EVIDENCE_INCOMPLETE',
          errorTitle: evidenceReq.errorTitle,
          failureReason: evidenceReq.failureReason,
          error: msg
        };
      }
    }

    // 2. Validate mandatory fields (2-Tier Hierarchy: Level 1 Status WO -> Level 2 Reason WO)
    if (!data.reportStatus?.trim()) {
      return { success: false, error: 'Status WO (Level 1) wajib dipilih.' };
    }
    if (!data.reasonReport?.trim()) {
      return { success: false, error: 'Reason WO (Level 2) wajib dipilih.' };
    }

    // 3. Strict 2-Tier Hierarchical Droplist Validation against Supabase app_settings/hierarchical_droplists
    let matchedStatus: HierarchicalStatus | undefined;
    let matchedReason: HierarchicalReason | undefined;

    if (hierarchicalStatuses && hierarchicalStatuses.length > 0) {
      const normStatus = data.reportStatus.trim().toLowerCase();
      matchedStatus = hierarchicalStatuses.find(
        s => s.id === data.reportStatusId || s.name.trim().toLowerCase() === normStatus || (s.code && s.code.trim().toLowerCase() === normStatus)
      );

      if (!matchedStatus) {
        return {
          success: false,
          error: `Validasi Gagal: Status WO "${data.reportStatus}" tidak terdaftar dalam konfigurasi Setting Droplist.`
        };
      }

      const isStatusActive = matchedStatus.active !== false && (matchedStatus as any).isActive !== false;
      if (!isStatusActive) {
        return {
          success: false,
          error: `Validasi Gagal: Status WO "${matchedStatus.name}" telah dinonaktifkan oleh Admin untuk transaksi laporan baru.`
        };
      }

      // Level 2 Reason Validation (Must strictly be child of matchedStatus)
      const normReason = data.reasonReport.trim().toLowerCase();
      matchedReason = (matchedStatus.reasons || []).find(
        r => r.id === data.reasonReportId || r.name.trim().toLowerCase() === normReason
      );

      if (!matchedReason) {
        return {
          success: false,
          error: `Validasi Gagal: Reason WO "${data.reasonReport}" bukan merupakan pilihan turunan (child) yang sah dari Status "${matchedStatus.name}".`
        };
      }

      const isReasonActive = matchedReason.active !== false && (matchedReason as any).isActive !== false;
      if (!isReasonActive) {
        return {
          success: false,
          error: `Validasi Gagal: Reason WO "${matchedReason.name}" telah dinonaktifkan oleh Admin untuk transaksi laporan baru.`
        };
      }
    }

    const finalStatusName = matchedStatus ? matchedStatus.name : data.reportStatus.trim();
    const finalStatusId = matchedStatus ? matchedStatus.id : (data.reportStatusId || 'hs-' + finalStatusName.toLowerCase());
    const finalReasonName = matchedReason ? matchedReason.name : data.reasonReport.trim();
    const finalReasonId = matchedReason ? matchedReason.id : (data.reasonReportId || 'hr-' + finalReasonName.toLowerCase());
    const finalRemarks = (data.remarksReport || '').trim() || finalReasonName;

    const now = new Date().toISOString();
    const entry: ProgressReportEntry = {
      id: 'prog-' + Date.now(),
      ticketId,
      timestamp: now,
      submittedBy: currentUser.name,
      userRole: currentUser.role,
      reportStatus: finalStatusName,
      reportStatusId: finalStatusId,
      reportStatusLabel: finalStatusName,
      reasonReport: finalReasonName,
      reasonReportId: finalReasonId,
      reasonReportLabel: finalReasonName,
      remarksReport: finalRemarks,
      installerName: ticket.installerName,
      appointmentDate: ticket.appointmentDate || '',
      slotTime: ticket.slotTime,
      approvalStatus: 'BUTUH APPROVAL'
    };

    const tel = data.technicalTelemetry;
    const telPhotos = tel?.photos?.filter(Boolean) || tel?.photoSlots?.map(s => s.url).filter(Boolean) || ticket.technicalReport?.photos;
    const techReport: TechnicalReport = {
      ...(ticket.technicalReport || {}),
      id: ticket.technicalReport?.id || ('rep-' + Date.now()),
      ticketId,
      mainCategory: finalStatusName,
      workResult: finalReasonName,
      technicalDescription: finalRemarks,
      correctiveAction: finalReasonName,
      opticalPowerDbm: tel?.opticalPowerDbm || ticket.technicalReport?.opticalPowerDbm,
      opticalPowerRx: tel?.opticalPowerDbm || ticket.technicalReport?.opticalPowerRx,
      fatRedamanDbm: tel?.fatRedamanDbm || ticket.technicalReport?.fatRedamanDbm,
      deviceSerialNumber: tel?.ontSerialNumber || ticket.technicalReport?.deviceSerialNumber,
      dropcoreLength: tel?.dropcoreLength || ticket.technicalReport?.dropcoreLength,
      fatPort: tel?.fatPort || ticket.technicalReport?.fatPort,
      usedMaterials: tel?.usedMaterials || ticket.technicalReport?.usedMaterials,
      photos: telPhotos,
      photoSlots: tel?.photoSlots || ticket.technicalReport?.photoSlots,
      photoAfterUrl: telPhotos && telPhotos.length > 0 ? telPhotos[0] : ticket.technicalReport?.photoAfterUrl,
      customerSignatureUrl: tel?.customerSignatureUrl || ticket.customerSignatureUrl,
      customerConsentConfirmed: tel?.customerConsentConfirmed ?? ticket.technicalReport?.customerConsentConfirmed,
      submittedBy: currentUser.name,
      submittedAt: now,
      updatedAt: now
    };

    const nextInstallerStatus = (matchedStatus?.code || finalStatusName) as TicketStatusWOInstaller;

    // Requirement 3.B: Auto check-out on valid report save
    let checkOutAtVal: string | undefined = ticket.checkOutAt;
    let workDurationMinVal: number | undefined = ticket.workDurationMinutes;
    let workDurationStrVal: string | undefined = ticket.workDurationFormatted;
    let workSessionStatusVal = ticket.workSessionStatus || (ticket.checkInAt ? 'Sedang Dikerjakan' : 'Belum Check-in');
    let updatedSessions = Array.isArray(ticket.workSessions) ? [...ticket.workSessions] : [];

    if (ticket.checkInAt && (!ticket.checkOutAt || ticket.workSessionStatus === 'Sedang Dikerjakan')) {
      checkOutAtVal = now;
      workSessionStatusVal = 'Selesai';
      const mins = calculateDurationMinutes(ticket.checkInAt, now);
      workDurationMinVal = mins;
      workDurationStrVal = formatWorkDuration(mins);

      if (updatedSessions.length > 0) {
        const last = updatedSessions[updatedSessions.length - 1];
        if (last && (last.status === 'Sedang Dikerjakan' || !last.checkOutAt)) {
          last.checkOutAt = now;
          last.status = 'Selesai';
          last.durationMinutes = mins;
          last.durationFormatted = workDurationStrVal;
        }
      } else {
        updatedSessions.push({
          sessionId: 'ws_' + Date.now(),
          checkInAt: ticket.checkInAt,
          checkOutAt: now,
          durationMinutes: mins,
          durationFormatted: workDurationStrVal,
          status: 'Selesai'
        });
      }
    }

    const progressUpdateFields: Partial<Ticket> = {
      progressReports: [entry, ...(ticket.progressReports || [])],
      statusWOInstaller: nextInstallerStatus,
      // Status proses WO agent tetap In Progress (menunggu approval resmi dari Dispatch)
      statusWOAgent: 'In Progress',
      approvalStatus: 'BUTUH APPROVAL',
      reportStatusId: finalStatusId,
      reportStatusLabel: finalStatusName,
      reasonReportId: finalReasonId,
      reasonReportLabel: finalReasonName,
      remarksWOInstaller: finalRemarks,
      technicalReport: techReport,
      ...(tel?.opticalPowerDbm ? { rosetRedamanDbm: tel.opticalPowerDbm } : {}),
      ...(tel?.fatRedamanDbm ? { fatRedamanDbm: tel.fatRedamanDbm } : {}),
      ...(tel?.ontSerialNumber ? { ontSerialNumber: tel.ontSerialNumber } : {}),
      ...(tel?.dropcoreLength ? { dropcoreLength: tel.dropcoreLength } : {}),
      ...(tel?.fatPort ? { fatPort: tel.fatPort } : {}),
      ...(telPhotos ? { photoEvidenceCount: telPhotos.length } : {}),
      ...(tel?.customerSignatureUrl ? { customerSignatureUrl: tel.customerSignatureUrl } : {}),
      checkOutAt: checkOutAtVal,
      workDurationMinutes: workDurationMinVal,
      workDurationFormatted: workDurationStrVal,
      workSessionStatus: workSessionStatusVal,
      workSessions: updatedSessions,
      _offlineSyncStatus: !isOnline ? 'pending' : 'synced',
      _offlineLastModified: now,
      updatedAt: now,
      updatedBy: currentUser.name
    };

    const updatedWithProgress: Ticket = {
      ...ticket,
      ...progressUpdateFields
    };

    setTickets(prev =>
      prev.map(t => (t.id === ticketId ? updatedWithProgress : t))
    );

    const activity: TicketActivity = {
      id: 'act-' + Date.now(),
      ticketId,
      woNumber: ticket.woNumber,
      action: `Progress Report: ${finalStatusName}`,
      description: `Reason: ${finalReasonName} | Remarks: ${finalRemarks}`,
      performedBy: currentUser.name,
      userRole: currentUser.role,
      timestamp: now
    };
    setTicketActivities(prev => [activity, ...prev]);

    addAuditLog(
      'Progress Report Saved',
      'ticket',
      ticketId,
      `Teknisi ${currentUser.name} melaporkan status ${finalStatusName} untuk WO ${ticket.woNumber} (Reason: ${finalReasonName})`
    );

    if (!isOnline) {
      const offlineIdempotencyKey = ensureMutationIdempotencyKey({
        explicitKey: data.idempotencyKey,
        action: 'REPORT',
        entityId: ticketId,
        actorId: currentUser.id,
        createdAt: now
      });
      enqueueChange({
        entity: 'technical_report',
        entityId: ticketId,
        action: 'REPORT',
        summary: `Progress Report WO ${ticket.woNumber} (${finalStatusName})`,
        payload: {
          ticketId,
          entry: { ...entry, idempotencyKey: offlineIdempotencyKey },
          idempotencyKey: offlineIdempotencyKey,
          technicalTelemetry: data.technicalTelemetry
        },
        idempotencyKey: offlineIdempotencyKey,
        baseUpdatedAt: ticket.updatedAt,
        user: { id: currentUser.id, name: currentUser.name, role: currentUser.role }
      }).catch(e => console.warn('Offline progress report enqueue error', e));
    }

    // Persist progress report authoritatively to backend endpoint (Confirmed Write + Version History + Auto Check-out)
    try {
      if (isOnline) {
        setSyncStatus('SYNCING');
        const apiRes = await apiFetchJson<any>(`/api/tickets/${encodeURIComponent(ticketId)}/progress-report`, {
          method: 'POST',
          headers: getAuthHeaders(),
          timeoutMs: HEAVY_API_TIMEOUT_MS,
          fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: HEAVY_API_TIMEOUT_MS }),
          body: JSON.stringify({
            entry,
            status: nextInstallerStatus,
            remarks: finalRemarks,
            reportStatusId: finalStatusId,
            reportStatusLabel: finalStatusName,
            reasonReportId: finalReasonId,
            reasonReportLabel: finalReasonName,
            idempotencyKey: data.idempotencyKey,
            technicalTelemetry: data.technicalTelemetry
          })
        });
        const json = apiRes.data;
        if (!apiRes.ok || !json || json.success !== true) {
          setTickets(prev => prev.map(t => (t.id === ticketId ? ticket : t)));
          const errCode = apiRes.code || json?.code || `HTTP_${apiRes.status}`;
          const errMsg = apiRes.error || json?.error || json?.message || 'Gagal menyimpan progress report ke server.';
          setSyncStatus('ERROR');
          if (notifyGpsVerificationRequiredIfNeeded(errCode, errMsg)) {
            toast.warning('GPS belum terverifikasi. Draft Progress Report Anda tetap tersimpan.', 'Verifikasi GPS Diperlukan');
          } else if (errCode !== 'PHOTO_EVIDENCE_INCOMPLETE' && errCode !== 'CHECK_IN_REQUIRED') {
            toast.error('Gagal menyimpan progress report ke Supabase PostgreSQL: ' + errMsg, 'Penyimpanan Gagal');
          }
          return {
            success: false,
            code: errCode,
            errorTitle: json?.errorTitle,
            failureReason: json?.failureReason,
            error: errMsg
          };
        }
        if (json.ticket && json.ticket.id) {
          setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...json.ticket } : t)));
        }
        setSyncStatus('SAVED');
        setLastSyncTime(new Date().toISOString());
        scheduleKpiRefreshRef.current?.();
        toast.success(
          `Laporan WO ${ticket.woNumber} (${finalStatusName}) berhasil disimpan dan sedang menunggu approval Dispatch.`,
          'Laporan Tersimpan (Butuh Approval)'
        );
        return { success: true, report: json.entry || entry };
      } else {
        await saveTicketsOffline([updatedWithProgress]);
        toast.warning(`Laporan WO ${ticket.woNumber} tersimpan offline di IndexedDB lokal (Butuh Approval).`, 'Laporan Offline');
        return { success: true, report: entry };
      }
    } catch (err: any) {
      setTickets(prev => prev.map(t => (t.id === ticketId ? ticket : t)));
      setSyncStatus('ERROR');
      console.error('Failed writing progress report to server:', err);
      const formattedErr = formatApiTransportError(err, 'Gagal menyimpan ke Supabase PostgreSQL').message;
      toast.error('Gagal menyimpan progress report ke Supabase PostgreSQL: ' + formattedErr, 'Penyimpanan Gagal');
      return { success: false, error: formattedErr };
    }
    } finally {
      progressReportInFlightRef.current.delete(ticketId);
    }
  };

  const uploadWoPhotoEvidence = async (
    ticketId: string,
    payload: {
      slotKey: import('../types/index.ts').TechnicalPhotoSlotKey;
      title: string;
      fileData: string;
      fileName: string;
      mimeType: string;
      capturedAt: string;
      latitude?: number;
      longitude?: number;
      gpsAccuracyMeters?: number;
      altitudeMeters?: number;
      headingDeg?: number;
      speedMps?: number;
      locationSource?: string;
      permissionStatus?: string;
      geotagStatus?: import('../types/index.ts').GeotagStatus;
      captureMethod?: 'camera' | 'gallery';
      badgeText?: string;
      statusTag?: string;
      clientCaptureId: string;
      woNumber?: string;
      requireLiveCamera?: boolean;
      fieldNotes?: string;
      speedtest?: import('../types/index.ts').SpeedTestMetadata;
    }
  ) => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };

    if (!isOnline) {
      return {
        success: false,
        offline: true,
        error: 'Perangkat sedang offline. Foto & koordinat tersimpan di draft lokal; tekan Retry Upload saat online.'
      };
    }

    try {
      const apiRes = await apiFetchJson<any>(`/api/tickets/${encodeURIComponent(ticketId)}/photo-evidence`, {
        method: 'POST',
        headers: getAuthHeaders(),
        timeoutMs: 27_000,
        fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 27_000 }),
        body: JSON.stringify({
          ...payload,
          woNumber: payload.woNumber || ticket.woNumber
        })
      });
      const json = apiRes.data;
      if (!apiRes.ok || !json || json.success !== true) {
        const errCode = apiRes.code || json?.code;
        const errMsg = apiRes.error || json?.error || `Upload foto gagal (HTTP ${apiRes.status}).`;
        notifyGpsVerificationRequiredIfNeeded(errCode, errMsg);
        return {
          success: false,
          code: errCode,
          error: errMsg
        };
      }

      if (json.ticket && json.ticket.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...json.ticket } : t)));
      }
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      return {
        success: true,
        photoSlot: json.photoSlot,
        houseLocation: json.houseLocation,
        fatLocation: json.fatLocation,
        ticket: json.ticket
      };
    } catch (err: any) {
      return {
        success: false,
        error: formatApiTransportError(err, 'Koneksi gagal saat mengunggah foto bukti.').message
      };
    }
  };

  const updateWoPhotoEvidenceMetadata = async (
    ticketId: string,
    slotKey: import('../types/index.ts').TechnicalPhotoSlotKey,
    payload: {
      speedtest?: import('../types/index.ts').SpeedTestMetadata | null;
    }
  ) => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };
    if (!isOnline) {
      return {
        success: false,
        error: 'Perangkat sedang offline. Metadata SpeedTest tersimpan di draft lokal.'
      };
    }

    try {
      const apiRes = await apiFetchJson<any>(
        `/api/tickets/${encodeURIComponent(ticketId)}/photo-evidence/${encodeURIComponent(slotKey)}`,
        {
          method: 'PATCH',
          headers: getAuthHeaders(),
          timeoutMs: 15_000,
          fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 15_000 }),
          body: JSON.stringify(payload)
        }
      );
      const json = apiRes.data;
      if (!apiRes.ok || !json || json.success !== true) {
        const errCode = apiRes.code || json?.code;
        const errMsg = apiRes.error || json?.error || `Gagal memperbarui metadata foto (HTTP ${apiRes.status}).`;
        notifyGpsVerificationRequiredIfNeeded(errCode, errMsg);
        return {
          success: false,
          code: errCode,
          error: errMsg
        };
      }

      if (json.ticket && json.ticket.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...json.ticket } : t)));
      }
      setLastSyncTime(new Date().toISOString());
      return {
        success: true,
        photoSlot: json.photoSlot,
        ticket: json.ticket
      };
    } catch (err: any) {
      return {
        success: false,
        error: formatApiTransportError(err, 'Koneksi gagal saat menyimpan metadata SpeedTest.').message
      };
    }
  };

  const checkInWorkOrder = async (
    ticketId: string,
    payload: {
      latitude: number;
      longitude: number;
      gpsAccuracyMeters?: number;
      altitudeMeters?: number;
      headingDeg?: number;
      speedMps?: number;
      locationSource?: string;
      permissionStatus?: string;
      clientCaptureId?: string;
      photoSlotId?: string;
      fieldNotes?: string;
    }
  ) => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };
    if (!isOnline) {
      return {
        success: false,
        error: 'Check-In membutuhkan koneksi aktif agar koordinat & bukti kamera tercatat di server.'
      };
    }

    try {
      const apiRes = await apiFetchJson<any>(`/api/tickets/${encodeURIComponent(ticketId)}/check-in`, {
        method: 'POST',
        headers: getAuthHeaders(),
        timeoutMs: HEAVY_API_TIMEOUT_MS,
        fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: HEAVY_API_TIMEOUT_MS }),
        body: JSON.stringify(payload)
      });
      const json = apiRes.data;
      if (!apiRes.ok || !json || json.success !== true) {
        const errCode = apiRes.code || json?.code;
        const errMsg = apiRes.error || json?.error || `Check-In gagal (HTTP ${apiRes.status}).`;
        notifyGpsVerificationRequiredIfNeeded(errCode, errMsg);
        return {
          success: false,
          code: errCode,
          error: errMsg
        };
      }

      if (json.ticket && json.ticket.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...json.ticket } : t)));
      }
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();

      if (!json.deduplicated) {
        const checkInTs = json.ticket?.checkInAt || new Date().toISOString();
        addAuditLog(
          'Installer Check-in Recorded',
          'ticket',
          ticketId,
          `Teknisi ${currentUser.name} check-in kamera & GPS pada WO ${ticket.woNumber} (${formatJakartaTimestamp(checkInTs)})`
        );
      }

      return {
        success: true,
        deduplicated: Boolean(json.deduplicated),
        ticket: json.ticket
      };
    } catch (err: any) {
      return {
        success: false,
        error: formatApiTransportError(err, 'Koneksi gagal saat menyimpan Check-In ke server.').message
      };
    }
  };

  const deleteWoPhotoEvidence = async (
    ticketId: string,
    slotKey: import('../types/index.ts').TechnicalPhotoSlotKey
  ) => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };
    if (!isOnline) {
      return {
        success: false,
        error: 'Koneksi offline. Penghapusan foto bukti membutuhkan koneksi server aktif.'
      };
    }

    try {
      const apiRes = await apiFetchJson<any>(
        `/api/tickets/${encodeURIComponent(ticketId)}/photo-evidence/${encodeURIComponent(slotKey)}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(),
          timeoutMs: DEFAULT_API_TIMEOUT_MS,
          fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: DEFAULT_API_TIMEOUT_MS })
        }
      );
      const json = apiRes.data;
      if (!apiRes.ok || !json || json.success !== true) {
        return {
          success: false,
          error: apiRes.error || json?.error || `Gagal menghapus foto bukti (HTTP ${apiRes.status}).`
        };
      }
      if (json.ticket && json.ticket.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...json.ticket } : t)));
      }
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      return {
        success: true,
        ticket: json.ticket
      };
    } catch (err: any) {
      return {
        success: false,
        error: formatApiTransportError(err, 'Koneksi gagal saat menghapus foto bukti.').message
      };
    }
  };

  const verifyTechnicalReport = async (
    ticketId: string,
    remarks: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (currentUser.role !== 'dispatch' && currentUser.role !== 'super_admin') {
      return { success: false, error: 'Akses Ditolak: Hanya Dispatch dan Super Admin yang berwenang memverifikasi laporan.' };
    }

    const remarksCheck = validateMandatoryRemarks(remarks);
    if (!remarksCheck.valid) {
      return { success: false, error: remarksCheck.error || 'Remarks wajib diisi.' };
    }

    const target = tickets.find(t => t.id === ticketId);
    if (!target || !target.technicalReport) {
      return { success: false, error: 'Laporan teknis pada Work Order tidak ditemukan.' };
    }

    const now = new Date().toISOString();
    const verifiedEntry = {
      id: `ver_${target.id}_${Date.now()}`,
      ticketId: target.id,
      woNumber: target.woNumber,
      actionType: 'VERIFIED' as const,
      previousStatus: target.technicalReport.verifiedByDispatch ? 'TERVERIFIKASI' : 'BELUM VERIFIKASI',
      newStatus: 'TERVERIFIKASI',
      remarks: remarksCheck.trimmed,
      actorUserId: currentUser.id,
      actorUsername: currentUser.username,
      actorName: currentUser.name,
      actorRole: currentUser.role,
      timestamp: now
    };

    const verifiedTicket: Ticket = {
      ...target,
      technicalReport: {
        ...target.technicalReport,
        verifiedByDispatch: true,
        verifiedAt: now,
        verifiedBy: currentUser.name,
        verifiedById: currentUser.id,
        verificationNotes: remarksCheck.trimmed
      },
      verificationNotes: remarksCheck.trimmed,
      verificationHistory: [verifiedEntry, ...(Array.isArray(target.verificationHistory) ? target.verificationHistory : [])],
      updatedAt: now,
      updatedBy: currentUser.name
    };

    setTickets(prev => prev.map(t => (t.id === ticketId ? verifiedTicket : t)));

    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.verifyWorkOrderReport(verifiedTicket.id, remarksCheck.trimmed);
      if (!res.success) {
        throw new Error(res.error?.message || 'Verifikasi gagal');
      }
      if (res.data && res.data.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...res.data } : t)));
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Report Verified', 'ticket', ticketId, `${currentUser.name} verified report WO ${target.woNumber}. Remarks: "${remarksCheck.trimmed}"`);
      toast.success(`Laporan teknis WO ${target.woNumber} berhasil diverifikasi.`, 'Laporan Terverifikasi');
      return { success: true };
    } catch (err: any) {
      setTickets(prev => prev.map(t => (t.id === ticketId ? target : t)));
      setSyncStatus('ERROR');
      const errMsg = err?.message || 'Gagal memverifikasi laporan di Supabase PostgreSQL.';
      toast.error(errMsg, 'Verifikasi Gagal');
      return { success: false, error: errMsg };
    }
  };

  const bulkVerifyTechnicalReports = async (
    ticketIds: string[],
    remarks: string
  ): Promise<{
    success: boolean;
    succeededCount: number;
    failedCount: number;
    succeededIds: string[];
    failed: Array<{ ticketId: string; error: string }>;
    error?: string;
  }> => {
    if (currentUser.role !== 'dispatch' && currentUser.role !== 'super_admin') {
      return {
        success: false,
        succeededCount: 0,
        failedCount: ticketIds.length,
        succeededIds: [],
        failed: ticketIds.map(ticketId => ({ ticketId, error: 'Akses Ditolak' })),
        error: 'Akses Ditolak: Hanya Dispatch dan Super Admin yang berwenang melakukan bulk verifikasi.'
      };
    }

    const remarksCheck = validateMandatoryRemarks(remarks);
    if (!remarksCheck.valid) {
      return {
        success: false,
        succeededCount: 0,
        failedCount: ticketIds.length,
        succeededIds: [],
        failed: ticketIds.map(ticketId => ({ ticketId, error: remarksCheck.error || 'Remarks wajib diisi.' })),
        error: remarksCheck.error || 'Remarks wajib diisi.'
      };
    }

    if (!ticketIds || ticketIds.length === 0) {
      return {
        success: false,
        succeededCount: 0,
        failedCount: 0,
        succeededIds: [],
        failed: [],
        error: 'Pilih minimal satu WO untuk diverifikasi.'
      };
    }

    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.bulkVerifyWorkOrderReports(ticketIds, remarksCheck.trimmed);
      const updatedList = Array.isArray(res.data) ? res.data : [];
      if (updatedList.length > 0) {
        const updatedMap = new Map(updatedList.map(t => [t.id, t]));
        setTickets(prev => prev.map(t => updatedMap.get(t.id) || t));
      }
      const succeededIds = updatedList.map(t => t.id);
      const failed = Array.isArray(res.errors)
        ? res.errors.map(e => ({ ticketId: e.ticketId, error: e.error }))
        : [];
      const succeededCount = res.succeededCount ?? succeededIds.length;
      const failedCount = res.failedCount ?? failed.length;

      if (!res.success && succeededCount === 0) {
        setSyncStatus('ERROR');
        const msg = res.error?.message || res.errors?.[0]?.error || 'Bulk verifikasi WO gagal.';
        toast.error(msg, 'Bulk Verifikasi Gagal');
        return { success: false, succeededCount: 0, failedCount, succeededIds: [], failed, error: msg };
      }

      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Bulk Report Verified', 'ticket', ticketIds.join(','), `${currentUser.name} verified ${succeededCount} WOs. Remarks: "${remarksCheck.trimmed}"`);
      if (failedCount > 0) {
        toast.warning(`${succeededCount} WO berhasil diverifikasi, ${failedCount} WO gagal diproses.`, 'Bulk Verifikasi Parsial');
      } else {
        toast.success(`${succeededCount} Work Order berhasil diverifikasi dengan Remarks.`, 'Bulk Verifikasi Selesai');
      }
      return { success: failedCount === 0, succeededCount, failedCount, succeededIds, failed };
    } catch (err: any) {
      setSyncStatus('ERROR');
      const msg = err?.message || 'Gagal melakukan bulk verifikasi WO.';
      toast.error(msg, 'Bulk Verifikasi Gagal');
      return {
        success: false,
        succeededCount: 0,
        failedCount: ticketIds.length,
        succeededIds: [],
        failed: ticketIds.map(ticketId => ({ ticketId, error: msg })),
        error: msg
      };
    }
  };

  const approveProgressReport = async (
    ticketId: string,
    notes: string,
    options?: {
      woAgentStatus?: DispatchApprovalWoAgentStatus;
      remarksAgent?: string;
      remarksSource?: string;
      referencedHistoryId?: string;
      reusedExistingRemarks?: boolean;
      ticketSnapshot?: Ticket;
    }
  ): Promise<{ success: boolean; error?: string; code?: string; ticket?: Ticket }> => {
    if (currentUser.role !== 'dispatch' && currentUser.role !== 'super_admin') {
      return { success: false, code: 'REQUIRE_DISPATCH_ROLE', error: 'Akses Ditolak: Hanya Dispatch dan Super Admin yang berwenang menyetujui laporan.' };
    }

    const remarksCheck = validateMandatoryRemarks(notes);
    if (!remarksCheck.valid) {
      return { success: false, code: 'MANDATORY_REMARKS_REQUIRED', error: remarksCheck.error || 'Remarks wajib diisi sebelum approve WO.' };
    }
    const cleanRemarks = remarksCheck.trimmed;

    const ticket = options?.ticketSnapshot || getTicketById(ticketId);
    if (!ticket) return { success: false, code: 'NOT_FOUND', error: 'Tiket tidak ditemukan.' };

    // 1. Validasi: Dispatch Approval hanya dapat diproses jika WO benar-benar dalam status BUTUH APPROVAL
    if (ticket.approvalStatus === 'APPROVED') {
      return {
        success: false,
        code: 'ALREADY_APPROVED',
        error: `WO ${ticket.woNumber} sudah diverifikasi (${ticket.dispatchApprovalStatus || 'APPROVED'}) dengan hasil Ticket Closed.`
      };
    }
    if (ticket.approvalStatus !== 'BUTUH APPROVAL') {
      return {
        success: false,
        code: 'APPROVAL_STATE_INVALID',
        error: 'Validasi Gagal: Dispatch Approval hanya dapat diproses jika tiket berstatus BUTUH APPROVAL.'
      };
    }

    // 2. Validasi terhadap laporan Installer
    const hasReport = (ticket.progressReports && ticket.progressReports.length > 0) || !!ticket.technicalReport;
    if (!hasReport) {
      return {
        success: false,
        code: 'REPORT_NOT_FOUND',
        error: 'Validasi Gagal: Laporan pengerjaan teknisi tidak ditemukan pada tiket ini.'
      };
    }

    // 3. Validasi status akhir WO Agent (Done | Pending | Reschedule | Cancel)
    const explicitRaw = options?.woAgentStatus;
    let finalWoAgentStatus = normalizeDispatchWoAgentStatus(explicitRaw);
    if (explicitRaw !== undefined && String(explicitRaw).trim() !== '' && !finalWoAgentStatus) {
      return {
        success: false,
        code: 'INVALID_WO_AGENT_STATUS',
        error: 'Status WO Agent wajib dipilih dari: Done, Pending, Reschedule, atau Cancel.'
      };
    }
    if (!finalWoAgentStatus) {
      finalWoAgentStatus = getRecommendedDispatchWoAgentStatus(ticket);
    }

    const dispatchApprovalLabel = getDispatchApprovalOutcomeLabel(finalWoAgentStatus);
    const now = new Date().toISOString();
    const dispatchUid = currentUser.id || (currentUser as any).userId || '';

    const updatedReports = (ticket.progressReports || []).map((p, idx) =>
      idx === 0
        ? {
            ...p,
            approvalStatus: 'APPROVED' as WOApprovalStatus,
            dispatchApprovalStatus: dispatchApprovalLabel,
            ticketResult: 'Closed',
            finalWoStatus: finalWoAgentStatus,
            approvedAt: now,
            approvedBy: currentUser.name,
            approvedById: dispatchUid,
            approvalNotes: cleanRemarks
          }
        : p
    );

    const prevApprovalHistory = Array.isArray(ticket.approvalHistory) ? [...ticket.approvalHistory] : [];
    const approvalHistoryEntry = {
      id: `app_${ticket.id}_${Date.now()}`,
      timestamp: now,
      approvedBy: currentUser.name,
      approvedById: dispatchUid,
      approvalStatus: 'APPROVED' as const,
      dispatchApprovalStatus: dispatchApprovalLabel,
      woAgentStatus: finalWoAgentStatus,
      ticketResult: 'Closed',
      approvalNotes: cleanRemarks,
      remarksSource: options?.remarksSource,
      reusedExistingRemarks: options?.reusedExistingRemarks,
      ...(options?.referencedHistoryId ? { referencedHistoryId: options.referencedHistoryId } : {}),
      reportStatusLabel: ticket.reportStatusLabel,
      actionType: 'APPROVED' as const,
      previousStatus: ticket.approvalStatus || 'BUTUH APPROVAL',
      newStatus: 'APPROVED',
      actorUserId: dispatchUid,
      actorUsername: currentUser.username,
      actorRole: currentUser.role
    };

    const fallbackUpdatedTicket: Ticket = {
      ...ticket,
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: dispatchApprovalLabel,
      ticketResult: 'Closed',
      approvalNotes: cleanRemarks,
      approvedAt: now,
      approvedBy: currentUser.name,
      approvedById: dispatchUid,
      approvalHistory: [approvalHistoryEntry, ...prevApprovalHistory],
      ...(options?.remarksAgent !== undefined && options.remarksAgent.trim()
        ? { remarksAgent: options.remarksAgent.trim() }
        : {}),
      progressReports: updatedReports,
      technicalReport: ticket.technicalReport
        ? {
            ...ticket.technicalReport,
            verifiedByDispatch: true,
            verifiedAt: ticket.technicalReport.verifiedAt || now,
            verifiedBy: ticket.technicalReport.verifiedBy || currentUser.name,
            verifiedById: ticket.technicalReport.verifiedById || dispatchUid,
            verificationNotes: ticket.technicalReport.verificationNotes || cleanRemarks
          }
        : undefined,
      statusWOAgent: finalWoAgentStatus,
      closedAt: now,
      closedBy: currentUser.name,
      closedById: dispatchUid,
      closeNotes: cleanRemarks,
      statusWOInstaller:
        finalWoAgentStatus === 'Done' &&
        (ticket.statusWOInstaller === 'Assigned' ||
          ticket.statusWOInstaller === 'En Route' ||
          ticket.statusWOInstaller === 'On Site')
          ? 'Completed'
          : ticket.statusWOInstaller,
      updatedAt: now,
      updatedBy: currentUser.name
    };

    // Persist ke Backend Transactional Approve Endpoint TERLEBIH DAHULU (tanpa mutasi status prematur)
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.approveWorkOrderReport(ticket.id, cleanRemarks, {
        woAgentStatus: finalWoAgentStatus,
        ...(options?.remarksAgent !== undefined && options.remarksAgent.trim()
          ? { remarksAgent: options.remarksAgent.trim() }
          : {}),
        remarksSource: options?.remarksSource,
        referencedHistoryId: options?.referencedHistoryId,
        reusedExistingRemarks: options?.reusedExistingRemarks
      });
      if (!res.success) {
        const errCode = res.error?.code;
        const errMsg = res.error?.message || 'Gagal menyimpan status approval ke Supabase PostgreSQL.';
        if (errCode === 'ALREADY_APPROVED' || res.error?.httpStatus === 409) {
          void refreshTicketById(ticketId);
        }
        setSyncStatus('ERROR');
        return { success: false, code: errCode, error: errMsg };
      }

      const confirmedTicket: Ticket =
        res.data && res.data.id ? { ...ticket, ...res.data } : fallbackUpdatedTicket;
      setTickets(prev => prev.map(t => (t.id === ticketId ? confirmedTicket : t)));

      const activity: TicketActivity = {
        id: 'act-' + Date.now(),
        ticketId,
        woNumber: ticket.woNumber,
        action: `${dispatchApprovalLabel} (Ticket Closed)`,
        description: `${currentUser.name} menyelesaikan verifikasi WO Agent -> ${finalWoAgentStatus} & Ticket Result -> Closed. Remarks: ${cleanRemarks}`,
        performedBy: currentUser.name,
        userRole: currentUser.role,
        timestamp: confirmedTicket.approvedAt || now
      };
      setTicketActivities(prev => [activity, ...prev]);

      addAuditLog(
        'Dispatch Approval & Ticket Closed',
        'ticket',
        ticketId,
        `Dispatch ${currentUser.name} menetapkan ${dispatchApprovalLabel} untuk WO ${ticket.woNumber} (WO Agent: ${finalWoAgentStatus}, Ticket Result: Closed). Remarks: ${cleanRemarks}`
      );

      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      toast.success(
        `${dispatchApprovalLabel} tersimpan. Status WO Agent: ${finalWoAgentStatus}, Ticket Result: Closed.`,
        'Verifikasi Dispatch Selesai'
      );
      return { success: true, ticket: confirmedTicket };
    } catch (err: any) {
      console.error('[Supabase] Error saving approved report:', err);
      setSyncStatus('ERROR');
      return {
        success: false,
        code: err?.code,
        error: err?.message || 'Gagal menyimpan status approval ke Supabase PostgreSQL.'
      };
    }
  };

  const bulkApproveProgressReports = async (
    ticketIds: string[],
    remarks: string,
    options?: {
      woAgentStatus?: DispatchApprovalWoAgentStatus;
      remarksAgent?: string;
    }
  ): Promise<{
    success: boolean;
    succeededCount: number;
    failedCount: number;
    succeededIds: string[];
    failed: Array<{ ticketId: string; error: string }>;
    error?: string;
  }> => {
    if (currentUser.role !== 'dispatch' && currentUser.role !== 'super_admin') {
      return {
        success: false,
        succeededCount: 0,
        failedCount: ticketIds.length,
        succeededIds: [],
        failed: ticketIds.map(ticketId => ({ ticketId, error: 'Akses Ditolak' })),
        error: 'Akses Ditolak: Hanya Dispatch dan Super Admin yang berwenang melakukan bulk approval.'
      };
    }

    const remarksCheck = validateMandatoryRemarks(remarks);
    if (!remarksCheck.valid) {
      return {
        success: false,
        succeededCount: 0,
        failedCount: ticketIds.length,
        succeededIds: [],
        failed: ticketIds.map(ticketId => ({ ticketId, error: remarksCheck.error || 'Remarks wajib diisi.' })),
        error: remarksCheck.error || 'Remarks wajib diisi.'
      };
    }

    if (!ticketIds || ticketIds.length === 0) {
      return {
        success: false,
        succeededCount: 0,
        failedCount: 0,
        succeededIds: [],
        failed: [],
        error: 'Pilih minimal satu WO untuk disetujui.'
      };
    }

    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.bulkApproveWorkOrderReports(ticketIds, remarksCheck.trimmed, {
        woAgentStatus: options?.woAgentStatus,
        ...(options?.remarksAgent !== undefined && options.remarksAgent.trim()
          ? { remarksAgent: options.remarksAgent.trim() }
          : {})
      });
      const updatedList = Array.isArray(res.data) ? res.data : [];
      if (updatedList.length > 0) {
        const updatedMap = new Map(updatedList.map(t => [t.id, t]));
        setTickets(prev => prev.map(t => updatedMap.get(t.id) || t));
      }
      const succeededIds = updatedList.map(t => t.id);
      const failed = Array.isArray(res.errors)
        ? res.errors.map(e => ({ ticketId: e.ticketId, error: e.error }))
        : [];
      const succeededCount = res.succeededCount ?? succeededIds.length;
      const failedCount = res.failedCount ?? failed.length;

      if (!res.success && succeededCount === 0) {
        setSyncStatus('ERROR');
        const msg = res.error?.message || res.errors?.[0]?.error || 'Bulk approval WO gagal.';
        toast.error(msg, 'Bulk Approval Gagal');
        return { success: false, succeededCount: 0, failedCount, succeededIds: [], failed, error: msg };
      }

      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog('Bulk Dispatch Approval', 'ticket', ticketIds.join(','), `${currentUser.name} approved ${succeededCount} WOs. Remarks: "${remarksCheck.trimmed}"`);
      if (failedCount > 0) {
        toast.warning(`${succeededCount} WO berhasil di-approve, ${failedCount} WO gagal diproses.`, 'Bulk Approval Parsial');
      } else {
        toast.success(`${succeededCount} Work Order berhasil di-approve dengan Remarks.`, 'Bulk Approval Selesai');
      }
      return { success: failedCount === 0, succeededCount, failedCount, succeededIds, failed };
    } catch (err: any) {
      setSyncStatus('ERROR');
      const msg = err?.message || 'Gagal melakukan bulk approval WO.';
      toast.error(msg, 'Bulk Approval Gagal');
      return {
        success: false,
        succeededCount: 0,
        failedCount: ticketIds.length,
        succeededIds: [],
        failed: ticketIds.map(ticketId => ({ ticketId, error: msg })),
        error: msg
      };
    }
  };

  const rejectProgressReport = async (
    ticketId: string,
    reason: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (currentUser.role !== 'dispatch' && currentUser.role !== 'super_admin') {
      return { success: false, error: 'Akses Ditolak: Hanya Dispatch dan Super Admin yang berwenang menolak laporan.' };
    }

    const remarksCheck = validateMandatoryRemarks(reason);
    if (!remarksCheck.valid) {
      return { success: false, error: remarksCheck.error || 'Remarks wajib diisi sebelum meminta revisi laporan.' };
    }
    const cleanReason = remarksCheck.trimmed;

    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };

    const now = new Date().toISOString();
    const updatedReports = (ticket.progressReports || []).map((p, idx) =>
      idx === 0
        ? { ...p, approvalStatus: 'REJECTED' as WOApprovalStatus, rejectionReason: cleanReason, revisionReason: cleanReason, rejectedAt: now, rejectedBy: currentUser.name, rejectedById: currentUser.id }
        : p
    );

    const updatedTicket: Ticket = {
      ...ticket,
      approvalStatus: 'REJECTED',
      rejectionReason: cleanReason,
      rejectedAt: now,
      rejectedBy: currentUser.name,
      rejectedById: currentUser.id,
      progressReports: updatedReports,
      statusWOAgent: 'In Progress', // Kembalikan ke proses agar teknisi merevisi
      updatedAt: now,
      updatedBy: currentUser.name
    };

    setTickets(prev => prev.map(t => (t.id === ticketId ? updatedTicket : t)));

    const activity: TicketActivity = {
      id: 'act-' + Date.now(),
      ticketId,
      woNumber: ticket.woNumber,
      action: 'Laporan Ditolak / Perlu Revisi',
      description: `Dispatch ${currentUser.name} meminta revisi laporan: "${cleanReason}"`,
      performedBy: currentUser.name,
      userRole: currentUser.role,
      timestamp: now
    };
    setTicketActivities(prev => [activity, ...prev]);

    addAuditLog(
      'Report Rejected',
      'ticket',
      ticketId,
      `Dispatch ${currentUser.name} menolak laporan WO ${ticket.woNumber}: "${cleanReason}"`
    );

    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.requestWorkOrderRevision(updatedTicket.id, cleanReason);
      if (!res.success) throw new Error(res.error?.message || 'Gagal menyimpan status penolakan');
      if (res.data && res.data.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...res.data } : t)));
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      toast.warning(`Permintaan revisi laporan WO ${ticket.woNumber} telah dikirim ke teknisi.`, 'Revisi Dikirim');
    } catch (err: any) {
      console.warn('[Supabase] Error saving rejected report:', err);
      setTickets(prev => prev.map(t => (t.id === ticketId ? ticket : t)));
      setSyncStatus('ERROR');
      return { success: false, error: err?.message || 'Gagal menyimpan status penolakan ke Supabase PostgreSQL.' };
    }

    return { success: true };
  };

  const submitKendalaReport = async (
    ticketId: string,
    payload: {
      reasonId?: string;
      reasonLabel: string;
      description: string;
      fileData: string;
      fileName: string;
      mimeType: string;
      targetInstallerStatus?: 'Pending Technical' | 'Failed / Cancelled';
    }
  ): Promise<{ success: boolean; error?: string; code?: string; ticket?: Ticket }> => {
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.submitKendalaReport(ticketId, payload);
      if (!res.success) {
        setSyncStatus('ERROR');
        const errCode = res.error?.code;
        const msg = res.error?.message || 'Gagal mengirim laporan kendala ke server.';
        notifyGpsVerificationRequiredIfNeeded(errCode, msg);
        return { success: false, code: errCode, error: msg };
      }
      const incomingMsg: TicketMessage | null =
        res.messageEntry && (res.messageEntry.id || res.messageEntry.clientMessageId)
          ? {
              ...res.messageEntry,
              deliveryStatus: res.messageEntry.deliveryStatus || 'sent'
            }
          : null;
      let mergedAfterKendala: TicketMessage[] | undefined;
      if (incomingMsg) {
        if (incomingMsg.id) {
          knownChatMessageIdsRef.current.add(incomingMsg.id);
          notifiedChatSoundIdsRef.current.add(incomingMsg.id);
        }
        mergedAfterKendala = commitTicketMessages(prev =>
          mergeTicketMessagesSafe(prev, [incomingMsg])
        );
      }
      if ((res.data && res.data.id) || incomingMsg) {
        // Record ledger & compute countInfo updates strictly OUTSIDE setTickets (StrictMode purity)
        const isNewlyProcessed = incomingMsg
          ? processedChatMessageLedgerRef.current.record(ticketId, incomingMsg)
          : false;
        const metaSnapshot = captureChatMetadataSnapshot({
          countInfoByTicketId: ticketChatCountInfoRef.current,
          partialHistoryTicketIds: partialHistoryTicketIdsRef.current,
          completeHistoryTicketIds: completeHistoryTicketIdsRef.current
        });
        const kendalaBaselineTickets = buildChatBaselineTickets(
          incomingMsg ? [incomingMsg] : [],
          ticketId
        );
        const kendalaReconciled = computeKendalaReportReconciliation({
          tickets: kendalaBaselineTickets,
          ticketId,
          serverTicket: res.data || null,
          messageEntry: incomingMsg,
          mergedMessages: mergedAfterKendala,
          isNewlyProcessed,
          ...metaSnapshot
        });
        commitChatMetadataUpdates(
          kendalaReconciled.countInfoUpdates,
          kendalaReconciled.chatMetaUpdates
        );
        setTickets(prev =>
          reconcileKendalaReportMetadata({
            tickets: prev,
            ticketId,
            serverTicket: res.data || null,
            messageEntry: incomingMsg,
            mergedMessages: mergedAfterKendala,
            isNewlyProcessed,
            countInfoByTicketId: metaSnapshot.countInfoByTicketId,
            partialHistoryTicketIds: metaSnapshot.partialHistoryTicketIds,
            completeHistoryTicketIds: metaSnapshot.completeHistoryTicketIds,
            mutateCountInfo: false
          })
        );
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      toast.warning(`Laporan kendala (${payload.reasonLabel}) telah dikirim.`, 'Kendala Dilaporkan');
      return { success: true, ticket: res.data || undefined };
    } catch (err: any) {
      setSyncStatus('ERROR');
      return { success: false, error: err?.message || 'Gagal mengirim laporan kendala.' };
    }
  };

  // -------------------------------------------------------------
  // Report Dropdown Categories CRUD (DB-First Super Admin Exclusive)
  // -------------------------------------------------------------
  const saveReportDropdownCategoriesDbFirst = async (
    nextList: ReportDropdownCategory[],
    actionLabel: string,
    entityId: string,
    forceOverwrite = false
  ): Promise<{ success: boolean; error?: string }> => {
    return saveAppConfigDbFirst(
      'report_dropdown_categories',
      { categories: nextList, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'report_dropdown_categories',
        description: actionLabel,
        forceOverwrite,
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.categories || nextList;
          setReportDropdownCategories(list);
          addAuditLog('Dropdown Categories Updated', 'global_config', entityId, actionLabel);
        },
        retryFactory: () => saveReportDropdownCategoriesDbFirst(nextList, actionLabel, entityId, true)
      }
    );
  };

  const addReportDropdownCategory = async (
    data: Omit<ReportDropdownCategory, 'id' | 'createdAt'>
  ): Promise<{ success: boolean; category?: ReportDropdownCategory; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Report Dropdown Categories');
    if (authErr) return { success: false, error: authErr };
    if (!data.name || !data.name.trim()) {
      return { success: false, error: 'Nama kategori wajib diisi.' };
    }

    const cleanName = data.name.trim();
    const duplicate = reportDropdownCategories.some(
      c => c.categoryType === data.categoryType && !c.isDeleted && c.name.toLowerCase().trim() === cleanName.toLowerCase()
    );
    if (duplicate) {
      return { success: false, error: `Kategori "${cleanName}" sudah ada dalam daftar ${data.categoryType}.` };
    }

    const nextOrder = data.sortOrder !== undefined
      ? data.sortOrder
      : (reportDropdownCategories.filter(c => c.categoryType === data.categoryType).length + 1);

    const now = new Date().toISOString();
    const newCategory: ReportDropdownCategory = {
      id: `rdc-${data.categoryType.slice(0, 2)}-${Date.now()}`,
      categoryType: data.categoryType,
      name: cleanName,
      description: data.description?.trim() || '',
      isActive: data.isActive !== undefined ? data.isActive : true,
      sortOrder: nextOrder,
      createdAt: now,
      updatedAt: now,
      createdBy: currentUser.name,
      updatedBy: currentUser.name,
      isDeleted: false
    };

    const nextList = [...reportDropdownCategories, newCategory];
    const saveRes = await saveReportDropdownCategoriesDbFirst(
      nextList,
      `Menambahkan kategori ${newCategory.categoryType}: "${newCategory.name}"`,
      newCategory.id
    );
    if (!saveRes.success) return { success: false, error: saveRes.error };
    toast.success(`Kategori "${newCategory.name}" berhasil disimpan ke Supabase PostgreSQL.`, 'Kategori Ditambahkan');
    return { success: true, category: newCategory };
  };

  const updateReportDropdownCategory = async (
    id: string,
    updates: Partial<ReportDropdownCategory>
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Report Dropdown Categories');
    if (authErr) return { success: false, error: authErr };
    const existing = reportDropdownCategories.find(c => c.id === id);
    if (!existing) {
      return { success: false, error: 'Kategori tidak ditemukan.' };
    }

    if (updates.name && !updates.name.trim()) {
      return { success: false, error: 'Nama kategori tidak boleh kosong.' };
    }

    if (updates.name && updates.name.trim().toLowerCase() !== existing.name.toLowerCase()) {
      const duplicate = reportDropdownCategories.some(
        c => c.id !== id && c.categoryType === existing.categoryType && !c.isDeleted && c.name.toLowerCase().trim() === updates.name!.trim().toLowerCase()
      );
      if (duplicate) {
        return { success: false, error: `Kategori "${updates.name}" sudah ada dalam daftar.` };
      }
    }

    const now = new Date().toISOString();
    const updatedCategory: ReportDropdownCategory = {
      ...existing,
      ...updates,
      name: updates.name ? updates.name.trim() : existing.name,
      description: updates.description !== undefined ? updates.description.trim() : existing.description,
      updatedAt: now,
      updatedBy: currentUser.name
    };

    const nextList = reportDropdownCategories.map(c => c.id === id ? updatedCategory : c);
    const saveRes = await saveReportDropdownCategoriesDbFirst(
      nextList,
      `Memperbarui kategori ${existing.categoryType}: "${updatedCategory.name}"`,
      id
    );
    if (!saveRes.success) return { success: false, error: saveRes.error };
    toast.success(`Kategori "${updatedCategory.name}" berhasil diperbarui di Supabase PostgreSQL.`, 'Kategori Diperbarui');
    return { success: true };
  };

  const deleteReportDropdownCategory = async (
    id: string,
    permanent: boolean = false
  ): Promise<{ success: boolean; error?: string }> => {
    const authErr = assertSuperAdminConfigWrite('Report Dropdown Categories');
    if (authErr) return { success: false, error: authErr };
    const existing = reportDropdownCategories.find(c => c.id === id);
    if (!existing) {
      return { success: false, error: 'Kategori tidak ditemukan.' };
    }

    if (permanent) {
      const nextList = reportDropdownCategories.filter(c => c.id !== id);
      const saveRes = await saveReportDropdownCategoriesDbFirst(
        nextList,
        `Menghapus permanen kategori ${existing.categoryType}: "${existing.name}"`,
        id
      );
      if (!saveRes.success) return { success: false, error: saveRes.error };
      toast.warning(`Kategori "${existing.name}" dihapus permanen dari Supabase PostgreSQL.`, 'Kategori Dihapus');
      return { success: true };
    } else {
      const now = new Date().toISOString();
      const softDeleted: ReportDropdownCategory = {
        ...existing,
        isActive: false,
        isDeleted: true,
        updatedAt: now,
        updatedBy: currentUser.name
      };
      const nextList = reportDropdownCategories.map(c => c.id === id ? softDeleted : c);
      const saveRes = await saveReportDropdownCategoriesDbFirst(
        nextList,
        `Menonaktifkan & menandai terhapus kategori ${existing.categoryType}: "${existing.name}"`,
        id
      );
      if (!saveRes.success) return { success: false, error: saveRes.error };
      toast.info(`Kategori "${existing.name}" dinonaktifkan (laporan lama tetap aman).`, 'Kategori Dinonaktifkan');
      return { success: true };
    }
  };

  const toggleReportDropdownCategoryActive = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const existing = reportDropdownCategories.find(c => c.id === id);
    if (!existing) return { success: false, error: 'Kategori tidak ditemukan.' };
    return updateReportDropdownCategory(id, { isActive: !existing.isActive });
  };

  const reopenInFlightRef = useRef<Set<string>>(new Set());

  const reopenTicket = async (
    ticketId: string,
    reason: string
  ): Promise<{ success: boolean; ticket?: Ticket; error?: string; message?: string }> => {
    if (currentUser.role !== 'dispatch' && currentUser.role !== 'super_admin') {
      const msg = 'Hanya Dispatch atau Super Admin yang dapat membuka kembali ticket.';
      toast.error(msg, 'Akses Ditolak');
      return { success: false, error: msg };
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason || trimmedReason.length < 10) {
      const msg = 'Alasan pembukaan kembali ticket (Reason for Re-open) wajib diisi minimal 10 karakter.';
      toast.error(msg, 'Validasi Re-open');
      return { success: false, error: msg };
    }

    const ticket = getTicketById(ticketId);
    if (!ticket) {
      const msg = 'Tiket tidak ditemukan.';
      toast.error(msg, 'Error');
      return { success: false, error: msg };
    }

    if (reopenInFlightRef.current.has(ticket.id)) {
      return {
        success: false,
        error: 'Proses Re-open untuk ticket ini sedang berjalan. Mohon tunggu hingga selesai.'
      };
    }

    reopenInFlightRef.current.add(ticket.id);
    try {
      setSyncStatus('SYNCING');
      const res = await supabaseDb.reopenWorkOrderTicket(ticket.id, trimmedReason);
      if (!res.success || !res.data) {
        const errMsg = res.error?.message || 'Gagal membuka kembali ticket di server.';
        setSyncStatus('ERROR');
        toast.error(errMsg, 'Re-open Gagal');
        return { success: false, error: errMsg };
      }

      const confirmedTicket = res.data;
      setTickets(prev => prev.map(t => (t.id === ticket.id ? { ...t, ...confirmedTicket } : t)));

      const activity: TicketActivity = {
        id: 'act-reopen-' + Date.now(),
        ticketId: ticket.id,
        woNumber: ticket.woNumber,
        action: 'Ticket Re-opened',
        description: `${currentUser.name} membuka kembali ticket dari status ${ticket.dispatchApprovalStatus || ticket.approvalStatus || 'APPROVED'}. Alasan: "${trimmedReason}"`,
        performedBy: currentUser.name,
        userRole: currentUser.role,
        timestamp: confirmedTicket.reopenedAt || new Date().toISOString()
      };
      setTicketActivities(prev => [activity, ...prev]);

      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog(
        'Ticket Reopened',
        'ticket',
        ticket.id,
        `Reopened WO ${ticket.woNumber} oleh ${currentUser.name}. Alasan: ${trimmedReason}`
      );
      toast.success(
        res.message || `Ticket WO ${ticket.woNumber} berhasil dibuka kembali (Re-opened).`,
        'Ticket Re-opened'
      );

      return {
        success: true,
        ticket: confirmedTicket,
        message: res.message
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Terjadi kesalahan saat memproses Re-open Ticket.';
      setSyncStatus('ERROR');
      toast.error(errMsg, 'Re-open Gagal');
      return { success: false, error: errMsg };
    } finally {
      reopenInFlightRef.current.delete(ticket.id);
    }
  };

  // Live Chat (App Flow 4 & 5: Confirmed backend persistence, strict category PROGRESS check-in, persisted readBy)
  const sendTicketMessage = async (
    ticketId: string,
    text: string,
    attachments: ChatAttachment[] = [],
    category?: string,
    options?: { clientMessageId?: string }
  ): Promise<{ success: boolean; error?: string; code?: string; message?: TicketMessage; hasProgressTrigger?: boolean }> => {
    const ticket = getTicketById(ticketId);
    if (!ticket) return { success: false, error: 'Tiket tidak ditemukan.' };

    // Strict Rule: Leader tidak bisa kirim chat (hanya super admin, dispatch, installer)
    if (currentUser.role === 'leader') {
      toast.error('Akses Dibatasi: Peran Leader hanya dapat membaca chat dan tidak diizinkan mengirim pesan.', 'Akses Ditolak');
      return { success: false, error: 'Peran Leader tidak diizinkan mengirim pesan chat.' };
    }

    if (!text.trim() && attachments.length === 0) {
      return { success: false, error: 'Pesan atau lampiran foto tidak boleh kosong.' };
    }

    // Role-based category validation:
    // - Installer: wajib memilih kategori aktif dari master DB sebelum mengirim pesan
    // - Dispatch & Superadmin: kategori opsional / bebas (tidak wajib & tidak memblokir kirim)
    let effectiveCategory = '';
    if (currentUser.role === 'installer') {
      const myId = currentUser.id || '';
      const myFirebaseUid = String((currentUser as any).firebaseUid || '').trim();
      const myUsername = (currentUser.username || '').toLowerCase().trim();
      const myName = (currentUser.name || '').toLowerCase().trim();
      const tInst = (ticket.installerName || '').toLowerCase().trim();
      const anyTicket = ticket as any;
      const ticketAssigneeIds = [
        ticket.assignedTo,
        ticket.installerId,
        ticket.installerUid,
        ticket.assignedToUid,
        anyTicket.installerUserId,
        anyTicket.assignedToId
      ]
        .map(v => String(v || '').trim())
        .filter(Boolean);

      const isMine =
        (myId && ticketAssigneeIds.includes(myId)) ||
        (myFirebaseUid && ticketAssigneeIds.includes(myFirebaseUid)) ||
        (myUsername && ticket.assignedTo?.toLowerCase() === myUsername) ||
        (myName && (tInst === myName || isInstallerMatch(ticket.installerName, myName))) ||
        (myUsername && (tInst === myUsername || isInstallerMatch(ticket.installerName, myUsername)));

      if (!isMine) {
        toast.error('Akses Ditolak: Anda hanya berwenang mengirim pesan pada tiket yang ditugaskan kepada Anda.');
        return { success: false, error: 'Akses Ditolak: Anda hanya berwenang mengirim pesan pada tiket yang ditugaskan kepada Anda.' };
      }

      const chosenCategory = String(category || '').trim();
      if (!chosenCategory || chosenCategory.toUpperCase() === 'UNCLASSIFIED') {
        toast.error('Pilih kategori chat terlebih dahulu sebelum memulai percakapan.', 'Kategori Wajib Dipilih');
        return { success: false, error: 'Pilih kategori chat terlebih dahulu sebelum memulai percakapan.' };
      }

      const activeMasterNames = chatCategories
        .filter(c => c.active !== false && c.name.trim().toUpperCase() !== 'UNCLASSIFIED')
        .map(c => c.name.trim().toUpperCase());
      if (activeMasterNames.length > 0 && !activeMasterNames.includes(chosenCategory.toUpperCase())) {
        toast.error(`Kategori "${chosenCategory}" tidak valid atau sedang dinonaktifkan.`, 'Kategori Tidak Valid');
        return { success: false, error: `Kategori "${chosenCategory}" tidak valid atau sedang dinonaktifkan.` };
      }
      effectiveCategory = chosenCategory.toUpperCase();
    } else if (category && category.trim()) {
      effectiveCategory = category.trim().toUpperCase();
    }

    // Prepare idempotent optimistic message
    const clientMsgId =
      options?.clientMessageId ||
      `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const optimisticId = `optimistic_${clientMsgId}`;
    const optimisticNow = new Date().toISOString();

    failedMessagePayloadsRef.current.set(optimisticId, {
      ticketId,
      text: text.trim(),
      attachments,
      category: effectiveCategory || undefined,
      clientMessageId: clientMsgId
    });

    const optimisticMsg: TicketMessage = {
      id: optimisticId,
      clientMessageId: clientMsgId,
      ticketId,
      woNumber: ticket.woNumber || '',
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderRole: currentUser.role,
      text: text.trim(),
      ...(effectiveCategory ? { category: effectiveCategory } : {}),
      attachments,
      timestamp: optimisticNow,
      deliveredTo: [currentUser.id],
      readBy: [currentUser.id],
      deliveryStatus: 'sending'
    };

    commitTicketMessages(prev => {
      const idx = prev.findIndex(m => m.id === optimisticId || m.clientMessageId === clientMsgId);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], ...optimisticMsg, deliveryStatus: 'sending', localError: undefined };
        return copy;
      }
      return [...prev, optimisticMsg];
    });

    try {
      const apiRes = await apiFetchJson<any>(`/api/tickets/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        headers: getAuthHeaders(),
        timeoutMs: DEFAULT_API_TIMEOUT_MS,
        fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: DEFAULT_API_TIMEOUT_MS }),
        body: JSON.stringify({
          text: text.trim(),
          attachments,
          clientMessageId: clientMsgId,
          ...(effectiveCategory ? { category: effectiveCategory } : {})
        })
      });
      const json = apiRes.data;
      if (!apiRes.ok || !json?.success || !json?.message) {
        const errCode = apiRes.code || json?.code;
        const errMsg = apiRes.error || json?.error || `Gagal mengirim pesan LiveChat (${apiRes.status})`;
        commitTicketMessages(prev =>
          prev.map(m =>
            m.id === optimisticId || m.clientMessageId === clientMsgId
              ? { ...m, deliveryStatus: 'failed', localError: errMsg }
              : m
          )
        );
        if (notifyGpsVerificationRequiredIfNeeded(errCode, errMsg)) {
          toast.warning('GPS belum terverifikasi. Pesan Anda tetap tersimpan sebagai draft gagal kirim.', 'Verifikasi GPS Diperlukan');
        } else {
          toast.error(errMsg, 'Pesan Gagal Terkirim');
        }
        return { success: false, code: errCode, error: errMsg };
      }

      failedMessagePayloadsRef.current.delete(optimisticId);

      const savedMessage: TicketMessage = {
        ...json.message,
        clientMessageId: json.message.clientMessageId || clientMsgId,
        deliveredTo: Array.isArray(json.message.deliveredTo) ? json.message.deliveredTo : [currentUser.id],
        readBy: Array.isArray(json.message.readBy) ? json.message.readBy : [currentUser.id],
        deliveryStatus: 'sent'
      };

      if (savedMessage.id) {
        knownChatMessageIdsRef.current.add(savedMessage.id);
        notifiedChatSoundIdsRef.current.add(savedMessage.id);
      }

      const mergedAfterSend = commitTicketMessages(prev =>
        mergeTicketMessagesSafe(prev, [savedMessage])
      );

      // Record ledger & compute countInfo/category outcomes strictly OUTSIDE setTickets (StrictMode purity)
      const sendOutcome = processedChatMessageLedgerRef.current.recordWithOutcome(
        ticketId,
        savedMessage,
        effectiveCategory || savedMessage.category
      );
      const metaSnapshot = captureChatMetadataSnapshot({
        countInfoByTicketId: ticketChatCountInfoRef.current,
        partialHistoryTicketIds: partialHistoryTicketIdsRef.current,
        completeHistoryTicketIds: completeHistoryTicketIdsRef.current
      });
      const sendBaselineTickets = buildChatBaselineTickets([savedMessage], ticketId);
      const sendReconciled = computeSendTicketMessageReconciliation({
        tickets: sendBaselineTickets,
        ticketId,
        savedMessage,
        mergedMessages: mergedAfterSend,
        serverTicket: json.ticket || null,
        deduplicated: Boolean(json.deduplicated),
        effectiveCategory: effectiveCategory || undefined,
        isNewlyProcessed: sendOutcome.isNewlyProcessed,
        isCategoryEnrichment: sendOutcome.isCategoryEnrichment,
        hadPriorValidCategory: sendOutcome.hadPriorValidCategory,
        serverCountSource: json.chatMessagesCountSource,
        serverCountIsExact: json.chatMessagesCountIsExact,
        serverAuthoritativeCount: json.chatMessagesCount,
        ...metaSnapshot
      });
      commitChatMetadataUpdates(
        sendReconciled.countInfoUpdates,
        sendReconciled.chatMetaUpdates
      );

      setTickets(prev =>
        reconcileSendTicketMessageMetadata({
          tickets: prev,
          ticketId,
          savedMessage,
          mergedMessages: mergedAfterSend,
          serverTicket: json.ticket || null,
          deduplicated: Boolean(json.deduplicated),
          effectiveCategory: effectiveCategory || undefined,
          isNewlyProcessed: sendOutcome.isNewlyProcessed,
          isCategoryEnrichment: sendOutcome.isCategoryEnrichment,
          hadPriorValidCategory: sendOutcome.hadPriorValidCategory,
          serverCountSource: json.chatMessagesCountSource,
          serverCountIsExact: json.chatMessagesCountIsExact,
          serverAuthoritativeCount: json.chatMessagesCount,
          countInfoByTicketId: metaSnapshot.countInfoByTicketId,
          partialHistoryTicketIds: metaSnapshot.partialHistoryTicketIds,
          completeHistoryTicketIds: metaSnapshot.completeHistoryTicketIds,
          mutateCountInfo: false
        })
      );

      if (attachments.length > 0 && !json.deduplicated) {
        addAuditLog('Chat Attachment Uploaded', 'ticket', ticketId, `${currentUser.name} uploaded ${attachments.length} photo(s) in ticket chat`);
      }

      return { success: true, message: savedMessage, hasProgressTrigger: false };
    } catch (err: any) {
      const errMsg = formatApiTransportError(err, 'Koneksi gagal saat mengirim pesan LiveChat.').message;
      commitTicketMessages(prev =>
        prev.map(m =>
          m.id === optimisticId || m.clientMessageId === clientMsgId
            ? { ...m, deliveryStatus: 'failed', localError: errMsg }
            : m
        )
      );
      toast.error(errMsg, 'Gagal Mengirim Pesan');
      return { success: false, error: errMsg };
    }
  };

  const retryTicketMessage = async (
    localMessageId: string
  ): Promise<{ success: boolean; error?: string; message?: TicketMessage; hasProgressTrigger?: boolean }> => {
    const saved = failedMessagePayloadsRef.current.get(localMessageId);
    if (!saved) {
      const msg = ticketMessagesRef.current.find(m => m.id === localMessageId);
      if (!msg) return { success: false, error: 'Pesan untuk dikirim ulang tidak ditemukan.' };
      return sendTicketMessage(msg.ticketId, msg.text, msg.attachments || [], msg.category, {
        clientMessageId: msg.clientMessageId || localMessageId.replace(/^optimistic_/, '')
      });
    }
    return sendTicketMessage(saved.ticketId, saved.text, saved.attachments, saved.category, {
      clientMessageId: saved.clientMessageId
    });
  };

  const sendTypingIndicator = React.useCallback(async (ticketId: string, isTyping: boolean) => {
    if (!ticketId || currentUserRef.current?.role === 'leader') return;
    if (!hasActiveAuthSession()) return;
    const headers = getAuthHeaders();
    const ticket = ticketsRef.current.find(t => t.id === ticketId || t.woNumber === ticketId);
    try {
      await authenticatedFetch(
        '/api/livechat/typing',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ticketId: ticket?.id || ticketId,
            woNumber: ticket?.woNumber,
            isTyping
          })
        },
        { timeoutMs: 8_000 }
      );
    } catch {}
  }, []);

  const loadOlderTicketMessages = React.useCallback(
    async (
      ticketId: string,
      beforeCursor?: string,
      limit: number = 50,
      beforeId?: string
    ): Promise<{
      messages: TicketMessage[];
      hasMore: boolean;
      nextCursor: string | null;
      nextCursorCreatedAt?: string | null;
      nextCursorId?: string | null;
      isComplete?: boolean;
      truncated?: boolean;
      error?: string;
    }> => {
      const cleanId = String(ticketId || '').trim();
      if (!cleanId) return { messages: [], hasMore: false, nextCursor: null, isComplete: false, truncated: false };
      const matched = ticketsRef.current.find(t => t.id === cleanId || t.woNumber === cleanId);
      const canonicalId = matched?.id || cleanId;
      const storedCursor =
        ticketPaginationCursorRef.current.get(canonicalId) ||
        ticketPaginationCursorRef.current.get(cleanId) ||
        null;
      const cleanRawBefore = String(beforeCursor || '').trim();
      const cleanRawBeforeId = String(beforeId || '').trim();
      const shouldReuseStoredComposite = Boolean(
        storedCursor?.nextCursor?.startsWith('c1.') &&
          (!cleanRawBefore ||
            (cleanRawBefore === storedCursor.nextCursorCreatedAt &&
              (!cleanRawBeforeId || cleanRawBeforeId === storedCursor.nextCursorId)))
      );
      const effectiveBeforeCursor = shouldReuseStoredComposite ? storedCursor!.nextCursor! : beforeCursor;
      const effectiveBeforeId = shouldReuseStoredComposite ? undefined : beforeId;
      const resolvedBoundary = resolvePaginationBeforeTarget({
        messages: ticketMessagesRef.current,
        ticketId: canonicalId,
        woNumber: matched?.woNumber,
        beforeCursor: effectiveBeforeCursor,
        beforeId: effectiveBeforeId
      });
      const res = await supabaseDb.getTicketMessagesPaginated(cleanId, {
        limit,
        before: resolvedBoundary.before,
        beforeId: resolvedBoundary.beforeId
      });
      if (!res.success) {
        return {
          messages: [],
          hasMore: false,
          nextCursor: null,
          nextCursorCreatedAt: null,
          nextCursorId: null,
          isComplete: false,
          truncated: false,
          error: res.error
        };
      }
      const cursorStalled = Boolean(
        res.hasMore &&
          resolvedBoundary.before &&
          ((res.nextCursor && res.nextCursor === resolvedBoundary.before) ||
            (resolvedBoundary.beforeId &&
              res.nextCursorCreatedAt === resolvedBoundary.before &&
              res.nextCursorId === resolvedBoundary.beforeId))
      );
      if (res.hasMore && !cursorStalled && (res.nextCursor || (res.nextCursorCreatedAt && res.nextCursorId))) {
        const savedCursor = {
          hasMore: true,
          nextCursor: res.nextCursor,
          nextCursorCreatedAt: res.nextCursorCreatedAt || null,
          nextCursorId: res.nextCursorId || null
        };
        ticketPaginationCursorRef.current.set(canonicalId, savedCursor);
        if (cleanId !== canonicalId) {
          ticketPaginationCursorRef.current.set(cleanId, savedCursor);
        }
      } else {
        const exhaustedCursor = {
          hasMore: false,
          nextCursor: null,
          nextCursorCreatedAt: null,
          nextCursorId: null
        };
        ticketPaginationCursorRef.current.set(canonicalId, exhaustedCursor);
        if (cleanId !== canonicalId) {
          ticketPaginationCursorRef.current.set(cleanId, exhaustedCursor);
        }
      }
      const completeness = classifyHistoryResponseCompleteness(res);
      if (completeness === 'partial' || cursorStalled) {
        partialHistoryTicketIdsRef.current.add(canonicalId);
        completeHistoryTicketIdsRef.current.delete(canonicalId);
        if (cleanId !== canonicalId) {
          partialHistoryTicketIdsRef.current.add(cleanId);
          completeHistoryTicketIdsRef.current.delete(cleanId);
        }
      }
      // Note: Do NOT promote a partial ticket to `completeHistoryTicketIdsRef` purely because
      // an older-page query returned `hasMore: false` — only a confirmed full-head response may do so.
      const olderMsgs = res.messages || [];
      if (olderMsgs.length > 0) {
        olderMsgs.forEach(m => {
          if (m?.id) knownChatMessageIdsRef.current.add(m.id);
        });
        commitTicketMessages(prev =>
          mergeTicketMessagesSafe(
            prev,
            olderMsgs.map(m => ({ ...m, deliveryStatus: m.deliveryStatus || 'sent' }))
          )
        );
      }
      reconcileAuthoritativeTicketCount(canonicalId, res);
      return {
        messages: olderMsgs,
        hasMore: cursorStalled ? false : res.hasMore,
        nextCursor: cursorStalled ? null : res.nextCursor,
        nextCursorCreatedAt: cursorStalled ? null : res.nextCursorCreatedAt ?? null,
        nextCursorId: cursorStalled ? null : res.nextCursorId ?? null,
        isComplete: cursorStalled ? false : res.isComplete === true,
        truncated: res.truncated === true
      };
    },
    []
  );

  const uploadChatAttachment = React.useCallback(
    async (ticketId: string, file: File): Promise<{ success: boolean; attachment?: ChatAttachment; error?: string }> => {
      if (!hasActiveAuthSession()) {
        return { success: false, error: 'Sesi login tidak valid.' };
      }
      const headers = getAuthHeaders();
      if (!file) {
        return { success: false, error: 'File tidak ditemukan.' };
      }
      if (!file.type.startsWith('image/')) {
        return { success: false, error: 'Hanya file gambar (JPG/PNG/WEBP) yang didukung.' };
      }
      if (file.size > 5 * 1024 * 1024) {
        return { success: false, error: 'Ukuran gambar maksimal 5 MB.' };
      }

      const ticket = ticketsRef.current.find(t => t.id === ticketId || t.woNumber === ticketId);
      const relatedWoNumber = ticket?.woNumber || ticketId;

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.readAsDataURL(file);
      });

      const apiRes = await apiFetchJson<any>('/api/storage/adapter/upload', {
        method: 'POST',
        headers,
        timeoutMs: 27_000,
        fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 27_000 }),
        body: JSON.stringify({
          fileName: file.name,
          fileData: dataUrl,
          mimeType: file.type || 'image/jpeg',
          fileCategory: 'chat_attachment',
          relatedWoNumber
        })
      });
      const json = apiRes.data;
      if (!apiRes.ok || !json?.success || !json?.metadata) {
        return { success: false, error: apiRes.error || json?.error || `Upload gambar gagal (${apiRes.status})` };
      }

      const storagePath = json.metadata.filePath;
      const downloadUrl =
        json.downloadUrl ||
        `/api/storage/adapter/download?storagePath=${encodeURIComponent(storagePath)}&category=live-chat&woNumber=${encodeURIComponent(relatedWoNumber)}`;

      const attachment: ChatAttachment = {
        id: json.metadata.fileId || `att_${Date.now()}`,
        type: 'image',
        url: downloadUrl,
        downloadUrl,
        storagePath,
        fileName: json.metadata.originalFileName || file.name,
        fileSize: json.metadata.fileSize || file.size,
        mimeType: json.metadata.mimeType || file.type,
        uploadStatus: 'uploaded'
      };
      return { success: true, attachment };
    },
    []
  );

  const getMessagesForTicket = (ticketId: string) => {
    const ticket = tickets.find(t => t.id === ticketId || t.woNumber === ticketId);
    const canonicalId = ticket?.id || ticketId;
    const woUpper = ticket?.woNumber ? String(ticket.woNumber).trim().toUpperCase() : '';
    const seen = new Set<string>();
    return ticketMessages
      .filter(m => {
        if (!m) return false;
        const match =
          m.ticketId === ticketId ||
          m.ticketId === canonicalId ||
          (woUpper && String(m.woNumber || '').trim().toUpperCase() === woUpper);
        if (!match) return false;
        const dedupeKey = m.id || (m.clientMessageId ? `client:${m.clientMessageId}` : '');
        if (dedupeKey) {
          if (seen.has(dedupeKey)) return false;
          seen.add(dedupeKey);
        }
        return true;
      })
      .sort((a, b) => {
        const diff = toSafeMessageTimestampMs(a.timestamp) - toSafeMessageTimestampMs(b.timestamp);
        if (diff !== 0) return diff;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
  };

  const refreshMessagesForTicket = React.useCallback(
    async (
      ticketId: string,
      options?: { signal?: AbortSignal }
    ): Promise<{
      ok?: boolean;
      messages: TicketMessage[];
      hasProgressTrigger: boolean;
      hasMore?: boolean;
      nextCursor?: string | null;
      nextCursorCreatedAt?: string | null;
      nextCursorId?: string | null;
      isComplete?: boolean;
      truncated?: boolean;
      error?: string;
      aborted?: boolean;
    }> => {
      const cleanId = String(ticketId || '').trim();
      if (!cleanId) return { ok: false, messages: [], hasProgressTrigger: false, error: 'ID tiket tidak valid.' };
      if (!hasActiveAuthSession()) {
        return { ok: false, messages: [], hasProgressTrigger: false, error: 'Sesi login tidak aktif.' };
      }

      const matchedTicket = ticketsRef.current.find(t => t.id === cleanId || t.woNumber === cleanId);
      const canonicalId = matchedTicket?.id || cleanId;
      const capturedSessionEpoch = chatRefreshSessionEpochRef.current;
      const reqSeq = ++chatRefreshGlobalSeqRef.current;
      chatRefreshSeqByTicketRef.current.set(canonicalId, reqSeq);
      const headers = getAuthHeaders();

      try {
        const apiRes = await apiFetchJson<any>(
          `/api/tickets/${encodeURIComponent(cleanId)}/messages?limit=${LIVECHAT_INITIAL_HISTORY_LIMIT}&includeCount=false`,
          {
            headers,
            cache: 'no-store',
            timeoutMs: 15_000,
            idempotent: true,
            maxRetries: 0,
            signal: options?.signal,
            fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 15_000 })
          }
        );
        if (
          !isTicketRefreshStillCurrent({
            signalAborted: options?.signal?.aborted,
            apiCancelled: apiRes.cancelled,
            capturedSessionEpoch,
            currentSessionEpoch: chatRefreshSessionEpochRef.current,
            latestSeqForTicket: chatRefreshSeqByTicketRef.current.get(canonicalId),
            requestSeq: reqSeq
          })
        ) {
          return { ok: false, aborted: true, messages: [], hasProgressTrigger: false };
        }

        const data = apiRes.data;
        if (!apiRes.ok || !data?.success || !Array.isArray(data.messages)) {
          return {
            ok: false,
            error: apiRes.error || data?.error || `Gagal memuat percakapan (${apiRes.status || 'network'}).`,
            messages: [],
            hasProgressTrigger: false
          };
        }

        const fetchedMsgs: TicketMessage[] = data.messages;
        const completeness = classifyHistoryResponseCompleteness(data);
        const respHasMore = Boolean(data.hasMore);
        const respNextCursor = typeof data.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
        const respNextCursorCreatedAt =
          typeof data.nextCursorCreatedAt === 'string' && data.nextCursorCreatedAt
            ? data.nextCursorCreatedAt
            : null;
        const respNextCursorId =
          typeof data.nextCursorId === 'string' && data.nextCursorId ? data.nextCursorId : null;
        const existingCursor = ticketPaginationCursorRef.current.get(canonicalId);
        if (respHasMore && (respNextCursor || (respNextCursorCreatedAt && respNextCursorId))) {
          const hasExistingCompositeCursor = Boolean(
            existingCursor &&
              (existingCursor.nextCursor ||
                (existingCursor.nextCursorCreatedAt && existingCursor.nextCursorId))
          );
          // Preserve an already-advanced older-page cursor during reconnect refreshes
          if (!hasExistingCompositeCursor && existingCursor?.hasMore !== false) {
            const savedCursor = {
              hasMore: true,
              nextCursor: respNextCursor,
              nextCursorCreatedAt: respNextCursorCreatedAt,
              nextCursorId: respNextCursorId
            };
            ticketPaginationCursorRef.current.set(canonicalId, savedCursor);
            if (cleanId !== canonicalId) {
              ticketPaginationCursorRef.current.set(cleanId, savedCursor);
            }
          }
        } else if (completeness === 'complete' || !respHasMore) {
          const exhaustedCursor = {
            hasMore: false,
            nextCursor: null,
            nextCursorCreatedAt: null,
            nextCursorId: null
          };
          ticketPaginationCursorRef.current.set(canonicalId, exhaustedCursor);
          if (cleanId !== canonicalId) {
            ticketPaginationCursorRef.current.set(cleanId, exhaustedCursor);
          }
        }
        if (completeness === 'partial') {
          partialHistoryTicketIdsRef.current.add(canonicalId);
          completeHistoryTicketIdsRef.current.delete(canonicalId);
          if (cleanId !== canonicalId) {
            partialHistoryTicketIdsRef.current.add(cleanId);
            completeHistoryTicketIdsRef.current.delete(cleanId);
          }
        } else if (completeness === 'complete') {
          completeHistoryTicketIdsRef.current.add(canonicalId);
          partialHistoryTicketIdsRef.current.delete(canonicalId);
          if (cleanId !== canonicalId) {
            completeHistoryTicketIdsRef.current.add(cleanId);
            partialHistoryTicketIdsRef.current.delete(cleanId);
          }
        } else {
          completeHistoryTicketIdsRef.current.delete(canonicalId);
          if (cleanId !== canonicalId) {
            completeHistoryTicketIdsRef.current.delete(cleanId);
          }
        }
        const staleCutoff = Date.now() - 5 * 60 * 1000;
        fetchedMsgs.forEach(m => {
          if (!m?.id) return;
          const ts = Date.parse(m.timestamp);
          if (!Number.isFinite(ts) || ts < staleCutoff) {
            knownChatMessageIdsRef.current.add(m.id);
          }
        });

        // Bounded refresh MUST merge non-destructively so SSE messages arriving during fetch
        // and previously loaded older pages are never overwritten or deleted.
        commitTicketMessages(prev => mergeTicketMessagesSafe(prev, fetchedMsgs));

        reconcileAuthoritativeTicketCount(canonicalId, data, fetchedMsgs.length);

        triggerDeliveryReceiptsForMessages(fetchedMsgs);
        return {
          ok: true,
          aborted: false,
          messages: fetchedMsgs,
          hasProgressTrigger: Boolean(data.hasProgressTrigger),
          hasMore: respHasMore,
          nextCursor: respNextCursor,
          nextCursorCreatedAt: respNextCursorCreatedAt,
          nextCursorId: respNextCursorId,
          isComplete: data.isComplete === true,
          truncated: data.truncated === true
        };
      } catch (err: any) {
        if (
          options?.signal?.aborted ||
          err?.name === 'AbortError' ||
          capturedSessionEpoch !== chatRefreshSessionEpochRef.current ||
          chatRefreshSeqByTicketRef.current.get(canonicalId) !== reqSeq
        ) {
          return { ok: false, aborted: true, messages: [], hasProgressTrigger: false };
        }
        return {
          ok: false,
          error: err?.message || 'Gagal memuat percakapan dari server.',
          messages: [],
          hasProgressTrigger: false
        };
      }
    },
    [triggerDeliveryReceiptsForMessages]
  );

  const activeScopedTicketLookup = React.useMemo(() => {
    const byId = new Set<string>();
    const woToId = new Map<string, string>();
    for (const t of scopedTickets) {
      if (!t || t.isDeleted || t.isArchived) continue;
      if (t.id) byId.add(t.id);
      if (t.woNumber && t.id) woToId.set(String(t.woNumber).trim().toUpperCase(), t.id);
    }
    return { byId, woToId };
  }, [scopedTickets]);
  activeScopedLookupRef.current = activeScopedTicketLookup;

  const unreadCountsByTicket = React.useMemo(() => {
    return computeEffectiveUnreadCountsByTicket({
      currentUserId: String(currentUser?.id || ''),
      isLoggedIn,
      ticketMessages,
      scopedTickets,
      serverUnreadByTicket,
      locallyReadTicketIds: locallyReadTicketIdsRef.current
    });
  }, [ticketMessages, scopedTickets, serverUnreadByTicket, currentUser?.id, isLoggedIn]);

  const getTicketUnreadCount = (ticketId: string): number => {
    return unreadCountsByTicket[ticketId] || 0;
  };

  const getTicketAuthoritativeChatCount = React.useCallback((ticketId: string): number | null => {
    const cleanId = String(ticketId || '').trim();
    if (!cleanId) return null;
    const ticket = ticketsRef.current.find(t => t.id === cleanId || t.woNumber === cleanId);
    return getAuthoritativeChatMessageCount(ticket || null, ticketChatCountInfoRef.current);
  }, []);

  // ticketMessagesRef is updated synchronously by commitTicketMessages / resetTicketMessages.

  const markTicketMessagesAsRead = React.useCallback((ticketId: string) => {
    const currentUserId = String(currentUserRef.current?.id || '').trim();
    if (!currentUserId || !ticketId) return;

    const matchedTicket = ticketsRef.current.find(t => t.id === ticketId || t.woNumber === ticketId);
    const canonicalId = matchedTicket?.id || ticketId;
    const woUpper = matchedTicket?.woNumber ? String(matchedTicket.woNumber).trim().toUpperCase() : '';
    if (markingReadInFlightRef.current.has(canonicalId)) return;

    const nowIso = new Date().toISOString();
    const modifiedMessageIds = ticketMessagesRef.current
      .filter(m => {
        if (!m) return false;
        const belongs =
          m.ticketId === ticketId ||
          m.ticketId === canonicalId ||
          (woUpper && String(m.woNumber || '').trim().toUpperCase() === woUpper);
        if (!belongs) return false;
        if (String(m.senderId || '').trim() === currentUserId) return false;
        const currentReaders = Array.isArray(m.readBy) ? m.readBy : [];
        return !currentReaders.includes(currentUserId);
      })
      .map(m => m.id)
      .filter((id): id is string => Boolean(id));

    let hasServerUnread = Number(serverUnreadByTicketRef.current?.[canonicalId] || 0) > 0;
    if (!hasServerUnread && woUpper && serverUnreadByTicketRef.current) {
      hasServerUnread = Number(serverUnreadByTicketRef.current[woUpper] || 0) > 0;
    }

    if (modifiedMessageIds.length === 0 && !hasServerUnread) {
      return;
    }

    if (modifiedMessageIds.length > 0) {
      const targetSet = new Set(modifiedMessageIds);
      commitTicketMessages(prev => {
        let changed = false;
        const next = prev.map(m => {
          if (!m.id || !targetSet.has(m.id)) return m;
          const currentReaders = Array.isArray(m.readBy) ? m.readBy : [];
          if (currentReaders.includes(currentUserId)) return m;
          changed = true;
          const currentDelivered = Array.isArray(m.deliveredTo) ? m.deliveredTo : [];
          return {
            ...m,
            deliveredTo: currentDelivered.includes(currentUserId) ? currentDelivered : [...currentDelivered, currentUserId],
            deliveredAt: { ...(m.deliveredAt || {}), [currentUserId]: m.deliveredAt?.[currentUserId] || nowIso },
            readBy: [...currentReaders, currentUserId],
            readAt: { ...(m.readAt || {}), [currentUserId]: nowIso }
          };
        });
        return changed ? next : prev;
      });
    }

    markingReadInFlightRef.current.add(canonicalId);
    locallyReadTicketIdsRef.current.add(canonicalId);
    setServerUnreadByTicket(prev => {
      if (!prev) return prev;
      return { ...prev, [canonicalId]: 0 };
    });

    void supabaseDb
      .markTicketMessagesRead(canonicalId)
      .then(res => {
        markingReadInFlightRef.current.delete(canonicalId);
        locallyReadTicketIdsRef.current.delete(canonicalId);
        if (!res.success) {
          if (modifiedMessageIds.length > 0) {
            const revertSet = new Set(modifiedMessageIds);
            commitTicketMessages(prev =>
              prev.map(m => {
                if (!m.id || !revertSet.has(m.id)) return m;
                const readers = Array.isArray(m.readBy)
                  ? m.readBy.filter(r => r !== currentUserId)
                  : [];
                return { ...m, readBy: readers };
              })
            );
          }
          setUnreadSummaryError(res.error?.message || 'Gagal menyimpan status baca pesan.');
          void refreshLiveChatUnreadSummary({ force: true });
          return;
        }
        setServerUnreadByTicket(prev => (prev ? { ...prev, [canonicalId]: 0 } : prev));
      })
      .catch(() => {
        markingReadInFlightRef.current.delete(canonicalId);
        locallyReadTicketIdsRef.current.delete(canonicalId);
        void refreshLiveChatUnreadSummary({ force: true });
      });
  }, [refreshLiveChatUnreadSummary]);

  // Fallback Live Chat incoming sound & toast for polling / reconnect / newly-assigned WO fetch
  React.useEffect(() => {
    const uid = String(currentUser?.id || '').trim();
    if (!isLoggedIn || !uid || !hasHydratedChatMessagesRef.current) return;
    notifyIncomingChatMessages(ticketMessages);
  }, [ticketMessages, activeScopedTicketLookup, isLoggedIn, currentUser?.id, notifyIncomingChatMessages]);

  const totalLiveChatUnreadCount = React.useMemo(() => {
    return Object.values(unreadCountsByTicket).reduce((sum, count) => sum + count, 0);
  }, [unreadCountsByTicket]);

  const liveChatUnreadTicketsCount = React.useMemo(() => {
    return Object.values(unreadCountsByTicket).filter(count => count > 0).length;
  }, [unreadCountsByTicket]);

  // Ticket CRUD
  const getTicketById = (id: string) => {
    return tickets.find(t => t.id === id);
  };

  const refreshTicketById = async (ticketId: string): Promise<Ticket | null> => {
    const cleanId = String(ticketId || '').trim();
    if (!cleanId) return null;
    try {
      const res = await supabaseDb.getWorkOrderById(cleanId);
      if (!res.success || !res.data || !res.data.id) {
        return null;
      }
      const freshTicket = res.data;
      setTickets(prev => {
        const exists = prev.some(t => t.id === freshTicket.id);
        return exists
          ? prev.map(t => (t.id === freshTicket.id ? { ...t, ...freshTicket } : t))
          : [freshTicket, ...prev];
      });
      return freshTicket;
    } catch (err) {
      console.error('[Supabase] Error refreshing single ticket:', err);
      return null;
    }
  };

  const createTicket = async (data: Omit<Ticket, 'id' | 'createdAt' | 'updatedAt' | 'isArchived'>): Promise<Ticket> => {
    const rawWo = data.woNumber || (data as any).workOrderNumber || '';
    const normWo = normalizeWoNumber(rawWo);

    if (!normWo || !isValidWoNumber(normWo)) {
      toast.error('Gagal membuat WO: Nomor WO tidak valid atau kosong.', 'Validasi Gagal');
      throw new Error(`Nomor WO "${rawWo}" tidak valid.`);
    }

    // Check if WO already exists in current state
    const existing = tickets.find(t => normalizeWoNumber(t.woNumber || (t as any).workOrderNumber) === normWo);
    if (existing) {
      toast.warning(`Work Order ${normWo} sudah terdaftar di database. Duplikasi dicegah.`, 'Duplikasi Dicegah');
      return existing;
    }

    const deterministicId = getDeterministicTicketId(normWo);
    const created: Ticket = {
      ...data,
      id: deterministicId,
      woNumber: normWo,
      workOrderNumber: normWo,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser.name
    };

    const { ticket: processed, logs } = executeWorkflowsOnTicket(
      created,
      'ticket_created',
      workflowRules,
      templates,
      currentUser.name,
      currentUser.role
    );

    setTickets(prev => deduplicateTicketsInMemory([processed, ...prev]));
    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.createWorkOrder(processed);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menyimpan tiket baru');
      }
      const authoritative = res.data && res.data.id ? { ...processed, ...res.data } : processed;
      if (res.data && res.data.id) {
        setTickets(prev => prev.map(t => (t.id === processed.id ? authoritative : t)));
      }
      if (logs.length > 0) {
        setTicketActivities(prev => [...logs, ...prev]);
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog('Ticket Created', 'ticket', processed.id, `Created Work Order ${processed.woNumber} for ${processed.customerName}`);
      return authoritative;
    } catch (e: any) {
      console.warn('[Supabase] Error saving created ticket:', e);
      setTickets(prev => prev.filter(t => t.id !== processed.id));
      setSyncStatus('ERROR');
      const msg = e?.message || String(e || 'Gagal menyimpan Work Order baru ke database.');
      toast.error('Gagal menyimpan Work Order baru ke database: ' + msg, 'Penyimpanan Gagal');
      throw new Error(msg);
    }
  };

  const updateTicket = (
    id: string,
    updates: Partial<Ticket>,
    reason?: string
  ): { success: boolean; error?: string; promise?: Promise<{ success: boolean; error?: string }> } => {
    const existing = getTicketById(id);
    if (!existing) return { success: false, error: 'Tiket tidak ditemukan.' };
    if (existing.isDeleted) {
      return { success: false, error: 'Work Order ini sudah dihapus (soft delete) dan tidak dapat diubah sebelum dipulihkan oleh Superadmin.' };
    }

    // Installer can only update technicalReport and remarks on assigned WO
    if (currentUser.role === 'installer') {
      const myId = String(currentUser.id || '').trim();
      const assignedName = (existing.installerName || '').toLowerCase().trim();
      const currentName = (currentUser.name || '').toLowerCase().trim();
      const assignedById = Boolean(myId && (existing.installerId === myId || existing.assignedTo === myId || existing.assignedToUid === myId));
      if (!assignedById && assignedName !== currentName) {
        return { success: false, error: 'Akses Ditolak: Anda hanya berwenang memperbarui tiket yang ditugaskan kepada akun Anda.' };
      }
      const coreFields: (keyof Ticket)[] = ['woNumber', 'idCustomer', 'customerName', 'customerPhone', 'slotTime', 'contactorName', 'leaderName', 'installerName', 'area'];
      const hasCoreEdits = coreFields.some(f => updates[f] !== undefined && updates[f] !== existing[f]);
      if (hasCoreEdits) {
        return { success: false, error: 'Akses Ditolak: Teknisi hanya diizinkan memperbarui laporan teknis dan status penyelesaian.' };
      }
    } else if (currentUser.role === 'leader') {
      // Leader is specifically authorized to assign/update installerName, slotTime, and remarks
      const allowedKeys = ['installerName', 'slotTime', 'remarksWOInstaller'];
      const updateKeys = Object.keys(updates);
      const hasDisallowedKeys = updateKeys.some(k => !allowedKeys.includes(k));
      if (hasDisallowedKeys) {
        return { success: false, error: 'Akses Ditolak: Leader hanya berwenang menugaskan teknisi, slot waktu, dan catatan pada tiket timnya.' };
      }
    }

    // Strict Rule: Non-leaders cannot modify installerName / installerId
    if ((updates.installerName !== undefined || updates.installerId !== undefined) && currentUser.role !== 'leader') {
      return { success: false, error: 'Akses Ditolak: Hanya Leader yang berwenang melakukan assignment teknisi.' };
    }

    // Strict Rule: Dispatch cannot modify WO Leader / distribution assignment
    if (currentUser.role === 'dispatch') {
      const forbiddenDispatchFields: (keyof Ticket)[] = ['leaderName', 'leaderId', 'corlapName', 'distributionStatus'];
      const hasForbidden = forbiddenDispatchFields.some(f => updates[f] !== undefined && updates[f] !== existing[f]);
      if (hasForbidden) {
        return { success: false, error: 'Akses Ditolak: Dispatch tidak berwenang mengubah distribusi Leader atau assignment WO.' };
      }
    }

    const nextInstallerStatus = updates.installerName
      ? (existing.checkInAt ? existing.statusWOInstaller : 'Assigned')
      : existing.statusWOInstaller;
    const mergedTicket: Ticket = {
      ...existing,
      ...updates,
      statusWOInstaller: nextInstallerStatus,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser.name
    };

    if (updates.slotTime && updates.slotTime !== existing.slotTime) {
      executeWorkflowsOnTicket(mergedTicket, 'slot_time_changed', workflowRules, templates, currentUser.name, currentUser.role);
    }

    if (updates.installerName && updates.installerName !== existing.installerName) {
      const res = executeWorkflowsOnTicket(mergedTicket, 'installer_assigned', workflowRules, templates, currentUser.name, currentUser.role);
      if (res.logs.length > 0) {
        setTicketActivities(act => [...res.logs, ...act]);
      }
    }

    setTickets(prev => prev.map(t => (t.id === id ? mergedTicket : t)));

    setSyncStatus('SYNCING');
    const persistPromise: Promise<{ success: boolean; error?: string; code?: string }> = supabaseDb
      .updateWorkOrder(mergedTicket.id, updates)
      .then((res): { success: boolean; error?: string; code?: string } => {
        if (!res.success) {
          const err: any = new Error(res.error?.message || 'Gagal memperbarui tiket');
          err.code = res.error?.code;
          throw err;
        }
        if (res.data && res.data.id) {
          setTickets(prev => prev.map(t => (t.id === id ? { ...t, ...res.data } : t)));
        }
        setSyncStatus('SAVED');
        setLastSyncTime(new Date().toISOString());
        addAuditLog('Ticket Updated', 'ticket', id, `Updated fields on ticket: ${reason || Object.keys(updates).join(', ')}`);
        return { success: true };
      })
      .catch(e => {
        console.warn('[Supabase] Error updating ticket:', e);
        setTickets(prev => prev.map(t => (t.id === id ? existing : t)));
        setSyncStatus('ERROR');
        const msg = e?.message || String(e || 'Pembaruan gagal');
        const errCode = e?.code;
        if (!notifyGpsVerificationRequiredIfNeeded(errCode, msg)) {
          toast.error('Gagal memperbarui Work Order di Supabase PostgreSQL: ' + msg, 'Pembaruan Gagal');
        }
        return { success: false, code: errCode, error: msg };
      });

    return { success: true, promise: persistPromise };
  };

  const rescheduleOverdueAppointment = async (
    ticketId: string,
    newAppointmentDate: string,
    reason?: string,
    idempotencyKey?: string
  ): Promise<{
    success: boolean;
    ticket?: Ticket;
    newTicket?: Ticket;
    oldTicket?: Ticket;
    oldAppointmentDate?: string | null;
    newAppointmentDate?: string;
    error?: string;
  }> => {
    const cleanId = String(ticketId || '').trim();
    const cleanDate = String(newAppointmentDate || '').trim();
    if (!cleanId) {
      return { success: false, error: 'ID Work Order tidak valid.' };
    }
    if (!cleanDate) {
      return { success: false, error: 'Tanggal Schedule Appointment baru wajib dipilih.' };
    }
    if (currentUser.role === 'installer') {
      const msg = 'Akses Ditolak: Teknisi tidak diizinkan mengubah Schedule Appointment Date.';
      toast.error(msg, 'Akses Ditolak');
      return { success: false, error: msg };
    }
    const existing = getTicketById(cleanId);
    if (currentUser.role === 'leader') {
      const canLeaderReschedule = hasPermission('edit_wo_data') || hasPermission('manage_leader_schedule');
      if (!canLeaderReschedule) {
        const msg = 'Akses Ditolak: Role Leader tidak memiliki izin mengubah jadwal pada konfigurasi RBAC aktif.';
        toast.error(msg, 'Izin Diperlukan');
        return { success: false, error: msg };
      }
      if (existing && !isTicketInLeaderScope(existing, currentUser)) {
        const msg = 'Akses Ditolak: Work Order berada di luar cakupan Contractor dan Area Anda.';
        toast.error(msg, 'Di Luar Cakupan');
        return { success: false, error: msg };
      }
    } else if (currentUser.role === 'dispatch') {
      const canDispatchReschedule = hasPermission('edit_wo_data') || hasPermission('manage_leader_schedule');
      if (!canDispatchReschedule) {
        const msg = 'Akses Ditolak: Role Dispatch tidak memiliki izin perubahan jadwal pada konfigurasi RBAC aktif.';
        toast.error(msg, 'Izin Diperlukan');
        return { success: false, error: msg };
      }
    }

    setSyncStatus('SYNCING');
    try {
      const effectiveIdemKey = idempotencyKey?.trim() || `rs_${cleanId}_${cleanDate}_${Date.now().toString(36)}`;
      const res = await supabaseDb.rescheduleWorkOrderAppointment(cleanId, {
        appointmentDate: cleanDate,
        reason: reason?.trim() || '',
        idempotencyKey: effectiveIdemKey
      });
      if (!res.success || (!res.newTicket && !res.data)) {
        const errMsg = res.error?.message || 'Gagal memproses reschedule Overdue Work Order.';
        setSyncStatus('ERROR');
        toast.error(errMsg, 'Gagal Reschedule WO');
        return { success: false, error: errMsg };
      }

      const newTicket = (res.newTicket || res.data)!;
      const oldTicket = res.oldTicket;
      setTickets(prev => {
        let next = [...prev];
        if (oldTicket) {
          const oldIdx = next.findIndex(t => t.id === oldTicket.id);
          if (oldIdx >= 0) {
            next[oldIdx] = { ...next[oldIdx], ...oldTicket };
          }
        }
        const newIdx = next.findIndex(t => t.id === newTicket.id);
        if (newIdx >= 0) {
          next[newIdx] = { ...next[newIdx], ...newTicket };
        } else {
          next = [newTicket, ...next];
        }
        return next;
      });
      invalidateWoCache();
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());

      const effectiveNewDate = res.newAppointmentDate || newTicket.appointmentDate || cleanDate;
      const effectiveOldDate = res.oldAppointmentDate ?? existing?.appointmentDate ?? null;
      const oldWoLabel = oldTicket?.woNumber || existing?.woNumber || cleanId;

      addAuditLog(
        'Overdue WO Rescheduled',
        'ticket',
        oldWoLabel,
        `WO Overdue ${oldWoLabel} (${effectiveOldDate || '(kosong)'}) di-reschedule → WO baru ${newTicket.woNumber} (${effectiveNewDate}, Tanpa Installer)${reason?.trim() ? ` | Alasan: ${reason.trim()}` : ''}`
      );

      toast.success(
        `WO baru ${newTicket.woNumber} dibuat untuk ${effectiveNewDate} tanpa Installer. WO lama ${oldWoLabel} disimpan sebagai histori.`,
        'WO Baru Hasil Reschedule Dibuat'
      );

      refreshKpiSummary().catch(() => {});
      void refreshActiveTickets().catch(() => {});
      return {
        success: true,
        ticket: newTicket,
        newTicket,
        oldTicket,
        oldAppointmentDate: effectiveOldDate,
        newAppointmentDate: effectiveNewDate
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal memproses reschedule Overdue Work Order.';
      setSyncStatus('ERROR');
      toast.error(errMsg, 'Gagal Reschedule WO');
      return { success: false, error: errMsg };
    }
  };

  const ACTIVE_RESCHEDULE_JOB_STORAGE_KEY = 'mj_active_reschedule_job_v1';

  const saveActiveRescheduleJobToSession = (job: RescheduleJobState | null) => {
    const isTerminal =
      !job || job.status === 'COMPLETED' || job.status === 'PARTIAL_FAILED' || job.status === 'FAILED';
    const payload = isTerminal
      ? ''
      : JSON.stringify({ jobId: job.jobId, source: job.source, updatedAt: job.updatedAt });
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (isTerminal) sessionStorage.removeItem(ACTIVE_RESCHEDULE_JOB_STORAGE_KEY);
        else sessionStorage.setItem(ACTIVE_RESCHEDULE_JOB_STORAGE_KEY, payload);
      }
    } catch {}
    try {
      if (typeof localStorage !== 'undefined') {
        if (isTerminal) localStorage.removeItem(ACTIVE_RESCHEDULE_JOB_STORAGE_KEY);
        else localStorage.setItem(ACTIVE_RESCHEDULE_JOB_STORAGE_KEY, payload);
      }
    } catch {}
  };

  const mergeRescheduleChunkTickets = (newList: Ticket[], oldList: Ticket[]) => {
    if ((!Array.isArray(oldList) || oldList.length === 0) && (!Array.isArray(newList) || newList.length === 0)) {
      return;
    }
    const oldById = new Map<string, Ticket>();
    (oldList || []).forEach(t => {
      if (t?.id) oldById.set(t.id, t);
    });
    setTickets(prev => {
      let next = prev.map(t => (oldById.has(t.id) ? { ...t, ...oldById.get(t.id)! } : t));
      const indexById = new Map<string, number>();
      next.forEach((t, idx) => indexById.set(t.id, idx));
      const prependList: Ticket[] = [];
      for (const nt of newList || []) {
        if (!nt?.id) continue;
        const existingIdx = indexById.get(nt.id);
        if (existingIdx !== undefined) {
          next[existingIdx] = { ...next[existingIdx], ...nt };
        } else {
          prependList.push(nt);
        }
      }
      if (prependList.length > 0) {
        next = [...prependList, ...next];
      }
      return next;
    });
  };

  const jobStateToBulkResponse = (job: RescheduleJobState): BulkRescheduleResponse => ({
    success: job.status === 'COMPLETED',
    allSucceeded: job.status === 'COMPLETED' && job.succeededCount > 0,
    partialSuccess: job.status === 'PARTIAL_FAILED',
    totalSelected: job.totalItems,
    succeededCount: job.succeededCount,
    failedCount: job.failedCount,
    ineligibleCount: job.ineligibleCount,
    newAppointmentDate: job.defaultAppointmentDate || job.items[0]?.newAppointmentDate || '',
    slotTime: job.slotTime || null,
    operationalDateWIB: job.operationalDateWIB,
    results: job.results.map(r => ({
      ticketId: r.ticketId,
      woNumber: r.woNumber,
      customerName: r.customerName,
      oldAppointmentDate: r.oldAppointmentDate ?? null,
      newAppointmentDate: r.newAppointmentDate ?? null,
      status: r.status === 'skipped' ? 'ineligible' : r.status,
      code: r.code,
      error: r.error,
      idempotent: r.idempotent,
      newTicket: r.newWoId ? ({ id: r.newWoId, woNumber: r.newWoNumber || '' } as any) : undefined
    })),
    newTickets: [],
    oldTickets: []
  });

  const runRescheduleJobExecutionLoop = async (
    initialJob: RescheduleJobState,
    options?: { onProgress?: (job: RescheduleJobState) => void }
  ): Promise<{
    success: boolean;
    result?: BulkRescheduleResponse;
    job?: RescheduleJobState;
    needsResume?: boolean;
    error?: string;
    code?: string;
  }> => {
    let latestJob: RescheduleJobState = initialJob;
    saveActiveRescheduleJobToSession(latestJob);
    options?.onProgress?.(latestJob);
    setSyncStatus('SYNCING');

    let safetyLoops = 0;
    const MAX_STEP_ITERATIONS = 400;
    let consecutiveRecoveryFailures = 0;
    let lockContentionWaits = 0;

    while (
      (latestJob.status === 'QUEUED' || latestJob.status === 'PROCESSING') &&
      safetyLoops < MAX_STEP_ITERATIONS
    ) {
      safetyLoops++;
      const stepRes = await supabaseDb.stepRescheduleJob(latestJob.jobId);

      if (stepRes.success && stepRes.data) {
        consecutiveRecoveryFailures = 0;
        lockContentionWaits = 0;
        latestJob = stepRes.data.job;
        saveActiveRescheduleJobToSession(latestJob);
        options?.onProgress?.(latestJob);
        mergeRescheduleChunkTickets(stepRes.data.chunkNewTickets, stepRes.data.chunkOldTickets);
        if (!stepRes.data.inProgress) {
          break;
        }
        continue;
      }

      if (stepRes.httpStatus === 409 && lockContentionWaits < 12) {
        lockContentionWaits++;
        const waitMs = 700 + Math.min(3000, lockContentionWaits * 250) + Math.floor(Math.random() * 300);
        await new Promise(resolve => setTimeout(resolve, waitMs));
        const statusRes = await supabaseDb.getRescheduleJobStatus(latestJob.jobId);
        if (statusRes.success && statusRes.data) {
          latestJob = statusRes.data;
          saveActiveRescheduleJobToSession(latestJob);
          options?.onProgress?.(latestJob);
          if (
            latestJob.status === 'COMPLETED' ||
            latestJob.status === 'PARTIAL_FAILED' ||
            latestJob.status === 'FAILED'
          ) {
            break;
          }
        }
        continue;
      }

      if (stepRes.isTimeoutOrGateway) {
        // Reconcile persisted job checkpoint with exponential backoff + jitter before taking any retry decision
        let reconciled: RescheduleJobState | null = null;
        for (let poll = 0; poll < 4; poll++) {
          const pollDelayMs = Math.min(8000, 1000 * Math.pow(2, poll)) + Math.floor(Math.random() * 400);
          await new Promise(resolve => setTimeout(resolve, pollDelayMs));
          const statusRes = await supabaseDb.getRescheduleJobStatus(latestJob.jobId);
          if (statusRes.success && statusRes.data) {
            reconciled = statusRes.data;
            break;
          }
        }

        if (reconciled) {
          latestJob = reconciled;
          saveActiveRescheduleJobToSession(latestJob);
          options?.onProgress?.(latestJob);
          if (latestJob.status === 'COMPLETED' || latestJob.status === 'PARTIAL_FAILED' || latestJob.status === 'FAILED') {
            break;
          }
          consecutiveRecoveryFailures++;
          if (consecutiveRecoveryFailures >= 5) {
            const msg = `Koneksi ke gateway timeout berulang saat memproses sisa WO (${latestJob.processedCount}/${latestJob.totalItems} selesai). Klik Lanjutkan untuk melanjutkan sisa job.`;
            setSyncStatus('ERROR');
            toast.warning(msg, 'Job Dapat Dilanjutkan');
            return {
              success: false,
              job: latestJob,
              needsResume: true,
              error: msg,
              code: 'JOB_INTERRUPTED_RESUMABLE'
            };
          }
          const resumeDelayMs = Math.min(6000, 800 * Math.pow(2, consecutiveRecoveryFailures - 1)) + Math.floor(Math.random() * 300);
          await new Promise(resolve => setTimeout(resolve, resumeDelayMs));
          continue;
        }

        const msg = `Koneksi terputus saat memproses batch (${latestJob.processedCount}/${latestJob.totalItems} tercatat). Progress aman di server — gunakan Lanjutkan Job untuk menyambung sisa WO.`;
        setSyncStatus('ERROR');
        toast.warning(msg, 'Job Tersimpan & Dapat Dilanjutkan');
        return {
          success: false,
          job: latestJob,
          needsResume: true,
          error: msg,
          code: 'JOB_INTERRUPTED_RESUMABLE'
        };
      }

      const errMsg = stepRes.error?.message || 'Gagal mengeksekusi batch Reschedule.';
      setSyncStatus('ERROR');
      toast.error(errMsg, 'Bulk Reschedule Gagal');
      return {
        success: false,
        job: latestJob,
        error: errMsg,
        code: stepRes.error?.code
      };
    }

    saveActiveRescheduleJobToSession(latestJob);
    invalidateWoCache();

    const bulkData = jobStateToBulkResponse(latestJob);

    if (latestJob.succeededCount > 0) {
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog(
        latestJob.source === 'superadmin_import' ? 'Overdue WO Import Rescheduled' : 'Overdue WO Bulk Rescheduled',
        'ticket',
        latestJob.jobId,
        `${latestJob.source === 'superadmin_import' ? 'Import Reschedule' : 'Bulk Reschedule'} → ${latestJob.succeededCount}/${latestJob.totalItems} berhasil, ${latestJob.ineligibleCount} tidak memenuhi syarat, ${latestJob.failedCount} gagal.`
      );
      refreshKpiSummary().catch(() => {});
      void refreshActiveTickets().catch(() => {});
    } else {
      setSyncStatus('ERROR');
    }

    if (latestJob.status === 'COMPLETED' && latestJob.succeededCount > 0) {
      toast.success(
        `${latestJob.succeededCount} WO baru hasil reschedule dibuat${latestJob.defaultAppointmentDate ? ` untuk ${latestJob.defaultAppointmentDate}` : ''} (Tanpa Installer).`,
        latestJob.source === 'superadmin_import' ? 'Import Reschedule Selesai' : 'Bulk Reschedule Berhasil'
      );
    } else if (latestJob.status === 'PARTIAL_FAILED' || latestJob.succeededCount > 0) {
      toast.warning(
        `${latestJob.succeededCount} WO berhasil di-reschedule, ${latestJob.ineligibleCount} tidak memenuhi syarat, ${latestJob.failedCount} gagal.`,
        'Reschedule Selesai Sebagian'
      );
    } else {
      toast.error(
        `Tidak ada WO yang berhasil di-reschedule (${latestJob.ineligibleCount} tidak memenuhi syarat, ${latestJob.failedCount} gagal).`,
        'Reschedule Gagal'
      );
    }

    return {
      success: true,
      result: bulkData,
      job: latestJob
    };
  };

  const bulkRescheduleOverdueAppointments = async (
    ticketIds: string[],
    newAppointmentDate: string,
    options?: {
      reason?: string;
      slotTime?: string;
      idempotencyKey?: string;
      onProgress?: (job: RescheduleJobState) => void;
    }
  ): Promise<{
    success: boolean;
    result?: BulkRescheduleResponse;
    job?: RescheduleJobState;
    needsResume?: boolean;
    error?: string;
    code?: string;
  }> => {
    const cleanIds = Array.from(
      new Set((ticketIds || []).map(id => String(id || '').trim()).filter(Boolean))
    );
    const cleanDate = String(newAppointmentDate || '').trim();
    if (cleanIds.length === 0) {
      return { success: false, error: 'Pilih minimal 1 Work Order Overdue.', code: 'EMPTY_TICKET_IDS' };
    }
    if (!cleanDate) {
      return { success: false, error: 'Tanggal Schedule Appointment baru wajib dipilih.', code: 'INVALID_DATE_FORMAT' };
    }
    if (currentUser.role === 'installer') {
      const msg = 'Akses Ditolak: Teknisi tidak diizinkan mengubah Schedule Appointment Date.';
      toast.error(msg, 'Akses Ditolak');
      return { success: false, error: msg, code: 'FORBIDDEN_RESCHEDULE_INSTALLER' };
    }
    if (currentUser.role === 'leader' || currentUser.role === 'dispatch') {
      const canReschedule = hasPermission('edit_wo_data') || hasPermission('manage_leader_schedule');
      if (!canReschedule) {
        const msg = `Akses Ditolak: Role ${currentUser.role} tidak memiliki izin mengubah jadwal pada konfigurasi RBAC aktif.`;
        toast.error(msg, 'Izin Diperlukan');
        return { success: false, error: msg, code: 'DYNAMIC_PERMISSION_DENIED' };
      }
    } else if (currentUser.role !== 'super_admin') {
      const msg = 'Akses Ditolak: Role Anda tidak memiliki wewenang melakukan Bulk Reschedule.';
      toast.error(msg, 'Akses Ditolak');
      return { success: false, error: msg, code: 'FORBIDDEN_ROLE' };
    }

    setSyncStatus('SYNCING');
    try {
      const effectiveIdemKey =
        options?.idempotencyKey?.trim() ||
        `bulk_rs_${cleanDate}_${cleanIds.length}_${Date.now().toString(36)}`;
      const startRes = await supabaseDb.startRescheduleJob({
        ticketIds: cleanIds,
        appointmentDate: cleanDate,
        reason: options?.reason?.trim() || '',
        slotTime: options?.slotTime?.trim() || undefined,
        idempotencyKey: effectiveIdemKey
      });

      if (!startRes.success || !startRes.data?.job) {
        const errMsg = startRes.error?.message || 'Gagal memulai job Bulk Reschedule Overdue Work Order.';
        setSyncStatus('ERROR');
        toast.error(errMsg, 'Bulk Reschedule Gagal');
        return { success: false, error: errMsg, code: startRes.error?.code };
      }

      return await runRescheduleJobExecutionLoop(startRes.data.job, {
        onProgress: options?.onProgress
      });
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal memproses Bulk Reschedule Overdue Work Order.';
      setSyncStatus('ERROR');
      toast.error(errMsg, 'Bulk Reschedule Gagal');
      return { success: false, error: errMsg };
    }
  };

  const previewOverdueImportReschedule = async (payload: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
  }): Promise<{
    success: boolean;
    preview?: RescheduleImportPreviewResponse;
    error?: string;
    code?: string;
  }> => {
    if (currentUser.role !== 'super_admin') {
      const msg = 'Akses Ditolak: Fitur Import Reschedule Massal khusus untuk Superadmin.';
      toast.error(msg, 'Akses Ditolak');
      return { success: false, error: msg, code: 'FORBIDDEN_ROLE' };
    }
    const res = await supabaseDb.previewOverdueImportReschedule(payload);
    if (!res.success || !res.data) {
      return {
        success: false,
        error: res.error?.message || 'Gagal memvalidasi file Import Reschedule.',
        code: res.error?.code
      };
    }
    return { success: true, preview: res.data };
  };

  const startOverdueImportReschedule = async (payload: {
    fileName?: string;
    rows: RescheduleImportParsedRowInput[];
    reason?: string;
    idempotencyKey?: string;
    onProgress?: (job: RescheduleJobState) => void;
  }): Promise<{
    success: boolean;
    result?: BulkRescheduleResponse;
    job?: RescheduleJobState;
    needsResume?: boolean;
    error?: string;
    code?: string;
  }> => {
    if (currentUser.role !== 'super_admin') {
      const msg = 'Akses Ditolak: Fitur Import Reschedule Massal khusus untuk Superadmin.';
      toast.error(msg, 'Akses Ditolak');
      return { success: false, error: msg, code: 'FORBIDDEN_ROLE' };
    }
    setSyncStatus('SYNCING');
    try {
      const startRes = await supabaseDb.startOverdueImportReschedule({
        fileName: payload.fileName,
        rows: payload.rows,
        reason: payload.reason,
        idempotencyKey: payload.idempotencyKey
      });
      if (!startRes.success || !startRes.data?.job) {
        const errMsg = startRes.error?.message || 'Gagal memulai Import Reschedule Massal.';
        setSyncStatus('ERROR');
        toast.error(errMsg, 'Import Reschedule Gagal');
        return { success: false, error: errMsg, code: startRes.error?.code };
      }
      return await runRescheduleJobExecutionLoop(startRes.data.job, {
        onProgress: payload.onProgress
      });
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal memproses Import Reschedule Massal.';
      setSyncStatus('ERROR');
      toast.error(errMsg, 'Import Reschedule Gagal');
      return { success: false, error: errMsg };
    }
  };

  const resumeRescheduleJob = async (
    jobId: string,
    options?: { onProgress?: (job: RescheduleJobState) => void }
  ) => {
    const statusRes = await supabaseDb.getRescheduleJobStatus(jobId);
    if (!statusRes.success || !statusRes.data) {
      const errMsg = statusRes.error?.message || 'Gagal memuat status job Reschedule untuk dilanjutkan.';
      toast.error(errMsg, 'Gagal Melanjutkan Job');
      return { success: false, error: errMsg, code: statusRes.error?.code };
    }
    return await runRescheduleJobExecutionLoop(statusRes.data, options);
  };

  const retryFailedRescheduleJob = async (
    jobId: string,
    options?: { onProgress?: (job: RescheduleJobState) => void }
  ) => {
    const retryStart = await supabaseDb.retryFailedRescheduleJob(jobId);
    if (!retryStart.success || !retryStart.data?.job) {
      const errMsg = retryStart.error?.message || 'Gagal menyiapkan retry WO yang gagal.';
      toast.error(errMsg, 'Retry Gagal');
      return { success: false, error: errMsg, code: retryStart.error?.code };
    }
    return await runRescheduleJobExecutionLoop(retryStart.data.job, options);
  };

  const fetchActiveRescheduleJobs = async (onlyActive: boolean = true): Promise<RescheduleJobState[]> => {
    if (currentUser.role === 'installer') return [];
    const res = await supabaseDb.listActiveRescheduleJobs(onlyActive);
    if (res.success && Array.isArray(res.data)) {
      return res.data;
    }
    return [];
  };

  const assignTicketPersonnel = async (
    ticketId: string,
    _leaderName?: string,
    installerName?: string,
    installerId?: string,
    slotTime?: string,
    options?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ): Promise<AssignmentActionResult> => {
    const isSuperAdminOperator = currentUser.role === 'super_admin';
    if (currentUser.role !== 'leader' && !isSuperAdminOperator) {
      const errMsg = 'Akses Ditolak: Hanya Leader atau Superadmin yang berwenang melakukan assignment teknisi.';
      addAuditLog(
        'Unauthorized Technician Assignment Blocked',
        'ticket',
        ticketId,
        `Penugasan teknisi ditolak: Hanya Leader atau Superadmin yang berwenang menugaskan WO ke teknisi. Operator: ${currentUser.name} (${currentUser.role})`
      );
      toast.error(errMsg, 'Otoritas Dibatasi');
      return { success: false, count: 0, error: errMsg, code: 'REQUIRE_LEADER_ROLE', httpStatus: 403 };
    }

    if (typeof ticketId !== 'string' || !ticketId.trim()) {
      const errMsg = 'ID Work Order tidak valid.';
      toast.error(errMsg, 'Validasi Gagal');
      return { success: false, count: 0, error: errMsg };
    }

    const targetTicket = getTicketById(ticketId) || (await refreshTicketById(ticketId));
    if (!targetTicket) {
      const errMsg = `Work Order (${ticketId}) tidak ditemukan di sistem.`;
      toast.error(errMsg, 'Penugasan Gagal');
      return { success: false, count: 0, error: errMsg };
    }

    if (typeof targetTicket.woNumber !== 'string' || !targetTicket.woNumber.trim()) {
      const errMsg = `Work Order (${targetTicket.id}) tidak memiliki Nomor WO yang valid.`;
      toast.error(errMsg, 'Validasi Gagal');
      return { success: false, count: 0, error: errMsg };
    }

    const unassignedCheck = isTicketUnassignedForInitialAssign(targetTicket);
    if (!unassignedCheck.unassigned) {
      const errMsg = unassignedCheck.reason || `Work Order ${targetTicket.woNumber} tidak berstatus Unassigned.`;
      toast.error(errMsg, 'Penugasan Ditolak');
      return { success: false, count: 0, error: errMsg };
    }

    // Verify Contractor (ID or free-text name) & Area scope of Leader (Superadmin is global)
    if (!isSuperAdminOperator && !isTicketInLeaderScope(targetTicket, currentUser)) {
      const errMsg = `Akses Ditolak: WO ${targetTicket.woNumber} berada di luar cakupan Contractor/Area Anda (${currentUser.contractor || currentUser.contractorId || '-'}).`;
      toast.error(errMsg, 'Di Luar Cakupan');
      return { success: false, count: 0, error: errMsg };
    }

    // Validate active installer ID & account
    const cleanInstName = typeof installerName === 'string' ? installerName.trim() : '';
    const cleanInstId = typeof installerId === 'string' ? installerId.trim() : '';
    if (!cleanInstName && !cleanInstId) {
      const errMsg = 'Nama atau ID teknisi tujuan wajib dipilih.';
      toast.error(errMsg, 'Validasi Gagal');
      return { success: false, count: 0, error: errMsg };
    }

    const matchedInstaller = resolveTargetInstallerClient(
      users,
      cleanInstName,
      isSuperAdminOperator ? undefined : currentUser.contractorId,
      isSuperAdminOperator ? undefined : currentUser.contractor,
      cleanInstId || undefined
    );
    if (!matchedInstaller) {
      const errMsg = `Akun teknisi "${cleanInstName || cleanInstId}" tidak ditemukan di direktori Installer aktif.`;
      toast.error(errMsg, 'Teknisi Tidak Valid');
      return { success: false, count: 0, error: errMsg };
    }
    if (!matchedInstaller.id || /^inst-\d{10,}$/.test(String(matchedInstaller.id).trim())) {
      const errMsg = `Akun teknisi "${matchedInstaller.name}" tidak memiliki ID akun Supabase yang valid.`;
      toast.error(errMsg, 'Teknisi Tidak Valid');
      return { success: false, count: 0, error: errMsg };
    }
    if (matchedInstaller.active === false || matchedInstaller.isDeleted || matchedInstaller.isArchived) {
      const errMsg = `Teknisi ${matchedInstaller.name} sedang tidak aktif atau dihapus dari sistem.`;
      toast.error(errMsg, 'Teknisi Nonaktif');
      return { success: false, count: 0, error: errMsg };
    }
    if (
      !isSuperAdminOperator &&
      (currentUser.contractorId || currentUser.contractor) &&
      !isContractorScopeMatchClient(
        currentUser.contractorId,
        currentUser.contractor,
        matchedInstaller.contractorId,
        matchedInstaller.contractor
      )
    ) {
      const errMsg = `Teknisi ${matchedInstaller.name} berasal dari vendor lain (${matchedInstaller.contractor || matchedInstaller.contractorId || '-'}).`;
      toast.error(errMsg, 'Di Luar Cakupan');
      return { success: false, count: 0, error: errMsg };
    }

    const resolvedInstName = matchedInstaller.name;
    const resolvedInstId = matchedInstaller.id;
    const cleanSlotTime = typeof slotTime === 'string' && slotTime.trim() ? slotTime.trim() : undefined;

    if (inFlightAssignmentKeysRef.current.has(ticketId)) {
      const errMsg = `Penugasan untuk WO ${targetTicket.woNumber} sedang diproses. Mohon tunggu hingga selesai.`;
      toast.info(errMsg, 'Sedang Diproses');
      return { success: false, count: 0, error: errMsg };
    }

    inFlightAssignmentKeysRef.current.add(ticketId);
    setSyncStatus('SYNCING');
    const idempotencyKey = `assign_${ticketId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    try {
      const apiRes = await apiFetchJson<any>('/api/tickets/assign', {
        method: 'POST',
        headers: getAuthHeaders(),
        timeoutMs: HEAVY_API_TIMEOUT_MS,
        fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: HEAVY_API_TIMEOUT_MS }),
        body: JSON.stringify({
          ticketId: targetTicket.id,
          woNumber: targetTicket.woNumber,
          installerName: resolvedInstName,
          installerId: resolvedInstId,
          installerContact: matchedInstaller.phone,
          requireUnassigned: true,
          idempotencyKey,
          ...(cleanSlotTime ? { slotTime: cleanSlotTime } : {}),
          ...(options?.leaveOverride
            ? { leaveOverride: true, leaveOverrideReason: options.leaveOverrideReason || '' }
            : {})
        })
      });
      const json = apiRes.data || {};
      if (!apiRes.ok || !json.success) {
        const failedArr = Array.isArray(json?.failed) ? json.failed : [];
        const leaveDetail =
          json?.details ||
          failedArr.find((f: any) => f?.code === 'INSTALLER_ON_LEAVE' && f?.details)?.details;
        const resolvedCode = String(
          json?.code ||
            apiRes.code ||
            (leaveDetail ? 'INSTALLER_ON_LEAVE' : '') ||
            ''
        ).trim();
        const detailedErr = apiRes.isHtmlError || apiRes.timedOut || apiRes.status === 0
          ? (apiRes.error || 'Gagal menghubungi server penugasan.')
          : resolvedCode === 'INSTALLER_ON_LEAVE' && (json?.error || apiRes.error)
          ? String(json?.error || apiRes.error)
          : formatAssignmentFailureMessage({
              failed: json?.failed,
              topLevelError: json?.error || apiRes.error,
              topLevelMessage: json?.message,
              topLevelCode: resolvedCode || undefined,
              requestId: json?.requestId,
              totalCount: 1,
              httpStatus: apiRes.status
            });
        setSyncStatus('ERROR');
        if (resolvedCode !== 'INSTALLER_ON_LEAVE') {
          toast.error(detailedErr, 'Penugasan Gagal');
        }
        return {
          success: false,
          count: 0,
          failedCount: 1,
          error: detailedErr,
          code: resolvedCode || undefined,
          httpStatus: apiRes.status,
          details: leaveDetail,
          requestId: json?.requestId,
          failed: json?.failed
        };
      }

      const authoritativeWo: Ticket | undefined =
        json.ticket ||
        (Array.isArray(json.workOrders) ? json.workOrders.find((w: any) => w?.id === ticketId) : undefined);

      if (!authoritativeWo || !authoritativeWo.id) {
        const errMsg = 'Server tidak mengembalikan konfirmasi data Work Order yang tersimpan.';
        setSyncStatus('ERROR');
        toast.error(errMsg, 'Penugasan Gagal');
        return { success: false, count: 0, failedCount: 1, error: errMsg, requestId: json?.requestId };
      }

      let committedWo: Ticket = {
        ...targetTicket,
        ...authoritativeWo
      };
      try {
        const wfRes = executeWorkflowsOnTicket(
          committedWo,
          'installer_assigned',
          workflowRules,
          templates,
          currentUser.name,
          currentUser.role
        );
        if (wfRes.logs.length > 0) {
          setTicketActivities(act => [...wfRes.logs, ...act]);
        }
        committedWo = {
          ...wfRes.ticket,
          ...authoritativeWo
        };
      } catch (wfErr) {
        console.warn('[WO_ASSIGN] Post-commit workflow execution warning:', wfErr);
      }

      setTickets(prev => {
        const exists = prev.some(t => t.id === ticketId);
        return exists
          ? prev.map(t => (t.id === ticketId ? { ...t, ...committedWo } : t))
          : [committedWo, ...prev];
      });
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog(
        'Personnel Assigned',
        'ticket',
        ticketId,
        `Leader ${currentUser.name} assigned Installer: ${committedWo.installerName || resolvedInstName} (${resolvedInstId})`
      );
      toast.success(
        `Teknisi ${committedWo.installerName || resolvedInstName} berhasil ditugaskan ke WO ${targetTicket.woNumber}!`,
        'Penugasan Berhasil'
      );
      return {
        success: true,
        count: 1,
        requestId: json?.requestId,
        workOrders: [committedWo]
      };
    } catch (err: any) {
      setSyncStatus('ERROR');
      const errMsg = formatApiTransportError(err, 'Gagal menghubungi server penugasan.').message;
      toast.error(errMsg, 'Penugasan Gagal');
      return { success: false, count: 0, failedCount: 1, error: errMsg };
    } finally {
      inFlightAssignmentKeysRef.current.delete(ticketId);
    }
  };

  const bulkAssignPersonnel = async (
    ticketIds: string[],
    _leaderName?: string,
    installerName?: string,
    slotTime?: string,
    remarks?: string,
    installerId?: string,
    options?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ): Promise<AssignmentActionResult> => {
    const isSuperAdminOperator = currentUser.role === 'super_admin';
    if (currentUser.role !== 'leader' && !isSuperAdminOperator) {
      const errMsg = 'Akses Ditolak: Hanya Leader atau Superadmin yang berwenang menugaskan WO ke teknisi.';
      addAuditLog(
        'Unauthorized Bulk Technician Assignment Blocked',
        'ticket',
        'bulk',
        `Penugasan massal teknisi ditolak: Hanya Leader atau Superadmin yang berwenang menugaskan WO ke teknisi. Operator: ${currentUser.name} (${currentUser.role})`
      );
      toast.error(errMsg, 'Otoritas Dibatasi');
      return { success: false, count: 0, error: errMsg, code: 'REQUIRE_LEADER_ROLE', httpStatus: 403 };
    }

    const rawTicketIds = Array.isArray(ticketIds) ? ticketIds : [];
    if (rawTicketIds.some(id => id !== null && id !== undefined && typeof id !== 'string')) {
      const errMsg = 'Format ID Work Order yang dipilih tidak valid.';
      toast.error(errMsg, 'Validasi Gagal');
      return { success: false, count: 0, error: errMsg };
    }
    const cleanIds = Array.from(
      new Set(rawTicketIds.filter((id): id is string => typeof id === 'string').map(id => id.trim()).filter(Boolean))
    );
    if (cleanIds.length === 0) {
      const errMsg = 'Pilih minimal 1 Work Order yang akan ditugaskan.';
      toast.warning(errMsg, 'Pilih Work Order');
      return { success: false, count: 0, error: errMsg };
    }

    const cleanInstName = typeof installerName === 'string' ? installerName.trim() : '';
    const cleanInstId = typeof installerId === 'string' ? installerId.trim() : '';
    if (!cleanInstName && !cleanInstId) {
      const errMsg = 'Teknisi tujuan penugasan wajib dipilih.';
      toast.warning(errMsg, 'Validasi Gagal');
      return { success: false, count: 0, error: errMsg };
    }

    const matchedInstaller = resolveTargetInstallerClient(
      users,
      cleanInstName,
      isSuperAdminOperator ? undefined : currentUser.contractorId,
      isSuperAdminOperator ? undefined : currentUser.contractor,
      cleanInstId || undefined
    );
    if (!matchedInstaller) {
      const errMsg = `Akun teknisi "${cleanInstName || cleanInstId}" tidak ditemukan di direktori Installer aktif.`;
      toast.error(errMsg, 'Teknisi Tidak Valid');
      return { success: false, count: 0, error: errMsg };
    }
    if (!matchedInstaller.id || /^inst-\d{10,}$/.test(String(matchedInstaller.id).trim())) {
      const errMsg = `Akun teknisi "${matchedInstaller.name}" tidak memiliki ID akun Supabase yang valid.`;
      toast.error(errMsg, 'Teknisi Tidak Valid');
      return { success: false, count: 0, error: errMsg };
    }
    if (matchedInstaller.active === false || matchedInstaller.isDeleted || matchedInstaller.isArchived) {
      const errMsg = `Teknisi ${matchedInstaller.name} sedang tidak aktif atau dihapus dari sistem.`;
      toast.error(errMsg, 'Teknisi Nonaktif');
      return { success: false, count: 0, error: errMsg };
    }
    if (
      !isSuperAdminOperator &&
      (currentUser.contractorId || currentUser.contractor) &&
      !isContractorScopeMatchClient(
        currentUser.contractorId,
        currentUser.contractor,
        matchedInstaller.contractorId,
        matchedInstaller.contractor
      )
    ) {
      const errMsg = `Teknisi ${matchedInstaller.name} berasal dari vendor lain (${matchedInstaller.contractor || matchedInstaller.contractorId || '-'}).`;
      toast.error(errMsg, 'Di Luar Cakupan');
      return { success: false, count: 0, error: errMsg };
    }

    const currentTicketsMap = new Map<string, Ticket>(
      (ticketsRef.current || []).map(t => [t.id, t])
    );
    const targetTickets: Ticket[] = [];
    for (const id of cleanIds) {
      const t = currentTicketsMap.get(id) || (await refreshTicketById(id));
      if (!t) {
        const errMsg = `Work Order (${id}) tidak ditemukan di daftar aktif. Silakan muat ulang data.`;
        toast.error(errMsg, 'WO Tidak Ditemukan');
        return { success: false, count: 0, error: errMsg };
      }
      if (typeof t.woNumber !== 'string' || !t.woNumber.trim()) {
        const errMsg = `Work Order (${t.id}) tidak memiliki Nomor WO yang valid.`;
        toast.error(errMsg, 'Validasi Gagal');
        return { success: false, count: 0, error: errMsg };
      }
      if (!isSuperAdminOperator && !isTicketInLeaderScope(t, currentUser)) {
        const errMsg = `Akses Ditolak: WO ${t.woNumber} berada di luar cakupan Contractor/Area Anda.`;
        toast.error(errMsg, 'Di Luar Cakupan');
        return { success: false, count: 0, error: errMsg };
      }
      const unassignedCheck = isTicketUnassignedForInitialAssign(t);
      if (!unassignedCheck.unassigned) {
        const errMsg = unassignedCheck.reason || `WO ${t.woNumber} tidak berstatus Unassigned.`;
        toast.error(errMsg, 'Penugasan Ditolak');
        return { success: false, count: 0, error: errMsg };
      }
      targetTickets.push(t);
    }

    const lockedId = targetTickets.find(t => inFlightAssignmentKeysRef.current.has(t.id));
    if (lockedId) {
      const errMsg = `Penugasan untuk WO ${lockedId.woNumber || lockedId.id} masih sedang diproses. Mohon tunggu sebentar.`;
      toast.info(errMsg, 'Sedang Diproses');
      return { success: false, count: 0, error: errMsg };
    }

    const resolvedInstName = typeof matchedInstaller.name === 'string' && matchedInstaller.name.trim()
      ? matchedInstaller.name.trim()
      : cleanInstName;
    const resolvedInstId = typeof matchedInstaller.id === 'string' ? matchedInstaller.id.trim() : '';
    if (!resolvedInstId || !resolvedInstName) {
      const errMsg = 'Data akun teknisi tidak valid (ID atau nama teknisi kosong).';
      toast.error(errMsg, 'Teknisi Tidak Valid');
      return { success: false, count: 0, error: errMsg };
    }
    const cleanSlotTime = typeof slotTime === 'string' && slotTime.trim() ? slotTime.trim() : undefined;
    const cleanRemarks = typeof remarks === 'string' && remarks.trim() ? remarks.trim() : undefined;
    const cleanInstContact = typeof matchedInstaller.phone === 'string' && matchedInstaller.phone.trim() ? matchedInstaller.phone.trim() : undefined;

    targetTickets.forEach(t => inFlightAssignmentKeysRef.current.add(t.id));
    setSyncStatus('SYNCING');
    const idempotencyKey = `bulk_assign_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    try {
      const apiRes = await apiFetchJson<any>('/api/tickets/assign', {
        method: 'POST',
        headers: getAuthHeaders(),
        timeoutMs: 28_000,
        fetchImpl: (u, i) => authenticatedFetch(u, i, { timeoutMs: 28_000 }),
        body: JSON.stringify({
          ticketIds: targetTickets.map(t => t.id),
          installerName: resolvedInstName,
          installerId: resolvedInstId,
          ...(cleanInstContact ? { installerContact: cleanInstContact } : {}),
          ...(cleanSlotTime ? { slotTime: cleanSlotTime } : {}),
          ...(cleanRemarks ? { remarks: cleanRemarks } : {}),
          ...(options?.leaveOverride
            ? { leaveOverride: true, leaveOverrideReason: options.leaveOverrideReason || '' }
            : {}),
          requireUnassigned: true,
          idempotencyKey
        })
      });
      const json = apiRes.data || {};
      const returnedWorkOrders: Ticket[] = Array.isArray(json.workOrders)
        ? json.workOrders
        : json.ticket
        ? [json.ticket]
        : [];
      const returnedById = new Map<string, Ticket>(
        returnedWorkOrders.filter(w => w?.id).map(w => [w.id, w])
      );

      if (!apiRes.ok || !json.success) {
        const failedEntries = Array.isArray(json.failed) ? json.failed : [];
        const leaveDetail =
          json?.details ||
          failedEntries.find((f: any) => f?.code === 'INSTALLER_ON_LEAVE' && f?.details)?.details;
        const resolvedCode = String(
          json?.code ||
            apiRes.code ||
            (leaveDetail ? 'INSTALLER_ON_LEAVE' : '') ||
            ''
        ).trim();
        const failedIds = new Set<string>(
          failedEntries.length > 0
            ? failedEntries.map((f: any) => String(f.id || '')).filter(Boolean)
            : targetTickets
                .filter(t => !returnedById.has(t.id))
                .map(t => t.id)
        );
        if (failedIds.size === 0) {
          targetTickets.forEach(t => failedIds.add(t.id));
        }

        // Only update rows confirmed persisted by Supabase; keep failed rows strictly unchanged (Unassigned)
        if (returnedById.size > 0) {
          setTickets(prev =>
            prev.map(t => (returnedById.has(t.id) ? { ...t, ...returnedById.get(t.id)! } : t))
          );
          scheduleKpiRefreshRef.current?.();
        }
        setSyncStatus('ERROR');

        const okCount = returnedById.size;
        const detailedError = apiRes.isHtmlError || apiRes.timedOut || apiRes.status === 0
          ? (apiRes.error || 'Koneksi timeout saat memproses penugasan massal.')
          : resolvedCode === 'INSTALLER_ON_LEAVE' && (json?.error || apiRes.error)
          ? String(json?.error || apiRes.error)
          : formatAssignmentFailureMessage({
              failed: failedEntries,
              topLevelError: json?.error || apiRes.error,
              topLevelMessage: json?.message,
              topLevelCode: resolvedCode || undefined,
              requestId: json?.requestId,
              totalCount: targetTickets.length,
              successCount: okCount,
              httpStatus: apiRes.status
            });
        if (resolvedCode !== 'INSTALLER_ON_LEAVE') {
          if (okCount > 0) {
            toast.warning(detailedError, 'Penugasan Sebagian Selesai');
          } else {
            toast.error(detailedError, 'Penugasan Massal Gagal');
          }
        }
        return {
          success: false,
          count: okCount,
          failedCount: failedIds.size,
          error: detailedError,
          code: resolvedCode || undefined,
          httpStatus: apiRes.status,
          details: leaveDetail,
          requestId: json?.requestId,
          workOrders: returnedWorkOrders,
          failed: failedEntries
        };
      }

      if (returnedById.size === 0) {
        const errMsg = 'Server tidak mengembalikan konfirmasi data Work Order yang tersimpan.';
        setSyncStatus('ERROR');
        toast.error(errMsg, 'Penugasan Massal Gagal');
        return {
          success: false,
          count: 0,
          failedCount: targetTickets.length,
          error: errMsg,
          requestId: json?.requestId
        };
      }

      const workflowLogs: TicketActivity[] = [];
      const committedById = new Map<string, Ticket>();
      for (const wo of returnedWorkOrders) {
        const prevItem = currentTicketsMap.get(wo.id);
        const baseMerged = { ...(prevItem || {}), ...wo } as Ticket;
        try {
          const wfRes = executeWorkflowsOnTicket(
            baseMerged,
            'installer_assigned',
            workflowRules,
            templates,
            currentUser.name,
            currentUser.role
          );
          if (wfRes.logs.length > 0) workflowLogs.push(...wfRes.logs);
          committedById.set(wo.id, { ...wfRes.ticket, ...wo });
        } catch (wfErr) {
          console.warn(`[WO_BULK_ASSIGN] Post-commit workflow execution warning for ${wo.id}:`, wfErr);
          committedById.set(wo.id, baseMerged);
        }
      }

      if (workflowLogs.length > 0) {
        setTicketActivities(act => [...workflowLogs, ...act]);
      }
      setTickets(prev => {
        const updated = prev.map(t => (committedById.has(t.id) ? { ...t, ...committedById.get(t.id)! } : t));
        const existingIds = new Set(prev.map(t => t.id));
        const missing = Array.from(committedById.values()).filter(t => !existingIds.has(t.id));
        return missing.length > 0 ? [...missing, ...updated] : updated;
      });
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog(
        'Bulk Personnel Assigned',
        'ticket',
        `${committedById.size} tickets`,
        `Bulk assigned ${committedById.size} tickets by Leader ${currentUser.name}. Installer: ${resolvedInstName} (${resolvedInstId}), Slot: ${slotTime || 'Original'}`
      );
      toast.success(
        `Berhasil menyimpan penugasan ${committedById.size} Work Order ke teknisi ${resolvedInstName}.`,
        'Penugasan Berhasil'
      );
      return {
        success: true,
        count: committedById.size,
        failedCount: 0,
        requestId: json?.requestId,
        workOrders: Array.from(committedById.values())
      };
    } catch (err: any) {
      setSyncStatus('ERROR');
      const errMsg =
        err?.name === 'AbortError'
          ? 'Permintaan penugasan massal timeout (melebihi 30 detik). Silakan cek daftar WO dan ulangi.'
          : err?.message || 'Gagal menghubungi server penugasan.';
      toast.error('Gagal menyimpan penugasan ke server: ' + errMsg, 'Penugasan Massal Gagal');
      return {
        success: false,
        count: 0,
        failedCount: targetTickets.length,
        error: errMsg
      };
    } finally {
      targetTickets.forEach(t => inFlightAssignmentKeysRef.current.delete(t.id));
    }
  };

  const reassignTicketPersonnel = async (
    ticketId: string,
    newInstallerName: string,
    reason: string,
    newInstallerId?: string,
    options?: { leaveOverride?: boolean; leaveOverrideReason?: string }
  ): Promise<ReassignActionResult> => {
    const ticket = getTicketById(ticketId);

    if (inFlightAssignmentKeysRef.current.has(ticketId)) {
      const errMsg = `Pengalihan untuk WO ${ticket?.woNumber || ticketId} sedang diproses. Mohon tunggu hingga selesai.`;
      toast.info(errMsg, 'Sedang Diproses');
      return { success: false, code: 'IN_FLIGHT', error: errMsg };
    }

    inFlightAssignmentKeysRef.current.add(ticketId);
    setSyncStatus('SYNCING');

    try {
      const result = await executeReassignWorkOrderRequest({
        ticket,
        users,
        leader: currentUser,
        newInstallerName,
        newInstallerId,
        reason,
        headers: getAuthHeaders(),
        timeoutMs: 25_000,
        leaveOverride: options?.leaveOverride,
        leaveOverrideReason: options?.leaveOverrideReason
      });

      if (!result.success || !result.workOrder) {
        setSyncStatus('ERROR');
        const errTitle =
          result.code === 'REQUIRE_LEADER_ROLE' || result.code === 'SCOPE_MISMATCH' || result.httpStatus === 403
            ? 'Akses Ditolak'
            : result.code === 'SAME_INSTALLER'
            ? 'Teknisi Tidak Berubah'
            : 'Reassign Gagal';
        if (result.code === 'SAME_INSTALLER') {
          toast.warning(result.error || 'Teknisi tidak berubah.', errTitle);
        } else if (result.code !== 'INSTALLER_ON_LEAVE') {
          toast.error(result.error || 'Gagal melakukan reassign WO.', errTitle);
        }
        return {
          success: false,
          error: result.error || 'Gagal melakukan reassign WO.',
          code: result.code,
          httpStatus: result.httpStatus,
          details: result.details,
          requestId: result.requestId
        };
      }

      const authoritativeWo = result.workOrder;
      const mergedWo: Ticket = {
        ...(ticket || authoritativeWo),
        ...authoritativeWo,
        assignmentHistory:
          Array.isArray(authoritativeWo.assignmentHistory) && authoritativeWo.assignmentHistory.length > 0
            ? authoritativeWo.assignmentHistory
            : result.historyEntry
            ? [...(ticket?.assignmentHistory || []), result.historyEntry]
            : ticket?.assignmentHistory
      };

      setTickets(prev =>
        prev.map(t =>
          t.id === ticketId || (authoritativeWo.id && t.id === authoritativeWo.id) ? mergedWo : t
        )
      );
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();

      const resolvedNewName = mergedWo.installerName || newInstallerName;
      addAuditLog(
        'WO Reassigned',
        'ticket',
        mergedWo.woNumber || ticket?.woNumber || ticketId,
        `WO ${mergedWo.woNumber || ticket?.woNumber || ticketId} dialihkan dari ${ticket?.installerName || 'Unassigned'} ke ${resolvedNewName} oleh ${currentUser.name}. Alasan: ${reason.trim()}`
      );
      toast.success(
        `WO ${mergedWo.woNumber || ticket?.woNumber || ticketId} berhasil dialihkan ke ${resolvedNewName}!`,
        'Reassign Berhasil'
      );

      return {
        ...result,
        success: true,
        workOrder: mergedWo
      };
    } catch (err: any) {
      setSyncStatus('ERROR');
      const errMsg = err?.message || 'Gagal menghubungi server reassign.';
      toast.error(errMsg, 'Reassign Gagal');
      return { success: false, code: 'UNEXPECTED_ERROR', error: errMsg };
    } finally {
      inFlightAssignmentKeysRef.current.delete(ticketId);
    }
  };

  const updateTicketStatus = async (
    ticketId: string,
    statusAgent?: any,
    statusInstaller?: any,
    remarks?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const target = getTicketById(ticketId);
    if (!target) {
      return { success: false, error: 'Tiket tidak ditemukan.' };
    }

    const updatedTicketItem: Ticket = {
      ...target,
      ...(statusAgent ? { statusWOAgent: statusAgent } : {}),
      ...(statusInstaller ? { statusWOInstaller: statusInstaller } : {}),
      ...(remarks ? { remarksWOInstaller: remarks } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser.name
    };

    if (statusInstaller === 'Completed') {
      executeWorkflowsOnTicket(updatedTicketItem, 'ticket_completed', workflowRules, templates, currentUser.name, currentUser.role);
    }

    setTickets(prev => prev.map(t => (t.id === ticketId ? updatedTicketItem : t)));

    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.updateWorkOrder(updatedTicketItem.id, updatedTicketItem);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal memperbarui status');
      }
      if (res.data && res.data.id) {
        setTickets(prev => prev.map(t => (t.id === ticketId ? { ...t, ...res.data } : t)));
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog('Status Changed', 'ticket', ticketId, `Agent: ${statusAgent || '-'}, Installer: ${statusInstaller || '-'}`);
      toast.info(`Status WO ${target?.woNumber || ticketId} diperbarui (${statusInstaller || statusAgent || 'Updated'}).`, 'Status Berubah');
      return { success: true };
    } catch (err: any) {
      setTickets(prev => prev.map(t => (t.id === ticketId ? target : t)));
      setSyncStatus('ERROR');
      const msg = err?.message || 'Gagal memperbarui status tiket di Supabase PostgreSQL.';
      toast.error('Gagal memperbarui status tiket di Supabase PostgreSQL: ' + msg, 'Gagal');
      return { success: false, error: msg };
    }
  };

  const archiveTicket = async (ticketId: string): Promise<{ success: boolean; error?: string }> => {
    const target = getTicketById(ticketId);
    if (!target) {
      return { success: false, error: 'Tiket tidak ditemukan.' };
    }
    if (target.isDeleted) {
      const err = 'Work Order yang sudah dihapus (soft delete) tidak dapat diarsipkan.';
      toast.error(err, 'Gagal');
      return { success: false, error: err };
    }
    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.archiveWorkOrder(ticketId, currentUser.name);
      if (!res.success) {
        const msg = res.error?.message || 'Gagal mengarsipkan tiket';
        setSyncStatus('ERROR');
        toast.error(msg, 'Gagal');
        return { success: false, error: msg };
      }
      const archived: Ticket = {
        ...target,
        ...(res.data || {}),
        isArchived: true,
        archivedAt: res.data?.archivedAt || new Date().toISOString(),
        archivedBy: res.data?.archivedBy || currentUser.name
      };
      setTickets(prev => prev.map(t => (t.id === ticketId ? archived : t)));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog('Ticket Archived', 'ticket', ticketId, `Ticket moved to archive by ${currentUser.name}`);
      toast.info(`WO ${target?.woNumber || ticketId} dipindahkan ke arsip database.`, 'Tiket Diarsipkan');
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengarsipkan tiket';
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal');
      return { success: false, error: msg };
    }
  };

  const restoreTicket = async (ticketId: string): Promise<{ success: boolean; data?: Ticket; error?: string }> => {
    const existing = getTicketById(ticketId);
    // Restoring soft-deleted WOs or archived WOs requires authenticated backend confirmation;
    // soft-deleted WOs are strictly restricted to Superadmin.
    if (existing?.isDeleted && currentUser.role !== 'super_admin') {
      const err = 'Akses Ditolak: Hanya akun Superadmin yang berwenang memulihkan Work Order yang telah dihapus.';
      toast.error(err, 'Akses Ditolak');
      return { success: false, error: err };
    }

    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.restoreWorkOrder(ticketId, currentUser.name);
      if (!res.success) {
        const msg = res.error?.message || 'Gagal memulihkan tiket';
        setSyncStatus('ERROR');
        toast.error(msg, 'Pemulihan Gagal');
        return { success: false, error: msg };
      }

      const authoritative: Ticket | undefined = res.data || (existing
        ? {
            ...existing,
            isArchived: false,
            isDeleted: false,
            archivedAt: undefined,
            archivedBy: undefined,
            deletedAt: undefined,
            deletedBy: undefined,
            deletionReason: undefined,
            updatedAt: new Date().toISOString()
          }
        : undefined);

      if (authoritative) {
        setTickets(prev => {
          const updatedList = prev.some(t => t.id === authoritative.id)
            ? prev.map(t => (t.id === authoritative.id ? { ...t, ...authoritative, isDeleted: false, isArchived: false } : t))
            : [authoritative, ...prev];
          const deduped = deduplicateTicketsInMemory(updatedList);
          setWoCache('wo:full', deduped, new Date().toISOString());
          return deduped;
        });
      }

      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      const woLabel = authoritative?.woNumber || existing?.woNumber || ticketId;
      addAuditLog('Ticket Restored', 'ticket', ticketId, `WO ${woLabel} dipulihkan oleh ${currentUser.name}`);
      toast.success(`WO ${woLabel} berhasil dipulihkan dan kembali aktif di operasional.`, 'WO Dipulihkan');
      return { success: true, data: authoritative };
    } catch (err: any) {
      const msg = err?.message || 'Gagal memulihkan tiket dari database.';
      setSyncStatus('ERROR');
      toast.error(msg, 'Pemulihan Gagal');
      return { success: false, error: msg };
    }
  };

  const deleteTicket = async (
    ticketId: string,
    reason: string,
    _permanent: boolean = false,
    options?: { silentToast?: boolean }
  ): Promise<{ success: boolean; error?: string }> => {
    // STRICT SECURITY POLICY: Only Superadmin can soft-delete WO. Physical DELETE is strictly forbidden.
    if (currentUser.role !== 'super_admin') {
      const err = 'Akses Ditolak: Hanya akun Superadmin yang memiliki wewenang menghapus data Work Order.';
      addAuditLog('Unauthorized Deletion Attempt', 'ticket', ticketId, `${currentUser.name} (${currentUser.role}) mencoba menghapus WO tanpa izin Superadmin`);
      if (!options?.silentToast) toast.error(err, 'Akses Ditolak');
      return { success: false, error: err };
    }

    const ticket = getTicketById(ticketId);
    if (!ticket) {
      const err = 'Tiket tidak ditemukan.';
      if (!options?.silentToast) toast.error(err, 'Error');
      return { success: false, error: err };
    }

    if (ticket.isDeleted) {
      const err = `WO ${ticket.woNumber} sudah berstatus terhapus (soft delete).`;
      if (!options?.silentToast) toast.info(err, 'Sudah Terhapus');
      return { success: false, error: err };
    }

    if (!reason || reason.trim().length < 5) {
      const err = 'Alasan penghapusan wajib diisi minimal 5 karakter.';
      if (!options?.silentToast) toast.error(err, 'Validasi Gagal');
      return { success: false, error: err };
    }

    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.deleteWorkOrder(ticketId, reason.trim(), currentUser.name);
      if (!res.success) {
        const msg = res.error?.message || 'Gagal menghapus Work Order di database';
        setSyncStatus('ERROR');
        if (!options?.silentToast) toast.error(msg, 'Hapus WO Gagal');
        return { success: false, error: msg };
      }

      // Only after backend/database confirms soft delete: remove from active client WO list
      setTickets(prev => {
        const remaining = prev.filter(t => t.id !== ticketId);
        setWoCache('wo:full', remaining, new Date().toISOString());
        return remaining;
      });
      clearTicketChatState(ticketId);
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      scheduleKpiRefreshRef.current?.();
      addAuditLog(
        'Ticket Soft Deleted',
        'ticket',
        ticketId,
        `Superadmin ${currentUser.name} menghapus (soft delete) WO ${ticket.woNumber}. Alasan: ${reason.trim()}`
      );
      if (!options?.silentToast) {
        toast.success(`WO ${ticket.woNumber} berhasil dihapus (soft delete). Histori & chat tetap tersimpan.`, 'WO Dihapus');
      }
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghubungi server saat menghapus Work Order.';
      setSyncStatus('ERROR');
      if (!options?.silentToast) toast.error(msg, 'Hapus WO Gagal');
      return { success: false, error: msg };
    }
  };

  const bulkImportTickets = async (
    imported: Partial<Ticket>[],
    options?: { duplicatePolicy?: 'skip' | 'update_allowed' | 'review' }
  ) => {
    // ONLY Super Admin can import WO
    if (currentUser.role !== 'super_admin') {
      addAuditLog('Unauthorized Import Blocked', 'import_batch', 'import-denied', `Akses import ditolak untuk peran ${currentUser.role}`);
      const errMsg = 'Akses Ditolak: Hanya Super Admin yang berwenang melakukan import Work Order.';
      toast.error(errMsg, 'Akses Ditolak');
      return {
        success: false,
        importedCount: 0,
        updatedCount: 0,
        duplicatesIgnored: 0,
        invalidCount: 0,
        failedCount: 0,
        importedWoNumbers: [],
        failedWoNumbers: [],
        rejectedDuplicates: [],
        distributedCount: 0,
        undistributedCount: 0,
        error: errMsg
      };
    }

    if (!Array.isArray(imported) || imported.length === 0) {
      return {
        success: false,
        importedCount: 0,
        updatedCount: 0,
        duplicatesIgnored: 0,
        invalidCount: 0,
        failedCount: 0,
        importedWoNumbers: [],
        failedWoNumbers: [],
        rejectedDuplicates: [],
        distributedCount: 0,
        undistributedCount: 0,
        error: 'Tidak ada data Work Order untuk diimpor.'
      };
    }

    const policy = options?.duplicatePolicy || 'skip';
    let duplicatesIgnored = 0;
    let invalidCount = 0;
    let distributedCount = 0;
    let undistributedCount = 0;
    const normWoKey = (v: unknown) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '');
    const existingByWo = new Map<string, Ticket>();
    const activeByCustomer = new Map<string, Ticket[]>();
    tickets.forEach(t => {
      if (!t || t.isDeleted) return;
      const k = normWoKey(t.woNumber || t.workOrderNumber);
      if (k) existingByWo.set(k, t);
      if (!t.isArchived) {
        const cid = canonicalCustomerKey(t.idCustomer ?? t.customerId);
        if (cid) {
          if (!activeByCustomer.has(cid)) activeByCustomer.set(cid, []);
          activeByCustomer.get(cid)!.push(t);
        }
      }
    });

    const sanitizedImported = imported.map(item =>
      item && typeof item === 'object'
        ? (extractWhitelistPayloadFromObject(item, { preserveInternalDistributionFields: true }) as Partial<Ticket>)
        : item
    );

    // Automatic Contractor & Coverage Area Registration from Import Results
    const { newContractors, updatedContractors, newCoverageAreas: extractedNewAreas } = extractContractorsFromTickets(
      sanitizedImported,
      contractors,
      coverageAreas
    );

    let activeContractors = [...contractors];
    updatedContractors.forEach(up => {
      const idx = activeContractors.findIndex(c => c.id === up.id);
      if (idx >= 0) activeContractors[idx] = up;
    });
    newContractors.forEach(nc => {
      if (!activeContractors.some(c => c.id === nc.id || c.name.toLowerCase().trim() === nc.name.toLowerCase().trim())) {
        activeContractors.push(nc);
      }
    });

    let activeCoverageAreas = [...coverageAreas];
    extractedNewAreas.forEach(na => {
      if (!activeCoverageAreas.some(a => a.name.toLowerCase().trim() === na.name.toLowerCase().trim())) {
        activeCoverageAreas.push(na);
      }
    });

    const newItems: Ticket[] = [];
    const updatedTicketsMap = new Map<string, Partial<Ticket>>();
    const importTimestamp = new Date().toISOString();
    const importDateStr = importTimestamp.split('T')[0];
    const batchId = 'batch_' + Date.now();
    const rejectedDuplicates: string[] = [];
    const batchAcceptedWos = new Set<string>();

    const queueCustomerMergeForActive = (custKey: string, sourceRow: Partial<Ticket>, excludeWoKey?: string) => {
      if (!custKey) return;
      const matches = activeByCustomer.get(custKey) || [];
      for (const activeExisting of matches) {
        const existingKey = normWoKey(activeExisting.woNumber || activeExisting.workOrderNumber);
        if (!existingKey || (excludeWoKey && existingKey === excludeWoKey)) continue;
        const mergeRes = computeNonDestructiveCustomerMerge(activeExisting, sourceRow);
        if (mergeRes.fieldsFilled.length > 0) {
          const prevPatch = updatedTicketsMap.get(existingKey) || {};
          updatedTicketsMap.set(existingKey, {
            ...prevPatch,
            ...(mergeRes.camelPatch as Partial<Ticket>),
            updatedAt: importTimestamp,
            updatedBy: currentUser.name
          });
        }
      }
    };

    sanitizedImported.forEach(item => {
      if (!item || typeof item !== 'object') {
        invalidCount++;
        return;
      }
      const rawWoVal = item.woNumber ?? item.workOrderNumber ?? '';
      if (typeof rawWoVal !== 'string' && typeof rawWoVal !== 'number') {
        invalidCount++;
        return;
      }
      const woNum = String(rawWoVal).trim();
      const upperWo = normWoKey(woNum);

      // Check for empty or invalid WO
      if (!upperWo || upperWo.length < 3) {
        invalidCount++;
        return;
      }

      // Check duplicate within the incoming import batch
      if (batchAcceptedWos.has(upperWo)) {
        duplicatesIgnored++;
        if (!rejectedDuplicates.includes(woNum)) {
          rejectedDuplicates.push(woNum);
        }
        return;
      }

      const rawCustIdPre = String(item.idCustomer ?? item.customerId ?? '').trim();
      const custDigitsPre = rawCustIdPre.replace(/\D/g, '');
      const validCustIdPre = custDigitsPre.length === 7 ? custDigitsPre : (rawCustIdPre || '');
      const custKey = canonicalCustomerKey(validCustIdPre);

      // Check duplicate against existing loaded tickets (backend also enforces authoritative DB duplicate check)
      if (existingByWo.has(upperWo)) {
        queueCustomerMergeForActive(custKey, item, upperWo);
        if (policy === 'update_allowed') {
          const existing = existingByWo.get(upperWo)!;
          if (!existing.isArchived) {
            const mergeRes = computeNonDestructiveCustomerMerge(existing, item);
            if (mergeRes.fieldsFilled.length > 0) {
              const prevPatch = updatedTicketsMap.get(upperWo) || {};
              updatedTicketsMap.set(upperWo, {
                ...prevPatch,
                ...(mergeRes.camelPatch as Partial<Ticket>),
                updatedAt: importTimestamp,
                updatedBy: currentUser.name
              });
            }
          }
          batchAcceptedWos.add(upperWo);
          return;
        } else {
          duplicatesIgnored++;
          if (!rejectedDuplicates.includes(woNum)) {
            rejectedDuplicates.push(woNum);
          }
          return;
        }
      }

      batchAcceptedWos.add(upperWo);
      queueCustomerMergeForActive(custKey, item);

      // Run central WODistributionEngine with dynamically recognized contractors & Contractor+Area Leader matching
      const { ticket: distributed, status: distStatus, reason: distReason } = runWODistributionEngine(
        item,
        activeContractors,
        activeCoverageAreas,
        currentUser.role,
        users
      );
      if (distStatus === 'distributed') {
        distributedCount++;
      } else {
        undistributedCount++;
      }

      // Customer ID validation (exact 7 digits)
      const rawCustId = String(distributed.idCustomer ?? distributed.customerId ?? '').trim();
      const custDigits = rawCustId.replace(/\D/g, '');
      const validCustId = custDigits.length === 7 ? custDigits : (rawCustId || '');

      const ticket: Ticket = {
        id: getDeterministicTicketId(upperWo),
        woNumber: upperWo,
        workOrderNumber: upperWo,
        idCustomer: validCustId,
        customerId: validCustId,
        ticketDate: distributed.ticketDate,
        date: distributed.date || distributed.appointmentDate || importDateStr,
        dateUpload: new Date().toISOString().replace('T', ' ').substring(0, 16),
        fileName: distributed.fileName || 'Imported_Data.xlsx',
        agentId: currentUser.username,
        customerName: distributed.customerName || distributed.endUserName || '',
        endUserName: distributed.customerName || distributed.endUserName || '',
        customerPhone: distributed.customerPhone || '',
        customerContact1: distributed.customerPhone || '',
        customerPhoneNormalized: distributed.customerPhoneNormalized,
        customerContact2: distributed.customerContact2,
        customerContact3: distributed.customerContact3,
        appointmentDate: distributed.appointmentDate || '',
        streetName: distributed.streetName || '',
        streetAlternatif: distributed.streetAlternatif || '',
        clusterName: distributed.clusterName || '',
        area: distributed.area || '',
        fdtCode: distributed.fdtCode,
        fatCode: distributed.fatCode,
        oltCode: distributed.oltCode,
        installationType: distributed.installationType,
        homepassType: distributed.homepassType,
        homepassDetailId: distributed.homepassDetailId,
        slotTime: distributed.slotTime || '',
        ticketCategory: distributed.ticketCategory || distributed.initialTicketCategory || 'New Installation FTTH',
        initialTicketCategory: distributed.ticketCategory || distributed.initialTicketCategory || 'New Installation FTTH',
        contactorName: distributed.contactorName || distributed.contractorName || '',
        contractorName: distributed.contactorName || distributed.contractorName || '',
        contractorId: distributed.contractorId,
        leaderId: distributed.leaderId,
        leaderName: distributed.leaderName || distributed.corlapName,
        leaderContact: distributed.leaderContact,
        corlapName: distributed.corlapName || distributed.leaderName,
        corlapContact: distributed.corlapContact,
        distributionStatus: distStatus,
        distributionNotes: distReason,
        statusWOAgent: distributed.statusWOAgent || 'Pending',
        statusWOInstaller: 'Unassigned',
        statusWhatsApp: 'not_prepared',
        isArchived: false,
        importedAt: importTimestamp,
        importDate: importDateStr,
        importBatchId: batchId,
        createdAt: importTimestamp,
        updatedAt: importTimestamp,
        updatedBy: currentUser.name,
        unmappedHeaders: [],
        additionalFields: {}
      };

      const res = executeWorkflowsOnTicket(ticket, 'ticket_imported', workflowRules, templates, currentUser.name, currentUser.role);
      newItems.push(res.ticket);
    });

    const updatedItemsToSave: Ticket[] = [];
    if (updatedTicketsMap.size > 0) {
      updatedTicketsMap.forEach((updates, upperWo) => {
        const found = existingByWo.get(upperWo);
        if (found) {
          updatedItemsToSave.push({ ...found, ...updates });
        }
      });
    }

    if (newItems.length === 0 && updatedItemsToSave.length === 0) {
      if (duplicatesIgnored > 0) {
        addAuditLog(
          'Duplicate WOs Rejected on Import',
          'import_batch',
          batchId,
          `Ditolak ${duplicatesIgnored} nomor WO karena nomor WO sudah terdaftar di sistem: ${rejectedDuplicates.slice(0, 10).join(', ')}${rejectedDuplicates.length > 10 ? ` (+${rejectedDuplicates.length - 10} lainnya)` : ''}`
        );
        toast.warning(`Semua (${duplicatesIgnored}) nomor WO diabaikan karena sudah terdaftar dalam sistem.`, 'Nomor WO Duplikat');
      } else if (invalidCount > 0) {
        toast.error(`Semua (${invalidCount}) baris import tidak valid.`, 'Validasi Import Gagal');
      }
      return {
        success: invalidCount === 0,
        importedCount: 0,
        updatedCount: 0,
        duplicatesIgnored,
        invalidCount,
        failedCount: 0,
        importedWoNumbers: [],
        failedWoNumbers: [],
        rejectedDuplicates,
        distributedCount,
        undistributedCount,
        error: invalidCount > 0 ? `${invalidCount} baris tidak valid.` : undefined
      };
    }

    // Confirmed Database Persistence (NEVER assume success before DB confirms)
    setSyncStatus('SYNCING');
    let confirmedImportedCount = 0;
    let confirmedUpdatedCount = 0;
    let backendDuplicates = 0;
    let backendInvalid = 0;
    let failedCount = 0;
    const confirmedImportedWoSet = new Set<string>();
    const confirmedUpdatedItems: Ticket[] = [];
    const failedWoNumbers: string[] = [];
    const failedErrors: string[] = [];

    if (newItems.length > 0) {
      const batchRes = await supabaseDb.batchCreateWorkOrders(newItems, batchId);
      const batchData = batchRes.data;
      if (batchData && typeof batchData === 'object') {
        confirmedImportedCount = Number(batchData.imported || 0);
        backendDuplicates = Number(batchData.skippedDuplicates || 0);
        backendInvalid = Number(batchData.invalidCount || 0);
        failedCount += Number(batchData.failedCount || 0);

        const serverImpWos: string[] = Array.isArray(batchData.importedWoNumbers) ? batchData.importedWoNumbers : [];
        serverImpWos.forEach(w => {
          const k = normWoKey(w);
          if (k) confirmedImportedWoSet.add(k);
        });
        if (Array.isArray(batchData.duplicateExistingWoNumbers)) {
          batchData.duplicateExistingWoNumbers.forEach((w: string) => {
            if (!rejectedDuplicates.includes(w)) rejectedDuplicates.push(w);
          });
        }
        if (Array.isArray(batchData.duplicateInFileWoNumbers)) {
          batchData.duplicateInFileWoNumbers.forEach((w: string) => {
            if (!rejectedDuplicates.includes(w)) rejectedDuplicates.push(w);
          });
        }
        if (Array.isArray(batchData.failedWoNumbers)) {
          failedWoNumbers.push(...batchData.failedWoNumbers);
        }
        if (Array.isArray(batchData.failedErrors)) {
          failedErrors.push(...batchData.failedErrors);
        }
      }
      if (!batchRes.success) {
        const msg = batchRes.error?.message || 'Sebagian atau seluruh data gagal disimpan ke Supabase.';
        if (!failedErrors.includes(msg)) failedErrors.push(msg);
        if (!batchData) {
          failedCount += newItems.length;
          newItems.forEach(item => failedWoNumbers.push(item.woNumber));
        }
      }
    }

    if (updatedItemsToSave.length > 0) {
      const updateResults = await runBoundedConcurrency(
        updatedItemsToSave,
        5,
        async (item) => {
          const res = await supabaseDb.updateWorkOrder(item.id, item);
          return { item, res };
        }
      );
      for (const { item, res } of updateResults) {
        if (res && res.success) {
          confirmedUpdatedCount++;
          confirmedUpdatedItems.push(res.data || item);
        } else {
          failedCount++;
          failedWoNumbers.push(item.woNumber);
          failedErrors.push(res?.error?.message || `Gagal memperbarui WO ${item.woNumber}`);
        }
      }
    }

    const totalDuplicatesIgnored = duplicatesIgnored + backendDuplicates;
    const totalInvalidCount = invalidCount + backendInvalid;
    const confirmedNewItems = newItems.filter(item => confirmedImportedWoSet.has(normWoKey(item.woNumber)));

    // Commit ONLY confirmed database writes into React state (never wipe partial successes, never alter old WOs on failure)
    if (confirmedNewItems.length > 0 || confirmedUpdatedItems.length > 0) {
      if (newContractors.length > 0 || updatedContractors.length > 0) {
        setContractors(prev => {
          let updated = [...prev];
          updatedContractors.forEach(up => {
            const idx = updated.findIndex(c => c.id === up.id);
            if (idx >= 0) updated[idx] = up;
          });
          newContractors.forEach(nc => {
            if (!updated.some(c => c.id === nc.id || c.name.toLowerCase().trim() === nc.name.toLowerCase().trim())) {
              updated.push(nc);
            }
          });
          return updated;
        });
        if (newContractors.length > 0) {
          addAuditLog(
            'Contractors Auto-Registered',
            'ui_config',
            'import_contractors',
            `${newContractors.length} Kategori Kontraktor baru terdaftar otomatis dari hasil import/text converter: ${newContractors.map(c => `${c.name} [${c.code}]`).join(', ')}`
          );
        }
      }
      if (extractedNewAreas.length > 0) {
        setCoverageAreas(prev => {
          const merged = [...prev];
          extractedNewAreas.forEach(na => {
            if (!merged.some(a => a.name.toLowerCase().trim() === na.name.toLowerCase().trim())) {
              merged.push(na);
            }
          });
          return merged;
        });
        addAuditLog(
          'Coverage Areas Auto-Registered',
          'ui_config',
          'import_areas',
          `${extractedNewAreas.length} Cakupan Area baru terdaftar dari hasil import: ${extractedNewAreas.map(a => a.name).join(', ')}`
        );
      }

      const confirmedUpdateById = new Map(confirmedUpdatedItems.map(u => [u.id, u]));
      setTickets(prev => {
        const updatedPrev = confirmedUpdateById.size > 0
          ? prev.map(t => confirmedUpdateById.get(t.id) || t)
          : prev;
        return deduplicateTicketsInMemory([...confirmedNewItems, ...updatedPrev]);
      });

      // Authoritative DB reconciliation after confirmed persistence
      await runDeltaSync({ force: true, silent: true }).catch(() => {});
      scheduleKpiRefreshRef.current?.();
    }

    const totalSaved = confirmedImportedCount + confirmedUpdatedCount;
    const isFullSuccess = failedCount === 0 && failedErrors.length === 0 && totalInvalidCount === 0;
    const isPartialSuccess = totalSaved > 0 && !isFullSuccess;
    const primaryError = failedErrors[0] || (totalInvalidCount > 0 ? `${totalInvalidCount} baris gagal validasi di server.` : undefined);

    if (isFullSuccess && totalSaved > 0) {
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog(
        'Bulk Import Completed',
        'import_batch',
        batchId,
        `Imported ${confirmedImportedCount} tiket baru, diperbarui ${confirmedUpdatedCount} tiket. Ditolak ${totalDuplicatesIgnored} nomor WO duplikat.`
      );
      toast.success(
        `Berhasil menyimpan ${totalSaved} tiket ke Supabase PostgreSQL${confirmedUpdatedCount > 0 ? ` (${confirmedImportedCount} baru, ${confirmedUpdatedCount} diperbarui)` : ''}.${totalDuplicatesIgnored > 0 ? ` (${totalDuplicatesIgnored} nomor WO duplikat ditolak)` : ''}`,
        'Import Selesai'
      );
    } else if (isPartialSuccess) {
      setSyncStatus('ERROR');
      addAuditLog(
        'Bulk Import Partial Success',
        'import_batch',
        batchId,
        `Import parsial: ${confirmedImportedCount} tersimpan, ${confirmedUpdatedCount} diperbarui, ${failedCount} gagal (${primaryError || 'kesalahan sebagian chunk'}).`
      );
      toast.warning(
        `Import parsial: ${totalSaved} WO berhasil tersimpan ke database, ${failedCount} WO gagal disimpan (${primaryError || 'coba ulang baris gagal'}).`,
        'Import Parsial'
      );
    } else if (totalSaved === 0 && totalDuplicatesIgnored > 0 && failedCount === 0 && totalInvalidCount === 0) {
      setSyncStatus('SAVED');
      toast.warning(`Semua (${totalDuplicatesIgnored}) nomor WO diabaikan karena sudah terdaftar dalam sistem.`, 'Nomor WO Duplikat');
    } else {
      setSyncStatus('ERROR');
      toast.error('Gagal menyimpan import tiket ke Supabase PostgreSQL: ' + (primaryError || 'Operasi ditolak oleh server.'), 'Import Gagal');
    }

    if (totalDuplicatesIgnored > 0) {
      addAuditLog(
        'Duplicate WOs Rejected on Import',
        'import_batch',
        batchId,
        `Ditolak ${totalDuplicatesIgnored} nomor WO karena nomor WO sudah terdaftar di sistem: ${rejectedDuplicates.slice(0, 10).join(', ')}${rejectedDuplicates.length > 10 ? ` (+${rejectedDuplicates.length - 10} lainnya)` : ''}`
      );
    }

    return {
      success: isFullSuccess && (totalSaved > 0 || totalDuplicatesIgnored > 0),
      partialSuccess: isPartialSuccess,
      importedCount: confirmedImportedCount,
      updatedCount: confirmedUpdatedCount,
      duplicatesIgnored: totalDuplicatesIgnored,
      invalidCount: totalInvalidCount,
      failedCount,
      importedWoNumbers: Array.from(confirmedImportedWoSet),
      failedWoNumbers,
      rejectedDuplicates,
      distributedCount,
      undistributedCount,
      error: primaryError
    };
  };

  const ACTIVE_SOFT_DELETE_STORAGE_KEY = 'morajaws_active_soft_delete_op';

  const runChunkedSoftDeleteOperation = async (
    startAction: (opId?: string) => Promise<{
      success: boolean;
      reused?: boolean;
      operation?: SoftDeleteOperationState;
      code?: string;
      error?: string;
    }>,
    options?: {
      operationId?: string;
      onProgress?: (op: SoftDeleteOperationState, label: string) => void;
      importDate?: string;
    }
  ): Promise<{
    success: boolean;
    count: number;
    failedCount?: number;
    operationId?: string;
    operation?: SoftDeleteOperationState;
    needsResume?: boolean;
    error?: string;
  }> => {
    setSyncStatus('SYNCING');
    let op: SoftDeleteOperationState | undefined;

    if (options?.operationId) {
      const existingStatus = await supabaseDb.getSoftDeleteOperationStatus(options.operationId);
      if (existingStatus.success && existingStatus.operation) {
        op = existingStatus.operation;
      }
    }

    if (!op) {
      const startRes = await startAction(options?.operationId);
      if (!startRes.success || !startRes.operation) {
        const msg = startRes.error || 'Gagal memulai proses penghapusan Work Order di server.';
        setSyncStatus('ERROR');
        toast.error(msg, 'Hapus Work Order Gagal');
        return { success: false, count: 0, error: msg };
      }
      op = startRes.operation;
    }

    try {
      sessionStorage.setItem(ACTIVE_SOFT_DELETE_STORAGE_KEY, op.operationId);
    } catch {}
    options?.onProgress?.(op, op.stageLabel);

    let stepRetries = 0;
    while (op && (op.status === 'preparing' || op.status === 'processing') && op.nextIndex < op.totalCount) {
      const stepRes = await supabaseDb.stepSoftDeleteOperation(op.operationId, op.chunkSize || 80);

      if (stepRes.operation) {
        op = stepRes.operation;
        options?.onProgress?.(op, op.stageLabel);
      }

      if (!stepRes.success) {
        // Reconcile server state if timeout/network dropped so partial progress is never ambiguous
        if (stepRes.timedOut || stepRes.isNetworkError) {
          const reconciled = await supabaseDb.getSoftDeleteOperationStatus(op.operationId);
          if (reconciled.success && reconciled.operation) {
            op = reconciled.operation;
            options?.onProgress?.(op, op.stageLabel);
            if (op.status === 'completed' || op.nextIndex >= op.totalCount) {
              break;
            }
          }
          if (stepRetries < 2) {
            stepRetries++;
            await new Promise(resolve => setTimeout(resolve, 900 * stepRetries));
            continue;
          }
        }

        const removedSoFar = new Set<string>([...op.deletedIds, ...op.alreadyDeletedIds]);
        if (removedSoFar.size > 0) {
          setTickets(prev => {
            const remaining = prev.filter(t => !removedSoFar.has(t.id));
            setWoCache('wo:full', remaining, new Date().toISOString());
            return remaining;
          });
          scheduleKpiRefreshRef.current?.();
        }

        const errMsg =
          removedSoFar.size > 0
            ? `Proses terhenti sementara setelah ${removedSoFar.size} dari ${op.totalCount} WO terhapus (${stepRes.error || 'koneksi terputus'}). Gunakan "Lanjutkan Proses Tersisa" agar tidak memulai ulang dari awal.`
            : stepRes.error || 'Gagal menghubungi server saat memproses penghapusan batch.';
        setSyncStatus('ERROR');
        toast.warning(errMsg, 'Proses Dapat Dilanjutkan');
        return {
          success: false,
          count: removedSoFar.size,
          failedCount: Math.max(op.failedCount, op.totalCount - removedSoFar.size),
          operationId: op.operationId,
          operation: op,
          needsResume: true,
          error: errMsg
        };
      }

      stepRetries = 0;
      if (stepRes.inProgress) {
        await new Promise(resolve => setTimeout(resolve, 650));
        const polled = await supabaseDb.getSoftDeleteOperationStatus(op.operationId);
        if (polled.success && polled.operation) {
          op = polled.operation;
          options?.onProgress?.(op, op.stageLabel);
        }
      }
    }

    const removedIds = new Set<string>([...(op?.deletedIds || []), ...(op?.alreadyDeletedIds || [])]);
    if (removedIds.size > 0) {
      setTickets(prev => {
        const remaining = prev.filter(t => !removedIds.has(t.id));
        setWoCache('wo:full', remaining, new Date().toISOString());
        return remaining;
      });
      await runDeltaSync({ force: true, silent: true }).catch(() => {});
      scheduleKpiRefreshRef.current?.();
    }

    if (op?.status === 'completed') {
      try {
        sessionStorage.removeItem(ACTIVE_SOFT_DELETE_STORAGE_KEY);
      } catch {}
    }

    const totalRemoved = removedIds.size;
    const failedCount = op?.failedCount || 0;

    if (totalRemoved > 0) {
      addAuditLog(
        op?.mode === 'import_purge' ? 'Imported Data Purged' : 'Bulk Tickets Soft Deleted',
        op?.mode === 'import_purge' ? 'import_batch' : 'ticket',
        options?.importDate || `${totalRemoved} tickets`,
        `Superadmin ${currentUser.name} menghapus (soft delete) ${totalRemoved} dari ${op?.totalCount || totalRemoved} WO${options?.importDate ? ` tanggal import ${options.importDate}` : ''}. Alasan: ${op?.reason || '-'}`
      );
    }

    if (op?.status === 'completed') {
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      const label = options?.importDate
        ? `Berhasil menghapus (soft delete) ${totalRemoved} WO hasil import tanggal ${options.importDate}.`
        : `Berhasil menghapus (soft delete) ${totalRemoved} Work Order. Histori & chat tetap aman.`;
      toast.success(label, options?.importDate ? 'Data Import Dihapus' : 'Hapus WO Berhasil');
      return {
        success: true,
        count: totalRemoved,
        failedCount: 0,
        operationId: op.operationId,
        operation: op
      };
    }

    setSyncStatus('ERROR');
    const firstErr = op?.failedItems?.[0]?.error || op?.lastError || 'Sebagian Work Order gagal dihapus di database.';
    const partialMsg =
      totalRemoved > 0
        ? `Sebagian berhasil (${totalRemoved} dari ${op?.totalCount || totalRemoved} WO terhapus), ${failedCount} WO gagal: ${firstErr}`
        : `Gagal menghapus ${failedCount || op?.totalCount || 0} tiket di database: ${firstErr}`;
    toast.error(partialMsg, 'Hapus Data Tidak Lengkap');
    return {
      success: false,
      count: totalRemoved,
      failedCount,
      operationId: op?.operationId,
      operation: op,
      needsResume: op?.status === 'processing' || op?.status === 'preparing',
      error: partialMsg
    };
  };

  // Delete imported data filtered by import date within 7-day retention window (Tracked Chunked Soft Delete)
  const deleteImportedTicketsByDate = async (
    importDate: string,
    reason: string,
    options?: {
      operationId?: string;
      onProgress?: (op: SoftDeleteOperationState, label: string) => void;
    }
  ): Promise<{
    success: boolean;
    count: number;
    failedCount?: number;
    operationId?: string;
    operation?: SoftDeleteOperationState;
    needsResume?: boolean;
    error?: string;
  }> => {
    if (currentUser.role !== 'super_admin') {
      const err = 'Akses Ditolak: Hanya akun Superadmin yang berwenang menghapus data Work Order.';
      toast.error(err, 'Akses Ditolak');
      return { success: false, count: 0, error: err };
    }

    if (!importDate) {
      toast.error('Pilih tanggal import yang ingin dihapus.', 'Validasi Gagal');
      return { success: false, count: 0, error: 'Tanggal import wajib diisi.' };
    }

    if (!reason || reason.trim().length < 5) {
      toast.error('Alasan penghapusan data import wajib diisi minimal 5 karakter.', 'Validasi Gagal');
      return { success: false, count: 0, error: 'Alasan penghapusan minimal 5 karakter.' };
    }

    const todayWIB = getJakartaDateString(0);
    const todayMs = Date.parse(`${todayWIB}T00:00:00.000Z`);
    const targetMs = Date.parse(`${String(importDate).slice(0, 10)}T00:00:00.000Z`);
    const diffDays = Number.isFinite(todayMs) && Number.isFinite(targetMs)
      ? Math.round((todayMs - targetMs) / (1000 * 60 * 60 * 24))
      : 0;

    if (diffDays > 7) {
      const err = `Batas Retensi: Data import lebih dari 7 hari yang lalu (${importDate}) terkunci dan tidak dapat dihapus massal. Rentang waktu penghapusan adalah 7 hari terakhir.`;
      toast.error(err, 'Di Luar Rentang 7 Hari');
      return { success: false, count: 0, error: err };
    }

    try {
      return await runChunkedSoftDeleteOperation(
        opId =>
          supabaseDb.startImportPurgeOperation({
            importDate,
            reason: reason.trim(),
            operationId: opId,
            chunkSize: 80
          }),
        {
          operationId: options?.operationId,
          onProgress: options?.onProgress,
          importDate
        }
      );
    } catch (err: any) {
      const msg = formatApiTransportError(err, 'Gagal menghapus data import di database.').message;
      setSyncStatus('ERROR');
      toast.error(msg, 'Hapus Gagal');
      return { success: false, count: 0, error: msg };
    }
  };

  // Bulk delete tickets for Superadmin (Tracked Chunked Soft Delete ONLY)
  const bulkDeleteTickets = async (
    ticketIds: string[],
    reason: string,
    options?: {
      operationId?: string;
      onProgress?: (op: SoftDeleteOperationState, label: string) => void;
    }
  ): Promise<{
    success: boolean;
    count: number;
    failedCount?: number;
    operationId?: string;
    operation?: SoftDeleteOperationState;
    needsResume?: boolean;
    error?: string;
  }> => {
    if (currentUser.role !== 'super_admin') {
      const err = 'Akses Ditolak: Hanya akun Superadmin yang memiliki wewenang menghapus data Work Order.';
      toast.error(err, 'Akses Ditolak');
      return { success: false, count: 0, error: err };
    }

    if (!Array.isArray(ticketIds) || ticketIds.length === 0) {
      return { success: false, count: 0, error: 'Tidak ada Work Order yang dipilih untuk dihapus.' };
    }

    if (!reason || reason.trim().length < 5) {
      toast.error('Alasan penghapusan tiket wajib diisi minimal 5 karakter.', 'Validasi Gagal');
      return { success: false, count: 0, error: 'Alasan penghapusan minimal 5 karakter.' };
    }

    try {
      return await runChunkedSoftDeleteOperation(
        opId =>
          supabaseDb.startBulkSoftDeleteOperation({
            ticketIds,
            reason: reason.trim(),
            operationId: opId,
            chunkSize: 80
          }),
        {
          operationId: options?.operationId,
          onProgress: options?.onProgress
        }
      );
    } catch (err: any) {
      const msg = formatApiTransportError(err, 'Gagal menghapus tiket massal di database.').message;
      setSyncStatus('ERROR');
      toast.error(msg, 'Gagal');
      return { success: false, count: 0, failedCount: ticketIds.length, error: msg };
    }
  };

  // Google Sheets Bidirectional / Auto Sync (Super Admin Only)
  const syncGoogleSheetsNow = async (direction?: 'both' | 'export_only' | 'import_only'): Promise<SheetSyncResult> => {
    if (currentUser.role !== 'super_admin') {
      const msg = 'Akses Ditolak: Hanya Super Admin yang berwenang melakukan sinkronisasi Google Sheets.';
      toast.error(msg, 'Akses Ditolak');
      return {
        success: false,
        message: msg,
        timestamp: new Date().toISOString()
      };
    }

    const dir = direction || googleSheetsConfig.syncDirection;
    const sheetId = googleSheetsConfig.spreadsheetId?.trim();
    const tabName = googleSheetsConfig.sheetName?.trim() || 'Work_Orders';

    if (!sheetId) {
      const res: SheetSyncResult = {
        success: false,
        message: 'Spreadsheet ID atau URL Google Sheet belum diisi.',
        timestamp: new Date().toISOString()
      };
      setGoogleSheetsConfig(prev => ({ ...prev, lastSyncStatus: 'error', lastSyncMessage: res.message }));
      toast.error('Spreadsheet ID atau URL Google Sheet belum diisi.', 'Gagal Sinkronisasi');
      return res;
    }

    const token = getAccessToken();
    if (!token) {
      const res: SheetSyncResult = {
        success: false,
        message: 'Akun Google belum terhubung. Silakan login dengan Google terlebih dahulu.',
        timestamp: new Date().toISOString()
      };
      setGoogleSheetsConfig(prev => ({ ...prev, lastSyncStatus: 'error', lastSyncMessage: res.message }));
      toast.warning('Akun Google belum terhubung. Silakan hubungkan akun Google.', 'Perlu Otorisasi');
      return res;
    }

    setGoogleSheetsConfig(prev => ({
      ...prev,
      lastSyncStatus: 'syncing',
      lastSyncMessage: 'Sedang melakukan sinkronisasi data dengan Google Sheets...'
    }));

    try {
      let pulledCount = 0;
      let pushedCount = 0;
      let newContractorsCount = 0;

      // 1. PULL from Google Sheets (Import data rows into MoraJaws)
      if (dir === 'both' || dir === 'import_only') {
        const { rows } = await pullRowsFromSheet(sheetId, tabName);
        if (rows && rows.length > 0) {
          const existingWoSet = new Set(tickets.map(t => t.woNumber.toUpperCase().trim()));
          const engineResult = processRawImportWithEngine(
            rows,
            existingWoSet,
            contractors,
            coverageAreas,
            canonicalFields,
            currentUser.role,
            users
          );

          // Auto-register any new contractor categories detected from Google Sheet
          if (googleSheetsConfig.autoRegisterContractors && engineResult.detectedContractors?.length > 0) {
            const toEnroll = engineResult.detectedContractors.map(c => ({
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
            const enrollRes = autoRegisterContractors(toEnroll);
            newContractorsCount = enrollRes.addedCount;
          }

          const validRowsToImport = engineResult.parsedRows
            .filter(r => r.isValid)
            .map(r => ({
              ...r.mapped,
              fileName: `GoogleSheet_${tabName}`
            }));

          if (validRowsToImport.length > 0) {
            const importRes = await bulkImportTickets(validRowsToImport);
            pulledCount = importRes.importedCount;
            if (!importRes.success && ((importRes.failedCount || 0) > 0 || (importRes.invalidCount || 0) > 0 || Boolean(importRes.error))) {
              throw new Error(
                importRes.error ||
                `Gagal menyimpan ${importRes.failedCount || importRes.invalidCount} Work Order dari Google Sheets ke database Supabase (${importRes.importedCount} tersimpan).`
              );
            }
          }
        }
      }

      // 2. PUSH to Google Sheets (Export current MoraJaws active tickets to Sheet)
      if (dir === 'both' || dir === 'export_only') {
        const activeTickets = tickets.filter(t => !t.isArchived);
        const pushRes = await pushTicketsToSheet(sheetId, tabName, activeTickets);
        pushedCount = pushRes.updatedRows;
      }

      const now = new Date().toISOString();
      const summaryMsg = dir === 'both'
        ? `Sinkronisasi sukses: ${pulledCount} tiket baru diimpor, ${pushedCount} baris tersinkron ke Google Sheet.`
        : dir === 'import_only'
        ? `Tarik data sukses: ${pulledCount} tiket baru diimpor dari Google Sheet.`
        : `Kirim data sukses: ${pushedCount} baris tersimpan ke Google Sheet.`;

      setGoogleSheetsConfig(prev => ({
        ...prev,
        lastSyncAt: now,
        lastSyncStatus: 'success',
        lastSyncMessage: summaryMsg,
        syncedRowCount: pushedCount || tickets.length,
        lastPulledCount: pulledCount,
        lastPushedCount: pushedCount
      }));

      addAuditLog(
        'Google Sheets Synced',
        'ui_config',
        sheetId,
        `${summaryMsg} (${dir.toUpperCase()}) oleh ${currentUser.name}`
      );

      toast.success(summaryMsg, 'Sinkronisasi Sheets Berhasil');

      return {
        success: true,
        message: summaryMsg,
        pulledCount,
        pushedCount,
        newContractorsCount,
        timestamp: now
      };
    } catch (err: any) {
      const errorMsg = err?.message || 'Terjadi kesalahan saat sinkronisasi Google Sheet.';
      setGoogleSheetsConfig(prev => ({
        ...prev,
        lastSyncStatus: 'error',
        lastSyncMessage: errorMsg
      }));
      addAuditLog('Google Sheets Sync Failed', 'ui_config', sheetId, `Gagal sync: ${errorMsg}`);
      toast.error(errorMsg, 'Gagal Sinkronisasi Sheets');
      return {
        success: false,
        message: errorMsg,
        error: errorMsg,
        timestamp: new Date().toISOString()
      };
    }
  };

  // Background interval timer for automatic sync
  useEffect(() => {
    if (!googleSheetsConfig.enabled || !googleSheetsConfig.spreadsheetId) return;

    const intervalMinutes = Math.max(googleSheetsConfig.syncInterval || 10, 1);
    const intervalMs = intervalMinutes * 60 * 1000;

    const timer = setInterval(() => {
      const token = getAccessToken();
      if (!token) return; // Silent skip if not authenticated yet

      syncGoogleSheetsNow(googleSheetsConfig.syncDirection);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [
    googleSheetsConfig.enabled,
    googleSheetsConfig.spreadsheetId,
    googleSheetsConfig.sheetName,
    googleSheetsConfig.syncInterval,
    googleSheetsConfig.syncDirection,
    googleSheetsConfig.autoRegisterContractors,
    tickets
  ]);

  // WhatsApp helpers with strict RBAC: Only Superadmin and Dispatch allowed
  const isTemplateAuthorized = () => {
    return currentUser.role === 'super_admin' || currentUser.role === 'dispatch';
  };

  const createTemplate = async (
    data: Omit<WhatsAppTemplate, 'id' | 'version' | 'lastUpdated'>
  ): Promise<{ success: boolean; data?: WhatsAppTemplate; error?: string }> => {
    if (!isTemplateAuthorized()) {
      const errMsg = 'Akses Ditolak: Hanya Superadmin dan Dispatch yang diizinkan menambah Template WhatsApp.';
      toast.error(errMsg, 'Akses Ditolak');
      return { success: false, error: errMsg };
    }
    const newTpl: WhatsAppTemplate = {
      ...data,
      id: 'tpl_' + Date.now(),
      version: 1,
      lastUpdated: new Date().toISOString()
    };
    setTemplates(prev => [newTpl, ...prev]);
    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.saveWaTemplate(newTpl);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menyimpan template WhatsApp ke Supabase.');
      }
      const persisted = res.data ? { ...newTpl, ...res.data } : newTpl;
      setTemplates(prev => prev.map(t => (t.id === newTpl.id ? persisted : t)));
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Template Created', 'template', persisted.id, `Created WhatsApp template: ${persisted.name}`);
      return { success: true, data: persisted };
    } catch (e: any) {
      console.warn('[Supabase] Error saving template:', e);
      setTemplates(prev => prev.filter(t => t.id !== newTpl.id));
      setSyncStatus('ERROR');
      const msg = e?.message || 'Gagal menyimpan template WhatsApp ke database.';
      toast.error(msg, 'Sinkronisasi Gagal');
      return { success: false, error: msg };
    }
  };

  const updateTemplate = async (
    id: string,
    updates: Partial<WhatsAppTemplate>
  ): Promise<{ success: boolean; error?: string }> => {
    if (!isTemplateAuthorized()) {
      const errMsg = 'Akses Ditolak: Hanya Superadmin dan Dispatch yang diizinkan mengubah Template WhatsApp.';
      toast.error(errMsg, 'Akses Ditolak');
      return { success: false, error: errMsg };
    }
    const previousTpl = templates.find(t => t.id === id);
    if (!previousTpl) {
      return { success: false, error: 'Template WhatsApp tidak ditemukan.' };
    }
    const updatedTpl: WhatsAppTemplate = {
      ...previousTpl,
      ...updates,
      version: previousTpl.version + 1,
      lastUpdated: new Date().toISOString(),
      updatedBy: currentUser.name
    };
    setTemplates(prev => prev.map(t => (t.id === id ? updatedTpl : t)));
    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.saveWaTemplate(updatedTpl);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal memperbarui template WhatsApp di Supabase.');
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Template Updated', 'template', id, `Updated WhatsApp template: ${updates.name || id}`);
      return { success: true };
    } catch (e: any) {
      console.warn('[Supabase] Error updating template:', e);
      setTemplates(prev => prev.map(t => (t.id === id ? previousTpl : t)));
      setSyncStatus('ERROR');
      const msg = e?.message || 'Gagal memperbarui template WhatsApp di database.';
      toast.error(msg, 'Sinkronisasi Gagal');
      return { success: false, error: msg };
    }
  };

  const deleteTemplate = async (id: string): Promise<{ success: boolean; error?: string }> => {
    if (currentUser.role !== 'super_admin') {
      const errMsg = 'Akses Ditolak: Hanya Superadmin yang berwenang menghapus Template WhatsApp.';
      toast.error(errMsg, 'Akses Ditolak');
      return { success: false, error: errMsg };
    }
    const previousTpl = templates.find(t => t.id === id);
    setTemplates(prev => prev.filter(t => t.id !== id));
    setSyncStatus('SYNCING');
    try {
      const res = await supabaseDb.deleteWaTemplate(id);
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menghapus template WhatsApp di Supabase.');
      }
      setSyncStatus('SAVED');
      setLastSyncTime(new Date().toISOString());
      addAuditLog('Template Deleted', 'template', id, `Deleted template ${id}`);
      return { success: true };
    } catch (e: any) {
      console.warn('[Supabase] Error deleting template:', e);
      if (previousTpl) {
        setTemplates(prev => [previousTpl, ...prev]);
      }
      setSyncStatus('ERROR');
      const msg = e?.message || 'Gagal menghapus template WhatsApp di database.';
      toast.error(msg, 'Sinkronisasi Gagal');
      return { success: false, error: msg };
    }
  };

  // -------------------------------------------------------------
  // Contact Center Chat Category Operations (DB-First Super Admin)
  // -------------------------------------------------------------
  const saveChatCategoriesDbFirst = async (
    updated: ChatCategoryConfig[],
    description: string,
    forceOverwrite = false
  ): Promise<{ success: boolean; error?: string }> => {
    return saveAppConfigDbFirst(
      'chat_categories',
      { categories: updated, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'chat_categories',
        description,
        forceOverwrite,
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.categories || updated;
          setChatCategories(list);
        },
        retryFactory: () => saveChatCategoriesDbFirst(updated, description, true)
      }
    );
  };

  const addChatCategory = async (
    categoryData: Omit<ChatCategoryConfig, 'id' | 'createdAt'>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const normalizedName = String(categoryData.name || '').trim().toUpperCase();
    if (!normalizedName) {
      toast.error('Nama kategori chat tidak boleh kosong.');
      return { success: false, error: 'Nama kategori chat tidak boleh kosong.' };
    }
    const isDup = chatCategories.some(c => String(c.name || '').trim().toUpperCase() === normalizedName);
    if (isDup) {
      toast.warning(`Kategori chat "${normalizedName}" sudah terdaftar.`, 'Duplikasi Kategori');
      return { success: false, error: `Kategori chat "${normalizedName}" sudah terdaftar.` };
    }
    const newCat: ChatCategoryConfig = {
      ...categoryData,
      name: normalizedName,
      id: 'cat-' + Date.now(),
      createdAt: new Date().toISOString()
    };
    const updated = [...chatCategories, newCat];
    const res = await saveChatCategoriesDbFirst(updated, `Created chat category ${newCat.name}`, Boolean(options.forceOverwrite));
    if (res.success) {
      toast.success(`Kategori chat "${newCat.name}" berhasil disimpan ke Supabase PostgreSQL.`);
    }
    return res;
  };

  const updateChatCategory = async (
    id: string,
    updates: Partial<ChatCategoryConfig>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    if (updates.name !== undefined) {
      const normalizedName = String(updates.name || '').trim().toUpperCase();
      if (!normalizedName) {
        toast.error('Nama kategori chat tidak boleh kosong.');
        return { success: false, error: 'Nama kategori chat tidak boleh kosong.' };
      }
      const isDup = chatCategories.some(
        c => c.id !== id && String(c.name || '').trim().toUpperCase() === normalizedName
      );
      if (isDup) {
        toast.warning(`Kategori chat "${normalizedName}" sudah terdaftar.`, 'Duplikasi Kategori');
        return { success: false, error: `Kategori chat "${normalizedName}" sudah terdaftar.` };
      }
      updates = { ...updates, name: normalizedName };
    }
    const updated = chatCategories.map(c => (c.id === id ? { ...c, ...updates, updatedAt: new Date().toISOString() } : c));
    const res = await saveChatCategoriesDbFirst(updated, `Updated chat category ${id}`, Boolean(options.forceOverwrite));
    if (res.success) {
      toast.success('Kategori chat diperbarui di database.');
    }
    return res;
  };

  const deleteChatCategory = async (
    id: string,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const target = chatCategories.find(c => c.id === id);
    if (!target) return { success: false, error: 'Kategori chat tidak ditemukan.' };
    const updated = chatCategories.filter(c => c.id !== id);
    const res = await saveChatCategoriesDbFirst(updated, `Deleted chat category ${target.name}`, Boolean(options.forceOverwrite));
    if (res.success) {
      toast.info(`Kategori chat "${target.name}" telah dihapus dari database.`);
    }
    return res;
  };

  const toggleChatCategoryActive = async (
    id: string,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const updated = chatCategories.map(c => (c.id === id ? { ...c, active: !c.active, updatedAt: new Date().toISOString() } : c));
    return saveChatCategoriesDbFirst(updated, `Toggled chat category ${id}`, Boolean(options.forceOverwrite));
  };

  const setTicketChatCategory = async (ticketId: string, category: string): Promise<boolean> => {
    const target = getTicketById(ticketId);
    if (!target) return false;
    const prevCategory = target.chatCategory;
    const prevUpdatedAt = target.updatedAt;
    const now = new Date().toISOString();
    setTickets(prev =>
      prev.map(t => (t.id === ticketId ? { ...t, chatCategory: category, updatedAt: now } : t))
    );
    try {
      const res = await supabaseDb.updateWorkOrder(target.id, { chatCategory: category, updatedAt: now });
      if (!res.success) {
        throw new Error(res.error?.message || 'Gagal menyimpan kategori chat ke database.');
      }
      addAuditLog('Chat Category Assigned', 'ticket', ticketId, `Assigned category ${category} to WO ${target.woNumber}`);
      return true;
    } catch (e: any) {
      console.warn('[Supabase] Error saving ticket chat category:', e);
      setTickets(prev =>
        prev.map(t => (t.id === ticketId ? { ...t, chatCategory: prevCategory, updatedAt: prevUpdatedAt } : t))
      );
      setSyncStatus('ERROR');
      toast.error(e?.message || 'Gagal menyimpan kategori chat ke database.', 'Sinkronisasi Gagal');
      return false;
    }
  };

  // -------------------------------------------------------------
  // Hierarchical Droplist Operations (DB-First Super Admin)
  // -------------------------------------------------------------
  const saveHierarchicalDroplistsDirect = async (
    updated: HierarchicalStatus[],
    actionLabel: string = 'Hierarchical droplists updated',
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    return saveAppConfigDbFirst(
      'hierarchical_droplists',
      { statuses: updated, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'hierarchical_droplists',
        description: actionLabel,
        forceOverwrite: Boolean(options.forceOverwrite),
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.statuses || updated;
          setHierarchicalStatuses(list);
        },
        retryFactory: () => saveHierarchicalDroplistsDirect(updated, actionLabel, { forceOverwrite: true })
      }
    );
  };

  const addHierarchicalStatus = async (
    statusData: Omit<HierarchicalStatus, 'id' | 'reasons'>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const newStatus: HierarchicalStatus = {
      ...statusData,
      id: 'hs-' + Date.now(),
      reasons: []
    };
    const updated = [...hierarchicalStatuses, newStatus];
    const res = await saveHierarchicalDroplistsDirect(updated, `Created Status WO ${newStatus.name}`, options);
    if (res.success) toast.success(`Status WO "${newStatus.name}" berhasil disimpan ke database.`);
    return res;
  };

  const updateHierarchicalStatus = async (
    id: string,
    updates: Partial<HierarchicalStatus>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const updated = hierarchicalStatuses.map(s => (s.id === id ? { ...s, ...updates } : s));
    const res = await saveHierarchicalDroplistsDirect(updated, `Updated Status WO ${id}`, options);
    if (res.success) toast.success('Status WO diperbarui di database.');
    return res;
  };

  const deleteHierarchicalStatus = async (
    id: string,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const target = hierarchicalStatuses.find(s => s.id === id);
    if (!target) return { success: false, error: 'Status WO tidak ditemukan.' };
    const updated = hierarchicalStatuses.filter(s => s.id !== id);
    const res = await saveHierarchicalDroplistsDirect(updated, `Deleted Status WO ${target.name}`, options);
    if (res.success) toast.info(`Status WO "${target.name}" telah dihapus dari database.`);
    return res;
  };

  const addHierarchicalReason = async (
    statusId: string,
    reasonData: Omit<HierarchicalReason, 'id' | 'statusId' | 'remarks'>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const newReason: HierarchicalReason = {
      ...reasonData,
      id: 'hr-' + Date.now(),
      statusId,
      remarks: []
    };
    const updated = hierarchicalStatuses.map(s => {
      if (s.id !== statusId) return s;
      return { ...s, reasons: [...s.reasons, newReason] };
    });
    const res = await saveHierarchicalDroplistsDirect(updated, `Created Reason WO ${newReason.name}`, options);
    if (res.success) toast.success(`Reason WO "${newReason.name}" berhasil disimpan ke database.`);
    return res;
  };

  const updateHierarchicalReason = async (
    statusId: string,
    reasonId: string,
    updates: Partial<HierarchicalReason>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const updated = hierarchicalStatuses.map(s => {
      if (s.id !== statusId) return s;
      return {
        ...s,
        reasons: s.reasons.map(r => (r.id === reasonId ? { ...r, ...updates } : r))
      };
    });
    const res = await saveHierarchicalDroplistsDirect(updated, `Updated Reason WO ${reasonId}`, options);
    if (res.success) toast.success('Reason WO diperbarui di database.');
    return res;
  };

  const deleteHierarchicalReason = async (
    statusId: string,
    reasonId: string,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const updated = hierarchicalStatuses.map(s => {
      if (s.id !== statusId) return s;
      return { ...s, reasons: s.reasons.filter(r => r.id !== reasonId) };
    });
    const res = await saveHierarchicalDroplistsDirect(updated, `Deleted Reason WO ${reasonId}`, options);
    if (res.success) toast.info('Reason WO telah dihapus dari database.');
    return res;
  };

  const moveHierarchicalReason = async (
    fromStatusId: string,
    toStatusId: string,
    reasonId: string,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    let movedReason: HierarchicalReason | null = null;
    hierarchicalStatuses.forEach(s => {
      if (s.id === fromStatusId) {
        const found = s.reasons.find(r => r.id === reasonId);
        if (found) movedReason = { ...found, statusId: toStatusId };
      }
    });
    if (!movedReason) return { success: false, error: 'Reason WO tidak ditemukan.' };

    const updated = hierarchicalStatuses.map(s => {
      if (s.id === fromStatusId) {
        return { ...s, reasons: s.reasons.filter(r => r.id !== reasonId) };
      }
      if (s.id === toStatusId) {
        return { ...s, reasons: [...s.reasons, movedReason!] };
      }
      return s;
    });
    const res = await saveHierarchicalDroplistsDirect(updated, `Moved Reason WO ${reasonId}`, options);
    if (res.success) toast.success('Reason WO dipindahkan dan disimpan ke database.');
    return res;
  };

  const addHierarchicalRemark = async (
    statusId: string,
    reasonId: string,
    remarkData: Omit<HierarchicalRemark, 'id' | 'reasonId'>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const newRemark: HierarchicalRemark = {
      ...remarkData,
      id: 'hrm-' + Date.now(),
      reasonId
    };
    const updated = hierarchicalStatuses.map(s => {
      if (s.id !== statusId) return s;
      return {
        ...s,
        reasons: s.reasons.map(r => {
          if (r.id !== reasonId) return r;
          return { ...r, remarks: [...r.remarks, newRemark] };
        })
      };
    });
    const res = await saveHierarchicalDroplistsDirect(updated, `Created Remark ${newRemark.name}`, options);
    if (res.success) toast.success(`Remarks "${newRemark.name}" berhasil disimpan ke database.`);
    return res;
  };

  const updateHierarchicalRemark = async (
    statusId: string,
    reasonId: string,
    remarkId: string,
    updates: Partial<HierarchicalRemark>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const updated = hierarchicalStatuses.map(s => {
      if (s.id !== statusId) return s;
      return {
        ...s,
        reasons: s.reasons.map(r => {
          if (r.id !== reasonId) return r;
          return {
            ...r,
            remarks: r.remarks.map(rm => (rm.id === remarkId ? { ...rm, ...updates } : rm))
          };
        })
      };
    });
    const res = await saveHierarchicalDroplistsDirect(updated, `Updated Remark ${remarkId}`, options);
    if (res.success) toast.success('Remarks diperbarui di database.');
    return res;
  };

  const deleteHierarchicalRemark = async (
    statusId: string,
    reasonId: string,
    remarkId: string,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const updated = hierarchicalStatuses.map(s => {
      if (s.id !== statusId) return s;
      return {
        ...s,
        reasons: s.reasons.map(r => {
          if (r.id !== reasonId) return r;
          return {
            ...r,
            remarks: r.remarks.filter(rm => rm.id !== remarkId)
          };
        })
      };
    });
    const res = await saveHierarchicalDroplistsDirect(updated, `Deleted Remark ${remarkId}`, options);
    if (res.success) toast.info('Remarks telah dihapus dari database.');
    return res;
  };

  const getReasonsForStatus = (statusNameOrId: string): HierarchicalReason[] => {
    if (!statusNameOrId) return [];
    const norm = statusNameOrId.trim().toLowerCase();
    const matched = hierarchicalStatuses.find(
      s => s.id === statusNameOrId || s.name.trim().toLowerCase() === norm || (s.code && s.code.trim().toLowerCase() === norm)
    );
    if (!matched) return [];
    return (matched.reasons || []).filter(r => r.active !== false && (r as any).isActive !== false);
  };

  const getRemarksForReason = (statusNameOrId: string, reasonNameOrId: string): HierarchicalRemark[] => {
    if (!statusNameOrId || !reasonNameOrId) return [];
    const reasons = getReasonsForStatus(statusNameOrId);
    const normR = reasonNameOrId.trim().toLowerCase();
    const matchedR = reasons.find(r => r.id === reasonNameOrId || r.name.trim().toLowerCase() === normR);
    if (!matchedR) return [];
    return (matchedR.remarks || []).filter(rm => rm.active !== false && (rm as any).isActive !== false);
  };

  const reconcileDroplistsNow = async (
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; changedCount: number; message: string }> => {
    const authErr = assertSuperAdminConfigWrite('Rekonsiliasi Droplist');
    if (authErr) return { success: false, changedCount: 0, message: authErr };
    const { reconciled, changedCount } = reconcileDroplistData(hierarchicalStatuses, reportDropdownCategories);
    if (changedCount > 0) {
      const saveRes = await saveHierarchicalDroplistsDirect(
        reconciled,
        `Rekonsiliasi data droplist: ${changedCount} opsi diselaraskan`,
        options
      );
      if (!saveRes.success) {
        return { success: false, changedCount: 0, message: saveRes.error || 'Gagal rekonsiliasi droplist.' };
      }
      toast.success(`Rekonsiliasi selesai: ${changedCount} opsi lama berhasil diselaraskan ke hierarki Supabase PostgreSQL.`, 'Rekonsiliasi Berhasil');
      return { success: true, changedCount, message: `${changedCount} opsi berhasil direkonsiliasi ke struktur hierarki.` };
    }
    toast.info('Seluruh konfigurasi droplist sudah selaras dan tidak ada data yang tumpang tindih.', 'Data Terverifikasi');
    return { success: true, changedCount: 0, message: 'Seluruh konfigurasi sudah selaras dan terhubung.' };
  };


  const getWhatsAppPreviewForTicket = (ticketId: string, templateId?: string) => {
    const t = getTicketById(ticketId);
    if (!t) return { text: '', url: '', error: 'Tiket tidak ditemukan', missingVars: [] };
    const tpl = templateId ? templates.find(item => item.id === templateId) : (templates.find(item => item.isDefault) || templates[0]);
    if (!tpl) return { text: '', url: '', error: 'Tidak ada template aktif', missingVars: [] };

    const { renderedText, missingVariables } = renderWhatsAppMessage(tpl.messageBody, t);
    const { url, error } = buildWhatsAppClickToChatUrl(t.customerPhone, renderedText);

    return {
      text: renderedText,
      url,
      error,
      missingVars: missingVariables
    };
  };

  const recordWhatsAppOpened = (ticketId: string, url: string, messageBody: string) => {
    const t = getTicketById(ticketId);
    if (!t) return;

    const logEntry: WhatsAppMessageLog = {
      id: 'wlog_' + Date.now(),
      ticketId,
      woNumber: t.woNumber,
      customerName: t.customerName,
      customerPhone: t.customerPhone,
      messageBody,
      url,
      eventType: 'opened_in_whatsapp',
      performedBy: currentUser.name,
      userRole: currentUser.role,
      timestamp: new Date().toISOString()
    };

    setWaLogs(prev => [logEntry, ...prev]);

    updateTicket(ticketId, {
      statusWhatsApp: 'opened_in_whatsapp',
      waLastOpenedAt: new Date().toISOString(),
      waGeneratedUrl: url,
      waMessagePreview: messageBody
    }, 'WhatsApp URL opened in browser');

    addAuditLog('WhatsApp URL Opened', 'ticket', ticketId, `Opened WhatsApp chat link for ${t.customerName} (${t.customerPhone})`);
  };

  const recordWhatsAppConfirmed = (ticketId: string, notes: string) => {
    const t = getTicketById(ticketId);
    if (!t) return;

    updateTicket(ticketId, {
      statusWhatsApp: 'confirmed',
      waConfirmedAt: new Date().toISOString(),
      waConfirmedBy: currentUser.name,
      waConfirmationNotes: notes
    }, 'Customer confirmed schedule');

    const logEntry: WhatsAppMessageLog = {
      id: 'wlog_' + Date.now(),
      ticketId,
      woNumber: t.woNumber,
      customerName: t.customerName,
      customerPhone: t.customerPhone,
      messageBody: t.waMessagePreview || '',
      url: t.waGeneratedUrl || '',
      eventType: 'marked_confirmed',
      performedBy: currentUser.name,
      userRole: currentUser.role,
      notes,
      timestamp: new Date().toISOString()
    };

    setWaLogs(prev => [logEntry, ...prev]);
    addAuditLog('Customer Confirmed', 'ticket', ticketId, `Customer verified visit slot. Notes: ${notes}`);
  };

  const recordWhatsAppReschedule = (ticketId: string, notes: string) => {
    updateTicket(ticketId, {
      statusWhatsApp: 'reschedule_requested',
      waConfirmationNotes: notes
    }, 'Customer requested reschedule');

    addAuditLog('Reschedule Requested', 'ticket', ticketId, `Customer requested reschedule. Notes: ${notes}`);
  };

  const recordWhatsAppUnreachable = (ticketId: string, notes: string) => {
    updateTicket(ticketId, {
      statusWhatsApp: 'unreachable',
      waConfirmationNotes: notes
    }, 'Customer unreachable');

    addAuditLog('Customer Unreachable', 'ticket', ticketId, `Customer unreachable. Notes: ${notes}`);
  };

  const toggleWorkflowRule = async (
    ruleId: string,
    enabled: boolean,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const nextRules = workflowRules.map(r => (r.id === ruleId ? { ...r, enabled } : r));
    const res = await saveAppConfigDbFirst(
      'workflow_rules',
      { rules: nextRules, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'workflow_rules',
        description: `Workflow rule ${ruleId} set to ${enabled ? 'ACTIVE' : 'INACTIVE'}`,
        forceOverwrite: Boolean(options.forceOverwrite),
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.rules || nextRules;
          setWorkflowRules(list);
          addAuditLog('Workflow Toggled', 'workflow', ruleId, `Workflow rule ${ruleId} set to ${enabled ? 'ACTIVE' : 'INACTIVE'}`);
        },
        retryFactory: () => toggleWorkflowRule(ruleId, enabled, { forceOverwrite: true })
      }
    );
    if (res.success) {
      toast.success(`Workflow rule ${enabled ? 'diaktifkan' : 'dinonaktifkan'} dan disimpan ke database.`);
    }
    return res;
  };

  const updateWorkflowRule = async (
    ruleId: string,
    updates: Partial<WorkflowRule>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const nextRules = workflowRules.map(r => (r.id === ruleId ? { ...r, ...updates } : r));
    const res = await saveAppConfigDbFirst(
      'workflow_rules',
      { rules: nextRules, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'workflow_rules',
        description: `Updated workflow ${ruleId}`,
        forceOverwrite: Boolean(options.forceOverwrite),
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.rules || nextRules;
          setWorkflowRules(list);
          addAuditLog('Workflow Updated', 'workflow', ruleId, `Updated workflow ${ruleId}`);
        },
        retryFactory: () => updateWorkflowRule(ruleId, updates, { forceOverwrite: true })
      }
    );
    if (res.success) {
      toast.success('Workflow rule berhasil diperbarui di database.');
    }
    return res;
  };

  const updateHeaderMapping = async (
    field: string,
    aliases: string[],
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const nextMappings = sanitizeHeaderMappings(
      headerMappings.map(m => (m.standardField === field ? { ...m, aliases } : m))
    );
    const res = await saveAppConfigDbFirst(
      'header_mappings',
      { mappings: nextMappings, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'header_mappings',
        description: `Updated alias dictionary for ${field}`,
        forceOverwrite: Boolean(options.forceOverwrite),
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.mappings || nextMappings;
          setHeaderMappings(sanitizeHeaderMappings(list));
          addAuditLog('Header Mapping Updated', 'global_config', field, `Updated alias dictionary for ${field}`);
        },
        retryFactory: () => updateHeaderMapping(field, aliases, { forceOverwrite: true })
      }
    );
    if (res.success) {
      toast.success(`Mapping header "${field}" disimpan ke database.`);
    }
    return res;
  };

  const updateCanonicalFieldConfig = async (
    field: string,
    updates: Partial<CanonicalFieldConfig>,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<{ success: boolean; error?: string }> => {
    const nextFields = sanitizeCanonicalFields(
      canonicalFields.map(f => (f.canonicalField === field ? { ...f, ...updates } : f))
    );
    const res = await saveAppConfigDbFirst(
      'canonical_fields',
      { fields: nextFields, updatedAt: new Date().toISOString(), updatedBy: currentUser.name },
      {
        module: 'canonical_fields',
        description: `Updated canonical config for ${field}`,
        forceOverwrite: Boolean(options.forceOverwrite),
        onSuccess: (saved) => {
          const list = Array.isArray(saved) ? saved : (saved as any)?.fields || nextFields;
          setCanonicalFields(sanitizeCanonicalFields(list));
          addAuditLog('Canonical Field Config Updated', 'global_config', field, `Updated canonical config for ${field}`);
        },
        retryFactory: () => updateCanonicalFieldConfig(field, updates, { forceOverwrite: true })
      }
    );
    if (res.success) {
      toast.success(`Canonical field "${field}" disimpan ke database.`);
    }
    return res;
  };

  // Dynamic Options
  const leadersList = Array.from(
    new Set([
      ...users.filter(u => u.role === 'leader').map(u => u.name),
      ...contractors.map(c => c.leaderName).filter(Boolean),
      ...tickets.map(t => t.leaderName).filter(Boolean)
    ])
  ) as string[];

  const installersList = Array.from(
    new Set([
      ...users.filter(u => u.role === 'installer').map(u => u.name),
      ...tickets.map(t => t.installerName).filter(Boolean)
    ])
  ) as string[];

  const contractorsList = Array.from(
    new Set([
      ...contractors.map(c => c.name),
      ...tickets.map(t => t.contactorName).filter(Boolean)
    ])
  ) as string[];

  const areasList = Array.from(
    new Set([
      ...coverageAreas.map(a => a.name),
      ...tickets.map(t => t.area).filter(Boolean)
    ])
  ) as string[];

  return (
    <AppContext.Provider
      value={{
        currentUser,
        isLoggedIn,
        login,
        logout,
        refreshAuthSession,
        users,
        hasPermission,
        rolePermissions,
        rolePermissionsVersion,
        updateRolePermissions,
        globalConflict,
        clearGlobalConflict,
        resolveGlobalConflict,
        canDelete,
        canImport,
        canEditWOData,
        operationalDate,
        todayWIB,
        setOperationalDate,
        isSessionModalOpen,
        setIsSessionModalOpen,
        isChangePasswordModalOpen,
        setIsChangePasswordModalOpen,
        registerDispatchAccount,
        registerLeaderAccount,
        registerInstallerAccount,
        toggleUserStatus,
        resetUserPassword,
        deleteUser,
        updateUser,
        executeComprehensiveDeduplication,
        contractors,
        addContractor,
        updateContractor,
        deleteContractor,
        autoRegisterContractors,
        coverageAreas,
        addCoverageArea,
        updateCoverageArea,
        deleteCoverageArea,
        rootCauseCategories,
        workResultsList,
        updateRootCauseCategories,
        saveTechnicalReport,
        saveProgressReport,
        uploadWoPhotoEvidence,
        updateWoPhotoEvidenceMetadata,
        checkInWorkOrder,
        deleteWoPhotoEvidence,
        verifyTechnicalReport,
        bulkVerifyTechnicalReports,
        startWorkOnTicket,
        approveProgressReport,
        bulkApproveProgressReports,
        rejectProgressReport,
        submitKendalaReport,
        tickets,
        scopedTickets,
        activeTodayTickets,
        scopedActiveTickets,
        overdueTickets,
        exceptionTickets,
        overdueSummary,
        classificationSummary,
        ticketMyRepublicCount,
        woAssignedTodayCount,
        isWoAssignedTodayLoading,
        woAssignedTodayError,
        woAssignedTodayDateWIB,
        refreshWoAssignedTodayCount,
        applyWoAssignedTodayCount,
        refreshOverdueTickets,
        refreshActiveTickets,
        refreshTicketById,
        getTicketById,
        createTicket,
        updateTicket,
        assignTicketPersonnel,
        bulkAssignPersonnel,
        reassignTicketPersonnel,
        rescheduleOverdueAppointment,
        bulkRescheduleOverdueAppointments,
        previewOverdueImportReschedule,
        startOverdueImportReschedule,
        resumeRescheduleJob,
        retryFailedRescheduleJob,
        fetchActiveRescheduleJobs,
        updateTicketStatus,
        reopenTicket,
        archiveTicket,
        restoreTicket,
        deleteTicket,
        bulkDeleteTickets,
        deleteCustomerData,
        bulkImportTickets,
        deleteImportedTicketsByDate,
        ticketMessages,
        totalLiveChatUnreadCount,
        liveChatUnreadTicketsCount,
        liveChatReconnectVersion,
        unreadSummaryError,
        refreshLiveChatUnreadSummary,
        presenceByUserId,
        typingByTicketId,
        sendTicketMessage,
        retryTicketMessage,
        sendTypingIndicator,
        loadOlderTicketMessages,
        getTicketPaginationCursor,
        uploadChatAttachment,
        getMessagesForTicket,
        refreshMessagesForTicket,
        markTicketMessagesAsRead,
        getTicketUnreadCount,
        getTicketAuthoritativeChatCount,
        templates,
        createTemplate,
        updateTemplate,
        deleteTemplate,
        getWhatsAppPreviewForTicket,
        recordWhatsAppOpened,
        recordWhatsAppConfirmed,
        recordWhatsAppReschedule,
        recordWhatsAppUnreachable,
        workflowRules,
        toggleWorkflowRule,
        updateWorkflowRule,
        headerMappings,
        updateHeaderMapping,
        canonicalFields,
        updateCanonicalFieldConfig,
        auditLogs,
        addAuditLog,
        ticketActivities,
        waLogs,
        googleSheetsConfig,
        updateGoogleSheetsConfig,
        syncGoogleSheetsNow,
        leadersList,
        installersList,
        contractorsList,
        areasList,
        toast,
        showToast,
        openOfflineSyncCenter: () => {
          if (currentUserRef.current?.role === 'super_admin') {
            setIsOfflineModalOpen(true);
          }
        },
        isDataLoading,
        dataLoadError,
        loginFlashError,
        clearLoginFlashError,
        installerAutoGpsStage,
        installerAttendanceCleared,
        setInstallerAttendanceCleared,
        installerGpsFailure,
        installerGpsRetryBusy,
        retryInstallerGpsPairing,
        openInstallerGpsFailureDialog,
        closeInstallerGpsFailureDialog,
        syncPendingInstallerOperationalData,
        completePreAuthenticatedInstallerLogin,
        loadCentralData,
        syncStage,
        isProgressiveHydrating,
        markTicketEditing,
        revalidateWoView,
        loadTicketDetailOnDemand,
        completeMandatoryPasswordChange,
        applyRotatedPasswordSession,
        staffNotifications,
        staffNotificationUnreadCount,
        refreshStaffNotifications,
        markStaffNotificationReadInApp,
        markAllStaffNotificationsReadInApp,
        dismissStaffNotificationInApp,
        staffAccessMode,
        activeLeaveInfo,
        leaveAccessVerificationError,
        applyLeaveAccessState,
        databaseStatus,
        databaseLoading,
        isDatabaseReady,
        realtimeConnectionState: realtimeStatusInfo.state,
        realtimeStatusInfo,
        globalSyncStatus,
        reconnectRealtimeNow,
        syncStatus,
        lastSyncTime,
        syncError,
        refreshDatabaseData,
        reportDropdownCategories,
        isDropdownCategoriesLoading,
        addReportDropdownCategory,
        updateReportDropdownCategory,
        deleteReportDropdownCategory,
        toggleReportDropdownCategoryActive,
        chatCategories,
        addChatCategory,
        updateChatCategory,
        deleteChatCategory,
        toggleChatCategoryActive,
        setTicketChatCategory,
        hierarchicalStatuses,
        saveHierarchicalDroplistsDirect,
        addHierarchicalStatus,
        updateHierarchicalStatus,
        deleteHierarchicalStatus,
        addHierarchicalReason,
        updateHierarchicalReason,
        deleteHierarchicalReason,
        moveHierarchicalReason,
        addHierarchicalRemark,
        updateHierarchicalRemark,
        deleteHierarchicalRemark,
        getReasonsForStatus,
        getRemarksForReason,
        reconcileDroplistsNow,
        kpiSummary,
        isKpiLoading,
        lastKpiUpdatedAt,
        kpiError,
        kpiContractorFilter,
        kpiAreaFilter,
        setKpiContractorFilter,
        setKpiAreaFilter,
        refreshKpiSummary,
        woMutationVersion,
        activateDashboardRefresh,
        activeKpiDrilldown,
        setActiveKpiDrilldown,
        activeImportBatchFilter,
        setActiveImportBatchFilter,
        importBatchTickets,
        isLoadingImportBatchTickets,
        loadTicketsForImportJob,
        clearAllWoDrilldowns
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
