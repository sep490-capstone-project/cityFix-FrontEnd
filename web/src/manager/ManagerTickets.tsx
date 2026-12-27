import { useState, useEffect, useMemo } from 'react';
import { User, statusInfo, sevInfo, priorityInfo } from '../data';
import { BuildingIcon, UserIcon, AlertTriangleIcon, TagIcon } from '../components/Icons';
import {
  fetchAllManagerTicketsComplete,
  isManagerTicketSosActive,
  ManagerTicketItem,
  ApiError,
  matchesSearch,
  subscribeWebSocketNotification,
} from '../services';
import { message } from 'antd';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { formatVnDateTime } from '../utils/datetime';
import { DeptLevelBadge } from '../components/StatusBadges';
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
} from '../components/PageHeader';

interface Props {
  currentUser: User;
  onOpenTicket: (ticketOrId: any) => void;
}

type TabType = 'dept' | 'mine';
type ManagerStatusCardKey =
  | 'all'
  | 'INITIATED'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';

export default function ManagerTickets({ currentUser, onOpenTicket }: Props) {
  const [tickets, setTickets] = useState<ManagerTicketItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('dept');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusF, setStatusF] = useState<ManagerStatusCardKey>('all');
  const [sevF] = useState<string>('all');
  const [priorityF, setPriorityF] = useState<string>('all');
  const [onlySos, setOnlySos] = useState<boolean>(false);

  // Tải dữ liệu đầy đủ từ API Backend (đã gộp initiated + resolved + department đầy đủ)
  async function fetchTickets() {
    setLoading(true);
    setErrorMessage(null);
    try {
      const list = await fetchAllManagerTicketsComplete();
      setTickets(list);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Không thể tải danh sách hồ sơ từ máy chủ.';
      setErrorMessage(msg);
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setStatusF('all');
    fetchTickets();
  }, [activeTab, currentUser.departmentId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        fetchTickets();
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [activeTab, currentUser.departmentId]);

  // Tập hồ sơ gốc theo Tab (để tính 8 thẻ trạng thái cộng khớp 100%)
  const tabBaseTickets = useMemo(() => {
    if (activeTab !== 'mine') return tickets;
    return tickets.filter(
      (t) =>
        t.assigneeId === currentUser.userId ||
        t.createdBy === currentUser.userId ||
        t.steps?.some((s) => s.assigneeId === currentUser.userId)
    );
  }, [tickets, activeTab, currentUser.userId]);

  const normSt = (s?: string) => (s || '').trim().toUpperCase();
  const initiatedCount = useMemo(
    () =>
      tabBaseTickets.filter(
        (t) =>
          ![
            'ASSIGNED',
            'OPEN',
            'IN_PROGRESS',
            'RESOLVED',
            'COMPLETED',
            'REJECTED',
            'CANCELLED',
          ].includes(normSt(t.status))
      ).length,
    [tabBaseTickets]
  );
  const assignedCount = useMemo(
    () => tabBaseTickets.filter((t) => ['ASSIGNED', 'OPEN'].includes(normSt(t.status))).length,
    [tabBaseTickets]
  );
  const inProgressOnlyCount = useMemo(
    () => tabBaseTickets.filter((t) => normSt(t.status) === 'IN_PROGRESS').length,
    [tabBaseTickets]
  );
  const resolvedCount = useMemo(
    () => tabBaseTickets.filter((t) => normSt(t.status) === 'RESOLVED').length,
    [tabBaseTickets]
  );
  const completedCount = useMemo(
    () => tabBaseTickets.filter((t) => normSt(t.status) === 'COMPLETED').length,
    [tabBaseTickets]
  );
  const rejectedOnlyCount = useMemo(
    () => tabBaseTickets.filter((t) => normSt(t.status) === 'REJECTED').length,
    [tabBaseTickets]
  );
  const cancelledOnlyCount = useMemo(
    () => tabBaseTickets.filter((t) => normSt(t.status) === 'CANCELLED').length,
    [tabBaseTickets]
  );

  const activeSosCount = tabBaseTickets.filter((t) => isManagerTicketSosActive(t)).length;
  const totalSosCount = tabBaseTickets.filter((t) => hasTicketSosFlag(t)).length;

  // Lọc theo Tab và card trạng thái
  const filtered = tabBaseTickets.filter((t) => {
    if (onlySos && !hasTicketSosFlag(t)) return false;

    const st = normSt(t.status);
    if (statusF !== 'all') {
      if (statusF === 'INITIATED') {
        if (
          [
            'ASSIGNED',
            'OPEN',
            'IN_PROGRESS',
            'RESOLVED',
            'COMPLETED',
            'REJECTED',
            'CANCELLED',
          ].includes(st)
        ) {
          return false;
        }
      } else if (statusF === 'ASSIGNED') {
        if (!['ASSIGNED', 'OPEN'].includes(st)) return false;
      } else if (statusF === 'IN_PROGRESS') {
        if (!['IN_PROGRESS', 'ASSIGNED', 'OPEN'].includes(st)) return false;
      } else if (st !== statusF) {
        return false;
      }
    }

    // Bộ lọc Mức nghiêm trọng
    if (sevF !== 'all' && t.severity !== sevF) return false;

    // Bộ lọc Độ ưu tiên
    if (priorityF !== 'all') {
      const p = (t.priority || t.subCategories?.[0]?.priority || '').toUpperCase();
      if (p !== priorityF.toUpperCase()) return false;
    }

    // Tìm kiếm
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
        matchesSearch(t.province, q) ||
        matchesSearch(t.assigneeName, q) ||
        matchesSearch(t.creatorFullName, q) ||
        matchesSearch(t.creatorPhoneNumber, q);
      if (!match) return false;
    }

    return true;
  });

  const handleExportCsv = () => {
    downloadCsvFile(
      'CityFix_Ho_So_Don_Vi',
      [
        'Mã hồ sơ',
        'Danh mục',
        'Nội dung',
        'Địa chỉ',
        'Tiến độ bước',
        'Độ ưu tiên',
        'Trạng thái',
        'Ngày tạo',
      ],
      filtered.map((t) => {
        const stepsCount = t.steps?.length || 0;
        const resolvedSteps = t.steps?.filter((s) => s.status === 'RESOLVED').length || 0;
        return [
          t.id || t.ticketId || '',
          t.categoryName || 'Sự cố hạ tầng',
          t.description || '',
          t.address || '—',
          stepsCount > 0 ? `${resolvedSteps}/${stepsCount} bước` : 'Chưa thiết lập',
          priorityInfo(t.priority || t.subCategories?.[0]?.priority).label,
          statusInfo(t.status as any).label,
          formatVnDateTime(t.createdAt, '—'),
        ];
      })
    );
    message.success(`Đã xuất ${filtered.length} hồ sơ ra file CSV!`);
  };

  const handleExportExcel = () => {
    downloadExcelReport(
      'CityFix_Danh_Sach_Ho_So_Don_Vi',
      'DANH SÁCH HỒ SƠ SỰ CỐ THUỘC ĐƠN VỊ',
      `Quản lý điều phối: ${currentUser.fullName || 'Quản lý điều phối'} • Tổng số: ${filtered.length} hồ sơ`,
      [
        {
          heading: 'Danh sách hồ sơ theo bộ lọc hiện tại',
          headers: [
            'Mã hồ sơ',
            'Danh mục',
            'Nội dung phản ánh',
            'Địa chỉ',
            'Tiến độ bước',
            'Độ ưu tiên',
            'Trạng thái',
            'Ngày tạo',
          ],
          rows: filtered.map((t) => {
            const stepsCount = t.steps?.length || 0;
            const resolvedSteps = t.steps?.filter((s) => s.status === 'RESOLVED').length || 0;
            return [
              t.id || t.ticketId || '',
              t.categoryName || 'Sự cố hạ tầng',
              t.description || '',
              t.address || '—',
              stepsCount > 0 ? `${resolvedSteps}/${stepsCount} bước` : 'Chưa thiết lập',
              priorityInfo(t.priority || t.subCategories?.[0]?.priority).label,
              statusInfo(t.status as any).label,
              formatVnDateTime(t.createdAt, '—'),
            ];
          }),
        },
      ]
    );
    message.success(`Đã xuất ${filtered.length} hồ sơ ra báo cáo Excel (.xls)!`);
  };

  const doneTotal = resolvedCount + completedCount;
  const doneRate =
    tabBaseTickets.length > 0 ? Math.round((doneTotal / tabBaseTickets.length) * 100) : 0;
  const hasActiveFilter =
    Boolean(search.trim()) || statusF !== 'all' || priorityF !== 'all' || onlySos;

  return (
    <div className={PAGE_CONTAINER}>
      {/* 1. Header Card & Phạm vi xem (Cơ quan vs Trực tiếp) */}
      <PageHeader
        title="Quản lý hồ sơ"
        badges={
          <>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
              {filtered.length} hồ sơ
            </span>
            {currentUser.managementLevel && (
              <DeptLevelBadge level={currentUser.managementLevel} />
            )}
          </>
        }
        subtitle={
          currentUser.managementLevel === 'CITY'
            ? 'Phạm vi điều phối: Hồ sơ sự cố Cấp Thành phố (bao gồm các bước phối hợp liên ngành)'
            : currentUser.managementLevel === 'WARD'
            ? 'Phạm vi điều phối: Hồ sơ sự cố Cấp Phường / Xã & Đơn vị bên thứ 3'
            : 'Tra cứu, theo dõi tiến độ các bước xử lý và điều chỉnh hạn chót cho hồ sơ sự cố thuộc đơn vị'
        }
        actions={
          <>
            <button
              type="button"
              onClick={fetchTickets}
              disabled={loading}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[12px] font-semibold transition-all cursor-pointer disabled:opacity-50"
              title="Làm mới danh sách"
            >
              {loading ? 'Đang tải...' : '↻ Làm mới'}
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
      >
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setActiveTab('dept')}
              className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                activeTab === 'dept'
                  ? 'bg-white text-orange-600 shadow-2xs font-bold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <BuildingIcon className="w-3.5 h-3.5" /> Cơ quan phụ trách ({tickets.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mine')}
              className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                activeTab === 'mine'
                  ? 'bg-white text-orange-600 shadow-2xs font-bold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5" /> Hồ sơ trực tiếp (
                {
                  tickets.filter(
                    (t) =>
                      t.assigneeId === currentUser.userId ||
                      t.createdBy === currentUser.userId ||
                      t.steps?.some((s) => s.assigneeId === currentUser.userId)
                  ).length
                }
                )
              </span>
            </button>
          </div>
        </div>
      </PageHeader>

      {/* Thông báo lỗi nếu có */}
      {errorMessage && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-[12px] text-red-700 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5"><AlertTriangleIcon className="w-4 h-4 text-red-500 flex-shrink-0" /> {errorMessage}</span>
          <button onClick={() => setErrorMessage(null)} className="font-bold text-red-500 cursor-pointer ml-2">
            ✕
          </button>
        </div>
      )}

      {/* 7 Thẻ Đủ Trạng Thái Trên Cùng 1 Hàng Ngang (Đã gộp Đã phân công vào Đang xử lý) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 xl:gap-2.5">
        {[
          {
            key: 'all' as ManagerStatusCardKey,
            label: 'Tổng hồ sơ',
            val: tabBaseTickets.length,
            sub: `Hoàn tất: ${doneRate}%`,
          },
          {
            key: 'INITIATED' as ManagerStatusCardKey,
            label: 'Chờ duyệt',
            val: initiatedCount,
            sub: 'Chờ điều phối',
          },
          {
            key: 'IN_PROGRESS' as ManagerStatusCardKey,
            label: 'Đang xử lý',
            val: assignedCount + inProgressOnlyCount,
            sub: 'Tại hiện trường',
          },
          {
            key: 'RESOLVED' as ManagerStatusCardKey,
            label: 'Đã giải quyết',
            val: resolvedCount,
            sub: 'Chờ nghiệm thu',
          },
          {
            key: 'COMPLETED' as ManagerStatusCardKey,
            label: 'Hoàn thành',
            val: completedCount,
            sub: 'Đã đóng hồ sơ',
          },
          {
            key: 'REJECTED' as ManagerStatusCardKey,
            label: 'Từ chối',
            val: rejectedOnlyCount,
            sub: 'Không hợp lệ',
          },
          {
            key: 'CANCELLED' as ManagerStatusCardKey,
            label: 'Đã hủy',
            val: cancelledOnlyCount,
            sub: 'Hồ sơ đã hủy',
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

      {/* Bộ Lọc & Tìm Kiếm (đã bỏ dropdown trạng thái trùng lặp bên dưới) */}
      <div className="bg-white border border-gray-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 w-72 shadow-2xs focus-within:bg-white focus-within:border-orange-500 transition-colors">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo mã, nội dung, địa chỉ, cán bộ..."
              className="bg-transparent text-[12px] text-gray-800 placeholder-gray-400 outline-none flex-1 font-medium"
            />
          </div>

          <select
            value={priorityF}
            onChange={(e) => setPriorityF(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-[12px] text-gray-700 font-semibold outline-none cursor-pointer hover:bg-gray-100 transition-colors shadow-2xs"
          >
            <option value="all">Mọi độ ưu tiên</option>
            <option value="CRITICAL">Khẩn cấp</option>
            <option value="HIGH">Cao</option>
            <option value="MEDIUM">Trung bình</option>
            <option value="LOW">Thấp</option>
          </select>

          <button
            type="button"
            onClick={() => setOnlySos((v) => !v)}
            className={`px-3 py-2 rounded-xl text-[12px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              onlySos
                ? 'bg-red-600 text-white border-red-700 shadow-xs ring-2 ring-red-500/20'
                : totalSosCount > 0
                ? 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
                : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                onlySos ? 'bg-white animate-ping' : activeSosCount > 0 ? 'bg-red-600 animate-pulse' : 'bg-gray-400'
              }`}
            />
            <span>Khẩn cấp · SOS ({totalSosCount})</span>
          </button>
        </div>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatusF('all');
              setPriorityF('all');
              setOnlySos(false);
            }}
            className="px-3 py-1.5 rounded-xl text-[11px] font-semibold text-orange-600 hover:text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 transition-colors cursor-pointer"
          >
            ✕ Đặt lại bộ lọc
          </button>
        )}
      </div>

      {/* Bảng Danh Sách Hồ Sơ */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left min-w-[850px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80">
                {['Mã hồ sơ', 'Danh mục', 'Người phản ánh', 'Địa chỉ', 'Tiến độ bước', 'Trạng thái', 'Ngày tạo', 'Thao tác'].map((h) => (
                  <th key={h} className="px-4 py-3 text-[11px] font-semibold text-slate-500  whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center text-slate-400">
                    {loading ? (
                      <div className="flex items-center justify-center gap-2 text-orange-600 font-semibold">
                        <svg className="w-5 h-5 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeLinecap="round" />
                        </svg>
                        Đang tải danh sách hồ sơ...
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="font-display text-[15px] font-bold text-slate-500">Không có hồ sơ nào</p>
                        <p className="text-slate-400 text-[12px]">Thử chuyển tab hoặc điều chỉnh bộ lọc tìm kiếm</p>
                      </div>
                    )}
                  </td>
                </tr>
              )}

              {filtered.map((t) => {
                const ticketId = t.id || t.ticketId || '';
                const si = statusInfo(t.status as any);
                const stepsCount = t.steps?.length || 0;
                const resolvedSteps = t.steps?.filter((s) => s.status === 'RESOLVED' || s.status === 'COMPLETED').length || 0;
                const isSos = isManagerTicketSosActive(t);
                const isClosedSos = !isSos && hasTicketSosFlag(t);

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
                        {t.managementLevel && <DeptLevelBadge level={t.managementLevel} />}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 max-w-[200px]">
                      {(() => {
                        const subs: string[] = [];
                        if (Array.isArray(t.subCategories)) {
                          t.subCategories.forEach((sc: any) => {
                            const n = sc.name || sc.subCategoryName;
                            if (n && !subs.includes(n)) subs.push(n);
                          });
                        }
                        if (Array.isArray((t as any).subCategoryNames)) {
                          (t as any).subCategoryNames.forEach((n: string) => {
                            if (n && !subs.includes(n)) subs.push(n);
                          });
                        }
                        if (subs.length === 0 && t.subCategoryName) {
                          subs.push(t.subCategoryName);
                        }

                        const hasCat = t.categoryName && t.categoryName.trim() && t.categoryName !== 'Chưa phân loại';

                        return (
                          <div>
                            {hasCat ? (
                              <div className="text-[12px] font-bold text-gray-800 truncate mb-1">
                                {t.categoryName}
                              </div>
                            ) : null}

                            {subs.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1">
                                {subs.slice(0, 2).map((name, idx) => (
                                  <span
                                    key={idx}
                                    className="text-[10px] font-bold text-orange-700 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded-md truncate max-w-[150px]"
                                    title={name}
                                  >
                                    <span className="inline-flex items-center gap-1"><TagIcon className="w-2.5 h-2.5 text-orange-500" /> {name}</span>
                                  </span>
                                ))}
                                {subs.length > 2 && (
                                  <span
                                    className="text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-md"
                                    title={subs.slice(2).join(', ')}
                                  >
                                    +{subs.length - 2}
                                  </span>
                                )}
                              </div>
                            ) : !hasCat ? (
                              <span className="text-gray-400 text-[11px]">—</span>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Người phản ánh (Manager luôn xem được thông tin kể cả khi ẩn danh) */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12px] font-bold text-slate-800">
                            {t.creatorFullName || (t as any).reporterName || 'Cư dân CityFix'}
                          </span>
                          {t.isAnonymous && (
                            <span
                              className="inline-flex items-center whitespace-nowrap flex-shrink-0 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-semibold leading-3"
                              title="Người dân bật ẩn danh (Chỉ Quản lý điều phối xem được thông tin)"
                            >
                              Ẩn danh
                            </span>
                          )}
                        </div>
                        {(t.creatorPhoneNumber || (t as any).reporterPhone) && (
                          <div className="font-mono-cf text-[11px] text-slate-500">
                            {t.creatorPhoneNumber || (t as any).reporterPhone}
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-[11px] text-slate-600 max-w-[200px] truncate" title={t.address || ''}>
                      {t.address || '—'}
                    </td>

                    {/* Tiến độ bước */}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {stepsCount > 0 ? (
                        <span
                          className={`inline-flex items-center whitespace-nowrap tabular-nums text-[11px] font-semibold px-2.5 py-0.5 rounded-full border leading-4 ${
                            resolvedSteps === stepsCount
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-orange-50 text-orange-700 border-orange-200'
                          }`}
                        >
                          {resolvedSteps}/{stepsCount} bước
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic whitespace-nowrap">Chưa thiết lập</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 flex-nowrap">
                        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border leading-4 ${si.cls}`}>
                          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${si.dot}`} />
                          {si.label}
                        </span>
                        {isSos && <SosBadge size="sm" />}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 font-mono-cf text-[10px] text-slate-400 whitespace-nowrap">
                      {formatVnDateTime(t.createdAt)}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenTicket(t)}
                          className="px-3 py-1.5 rounded-xl border border-gray-300 hover:border-orange-500 hover:bg-orange-50 text-gray-700 hover:text-orange-600 font-bold text-[11px] transition-all cursor-pointer shadow-2xs whitespace-nowrap"
                        >
                          Chi tiết
                        </button>
                        {t.status === 'IN_PROGRESS' && (
                          <button
                            type="button"
                            onClick={() => onOpenTicket(t)}
                            className="px-2.5 py-1.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold text-[10px] transition-all cursor-pointer shadow-2xs flex items-center gap-1 whitespace-nowrap"
                            title="Hồ sơ đang xử lý: Bấm để điều chỉnh hạn chót các bước"
                          >
                            <span>Đổi hạn</span>
                          </button>
                        )}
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
