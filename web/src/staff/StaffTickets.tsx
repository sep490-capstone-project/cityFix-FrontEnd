import { useState, useEffect, useMemo } from 'react';
import { message } from 'antd';
import { User, statusInfo, sevInfo, priorityInfo } from '../data';
import {
  fetchAllStaffTicketsComplete,
  getStaffTicketQueue,
  startQueuedStaffTicket,
  StaffTicketItem,
  StaffQueuedTicketItem,
  ApiError,
  matchesSearch,
  subscribeWebSocketNotification,
} from '../services';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { formatVnDateTime } from '../utils/datetime';
import { PriorityBadge } from '../components/StatusBadges';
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
  currentUser: User;
  onOpenTicket: (ticketOrId: any) => void;
}

type StaffStatusCardKey =
  | 'all'
  | 'QUEUE'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'COMPLETED'
  | 'CANCELLED';

export default function StaffTickets({ currentUser, onOpenTicket }: Props) {
  const [tickets, setTickets] = useState<StaffTicketItem[]>([]);
  const [queueItems, setQueueItems] = useState<StaffQueuedTicketItem[]>([]);
  const [startingQueueId, setStartingQueueId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusF, setStatusF] = useState<StaffStatusCardKey>('all');
  const [sevF, setSevF] = useState<string>('all');
  const [priorityF, setPriorityF] = useState<string>('all');
  const [onlySos, setOnlySos] = useState<boolean>(false);

  async function fetchAssignedTickets() {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [list, qList] = await Promise.all([
        fetchAllStaffTicketsComplete(),
        getStaffTicketQueue().catch(() => [] as StaffQueuedTicketItem[]),
      ]);
      setTickets(list);
      setQueueItems(Array.isArray(qList) ? qList : []);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Không thể tải danh sách hồ sơ được phân công.';
      setErrorMessage(msg);
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleStartQueueHead(ticketId: string) {
    if (!ticketId || startingQueueId) return;
    setStartingQueueId(ticketId);
    try {
      await startQueuedStaffTicket(ticketId);
      message.success(`Đã bắt đầu xử lý hồ sơ #${ticketId.slice(0, 8)} (đầu hàng chờ #1).`);
      await fetchAssignedTickets();
    } catch (err: any) {
      message.error(
        err instanceof ApiError ? err.message : 'Không thể bắt đầu xử lý hồ sơ này.'
      );
    } finally {
      setStartingQueueId(null);
    }
  }

  const queueMapByTicketId = useMemo(() => {
    const m = new Map<string, StaffQueuedTicketItem>();
    queueItems.forEach((item) => {
      const tid = item?.ticket?.id || item?.ticket?.ticketId || '';
      if (tid) m.set(tid, item);
    });
    return m;
  }, [queueItems]);

  useEffect(() => {
    fetchAssignedTickets();
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        fetchAssignedTickets();
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  const normSt = (s?: string) => (s || '').trim().toUpperCase();

  const assignedCount = useMemo(
    () =>
      tickets.filter(
        (t) =>
          !['IN_PROGRESS', 'COMPLETED', 'RESOLVED', 'CANCELLED', 'REJECTED'].includes(
            normSt(t.status)
          )
      ).length,
    [tickets]
  );
  const inProgressOnlyCount = useMemo(
    () => tickets.filter((t) => normSt(t.status) === 'IN_PROGRESS').length,
    [tickets]
  );
  const completedCount = useMemo(
    () => tickets.filter((t) => normSt(t.status) === 'COMPLETED').length,
    [tickets]
  );
  const resolvedCount = useMemo(
    () => tickets.filter((t) => normSt(t.status) === 'RESOLVED').length,
    [tickets]
  );
  const cancelledCount = useMemo(
    () => tickets.filter((t) => ['CANCELLED', 'REJECTED'].includes(normSt(t.status))).length,
    [tickets]
  );
  const totalSosCount = useMemo(
    () => tickets.filter((t) => hasTicketSosFlag(t)).length,
    [tickets]
  );
  const activeSosCount = useMemo(
    () => tickets.filter((t) => isTicketActiveSos(t)).length,
    [tickets]
  );

  const sourceList = useMemo(() => {
    if (statusF === 'QUEUE') {
      return queueItems.map((q) => q.ticket);
    }
    return tickets;
  }, [statusF, queueItems, tickets]);

  const filtered = sourceList.filter((t) => {
    const st = normSt(t.status);
    if (onlySos && !hasTicketSosFlag(t)) return false;

    if (statusF !== 'all' && statusF !== 'QUEUE') {
      if (statusF === 'ASSIGNED') {
        if (['IN_PROGRESS', 'COMPLETED', 'RESOLVED', 'CANCELLED', 'REJECTED'].includes(st)) {
          return false;
        }
      } else if (statusF === 'IN_PROGRESS') {
        if (['COMPLETED', 'RESOLVED', 'CANCELLED', 'REJECTED'].includes(st)) {
          return false;
        }
      } else if (statusF === 'CANCELLED') {
        if (!['CANCELLED', 'REJECTED'].includes(st)) return false;
      } else if (st !== statusF) {
        return false;
      }
    }

    if (sevF !== 'all' && t.severity !== sevF) return false;
    if (priorityF !== 'all') {
      const p = (t.priority || t.subCategories?.[0]?.priority || '').toUpperCase();
      if (p !== priorityF.toUpperCase()) return false;
    }
    if (search.trim()) {
      const q = search.trim();
      const shortId = (t.id || t.ticketId || '').slice(0, 8);
      const match =
        matchesSearch(t.id, q) ||
        matchesSearch(t.ticketId, q) ||
        matchesSearch(shortId, q) ||
        matchesSearch(t.categoryName, q) ||
        matchesSearch(t.subCategoryName, q) ||
        matchesSearch(t.description, q) ||
        matchesSearch(t.address, q) ||
        matchesSearch(t.ward, q) ||
        matchesSearch(t.province, q);
      if (!match) return false;
    }
    return true;
  });

  const isFiltered =
    search.trim() !== '' ||
    statusF !== 'all' ||
    sevF !== 'all' ||
    priorityF !== 'all' ||
    onlySos;

  function handleResetFilters() {
    setSearch('');
    setStatusF('all');
    setSevF('all');
    setPriorityF('all');
    setOnlySos(false);
  }

  const handleExportCsv = () => {
    downloadCsvFile(
      'CityFix_Danh_Sach_Ho_So_Can_Bo',
      [
        'Mã hồ sơ',
        'Danh mục',
        'Địa chỉ hiện trường',
        'Mức độ',
        'Độ ưu tiên',
        'Trạng thái',
        'Cán bộ kỹ thuật',
        'Ngày tạo',
      ],
      filtered.map((t) => [
        t.id || t.ticketId || '',
        t.categoryName || 'Sự cố hạ tầng',
        t.address || '—',
        sevInfo(t.severity || 'LOW').label,
        priorityInfo(t.priority || t.subCategories?.[0]?.priority).label,
        statusInfo(t.status as any).label,
        t.assigneeName || currentUser.fullName || 'Cán bộ kỹ thuật',
        formatVnDateTime(t.createdAt, '—'),
      ])
    );
    message.success(`Đã xuất ${filtered.length} hồ sơ ra file CSV!`);
  };

  const handleExportExcel = () => {
    downloadExcelReport(
      'CityFix_Ho_So_Duoc_Giao_Can_Bo',
      `DANH SÁCH HỒ SƠ TIẾP NHẬN & XỬ LÝ — ${currentUser.fullName.toUpperCase()}`,
      `Cán bộ kỹ thuật: ${currentUser.fullName} • Số lượng: ${filtered.length} hồ sơ`,
      [
        {
          heading: 'Danh sách hồ sơ theo bộ lọc hiện tại',
          headers: [
            'Mã hồ sơ',
            'Danh mục',
            'Địa chỉ hiện trường',
            'Mức độ',
            'Độ ưu tiên',
            'Trạng thái',
            'Cán bộ kỹ thuật',
            'Ngày tạo',
          ],
          rows: filtered.map((t) => [
            t.id || t.ticketId || '',
            t.categoryName || 'Sự cố hạ tầng',
            t.address || '—',
            sevInfo(t.severity || 'LOW').label,
            priorityInfo(t.priority || t.subCategories?.[0]?.priority).label,
            statusInfo(t.status as any).label,
            t.assigneeName || currentUser.fullName || 'Cán bộ kỹ thuật',
            formatVnDateTime(t.createdAt, '—'),
          ]),
        },
      ]
    );
    message.success(`Đã xuất ${filtered.length} hồ sơ ra báo cáo Excel (.xls)!`);
  };

  const completionRate =
    tickets.length > 0 ? Math.round((completedCount / tickets.length) * 100) : 0;

  return (
    <div className={PAGE_CONTAINER}>
      {/* 1. Header khu vực nội dung chính */}
      <PageHeader
        title="Hồ sơ tiếp nhận"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            Hiển thị: {filtered.length}/{tickets.length} hồ sơ
          </span>
        }
        subtitle="Danh sách các phản ánh và sự cố kỹ thuật hạ tầng được phân công xử lý"
        actions={
          <>
            <button
              type="button"
              onClick={handleExportCsv}
              className="hidden sm:inline-flex items-center h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Xuất CSV
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="hidden sm:inline-flex items-center h-9 px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[12px] font-semibold transition-colors shadow-2xs cursor-pointer"
            >
              Xuất báo cáo (.xls)
            </button>

            <button
              type="button"
              onClick={fetchAssignedTickets}
              disabled={loading}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
              title="Làm mới danh sách hồ sơ"
            >
              <svg
                className={`w-3.5 h-3.5 text-slate-500 ${loading ? 'animate-spin text-orange-600' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {/* Thông báo lỗi nếu có */}
      {errorMessage && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <svg
              className="w-4 h-4 text-red-500 flex-shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-red-500 hover:text-red-700 font-bold px-2 py-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* 6 Thẻ Đủ Trạng Thái Được Giao (Bổ sung Hàng chờ Priority FIFO) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 xl:gap-2.5">
        {[
          {
            key: 'all' as StaffStatusCardKey,
            label: 'Tổng được giao',
            val: tickets.length,
            sub: `Hoàn thành: ${completionRate}%`,
          },
          {
            key: 'QUEUE' as StaffStatusCardKey,
            label: 'Hàng chờ FIFO',
            val: queueItems.length,
            sub: 'Ưu tiên SOS trước',
          },
          {
            key: 'IN_PROGRESS' as StaffStatusCardKey,
            label: 'Đang xử lý',
            val: assignedCount + inProgressOnlyCount,
            sub: 'Tại hiện trường',
          },
          {
            key: 'RESOLVED' as StaffStatusCardKey,
            label: 'Đã giải quyết',
            val: resolvedCount,
            sub: 'Chờ nghiệm thu',
          },
          {
            key: 'COMPLETED' as StaffStatusCardKey,
            label: 'Hoàn thành',
            val: completedCount,
            sub: 'Đã đóng hồ sơ',
          },
          {
            key: 'CANCELLED' as StaffStatusCardKey,
            label: 'Đã hủy / từ chối',
            val: cancelledCount,
            sub: 'Hủy hoặc trả lại',
          },
        ].map((card) => {
          const isSelected = statusF === card.key && !onlySos;
          return (
            <button
              key={card.key}
              type="button"
              title={`${card.label}: ${card.val} hồ sơ (${card.sub})`}
              onClick={() => {
                const next = isSelected && card.key !== 'all' ? 'all' : card.key;
                setStatusF(next);
                setOnlySos(false);
              }}
              className={`${STATUS_CARD_BASE} ${
                isSelected ? STATUS_CARD_ACTIVE : STATUS_CARD_INACTIVE
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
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
                <span className="text-[10.5px] text-slate-400">hồ sơ</span>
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

      {/* 2. Thanh công cụ tìm kiếm và lọc dữ liệu (đã bỏ dropdown trạng thái trùng lặp) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center gap-2.5 shadow-xs">
        <div className="relative w-full sm:flex-1 sm:min-w-[240px]">
          <svg
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã hồ sơ, danh mục, địa chỉ, mô tả..."
            className="w-full h-9 pl-9 pr-3 text-[13px] bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 focus:border-orange-500 rounded-xl text-slate-800 placeholder:text-slate-400 outline-none transition-all font-medium"
          />
        </div>

        <select
          value={priorityF}
          onChange={(e) => setPriorityF(e.target.value)}
          className="h-9 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 focus:border-orange-500 rounded-xl px-3 text-[12px] text-slate-700 font-semibold outline-none cursor-pointer transition-all"
        >
          <option value="all">Tất cả độ ưu tiên</option>
          <option value="CRITICAL">Khẩn cấp</option>
          <option value="HIGH">Cao</option>
          <option value="MEDIUM">Trung bình</option>
          <option value="LOW">Thấp</option>
        </select>

        <button
          type="button"
          onClick={() => setOnlySos((v) => !v)}
          className={`h-9 px-3 rounded-xl text-[12px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
            onlySos
              ? 'bg-red-600 text-white border-red-700 ring-2 ring-red-500/20 shadow-2xs'
              : totalSosCount > 0
              ? 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
              : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-red-200 hover:text-red-600'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              onlySos ? 'bg-white animate-ping' : activeSosCount > 0 ? 'bg-red-600 animate-ping' : 'bg-slate-400'
            }`}
          />
          <span>Khẩn cấp · SOS ({totalSosCount})</span>
        </button>

        {isFiltered && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-500 hover:text-orange-600 hover:bg-orange-50 rounded-xl transition-colors cursor-pointer"
            title="Khôi phục bộ lọc mặc định"
          >
            <span>✕ Xóa lọc</span>
          </button>
        )}
      </div>

      {/* 3. Danh sách hồ sơ dạng Thẻ cho điện thoại (< md) */}
      <div className="md:hidden space-y-2.5">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl px-4 py-12 text-center shadow-xs">
            {loading ? (
              <div className="inline-flex items-center gap-2 text-slate-600 text-[13px] font-medium">
                <svg
                  className="w-4 h-4 animate-spin text-orange-600"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeLinecap="round" />
                </svg>
                <span>Đang đồng bộ dữ liệu hồ sơ...</span>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-[14px] font-bold text-slate-700">Không tìm thấy hồ sơ phù hợp</p>
                <p className="text-[12px] text-slate-400">
                  Thử thay đổi từ khóa tìm kiếm hoặc làm mới lại các bộ lọc phía trên
                </p>
              </div>
            )}
          </div>
        ) : (
          filtered.map((t) => {
            const ticketId = t.id || t.ticketId || '';
            const si = statusInfo(t.status as any);
            const isSos = isTicketActiveSos(t);
            const isClosedSos = !isSos && hasTicketSosFlag(t);
            const catName =
              t.categoryName ||
              (Array.isArray(t.subCategories) &&
                (t.subCategories[0]?.name || (t.subCategories[0] as any)?.subCategoryName)) ||
              'Sự cố hạ tầng';

            return (
              <div
                key={`card-${ticketId}`}
                onClick={() => onOpenTicket(t)}
                className={`relative overflow-hidden rounded-2xl border p-3.5 space-y-2.5 shadow-2xs transition-colors cursor-pointer active:scale-[0.99] ${
                  isSos
                    ? 'bg-red-50/90 border-red-300 ring-1 ring-inset ring-red-200'
                    : 'bg-white border-slate-200 active:bg-orange-50/40'
                }`}
              >
                {isSos && <SosLeftAccentBar />}

                <div className="flex items-center justify-between gap-2 flex-wrap pl-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <TicketIdBadge id={ticketId} isSos={isSos} isClosedSos={isClosedSos} />
                    {isSos ? (
                      <SosBadge size="sm" />
                    ) : isClosedSos ? (
                      <span className="inline-flex items-center whitespace-nowrap text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                        SOS · Đã đóng
                      </span>
                    ) : (
                      <PriorityBadge priority={t.priority || t.subCategories?.[0]?.priority} size="xs" />
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 whitespace-nowrap text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full border ${si.cls}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${si.dot}`} />
                    {si.label}
                  </span>
                </div>

                <div className="pl-1 space-y-1">
                  <p className={`text-[14px] font-bold leading-snug ${isSos ? 'text-red-950' : 'text-slate-900'}`}>
                    {catName}
                  </p>
                  <p className="text-[12px] text-slate-600 leading-relaxed line-clamp-2">
                    {t.address || 'Chưa có địa chỉ cụ thể'}
                  </p>
                </div>

                <div className="pl-1 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono-cf text-slate-400">
                    {formatVnDateTime(t.createdAt)}
                  </span>
                  <span className="px-3 py-1 rounded-lg bg-orange-50 text-orange-700 border border-orange-200 font-bold">
                    Chi tiết →
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 3. Bảng dữ liệu hồ sơ (Desktop / Tablet >= md) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[880px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90">
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 ">
                  Mã hồ sơ
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 ">
                  Danh mục
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 ">
                  Địa chỉ
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 ">
                  Độ ưu tiên
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 ">
                  Trạng thái
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 ">
                  Cán bộ kỹ thuật
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500 ">
                  Ngày tạo
                </th>
                <th className="px-4 py-3 text-[11px] font-semibold text-slate-500  text-right">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center">
                    {loading ? (
                      <div className="inline-flex items-center gap-2 text-slate-600 font-medium">
                        <svg
                          className="w-4 h-4 animate-spin text-orange-600"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeLinecap="round" />
                        </svg>
                        <span>Đang đồng bộ dữ liệu hồ sơ từ hệ thống...</span>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-[14px] font-bold text-slate-700">Không tìm thấy hồ sơ phù hợp</p>
                        <p className="text-[12px] text-slate-400">
                          Thử thay đổi từ khóa tìm kiếm hoặc làm mới lại các bộ lọc phía trên
                        </p>
                      </div>
                    )}
                  </td>
                </tr>
              )}

              {filtered.map((t) => {
                const ticketId = t.id || t.ticketId || '';
                const si = statusInfo(t.status as any);
                const pi = priorityInfo(t.priority || t.subCategories?.[0]?.priority);
                const isSos = isTicketActiveSos(t);
                const isClosedSos = !isSos && hasTicketSosFlag(t);
                const qEntry = queueMapByTicketId.get(ticketId);

                return (
                  <tr
                    key={ticketId}
                    onClick={() => onOpenTicket(t)}
                    className={`transition-colors cursor-pointer group ${
                      isSos ? SOS_ROW_CLASS : 'hover:bg-orange-50/40'
                    }`}
                  >
                    <td className="relative px-4 py-3.5 whitespace-nowrap">
                      {isSos && <SosLeftAccentBar />}
                      <div className="flex flex-col items-start gap-1">
                        <TicketIdBadge id={ticketId} isSos={isSos} isClosedSos={isClosedSos} />
                        {qEntry && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              qEntry.canStart
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {qEntry.canStart
                              ? '▶ Đầu hàng chờ #1'
                              : `⏳ Hàng chờ #${qEntry.queuePosition}`}
                          </span>
                        )}
                      </div>
                    </td>

                    <td
                      className={`px-4 py-3.5 font-bold max-w-[160px] truncate ${
                        isSos ? 'text-red-950' : 'text-slate-900'
                      }`}
                    >
                      {t.categoryName ||
                        (Array.isArray(t.subCategories) &&
                          (t.subCategories[0]?.name || (t.subCategories[0] as any)?.subCategoryName)) ||
                        '—'}
                    </td>

                    <td className="px-4 py-3.5 text-slate-600 max-w-[200px] truncate" title={t.address || ''}>
                      {t.address || '—'}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {isSos ? (
                        <SosBadge size="sm" />
                      ) : isClosedSos ? (
                        <span className="inline-flex items-center whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                          SOS · Đã đóng
                        </span>
                      ) : (
                        <PriorityBadge priority={t.priority || t.subCategories?.[0]?.priority} />
                      )}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${si.cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${si.dot}`} />
                        {si.label}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 text-gray-700 whitespace-nowrap">
                      {t.assigneeName ? (
                        <span className="font-semibold text-gray-800">{t.assigneeName}</span>
                      ) : (
                        <span className="text-gray-400 italic">Cán bộ kỹ thuật</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 text-gray-400 font-mono text-[10px] whitespace-nowrap">
                      {formatVnDateTime(t.createdAt)}
                    </td>

                    <td className="px-4 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5">
                        {qEntry?.canStart && (
                          <button
                            type="button"
                            disabled={Boolean(startingQueueId)}
                            onClick={() => handleStartQueueHead(ticketId)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {startingQueueId === ticketId ? 'Đang mở...' : '▶ Bắt đầu (#1)'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenTicket(t)}
                          className="px-3 py-1 rounded-lg border border-gray-200 bg-gray-50 group-hover:bg-orange-600 group-hover:border-orange-600 group-hover:text-white text-gray-700 text-[11px] font-bold transition-all cursor-pointer"
                        >
                          Chi tiết →
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
