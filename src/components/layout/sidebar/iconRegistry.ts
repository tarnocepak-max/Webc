import React from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  Ticket as TicketIcon,
  Users2,
  MessageSquareQuote,
  Sliders,
  History,
  RefreshCw,
  Database,
  KeyRound,
  LogOut,
  Calendar,
  Activity,
  MessageSquare,
  ShieldCheck,
  Building2,
  FileText,
  UserCheck,
  BarChart3,
  UserPlus,
  SlidersHorizontal,
  FolderTree,
  Bell,
  Settings as SettingsIcon,
  CheckCircle2,
  ListOrdered,
  Wrench,
  Layers,
  Map as MapIcon,
  MapPin,
  HelpCircle,
  Folder,
  ArrowRightLeft,
  Inbox,
  AlertTriangle,
  ClipboardList,
  GitBranch,
  ListFilter,
  Server,
  Zap,
  FileBarChart2,
  TrendingUp,
  ClipboardCheck,
  Compass,
  Clock,
  Shield
} from 'lucide-react';

/**
 * Canonical mapping from menu ID / category ID to a Lucide icon component.
 * Guarantees each menu within the same navigation group has a unique icon.
 */
export const ICON_REGISTRY: Record<string, React.ElementType> = {
  // Section B — Menu utama (Standalone)
  dashboard: LayoutDashboard,
  tickets: TicketIcon,
  wo_management: TicketIcon,
  contact_centre: MessageSquare,
  overdue_wo: AlertTriangle,
  verification_desk: Inbox,
  wo_assignment: UserCheck,

  // Group 1 — Work Order Operations
  work_order_ops: ClipboardList,
  import: FileSpreadsheet,
  import_excel: FileSpreadsheet,
  form_sameday: Zap,
  report_data_wo: FileBarChart2,

  // Group 2 — Contractor & Field Operations (+ Leader split groups)
  contractor_field_ops: Building2,
  leader_team_quota: Users2,
  leader_field_monitoring: Compass,
  leader_portal: Users2,
  reassign_wo: ArrowRightLeft,
  progress_dashboard: TrendingUp,
  contractor_recap: FileText,
  rekap_laporan: FileText,
  location_basecamp: MapPin,
  contractors: MapPin,
  monitoring_maps: MapIcon,
  sla_monitoring: Activity,
  quota_settings: SlidersHorizontal,
  installer_mgmt: UserPlus,
  report_installer: ClipboardCheck,
  staff_leave_schedule: Calendar,

  // Group 3 — Reports & Analytics
  reports_analytics: BarChart3,
  history_progress: Clock,

  // Group 4 — Database & Data Integrity
  database_integrity: Database,
  database_management: Server,
  data_deletion: Server,
  data_sync: RefreshCw,
  database_sync: RefreshCw,
  offline_sync: RefreshCw,
  sheets_sync: RefreshCw,
  management_data_portal: Shield,

  // Group 5 — System Administration
  system_admin: SettingsIcon,
  setup: Sliders,
  settings: Sliders,
  audit_logs: History,
  login_logs: KeyRound,
  staff_attendance: ShieldCheck,

  // Legacy / Profile / Installer IDs
  installer_portal: LayoutDashboard,
  installer_dashboard: LayoutDashboard,
  installer_tasks: CheckCircle2,
  installer_chat: MessageSquare,
  installer_whatsapp: MessageSquareQuote,
  my_profile: UserCheck,
  users: Users2,
  management_role: ShieldCheck,
  droplist_management: ListFilter,
  setting_droplist: ListFilter,
  nav_config: Layers,
  ui_builder: Layers,
  system_health: Activity,
  templates: FileText,
  workflows: GitBranch,
  sound_settings: Bell,
  email_notifications: Bell
};

/**
 * Fallback lookup by Lucide icon name string for custom admin-defined menus/categories.
 */
export const ICON_NAME_MAP: Record<string, React.ElementType> = {
  LayoutDashboard,
  FileSpreadsheet,
  Ticket: TicketIcon,
  TicketIcon,
  Users2,
  MessageSquareQuote,
  Sliders,
  History,
  RefreshCw,
  Database,
  KeyRound,
  LogOut,
  Calendar,
  Activity,
  MessageSquare,
  ShieldCheck,
  Building2,
  FileText,
  UserCheck,
  BarChart3,
  UserPlus,
  SlidersHorizontal,
  FolderTree,
  Bell,
  Settings: SettingsIcon,
  CheckCircle2,
  ListOrdered,
  Wrench,
  Layers,
  Map: MapIcon,
  MapIcon,
  MapPin,
  HelpCircle,
  Folder,
  ArrowRightLeft,
  Inbox,
  AlertTriangle,
  ClipboardList,
  GitBranch,
  ListFilter,
  Server,
  Zap,
  FileBarChart2,
  TrendingUp,
  ClipboardCheck,
  Compass,
  Clock,
  Shield
};

export const resolveNavIcon = (
  menuIdOrIconName?: string,
  fallbackIconName?: string
): React.ElementType => {
  if (menuIdOrIconName && ICON_REGISTRY[menuIdOrIconName]) {
    return ICON_REGISTRY[menuIdOrIconName];
  }
  if (fallbackIconName && ICON_NAME_MAP[fallbackIconName]) {
    return ICON_NAME_MAP[fallbackIconName];
  }
  if (menuIdOrIconName && ICON_NAME_MAP[menuIdOrIconName]) {
    return ICON_NAME_MAP[menuIdOrIconName];
  }
  return Folder;
};
