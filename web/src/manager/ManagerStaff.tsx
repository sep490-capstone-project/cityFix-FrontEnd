import { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { message } from 'antd';
import { statusInfo } from '../data';
import {
  getManagerDepartments,
  getDepartmentUsers,
  fetchAllManagerTicketsComplete,
  isManagerTicketSosActive,
  ManagerDepartment,
  DepartmentStaffUser,
  ManagerTicketItem,
  ApiError,
  matchesSearch,
  getStaffDeadlineViolations,
  getStaffDeadlineViolationByStaffId,
  StaffDeadlineViolationSummary,
  formatViolationDateTime,
  formatOverdueDuration,
  getViolationCompletionDisplay,
  getSpecialties,
  getStaffDispatchProfile,
  updateStaffSpecialties,
  updateStaffAvailability,
  SpecialtyItem,
  StaffDispatchProfile,
  normalizeManagementLevel,
} from '../services';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { getVnNowYearMonth } from '../utils/datetime';
import { DeptLevelBadge } from '../components/StatusBadges';
import PageHeader, {
  PAGE_CONTAINER,
  SECTION_TITLE,
  KPI_LABEL,
  KPI_VALUE,
  STATUS_CARD_BASE,
  STATUS_CARD_INACTIVE,
  STATUS_CARD_ACTIVE,
  SosBadge,
} from '../components/PageHeader';

interface Props {
  currentUser?: {
    userId?: string;
    fullName?: string;
    email?: string;
    phoneNumber?: string;
    departmentId?: string;
  };
  onOpenTicket?: (ticketOrId: any) => void;
}

interface EnrichedStaffMember extends DepartmentStaffUser {
  departmentIds: string[];
  departmentNames: string[];
}

type WorkloadFilter = 'all' | 'available' | 'busy';
type CardFilterKey = 'departments' | 'managers' | 'all_staff' | 'available' | 'busy';

function BuildingOfficeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
    </svg>
  );
}

function UsersIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
    </svg>
  );
}

function UserShieldIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
    </svg>
  );
}

function UserBadgeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
    </svg>
  );
}

function BriefcaseIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
    </svg>
  );
}

function ArrowPathIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
    </svg>
  );
}

function MagnifyingGlassIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
    </svg>
  );
}

function ClipboardDocumentIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
    </svg>
  );
}

function CheckIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

function EnvelopeIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
    </svg>
  );
}

function PhoneIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
    </svg>
  );
}

function XMarkIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

function normStatus(s?: string): string {
  return (s || '').trim().toUpperCase();
}

function normalizeUserRole(raw?: string): 'MANAGER' | 'STAFF' {
  const r = (raw || '').trim().toUpperCase();
  return r.includes('MANAGER') ? 'MANAGER' : 'STAFF';
}

function getInitials(name?: string): string {
  const clean = (name || '').trim();
  if (!clean) return 'CB';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ManagerStaff({ currentUser, onOpenTicket }: Props) {
  const [departments, setDepartments] = useState<ManagerDepartment[]>([]);
  const [tickets, setTickets] = useState<ManagerTicketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshingDeptId, setRefreshingDeptId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'STAFF' | 'MANAGER'>('all');
  const [workloadFilter, setWorkloadFilter] = useState<WorkloadFilter>('all');
  const [viewMode, setViewMode] = useState<'by-dept' | 'all-staff'>('by-dept');
  const [selectedUser, setSelectedUser] = useState<EnrichedStaffMember | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Thống kê trễ deadline theo tháng (GET /api/v1/staff/deadline-violations & /{staffId})
  const vnNow = useMemo(() => getVnNowYearMonth(), []);
  const [violationMonth, setViolationMonth] = useState<number>(vnNow.month);
  const [violationYear, setViolationYear] = useState<number>(vnNow.year);
  const [violationsByStaffId, setViolationsByStaffId] = useState<Record<string, StaffDeadlineViolationSummary>>({});
  const [loadingViolations, setLoadingViolations] = useState<boolean>(false);

  // Chi tiết trễ deadline của nhân sự đang mở trong Modal
  const [modalMonth, setModalMonth] = useState<number>(vnNow.month);
  const [modalYear, setModalYear] = useState<number>(vnNow.year);
  const [selectedUserViolation, setSelectedUserViolation] = useState<StaffDeadlineViolationSummary | null>(null);
  const [loadingSelectedViolation, setLoadingSelectedViolation] = useState<boolean>(false);

  // V46: Chuyên môn (Specialty), trạng thái rảnh/bận (isAvailable) & Hồ sơ điều phối của Đội
  const [allSpecialties, setAllSpecialties] = useState<SpecialtyItem[]>([]);
  const [togglingAvailId, setTogglingAvailId] = useState<string | null>(null);
  const [specialtyModalStaff, setSpecialtyModalStaff] = useState<EnrichedStaffMember | null>(null);
  const [specialtyModalSelectedIds, setSpecialtyModalSelectedIds] = useState<string[]>([]);
  const [savingSpecialties, setSavingSpecialties] = useState(false);
  const [selectedDispatchProfile, setSelectedDispatchProfile] = useState<StaffDispatchProfile | null>(null);
  const [loadingDispatchProfile, setLoadingDispatchProfile] = useState(false);

  const yearOptions = useMemo(() => {
    const base = vnNow.year;
    const set = new Set<number>([base - 2, base - 1, base, base + 1, violationYear, modalYear]);
    return Array.from(set)
      .filter((y) => y >= 2000 && y <= 2100)
      .sort((a, b) => b - a);
  }, [vnNow, violationYear, modalYear]);

  const loggedInManager: DepartmentStaffUser | null = useMemo(() => {
    if (!currentUser?.userId && !currentUser?.fullName) return null;
    return {
      userId: currentUser.userId || '',
      id: currentUser.userId || '',
      email: currentUser.email || '',
      fullName: currentUser.fullName || 'Quản lý điều phối',
      phoneNumber: currentUser.phoneNumber || '',
      role: 'MANAGER',
      status: 'ACTIVE',
      departmentName: 'Quản lý điều phối',
    };
  }, [currentUser]);

  const loadDepartments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [deptData, ticketsData] = await Promise.allSettled([
        getManagerDepartments(),
        fetchAllManagerTicketsComplete(),
      ]);

      if (ticketsData.status === 'fulfilled' && Array.isArray(ticketsData.value)) {
        setTickets(ticketsData.value);
      }

      if (deptData.status === 'rejected') {
        throw deptData.reason;
      }

      const data = deptData.value;
      if (data && data.length > 0) {
        const formatted = await Promise.all(
          data.map(async (dept: any) => {
            const deptName = dept.departmentName || dept.name || 'Cơ quan chuyên môn';
            let rawStaffs: any[] = Array.isArray(dept.staffs)
              ? dept.staffs
              : Array.isArray(dept.users)
              ? dept.users
              : [];

            // Fallback gọi GET /api/v1/departments/{id}/users nếu payload chưa đính kèm danh sách nhân sự
            if (rawStaffs.length === 0 && dept.departmentId) {
              try {
                const fetchedUsers = await getDepartmentUsers(dept.departmentId);
                if (Array.isArray(fetchedUsers) && fetchedUsers.length > 0) {
                  rawStaffs = fetchedUsers;
                }
              } catch {
                // Bỏ qua lỗi phụ
              }
            }

            const mappedUsers: DepartmentStaffUser[] = rawStaffs
              .filter((u: any) => !String(u?.roleName || u?.role || '').toUpperCase().includes('ADMIN'))
              .map((u: any) => ({
                userId: u.userId || u.id || '',
                id: u.userId || u.id || '',
                email: u.email || '',
                fullName: u.fullName || u.name || 'Cán bộ kỹ thuật',
                phoneNumber: u.phoneNumber || u.phone || '',
                role: normalizeUserRole(u.roleName || u.role || 'STAFF'),
                status: u.status || 'ACTIVE',
                departmentId: dept.departmentId,
                departmentName: deptName,
                province: u.province,
                ward: u.ward,
                address: u.address,
                isAvailable: u.isAvailable,
                completedTasksCount: u.completedTasksCount,
                specialties: Array.isArray(u.specialties) ? u.specialties : undefined,
                lastLoginLatitude: u.lastLoginLatitude,
                lastLoginLongitude: u.lastLoginLongitude,
              }));

            const deptUsers: DepartmentStaffUser[] = [];
            if (loggedInManager) {
              deptUsers.push({
                ...loggedInManager,
                departmentId: dept.departmentId,
                departmentName: deptName,
              });
            }

            mappedUsers.forEach((st) => {
              const isSameAsLoggedIn =
                loggedInManager &&
                ((st.userId && loggedInManager.userId && st.userId === loggedInManager.userId) ||
                  (st.email &&
                    loggedInManager.email &&
                    st.email.toLowerCase() === loggedInManager.email.toLowerCase()));
              if (!isSameAsLoggedIn) {
                deptUsers.push(st);
              }
            });

            return {
              ...dept,
              name: deptName,
              departmentName: deptName,
              users: deptUsers,
            };
          })
        );
        setDepartments(formatted);
      } else {
        setDepartments([]);
      }
    } catch (err: any) {
      console.warn('Lỗi khi tải danh sách cơ quan và cán bộ kỹ thuật:', err);
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Không thể kết nối đến máy chủ để tải danh sách cơ quan và nhân sự.';
      setError(msg);
      setDepartments([]);
    } finally {
      setLoading(false);
    }
  }, [loggedInManager]);

  async function refreshDepartmentUsers(deptId: string) {
    setRefreshingDeptId(deptId);
    try {
      await loadDepartments();
    } finally {
      setRefreshingDeptId(null);
    }
  }

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  useEffect(() => {
    getSpecialties(true)
      .then((list) => setAllSpecialties(Array.isArray(list) ? list : []))
      .catch((err) => console.warn('Lỗi tải danh mục chuyên môn:', err));
  }, []);

  const syncStaffFieldsLocally = useCallback(
    (
      staffId: string,
      patch: Partial<
        Pick<
          DepartmentStaffUser,
          'isAvailable' | 'specialties' | 'completedTasksCount' | 'lastLoginLatitude' | 'lastLoginLongitude'
        >
      >,
    ) => {
      setDepartments((prev) =>
        prev.map((dept) => ({
          ...dept,
          users: (dept.users || []).map((u) =>
            u.userId === staffId ? { ...u, ...patch } : u,
          ),
        })),
      );
      setSelectedUser((prev) =>
        prev && prev.userId === staffId ? { ...prev, ...patch } : prev,
      );
      setSelectedDispatchProfile((prev) =>
        prev && prev.staffId === staffId
          ? {
              ...prev,
              ...(patch.isAvailable !== undefined ? { isAvailable: patch.isAvailable } : {}),
              ...(patch.specialties !== undefined ? { specialties: patch.specialties as any } : {}),
              ...(patch.completedTasksCount !== undefined
                ? { completedTasksCount: patch.completedTasksCount }
                : {}),
              ...(patch.lastLoginLatitude !== undefined
                ? { lastLoginLatitude: patch.lastLoginLatitude }
                : {}),
              ...(patch.lastLoginLongitude !== undefined
                ? { lastLoginLongitude: patch.lastLoginLongitude }
                : {}),
            }
          : prev,
      );
    },
    [],
  );

  const handleToggleStaffAvailability = useCallback(
    async (staff: { userId?: string; fullName?: string; isAvailable?: boolean }) => {
      const sid = staff.userId;
      if (!sid) return;
      const nextVal = staff.isAvailable === false ? true : false;
      setTogglingAvailId(sid);
      try {
        const res = await updateStaffAvailability(sid, nextVal);
        syncStaffFieldsLocally(sid, {
          isAvailable: res.isAvailable ?? nextVal,
          ...(res.completedTasksCount !== undefined
            ? { completedTasksCount: res.completedTasksCount }
            : {}),
        });
        message.success(
          `${staff.fullName || 'Đội'} đã chuyển sang trạng thái ${
            (res.isAvailable ?? nextVal) ? 'Đang rảnh (Sẵn sàng)' : 'Đang bận'
          }.`,
        );
      } catch (err: any) {
        message.error(
          err instanceof ApiError
            ? err.message
            : 'Không thể cập nhật trạng thái rảnh/bận của Đội.',
        );
      } finally {
        setTogglingAvailId(null);
      }
    },
    [syncStaffFieldsLocally],
  );

  const openSpecialtyModal = useCallback(
    (staff: EnrichedStaffMember) => {
      const currentIds = (staff.specialties || [])
        .map((s) => s.specialtyId)
        .filter(Boolean);
      setSpecialtyModalStaff(staff);
      setSpecialtyModalSelectedIds(currentIds);
      if (allSpecialties.length === 0) {
        getSpecialties(true)
          .then((list) => setAllSpecialties(Array.isArray(list) ? list : []))
          .catch(() => {});
      }
    },
    [allSpecialties.length],
  );

  const handleSaveStaffSpecialties = useCallback(async () => {
    if (!specialtyModalStaff?.userId) return;
    setSavingSpecialties(true);
    try {
      const res = await updateStaffSpecialties(
        specialtyModalStaff.userId,
        specialtyModalSelectedIds,
      );
      const nextSpecs =
        Array.isArray(res.specialties) && res.specialties.length >= 0
          ? res.specialties
          : specialtyModalSelectedIds
              .map((id) => allSpecialties.find((sp) => sp.specialtyId === id))
              .filter(Boolean)
              .map((sp) => ({
                specialtyId: sp!.specialtyId,
                name: sp!.name,
                description: sp!.description,
                isActive: sp!.isActive,
              }));
      syncStaffFieldsLocally(specialtyModalStaff.userId, {
        specialties: nextSpecs,
      });
      message.success(
        specialtyModalSelectedIds.length > 0
          ? `Đã cập nhật ${specialtyModalSelectedIds.length} chuyên môn cho ${specialtyModalStaff.fullName}.`
          : `Đã gỡ toàn bộ chuyên môn của ${specialtyModalStaff.fullName}.`,
      );
      setSpecialtyModalStaff(null);
    } catch (err: any) {
      message.error(
        err instanceof ApiError
          ? err.message
          : 'Không thể cập nhật chuyên môn của Đội.',
      );
    } finally {
      setSavingSpecialties(false);
    }
  }, [specialtyModalStaff, specialtyModalSelectedIds, allSpecialties, syncStaffFieldsLocally]);

  const loadViolationsList = useCallback(async () => {
    setLoadingViolations(true);
    try {
      const list = await getStaffDeadlineViolations({
        departmentId: selectedDeptId !== 'all' ? selectedDeptId : undefined,
        month: violationMonth,
        year: violationYear,
      });
      const map: Record<string, StaffDeadlineViolationSummary> = {};
      list.forEach((item) => {
        if (item.staffId) map[item.staffId] = item;
        if (item.staffEmail) map[item.staffEmail.toLowerCase()] = item;
      });
      setViolationsByStaffId(map);
    } catch (err) {
      console.warn('Lỗi tải thống kê trễ deadline nhân viên:', err);
    } finally {
      setLoadingViolations(false);
    }
  }, [selectedDeptId, violationMonth, violationYear]);

  useEffect(() => {
    loadViolationsList();
  }, [loadViolationsList]);

  const getStaffViolationSummary = useCallback(
    (staff: { userId?: string; email?: string }): StaffDeadlineViolationSummary | undefined => {
      if (staff.userId && violationsByStaffId[staff.userId]) {
        return violationsByStaffId[staff.userId];
      }
      if (staff.email && violationsByStaffId[staff.email.toLowerCase()]) {
        return violationsByStaffId[staff.email.toLowerCase()];
      }
      return undefined;
    },
    [violationsByStaffId]
  );

  useEffect(() => {
    if (selectedUser) {
      setModalMonth(violationMonth);
      setModalYear(violationYear);
    } else {
      setSelectedUserViolation(null);
    }
  }, [selectedUser, violationMonth, violationYear]);

  useEffect(() => {
    if (!selectedUser || selectedUser.role === 'MANAGER' || !selectedUser.userId) {
      setSelectedDispatchProfile(null);
      return;
    }
    let active = true;
    setLoadingDispatchProfile(true);
    getStaffDispatchProfile(selectedUser.userId)
      .then((profile) => {
        if (!active) return;
        setSelectedDispatchProfile(profile);
        syncStaffFieldsLocally(selectedUser.userId!, {
          isAvailable: profile.isAvailable,
          completedTasksCount: profile.completedTasksCount,
          specialties: profile.specialties,
          lastLoginLatitude: profile.lastLoginLatitude,
          lastLoginLongitude: profile.lastLoginLongitude,
        });
      })
      .catch((err) => {
        console.warn('Lỗi tải hồ sơ điều phối của Đội:', err);
        if (active) setSelectedDispatchProfile(null);
      })
      .finally(() => {
        if (active) setLoadingDispatchProfile(false);
      });
    return () => {
      active = false;
    };
  }, [selectedUser?.userId, selectedUser?.role, syncStaffFieldsLocally]);

  useEffect(() => {
    if (!selectedUser || selectedUser.role === 'MANAGER' || !selectedUser.userId) {
      setSelectedUserViolation(null);
      return;
    }
    let active = true;
    setLoadingSelectedViolation(true);
    getStaffDeadlineViolationByStaffId(selectedUser.userId, {
      month: modalMonth,
      year: modalYear,
    })
      .then((res) => {
        if (active) setSelectedUserViolation(res);
      })
      .catch((err) => {
        console.warn('Lỗi tải chi tiết trễ deadline của nhân viên:', err);
        if (active) setSelectedUserViolation(null);
      })
      .finally(() => {
        if (active) setLoadingSelectedViolation(false);
      });
    return () => {
      active = false;
    };
  }, [selectedUser, modalMonth, modalYear]);

  // Tính chính xác khối lượng hồ sơ đang xử lý và đã hoàn tất cho từng cán bộ (tránh đếm trùng hoặc đếm nhầm bước COMPLETED là đang làm)
  const staffWorkload = useMemo(() => {
    const activeTicketsByUser = new Map<string, Map<string, ManagerTicketItem>>();
    const doneTicketsByUser = new Map<string, Set<string>>();

    const addActive = (uid: string | undefined, ticket: ManagerTicketItem) => {
      if (!uid) return;
      const tid = ticket.id || ticket.ticketId || '';
      if (!tid) return;
      if (!activeTicketsByUser.has(uid)) activeTicketsByUser.set(uid, new Map());
      activeTicketsByUser.get(uid)!.set(tid, ticket);
    };

    const addDone = (uid: string | undefined, ticket: ManagerTicketItem) => {
      if (!uid) return;
      const tid = ticket.id || ticket.ticketId || '';
      if (!tid) return;
      if (!doneTicketsByUser.has(uid)) doneTicketsByUser.set(uid, new Set());
      doneTicketsByUser.get(uid)!.add(tid);
    };

    tickets.forEach((t) => {
      const tStatus = normStatus(t.status);
      if (tStatus === 'REJECTED' || tStatus === 'CANCELLED') return;

      const hasSteps = Array.isArray(t.steps) && t.steps.length > 0;

      if (tStatus === 'COMPLETED' || tStatus === 'RESOLVED') {
        if (t.assigneeId) addDone(t.assigneeId, t);
        if (hasSteps) {
          t.steps!.forEach((s) => {
            if (s.assigneeId && normStatus(s.status) !== 'CANCELLED') {
              addDone(s.assigneeId, t);
            }
          });
        }
        return;
      }

      // Chỉ tính hồ sơ ĐÃ ĐƯỢC PHÂN CÔNG / ĐANG XỬ LÝ (OPEN / ASSIGNED / IN_PROGRESS), không tính INITIATED chưa điều phối
      if (!['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(tStatus)) return;

      if (hasSteps) {
        t.steps!.forEach((s) => {
          if (!s.assigneeId) return;
          const sStatus = normStatus(s.status);
          if (sStatus === 'RESOLVED' || sStatus === 'COMPLETED') {
            addDone(s.assigneeId, t);
          } else if (sStatus !== 'CANCELLED') {
            addActive(s.assigneeId, t);
          }
        });
      } else if (t.assigneeId) {
        addActive(t.assigneeId, t);
      }
    });

    return { activeTicketsByUser, doneTicketsByUser };
  }, [tickets]);

  const getActiveTicketsForUser = useCallback(
    (userId?: string): ManagerTicketItem[] => {
      if (!userId) return [];
      const map = staffWorkload.activeTicketsByUser.get(userId);
      return map ? Array.from(map.values()) : [];
    },
    [staffWorkload]
  );

  const getActiveTaskCount = useCallback(
    (userId?: string): number => {
      if (!userId) return 0;
      return staffWorkload.activeTicketsByUser.get(userId)?.size || 0;
    },
    [staffWorkload]
  );

  const getCompletedTaskCount = useCallback(
    (userId?: string): number => {
      if (!userId) return 0;
      return staffWorkload.doneTicketsByUser.get(userId)?.size || 0;
    },
    [staffWorkload]
  );

  // Tổng hợp nhân sự duy nhất (bảo toàn đầy đủ danh sách cơ quan nếu 1 người thuộc nhiều cơ quan)
  const { allManagers, allFieldStaff, allStaff } = useMemo(() => {
    const fullMap = new Map<string, EnrichedStaffMember>();

    departments.forEach((dept) => {
      (dept.users || []).forEach((u) => {
        const key = (u.userId || u.email || '').trim();
        if (!key) return;
        const normalizedRole = normalizeUserRole(u.role);
        const existing = fullMap.get(key);

        if (!existing) {
          fullMap.set(key, {
            ...u,
            role: normalizedRole,
            departmentId: dept.departmentId,
            departmentName: dept.name,
            departmentIds: dept.departmentId ? [dept.departmentId] : [],
            departmentNames: dept.name ? [dept.name] : [],
          });
        } else {
          if (dept.departmentId && !existing.departmentIds.includes(dept.departmentId)) {
            existing.departmentIds.push(dept.departmentId);
          }
          if (dept.name && !existing.departmentNames.includes(dept.name)) {
            existing.departmentNames.push(dept.name);
          }
        }
      });
    });

    const list = Array.from(fullMap.values());
    return {
      allManagers: list.filter((u) => u.role === 'MANAGER'),
      allFieldStaff: list.filter((u) => u.role === 'STAFF'),
      allStaff: list,
    };
  }, [departments]);

  const availableStaffCount = useMemo(
    () => allFieldStaff.filter((s) => getActiveTaskCount(s.userId) === 0).length,
    [allFieldStaff, getActiveTaskCount]
  );

  const busyStaffCount = useMemo(
    () => allFieldStaff.filter((s) => getActiveTaskCount(s.userId) > 0).length,
    [allFieldStaff, getActiveTaskCount]
  );

  // Tổng số hồ sơ mở duy nhất đang được các cán bộ kỹ thuật trực tiếp đảm nhận (khớp 100% với busyStaffCount)
  const assignedActiveTicketCount = useMemo(() => {
    const activeTicketIds = new Set<string>();
    allFieldStaff.forEach((s) => {
      getActiveTicketsForUser(s.userId).forEach((t) => {
        const tid = t.id || t.ticketId || '';
        if (tid) activeTicketIds.add(tid);
      });
    });
    return activeTicketIds.size;
  }, [allFieldStaff, getActiveTicketsForUser]);

  // Xác định thẻ KPI nào đang được chọn để đồng bộ 100% với danh sách bên dưới
  const activeCard: CardFilterKey | null = useMemo(() => {
    if (roleFilter === 'MANAGER') return 'managers';
    if (roleFilter === 'STAFF' && workloadFilter === 'available') return 'available';
    if (roleFilter === 'STAFF' && workloadFilter === 'busy') return 'busy';
    if (roleFilter === 'STAFF' && workloadFilter === 'all') return 'all_staff';
    if (roleFilter === 'all' && workloadFilter === 'all' && selectedDeptId === 'all') {
      return 'departments';
    }
    return null;
  }, [selectedDeptId, roleFilter, workloadFilter]);

  function handleSelectCard(card: CardFilterKey) {
    if (card === 'departments') {
      setSelectedDeptId('all');
      setRoleFilter('all');
      setWorkloadFilter('all');
      setViewMode('by-dept');
      return;
    }

    if (card === 'managers') {
      if (activeCard === 'managers') {
        setRoleFilter('all');
        setWorkloadFilter('all');
      } else {
        setRoleFilter('MANAGER');
        setWorkloadFilter('all');
      }
      return;
    }

    if (card === 'all_staff') {
      if (activeCard === 'all_staff') {
        setRoleFilter('all');
        setWorkloadFilter('all');
      } else {
        setRoleFilter('STAFF');
        setWorkloadFilter('all');
      }
      return;
    }

    if (card === 'available') {
      if (activeCard === 'available') {
        setRoleFilter('all');
        setWorkloadFilter('all');
      } else {
        setRoleFilter('STAFF');
        setWorkloadFilter('available');
      }
      return;
    }

    if (card === 'busy') {
      if (activeCard === 'busy') {
        setRoleFilter('all');
        setWorkloadFilter('all');
      } else {
        setRoleFilter('STAFF');
        setWorkloadFilter('busy');
      }
    }
  }

  function handleResetAllFilters() {
    setSearch('');
    setSelectedDeptId('all');
    setRoleFilter('all');
    setWorkloadFilter('all');
  }

  const hasActiveFilter =
    Boolean(search.trim()) ||
    selectedDeptId !== 'all' ||
    roleFilter !== 'all' ||
    workloadFilter !== 'all';

  // Kiểm tra 1 nhân sự có khớp với bộ lọc hiện tại hay không (dùng chung cho cả chế độ Theo cơ quan & Bảng nhân sự)
  const matchesUserFilter = useCallback(
    (u: DepartmentStaffUser, deptContextName?: string, deptContextId?: string): boolean => {
      const uRole = normalizeUserRole(u.role);
      if (roleFilter !== 'all' && uRole !== roleFilter) return false;

      if (workloadFilter !== 'all') {
        // Các thẻ Sẵn sàng / Đang xử lý chỉ tính trên Cán bộ kỹ thuật hiện trường
        if (uRole !== 'STAFF') return false;
        const activeCount = getActiveTaskCount(u.userId);
        if (workloadFilter === 'available' && activeCount > 0) return false;
        if (workloadFilter === 'busy' && activeCount === 0) return false;
      }

      if (search.trim()) {
        const q = search.trim();
        const enriched = u as EnrichedStaffMember;
        const deptNameStr = deptContextName || (enriched.departmentNames ? enriched.departmentNames.join(' ') : u.departmentName);
        const deptIdStr = deptContextId || u.departmentId;
        return (
          matchesSearch(u.fullName, q) ||
          matchesSearch(u.email, q) ||
          matchesSearch(u.phoneNumber, q) ||
          matchesSearch(u.userId, q) ||
          matchesSearch(deptNameStr, q) ||
          matchesSearch(deptIdStr, q)
        );
      }

      return true;
    },
    [roleFilter, workloadFilter, search, getActiveTaskCount]
  );

  // Dữ liệu hiển thị cho chế độ "Theo cơ quan" — đảm bảo lọc chính xác theo từng thẻ
  const visibleDepartmentsWithMembers = useMemo(() => {
    const isFilteringByPerson =
      roleFilter !== 'all' || workloadFilter !== 'all' || Boolean(search.trim());

    return departments
      .filter((d) => selectedDeptId === 'all' || d.departmentId === selectedDeptId)
      .map((dept) => {
        const users = dept.users || [];
        const rawManagers = users
          .filter((u) => normalizeUserRole(u.role) === 'MANAGER')
          .map(
            (u) =>
              ({
                ...u,
                role: 'MANAGER',
                departmentId: dept.departmentId,
                departmentName: dept.name,
                departmentIds: [dept.departmentId],
                departmentNames: [dept.name],
              }) as EnrichedStaffMember
          );

        if (rawManagers.length === 0 && loggedInManager) {
          rawManagers.push({
            ...loggedInManager,
            role: 'MANAGER',
            departmentId: dept.departmentId,
            departmentName: dept.name,
            departmentIds: [dept.departmentId],
            departmentNames: [dept.name],
          });
        }

        const manager = rawManagers[0] || null;

        const rawFieldStaff = users
          .filter((u) => normalizeUserRole(u.role) === 'STAFF')
          .map(
            (u) =>
              ({
                ...u,
                role: 'STAFF',
                departmentId: dept.departmentId,
                departmentName: dept.name,
                departmentIds: [dept.departmentId],
                departmentNames: [dept.name],
              }) as EnrichedStaffMember
          );

        const allDeptPersonnel: EnrichedStaffMember[] = [...rawManagers, ...rawFieldStaff];
        const matchedMembers: EnrichedStaffMember[] = [];

        if (roleFilter === 'MANAGER') {
          rawManagers.forEach((m) => {
            if (matchesUserFilter(m, dept.name, dept.departmentId)) {
              matchedMembers.push(m);
            }
          });
        } else if (roleFilter === 'STAFF') {
          rawFieldStaff.forEach((st) => {
            if (matchesUserFilter(st, dept.name, dept.departmentId)) {
              matchedMembers.push(st);
            }
          });
        } else {
          allDeptPersonnel.forEach((person) => {
            if (matchesUserFilter(person, dept.name, dept.departmentId)) {
              matchedMembers.push(person);
            }
          });
        }

        const deptMetaMatchesSearch =
          Boolean(search.trim()) &&
          roleFilter === 'all' &&
          workloadFilter === 'all' &&
          (matchesSearch(dept.name, search.trim()) ||
            matchesSearch(dept.departmentId, search.trim()) ||
            matchesSearch(dept.contactEmail, search.trim()) ||
            matchesSearch(dept.phoneNumber, search.trim()));

        return {
          dept,
          manager,
          totalManagerCount: rawManagers.length,
          totalFieldStaffCount: rawFieldStaff.length,
          members: deptMetaMatchesSearch && matchedMembers.length === 0 ? allDeptPersonnel : matchedMembers,
          shouldRender: !isFilteringByPerson || matchedMembers.length > 0 || deptMetaMatchesSearch,
        };
      })
      .filter((item) => item.shouldRender);
  }, [departments, selectedDeptId, roleFilter, workloadFilter, search, loggedInManager, matchesUserFilter]);

  // Dữ liệu hiển thị cho chế độ "Danh sách nhân sự" — khớp 100% số lượng trên thẻ KPI
  const filteredStaffList = useMemo(() => {
    return allStaff.filter((u) => {
      if (selectedDeptId !== 'all' && !u.departmentIds.includes(selectedDeptId)) {
        return false;
      }
      return matchesUserFilter(u);
    });
  }, [allStaff, selectedDeptId, matchesUserFilter]);

  function copyToClipboard(text: string, key: string) {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    message.success('Đã sao chép mã nhân sự!');
    setTimeout(() => setCopiedKey(null), 1800);
  }

  const handleExportCsv = () => {
    downloadCsvFile(
      'CityFix_Danh_Sach_Can_Bo_Co_Quan',
      [
        'Họ và tên',
        'Vai trò',
        'Cơ quan phụ trách',
        'Email công vụ',
        'Số điện thoại',
        'Hồ sơ đang xử lý',
        'Hồ sơ đã hoàn thành',
        'Trạng thái',
        'Mã nhân sự',
      ],
      filteredStaffList.map((u) => [
        u.fullName || 'Cán bộ kỹ thuật',
        u.role === 'MANAGER' ? 'Quản lý điều phối' : 'Cán bộ kỹ thuật',
        u.departmentNames.join('; ') || u.departmentName || '—',
        u.email || '—',
        u.phoneNumber || '—',
        getActiveTaskCount(u.userId),
        getCompletedTaskCount(u.userId),
        u.status === 'ACTIVE' ? 'Đang hoạt động' : u.status || 'Đang hoạt động',
        u.userId || '—',
      ])
    );
    message.success(`Đã xuất ${filteredStaffList.length} nhân sự ra tệp CSV!`);
  };

  const handleExportExcel = () => {
    downloadExcelReport(
      'CityFix_Bao_Cao_Can_Bo_Co_Quan',
      'Báo cáo đội ngũ cán bộ kỹ thuật & cơ quan phụ trách',
      `Quản lý điều phối: ${currentUser?.fullName || 'Quản lý điều phối'} • Tổng số: ${allFieldStaff.length} cán bộ kỹ thuật (${departments.length} cơ quan)`,
      [
        {
          heading: '1. Tổng quan cơ cấu nhân sự đơn vị',
          headers: ['Chỉ tiêu', 'Số lượng', 'Ghi chú'],
          rows: [
            ['Tổng số cơ quan phụ trách', departments.length, 'Đơn vị chuyên môn thuộc phạm vi quản lý'],
            ['Quản lý điều phối', allManagers.length, 'Phụ trách xét duyệt, phân công & nghiệm thu'],
            ['Tổng cán bộ kỹ thuật', allFieldStaff.length, 'Trực tiếp khảo sát & khắc phục sự cố'],
            ['Cán bộ kỹ thuật sẵn sàng nhận việc', availableStaffCount, 'Hiện không có hồ sơ đang mở'],
            ['Cán bộ kỹ thuật đang xử lý hiện trường', busyStaffCount, 'Đang thực hiện bước xử lý sự cố'],
          ],
        },
        {
          heading: '2. Danh sách chi tiết nhân sự theo bộ lọc hiện tại',
          headers: [
            'Họ và tên',
            'Vai trò',
            'Cơ quan phụ trách',
            'Email công vụ',
            'Số điện thoại',
            'Đang xử lý',
            'Đã hoàn thành',
            'Mã nhân sự',
          ],
          rows: filteredStaffList.map((u) => [
            u.fullName || 'Cán bộ kỹ thuật',
            u.role === 'MANAGER' ? 'Quản lý điều phối' : 'Cán bộ kỹ thuật',
            u.departmentNames.join('; ') || u.departmentName || '—',
            u.email || '—',
            u.phoneNumber || '—',
            getActiveTaskCount(u.userId),
            getCompletedTaskCount(u.userId),
            u.userId || '—',
          ]),
        },
      ]
    );
    message.success('Đã xuất báo cáo cán bộ kỹ thuật & cơ quan (.xls) thành công!');
  };

  return (
    <div className={PAGE_CONTAINER}>
      {/* =========================================================================
          1. PAGE HEADER (ĐỒNG BỘ TÔNG CAM CHỦ ĐẠO)
         ========================================================================= */}
      <PageHeader
        title="Cán bộ kỹ thuật & cơ quan"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200 inline-flex items-center gap-1.5">
            <BuildingOfficeIcon className="w-3.5 h-3.5 text-orange-600" />
            {departments.length} cơ quan · {allFieldStaff.length} cán bộ kỹ thuật
          </span>
        }
        subtitle="Quản lý danh bạ cán bộ kỹ thuật, theo dõi khối lượng hồ sơ thực tế và điều phối nhân sự theo cơ quan"
        actions={
          <>
            {/* Chuyển chế độ hiển thị */}
            <div className="inline-flex bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setViewMode('by-dept')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                  viewMode === 'by-dept'
                    ? 'bg-white text-orange-600 shadow-2xs font-bold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <BuildingOfficeIcon className="w-3.5 h-3.5" />
                <span>Theo cơ quan</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all-staff')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                  viewMode === 'all-staff'
                    ? 'bg-white text-orange-600 shadow-2xs font-bold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <UsersIcon className="w-3.5 h-3.5" />
                <span>Danh sách nhân sự ({filteredStaffList.length})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={loadDepartments}
              disabled={loading}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowPathIcon className={`w-3.5 h-3.5 text-slate-500 ${loading ? 'animate-spin text-orange-500' : ''}`} />
              <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Xuất CSV
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="h-9 px-3.5 text-[12px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors shadow-2xs cursor-pointer"
            >
              Xuất báo cáo (.xls)
            </button>
          </>
        }
      />

      {/* Thông báo lỗi nếu có */}
      {error && (
        <div className="p-4 rounded-2xl bg-red-50/80 border border-red-200 text-red-900 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-red-500" />
            <div>
              <span className="font-bold">Lỗi đồng bộ dữ liệu:</span> {error}
            </div>
          </div>
          <button
            type="button"
            onClick={loadDepartments}
            className="px-3 py-1 bg-white hover:bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs font-bold cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* =========================================================================
          2. 5 THẺ LỌC TRÊN CÙNG 1 HÀNG NGANG — LIÊN KẾT TOÁN HỌC 100%, SCALE TINH GỌN
         ========================================================================= */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {(
          [
            {
              key: 'departments' as CardFilterKey,
              label: 'Cơ quan phụ trách',
              val: departments.length,
              unit: 'cơ quan',
              sub: `${allStaff.length} nhân sự (${allManagers.length} quản lý • ${allFieldStaff.length} cán bộ)`,
            },
            {
              key: 'managers' as CardFilterKey,
              label: 'Quản lý điều phối',
              val: allManagers.length,
              unit: 'quản lý',
              sub: 'Xét duyệt & nghiệm thu',
            },
            {
              key: 'all_staff' as CardFilterKey,
              label: 'Tổng cán bộ kỹ thuật',
              val: allFieldStaff.length,
              unit: 'cán bộ',
              sub: `${availableStaffCount} sẵn sàng • ${busyStaffCount} đang làm`,
            },
            {
              key: 'available' as CardFilterKey,
              label: 'Sẵn sàng nhận việc',
              val: availableStaffCount,
              unit: 'cán bộ',
              sub: 'Chưa có hồ sơ mở',
            },
            {
              key: 'busy' as CardFilterKey,
              label: 'Đang xử lý hiện trường',
              val: busyStaffCount,
              unit: 'cán bộ',
              sub:
                busyStaffCount > 0
                  ? `Phụ trách ${assignedActiveTicketCount} hồ sơ mở`
                  : 'Chưa có cán bộ bận việc',
            },
          ] as const
        ).map((card) => {
          const isSelected = activeCard === card.key;
          return (
            <button
              key={card.key}
              type="button"
              title={`${card.label}: ${card.val} ${card.unit} (${card.sub})`}
              onClick={() => handleSelectCard(card.key)}
              className={`${STATUS_CARD_BASE} ${
                isSelected ? STATUS_CARD_ACTIVE : STATUS_CARD_INACTIVE
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 w-full">
                <span className={`${KPI_LABEL} truncate`}>{card.label}</span>
                <span
                  className={`w-2 h-2 rounded-full flex-shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-orange-600 ring-2 ring-orange-500/25'
                      : 'bg-slate-300 group-hover:bg-orange-500'
                  }`}
                />
              </div>

              <div className="my-1.5 flex items-baseline gap-1">
                <span
                  className={`${KPI_VALUE} transition-colors ${
                    isSelected
                      ? 'text-orange-600'
                      : 'text-slate-900 group-hover:text-orange-600'
                  }`}
                >
                  {loading ? '...' : card.val}
                </span>
                <span className="text-[10.5px] text-slate-400">{card.unit}</span>
              </div>

              <div
                className={`text-[10px] leading-3.5 pt-1.5 border-t border-slate-100 truncate w-full ${
                  isSelected ? 'text-orange-700 font-medium' : 'text-slate-400'
                }`}
              >
                {card.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* =========================================================================
          3. THANH TÌM KIẾM & LỌC CƠ QUAN (ĐÃ XÓA DROPDOWN VAI TRÒ & TRẠNG THÁI TRÙNG LẶP)
         ========================================================================= */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
        <div className="flex flex-col lg:flex-row items-center gap-3">
          {/* Ô tìm kiếm */}
          <div className="relative flex-1 w-full">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <MagnifyingGlassIcon className="w-4 h-4" />
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo họ tên nhân sự, email, số điện thoại, cơ quan hoặc mã ID..."
              className="w-full h-9 pl-9 pr-9 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-900 placeholder:text-slate-400 outline-none focus:border-orange-500 focus:bg-white transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Xóa tìm kiếm"
              >
                <XMarkIcon className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Lọc theo Cơ quan */}
          <div className="w-full lg:w-64 flex-shrink-0">
            <select
              value={selectedDeptId}
              onChange={(e) => setSelectedDeptId(e.target.value)}
              className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 outline-none focus:border-orange-500 focus:bg-white transition-colors cursor-pointer"
            >
              <option value="all">Tất cả cơ quan ({departments.length})</option>
              {departments.map((d) => (
                <option key={d.departmentId} value={d.departmentId}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {/* Bộ lọc Tháng/Năm thống kê trễ deadline */}
          <div className="flex items-center gap-1.5 flex-shrink-0 w-full lg:w-auto">
            <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
              Trễ hạn:
            </span>
            <select
              value={violationMonth}
              onChange={(e) => setViolationMonth(Number(e.target.value))}
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 outline-none focus:border-orange-500 focus:bg-white transition-colors cursor-pointer"
              title="Tháng thống kê trễ deadline"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  Tháng {m}
                </option>
              ))}
            </select>
            <select
              value={violationYear}
              onChange={(e) => setViolationYear(Number(e.target.value))}
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 outline-none focus:border-orange-500 focus:bg-white transition-colors cursor-pointer"
              title="Năm thống kê trễ deadline"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="h-9 px-3 rounded-xl text-[12px] font-semibold text-orange-600 hover:bg-orange-50 border border-orange-200 transition-colors cursor-pointer flex-shrink-0 whitespace-nowrap"
            >
              ✕ Đặt lại
            </button>
          )}
        </div>

        {/* Hàng nút chọn nhanh cơ quan (nếu Manager phụ trách từ 2 cơ quan trở lên) + Tóm tắt kết quả */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
          {departments.length > 1 ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedDeptId('all')}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  selectedDeptId === 'all'
                    ? 'bg-orange-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                Tất cả ({departments.length})
              </button>
              {departments.map((d) => (
                <button
                  key={d.departmentId}
                  type="button"
                  onClick={() =>
                    setSelectedDeptId(selectedDeptId === d.departmentId ? 'all' : d.departmentId)
                  }
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer truncate max-w-[220px] ${
                    selectedDeptId === d.departmentId
                      ? 'bg-orange-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {d.name}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-slate-500">
              Cơ quan trực thuộc:{' '}
              <strong className="text-slate-800">{departments[0]?.name || '—'}</strong>
            </span>
          )}

          <span className="text-slate-500 flex-shrink-0">
            Kết quả lọc:{' '}
            <strong className="text-orange-600">{filteredStaffList.length}</strong> nhân sự ·{' '}
            <strong className="text-slate-800">{visibleDepartmentsWithMembers.length}</strong> cơ quan
          </span>
        </div>
      </div>

      {/* =========================================================================
          4. NỘI DUNG CHÍNH
         ========================================================================= */}
      {loading ? (
        <div className="py-20 text-center bg-white border border-slate-200 rounded-2xl shadow-xs">
          <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-[13px] font-bold text-slate-700">Đang đồng bộ danh sách cơ quan và cán bộ kỹ thuật...</p>
          <p className="text-[12px] text-slate-400 mt-0.5">Vui lòng đợi trong giây lát</p>
        </div>
      ) : departments.length === 0 ? (
        <div className="py-16 text-center bg-white border border-slate-200 rounded-2xl shadow-xs space-y-3">
          <div className="w-12 h-12 bg-orange-50 text-orange-600 rounded-2xl flex items-center justify-center mx-auto">
            <BuildingOfficeIcon className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-[15px] font-bold text-slate-800">Chưa có cơ quan phụ trách</h3>
            <p className="text-[12px] text-slate-400 mt-0.5 max-w-sm mx-auto">
              Tài khoản của bạn hiện chưa được phân quyền phụ trách cơ quan chuyên môn nào trên hệ thống.
            </p>
          </div>
          <button
            type="button"
            onClick={loadDepartments}
            className="h-9 px-4 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-[12px] font-semibold transition-colors cursor-pointer"
          >
            Tải lại dữ liệu
          </button>
        </div>
      ) : viewMode === 'by-dept' ? (
        /* -----------------------------------------------------------------------
           CHẾ ĐỘ 1: HIỂN THỊ THEO CƠ QUAN (TÔNG CAM - SLATE TINH GỌN)
           ----------------------------------------------------------------------- */
        <div className="space-y-5">
          {visibleDepartmentsWithMembers.length === 0 ? (
            <div className="py-14 text-center bg-white border border-dashed border-slate-200 rounded-2xl space-y-2">
              <p className="text-[14px] font-bold text-slate-700">
                Không có cán bộ hoặc cơ quan nào khớp với bộ lọc hiện tại
              </p>
              <p className="text-[12px] text-slate-400">
                Thử bỏ chọn thẻ lọc hoặc nhấn đặt lại để xem toàn bộ danh sách
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="mt-1 h-8 px-3.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-[12px] font-semibold transition-colors cursor-pointer"
                >
                  Xem toàn bộ cơ quan & nhân sự
                </button>
              )}
            </div>
          ) : (
            visibleDepartmentsWithMembers.map(({ dept, manager, totalManagerCount, totalFieldStaffCount, members }) => {
              const isRefreshing = refreshingDeptId === dept.departmentId;
              const isWardLevel =
                dept.level === 'WARD' ||
                dept.name?.toLowerCase().includes('phường') ||
                dept.name?.toLowerCase().includes('xã');

              const busyInDeptCount = members.filter(
                (m) => m.role === 'STAFF' && getActiveTaskCount(m.userId) > 0
              ).length;

              return (
                <div
                  key={dept.departmentId}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs"
                >
                  {/* Header Cơ quan — Tông Trắng / Slate điểm nhấn Cam chủ đạo */}
                  <div className="relative px-5 py-4 bg-slate-50/60 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-orange-500" />
                    <div className="space-y-1.5 pl-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className={SECTION_TITLE}>{dept.name}</h3>
                        <DeptLevelBadge
                          level={normalizeManagementLevel(
                            dept.managementLevel || dept.level || (isWardLevel ? 'WARD' : 'CITY'),
                          )}
                        />
                        <span className="inline-flex items-center whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                          {roleFilter === 'MANAGER'
                            ? `${members.length} quản lý điều phối`
                            : roleFilter === 'STAFF'
                            ? workloadFilter !== 'all' || Boolean(search.trim())
                              ? `${members.length} / ${totalFieldStaffCount} cán bộ kỹ thuật`
                              : `${totalFieldStaffCount} cán bộ kỹ thuật`
                            : `${totalManagerCount} quản lý • ${totalFieldStaffCount} cán bộ kỹ thuật`}
                        </span>
                        {busyInDeptCount > 0 && (
                          <span className="text-[11px] font-semibold text-slate-500">
                            • {busyInDeptCount} đang xử lý việc
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-500">
                        {dept.contactEmail && (
                          <span className="inline-flex items-center gap-1.5">
                            <EnvelopeIcon className="w-3.5 h-3.5 text-slate-400" />
                            <span>{dept.contactEmail}</span>
                          </span>
                        )}
                        {dept.phoneNumber && (
                          <span className="inline-flex items-center gap-1.5 font-mono-cf">
                            <PhoneIcon className="w-3.5 h-3.5 text-slate-400" />
                            <span>{dept.phoneNumber}</span>
                          </span>
                        )}
                        <span className="font-mono-cf text-[11px] text-slate-400">
                          Mã cơ quan: {dept.departmentId}
                        </span>
                      </div>
                    </div>

                    {/* Quản lý điều phối & nút đồng bộ */}
                    <div className="flex flex-wrap items-center gap-2.5 pl-1 lg:pl-0">
                      {manager && (
                        <button
                          type="button"
                          onClick={() => setSelectedUser(manager)}
                          className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-orange-300 transition-colors cursor-pointer flex items-center gap-2.5 shadow-2xs text-left"
                          title="Xem thông tin Quản lý điều phối"
                        >
                          <div className="w-7 h-7 rounded-lg bg-orange-600 text-white font-bold text-xs flex items-center justify-center flex-shrink-0">
                            <UserShieldIcon className="w-4 h-4" />
                          </div>
                          <div className="text-[11px]">
                            <p className="text-slate-400 font-medium leading-none">Quản lý điều phối</p>
                            <p className="font-bold text-slate-900 mt-0.5">{manager.fullName}</p>
                          </div>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => refreshDepartmentUsers(dept.departmentId)}
                        disabled={isRefreshing}
                        className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[12px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        <ArrowPathIcon
                          className={`w-3.5 h-3.5 text-slate-500 ${
                            isRefreshing ? 'animate-spin text-orange-600' : ''
                          }`}
                        />
                        <span>Đồng bộ</span>
                      </button>
                    </div>
                  </div>

                  {/* Lưới danh sách cán bộ trong cơ quan */}
                  <div className="p-5">
                    {members.length === 0 ? (
                      <div className="py-10 text-center bg-slate-50/50 border border-dashed border-slate-200 rounded-xl">
                        <UserBadgeIcon className="w-6 h-6 text-slate-300 mx-auto mb-1.5" />
                        <p className="text-[13px] font-semibold text-slate-600">
                          Cơ quan này hiện chưa có cán bộ kỹ thuật nào được phân công
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {members.map((staff) => {
                          const isManager = staff.role === 'MANAGER';
                          const copyId = `${dept.departmentId}-${staff.userId}`;
                          const isCopied = staff.userId ? copiedKey === copyId : false;
                          const activeTasks = getActiveTaskCount(staff.userId);
                          const completedTasks =
                            staff.completedTasksCount != null
                              ? Number(staff.completedTasksCount)
                              : getCompletedTaskCount(staff.userId);
                          const totalTasks = activeTasks + completedTasks;
                          const doneRatio = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
                          const isStaffAvailable = staff.isAvailable !== false;
                          const staffSpecs = Array.isArray(staff.specialties) ? staff.specialties : [];
                          const isTogglingAvail = togglingAvailId === staff.userId;

                          return (
                            <div
                              key={copyId || staff.email}
                              onClick={() => setSelectedUser(staff)}
                              className={`bg-white border rounded-2xl p-4 flex flex-col justify-between transition-all cursor-pointer group ${
                                activeTasks > 0
                                  ? 'border-orange-200/90 hover:border-orange-400 shadow-2xs'
                                  : 'border-slate-200 hover:border-orange-300 shadow-2xs'
                              }`}
                            >
                              <div>
                                {/* Hàng đầu: Avatar + Họ tên + Huy hiệu trạng thái */}
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className={`w-10 h-10 rounded-xl font-bold text-xs flex items-center justify-center flex-shrink-0 border transition-colors ${
                                        isManager
                                          ? 'bg-orange-600 text-white border-orange-600'
                                          : activeTasks > 0
                                          ? 'bg-orange-50 text-orange-700 border-orange-200 group-hover:bg-orange-600 group-hover:text-white group-hover:border-orange-600'
                                          : 'bg-slate-100 text-slate-700 border-slate-200 group-hover:bg-orange-50 group-hover:text-orange-700 group-hover:border-orange-200'
                                      }`}
                                    >
                                      {getInitials(staff.fullName)}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-[13px] font-bold text-slate-900 group-hover:text-orange-600 transition-colors truncate">
                                        {staff.fullName}
                                      </p>
                                      <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                                        {isManager ? 'Quản lý điều phối' : 'Cán bộ kỹ thuật'}
                                      </p>
                                    </div>
                                  </div>

                                  {!isManager && (
                                    <span
                                      className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 flex-shrink-0 ${
                                        isStaffAvailable
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : 'bg-amber-50 text-amber-700 border-amber-200'
                                      }`}
                                      title="Trạng thái điều phối (tự động đồng bộ theo bước đang làm hoặc Quản lý bật/tắt thủ công)"
                                    >
                                      <span
                                        className={`w-1.5 h-1.5 rounded-full ${
                                          isStaffAvailable ? 'bg-emerald-500' : 'bg-amber-500'
                                        }`}
                                      />
                                      {isStaffAvailable
                                        ? 'Rảnh'
                                        : activeTasks > 0
                                        ? `Đang bận (${activeTasks})`
                                        : 'Đang bận'}
                                    </span>
                                  )}
                                </div>

                                {/* Chuyên môn của Đội */}
                                {!isManager && (
                                  <div className="mt-2.5 flex flex-wrap items-center gap-1">
                                    {staffSpecs.length > 0 ? (
                                      staffSpecs.map((sp) => (
                                        <span
                                          key={sp.specialtyId}
                                          className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[10.5px] font-semibold"
                                        >
                                          {sp.name}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="text-[10.5px] text-slate-400 italic">
                                        Chưa gắn chuyên môn
                                      </span>
                                    )}
                                  </div>
                                )}

                                {/* Thông tin liên hệ gọn gàng */}
                                <div className="mt-3.5 pt-3 border-t border-slate-100 space-y-1.5 text-[12px]">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-400 inline-flex items-center gap-1.5">
                                      <PhoneIcon className="w-3.5 h-3.5" />
                                      Điện thoại
                                    </span>
                                    <span className="font-mono-cf font-semibold text-slate-800">
                                      {staff.phoneNumber || '—'}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-400 inline-flex items-center gap-1.5">
                                      <EnvelopeIcon className="w-3.5 h-3.5" />
                                      Email
                                    </span>
                                    <span className="font-medium text-slate-700 truncate max-w-[185px]">
                                      {staff.email || '—'}
                                    </span>
                                  </div>
                                </div>

                                {/* Thanh tải công việc trực quan (chỉ dùng tông Cam & Slate) */}
                                {!isManager && (() => {
                                  const vSummary = getStaffViolationSummary(staff);
                                  const vCount = vSummary?.totalViolations ?? 0;
                                  return (
                                    <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5">
                                      <div className="flex items-center justify-between text-[11px] gap-2 flex-wrap">
                                        <span className="text-slate-500">
                                          Đang làm: <strong className="text-orange-600">{activeTasks}</strong>
                                        </span>
                                        <span className="text-slate-500">
                                          Hoàn thành: <strong className="text-slate-800">{completedTasks}</strong>
                                        </span>
                                        <span
                                          className={`px-1.5 py-0.5 rounded-md font-semibold border ${
                                            vCount > 0
                                              ? 'bg-red-50 text-red-700 border-red-200'
                                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          }`}
                                          title={`Số lần trễ deadline trong tháng ${violationMonth}/${violationYear}`}
                                        >
                                          Trễ T{violationMonth}: {loadingViolations ? '…' : vCount}
                                        </span>
                                      </div>
                                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                        <div
                                          className="h-full bg-orange-500 rounded-full transition-all duration-300"
                                          style={{
                                            width:
                                              totalTasks === 0
                                                ? '0%'
                                                : `${Math.max(activeTasks > 0 ? 18 : 0, doneRatio)}%`,
                                          }}
                                        />
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>

                              {/* Hàng thao tác dưới cùng */}
                              <div
                                className="mt-3.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {!isManager && staff.userId ? (
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button
                                      type="button"
                                      disabled={isTogglingAvail}
                                      onClick={() => handleToggleStaffAvailability(staff)}
                                      className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                                        isStaffAvailable
                                          ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                                          : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                                      }`}
                                      title="Bật/tắt thủ công trạng thái rảnh/bận của Đội"
                                    >
                                      {isTogglingAvail
                                        ? '...'
                                        : isStaffAvailable
                                        ? 'Đặt bận'
                                        : 'Đặt rảnh'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openSpecialtyModal(staff)}
                                      className="px-2 py-1 rounded-lg text-[10.5px] font-semibold border bg-purple-50 border-purple-200 text-purple-700 hover:bg-purple-100 transition-colors cursor-pointer"
                                      title="Gán hoặc thay đổi chuyên môn của Đội"
                                    >
                                      Chuyên môn
                                    </button>
                                  </div>
                                ) : staff.userId ? (
                                  <button
                                    type="button"
                                    onClick={() => copyToClipboard(staff.userId!, copyId)}
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      isCopied
                                        ? 'bg-orange-50 border-orange-300 text-orange-700'
                                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-200'
                                    }`}
                                    title={`Sao chép mã nhân sự: ${staff.userId}`}
                                  >
                                    {isCopied ? (
                                      <>
                                        <CheckIcon className="w-3 h-3 text-orange-600" />
                                        <span>Đã chép mã</span>
                                      </>
                                    ) : (
                                      <>
                                        <ClipboardDocumentIcon className="w-3 h-3" />
                                        <span className="font-mono-cf">#{staff.userId.slice(0, 8)}</span>
                                      </>
                                    )}
                                  </button>
                                ) : (
                                  <span />
                                )}

                                <button
                                  type="button"
                                  onClick={() => setSelectedUser(staff)}
                                  className="text-[12px] font-semibold text-orange-600 hover:text-orange-700 cursor-pointer"
                                >
                                  Xem chi tiết →
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* -----------------------------------------------------------------------
           CHẾ ĐỘ 2: BẢNG DANH SÁCH NHÂN SỰ (100% KHỚP SỐ LƯỢNG TRÊN THẺ LỌC)
           ----------------------------------------------------------------------- */
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-3.5 whitespace-nowrap">Nhân sự</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Vai trò</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Cơ quan phụ trách</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Liên hệ</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Khối lượng</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">
                    Trễ hạn T{String(violationMonth).padStart(2, '0')}/{violationYear}
                  </th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {filteredStaffList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-14 text-center text-slate-400">
                      Không có nhân sự nào khớp với bộ lọc hiện tại
                    </td>
                  </tr>
                ) : (
                  filteredStaffList.map((st, idx) => {
                    const isCopied = st.userId ? copiedKey === `tbl-${st.userId}` : false;
                    const isManager = st.role === 'MANAGER';
                    const activeTasks = getActiveTaskCount(st.userId);
                    const completedTasks =
                      st.completedTasksCount != null
                        ? Number(st.completedTasksCount)
                        : getCompletedTaskCount(st.userId);
                    const stAvail = st.isAvailable !== false;
                    const stSpecs = Array.isArray(st.specialties) ? st.specialties : [];

                    return (
                      <tr
                        key={`${st.userId || st.email}-${idx}`}
                        onClick={() => setSelectedUser(st)}
                        className="hover:bg-orange-50/40 transition-colors cursor-pointer group"
                      >
                        <td className="py-3 px-3.5 min-w-[205px] max-w-[245px]">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-xl font-bold text-xs flex items-center justify-center flex-shrink-0 border ${
                                isManager
                                  ? 'bg-orange-600 text-white border-orange-600'
                                  : activeTasks > 0
                                  ? 'bg-orange-50 text-orange-700 border-orange-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {getInitials(st.fullName)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                className="font-bold text-[13px] text-slate-900 group-hover:text-orange-600 transition-colors whitespace-nowrap truncate leading-snug"
                                title={st.fullName}
                              >
                                {st.fullName}
                              </p>
                              <div
                                className="flex items-center gap-1.5 mt-0.5 whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {st.userId && (
                                  <button
                                    type="button"
                                    onClick={() => copyToClipboard(st.userId!, `tbl-${st.userId}`)}
                                    title={`Sao chép mã đầy đủ: ${st.userId}`}
                                    className={`inline-flex items-center gap-1 font-mono-cf text-[10.5px] font-medium px-1.5 py-0.2 rounded border transition-colors cursor-pointer ${
                                      isCopied
                                        ? 'bg-orange-50 text-orange-700 border-orange-200'
                                        : 'bg-slate-100/90 text-slate-500 border-slate-200/80 hover:text-orange-600 hover:border-orange-200'
                                    }`}
                                  >
                                    <span>#{st.userId.slice(0, 8)}</span>
                                    {isCopied ? (
                                      <CheckIcon className="w-2.5 h-2.5 flex-shrink-0" />
                                    ) : (
                                      <ClipboardDocumentIcon className="w-2.5 h-2.5 flex-shrink-0" />
                                    )}
                                  </button>
                                )}
                                <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-700 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
                                  Hoạt động
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3.5">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                                isManager
                                  ? 'bg-orange-50 text-orange-700 border-orange-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {isManager ? 'Quản lý điều phối' : 'Cán bộ kỹ thuật'}
                            </span>
                            {!isManager && stSpecs.length > 0 && (
                              <div className="flex flex-wrap gap-1 max-w-[180px]">
                                {stSpecs.slice(0, 2).map((sp) => (
                                  <span
                                    key={sp.specialtyId}
                                    className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-medium truncate max-w-[130px]"
                                    title={sp.name}
                                  >
                                    {sp.name}
                                  </span>
                                ))}
                                {stSpecs.length > 2 && (
                                  <span
                                    className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-semibold"
                                    title={stSpecs.map((s) => s.name).join(', ')}
                                  >
                                    +{stSpecs.length - 2}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3.5 text-slate-700 font-medium min-w-[150px] max-w-[205px]">
                          <div
                            className="text-[12.5px] whitespace-nowrap truncate"
                            title={st.departmentNames.join(', ')}
                          >
                            {st.departmentNames[0] || st.departmentName || '—'}
                          </div>
                          {st.departmentNames.length > 1 && (
                            <span className="inline-block text-[11px] text-orange-600 font-semibold whitespace-nowrap">
                              +{st.departmentNames.length - 1} cơ quan khác
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3.5 max-w-[195px]">
                          <p
                            className="text-slate-800 font-medium text-[12px] whitespace-nowrap truncate"
                            title={st.email || ''}
                          >
                            {st.email || '—'}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono-cf whitespace-nowrap">
                            {st.phoneNumber || '—'}
                          </p>
                        </td>

                        <td className="py-3 px-3.5 whitespace-nowrap">
                          {isManager ? (
                            <span className="text-[12px] text-slate-500 whitespace-nowrap">
                              Điều phối & duyệt hồ sơ
                            </span>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <span
                                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 whitespace-nowrap ${
                                  stAvail
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                                    stAvail ? 'bg-emerald-500' : 'bg-amber-500'
                                  }`}
                                />
                                {stAvail
                                  ? 'Rảnh'
                                  : activeTasks > 0
                                  ? `Đang bận (${activeTasks})`
                                  : 'Đang bận'}
                              </span>
                              <span className="text-[11px] text-slate-400 whitespace-nowrap">
                                ({completedTasks} xong)
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3.5 whitespace-nowrap">
                          {isManager ? (
                            <span className="text-[12px] text-slate-400">—</span>
                          ) : (() => {
                            const vCount = getStaffViolationSummary(st)?.totalViolations ?? 0;
                            return (
                              <span
                                className={`inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                                  vCount > 0
                                    ? 'bg-red-50 text-red-700 border-red-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}
                              >
                                {loadingViolations ? '…' : `${vCount} lần`}
                              </span>
                            );
                          })()}
                        </td>

                        <td
                          className="py-3 px-3.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-2">
                            {!isManager && st.userId && (
                              <>
                                <button
                                  type="button"
                                  disabled={togglingAvailId === st.userId}
                                  onClick={() => handleToggleStaffAvailability(st)}
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border cursor-pointer disabled:opacity-50 ${
                                    stAvail
                                      ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                                      : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                                  }`}
                                >
                                  {togglingAvailId === st.userId ? '...' : stAvail ? 'Đặt bận' : 'Đặt rảnh'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openSpecialtyModal(st)}
                                  className="px-2 py-1 rounded-lg text-[10.5px] font-semibold border bg-purple-50 border-purple-200 text-purple-700 hover:bg-purple-100 cursor-pointer"
                                >
                                  Chuyên môn
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedUser(st)}
                              className="inline-flex items-center whitespace-nowrap text-[12px] font-semibold text-orange-600 hover:text-orange-700 cursor-pointer"
                            >
                              Chi tiết →
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          5. MODAL HỒ SƠ CHI TIẾT NHÂN SỰ & CÁC HỒ SƠ ĐANG PHỤ TRÁCH
         ========================================================================= */}
      {selectedUser &&
        createPortal(
          <div
            onClick={() => setSelectedUser(null)}
            className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative bg-white border border-slate-200 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl max-h-[88vh] flex flex-col screen-enter"
            >
              <div className="h-1 bg-orange-500 w-full flex-shrink-0" />

              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between flex-shrink-0">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl font-bold text-sm flex items-center justify-center border ${
                      selectedUser.role === 'MANAGER'
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'bg-orange-50 text-orange-700 border-orange-200'
                    }`}
                  >
                    {getInitials(selectedUser.fullName)}
                  </div>
                  <div>
                    <h3 className="text-[16px] font-bold text-slate-900">
                      {selectedUser.fullName}
                    </h3>
                    <span className="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 mt-0.5">
                      {selectedUser.role === 'MANAGER' ? 'Quản lý điều phối' : 'Cán bộ kỹ thuật'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Đóng"
                >
                  <XMarkIcon className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-4 overflow-y-auto text-[13px]">
                {/* Thống kê công việc đồng bộ tông Cam - Slate */}
                {selectedUser.role !== 'MANAGER' && (() => {
                  const modalViolationCount = selectedUserViolation?.totalViolations ?? 0;
                  return (
                    <div className="grid grid-cols-3 gap-3">
                      <div className="p-3.5 rounded-xl bg-orange-50/70 border border-orange-200 text-center">
                        <p className="font-display text-2xl font-extrabold text-orange-600 tabular-nums">
                          {getActiveTaskCount(selectedUser.userId)}
                        </p>
                        <p className="text-[11px] font-semibold text-orange-900 mt-0.5">
                          Hồ sơ đang xử lý
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
                        <p className="font-display text-2xl font-extrabold text-slate-900 tabular-nums">
                          {getCompletedTaskCount(selectedUser.userId)}
                        </p>
                        <p className="text-[11px] font-semibold text-slate-600 mt-0.5">
                          Hồ sơ đã hoàn thành
                        </p>
                      </div>
                      <div
                        className={`p-3.5 rounded-xl border text-center ${
                          modalViolationCount > 0
                            ? 'bg-red-50/80 border-red-200'
                            : 'bg-emerald-50/70 border-emerald-200'
                        }`}
                      >
                        <p
                          className={`font-display text-2xl font-extrabold tabular-nums ${
                            modalViolationCount > 0 ? 'text-red-600' : 'text-emerald-600'
                          }`}
                        >
                          {loadingSelectedViolation ? '…' : modalViolationCount}
                        </p>
                        <p
                          className={`text-[11px] font-semibold mt-0.5 ${
                            modalViolationCount > 0 ? 'text-red-800' : 'text-emerald-800'
                          }`}
                        >
                          Trễ hạn T{String(modalMonth).padStart(2, '0')}/{modalYear}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* Thông tin liên hệ & cơ quan */}
                <div className="p-4 bg-slate-50/80 rounded-xl space-y-2.5 border border-slate-200/80 text-[12px]">
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-slate-500 flex-shrink-0">Cơ quan phụ trách:</span>
                    <span className="font-bold text-slate-900 text-right">
                      {selectedUser.departmentNames?.join(', ') || selectedUser.departmentName || '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">Email công vụ:</span>
                    <span className="font-semibold text-slate-900">{selectedUser.email || '—'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">Số điện thoại:</span>
                    <span className="font-mono-cf font-semibold text-slate-900">
                      {selectedUser.phoneNumber || '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500">Trạng thái tài khoản:</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>Đang hoạt động</span>
                    </span>
                  </div>
                </div>

                {/* V46: Hồ sơ điều phối Đội (rảnh/bận, chuyên môn, vị trí gần nhất) */}
                {selectedUser.role !== 'MANAGER' && selectedUser.userId && (() => {
                  const profAvail =
                    selectedDispatchProfile?.isAvailable ?? selectedUser.isAvailable ?? true;
                  const profSpecs =
                    selectedDispatchProfile?.specialties ?? selectedUser.specialties ?? [];
                  const profLat =
                    selectedDispatchProfile?.lastLoginLatitude ?? selectedUser.lastLoginLatitude;
                  const profLng =
                    selectedDispatchProfile?.lastLoginLongitude ?? selectedUser.lastLoginLongitude;
                  const profDone =
                    selectedDispatchProfile?.completedTasksCount ??
                    selectedUser.completedTasksCount;

                  return (
                    <div className="p-4 bg-purple-50/40 rounded-xl border border-purple-200/80 space-y-3 text-[12px]">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold text-slate-900">
                          Hồ sơ điều phối Đội {loadingDispatchProfile ? '(đang đồng bộ...)' : ''}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={togglingAvailId === selectedUser.userId}
                            onClick={() =>
                              handleToggleStaffAvailability({
                                userId: selectedUser.userId,
                                fullName: selectedUser.fullName,
                                isAvailable: profAvail,
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                              profAvail
                                ? 'bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100'
                                : 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {togglingAvailId === selectedUser.userId
                              ? 'Đang lưu...'
                              : profAvail
                              ? 'Đặt Đang bận'
                              : 'Đặt Sẵn sàng'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openSpecialtyModal({
                                ...selectedUser,
                                specialties: profSpecs,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-purple-600 border-purple-600 text-white hover:bg-purple-700 transition-colors cursor-pointer"
                          >
                            Cập nhật chuyên môn
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-500">Trạng thái điều phối:</span>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            profAvail
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              profAvail ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          {profAvail ? 'Đang rảnh (Sẵn sàng)' : 'Đang bận'}
                        </span>
                      </div>

                      {profDone != null && (
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-slate-500">Tổng việc đã hoàn thành (hệ thống):</span>
                          <span className="font-mono-cf font-bold text-slate-900">{profDone} việc</span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-4">
                        <span className="text-slate-500 flex-shrink-0 pt-0.5">Chuyên môn:</span>
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {profSpecs.length === 0 ? (
                            <span className="text-slate-400 italic">Chưa gắn chuyên môn</span>
                          ) : (
                            profSpecs.map((sp) => (
                              <span
                                key={sp.specialtyId}
                                className="px-2 py-0.5 rounded-md bg-white text-purple-700 border border-purple-200 text-[11px] font-semibold"
                              >
                                {sp.name}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-500">Vị trí hoạt động gần nhất:</span>
                        {profLat != null && profLng != null ? (
                          <a
                            href={`https://www.google.com/maps?q=${profLat},${profLng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono-cf font-semibold text-orange-600 hover:underline"
                          >
                            {Number(profLat).toFixed(5)}, {Number(profLng).toFixed(5)} ↗
                          </a>
                        ) : (
                          <span className="text-slate-400">Chưa ghi nhận GPS</span>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Danh sách hồ sơ đang phụ trách thực tế (bấm để mở ngay Chi tiết hồ sơ) */}
                {selectedUser.role !== 'MANAGER' && (() => {
                  const activeUserTickets = getActiveTicketsForUser(selectedUser.userId);
                  if (activeUserTickets.length === 0) return null;
                  return (
                    <div className="space-y-2">
                      <p className="text-[12px] font-bold text-slate-800">
                        Danh sách hồ sơ đang phụ trách ({activeUserTickets.length})
                      </p>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                        {activeUserTickets.map((t) => {
                          const tid = t.id || t.ticketId || '';
                          const si = statusInfo(t.status as any);
                          const isSos = isManagerTicketSosActive(t);
                          return (
                            <div
                              key={tid}
                              onClick={() => {
                                if (onOpenTicket) {
                                  setSelectedUser(null);
                                  onOpenTicket(t);
                                }
                              }}
                              className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] transition-colors ${
                                onOpenTicket ? 'cursor-pointer' : ''
                              } ${isSos ? 'bg-red-50/80 hover:bg-red-100/70' : 'bg-white hover:bg-orange-50/40'}`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono-cf text-[11px] font-bold text-orange-600">
                                    #{tid.slice(0, 8)}
                                  </span>
                                  {isSos && <SosBadge size="sm" />}
                                </div>
                                <p className="text-slate-800 font-medium truncate mt-0.5">
                                  {t.description || t.categoryName || 'Sự cố hạ tầng'}
                                </p>
                              </div>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border flex-shrink-0 ${si.cls}`}>
                                {si.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Lịch sử trễ deadline theo tháng (GET /api/v1/staff/deadline-violations/{staffId}) */}
                {selectedUser.role !== 'MANAGER' && selectedUser.userId && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[12px] font-bold text-slate-800">
                        Thống kê trễ deadline theo tháng
                      </p>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={modalMonth}
                          onChange={(e) => setModalMonth(Number(e.target.value))}
                          className="h-7 px-2 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 outline-none focus:border-orange-500 cursor-pointer"
                        >
                          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                            <option key={m} value={m}>
                              Tháng {m}
                            </option>
                          ))}
                        </select>
                        <select
                          value={modalYear}
                          onChange={(e) => setModalYear(Number(e.target.value))}
                          className="h-7 px-2 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 outline-none focus:border-orange-500 cursor-pointer"
                        >
                          {yearOptions.map((y) => (
                            <option key={y} value={y}>
                              {y}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {loadingSelectedViolation ? (
                      <div className="p-4 text-center rounded-xl border border-slate-200 bg-slate-50/60 text-[12px] text-slate-400">
                        Đang tải thống kê trễ deadline...
                      </div>
                    ) : !selectedUserViolation || selectedUserViolation.violations.length === 0 ? (
                      <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/50 text-[12px] text-emerald-700 font-medium">
                        Không có lần trễ deadline nào trong tháng {String(modalMonth).padStart(2, '0')}/{modalYear}.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                        {selectedUserViolation.violations.map((v, idx) => {
                          const vSt = statusInfo(v.stepStatus as any);
                          const overdueText = formatOverdueDuration(
                            v.deadline,
                            v.completedAt || v.missedAt
                          );
                          return (
                            <div
                              key={v.id || `${v.ticketStepId}-${idx}`}
                              className="p-3 rounded-xl border border-red-200/80 bg-red-50/30 space-y-2 text-[11px]"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-slate-900 text-[12px]">
                                      {v.stepName || 'Bước xử lý'}
                                    </span>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${vSt.cls}`}>
                                      {vSt.label}
                                    </span>
                                    {overdueText && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                                        {overdueText}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {v.ticketId && onOpenTicket && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedUser(null);
                                      onOpenTicket(v.ticketId);
                                    }}
                                    className="font-mono-cf font-bold text-orange-600 hover:text-orange-700 hover:underline flex-shrink-0 cursor-pointer"
                                  >
                                    #{v.ticketId.slice(0, 8)} →
                                  </button>
                                )}
                              </div>
                              <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-red-100">
                                <div>
                                  <span className="text-slate-400 block text-[10px]">Hạn xử lý</span>
                                  <span className="font-mono-cf font-semibold text-slate-800">
                                    {formatViolationDateTime(v.deadline)}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-red-500 block text-[10px]">Ghi nhận trễ</span>
                                  <span className="font-mono-cf font-semibold text-red-700">
                                    {formatViolationDateTime(v.missedAt)}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-slate-400 block text-[10px]">Hoàn thành</span>
                                  {(() => {
                                    const comp = getViolationCompletionDisplay(v);
                                    return (
                                      <span className={`font-mono-cf font-semibold ${comp.toneClass}`}>
                                        {comp.text}
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Mã định danh cán bộ */}
                {selectedUser.userId && (
                  <div className="p-3.5 bg-orange-50/50 rounded-xl border border-orange-200/80 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-orange-950">
                        Mã nhân sự:
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(selectedUser.userId!, 'modal')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white border border-orange-300 text-orange-700 hover:bg-orange-50 transition-colors cursor-pointer"
                      >
                        {copiedKey === 'modal' ? (
                          <>
                            <CheckIcon className="w-3.5 h-3.5 text-orange-600" />
                            <span>Đã sao chép</span>
                          </>
                        ) : (
                          <>
                            <ClipboardDocumentIcon className="w-3.5 h-3.5" />
                            <span>Sao chép mã</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="font-mono-cf text-[11px] text-slate-700 bg-white px-3 py-1.5 rounded-lg border border-orange-200/60 break-all">
                      {selectedUser.userId}
                    </p>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/60 flex justify-end flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="h-9 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[12px] font-semibold transition-colors cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* =========================================================================
          6. MODAL GÁN / CẬP NHẬT CHUYÊN MÔN CHO ĐỘI (PUT /api/v1/staffs/{id}/specialties)
         ========================================================================= */}
      {specialtyModalStaff &&
        createPortal(
          <div
            onClick={() => !savingSpecialties && setSpecialtyModalStaff(null)}
            className="fixed inset-0 z-[120] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl flex flex-col"
            >
              <div className="h-1 bg-purple-600 w-full" />
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-[15px] font-bold text-slate-900">
                    Cập nhật chuyên môn của Đội
                  </h3>
                  <p className="text-[12px] text-slate-500 mt-0.5">
                    {specialtyModalStaff.fullName} · {specialtyModalStaff.departmentName || 'Cơ quan phụ trách'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingSpecialties}
                  onClick={() => setSpecialtyModalStaff(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <XMarkIcon className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-slate-700">
                    Đã chọn {specialtyModalSelectedIds.length} chuyên môn
                  </span>
                  {specialtyModalSelectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSpecialtyModalSelectedIds([])}
                      className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      Gỡ tất cả chuyên môn
                    </button>
                  )}
                </div>

                {allSpecialties.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                    Chưa có danh mục chuyên môn nào đang hoạt động trên hệ thống.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {allSpecialties.map((sp) => {
                      const checked = specialtyModalSelectedIds.includes(sp.specialtyId);
                      return (
                        <label
                          key={sp.specialtyId}
                          className={`flex items-start gap-2.5 p-3 rounded-xl border transition-all cursor-pointer select-none ${
                            checked
                              ? 'bg-purple-50 border-purple-300 text-purple-950'
                              : 'bg-white border-slate-200 hover:border-purple-200 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSpecialtyModalSelectedIds((prev) =>
                                prev.includes(sp.specialtyId)
                                  ? prev.filter((id) => id !== sp.specialtyId)
                                  : [...prev, sp.specialtyId],
                              )
                            }
                            className="mt-0.5 w-4 h-4 rounded text-purple-600 focus:ring-purple-500 border-slate-300 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12.5px] font-bold text-slate-900">{sp.name}</p>
                            {sp.description && (
                              <p className="text-[11px] text-slate-500 mt-0.5">{sp.description}</p>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingSpecialties}
                  onClick={() => setSpecialtyModalStaff(null)}
                  className="h-9 px-4 rounded-xl border border-slate-300 text-slate-700 text-[12px] font-semibold hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={savingSpecialties}
                  onClick={handleSaveStaffSpecialties}
                  className="h-9 px-5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingSpecialties ? 'Đang lưu...' : 'Lưu chuyên môn'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
