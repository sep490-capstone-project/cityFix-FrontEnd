import { useState, useEffect, useMemo } from 'react';
import { message } from 'antd';
import { User, statusInfo, priorityInfo, DEPARTMENTS } from '../data';
import {
  fetchAllStaffTicketsComplete,
  getStaffTicketSteps,
  getStaffTicketQueue,
  startQueuedStaffTicket,
  StaffTicketItem,
  StaffTicketStep,
  StaffQueuedTicketItem,
  ApiError,
  matchesSearch,
  subscribeWebSocketNotification,
  getMyDeadlineViolations,
  StaffDeadlineViolationSummary,
  formatViolationDateTime,
} from '../services';
import { DeadlineViolationsModal } from '../components';
import {
  BuildingIcon,
  CheckCircleIcon,
  MapPinIcon,
} from './StaffIcons';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { formatVnDateTime, formatVnTime, getVnNowYearMonth } from '../utils/datetime';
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
  currentUser: User;
  onOpenTicket: (ticketOrId: any) => void;
  onViewAll: () => void;
}

type FilterTab =
  | 'all'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'urgent';

function SearchIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

export default function StaffDashboard({ currentUser, onOpenTicket, onViewAll }: Props) {
  const [tickets, setTickets] = useState<StaffTicketItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [activeSteps, setActiveSteps] = useState<Array<{ ticket: StaffTicketItem; step: StaffTicketStep }>>([]);
  const [queueItems, setQueueItems] = useState<StaffQueuedTicketItem[]>([]);
  const [startingQueueId, setStartingQueueId] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('Vừa xong');
  const [myViolations, setMyViolations] = useState<StaffDeadlineViolationSummary | null>(null);
  const [loadingViolations, setLoadingViolations] = useState<boolean>(false);
  const [showViolationsModal, setShowViolationsModal] = useState<boolean>(false);

  async function loadMyViolations() {
    setLoadingViolations(true);
    try {
      const res = await getMyDeadlineViolations();
      setMyViolations(res);
    } catch (err) {
      console.warn('Lỗi tải thống kê trễ deadline cá nhân:', err);
    } finally {
      setLoadingViolations(false);
    }
  }

  async function loadDashboardTickets() {
    setLoading(true);
    loadMyViolations();
    try {
      const [list, queueRes] = await Promise.all([
        fetchAllStaffTicketsComplete(),
        getStaffTicketQueue().catch(() => [] as StaffQueuedTicketItem[]),
      ]);
      setTickets(list);
      setQueueItems(Array.isArray(queueRes) ? queueRes : []);

      const activeTickets = list
        .filter((t) => {
          const st = (t.status || '').trim().toUpperCase();
          return st === 'IN_PROGRESS' || st === 'ASSIGNED' || st === 'RESOLVED';
        })
        .slice(0, 6);
      const stepsPromises = activeTickets.map(async (t) => {
        try {
          const tSteps =
            t.steps && t.steps.length > 0
              ? t.steps
              : await getStaffTicketSteps(t.id || t.ticketId || '');
          return (tSteps || [])
            .filter((s) => s.status !== 'COMPLETED' && s.status !== 'CANCELLED')
            .map((s) => ({ ticket: t, step: s }));
        } catch {
          return [];
        }
      });
      const settled = await Promise.all(stepsPromises);
      setActiveSteps(settled.flat().slice(0, 6));
      setLastRefreshed(formatVnTime(new Date()));
    } catch (err) {
      console.warn('Lỗi tải dữ liệu dashboard cán bộ:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboardTickets();
  }, [currentUser.userId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadDashboardTickets();
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [currentUser.userId]);

  const normSt = (s?: string) => (s || '').trim().toUpperCase();
  const totalCount = tickets.length;

  const assignedTickets = useMemo(
    () =>
      tickets.filter(
        (t) =>
          !['IN_PROGRESS', 'COMPLETED', 'RESOLVED', 'CANCELLED', 'REJECTED'].includes(
            normSt(t.status)
          )
      ),
    [tickets]
  );

  const inProgressOnlyTickets = useMemo(
    () => tickets.filter((t) => normSt(t.status) === 'IN_PROGRESS'),
    [tickets]
  );

  const inProgressTickets = useMemo(
    () => [...assignedTickets, ...inProgressOnlyTickets],
    [assignedTickets, inProgressOnlyTickets]
  );

  const completedTickets = useMemo(
    () => tickets.filter((t) => normSt(t.status) === 'COMPLETED'),
    [tickets]
  );

  const resolvedPendingTickets = useMemo(
    () => tickets.filter((t) => normSt(t.status) === 'RESOLVED'),
    [tickets]
  );

  const cancelledTickets = useMemo(
    () => tickets.filter((t) => ['CANCELLED', 'REJECTED'].includes(normSt(t.status))),
    [tickets]
  );

  const criticalTickets = useMemo(
    () => tickets.filter((t) => hasTicketSosFlag(t)),
    [tickets]
  );

  const activeCriticalTickets = useMemo(
    () => tickets.filter((t) => isTicketActiveSos(t)),
    [tickets]
  );

  const recentFinished = useMemo(
    () => tickets.filter((t) => ['COMPLETED', 'RESOLVED'].includes(normSt(t.status))).slice(0, 5),
    [tickets]
  );

  const completionRate = totalCount > 0 ? Math.round((completedTickets.length / totalCount) * 100) : 0;
  const resolvedPct = totalCount > 0 ? Math.round((resolvedPendingTickets.length / totalCount) * 100) : 0;
  const cancelledPct = totalCount > 0 ? Math.round((cancelledTickets.length / totalCount) * 100) : 0;
  const inProgressPct = totalCount > 0 ? Math.max(0, 100 - completionRate - resolvedPct - cancelledPct) : 0;

  const displayedTickets = useMemo(() => {
    let list = tickets;
    if (filterTab === 'ASSIGNED') {
      list = assignedTickets;
    } else if (filterTab === 'IN_PROGRESS') {
      list = inProgressTickets;
    } else if (filterTab === 'COMPLETED') {
      list = completedTickets;
    } else if (filterTab === 'RESOLVED') {
      list = resolvedPendingTickets;
    } else if (filterTab === 'CANCELLED') {
      list = cancelledTickets;
    } else if (filterTab === 'urgent') {
      list = criticalTickets;
    }

    if (search.trim()) {
      const q = search.trim();
      list = list.filter((t) => {
        const shortId = (t.id || t.ticketId || '').slice(0, 8);
        return (
          matchesSearch(t.id, q) ||
          matchesSearch(t.ticketId, q) ||
          matchesSearch(shortId, q) ||
          matchesSearch(t.categoryName, q) ||
          matchesSearch(t.subCategoryName, q) ||
          matchesSearch(t.description, q) ||
          matchesSearch(t.address, q) ||
          matchesSearch(t.ward, q) ||
          matchesSearch(t.province, q)
        );
      });
    }

    return list.slice(0, 10);
  }, [
    tickets,
    filterTab,
    search,
    assignedTickets,
    inProgressOnlyTickets,
    completedTickets,
    resolvedPendingTickets,
    cancelledTickets,
    criticalTickets,
  ]);

  async function handleStartQueuedTicket(item: StaffQueuedTicketItem) {
    const tid = item?.ticket?.id || item?.ticket?.ticketId || '';
    if (!tid || startingQueueId) return;
    setStartingQueueId(tid);
    try {
      await startQueuedStaffTicket(tid);
      message.success(
        `Đã bắt đầu xử lý hồ sơ #${tid.slice(0, 8)} (vị trí #1). Thời hạn SLA đã được tính từ lúc này.`
      );
      await loadDashboardTickets();
    } catch (err: any) {
      message.error(
        err instanceof ApiError
          ? err.message
          : 'Không thể bắt đầu hồ sơ này. Vui lòng thử lại.'
      );
    } finally {
      setStartingQueueId(null);
    }
  }

  const deptName =
    DEPARTMENTS.find((d) => d.departmentId === currentUser.departmentId)?.name ||
    'Đơn vị tiếp nhận & xử lý kỹ thuật';

  const handleExportCsv = () => {
    downloadCsvFile(
      'CityFix_Cong_Viec_Can_Bo',
      [
        'Mã hồ sơ',
        'Danh mục',
        'Nội dung phản ánh',
        'Địa chỉ hiện trường',
        'Độ ưu tiên',
        'Trạng thái',
        'Ngày tiếp nhận',
      ],
      tickets.map((t) => [
        t.id || t.ticketId || '',
        t.categoryName || 'Sự cố hạ tầng',
        t.description || '',
        t.address || 'Hiện trường',
        priorityInfo(t.priority || t.subCategories?.[0]?.priority).label,
        statusInfo(t.status as any).label,
        formatVnDateTime(t.createdAt, ''),
      ])
    );
    message.success(`Đã xuất ${tickets.length} hồ sơ công việc ra file CSV!`);
  };

  const handleExportExcel = () => {
    downloadExcelReport(
      'CityFix_Bao_Cao_Cong_Viec_Can_Bo',
      `BÁO CÁO KẾT QUẢ XỬ LÝ HIỆN TRƯỜNG — ${currentUser.fullName.toUpperCase()}`,
      `Cán bộ kỹ thuật: ${currentUser.fullName} • Đơn vị: ${deptName} • Tỷ lệ hoàn tất: ${completionRate}%`,
      [
        {
          heading: '1. Tổng hợp chỉ số thực hiện cá nhân / đơn vị',
          headers: ['Chỉ tiêu', 'Số lượng', 'Ghi chú'],
          rows: [
            ['Tổng hồ sơ được phân công', totalCount, 'Toàn bộ hồ sơ tiếp nhận'],
            ['Đang xử lý tại hiện trường', inProgressTickets.length, 'Đang thực hiện các bước kỹ thuật'],
            ['Chờ Quản lý điều phối nghiệm thu (RESOLVED)', resolvedPendingTickets.length, 'Đã tải minh chứng hoàn tất bước'],
            ['Đã hoàn thành chính thức (COMPLETED)', completedTickets.length, `Đạt tỷ lệ ${completionRate}%`],
            ['Sự cố khẩn cấp (SOS)', criticalTickets.length, 'Ưu tiên xử lý hàng đầu'],
          ],
        },
        {
          heading: '2. Các bước công việc đang giao cần xử lý',
          headers: ['Mã hồ sơ', 'Tên bước công việc', 'Địa chỉ hiện trường', 'Trạng thái bước'],
          rows: activeSteps.map(({ ticket, step }, idx) => [
            ticket.id || ticket.ticketId || '',
            step.stepName || (step as any).name || step.notes || `Bước ${idx + 1}`,
            ticket.address || 'Hiện trường',
            statusInfo(step.status || 'PENDING').label,
          ]),
        },
        {
          heading: '3. Danh sách hồ sơ tiếp nhận & xử lý',
          headers: ['Mã hồ sơ', 'Danh mục', 'Nội dung', 'Địa chỉ', 'Độ ưu tiên', 'Trạng thái', 'Ngày tạo'],
          rows: tickets.map((t) => [
            t.id || t.ticketId || '',
            t.categoryName || 'Sự cố hạ tầng',
            t.description || '',
            t.address || 'Hiện trường',
            priorityInfo(t.priority || t.subCategories?.[0]?.priority).label,
            statusInfo(t.status as any).label,
            formatVnDateTime(t.createdAt, ''),
          ]),
        },
      ]
    );
    message.success('Đã xuất báo cáo công việc (.xls) thành công!');
  };

  return (
    <div className={PAGE_CONTAINER}>
      {/* =========================================================================
          1. CLEAN COMMAND HEADER (ĐỒNG BỘ VỚI ADMIN & MANAGER DASHBOARD)
         ========================================================================= */}
      <PageHeader
        title="Tổng quan"
        badges={
          <>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Đang trực ca kỹ thuật
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200 inline-flex items-center gap-1.5">
              <BuildingIcon className="w-3.5 h-3.5 text-orange-600" />
              {deptName}
            </span>
          </>
        }
        subtitle={
          <>
            Cán bộ kỹ thuật: <strong className="text-slate-800">{currentUser.fullName}</strong> • Tiếp nhận bước xử lý, khắc phục sự cố hiện trường và tải ảnh minh chứng nghiệm thu
          </>
        }
        actions={
          <>
            <span className="text-[11px] text-slate-400 hidden sm:inline mr-1">
              Cập nhật: <strong className="text-slate-600 font-semibold">{lastRefreshed}</strong>
            </span>

            <button
              onClick={loadDashboardTickets}
              disabled={loading}
              className="h-9 px-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-700 text-[12px] font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <svg
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-slate-500'}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
              <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
            </button>

            <button
              onClick={handleExportCsv}
              className="hidden sm:inline-flex items-center h-9 px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Xuất CSV
            </button>

            <button
              onClick={handleExportExcel}
              className="hidden sm:inline-flex items-center h-9 px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Xuất báo cáo (.xls)
            </button>

            <button
              onClick={onViewAll}
              className="h-9 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[12px] font-semibold transition-colors shadow-2xs cursor-pointer"
            >
              Xem tất cả ({totalCount}) →
            </button>
          </>
        }
      />

      {/* =========================================================================
          2. CẢNH BÁO SỰ CỐ KHẨN CẤP (SOS)
         ========================================================================= */}
      {activeCriticalTickets.length > 0 && (
        <div className="relative overflow-hidden rounded-2xl border-2 border-red-400 bg-gradient-to-r from-red-50 via-red-50/95 to-white px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <SosLeftAccentBar />
          <div className="flex items-center gap-3 flex-wrap pl-1">
            <SosBadge size="md" />
            <div className="text-[12px]">
              <span className="font-bold text-red-950">
                Cảnh báo sự cố khẩn cấp ({activeCriticalTickets.length} hồ sơ đang mở):
              </span>{' '}
              <span className="text-red-800">
                Ưu tiên tiếp cận hiện trường ngay ({activeCriticalTickets.map((t) => `#${(t.id || t.ticketId || '').slice(0, 8)}`).join(', ')})
              </span>
            </div>
          </div>

          <button
            onClick={() => setFilterTab(filterTab === 'urgent' ? 'all' : 'urgent')}
            className="h-8 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[12px] font-bold transition-colors self-start sm:self-auto cursor-pointer shadow-2xs"
          >
            {filterTab === 'urgent' ? 'Hiện lại tất cả' : `Lọc hồ sơ SOS (${criticalTickets.length}) →`}
          </button>
        </div>
      )}

      {/* =========================================================================
          3. 5 THẺ ĐỦ TRẠNG THÁI ĐƯỢC GIAO TRÊN CÙNG 1 HÀNG NGANG (ĐÃ GỘP ĐÃ PHÂN CÔNG VÀO ĐANG XỬ LÝ)
         ========================================================================= */}
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 xl:gap-2.5">
          {[
            {
              label: 'Tổng được giao',
              val: totalCount,
              sub: `Hoàn thành: ${completionRate}%`,
              tab: 'all' as FilterTab,
            },
            {
              label: 'Đang xử lý',
              val: inProgressTickets.length,
              sub: `${activeSteps.length} bước cần làm`,
              tab: 'IN_PROGRESS' as FilterTab,
            },
            {
              label: 'Đã giải quyết',
              val: resolvedPendingTickets.length,
              sub: 'Chờ nghiệm thu',
              tab: 'RESOLVED' as FilterTab,
            },
            {
              label: 'Hoàn thành',
              val: completedTickets.length,
              sub: 'Đã đóng hồ sơ',
              tab: 'COMPLETED' as FilterTab,
            },
            {
              label: 'Đã hủy / từ chối',
              val: cancelledTickets.length,
              sub: cancelledTickets.length > 0 ? `Chiếm ${cancelledPct}%` : 'Không có hồ sơ hủy',
              tab: 'CANCELLED' as FilterTab,
            },
          ].map((kpi) => {
            const isSelected = filterTab === kpi.tab;
            return (
              <button
                key={kpi.tab}
                type="button"
                title={`${kpi.label}: ${kpi.val} hồ sơ (${kpi.sub})`}
                onClick={() => setFilterTab(isSelected && kpi.tab !== 'all' ? 'all' : kpi.tab)}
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

        {/* Thanh Tiến Độ Hoàn Tất Công Việc Cá Nhân (Đồng bộ sắc độ Cam - Slate) */}
        <div className="bg-white border border-slate-200 rounded-2xl px-5 py-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 space-y-1.5">
            <div className="flex items-center justify-between text-[12px] flex-wrap gap-2">
              <span className="font-bold text-slate-800">
                Tiến độ hoàn thành công việc được giao
              </span>
              <div className="flex items-center gap-3 flex-wrap text-[11px] font-semibold text-slate-600">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Đã hoàn thành: <strong className="text-slate-900">{completedTickets.length}</strong> ({completionRate}%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-orange-400" />
                  Chờ nghiệm thu: <strong className="text-slate-900">{resolvedPendingTickets.length}</strong> ({resolvedPct}%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-slate-300" />
                  Đang xử lý: <strong className="text-slate-900">{inProgressTickets.length}</strong> ({inProgressPct}%)
                </span>
              </div>
            </div>

            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex gap-0.5">
              <div
                title={`Đã hoàn thành: ${completedTickets.length}`}
                className="h-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${completionRate}%` }}
              />
              <div
                title={`Chờ Quản lý điều phối duyệt: ${resolvedPendingTickets.length}`}
                className="h-full bg-orange-400 transition-all duration-500"
                style={{ width: `${resolvedPct}%` }}
              />
              <div
                title={`Đang xử lý: ${inProgressTickets.length}`}
                className="h-full bg-slate-300 transition-all duration-500"
                style={{ width: `${inProgressPct}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] flex-shrink-0 border-t sm:border-t-0 sm:border-l border-slate-100 pt-2 sm:pt-0 sm:pl-4">
            <button
              type="button"
              onClick={() => setFilterTab(filterTab === 'urgent' ? 'all' : 'urgent')}
              className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                filterTab === 'urgent'
                  ? 'bg-red-600 text-white border-red-700'
                  : criticalTickets.length > 0
                  ? 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-red-200 hover:text-red-600'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  filterTab === 'urgent'
                    ? 'bg-white animate-ping'
                    : activeCriticalTickets.length > 0
                    ? 'bg-red-600 animate-ping'
                    : 'bg-slate-400'
                }`}
              />
              <span>SOS ({criticalTickets.length})</span>
            </button>
            <span className="px-2.5 py-1 rounded-lg bg-orange-50 text-orange-700 font-bold border border-orange-200">
              {activeSteps.length} bước cần làm
            </span>
          </div>
        </div>

        {/* Thẻ Thống kê trễ deadline cá nhân trong tháng (GET /api/v1/staff/deadline-violations/me) */}
        {(() => {
          const vnNow = getVnNowYearMonth();
          const vMonth = myViolations?.month || vnNow.month;
          const vYear = myViolations?.year || vnNow.year;
          const vCount = myViolations?.totalViolations ?? 0;
          const latestV = myViolations?.violations?.[0];

          return (
            <div
              className={`rounded-2xl border px-5 py-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                vCount > 0
                  ? 'bg-red-50/60 border-red-200'
                  : 'bg-white border-slate-200'
              }`}
            >
              <div className="flex items-start sm:items-center gap-4 min-w-0">
                <div
                  className={`min-w-[84px] px-3.5 py-2.5 rounded-2xl border shadow-2xs flex flex-col items-center justify-center flex-shrink-0 ${
                    vCount > 0
                      ? 'bg-white border-red-200 text-red-600'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-600'
                  }`}
                >
                  <span className="font-display text-2xl font-extrabold leading-none tabular-nums">
                    {loadingViolations ? '…' : vCount}
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wide whitespace-nowrap mt-1">
                    {vCount > 0 ? 'Trễ hạn' : 'Đúng hạn'}
                  </span>
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[14px] font-bold text-slate-900">
                      Thống kê trễ deadline cá nhân (Tháng {String(vMonth).padStart(2, '0')}/{vYear})
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                        vCount > 0
                          ? 'bg-red-100/90 text-red-700 border-red-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                          vCount > 0 ? 'bg-red-500' : 'bg-emerald-500'
                        }`}
                      />
                      <span>{vCount > 0 ? `${vCount} lần trễ` : 'Đúng hạn 100%'}</span>
                    </span>
                  </div>
                  <p className="text-[12.5px] text-slate-600 mt-1 truncate">
                    {loadingViolations
                      ? 'Đang tải thống kê trễ deadline trong tháng...'
                      : vCount === 0
                      ? 'Bạn chưa có bước xử lý nào bị trễ deadline trong tháng này.'
                      : latestV
                      ? `Gần nhất: "${latestV.stepName}" — ghi nhận trễ lúc ${formatViolationDateTime(latestV.missedAt || latestV.deadline)}`
                      : `Ghi nhận ${vCount} lần trễ deadline trong tháng này.`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 flex-shrink-0 w-full sm:w-auto">
                {latestV?.ticketId && (
                  <button
                    type="button"
                    onClick={() => onOpenTicket(latestV.ticketId)}
                    className="h-9 sm:h-8 px-3 rounded-xl bg-white border border-red-200 hover:bg-red-50 text-red-700 text-[12px] font-semibold transition-colors cursor-pointer flex-1 sm:flex-none text-center"
                  >
                    Mở hồ sơ #{latestV.ticketId.slice(0, 8)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowViolationsModal(true)}
                  className={`h-9 sm:h-8 px-3.5 rounded-xl text-[12px] font-semibold transition-colors cursor-pointer flex-1 sm:flex-none text-center ${
                    vCount > 0
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  Xem lịch sử & chi tiết →
                </button>
              </div>
            </div>
          );
        })()}
      </div>

      {/* =========================================================================
          3B. HÀNG CHỜ XỬ LÝ PRIORITY FIFO (GET /api/v1/staff/tickets/queue)
         ========================================================================= */}
      {queueItems.length > 0 && (
        <div className="bg-white border border-orange-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-4 sm:px-5 py-3.5 border-b border-orange-100 bg-gradient-to-r from-orange-50/80 via-amber-50/40 to-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={SECTION_TITLE}>Hàng chờ xử lý (Priority FIFO)</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-orange-600 text-white">
                  {queueItems.length} hồ sơ đang chờ
                </span>
              </div>
              <p className="text-[12px] text-slate-600 mt-0.5">
                Vé <strong>SOS</strong> luôn được xếp lên đầu hàng chờ. Chỉ có thể bấm <strong>Bắt đầu xử lý</strong> cho hồ sơ ở vị trí <strong>#1</strong> (SLA chỉ tính từ lúc bắt đầu).
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {queueItems.map((item) => {
              const t = item.ticket;
              const tid = t?.id || t?.ticketId || '';
              const isSos = Boolean(item.isLifeThreatening || t?.isLifeThreatening);
              const isHead = Boolean(item.canStart && item.queuePosition === 1);
              const isStartingThis = startingQueueId === tid;
              const catLabel =
                t?.categoryName ||
                (Array.isArray(t?.subCategories) &&
                  (t.subCategories[0]?.name || (t.subCategories[0] as any)?.subCategoryName)) ||
                'Sự cố hạ tầng';

              return (
                <div
                  key={`queue-${tid}-${item.queuePosition}`}
                  className={`relative px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isSos
                      ? 'bg-red-50/60 hover:bg-red-50/90'
                      : isHead
                      ? 'bg-orange-50/30 hover:bg-orange-50/60'
                      : 'hover:bg-slate-50/80'
                  }`}
                >
                  {isSos && <SosLeftAccentBar />}
                  <div
                    onClick={() => onOpenTicket(t)}
                    className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer pl-1"
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex flex-col items-center justify-center flex-shrink-0 border font-mono-cf font-extrabold text-xs ${
                        isHead
                          ? isSos
                            ? 'bg-red-600 text-white border-red-600 shadow-xs'
                            : 'bg-orange-600 text-white border-orange-600 shadow-xs'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      #{item.queuePosition}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <TicketIdBadge id={tid} isSos={isSos} />
                        {isSos && <SosBadge size="sm" />}
                        <span className="text-[11px] font-semibold text-slate-600">
                          {catLabel}
                        </span>
                        {item.readyStepIds.length > 0 && (
                          <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                            {item.readyStepIds.length} bước sẵn sàng
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] font-bold text-slate-900 truncate">
                        {t?.description || 'Chưa có mô tả chi tiết'}
                      </p>
                      <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 truncate max-w-[320px]">
                          <MapPinIcon className="w-3 h-3 text-slate-400 flex-shrink-0" />
                          <span className="truncate">{t?.address || 'Chưa có địa chỉ'}</span>
                        </span>
                        {item.queuedAt && (
                          <span className="font-mono-cf text-[10.5px] text-slate-400">
                            Vào hàng chờ: {formatVnDateTime(item.queuedAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0 pl-1 sm:pl-0">
                    {isHead ? (
                      <button
                        type="button"
                        disabled={Boolean(startingQueueId)}
                        onClick={() => handleStartQueuedTicket(item)}
                        className={`h-9 px-3.5 rounded-xl text-white text-[12px] font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 ${
                          isSos
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-slate-900 hover:bg-slate-800'
                        }`}
                      >
                        <span>▶</span>
                        <span>
                          {isStartingThis ? 'Đang bắt đầu...' : 'Bắt đầu xử lý (#1)'}
                        </span>
                      </button>
                    ) : (
                      <span
                        className="h-9 px-3 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                        title="Cần bắt đầu hồ sơ ở vị trí #1 trước khi mở hồ sơ này"
                      >
                        <span>⏳ Chờ đến lượt (#{item.queuePosition})</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenTicket(t)}
                      className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      Chi tiết
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =========================================================================
          4. WORKSPACE 2 CỘT CÂN ĐỐI (7/12 TRÁI — 5/12 PHẢI)
         ========================================================================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* CỘT TRÁI (7/12): DANH SÁCH HỒ SƠ ĐƯỢC PHÂN CÔNG */}
        <div className="xl:col-span-7 bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs flex flex-col justify-between">
          <div className="p-4 sm:px-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={SECTION_TITLE}>Danh sách hồ sơ được phân công</h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
                  {displayedTickets.length} hiển thị
                </span>
              </div>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Bấm vào thẻ trạng thái phía trên để lọc nhanh hoặc bấm vào từng hồ sơ để cập nhật bước xử lý
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <SearchIcon className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Tìm mã, nội dung, địa chỉ..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-[12px] bg-gray-50 border border-gray-200 rounded-xl outline-none focus:bg-white focus:border-orange-500 transition-colors"
                />
              </div>

              {(filterTab !== 'all' || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterTab('all');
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
          <div className="divide-y divide-gray-100">
            {displayedTickets.length === 0 ? (
              <div className="p-10 text-center text-gray-400 text-xs">
                {loading ? 'Đang tải danh sách hồ sơ...' : 'Không có hồ sơ nào phù hợp với bộ lọc hiện tại'}
              </div>
            ) : (
              displayedTickets.map((t) => {
                const ticketId = t.id || t.ticketId || '';
                const si = statusInfo(t.status as any);
                const pi = priorityInfo(t.priority || t.subCategories?.[0]?.priority);
                const isSos = isTicketActiveSos(t);
                const isClosedSos = !isSos && hasTicketSosFlag(t);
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
                        <TicketIdBadge id={ticketId} isSos={isSos} isClosedSos={isClosedSos} />
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold truncate max-w-[220px] ${
                            isSos
                              ? 'bg-white text-red-900 border-red-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {catName}
                        </span>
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

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1 min-w-0 max-w-full sm:max-w-[260px]">
                          <MapPinIcon className={`w-3 h-3 flex-shrink-0 ${isSos ? 'text-red-600' : 'text-orange-500'}`} />
                          <span className="truncate">{t.address || 'Hiện trường'}</span>
                        </span>
                        <span className="hidden sm:inline">•</span>
                        <span className="font-mono-cf text-[10px]">
                          {formatVnDateTime(t.createdAt, 'Vừa xong')}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 flex-shrink-0 w-full sm:w-auto pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      {isSos ? (
                        <SosBadge size="sm" />
                      ) : isClosedSos ? (
                        <span className="inline-flex items-center whitespace-nowrap text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                          SOS · Đã đóng
                        </span>
                      ) : (
                        <PriorityBadge priority={t.priority || t.subCategories?.[0]?.priority} size="xs" />
                      )}

                      <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 whitespace-nowrap ${si.cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${si.dot}`} />
                        {si.label}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenTicket(t);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-600 text-orange-700 hover:text-white border border-orange-200 hover:border-orange-600 text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer"
                      >
                        Xử lý →
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-5 py-3 bg-gray-50/70 border-t border-gray-100 flex items-center justify-between text-[12px]">
            <span className="text-gray-500">
              Hiển thị <strong>{displayedTickets.length}</strong> / <strong>{totalCount}</strong> hồ sơ
            </span>
            <button
              onClick={onViewAll}
              className="font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
            >
              Xem toàn bộ hồ sơ được giao →
            </button>
          </div>
        </div>

        {/* CỘT PHẢI (5/12): BƯỚC KỸ THUẬT CẦN THỰC HIỆN & KẾT QUẢ GẦN ĐÂY */}
        <div className="xl:col-span-5 space-y-5">
          {/* Card 1: Các bước kỹ thuật đang giao xử lý */}
          <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className={SECTION_TITLE}>
                  Bước kỹ thuật cần thực hiện
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Các bước công việc cụ thể đang giao cho bạn tại hiện trường
                </p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                {activeSteps.length} bước
              </span>
            </div>

            {activeSteps.length === 0 ? (
              <div className="p-6 text-center text-gray-400 text-xs flex flex-col items-center gap-1">
                <CheckCircleIcon className="w-5 h-5 text-emerald-500" />
                <span className="font-semibold text-gray-700 mt-1">Không có bước kỹ thuật tồn đọng</span>
                <span className="text-[11px]">Tất cả các bước được giao hiện đã hoàn tất</span>
              </div>
            ) : (
              <div className="divide-y divide-gray-100 max-h-[300px] overflow-y-auto scrollbar-thin">
                {activeSteps.map(({ ticket, step }, sIdx) => {
                  const sInfo = statusInfo(step.status || 'PENDING');
                  const stepTitle =
                    step.stepName ||
                    (step as any).name ||
                    (step as any).title ||
                    (step as any).stepTitle ||
                    (step as any).step?.stepName ||
                    (step as any).step?.name ||
                    step.notes ||
                    `Bước xử lý ${sIdx + 1}`;

                  return (
                    <div
                      key={step.id || step.stepId || sIdx}
                      onClick={() => onOpenTicket(ticket)}
                      className="p-3.5 px-5 hover:bg-orange-50/30 transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[12px] font-semibold text-slate-600">
                            #{(ticket.id || ticket.ticketId || '').slice(0, 8)}
                          </span>
                          <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${sInfo.cls}`}>
                            {sInfo.label}
                          </span>
                        </div>
                        <p className="text-[12px] font-bold text-gray-900 truncate mt-0.5 group-hover:text-orange-600 transition-colors">
                          {stepTitle}
                        </p>
                        <p className="text-[11px] text-gray-400 truncate mt-0.5">
                          {ticket.address || ticket.categoryName || 'Hiện trường'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenTicket(ticket);
                        }}
                        className="px-2.5 py-1 text-[11px] font-bold text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg transition-colors flex-shrink-0 cursor-pointer"
                      >
                        Cập nhật →
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card 2: Hồ sơ đã giải quyết / Hoàn thành gần đây & Quy trình chuẩn SOP */}
          <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className={SECTION_TITLE}>
                  Kết quả xử lý gần đây
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Hồ sơ đã tải minh chứng hoàn tất hoặc đã nghiệm thu
                </p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {recentFinished.length} hồ sơ
              </span>
            </div>

            {recentFinished.length === 0 ? (
              <div className="p-6 text-center text-gray-400 text-xs">
                Chưa có hồ sơ nào hoàn tất trong ca trực này.
              </div>
            ) : (
              <div className="divide-y divide-gray-100 max-h-[240px] overflow-y-auto scrollbar-thin">
                {recentFinished.map((t, rIdx) => {
                  const sInfo = statusInfo(t.status as any);
                  return (
                    <div
                      key={t.id || t.ticketId || rIdx}
                      onClick={() => onOpenTicket(t)}
                      className="p-3.5 px-5 hover:bg-emerald-50/30 transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[12px] font-semibold text-slate-600">
                            #{(t.id || t.ticketId || '').slice(0, 8)}
                          </span>
                          <span className="text-[11px] font-bold text-gray-900 truncate group-hover:text-emerald-700">
                            {t.categoryName || 'Sự cố hạ tầng'}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-400 truncate mt-0.5 flex items-center gap-1">
                          <MapPinIcon className="w-3 h-3 text-gray-400 flex-shrink-0" />
                          <span>{t.address || 'Hiện trường'}</span>
                        </p>
                      </div>

                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border flex-shrink-0 ${sInfo.cls}`}>
                        {sInfo.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Thanh Quy trình 3 bước SOP gọn gàng ở chân thẻ */}
            <div className="px-5 py-3 bg-gray-50/80 border-t border-gray-100">
              <p className="text-[11px] font-semibold text-slate-500  mb-1.5">
                Quy trình tác nghiệp 3 bước chuẩn SOP
              </p>
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div className="p-2 rounded-lg bg-white border border-slate-200/80">
                  <span className="font-bold text-orange-600">1. Nhận bước</span>
                  <p className="text-[10px] text-slate-500 mt-0.5">Bấm Bắt đầu xử lý</p>
                </div>
                <div className="p-2 rounded-lg bg-white border border-slate-200/80">
                  <span className="font-bold text-orange-600">2. Thi công</span>
                  <p className="text-[10px] text-slate-500 mt-0.5">Khắc phục tại chỗ</p>
                </div>
                <div className="p-2 rounded-lg bg-white border border-slate-200/80">
                  <span className="font-bold text-orange-600">3. Nghiệm thu</span>
                  <p className="text-[10px] text-slate-500 mt-0.5">Tải ảnh minh chứng</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showViolationsModal && (
        <DeadlineViolationsModal
          mode="me"
          staffName={currentUser.fullName}
          staffEmail={currentUser.email}
          initialMonth={myViolations?.month}
          initialYear={myViolations?.year}
          onClose={() => setShowViolationsModal(false)}
          onOpenTicket={(ticketId) => onOpenTicket(ticketId)}
        />
      )}
    </div>
  );
}
