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
      name: 'Work Order Operations',
      icon: 'ClipboardList',
      order: 1,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'contractor_field_ops',
      name: 'Contractor & Field Operations',
      icon: 'Building2',
      order: 2,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'reports_analytics',
      name: 'Reports & Analytics',
      icon: 'BarChart3',
      order: 3,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'database_integrity',
      name: 'Database & Data Integrity',
      icon: 'Database',
      order: 4,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'system_admin',
      name: 'System Administration',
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
      name: 'Ticket MyRepublic',
      icon: 'Ticket',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch'],
      badgeKey: 'totalTickets',
      badgeColor: 'purple'
    },
    {
      id: 'contact_centre',
      name: 'Contact Centre',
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
      name: 'Antrean Verifikasi',
      icon: 'Inbox',
      order: 5,
      visible: true,
      roles: ['super_admin', 'dispatch']
    }
  ],
  submenuItems: [
    // 1. Work Order Operations
    {
      id: 'import',
      name: 'Import Data WO',
      icon: 'FileSpreadsheet',
      categoryId: 'work_order_ops',
      order: 1,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'form_sameday',
      name: 'Form Sameday',
      icon: 'Zap',
      categoryId: 'work_order_ops',
      order: 2,
      visible: true,
      roles: ['dispatch'],
      badgeKey: 'express',
      badgeColor: 'amber'
    },
    {
      id: 'report_data_wo',
      name: 'Report Data WO',
      icon: 'BarChart3',
      categoryId: 'work_order_ops',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },

    // 2. Contractor & Field Operations
    {
      id: 'leader_portal',
      name: 'Dashboard Leader',
      icon: 'Users2',
      categoryId: 'contractor_field_ops',
      order: 1,
      visible: true,
      roles: ['super_admin', 'leader'],
      badgeKey: 'unassignedTickets',
      badgeColor: 'amber'
    },
    {
      id: 'location_basecamp',
      name: 'Kontraktor & Basecamp',
      icon: 'Building2',
      categoryId: 'contractor_field_ops',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'monitoring_maps',
      name: 'Monitoring Maps',
      icon: 'Map',
      categoryId: 'contractor_field_ops',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'sla_monitoring',
      name: 'Monitoring SLA Kontraktor & Vendor',
      icon: 'Activity',
      categoryId: 'contractor_field_ops',
      order: 4,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'installer_mgmt',
      name: 'Management Installer',
      icon: 'UserPlus',
      categoryId: 'contractor_field_ops',
      order: 5,
      visible: true,
      roles: ['super_admin', 'leader']
    },
    {
      id: 'quota_settings',
      name: 'Pengaturan Kuota',
      icon: 'SlidersHorizontal',
      categoryId: 'contractor_field_ops',
      order: 6,
      visible: true,
      roles: ['super_admin', 'leader']
    },
    {
      id: 'staff_leave_schedule',
      name: 'Cuti & Jadwal Staf',
      icon: 'Calendar',
      categoryId: 'contractor_field_ops',
      order: 7,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },

    // 3. Reports & Analytics (reserved for future analytics items)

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
      id: 'database_sync',
      name: 'Monitoring Sinkronisasi',
      icon: 'RefreshCw',
      categoryId: 'database_integrity',
      order: 2,
      visible: true,
      roles: ['super_admin'],
      badgeKey: 'live',
      badgeColor: 'emerald'
    },
    {
      id: 'offline_sync',
      name: 'Offline Sync Engine',
      icon: 'Database',
      categoryId: 'database_integrity',
      order: 3,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'sheets_sync',
      name: 'Google Sheets Sync',
      icon: 'RefreshCw',
      categoryId: 'database_integrity',
      order: 4,
      visible: true,
      roles: ['super_admin'],
      badgeKey: 'auto',
      badgeColor: 'emerald'
    },

    // 5. System Administration
    {
      id: 'users',
      name: 'Management User',
      icon: 'Users2',
      categoryId: 'system_admin',
      order: 1,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'management_role',
      name: 'Management Role',
      icon: 'ShieldCheck',
      categoryId: 'system_admin',
      order: 2,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'setting_droplist',
      name: 'Setting Droplist',
      icon: 'ListFilter',
      categoryId: 'system_admin',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'settings',
      name: 'Field Mapping',
      icon: 'FileSpreadsheet',
      categoryId: 'system_admin',
      order: 4,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'ui_builder',
      name: 'UI Configuration Builder',
      icon: 'Sliders',
      categoryId: 'system_admin',
      order: 5,
      visible: true,
      roles: ['super_admin'],
      highlight: true
    },
    {
      id: 'audit_logs',
      name: 'Audit Log & History',
      icon: 'History',
      categoryId: 'system_admin',
      order: 6,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'login_logs',
      name: 'Login Log',
      icon: 'KeyRound',
      categoryId: 'system_admin',
      order: 7,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'staff_attendance',
      name: 'Absensi & Monitoring Staf',
      icon: 'UserCheck',
      categoryId: 'system_admin',
      order: 8,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'system_health',
      name: 'System Health',
      icon: 'Activity',
      categoryId: 'system_admin',
      order: 9,
      visible: true,
      roles: ['super_admin'],
      badgeKey: 'live',
      badgeColor: 'emerald'
    },
    {
      id: 'templates',
      name: 'WhatsApp Templates',
      icon: 'MessageSquareQuote',
      categoryId: 'system_admin',
      order: 9,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'workflows',
      name: 'Workflow Automation',
      icon: 'GitBranch',
      categoryId: 'system_admin',
      order: 10,
      visible: true,
      roles: ['super_admin', 'dispatch']
    }
  ]
};
