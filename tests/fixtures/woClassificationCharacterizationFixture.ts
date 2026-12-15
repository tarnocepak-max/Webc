import type { Ticket, User } from '../../src/types/index.ts';

export const CHAR_TODAY_WIB = '2026-12-14';
export const CHAR_PAST_WIB = '2026-12-12';

export interface CharacterizationFixtureRow {
  scenario: string;
  ticket: Ticket;
}

export const CHAR_LEADER_USER: User = {
  id: 'usr_leader_jaksel',
  name: 'Leader Jaksel',
  username: 'leader_jaksel',
  role: 'leader',
  contractor: 'PT Fiberindo Mitra',
  contractorId: 'ctr_fm_01',
  area: 'Jakarta Selatan',
  active: true
};

export const CHAR_INSTALLER_USERS: User[] = [
  {
    id: 'inst_budi_01',
    name: 'Budi Santoso',
    username: 'budi_s',
    role: 'installer',
    contractor: 'PT Fiberindo Mitra',
    contractorId: 'ctr_fm_01',
    area: 'Jakarta Selatan',
    active: true
  },
  {
    id: 'inst_andi_02',
    name: 'Andi Wijaya',
    username: 'andi_w',
    role: 'installer',
    contractor: 'PT Fiberindo Mitra',
    contractorId: 'ctr_fm_01',
    area: 'Jakarta Selatan',
    active: true
  },
  {
    id: 'inst_candra_03',
    name: 'Candra Putra',
    username: 'candra_p',
    role: 'installer',
    contractor: 'PT Fiberindo Mitra',
    contractorId: 'ctr_fm_01',
    area: 'Jakarta Selatan',
    active: true
  }
];

function makeBaseTicket(
  index: number,
  overrides: Partial<Ticket> & Record<string, any> = {}
): Ticket {
  const num = String(index).padStart(2, '0');
  return {
    id: `t_char_${num}`,
    woNumber: `WO-CHAR-${num}`,
    idCustomer: `70000${num}`,
    customerId: `70000${num}`,
    ticketDate: CHAR_TODAY_WIB,
    date: CHAR_TODAY_WIB,
    dateUpload: CHAR_TODAY_WIB,
    customerName: `Pelanggan Char ${num}`,
    customerPhone: `081200000${num}`,
    streetName: `Jl. Kemang No. ${num}`,
    clusterName: 'Kemang Timur',
    area: 'Jakarta Selatan',
    appointmentDate: CHAR_TODAY_WIB,
    slotTime: '09:00-11:00',
    ticketCategory: 'IKR',
    contactorName: 'PT Fiberindo Mitra',
    contractorName: 'PT Fiberindo Mitra',
    contractorId: 'ctr_fm_01',
    leaderName: 'Leader Jaksel',
    leaderId: 'usr_leader_jaksel',
    statusWOAgent: 'OPEN',
    statusWOInstaller: 'Unassigned',
    statusWhatsApp: 'confirmed',
    approvalStatus: 'NONE',
    ticketResult: 'Open',
    isArchived: false,
    isDeleted: false,
    createdAt: '2026-12-14T00:30:00.000Z',
    updatedAt: '2026-12-14T01:00:00.000Z',
    createdBy: 'System',
    ...overrides
  } as Ticket;
}

export const WO_CHARACTERIZATION_FIXTURE_ROWS: CharacterizationFixtureRow[] = [
  {
    scenario: 'Unassigned bersih (statusWOInstaller=Unassigned, tanpa nama/ID)',
    ticket: makeBaseTicket(1, {
      installerName: '',
      installerId: '',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Unassigned legacy statusWOInstaller="Belum Assign" tanpa nama/ID',
    ticket: makeBaseTicket(2, {
      installerName: '',
      installerId: '',
      statusWOInstaller: 'Belum Assign' as any,
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Orphan statusWOInstaller="Assigned" dengan installerName & installerId kosong',
    ticket: makeBaseTicket(3, {
      installerName: '',
      installerId: '',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Assigned hanya via installerId (installerName kosong)',
    ticket: makeBaseTicket(4, {
      installerName: '',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Assigned via installerId tetapi statusWOInstaller masih "Belum Assign"',
    ticket: makeBaseTicket(5, {
      installerName: '',
      installerId: 'inst_andi_02',
      statusWOInstaller: 'Belum Assign' as any,
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Assigned dengan installerName terisi tetapi statusWOInstaller stale "Unassigned"',
    ticket: makeBaseTicket(6, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Placeholder installerName="-" dengan statusWOInstaller="Unassigned" tanpa installerId',
    ticket: makeBaseTicket(7, {
      installerName: '-',
      installerId: '',
      statusWOInstaller: 'Unassigned',
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Assigned menunggu pengerjaan (belum check-in)',
    ticket: makeBaseTicket(8, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'In Progress normal (statusWOInstaller="On Site" + checkInAt)',
    ticket: makeBaseTicket(9, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'On Site',
      statusWOAgent: 'In Progress',
      workSessionStatus: 'Sedang Dikerjakan',
      checkInAt: '2026-12-14T02:00:00.000Z',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'In Progress dengan statusWOInstaller="PROGRESS" + checkInAt + statusWOAgent="OPEN"',
    ticket: makeBaseTicket(10, {
      installerName: 'Andi Wijaya',
      installerId: 'inst_andi_02',
      statusWOInstaller: 'PROGRESS',
      statusWOAgent: 'OPEN',
      workSessionStatus: 'Sedang Dikerjakan',
      checkInAt: '2026-12-14T02:30:00.000Z',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Checked-in aktif (checkInAt terisi walau statusWOInstaller="Assigned")',
    ticket: makeBaseTicket(11, {
      installerName: 'Candra Putra',
      installerId: 'inst_candra_03',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'OPEN',
      checkInAt: '2026-12-14T03:00:00.000Z',
      approvalStatus: 'NONE'
    })
  },
  {
    scenario: 'Lapangan Completed menunggu Approval Dispatch (BUTUH APPROVAL, statusWOAgent="In Progress")',
    ticket: makeBaseTicket(12, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'In Progress',
      approvalStatus: 'BUTUH APPROVAL',
      ticketResult: 'Open',
      checkInAt: '2026-12-14T01:30:00.000Z',
      checkOutAt: '2026-12-14T02:45:00.000Z'
    })
  },
  {
    scenario: 'Lapangan Installed menunggu Approval Dispatch (BUTUH APPROVAL)',
    ticket: makeBaseTicket(13, {
      installerName: 'Andi Wijaya',
      installerId: 'inst_andi_02',
      statusWOInstaller: 'Installed',
      statusWOAgent: 'In Progress',
      approvalStatus: 'BUTUH APPROVAL',
      ticketResult: 'Open',
      checkInAt: '2026-12-14T01:45:00.000Z',
      checkOutAt: '2026-12-14T03:00:00.000Z'
    })
  },
  {
    scenario: 'statusWOAgent="Done" dengan statusWOInstaller="Assigned" (belum APPROVED)',
    ticket: makeBaseTicket(14, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'Done',
      approvalStatus: 'NONE',
      ticketResult: 'Open'
    })
  },
  {
    scenario: 'ticketResult="Closed" dengan statusWOInstaller="Assigned" & statusWOAgent="OPEN"',
    ticket: makeBaseTicket(15, {
      installerName: 'Candra Putra',
      installerId: 'inst_candra_03',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'OPEN',
      approvalStatus: 'NONE',
      ticketResult: 'Closed'
    })
  },
  {
    scenario: 'approvalStatus="APPROVED" namun statusWOAgent masih "In Progress" & statusWOInstaller="PROGRESS"',
    ticket: makeBaseTicket(16, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'PROGRESS',
      statusWOAgent: 'In Progress',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Done',
      approvedAt: '2026-12-14T04:00:00.000Z',
      approvedBy: 'Dispatch 1',
      approvedById: 'usr_disp_1',
      ticketResult: 'Open'
    })
  },
  {
    scenario: 'Approved Cancel (statusWOInstaller="Failed / Cancelled", statusWOAgent="Cancel", APPROVED)',
    ticket: makeBaseTicket(17, {
      installerName: 'Andi Wijaya',
      installerId: 'inst_andi_02',
      statusWOInstaller: 'Failed / Cancelled',
      statusWOAgent: 'Cancel',
      approvalStatus: 'APPROVED',
      dispatchApprovalStatus: 'Approved - Cancel',
      approvedAt: '2026-12-14T04:15:00.000Z',
      approvedBy: 'Dispatch 1',
      approvedById: 'usr_disp_1',
      ticketResult: 'Closed'
    })
  },
  {
    scenario: 'Lapangan Failed / Cancelled menunggu Approval Dispatch (BUTUH APPROVAL)',
    ticket: makeBaseTicket(18, {
      installerName: 'Candra Putra',
      installerId: 'inst_candra_03',
      statusWOInstaller: 'Failed / Cancelled',
      statusWOAgent: 'OPEN',
      approvalStatus: 'BUTUH APPROVAL',
      ticketResult: 'Open'
    })
  },
  {
    scenario: 'REVISION setelah sebelumnya Completed (approvalStatus="REJECTED", statusWOInstaller="Completed")',
    ticket: makeBaseTicket(19, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'In Progress',
      approvalStatus: 'REJECTED',
      rejectedAt: '2026-12-14T04:30:00.000Z',
      rejectedBy: 'Dispatch 1',
      rejectionReason: 'Foto OPM kurang jelas',
      ticketResult: 'Open'
    })
  },
  {
    scenario: 'Re-opened ticket aktif kembali (statusWOInstaller="Assigned", statusWOAgent="In Progress", reopenCount=1)',
    ticket: makeBaseTicket(20, {
      installerName: 'Andi Wijaya',
      installerId: 'inst_andi_02',
      statusWOInstaller: 'Assigned',
      statusWOAgent: 'In Progress',
      approvalStatus: 'NONE',
      ticketResult: 'Open',
      reopenCount: 1,
      reopenedAt: '2026-12-14T05:00:00.000Z',
      reopenReason: 'Pelanggan minta aktivasi ulang'
    })
  },
  {
    scenario: 'Appointment kemarin, lapangan Completed menunggu Approval (Opsi A: bukan Overdue, tetap Verification Queue)',
    ticket: makeBaseTicket(21, {
      appointmentDate: CHAR_PAST_WIB,
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'In Progress',
      approvalStatus: 'BUTUH APPROVAL',
      ticketResult: 'Open'
    })
  },
  {
    scenario: 'Ticket terhapus (isDeleted=true) walau memiliki installerName & status Completed/APPROVED',
    ticket: makeBaseTicket(22, {
      installerName: 'Budi Santoso',
      installerId: 'inst_budi_01',
      statusWOInstaller: 'Completed',
      statusWOAgent: 'Closed',
      approvalStatus: 'APPROVED',
      ticketResult: 'Closed',
      isDeleted: true,
      deletedAt: '2026-12-14T05:30:00.000Z'
    })
  }
];

export const WO_CHARACTERIZATION_TICKETS: Ticket[] = WO_CHARACTERIZATION_FIXTURE_ROWS.map(r => r.ticket);
