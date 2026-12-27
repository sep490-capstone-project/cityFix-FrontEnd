import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { message } from 'antd';
import {
  Ticket,
  Department,
  SEVERITY_META,
  StatusKey,
  Severity,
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
  sanitizeAdminWard,
  extractProvinceAndWard,
  getAdminCategories,
  AdminCategory,
  fetchAllAdminTicketsComplete,
  getAdminDashboardSummary,
  AdminDashboardSummaryResponse,
  subscribeWebSocketNotification,
} from '../services';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { formatVnTime } from '../utils/datetime';
import { PriorityBadge, DeptLevelBadge } from '../components/StatusBadges';
import PageHeader, {
  PAGE_CONTAINER,
  KPI_LABEL,
  KPI_VALUE,
  STATUS_CARD_BASE,
  STATUS_CARD_INACTIVE,
  STATUS_CARD_ACTIVE,
  SOS_ROW_CLASS,
  SosBadge,
  SosLeftAccentBar,
  TicketIdBadge,
  hasTicketSosFlag,
  isTicketActiveSos,
} from '../components/PageHeader';

interface Props {
  onOpenTicket: (id: string, ticketObj?: Ticket) => void;
}

export default function AdminTickets({ onOpenTicket }: Props) {
  const [rawTickets, setRawTickets] = useState<Ticket[]>([]);
  const [summary, setSummary] = useState<AdminDashboardSummaryResponse | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [dbLocations, setDbLocations] = useState<SystemLocationPair[]>([]);

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('Vừa xong');

  const [search, setSearch] = useState('');
  const [provinceFilter, setProvinceFilter] = useState<string>('ALL');
  const [wardFilter, setWardFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusKey | 'ALL'>('ALL');
  const [severityFilter, setSeverityFilter] = useState<Severity | 'ALL'>('ALL');
  const [onlySOS, setOnlySOS] = useState(false);
  const [quickTicket, setQuickTicket] = useState<Ticket | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  // Tải đồng bộ toàn bộ Cơ quan, Danh mục, Địa bàn và 100% Hồ sơ toàn hệ thống (không bị mất nhóm trạng thái khi lọc card)
  const loadTickets = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const [deptsRes, catsRes, summaryRes, locsRes] = await Promise.all([
        fetchAllDepartmentsForAdmin(),
        getAdminCategories().catch(() => []),
        getAdminDashboardSummary().catch(() => null),
        fetchSystemLocationsForAdmin(),
      ]);

      const mappedDepts = deptsRes || [];
      setDepartments(mappedDepts);
      setCategories(Array.isArray(catsRes) ? catsRes : []);
      if (summaryRes) {
        setSummary(summaryRes);
      }
      setDbLocations(locsRes || []);

      const allTickets = await fetchAllAdminTicketsComplete(mappedDepts);
      setRawTickets(allTickets);
      setLastRefreshed(formatVnTime(new Date()));
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Không thể tải danh sách hồ sơ từ máy chủ.');
      setRawTickets([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMetadata = loadTickets;

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadTickets();
      }, 1500);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [loadTickets]);

  // Danh sách Tỉnh/Thành phố thực tế 100% từ dữ liệu hệ thống (không dùng mock)
  const provinceList = useMemo(() => {
    const map = new Map<string, string>();
    const addProv = (p?: string) => {
      if (!p || p === 'Chưa xác định') return;
      const key = normalizeLocationKey(p);
      if (!key) return;
      if (!map.has(key)) map.set(key, p);
    };
    dbLocations.forEach((loc) => addProv(loc.province));
    rawTickets.forEach((t) => addProv(t.province));
    return Array.from(map.values());
  }, [dbLocations, rawTickets]);

  // Danh sách Phường/Xã hợp lệ từ dữ liệu hệ thống (loại bỏ số nhà/tên đường/hẻm, sắp xếp A→Z)
  const wardList = useMemo(() => {
    const map = new Map<string, string>();
    const addWard = (p?: string, w?: string) => {
      const cleanWard = sanitizeAdminWard(w);
      if (!cleanWard) return;
      if (provinceFilter !== 'ALL' && !matchesLocation(p, provinceFilter)) return;
      const key = normalizeLocationKey(cleanWard);
      if (!key) return;
      if (!map.has(key)) map.set(key, cleanWard);
    };
    dbLocations.forEach((loc) => addWard(loc.province, loc.ward));
    rawTickets.forEach((t) => addWard(t.province, t.ward));
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [provinceFilter, dbLocations, rawTickets]);

  // Lọc chính xác theo từ khóa tìm kiếm (hỗ trợ cả mã rút gọn #..., danh mục, cơ quan, cán bộ, người gửi) & địa bàn
  const filteredTickets = useMemo(() => {
    const q = search.trim();
    return rawTickets.filter((t) => {
      const shortId = t.ticketId.length > 12 ? `#${t.ticketId.slice(0, 8)}` : t.ticketId;
      const deptName =
        t.departmentName ||
        departments.find((d) => d.departmentId === t.departmentId)?.name ||
        '';
      const catName = t.categoryName || '';

      const matchKeyword =
        !q ||
        matchesSearch(t.ticketId, q) ||
        matchesSearch(shortId, q) ||
        matchesSearch(t.description, q) ||
        matchesSearch(catName, q) ||
        matchesSearch(t.subCategoryName, q) ||
        matchesSearch(t.address, q) ||
        matchesSearch(t.ward, q) ||
        matchesSearch(t.province, q) ||
        matchesSearch(deptName, q) ||
        matchesSearch(t.assigneeName, q) ||
        matchesSearch(t.reporterName, q) ||
        matchesSearch(t.reporterPhone, q) ||
        matchesSearch(t.reporterEmail, q);

      const matchProv =
        provinceFilter === 'ALL' ||
        matchesLocation(t.province, provinceFilter) ||
        matchesLocation(t.address, provinceFilter);

      const ticketWard =
        sanitizeAdminWard(t.ward) || extractProvinceAndWard(t.address, t.province, t.ward).ward;
      const matchWard =
        wardFilter === 'ALL' || matchesLocation(ticketWard, wardFilter);

      const matchDept =
        deptFilter === 'ALL'
          ? true
          : deptFilter === 'UNASSIGNED'
          ? !t.departmentId
          : t.departmentId === deptFilter;

      const matchCat = catFilter === 'ALL' || t.categoryId === catFilter;

      const matchStatus =
        statusFilter === 'ALL'
          ? true
          : statusFilter === 'INITIATED'
          ? ![
              'ASSIGNED',
              'OPEN',
              'IN_PROGRESS',
              'RESOLVED',
              'COMPLETED',
              'REJECTED',
              'CANCELLED',
            ].includes(t.status)
          : statusFilter === 'ASSIGNED'
          ? t.status === 'ASSIGNED' || t.status === 'OPEN'
          : statusFilter === 'IN_PROGRESS'
          ? t.status === 'IN_PROGRESS' || t.status === 'ASSIGNED' || t.status === 'OPEN'
          : t.status === statusFilter;

      const matchSev = severityFilter === 'ALL' || t.severity === severityFilter;
      const matchSos = !onlySOS || hasTicketSosFlag(t);

      return (
        matchKeyword &&
        matchProv &&
        matchWard &&
        matchDept &&
        matchCat &&
        matchStatus &&
        matchSev &&
        matchSos
      );
    });
  }, [
    rawTickets,
    search,
    provinceFilter,
    wardFilter,
    deptFilter,
    catFilter,
    statusFilter,
    severityFilter,
    onlySOS,
    departments,
  ]);

  const totalElements = filteredTickets.length;
  const totalPages = Math.max(1, Math.ceil(totalElements / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const tickets = useMemo(
    () => filteredTickets.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredTickets, currentPage],
  );

  // Phân tách đủ 7 trạng thái không giao nhau từ rawTickets (Tổng = tổng 7 trạng thái 100%)
  const hasLoadedRaw = rawTickets.length > 0 || !summary?.ticketSummary;
  const initiatedBucket = useMemo(
    () =>
      rawTickets.filter(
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
    [rawTickets],
  );
  const assignedBucket = useMemo(
    () => rawTickets.filter((t) => t.status === 'ASSIGNED' || t.status === 'OPEN'),
    [rawTickets],
  );
  const inProgressOnlyBucket = useMemo(
    () => rawTickets.filter((t) => t.status === 'IN_PROGRESS'),
    [rawTickets],
  );
  const resolvedOnlyBucket = useMemo(
    () => rawTickets.filter((t) => t.status === 'RESOLVED'),
    [rawTickets],
  );
  const completedOnlyBucket = useMemo(
    () => rawTickets.filter((t) => t.status === 'COMPLETED'),
    [rawTickets],
  );
  const rejectedOnlyBucket = useMemo(
    () => rawTickets.filter((t) => t.status === 'REJECTED'),
    [rawTickets],
  );
  const cancelledOnlyBucket = useMemo(
    () => rawTickets.filter((t) => t.status === 'CANCELLED'),
    [rawTickets],
  );
  const allSosBucket = useMemo(
    () => rawTickets.filter((t) => hasTicketSosFlag(t)),
    [rawTickets],
  );
  const activeSosBucket = useMemo(
    () => rawTickets.filter((t) => isTicketActiveSos(t)),
    [rawTickets],
  );

  const countInitiated = hasLoadedRaw
    ? initiatedBucket.length
    : summary?.ticketSummary?.initiatedTickets ?? 0;
  const countAssigned = hasLoadedRaw
    ? assignedBucket.length
    : summary?.ticketSummary?.assignedTickets ?? 0;
  const countInProgress = hasLoadedRaw
    ? inProgressOnlyBucket.length
    : summary?.ticketSummary?.inProgressTickets ?? 0;
  const countResolved = hasLoadedRaw
    ? resolvedOnlyBucket.length
    : summary?.ticketSummary?.resolvedTickets ?? 0;
  const countCompleted = hasLoadedRaw
    ? completedOnlyBucket.length
    : summary?.ticketSummary?.completedTickets ?? 0;
  const countRejected = hasLoadedRaw
    ? rejectedOnlyBucket.length
    : summary?.ticketSummary?.rejectedTickets ?? 0;
  const countCancelled = hasLoadedRaw
    ? cancelledOnlyBucket.length
    : summary?.ticketSummary?.cancelledTickets ?? 0;

  const kpiDone = countResolved + countCompleted;
  const kpiTotal =
    countInitiated +
    countAssigned +
    countInProgress +
    countResolved +
    countCompleted +
    countRejected +
    countCancelled;
  const kpiSos = allSosBucket.length;
  const kpiRate = kpiTotal > 0 ? Math.round((kpiDone / kpiTotal) * 100) : 0;

  function resetAllFilters() {
    setSearch('');
    setProvinceFilter('ALL');
    setWardFilter('ALL');
    setDeptFilter('ALL');
    setCatFilter('ALL');
    setStatusFilter('ALL');
    setSeverityFilter('ALL');
    setOnlySOS(false);
    setPage(1);
  }

  const hasActiveFilter =
    search !== '' ||
    provinceFilter !== 'ALL' ||
    wardFilter !== 'ALL' ||
    deptFilter !== 'ALL' ||
    catFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    severityFilter !== 'ALL' ||
    onlySOS;

  async function fetchExportList(): Promise<Ticket[]> {
    return filteredTickets;
  }

  async function handleExportCSV() {
    setExporting(true);
    try {
      const rowsToExport = await fetchExportList();
      downloadCsvFile(
        'CityFix_Tra_Cuu_Ho_So',
        [
          'Mã hồ sơ',
          'Danh mục sự cố',
          'Nội dung sự cố',
          'Cơ quan phụ trách',
          'Địa chỉ hiện trường',
          'Phường / Xã',
          'Tỉnh / Thành phố',
          'Độ ưu tiên',
          'Khẩn cấp · SOS',
          'Trạng thái',
          'Người phản ánh',
          'Số điện thoại',
          'Thời gian tạo',
        ],
        rowsToExport.map((t) => [
          t.ticketId,
          t.categoryName || 'Chưa phân loại',
          t.description,
          t.departmentName || 'Chưa phân tuyến',
          t.address,
          t.ward,
          t.province,
          priorityInfo(t.severity).label,
          t.isLifeThreatening ? 'Khẩn cấp · SOS' : 'Bình thường',
          statusInfo(t.status).label,
          t.reporterName || 'Người dân',
          t.reporterPhone || '—',
          t.createdAt,
        ]),
      );
      message.success(`Đã xuất ${rowsToExport.length} hồ sơ ra tệp CSV!`);
    } finally {
      setExporting(false);
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      const rowsToExport = await fetchExportList();
      downloadExcelReport(
        'CityFix_Danh_Sach_Ho_So_He_Thong',
        'DANH SÁCH TRA CỨU HỒ SƠ SỰ CỐ TOÀN HỆ THỐNG',
        `Tổng số kết quả: ${rowsToExport.length} hồ sơ • Tỷ lệ hoàn thành toàn hệ thống: ${kpiRate}%`,
        [
          {
            heading: 'Danh sách hồ sơ theo bộ lọc hiện tại',
            headers: [
              'Mã hồ sơ',
              'Danh mục',
              'Nội dung phản ánh',
              'Địa chỉ',
              'Cơ quan phụ trách',
              'Độ ưu tiên',
              'Trạng thái',
              'Thời gian tạo',
            ],
            rows: rowsToExport.map((t) => [
              t.ticketId,
              t.categoryName || 'Chưa phân loại',
              t.description,
              t.address,
              t.departmentName || 'Chưa phân tuyến',
              priorityInfo(t.severity).label,
              statusInfo(t.status).label,
              t.createdAt,
            ]),
          },
        ],
      );
      message.success(`Đã xuất báo cáo Excel (${rowsToExport.length} hồ sơ) thành công!`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className={PAGE_CONTAINER}>
      {/* =========================================================================
          1. CLEAN COMMAND HEADER (ĐỒNG BỘ TOÀN HỆ THỐNG)
         ========================================================================= */}
      <PageHeader
        title="Tra cứu hồ sơ"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            Toàn hệ thống ({totalElements} kết quả)
          </span>
        }
        subtitle="Tra cứu tập trung toàn bộ hồ sơ sự cố theo cơ quan phụ trách, danh mục, tỉnh/thành phố, phường/xã và trạng thái xử lý thực tế"
        actions={
          <>
            <span className="text-[12px] text-slate-400 hidden sm:inline mr-1">
              Cập nhật: <strong className="text-slate-600 font-semibold">{lastRefreshed}</strong>
            </span>

            <button
              onClick={() => {
                loadMetadata();
                loadTickets();
              }}
              disabled={loading}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-slate-500'}`} />
              <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
            </button>

            <button
              onClick={handleExportCSV}
              disabled={exporting || totalElements === 0}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              Xuất CSV
            </button>

            <button
              onClick={handleExportExcel}
              disabled={exporting || totalElements === 0}
              className="h-9 px-3.5 text-[12px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
            >
              Xuất báo cáo (.xls)
            </button>
          </>
        }
      />

      {/* Thanh cảnh báo nhanh nếu có hồ sơ SOS đang mở */}
      {activeSosBucket.length > 0 && (
        <div className="relative overflow-hidden rounded-2xl border-2 border-red-400 bg-gradient-to-r from-red-50 via-red-50/95 to-white p-4 sm:px-5 shadow-xs">
          <SosLeftAccentBar />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pl-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <SosBadge size="md" />
              <span className="text-[13px] font-bold text-red-950">
                Hiện có {activeSosBucket.length} hồ sơ đang khẩn cấp (SOS) cần theo dõi ưu tiên!
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setOnlySOS((v) => !v);
                setPage(1);
              }}
              className={`h-8 px-3.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer self-start sm:self-center ${
                onlySOS
                  ? 'bg-red-800 text-white ring-2 ring-red-400'
                  : 'bg-red-600 hover:bg-red-700 text-white shadow-2xs'
              }`}
            >
              {onlySOS ? 'Hiện lại tất cả hồ sơ' : `Lọc hồ sơ SOS (${kpiSos}) →`}
            </button>
          </div>
        </div>
      )}

      {/* =========================================================================
          2. 7 THẺ ĐỦ TRẠNG THÁI TRÊN CÙNG 1 HÀNG NGANG (ĐÃ GỘP ĐÃ PHÂN CÔNG VÀO ĐANG XỬ LÝ)
         ========================================================================= */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 xl:gap-2.5">
        {[
          {
            key: 'ALL' as StatusKey | 'ALL',
            label: 'Tổng hồ sơ',
            val: kpiTotal,
            sub: `Hoàn tất: ${kpiRate}%`,
          },
          {
            key: 'INITIATED' as StatusKey | 'ALL',
            label: 'Chờ duyệt',
            val: countInitiated,
            sub: 'Chờ xét duyệt',
          },
          {
            key: 'IN_PROGRESS' as StatusKey | 'ALL',
            label: 'Đang xử lý',
            val: countAssigned + countInProgress,
            sub: 'Tại hiện trường',
          },
          {
            key: 'RESOLVED' as StatusKey | 'ALL',
            label: 'Đã giải quyết',
            val: countResolved,
            sub: 'Chờ nghiệm thu',
          },
          {
            key: 'COMPLETED' as StatusKey | 'ALL',
            label: 'Hoàn thành',
            val: countCompleted,
            sub: 'Đã đóng hồ sơ',
          },
          {
            key: 'REJECTED' as StatusKey | 'ALL',
            label: 'Từ chối',
            val: countRejected,
            sub: 'Không hợp lệ',
          },
          {
            key: 'CANCELLED' as StatusKey | 'ALL',
            label: 'Đã hủy',
            val: countCancelled,
            sub: 'Hồ sơ đã hủy',
          },
        ].map((kpi) => {
          const isSelected = statusFilter === kpi.key && !onlySOS;
          return (
            <button
              key={kpi.key}
              type="button"
              title={`${kpi.label}: ${kpi.val} hồ sơ (${kpi.sub})`}
              onClick={() => {
                const nextStatus = isSelected && kpi.key !== 'ALL' ? 'ALL' : kpi.key;
                setStatusFilter(nextStatus);
                setOnlySOS(false);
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

      {/* =========================================================================
          3. BỘ LỌC CHUYÊN SÂU ĐA CHIỀU (ĐÃ XÓA THANH LỌC TRẠNG THÁI TRÙNG LẶP BÊN DƯỚI)
         ========================================================================= */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          {/* Tìm kiếm */}
          <div className="relative lg:col-span-2">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
              <SearchIcon />
            </span>
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm mã (#...), nội dung, danh mục, địa chỉ, cơ quan, người gửi..."
              className="w-full pl-9 pr-4 py-2 text-[12px] bg-gray-50 border border-gray-200 rounded-xl text-gray-800 placeholder-gray-400 outline-none focus:border-orange-500 focus:bg-white transition-all"
            />
          </div>

          {/* Cơ quan phụ trách */}
          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setPage(1);
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 text-gray-700 outline-none focus:border-orange-500 focus:bg-white cursor-pointer"
          >
            <option value="ALL">Tất cả cơ quan ({departments.length})</option>
            <option value="UNASSIGNED">Chưa phân tuyến</option>
            {departments.map((d) => (
              <option key={d.departmentId} value={d.departmentId}>
                {d.name}
              </option>
            ))}
          </select>

          {/* Danh mục sự cố */}
          <select
            value={catFilter}
            onChange={(e) => {
              setCatFilter(e.target.value);
              setPage(1);
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 text-gray-700 outline-none focus:border-orange-500 focus:bg-white cursor-pointer"
          >
            <option value="ALL">Tất cả danh mục ({categories.length})</option>
            {categories.map((c) => {
              const cid = c.id || c.categoryId || '';
              return (
                <option key={cid} value={cid}>
                  {c.name}
                </option>
              );
            })}
          </select>

          {/* Tỉnh / Thành phố */}
          <select
            value={provinceFilter}
            onChange={(e) => {
              setProvinceFilter(e.target.value);
              setWardFilter('ALL');
              setPage(1);
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 text-gray-700 outline-none focus:border-orange-500 focus:bg-white cursor-pointer"
          >
            <option value="ALL">Tất cả Tỉnh / Thành phố ({provinceList.length})</option>
            {provinceList.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          {/* Phường / Xã */}
          <select
            value={wardFilter}
            onChange={(e) => {
              setWardFilter(e.target.value);
              setPage(1);
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 text-gray-700 outline-none focus:border-orange-500 focus:bg-white cursor-pointer"
          >
            <option value="ALL">
              {provinceFilter === 'ALL'
                ? `Tất cả Phường / Xã (${wardList.length})`
                : `Phường / Xã (${provinceFilter}) (${wardList.length})`}
            </option>
            {wardList.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </div>

        {/* Mức độ ưu tiên & Khẩn cấp SOS */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
          <span className="text-[11px] text-slate-500">
            Hiển thị <strong className="text-slate-800">{totalElements}</strong> /{' '}
            <strong className="text-slate-800">{kpiTotal}</strong> hồ sơ hệ thống
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {/* Nút lọc nổi bật Sự cố khẩn cấp SOS */}
            <button
              type="button"
              onClick={() => {
                setOnlySOS((v) => !v);
                setPage(1);
              }}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                onlySOS
                  ? 'bg-red-600 text-white border-red-700 ring-2 ring-red-500/20 shadow-2xs'
                  : kpiSos > 0
                  ? 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-red-200 hover:text-red-600'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  onlySOS
                    ? 'bg-white animate-ping'
                    : activeSosBucket.length > 0
                    ? 'bg-red-600 animate-ping'
                    : 'bg-slate-400'
                }`}
              />
              <span>Khẩn cấp · SOS ({kpiSos})</span>
            </button>

            <select
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value as Severity | 'ALL');
                setPage(1);
              }}
              className="text-[11px] border border-gray-200 rounded-lg px-2.5 py-1 bg-gray-50 text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
            >
              <option value="ALL">Mọi độ ưu tiên</option>
              {Object.entries(SEVERITY_META).map(([k, v]) => (
                <option key={k} value={k}>
                  Độ ưu tiên: {v.label}
                </option>
              ))}
            </select>

            {hasActiveFilter && (
              <button
                onClick={resetAllFilters}
                className="text-[11px] font-semibold text-orange-600 hover:text-orange-700 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 border border-orange-200 transition-colors cursor-pointer"
              >
                ✕ Đặt lại bộ lọc
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Thông báo lỗi nếu có */}
      {errorMsg && (
        <div className="px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            onClick={loadTickets}
            className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 font-semibold hover:bg-red-100 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* =========================================================================
          4. BẢNG DANH SÁCH HỒ SƠ (NỔI BẬT SOS KHÔNG LỆCH CỘT #ID HAY CƠ QUAN)
         ========================================================================= */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90">
                {[
                  'Mã hồ sơ',
                  'Nội dung & danh mục',
                  'Địa bàn hành chính',
                  'Cơ quan phụ trách',
                  'Độ ưu tiên',
                  'Trạng thái',
                  'Thời gian tạo',
                  'Thao tác',
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-[11px] font-semibold text-slate-500 whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tickets.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-400 text-xs">
                    {loading
                      ? 'Đang tải danh sách hồ sơ từ máy chủ...'
                      : 'Không tìm thấy hồ sơ sự cố nào phù hợp với điều kiện lọc.'}
                  </td>
                </tr>
              ) : (
                tickets.map((t) => {
                  const st = statusInfo(t.status);
                  const pi = priorityInfo(t.severity);
                  const isSos = isTicketActiveSos(t);
                  const isClosedSos = !isSos && hasTicketSosFlag(t);
                  const deptName =
                    t.departmentName ||
                    departments.find((d) => d.departmentId === t.departmentId)?.name ||
                    t.departmentId ||
                    'Chưa phân tuyến';
                  const catName = t.categoryName || t.categoryId || 'Chưa phân loại';

                  return (
                    <tr
                      key={t.ticketId}
                      onClick={() => setQuickTicket(t)}
                      className={`transition-colors cursor-pointer group ${
                        isSos ? SOS_ROW_CLASS : 'hover:bg-orange-50/40'
                      }`}
                    >
                      {/* Cột 1 chứa thanh nhấn dọc 6px tuyệt đối (0px lệch) + TicketIdBadge w-[96px] cố định */}
                      <td className="relative px-4 py-3.5 whitespace-nowrap">
                        {isSos && <SosLeftAccentBar />}
                        <div className="flex flex-col items-start gap-1">
                          <TicketIdBadge id={t.ticketId} isSos={isSos} isClosedSos={isClosedSos} />
                          {t.managementLevel && <DeptLevelBadge level={t.managementLevel} />}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 max-w-[280px]">
                        <p
                          className={`text-[13px] font-bold truncate ${
                            isSos ? 'text-red-950' : 'text-slate-900'
                          }`}
                        >
                          {t.description}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                          <span
                            className={`inline-flex items-center whitespace-nowrap flex-shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              isSos
                                ? 'bg-white text-red-800 border border-red-200'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {catName}
                          </span>
                          <span className="text-[11px] text-slate-400 truncate">{t.address}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="text-xs font-semibold text-slate-800">{t.ward}</p>
                        <p className="text-[11px] text-slate-400">{t.province}</p>
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`text-xs font-semibold ${
                            isSos ? 'text-red-950' : 'text-slate-700'
                          }`}
                        >
                          {deptName}
                        </span>
                        {t.assigneeName && (
                          <p className="text-[11px] text-slate-400 mt-0.5">Cán bộ kỹ thuật: {t.assigneeName}</p>
                        )}
                      </td>

                      {/* Cột Độ ưu tiên hiển thị trực tiếp huy hiệu Khẩn cấp · SOS */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isSos ? (
                          <SosBadge size="sm" />
                        ) : isClosedSos ? (
                          <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                            SOS · Đã đóng
                          </span>
                        ) : (
                          <PriorityBadge priority={t.severity} />
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${st.cls}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${st.dot}`} />
                          {st.label}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="font-mono text-[11px] text-gray-400">{t.createdAt}</span>
                      </td>

                      <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => onOpenTicket(t.ticketId, t)}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold text-orange-600 bg-orange-50 hover:bg-orange-100 border border-orange-200 transition-colors cursor-pointer"
                        >
                          Chi tiết →
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Phân trang */}
        <div className="px-5 py-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 bg-gray-50/40">
          <span>
            Hiển thị{' '}
            <strong className="text-gray-800">
              {totalElements === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, totalElements)}
            </strong>{' '}
            trên tổng <strong className="text-gray-800">{totalElements}</strong> hồ sơ sự cố
          </span>
          <div className="flex items-center gap-1.5">
            <button
              disabled={currentPage <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
            >
              ‹ Trang trước
            </button>
            <span className="px-2.5 py-1 font-mono font-semibold text-gray-700">
              {currentPage} / {totalPages}
            </span>
            <button
              disabled={currentPage >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
            >
              Trang sau ›
            </button>
          </div>
        </div>
      </div>

      {/* Quick-View Drawer Xem nhanh Hồ sơ */}
      {quickTicket && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px] animate-fade-in"
          onClick={() => setQuickTicket(null)}
        >
          <div
            className="w-full max-w-md bg-white h-full shadow-2xl border-l border-gray-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/60">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-cf text-sm font-extrabold text-orange-600">
                    {quickTicket.ticketId.length > 12
                      ? `#${quickTicket.ticketId.slice(0, 8)}`
                      : quickTicket.ticketId}
                  </span>
                  {quickTicket.isLifeThreatening && <SosBadge size="sm" />}
                </div>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Xem nhanh thông tin hồ sơ (Chế độ Quản trị viên)
                </p>
              </div>
              <button
                onClick={() => setQuickTicket(null)}
                className="w-8 h-8 rounded-xl bg-white border border-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {quickTicket.imageUrl && (
                <div className="rounded-xl overflow-hidden border border-gray-200 h-44 bg-gray-100">
                  <img
                    src={quickTicket.imageUrl}
                    alt={quickTicket.ticketId}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                    statusInfo(quickTicket.status).cls
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusInfo(quickTicket.status).dot}`} />
                  {statusInfo(quickTicket.status).label}
                </span>
                <h4 className="font-display text-sm font-bold text-gray-900 mt-2.5 leading-snug">
                  {quickTicket.description}
                </h4>
              </div>

              <div className="bg-gray-50 rounded-xl p-3.5 border border-gray-100 space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-400">Danh mục:</span>
                  <span className="font-semibold text-gray-800 text-right">
                    {quickTicket.categoryName || quickTicket.categoryId || 'Chưa phân loại'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-400">Cơ quan phụ trách:</span>
                  <span className="font-semibold text-orange-600 text-right">
                    {quickTicket.departmentName ||
                      departments.find((d) => d.departmentId === quickTicket.departmentId)?.name ||
                      quickTicket.departmentId ||
                      'Chưa phân tuyến'}
                  </span>
                </div>
                {quickTicket.managementLevel && (
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-gray-400">Cấp quản lý:</span>
                    <DeptLevelBadge level={quickTicket.managementLevel} />
                  </div>
                )}
                {quickTicket.assigneeName && (
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">Cán bộ kỹ thuật:</span>
                    <span className="font-semibold text-gray-800 text-right">
                      {quickTicket.assigneeName}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-gray-400">Địa chỉ hiện trường:</span>
                  <span className="font-medium text-gray-800 text-right">{quickTicket.address}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-400">Địa bàn hành chính:</span>
                  <span className="font-semibold text-gray-800 text-right">
                    {quickTicket.ward} · {quickTicket.province}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-400">Người phản ánh:</span>
                  <span className="font-medium text-gray-800">
                    {quickTicket.reporterName ?? 'Người dân'} ({quickTicket.reporterPhone ?? '—'})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-400">Thời điểm gửi:</span>
                  <span className="font-mono text-gray-700">{quickTicket.createdAt}</span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50 flex items-center justify-between gap-2">
              <button
                onClick={() => setQuickTicket(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={() => {
                  const target = quickTicket;
                  setQuickTicket(null);
                  onOpenTicket(target.ticketId, target);
                }}
                className="flex-1 py-2 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold text-center transition-colors cursor-pointer"
              >
                Xem đầy đủ chi tiết & nhật ký xử lý →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SearchIcon() {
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
