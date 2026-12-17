export type UserRole = 'super_admin' | 'dispatch' | 'leader' | 'installer';

export type DataSyncStatus = 'LOADING' | 'SYNCING' | 'SAVED' | 'OFFLINE' | 'ERROR';

export interface User {
  id: string;
  userId?: string;
  authUserId?: string;
  firebaseUid?: string;
  name: string;
  username: string;
  email?: string;
  phone?: string;
  role: UserRole;
  contractor?: string;
  contractorId?: string;
  area?: string;
  clusterName?: string;
  active: boolean;
  passwordHash?: string;
  permissions?: string[];
  mustChangePassword?: boolean;
  lastLoginAt?: string;
  lastLoginIp?: string;
  passwordChangedAt?: string;
  accountStatus?: 'active' | 'inactive' | 'locked';
  lockedUntil?: string;
  loginCount?: number;
  isArchived?: boolean;
  leaveGroup?: 1 | 2 | 3 | 4 | null;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deletionReason?: string;
  createdAt?: string;
}

export interface ContactConversation {
  id: string;
  woNumber: string;
  ticketId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  area?: string;
  contractor?: string;
  channelType: 'dispatch_leader' | 'leader_installer' | 'general';
  lastMessageSnippet?: string;
  lastMessageAt: string;
  unreadCount: number;
  participants: string[];
  createdAt: string;
}

export interface BasecampLocation {
  id: string;
  contractorId: string;
  contractorName: string;
  name: string;
  area: string;
  address: string;
  latitude?: number;
  longitude?: number;
  phone: string;
  leaderName: string;
  installerCount: number;
  active: boolean;
}

export interface DroplistItem {
  id: string;
  category: 'status_agent' | 'status_installer' | 'ticket_category' | 'slot_time' | 'installation_type' | 'service_type' | 'root_cause';
  label: string;
  value: string;
  order: number;
  active: boolean;
}

export interface Contractor {
  id: string;
  name: string;
  code: string;
  coverageAreas: string[];
  leaderId?: string;
  leaderName?: string;
  phone?: string;
  email?: string;
  active: boolean;
  createdAt: string;
}

export interface CoverageArea {
  id: string;
  name: string;
  clusters: string[];
  active: boolean;
}

export interface RootCauseCategory {
  id: string;
  name: string;
  description?: string;
  items: string[];
}

export type TechnicalPhotoSlotKey =
  | 'opm'
  | 'barcode_sn'
  | 'fat_pole'
  | 'fat_port'
  | 'customer_install'
  | 'customer_house'
  | 'fat_attenuation'
  | 'speedtest';

export interface SpeedTestMetadata {
  downloadMbps?: number;
  uploadMbps?: number;
  pingMs?: number;
}

export type GeotagStatus =
  | 'valid'
  | 'weak'
  | 'pending'
  | 'failed'
  | 'missing'
  | 'gallery_unverified';

export interface WorkOrderGeoLocation {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  altitudeMeters?: number;
  headingDeg?: number;
  speedMps?: number;
  capturedAt: string;
  uploadedAt?: string;
  photoUrl?: string;
  storagePath?: string;
  photoId?: string;
  slotKey: 'customer_house' | 'fat_attenuation';
  technicianId?: string;
  technicianName?: string;
  locationSource?: string;
  geotagStatus?: GeotagStatus;
  fieldNotes?: string;
}

export interface TechnicalPhotoSlot {
  id?: string;
  slotKey: TechnicalPhotoSlotKey;
  title: string;
  url: string;
  storagePath?: string;
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  capturedAt?: string;
  capturedAtIso?: string;
  uploadedAt?: string;
  badgeText?: string;
  statusTag?: string;
  latitude?: number;
  longitude?: number;
  gpsAccuracyMeters?: number;
  altitudeMeters?: number;
  headingDeg?: number;
  speedMps?: number;
  locationSource?: string;
  permissionStatus?: string;
  geotagStatus?: GeotagStatus;
  captureMethod?: 'camera' | 'gallery';
  technicianId?: string;
  technicianName?: string;
  woNumber?: string;
  clientCaptureId?: string;
  sha256?: string;
  uploadStatus?: 'uploaded' | 'uploading' | 'failed' | 'pending_offline';
  uploadError?: string;
  fieldNotes?: string;
  speedtest?: SpeedTestMetadata;
}

export interface TechnicalReport {
  id: string;
  ticketId: string;
  mainCategory?: string;
  rootCause?: string;
  subCategory?: string;
  workResult: string;
  technicalDescription: string;
  correctiveAction: string;
  usedMaterials?: string;
  deviceSerialNumber?: string;
  opticalPowerDbm?: string;
  opticalPowerRx?: string;
  fatRedamanDbm?: string;
  dropcoreLength?: string;
  fatPort?: string;
  rootCauseCategory?: string;
  rootCauseSubCategory?: string;
  photos?: string[];
  photoSlots?: TechnicalPhotoSlot[];
  customerSignatureUrl?: string;
  customerConsentConfirmed?: boolean;
  startTime?: string;
  endTime?: string;
  photoBeforeUrl?: string;
  photoAfterUrl?: string;
  additionalNotes?: string;
  verifiedByDispatch?: boolean;
  verifiedAt?: string;
  verifiedBy?: string;
  verifiedById?: string;
  verificationNotes?: string;
  submittedBy: string;
  submittedAt: string;
  updatedAt?: string;
}

export interface ProgressReportEntry {
  id: string;
  ticketId: string;
  timestamp: string;
  submittedBy: string;
  userRole?: string;
  reportStatus: string;
  reasonReport: string;
  rootCause?: string;
  remarksReport: string;
  installerName?: string;
  appointmentDate?: string;
  slotTime?: string;
  reportStatusId?: string;
  reportStatusLabel?: string;
  reasonReportId?: string;
  reasonReportLabel?: string;
  rootcauseId?: string;
  rootcauseLabel?: string;
  approvalStatus?: WOApprovalStatus;
  approvedAt?: string;
  approvedBy?: string;
  approvedById?: string;
  approvalNotes?: string;
  rejectedAt?: string;
  rejectedBy?: string;
  rejectedById?: string;
  rejectionReason?: string;
  revisionReason?: string;
  versionNumber?: number;
  submittedById?: string;
}

export interface KendalaReportEntry {
  id: string;
  ticketId: string;
  woNumber: string;
  installerId: string;
  installerName: string;
  reasonId?: string;
  reasonLabel?: string;
  description: string;
  photoUrl: string;
  storagePath?: string;
  fileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  status?: 'Pending Technical' | 'Resolved';
  createdAt: string;
}

export interface ChatAttachment {
  id: string;
  url: string;
  storagePath?: string;
  downloadUrl?: string;
  type?: 'image' | 'file';
  fileName: string;
  fileSize: number;
  mimeType: string;
  uploadStatus?: 'uploading' | 'uploaded' | 'failed';
  error?: string;
}

export type ChatMessageDeliveryStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface TicketMessage {
  id: string;
  clientMessageId?: string;
  ticketId: string;
  woNumber: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  category?: string;
  attachments: ChatAttachment[];
  timestamp: string;
  updatedAt?: string;
  deliveredTo?: string[];
  deliveredAt?: Record<string, string>;
  readBy?: string[];
  readAt?: Record<string, string>;
  isCheckIn?: boolean;
  deliveryStatus?: ChatMessageDeliveryStatus;
  localError?: string;
}

export type WhatsAppConfirmationStatus =
  | 'not_prepared'
  | 'ready'
  | 'opened_in_whatsapp'
  | 'awaiting_confirmation'
  | 'confirmed'
  | 'reschedule_requested'
  | 'unreachable'
  | 'invalid_number'
  | 'cancelled';

export type DispatchApprovalWoAgentStatus =
  | 'Done'
  | 'Pending'
  | 'Reschedule'
  | 'Cancel';

export type DispatchApprovalOutcome =
  | 'Approved - Done'
  | 'Approved - Pending'
  | 'Approved - Reschedule'
  | 'Approved - Cancel';

export type TicketStatusWOAgent =
  | 'Pending'
  | 'Assigned'
  | 'In Progress'
  | 'PROGRESS'
  | 'Resolved'
  | 'Done'
  | 'Reschedule'
  | 'Cancel'
  | 'Cancelled'
  | 'Closed'
  | (string & {});

export type TicketStatusWOInstaller =
  | 'Unassigned'
  | 'Assigned'
  | 'En Route'
  | 'On Site'
  | 'In Progress'
  | 'PROGRESS'
  | 'Installed'
  | 'Pending Technical'
  | 'Failed / Cancelled'
  | 'Completed';

export type WODistributionStatus =
  | 'distributed'
  | 'unmapped_contractor'
  | 'unmapped_leader'
  | 'coverage_mismatch'
  | 'schedule_not_available'
  | 'unmatched_installer'
  | 'pending';

export type WOApprovalStatus =
  | 'NONE'
  | 'BUTUH APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'REVISI';

export interface Ticket {
  id: string;
  // --- A. Core Identification & Work Order ---
  woNumber: string;
  workOrderNumber?: string;
  idCustomer: string;
  customerId?: string;
  ticketNumber?: string;
  ticketDate?: string;
  date: string;
  dateUpload?: string;
  fileName?: string;
  agentId?: string;

  // --- B. Customer Details & Contacts ---
  customerName: string;
  endUserName?: string;
  customerPhone: string;
  customerContact1?: string;
  customerContact2?: string;
  customerContact3?: string;
  customerPhoneNormalized?: string;
  streetName?: string;
  streetAlternatif?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  clusterName?: string;
  area: string;
  latitude?: number;
  longitude?: number;
  houseLocation?: WorkOrderGeoLocation;
  fatLocation?: WorkOrderGeoLocation;

  // --- C. Appointment & Schedule ---
  appointmentDate?: string;
  appointmentType?: string;
  slotTime: string;
  ticketCategory: string;
  initialTicketCategory?: string;

  // --- D. Network & Technical Infrastructure (BASE_DATA_WO baseline) ---
  installationType?: string;
  serviceType?: string;
  homepassType?: string;
  homepassDetailId?: string;
  oltCode?: string;
  fdtCode?: string;
  fatCode?: string;
  fat?: string;
  fdt?: string;
  fatPort?: string;
  dropcoreLength?: string;
  dropcoreLengthMeter?: number | string;
  fatRedamanDbm?: number | string;
  rosetRedamanDbm?: number | string;
  oltRegistrationStatus?: string;
  stbSerialNumber?: string;
  regionName?: string;
  customerCoordinates?: string;
  distanceKm?: number | string;
  reassignHistoryCount?: number;
  photoEvidenceCount?: number;
  customerSignatureUrl?: string;
  dispatchRejectionNotes?: string;
  dataQualityFlags?: string;
  plan?: string;
  serviceAgingMaintenance?: string;
  vendorName?: string;
  router?: string;
  ontBrand?: string;
  ontModel?: string;
  routerBrand?: string;
  routerModel?: string;
  routerSerialNumber?: string;
  stb1Sn?: string;
  stb1Mac?: string;
  stb2Sn?: string;
  stb2Mac?: string;
  stb3Sn?: string;
  stb3Mac?: string;
  ontSerialNumber?: string;
  ontMacAddress?: string;
  rgSerialNumber?: string;
  rgMacAddress?: string;

  // --- E. Contractor, Leader & Installer ---
  contactorName: string;
  contractorName?: string;
  contractorId?: string;
  leaderName?: string;
  leaderId?: string;
  leaderContact?: string;
  corlapName?: string;
  corlapContact?: string;
  installerName?: string;
  installerId?: string;
  installerUid?: string;
  assignedTo?: string;
  assignedToUid?: string;
  installerContact?: string;
  installerContact2?: string;
  installerEmail?: string;
  dateAssignAgent?: string;
  dateAssignTechnician?: string;
  assignedAt?: string;
  assignedBy?: string;
  reassignedAt?: string;
  reassignedBy?: string;
  reassignmentReason?: string;
  assignmentHistory?: WOAssignmentHistory[];

  // --- F. Automatic Distribution Engine Status ---
  distributionStatus?: WODistributionStatus;
  distributionNotes?: string;
  distributedAt?: string;
  distributedBy?: string;

  // --- G. Operational Statuses ---
  statusWOAgent: TicketStatusWOAgent;
  statusWOInstaller: TicketStatusWOInstaller;
  statusWhatsApp: WhatsAppConfirmationStatus;
  remarksWOInstaller?: string;
  remarksAgent?: string;
  remarks?: string;

  // --- H. Technical Report & Report Hierarchy ---
  technicalReport?: TechnicalReport;
  progressReports?: ProgressReportEntry[];
  kendalaReports?: KendalaReportEntry[];
  reportStatusId?: string;
  reportStatusLabel?: string;
  reasonReportId?: string;
  reasonReportLabel?: string;
  rootcauseId?: string;
  rootcauseLabel?: string;

  // --- H.1 Work Start & Execution Tracking (Mulai Kerjakan) ---
  workStartedAt?: string;
  workStartedBy?: string;
  workStartedById?: string;

  // --- H.2 Dispatch Approval Flow (Status Approval) ---
  approvalStatus?: WOApprovalStatus;
  dispatchApprovalStatus?: DispatchApprovalOutcome | string;
  ticketResult?: 'Closed' | 'Open' | string;
  approvalNotes?: string;
  verificationNotes?: string;
  approvedAt?: string;
  approvedBy?: string;
  approvedById?: string;
  rejectedAt?: string;
  rejectedBy?: string;
  rejectedById?: string;
  rejectionReason?: string;
  approvalHistory?: DispatchApprovalHistoryEntry[];
  verificationHistory?: VerificationHistoryEntry[];

  // --- I. Closure & Completion ---
  closedAt?: string;
  closedBy?: string;
  closedById?: string;
  closeNotes?: string;
  reopenReason?: string;
  reopenedAt?: string;
  reopenedBy?: string;
  reopenedById?: string;
  reopenCount?: number;
  reopenHistory?: ReopenHistoryEntry[];

  // --- J. Live Chat Indicators ---
  chatMessagesCount?: number;
  lastMessageAt?: string;
  lastMessageSnippet?: string;
  chatCategory?: string;

  // --- K. WhatsApp Tracking ---
  waMessagePreview?: string;
  waGeneratedUrl?: string;
  waLastOpenedAt?: string;
  waConfirmedAt?: string;

  // --- L. Check-in, Check-out & Work Duration ---
  checkInAt?: string;
  checkOutAt?: string;
  workDurationMinutes?: number;
  workDurationFormatted?: string;
  workSessionStatus?: 'Belum Check-in' | 'Sedang Dikerjakan' | 'Selesai';
  workSessions?: {
    sessionId: string;
    checkInAt: string;
    checkOutAt?: string;
    durationMinutes?: number;
    durationFormatted?: string;
    completedAt?: string;
    savedBy?: string;
    status?: 'Belum Check-in' | 'Sedang Dikerjakan' | 'Selesai';
  }[];
  waConfirmedBy?: string;
  waConfirmationNotes?: string;

  // --- L. Soft Delete & Auditing (Super Admin Exclusive) ---
  isArchived: boolean;
  archivedAt?: string;
  archivedBy?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deletionReason?: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;

  // --- M. Unmapped & Unnamed Dynamic Columns ---
  unmappedHeaders?: string[];
  additionalFields?: Record<string, string>;

  // --- N. Import Tracking & 7-Day Retention ---
  importedAt?: string;
  importDate?: string; // Format: YYYY-MM-DD
  importBatchId?: string;

  // --- O. Offline Database Synchronization Status ---
  _offlineSyncStatus?: 'synced' | 'pending' | 'conflict';
  _offlineLastModified?: string;

  // --- P. Centralized WO Classification Metadata (Display/Query Only) ---
  woClassification?: WoClassification;
  overdueDays?: number;
  overdueDurationBucket?: OverdueDurationBucket | null;
  classificationDateWIB?: string;

  // --- P.1 Overdue Reschedule Lineage (New WO Replacement Tracking) ---
  rescheduledFromWoId?: string;
  rescheduledFromWoNumber?: string;
  originalWoId?: string;
  originalWoNumber?: string;
  rescheduledToWoId?: string;
  rescheduledToWoNumber?: string;
  rescheduledAt?: string;
  rescheduledBy?: string;
  rescheduledById?: string;
  rescheduleReason?: string;
  isRescheduledReplacement?: boolean;
  isRescheduledSuperseded?: boolean;
}

export interface WOAssignmentHistory {
  id: string;
  woNumber: string;
  ticketId: string;
  previousInstallerName?: string;
  previousInstaller?: string;
  newInstallerName: string;
  assignedInstaller?: string;
  leaderName: string;
  performedBy?: string;
  performedByRole?: string;
  leaderId?: string;
  contractorName?: string;
  timestamp: string;
  reason: string;
  previousStatus?: string;
  newStatus?: string;
  sourceAction: 'initial_assignment' | 'reassign';
}

export interface DispatchApprovalHistoryEntry {
  id: string;
  timestamp: string;
  approvedBy: string;
  approvedById?: string;
  approvalStatus: 'APPROVED';
  dispatchApprovalStatus: DispatchApprovalOutcome | string;
  woAgentStatus: DispatchApprovalWoAgentStatus | string;
  ticketResult: 'Closed' | string;
  approvalNotes?: string;
  reportStatusLabel?: string;
  reportVersionNumber?: number;
  actionType?: 'APPROVED' | 'VERIFIED' | 'REVISION_REQUESTED' | string;
  previousStatus?: string;
  newStatus?: string;
  actorUserId?: string;
  actorUsername?: string;
  actorRole?: UserRole | string;
}

export interface VerificationHistoryEntry {
  id: string;
  ticketId: string;
  woNumber: string;
  actionType: 'VERIFIED' | 'APPROVED' | 'REVISION_REQUESTED';
  previousStatus: string;
  newStatus: string;
  remarks: string;
  actorUserId: string;
  actorUsername: string;
  actorName: string;
  actorRole: UserRole | string;
  timestamp: string;
}

export interface ReopenHistoryEntry {
  id: string;
  timestamp: string;
  performedBy: string;
  performedById?: string;
  performedByRole?: UserRole | string;
  reason: string;
  previousApprovalStatus?: string;
  previousDispatchApprovalStatus?: string;
  previousWoAgentStatus?: string;
  previousTicketResult?: string;
  previousApprovedAt?: string;
  previousApprovedBy?: string;
  previousApprovalNotes?: string;
  newApprovalStatus?: WOApprovalStatus;
  newWoAgentStatus?: TicketStatusWOAgent;
  newTicketResult?: string;
}

export interface TicketActivity {
  id: string;
  ticketId: string;
  woNumber: string;
  action: string;
  description: string;
  performedBy: string;
  userRole: UserRole;
  timestamp: string;
  metadata?: Record<string, any>;
}

export interface WhatsAppTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  messageBody: string;
  availableVariables: string[];
  isDefault: boolean;
  active: boolean;
  editableByRole: UserRole[];
  createdBy: string;
  updatedBy: string;
  version: number;
  lastUpdated: string;
}

export interface WhatsAppMessageLog {
  id: string;
  ticketId: string;
  woNumber: string;
  customerName: string;
  customerPhone: string;
  templateId?: string;
  messageBody: string;
  url: string;
  eventType: 'url_generated' | 'opened_in_whatsapp' | 'copied' | 'marked_confirmed' | 'marked_rescheduled' | 'marked_unreachable';
  performedBy: string;
  userRole: UserRole;
  notes?: string;
  timestamp: string;
}

export interface WorkflowRule {
  id: string;
  name: string;
  description: string;
  trigger: 
    | 'ticket_imported'
    | 'ticket_created'
    | 'installer_assigned'
    | 'slot_time_changed'
    | 'installer_changed'
    | 'wo_status_changed'
    | 'phone_updated'
    | 'confirmation_required'
    | 'ticket_completed';
  conditions: {
    field?: string;
    operator: 'equals' | 'not_equals' | 'contains' | 'is_not_empty';
    value?: string;
  }[];
  actions: {
    type: 'prepare_whatsapp' | 'notify_leader' | 'notify_installer' | 'log_event' | 'update_wa_status';
    templateId?: string;
    targetStatus?: WhatsAppConfirmationStatus;
  }[];
  enabled: boolean;
  executionCount: number;
  lastExecutedAt?: string;
}

export interface ColumnConfig {
  key: string;
  label: string;
  visible: boolean;
  order: number;
  width?: number; // in pixels or min-width
  align?: 'left' | 'center' | 'right';
  format?: 'text' | 'date' | 'phone' | 'badge' | 'status_agent' | 'status_installer' | 'status_wa' | 'code';
  sticky?: 'left' | 'right' | 'none';
  wrapText?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  categoryGroup?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
  description?: string;
  mandatory?: boolean;
  badgeHint?: string;
}

export interface TablePreset {
  id: string;
  name: string;
  description: string;
  columns: ColumnConfig[];
  density: 'compact' | 'comfortable' | 'spacious';
  rowsPerPage: number;
}

export interface ToolbarButtonConfig {
  id: string;
  label: string;
  icon: string;
  visible: boolean;
  order: number;
  roleRequired?: UserRole[];
  group: 'primary' | 'secondary' | 'more_menu';
  color?: string;
}

export interface SectionDetailConfig {
  id: string;
  title: string;
  visible: boolean;
  order: number;
  fields: {
    key: string;
    label: string;
    visible: boolean;
    order: number;
    width: 'full' | 'half' | 'third';
    isReadOnly?: boolean;
  }[];
}

export interface UIConfiguration {
  id: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  
  // Global Theme & Layout
  global: {
    appName: string;
    logoIcon: string;
    primaryColor: string; // e.g., 'blue', 'indigo', 'emerald', 'slate', 'violet'
    themeMode: 'light' | 'dark' | 'system';
    fontScale: 'small' | 'medium' | 'large';
    density: 'compact' | 'comfortable' | 'spacious';
    contentWidth: 'contained' | 'full';
    borderRadius: 'none' | 'small' | 'medium' | 'large';
    buttonStyle: 'solid' | 'subtle' | 'outline';
    tableStyle: 'bordered' | 'striped' | 'minimal';
    sidebarState: 'expanded' | 'minimized' | 'closed';
    sidebarCollapsed: boolean;
    toolbarPosition: 'top' | 'floating' | 'inline';
    modalSize: 'small' | 'medium' | 'large' | 'full';
  };

  // Ticket Table Configuration
  ticketsTable: {
    columns: ColumnConfig[];
    density: 'compact' | 'comfortable' | 'spacious';
    rowsPerPage: number;
    showEmptyFields: boolean;
    activePresetId: string;
    presets: TablePreset[];
    cellFontSize?: 'small' | 'medium' | 'large';
    freezeColumnCount?: number;
    smartOmitEmpty?: boolean;
    showHoverTooltips?: boolean;
  };

  // Toolbar Configuration
  toolbar: {
    buttons: ToolbarButtonConfig[];
    showSearch: boolean;
    showFilters: boolean;
    showExport: boolean;
    showImport: boolean;
    showArchiveToggle: boolean;
    showDensityToggle: boolean;
  };

  // Ticket Detail Configuration
  ticketDetail: {
    showEmptyFields: boolean;
    sections: SectionDetailConfig[];
  };

  // Page Specific Layouts
  pageLayouts: {
    dashboard: { sectionOrder: string[]; columns: number };
    tickets: { layout: 'table' | 'cards'; filterPosition: 'top' | 'sidebar' };
    importWO: { showInstructions: boolean };
    detail: { layout: 'two_column' | 'single_column' };
  };

  // Device Specific Configuration (Android vs PC layout)
  device: {
    mode: 'auto' | 'pc' | 'android';
    
    // Android / Smartphone Ergonomics
    android: {
      layoutType: 'cards' | 'compact_table';
      touchTargetSize: 'comfortable' | 'large' | 'compact';
      showBottomNavigation: boolean;
      cardDensity: 'spacious' | 'comfortable' | 'compact';
      showQuickCall: boolean;
      showQuickWhatsApp: boolean;
      showQuickDetail: boolean;
      highContrastBadges: boolean;
      autoCloseSidebarOnNavigate: boolean;
    };

    // PC / Desktop Productivity
    pc: {
      tableDensity: 'compact' | 'comfortable' | 'spacious';
      stickyColumns: boolean;
      wideScreenFullWidth: boolean;
      showInlineFilters: boolean;
      showBulkToolbar: boolean;
      actionButtonsLayout: 'inline_icons' | 'labeled_buttons' | 'overflow_menu';
      multiColumnDetail: boolean;
    };
  };

  // Menu Navigation Mode Configuration
  navigationSettings?: NavigationSettings;
}

export type NavigationDisplayMode = 'accordion' | 'static';

export interface CategoryAccordionConfig {
  accordionEnabled: boolean;
  title?: string;
  icon?: string;
  order?: number;
}

export interface NavigationSettings {
  categories: Record<string, CategoryAccordionConfig>;
  allowMultipleOpenGroups?: boolean;
  // Legacy fields kept for backward compatibility
  defaultMode?: NavigationDisplayMode;
  roleModes?: {
    super_admin?: NavigationDisplayMode;
    dispatch?: NavigationDisplayMode;
    leader?: NavigationDisplayMode;
    installer?: NavigationDisplayMode;
  };
  categoryModes?: Record<string, NavigationDisplayMode>;
}

export interface NavCategoryConfig {
  id: string;
  name: string;
  icon?: string;
  order: number;
  isActive: boolean;
  mode: 'accordion' | 'static';
  allowMultipleOpen?: boolean;
}

export interface StandaloneMenuItem {
  id: string;
  label: string;
  icon: string;
  order: number;
  visible: boolean;
  roles: string[];
  badge?: string | number;
  badgeColor?: 'purple' | 'amber' | 'emerald' | 'rose';
}

export interface NavSubmenuItem {
  id: string;
  label: string;
  icon: string;
  categoryId: string;
  order: number;
  visible: boolean;
  roles: string[];
  badge?: string | number;
  badgeColor?: 'purple' | 'amber' | 'emerald' | 'rose';
  highlight?: boolean;
}

export interface NavigationConfigDoc {
  categories: NavCategoryConfig[];
  standaloneMenus: StandaloneMenuItem[];
  submenuItems: NavSubmenuItem[];
  accordionSettings: {
    allowMultipleOpenGroups: boolean;
  };
  navigationVersion: number;
  updatedAt: string;
  updatedBy: string;
}

/**
 * Standardize category IDs to permanent canonical identifiers.
 * Example: 'Contractor & Area' -> 'contractor_area', 'Installer' -> 'installer', 'Menu Tambahan' -> 'menu_tambahan'
 */
export function getCategoryPermanentId(nameOrId: string): string {
  if (!nameOrId) return '';
  const clean = nameOrId.trim().toLowerCase().replace(/[\s\-_]+/g, '');
  if (clean === 'contractorarea' || clean === 'contractor&area' || clean === 'contractor' || clean === 'wocontractor') return 'contractor_area';
  if (clean === 'installer' || clean === 'taskinstaller') return 'installer';
  if (clean === 'menutambahan' || clean === 'tambahan' || clean === 'setup' || clean === 'pelanggan' || clean === 'laporan') return 'menu_tambahan';
  if (clean === 'dashboard') return 'dashboard';
  return clean;
}

/**
 * Determine if a category has Accordion ON (true) or OFF (false / Static Menu)
 * All 3 categories default to Accordion ON (true)
 */
export function isCategoryAccordion(
  categoryIdOrName: string,
  navigationSettings?: NavigationSettings
): boolean {
  if (!categoryIdOrName) return true;
  const permId = getCategoryPermanentId(categoryIdOrName);

  // 1. Direct check in navigationSettings.categories
  if (navigationSettings?.categories) {
    if (navigationSettings.categories[permId] !== undefined) {
      return Boolean(navigationSettings.categories[permId].accordionEnabled);
    }
    const snakeId = permId.replace(/([A-Z])/g, '_$1').toLowerCase();
    if (navigationSettings.categories[snakeId] !== undefined) {
      return Boolean(navigationSettings.categories[snakeId].accordionEnabled);
    }
    if (navigationSettings.categories[categoryIdOrName] !== undefined) {
      return Boolean(navigationSettings.categories[categoryIdOrName].accordionEnabled);
    }
  }

  // 2. Default: all 3 main categories are Accordion ON
  return true;
}

export interface CanonicalFieldConfig {
  canonicalField: string;
  displayLabel: string;
  aliases: string[];
  dataType: 'string' | 'phone' | 'date' | 'time_slot' | 'status' | 'number';
  category: 'core' | 'customer' | 'location' | 'technical' | 'assignment' | 'status' | 'metadata';
  required: boolean;
  validationRules?: string[];
  sourceMapping?: string;
  normalizationRules?: string;
  displayOrder: number;
  visible: boolean;
  editableByRoles: UserRole[];
}

export interface HeaderMapping {
  standardField: string;
  label: string;
  aliases: string[];
  required: boolean;
  category: 'core' | 'customer' | 'location' | 'technical' | 'assignment' | 'status';
}

export interface LeaderScheduleSlot {
  slotTime: string;
  date: string;
  assignedCount: number;
  maxCapacity: number;
  tickets: Ticket[];
}

export type ImportMode = 'new' | 'update';

export type ImportRowStatusType =
  | 'VALID'
  | 'DATA KOSONG'
  | 'HEADER TIDAK DITEMUKAN'
  | 'FORMAT TIDAK VALID'
  | 'WO DUPLIKAT'
  | 'WO TIDAK DITEMUKAN'
  | 'INSTALLER TIDAK VALID';

export type ImportHeaderMappingStatus = 'mapped' | 'unmapped' | 'invalid' | 'conflict';

export type ImportSourceProfile = 'morajaws' | 'myrepublic' | 'mixed' | 'custom';

export interface ImportHeaderInspectionItem {
  columnIndex: number;
  sourceHeader: string;
  normalizedHeader: string;
  targetCanonicalKey: string | null;
  targetFieldLabel: string;
  sampleValue: string;
  mappingStatus: ImportHeaderMappingStatus;
  validationStatus: string;
  isIgnoredInMode?: boolean;
  isSeparateSourceField?: boolean;
}

export interface ImportMappingConflictInfo {
  canonicalKey: string;
  targetFieldLabel: string;
  sourceHeaders: string[];
  conflictingRowNumbers: number[];
  sampleValues: string[];
  reason: string;
}

export interface ParsedRowData {
  rowIndex: number;
  raw: Record<string, string>;
  mapped: Partial<Ticket>;
  isValid: boolean;
  statusType?: ImportRowStatusType;
  problematicColumns?: string[];
  validationErrors: string[];
  mappingConflictErrors?: string[];
  isDuplicate: boolean;
  unrecognizedColumns: string[];
  ignoredColumns?: string[];
  importMode?: ImportMode;
  installerStatus?: 'none' | 'matched' | 'not_found' | 'inactive' | 'ambiguous';
  appointmentDateMeta?: {
    date: string | null;
    rawValue: string;
    isValid: boolean;
    isEmpty: boolean;
    error?: string;
    formatDetected?: string;
  };
}

export interface DetectedImportContractor {
  id: string;
  name: string;
  code: string;
  coverageAreas: string[];
  clusters: string[];
  leaderName?: string;
  phone?: string;
  email?: string;
  isNew: boolean;
  woCount: number;
}

export interface ImportMergePreviewSummary {
  importMode?: ImportMode;
  sourceProfile?: ImportSourceProfile;
  totalSourceRows: number;
  validRows: number;
  invalidRows: number;
  matchedCustomerIdCount: number;
  matchedWoCount: number;
  fieldsToFillCount: number;
  unchangedPopulatedFieldsCount: number;
  ignoredHeadersCount: number;
  ignoredHeaders: string[];
  duplicateWoCount: number;
  missingCustomerIdCount: number;
  missingWoNumberCount: number;
  notFoundWoCount?: number;
  willCreateCount?: number;
  willUpdateCount?: number;
  invalidInstallerCount?: number;
  conflictCount?: number;
  hasMappingConflicts?: boolean;
  mappingConflicts?: ImportMappingConflictInfo[];
  headerMappingInspection?: ImportHeaderInspectionItem[];
  rowDetails?: Array<{
    rowNumber: number;
    woNumber: string;
    idCustomer: string;
    matchedExistingWo: boolean;
    matchedExistingCustomerCount: number;
    fieldsToFill: string[];
    unchangedFieldsCount: number;
    willCreate?: boolean;
    willUpdate?: boolean;
    woNotFound?: boolean;
    installerName?: string;
    installerValid?: boolean;
    hasConflict?: boolean;
  }>;
}

export interface TextToTableResult {
  importMode?: ImportMode;
  sourceProfile?: ImportSourceProfile;
  totalDetected: number;
  validCount: number;
  problematicCount: number;
  duplicateCount: number;
  notFoundCount?: number;
  invalidInstallerCount?: number;
  readyToImportCount?: number;
  unrecognizedHeaders: string[];
  ignoredHeaders?: string[];
  duplicateHeaders?: string[];
  detectedHeaders: string[];
  missingMandatoryHeaders?: string[];
  headerCheckPassed?: boolean;
  headerMappingInspection?: ImportHeaderInspectionItem[];
  mappingConflicts?: ImportMappingConflictInfo[];
  hasMappingConflicts?: boolean;
  parsedRows: ParsedRowData[];
  detectedContractors?: DetectedImportContractor[];
  newCoverageAreas?: string[];
  mergePreview?: ImportMergePreviewSummary;
}

export interface AuditLog {
  id: string;
  action: string;
  entity: 'ticket' | 'template' | 'workflow' | 'ui_config' | 'import_batch' | 'auth' | 'session' | 'database_sync' | 'global_config';
  entityId: string;
  details: string;
  performedBy: string;
  userRole: UserRole;
  timestamp: string;
}

export type ManagementDataPermission =
  | 'data.view'
  | 'data.validate'
  | 'data.import'
  | 'data.edit'
  | 'data.delete'
  | 'data.export'
  | 'data.sync.view'
  | 'data.sync.run'
  | 'data.audit.view';

export interface SessionMetadata {
  sessionId: string;
  userId: string;
  username: string;
  name: string;
  role: UserRole;
  contractor?: string;
  loginAt: string;
  lastActivityAt: string;
  expiresAt: string;
  status: 'active' | 'expired' | 'revoked';
  ipAddress?: string;
  userAgent?: string;
  deviceType?: 'desktop' | 'mobile' | 'tablet' | 'unknown';
}

export interface SessionConfig {
  sessionMaxDurationHours: number; // default: 8
  idleTimeoutMinutes: number; // default: 60
  extendOnActivity: boolean; // default: true
  maxActiveSessionsPerUser: number; // default: 3
  revokePreviousOnLogin: boolean; // default: false
  revokeOnDeactivate: boolean; // default: true
  revokeOnPasswordChange: boolean; // default: true
}

export type SyncProcessStatus =
  | 'Connected'
  | 'Disconnected'
  | 'Syncing'
  | 'Success'
  | 'Partial Success'
  | 'Failed'
  | 'Pending';

export interface SyncHistoryEntry {
  jobId: string;
  syncType: 'full_sync' | 'pull_sheets' | 'push_sheets' | 'manual_check';
  startedAt: string;
  completedAt?: string;
  status: SyncProcessStatus;
  processedCount: number;
  successCount: number;
  failedCount: number;
  newRecordsCount: number;
  updatedRecordsCount: number;
  errorSummary?: string;
  dataSource: string;
  initiatedBy: string;
  initiatedByRole?: UserRole;
  durationMs?: number;
}

export interface SyncMonitoringStatus {
  appDbStatus: 'Connected' | 'Disconnected' | 'Degraded' | 'Pending';
  sheetsStatus: 'Connected' | 'Disconnected' | 'Unconfigured' | 'Invalid Credentials';
  lastSyncStatus: SyncProcessStatus;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  totalRecordsRead: number;
  totalRecordsProcessed: number;
  totalRecordsFailed: number;
  pendingChangesCount: number;
  isSyncing: boolean;
  currentJobId?: string;
}

export type DropdownCategoryType = 'report_status' | 'reason_report' | 'rootcause';

export interface ReportDropdownCategory {
  id: string;
  categoryType: DropdownCategoryType;
  name: string;
  description?: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
  isDeleted?: boolean;
}

export type NotificationSoundCategory =
  | 'normal'
  | 'success'
  | 'live_chat'
  | 'wo_assignment'
  | 'important'
  | 'critical';

export interface SoundCategoryPreferences {
  normal: boolean;
  success: boolean;
  live_chat: boolean;
  wo_assignment: boolean;
  important: boolean;
  critical: boolean;
}

export interface SoundCategoryVolumes {
  normal: number; // 0 to 100 (default 65)
  important: number; // 0 to 100 (default 85)
  critical: number; // 0 to 100 (default 90)
}

export interface SoundSettings {
  enabled: boolean;
  volume: number; // 0 to 100 (default 80)
  soundLoading: boolean;
  soundReady: boolean;
  soundReportSaved: boolean;
  soundError: boolean;
  soundSync: boolean;
  muteNormal?: boolean;
  criticalSeparate?: boolean;
  categoryVolumes?: SoundCategoryVolumes;
  categories?: SoundCategoryPreferences;
}

// -------------------------------------------------------------
// Contact Center Chat Category Configuration
// -------------------------------------------------------------
export interface ChatCategoryConfig {
  id: string;
  name: string;
  description?: string;
  color: string;
  order: number;
  active: boolean;
  isActive?: boolean;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Hierarchical Droplist Management (Status WO -> Reason WO -> Remarks)
// -------------------------------------------------------------
export interface HierarchicalRemark {
  id: string;
  name: string;
  text?: string;
  order: number;
  active: boolean;
  isActive?: boolean;
  reasonId?: string;
}

export interface HierarchicalReason {
  id: string;
  name: string;
  code?: string;
  order: number;
  active: boolean;
  isActive?: boolean;
  statusId?: string;
  remarks: HierarchicalRemark[];
}

export interface HierarchicalStatus {
  id: string;
  name: string;
  code?: string;
  order: number;
  active: boolean;
  isActive?: boolean;
  color?: string;
  reasons: HierarchicalReason[];
}

export interface HierarchicalDroplistData {
  statuses: HierarchicalStatus[];
  updatedAt: string;
  updatedBy: string;
}

// -------------------------------------------------------------
// WO Lifecycle KPI Summary, Drill-Down & History Progress Report
// -------------------------------------------------------------
export type WOKpiFilterKey =
  | 'total_today'
  | 'unassigned'
  | 'assigned'
  | 'not_checked_in'
  | 'checked_in_progress'
  | 'report_pending'
  | 'report_complete'
  | 'report_reschedule'
  | 'report_cancel'
  | 'butuh_approval'
  | 'approved'
  | 'approved_done'
  | 'approved_pending'
  | 'approved_reschedule'
  | 'approved_cancel'
  | 'revision_rejected'
  | 'revision_unassigned'
  | 'kendala_revisi'
  | 'closed'
  | 'unmapped_distribution'
  | 'field_checkin'
  | 'field_complete'
  | 'field_requested'
  | 'field_reschedule'
  | 'field_pending'
  | 'field_cancel';

export interface WOKpiDrilldownFilter {
  filterKey: WOKpiFilterKey;
  dateWIB?: string;
  contractor?: string;
  area?: string;
  installerName?: string;
}

export type WOKpiDrilldownSortBy =
  | 'woNumber'
  | 'customerName'
  | 'contractor'
  | 'area'
  | 'picDispatch'
  | 'approvalDate'
  | 'appointmentDate'
  | 'updatedAt'
  | 'installerName'
  | 'workStatus'
  | 'checkInAt';

export interface WOKpiDrilldownParams {
  filterKey: WOKpiFilterKey;
  date?: string;
  contractor?: string;
  area?: string;
  installerName?: string;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  limit?: number | 'ALL';
}

export interface WOKpiDrilldownResult {
  tickets: Ticket[];
  total: number;
  totalUnfiltered: number;
  page: number;
  limit: number | 'ALL';
  totalPages: number;
  filterKey: WOKpiFilterKey;
  dateWIB: string;
  contractorFilter: string;
  areaFilter: string;
  installerName?: string;
  scopeRole: UserRole | string;
  dataCompleteness: 'COMPLETE' | 'INCOMPLETE';
  serverTime?: string;
}

export interface ActiveImportBatchFilter {
  jobId: string;
  sourceFile?: string;
  templateType?: string;
  importedAt?: string;
  totalRows?: number;
  successfulRows?: number;
  updatedRows?: number;
  duplicateRows?: number;
  failedRows?: number;
}

export interface WOKpiVendorBreakdown {
  contractorId?: string;
  contractorName: string;
  total: number;
  unassigned: number;
  assigned: number;
  notCheckedIn: number;
  checkedInProgress: number;
  reportPending: number;
  reportComplete: number;
  reportReschedule: number;
  reportCancel: number;
  butuhApproval: number;
  approved: number;
  approvedDone?: number;
  approvedPending?: number;
  approvedReschedule?: number;
  approvedCancel?: number;
  revisionRejected: number;
  closed: number;
  unmapped: number;
}

export interface WOKpiAreaBreakdown {
  area: string;
  total: number;
  unassigned: number;
  checkedInProgress: number;
  butuhApproval: number;
  approved: number;
  approvedDone?: number;
  approvedPending?: number;
  approvedReschedule?: number;
  approvedCancel?: number;
  closed: number;
}

export interface WOKpiLeaderBreakdown {
  leaderName: string;
  contractorName: string;
  total: number;
  unassigned: number;
  assigned: number;
  checkedInProgress: number;
  butuhApproval: number;
  closed: number;
}

export interface WOKpiInstallerBreakdown {
  installerName: string;
  contractorName: string;
  area: string;
  total: number;
  checkedInProgress: number;
  butuhApproval: number;
  approved: number;
  approvedDone?: number;
  revisionRejected: number;
  closed: number;
}

export interface FieldDispatchKpiCounts {
  checkIn: number;
  complete: number;
  requested: number;
  reschedule: number;
  pending: number;
  cancel: number;
}

export interface WOKpiSummary {
  dateWIB: string;
  generatedAt: string;
  scopeRole: UserRole;
  scopeUserId?: string;
  scopeContractorId?: string | null;
  scopeContractor?: string | null;
  scopeArea?: string | null;
  contractorFilter: string;
  areaFilter: string;
  dataCompleteness?: 'COMPLETE' | 'INCOMPLETE';
  completenessWarning?: string;
  counts: {
    totalToday: number;
    unassigned: number;
    assigned: number;
    notCheckedIn: number;
    checkedInProgress: number;
    reportPending: number;
    reportComplete: number;
    reportReschedule: number;
    reportCancel: number;
    butuhApproval: number;
    approved: number;
    approvedDone: number;
    approvedPending: number;
    approvedReschedule: number;
    approvedCancel: number;
    approvalRatePct: number | null;
    completionRatePct: number | null;
    revisionRejected: number;
    revisionUnassigned: number;
    kendalaRevisi: number;
    closed: number;
    unmappedDistribution: number;
  };
  fieldDispatchCounts: FieldDispatchKpiCounts;
  byVendor: WOKpiVendorBreakdown[];
  byArea: WOKpiAreaBreakdown[];
  byLeader: WOKpiLeaderBreakdown[];
  byInstaller: WOKpiInstallerBreakdown[];
}

export type KpiFreshnessStatus = 'LIVE' | 'STALE' | 'ESTIMASI' | 'ERROR';

export interface ProgressReportHistoryItem {
  id: string;
  ticketId: string;
  woNumber: string;
  appointmentDate?: string;
  slotTime?: string;
  customerName?: string;
  installerName: string;
  installerId?: string;
  vendorName: string;
  area: string;
  leaderName?: string;
  versionNumber: number;
  reportStatus: 'PENDING' | 'COMPLETE' | 'RESCHEDULE' | 'CANCEL' | string;
  reasonReport?: string;
  rootCause?: string;
  remarks: string;
  submittedAt: string;
  submittedBy: string;
  approvalStatus: WOApprovalStatus | 'WAITING APPROVAL' | 'REVISION / REJECTED' | string;
  dispatchApprovalStatus?: string;
  ticketResult?: string;
  dispatchApprover?: string;
  dispatchApproverId?: string;
  approvalTimestamp?: string;
  approvalNotes?: string;
  verificationNotes?: string;
  revisionReason?: string;
  finalWoStatus: string;
  actionType?: 'VERIFIED' | 'APPROVED' | 'REVISION_REQUESTED' | 'REPORT_SUBMITTED' | string;
  previousStatus?: string;
  newStatus?: string;
  actorUserId?: string;
  actorUsername?: string;
  actorRole?: string;
}

export type WoClassification = 'TODAY' | 'UPCOMING' | 'OVERDUE' | 'COMPLETED' | 'EXCEPTION';
export type OverdueDurationBucket = '1_day' | '2_3_days' | '4_7_days' | 'gt_7_days';

export interface OverdueSummaryMetrics {
  totalOverdue: number;
  overdue1Day: number;
  overdue2To3Days: number;
  overdue4To7Days: number;
  criticalOverdueGt7Days: number;
  maxOverdueDays: number;
  avgOverdueDays: number;
}

export interface WoClassificationSummary {
  total: number;
  today: number;
  upcoming: number;
  overdue: number;
  completed: number;
  exception: number;
  todayTotalAllStatuses: number;
  overdueBreakdown: OverdueSummaryMetrics;
}

export type BulkRescheduleItemStatus = 'succeeded' | 'failed' | 'ineligible';

export interface BulkRescheduleItemResult {
  ticketId: string;
  woNumber?: string;
  customerName?: string;
  oldAppointmentDate?: string | null;
  newAppointmentDate?: string | null;
  status: BulkRescheduleItemStatus;
  code?: string;
  error?: string;
  idempotent?: boolean;
  newTicket?: Ticket;
  oldTicket?: Ticket;
}

export interface BulkRescheduleResponse {
  success: boolean;
  allSucceeded: boolean;
  partialSuccess: boolean;
  totalSelected: number;
  succeededCount: number;
  failedCount: number;
  ineligibleCount: number;
  newAppointmentDate: string;
  slotTime?: string | null;
  operationalDateWIB?: string;
  idempotent?: boolean;
  results: BulkRescheduleItemResult[];
  newTickets: Ticket[];
  oldTickets: Ticket[];
}

export type RescheduleJobStatus =
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'PARTIAL_FAILED'
  | 'FAILED';

export type RescheduleJobSource = 'bulk_selection' | 'superadmin_import';

export type ImportValidationStatus =
  | 'READY'
  | 'INVALID_DATE'
  | 'WO_NOT_FOUND'
  | 'DUPLICATE_WO'
  | 'NOT_OVERDUE'
  | 'NOT_ELIGIBLE'
  | 'DATA_CONFLICT'
  | 'NO_CHANGE';

export interface RescheduleImportParsedRowInput {
  rowNumber: number;
  woNumber: string;
  woId?: string;
  customerId?: string;
  customerName?: string;
  oldAppointmentDateRaw?: unknown;
  newAppointmentDateRaw: unknown;
  slotTime?: string;
  reason?: string;
}

export interface RescheduleImportRowPreview {
  rowNumber: number;
  woNumber: string;
  ticketId?: string;
  customerId?: string;
  customerName?: string;
  oldAppointmentDate: string | null;
  newAppointmentDate: string | null;
  rawNewAppointmentDate: string;
  slotTime?: string;
  validationStatus: ImportValidationStatus;
  reason: string;
  eligibleForExecution: boolean;
}

export interface RescheduleImportPreviewSummary {
  totalRows: number;
  validWoCount: number;
  readyCount: number;
  notFoundCount: number;
  duplicateCount: number;
  notOverdueCount: number;
  notEligibleCount: number;
  invalidDateCount: number;
  noChangeCount: number;
  conflictCount: number;
  skippedOrErrorCount: number;
}

export interface RescheduleImportPreviewResponse {
  success: boolean;
  operationalDateWIB: string;
  fileName?: string;
  summary: RescheduleImportPreviewSummary;
  rows: RescheduleImportRowPreview[];
}

export interface RescheduleJobInputItem {
  ticketId: string;
  woNumber?: string;
  customerName?: string;
  oldAppointmentDate?: string | null;
  newAppointmentDate: string;
  slotTime?: string;
  reason?: string;
  rowNumber?: number;
}

export interface RescheduleJobItemResult {
  ticketId: string;
  rowNumber?: number;
  woNumber?: string;
  customerName?: string;
  oldAppointmentDate?: string | null;
  newAppointmentDate?: string | null;
  slotTime?: string;
  status: 'succeeded' | 'failed' | 'ineligible' | 'skipped';
  code?: string;
  error?: string;
  newWoId?: string;
  newWoNumber?: string;
  idempotent?: boolean;
  processedAt?: string;
}

export interface RescheduleJobState {
  jobId: string;
  fingerprint: string;
  source: RescheduleJobSource;
  status: RescheduleJobStatus;
  stageLabel: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  reason: string;
  defaultAppointmentDate?: string;
  slotTime?: string | null;
  operationalDateWIB: string;
  chunkSize: number;
  totalItems: number;
  nextIndex: number;
  processedCount: number;
  succeededCount: number;
  failedCount: number;
  ineligibleCount: number;
  remainingCount: number;
  progressPercent: number;
  itemsTruncated?: boolean;
  items: RescheduleJobInputItem[];
  results: RescheduleJobItemResult[];
  importMeta?: {
    fileName?: string;
    totalFileRows: number;
    skippedOrErrorCount: number;
    noChangeCount: number;
    summary: RescheduleImportPreviewSummary;
    skippedRows: RescheduleImportRowPreview[];
  };
  parentJobId?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  lastError?: string | null;
  auditLogged?: boolean;
}

// -------------------------------------------------------------
// Automatic Installer Login & Live GPS Tracking Types
// -------------------------------------------------------------
export type InstallerOnlineStatus = 'Online' | 'Offline';

export type InstallerLocationStatus =
  | 'Location Fresh'
  | 'Location Stale'
  | 'GPS Disabled'
  | 'Permission Denied'
  | 'No Signal'
  | 'Waiting for GPS';

export type InstallerSessionLifecycleStatus = 'active' | 'ended' | 'expired' | 'superseded';

export interface GpsTrackingConfig {
  enabled: boolean;
  autoStartOnLogin: boolean;
  syncIntervalSeconds: number;
  minDistanceMeters: number;
  heartbeatIntervalSeconds: number;
  heartbeatTimeoutSeconds: number;
  locationStaleThresholdSeconds: number;
  historyRetentionDays: number;
  offlineQueueMaxEntries: number;
  maxAcceptableAccuracyMeters: number;
}

export interface InstallerSessionRecord {
  id: string;
  installerId: string;
  sessionId: string;
  deviceId?: string;
  userAgent?: string;
  loginAt: string;
  lastHeartbeatAt: string;
  lastLocationAt?: string | null;
  logoutAt?: string | null;
  onlineStatus: InstallerOnlineStatus;
  locationStatus: InstallerLocationStatus;
  sessionStatus: InstallerSessionLifecycleStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface InstallerCurrentLocationRecord {
  id: string;
  installerId: string;
  sessionId: string;
  latitude: number | null;
  longitude: number | null;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  recordedAt: string;
  locationStatus: InstallerLocationStatus;
  isActive: boolean;
  updatedAt: string;
}

export interface InstallerLocationHistoryEntry {
  id: string;
  installerId: string;
  sessionId: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  recordedAt: string;
  createdAt?: string;
}

export interface InstallerLiveLocationView {
  installerId: string;
  installerName: string;
  username: string;
  phone?: string;
  contractor?: string;
  contractorId?: string;
  area?: string;
  sessionId: string;
  sessionStatus: InstallerSessionLifecycleStatus;
  loginAt: string;
  lastHeartbeatAt: string;
  lastLocationAt: string | null;
  logoutAt?: string | null;
  onlineStatus: InstallerOnlineStatus;
  locationStatus: InstallerLocationStatus;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  speed?: number | null;
  heading?: number | null;
  recordedAt: string | null;
  hasValidCoordinates: boolean;
  isActiveLocation: boolean;
  secondsSinceHeartbeat: number | null;
  secondsSinceLocation: number | null;
}

export type RealtimeConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface RealtimeDiagnosticLog {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  event: string;
  detail: string;
}

export interface RealtimeStatusInfo {
  state: RealtimeConnectionState;
  transport?: 'sse' | 'delta_polling';
  recommendedPollMs?: number;
  reconnectAttempt: number;
  lastEventId: string | null;
  lastConnectedAt: string | null;
  lastEventAt: string | null;
  lastHeartbeatAt: string | null;
  bridgeStatus: string | null;
  logs: RealtimeDiagnosticLog[];
}

export interface UserPresenceInfo {
  userId: string;
  userName: string;
  role: UserRole | string;
  contractor?: string;
  area?: string;
  status: 'online' | 'offline';
  lastSeen: string;
}

export interface TypingIndicatorInfo {
  ticketId: string;
  woNumber: string;
  userId: string;
  userName: string;
  role: UserRole | string;
  isTyping: boolean;
  expiresAt: string;
}

export type ImportJobStatus =
  | 'staging'
  | 'queued'
  | 'processing'
  | 'paused'
  | 'completed'
  | 'completed_with_errors'
  | 'failed'
  | 'cancelled';

export type ImportBatchStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ImportTemplateType =
  | 'BASE_DATA_WO'
  | 'WO_KORLAP'
  | 'INSTALLER_WO'
  | 'ASSIGNED_TEKNISI'
  | 'ORDER_MYREP'
  | 'CUSTOM';

export interface ImportBatchSummary {
  id: string;
  jobId: string;
  batchNumber: number;
  startRow: number;
  endRow: number;
  rowCount: number;
  processedRows: number;
  successfulRows: number;
  duplicateRows: number;
  failedRows: number;
  status: ImportBatchStatus;
  retryCount: number;
  errorMessage?: string | null;
  durationMs?: number | null;
  startedAt?: string | null;
  processedAt?: string | null;
}

export interface ImportJobSummary {
  id: string;
  importMode?: ImportMode;
  importName: string;
  sourceFile: string;
  sourceFormat: string;
  templateType: ImportTemplateType | string;
  duplicatePolicy: 'skip' | 'update_allowed';
  autoRegisterContractors: boolean;
  batchSize: number;
  totalRows: number;
  stagedRows: number;
  processedRows: number;
  successfulRows: number;
  updatedRows: number;
  duplicateRows: number;
  failedRows: number;
  notFoundRows?: number;
  totalBatches: number;
  completedBatches: number;
  currentBatch: number;
  progressPercent: number;
  status: ImportJobStatus;
  errorSummary?: string | null;
  createdBy: string;
  createdById?: string | null;
  createdAt: string;
  startedAt?: string | null;
  updatedAt: string;
  completedAt?: string | null;
  cancelledAt?: string | null;
  durationMs?: number | null;
  batches?: ImportBatchSummary[];
  hasFailedBatches?: boolean;
  canResume?: boolean;
  canCancel?: boolean;
  canRetry?: boolean;
}

export interface ImportRowErrorRecord {
  id: string;
  jobId: string;
  batchNumber?: number | null;
  rowNumber: number;
  woNumber?: string | null;
  errorCode: string;
  errorMessage: string;
  rawPayload?: Record<string, any>;
  createdAt: string;
}

export interface ImportHistoryRecord {
  id: string;
  jobId: string;
  importName?: string | null;
  sourceFile?: string | null;
  importedBy: string;
  importedById?: string | null;
  totalRows: number;
  successCount: number;
  duplicateCount: number;
  failedCount: number;
  status: string;
  durationMs?: number | null;
  createdAt: string;
}

export type StaffLeaveRequestType = 'CUTI' | 'SAKIT' | 'IZIN' | 'LIBUR';

export type StaffLeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export type StaffScheduleShiftStatus =
  | 'WORK'
  | 'OFF_WEEKLY'
  | 'HOLIDAY'
  | 'CUTI'
  | 'SAKIT'
  | 'IZIN'
  | 'LIBUR';

export type StaffNotificationType =
  | 'LEAVE_REQUEST_SUBMITTED'
  | 'LEAVE_REQUEST_APPROVED'
  | 'LEAVE_REQUEST_REJECTED'
  | 'LEAVE_REQUEST_CANCELLED'
  | 'SCHEDULE_PUBLISHED'
  | 'WO_ASSIGNMENT_OVERRIDE'
  | 'GENERAL';

export interface StaffLeaveRolePolicy {
  role: UserRole;
  canRequestLeave: boolean;
  canApproveRoles: UserRole[];
  annualCutiQuota: number;
  minNoticeDays: number;
  maxConsecutiveDays: number;
  autoApproveSelf: boolean;
  requireAttachmentForSakit: boolean;
  weeklyOffDays: number[]; // 0=Sunday .. 6=Saturday
  requireAttendanceCheckIn: boolean;
  allowScheduleAutoGenerate: boolean;
  description?: string | null;
  updatedBy?: string | null;
  updatedAt?: string;
}

export interface StaffHoliday {
  holidayDate: string; // YYYY-MM-DD
  name: string;
  holidayType: 'national' | 'company' | 'joint_leave';
  isActive: boolean;
  createdBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffLeaveQuota {
  id?: string;
  userId: string;
  quotaYear: number;
  annualQuota: number;
  carriedOverDays: number;
  usedCutiDays: number;
  pendingCutiDays: number;
  remainingCutiDays: number;
  updatedAt?: string;
}

export interface StaffLeaveRequest {
  id: string;
  userId: string;
  requesterName: string;
  requesterRole: UserRole;
  contractor?: string | null;
  contractorId?: string | null;
  area?: string | null;
  requestType: StaffLeaveRequestType;
  startDate: string;
  endDate: string;
  totalCalendarDays: number;
  effectiveLeaveDays: number;
  quotaDeductedDays: number;
  reason: string;
  attachmentUrl?: string | null;
  status: StaffLeaveRequestStatus;
  approverId?: string | null;
  approverName?: string | null;
  approverRole?: UserRole | string | null;
  decisionNotes?: string | null;
  decidedAt?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StaffScheduleEntry {
  id: string;
  userId: string;
  userName?: string;
  userRole?: UserRole | string;
  scheduleDate: string; // YYYY-MM-DD
  shiftStatus: StaffScheduleShiftStatus;
  shiftCode: string;
  source: 'manual' | 'auto_generate' | 'leave_approval' | 'holiday_sync';
  publishStatus: 'draft' | 'published';
  leaveRequestId?: string | null;
  contractor?: string | null;
  contractorId?: string | null;
  area?: string | null;
  notes?: string | null;
  createdBy?: string | null;
  publishedBy?: string | null;
  publishedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface StaffNotification {
  id: string;
  userId: string;
  notificationType: StaffNotificationType;
  title: string;
  message: string;
  referenceType?: string | null;
  referenceId?: string | null;
  isRead: boolean;
  readAt?: string | null;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}
