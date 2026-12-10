import { NavigationConfig } from '../types/navigation';

export const DEFAULT_NAVIGATION_CONFIG: NavigationConfig = {
  navigationVersion: 4,
  updatedAt: new Date().toISOString(),
  updatedBy: 'System Default',
  accordionSettings: {
    allowMultipleOpen: true,
    defaultExpandedCategoryIds: ['data_intake'],
    smoothAnimation: true
  },
  // 8 Workspace Accordion Categories
  categories: [
    {
      id: 'data_intake',
      name: 'Data Intake',
      icon: 'Upload',
      order: 1,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'team_staff',
      name: 'Team & Staff',
      icon: 'Users',
      order: 2,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'contractors_quota',
      name: 'Contractors & Quota',
      icon: 'Building2',
      order: 3,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'reports',
      name: 'Reports',
      icon: 'BarChart3',
      order: 4,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'data_sync',
      name: 'Data & Sync',
      icon: 'Database',
      order: 5,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'users_access',
      name: 'Users & Access',
      icon: 'ShieldCheck',
      order: 6,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'comms_automation',
      name: 'Comms & Automation',
      icon: 'MessageSquare',
      order: 7,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    },
    {
      id: 'system',
      name: 'System',
      icon: 'Settings',
      order: 8,
      visible: true,
      mode: 'accordion',
      allowMultipleOpen: true
    }
  ],
  // 5 Standalone Main Navigation Menus
  standaloneMenus: [
    {
      id: 'dashboard',
      name: 'Monitoring Dashboard',
      icon: 'LayoutDashboard',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'verification_desk',
      name: 'Verification Queue',
      icon: 'ListChecks',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'overdue_wo',
      name: 'Overdue WO',
      icon: 'Hourglass',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader'],
      badgeKey: 'overdueTickets',
      badgeColor: 'rose'
    },
    {
      id: 'tickets',
      name: 'MyRepublic Tickets',
      icon: 'Ticket',
      order: 4,
      visible: true,
      roles: ['super_admin', 'dispatch'],
      badgeKey: 'totalTickets',
      badgeColor: 'purple'
    },
    {
      id: 'contact_centre',
      name: 'Contact Centre',
      icon: 'Headset',
      order: 5,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    }
  ],
  submenuItems: [
    // 1. Data Intake
    {
      id: 'import',
      name: 'Import WO Data',
      icon: 'Upload',
      categoryId: 'data_intake',
      order: 1,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'sheets_sync',
      name: 'Google Sheets Sync',
      icon: 'Sheet',
      categoryId: 'data_intake',
      order: 2,
      visible: true,
      roles: ['super_admin'],
      badgeKey: 'auto',
      badgeColor: 'emerald'
    },
    {
      id: 'form_sameday',
      name: 'Same-day Form',
      icon: 'Zap',
      categoryId: 'data_intake',
      order: 3,
      visible: true,
      roles: ['dispatch'],
      badgeKey: 'express',
      badgeColor: 'amber'
    },

    // 2. Team & Staff
    {
      id: 'leader_portal',
      name: 'Leader Dashboard',
      icon: 'LayoutGrid',
      categoryId: 'team_staff',
      order: 1,
      visible: true,
      roles: ['super_admin', 'leader'],
      badgeKey: 'unassignedTickets',
      badgeColor: 'amber'
    },
    {
      id: 'wo_assignment',
      name: 'Assign WO',
      icon: 'UserCheck',
      categoryId: 'team_staff',
      order: 2,
      visible: true,
      roles: ['leader']
    },
    {
      id: 'reassign_wo',
      name: 'Reassign WO',
      icon: 'Repeat',
      categoryId: 'team_staff',
      order: 3,
      visible: true,
      roles: ['leader']
    },
    {
      id: 'installer_mgmt',
      name: 'Installer Management',
      icon: 'HardHat',
      categoryId: 'team_staff',
      order: 4,
      visible: true,
      roles: ['super_admin', 'leader']
    },
    {
      id: 'staff_leave_schedule',
      name: 'Leave & Schedule',
      icon: 'CalendarDays',
      categoryId: 'team_staff',
      order: 5,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'staff_attendance',
      name: 'Attendance Monitor',
      icon: 'Fingerprint',
      categoryId: 'team_staff',
      order: 6,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'monitoring_maps',
      name: 'Monitoring Maps',
      icon: 'MapPin',
      categoryId: 'team_staff',
      order: 7,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },

    // 3. Contractors & Quota
    {
      id: 'location_basecamp',
      name: 'Contractors & Basecamps',
      icon: 'Building2',
      categoryId: 'contractors_quota',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'sla_monitoring',
      name: 'SLA Monitoring',
      icon: 'Gauge',
      categoryId: 'contractors_quota',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'quota_settings',
      name: 'Quota Settings',
      icon: 'SlidersHorizontal',
      categoryId: 'contractors_quota',
      order: 3,
      visible: true,
      roles: ['super_admin', 'leader']
    },

    // 4. Reports
    {
      id: 'progress_dashboard',
      name: 'WO Progress Dashboard',
      icon: 'LineChart',
      categoryId: 'reports',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'report_data_wo',
      name: 'WO Data Report',
      icon: 'FileSpreadsheet',
      categoryId: 'reports',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'contractor_recap',
      name: 'WO Recap by Contractor',
      icon: 'PieChart',
      categoryId: 'reports',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch', 'leader']
    },
    {
      id: 'report_installer',
      name: 'Installer Report',
      icon: 'Table',
      categoryId: 'reports',
      order: 4,
      visible: true,
      roles: ['super_admin', 'installer']
    },

    // 5. Data & Sync
    {
      id: 'database_management',
      name: 'Database Application',
      icon: 'Database',
      categoryId: 'data_sync',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'database_sync',
      name: 'Sync Monitoring',
      icon: 'RefreshCw',
      categoryId: 'data_sync',
      order: 2,
      visible: true,
      roles: ['super_admin'],
      badgeKey: 'live',
      badgeColor: 'emerald'
    },
    {
      id: 'offline_sync',
      name: 'Offline Sync Engine',
      icon: 'CloudOff',
      categoryId: 'data_sync',
      order: 3,
      visible: true,
      roles: ['super_admin']
    },

    // 6. Users & Access
    {
      id: 'users',
      name: 'User Management',
      icon: 'Users',
      categoryId: 'users_access',
      order: 1,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'management_role',
      name: 'Role Management',
      icon: 'ShieldCheck',
      categoryId: 'users_access',
      order: 2,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'login_logs',
      name: 'Login Logs',
      icon: 'LogIn',
      categoryId: 'users_access',
      order: 3,
      visible: true,
      roles: ['super_admin']
    },

    // 7. Comms & Automation
    {
      id: 'templates',
      name: 'WhatsApp Templates',
      icon: 'MessageSquare',
      categoryId: 'comms_automation',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'workflows',
      name: 'Workflow Automation',
      icon: 'Workflow',
      categoryId: 'comms_automation',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'sound_settings',
      name: 'Notification Settings',
      icon: 'SlidersVertical',
      categoryId: 'comms_automation',
      order: 3,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },

    // 8. System
    {
      id: 'setup',
      name: 'App Settings',
      icon: 'Settings',
      categoryId: 'system',
      order: 1,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'droplist_management',
      name: 'Droplist Settings',
      icon: 'ListFilter',
      categoryId: 'system',
      order: 2,
      visible: true,
      roles: ['super_admin', 'dispatch']
    },
    {
      id: 'nav_config',
      name: 'Navigation Config',
      icon: 'Navigation',
      categoryId: 'system',
      order: 3,
      visible: true,
      roles: ['super_admin']
    },
    {
      id: 'ui_builder',
      name: 'UI Configuration Builder',
      icon: 'Palette',
      categoryId: 'system',
      order: 4,
      visible: true,
      roles: ['super_admin'],
      highlight: true
    },
    {
      id: 'system_health',
      name: 'System Health',
      icon: 'HeartPulse',
      categoryId: 'system',
      order: 5,
      visible: true,
      roles: ['super_admin'],
      badgeKey: 'live',
      badgeColor: 'emerald'
    },
    {
      id: 'audit_logs',
      name: 'Audit Log & History',
      icon: 'History',
      categoryId: 'system',
      order: 6,
      visible: true,
      roles: ['super_admin']
    }
  ]
};
