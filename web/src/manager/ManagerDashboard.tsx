import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CheckCircleIcon,
  MapPinIcon,
  BuildingIcon,
  UserIcon,
} from '../components/Icons';
import { User, statusInfo, priorityInfo } from '../data';
import {
  fetchAllManagerTicketsComplete,
  getManagerDepartments,
  getDepartmentUsers,
  isManagerTicketSosActive,
  ManagerTicketItem,
  DepartmentStaffUser,
  matchesSearch,
  subscribeWebSocketNotification,
} from '../services';
import { getDepartmentById } from '../services/departments';
import { message } from 'antd';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { formatVnDateTime, formatVnTime } from '../utils/datetime';
import { PriorityBadge, DeptLevelBadge } from '../components/StatusBadges';
import PageHeader, {
  PAGE_CONTAINER,
  SECTION_TITLE,
  KPI_LABEL,
  KPI_VALUE,
  STATUS_CARD_BASE,
  STATUS_CARD_INACTIVE,
  STATUS_CARD_ACTIVE,
  SOS_CARD_ROW_CLASS,
  SosBadge,
  SosLeftAccentBar,
  TicketIdBadge,
  hasTicketSosFlag,
} from '../components/PageHeader';

function SearchIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function RefreshIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
    </svg>
  );
}

function PhoneIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

interface Props {
  currentUser: User;
  onOpenTicket: (ticketOrId: any) => void;
  onViewAll: () => void;
  onGoDispatch?: () => void;
  onGoStaff?: () => void;
}

type TabKey =
  | 'all'
  | 'sos'
  | 'INITIATED'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';
type StaffFilter = 'all' | 'staff' | 'manager';

const DASHBOARD_PAGE_SIZE = 10;

function normStatus(status?: string): string {
  return (status || '').trim().toUpperCase();
}

function getTicketAssigneeDisplay(t: ManagerTicketItem): string {
  if (t.assigneeName && t.assigneeName.trim()) return t.assigneeName.trim();
  if (Array.isArray(t.steps) && t.steps.length > 0) {
    const names = Array.from(
      new Set(
        t.steps
          .map((s) => (s.assigneeName || '').trim())
          .filter(Boolean)
      )
    );
    if (names.length === 1) return names[0];
    if (names.length > 1) return `${names[0]} (+${names.length - 1})`;
  }
  return '';
}

export default function ManagerDashboard({
  currentUser,
  onOpenTicket,
  onViewAll,
  onGoDispatch,
  onGoStaff,
}: Props) {
  const [tickets, setTickets] = useState<ManagerTicketItem[]>([]);
  const [staffUsers, setStaffUsers] = useState<DepartmentStaffUser[]>([]);
  const [departmentLabel, setDepartmentLabel] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showAllInList, setShowAllInList] = useState<boolean>(false);
  const [staffFilter, setStaffFilter] = useState<StaffFilter>('all');
  const [lastRefreshed, setLastRefreshed] = useState<string>('Vừa xong');

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const deptId = currentUser.departmentId || undefined;

      const [ticketsRes, managerDeptsRes, singleDeptRes] = await Promise.allSettled([
        fetchAllManagerTicketsComplete(),
        getManagerDepartments(),
        deptId && deptId.length > 5 ? getDepartmentById(deptId) : Promise.resolve(null),
      ]);

      if (ticketsRes.status === 'fulfilled' && Array.isArray(ticketsRes.value)) {
        setTickets(ticketsRes.value);
      }

      // Tổng hợp danh sách nhân sự và tên cơ quan phụ trách từ toàn bộ các đơn vị của Manager
      let collectedStaff: DepartmentStaffUser[] = [];
      let deptNames: string[] = [];

      if (managerDeptsRes.status === 'fulfilled' && Array.isArray(managerDeptsRes.value) && managerDeptsRes.value.length > 0) {
        const staffMap = new Map<string, DepartmentStaffUser>();
        managerDeptsRes.value.forEach((d: any) => {
          const dName = d.departmentName || d.name || '';
          if (dName && !deptNames.includes(dName)) deptNames.push(dName);

          const rawUsers: any[] = Array.isArray(d.staffs)
            ? d.staffs
            : Array.isArray(d.users)
            ? d.users
            : [];

          rawUsers.forEach((u: any) => {
            const uid = u.userId || u.id || '';
            const key = uid || u.email || '';
            if (!key) return;
            if (!staffMap.has(key)) {
              staffMap.set(key, {
                userId: uid,
                id: uid,
                email: u.email || '',
                fullName: u.fullName || u.name || 'Cán bộ kỹ thuật',
                phoneNumber: u.phoneNumber || u.phone || '',
                role: (u.roleName || u.role || 'STAFF').toUpperCase(),
                departmentId: d.departmentId,
                departmentName: dName,
              });
            }
          });
        });

        // Đảm bảo có mặt Quản lý điều phối đang đăng nhập
        if (currentUser.userId || currentUser.email) {
          const mgrKey = currentUser.userId || currentUser.email;
          if (!staffMap.has(mgrKey)) {
            staffMap.set(mgrKey, {
              userId: currentUser.userId,
              id: currentUser.userId,
              email: currentUser.email,
              fullName: currentUser.fullName || 'Quản lý điều phối',
              phoneNumber: currentUser.phoneNumber,
              role: 'MANAGER',
              departmentId: deptId,
              departmentName: deptNames[0] || 'Cơ quan phụ trách',
            });
          }
        }

        collectedStaff = Array.from(staffMap.values());
      } else if (deptId) {
        const fallbackUsers = await getDepartmentUsers(deptId);
        if (Array.isArray(fallbackUsers)) {
          collectedStaff = fallbackUsers;
        }
      }

      setStaffUsers(collectedStaff);

      if (deptNames.length === 1) {
        setDepartmentLabel(deptNames[0]);
      } else if (deptNames.length > 1) {
        setDepartmentLabel(`${deptNames[0]} (+${deptNames.length - 1} cơ quan)`);
      } else if (singleDeptRes.status === 'fulfilled' && singleDeptRes.value?.name) {
        setDepartmentLabel(singleDeptRes.value.name);
      }

      setLastRefreshed(formatVnTime(new Date()));
    } catch (err) {
      console.warn('Lỗi tải dữ liệu ManagerDashboard:', err);
    } finally {
      setLoading(false);
    }
  }, [currentUser.departmentId, currentUser.userId, currentUser.email, currentUser.fullName, currentUser.phoneNumber]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        fetchDashboardData();
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [fetchDashboardData]);

  // Reset trang khi đổi bộ lọc hoặc từ khóa tìm kiếm
  useEffect(() => {
    setCurrentPage(1);
    setShowAllInList(false);
  }, [activeTab, search]);

  // Phân tách đủ 7 trạng thái thực tế không giao nhau (Tổng = tổng 7 trạng thái 100%)
  const pendingDispatchTickets = useMemo(
    () =>
      tickets.filter(
        (t) =>
          ![
            'ASSIGNED',
            'OPEN',
            'IN_PROGRESS',
            'RESOLVED',
            'COMPLETED',
            'REJECTED',
            'CANCELLED',
          ].includes(normStatus(t.status))
      ),
    [tickets]
  );

  const assignedTickets = useMemo(
    () => tickets.filter((t) => ['ASSIGNED', 'OPEN'].includes(normStatus(t.status))),
    [tickets]
  );

  const inProgressOnlyTickets = useMemo(
    () => tickets.filter((t) => normStatus(t.status) === 'IN_PROGRESS'),
    [tickets]
  );

  const inProgressTickets = useMemo(
    () => [...assignedTickets, ...inProgressOnlyTickets],
    [assignedTickets, inProgressOnlyTickets]
  );

  const resolvedTickets = useMemo(
    () => tickets.filter((t) => normStatus(t.status) === 'RESOLVED'),
    [tickets]
  );

  const completedTickets = useMemo(
    () => tickets.filter((t) => normStatus(t.status) === 'COMPLETED'),
    [tickets]
  );

  const rejectedOnlyTickets = useMemo(
    () => tickets.filter((t) => normStatus(t.status) === 'REJECTED'),
    [tickets]
  );

  const cancelledOnlyTickets = useMemo(
    () => tickets.filter((t) => normStatus(t.status) === 'CANCELLED'),
    [tickets]
  );

  const rejectedTickets = useMemo(
    () => [...rejectedOnlyTickets, ...cancelledOnlyTickets],
    [rejectedOnlyTickets, cancelledOnlyTickets]
  );

  const activeSosTickets = useMemo(
    () => tickets.filter((t) => isManagerTicketSosActive(t)),
    [tickets]
  );

  const displayedTickets = useMemo(() => {
    let list = tickets;

    if (activeTab === 'sos') {
      list = activeSosTickets;
    } else if (activeTab === 'INITIATED') {
      list = pendingDispatchTickets;
    } else if (activeTab === 'ASSIGNED') {
      list = assignedTickets;
    } else if (activeTab === 'IN_PROGRESS') {
      list = inProgressTickets;
    } else if (activeTab === 'RESOLVED') {
      list = resolvedTickets;
    } else if (activeTab === 'COMPLETED') {
      list = completedTickets;
    } else if (activeTab === 'REJECTED') {
      list = rejectedOnlyTickets;
    } else if (activeTab === 'CANCELLED') {
      list = cancelledOnlyTickets;
    }

    if (search.trim()) {
      const q = search.trim();
      list = list.filter((t) => {
        const shortId = (t.id || t.ticketId || '').slice(0, 8);
        const stepAssigneeMatch = Array.isArray(t.steps)
          ? t.steps.some((s) => matchesSearch(s.assigneeName, q) || matchesSearch(s.stepName, q))
          : false;
        return (
          matchesSearch(t.id, q) ||
          matchesSearch(t.ticketId, q) ||
          matchesSearch(shortId, q) ||
          matchesSearch(t.description, q) ||
          matchesSearch(t.categoryName, q) ||
          matchesSearch(t.subCategoryName, q) ||
          matchesSearch(t.address, q) ||
          matchesSearch(t.ward, q) ||
          matchesSearch(t.province, q) ||
          matchesSearch(t.assigneeName, q) ||
          matchesSearch(t.departmentName, q) ||
          matchesSearch(t.creatorFullName, q) ||
          matchesSearch(t.creatorPhoneNumber, q) ||
          stepAssigneeMatch
        );
      });
    }

    return list;
  }, [
    tickets,
    activeTab,
    search,
    activeSosTickets,
    pendingDispatchTickets,
    assignedTickets,
    inProgressOnlyTickets,
    resolvedTickets,
    completedTickets,
    rejectedOnlyTickets,
    cancelledOnlyTickets,
  ]);

  const totalListPages = Math.max(1, Math.ceil(displayedTickets.length / DASHBOARD_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalListPages);
  const visibleTickets = useMemo(() => {
    if (showAllInList) return displayedTickets;
    const start = (safePage - 1) * DASHBOARD_PAGE_SIZE;
    return displayedTickets.slice(start, start + DASHBOARD_PAGE_SIZE);
  }, [displayedTickets, safePage, showAllInList]);

  // Tính khối lượng việc đang mở chính xác trên cả ticket.assigneeId và ticket.steps[].assigneeId (chỉ tính hồ sơ đã phân công / đang xử lý)
  const enrichedStaffList = useMemo(() => {
    const activeTicketSets = new Map<string, Set<string>>();

    tickets.forEach((t) => {
      const st = normStatus(t.status);
      if (!['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(st)) return;
      const tid = t.id || t.ticketId || '';
      if (!tid) return;

      if (t.assigneeId) {
        if (!activeTicketSets.has(t.assigneeId)) activeTicketSets.set(t.assigneeId, new Set());
        activeTicketSets.get(t.assigneeId)!.add(tid);
      }

      if (Array.isArray(t.steps)) {
        t.steps.forEach((s) => {
          const stepSt = normStatus(s.status);
          if (s.assigneeId && !['RESOLVED', 'COMPLETED', 'CANCELLED'].includes(stepSt)) {
            if (!activeTicketSets.has(s.assigneeId)) activeTicketSets.set(s.assigneeId, new Set());
            activeTicketSets.get(s.assigneeId)!.add(tid);
          }
        });
      }
    });

    return staffUsers.map((member) => {
      const id = member.userId || member.id || '';
      const activeCount = id ? activeTicketSets.get(id)?.size || 0 : 0;
      const roleStr = (member.role || '').toUpperCase();
      const isStaff = !roleStr.includes('MANAGER');

      return {
        ...member,
        activeCount,
        isStaff,
        displayRole: isStaff ? 'Cán bộ kỹ thuật' : 'Quản lý điều phối',
      };
    });
  }, [tickets, staffUsers]);

  const filteredStaffList = useMemo(() => {
    if (staffFilter === 'staff') return enrichedStaffList.filter((s) => s.isStaff);
    if (staffFilter === 'manager') return enrichedStaffList.filter((s) => !s.isStaff);
    return enrichedStaffList;
  }, [enrichedStaffList, staffFilter]);

  const totalStaffCount = useMemo(
    () => enrichedStaffList.filter((s) => s.isStaff).length,
    [enrichedStaffList]
  );
  const totalManagerCount = useMemo(
    () => enrichedStaffList.filter((s) => !s.isStaff).length,
    [enrichedStaffList]
  );

  const totalCount = tickets.length;
  const resolutionMetrics = useMemo(() => {
    if (totalCount === 0) {
      return {
        completedPct: 0,
        resolvedPct: 0,
        inProgressPct: 0,
        rejectedPct: 0,
        unassignedPct: 0,
        overallRate: 0,
      };
    }
    const cPct = Math.round((completedTickets.length / totalCount) * 100);
    const rPct = Math.round((resolvedTickets.length / totalCount) * 100);
    const pPct = Math.round((inProgressTickets.length / totalCount) * 100);
    const rejPct = Math.round((rejectedTickets.length / totalCount) * 100);
    const uPct = Math.max(0, 100 - cPct - rPct - pPct - rejPct);

    return {
      completedPct: cPct,
      resolvedPct: rPct,
      inProgressPct: pPct,
      rejectedPct: rejPct,
      unassignedPct: uPct,
      overallRate: cPct,
    };
  }, [totalCount, completedTickets.length, resolvedTickets.length, inProgressTickets.length, rejectedTickets.length]);

  const handleCardSelect = (tab: TabKey) => {
    setActiveTab((prev) => (prev === tab && tab !== 'all' ? 'all' : tab));
  };

  const handleExportCsv = () => {
    downloadCsvFile(
      'CityFix_Bao_Cao_Don_Vi',
      [
        'Mã hồ sơ',
        'Khẩn cấp SOS',
        'Danh mục',
        'Nội dung phản ánh',
        'Địa chỉ',
        'Cán bộ kỹ thuật',
        'Độ ưu tiên',
        'Trạng thái',
        'Ngày tiếp nhận',
      ],
      displayedTickets.map((t) => [
        t.id || t.ticketId || '',
        isManagerTicketSosActive(t) ? 'Khẩn cấp · SOS' : 'Bình thường',
        t.categoryName || 'Sự cố hạ tầng',
        t.description || '',
        t.address || 'Chưa cập nhật',
        getTicketAssigneeDisplay(t) || 'Chưa phân công',
        priorityInfo(t.priority || t.subCategories?.[0]?.priority || 'LOW').label,
        statusInfo(t.status as any).label,
        formatVnDateTime(t.createdAt, ''),
      ])
    );
    message.success(`Đã xuất ${displayedTickets.length} hồ sơ (.csv) thành công!`);
  };

  const handleExportExcel = () => {
    const deptTitle = departmentLabel || 'Cơ quan đô thị phụ trách';
    downloadExcelReport(
      'CityFix_Tong_Quan_Don_Vi',
      `Báo cáo điều hành đơn vị — ${deptTitle}`,
      `${deptTitle} • Người xuất: ${currentUser.fullName || 'Quản lý điều phối'}`,
      [
        {
          heading: '1. Tổng hợp chỉ số xử lý của đơn vị',
          headers: ['Chỉ tiêu', 'Số lượng', 'Tỷ lệ / Ghi chú'],
          rows: [
            ['Tổng hồ sơ tiếp nhận', tickets.length, '100% hồ sơ thuộc phạm vi quản lý'],
            ['Sự cố khẩn cấp đang mở (SOS)', activeSosTickets.length, 'Cần ưu tiên điều phối và xử lý ngay'],
            ['Chờ điều phối / giao việc', pendingDispatchTickets.length, `${resolutionMetrics.unassignedPct}% tổng số hồ sơ`],
            ['Đang xử lý tại hiện trường', inProgressTickets.length, `${resolutionMetrics.inProgressPct}% tổng số hồ sơ`],
            ['Chờ nghiệm thu (đã giải quyết)', resolvedTickets.length, `${resolutionMetrics.resolvedPct}% tổng số hồ sơ`],
            ['Đã hoàn thành chính thức', completedTickets.length, `${resolutionMetrics.completedPct}% tổng số hồ sơ`],
          ],
        },
        {
          heading: '2. Danh sách nhân sự & khối lượng công việc',
          headers: ['Họ và tên', 'Vai trò', 'Số điện thoại / Email', 'Số hồ sơ đang xử lý'],
          rows: enrichedStaffList.map((s) => [
            s.fullName || 'Cán bộ kỹ thuật',
            s.displayRole,
            s.phoneNumber || s.email || '—',
            s.activeCount,
          ]),
        },
        {
          heading: '3. Danh sách hồ sơ theo bộ lọc hiện tại',
          headers: ['Mã hồ sơ', 'SOS', 'Danh mục', 'Nội dung', 'Địa chỉ', 'Cán bộ kỹ thuật', 'Trạng thái', 'Ngày tạo'],
          rows: displayedTickets.map((t) => [
            t.id || t.ticketId || '',
            isManagerTicketSosActive(t) ? 'SOS' : '—',
            t.categoryName || 'Sự cố hạ tầng',
            t.description || '',
            t.address || 'Chưa cập nhật',
            getTicketAssigneeDisplay(t) || 'Chưa phân công',
            statusInfo(t.status as any).label,
            formatVnDateTime(t.createdAt, ''),
          ]),
        },
      ]
    );
    message.success('Đã xuất báo cáo tổng quan (.xls) thành công!');
  };

  const activeFilterLabel: Record<TabKey, string> = {
    all: 'Tất cả hồ sơ đơn vị',
    sos: 'Hồ sơ đang khẩn cấp · SOS',
    INITIATED: 'Hồ sơ chờ duyệt',
    ASSIGNED: 'Hồ sơ đã phân công',
    IN_PROGRESS: 'Hồ sơ đang xử lý hiện trường',
    RESOLVED: 'Hồ sơ đã giải quyết (chờ nghiệm thu)',
    COMPLETED: 'Hồ sơ hoàn thành',
    REJECTED: 'Hồ sơ từ chối',
    CANCELLED: 'Hồ sơ đã hủy',
  };

  return (
    <div className={PAGE_CONTAINER}>
      {/* 1. HEADER */}
      <PageHeader
        title="Tổng quan"
        badges={
          <>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200 inline-flex items-center gap-1.5">
              <BuildingIcon className="w-3.5 h-3.5 text-orange-600" />
              {departmentLabel || 'Cơ quan phụ trách'}
            </span>
            {currentUser.managementLevel && (
              <DeptLevelBadge level={currentUser.managementLevel} />
            )}
            {activeSosTickets.length > 0 && <SosBadge size="sm" />}
          </>
        }
        subtitle={
          <>
            Xin chào, <strong className="text-slate-800">{currentUser.fullName || 'Quản lý điều phối'}</strong> • Giám sát tiếp nhận, phân công cán bộ kỹ thuật và nghiệm thu hồ sơ của đơn vị
          </>
        }
        actions={
          <>
            <span className="text-[12px] text-slate-400 hidden sm:inline mr-1">
              Cập nhật: <strong className="text-slate-600 font-semibold">{lastRefreshed}</strong>
            </span>

            <button
              onClick={fetchDashboardData}
              disabled={loading}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshIcon className={`w-3.5 h-3.5 text-slate-500 ${loading ? 'animate-spin text-orange-500' : ''}`} />
              <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
            </button>

            <button
              onClick={handleExportCsv}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Xuất CSV
            </button>

            <button
              onClick={handleExportExcel}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Xuất báo cáo (.xls)
            </button>

            <button
              onClick={onViewAll}
              className="h-9 px-3.5 text-[12px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors shadow-2xs cursor-pointer"
            >
              Quản lý hồ sơ ({tickets.length}) →
            </button>
          </>
        }
      />

      {/* 2. PROMINENT SOS EMERGENCY COMMAND BANNER */}
      {activeSosTickets.length > 0 && (
        <div className="relative overflow-hidden rounded-2xl border-2 border-red-400 bg-gradient-to-r from-red-50 via-red-50/95 to-white p-4 sm:px-5 shadow-sm">
          <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-red-600" />
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 pl-1">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <SosBadge size="md" />
                <span className="text-[14px] font-bold text-red-950">
                  Cảnh báo khẩn cấp: Có {activeSosTickets.length} hồ sơ đang SOS cần ưu tiên xử lý ngay!
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {activeSosTickets.slice(0, 5).map((t) => {
                  const tid = t.id || t.ticketId || '';
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => onOpenTicket(t)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-red-600 text-red-800 hover:text-white border border-red-300 hover:border-red-600 text-[11px] font-semibold transition-colors cursor-pointer shadow-2xs"
                      title={t.address || t.description}
                    >
                      <span className="font-mono-cf font-bold">#{tid.slice(0, 8)}</span>
                      <span className="truncate max-w-[180px] opacity-85">
                        {t.categoryName || t.address || 'Xem chi tiết'}
                      </span>
                      <span>→</span>
                    </button>
                  );
                })}
                {activeSosTickets.length > 5 && (
                  <span className="text-[11px] font-bold text-red-700 px-1">
                    +{activeSosTickets.length - 5} hồ sơ SOS khác
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 self-start lg:self-center flex-shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'sos' ? 'all' : 'sos')}
                className={`h-9 px-4 rounded-xl text-[12px] font-bold transition-all cursor-pointer shadow-xs ${
                  activeTab === 'sos'
                    ? 'bg-red-800 text-white ring-2 ring-red-400'
                    : 'bg-red-600 hover:bg-red-700 text-white'
                }`}
              >
                {activeTab === 'sos'
                  ? `Đang lọc SOS (${activeSosTickets.length}) · Bỏ lọc`
                  : `Lọc toàn bộ SOS (${activeSosTickets.length}) →`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. 7 THẺ ĐỦ TRẠNG THÁI TRÊN CÙNG 1 HÀNG NGANG (ĐÃ GỘP ĐÃ PHÂN CÔNG VÀO ĐANG XỬ LÝ) */}
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 xl:gap-2.5">
          {[
            {
              label: 'Tổng hồ sơ',
              val: tickets.length,
              sub: `Hoàn thành: ${resolutionMetrics.completedPct}%`,
              tab: 'all' as TabKey,
            },
            {
              label: 'Chờ duyệt',
              val: pendingDispatchTickets.length,
              sub: 'Chờ điều phối',
              tab: 'INITIATED' as TabKey,
            },
            {
              label: 'Đang xử lý',
              val: inProgressTickets.length,
              sub: 'Tại hiện trường',
              tab: 'IN_PROGRESS' as TabKey,
            },
            {
              label: 'Đã giải quyết',
              val: resolvedTickets.length,
              sub: 'Chờ nghiệm thu',
              tab: 'RESOLVED' as TabKey,
            },
            {
              label: 'Hoàn thành',
              val: completedTickets.length,
              sub: 'Đã đóng hồ sơ',
              tab: 'COMPLETED' as TabKey,
            },
            {
              label: 'Từ chối',
              val: rejectedOnlyTickets.length,
              sub: 'Không hợp lệ',
              tab: 'REJECTED' as TabKey,
            },
            {
              label: 'Đã hủy',
              val: cancelledOnlyTickets.length,
              sub: 'Hồ sơ đã hủy',
              tab: 'CANCELLED' as TabKey,
            },
          ].map((kpi) => {
            const isSelected = activeTab === kpi.tab;
            return (
              <button
                key={kpi.tab}
                type="button"
                title={`${kpi.label}: ${kpi.val} hồ sơ (${kpi.sub})`}
                onClick={() => handleCardSelect(kpi.tab)}
                className={`${STATUS_CARD_BASE} ${
                  isSelected ? STATUS_CARD_ACTIVE : STATUS_CARD_INACTIVE
                }`}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <span className={`${KPI_LABEL} truncate`}>{kpi.label}</span>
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
                    {loading ? '...' : kpi.val}
                  </span>
                  <span className="text-[10.5px] text-slate-400">hồ sơ</span>
                </div>

                <div
                  className={`text-[10px] leading-3.5 pt-1.5 border-t border-slate-100 truncate w-full ${
                    isSelected ? 'text-orange-700 font-medium' : 'text-slate-400'
                  }`}
                >
                  {kpi.sub}
                </div>
              </button>
            );
          })}
        </div>

        {/* Thanh tiến độ giải quyết tổng thể (Đồng bộ sắc độ Cam - Slate với Admin & Staff) */}
        <div className="bg-white border border-slate-200 rounded-2xl px-5 py-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 space-y-1.5">
            <div className="flex items-center justify-between text-[12px] flex-wrap gap-2">
              <span className="font-bold text-slate-800">Tiến độ giải quyết của đơn vị</span>
              <div className="flex items-center gap-3 flex-wrap text-[11px] font-semibold text-slate-600">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Hoàn thành: <strong className="text-slate-900">{completedTickets.length}</strong> ({resolutionMetrics.completedPct}%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-orange-400" />
                  Chờ nghiệm thu: <strong className="text-slate-900">{resolvedTickets.length}</strong> ({resolutionMetrics.resolvedPct}%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-orange-300" />
                  Đang xử lý: <strong className="text-slate-900">{inProgressTickets.length}</strong> ({resolutionMetrics.inProgressPct}%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-slate-300" />
                  Chờ điều phối: <strong className="text-slate-900">{pendingDispatchTickets.length}</strong> ({resolutionMetrics.unassignedPct}%)
                </span>
                {rejectedTickets.length > 0 && (
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-red-400" />
                    Từ chối / Hủy: <strong className="text-slate-900">{rejectedTickets.length}</strong> ({resolutionMetrics.rejectedPct}%)
                  </span>
                )}
              </div>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex gap-0.5">
              <div
                title={`Hoàn thành: ${completedTickets.length}`}
                className="h-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${resolutionMetrics.completedPct}%` }}
              />
              <div
                title={`Chờ nghiệm thu: ${resolvedTickets.length}`}
                className="h-full bg-orange-400 transition-all duration-500"
                style={{ width: `${resolutionMetrics.resolvedPct}%` }}
              />
              <div
                title={`Đang xử lý: ${inProgressTickets.length}`}
                className="h-full bg-orange-300 transition-all duration-500"
                style={{ width: `${resolutionMetrics.inProgressPct}%` }}
              />
              <div
                title={`Chờ điều phối: ${pendingDispatchTickets.length}`}
                className="h-full bg-slate-300 transition-all duration-500"
                style={{ width: `${resolutionMetrics.unassignedPct}%` }}
              />
              {rejectedTickets.length > 0 && (
                <div
                  title={`Từ chối / Hủy: ${rejectedTickets.length}`}
                  className="h-full bg-red-400 transition-all duration-500"
                  style={{ width: `${resolutionMetrics.rejectedPct}%` }}
                />
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-[11px] flex-shrink-0 border-t sm:border-t-0 sm:border-l border-slate-100 pt-2 sm:pt-0 sm:pl-4">
            <button
              type="button"
              onClick={() => onGoStaff?.()}
              className="px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold border border-orange-200 transition-colors cursor-pointer"
            >
              {totalStaffCount} cán bộ kỹ thuật
            </button>
            {activeSosTickets.length > 0 && (
              <button
                type="button"
                onClick={() => handleCardSelect('sos')}
                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold shadow-2xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                {activeSosTickets.length} SOS khẩn cấp
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4. MAIN 2-COLUMN WORKSPACE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (7/12): DANH SÁCH HỒ SƠ THEO BỘ LỌC */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs flex flex-col justify-between">
          <div className="p-4 sm:px-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={SECTION_TITLE}>{activeFilterLabel[activeTab]}</h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    activeTab === 'sos'
                      ? 'bg-red-600 text-white border-red-700'
                      : 'bg-orange-50 text-orange-700 border-orange-200'
                  }`}
                >
                  {displayedTickets.length} hồ sơ
                </span>
              </div>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Bấm vào hồ sơ để xem chi tiết tiến độ hoặc điều phối xử lý
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-60">
                <SearchIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Tìm mã, nội dung, địa chỉ, cán bộ..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-8 pr-7 py-1.5 text-[12px] bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-orange-500 transition-colors"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>

              {(activeTab !== 'all' || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('all');
                    setSearch('');
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-orange-600 hover:text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 transition-colors cursor-pointer"
                >
                  ✕ Đặt lại
                </button>
              )}
            </div>
          </div>

          {/* Ticket Rows */}
          <div className="divide-y divide-slate-100">
            {visibleTickets.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-xs">
                {loading ? 'Đang đồng bộ toàn bộ hồ sơ...' : 'Không có hồ sơ nào phù hợp với bộ lọc hiện tại'}
              </div>
            ) : (
              visibleTickets.map((t) => {
                const ticketId = t.id || t.ticketId || '';
                const si = statusInfo(t.status as any);
                const pi = priorityInfo(t.priority || t.subCategories?.[0]?.priority || 'LOW');
                const isSos = isManagerTicketSosActive(t);
                const isClosedSos = !isSos && hasTicketSosFlag(t);
                const assigneeDisplay = getTicketAssigneeDisplay(t);
                const isPendingDispatch = ['INITIATED', 'PENDING_REVIEW', 'OPEN', 'PENDING'].includes(
                  normStatus(t.status)
                );

                const catName =
                  t.categoryName ||
                  (Array.isArray(t.subCategories) &&
                    (t.subCategories[0]?.name || (t.subCategories[0] as any)?.subCategoryName)) ||
                  'Sự cố hạ tầng';

                return (
                  <div
                    key={ticketId}
                    onClick={() => onOpenTicket(t)}
                    className={`p-4 sm:px-5 transition-colors cursor-pointer group flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isSos ? SOS_CARD_ROW_CLASS : 'hover:bg-orange-50/40'
                    }`}
                  >
                    {isSos && <SosLeftAccentBar />}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Cột #ID cố định độ rộng w-[96px] -> thông tin kế bên thẳng hàng tuyệt đối */}
                        <TicketIdBadge id={ticketId} isSos={isSos} isClosedSos={isClosedSos} />
                        {t.managementLevel && <DeptLevelBadge level={t.managementLevel} />}

                        {assigneeDisplay ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                            <UserIcon className="w-3 h-3 text-slate-400" />
                            <span>{assigneeDisplay}</span>
                          </span>
                        ) : isPendingDispatch ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                            Chờ điều phối
                          </span>
                        ) : null}
                      </div>

                      <p
                        className={`text-[13px] font-bold transition-colors truncate ${
                          isSos
                            ? 'text-red-950 group-hover:text-red-700'
                            : 'text-slate-900 group-hover:text-orange-600'
                        }`}
                      >
                        {t.description || catName}
                      </p>

                      <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1 truncate max-w-[260px]">
                          <MapPinIcon className={`w-3 h-3 flex-shrink-0 ${isSos ? 'text-red-600' : 'text-orange-500'}`} />
                          <span className={isSos ? 'text-red-800/85 font-medium' : ''}>
                            {t.address || 'Chưa cập nhật địa chỉ'}
                          </span>
                        </span>
                        <span>•</span>
                        <span className="font-mono-cf text-[10px]">
                          {formatVnDateTime(t.createdAt, 'Vừa xong')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0 self-end sm:self-auto">
                      {isSos ? (
                        <SosBadge size="sm" />
                      ) : isClosedSos ? (
                        <span className="inline-flex items-center whitespace-nowrap text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                          SOS · Đã đóng
                        </span>
                      ) : (
                        <PriorityBadge priority={t.priority || t.subCategories?.[0]?.priority || 'LOW'} size="xs" />
                      )}

                      <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 whitespace-nowrap ${si.cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${si.dot}`} />
                        {si.label}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Thanh phân trang đầy đủ để xem trọn vẹn 100% hồ sơ của từng thẻ */}
          <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[12px]">
            <div className="flex items-center gap-2 flex-wrap text-slate-500">
              <span>
                Hiển thị{' '}
                <strong className="text-slate-800">
                  {displayedTickets.length === 0
                    ? 0
                    : showAllInList
                    ? `1–${displayedTickets.length}`
                    : `${(safePage - 1) * DASHBOARD_PAGE_SIZE + 1}–${Math.min(
                        safePage * DASHBOARD_PAGE_SIZE,
                        displayedTickets.length
                      )}`}
                </strong>{' '}
                / <strong className="text-slate-800">{displayedTickets.length}</strong> hồ sơ
              </span>
              {displayedTickets.length > DASHBOARD_PAGE_SIZE && (
                <button
                  type="button"
                  onClick={() => setShowAllInList((v) => !v)}
                  className="text-[11px] font-semibold text-orange-600 hover:text-orange-700 underline cursor-pointer"
                >
                  {showAllInList ? 'Thu gọn theo trang' : `Xem tất cả ${displayedTickets.length} hồ sơ`}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {!showAllInList && totalListPages > 1 && (
                <div className="flex items-center gap-1 mr-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    Trước
                  </button>
                  <span className="px-2 text-[11px] font-semibold text-slate-600">
                    Trang {safePage}/{totalListPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalListPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalListPages, p + 1))}
                    className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    Sau
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onViewAll}
                className="font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
              >
                Mở trang Quản lý hồ sơ →
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5/12): DISPATCH QUEUE & STAFF WORKLOAD */}
        <div className="xl:col-span-5 space-y-5">
          {/* 1. DISPATCH QUEUE */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h3 className={SECTION_TITLE}>Hàng đợi cần điều phối</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Hồ sơ mới tiếp nhận đang chờ duyệt và phân công cán bộ kỹ thuật
                </p>
              </div>

              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 flex-shrink-0">
                {pendingDispatchTickets.length} chờ điều phối
              </span>
            </div>

            {pendingDispatchTickets.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs flex flex-col items-center gap-1">
                <CheckCircleIcon className="w-5 h-5 text-emerald-500" />
                <span className="font-semibold text-slate-700 mt-1">Không còn hồ sơ chờ điều phối</span>
                <span className="text-[11px]">Tất cả hồ sơ tiếp nhận đã được duyệt và phân công</span>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto scrollbar-thin">
                  {pendingDispatchTickets.map((t) => {
                    const ticketId = t.id || t.ticketId || '';
                    const pi = priorityInfo(t.priority || t.subCategories?.[0]?.priority || 'LOW');
                    const isSos = isManagerTicketSosActive(t);

                    return (
                      <div
                        key={ticketId}
                        onClick={() => (onGoDispatch ? onGoDispatch() : onOpenTicket(t))}
                        className={`p-3.5 px-5 transition-colors cursor-pointer flex items-center justify-between gap-3 group ${
                          isSos ? SOS_CARD_ROW_CLASS : 'hover:bg-orange-50/30'
                        }`}
                      >
                        {isSos && <SosLeftAccentBar />}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <TicketIdBadge id={ticketId} isSos={isSos} />
                            {isSos ? (
                              <SosBadge size="sm" />
                            ) : (
                              <PriorityBadge
                                priority={t.priority || t.subCategories?.[0]?.priority || 'LOW'}
                                size="xs"
                              />
                            )}
                          </div>
                          <p
                            className={`text-[12px] font-bold truncate mt-0.5 transition-colors ${
                              isSos
                                ? 'text-red-950 group-hover:text-red-700'
                                : 'text-slate-900 group-hover:text-orange-600'
                            }`}
                          >
                            {t.categoryName || t.description || 'Sự cố cần điều phối'}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">
                            {t.address || 'Chưa cập nhật địa chỉ'}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onGoDispatch) onGoDispatch();
                            else onOpenTicket(t);
                          }}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors flex-shrink-0 cursor-pointer ${
                            isSos
                              ? 'bg-red-600 hover:bg-red-700 text-white shadow-2xs'
                              : 'text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200'
                          }`}
                        >
                          {isSos ? 'Điều phối khẩn →' : 'Điều phối →'}
                        </button>
                      </div>
                    );
                  })}
                </div>
                {onGoDispatch && (
                  <div className="px-5 py-2.5 bg-slate-50/70 border-t border-slate-100 text-right">
                    <button
                      type="button"
                      onClick={onGoDispatch}
                      className="text-[11px] font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
                    >
                      Mở bàn điều phối & duyệt hồ sơ →
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* 2. STAFF WORKLOAD (ĐỒNG BỘ TÔNG CAM - SLATE) */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 pt-4 pb-3 border-b border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className={SECTION_TITLE}>Đội ngũ cán bộ đơn vị</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Theo dõi khối lượng công việc của nhân sự trực thuộc
                  </p>
                </div>

                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                  {totalStaffCount} cán bộ kỹ thuật
                </span>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setStaffFilter('all')}
                  className={`flex-1 py-1 rounded-lg transition-colors text-center cursor-pointer ${
                    staffFilter === 'all'
                      ? 'bg-white text-orange-600 shadow-2xs font-bold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Tất cả ({enrichedStaffList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStaffFilter('staff')}
                  className={`flex-1 py-1 rounded-lg transition-colors text-center cursor-pointer ${
                    staffFilter === 'staff'
                      ? 'bg-white text-orange-600 shadow-2xs font-bold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Cán bộ kỹ thuật ({totalStaffCount})
                </button>
                <button
                  type="button"
                  onClick={() => setStaffFilter('manager')}
                  className={`flex-1 py-1 rounded-lg transition-colors text-center cursor-pointer ${
                    staffFilter === 'manager'
                      ? 'bg-white text-orange-600 shadow-2xs font-bold'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Quản lý điều phối ({totalManagerCount})
                </button>
              </div>
            </div>

            {filteredStaffList.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs">
                Không tìm thấy nhân sự nào trong nhóm này
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto scrollbar-thin">
                {filteredStaffList.map((staff, idx) => (
                  <div
                    key={staff.userId || staff.email || idx}
                    onClick={() => onGoStaff?.()}
                    className="p-3.5 px-5 flex items-center justify-between gap-3 hover:bg-orange-50/30 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-xl font-bold text-xs flex items-center justify-center border flex-shrink-0 ${
                          staff.isStaff
                            ? 'bg-orange-50 text-orange-700 border-orange-200'
                            : 'bg-orange-600 text-white border-orange-600'
                        }`}
                      >
                        {(staff.fullName || 'CB').slice(0, 2).toUpperCase()}
                      </div>

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-[12px] font-bold text-slate-900 truncate">
                            {staff.fullName || 'Cán bộ kỹ thuật'}
                          </p>
                          <span className="text-[10px] font-medium text-slate-400">
                            • {staff.displayRole}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-slate-400 truncate">
                          {staff.phoneNumber ? (
                            <span className="flex items-center gap-1 text-slate-500 font-mono-cf">
                              <PhoneIcon className="w-3 h-3 text-slate-400" />
                              {staff.phoneNumber}
                            </span>
                          ) : (
                            <span>{staff.email}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                          staff.activeCount > 0
                            ? 'bg-orange-50 text-orange-700 border-orange-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            staff.activeCount > 0 ? 'bg-orange-500' : 'bg-emerald-500'
                          }`}
                        />
                        {staff.activeCount > 0 ? `${staff.activeCount} việc đang làm` : 'Sẵn sàng'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="px-5 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>
                Nhân sự trực ca: <strong className="text-slate-800">{totalStaffCount} cán bộ kỹ thuật</strong>
              </span>
              {onGoStaff && (
                <button
                  type="button"
                  onClick={onGoStaff}
                  className="text-orange-600 hover:text-orange-700 font-bold cursor-pointer"
                >
                  Xem danh bạ & cơ quan →
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
