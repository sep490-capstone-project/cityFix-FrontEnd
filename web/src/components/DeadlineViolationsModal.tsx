import { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { statusInfo } from '../data';
import {
  getStaffDeadlineViolationByStaffId,
  getMyDeadlineViolations,
  StaffDeadlineViolationSummary,
  formatViolationDateTime,
  formatOverdueDuration,
  getViolationCompletionDisplay,
  ApiError,
} from '../services';
import { getVnNowYearMonth } from '../utils/datetime';

interface DeadlineViolationsModalProps {
  mode: 'staff' | 'me';
  staffId?: string;
  staffName?: string;
  staffEmail?: string;
  initialMonth?: number;
  initialYear?: number;
  onClose: () => void;
  onOpenTicket?: (ticketId: string) => void;
}

export default function DeadlineViolationsModal({
  mode,
  staffId,
  staffName,
  staffEmail,
  initialMonth,
  initialYear,
  onClose,
  onOpenTicket,
}: DeadlineViolationsModalProps) {
  const vnNow = useMemo(() => getVnNowYearMonth(), []);
  const [month, setMonth] = useState<number>(initialMonth || vnNow.month);
  const [year, setYear] = useState<number>(initialYear || vnNow.year);
  const [summary, setSummary] = useState<StaffDeadlineViolationSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const base = vnNow.year;
    const set = new Set<number>([base - 2, base - 1, base, base + 1, year]);
    return Array.from(set)
      .filter((y) => y >= 2000 && y <= 2100)
      .sort((a, b) => b - a);
  }, [vnNow, year]);

  const loadData = useCallback(async () => {
    if (mode === 'staff' && !staffId) {
      setError('Không xác định được mã nhân viên.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === 'me'
          ? await getMyDeadlineViolations({ month, year })
          : await getStaffDeadlineViolationByStaffId(staffId!, { month, year });
      setSummary(res);
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err?.message || 'Không thể tải dữ liệu thống kê trễ deadline.';
      setError(msg);
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [mode, staffId, month, year]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handlePrevMonth = () => {
    if (month === 1) {
      if (year > 2000) {
        setMonth(12);
        setYear((y) => y - 1);
      }
    } else {
      setMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (month === 12) {
      if (year < 2100) {
        setMonth(1);
        setYear((y) => y + 1);
      }
    } else {
      setMonth((m) => m + 1);
    }
  };

  const displayName = summary?.staffName || staffName || (mode === 'me' ? 'Cán bộ hiện tại' : 'Nhân viên');
  const displayEmail = summary?.staffEmail || staffEmail || '';
  const totalViolations = summary?.totalViolations ?? 0;
  const violations = summary?.violations ?? [];

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative bg-white border border-slate-200 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl max-h-[88vh] flex flex-col screen-enter"
      >
        <div
          className={`h-1 w-full flex-shrink-0 ${
            totalViolations > 0 ? 'bg-red-500' : 'bg-orange-500'
          }`}
        />

        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4 flex-shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[16px] font-bold text-slate-900 truncate">
                {mode === 'me' ? 'Thống kê trễ deadline của tôi' : `Chi tiết trễ deadline: ${displayName}`}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
                Tháng {String(month).padStart(2, '0')}/{year}
              </span>
            </div>
            {displayEmail && (
              <p className="text-[12px] text-slate-500 mt-0.5 truncate">{displayEmail}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer flex-shrink-0"
            title="Đóng"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Filter bar */}
        <div className="px-6 py-3 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="h-8 w-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer transition-colors"
              title="Tháng trước"
            >
              ‹
            </button>
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="h-8 px-2.5 text-[12px] font-semibold bg-white border border-slate-200 rounded-lg text-slate-800 outline-none focus:border-orange-500 cursor-pointer"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  Tháng {m}
                </option>
              ))}
            </select>
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="h-8 px-2.5 text-[12px] font-semibold bg-white border border-slate-200 rounded-lg text-slate-800 outline-none focus:border-orange-500 cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleNextMonth}
              className="h-8 w-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer transition-colors"
              title="Tháng sau"
            >
              ›
            </button>
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="h-8 px-3 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
          >
            <svg
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-slate-500'}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
            <span>Làm mới</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[12px] font-medium">
              {error}
            </div>
          )}

          {/* Summary KPI */}
          <div
            className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${
              totalViolations > 0
                ? 'bg-red-50/70 border-red-200'
                : 'bg-emerald-50/70 border-emerald-200'
            }`}
          >
            <div>
              <p className="text-[12px] font-semibold text-slate-600">
                Tổng số lần trễ deadline trong tháng {String(month).padStart(2, '0')}/{year}
              </p>
              <p
                className={`text-[12px] mt-0.5 ${
                  totalViolations > 0 ? 'text-red-700 font-medium' : 'text-emerald-700 font-medium'
                }`}
              >
                {loading
                  ? 'Đang tải thống kê...'
                  : totalViolations === 0
                  ? 'Không có lần trễ hạn nào trong tháng này.'
                  : `Ghi nhận ${totalViolations} bước xử lý vượt quá thời hạn quy định.`}
              </p>
            </div>
            <div
              className={`px-4 py-2 rounded-xl border text-center flex-shrink-0 ${
                totalViolations > 0
                  ? 'bg-white border-red-200 text-red-600'
                  : 'bg-white border-emerald-200 text-emerald-600'
              }`}
            >
              <span className="font-display text-2xl font-extrabold tabular-nums">
                {loading ? '—' : totalViolations}
              </span>
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                lần trễ
              </span>
            </div>
          </div>

          {/* Violations list */}
          {loading ? (
            <div className="py-10 text-center text-[13px] text-slate-400">
              Đang tải danh sách mốc trễ deadline...
            </div>
          ) : violations.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50">
              <p className="text-[13px] font-semibold text-slate-700">
                Không có vi phạm trễ deadline trong tháng {String(month).padStart(2, '0')}/{year}
              </p>
              <p className="text-[12px] text-slate-400 mt-1">
                Bạn có thể chọn tháng hoặc năm khác ở thanh lọc phía trên để tra cứu lịch sử.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[12px] font-bold text-slate-800">
                Danh sách mốc thời gian trễ hạn ({violations.length})
              </p>
              <div className="space-y-2.5">
                {violations.map((v, idx) => {
                  const stInfo = statusInfo(v.stepStatus as any);
                  const overdueText = formatOverdueDuration(
                    v.deadline,
                    v.completedAt || v.missedAt
                  );
                  return (
                    <div
                      key={v.id || `${v.ticketStepId}-${idx}`}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-orange-300 transition-colors space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13px] font-bold text-slate-900">
                              {v.stepName || 'Bước xử lý'}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${stInfo.cls}`}
                            >
                              {stInfo.label}
                            </span>
                            {overdueText && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                                {overdueText}
                              </span>
                            )}
                          </div>
                          {v.ticketId && (
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                              <span>Hồ sơ:</span>
                              {onOpenTicket ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenTicket(v.ticketId);
                                  }}
                                  className="font-mono-cf font-bold text-orange-600 hover:text-orange-700 hover:underline cursor-pointer"
                                >
                                  #{v.ticketId.slice(0, 8)} →
                                </button>
                              ) : (
                                <span className="font-mono-cf font-bold text-slate-700">
                                  #{v.ticketId.slice(0, 8)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                          <span className="text-slate-400 block">Hạn xử lý (Deadline)</span>
                          <span className="font-mono-cf font-semibold text-slate-800">
                            {formatViolationDateTime(v.deadline)}
                          </span>
                        </div>
                        <div className="bg-red-50/60 rounded-lg px-2.5 py-1.5">
                          <span className="text-red-500 block">Ghi nhận trễ lúc</span>
                          <span className="font-mono-cf font-semibold text-red-700">
                            {formatViolationDateTime(v.missedAt)}
                          </span>
                        </div>
                        <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
                          <span className="text-slate-400 block">Hoàn thành bước</span>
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
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/60 flex justify-end flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[12px] font-semibold transition-colors cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
