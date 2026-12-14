import { NavigationConfig } from '../types/navigation';

export const DEFAULT_NAVIGATION_CONFIG: NavigationConfig = {
  navigationVersion: 3,
  updatedAt: new Date().toISOString(),
  updatedBy: 'System Default',
  accordionSettings: {
    allowMultipleOpen: true,
    defaultExpandedCategoryIds: ['work_order_ops', 'contractor_field_ops'],
    smoothAnimation: true
  },
  // 5 Workspace Accordion Categories
  categories: [
    {
      id: 'work_order_ops',
      name: 'Operasi Work Order',
      icon: 'ClipboardList',
      order: 1,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'contractor_field_ops',
      name: 'Kontraktor & lapangan',
      icon: 'Building2',
      order: 2,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'reports_analytics',
      name: 'Laporan & analitik',
      icon: 'BarChart3',
      order: 3,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'database_integrity',
      name: 'Database',
      icon: 'Database',
      order: 4,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'system_admin',
      name: 'Administrasi sistem',
      icon: 'Sliders',
      order: 5,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    }
  ],
  // 5 Standalone Main Navigation Menus
  standaloneMenus: [
    {
      id: 'dashboard',
      name: 'Dashboard Monitoring',
      icon: 'LayoutDashboard',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'tickets',
      name: 'Tiket WO',
      icon: 'Ticket',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch'],
      badgeKey: 'totalTickets',
      badgeColor: 'purple'
    },
    {
      id: 'contact_centre',
      name: 'LiveChat',
      icon: 'MessageSquare',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader', 'installer']
    },
    {
      id: 'overdue_wo',
      name: 'Overdue WO',
      icon: 'AlertTriangle',
      order: 4,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader'],
      badgeKey: 'overdueTickets',
      badgeColor: 'rose'
    },
    {
      id: 'verification_desk',
      name: 'Verifikasi',
      icon: 'Inbox',
      order: 5,
      visible: true,
      roles: ['super_admin', 'dispatch']
    }
  ],
  submenuItems: [
    // 1. Work Order Operations
    {
      id: 'wo_assignment',
      name: 'Assign WO',
      icon: 'UserCheck',
      categoryId: 'work_order_ops',
      order: 1,
      visible: true,
      roles: ['super_admin', 'leader'],
      badgeKey: 'unassignedTickets',
      badgeColor: 'amber'
    },
    {
      id: 'reassign_wo',
      name: 'Reassign WO',
      icon: 'ArrowRightLeft',
      categoryId: 'work_order_ops',
      order: 2,
      visible: true,
      roles: ['super_admin', 'leader']
    },
    {
      id: 'import',
      name: 'Import WO',
      icon: 'FileSpreadsheet',
      categoryId: 'work_order_ops',
      order: 3,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'form_sameday',
      name: 'Form Sameday',
      icon: 'Zap',
      categoryId: 'work_order_ops',
      order: 4,
      visible: true,
      roles: ['dispatch'],
      badgeKey: 'express',
      badgeColor: 'amber'
    },

    // 2. Contractor & Field Operations
    {
      id: 'location_basecamp',
      name: 'Kontraktor & Basecamp',
      icon: 'Building2',
      categoryId: 'contractor_field_ops',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'monitoring_maps',
      name: 'Monitoring Maps',
      icon: 'Map',
      categoryId: 'contractor_field_ops',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'installer_mgmt',
      name: 'Management Installer',
      icon: 'UserPlus',
      categoryId: 'contractor_field_ops',
      order: 3,
      visible: true,
      roles: ['super_admin', 'leader']
    },
    {
      id: 'quota_settings',
      name: 'Pengaturan Kuota',
      icon: 'SlidersHorizontal',
      categoryId: 'contractor_field_ops',
      order: 4,
      visible: true,
      roles: ['super_admin', 'leader']
    },
    {
      id: 'staff_leave_schedule',
      name: 'Cuti & Jadwal Staf',
      icon: 'Calendar',
      categoryId: 'contractor_field_ops',
      order: 5,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'staff_attendance',
      name: 'Absensi & Monitoring Staf',
      icon: 'UserCheck',
      categoryId: 'contractor_field_ops',
      order: 6,
      visible: true,
      roles: ['super_admin']
    },

    // 3. Reports & Analytics
    {
      id: 'report_data_wo',
      name: 'Report WO',
      icon: 'FileBarChart2',
      categoryId: 'reports_analytics',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'contractor_recap',
      name: 'Rekap Total WO per Kontraktor',
      icon: 'FileText',
      categoryId: 'reports_analytics',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'history_progress',
      name: 'Riwayat Progress WO',
      icon: 'Clock',
      categoryId: 'reports_analytics',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'sla_monitoring',
      name: 'Monitoring SLA Kontraktor & Vendor',
      icon: 'Activity',
      categoryId: 'reports_analytics',
      order: 4,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'progress_dashboard',
      name: 'Dashboard Progress WO',
      icon: 'BarChart3',
      categoryId: 'reports_analytics',
      order: 5,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },

    // 4. Database & Data Integrity
    {
      id: 'database_management',
      name: 'Database Application',
      icon: 'Server',
      categoryId: 'database_integrity',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'data_sync',
      name: 'Sinkronisasi data',
      icon: 'RefreshCw',
      categoryId: 'database_integrity',
      order: 2,
      visible: true,
      roles: ['super_admin'],
      badgeKey: 'live',
      badgeColor: 'purple'
    },
    {
      id: 'management_data_portal',
      name: 'Audit Kualitas Data & Backup',
      icon: 'Shield',
      categoryId: 'database_integrity',
      order: 3,
      visible: true,
      roles: ['super_admin']
    },

    // 5. System Administration
    {
      id: 'setup',
      name: 'Pusat pengaturan',
      icon: 'Sliders',
      categoryId: 'system_admin',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch'],
      highlight: true
    },
    {
      id: 'audit_logs',
      name: 'Audit Log & History',
      icon: 'History',
      categoryId: 'system_admin',
      order: 2,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'login_logs',
      name: 'Login Log',
      icon: 'KeyRound',
      categoryId: 'system_admin',
      order: 3,
      visible: true,
      roles: ['super_admin']
    }
  ]
};
