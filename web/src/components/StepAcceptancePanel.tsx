import React, { useState, useEffect, useRef } from 'react';
import {
  StepAcceptanceSubmissionItem,
  getStepAcceptanceSubmissions,
  uploadStepAcceptanceSubmission,
  reviewStepAcceptanceSubmission,
  deleteStepAcceptanceSubmission,
  previewAuthenticatedPdf,
  downloadAuthenticatedPdf,
  validateAcceptancePdfFile,
  formatPdfFileSize,
  ApiError,
} from '../services';
import { formatVnDateTime } from '../utils/datetime';
import ConfirmDialog from './ConfirmDialog';
import { FilePdfIcon, CheckIcon } from './Icons';

interface Props {
  stepId: string;
  stepName?: string;
  stepStatus?: string;
  role: 'STAFF' | 'MANAGER' | 'ADMIN';
  currentUserId?: string;
  isMyStep?: boolean;
  isChecklistComplete?: boolean;
  isPdfRequired?: boolean;
  submissions?: StepAcceptanceSubmissionItem[];
  onSubmissionsLoaded?: (stepId: string, items: StepAcceptanceSubmissionItem[]) => void;
  onChanged?: () => Promise<void> | void;
}

const SUBMISSION_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: {
    label: 'Chờ duyệt Tầng 1',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  APPROVED: {
    label: 'Đã duyệt Tầng 1',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  REJECTED: {
    label: 'Đã từ chối',
    cls: 'bg-red-50 text-red-700 border-red-200',
  },
};

export default function StepAcceptancePanel({
  stepId,
  stepName,
  stepStatus,
  role,
  currentUserId,
  isMyStep = false,
  isChecklistComplete = true,
  isPdfRequired = false,
  submissions: controlledSubmissions,
  onSubmissionsLoaded,
  onChanged,
}: Props) {
  const [localItems, setLocalItems] = useState<StepAcceptanceSubmissionItem[]>(
    controlledSubmissions || []
  );
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [expandOptionalUpload, setExpandOptionalUpload] = useState(false);

  // Staff upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [uploadNote, setUploadNote] = useState('');
  const [uploading, setUploading] = useState(false);

  // Manager reject inline modal state
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Custom modal xác nhận (thay window.confirm)
  const [confirmModal, setConfirmModal] = useState<
    | { type: 'approve'; sub: StepAcceptanceSubmissionItem }
    | { type: 'delete'; sub: StepAcceptanceSubmissionItem }
    | null
  >(null);

  const items = controlledSubmissions ?? localItems;
  const statusUpper = String(stepStatus || '').toUpperCase();
  const hasValidPdf = items.some(
    (s) => s.status === 'PENDING' || s.status === 'APPROVED'
  );

  async function refreshList() {
    if (!stepId) return;
    setLoading(true);
    try {
      const list = await getStepAcceptanceSubmissions(stepId);
      setLocalItems(list);
      onSubmissionsLoaded?.(stepId, list);
    } catch {
      // Bỏ qua lỗi phụ khi bước chưa sẵn sàng tải
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (controlledSubmissions) {
      setLocalItems(controlledSubmissions);
    } else if (stepId) {
      refreshList();
    }
  }, [stepId, controlledSubmissions]);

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

  async function handleUpload() {
    if (!pickedFile || !stepId || uploading) return;
    setUploading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await uploadStepAcceptanceSubmission(stepId, pickedFile, uploadNote);
      setPickedFile(null);
      setUploadNote('');
      setSuccessMsg('Đã nộp PDF Nghiệm thu Tầng 1 thành công! Bạn có thể chuyển bước sang Đã giải quyết.');
      await refreshList();
      await onChanged?.();
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Tải lên PDF nghiệm thu thất bại.');
    } finally {
      setUploading(false);
    }
  }

  async function handlePreview(sub: StepAcceptanceSubmissionItem) {
    setBusyId(`preview:${sub.id}`);
    setErrorMsg(null);
    try {
      await previewAuthenticatedPdf(sub.downloadUrl);
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể mở tệp PDF.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownload(sub: StepAcceptanceSubmissionItem) {
    setBusyId(`download:${sub.id}`);
    setErrorMsg(null);
    try {
      await downloadAuthenticatedPdf(sub.downloadUrl, sub.fileName);
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể tải tệp PDF.');
    } finally {
      setBusyId(null);
    }
  }

  async function executeApprove(sub: StepAcceptanceSubmissionItem) {
    setBusyId(`approve:${sub.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await reviewStepAcceptanceSubmission(sub.id, { status: 'APPROVED' });
      setConfirmModal(null);
      setSuccessMsg('Đã duyệt PDF Tầng 1 — bước xử lý đã chuyển sang Hoàn thành (COMPLETED).');
      await refreshList();
      await onChanged?.();
    } catch (err: any) {
      setConfirmModal(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Phê duyệt PDF thất bại.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmReject(sub: StepAcceptanceSubmissionItem) {
    const reason = rejectReason.trim();
    if (!reason) {
      setErrorMsg('Vui lòng nhập lý do từ chối biên bản PDF.');
      return;
    }
    setBusyId(`reject:${sub.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await reviewStepAcceptanceSubmission(sub.id, {
        status: 'REJECTED',
        reviewNote: reason,
      });
      setRejectingId(null);
      setRejectReason('');
      setSuccessMsg(
        'Đã từ chối PDF Tầng 1 — bước đã quay về Đang xử lý và reset checklist để cán bộ làm lại.'
      );
      await refreshList();
      await onChanged?.();
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Từ chối PDF thất bại.');
    } finally {
      setBusyId(null);
    }
  }

  async function executeDelete(sub: StepAcceptanceSubmissionItem) {
    setBusyId(`delete:${sub.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteStepAcceptanceSubmission(sub.id);
      setConfirmModal(null);
      setSuccessMsg('Đã xóa bản nộp PDF thành công.');
      await refreshList();
      await onChanged?.();
    } catch (err: any) {
      setConfirmModal(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể xóa bản nộp PDF.');
    } finally {
      setBusyId(null);
    }
  }

  const canStaffUpload =
    role === 'STAFF' && isMyStep && statusUpper === 'IN_PROGRESS';
  const canManagerReview =
    role === 'MANAGER' && (statusUpper === 'IN_PROGRESS' || statusUpper === 'RESOLVED');
  const isCompactOptional = !isPdfRequired && items.length === 0 && !expandOptionalUpload && !pickedFile;

  return (
    <div
      className={`rounded-xl border p-3 space-y-2.5 ${
        isPdfRequired || items.length > 0
          ? 'border-indigo-200/80 bg-indigo-50/35'
          : 'border-slate-200/80 bg-slate-50/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-950">
            <FilePdfIcon className="w-3.5 h-3.5 text-indigo-600 flex-shrink-0" />
            <span>Nghiệm thu Tầng 1 (Biên bản PDF bước)</span>
          </span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200">
            {items.length} bản nộp
          </span>
          {!isPdfRequired ? (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-slate-500 border border-slate-200">
              Tùy chọn (không bắt buộc)
            </span>
          ) : role === 'STAFF' && isMyStep && statusUpper === 'IN_PROGRESS' ? (
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                hasValidPdf
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {hasValidPdf ? (
                <>
                  <CheckIcon className="w-3 h-3 text-emerald-600" />
                  <span>Đủ điều kiện PDF Tầng 1</span>
                </>
              ) : (
                <span>Bắt buộc nộp PDF trước khi Đã giải quyết</span>
              )}
            </span>
          ) : (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100/80 text-indigo-800 border border-indigo-200">
              Bắt buộc PDF
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isCompactOptional && canStaffUpload && (
            <button
              type="button"
              onClick={() => setExpandOptionalUpload(true)}
              className="text-[10.5px] font-bold text-indigo-700 hover:text-indigo-900 bg-white border border-indigo-200 px-2.5 py-0.5 rounded-lg cursor-pointer"
            >
              + Nộp PDF tùy chọn
            </button>
          )}
          <button
            type="button"
            onClick={refreshList}
            disabled={loading}
            className="text-[10.5px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Đang tải...' : '↻ Làm mới'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700 font-medium flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-500 hover:text-red-700 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {successMsg && (
        <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 font-medium flex items-center justify-between gap-2">
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-600 hover:text-emerald-800 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Khu vực Staff nộp PDF Tầng 1 */}
      {canStaffUpload && !isCompactOptional && (
        <div className="rounded-xl bg-white border border-indigo-200/80 p-2.5 space-y-2">
          {!isChecklistComplete ? (
            <p className="text-[11px] text-amber-800 font-medium">
              ⚠ Vui lòng tick hoàn thành <strong>100% checklist</strong> của bước này để mở khóa nộp tệp PDF Nghiệm thu Tầng 1.
            </p>
          ) : (
            <>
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
                  className="h-8 px-3 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-bold transition-colors cursor-pointer flex-shrink-0"
                >
                  + Chọn file PDF (≤ 20MB)
                </button>
                <span className="text-[11px] text-slate-600 truncate flex-1">
                  {pickedFile
                    ? `${pickedFile.name} (${formatPdfFileSize(pickedFile.size)})`
                    : 'Chưa chọn tệp PDF nghiệm thu'}
                </span>
              </div>

              {pickedFile && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={uploadNote}
                    onChange={(e) => setUploadNote(e.target.value)}
                    placeholder="Ghi chú kèm biên bản PDF (tùy chọn)..."
                    className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-[11.5px] text-slate-800 outline-none focus:border-indigo-400"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleUpload}
                    className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11.5px] font-bold transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0"
                  >
                    {uploading ? 'Đang tải PDF...' : 'Nộp PDF Tầng 1'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Danh sách bản nộp PDF */}
      {items.length === 0 ? (
        !isCompactOptional ? (
          <p className="text-[11px] italic text-slate-400 bg-white/70 border border-dashed border-slate-200 rounded-lg p-2.5 text-center">
            {isPdfRequired
              ? 'Chưa có biên bản PDF Nghiệm thu Tầng 1 cho bước này.'
              : 'Chưa có bản nộp PDF tùy chọn nào cho bước này.'}
          </p>
        ) : null
      ) : (
        <div className="space-y-2">
          {items.map((sub) => {
            const stMeta = SUBMISSION_STATUS_META[sub.status] || {
              label: sub.status,
              cls: 'bg-slate-100 text-slate-700 border-slate-200',
            };
            const canDelete =
              sub.status !== 'APPROVED' &&
              (role === 'ADMIN' ||
                role === 'MANAGER' ||
                (role === 'STAFF' &&
                  sub.status === 'PENDING' &&
                  (!sub.submittedById || !currentUserId || sub.submittedById === currentUserId)));

            return (
              <div
                key={sub.id}
                className="rounded-lg bg-white border border-slate-200/90 p-2.5 space-y-2 shadow-2xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[12px] font-bold text-slate-900 truncate max-w-[260px]" title={sub.fileName}>
                        {sub.fileName}
                      </span>
                      {sub.fileSize ? (
                        <span className="text-[10px] font-mono-cf text-slate-400">
                          ({formatPdfFileSize(sub.fileSize)})
                        </span>
                      ) : null}
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${stMeta.cls}`}
                      >
                        {stMeta.label}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-500">
                      Nộp bởi: <strong className="text-slate-700">{sub.submittedByName || 'Cán bộ kỹ thuật'}</strong>
                      {sub.createdAt ? ` · ${formatVnDateTime(sub.createdAt)}` : ''}
                    </p>
                    {sub.note && (
                      <p className="text-[11px] text-slate-700">Ghi chú: {sub.note}</p>
                    )}
                    {sub.reviewNote && (
                      <p
                        className={`text-[11px] font-medium px-2 py-1 rounded border mt-1 ${
                          sub.status === 'REJECTED'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        Phản hồi quản lý{sub.reviewedByName ? ` (${sub.reviewedByName})` : ''}: {sub.reviewNote}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap flex-shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => handlePreview(sub)}
                      className="h-7 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busyId === `preview:${sub.id}` ? 'Đang mở...' : 'Xem PDF'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => handleDownload(sub)}
                      className="h-7 px-2.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busyId === `download:${sub.id}` ? 'Đang tải...' : 'Tải PDF'}
                    </button>

                    {canManagerReview && sub.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => setConfirmModal({ type: 'approve', sub })}
                          className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {busyId === `approve:${sub.id}` ? 'Đang duyệt...' : '✓ Duyệt PDF'}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => {
                            setRejectingId(rejectingId === sub.id ? null : sub.id);
                            setRejectReason('');
                            setErrorMsg(null);
                          }}
                          className="h-7 px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          ✕ Từ chối
                        </button>
                      </>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => setConfirmModal({ type: 'delete', sub })}
                        className="h-7 px-2 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-600 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        title="Xóa bản nộp PDF"
                      >
                        {busyId === `delete:${sub.id}` ? '...' : 'Xóa'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Form nhập lý do từ chối bắt buộc của Manager */}
                {rejectingId === sub.id && (
                  <div className="pt-2 border-t border-red-100 space-y-2 bg-red-50/40 rounded-lg p-2">
                    <p className="text-[10.5px] text-red-700 font-semibold">
                      ⚠ Từ chối biên bản PDF sẽ kéo bước về Đang xử lý, reset toàn bộ checklist và quay lui các bước phụ thuộc phía sau.
                    </p>
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Nhập lý do từ chối bắt buộc (VD: Thiếu chữ ký xác nhận hiện trường / Ảnh hiện trường chưa rõ)..."
                      className="w-full rounded-lg border border-red-200 bg-white p-2 text-[11.5px] text-slate-800 outline-none focus:border-red-400"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingId(null);
                          setRejectReason('');
                        }}
                        className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold cursor-pointer"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `reject:${sub.id}` || !rejectReason.trim()}
                        onClick={() => handleConfirmReject(sub)}
                        className="h-7 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {busyId === `reject:${sub.id}` ? 'Đang gửi...' : 'Xác nhận từ chối'}
                      </button>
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
            ? 'Xóa bản nộp PDF nghiệm thu?'
            : 'Phê duyệt biên bản nghiệm thu Tầng 1'
        }
        description={
          confirmModal?.type === 'delete' ? (
            <>
              Bạn có chắc chắn muốn xóa bản nộp{' '}
              <strong className="text-slate-900">{confirmModal.sub.fileName}</strong>? Thao tác này
              không thể hoàn tác.
            </>
          ) : (
            <>
              Phê duyệt biên bản PDF{' '}
              <strong className="text-slate-900">{confirmModal?.sub.fileName}</strong> cho bước{' '}
              <strong className="text-slate-900">{stepName || 'xử lý này'}</strong>? Bước sẽ chuyển
              sang trạng thái <strong className="text-emerald-700">Hoàn thành</strong>.
            </>
          )
        }
        confirmLabel={confirmModal?.type === 'delete' ? 'Xóa bản nộp' : 'Phê duyệt PDF'}
        cancelLabel="Hủy bỏ"
        loading={Boolean(
          confirmModal &&
            (busyId === `approve:${confirmModal.sub.id}` ||
              busyId === `delete:${confirmModal.sub.id}`)
        )}
        onCancel={() => setConfirmModal(null)}
        onConfirm={() => {
          if (!confirmModal) return;
          if (confirmModal.type === 'delete') {
            executeDelete(confirmModal.sub);
          } else {
            executeApprove(confirmModal.sub);
          }
        }}
      />
    </div>
  );
}
