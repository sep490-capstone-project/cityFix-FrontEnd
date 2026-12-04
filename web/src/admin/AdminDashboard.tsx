import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { message } from 'antd';
import {
  Ticket,
  Department,
  statusInfo,
  priorityInfo,
} from '../data';
import {
  getAccessToken,
  fetchAllDepartmentsForAdmin,
  fetchSystemLocationsForAdmin,
  SystemLocationPair,
  matchesSearch,
  matchesLocation,
  normalizeLocationKey,
  getAdminDashboardSummary,
  fetchAllAdminTicketsComplete,
  AdminDashboardSummaryResponse,
  subscribeWebSocketNotification,
} from '../services';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { formatVnTime } from '../utils/datetime';
import { PriorityBadge } from '../components/StatusBadges';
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
  isTicketActiveSos,
} from '../components/PageHeader';

interface Props {
  onOpenTicket: (id: string, ticketObj?: Ticket) => void;
  onViewAll?: () => void;
}

type TicketTabKey =
  | 'all'
  | 'INITIATED'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'critical';
type DeptLevelTab = 'ALL' | 'CITY' | 'WARD';

export default function AdminDashboard({ onOpenTicket, onViewAll }: Props) {
  const [summary, setSummary] = useState<AdminDashboardSummaryResponse | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [systemLocations, setSystemLocations] = useState<SystemLocationPair[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('Vừa xong');

  // Bộ lọc cho cột Danh sách Hồ sơ mới nhất
  const [activeTab, setActiveTab] = useState<TicketTabKey>('all');
  const [filterSearch, setFilterSearch] = useState('');
  const [filterDept, setFilterDept] = useState('ALL');
  const [filterProvince, setFilterProvince] = useState('ALL');
  const [filterWard, setFilterWard] = useState('ALL');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 7;

  // Bộ lọc cho cột Tình trạng Giải quyết theo Đơn vị
  const [deptSearch, setDeptSearch] = useState('');
  const [deptLevelFilter, setDeptLevelFilter] = useState<DeptLevelTab>('ALL');

  const loadDashboardData = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const [summaryRes, deptsRes, locsRes] = await Promise.all([
        getAdminDashboardSummary().catch((err) => {
          console.warn('Lỗi tải summary dashboard:', err);
          return null;
        }),
        fetchAllDepartmentsForAdmin(),
        fetchSystemLocationsForAdmin(),
      ]);

      if (summaryRes) {
        setSummary(summaryRes);
      }

      const mappedDepts: Department[] = deptsRes || [];
      setDepartments(mappedDepts);
      setSystemLocations(locsRes || []);

      const allTickets = await fetchAllAdminTicketsComplete(mappedDepts).catch((err) => {
        console.warn('Lỗi tải toàn bộ hồ sơ hệ thống:', err);
        return null;
      });

      if (Array.isArray(allTickets)) {
        setTickets(allTickets);
      } else {
        setTickets([]);
      }

      if (!summaryRes && !allTickets) {
        setErrorMsg('Không thể tải dữ liệu tổng quan từ máy chủ. Vui lòng thử lại.');
      }

      setLastRefreshed(formatVnTime(new Date()));
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Lỗi tải dữ liệu tổng quan hệ thống.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadDashboardData();
      }, 1500);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [loadDashboardData]);

  // ── Phân tách đủ 7 trạng thái thực tế không giao nhau (Tổng = tổng 7 trạng thái 100%) ─────
  const initiatedList = useMemo(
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
          ].includes(t.status),
      ),
    [tickets],
  );
  const assignedList = useMemo(
    () => tickets.filter((t) => t.status === 'ASSIGNED' || t.status === 'OPEN'),
    [tickets],
  );
  const inProgressOnlyList = useMemo(
    () => tickets.filter((t) => t.status === 'IN_PROGRESS'),
    [tickets],
  );
  const resolvedOnlyList = useMemo(
    () => tickets.filter((t) => t.status === 'RESOLVED'),
    [tickets],
  );
  const completedOnlyList = useMemo(
    () => tickets.filter((t) => t.status === 'COMPLETED'),
    [tickets],
  );
  const rejectedOnlyList = useMemo(
    () => tickets.filter((t) => t.status === 'REJECTED'),
    [tickets],
  );
  const cancelledOnlyList = useMemo(
    () => tickets.filter((t) => t.status === 'CANCELLED'),
    [tickets],
  );
  const activeSosList = useMemo(
    () => tickets.filter((t) => isTicketActiveSos(t)),
    [tickets],
  );
  const criticalList = useMemo(
    () => tickets.filter((t) => hasTicketSosFlag(t)),
    [tickets],
  );

  // Số liệu KPI đồng bộ 100% từ tập hồ sơ đầy đủ (fallback sang summary khi đang tải)
  const hasLoadedTickets = tickets.length > 0 || !summary?.ticketSummary;
  const initiatedCount = hasLoadedTickets
    ? initiatedList.length
    : summary?.ticketSummary?.initiatedTickets ?? 0;
  const assignedCount = hasLoadedTickets
    ? assignedList.length
    : summary?.ticketSummary?.assignedTickets ?? 0;
  const inProgressOnlyCount = hasLoadedTickets
    ? inProgressOnlyList.length
    : summary?.ticketSummary?.inProgressTickets ?? 0;
  const resolvedOnlyCount = hasLoadedTickets
    ? resolvedOnlyList.length
    : summary?.ticketSummary?.resolvedTickets ?? 0;
  const completedOnlyCount = hasLoadedTickets
    ? completedOnlyList.length
    : summary?.ticketSummary?.completedTickets ?? 0;
  const rejectedOnlyCount = hasLoadedTickets
    ? rejectedOnlyList.length
    : summary?.ticketSummary?.rejectedTickets ?? 0;
  const cancelledOnlyCount = hasLoadedTickets
    ? cancelledOnlyList.length
    : summary?.ticketSummary?.cancelledTickets ?? 0;

  const pendingTickets = initiatedCount;
  const inProgressTickets = assignedCount + inProgressOnlyCount;
  const completedTickets = resolvedOnlyCount + completedOnlyCount;
  const rejectedTickets = rejectedOnlyCount + cancelledOnlyCount;
  const totalTickets =
    initiatedCount +
    assignedCount +
    inProgressOnlyCount +
    resolvedOnlyCount +
    completedOnlyCount +
    rejectedOnlyCount +
    cancelledOnlyCount;

  const unassignedCount = hasLoadedTickets
    ? tickets.filter((t) => !t.departmentId && !['REJECTED', 'CANCELLED'].includes(t.status)).length
    : summary?.ticketSummary?.unassignedTickets ?? 0;
  const sosCount = activeSosList.length;

  const completionRate =
    totalTickets > 0 ? Math.round((completedTickets / totalTickets) * 100) : 0;
  const inProgressPct =
    totalTickets > 0 ? Math.round((inProgressTickets / totalTickets) * 100) : 0;
  const rejectedPct =
    totalTickets > 0 ? Math.round((rejectedTickets / totalTickets) * 100) : 0;
  const pendingPct =
    totalTickets > 0
      ? Math.max(0, 100 - completionRate - inProgressPct - rejectedPct)
      : 0;

  const totalDepts = summary?.configSummary?.totalDepartments ?? departments.length;
  const cityDeptsCount = departments.filter((d) => d.level === 'CITY').length;
  const wardDeptsCount = departments.filter((d) => d.level === 'WARD').length;

  const totalUsersCount = summary?.accountSummary?.totalUsers ?? 0;
  const activeUsersCount = summary?.accountSummary?.activeUsers ?? 0;
  const staffAndManagerCount =
    (summary?.accountSummary?.staffCount ?? 0) + (summary?.accountSummary?.managerCount ?? 0);

  const totalCategoriesCount = summary?.configSummary?.totalCategories ?? 0;
  const totalSubCategoriesCount = summary?.configSummary?.totalSubCategories ?? 0;
  const totalRoutingRulesCount = summary?.configSummary?.totalRoutingRules ?? 0;
  const totalStepsCount = summary?.configSummary?.totalSteps ?? 0;

  // Danh sách Tỉnh/Thành phố & Phường/Xã thực tế trích xuất từ API (100% không dùng mock)
  const actualProvinces = useMemo(() => {
    const map = new Map<string, string>();
    const addProv = (p?: string) => {
      if (!p || p === 'Chưa xác định') return;
      const key = normalizeLocationKey(p);
      if (!key) return;
      if (!map.has(key)) map.set(key, p);
    };
    systemLocations.forEach((loc) => addProv(loc.province));
    tickets.forEach((t) => addProv(t.province));
    return Array.from(map.values());
  }, [systemLocations, tickets]);

  const actualWards = useMemo(() => {
    const map = new Map<string, string>();
    const addWard = (p?: string, w?: string) => {
      if (!w || w === 'Chưa xác định') return;
      if (filterProvince !== 'ALL' && !matchesLocation(p, filterProvince)) return;
      const key = normalizeLocationKey(w);
      if (!key) return;
      if (!map.has(key)) map.set(key, w);
    };
    systemLocations.forEach((loc) => addWard(loc.province, loc.ward));
    tickets.forEach((t) => addWard(t.province, t.ward));
    return Array.from(map.values());
  }, [systemLocations, tickets, filterProvince]);

  // Lọc danh sách hồ sơ mới nhất theo card trạng thái đã chọn phía trên
  const filteredTickets = useMemo(() => {
    let base = tickets;
    if (activeTab === 'INITIATED') base = initiatedList;
    else if (activeTab === 'ASSIGNED') base = assignedList;
    else if (activeTab === 'IN_PROGRESS') base = inProgressOnlyList;
    else if (activeTab === 'RESOLVED') base = resolvedOnlyList;
    else if (activeTab === 'COMPLETED') base = completedOnlyList;
    else if (activeTab === 'REJECTED') base = rejectedOnlyList;
    else if (activeTab === 'CANCELLED') base = cancelledOnlyList;
    else if (activeTab === 'critical') base = criticalList;

    return base.filter((t) => {
      const q = filterSearch.trim();
      const shortId = t.ticketId.length > 10 ? `#${t.ticketId.slice(0, 8)}` : t.ticketId;
      const matchSearch =
        !q ||
        matchesSearch(t.ticketId, q) ||
        matchesSearch(shortId, q) ||
        matchesSearch(t.description, q) ||
        matchesSearch(t.categoryName, q) ||
        matchesSearch(t.subCategoryName, q) ||
        matchesSearch(t.address, q) ||
        matchesSearch(t.ward, q) ||
        matchesSearch(t.province, q) ||
        matchesSearch(t.departmentName, q) ||
        matchesSearch(t.assigneeName, q) ||
        matchesSearch(t.reporterName, q) ||
        matchesSearch(t.reporterPhone, q);

      const matchDept =
        filterDept === 'ALL'
          ? true
          : filterDept === 'UNASSIGNED'
          ? !t.departmentId
          : t.departmentId === filterDept;

      const matchProvince = matchesLocation(t.province, filterProvince);
      const matchWard = matchesLocation(t.ward, filterWard);

      return matchSearch && matchDept && matchProvince && matchWard;
    });
  }, [
    tickets,
    activeTab,
    initiatedList,
    assignedList,
    inProgressOnlyList,
    resolvedOnlyList,
    completedOnlyList,
    rejectedOnlyList,
    cancelledOnlyList,
    criticalList,
    filterSearch,
    filterDept,
    filterProvince,
    filterWard,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedTickets = filteredTickets.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Tiến độ xử lý theo từng cơ quan từ summary.departmentSummaries
  const deptProgress = useMemo(() => {
    const levelMap = new Map<string, 'CITY' | 'WARD'>();
    departments.forEach((d) => levelMap.set(d.departmentId, d.level));

    if (summary?.departmentSummaries && summary.departmentSummaries.length > 0) {
      return summary.departmentSummaries
        .map((ds) => {
          const deptId = String(ds.departmentId || '');
          const name = ds.departmentName || 'Chưa phân công';
          const isWardByName = /ubnd|phường|xã/i.test(name);
          const level = levelMap.get(deptId) || (isWardByName ? 'WARD' : 'CITY');
          const total = Number(ds.totalAssignedTickets ?? 0);
          const inProg = Number(ds.inProgressTickets ?? 0);
          const done = Number(ds.resolvedOrCompletedTickets ?? 0);
          const overdue = Number(ds.overdueTickets ?? 0);
          const pct =
            ds.resolutionRate != null
              ? Math.round(ds.resolutionRate)
              : total > 0
              ? Math.round((done / total) * 100)
              : 0;

          return {
            departmentId: deptId,
            name,
            level,
            total,
            inProg,
            done,
            overdue,
            pct,
          };
        })
        .sort((a, b) => b.total - a.total);
    }

    return departments
      .map((d) => {
        const dTickets = tickets.filter((t) => t.departmentId === d.departmentId);
        const done = dTickets.filter((t) => t.status === 'RESOLVED' || t.status === 'COMPLETED').length;
        const inProg = dTickets.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'ASSIGNED').length;
        const total = dTickets.length;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        return {
          departmentId: d.departmentId,
          name: d.name,
          level: d.level,
          total,
          done,
          inProg,
          overdue: 0,
          pct,
        };
      })
      .sort((a, b) => b.total - a.total);
  }, [summary, departments, tickets]);

  const filteredDepts = useMemo(() => {
    return deptProgress.filter((d) => {
      const matchLevel = deptLevelFilter === 'ALL' || d.level === deptLevelFilter;
      const q = deptSearch.trim();
      const matchName =
        !q ||
        matchesSearch(d.name, q) ||
        matchesSearch(d.departmentId, q);
      return matchLevel && matchName;
    });
  }, [deptProgress, deptLevelFilter, deptSearch]);

  // Xuất CSV & Excel đồng bộ với Manager & Staff
  const handleExportCsv = () => {
    downloadCsvFile(
      'CityFix_Tong_Quan_He_Thong',
      [
        'Mã hồ sơ',
        'Danh mục',
        'Nội dung phản ánh',
        'Địa chỉ',
        'Cơ quan phụ trách',
        'Độ ưu tiên',
        'Trạng thái',
        'Thời gian tạo',
      ],
      tickets.map((t) => [
        t.ticketId,
        t.categoryName || 'Chưa phân loại',
        t.description,
        t.address,
        t.departmentName || 'Chưa phân tuyến',
        priorityInfo(t.severity).label,
        statusInfo(t.status).label,
        t.createdAt,
      ]),
    );
    message.success('Đã xuất danh sách hồ sơ hệ thống (.csv) thành công!');
  };

  const handleExportExcel = () => {
    downloadExcelReport(
      'CityFix_Bao_Cao_Quan_Tri_He_Thong',
      'BÁO CÁO TỔNG QUAN QUẢN TRỊ HỆ THỐNG CITYFIX',
      `Tổng số hồ sơ: ${totalTickets} • Đã giải quyết: ${completedTickets} (${completionRate}%) • Cơ quan: ${totalDepts}`,
      [
        {
          heading: '1. Tổng hợp chỉ số vận hành toàn hệ thống',
          headers: ['Chỉ tiêu', 'Số lượng', 'Ghi chú'],
          rows: [
            ['Tổng số hồ sơ trên hệ thống', totalTickets, `Tỷ lệ hoàn tất: ${completionRate}%`],
            ['Hồ sơ đã hoàn tất (đã giải quyết & hoàn thành)', completedTickets, 'Đã giải quyết & Hoàn thành'],
            ['Hồ sơ đang xử lý', inProgressTickets, 'Đã phân công & Đang xử lý'],
            ['Hồ sơ chờ duyệt', pendingTickets, 'Mới tiếp nhận chờ duyệt'],
            ['Sự cố khẩn cấp (SOS)', sosCount, 'Ưu tiên điều phối'],
            ['Tổng số cơ quan phụ trách', totalDepts, `${cityDeptsCount} Cấp Thành phố • ${wardDeptsCount} Cấp Phường / Xã`],
            ['Tổng số tài khoản hệ thống', totalUsersCount, `${activeUsersCount} tài khoản đang hoạt động`],
          ],
        },
        {
          heading: '2. Tình trạng giải quyết theo cơ quan phụ trách',
          headers: ['Mã cơ quan', 'Tên cơ quan phụ trách', 'Cấp quản lý', 'Tổng hồ sơ', 'Đang xử lý', 'Đã hoàn tất', 'Tỷ lệ (%)'],
          rows: deptProgress.map((d) => [
            d.departmentId,
            d.name,
            d.level === 'CITY' ? 'Cấp Thành phố' : 'Cấp Phường / Xã',
            d.total,
            d.inProg,
            d.done,
            `${d.pct}%`,
          ]),
        },
      ],
    );
    message.success('Đã xuất báo cáo tổng quan (.xls) thành công!');
  };

  return (
    <div className={PAGE_CONTAINER}>
      {/* =========================================================================
          1. CLEAN COMMAND HEADER (ĐỒNG BỘ TOÀN HỆ THỐNG)
         ========================================================================= */}
      <PageHeader
        title="Tổng quan"
        badges={
          <>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Trực tuyến
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200 inline-flex items-center gap-1.5">
              Toàn hệ thống
            </span>
          </>
        }
        subtitle={
          <>
            Giám sát tập trung <strong className="text-slate-800">{totalDepts}</strong> cơ quan xử lý •{' '}
            <strong className="text-slate-800">{totalCategoriesCount}</strong> danh mục sự cố ({totalSubCategoriesCount} danh mục con) •{' '}
            <strong className="text-slate-800">{totalRoutingRulesCount}</strong> quy tắc định tuyến tự động
          </>
        }
        actions={
          <>
            <span className="text-[12px] text-slate-400 hidden sm:inline mr-1">
              Cập nhật: <strong className="text-slate-600 font-semibold">{lastRefreshed}</strong>
            </span>

            <button
              onClick={loadDashboardData}
              disabled={loading}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-slate-500'}`} />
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

            {onViewAll && (
              <button
                onClick={onViewAll}
                className="h-9 px-3.5 text-[12px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors shadow-2xs cursor-pointer"
              >
                Xem tất cả ({totalTickets}) →
              </button>
            )}
          </>
        }
      />

      {/* Thông báo lỗi nếu có */}
      {errorMsg && (
        <div className="px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            onClick={loadDashboardData}
            className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 font-semibold hover:bg-red-100 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* =========================================================================
          3. 8 THẺ ĐỦ TRẠNG THÁI TRÊN CÙNG 1 HÀNG NGANG (SCALE TINH GỌN, HOVER RÕ, KHÔNG BIẾN DẠNG)
         ========================================================================= */}
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 xl:gap-2.5">
          {[
            {
              key: 'all' as TicketTabKey,
              label: 'Tổng hồ sơ',
              val: totalTickets,
              sub: `Hoàn tất: ${completionRate}%`,
            },
            {
              key: 'INITIATED' as TicketTabKey,
              label: 'Chờ duyệt',
              val: initiatedCount,
              sub: unassignedCount > 0 ? `${unassignedCount} chưa gán đơn vị` : 'Chờ xét duyệt',
            },
            {
              key: 'ASSIGNED' as TicketTabKey,
              label: 'Đã phân công',
              val: assignedCount,
              sub: 'Đã giao đơn vị',
            },
            {
              key: 'IN_PROGRESS' as TicketTabKey,
              label: 'Đang xử lý',
              val: inProgressOnlyCount,
              sub: 'Tại hiện trường',
            },
            {
              key: 'RESOLVED' as TicketTabKey,
              label: 'Đã giải quyết',
              val: resolvedOnlyCount,
              sub: 'Chờ nghiệm thu',
            },
            {
              key: 'COMPLETED' as TicketTabKey,
              label: 'Hoàn thành',
              val: completedOnlyCount,
              sub: 'Đã đóng hồ sơ',
            },
            {
              key: 'REJECTED' as TicketTabKey,
              label: 'Từ chối',
              val: rejectedOnlyCount,
              sub: 'Không hợp lệ',
            },
            {
              key: 'CANCELLED' as TicketTabKey,
              label: 'Đã hủy',
              val: cancelledOnlyCount,
              sub: 'Hồ sơ đã hủy',
            },
          ].map((kpi) => {
            const isSelected = activeTab === kpi.key;
            return (
              <button
                key={kpi.key}
                type="button"
                title={`${kpi.label}: ${kpi.val} hồ sơ (${kpi.sub})`}
                onClick={() => {
                  setActiveTab(isSelected && kpi.key !== 'all' ? 'all' : kpi.key);
                  setPage(1);
                }}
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

        {/* Sơ đồ Phân bổ Tiến độ & Hạ Tầng Hệ Thống (Tông Cam & Slate hài hòa) */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="w-2 h-2 rounded-full bg-orange-500" />
                <h3 className={SECTION_TITLE}>Tiến độ giải quyết & năng lực vận hành toàn hệ thống</h3>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
                  {completionRate}% hoàn tất ({completedTickets}/{totalTickets})
                </span>
              </div>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Cơ cấu 100% hồ sơ trên hệ thống kết hợp thông tin cơ quan, nhân sự và quy trình xử lý
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setActiveTab(activeTab === 'critical' ? 'all' : 'critical');
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-xl font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  activeTab === 'critical'
                    ? 'bg-red-600 text-white border-red-700 ring-2 ring-red-500/20'
                    : sosCount > 0
                    ? 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-red-200 hover:text-red-600'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    activeTab === 'critical'
                      ? 'bg-white animate-ping'
                      : sosCount > 0
                      ? 'bg-red-600 animate-ping'
                      : 'bg-slate-400'
                  }`}
                />
                <span>
                  Khẩn cấp · SOS ({criticalList.length}
                  {sosCount > 0 && sosCount !== criticalList.length ? ` • ${sosCount} đang mở` : ''})
                </span>
              </button>

              <span className="px-2.5 py-1 rounded-xl bg-orange-50 text-orange-700 font-semibold border border-orange-200">
                {totalDepts} cơ quan ({cityDeptsCount} TP • {wardDeptsCount} Phường/Xã)
              </span>
              <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                {totalUsersCount} tài khoản ({staffAndManagerCount} cán bộ) • {totalStepsCount} bước
              </span>
            </div>
          </div>

          {/* Thanh Tiến Độ 4 Phân Đoạn Cộng Đủ 100% */}
          <div className="space-y-2.5">
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex gap-0.5">
              {completedTickets > 0 && (
                <div
                  title={`Đã hoàn tất (Đã giải quyết & Hoàn thành): ${completedTickets} hồ sơ (${completionRate}%)`}
                  className="h-full bg-orange-600 transition-all duration-500"
                  style={{ width: `${Math.max(2, completionRate)}%` }}
                />
              )}
              {inProgressTickets > 0 && (
                <div
                  title={`Đang xử lý: ${inProgressTickets} hồ sơ (${inProgressPct}%)`}
                  className="h-full bg-orange-400 transition-all duration-500"
                  style={{ width: `${Math.max(2, inProgressPct)}%` }}
                />
              )}
              {pendingTickets > 0 && (
                <div
                  title={`Chờ duyệt: ${pendingTickets} hồ sơ (${pendingPct}%)`}
                  className="h-full bg-slate-300 transition-all duration-500"
                  style={{ width: `${Math.max(2, pendingPct)}%` }}
                />
              )}
              {rejectedTickets > 0 && (
                <div
                  title={`Từ chối / Đã hủy: ${rejectedTickets} hồ sơ (${rejectedPct}%)`}
                  className="h-full bg-slate-200 transition-all duration-500"
                  style={{ width: `${Math.max(2, rejectedPct)}%` }}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-600" />
                Đã hoàn tất: <strong className="text-slate-900">{completedTickets}</strong> ({completionRate}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-400" />
                Đang xử lý: <strong className="text-slate-900">{inProgressTickets}</strong> ({inProgressPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                Chờ duyệt: <strong className="text-slate-900">{pendingTickets}</strong> ({pendingPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-200 border border-slate-300" />
                Từ chối / Đã hủy: <strong className="text-slate-900">{rejectedTickets}</strong> ({rejectedPct}%)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          4. WORKSPACE 2 CỘT CÂN ĐỐI (7/12 TRÁI — 5/12 PHẢI) GIỐNG MANAGER & STAFF
         ========================================================================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* CỘT TRÁI (7/12): DANH SÁCH HỒ SƠ MỚI NHẤT TOÀN HỆ THỐNG */}
        <div className="xl:col-span-7 bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs flex flex-col justify-between">
          <div className="p-4 sm:px-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={SECTION_TITLE}>Hồ sơ phản ánh mới nhất</h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
                  {filteredTickets.length} kết quả
                </span>
              </div>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Bấm vào thẻ trạng thái phía trên để lọc nhanh hoặc bấm vào từng hồ sơ để xem chi tiết
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <span className="text-gray-400 absolute left-3 top-2.5">
                  <SearchSmIcon />
                </span>
                <input
                  type="text"
                  placeholder="Tìm mã (#...), nội dung, danh mục, địa chỉ..."
                  value={filterSearch}
                  onChange={(e) => {
                    setFilterSearch(e.target.value);
                    setPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-1.5 text-[12px] bg-gray-50 border border-gray-200 rounded-xl outline-none focus:bg-white focus:border-orange-500 transition-colors"
                />
              </div>
            </div>
          </div>

          {/* Thanh lọc Địa bàn & Cơ quan (đã bỏ bộ lọc trạng thái trùng lặp bên dưới) */}
          <div className="px-5 py-2.5 border-b border-gray-100 bg-gray-50/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={filterProvince}
                onChange={(e) => {
                  setFilterProvince(e.target.value);
                  setFilterWard('ALL');
                  setPage(1);
                }}
                className="text-[11px] border border-gray-200 rounded-lg px-2.5 py-1 bg-white text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
              >
                <option value="ALL">Tất cả Tỉnh/TP ({actualProvinces.length})</option>
                {actualProvinces.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <select
                value={filterWard}
                onChange={(e) => {
                  setFilterWard(e.target.value);
                  setPage(1);
                }}
                className="text-[11px] border border-gray-200 rounded-lg px-2.5 py-1 bg-white text-gray-700 outline-none focus:border-orange-500 cursor-pointer max-w-[165px]"
              >
                <option value="ALL">Tất cả Phường/Xã ({actualWards.length})</option>
                {actualWards.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>

              <select
                value={filterDept}
                onChange={(e) => {
                  setFilterDept(e.target.value);
                  setPage(1);
                }}
                className="text-[11px] border border-gray-200 rounded-lg px-2.5 py-1 bg-white text-gray-700 outline-none focus:border-orange-500 cursor-pointer max-w-[175px]"
              >
                <option value="ALL">Tất cả cơ quan ({departments.length})</option>
                <option value="UNASSIGNED">Chưa phân tuyến</option>
                {departments.map((d) => (
                  <option key={d.departmentId} value={d.departmentId}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab(activeTab === 'critical' ? 'all' : 'critical');
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  activeTab === 'critical'
                    ? 'bg-red-600 text-white border-red-700 shadow-2xs'
                    : criticalList.length > 0
                    ? 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-red-200 hover:text-red-600'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    activeTab === 'critical'
                      ? 'bg-white animate-ping'
                      : sosCount > 0
                      ? 'bg-red-600 animate-ping'
                      : 'bg-slate-400'
                  }`}
                />
                <span>Khẩn cấp · SOS ({criticalList.length})</span>
              </button>

              {(filterSearch || activeTab !== 'all' || filterProvince !== 'ALL' || filterWard !== 'ALL' || filterDept !== 'ALL') && (
                <button
                  onClick={() => {
                    setFilterSearch('');
                    setActiveTab('all');
                    setFilterProvince('ALL');
                    setFilterWard('ALL');
                    setFilterDept('ALL');
                    setPage(1);
                  }}
                  className="text-[11px] text-orange-600 hover:text-orange-700 font-semibold px-2 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 border border-orange-200 cursor-pointer"
                >
                  ✕ Đặt lại
                </button>
              )}
            </div>
          </div>

          {/* Danh sách Hồ sơ — Căn thẳng hàng tuyệt đối #ID và Cơ quan phụ trách cho cả dòng SOS */}
          <div className="divide-y divide-slate-100">
            {pagedTickets.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-xs">
                {loading
                  ? 'Đang đồng bộ danh sách hồ sơ từ máy chủ...'
                  : 'Không có hồ sơ nào phù hợp với bộ lọc hiện tại.'}
              </div>
            ) : (
              pagedTickets.map((t) => {
                const si = statusInfo(t.status);
                const pi = priorityInfo(t.severity);
                const isSos = isTicketActiveSos(t);
                const isClosedSos = !isSos && hasTicketSosFlag(t);
                const deptName =
                  t.departmentName ||
                  departments.find((d) => d.departmentId === t.departmentId)?.name ||
                  'Chưa phân tuyến';

                return (
                  <div
                    key={t.ticketId}
                    onClick={() => onOpenTicket(t.ticketId, t)}
                    className={`p-4 sm:px-5 transition-colors cursor-pointer group flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isSos ? SOS_CARD_ROW_CLASS : 'hover:bg-orange-50/40'
                    }`}
                  >
                    {isSos && <SosLeftAccentBar />}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Cột #ID cố định độ rộng w-[96px] -> Cơ quan phụ trách luôn thẳng hàng tuyệt đối */}
                        <TicketIdBadge id={t.ticketId} isSos={isSos} isClosedSos={isClosedSos} />
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                            isSos
                              ? 'bg-white text-red-900 border-red-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {deptName}
                        </span>
                        {t.assigneeName && (
                          <span className="text-[11px] text-slate-500">
                            • Cán bộ kỹ thuật: <strong className="text-slate-700">{t.assigneeName}</strong>
                          </span>
                        )}
                      </div>

                      <p
                        className={`text-[13px] font-bold transition-colors truncate ${
                          isSos
                            ? 'text-red-950 group-hover:text-red-700'
                            : 'text-slate-900 group-hover:text-orange-600'
                        }`}
                      >
                        {t.description}
                      </p>

                      <div className="flex items-center gap-2 text-[11px] text-slate-400 truncate">
                        <span className="font-medium text-slate-600">{t.categoryName || 'Sự cố hạ tầng'}</span>
                        <span>•</span>
                        <span className="truncate">{t.address}</span>
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 flex-shrink-0">
                      <div className="flex items-center gap-1.5">
                        {isSos ? (
                          <SosBadge size="sm" />
                        ) : isClosedSos ? (
                          <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
                            SOS · Đã đóng
                          </span>
                        ) : (
                          <PriorityBadge priority={t.severity} size="xs" />
                        )}
                        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${si.cls}`}>
                          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${si.dot}`} />
                          {si.label}
                        </span>
                      </div>
                      <span className="font-mono-cf text-[11px] text-slate-400">{t.createdAt}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Phân trang */}
          <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/40 flex items-center justify-between text-xs text-gray-500">
            <span>
              Hiển thị{' '}
              <strong className="text-gray-800">
                {filteredTickets.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentPage * PAGE_SIZE, filteredTickets.length)}
              </strong>{' '}
              / <strong className="text-gray-800">{filteredTickets.length}</strong> hồ sơ
            </span>
            <div className="flex items-center gap-1.5">
              <button
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
              >
                ‹ Trước
              </button>
              <span className="px-2 font-mono text-[11px] font-semibold text-gray-700">
                {currentPage}/{totalPages}
              </span>
              <button
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
              >
                Sau ›
              </button>
            </div>
          </div>
        </div>

        {/* CỘT PHẢI (5/12): TÌNH TRẠNG GIẢI QUYẾT THEO ĐƠN VỊ */}
        <div className="xl:col-span-5 bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs flex flex-col">
          <div className="p-4 sm:px-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className={SECTION_TITLE}>
                Tình trạng giải quyết theo cơ quan
              </h2>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Tiến độ xử lý tại {filteredDepts.length}/{deptProgress.length} cơ quan phụ trách
              </p>
            </div>

            <div className="relative w-full sm:w-44">
              <span className="text-gray-400 absolute left-3 top-2.5">
                <SearchSmIcon />
              </span>
              <input
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                placeholder="Tìm tên cơ quan..."
                className="w-full pl-8 pr-3 py-1.5 text-[12px] bg-gray-50 border border-gray-200 rounded-xl outline-none focus:bg-white focus:border-orange-500 transition-colors"
              />
            </div>
          </div>

          {/* Filter Tabs Cấp Hành Chính + Chú giải màu đồng bộ 1-1 với thanh tiến độ */}
          <div className="px-5 py-2.5 border-b border-gray-100 bg-gray-50/50 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1 text-[11px] font-semibold">
                {(
                  [
                    { k: 'ALL', l: `Tất cả (${deptProgress.length})` },
                    { k: 'CITY', l: 'Cấp Thành phố' },
                    { k: 'WARD', l: 'Cấp Phường / Xã' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.k}
                    onClick={() => setDeptLevelFilter(tab.k)}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                      deptLevelFilter === tab.k
                        ? 'bg-orange-600 text-white font-bold shadow-2xs'
                        : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                    }`}
                  >
                    {tab.l}
                  </button>
                ))}
              </div>

              {filterDept !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterDept('ALL');
                    setPage(1);
                  }}
                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 transition-colors cursor-pointer"
                >
                  Bỏ lọc cơ quan ×
                </button>
              )}
            </div>

            {/* Legend chú giải màu khớp 100% với 3 phân đoạn thanh tiến độ */}
            <div className="flex items-center flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-orange-600" />
                <span>Đã xong</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                <span>Đang làm</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-slate-300" />
                <span>Chờ xử lý</span>
              </span>
            </div>
          </div>

          {/* Danh sách cơ quan */}
          <div className="p-4 space-y-2.5 max-h-[540px] overflow-y-auto scrollbar-thin">
            {filteredDepts.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-400">
                {loading ? 'Đang tải dữ liệu cơ quan...' : 'Không tìm thấy cơ quan phù hợp.'}
              </div>
            ) : (
              filteredDepts.map((d) => {
                const isSelected = Boolean(d.departmentId && filterDept === d.departmentId);
                const remaining = Math.max(0, d.total - d.done - d.inProg);
                const donePct = d.total > 0 ? Math.min(100, (d.done / d.total) * 100) : 0;
                const inProgPct =
                  d.total > 0 ? Math.min(100 - donePct, (d.inProg / d.total) * 100) : 0;

                return (
                  <div
                    key={d.departmentId || d.name}
                    onClick={() => {
                      if (d.departmentId) {
                        setFilterDept(isSelected ? 'ALL' : d.departmentId);
                        setPage(1);
                      }
                    }}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-orange-400 bg-orange-50/50 ring-1 ring-orange-400/25 shadow-2xs'
                        : d.total === 0
                        ? 'border-slate-100 bg-slate-50/40 hover:bg-white hover:border-slate-200'
                        : 'border-slate-200/80 bg-white hover:border-orange-200 hover:shadow-2xs'
                    }`}
                  >
                    {/* Hàng tiêu đề đơn vị + cảnh báo quá hạn (nếu có) + % hoàn thành */}
                    <div className="flex items-center justify-between text-xs mb-2.5 gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold flex-shrink-0 ${
                            d.level === 'CITY'
                              ? 'bg-orange-50 text-orange-700 border border-orange-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {d.level === 'CITY' ? 'Cấp TP' : 'Phường / Xã'}
                        </span>
                        <span
                          className={`font-bold truncate ${
                            d.total === 0 ? 'text-slate-600' : 'text-slate-800'
                          }`}
                        >
                          {d.name}
                        </span>
                        {isSelected && (
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-orange-600 text-white flex-shrink-0">
                            Đang lọc
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0">
                        {d.overdue > 0 && (
                          <span
                            title={`${d.overdue} hồ sơ quá hạn SLA (thuộc nhóm chưa hoàn thành)`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-600 border border-red-200"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                            {d.overdue} quá hạn
                          </span>
                        )}
                        <span
                          title="Tỷ lệ hồ sơ đã hoàn thành (Đã xong / Tổng giao)"
                          className={`font-mono-cf font-bold text-xs ${
                            d.total === 0
                              ? 'text-slate-400'
                              : d.pct === 100
                              ? 'text-orange-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {d.pct}%
                        </span>
                      </div>
                    </div>

                    {/* Thanh tiến độ: Cam đậm (Đã xong) + Vàng cam (Đang làm) + Xám (Chờ xử lý) */}
                    <div
                      className={`h-2 rounded-full overflow-hidden flex mb-2.5 ${
                        d.total === 0 ? 'bg-slate-100' : 'bg-slate-200/80'
                      }`}
                    >
                      {d.done > 0 && (
                        <div
                          title={`Đã xong: ${d.done}/${d.total} hồ sơ`}
                          className="h-full bg-orange-600 transition-all duration-500"
                          style={{ width: `${donePct}%` }}
                        />
                      )}
                      {d.inProg > 0 && (
                        <div
                          title={`Đang làm: ${d.inProg}/${d.total} hồ sơ`}
                          className={`h-full bg-amber-400 transition-all duration-500 ${
                            d.done > 0 ? 'border-l border-white/80' : ''
                          }`}
                          style={{ width: `${inProgPct}%` }}
                        />
                      )}
                    </div>

                    {/* Dòng thống kê số liệu khớp 1-1 với màu của thanh tiến độ */}
                    <div className="flex items-center justify-between text-[11px] gap-2 flex-wrap">
                      <span className="text-slate-500">
                        Tổng giao:{' '}
                        <strong className={d.total === 0 ? 'text-slate-400' : 'text-slate-800'}>
                          {d.total}
                        </strong>{' '}
                        hồ sơ
                      </span>

                      {d.total === 0 ? (
                        <span className="text-slate-400 text-[11px]">Chưa có hồ sơ</span>
                      ) : (
                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 text-slate-500">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                d.done > 0 ? 'bg-orange-600' : 'bg-slate-300'
                              }`}
                            />
                            <strong
                              className={d.done > 0 ? 'text-orange-700' : 'text-slate-400'}
                            >
                              {d.done}
                            </strong>{' '}
                            xong
                          </span>

                          <span className="inline-flex items-center gap-1.5 text-slate-500">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                d.inProg > 0 ? 'bg-amber-400' : 'bg-slate-300'
                              }`}
                            />
                            <strong
                              className={d.inProg > 0 ? 'text-amber-600' : 'text-slate-400'}
                            >
                              {d.inProg}
                            </strong>{' '}
                            đang làm
                          </span>

                          {remaining > 0 && (
                            <span className="inline-flex items-center gap-1.5 text-slate-500">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                              <strong className="text-slate-700">{remaining}</strong> chờ xử lý
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────────
function ClipboardIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" />
      <rect x="9" y="3" width="6" height="4" rx="1" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}
function BuildingIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01" />
    </svg>
  );
}
function UsersGroupIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
    </svg>
  );
}
function SearchSmIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}
function RefreshIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
    </svg>
  );
}
