import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  UserPlus,
  Wrench,
  Search,
  ShieldAlert,
  ShieldCheck,
  Building2,
  MapPin,
  Edit2,
  KeyRound,
  Lock,
  Unlock,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  Fingerprint,
  Mail,
  MessageCircle,
  BadgeCheck,
  ToggleRight,
  RotateCcw,
  CalendarCheck2,
  Users2
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useToast } from '../../context/ToastContext';
import { useAnimation } from '../../context/AnimationContext';
import { useResponsiveViewport } from '../../hooks/useResponsiveViewport';
import { Ticket, User as UserType } from '../../types';
import { ResponsiveDataTable, ResponsiveColumn } from '../common/ResponsiveDataTable';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { RoleBadge } from '../common/Badge';
import { DropdownActionItem } from '../common/ActionDropdownMenu';
import { SortState, getNextSortDirection, sortDataArray } from '../../utils/tableSorting';
import {
  isContractorScopeMatchClient,
  isTicketInLeaderScope
} from '../../services/assignmentClientHelpers';
import {
  dedupeTicketsByCanonicalId,
  hasValidLeaderScope,
  isScopeTextMatchCanonical,
  isTicketInLeaderScopeCanonicalClient
} from '../../services/woLifecycleService';
import { getTicketAppointmentDate } from '../../services/appointmentDateParser';
import {
  buildTechnicianCapacitySummaries,
  DEFAULT_LEADER_QUOTA_CONFIG,
  fetchLeaderQuotaConfig,
  fetchLeaderTechnicianCapacity,
  normalizeQuotaKeySlug,
  resolveLeaderQuotaAccess,
  type LeaderQuotaConfig
} from '../../services/leaderQuotaService';
import { supabaseDb } from '../../services/supabaseDb';
import {
  getInstallersList,
  leaderCreateInstaller,
  updateInstallerAccount,
  adminResetPassword,
  adminUpdateUserStatus,
  adminIssueSingleUseResetToken
} from '../../services/authService';
import { MAX_PASSWORD_LENGTH, validateStrongPasswordClient } from '../../utils/passwordPolicy';
import { SearchableAreaDropdown, SearchableContractorDropdown } from './UserManagementView';
import { InstallerAttendanceTab } from './InstallerAttendanceTab';
import { LeaderTechnicianManagementView } from '../portals/LeaderTechnicianManagementView';
import { InstallerDetailModal } from '../portals/InstallerDetailModal';

function isUserLocked(user: UserType): boolean {
  return Boolean(
    user.accountStatus === 'locked' ||
      (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now())
  );
}

function getInitials(name: string): string {
  const parts = String(name || 'TK')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function isAreaInLeaderScope(targetArea?: string | null, leaderArea?: string | null): boolean {
  const ta = String(targetArea || '').trim().toLowerCase();
  const la = String(leaderArea || '').trim().toLowerCase();
  if (!la) return true;
  if (!ta) return true;
  return ta === la || ta.includes(la) || la.includes(ta);
}

export interface ManagementInstallerViewProps {
  onSelectTicket?: (ticket: Ticket, defaultTab?: 'overview' | 'report' | 'chat' | 'history') => void;
  onNavigate?: (tab: string) => void;
}

export const ManagementInstallerView: React.FC<ManagementInstallerViewProps> = ({
  onSelectTicket,
  onNavigate
}) => {
  const {
    currentUser,
    users,
    tickets,
    contractors,
    contractorsList,
    coverageAreas,
    areasList,
    todayWIB,
    refreshActiveTickets,
    registerInstallerAccount,
    refreshDatabaseData
  } = useApp();
  const { toast } = useToast();
  const { withFloatingLoading } = useAnimation();
  useResponsiveViewport();

  const isLeader = currentUser?.role === 'leader';
  const isSuperAdmin = currentUser?.role === 'super_admin';
  const isAuthorized = isLeader || isSuperAdmin;

  const [activeSubTab, setActiveSubTab] = useState<'data' | 'roster' | 'attendance'>('data');
  const [attendanceSyncNonce, setAttendanceSyncNonce] = useState(0);
  const [selectedInstallerForDetail, setSelectedInstallerForDetail] = useState<UserType | null>(null);
  const [rosterQuotaConfig, setRosterQuotaConfig] = useState<LeaderQuotaConfig>(DEFAULT_LEADER_QUOTA_CONFIG);
  const [isRefreshingRoster, setIsRefreshingRoster] = useState(false);

  // Authoritative list fetched from /api/installers, hydrated alongside live AppContext users
  const [serverInstallers, setServerInstallers] = useState<UserType[] | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  // Filters & Table state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive' | 'locked'>('ALL');
  const [contractorFilter, setContractorFilter] = useState<string>('ALL');
  const [areaFilter, setAreaFilter] = useState<string>('ALL');
  const [sortState, setSortState] = useState<SortState>({ column: null, direction: null });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Leader-exclusive Create Installer Modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createUsername, setCreateUsername] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createPhone, setCreatePhone] = useState('');
  const [createArea, setCreateArea] = useState('');
  const [createCredentialMode, setCreateCredentialMode] = useState<'token' | 'password'>('token');
  const [createPassword, setCreatePassword] = useState('');
  const [createConfirmPassword, setCreateConfirmPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [showCreateConfirmPassword, setShowCreateConfirmPassword] = useState(false);
  const [createInitialStatus, setCreateInitialStatus] = useState<'active' | 'inactive'>('active');
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const createInFlightRef = useRef(false);

  // Issued Activation / Recovery Token Feedback Modal
  const [activationTokenModal, setActivationTokenModal] = useState<{
    installerName: string;
    username: string;
    token: string;
    expiresAt: string;
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  // Edit Installer Modal state (Leader in scope + Superadmin)
  const [editingInstaller, setEditingInstaller] = useState<UserType | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editContractor, setEditContractor] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const editInFlightRef = useRef(false);

  // Status Toggle In-Flight Guard
  const [updatingStatusIds, setUpdatingStatusIds] = useState<Set<string>>(() => new Set());
  const statusInFlightRef = useRef<Set<string>>(new Set());

  // Superadmin-exclusive Password Reset & Recovery Modal state
  const [resetModalUser, setResetModalUser] = useState<UserType | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const [issuingToken, setIssuingToken] = useState(false);
  const [issuedResetToken, setIssuedResetToken] = useState<{ token: string; expiresAt: string } | null>(null);
  const resetInFlightRef = useRef(false);
  const tokenInFlightRef = useRef(false);

  const triggerNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 6000);
  };

  const leaderScopeContractor = useMemo(() => {
    if (!isLeader) return undefined;
    return contractors.find(c =>
      isContractorScopeMatchClient(currentUser?.contractorId, currentUser?.contractor, c.id, c.name)
    );
  }, [isLeader, contractors, currentUser?.contractorId, currentUser?.contractor]);

  const leaderResolvedContractorName = useMemo(() => {
    return String(currentUser?.contractor || leaderScopeContractor?.name || '').trim();
  }, [currentUser?.contractor, leaderScopeContractor?.name]);

  const leaderScopedAreas = useMemo(() => {
    const lArea = String(currentUser?.area || '').trim();
    const covAreas = Array.isArray(leaderScopeContractor?.coverageAreas)
      ? leaderScopeContractor.coverageAreas
      : [];
    const matchedCoverage = covAreas.filter(a => !lArea || isAreaInLeaderScope(a, lArea));
    const names = Array.from(
      new Set([
        ...(lArea ? [lArea] : []),
        ...matchedCoverage
      ].filter(Boolean))
    );
    return names.map(name => ({ id: name, name }));
  }, [currentUser?.area, leaderScopeContractor]);

  const fetchAuthoritativeInstallers = useCallback(async (silent = false) => {
    if (!isAuthorized) return;
    if (!silent) setIsLoadingList(true);
    setListError(null);
    try {
      const res = await getInstallersList();
      if (res.ok && res.data?.success && Array.isArray(res.data?.installers)) {
        setServerInstallers(res.data.installers);
      } else if (!res.ok) {
        setListError(res.data?.error || 'Gagal memuat daftar Installer dari server.');
      }
    } catch (err: any) {
      setListError(err?.message || 'Koneksi ke endpoint Management Installer terganggu.');
    } finally {
      if (!silent) setIsLoadingList(false);
    }
  }, [isAuthorized]);

  useEffect(() => {
    void fetchAuthoritativeInstallers();
  }, [fetchAuthoritativeInstallers]);

  // Combine server-fetched installers with reactive AppContext fallback scoped strictly by role
  const scopedInstallers = useMemo<UserType[]>(() => {
    const contextInstallers = (users || []).filter(
      u => !u.isDeleted && String(u.role || '').trim().toLowerCase() === 'installer'
    );
    const sourceList = serverInstallers !== null ? serverInstallers : contextInstallers;

    if (isSuperAdmin) {
      return sourceList;
    }
    if (isLeader) {
      return sourceList.filter(inst => {
        const ctrMatch = isContractorScopeMatchClient(
          currentUser?.contractorId,
          currentUser?.contractor,
          inst.contractorId,
          inst.contractor
        );
        if (!ctrMatch) return false;
        return isAreaInLeaderScope(inst.area, currentUser?.area);
      });
    }
    return [];
  }, [users, serverInstallers, isSuperAdmin, isLeader, currentUser?.contractorId, currentUser?.contractor, currentUser?.area]);

  // Operational Roster state for "Tim Teknisi" sub-tab (mirrors legacy LeaderPortal installer_mgmt)
  const rosterDisplayContractor =
    leaderResolvedContractorName ||
    (isLeader ? 'Kontraktor Belum Terikat' : contractorsList?.[0] || 'Semua Mitra Kontraktor');
  const rosterDisplayArea =
    currentUser?.area || (isLeader ? 'Area Belum Terikat' : areasList?.[0] || 'Semua Area');
  const isLeaderScopeMissing = isLeader && !hasValidLeaderScope(currentUser);

  const rosterQuotaAccess = useMemo(
    () => resolveLeaderQuotaAccess(currentUser, isSuperAdmin ? contractorsList?.[0] || '' : leaderResolvedContractorName),
    [currentUser, isSuperAdmin, contractorsList, leaderResolvedContractorName]
  );

  useEffect(() => {
    if (activeSubTab !== 'roster' || !isAuthorized) return;
    let active = true;
    const contractorScope = rosterQuotaAccess.contractorScope;
    if (!rosterQuotaAccess.canFetch) {
      setRosterQuotaConfig({ ...DEFAULT_LEADER_QUOTA_CONFIG, contractorName: '' });
    } else {
      const req = isSuperAdmin
        ? fetchLeaderQuotaConfig(contractorScope)
        : fetchLeaderTechnicianCapacity();
      req
        .then(res => {
          if (!active) return;
          if (res.success && res.config) {
            setRosterQuotaConfig(res.config);
          }
        })
        .catch(() => {});
    }

    if (!contractorScope) {
      return () => {
        active = false;
      };
    }

    const targetKey = normalizeQuotaKeySlug(contractorScope);
    const unsubQuota = supabaseDb.subscribeToChanges({
      table: 'app_settings',
      onPayload: (payload: any) => {
        if (!active || !payload) return;
        const evtKey = payload?.record?.key ?? payload?.key;
        const evtVal = payload?.record?.value ?? payload?.value;
        if (evtKey === targetKey && evtVal && typeof evtVal === 'object') {
          setRosterQuotaConfig(prev => ({
            ...prev,
            ...evtVal,
            customInstallerLimits: { ...(evtVal.customInstallerLimits || {}) }
          }));
        }
      }
    });

    return () => {
      active = false;
      unsubQuota();
    };
  }, [activeSubTab, isAuthorized, isSuperAdmin, rosterQuotaAccess.canFetch, rosterQuotaAccess.contractorScope]);

  const rosterContractorTickets = useMemo(() => {
    const matchesRosterScope = (t: Ticket): boolean => {
      if (!t || t.isArchived || t.isDeleted) return false;
      if (isLeaderScopeMissing) return false;
      if (isSuperAdmin) return true;
      return isTicketInLeaderScopeCanonicalClient(t, currentUser) || isTicketInLeaderScope(t, currentUser);
    };
    return dedupeTicketsByCanonicalId((tickets || []).filter(matchesRosterScope));
  }, [tickets, isLeaderScopeMissing, isSuperAdmin, currentUser]);

  const rosterTodayTickets = useMemo(() => {
    return rosterContractorTickets.filter(t => getTicketAppointmentDate(t) === todayWIB);
  }, [rosterContractorTickets, todayWIB]);

  const rosterClusterOptions = useMemo(() => {
    const set = new Set<string>();
    rosterTodayTickets.forEach(t => {
      const c = String(t.clusterName || t.area || '').trim();
      if (c) set.add(c);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rosterTodayTickets]);

  const activeRosterInstallers = useMemo(() => {
    const leaderAreaText = String(currentUser?.area || '').trim();
    return scopedInstallers.filter(u => {
      if (u.active === false || u.isArchived || u.isDeleted) return false;
      if (isLeader && leaderAreaText && u.area && !isScopeTextMatchCanonical(u.area, leaderAreaText)) {
        return false;
      }
      return true;
    });
  }, [scopedInstallers, isLeader, currentUser?.area]);

  const rosterTechnicianSummaries = useMemo(() => {
    return buildTechnicianCapacitySummaries({
      installers: activeRosterInstallers,
      todayTickets: rosterTodayTickets,
      quotaConfig: rosterQuotaConfig,
      targetDate: todayWIB
    });
  }, [activeRosterInstallers, rosterTodayTickets, rosterQuotaConfig, todayWIB]);

  const stats = useMemo(() => {
    const total = scopedInstallers.length;
    const lockedCount = scopedInstallers.filter(u => isUserLocked(u)).length;
    const activeCount = scopedInstallers.filter(u => u.active && !isUserLocked(u)).length;
    const inactiveCount = scopedInstallers.filter(u => !u.active && !isUserLocked(u)).length;
    return { total, activeCount, inactiveCount, lockedCount };
  }, [scopedInstallers]);

  const filterDropdownOptions = useMemo(() => {
    const ctrs = Array.from(new Set(scopedInstallers.map(u => String(u.contractor || '').trim()).filter(Boolean))).sort();
    const areas = Array.from(new Set(scopedInstallers.map(u => String(u.area || '').trim()).filter(Boolean))).sort();
    return { ctrs, areas };
  }, [scopedInstallers]);

  const filteredInstallers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedInstallers.filter(u => {
      const locked = isUserLocked(u);
      if (statusFilter === 'active' && (!u.active || locked)) return false;
      if (statusFilter === 'inactive' && (u.active || locked)) return false;
      if (statusFilter === 'locked' && !locked) return false;

      if (contractorFilter !== 'ALL' && String(u.contractor || '').trim() !== contractorFilter) {
        return false;
      }
      if (areaFilter !== 'ALL' && String(u.area || '').trim() !== areaFilter) {
        return false;
      }

      if (q) {
        const hay = [
          u.name,
          u.username,
          u.email,
          u.phone,
          u.contractor,
          u.area,
          u.userId
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedInstallers, statusFilter, contractorFilter, areaFilter, searchQuery]);

  const sortedInstallers = useMemo(() => {
    return sortDataArray(filteredInstallers, sortState, (u: UserType, col: string) => {
      if (col === 'name') return u.name;
      if (col === 'contact') return u.email || u.username;
      if (col === 'scope') return `${u.contractor || ''} ${u.area || ''}`.trim();
      if (col === 'active') return isUserLocked(u) ? 2 : u.active ? 1 : 0;
      if (col === 'lastLogin') return u.lastLoginAt || null;
      return (u as any)[col];
    });
  }, [filteredInstallers, sortState]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, contractorFilter, areaFilter]);

  const effectivePageSize = pageSize === -1 ? Math.max(1, sortedInstallers.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(sortedInstallers.length / effectivePageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedInstallers = useMemo(() => {
    if (pageSize === -1) return sortedInstallers;
    const start = (safeCurrentPage - 1) * pageSize;
    return sortedInstallers.slice(start, start + pageSize);
  }, [sortedInstallers, safeCurrentPage, pageSize]);

  const handleSort = (colKey: string) => {
    setSortState(prev => {
      const nextDir = getNextSortDirection(prev.column, prev.direction, colKey);
      return { column: nextDir ? colKey : null, direction: nextDir };
    });
  };

  // Superadmin Edit: filter coverageAreas by selected contractor's coverageAreas when known
  const editAvailableAreas = useMemo(() => {
    if (isLeader) return leaderScopedAreas;
    const matchedCtr = contractors.find(
      c => c.name.trim().toLowerCase() === editContractor.trim().toLowerCase()
    );
    if (matchedCtr && Array.isArray(matchedCtr.coverageAreas) && matchedCtr.coverageAreas.length > 0) {
      return matchedCtr.coverageAreas.map(name => ({ id: name, name }));
    }
    return coverageAreas;
  }, [isLeader, leaderScopedAreas, contractors, editContractor, coverageAreas]);

  // Leader Create Modal handlers
  const resetCreateForm = () => {
    setCreateName('');
    setCreateUsername('');
    setCreateEmail('');
    setCreatePhone('');
    setCreateArea(currentUser?.area || leaderScopedAreas[0]?.name || '');
    setCreateCredentialMode('token');
    setCreatePassword('');
    setCreateConfirmPassword('');
    setShowCreatePassword(false);
    setShowCreateConfirmPassword(false);
    setCreateInitialStatus('active');
    setCreateError(null);
  };

  const handleOpenCreateModal = () => {
    if (!isLeader) return;
    resetCreateForm();
    setIsCreateModalOpen(true);
  };

  const handleAutoGenerateUsername = () => {
    const base = createName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    let candidate = base || `tk_${Math.floor(100 + Math.random() * 900)}`;
    if ((users || []).some(u => u.username.toLowerCase() === candidate)) {
      candidate = `${candidate}_${Math.floor(10 + Math.random() * 90)}`;
    }
    setCreateUsername(candidate);
    if (!createEmail.trim()) {
      setCreateEmail(`${candidate.replace(/_/g, '.')}@installer.morajaws.net`);
    }
  };

  const handleCreateInstallerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLeader) {
      setCreateError('Akses Ditolak: Hanya Leader Area yang dapat mendaftarkan akun Installer baru.');
      return;
    }
    setCreateError(null);

    const cleanName = createName.trim().replace(/\s+/g, ' ');
    const cleanUsername = createUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const cleanPhone = createPhone.trim();
    const cleanEmail = createEmail.trim().toLowerCase();
    const chosenArea = (createArea || currentUser?.area || '').trim();

    if (!cleanName || !cleanUsername || !cleanPhone) {
      setCreateError('Nama lengkap, username login, dan nomor telepon WhatsApp wajib diisi.');
      return;
    }
    if (!leaderResolvedContractorName) {
      setCreateError('Akun Leader Anda belum terhubung dengan Kontraktor mitra. Hubungi Superadmin terlebih dahulu.');
      return;
    }
    if (!chosenArea) {
      setCreateError('Area operasional Installer wajib ditentukan sesuai scope Leader.');
      return;
    }
    if (currentUser?.area && !isAreaInLeaderScope(chosenArea, currentUser.area)) {
      setCreateError(`Area "${chosenArea}" berada di luar cakupan area Leader (${currentUser.area}).`);
      return;
    }

    if (createCredentialMode === 'password') {
      const pwdCheck = validateStrongPasswordClient(createPassword, {
        username: cleanUsername,
        email: cleanEmail,
        name: cleanName
      });
      if (!pwdCheck.valid) {
        setCreateError(pwdCheck.error || 'Kata sandi awal belum memenuhi standar keamanan.');
        return;
      }
      if (createPassword !== createConfirmPassword) {
        setCreateError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
    }

    if (createInFlightRef.current || isCreating) return;
    createInFlightRef.current = true;
    setIsCreating(true);
    try {
      await withFloatingLoading('installer_create', 'Mendaftarkan akun Installer baru...', async () => {
        const res = await leaderCreateInstaller({
          name: cleanName,
          username: cleanUsername,
          phone: cleanPhone,
          email: cleanEmail || undefined,
          area: chosenArea,
          contractor: leaderResolvedContractorName,
          contractorId: currentUser?.contractorId || leaderScopeContractor?.id,
          active: createInitialStatus === 'active',
          password: createCredentialMode === 'password' ? createPassword : undefined
        });

        if (res.ok && res.data?.success) {
          toast.success(
            `Installer ${cleanName} (@${cleanUsername}) berhasil didaftarkan untuk ${leaderResolvedContractorName} (${chosenArea}).`,
            'Installer Terdaftar'
          );
          triggerNotice(
            'success',
            `Akun Installer ${cleanName} (@${cleanUsername}) berhasil disimpan ke server.`
          );
          setIsCreateModalOpen(false);
          resetCreateForm();

          const issuedTok = res.data?.oneTimeToken || res.data?.oneTimeResetToken;
          const issuedExp = res.data?.expiresAt || res.data?.resetTokenExpiresAt;
          if (issuedTok && issuedExp) {
            setCopiedToken(false);
            setActivationTokenModal({
              installerName: cleanName,
              username: cleanUsername,
              token: issuedTok,
              expiresAt: issuedExp
            });
          }

          await Promise.all([
            fetchAuthoritativeInstallers(true),
            refreshDatabaseData?.()
          ]);
        } else {
          const msg = res.data?.error || 'Gagal mendaftarkan akun Installer.';
          setCreateError(msg);
          toast.error(msg, 'Registrasi Gagal');
        }
      });
    } catch (err: any) {
      setCreateError(err?.message || 'Terjadi kesalahan saat mendaftarkan Installer.');
    } finally {
      createInFlightRef.current = false;
      setIsCreating(false);
    }
  };

  // Edit Modal handlers (Leader-exclusive in Management Installer; Superadmin is read-only per DEC-05)
  const handleOpenEdit = (installer: UserType) => {
    if (!isLeader) return;
    setEditingInstaller(installer);
    setEditName(installer.name || '');
    setEditUsername(installer.username || '');
    setEditEmail(installer.email || '');
    setEditPhone(installer.phone || '');
    setEditContractor(installer.contractor || '');
    setEditArea(installer.area || '');
    setEditActive(Boolean(installer.active));
    setEditError(null);
  };

  const handleSaveEditInstaller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLeader || !editingInstaller || editInFlightRef.current || isUpdating) return;
    setEditError(null);

    const cleanName = editName.trim().replace(/\s+/g, ' ');
    const cleanUsername = editUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const cleanPhone = editPhone.trim();
    const cleanEmail = editEmail.trim().toLowerCase();

    if (!cleanName || !cleanUsername) {
      setEditError('Nama lengkap dan username login wajib diisi.');
      return;
    }

    if (isSuperAdmin && !editContractor.trim()) {
      setEditError('Kontraktor mitra wajib dipertahankan untuk akun Installer.');
      return;
    }

    if (isLeader && currentUser?.area && editArea.trim() && !isAreaInLeaderScope(editArea, currentUser.area)) {
      setEditError(`Area "${editArea}" berada di luar cakupan area Leader (${currentUser.area}).`);
      return;
    }

    const matchedCtr = isSuperAdmin
      ? contractors.find(c => c.name.trim().toLowerCase() === editContractor.trim().toLowerCase())
      : undefined;

    if (isSuperAdmin && contractors.length > 0 && !matchedCtr) {
      setEditError('Pilih Kontraktor mitra yang valid dari daftar.');
      return;
    }

    editInFlightRef.current = true;
    setIsUpdating(true);
    try {
      await withFloatingLoading(`installer_edit_${editingInstaller.id}`, 'Memperbarui data Installer...', async () => {
        const payload: Partial<UserType> = {
          name: cleanName,
          username: cleanUsername,
          email: cleanEmail || '',
          phone: cleanPhone,
          area: editArea.trim(),
          active: editActive,
          role: 'installer'
        };
        if (isSuperAdmin) {
          payload.contractor = matchedCtr?.name || editContractor.trim();
          payload.contractorId = matchedCtr?.id || editingInstaller.contractorId;
        }

        const res = await updateInstallerAccount(editingInstaller.id, payload);
        if (res.ok && res.data?.success) {
          toast.success(`Data Installer ${cleanName} berhasil diperbarui.`, 'Data Diperbarui');
          triggerNotice('success', `Profil Installer ${cleanName} (@${cleanUsername}) berhasil diperbarui di server.`);
          setEditingInstaller(null);
          await Promise.all([
            fetchAuthoritativeInstallers(true),
            refreshDatabaseData?.()
          ]);
        } else {
          const msg = res.data?.error || 'Gagal memperbarui data Installer.';
          setEditError(msg);
          toast.error(msg, 'Gagal Update');
        }
      });
    } catch (err: any) {
      setEditError(err?.message || 'Terjadi kesalahan saat menyimpan perubahan Installer.');
    } finally {
      editInFlightRef.current = false;
      setIsUpdating(false);
    }
  };

  // Status Toggle handler (Leader-exclusive in Management Installer; Superadmin manages accounts in SetupHub Users)
  const handleToggleStatus = async (installer: UserType) => {
    if (!isLeader) return;
    if (statusInFlightRef.current.has(installer.id) || updatingStatusIds.has(installer.id)) return;
    const locked = isUserLocked(installer);
    const nextActive = locked ? true : !installer.active;
    const actionLabel = locked ? 'membuka kunci & mengaktifkan' : installer.active ? 'menonaktifkan' : 'mengaktifkan';

    statusInFlightRef.current.add(installer.id);
    setUpdatingStatusIds(prev => {
      const next = new Set(prev);
      next.add(installer.id);
      return next;
    });

    try {
      await withFloatingLoading(`installer_status_${installer.id}`, `Sedang ${actionLabel} akun...`, async () => {
        const res = isSuperAdmin
          ? await adminUpdateUserStatus(
              installer.id,
              locked ? 'unlocked' : nextActive ? 'active' : 'inactive',
              locked ? 'Dibuka kuncinya melalui Management Installer' : undefined
            )
          : await updateInstallerAccount(installer.id, { active: nextActive });

        if (res.ok && res.data?.success) {
          toast.success(
            `Status akun ${installer.name} berhasil diubah menjadi ${nextActive ? 'Aktif' : 'Nonaktif'}.`,
            'Status Diperbarui'
          );
          await Promise.all([
            fetchAuthoritativeInstallers(true),
            refreshDatabaseData?.()
          ]);
        } else {
          toast.error(res.data?.error || 'Gagal mengubah status Installer.', 'Gagal Update Status');
        }
      });
    } catch (err: any) {
      toast.error(err?.message || 'Terjadi kesalahan saat mengubah status Installer.');
    } finally {
      statusInFlightRef.current.delete(installer.id);
      setUpdatingStatusIds(prev => {
        const next = new Set(prev);
        next.delete(installer.id);
        return next;
      });
    }
  };

  // Superadmin-exclusive Password Reset & Recovery
  const handleOpenResetModal = (installer: UserType) => {
    if (!isSuperAdmin) return;
    setResetModalUser(installer);
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setResetModalError(null);
    setIssuedResetToken(null);
  };

  const handleIssueOneTimeResetToken = async () => {
    if (!isSuperAdmin || !resetModalUser || tokenInFlightRef.current || issuingToken) return;
    tokenInFlightRef.current = true;
    setIssuingToken(true);
    setResetModalError(null);
    try {
      await withFloatingLoading(`installer_token_${resetModalUser.id}`, 'Menerbitkan token pemulihan...', async () => {
        const res = await adminIssueSingleUseResetToken(resetModalUser.id, 24);
        const issuedToken = res.data?.oneTimeToken || res.data?.resetToken || res.data?.oneTimeResetToken;
        if (res.ok && res.data?.success && issuedToken) {
          setIssuedResetToken({
            token: issuedToken,
            expiresAt: res.data.expiresAt
          });
          toast.success(
            `Token reset sekali-pakai diterbitkan untuk ${resetModalUser.name}.`,
            'Token Diterbitkan'
          );
          await Promise.all([
            fetchAuthoritativeInstallers(true),
            refreshDatabaseData?.()
          ]);
        } else {
          setResetModalError(res.data?.error || 'Gagal menerbitkan token pemulihan.');
        }
      });
    } catch (err: any) {
      setResetModalError(err?.message || 'Kesalahan saat menerbitkan token.');
    } finally {
      tokenInFlightRef.current = false;
      setIssuingToken(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !resetModalUser || resetInFlightRef.current || isResetting) return;
    setResetModalError(null);

    const strength = validateStrongPasswordClient(newPassword, {
      username: resetModalUser.username,
      email: resetModalUser.email,
      name: resetModalUser.name
    });
    if (!strength.valid) {
      setResetModalError(strength.error || 'Kata sandi baru belum memenuhi standar keamanan.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetModalError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    resetInFlightRef.current = true;
    setIsResetting(true);
    try {
      await withFloatingLoading(`installer_reset_${resetModalUser.id}`, 'Mereset kata sandi Installer...', async () => {
        const res = await adminResetPassword(resetModalUser.id, newPassword, confirmPassword);
        if (res.ok && res.data?.success) {
          toast.success(`Kata sandi Installer ${resetModalUser.name} berhasil direset.`, 'Reset Sukses');
          setResetModalUser(null);
          await Promise.all([
            fetchAuthoritativeInstallers(true),
            refreshDatabaseData?.()
          ]);
        } else {
          setResetModalError(res.data?.error || 'Gagal mereset kata sandi.');
        }
      });
    } catch (err: any) {
      setResetModalError(err?.message || 'Terjadi kesalahan saat mereset kata sandi.');
    } finally {
      resetInFlightRef.current = false;
      setIsResetting(false);
    }
  };

  if (!isAuthorized) {
    return (
      <div className="card-3d-lavender rounded-2xl p-8 text-center max-w-lg mx-auto space-y-4 my-8">
        <div className="w-12 h-12 bg-rose-100 dark:bg-rose-950/60 text-[#BA1A1A] dark:text-rose-300 rounded-2xl flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white text-base">
          Akses Ditolak: Management Installer
        </h3>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-relaxed">
          Modul <strong>Management Installer</strong> hanya dapat diakses oleh <strong>Leader Area</strong> dan <strong>Superadmin</strong>.
        </p>
        <div className="p-3 bg-[var(--theme-bg)] dark:bg-[#160d29] border border-[var(--theme-border)] dark:border-[#3b1d78] rounded-xl text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] font-medium">
          Akun Anda: <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">{currentUser?.name} ({currentUser?.role})</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Header Card */}
      <div className="card-3d-lavender rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:text-[#DAB9FF] dark:border-[#5B35B1]/50 whitespace-nowrap">
                {isLeader ? 'LEADER FIELD AUTHORITY' : 'SUPERADMIN GOVERNANCE VIEW'}
              </span>
              <span className="font-mono text-[11px] font-bold tracking-wider uppercase text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                CONTRACTOR &amp; FIELD OPERATIONS • MANAGEMENT INSTALLER
              </span>
            </div>

            <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--theme-text-primary)] dark:text-white">
              Management Installer
            </h2>

            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] max-w-2xl leading-relaxed">
              {isLeader
                ? `Daftarkan dan kelola akun teknisi Installer dalam cakupan kontraktor ${leaderResolvedContractorName || '-'} dan area operasional ${currentUser?.area || '-'}.`
                : 'Mode lihat-saja (Read-Only): pantau daftar teknisi, tim operasional, dan absensi Installer lintas kontraktor. Registrasi dilakukan oleh Leader Area dan perubahan akun melalui Pusat pengaturan.'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (activeSubTab === 'attendance') {
                  setAttendanceSyncNonce(n => n + 1);
                } else if (activeSubTab === 'roster') {
                  setIsRefreshingRoster(true);
                  void Promise.all([
                    fetchAuthoritativeInstallers(true),
                    refreshActiveTickets?.()
                  ]).finally(() => setIsRefreshingRoster(false));
                } else {
                  void fetchAuthoritativeInstallers();
                }
              }}
              disabled={isLoadingList || isRefreshingRoster}
              className="btn-3d-ceramic min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList || isRefreshingRoster ? 'animate-spin' : ''}`} />
              <span>
                {activeSubTab === 'attendance'
                  ? 'Sinkronkan Absensi'
                  : activeSubTab === 'roster'
                  ? 'Sinkronkan Tim'
                  : 'Sinkronkan Daftar'}
              </span>
            </button>

            {isLeader && activeSubTab === 'data' && (
              <button
                type="button"
                onClick={handleOpenCreateModal}
                className="btn-3d-darkpurple min-h-[42px] px-4 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4 shrink-0 text-[var(--theme-primary-soft)] dark:text-[#DAB9FF]" />
                <span>+ Daftarkan Installer</span>
              </button>
            )}
          </div>
        </div>

        {/* Role Scope Governance Strip + Sub-Tabs Switcher */}
        <div className="mt-4 pt-4 border-t border-[var(--theme-border)]/70 dark:border-[#35105E] flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          {isLeader ? (
            <div className="flex flex-wrap items-center gap-3 text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Building2 className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                Kontraktor Scope:{' '}
                <strong className="text-[var(--theme-text-primary)] dark:text-white">
                  {leaderResolvedContractorName || 'Belum ditetapkan'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <MapPin className="w-3.5 h-3.5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                Area Scope:{' '}
                <strong className="text-[var(--theme-text-primary)] dark:text-white">
                  {currentUser?.area || 'Belum ditetapkan'}
                </strong>
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
              <ShieldCheck className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] shrink-0" />
              <span>
                Mode Tata Kelola Superadmin (Read-Only): Pemantauan roster dan absensi seluruh akun Installer lintas kontraktor. Registrasi oleh <strong>Leader Area</strong>; perubahan/reset akun via <strong>Administrasi sistem → Pusat pengaturan (Users)</strong>.
              </span>
            </div>
          )}

          {/* Segmented Tab Switcher: Data Installer | Tim Teknisi | Absensi Installer */}
          <div
            role="tablist"
            aria-label="Submenu Management Installer"
            className="mj-tactile-tab-bar inline-flex flex-wrap p-1 rounded-xl self-start lg:self-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'data'}
              onClick={() => setActiveSubTab('data')}
              className={`px-3.5 py-2 min-h-[38px] rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeSubTab === 'data'
                  ? 'btn-3d-primary text-white'
                  : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:text-[var(--theme-text-primary)] dark:hover:text-white'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Data Installer</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'roster'}
              onClick={() => setActiveSubTab('roster')}
              className={`px-3.5 py-2 min-h-[38px] rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeSubTab === 'roster'
                  ? 'btn-3d-primary text-white'
                  : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:text-[var(--theme-text-primary)] dark:hover:text-white'
              }`}
            >
              <Users2 className="w-3.5 h-3.5" />
              <span>Tim Teknisi</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'attendance'}
              onClick={() => setActiveSubTab('attendance')}
              className={`px-3.5 py-2 min-h-[38px] rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeSubTab === 'attendance'
                  ? 'btn-3d-primary text-white'
                  : 'text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:text-[var(--theme-text-primary)] dark:hover:text-white'
              }`}
            >
              <CalendarCheck2 className="w-3.5 h-3.5" />
              <span>Absensi Installer</span>
            </button>
          </div>
        </div>
      </div>

      {activeSubTab === 'attendance' ? (
        <InstallerAttendanceTab
          todayWIB={todayWIB}
          isLeader={isLeader}
          isSuperAdmin={isSuperAdmin}
          leaderContractorName={leaderResolvedContractorName}
          leaderAreaName={currentUser?.area || ''}
          externalSyncNonce={attendanceSyncNonce}
        />
      ) : activeSubTab === 'roster' ? (
        <>
          <LeaderTechnicianManagementView
            displayContractor={rosterDisplayContractor}
            displayArea={rosterDisplayArea}
            clusterOptions={rosterClusterOptions}
            technicians={rosterTechnicianSummaries}
            todayTickets={rosterTodayTickets}
            allContractorTickets={rosterContractorTickets}
            isLeaderRole={isAuthorized}
            canRegisterInstaller={isLeader}
            isRefreshing={isRefreshingRoster}
            onRefresh={() => {
              setIsRefreshingRoster(true);
              void Promise.all([
                fetchAuthoritativeInstallers(true),
                refreshActiveTickets?.()
              ])
                .then(() => {
                  toast.success('Data Tim Teknisi berhasil diperbarui dari database.', 'Data Diperbarui');
                })
                .finally(() => setIsRefreshingRoster(false));
            }}
            onSelectTechnicianDetail={inst => setSelectedInstallerForDetail(inst)}
            onAssignWorkOrderToTechnician={inst => {
              toast.info(
                `Pilih WO pada antrean Assign WO untuk langsung ditugaskan ke ${inst.name}.`,
                'Siap Tugaskan WO'
              );
              onNavigate?.('wo_assignment');
            }}
            onSelectTicket={ticket => onSelectTicket?.(ticket)}
            onRegisterInstaller={async payload => {
              if (!isLeader) {
                return {
                  success: false,
                  error: 'Akses Ditolak: Super Admin tidak dapat mendaftarkan akun Installer baru.'
                };
              }
              const res = await registerInstallerAccount(payload);
              if (res.success) {
                await fetchAuthoritativeInstallers(true);
              }
              return { success: res.success, error: res.error };
            }}
          />

          <InstallerDetailModal
            installer={selectedInstallerForDetail}
            isOpen={Boolean(selectedInstallerForDetail)}
            onClose={() => setSelectedInstallerForDetail(null)}
            contractorTickets={rosterContractorTickets}
            onSelectTicket={ticket => onSelectTicket?.(ticket)}
            maxDailyQuota={
              selectedInstallerForDetail
                ? rosterQuotaConfig.customInstallerLimits[selectedInstallerForDetail.name] ||
                  rosterQuotaConfig.defaultMaxDailyQuota
                : rosterQuotaConfig.defaultMaxDailyQuota
            }
            onQuickAssign={installerName => {
              toast.info(
                `Membuka antrean Assign WO untuk penugasan ke ${installerName}.`,
                'Siap Tugaskan WO'
              );
              onNavigate?.('wo_assignment');
            }}
          />
        </>
      ) : (
        <>
      {notice && (
        <div
          className={`p-3.5 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-[#BA1A1A]" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-bold underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {listError && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{listError}</span>
        </div>
      )}

      {/* 4 Authoritative Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Total Installer
          </span>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-display text-2xl font-extrabold tabular-nums text-[var(--theme-text-primary)] dark:text-white">
              {stats.total}
            </span>
            <Wrench className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
          </div>
        </div>

        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Aktif
          </span>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-display text-2xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
              {stats.activeCount}
            </span>
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
          </div>
        </div>

        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Nonaktif
          </span>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-display text-2xl font-extrabold tabular-nums text-[#BA1A1A] dark:text-rose-400">
              {stats.inactiveCount}
            </span>
            <span className="w-2 h-2 rounded-full bg-[#BA1A1A]" />
          </div>
        </div>

        <div className="card-3d-lavender rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
            Terkunci
          </span>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-display text-2xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
              {stats.lockedCount}
            </span>
            <Lock className="w-4 h-4 text-amber-500" />
          </div>
        </div>
      </div>

      {/* Filter Toolbar & Installer Table */}
      <div className="card-3d-lavender rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className={`${isSuperAdmin ? 'md:col-span-5' : 'md:col-span-8'} relative`}>
            <Search className="w-4 h-4 text-[var(--theme-text-muted)] dark:text-[#A79BC0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Cari nama, username, email, telepon, atau area Installer..."
              className="tactile-debossed-input w-full pl-10 pr-4 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs text-[var(--theme-text-primary)] dark:text-white placeholder:text-[var(--theme-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-primary)]"
            />
          </div>

          <div className={`${isSuperAdmin ? 'md:col-span-2' : 'md:col-span-4'}`}>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as any)}
              aria-label="Filter Status Akun Installer"
              className="tactile-debossed-input w-full px-3 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white"
            >
              <option value="ALL">Semua Status ({stats.total})</option>
              <option value="active">Aktif ({stats.activeCount})</option>
              <option value="inactive">Nonaktif ({stats.inactiveCount})</option>
              <option value="locked">Terkunci ({stats.lockedCount})</option>
            </select>
          </div>

          {isSuperAdmin && (
            <>
              <div className="md:col-span-3">
                <select
                  value={contractorFilter}
                  onChange={e => setContractorFilter(e.target.value)}
                  aria-label="Filter Kontraktor"
                  className="tactile-debossed-input w-full px-3 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white"
                >
                  <option value="ALL">Semua Kontraktor</option>
                  {filterDropdownOptions.ctrs.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <select
                  value={areaFilter}
                  onChange={e => setAreaFilter(e.target.value)}
                  aria-label="Filter Area"
                  className="tactile-debossed-input w-full px-3 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-xs font-semibold text-[var(--theme-text-primary)] dark:text-white"
                >
                  <option value="ALL">Semua Area</option>
                  {filterDropdownOptions.areas.map(a => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        <ResponsiveDataTable<UserType>
          data={paginatedInstallers}
          getRowKey={u => u.id}
          sortKey={sortState.column}
          sortDirection={sortState.direction}
          onSort={handleSort}
          isLoading={isLoadingList && scopedInstallers.length === 0}
          emptyState={{
            icon: <Wrench className="w-8 h-8 text-[var(--theme-text-muted)]" />,
            title: 'Belum ada akun Installer ditemukan',
            description: isLeader
              ? 'Belum ada akun Installer terdaftar dalam cakupan kontraktor dan area Anda. Gunakan tombol "+ Daftarkan Installer" untuk menambahkan teknisi baru.'
              : 'Tidak ada akun Installer yang cocok dengan filter pencarian saat ini.'
          }}
          pagination={{
            currentPage: safeCurrentPage,
            totalPages,
            totalItems: sortedInstallers.length,
            pageSize: pageSize === -1 ? 'ALL' : pageSize,
            onPageChange: setCurrentPage,
            onPageSizeChange: nextSize => {
              setPageSize(nextSize === 'ALL' ? -1 : nextSize);
              setCurrentPage(1);
            },
            pageSizeOptions: [5, 10, 20, 50, 'ALL'],
            itemLabel: 'installer'
          }}
          mobileTitle={u => u.name}
          mobileSubtitle={u => `@${u.username} • ${u.contractor || '-'} (${u.area || '-'})`}
          columns={[
            {
              key: 'name',
              label: 'Nama & Identitas',
              priority: 'primary',
              sortable: true,
              render: u => (
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[var(--theme-primary-soft)] dark:bg-[#2E1459] text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] font-extrabold text-xs flex items-center justify-center shrink-0 border border-[var(--theme-primary-border)] dark:border-[#5B35B1]/50">
                    {getInitials(u.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white truncate">
                        {u.name}
                      </span>
                      <RoleBadge role="installer" size="sm" />
                    </div>
                    <div className="text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                      @{u.username} {u.mustChangePassword ? '• Aktivasi Sandi Pending' : ''}
                    </div>
                  </div>
                </div>
              )
            },
            {
              key: 'contact',
              label: 'Kontak',
              priority: 'secondary',
              sortable: true,
              render: u => (
                <div>
                  <div className="text-xs font-medium text-[var(--theme-text-primary)] dark:text-[#F5EEFF]">
                    {u.email || '-'}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
                    {u.phone || '-'}
                  </div>
                </div>
              )
            },
            {
              key: 'scope',
              label: 'Kontraktor & Area Operasional',
              priority: 'primary',
              sortable: true,
              render: u => (
                <div>
                  <div className="text-xs font-bold text-[var(--theme-text-primary)] dark:text-white">
                    {u.contractor || '-'}
                  </div>
                  <div className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
                    {u.area || '-'}
                  </div>
                </div>
              )
            },
            {
              key: 'active',
              label: 'Status Akun',
              priority: 'secondary',
              sortable: true,
              render: u => {
                const locked = isUserLocked(u);
                return (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold whitespace-nowrap ${
                      locked
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                        : u.active
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 text-[#BA1A1A] dark:bg-rose-950/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        locked ? 'bg-amber-500' : u.active ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-[#BA1A1A]'
                      }`}
                    />
                    {locked ? 'Terkunci' : u.active ? 'Aktif' : 'Nonaktif'}
                  </span>
                );
              }
            },
            {
              key: 'lastLogin',
              label: 'Login Terakhir',
              priority: 'hidden_mobile',
              sortable: true,
              render: u => (
                <span className="text-[11px] tabular-nums text-[var(--theme-text-secondary)] dark:text-[#CABDE8]">
                  {u.lastLoginAt
                    ? new Date(u.lastLoginAt).toLocaleString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : 'Belum login'}
                </span>
              )
            }
          ] as ResponsiveColumn<UserType>[]}
          getRowActions={isLeader ? (u => {
            const locked = isUserLocked(u);
            const busyStatus = updatingStatusIds.has(u.id);
            const actions: DropdownActionItem[] = [
              {
                id: 'edit_installer',
                label: 'Edit Data Installer',
                icon: <Edit2 className="w-3.5 h-3.5" />,
                onClick: () => handleOpenEdit(u)
              },
              {
                id: 'toggle_status',
                label: locked ? 'Buka Kunci Akun' : u.active ? 'Nonaktifkan Akun' : 'Aktifkan Akun',
                icon: locked || !u.active ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />,
                disabled: busyStatus,
                onClick: () => void handleToggleStatus(u)
              }
            ];
            return actions;
          }) : undefined}
        />
      </div>
        </>
      )}

      {/* MODAL 1: LEADER-EXCLUSIVE INSTALLER REGISTRATION */}
      <ResponsiveModal
        isOpen={isCreateModalOpen && isLeader}
        onClose={() => {
          if (!isCreating) setIsCreateModalOpen(false);
        }}
        title="Daftarkan Akun Installer Baru"
        subtitle={`Registrasi khusus Leader Area • Scope: ${leaderResolvedContractorName || '-'} (${currentUser?.area || '-'})`}
        size="lg"
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 w-full">
            <button
              type="button"
              disabled={isCreating}
              onClick={resetCreateForm}
              className="btn-3d-ceramic w-full sm:w-auto px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Form</span>
            </button>
            <div className="flex flex-col-reverse sm:flex-row gap-2 sm:ml-auto w-full sm:w-auto">
              <button
                type="button"
                disabled={isCreating}
                onClick={() => setIsCreateModalOpen(false)}
                className="btn-3d-lilac w-full sm:w-auto px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                form="registerInstallerForm"
                disabled={isCreating}
                className="btn-3d-darkpurple w-full sm:w-auto px-5 py-2 min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4 text-[var(--theme-primary-soft)] dark:text-[#DAB9FF]" />
                <span>{isCreating ? 'Mendaftarkan...' : 'Simpan Akun Installer'}</span>
              </button>
            </div>
          </div>
        }
      >
        <form id="registerInstallerForm" onSubmit={handleCreateInstallerSubmit} className="space-y-4 text-xs">
          {createError && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 text-[#BA1A1A] shrink-0" />
              <span className="font-semibold">{createError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label className="font-bold text-[var(--theme-text-primary)] dark:text-white" htmlFor="inst-create-name">
                Nama Lengkap <span className="text-[#BA1A1A]">*</span>
              </label>
              <div className="relative">
                <input
                  id="inst-create-name"
                  type="text"
                  required
                  placeholder="Contoh: Andi Pratama"
                  value={createName}
                  onChange={e => setCreateName(e.target.value)}
                  className="tactile-debossed-input w-full pl-3.5 pr-9 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                />
                <BadgeCheck className="w-4 h-4 text-[var(--theme-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="font-bold text-[var(--theme-text-primary)] dark:text-white" htmlFor="inst-create-username">
                  Username Login <span className="text-[#BA1A1A]">*</span>
                </label>
                <button
                  type="button"
                  onClick={handleAutoGenerateUsername}
                  className="text-[11px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] hover:underline cursor-pointer"
                >
                  Auto-generate
                </button>
              </div>
              <div className="relative">
                <input
                  id="inst-create-username"
                  type="text"
                  required
                  placeholder="andi_pratama"
                  value={createUsername}
                  onChange={e => setCreateUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  className="tactile-debossed-input w-full pl-3.5 pr-9 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white font-mono"
                />
                <Fingerprint className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="font-bold text-[var(--theme-text-primary)] dark:text-white" htmlFor="inst-create-phone">
                Nomor Telepon / WhatsApp <span className="text-[#BA1A1A]">*</span>
              </label>
              <div className="relative">
                <input
                  id="inst-create-phone"
                  type="tel"
                  required
                  placeholder="0812-xxxx-xxxx"
                  value={createPhone}
                  onChange={e => setCreatePhone(e.target.value)}
                  className="tactile-debossed-input w-full pl-3.5 pr-9 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white font-mono"
                />
                <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="font-bold text-[var(--theme-text-primary)] dark:text-white" htmlFor="inst-create-email">
                Email (Opsional)
              </label>
              <div className="relative">
                <input
                  id="inst-create-email"
                  type="email"
                  placeholder="andi.pratama@installer.morajaws.net"
                  value={createEmail}
                  onChange={e => setCreateEmail(e.target.value)}
                  className="tactile-debossed-input w-full pl-3.5 pr-9 py-2.5 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                />
                <Mail className="w-4 h-4 text-[var(--theme-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Locked Role + Contractor + Scoped Area */}
          <div className="mj-tactile-well p-3.5 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] block mb-1">
                Role Akun (Terkunci)
              </span>
              <div className="px-3 py-2 rounded-lg bg-white/70 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                Installer / Teknisi
              </div>
            </div>

            <div>
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] block mb-1">
                Kontraktor Mitra (Terkunci)
              </span>
              <div className="px-3 py-2 rounded-lg bg-white/70 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                {leaderResolvedContractorName || 'Belum ditetapkan'}
              </div>
            </div>

            <div>
              <label className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--theme-text-muted)] dark:text-[#C5B3DF] block mb-1">
                Area Operasional <span className="text-[#BA1A1A]">*</span>
              </label>
              {leaderScopedAreas.length > 1 ? (
                <select
                  value={createArea}
                  onChange={e => setCreateArea(e.target.value)}
                  required
                  className="tactile-debossed-input w-full px-3 py-2 rounded-lg bg-[var(--theme-bg)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] font-bold text-[var(--theme-text-primary)] dark:text-white"
                >
                  {leaderScopedAreas.map(a => (
                    <option key={a.name} value={a.name}>
                      {a.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="px-3 py-2 rounded-lg bg-white/70 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] font-bold text-[var(--theme-text-primary)] dark:text-white truncate">
                  {createArea || currentUser?.area || 'Belum ditetapkan'}
                </div>
              )}
            </div>
          </div>

          {/* Initial Credential Mode */}
          <div className="mj-tactile-well p-3.5 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                Metode Aktivasi Kredensial Awal:
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="installerCredMode"
                    checked={createCredentialMode === 'token'}
                    onChange={() => setCreateCredentialMode('token')}
                    className="accent-[var(--theme-primary-deep)] dark:accent-[#58149C] cursor-pointer"
                  />
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Token Aktivasi 1x (Direkomendasikan)
                  </span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="installerCredMode"
                    checked={createCredentialMode === 'password'}
                    onChange={() => setCreateCredentialMode('password')}
                    className="accent-[var(--theme-primary-deep)] dark:accent-[#58149C] cursor-pointer"
                  />
                  <span className="font-semibold text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
                    Kata Sandi Awal Kuat
                  </span>
                </label>
              </div>
            </div>

            {createCredentialMode === 'token' ? (
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-relaxed">
                Sistem akan menerbitkan token aktivasi satu-kali berlaku 24 jam agar Installer mengatur kata sandinya sendiri saat aktivasi pertama.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                      Kata Sandi Awal <span className="text-[#BA1A1A]">*</span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                      {createPassword.length}/{MAX_PASSWORD_LENGTH}
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type={showCreatePassword ? 'text' : 'password'}
                      required
                      maxLength={MAX_PASSWORD_LENGTH}
                      value={createPassword}
                      onChange={e => setCreatePassword(e.target.value.slice(0, MAX_PASSWORD_LENGTH))}
                      placeholder={`Maks. ${MAX_PASSWORD_LENGTH} karakter`}
                      className="tactile-debossed-input w-full pl-3 pr-9 py-2 min-h-[38px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreatePassword(prev => !prev)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--theme-text-muted)] cursor-pointer"
                      tabIndex={-1}
                    >
                      {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Konfirmasi Kata Sandi <span className="text-[#BA1A1A]">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showCreateConfirmPassword ? 'text' : 'password'}
                      required
                      maxLength={MAX_PASSWORD_LENGTH}
                      value={createConfirmPassword}
                      onChange={e => setCreateConfirmPassword(e.target.value.slice(0, MAX_PASSWORD_LENGTH))}
                      placeholder="Ulangi kata sandi awal"
                      className="tactile-debossed-input w-full pl-3 pr-9 py-2 min-h-[38px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreateConfirmPassword(prev => !prev)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--theme-text-muted)] cursor-pointer"
                      tabIndex={-1}
                    >
                      {showCreateConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="h-[1px] bg-[var(--theme-border)] dark:bg-[#35105E]" />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-[var(--theme-text-primary)] dark:text-white">
                <ToggleRight className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />
                <span>Status Awal Akun:</span>
              </div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="installerInitialStatus"
                    checked={createInitialStatus === 'active'}
                    onChange={() => setCreateInitialStatus('active')}
                    className="accent-[var(--theme-primary-deep)] dark:accent-[#58149C] cursor-pointer"
                  />
                  <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">Aktif</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="installerInitialStatus"
                    checked={createInitialStatus === 'inactive'}
                    onChange={() => setCreateInitialStatus('inactive')}
                    className="accent-[var(--theme-primary-deep)] dark:accent-[#58149C] cursor-pointer"
                  />
                  <span className="font-semibold text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">Nonaktif</span>
                </label>
              </div>
            </div>
          </div>
        </form>
      </ResponsiveModal>

      {/* MODAL 2: ONE-TIME ACTIVATION TOKEN DISPLAY */}
      <ResponsiveModal
        isOpen={Boolean(activationTokenModal)}
        onClose={() => setActivationTokenModal(null)}
        title="Token Aktivasi Akun Installer (1x Pakai)"
        subtitle={
          activationTokenModal
            ? `${activationTokenModal.installerName} (@${activationTokenModal.username})`
            : undefined
        }
        size="sm"
        footer={
          <button
            type="button"
            onClick={() => setActivationTokenModal(null)}
            className="btn-3d-primary w-full px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
          >
            Selesai
          </button>
        }
      >
        {activationTokenModal && (
          <div className="space-y-3 text-xs">
            <p className="text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-relaxed">
              Bagikan token aktivasi satu-kali ini secara aman kepada Installer bersangkutan untuk membuat kata sandinya pada halaman login. Token hanya ditampilkan satu kali ini.
            </p>
            <div className="mj-tactile-well p-3.5 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between gap-2">
              <code className="font-mono font-extrabold text-sm tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] break-all">
                {activationTokenModal.token}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(activationTokenModal.token).then(() => {
                    setCopiedToken(true);
                    toast.success('Token aktivasi disalin ke clipboard.', 'Disalin');
                  });
                }}
                className="btn-3d-lilac px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedToken ? 'Tersalin' : 'Salin'}</span>
              </button>
            </div>
            <p className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#A79BC0]">
              Berlaku hingga: {new Date(activationTokenModal.expiresAt).toLocaleString('id-ID')}
            </p>
          </div>
        )}
      </ResponsiveModal>

      {/* MODAL 3: EDIT INSTALLER (LEADER IN-SCOPE; SUPERADMIN READ-ONLY IN THIS VIEW) */}
      <ResponsiveModal
        isOpen={Boolean(editingInstaller) && isLeader}
        onClose={() => {
          if (!isUpdating) setEditingInstaller(null);
        }}
        title="Edit Data Akun Installer"
        subtitle={
          editingInstaller
            ? `Memperbarui profil ${editingInstaller.name} (@${editingInstaller.username})`
            : undefined
        }
        size="md"
        footer={
          <div className="flex flex-col-reverse sm:flex-row gap-2 w-full sm:justify-end">
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => setEditingInstaller(null)}
              className="btn-3d-lilac w-full sm:w-auto px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              form="editInstallerForm"
              disabled={isUpdating}
              className="btn-3d-primary w-full sm:w-auto px-5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {isUpdating ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        }
      >
        {editingInstaller && (
          <form id="editInstallerForm" onSubmit={handleSaveEditInstaller} className="space-y-3.5 text-xs">
            {editError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 text-[#BA1A1A] shrink-0" />
                <span className="font-semibold">{editError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  Nama Lengkap <span className="text-[#BA1A1A]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  Username Login <span className="text-[#BA1A1A]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editUsername}
                  onChange={e => setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={e => setEditEmail(e.target.value)}
                  className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  No. Telepon / WhatsApp
                </label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={e => setEditPhone(e.target.value)}
                  className="tactile-debossed-input w-full px-3 py-2 min-h-[40px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  Mitra Kontraktor {isLeader && '(Terkunci Scope Leader)'}
                </label>
                {isSuperAdmin ? (
                  <SearchableContractorDropdown
                    value={editContractor}
                    onChange={setEditContractor}
                    contractors={contractors}
                    placeholder="Cari & pilih kontraktor..."
                    required
                  />
                ) : (
                  <div className="px-3 py-2.5 min-h-[40px] rounded-xl bg-white/70 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#3b1d78] font-bold text-[var(--theme-text-primary)] dark:text-white">
                    {editContractor || '-'}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                  Area Operasional
                </label>
                <SearchableAreaDropdown
                  value={editArea}
                  onChange={setEditArea}
                  areas={editAvailableAreas}
                  placeholder="Pilih area operasional..."
                />
              </div>
            </div>

            <div className="flex items-center justify-between p-3 mj-tactile-well rounded-xl border border-[var(--theme-border)] dark:border-[#35105E]">
              <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                Status Akun Aktif
              </span>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={e => setEditActive(e.target.checked)}
                  className="accent-[var(--theme-primary-deep)] dark:accent-[#58149C] w-4 h-4 cursor-pointer"
                />
                <span className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                  {editActive ? 'Aktif' : 'Nonaktif'}
                </span>
              </label>
            </div>
          </form>
        )}
      </ResponsiveModal>

      {/* MODAL 4: PASSWORD RESET & RECOVERY DISABLED IN RO GOVERNANCE VIEW (MANAGED VIA SETUPHUB USERS) */}
      <ResponsiveModal
        isOpen={false}
        onClose={() => {
          if (!isResetting && !issuingToken) setResetModalUser(null);
        }}
        title="Reset Password & Pemulihan Akun Installer"
        subtitle={
          resetModalUser
            ? `Khusus Superadmin • Target: ${resetModalUser.name} (@${resetModalUser.username})`
            : undefined
        }
        size="md"
        footer={
          <div className="flex flex-col-reverse sm:flex-row gap-2 w-full sm:justify-end">
            <button
              type="button"
              disabled={isResetting || issuingToken}
              onClick={() => setResetModalUser(null)}
              className="btn-3d-lilac w-full sm:w-auto px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="submit"
              form="resetInstallerPwdForm"
              disabled={isResetting || issuingToken}
              className="btn-3d-amber w-full sm:w-auto px-5 py-2 min-h-[40px] rounded-xl text-xs font-bold cursor-pointer"
            >
              {isResetting ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
            </button>
          </div>
        }
      >
        {resetModalUser && (
          <div className="space-y-4 text-xs">
            {resetModalError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 text-[#BA1A1A] shrink-0" />
                <span className="font-semibold">{resetModalError}</span>
              </div>
            )}

            <div className="mj-tactile-well p-3.5 rounded-xl border border-[var(--theme-border)] dark:border-[#35105E] space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                    Opsi 1: Terbitkan Token Pemulihan Sekali Pakai (24 Jam)
                  </p>
                  <p className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#C5B3DF]">
                    Mencabut seluruh sesi aktif dan mewajibkan penggantian sandi mandiri.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={issuingToken}
                  onClick={() => void handleIssueOneTimeResetToken()}
                  className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {issuingToken ? 'Menerbitkan...' : 'Terbitkan Token 1x'}
                </button>
              </div>

              {issuedResetToken && (
                <div className="p-2.5 rounded-lg bg-white dark:bg-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#5B35B1] flex items-center justify-between gap-2">
                  <code className="font-mono font-extrabold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] break-all">
                    {issuedResetToken.token}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(issuedResetToken.token);
                      toast.success('Token reset disalin.', 'Disalin');
                    }}
                    className="text-[11px] font-bold underline cursor-pointer shrink-0 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]"
                  >
                    Salin
                  </button>
                </div>
              )}
            </div>

            <form id="resetInstallerPwdForm" onSubmit={handleResetPasswordSubmit} className="space-y-3">
              <p className="font-bold text-[var(--theme-text-primary)] dark:text-white">
                Opsi 2: Atur Kata Sandi Baru Langsung
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                    Kata Sandi Baru <span className="text-[#BA1A1A]">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      maxLength={MAX_PASSWORD_LENGTH}
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value.slice(0, MAX_PASSWORD_LENGTH))}
                      className="tactile-debossed-input w-full pl-3 pr-9 py-2 min-h-[38px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(prev => !prev)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--theme-text-muted)] cursor-pointer"
                      tabIndex={-1}
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[var(--theme-text-primary)] dark:text-white mb-1">
                    Konfirmasi Kata Sandi <span className="text-[#BA1A1A]">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      maxLength={MAX_PASSWORD_LENGTH}
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value.slice(0, MAX_PASSWORD_LENGTH))}
                      className="tactile-debossed-input w-full pl-3 pr-9 py-2 min-h-[38px] rounded-xl bg-[var(--theme-bg)] dark:bg-[#160D29] text-[var(--theme-text-primary)] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(prev => !prev)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--theme-text-muted)] cursor-pointer"
                      tabIndex={-1}
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        )}
      </ResponsiveModal>
    </div>
  );
};
