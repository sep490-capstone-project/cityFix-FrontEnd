import { useState, useEffect } from 'react';
import { User, statusInfo, sevInfo, priorityInfo } from '../data';
import { BuildingIcon, UserIcon, CheckIcon, AlertTriangleIcon, TagIcon } from '../components/Icons';
import {
  getManagerTickets,
  getManagerResolvedTickets,
  ManagerTicketItem,
  ApiError,
  matchesSearch,
} from '../services';
import { message } from 'antd';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import PageHeader, { PAGE_CONTAINER, SosBadge } from '../components/PageHeader';

interface Props {
  currentUser: User;
  onOpenTicket: (ticketOrId: any) => void;
}

type TabType = 'dept' | 'mine' | 'resolved';

export default function ManagerTickets({ currentUser, onOpenTicket }: Props) {
  const [tickets, setTickets] = useState<ManagerTicketItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('dept');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusF, setStatusF] = useState<string>('all');
  const [sevF] = useState<string>('all');
  const [priorityF, setPriorityF] = useState<string>('all');

  // Tải dữ liệu vé từ API Backend
  async function fetchTickets() {
    setLoading(true);
    setErrorMessage(null);
    try {
      if (activeTab === 'resolved') {
        const res = await getManagerResolvedTickets({ page: 0, size: 50 });
        setTickets(res.content || []);
      } else {
        const res = await getManagerTickets({
          departmentId: currentUser.departmentId || undefined,
          page: 0,
          size: 50,
        });
        setTickets(res.content || []);
      }
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Không thể tải danh sách hồ sơ từ máy chủ.';
      setErrorMessage(msg);
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchTickets();
  }, [activeTab, currentUser.departmentId]);

  // Lọc theo Tab và tiêu chí
  const filtered = tickets.filter((t) => {
    // Tab: Hồ sơ của tôi (do manager trực tiếp phụ trách)
    if (activeTab === 'mine') {
      const isMine =
        t.assigneeId === currentUser.userId ||
        t.createdBy === currentUser.userId ||
        t.steps?.some((s) => s.assigneeId === currentUser.userId);
      if (!isMine) return false;
    }

    // Bộ lọc Trạng thái
    if (statusF !== 'all' && t.status !== statusF) return false;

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
          t.createdAt ? t.createdAt.replace('T', ' ').slice(0, 16) : '—',
        ];
      })
    );
    message.success(`Đã xuất ${filtered.length} hồ sơ ra file CSV!`);
  };

  const handleExportExcel = () => {
    downloadExcelReport(
      'CityFix_Danh_Sach_Ho_So_Don_Vi',
      'DANH SÁCH HỒ SƠ SỰ CỐ THUỘC ĐƠN VỊ',
      `Quản lý: ${currentUser.fullName || 'Cán bộ Quản lý'} • Tổng số: ${filtered.length} hồ sơ`,
      [
        {
          heading: 'Danh sách Hồ sơ theo Bộ lọc hiện tại',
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
              t.createdAt ? t.createdAt.replace('T', ' ').slice(0, 16) : '—',
            ];
          }),
        },
      ]
    );
    message.success(`Đã xuất ${filtered.length} hồ sơ ra Báo cáo Excel (.xls)!`);
  };

  const STATUS_OPTS: { value: string; label: string }[] = [
    { value: 'all', label: 'Mọi trạng thái' },
    { value: 'INITIATED', label: 'Chờ điều phối' },
    { value: 'OPEN', label: 'Mở' },
    { value: 'ASSIGNED', label: 'Đã phân công' },
    { value: 'IN_PROGRESS', label: 'Đang xử lý' },
    { value: 'RESOLVED', label: 'Đã giải quyết' },
    { value: 'COMPLETED', label: 'Hoàn thành' },
    { value: 'REJECTED', label: 'Từ chối' },
  ];

  return (
    <div className={PAGE_CONTAINER}>
      {/* 1. Header Card & Tabs */}
      <PageHeader
        title="Quản lý hồ sơ tiếp nhận"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            {filtered.length} hồ sơ
          </span>
        }
        subtitle="Tra cứu, theo dõi tiến độ các bước xử lý và điều chỉnh hạn chót cho hồ sơ sự cố thuộc đơn vị"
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
              className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                activeTab === 'dept'
                  ? 'bg-white text-orange-600 shadow-2xs font-bold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <BuildingIcon className="w-3.5 h-3.5" /> Cơ quan phụ trách ({activeTab === 'dept' ? filtered.length : '...'})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mine')}
              className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                activeTab === 'mine'
                  ? 'bg-white text-orange-600 shadow-2xs font-bold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5" /> Hồ sơ trực tiếp ({activeTab === 'mine' ? filtered.length : '...'})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('resolved')}
              className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                activeTab === 'resolved'
                  ? 'bg-white text-emerald-700 shadow-2xs font-bold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckIcon className="w-3.5 h-3.5" /> Đã giải quyết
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

      {/* Bộ Lọc & Tìm Kiếm */}
      <div className="bg-white border border-gray-200 rounded-2xl p-3.5 flex flex-wrap items-center gap-3 shadow-xs">
        <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 w-64 shadow-2xs">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã, nội dung, địa chỉ..."
            className="bg-transparent text-[12px] text-gray-800 placeholder-gray-400 outline-none flex-1 font-medium"
          />
        </div>

        {activeTab !== 'resolved' && (
          <select
            value={statusF}
            onChange={(e) => setStatusF(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-[12px] text-gray-700 font-semibold outline-none cursor-pointer hover:bg-gray-100 transition-colors shadow-2xs"
          >
            {STATUS_OPTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}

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
      </div>

      {/* Bảng Danh Sách Hồ Sơ */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left min-w-[850px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80">
                {['Mã hồ sơ', 'Danh mục', 'Người phản ánh', 'Địa chỉ', 'Tiến độ bước', 'Trạng thái', 'Ngày tạo', 'Thao tác'].map((h) => (
                  <th key={h} className="px-4 py-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">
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
                const isClosed = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(
                  (t.status || '').toUpperCase()
                );
                const isSos =
                  !isClosed &&
                  Boolean(t.isLifeThreatening ?? (t as any).lifeThreatening);

                return (
                  <tr
                    key={ticketId}
                    onClick={() => onOpenTicket(t)}
                    className={`transition-colors cursor-pointer group ${
                      isSos
                        ? 'bg-red-50/50 hover:bg-red-50 border-l-4 border-l-red-500'
                        : 'hover:bg-orange-50/40'
                    }`}
                  >
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`font-mono-cf text-[12px] font-bold transition-colors ${
                            isSos ? 'text-red-700' : 'text-orange-600 group-hover:text-orange-700'
                          }`}
                        >
                          #{ticketId.slice(0, 8)}
                        </span>
                        {isSos && <SosBadge size="sm" />}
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
                    <td className="px-4 py-3.5">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12px] font-bold text-gray-800">
                            {t.creatorFullName || (t as any).reporterName || 'Cư dân CityFix'}
                          </span>
                          {t.isAnonymous && (
                            <span
                              className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-bold"
                              title="Người dân bật ẩn danh (Chỉ Quản lý xem được thông tin)"
                            >
                              Ẩn danh
                            </span>
                          )}
                        </div>
                        {(t.creatorPhoneNumber || (t as any).reporterPhone) && (
                          <div className="font-mono-cf text-[11px] text-gray-500">
                            {t.creatorPhoneNumber || (t as any).reporterPhone}
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-[11px] text-gray-600 max-w-[200px] truncate">
                      {t.address || '—'}
                    </td>

                    {/* Tiến độ bước */}
                    <td className="px-4 py-3.5">
                      {stepsCount > 0 ? (
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                              resolvedSteps === stepsCount
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-orange-50 text-orange-700 border-orange-200'
                            }`}
                          >
                            {resolvedSteps}/{stepsCount} bước
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-gray-400 italic">Chưa thiết lập</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-lg border inline-flex items-center gap-1 ${si.cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${si.dot}`} />
                        {si.label}
                      </span>
                    </td>

                    <td className="px-4 py-3.5 font-mono-cf text-[10px] text-gray-400 whitespace-nowrap">
                      {t.createdAt ? t.createdAt.replace('T', ' ').slice(0, 16) : '—'}
                    </td>

                    <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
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
