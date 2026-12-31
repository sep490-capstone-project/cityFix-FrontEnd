import { useState, useEffect } from 'react';
import { Ticket, User, getCat, getDept, statusInfo, sevInfo, priorityInfo } from '../data';
import {
  MapPinIcon,
  ZoomInIcon,
  TagIcon,
  MessageSquareIcon,
  AlertTriangleIcon,
  ClockIcon,
  CameraIcon,
  CheckIcon,
  InfoIcon,
  FilePdfIcon,
  ImageIcon,
} from '../components/Icons';
import PageHeader, { PageBackButton, PAGE_CONTAINER, SECTION_TITLE, SosBadge } from '../components/PageHeader';
import { DeptLevelBadge } from '../components/StatusBadges';
import {
  WorkflowDagGraph,
  StepAcceptancePanel,
  TicketAcceptanceReportPanel,
  AdditionalStepModal,
} from '../components';
import {
  getTicketSteps,
  getTicketById,
  extractTicketImages,
  updateTicketStepStatus,
  updateStepDeadline,
  uploadStepEvidence,
  checkStepReadiness,
  normalizeTicketStepSubStep,
  TicketStep,
  TicketStepEvidence,
  TicketStepSubStepItem,
  StepAcceptanceSubmissionItem,
  TicketAcceptanceReportItem,
  ManagerTicketItem,
  ApiError,
  subscribeWebSocketNotification,
} from '../services';
import {
  formatVnDate,
  formatVnDateTime,
  parseVnDateTimeLocal,
  toVnDateTimeLocalInput,
  vnDateTimeLocalToBackendUtc,
} from '../utils/datetime';

interface Props {
  ticket?: Ticket | ManagerTicketItem;
  ticketId?: string;
  currentUser: User;
  onBack: () => void;
}

export default function ManagerTicketDetail({ ticket: initialTicket, ticketId: propTicketId, currentUser, onBack }: Props) {
  const actualTicketId = (initialTicket as any)?.ticketId || (initialTicket as any)?.id || propTicketId || '';
  
  const [ticket, setTicket] = useState<any>(initialTicket || null);
  const [steps, setSteps] = useState<TicketStep[]>([]);
  const [loading, setLoading] = useState(false);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Modal Upload bằng chứng
  const [evidenceStep, setEvidenceStep] = useState<TicketStep | null>(null);
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [evidencePreviews, setEvidencePreviews] = useState<string[]>([]);
  const [resolutionNote, setResolutionNote] = useState('');
  const [uploading, setUploading] = useState(false);

  // Modal xem ảnh phóng to
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState<number>(0);

  // Chỉnh sửa hạn chót (PUT /api/v1/manager/tickets/steps/{stepId}/deadline)
  const [editingStepDeadline, setEditingStepDeadline] = useState<{
    stepId: string;
    altStepId?: string;
    stepName?: string;
    currentDeadline?: string | null;
    deadline: string;
  } | null>(null);
  const [savingDeadline, setSavingDeadline] = useState(false);

  // Modal nhập ghi chú khi yêu cầu làm lại bước ở trạng thái RESOLVED
  const [redoStepModal, setRedoStepModal] = useState<{
    stepId: string;
    stepName: string;
    assigneeName?: string;
  } | null>(null);
  const [redoNote, setRedoNote] = useState('');
  const [submittingRedo, setSubmittingRedo] = useState(false);

  // V50 & V51 states
  const [additionalStepModal, setAdditionalStepModal] = useState<{
    mode: 'create' | 'edit';
    step?: TicketStep | null;
  } | null>(null);
  const [stepSubmissionsMap, setStepSubmissionsMap] = useState<
    Record<string, StepAcceptanceSubmissionItem[]>
  >({});
  const [acceptanceReports, setAcceptanceReports] = useState<TicketAcceptanceReportItem[]>([]);

  // Tải chi tiết Ticket và các bước từ Backend
  async function loadData() {
    if (!actualTicketId) return;
    setLoading(true);
    try {
      const [ticketRes, stepsRes] = await Promise.allSettled([
        getTicketById(actualTicketId),
        getTicketSteps(actualTicketId),
      ]);

      const ticketErr = ticketRes.status === 'rejected' ? (ticketRes.reason as any) : null;
      const stepsErr = stepsRes.status === 'rejected' ? (stepsRes.reason as any) : null;
      if (ticketErr?.status === 403 || stepsErr?.status === 403) {
        const msg =
          ticketErr?.message ||
          stepsErr?.message ||
          'Bạn không có quyền truy cập hoặc thao tác hồ sơ thuộc cấp quản lý khác phạm vi tài khoản của bạn.';
        setAccessDeniedMessage(msg);
        return;
      }

      setAccessDeniedMessage(null);

      if (ticketRes.status === 'fulfilled' && ticketRes.value) {
        setTicket((prev: any) => ({ ...prev, ...ticketRes.value }));
      }

      // Ưu tiên danh sách bước từ stepsRes nếu có, hoặc từ ticketRes.steps
      const loadedSteps =
        stepsRes.status === 'fulfilled' && Array.isArray(stepsRes.value) && stepsRes.value.length > 0
          ? stepsRes.value
          : ticketRes.status === 'fulfilled' && Array.isArray((ticketRes.value as any)?.steps) && (ticketRes.value as any).steps.length > 0
          ? (ticketRes.value as any).steps
          : null;

      if (loadedSteps) {
        setSteps(loadedSteps);
      }
    } catch (err) {
      console.warn('Lỗi khi tải dữ liệu chi tiết vé:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialTicket) {
      setTicket(initialTicket);
      const initSteps = (initialTicket as any).steps;
      if (initSteps && Array.isArray(initSteps) && initSteps.length > 0) {
        setSteps(initSteps);
      }
    }
    loadData();
  }, [actualTicketId]);

  useEffect(() => {
    if (!actualTicketId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification((item) => {
      if (item.ticketId && item.ticketId !== actualTicketId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadData();
      }, 800);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [actualTicketId]);

  // Xử lý chọn file ảnh bằng chứng
  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setEvidenceFiles((prev) => [...prev, ...files]);

    const newPreviews = files.map((file) => URL.createObjectURL(file));
    setEvidencePreviews((prev) => [...prev, ...newPreviews]);
  }

  function removeFile(index: number) {
    setEvidenceFiles((prev) => prev.filter((_, i) => i !== index));
    setEvidencePreviews((prev) => {
      URL.revokeObjectURL(prev[index]);
      return prev.filter((_, i) => i !== index);
    });
  }

  // Upload bằng chứng (POST /api/v1/ticket-steps/{stepId}/evidences?resolutionNote=...)
  async function handleSubmitEvidence() {
    const stepId = evidenceStep?.id || (evidenceStep as any)?.ticketStepId;
    if (!stepId) {
      setFeedback({ type: 'error', message: 'Không tìm thấy ID của bước xử lý để gửi bằng chứng.' });
      return;
    }
    if (evidenceFiles.length === 0) {
      setFeedback({ type: 'error', message: 'Vui lòng chọn ít nhất 1 ảnh bằng chứng xử lý.' });
      return;
    }

    setUploading(true);
    setFeedback(null);
    try {
      await uploadStepEvidence(stepId, evidenceFiles, resolutionNote.trim());
      setFeedback({
        type: 'success',
        message: `Đã tải lên ${evidenceFiles.length} ảnh bằng chứng thành công! Bạn có thể chuyển đổi trạng thái bước sang "Đã giải quyết" khi đã hoàn tất.`,
      });

      // Dọn dẹp form
      setEvidenceStep(null);
      setEvidenceFiles([]);
      evidencePreviews.forEach((url) => URL.revokeObjectURL(url));
      setEvidencePreviews([]);
      setResolutionNote('');

      // Reload dữ liệu mới nhất
      await loadData();
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Tải lên minh chứng thất bại. Vui lòng thử lại.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setUploading(false);
    }
  }

  // Cập nhật trạng thái bước (PUT /api/v1/manager/tickets/steps/{stepId}/status?status=COMPLETED|IN_PROGRESS&note=...)
  async function handleUpdateStatus(
    stepInstanceId: string,
    newStatus: string,
    note?: string
  ): Promise<boolean> {
    if (!stepInstanceId) {
      setFeedback({ type: 'error', message: 'Không tìm thấy mã bước xử lý.' });
      return false;
    }
    if (newStatus === 'IN_PROGRESS' && (!note || !note.trim())) {
      setFeedback({
        type: 'error',
        message: 'Vui lòng nhập ghi chú lý do yêu cầu cán bộ làm lại bước này.',
      });
      return false;
    }
    try {
      await updateTicketStepStatus(stepInstanceId, newStatus, note);
      setFeedback({
        type: 'success',
        message:
          newStatus === 'COMPLETED'
            ? 'Đã phê duyệt bước xử lý thành "Hoàn thành".'
            : newStatus === 'IN_PROGRESS'
            ? 'Đã chuyển bước xử lý về "Đang xử lý" và gửi ghi chú yêu cầu làm lại cho cán bộ.'
            : `Đã cập nhật trạng thái bước sang ${newStatus}.`,
      });

      // Cập nhật local state phản hồi tức thì (V50: khi 100% step COMPLETED, giữ ticket ở RESOLVED chờ Nghiệm thu Tầng 2)
      setSteps((prev) => {
        const next = prev.map((s) => {
          const sId = s.id || (s as any).ticketStepId;
          return sId === stepInstanceId ? { ...s, status: newStatus } : s;
        });
        const allCompleted = next.length > 0 && next.every((s) => s.status === 'COMPLETED');
        if (allCompleted) {
          setTicket((t: any) => (t ? { ...t, status: 'RESOLVED' } : t));
        }
        return next;
      });

      await loadData();
      return true;
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Không thể cập nhật trạng thái bước.';
      setFeedback({ type: 'error', message: msg });
      return false;
    }
  }

  async function handleConfirmRedoStep() {
    if (!redoStepModal) return;
    const cleanNote = redoNote.trim();
    if (!cleanNote) {
      setFeedback({
        type: 'error',
        message: 'Vui lòng nhập ghi chú lý do yêu cầu làm lại.',
      });
      return;
    }
    setSubmittingRedo(true);
    try {
      const ok = await handleUpdateStatus(redoStepModal.stepId, 'IN_PROGRESS', cleanNote);
      if (ok) {
        setRedoStepModal(null);
        setRedoNote('');
      }
    } finally {
      setSubmittingRedo(false);
    }
  }

  // Cập nhật hạn chót cho bước (PUT /api/v1/manager/tickets/steps/{stepId}/deadline)
  // Chỉ thực hiện khi vé đang ở trạng thái là Đang xử lý (IN_PROGRESS)
  async function handleUpdateStepDeadline(stepId: string, deadlineStr: string, altStepId?: string) {
    if (!stepId) return;
    if (!deadlineStr || !deadlineStr.trim()) {
      setFeedback({
        type: 'error',
        message: 'Vui lòng chọn ngày và giờ thời hạn xử lý cho bước.',
      });
      return;
    }
    const parsedDate = parseVnDateTimeLocal(deadlineStr);
    if (!parsedDate || parsedDate.getTime() <= Date.now()) {
      setFeedback({
        type: 'error',
        message: 'Thời hạn xử lý mới phải lớn hơn thời điểm hiện tại.',
      });
      return;
    }
    if (ticket?.status !== 'IN_PROGRESS') {
      setFeedback({
        type: 'error',
        message: 'Chỉ có thể điều chỉnh thời hạn xử lý của bước khi hồ sơ đang ở trạng thái Đang xử lý.',
      });
      return;
    }
    setSavingDeadline(true);
    setFeedback(null);
    try {
      const utcFormatted = vnDateTimeLocalToBackendUtc(deadlineStr);
      if (!utcFormatted) {
        setFeedback({
          type: 'error',
          message: 'Định dạng thời hạn xử lý không hợp lệ.',
        });
        return;
      }
      await updateStepDeadline(stepId, { deadline: utcFormatted }, altStepId);
      setEditingStepDeadline(null);
      setFeedback({ type: 'success', message: 'Đã cập nhật thời hạn xử lý của bước thành công.' });

      // Cập nhật local state phản hồi tức thì (chuỗi UTC khớp định dạng BE trả về)
      setSteps((prev) =>
        prev.map((s) => {
          const sId = s.id || s.stepId || (s as any).ticketStepId;
          const match =
            sId === stepId ||
            s.id === stepId ||
            s.stepId === stepId ||
            (altStepId && (s.id === altStepId || s.stepId === altStepId));
          return match ? { ...s, deadline: utcFormatted } : s;
        })
      );
      await loadData();
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Không thể cập nhật hạn chót của bước.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSavingDeadline(false);
    }
  }

  const cat = getCat(ticket?.categoryId);
  const dept = getDept(ticket?.departmentId);
  const si = statusInfo(ticket?.status || 'PENDING');
  const sv = sevInfo(ticket?.severity || 'LOW');
  const pi = priorityInfo(ticket?.priority || ticket?.subCategories?.[0]?.priority);

  if (accessDeniedMessage) {
    return (
      <div className={PAGE_CONTAINER}>
        <PageHeader
          leading={<PageBackButton onClick={onBack} label="Quay lại" />}
          title="Không có quyền truy cập hồ sơ"
          badges={
            <span className="font-mono-cf px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
              403 Forbidden
            </span>
          }
          subtitle="Hồ sơ nằm ngoài phạm vi cấp quản lý được phân quyền cho tài khoản này"
        />
        <div className="bg-white border border-red-200 rounded-2xl p-6 sm:p-8 max-w-2xl shadow-xs space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center flex-shrink-0">
              <AlertTriangleIcon className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-[15px] font-bold text-slate-900">
                Hồ sơ thuộc cấp quản lý hoặc phân vùng ngoài phạm vi tài khoản của bạn
              </h3>
              <p className="text-[13px] text-slate-600 leading-relaxed">
                {accessDeniedMessage}
              </p>
              <p className="text-[12px] text-slate-500">
                {currentUser.managementLevel === 'CITY'
                  ? 'Tài khoản Manager Cấp Thành phố chỉ được phép xem và điều hành các hồ sơ Cấp Thành phố thuộc địa bàn / phân vùng được giao.'
                  : currentUser.managementLevel === 'WARD'
                  ? 'Tài khoản Manager Cấp Phường / Xã chỉ được phép xem và điều hành các hồ sơ Cấp Phường / Xã và Đơn vị bên thứ 3 thuộc phân vùng được giao.'
                  : 'Vui lòng quay lại danh sách hồ sơ thuộc phạm vi phân quyền của bạn.'}
              </p>
            </div>
          </div>
          <div className="pt-2 flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              ← Quay lại danh sách hồ sơ
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={PAGE_CONTAINER}>
      {/* Thanh Điều hướng & Thao tác Đầu trang */}
      <PageHeader
        leading={<PageBackButton onClick={onBack} label="Quay lại" />}
        title="Chi tiết hồ sơ"
        badges={
          <>
            <span className="font-mono-cf px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              #{actualTicketId ? actualTicketId.slice(0, 8) : '—'}
            </span>
            {ticket?.managementLevel && (
              <DeptLevelBadge level={ticket.managementLevel} />
            )}
            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${si.cls}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${si.dot}`} />
              {si.label}
            </span>
            {ticket?.isLifeThreatening &&
              !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(
                (ticket?.status || '').toUpperCase()
              ) && <SosBadge />}
          </>
        }
        subtitle={
          <span className="inline-flex items-center gap-1 truncate max-w-xl">
            <MapPinIcon className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" /> {ticket?.address || 'Chưa xác định địa chỉ hiện trường'}
          </span>
        }
        actions={
          <button
            onClick={loadData}
            disabled={loading}
            className="px-3 py-1.5 text-[12px] font-semibold text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            title="Làm mới dữ liệu"
          >
            <svg className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-gray-500'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
            {loading ? 'Đang tải...' : 'Làm mới'}
          </button>
        }
      />

      {/* Cảnh báo nổi bật khi hồ sơ đang ở trạng thái SOS khẩn cấp */}
      {ticket?.isLifeThreatening &&
        !['COMPLETED', 'CANCELLED', 'REJECTED'].includes((ticket?.status || '').toUpperCase()) && (
          <div className="rounded-2xl border-2 border-red-300 bg-gradient-to-r from-red-50 via-red-50/90 to-white px-5 py-3.5 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center flex-shrink-0 shadow-xs">
                <AlertTriangleIcon className="w-4 h-4 text-white" />
              </div>
              <div>
                <p className="text-[13px] font-bold text-red-950">
                  Hồ sơ sự cố khẩn cấp (SOS) — Đe dọa an toàn / tính mạng
                </p>
                <p className="text-[12px] text-red-800 mt-0.5">
                  Vui lòng ưu tiên đôn đốc cán bộ kỹ thuật xử lý hiện trường và thẩm định nghiệm thu sớm nhất.
                </p>
              </div>
            </div>
            <SosBadge size="md" />
          </div>
        )}

      {/* Thông báo Feedback */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-[12px] flex items-center justify-between shadow-xs ${
            feedback.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span className="font-semibold">{feedback.message}</span>
          <button onClick={() => setFeedback(null)} className="cursor-pointer font-bold ml-2">
            ✕
          </button>
        </div>
      )}

      {/* Bố cục 2 Cột Chuyên Nghiệp */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* CỘT TRÁI (5/12): THÔNG TIN PHẢN ÁNH TỪ NGƯỜI DÂN */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h3 className={SECTION_TITLE}>
                Thông tin hiện trường
              </h3>
              <span className="font-mono-cf text-[11px] text-gray-400">
                {formatVnDateTime(ticket?.createdAt)}
              </span>
            </div>

            {/* Ảnh hiện trường ban đầu */}
            {(() => {
              const ticketImages = extractTicketImages(ticket);
              const activeImg = ticketImages[selectedImageIdx] || ticketImages[0] || '';
              if (!activeImg) {
                return (
                  <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-gray-400 text-xs bg-gray-50/50">
                    Không có ảnh chụp hiện trường
                  </div>
                );
              }
              return (
                <div className="space-y-2">
                  <div
                    onClick={() => setZoomImageUrl(activeImg)}
                    className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-100 aspect-video group cursor-pointer shadow-2xs"
                  >
                    <img
                      src={activeImg}
                      alt="Hiện trường"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                      <span className="inline-flex items-center gap-1"><ZoomInIcon className="w-3.5 h-3.5 text-white" /> Bấm để phóng to</span>
                    </div>
                    <span className="absolute top-2.5 right-2.5 bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                      {Math.min(selectedImageIdx + 1, ticketImages.length)}/{ticketImages.length} tệp
                    </span>
                  </div>

                  {ticketImages.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                      {ticketImages.map((imgUrl, idx) => (
                        <button
                          key={`${imgUrl}-${idx}`}
                          type="button"
                          onClick={() => setSelectedImageIdx(idx)}
                          className={`relative w-14 h-14 rounded-lg overflow-hidden border-2 flex-shrink-0 transition-all cursor-pointer ${
                            idx === selectedImageIdx
                              ? 'border-orange-500 ring-2 ring-orange-500/25 scale-[1.02]'
                              : 'border-gray-200 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={imgUrl} alt={`Hiện trường ${idx + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Nội dung phản ánh */}
            <div>
              <span className="text-[11px] font-bold text-gray-400 block mb-1">Mô tả sự cố:</span>
              <p className="text-[12px] text-gray-800 leading-relaxed bg-gray-50/70 border border-gray-200 rounded-xl p-3 font-medium">
                {ticket?.description || 'Không có mô tả chi tiết'}
              </p>
            </div>

            {/* Địa chỉ */}
            <div>
              <span className="text-[11px] font-bold text-gray-400 block mb-1">Địa điểm:</span>
              <div className="flex items-start gap-2 text-[12px] text-gray-700 bg-gray-50/70 border border-gray-200 rounded-xl p-3">
                <MapPinIcon className="w-4 h-4 text-orange-500 flex-shrink-0 mt-0.5" />
                <span className="font-medium">{ticket?.address || '—'}</span>
              </div>
            </div>

            {/* Phân loại & Độ ưu tiên */}
            <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                    Danh mục
                  </span>
                  {(() => {
                    const displayName = ticket?.categoryName || cat?.name;
                    if (displayName && displayName !== 'Chưa phân loại') {
                      return (
                        <span className="text-[12px] font-bold text-slate-800 truncate">
                          • {displayName}
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                    Độ ưu tiên:
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${pi.cls}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${pi.dot}`} />
                    {pi.label}
                  </span>
                </div>
              </div>

              {(() => {
                const subs: string[] = [];
                if (Array.isArray(ticket?.subCategories)) {
                  ticket.subCategories.forEach((sc: any) => {
                    const n = sc.name || sc.subCategoryName;
                    if (n && !subs.includes(n)) subs.push(n);
                  });
                }
                if (Array.isArray((ticket as any)?.subCategoryNames)) {
                  (ticket as any).subCategoryNames.forEach((n: string) => {
                    if (n && !subs.includes(n)) subs.push(n);
                  });
                }
                if (subs.length === 0 && ticket?.subCategoryName) {
                  subs.push(ticket.subCategoryName);
                }
                if (subs.length === 0) return null;
                return (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {subs.map((n, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2.5 py-0.5 rounded-full"
                      >
                        <TagIcon className="w-3 h-3 text-orange-500 flex-shrink-0" />
                        <span>{n}</span>
                      </span>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* Thông tin Người phản ánh (Manager luôn xem được thông tin kể cả khi người dân bật ẩn danh) */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-gray-500 ">
                  Người phản ánh
                </span>
                {ticket?.isAnonymous ? (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">
                    Báo cáo ẩn danh (Chỉ Quản lý điều phối xem)
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
                    Công khai
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-gray-500">Họ và tên:</span>
                <span className="font-bold text-gray-900">
                  {ticket?.creatorFullName ||
                    ticket?.reporterName ||
                    (ticket as any)?.creator?.fullName ||
                    'Cư dân CityFix'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Số điện thoại:</span>
                <span className="font-mono-cf font-semibold text-gray-800">
                  {ticket?.creatorPhoneNumber ||
                    ticket?.reporterPhone ||
                    (ticket as any)?.creator?.phoneNumber ||
                    '—'}
                </span>
              </div>
            </div>

            {/* Ý kiến chỉ đạo của Quản lý */}
            {ticket?.reviewNote && (
              <div className="p-3 bg-orange-50/70 border border-orange-200 rounded-xl text-xs text-slate-800">
                <span className="font-bold text-orange-800 block mb-0.5">Ý kiến chỉ đạo điều phối:</span>
                <p className="italic">{ticket.reviewNote}</p>
              </div>
            )}
          </div>
        </div>

        {/* CỘT PHẢI (7/12): TIẾN ĐỘ CÁC BƯỚC XỬ LÝ & BẰNG CHỨNG NGHIỆM THU */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4 shadow-xs">
            {(() => {
              const ticketStatusUpper = String(ticket?.status || '').toUpperCase();
              const hasUnlockedTier2 = acceptanceReports.some(
                (r) =>
                  !r.isLocked &&
                  r.status !== 'COMPLETED' &&
                  r.status !== 'SUPERSEDED' &&
                  r.status !== 'DISPUTED'
              );
              const canAddStep =
                currentUser.role === 'MANAGER' &&
                !['INITIATED', 'COMPLETED', 'REJECTED', 'CANCELLED'].includes(ticketStatusUpper) &&
                !(ticketStatusUpper === 'RESOLVED' && hasUnlockedTier2);

              return (
                <div className="flex items-center justify-between pb-3 border-b border-gray-100 flex-wrap gap-2">
                  <div>
                    <h3 className={SECTION_TITLE}>
                      Quy trình xử lý & nghiệm thu ({steps.length} bước)
                    </h3>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Theo dõi tiến độ, duyệt PDF Nghiệm thu Tầng 1 và bổ sung bước phát sinh thực tế
                    </p>
                  </div>
                  {currentUser.role === 'MANAGER' &&
                    !['INITIATED', 'COMPLETED', 'REJECTED', 'CANCELLED'].includes(ticketStatusUpper) && (
                      <button
                        type="button"
                        disabled={!canAddStep}
                        onClick={() => setAdditionalStepModal({ mode: 'create', step: null })}
                        title={
                          canAddStep
                            ? 'Thêm bước xử lý bổ sung vào quy trình DAG (V51)'
                            : 'Đang có Biên bản nghiệm thu tổng (Tầng 2) chưa khóa, không thể thêm bước bổ sung'
                        }
                        className="h-8 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[11.5px] font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        + Thêm bước bổ sung
                      </button>
                    )}
                </div>
              );
            })()}

            {/* Sơ đồ đồ thị phụ thuộc DAG thực tế theo dependsOnStepIds */}
            {steps.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] flex-wrap gap-1">
                  <span className="font-extrabold text-slate-700 flex items-center gap-1.5">
                    Tiến độ quy trình & Thứ tự phụ thuộc
                  </span>
                  <div className="flex items-center gap-2.5 text-[10px] flex-wrap">
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      {steps.filter((s) => ['COMPLETED', 'RESOLVED'].includes((s.status || '').toUpperCase())).length} hoàn thành
                    </span>
                    <span className="inline-flex items-center gap-1 text-orange-700 font-bold">
                      <span className="w-2 h-2 rounded-full bg-orange-500" />
                      {steps.filter((s) => !['COMPLETED', 'RESOLVED'].includes((s.status || '').toUpperCase()) && checkStepReadiness(s, steps).canDoNow).length} bước làm được ngay
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-600 font-bold">
                      <span className="w-2 h-2 rounded-full bg-slate-400" />
                      {steps.filter((s) => !['COMPLETED', 'RESOLVED'].includes((s.status || '').toUpperCase()) && !checkStepReadiness(s, steps).canDoNow).length} bước đang chờ
                    </span>
                  </div>
                </div>

                <WorkflowDagGraph steps={steps} />
              </div>
            )}

            {/* Danh sách các bước */}
            {steps.length === 0 ? (
              <div className="py-12 text-center bg-gray-50 border border-dashed border-gray-300 rounded-xl text-gray-400 text-xs space-y-1">
                <p className="font-bold text-gray-600">Hồ sơ chưa có bước xử lý nào được thiết lập</p>
                <p className="text-[11px] text-gray-400">
                  Các bước sẽ được khởi tạo khi Quản lý điều phối thực hiện phê duyệt tại trang Điều phối & duyệt hồ sơ.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Banner trạng thái IN_PROGRESS cho Quản lý điều chỉnh deadline */}
                {ticket?.status === 'IN_PROGRESS' ? (
                  <div className="p-3 bg-orange-50/70 border border-orange-200 rounded-xl text-xs text-slate-800 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="flex items-center gap-2">
                      <span className="text-base flex-shrink-0"><ClockIcon className="w-4 h-4 text-orange-600" /></span>
                      <p>
                        <span className="font-bold text-orange-800">Hồ sơ đang xử lý:</span> Quản lý điều phối có quyền gia hạn và điều chỉnh hạn chót cho từng bước xử lý theo tiến độ thực tế.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-[11px] text-gray-500 flex items-center gap-2">
                    <InfoIcon className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                    <span>
                      Hạn chót bước chỉ được phép điều chỉnh khi hồ sơ ở trạng thái <strong className="text-gray-700">Đang xử lý</strong>.
                    </span>
                  </div>
                )}
                {steps.map((st, idx) => {
                  // Theo Backend: API PUT /api/v1/manager/tickets/steps/{stepId}/status dùng st.id của bước trong ticket, fallback ticketStepId hoặc stepId
                  const stepInstanceId = st.id || (st as any).ticketStepId || (st as any).stepInstanceId || st.stepId || '';
                  const stepStatusUpper = (st.status || '').toUpperCase();
                  const isCompleted = stepStatusUpper === 'COMPLETED';
                  const isResolved = stepStatusUpper === 'RESOLVED';
                  const isInProgress = stepStatusUpper === 'IN_PROGRESS';
                  // V50: Chỉ coi hồ sơ đã đóng khi trạng thái vé là COMPLETED / CANCELLED / REJECTED
                  const isTicketCompleted = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(
                    (ticket?.status || '').toUpperCase()
                  );
                  const rawCreator =
                    st.createdByManager ??
                    st.createdByManagerId ??
                    (st as any).createdByManagerUserId ??
                    null;
                  const creatorManagerId =
                    typeof rawCreator === 'string'
                      ? rawCreator.trim()
                      : rawCreator && typeof rawCreator === 'object'
                      ? String((rawCreator as any).userId || (rawCreator as any).id || '').trim()
                      : '';
                  const isAdditionalStep = Boolean(creatorManagerId);
                  const stepSubs = stepSubmissionsMap[stepInstanceId] || [];
                  const hasApprovedPdf = stepSubs.some((s) => s.status === 'APPROVED');
                  const canEditAdditionalStep =
                    currentUser.role === 'MANAGER' &&
                    isAdditionalStep &&
                    (!currentUser.userId || creatorManagerId === currentUser.userId) &&
                    !isTicketCompleted &&
                    !['RESOLVED', 'COMPLETED', 'CANCELLED'].includes(stepStatusUpper) &&
                    !hasApprovedPdf;
                  const evidences = st.evidences || [];
                  const readiness = checkStepReadiness(st, steps);
                  const runtimeSubSteps: TicketStepSubStepItem[] = Array.isArray(st.subSteps)
                    ? st.subSteps
                        .map((sub: any, sIdx: number) => normalizeTicketStepSubStep(sub, sIdx))
                        .sort((a, b) => a.orderIndex - b.orderIndex)
                    : [];
                  const totalSubSteps =
                    runtimeSubSteps.length > 0
                      ? runtimeSubSteps.length
                      : Number(st.totalSubSteps ?? 0);
                  const completedSubSteps =
                    runtimeSubSteps.length > 0
                      ? runtimeSubSteps.filter((x) => x.completed).length
                      : Number(st.completedSubSteps ?? 0);
                  const hasIncompleteSubSteps =
                    totalSubSteps > 0 && completedSubSteps < totalSubSteps;

                  return (
                    <div
                      key={stepInstanceId || st.stepId || `step-${idx}`}
                      className={`border rounded-2xl p-4 transition-all shadow-2xs space-y-3 ${
                        isCompleted
                          ? 'bg-slate-50/90 border-slate-200'
                          : isResolved
                          ? 'bg-orange-50/60 border-orange-300 ring-1 ring-orange-200/70'
                          : isInProgress
                          ? 'bg-orange-50/30 border-orange-200'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      {/* Tiêu đề bước */}
                      <div className="flex items-center justify-between flex-wrap gap-2 pb-2.5 border-b border-gray-200/60">
                        <div className="flex items-start gap-2.5 flex-1 min-w-[240px]">
                          <span
                            className={`w-6 h-6 rounded-full font-mono text-[11px] font-bold flex items-center justify-center shadow-xs text-white flex-shrink-0 mt-0.5 ${
                              isCompleted
                                ? 'bg-slate-800'
                                : isResolved
                                ? 'bg-orange-500'
                                : isInProgress
                                ? 'bg-orange-600'
                                : 'bg-slate-400'
                            }`}
                          >
                            {isCompleted ? '✓' : (st.orderIndex || idx + 1)}
                          </span>
                          <div className="flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-[13px] font-extrabold text-gray-900">
                                {st.stepName || (st as any).name || (st as any).title || (st as any).stepTitle || (st as any).step?.stepName || (st as any).step?.name || st.notes || `Bước ${idx + 1}`}
                              </h4>
                              {isAdditionalStep && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  Bước bổ sung
                                </span>
                              )}
                              {isCompleted ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-300 inline-flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Đã hoàn thành (Duyệt xong)</span>
                                </span>
                              ) : isResolved ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-orange-100 text-orange-800 border border-orange-300 inline-flex items-center gap-1">
                                  <span className="inline-flex items-center gap-1"><ClockIcon className="w-3 h-3 text-orange-700" /> Đã giải quyết (Chờ duyệt)</span>
                                </span>
                              ) : isInProgress ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200">
                                  Đang xử lý
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                                  Chờ xử lý
                                </span>
                              )}
                              {Boolean(st.isPDF) && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  <FilePdfIcon className="w-3 h-3 text-indigo-600" />
                                  <span>Bắt buộc PDF</span>
                                </span>
                              )}
                              {Boolean(st.isImage) && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                  <ImageIcon className="w-3 h-3 text-amber-600" />
                                  <span>Bắt buộc Ảnh</span>
                                </span>
                              )}
                            </div>

                            {/* Người giải quyết & Khả năng làm ngay tức thì / Chờ bước phụ thuộc */}
                            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-white border border-gray-200 text-[11px] shadow-2xs">
                                <span className="text-gray-500 font-medium">Cán bộ kỹ thuật:</span>
                                <span className="font-extrabold text-gray-900">
                                  {readiness.assigneeName}
                                </span>
                              </div>

                              {/* V52: Huy hiệu hàng chờ Priority FIFO khi bước ASSIGNED có queuedAt / queuePosition */}
                              {String(st.status || '').toUpperCase() === 'ASSIGNED' &&
                                (st.queuedAt || st.queuePosition != null) && (
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold shadow-2xs"
                                    title={`Vào hàng chờ lúc ${formatVnDateTime(st.queuedAt)}. Thời gian SLA chỉ bắt đầu tính khi cán bộ chuyển sang Đang xử lý.`}
                                  >
                                    <span>⏳ Hàng chờ{st.queuePosition != null ? ` #${st.queuePosition}` : ''}</span>
                                    <span className="font-normal opacity-80">· SLA tính khi bắt đầu</span>
                                  </span>
                                )}

                              {/* Huy hiệu: Có thể làm ngay tức thì hay Phải chờ */}
                              {!isCompleted && !isResolved && (
                                readiness.canDoNow ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-orange-50 text-orange-800 border border-orange-200 text-[10px] font-bold shadow-2xs">
                                    <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-orange-500" /> Có thể làm ngay tức thì</span>
                                    <span className="font-normal opacity-85">
                                      ({readiness.hasDependencies ? 'Các bước tiền đề đã xong' : 'Bước độc lập'})
                                    </span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold shadow-2xs">
                                    <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> Phải chờ bước phụ thuộc</span>
                                    <span className="font-normal opacity-85">
                                      ({readiness.pendingDependencies.length} bước chưa xong)
                                    </span>
                                  </span>
                                )
                              )}
                            </div>

                            {/* Chi tiết các bước phụ thuộc cần chờ */}
                            {!isCompleted && !isResolved && !readiness.canDoNow && readiness.pendingDependencies.length > 0 && (
                              <div className="mt-2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-700 flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-800 flex items-center gap-1">
                                  <span className="inline-flex items-center gap-1"><ClockIcon className="w-3 h-3 text-slate-500 flex-shrink-0" /> Phải chờ hoàn tất bước:</span>
                                </span>
                                {readiness.pendingDependencies.map((pd, pidx) => (
                                  <span
                                    key={pd.id || pidx}
                                    className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-800 text-[10px] font-semibold shadow-2xs inline-flex items-center gap-1"
                                  >
                                    <span>{pd.name}</span>
                                    <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 text-slate-600 font-normal">
                                      {pd.status === 'IN_PROGRESS' ? 'Đang xử lý' : 'Chưa xử lý'}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* V51: Nút Sửa bước bổ sung của chính Manager tạo */}
                        {canEditAdditionalStep && (
                          <button
                            type="button"
                            onClick={() => setAdditionalStepModal({ mode: 'edit', step: st })}
                            className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
                            title="Chỉnh sửa bước bổ sung do bạn tạo (V51)"
                          >
                            ✎ Sửa bước
                          </button>
                        )}

                        {/* Thao tác Phê duyệt / Làm lại: chỉ hiển thị khi bước đang ở trạng thái RESOLVED */}
                        {!isTicketCompleted && isResolved && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(stepInstanceId, 'COMPLETED')}
                              disabled={!stepInstanceId || loading || hasIncompleteSubSteps}
                              className="px-3 py-1.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-[11px] rounded-lg shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                              title={
                                hasIncompleteSubSteps
                                  ? `Còn ${totalSubSteps - completedSubSteps}/${totalSubSteps} mục checklist chưa hoàn thành`
                                  : 'Bấm để phê duyệt hoàn thành bước này'
                              }
                            >
                              <CheckIcon className="w-3.5 h-3.5 text-white" /> Duyệt hoàn thành
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const stepTitle =
                                  st.stepName ||
                                  (st as any).name ||
                                  (st as any).title ||
                                  (st as any).stepTitle ||
                                  (st as any).step?.stepName ||
                                  (st as any).step?.name ||
                                  `Bước ${idx + 1}`;
                                setRedoNote('');
                                setRedoStepModal({
                                  stepId: stepInstanceId,
                                  stepName: stepTitle,
                                  assigneeName: readiness.assigneeName,
                                });
                              }}
                              disabled={!stepInstanceId || loading}
                              className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold text-[11px] rounded-lg transition-all cursor-pointer active:scale-95 disabled:opacity-50 flex items-center gap-1 shadow-2xs"
                              title="Yêu cầu cán bộ làm lại bước này (nhập ghi chú)"
                            >
                              <span>↩</span> Làm lại
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Chi tiết Hạn chót & Ghi chú của bước */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-gray-600">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-gray-400 font-semibold">Hạn chót:</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono-cf font-semibold text-gray-800">
                              {st.deadline ? formatVnDateTime(st.deadline) : 'Chưa có hạn chót'}
                            </span>
                            {currentUser.role === 'MANAGER' && !isTicketCompleted && !isCompleted && ticket?.status === 'IN_PROGRESS' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const stepName =
                                    st.stepName || (st as any).name || (st as any).title || (st as any).stepTitle || `Bước ${idx + 1}`;
                                  const initialVal = st.deadline
                                    ? toVnDateTimeLocalInput(st.deadline)
                                    : toVnDateTimeLocalInput(Date.now() + 24 * 3600 * 1000);
                                  setEditingStepDeadline({
                                    stepId: stepInstanceId,
                                    altStepId: st.stepId && st.stepId !== stepInstanceId ? st.stepId : st.id,
                                    stepName,
                                    currentDeadline: st.deadline || null,
                                    deadline: initialVal,
                                  });
                                }}
                                className="text-[10px] font-bold text-orange-700 hover:text-orange-800 hover:bg-orange-100 cursor-pointer bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs transition-colors"
                                title="Gia hạn hoặc cập nhật hạn chót cho bước xử lý này"
                              >
                                <ClockIcon className="w-3 h-3 text-orange-600" />
                                <span>Đổi hạn</span>
                              </button>
                            )}
                          </div>
                        </div>
                        {st.notes && (
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="text-gray-400">Nhiệm vụ:</span>
                            <span className="font-medium text-gray-700 truncate">{st.notes}</span>
                          </div>
                        )}
                      </div>

                      {/* Giai đoạn 4 (V49): Tiến độ Checklist thực thi (chỉ xem cho Manager) */}
                      {runtimeSubSteps.length > 0 && (
                        <div
                          className={`rounded-xl border px-3 py-2.5 space-y-1.5 ${
                            !hasIncompleteSubSteps
                              ? 'bg-emerald-50/60 border-emerald-200/80'
                              : 'bg-sky-50/70 border-sky-200/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span
                              className={`text-[11px] font-bold ${
                                !hasIncompleteSubSteps ? 'text-emerald-900' : 'text-sky-900'
                              }`}
                            >
                              Checklist thực thi hiện trường
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                !hasIncompleteSubSteps
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                  : 'bg-white text-amber-800 border-amber-200'
                              }`}
                            >
                              {completedSubSteps}/{totalSubSteps} hoàn thành
                            </span>
                          </div>
                          <div className="space-y-1">
                            {runtimeSubSteps.map((sub, subIdx) => (
                              <div
                                key={sub.id || subIdx}
                                className="flex items-start gap-2 text-[11.5px] bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200/70"
                              >
                                <span
                                  className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center flex-shrink-0 text-[10px] font-bold ${
                                    sub.completed
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-100 text-slate-400 border border-slate-200'
                                  }`}
                                >
                                  {sub.completed ? '✓' : sub.orderIndex || subIdx + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <span
                                    className={`font-semibold ${
                                      sub.completed ? 'text-slate-700' : 'text-slate-800'
                                    }`}
                                  >
                                    {sub.title}
                                  </span>
                                  {sub.description ? (
                                    <span className="text-slate-500"> — {sub.description}</span>
                                  ) : null}
                                  {sub.completed && (sub.completedAt || sub.completedByName) && (
                                    <p className="text-[10px] text-emerald-700 mt-0.5">
                                      Hoàn thành
                                      {sub.completedAt ? ` lúc ${formatVnDateTime(sub.completedAt)}` : ''}
                                      {sub.completedByName ? ` · ${sub.completedByName}` : ''}
                                    </p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* V50/V55: KHU VỰC NGHIỆM THU TẦNG 1 (PDF BƯỚC) */}
                      {stepInstanceId && (
                        <StepAcceptancePanel
                          stepId={stepInstanceId}
                          stepName={
                            st.stepName ||
                            (st as any).name ||
                            (st as any).title ||
                            `Bước ${idx + 1}`
                          }
                          stepStatus={st.status}
                          role="MANAGER"
                          currentUserId={currentUser.userId}
                          isPdfRequired={Boolean(st.isPDF)}
                          onSubmissionsLoaded={(sid, list) =>
                            setStepSubmissionsMap((prev) => ({ ...prev, [sid]: list }))
                          }
                          onChanged={loadData}
                        />
                      )}

                      {/* KHU VỰC BẰNG CHỨNG (EVIDENCES GALLERY) */}
                      <div className="pt-2 border-t border-gray-200/50 space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11px] font-bold text-gray-500 flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1"><ImageIcon className="w-3.5 h-3.5 text-gray-500" /> Bằng chứng nghiệm thu</span> ({evidences.length} ảnh)
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                Boolean(st.isImage)
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-50 text-slate-500 border-slate-200'
                              }`}
                            >
                              {Boolean(st.isImage) ? 'Bắt buộc' : 'Tùy chọn'}
                            </span>
                          </span>
                        </div>

                        {evidences.length === 0 ? (
                          <p className="text-[11px] italic text-gray-400 bg-white/70 border border-dashed border-gray-200 rounded-xl p-2.5 text-center">
                            Chưa có ảnh bằng chứng nghiệm thu cho bước này.
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                            {evidences.map((ev, evIdx) => (
                              <div
                                key={ev.evidenceId || evIdx}
                                className="group relative rounded-xl overflow-hidden border border-gray-200 bg-white shadow-2xs hover:border-orange-400 transition-all"
                              >
                                <div
                                  onClick={() => setZoomImageUrl(ev.imageUrl)}
                                  className="aspect-video bg-gray-100 overflow-hidden cursor-pointer"
                                >
                                  <img
                                    src={ev.imageUrl}
                                    alt="Bằng chứng"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  />
                                </div>
                                <div className="p-2 space-y-0.5">
                                  {ev.resolutionNote && (
                                    <p className="text-[10px] font-medium text-gray-800 truncate" title={ev.resolutionNote}>
                                      <span className="inline-flex items-center gap-1"><MessageSquareIcon className="w-3 h-3 text-gray-500" /> {ev.resolutionNote}</span>
                                    </p>
                                  )}
                                  <p className="font-mono-cf text-[9px] text-gray-400 truncate">
                                    {ev.staffName || 'Cán bộ kỹ thuật'} · {formatVnDate(ev.createdAt, '')}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* V50: NGHIỆM THU TẦNG 2 — BIÊN BẢN TỔNG HỒ SƠ */}
          {actualTicketId && (
            <TicketAcceptanceReportPanel
              ticketId={actualTicketId}
              ticketStatus={ticket?.status}
              allStepsCompleted={
                steps.length > 0 &&
                steps.every((s) => String(s.status || '').toUpperCase() === 'COMPLETED')
              }
              completedStepsCount={
                steps.filter((s) => String(s.status || '').toUpperCase() === 'COMPLETED').length
              }
              totalStepsCount={steps.length}
              role="MANAGER"
              currentUserId={currentUser.userId}
              onReportsLoaded={setAcceptanceReports}
              onChanged={loadData}
            />
          )}
        </div>
      </div>

      {/* V51: Modal Thêm / Chỉnh sửa Bước xử lý bổ sung */}
      {additionalStepModal && actualTicketId && (
        <AdditionalStepModal
          open={Boolean(additionalStepModal)}
          mode={additionalStepModal.mode}
          ticketId={actualTicketId}
          ticketLatitude={ticket?.latitude ?? null}
          ticketLongitude={ticket?.longitude ?? null}
          isLifeThreatening={Boolean(ticket?.isLifeThreatening)}
          existingSteps={steps}
          editingStep={additionalStepModal.step || null}
          onClose={() => setAdditionalStepModal(null)}
          onSaved={async () => {
            setFeedback({
              type: 'success',
              message:
                additionalStepModal.mode === 'create'
                  ? 'Đã thêm bước xử lý bổ sung thành công! Thời hạn SLA và checklist mẫu đã được khởi tạo tự động.'
                  : 'Đã cập nhật bước xử lý bổ sung thành công!',
            });
            await loadData();
          }}
        />
      )}

      {/* =========================================================================
          MODAL UPLOAD BẰNG CHỨNG XỬ LÝ (POST /api/v1/ticket-steps/{stepId}/evidences)
         ========================================================================= */}
      {evidenceStep && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl border border-gray-200 w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header Modal */}
            <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50/80 flex-shrink-0">
              <div>
                <h3 className="font-display text-[16px] font-bold text-slate-900">
                  Tải lên bằng chứng xử lý
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Bước: <span className="font-semibold text-orange-600">{(evidenceStep as any).stepName || (evidenceStep as any).name || (evidenceStep as any).title || (evidenceStep as any).notes || 'Xử lý'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEvidenceStep(null)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-200 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Nội dung Modal */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Chọn file ảnh */}
              <div>
                <label className="text-[11px] font-bold text-gray-700  block mb-1.5">
                  Hình ảnh kết quả / Bằng chứng nghiệm thu <span className="text-red-500">*</span>
                </label>
                <div className="border-2 border-dashed border-gray-300 hover:border-orange-500 rounded-2xl p-4 text-center bg-gray-50/50 hover:bg-orange-50/20 transition-all cursor-pointer relative">
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={handleFileChange}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                  <div className="space-y-1">
                    <CameraIcon className="w-8 h-8 text-gray-400 mx-auto block" />
                    <p className="text-[12px] font-bold text-gray-700">Bấm để chọn hoặc kéo thả nhiều ảnh vào đây</p>
                    <p className="text-[10px] text-gray-400">Hỗ trợ JPG, PNG, WEBP</p>
                  </div>
                </div>
              </div>

              {/* Danh sách ảnh xem trước */}
              {evidencePreviews.length > 0 && (
                <div>
                  <span className="text-[12px] font-semibold text-slate-600  block mb-1.5">
                    Ảnh đã chọn ({evidencePreviews.length} ảnh):
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {evidencePreviews.map((url, i) => (
                      <div key={i} className="relative rounded-xl overflow-hidden border border-gray-200 aspect-video group">
                        <img src={url} alt={`Preview ${i}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removeFile(i)}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center text-[10px] opacity-90 hover:opacity-100 transition-opacity cursor-pointer shadow-xs"
                          title="Xóa ảnh này"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Ghi chú kết quả xử lý */}
              <div>
                <label className="text-[11px] font-bold text-gray-700  block mb-1.5">
                  Ghi chú kết quả xử lý
                </label>
                <textarea
                  rows={3}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Ví dụ: Đã khắc phục xong ổ gà, dặm vá thảm nhựa và vệ sinh khu vực mặt đường..."
                  className="w-full bg-gray-50 focus:bg-white border border-gray-300 rounded-xl p-3 text-[12px] text-gray-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition-all font-medium"
                />
              </div>

              <div className="p-3 bg-orange-50/70 border border-orange-200 rounded-xl text-[11px] text-slate-800 leading-relaxed">
                <span className="inline-flex items-center gap-1"><InfoIcon className="w-3.5 h-3.5 text-orange-600 flex-shrink-0" /> <strong className="text-orange-800">Lưu ý:</strong></span> Sau khi tải lên minh chứng thành công, hệ thống sẽ tự động cập nhật bước xử lý sang trạng thái <strong>Đã giải quyết (Chờ nghiệm thu)</strong>.
              </div>
            </div>

            {/* Footer Modal */}
            <div className="px-5 py-3.5 border-t border-gray-200 bg-gray-50 flex items-center justify-end gap-2.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => setEvidenceStep(null)}
                className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-[12px] font-bold transition-all cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={uploading || evidenceFiles.length === 0}
                onClick={handleSubmitEvidence}
                className="px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-[12px] transition-all shadow-md shadow-orange-600/25 disabled:opacity-50 cursor-pointer active:scale-95 flex items-center gap-1.5"
              >
                <span>{uploading ? 'Đang tải lên...' : 'Xác nhận tải lên'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL CẬP NHẬT DEADLINE BƯỚC (PUT /api/v1/manager/tickets/steps/{stepId}/deadline) ================= */}
      {editingStepDeadline && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-6 space-y-4 shadow-xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600 text-sm">
                  <ClockIcon className="w-4 h-4 text-orange-600" />
                </span>
                <div>
                  <h3 className="text-[15px] font-bold text-gray-900">Điều chỉnh thời hạn xử lý</h3>
                  <p className="text-[11px] text-gray-500 truncate max-w-[260px]">{editingStepDeadline.stepName || 'Bước xử lý'}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingStepDeadline(null)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer p-1 rounded-lg hover:bg-gray-100"
              >
                ✕
              </button>
            </div>

            {/* Thời hạn hiện tại */}
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Thời hạn hiện tại:</span>
                <span className="font-mono-cf font-bold text-gray-800">
                  {editingStepDeadline.currentDeadline
                    ? formatVnDateTime(editingStepDeadline.currentDeadline)
                    : 'Chưa thiết lập'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Trạng thái hồ sơ:</span>
                <span className="font-bold text-orange-600">Đang xử lý</span>
              </div>
            </div>

            {/* Các nút gia hạn nhanh */}
            <div>
              <label className="text-[11px] font-bold text-gray-500 block mb-1.5">Gia hạn nhanh:</label>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: '+1 ngày', days: 1 },
                  { label: '+2 ngày', days: 2 },
                  { label: '+3 ngày', days: 3 },
                  { label: '+1 tuần', days: 7 },
                ].map((preset) => (
                  <button
                    key={preset.days}
                    type="button"
                    onClick={() => {
                      const baseDate =
                        parseVnDateTimeLocal(editingStepDeadline.deadline) || new Date();
                      const nextDate = new Date(baseDate.getTime() + preset.days * 24 * 3600 * 1000);
                      const nextStr = toVnDateTimeLocalInput(nextDate);
                      setEditingStepDeadline((prev) => (prev ? { ...prev, deadline: nextStr } : null));
                    }}
                    className="py-1.5 px-2 rounded-lg text-[11px] font-bold bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100 transition-colors text-center cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Chọn ngày giờ tùy chỉnh */}
            <div>
              <label className="text-[11px] font-bold text-gray-600 block mb-1">
                Thời hạn xử lý mới <span className="text-red-500">*</span>:
              </label>
              <input
                type="datetime-local"
                value={editingStepDeadline.deadline}
                onChange={(e) =>
                  setEditingStepDeadline((prev) => (prev ? { ...prev, deadline: e.target.value } : null))
                }
                className="w-full bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-xs text-gray-800 font-semibold outline-none focus:border-orange-500"
              />
              <p className="text-[10px] text-gray-400 mt-1">
                Hệ thống tự động đồng bộ thời hạn xử lý tổng của hồ sơ sau khi lưu.
              </p>
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setEditingStepDeadline(null)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-semibold text-xs hover:bg-gray-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={savingDeadline || !editingStepDeadline.deadline}
                onClick={() => {
                  if (editingStepDeadline.deadline) {
                    handleUpdateStepDeadline(
                      editingStepDeadline.stepId,
                      editingStepDeadline.deadline,
                      editingStepDeadline.altStepId
                    );
                  }
                }}
                className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {savingDeadline ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeLinecap="round" />
                    </svg>
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <span>Lưu thời hạn mới</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL YÊU CẦU LÀM LẠI BƯỚC (NHẬP GHI CHÚ BẮT BUỘC) ================= */}
      {redoStepModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!submittingRedo) setRedoStepModal(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="min-w-0 pr-2">
                <h3 className="text-[15px] font-bold text-gray-900">Yêu cầu cán bộ làm lại</h3>
                <p className="text-[11px] text-gray-500 truncate mt-0.5">
                  {redoStepModal.stepName}
                  {redoStepModal.assigneeName ? ` • ${redoStepModal.assigneeName}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={submittingRedo}
                onClick={() => setRedoStepModal(null)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer p-1 rounded-lg hover:bg-gray-100 disabled:opacity-50"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-gray-600 block">
                Ghi chú yêu cầu làm lại <span className="text-red-500">*</span>
              </label>

              {/* Gợi ý nhanh ghi chú thường dùng */}
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Ảnh minh chứng chưa rõ hiện trường',
                  'Chưa khắc phục triệt để sự cố',
                  'Cần bổ sung ảnh sau khi hoàn tất',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRedoNote(preset)}
                    className="text-[10.5px] font-semibold px-2 py-1 rounded-lg bg-slate-100 hover:bg-orange-50 hover:text-orange-700 text-slate-600 border border-slate-200 hover:border-orange-200 transition-colors cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                value={redoNote}
                onChange={(e) => setRedoNote(e.target.value)}
                placeholder="Nhập rõ lý do hoặc yêu cầu cần cán bộ xử lý bổ sung..."
                className="w-full bg-gray-50 focus:bg-white border border-gray-300 rounded-xl p-3 text-xs text-gray-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 resize-none font-medium"
                autoFocus
              />
              <p className="text-[10.5px] text-slate-500">
                Bước xử lý sẽ được chuyển về <strong>Đang xử lý</strong> và gửi thông báo kèm ghi chú này tới cán bộ phụ trách.
              </p>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[10.5px] text-amber-900">
                <strong>Lưu ý (V49):</strong> Hệ thống sẽ tự động đặt lại toàn bộ mục checklist của bước này (và các bước phụ thuộc phía sau) về trạng thái <em>chưa hoàn thành</em> để đội hiện trường kiểm tra lại từ đầu.
              </div>
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={submittingRedo}
                onClick={() => setRedoStepModal(null)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-semibold text-xs hover:bg-gray-50 cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submittingRedo || !redoNote.trim()}
                onClick={handleConfirmRedoStep}
                className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50"
              >
                {submittingRedo ? 'Đang gửi...' : 'Xác nhận làm lại'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xem Ảnh Phóng To */}
      {zoomImageUrl && (
        <div
          onClick={() => setZoomImageUrl(null)}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 cursor-zoom-out animate-in fade-in"
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img src={zoomImageUrl} alt="Phóng to" className="max-w-full max-h-[85vh] rounded-xl object-contain shadow-2xl" />
            <button
              onClick={() => setZoomImageUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-gray-900 font-bold flex items-center justify-center shadow-lg hover:bg-gray-100 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
