import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { message } from 'antd';
import { Ticket, statusInfo, priorityInfo } from '../data';
import {
  getAccessToken,
  fetchAllAdminOtherTickets,
  AdminOtherTicketRecord,
  OtherTicketReason,
  matchesSearch,
  matchesLocation,
  normalizeLocationKey,
  sanitizeAdminWard,
  subscribeWebSocketNotification,
} from '../services';
import { downloadCsvFile, downloadExcelReport } from '../utils/exportFile';
import { formatVnTime } from '../utils/datetime';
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

export interface RoutingPrefillData {
  categoryId?: string;
  province?: string;
  ward?: string;
  zoneId?: string | null;
}

interface Props {
  onOpenTicket: (id: string, ticketObj?: Ticket) => void;
  onCreateRoutingForTicket?: (prefill: RoutingPrefillData) => void;
  onGoCreateCategory?: () => void;
  onCountChange?: (total: number) => void;
}

const OTHER_STATUS_OPTIONS = [
  { value: 'ALL', label: 'Tất cả trạng thái' },
  { value: 'INITIATED', label: 'Chờ duyệt' },
  { value: 'ASSIGNED', label: 'Đã phân công' },
  { value: 'IN_PROGRESS', label: 'Đang xử lý' },
  { value: 'RESOLVED', label: 'Đã giải quyết' },
  { value: 'COMPLETED', label: 'Hoàn thành' },
  { value: 'REJECTED', label: 'Từ chối' },
] as const;

export default function AdminOtherTickets({
  onOpenTicket,
  onCreateRoutingForTicket,
  onGoCreateCategory,
  onCountChange,
}: Props) {
  const [records, setRecords] = useState<AdminOtherTicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('Vừa xong');

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [reasonFilter, setReasonFilter] = useState<'ALL' | OtherTicketReason>('ALL');
  const [provinceFilter, setProvinceFilter] = useState<string>('ALL');
  const [wardFilter, setWardFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const loadData = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await fetchAllAdminOtherTickets(
        statusFilter === 'ALL' ? undefined : statusFilter,
      );
      setRecords(list);
      if (statusFilter === 'ALL' && onCountChange) {
        onCountChange(list.length);
      }
      setLastRefreshed(formatVnTime(new Date()));
    } catch (e: unknown) {
      setErrorMsg(
        e instanceof Error
          ? e.message
          : 'Không thể tải danh sách hồ sơ phân loại Khác & chưa có quy tắc định tuyến.',
      );
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, onCountChange]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadData();
      }, 1500);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [loadData]);

  const otherCategoryCount = useMemo(
    () => records.filter((r) => r.reason === 'OTHER_CATEGORY').length,
    [records],
  );
  const noRoutingCount = useMemo(
    () => records.filter((r) => r.reason === 'NO_ROUTING_RULE').length,
    [records],
  );

  const provinceList = useMemo(() => {
    const map = new Map<string, string>();
    records.forEach(({ ticket: t }) => {
      if (!t.province || t.province === 'Chưa xác định') return;
      const key = normalizeLocationKey(t.province);
      if (key && !map.has(key)) map.set(key, t.province);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [records]);

  const wardList = useMemo(() => {
    const map = new Map<string, string>();
    records.forEach(({ ticket: t }) => {
      const cleanWard = sanitizeAdminWard(t.ward);
      if (!cleanWard) return;
      if (provinceFilter !== 'ALL' && !matchesLocation(t.province, provinceFilter)) return;
      const key = normalizeLocationKey(cleanWard);
      if (key && !map.has(key)) map.set(key, cleanWard);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [records, provinceFilter]);

  const filteredRecords = useMemo(() => {
    const q = search.trim();
    return records.filter((rec) => {
      const t = rec.ticket;
      if (reasonFilter !== 'ALL' && rec.reason !== reasonFilter) return false;
      if (!matchesLocation(t.province, provinceFilter)) return false;
      if (!matchesLocation(t.ward, wardFilter)) return false;
      if (q) {
        const shortId = t.ticketId.length > 12 ? `#${t.ticketId.slice(0, 8)}` : t.ticketId;
        const ok =
          matchesSearch(t.ticketId, q) ||
          matchesSearch(shortId, q) ||
          matchesSearch(t.description, q) ||
          matchesSearch(t.address, q) ||
          matchesSearch(t.province, q) ||
          matchesSearch(t.ward, q) ||
          matchesSearch(t.reporterName, q) ||
          matchesSearch(t.reporterPhone, q) ||
          rec.categoryNames.some((c) => matchesSearch(c, q)) ||
          rec.subCategoryNames.some((sc) => matchesSearch(sc, q));
        if (!ok) return false;
      }
      return true;
    });
  }, [records, reasonFilter, provinceFilter, wardFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedRecords = filteredRecords.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const hasActiveFilter =
    statusFilter !== 'ALL' ||
    reasonFilter !== 'ALL' ||
    provinceFilter !== 'ALL' ||
    wardFilter !== 'ALL' ||
    Boolean(search.trim());

  function resetFilters() {
    setStatusFilter('ALL');
    setReasonFilter('ALL');
    setProvinceFilter('ALL');
    setWardFilter('ALL');
    setSearch('');
    setPage(1);
  }

  function handleExportCsv() {
    if (filteredRecords.length === 0) return;
    downloadCsvFile(
      'CityFix_Ho_So_Khac_Va_Chua_Dinh_Tuyen',
      [
        'Mã hồ sơ',
        'Nhóm lý do',
        'Danh mục',
        'Danh mục con',
        'Nội dung phản ánh',
        'Phường / Xã',
        'Tỉnh / Thành phố',
        'Địa chỉ hiện trường',
        'Độ ưu tiên',
        'Trạng thái',
        'Người phản ánh',
        'Thời gian tạo',
      ],
      filteredRecords.map((rec) => {
        const t = rec.ticket;
        return [
          t.ticketId,
          rec.reason === 'OTHER_CATEGORY' ? 'Phân loại "Khác"' : 'Thiếu quy tắc định tuyến',
          rec.categoryNames.join(', ') || t.categoryName || 'Khác',
          rec.subCategoryNames.join(', ') || t.subCategoryName || '—',
          t.description,
          t.ward,
          t.province,
          t.address,
          priorityInfo(t.severity).label,
          statusInfo(t.status).label,
          t.reporterName || 'Người dân',
          t.createdAt,
        ];
      }),
    );
    message.success(`Đã xuất ${filteredRecords.length} hồ sơ ra tệp CSV!`);
  }

  function handleExportExcel() {
    if (filteredRecords.length === 0) return;
    downloadExcelReport(
      'CityFix_Ho_So_Khac_Va_Chua_Dinh_Tuyen',
      'DANH SÁCH HỒ SƠ PHÂN LOẠI "KHÁC" & CHƯA CÓ QUY TẮC ĐỊNH TUYẾN',
      `Tổng số kết quả: ${filteredRecords.length} hồ sơ • Phân loại "Khác": ${otherCategoryCount} • Thiếu định tuyến: ${noRoutingCount}`,
      [
        {
          heading: 'Danh sách hồ sơ cần bổ sung cấu hình',
          headers: [
            'Mã hồ sơ',
            'Nhóm lý do',
            'Danh mục',
            'Danh mục con',
            'Nội dung phản ánh',
            'Địa bàn',
            'Độ ưu tiên',
            'Trạng thái',
            'Thời gian tạo',
          ],
          rows: filteredRecords.map((rec) => {
            const t = rec.ticket;
            return [
              t.ticketId,
              rec.reason === 'OTHER_CATEGORY' ? 'Phân loại "Khác"' : 'Thiếu quy tắc định tuyến',
              rec.categoryNames.join(', ') || t.categoryName || 'Khác',
              rec.subCategoryNames.join(', ') || t.subCategoryName || '—',
              t.description,
              `${t.ward}, ${t.province}`,
              priorityInfo(t.severity).label,
              statusInfo(t.status).label,
              t.createdAt,
            ];
          }),
        },
      ],
    );
    message.success(`Đã xuất báo cáo Excel (${filteredRecords.length} hồ sơ) thành công!`);
  }

  return (
    <div className={PAGE_CONTAINER}>
      <PageHeader
        title="Hồ sơ Khác & Định tuyến"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            Cần bổ sung cấu hình ({filteredRecords.length} hồ sơ)
          </span>
        }
        subtitle="Theo dõi các hồ sơ thuộc phân loại 'Khác' (chưa có danh mục phù hợp trong hệ thống) hoặc chưa có quy tắc định tuyến theo địa bàn (không bao gồm hồ sơ đã hủy)"
        actions={
          <>
            <span className="text-[12px] text-slate-400 hidden sm:inline mr-1">
              Cập nhật: <strong className="text-slate-600 font-semibold">{lastRefreshed}</strong>
            </span>

            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshIcon
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-slate-500'}`}
              />
              <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRecords.length === 0}
              className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              Xuất CSV
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredRecords.length === 0}
              className="h-9 px-3.5 text-[12px] font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
            >
              Xuất báo cáo (.xls)
            </button>
          </>
        }
      />

      {errorMsg && (
        <div className="px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={loadData}
            className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 font-semibold hover:bg-red-100 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* 3 thẻ KPI lọc nhanh theo nguyên nhân */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          {
            key: 'ALL' as const,
            label: 'Tổng hồ sơ Khác & Chưa định tuyến',
            val: records.length,
            sub: 'Loại trừ hồ sơ đã hủy (CANCELLED)',
          },
          {
            key: 'OTHER_CATEGORY' as const,
            label: 'Phân loại "Khác"',
            val: otherCategoryCount,
            sub: 'Chưa có danh mục / danh mục con phù hợp',
          },
          {
            key: 'NO_ROUTING_RULE' as const,
            label: 'Thiếu quy tắc định tuyến',
            val: noRoutingCount,
            sub: 'Đã có danh mục nhưng chưa có RoutingRule địa bàn',
          },
        ].map((kpi) => {
          const isSelected = reasonFilter === kpi.key;
          return (
            <button
              key={kpi.key}
              type="button"
              onClick={() => {
                setReasonFilter(kpi.key);
                setPage(1);
              }}
              className={`${STATUS_CARD_BASE} ${
                isSelected ? STATUS_CARD_ACTIVE : STATUS_CARD_INACTIVE
              } group`}
            >
              <div className="flex items-center justify-between w-full gap-1">
                <span className={`${KPI_LABEL} ${isSelected ? 'text-orange-700' : 'text-slate-600'}`}>
                  {kpi.label}
                </span>
                {isSelected && (
                  <span className="w-2 h-2 rounded-full bg-orange-500 flex-shrink-0" />
                )}
              </div>
              <div className="flex items-baseline gap-1.5 my-2">
                <span
                  className={`${KPI_VALUE} ${
                    isSelected ? 'text-orange-600' : 'text-slate-900 group-hover:text-orange-600'
                  }`}
                >
                  {loading ? '...' : kpi.val}
                </span>
                <span className="text-[11px] text-slate-400">hồ sơ</span>
              </div>
              <div
                className={`text-[11px] pt-1.5 border-t border-slate-100 truncate w-full ${
                  isSelected ? 'text-orange-700 font-medium' : 'text-slate-400'
                }`}
              >
                {kpi.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* Thanh hướng dẫn nghiệp vụ cho Admin */}
      <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/90 text-[12px] text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5">
          <p className="font-bold text-amber-900">
            Hướng dẫn xử lý dành cho Quản trị viên hệ thống
          </p>
          <p className="text-[11.5px] text-amber-800/90 leading-relaxed">
            • Với hồ sơ <strong>Phân loại &quot;Khác&quot;</strong>: Bấm <strong>+ Danh mục</strong> để tạo thêm Danh mục / Danh mục con mới nếu loại sự cố xuất hiện nhiều.
            <br />• Với hồ sơ <strong>Thiếu quy tắc định tuyến</strong>: Bấm <strong>+ Định tuyến</strong> để mở sẵn biểu mẫu Tạo quy tắc định tuyến theo đúng Danh mục &amp; Phường/Xã của hồ sơ.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {onGoCreateCategory && (
            <button
              type="button"
              onClick={onGoCreateCategory}
              className="h-8 px-3 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Mở Danh mục sự cố →
            </button>
          )}
        </div>
      </div>

      {/* Bảng dữ liệu + Bộ lọc */}
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-gray-100 bg-gray-50/50 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[230px]">
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm mã (#...), nội dung, danh mục, địa chỉ, người phản ánh..."
              className="w-full px-3.5 py-2 text-[12px] bg-white border border-gray-200 rounded-xl outline-none focus:border-orange-500 transition-colors"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-white text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            {OTHER_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={provinceFilter}
            onChange={(e) => {
              setProvinceFilter(e.target.value);
              setWardFilter('ALL');
              setPage(1);
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-white text-gray-700 outline-none focus:border-orange-500 cursor-pointer max-w-[180px]"
          >
            <option value="ALL">Tất cả Tỉnh/TP ({provinceList.length})</option>
            {provinceList.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={wardFilter}
            onChange={(e) => {
              setWardFilter(e.target.value);
              setPage(1);
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-2 bg-white text-gray-700 outline-none focus:border-orange-500 cursor-pointer max-w-[180px]"
          >
            <option value="ALL">Tất cả Phường/Xã ({wardList.length})</option>
            {wardList.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-[11.5px] font-semibold text-orange-600 hover:text-orange-700 px-2.5 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 border border-orange-200 cursor-pointer"
            >
              ✕ Đặt lại
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/80 text-[11.5px] font-semibold text-slate-600">
                <th className="px-4 py-3 whitespace-nowrap">Mã hồ sơ</th>
                <th className="px-4 py-3 min-w-[280px]">Nội dung &amp; Phân loại</th>
                <th className="px-4 py-3 whitespace-nowrap">Nhóm nguyên nhân</th>
                <th className="px-4 py-3 min-w-[170px]">Địa bàn hành chính</th>
                <th className="px-4 py-3 whitespace-nowrap">Ưu tiên &amp; Trạng thái</th>
                <th className="px-4 py-3 whitespace-nowrap text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedRecords.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-slate-400">
                    {loading
                      ? 'Đang tải danh sách hồ sơ Khác & chưa định tuyến...'
                      : 'Hiện không có hồ sơ nào thuộc phân loại "Khác" hoặc thiếu quy tắc định tuyến phù hợp với bộ lọc.'}
                  </td>
                </tr>
              ) : (
                pagedRecords.map((rec) => {
                  const t = rec.ticket;
                  const si = statusInfo(t.status);
                  const isSos = isTicketActiveSos(t);
                  const isClosedSos = !isSos && hasTicketSosFlag(t);
                  const firstCatId = rec.raw.categories?.[0]?.categoryId || t.categoryId || '';
                  const cleanWard = sanitizeAdminWard(t.ward);

                  return (
                    <tr
                      key={t.ticketId}
                      onClick={() => onOpenTicket(t.ticketId, t)}
                      className={`transition-colors cursor-pointer ${
                        isSos ? SOS_ROW_CLASS : 'hover:bg-orange-50/40'
                      }`}
                    >
                      <td className="px-4 py-3.5 align-top relative whitespace-nowrap">
                        {isSos && <SosLeftAccentBar />}
                        <TicketIdBadge id={t.ticketId} isSos={isSos} isClosedSos={isClosedSos} />
                        <p className="font-mono-cf text-[10.5px] text-slate-400 mt-1">
                          {t.createdAt}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top max-w-[360px]">
                        <p className="text-[13px] font-bold text-slate-900 line-clamp-2 leading-snug">
                          {t.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {(rec.categoryNames.length > 0
                            ? rec.categoryNames
                            : [t.categoryName || 'Khác']
                          ).map((cat) => (
                            <span
                              key={cat}
                              className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-slate-100 text-slate-700 border border-slate-200"
                            >
                              {cat}
                            </span>
                          ))}
                          {rec.subCategoryNames.map((sub) => (
                            <span
                              key={sub}
                              className="px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-orange-50/80 text-orange-700 border border-orange-200/80"
                            >
                              {sub}
                            </span>
                          ))}
                        </div>
                        {t.reporterName && (
                          <p className="text-[11px] text-slate-400 mt-1">
                            Người gửi: <span className="text-slate-600 font-medium">{t.reporterName}</span>
                            {t.reporterPhone ? ` • ${t.reporterPhone}` : ''}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {rec.reason === 'OTHER_CATEGORY' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                            Phân loại &quot;Khác&quot;
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            Thiếu định tuyến
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <p className="text-[12px] font-bold text-slate-800">
                          {cleanWard || t.ward || 'Chưa xác định'}
                        </p>
                        <p className="text-[11px] text-slate-500">{t.province || '—'}</p>
                        <p
                          className="text-[11px] text-slate-400 truncate max-w-[220px] mt-0.5"
                          title={t.address}
                        >
                          {t.address}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1.5">
                          {isSos ? (
                            <SosBadge size="sm" />
                          ) : isClosedSos ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
                              SOS · Đã đóng
                            </span>
                          ) : (
                            <PriorityBadge priority={t.severity} size="xs" />
                          )}
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${si.cls}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${si.dot}`} />
                            {si.label}
                          </span>
                        </div>
                      </td>

                      <td
                        className="px-4 py-3.5 align-top whitespace-nowrap text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {rec.reason === 'OTHER_CATEGORY' ? (
                            onGoCreateCategory && (
                              <button
                                type="button"
                                onClick={onGoCreateCategory}
                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 transition-colors cursor-pointer"
                                title="Đi tới Cài đặt Danh mục sự cố để bổ sung phân loại mới"
                              >
                                + Danh mục
                              </button>
                            )
                          ) : (
                            onCreateRoutingForTicket && (
                              <button
                                type="button"
                                onClick={() =>
                                  onCreateRoutingForTicket({
                                    categoryId: firstCatId || undefined,
                                    province:
                                      t.province && t.province !== 'Chưa xác định'
                                        ? t.province
                                        : undefined,
                                    ward: cleanWard || undefined,
                                    zoneId: t.jurisdictionZoneId || undefined,
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 transition-colors cursor-pointer"
                                title="Tạo nhanh Quy tắc định tuyến cho danh mục & địa bàn của hồ sơ này"
                              >
                                + Định tuyến
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            onClick={() => onOpenTicket(t.ticketId, t)}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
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

        {/* Phân trang */}
        <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/40 flex items-center justify-between text-xs text-gray-500">
          <span>
            Hiển thị{' '}
            <strong className="text-gray-800">
              {filteredRecords.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, filteredRecords.length)}
            </strong>{' '}
            / <strong className="text-gray-800">{filteredRecords.length}</strong> hồ sơ
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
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
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-40 cursor-pointer"
            >
              Sau ›
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function RefreshIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
    </svg>
  );
}
