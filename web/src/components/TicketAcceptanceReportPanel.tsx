import React, { useState, useEffect, useRef } from 'react';
import {
  TicketAcceptanceReportItem,
  getTicketAcceptanceReports,
  uploadTicketAcceptanceReport,
  confirmTicketAcceptanceReport,
  deleteTicketAcceptanceReport,
  previewAuthenticatedPdf,
  downloadAuthenticatedPdf,
  validateAcceptancePdfFile,
  formatPdfFileSize,
  ApiError,
} from '../services';
import { formatVnDateTime } from '../utils/datetime';
import { SECTION_TITLE } from './PageHeader';
import ConfirmDialog from './ConfirmDialog';

interface Props {
  ticketId: string;
  ticketStatus?: string;
  allStepsCompleted: boolean;
  completedStepsCount?: number;
  totalStepsCount?: number;
  role: 'STAFF' | 'MANAGER' | 'ADMIN';
  currentUserId?: string;
  reports?: TicketAcceptanceReportItem[];
  onReportsLoaded?: (items: TicketAcceptanceReportItem[]) => void;
  onChanged?: () => Promise<void> | void;
}

const REPORT_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: {
    label: 'Chờ các Đội xác nhận',
    cls: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  PENDING_CONFIRMATION: {
    label: 'Chờ các Đội xác nhận',
    cls: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  COMPLETED: {
    label: 'Đã chốt nghiệm thu tổng',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  DISPUTED: {
    label: 'Có khiếu nại — Cần lập bản mới',
    cls: 'bg-red-50 text-red-700 border-red-200',
  },
  SUPERSEDED: {
    label: 'Đã thay thế bởi bản mới',
    cls: 'bg-slate-100 text-slate-500 border-slate-200',
  },
};

const CONFIRM_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Chờ xác nhận', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  CONFIRMED: { label: 'Đã xác nhận', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  DISPUTED: { label: 'Khiếu nại', cls: 'bg-red-50 text-red-700 border-red-200' },
};

export default function TicketAcceptanceReportPanel({
  ticketId,
  ticketStatus,
  allStepsCompleted,
  completedStepsCount = 0,
  totalStepsCount = 0,
  role,
  currentUserId,
  reports: controlledReports,
  onReportsLoaded,
  onChanged,
}: Props) {
  const [localReports, setLocalReports] = useState<TicketAcceptanceReportItem[]>(
    controlledReports || []
  );
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Manager upload Tier-2 PDF state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [reportNote, setReportNote] = useState('');
  const [uploading, setUploading] = useState(false);

  // Staff dispute state
  const [disputingReportId, setDisputingReportId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  // Custom modal xác nhận (thay window.confirm)
  const [confirmModal, setConfirmModal] = useState<
    | { type: 'confirm'; report: TicketAcceptanceReportItem }
    | { type: 'delete'; report: TicketAcceptanceReportItem }
    | null
  >(null);

  const reports = controlledReports ?? localReports;
  const ticketStatusUpper = String(ticketStatus || '').toUpperCase();
  const isTicketClosed = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(ticketStatusUpper);
  const latestReport = reports[0] || null;
  const canManagerUpload =
    role === 'MANAGER' && !isTicketClosed && allStepsCompleted && totalStepsCount > 0;

  async function refreshReports() {
    if (!ticketId) return;
    setLoading(true);
    try {
      const list = await getTicketAcceptanceReports(ticketId);
      setLocalReports(list);
      onReportsLoaded?.(list);
    } catch {
      // Bỏ qua lỗi phụ khi chưa có quyền / chưa có biên bản
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (controlledReports) {
      setLocalReports(controlledReports);
    } else if (ticketId) {
      refreshReports();
    }
  }, [ticketId, controlledReports]);

  async function handleSelectFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const err = await validateAcceptancePdfFile(f);
    if (err) {
      setErrorMsg(err);
      setPickedFile(null);
      return;
    }
    setPickedFile(f);
  }

  async function handleUploadReport() {
    if (!pickedFile || !ticketId || uploading) return;
    setUploading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const created = await uploadTicketAcceptanceReport(ticketId, pickedFile, reportNote);
      setPickedFile(null);
      setReportNote('');
      setSuccessMsg(
        `Đã lập Biên bản nghiệm thu tổng phiên bản v${created.version} và gửi yêu cầu xác nhận đến các Đội tham gia.`
      );
      await refreshReports();
      await onChanged?.();
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Lập biên bản tổng thất bại.');
    } finally {
      setUploading(false);
    }
  }

  async function handlePreview(r: TicketAcceptanceReportItem) {
    setBusyId(`preview:${r.id}`);
    setErrorMsg(null);
    try {
      await previewAuthenticatedPdf(r.downloadUrl);
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể mở tệp PDF.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownload(r: TicketAcceptanceReportItem) {
    setBusyId(`download:${r.id}`);
    setErrorMsg(null);
    try {
      await downloadAuthenticatedPdf(r.downloadUrl, r.fileName);
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể tải tệp PDF.');
    } finally {
      setBusyId(null);
    }
  }

  async function executeStaffConfirm(r: TicketAcceptanceReportItem) {
    setBusyId(`confirm:${r.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await confirmTicketAcceptanceReport(r.id, { status: 'CONFIRMED' });
      setConfirmModal(null);
      setSuccessMsg(
        updated.status === 'COMPLETED'
          ? 'Toàn bộ các Đội đã xác nhận — Biên bản tổng và Hồ sơ đã chốt Hoàn thành (COMPLETED)!'
          : `Đã ghi nhận xác nhận của bạn cho phiên bản v${r.version}.`
      );
      await refreshReports();
      await onChanged?.();
    } catch (err: any) {
      setConfirmModal(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Xác nhận biên bản tổng thất bại.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleStaffDispute(r: TicketAcceptanceReportItem) {
    const reason = disputeReason.trim();
    if (!reason) {
      setErrorMsg('Vui lòng nhập lý do khiếu nại biên bản tổng.');
      return;
    }
    setBusyId(`dispute:${r.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await confirmTicketAcceptanceReport(r.id, {
        status: 'DISPUTED',
        disputeReason: reason,
      });
      setDisputingReportId(null);
      setDisputeReason('');
      setSuccessMsg(
        `Đã gửi khiếu nại cho phiên bản v${r.version}. Quản lý điều phối đã được thông báo để lập phiên bản mới.`
      );
      await refreshReports();
      await onChanged?.();
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Gửi khiếu nại thất bại.');
    } finally {
      setBusyId(null);
    }
  }

  async function executeDeleteReport(r: TicketAcceptanceReportItem) {
    setBusyId(`delete:${r.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteTicketAcceptanceReport(r.id);
      setConfirmModal(null);
      setSuccessMsg(`Đã xóa biên bản phiên bản v${r.version}.`);
      await refreshReports();
      await onChanged?.();
    } catch (err: any) {
      setConfirmModal(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể xóa biên bản tổng.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap pb-3 border-b border-gray-100">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className={SECTION_TITLE}>Nghiệm thu Tầng 2 — Biên bản tổng hồ sơ</h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
              {reports.length} phiên bản
            </span>
          </div>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            Khi 100% bước xử lý hoàn thành Tầng 1, Quản lý lập Biên bản tổng (PDF) để các Đội cùng xác nhận và chốt Hoàn thành hồ sơ.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshReports}
          disabled={loading}
          className="h-8 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
        >
          {loading ? 'Đang tải...' : '↻ Làm mới'}
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium flex items-center justify-between gap-2">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="font-bold cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Khu vực Manager lập Biên bản tổng Tầng 2 */}
      {role === 'MANAGER' && !isTicketClosed && (
        <div
          className={`rounded-xl border p-3.5 space-y-2.5 ${
            canManagerUpload
              ? latestReport?.status === 'DISPUTED'
                ? 'bg-red-50/50 border-red-200'
                : 'bg-orange-50/50 border-orange-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          {!canManagerUpload ? (
            <p className="text-[12px] text-slate-600">
              ⏳ Cần duyệt hoàn thành <strong>100% bước Tầng 1</strong> (hiện đạt{' '}
              <strong>
                {completedStepsCount}/{totalStepsCount}
              </strong>{' '}
              bước <code>COMPLETED</code>) để mở khóa lập Biên bản nghiệm thu tổng Tầng 2.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-[12px] font-bold text-slate-900">
                  {latestReport?.status === 'DISPUTED'
                    ? `⚠ Phiên bản v${latestReport.version} đang có khiếu nại — Hãy lập phiên bản mới (v${latestReport.version + 1})`
                    : latestReport
                    ? `Lập phiên bản mới (v${latestReport.version + 1}) — bản cũ sẽ tự chuyển SUPERSEDED`
                    : '✓ Đã đủ 100% bước COMPLETED — Sẵn sàng lập Biên bản nghiệm thu tổng (v1)'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handleSelectFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3.5 rounded-xl border border-orange-300 bg-white hover:bg-orange-50 text-orange-700 text-[12px] font-bold cursor-pointer flex-shrink-0"
                >
                  + Chọn PDF Biên bản tổng (≤ 20MB)
                </button>
                <span className="text-[12px] text-slate-600 truncate flex-1">
                  {pickedFile
                    ? `${pickedFile.name} (${formatPdfFileSize(pickedFile.size)})`
                    : 'Chưa chọn tệp PDF'}
                </span>
              </div>
              {pickedFile && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    placeholder="Ghi chú biên bản tổng (tùy chọn)..."
                    className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-white text-[12px] text-slate-800 outline-none focus:border-orange-500"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleUploadReport}
                    className="h-9 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[12px] font-bold shadow-xs cursor-pointer disabled:opacity-50 flex-shrink-0"
                  >
                    {uploading ? 'Đang lập biên bản...' : 'Lập Biên bản tổng'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Danh sách các phiên bản biên bản tổng */}
      {reports.length === 0 ? (
        <p className="text-xs italic text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-xl p-5 text-center">
          Chưa có Biên bản nghiệm thu tổng nào được lập cho hồ sơ này.
        </p>
      ) : (
        <div className="space-y-3">
          {reports.map((r) => {
            const stMeta = REPORT_STATUS_META[r.status] || {
              label: r.status,
              cls: 'bg-slate-100 text-slate-700 border-slate-200',
            };
            const myConfirmation =
              role === 'STAFF' && currentUserId
                ? r.confirmations.find((c) => c.staffId === currentUserId)
                : undefined;
            const canStaffRespond =
              role === 'STAFF' &&
              !r.isLocked &&
              r.status !== 'COMPLETED' &&
              r.status !== 'SUPERSEDED' &&
              r.status !== 'DISPUTED' &&
              myConfirmation?.status === 'PENDING';
            const canDelete =
              (role === 'MANAGER' || role === 'ADMIN') && r.status !== 'COMPLETED';

            return (
              <div
                key={r.id}
                className={`rounded-xl border p-4 space-y-3 ${
                  r.status === 'COMPLETED'
                    ? 'bg-emerald-50/40 border-emerald-200'
                    : r.status === 'DISPUTED'
                    ? 'bg-red-50/40 border-red-200'
                    : r.status === 'SUPERSEDED'
                    ? 'bg-slate-50/70 border-slate-200 opacity-80'
                    : 'bg-white border-orange-200 shadow-2xs'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono-cf text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-slate-900 text-white">
                        v{r.version}
                      </span>
                      <span className="text-[13px] font-bold text-slate-900 truncate max-w-[300px]" title={r.fileName}>
                        {r.fileName}
                      </span>
                      {r.fileSize ? (
                        <span className="text-[10.5px] font-mono-cf text-slate-400">
                          ({formatPdfFileSize(r.fileSize)})
                        </span>
                      ) : null}
                      <span className={`text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border ${stMeta.cls}`}>
                        {stMeta.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Lập bởi: <strong className="text-slate-700">{r.createdByName || 'Quản lý điều phối'}</strong>
                      {r.createdAt ? ` · ${formatVnDateTime(r.createdAt)}` : ''}
                      {' · '}
                      <strong className="text-emerald-700">
                        {r.confirmedCount}/{r.totalConfirmations} Đội đã xác nhận
                      </strong>
                      {r.disputedCount > 0 ? (
                        <span className="text-red-600 font-bold"> · {r.disputedCount} khiếu nại</span>
                      ) : null}
                    </p>
                    {r.note && (
                      <p className="text-[11.5px] text-slate-700 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200/70">
                        Ghi chú: {r.note}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap flex-shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => handlePreview(r)}
                      className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busyId === `preview:${r.id}` ? 'Đang mở...' : 'Xem PDF'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => handleDownload(r)}
                      className="h-8 px-3 rounded-lg border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busyId === `download:${r.id}` ? 'Đang tải...' : 'Tải PDF'}
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => setConfirmModal({ type: 'delete', report: r })}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-600 text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {busyId === `delete:${r.id}` ? '...' : 'Xóa'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Thanh hành động xác nhận / khiếu nại của Staff */}
                {canStaffRespond && (
                  <div className="rounded-xl bg-orange-50/80 border border-orange-200 p-3 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <p className="text-[12px] font-bold text-orange-950">
                        Bạn có tên trong danh sách xác nhận biên bản tổng v{r.version}. Vui lòng kiểm tra PDF và phản hồi:
                      </p>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => setConfirmModal({ type: 'confirm', report: r })}
                          className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {busyId === `confirm:${r.id}` ? 'Đang gửi...' : '✓ Xác nhận đồng ý'}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => {
                            setDisputingReportId(disputingReportId === r.id ? null : r.id);
                            setDisputeReason('');
                            setErrorMsg(null);
                          }}
                          className="h-8 px-3 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          ⚠ Khiếu nại
                        </button>
                      </div>
                    </div>

                    {disputingReportId === r.id && (
                      <div className="pt-2 border-t border-orange-200 space-y-2">
                        <textarea
                          rows={2}
                          value={disputeReason}
                          onChange={(e) => setDisputeReason(e.target.value)}
                          placeholder="Nhập lý do khiếu nại bắt buộc (VD: Sai khối lượng nghiệm thu / Sai tên đội thực hiện)..."
                          className="w-full rounded-lg border border-red-200 bg-white p-2.5 text-[12px] text-slate-800 outline-none focus:border-red-400"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setDisputingReportId(null);
                              setDisputeReason('');
                            }}
                            className="h-7 px-3 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold cursor-pointer"
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `dispute:${r.id}` || !disputeReason.trim()}
                            onClick={() => handleStaffDispute(r)}
                            className="h-7 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {busyId === `dispute:${r.id}` ? 'Đang gửi...' : 'Gửi khiếu nại'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Danh sách xác nhận từng Staff */}
                {r.confirmations.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <p className="text-[11px] font-bold text-slate-500">
                      Trạng thái xác nhận của các Đội ({r.confirmedCount}/{r.totalConfirmations}):
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {r.confirmations.map((c) => {
                        const cMeta = CONFIRM_STATUS_META[c.status] || {
                          label: c.status,
                          cls: 'bg-slate-100 text-slate-600 border-slate-200',
                        };
                        return (
                          <div
                            key={c.id}
                            className="rounded-lg bg-slate-50/80 border border-slate-200/80 px-2.5 py-2 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11.5px] font-bold text-slate-800 truncate">
                                {c.staffName}
                                {currentUserId && c.staffId === currentUserId ? ' (Bạn)' : ''}
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex-shrink-0 ${cMeta.cls}`}>
                                {cMeta.label}
                              </span>
                            </div>
                            {c.respondedAt && (
                              <p className="text-[10px] font-mono-cf text-slate-400">
                                {formatVnDateTime(c.respondedAt)}
                              </p>
                            )}
                            {c.disputeReason && (
                              <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">
                                Lý do khiếu nại: {c.disputeReason}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmModal)}
        tone={confirmModal?.type === 'delete' ? 'danger' : 'emerald'}
        title={
          confirmModal?.type === 'delete'
            ? `Xóa biên bản tổng phiên bản v${confirmModal.report.version}?`
            : `Xác nhận đồng ý Biên bản tổng v${confirmModal?.report.version ?? ''}`
        }
        description={
          confirmModal?.type === 'delete' ? (
            <>
              Bạn có chắc chắn muốn xóa tệp{' '}
              <strong className="text-slate-900">{confirmModal.report.fileName}</strong>? Tệp PDF
              cũng sẽ bị xóa khỏi hệ thống lưu trữ và không thể hoàn tác.
            </>
          ) : (
            <>
              Bạn xác nhận đã kiểm tra và đồng ý với nội dung Biên bản nghiệm thu tổng{' '}
              <strong className="text-slate-900">{confirmModal?.report.fileName}</strong>? Khi toàn
              bộ các Đội tham gia cùng xác nhận, hồ sơ sẽ tự động chốt{' '}
              <strong className="text-emerald-700">Hoàn thành</strong>.
            </>
          )
        }
        confirmLabel={confirmModal?.type === 'delete' ? 'Xóa biên bản' : 'Xác nhận đồng ý'}
        cancelLabel="Hủy bỏ"
        loading={Boolean(
          confirmModal &&
            (busyId === `confirm:${confirmModal.report.id}` ||
              busyId === `delete:${confirmModal.report.id}`)
        )}
        onCancel={() => setConfirmModal(null)}
        onConfirm={() => {
          if (!confirmModal) return;
          if (confirmModal.type === 'delete') {
            executeDeleteReport(confirmModal.report);
          } else {
            executeStaffConfirm(confirmModal.report);
          }
        }}
      />
    </div>
  );
}
