import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { message } from 'antd';
import { Department } from '../data';
import {
  getAccessToken,
  fetchAllDepartmentsForAdmin,
  fetchSystemLocationsForAdmin,
  SystemLocationPair,
  matchesSearch,
  matchesLocation,
  normalizeLocationKey,
  getAdminCategories,
  AdminCategory,
  getAdminAnalytics,
  exportAdminAnalyticsCsv,
  AdminAnalyticsResponse,
  AdminAnalyticsParams,
  getStaffDeadlineViolations,
  StaffDeadlineViolationSummary,
  formatViolationDateTime,
} from '../services';
import { DeadlineViolationsModal } from '../components';
import { downloadExcelReport } from '../utils/exportFile';
import PageHeader, {
  PAGE_CONTAINER,
  SECTION_TITLE,
  KPI_LABEL,
  KPI_VALUE,
  STATUS_CARD_READONLY,
} from '../components/PageHeader';

type TimeRange = 'all' | '7d' | 'month' | 'quarter' | 'year';

const RANGE_META: Record<
  TimeRange,
  { label: string; groupBy: 'DAY' | 'WEEK' | 'MONTH'; subtitle: string }
> = {
  all:     { label: 'Toàn thời gian', groupBy: 'MONTH', subtitle: 'Thống kê toàn bộ dữ liệu lịch sử trên hệ thống' },
  '7d':    { label: '7 ngày qua',     groupBy: 'DAY',   subtitle: 'Dữ liệu thống kê trong 7 ngày gần nhất' },
  month:   { label: '30 ngày qua',    groupBy: 'DAY',   subtitle: 'Dữ liệu thống kê trong 30 ngày gần nhất' },
  quarter: { label: '90 ngày qua',    groupBy: 'WEEK',  subtitle: 'Dữ liệu thống kê tổng hợp theo tuần trong 90 ngày qua' },
  year:    { label: 'Năm nay',        groupBy: 'MONTH', subtitle: 'Dữ liệu lũy kế theo tháng trong năm hiện tại' },
};

function normalizeLocationParam(val: string): string | undefined {
  if (!val || val === 'ALL') return undefined;
  return val.replace(/^(TP\.|Tỉnh|Thành phố|Phường|Xã|Thị trấn|P\.|X\.|TT\.)\s+/i, '').trim();
}

function toLocalIsoString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function buildDateRangeParams(range: TimeRange): { fromDate?: string; toDate?: string; groupBy: 'DAY' | 'WEEK' | 'MONTH' } {
  const now = new Date();
  const groupBy = RANGE_META[range].groupBy;
  if (range === 'all') {
    return { groupBy };
  }
  const from = new Date(now);
  if (range === '7d') {
    from.setDate(now.getDate() - 7);
  } else if (range === 'month') {
    from.setDate(now.getDate() - 30);
  } else if (range === 'quarter') {
    from.setDate(now.getDate() - 90);
  } else if (range === 'year') {
    from.setMonth(0, 1);
    from.setHours(0, 0, 0, 0);
  }
  return {
    fromDate: toLocalIsoString(from),
    toDate: toLocalIsoString(now),
    groupBy,
  };
}

interface AdminAnalyticsProps {
  onOpenTicket?: (ticketId: string) => void;
}

export default function AdminAnalytics({ onOpenTicket }: AdminAnalyticsProps = {}) {
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [provinceFilter, setProvinceFilter] = useState<string>('ALL');
  const [wardFilter, setWardFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [catFilter, setCatFilter] = useState<string>('ALL');

  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [allGeoItems, setAllGeoItems] = useState<SystemLocationPair[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);

  // Bộ lọc tìm kiếm phụ trong bảng Địa bàn & bảng Cơ quan
  const [areaSearch, setAreaSearch] = useState<string>('');
  const [deptTableSearch, setDeptTableSearch] = useState<string>('');
  const [deptTableLevel, setDeptTableLevel] = useState<'ALL' | 'CITY' | 'WARD'>('ALL');

  // Thống kê trễ deadline nhân viên theo tháng (GET /api/v1/staff/deadline-violations)
  const nowDate = useMemo(() => new Date(), []);
  const [violationMonth, setViolationMonth] = useState<number>(nowDate.getMonth() + 1);
  const [violationYear, setViolationYear] = useState<number>(nowDate.getFullYear());
  const [violationDeptId, setViolationDeptId] = useState<string>('ALL');
  const [violationSearch, setViolationSearch] = useState<string>('');
  const [onlyWithViolations, setOnlyWithViolations] = useState<boolean>(false);
  const [staffViolations, setStaffViolations] = useState<StaffDeadlineViolationSummary[]>([]);
  const [loadingViolations, setLoadingViolations] = useState<boolean>(false);
  const [violationsError, setViolationsError] = useState<string | null>(null);
  const [selectedViolationStaff, setSelectedViolationStaff] =
    useState<StaffDeadlineViolationSummary | null>(null);

  const violationYearOptions = useMemo(() => {
    const base = nowDate.getFullYear();
    const set = new Set<number>([base - 2, base - 1, base, base + 1, violationYear]);
    return Array.from(set)
      .filter((y) => y >= 2000 && y <= 2100)
      .sort((a, b) => b - a);
  }, [nowDate, violationYear]);

  useEffect(() => {
    setViolationDeptId(deptFilter);
  }, [deptFilter]);

  const loadStaffViolations = useCallback(async () => {
    const token = getAccessToken();
    if (!token) return;
    setLoadingViolations(true);
    setViolationsError(null);
    try {
      const list = await getStaffDeadlineViolations({
        departmentId: violationDeptId !== 'ALL' ? violationDeptId : undefined,
        month: violationMonth,
        year: violationYear,
      });
      setStaffViolations(list);
    } catch (err: any) {
      setViolationsError(err?.message || 'Không thể tải thống kê trễ deadline nhân viên.');
      setStaffViolations([]);
    } finally {
      setLoadingViolations(false);
    }
  }, [violationDeptId, violationMonth, violationYear]);

  useEffect(() => {
    loadStaffViolations();
  }, [loadStaffViolations]);

  const filteredStaffViolations = useMemo(() => {
    return staffViolations
      .filter((item) => {
        if (onlyWithViolations && item.totalViolations <= 0) return false;
        if (violationSearch.trim()) {
          const hay = `${item.staffName} ${item.staffEmail} ${item.staffId}`;
          if (!matchesSearch(hay, violationSearch)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (b.totalViolations !== a.totalViolations) return b.totalViolations - a.totalViolations;
        return (a.staffName || '').localeCompare(b.staffName || '', 'vi');
      });
  }, [staffViolations, onlyWithViolations, violationSearch]);

  const violationSummaryKpis = useMemo(() => {
    const totalStaff = staffViolations.length;
    const violatingStaff = staffViolations.filter((s) => s.totalViolations > 0).length;
    const totalCount = staffViolations.reduce((sum, s) => sum + (s.totalViolations || 0), 0);
    return { totalStaff, violatingStaff, totalCount };
  }, [staffViolations]);

  const [loading, setLoading] = useState<boolean>(true);
  const [exportingCsv, setExportingCsv] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('Vừa xong');

  // Tải danh sách Cơ quan, Danh mục & Địa bàn thực tế từ API (100% không dùng mock)
  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;
    Promise.all([
      fetchAllDepartmentsForAdmin(),
      getAdminCategories().catch(() => []),
      fetchSystemLocationsForAdmin(),
    ]).then(([deptsRes, catsRes, locsRes]) => {
      setDepartments(deptsRes || []);
      setCategories(Array.isArray(catsRes) ? catsRes : []);
      if (locsRes && locsRes.length > 0) {
        setAllGeoItems(locsRes);
      }
    });
  }, []);

  const queryParams = useMemo<AdminAnalyticsParams>(() => {
    const { fromDate, toDate, groupBy } = buildDateRangeParams(timeRange);
    return {
      fromDate,
      toDate,
      groupBy,
      province: normalizeLocationParam(provinceFilter),
      ward: normalizeLocationParam(wardFilter),
      departmentId: deptFilter !== 'ALL' ? deptFilter : undefined,
      categoryId: catFilter !== 'ALL' ? catFilter : undefined,
    };
  }, [timeRange, provinceFilter, wardFilter, deptFilter, catFilter]);

  const loadAnalytics = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const analyticsRes = await getAdminAnalytics(queryParams);
      setAnalytics(analyticsRes);

      if (
        provinceFilter === 'ALL' &&
        wardFilter === 'ALL' &&
        Array.isArray(analyticsRes?.geographicBreakdown)
      ) {
        setAllGeoItems((prev) => {
          const next = [...prev];
          analyticsRes.geographicBreakdown.forEach((g) => {
            if (g.province && g.province !== 'Chưa xác định') {
              next.push({
                province: g.province,
                ward: g.ward && g.ward !== 'Chưa xác định' ? g.ward : '',
              });
            }
          });
          return next;
        });
      }

      setLastRefreshed(
        new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      );
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Không thể tải dữ liệu báo cáo & thống kê.');
    } finally {
      setLoading(false);
    }
  }, [queryParams, provinceFilter, wardFilter]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  // Danh sách Tỉnh/Thành phố thực tế 100% từ dữ liệu hệ thống (không dùng mock)
  const provinceList = useMemo(() => {
    const map = new Map<string, string>();
    const addProv = (p?: string) => {
      if (!p || p === 'Chưa xác định') return;
      const key = normalizeLocationKey(p);
      if (!key) return;
      if (!map.has(key)) map.set(key, p);
    };
    allGeoItems.forEach((g) => addProv(g.province));
    (analytics?.geographicBreakdown || []).forEach((g) => addProv(g.province));
    return Array.from(map.values());
  }, [allGeoItems, analytics]);

  // Danh sách Phường/Xã thực tế 100% từ dữ liệu hệ thống (không dùng mock)
  const wardList = useMemo(() => {
    const map = new Map<string, string>();
    const addWard = (p?: string, w?: string) => {
      if (!w || w === 'Chưa xác định') return;
      if (provinceFilter !== 'ALL' && !matchesLocation(p, provinceFilter)) return;
      const key = normalizeLocationKey(w);
      if (!key) return;
      if (!map.has(key)) map.set(key, w);
    };
    allGeoItems.forEach((g) => addWard(g.province, g.ward));
    (analytics?.geographicBreakdown || []).forEach((g) => addWard(g.province, g.ward));
    return Array.from(map.values());
  }, [provinceFilter, allGeoItems, analytics]);

  // Chỉ số tổng hợp từ overview & statusBreakdown
  const overview = analytics?.overview;
  const statusMap = analytics?.statusBreakdown || {};

  const summary = useMemo(() => {
    // Đọc chính xác từng trạng thái từ statusBreakdown (không tính trùng INITIATED vào inProgressTickets)
    const upperBreakdown: Record<string, number> = {};
    Object.entries(statusMap).forEach(([k, v]) => {
      upperBreakdown[k.trim().toUpperCase()] = Number(v ?? 0);
    });
    const hasBreakdown = Object.keys(upperBreakdown).length > 0;
    const sumKeys = (...keys: string[]) =>
      keys.reduce((acc, k) => acc + (upperBreakdown[k] || 0), 0);

    let initiated = hasBreakdown ? sumKeys('INITIATED', 'PENDING_REVIEW', 'PENDING') : 0;
    let assigned = hasBreakdown ? sumKeys('ASSIGNED', 'OPEN') : 0;
    let inProgressOnly = hasBreakdown ? sumKeys('IN_PROGRESS') : 0;
    let resolved = hasBreakdown ? sumKeys('RESOLVED') : 0;
    let completed = hasBreakdown
      ? sumKeys('COMPLETED')
      : Number(overview?.resolvedOrCompletedTickets ?? 0);
    let rejectedOnly = hasBreakdown ? sumKeys('REJECTED') : 0;
    let cancelled = hasBreakdown
      ? sumKeys('CANCELLED')
      : Number(overview?.rejectedOrCancelledTickets ?? 0);

    if (!hasBreakdown) {
      const rawTotal = Number(overview?.totalTickets ?? 0);
      const rawActive = Number(overview?.inProgressTickets ?? 0);
      inProgressOnly = Math.max(0, Math.min(rawActive, rawTotal - completed - cancelled));
      initiated = Math.max(0, rawTotal - completed - inProgressOnly - cancelled);
    }

    const computedSum =
      initiated + assigned + inProgressOnly + resolved + completed + rejectedOnly + cancelled;
    const rawTotal = Number(overview?.totalTickets ?? computedSum);
    const total = Math.max(rawTotal, computedSum);
    if (total > computedSum) {
      initiated += total - computedSum;
    }

    const pending = initiated;
    const inProgress = assigned + inProgressOnly;
    const done = resolved + completed;
    const rejected = rejectedOnly + cancelled;

    const overdue = Number(overview?.overdueTickets ?? 0);
    const rate =
      total > 0
        ? Math.round((done / total) * 100)
        : overview?.resolutionRate != null
        ? Math.round(overview.resolutionRate)
        : 0;
    const inProgressPct = total > 0 ? Math.round((inProgress / total) * 100) : 0;
    const pendingPct = total > 0 ? Math.round((pending / total) * 100) : 0;
    const rejectedPct = total > 0 ? Math.max(0, 100 - rate - inProgressPct - pendingPct) : 0;
    const onTimeRate =
      overview?.onTimeResolutionRate != null ? Math.round(overview.onTimeResolutionRate) : 0;
    const avgHours =
      overview?.averageResolutionHours != null
        ? Math.round(overview.averageResolutionHours * 10) / 10
        : 0;
    const avgRating =
      overview?.averageRating != null ? Math.round(overview.averageRating * 10) / 10 : 0;

    return {
      total,
      initiated,
      assigned,
      inProgressOnly,
      resolved,
      completed,
      rejectedOnly,
      cancelled,
      done,
      inProgress,
      pending,
      rejected,
      overdue,
      rate,
      inProgressPct,
      pendingPct,
      rejectedPct,
      onTimeRate,
      avgHours,
      avgRating,
    };
  }, [overview, statusMap]);

  // Chuỗi thời gian (TimeSeries) từ API
  const trendSeries = useMemo(() => {
    return (analytics?.timeSeries || []).map((ts) => ({
      period: ts.period,
      total: Number(ts.totalCreated ?? 0),
      done: Number(ts.resolvedOrCompleted ?? 0),
      inProgress: Number(ts.inProgress ?? 0),
    }));
  }, [analytics]);

  const maxTrendVal = Math.max(...trendSeries.map((d) => d.total), 1);

  // Thống kê theo Địa bàn (Geographic Breakdown) từ API
  const filteredAreas = useMemo(() => {
    const q = areaSearch.trim();
    return (analytics?.geographicBreakdown || [])
      .map((g) => ({
        province: g.province || 'Chưa xác định',
        ward: g.ward || 'Chưa xác định',
        count: Number(g.totalTickets ?? 0),
        done: Number(g.resolvedOrCompletedTickets ?? 0),
        inProgress: Number(g.inProgressTickets ?? 0),
        overdue: Number(g.overdueTickets ?? 0),
        rate: g.resolutionRate != null ? Math.round(g.resolutionRate) : 0,
      }))
      .filter((a) => {
        if (provinceFilter !== 'ALL' && !matchesLocation(a.province, provinceFilter)) return false;
        if (wardFilter !== 'ALL' && !matchesLocation(a.ward, wardFilter)) return false;
        if (q && !matchesSearch(a.province, q) && !matchesSearch(a.ward, q)) return false;
        return true;
      });
  }, [analytics, provinceFilter, wardFilter, areaSearch]);

  const maxAreaCount = Math.max(...filteredAreas.map((a) => a.count), 1);

  // Thống kê theo Cơ quan phụ trách (Department Breakdown) từ API
  const filteredDepts = useMemo(() => {
    const levelMap = new Map<string, 'CITY' | 'WARD'>();
    departments.forEach((d) => levelMap.set(d.departmentId, d.level));
    const q = deptTableSearch.trim();

    return (analytics?.departmentBreakdown || [])
      .map((d) => {
        const deptId = String(d.departmentId || '');
        const name = d.departmentName || 'Chưa phân tuyến';
        const isWardByName = /ubnd|phường|xã/i.test(name);
        const level = levelMap.get(deptId) || (isWardByName ? 'WARD' : 'CITY');
        const total = Number(d.totalTickets ?? 0);
        const completed = Number(d.resolvedOrCompletedTickets ?? 0);
        const inProgress = Number(d.inProgressTickets ?? 0);
        const overdue = Number(d.overdueTickets ?? 0);
        const rate =
          d.resolutionRate != null
            ? Math.round(d.resolutionRate)
            : total > 0
            ? Math.round((completed / total) * 100)
            : 0;
        const avgHours =
          d.averageResolutionHours != null ? Math.round(d.averageResolutionHours * 10) / 10 : 0;

        return {
          id: deptId,
          name,
          level,
          total,
          inProgress,
          completed,
          overdue,
          rate,
          avgHours,
        };
      })
      .filter((d) => {
        if (deptTableLevel !== 'ALL' && d.level !== deptTableLevel) return false;
        if (q && !matchesSearch(d.name, q) && !matchesSearch(d.id, q)) return false;
        return true;
      });
  }, [analytics, departments, deptTableLevel, deptTableSearch]);

  // Xuất CSV từ API GET /api/v1/admin/analytics/export
  async function handleExportCSV() {
    setExportingCsv(true);
    try {
      const csvText = await exportAdminAnalyticsCsv(queryParams);
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CityFix_BaoCaoThongKe_${timeRange}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      message.success('Đã xuất file CSV báo cáo thống kê thành công!');
    } catch (e: unknown) {
      message.error(e instanceof Error ? e.message : 'Lỗi khi xuất file CSV từ máy chủ.');
    } finally {
      setExportingCsv(false);
    }
  }

  // Xuất báo cáo Excel (.xls) đồng bộ với Manager & Staff
  function handleExportExcel() {
    downloadExcelReport(
      `CityFix_BaoCaoThongKe_${timeRange}`,
      `BÁO CÁO THỐNG KÊ HỆ THỐNG CITYFIX (${RANGE_META[timeRange].label.toUpperCase()})`,
      `Tổng tiếp nhận: ${summary.total} • Đã giải quyết: ${summary.done} (${summary.rate}%) • Đang xử lý: ${summary.inProgress}`,
      [
        {
          heading: '1. Tổng hợp chỉ số giải quyết hồ sơ',
          headers: ['Chỉ tiêu', 'Giá trị', 'Ghi chú'],
          rows: [
            ['Tổng số hồ sơ tiếp nhận', summary.total, RANGE_META[timeRange].label],
            ['Hồ sơ đã giải quyết', summary.done, `Tỷ lệ hoàn thành: ${summary.rate}%`],
            ['Hồ sơ đang xử lý', summary.inProgress, `Quá hạn SLA: ${summary.overdue}`],
            ['Chờ phân công / Mới tạo', summary.pending, `Thời gian xử lý TB: ${summary.avgHours}h`],
          ],
        },
        {
          heading: '2. Kết quả xử lý theo cơ quan phụ trách',
          headers: [
            'Mã đơn vị',
            'Tên cơ quan phụ trách',
            'Cấp quản lý',
            'Tổng hồ sơ',
            'Đang xử lý',
            'Đã hoàn thành',
            'Quá hạn SLA',
            'Thời gian TB (Giờ)',
            'Tỷ lệ (%)',
          ],
          rows: filteredDepts.map((d) => [
            d.id,
            d.name,
            d.level === 'CITY' ? 'Cấp Thành phố' : 'Cấp Phường/Xã',
            d.total,
            d.inProgress,
            d.completed,
            d.overdue,
            d.avgHours,
            `${d.rate}%`,
          ]),
        },
      ],
    );
    message.success('Đã xuất báo cáo thống kê (.xls) thành công!');
  }

  const hasActiveFilter =
    timeRange !== 'all' ||
    provinceFilter !== 'ALL' ||
    wardFilter !== 'ALL' ||
    deptFilter !== 'ALL' ||
    catFilter !== 'ALL';

  return (
    <div className={PAGE_CONTAINER}>
      {/* =========================================================================
          1. CLEAN COMMAND HEADER (ĐỒNG BỘ TOÀN HỆ THỐNG)
         ========================================================================= */}
      <PageHeader
        title="Thống kê & báo cáo"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            {RANGE_META[timeRange].label}
          </span>
        }
        subtitle={RANGE_META[timeRange].subtitle}
        actions={
          <>
            <span className="text-[12px] text-slate-400 hidden sm:inline mr-1">
              Cập nhật: <strong className="text-slate-600 font-semibold">{lastRefreshed}</strong>
            </span>

            <button
              onClick={loadAnalytics}
              disabled={loading}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshIcon className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-slate-500'}`} />
              <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
            </button>

            <button
              onClick={handleExportCSV}
              disabled={exportingCsv || loading}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              {exportingCsv ? 'Đang xuất...' : 'Xuất CSV'}
            </button>

            <button
              onClick={handleExportExcel}
              disabled={loading}
              className="h-9 px-3.5 text-[12px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
            >
              Xuất báo cáo (.xls)
            </button>
          </>
        }
      />

      {/* =========================================================================
          2. BỘ LỌC KỲ THỜI GIAN, ĐỊA BÀN, CƠ QUAN & DANH MỤC (100% DỮ LIỆU THẬT)
         ========================================================================= */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Chọn kỳ thời gian */}
          <div className="flex flex-wrap items-center gap-1 text-[11px] font-semibold">
            {(Object.keys(RANGE_META) as TimeRange[]).map((k) => (
              <button
                key={k}
                onClick={() => setTimeRange(k)}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  timeRange === k
                    ? 'bg-orange-600 text-white font-bold shadow-2xs'
                    : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
                }`}
              >
                {RANGE_META[k].label}
              </button>
            ))}
          </div>

          {hasActiveFilter && (
            <button
              onClick={() => {
                setTimeRange('all');
                setProvinceFilter('ALL');
                setWardFilter('ALL');
                setDeptFilter('ALL');
                setCatFilter('ALL');
              }}
              className="px-2.5 py-1 rounded-lg bg-orange-50 text-orange-600 border border-orange-200 text-[11px] font-semibold hover:bg-orange-100 cursor-pointer"
            >
              ✕ Đặt lại bộ lọc
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-gray-100">
          {/* Cơ quan phụ trách */}
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-gray-50 text-gray-700 outline-none focus:border-orange-500 focus:bg-white cursor-pointer"
          >
            <option value="ALL">Tất cả cơ quan ({departments.length})</option>
            {departments.map((d) => (
              <option key={d.departmentId} value={d.departmentId}>
                {d.name}
              </option>
            ))}
          </select>

          {/* Danh mục sự cố */}
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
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
            onChange={(e) => setWardFilter(e.target.value)}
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
      </div>

      {/* Thông báo lỗi nếu có */}
      {errorMsg && (
        <div className="px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            onClick={loadAnalytics}
            className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 font-semibold hover:bg-red-100 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* =========================================================================
          3. 8 THẺ ĐỦ TRẠNG THÁI TRÊN CÙNG 1 HÀNG NGANG (SCALE TINH GỌN, HOVER RÕ, KHÔNG BIẾN DẠNG)
         ========================================================================= */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 xl:gap-2.5">
        {[
          {
            label: 'Tổng hồ sơ',
            val: summary.total.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: RANGE_META[timeRange].label,
            valCls: 'text-orange-600',
            subCls: 'text-orange-700 font-medium',
          },
          {
            label: 'Chờ duyệt',
            val: summary.initiated.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: `Chiếm ${summary.pendingPct}%`,
            valCls: 'text-slate-900',
            subCls: 'text-slate-400',
          },
          {
            label: 'Đã phân công',
            val: summary.assigned.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: 'Đã giao đơn vị',
            valCls: 'text-slate-900',
            subCls: 'text-slate-400',
          },
          {
            label: 'Đang xử lý',
            val: summary.inProgressOnly.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: `Quá hạn SLA: ${summary.overdue}`,
            valCls: 'text-slate-900',
            subCls: summary.overdue > 0 ? 'text-red-600 font-semibold' : 'text-slate-400',
          },
          {
            label: 'Đã giải quyết',
            val: summary.resolved.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: 'Chờ nghiệm thu',
            valCls: 'text-slate-900',
            subCls: 'text-slate-400',
          },
          {
            label: 'Hoàn thành',
            val: summary.completed.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: `Đúng hạn: ${summary.onTimeRate}%`,
            valCls: 'text-slate-900',
            subCls: 'text-slate-500 font-medium',
          },
          {
            label: 'Từ chối',
            val: summary.rejectedOnly.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: 'Không hợp lệ',
            valCls: 'text-slate-900',
            subCls: 'text-slate-400',
          },
          {
            label: 'Đã hủy',
            val: summary.cancelled.toLocaleString('vi-VN'),
            unit: 'hồ sơ',
            sub: `TB: ${summary.avgHours}h • ${summary.avgRating}★`,
            valCls: 'text-slate-900',
            subCls: 'text-slate-400',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            title={`${kpi.label}: ${kpi.val} ${kpi.unit} (${kpi.sub})`}
            className={STATUS_CARD_READONLY}
          >
            <div className="flex items-center justify-between gap-1 w-full">
              <span className={`${KPI_LABEL} truncate`}>{kpi.label}</span>
              <span className="w-2 h-2 rounded-full bg-slate-300 group-hover:bg-orange-500 transition-colors flex-shrink-0" />
            </div>

            <div className="my-1.5 flex items-baseline gap-1">
              <span className={`${KPI_VALUE} ${kpi.valCls} group-hover:text-orange-600 transition-colors`}>
                {loading ? '...' : kpi.val}
              </span>
              <span className="text-[10.5px] text-slate-400">{kpi.unit}</span>
            </div>

            <div className={`text-[10px] leading-3.5 pt-1.5 border-t border-slate-100 truncate w-full ${kpi.subCls}`}>
              {kpi.sub}
            </div>
          </div>
        ))}
      </div>

      {/* =========================================================================
          4. BIỂU ĐỒ XU HƯỚNG & TỶ TRỌNG TRẠNG THÁI (TÔNG CAM - SLATE ĐỒNG NHẤT)
         ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Biểu đồ Cột SVG: Tiếp nhận (Slate) vs Đã hoàn thành (Brand Orange) */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className={SECTION_TITLE}>Xu hướng tiếp nhận & hoàn thành hồ sơ</h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
                  {RANGE_META[timeRange].label}
                </span>
              </div>
              <p className="text-[12px] text-slate-500 mt-0.5">
                So sánh tổng lượng phản ánh tiếp nhận và số lượng sự cố đã giải quyết dứt điểm
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 font-medium text-slate-600">
                <span className="w-3 h-3 rounded-sm bg-slate-300 inline-block" /> Tiếp nhận mới
              </span>
              <span className="flex items-center gap-1.5 font-medium text-slate-700">
                <span className="w-3 h-3 rounded-sm bg-orange-600 inline-block" /> Đã hoàn thành
              </span>
            </div>
          </div>

          {trendSeries.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400 bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
              {loading ? 'Đang tải biểu đồ xu hướng...' : 'Chưa có dữ liệu chuỗi thời gian trong kỳ đã chọn.'}
            </div>
          ) : (
            <div className="relative pt-2">
              <div className="absolute inset-x-0 top-3 bottom-9 flex flex-col justify-between pointer-events-none opacity-40">
                <div className="border-b border-slate-200 border-dashed w-full" />
                <div className="border-b border-slate-200 border-dashed w-full" />
                <div className="border-b border-slate-200 border-dashed w-full" />
                <div className="border-b border-slate-200 border-dashed w-full" />
              </div>

              <div className="relative flex items-end gap-3 h-52 px-2 overflow-x-auto scrollbar-thin">
                {trendSeries.map((d) => {
                  const totalH = Math.round((d.total / maxTrendVal) * 135);
                  const doneH = Math.round((d.done / maxTrendVal) * 135);
                  const pct = d.total > 0 ? Math.round((d.done / d.total) * 100) : 0;
                  return (
                    <div key={d.period} className="flex-1 min-w-[50px] flex flex-col items-center gap-1.5 z-10 group">
                      <span className="font-mono-cf text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 group-hover:scale-105 transition-transform">
                        {pct}%
                      </span>

                      <div className="w-full flex items-end justify-center gap-1.5 h-36 relative">
                        <div
                          className="flex-1 max-w-[18px] rounded-t-md bg-slate-300 hover:bg-slate-400 transition-all cursor-pointer relative"
                          style={{ height: `${Math.max(6, totalH)}px` }}
                          title={`Kỳ ${d.period} • Tiếp nhận: ${d.total} hồ sơ`}
                        >
                          <div className="absolute -top-6 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900 text-white font-mono-cf text-[9px] px-1.5 py-0.5 rounded-md pointer-events-none whitespace-nowrap shadow-md z-20">
                            {d.total}
                          </div>
                        </div>

                        <div
                          className="flex-1 max-w-[18px] rounded-t-md bg-orange-600 hover:bg-orange-700 transition-all cursor-pointer relative"
                          style={{ height: `${Math.max(6, doneH)}px` }}
                          title={`Kỳ ${d.period} • Đã xử lý xong: ${d.done} hồ sơ`}
                        >
                          <div className="absolute -top-6 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity bg-orange-700 text-white font-mono-cf text-[9px] px-1.5 py-0.5 rounded-md pointer-events-none whitespace-nowrap shadow-md z-20">
                            {d.done}
                          </div>
                        </div>
                      </div>

                      <span className="font-mono-cf text-[11px] font-semibold text-slate-600 truncate max-w-[72px] mt-1">
                        {d.period}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Biểu đồ Donut SVG: Sắc độ Cam - Slate tinh gọn */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h3 className={SECTION_TITLE}>Tỷ trọng trạng thái hồ sơ</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-orange-700 border border-orange-200">
                Toàn hệ thống
              </span>
            </div>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Phân bổ cơ cấu xử lý hồ sơ thực tế
            </p>
          </div>

          {(() => {
            const total = summary.total > 0 ? summary.total : 1;
            const c = 2 * Math.PI * 52;
            const donePct = summary.done / total;
            const inProgPct = summary.inProgress / total;
            const pendingPct = summary.pending / total;
            const otherPct = Math.max(0, 1 - donePct - inProgPct - pendingPct);

            const doneDash = donePct * c;
            const inProgDash = inProgPct * c;
            const pendingDash = pendingPct * c;
            const otherDash = otherPct * c;

            const doneOffset = 0;
            const inProgOffset = -doneDash;
            const pendingOffset = -(doneDash + inProgDash);
            const otherOffset = -(doneDash + inProgDash + pendingDash);

            return (
              <div className="my-4 flex flex-col items-center justify-center">
                <div className="relative w-40 h-40 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 140 140">
                    <circle cx="70" cy="70" r="52" fill="transparent" stroke="#f1f5f9" strokeWidth="16" />

                    {/* Đã hoàn thành: Orange-600 */}
                    {doneDash > 0 && (
                      <circle
                        cx="70"
                        cy="70"
                        r="52"
                        fill="transparent"
                        stroke="#ea580c"
                        strokeWidth="16"
                        strokeDasharray={`${doneDash} ${c}`}
                        strokeDashoffset={doneOffset}
                        className="transition-all duration-700"
                      />
                    )}

                    {/* Đang xử lý: Orange-300 */}
                    {inProgDash > 0 && (
                      <circle
                        cx="70"
                        cy="70"
                        r="52"
                        fill="transparent"
                        stroke="#fdba74"
                        strokeWidth="16"
                        strokeDasharray={`${inProgDash} ${c}`}
                        strokeDashoffset={inProgOffset}
                        className="transition-all duration-700"
                      />
                    )}

                    {/* Chờ phân công: Slate-300 */}
                    {pendingDash > 0 && (
                      <circle
                        cx="70"
                        cy="70"
                        r="52"
                        fill="transparent"
                        stroke="#cbd5e1"
                        strokeWidth="16"
                        strokeDasharray={`${pendingDash} ${c}`}
                        strokeDashoffset={pendingOffset}
                        className="transition-all duration-700"
                      />
                    )}

                    {/* Khác / từ chối: Slate-200 */}
                    {otherDash > 0 && (
                      <circle
                        cx="70"
                        cy="70"
                        r="52"
                        fill="transparent"
                        stroke="#e2e8f0"
                        strokeWidth="16"
                        strokeDasharray={`${otherDash} ${c}`}
                        strokeDashoffset={otherOffset}
                        className="transition-all duration-700"
                      />
                    )}
                  </svg>

                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="font-display text-2xl font-extrabold text-slate-900 leading-none">
                      {summary.rate}%
                    </span>
                    <span className="text-[11px] font-semibold text-orange-600 mt-1">
                      Hoàn thành
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono-cf mt-0.5">
                      {summary.done}/{summary.total}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="flex items-center gap-2 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-600" /> Đã hoàn tất
              </span>
              <span className="font-mono-cf font-bold text-slate-900">
                {summary.done.toLocaleString('vi-VN')} ({summary.rate}%)
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="flex items-center gap-2 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-300" /> Đang xử lý
              </span>
              <span className="font-mono-cf font-bold text-slate-900">
                {summary.inProgress.toLocaleString('vi-VN')} ({summary.inProgressPct}%)
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="flex items-center gap-2 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300" /> Chờ duyệt
              </span>
              <span className="font-mono-cf font-bold text-slate-900">
                {summary.pending.toLocaleString('vi-VN')} ({summary.pendingPct}%)
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="flex items-center gap-2 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-200 border border-slate-300" /> Từ chối / Đã hủy
              </span>
              <span className="font-mono-cf font-bold text-slate-900">
                {summary.rejected.toLocaleString('vi-VN')} ({summary.rejectedPct}%)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          5. PHÂN BỐ HỒ SƠ THEO ĐỊA BÀN HÀNH CHÍNH TỪ API
         ========================================================================= */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className={SECTION_TITLE}>
              Phân bố hồ sơ theo địa bàn hành chính
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">
              Thống kê số lượng phản ánh và tỷ lệ hoàn thành tại từng Phường/Xã thực tế ({filteredAreas.length} địa bàn)
            </p>
          </div>
          <input
            type="text"
            value={areaSearch}
            onChange={(e) => setAreaSearch(e.target.value)}
            placeholder="Tìm Tỉnh/TP hoặc Phường/Xã..."
            className="px-3 py-1.5 text-[12px] bg-gray-50 border border-gray-200 rounded-xl outline-none focus:bg-white focus:border-orange-500 w-full sm:w-56"
          />
        </div>

        {filteredAreas.length === 0 ? (
          <p className="text-center py-8 text-xs text-gray-400">
            {loading ? 'Đang tải thống kê địa bàn...' : 'Không có dữ liệu địa bàn phù hợp với bộ lọc.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3.5">
            {filteredAreas.map((a, idx) => {
              const rate = a.rate || (a.count > 0 ? Math.round((a.done / a.count) * 100) : 0);
              return (
                <div key={`${a.province}-${a.ward}-${idx}`} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-[10px] font-bold flex-shrink-0">
                        {a.province}
                      </span>
                      <span className="font-semibold text-gray-800 truncate">{a.ward}</span>
                    </div>
                    <span className="font-mono-cf text-slate-600 flex-shrink-0">
                      <strong className="text-orange-600">{a.done}</strong>/{a.count} hồ sơ ({rate}%)
                    </span>
                  </div>
                  <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-orange-500 rounded-full transition-all duration-500"
                      style={{ width: `${(a.count / maxAreaCount) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* =========================================================================
          6. BẢNG THỐNG KÊ KẾT QUẢ XỬ LÝ THEO CƠ QUAN PHỤ TRÁCH
         ========================================================================= */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={SECTION_TITLE}>
              Thống kê kết quả xử lý theo cơ quan phụ trách
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">
              Tổng hợp khối lượng hồ sơ và tỷ lệ hoàn thành tại từng Sở/Ngành & UBND Phường/Xã
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={deptTableLevel}
              onChange={(e) => setDeptTableLevel(e.target.value as 'ALL' | 'CITY' | 'WARD')}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-gray-50 border border-gray-200 rounded-xl text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
            >
              <option value="ALL">Mọi cấp quản lý</option>
              <option value="CITY">Cấp Thành phố</option>
              <option value="WARD">Cấp Phường / Xã</option>
            </select>
            <input
              type="text"
              value={deptTableSearch}
              onChange={(e) => setDeptTableSearch(e.target.value)}
              placeholder="Tìm tên hoặc mã đơn vị..."
              className="px-3 py-1.5 text-[12px] bg-gray-50 border border-gray-200 rounded-xl outline-none focus:bg-white focus:border-orange-500 w-48"
            />
            <span className="px-2.5 py-1 rounded-full bg-gray-100 text-gray-600 text-xs font-semibold">
              {filteredDepts.length} đơn vị
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/80">
                {[
                  'Cơ quan phụ trách',
                  'Cấp quản lý',
                  'Tổng tiếp nhận',
                  'Đang xử lý',
                  'Đã hoàn thành',
                  'Quá hạn SLA',
                  'Tỷ lệ hoàn thành',
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-[12px] font-semibold text-slate-600  whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredDepts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-gray-400 text-xs">
                    {loading ? 'Đang tải bảng thống kê đơn vị...' : 'Chưa có dữ liệu thống kê đơn vị.'}
                  </td>
                </tr>
              ) : (
                filteredDepts.map((d) => (
                  <tr key={d.id || d.name} className="hover:bg-orange-50/40 transition-colors">
                    <td className="px-4 py-3.5">
                      <p className="text-[13px] font-bold text-gray-900">{d.name}</p>
                      <p className="font-mono text-[10px] text-gray-400">
                        {d.id && d.id.length > 12 ? `#${d.id.slice(0, 8)}` : d.id || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          d.level === 'CITY'
                            ? 'bg-orange-50 text-orange-700 border-orange-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {d.level === 'CITY' ? 'Cấp Thành phố' : 'Cấp Phường / Xã'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs font-bold text-gray-900">
                      {d.total}
                    </td>
                    <td className="px-4 py-3.5 font-mono-cf text-xs font-semibold text-orange-600">
                      {d.inProgress}
                    </td>
                    <td className="px-4 py-3.5 font-mono-cf text-xs font-semibold text-slate-800">
                      {d.completed}
                    </td>
                    <td className={`px-4 py-3.5 font-mono-cf text-xs font-semibold ${d.overdue > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                      {d.overdue}
                    </td>
                    <td className="px-4 py-3.5 w-48">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-orange-600 transition-all duration-500"
                            style={{ width: `${Math.min(100, d.rate)}%` }}
                          />
                        </div>
                        <span className="font-mono-cf text-xs font-bold text-slate-800 w-10 text-right">
                          {d.rate}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =========================================================================
          7. THỐNG KÊ NHÂN VIÊN TRỄ DEADLINE THEO THÁNG
         ========================================================================= */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={SECTION_TITLE}>
              Thống kê nhân viên trễ deadline theo tháng
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">
              Theo dõi số lần trễ hạn xử lý bước và mốc thời gian chi tiết của từng cán bộ kỹ thuật toàn hệ thống
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={violationDeptId}
              onChange={(e) => setViolationDeptId(e.target.value)}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-gray-50 border border-gray-200 rounded-xl text-gray-700 outline-none focus:border-orange-500 cursor-pointer max-w-[200px]"
            >
              <option value="ALL">Tất cả cơ quan</option>
              {departments.map((d) => (
                <option key={d.departmentId} value={d.departmentId}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={violationMonth}
              onChange={(e) => setViolationMonth(Number(e.target.value))}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-gray-50 border border-gray-200 rounded-xl text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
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
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-gray-50 border border-gray-200 rounded-xl text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
            >
              {violationYearOptions.map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={violationSearch}
              onChange={(e) => setViolationSearch(e.target.value)}
              placeholder="Tìm tên, email nhân viên..."
              className="px-3 py-1.5 text-[12px] bg-gray-50 border border-gray-200 rounded-xl outline-none focus:bg-white focus:border-orange-500 w-44"
            />
            <button
              type="button"
              onClick={() => setOnlyWithViolations((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                onlyWithViolations
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
              }`}
            >
              {onlyWithViolations ? '✓ Chỉ có trễ hạn' : 'Chỉ hiện có trễ hạn'}
            </button>
            <button
              type="button"
              onClick={loadStaffViolations}
              disabled={loadingViolations}
              className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-gray-50 border border-gray-200 hover:bg-gray-100 text-gray-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <RefreshIcon className={`w-3.5 h-3.5 ${loadingViolations ? 'animate-spin text-orange-500' : ''}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Tóm tắt nhanh */}
        <div className="px-5 py-3 bg-slate-50/70 border-b border-gray-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">Tổng nhân viên theo dõi</span>
            <span className="font-display text-lg font-extrabold text-slate-900 tabular-nums">
              {violationSummaryKpis.totalStaff}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">Nhân viên có trễ hạn</span>
            <span
              className={`font-display text-lg font-extrabold tabular-nums ${
                violationSummaryKpis.violatingStaff > 0 ? 'text-red-600' : 'text-emerald-600'
              }`}
            >
              {violationSummaryKpis.violatingStaff}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500">
              Tổng lượt trễ T{String(violationMonth).padStart(2, '0')}/{violationYear}
            </span>
            <span
              className={`font-display text-lg font-extrabold tabular-nums ${
                violationSummaryKpis.totalCount > 0 ? 'text-red-600' : 'text-emerald-600'
              }`}
            >
              {violationSummaryKpis.totalCount}
            </span>
          </div>
        </div>

        {violationsError && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[12px] font-medium">
            {violationsError}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/80">
                {[
                  'Nhân viên kỹ thuật',
                  'Email công vụ',
                  'Kỳ thống kê',
                  'Số lần trễ hạn',
                  'Lần trễ gần nhất',
                  'Thao tác',
                ].map((h, i) => (
                  <th
                    key={h}
                    className={`px-4 py-3 text-[12px] font-semibold text-slate-600 whitespace-nowrap ${
                      i === 5 ? 'text-right' : ''
                    }`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loadingViolations ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-gray-400 text-xs">
                    Đang tải thống kê trễ deadline nhân viên...
                  </td>
                </tr>
              ) : filteredStaffViolations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-gray-400 text-xs">
                    Không có dữ liệu nhân viên phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredStaffViolations.map((s) => {
                  const latestViolation = s.violations[0];
                  return (
                    <tr
                      key={s.staffId || s.staffEmail}
                      onClick={() => setSelectedViolationStaff(s)}
                      className="hover:bg-orange-50/40 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3.5">
                        <p className="text-[13px] font-bold text-gray-900">{s.staffName || 'Nhân viên'}</p>
                        <p className="font-mono text-[10px] text-gray-400">
                          {s.staffId ? `#${s.staffId.slice(0, 8)}` : '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-[12px] text-slate-600">
                        {s.staffEmail || '—'}
                      </td>
                      <td className="px-4 py-3.5 font-mono-cf text-[12px] text-slate-700">
                        T{String(s.month).padStart(2, '0')}/{s.year}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            s.totalViolations > 0
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {s.totalViolations} lần
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-[12px] text-slate-600 max-w-[240px]">
                        {latestViolation ? (
                          <div>
                            <p className="font-semibold text-slate-800 truncate">
                              {latestViolation.stepName}
                            </p>
                            <p className="font-mono-cf text-[11px] text-red-600">
                              {formatViolationDateTime(latestViolation.missedAt || latestViolation.deadline)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Đúng hạn</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedViolationStaff(s);
                          }}
                          className="text-[12px] font-semibold text-orange-600 hover:text-orange-700 cursor-pointer"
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
      </div>

      {selectedViolationStaff && (
        <DeadlineViolationsModal
          mode="staff"
          staffId={selectedViolationStaff.staffId}
          staffName={selectedViolationStaff.staffName}
          staffEmail={selectedViolationStaff.staffEmail}
          initialMonth={violationMonth}
          initialYear={violationYear}
          onClose={() => setSelectedViolationStaff(null)}
          onOpenTicket={onOpenTicket}
        />
      )}
    </div>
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
