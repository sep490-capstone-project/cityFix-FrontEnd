import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError } from './auth';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');
export const MAX_ACCEPTANCE_PDF_BYTES = 20 * 1024 * 1024; // 20MB

/* ============================================================================
   TYPES — V50 (2-TIER ACCEPTANCE) & V51 (ADDITIONAL TICKET STEP)
   ============================================================================ */

export type StepAcceptanceStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | string;

export interface StepAcceptanceSubmissionItem {
  id: string;
  submissionId: string;
  ticketStepId: string;
  status: StepAcceptanceStatus;
  fileName: string;
  fileSize?: number | null;
  note?: string | null;
  reviewNote?: string | null;
  downloadUrl: string;
  submittedById?: string | null;
  submittedByName?: string | null;
  reviewedById?: string | null;
  reviewedByName?: string | null;
  createdAt?: string | null;
  reviewedAt?: string | null;
}

export type ConfirmationStatus = 'PENDING' | 'CONFIRMED' | 'DISPUTED' | string;

export interface TicketAcceptanceConfirmationItem {
  id: string;
  staffId: string;
  staffName: string;
  staffEmail?: string | null;
  status: ConfirmationStatus;
  disputeReason?: string | null;
  respondedAt?: string | null;
}

export type TicketAcceptanceReportStatus =
  | 'PENDING_CONFIRMATION'
  | 'PENDING'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'SUPERSEDED'
  | string;

export interface TicketAcceptanceReportItem {
  id: string;
  reportId: string;
  ticketId: string;
  version: number;
  status: TicketAcceptanceReportStatus;
  fileName: string;
  fileSize?: number | null;
  note?: string | null;
  downloadUrl: string;
  createdById?: string | null;
  createdByName?: string | null;
  createdAt?: string | null;
  completedAt?: string | null;
  isLocked: boolean;
  totalConfirmations: number;
  confirmedCount: number;
  disputedCount: number;
  confirmations: TicketAcceptanceConfirmationItem[];
}

export interface AdditionalStepPayload {
  stepId: string;
  assigneeId: string;
  dependsOnStepIds: string[];
  dependentStepIds?: string[];
  notes?: string;
}

/* ============================================================================
   NORMALIZERS & VALIDATION HELPERS
   ============================================================================ */

function normalizeStepSubmission(raw: any): StepAcceptanceSubmissionItem {
  const id = String(raw?.id || raw?.submissionId || '');
  return {
    id,
    submissionId: id,
    ticketStepId: String(raw?.ticketStepId || raw?.stepId || ''),
    status: String(raw?.status || 'PENDING').trim().toUpperCase(),
    fileName: String(
      raw?.fileName || raw?.originalFileName || raw?.name || `nghiem-thu-buoc-${id.slice(0, 8)}.pdf`
    ),
    fileSize: raw?.fileSize != null ? Number(raw.fileSize) : null,
    note: raw?.note ?? raw?.submissionNote ?? null,
    reviewNote: raw?.reviewNote ?? null,
    downloadUrl: String(
      raw?.downloadUrl ||
        `/api/v1/ticket-steps/acceptance-submissions/${encodeURIComponent(id)}/download`
    ),
    submittedById: raw?.submittedById || raw?.submittedBy || raw?.staffId || null,
    submittedByName: raw?.submittedByName || raw?.staffName || null,
    reviewedById: raw?.reviewedById || raw?.reviewedBy || null,
    reviewedByName: raw?.reviewedByName || raw?.reviewerName || null,
    createdAt: raw?.createdAt ?? raw?.submittedAt ?? null,
    reviewedAt: raw?.reviewedAt ?? null,
  };
}

function normalizeConfirmation(raw: any): TicketAcceptanceConfirmationItem {
  const staffId = String(raw?.staffId || raw?.userId || raw?.assigneeId || '');
  return {
    id: String(raw?.id || raw?.confirmationId || staffId),
    staffId,
    staffName: String(raw?.staffName || raw?.fullName || raw?.userName || 'Cán bộ kỹ thuật'),
    staffEmail: raw?.staffEmail ?? raw?.email ?? null,
    status: String(raw?.status || 'PENDING').trim().toUpperCase(),
    disputeReason: raw?.disputeReason ?? raw?.reason ?? null,
    respondedAt: raw?.respondedAt ?? raw?.confirmedAt ?? raw?.updatedAt ?? null,
  };
}

function normalizeAcceptanceReport(raw: any): TicketAcceptanceReportItem {
  const id = String(raw?.id || raw?.reportId || '');
  const status = String(raw?.status || 'PENDING_CONFIRMATION').trim().toUpperCase();
  const confirmations = Array.isArray(raw?.confirmations)
    ? raw.confirmations.map(normalizeConfirmation)
    : [];
  const totalConfirmations =
    raw?.totalConfirmations != null ? Number(raw.totalConfirmations) : confirmations.length;
  const confirmedCount =
    raw?.confirmedCount != null
      ? Number(raw.confirmedCount)
      : confirmations.filter((c: TicketAcceptanceConfirmationItem) => c.status === 'CONFIRMED').length;
  const disputedCount =
    raw?.disputedCount != null
      ? Number(raw.disputedCount)
      : confirmations.filter((c: TicketAcceptanceConfirmationItem) => c.status === 'DISPUTED').length;
  const isLocked = Boolean(
    raw?.isLocked ??
      raw?.locked ??
      (status === 'COMPLETED' || status === 'SUPERSEDED' || status === 'DISPUTED')
  );

  return {
    id,
    reportId: id,
    ticketId: String(raw?.ticketId || ''),
    version: Number(raw?.version ?? 1),
    status,
    fileName: String(
      raw?.fileName || raw?.originalFileName || `bien-ban-nghiem-thu-v${raw?.version ?? 1}.pdf`
    ),
    fileSize: raw?.fileSize != null ? Number(raw.fileSize) : null,
    note: raw?.note ?? null,
    downloadUrl: String(
      raw?.downloadUrl ||
        `/api/v1/tickets/acceptance-reports/${encodeURIComponent(id)}/download`
    ),
    createdById: raw?.createdById || raw?.createdBy || raw?.managerId || null,
    createdByName: raw?.createdByName || raw?.managerName || null,
    createdAt: raw?.createdAt ?? null,
    completedAt: raw?.completedAt ?? raw?.lockedAt ?? null,
    isLocked,
    totalConfirmations,
    confirmedCount,
    disputedCount,
    confirmations,
  };
}

export function formatPdfFileSize(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Kiểm tra phía client cho tệp PDF nghiệm thu:
 * - Đuôi .pdf hoặc MIME application/pdf
 * - Kích thước <= 20MB
 * - Magic header "%PDF-"
 */
export async function validateAcceptancePdfFile(file: File): Promise<string | null> {
  if (!file) return 'Vui lòng chọn tệp PDF.';
  const isPdfName = file.name.toLowerCase().endsWith('.pdf');
  const isPdfMime = file.type === 'application/pdf';
  if (!isPdfName && !isPdfMime) {
    return 'Chỉ chấp nhận tệp định dạng PDF (.pdf).';
  }
  if (file.size <= 0) {
    return 'Tệp PDF rỗng, vui lòng chọn tệp hợp lệ.';
  }
  if (file.size > MAX_ACCEPTANCE_PDF_BYTES) {
    return 'Dung lượng tệp PDF không được vượt quá 20MB.';
  }
  try {
    const header = await file.slice(0, 5).text();
    if (header !== '%PDF-') {
      return 'Nội dung tệp không đúng chuẩn định dạng PDF (thiếu header %PDF-).';
    }
  } catch {
    // Trình duyệt không đọc được slice -> để BE kiểm tra
  }
  return null;
}

/* ============================================================================
   CORE REQUEST & AUTHENTICATED PDF DOWNLOAD HELPERS
   ============================================================================ */

function mapAcceptanceErrorMessage(
  status: number,
  errorCode: string,
  fallbackMessage: string
): string {
  const code = errorCode.trim().toUpperCase();
  if (code === 'STEP_ACCEPTANCE_PDF_REQUIRED') {
    return (
      fallbackMessage ||
      'Vui lòng nộp ít nhất 1 tệp PDF Nghiệm thu Tầng 1 trước khi đánh dấu bước Đã giải quyết.'
    );
  }
  if (code === 'SUB_STEPS_INCOMPLETE') {
    return (
      fallbackMessage ||
      'Vui lòng hoàn thành 100% các mục checklist trước khi nộp PDF nghiệm thu hoặc phê duyệt bước.'
    );
  }
  if (code === 'STEP_CYCLE_DETECTED') {
    return fallbackMessage || 'Phát hiện vòng lặp phụ thuộc (DAG cycle). Vui lòng điều chỉnh bước tiền đề/hậu đề.';
  }
  if (code === 'ANCHOR_STEP_REQUIRED') {
    return fallbackMessage || 'Quy trình phải có ít nhất 1 bước mở đầu không phụ thuộc bước nào.';
  }
  if (status === 403 && !fallbackMessage) {
    return 'Bạn không có quyền thực hiện thao tác này trên hồ sơ/bước xử lý này.';
  }
  return fallbackMessage || `Yêu cầu thất bại (${status})`;
}

async function acceptanceRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${BASE_URL}${path}`;
  const token = getAccessToken();

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers as Record<string, string>),
  };

  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, { ...options, headers });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng.');
  }

  const payload = (await response.json().catch(() => null)) as any;
  const errorCode = String(payload?.errorCode || '');
  const rawMessage = payload?.message || payload?.error || '';
  let message = mapAcceptanceErrorMessage(response.status, errorCode, rawMessage);

  if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
    const details = payload.errors
      .map((e: any) =>
        e.field ? `${e.field}: ${e.defaultMessage || e.message}` : e.defaultMessage || e.message
      )
      .join(', ');
    message = `${message} (${details})`;
  }

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(message, response.status, payload);
  }

  return (payload?.data !== undefined ? payload.data : payload) as T;
}

function resolveDownloadUrl(downloadUrl: string): string {
  const trimmed = (downloadUrl || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `${BASE_URL}${trimmed}`;
  return `${BASE_URL}/${trimmed}`;
}

export async function fetchAuthenticatedPdfBlob(downloadUrl: string): Promise<Blob> {
  const url = resolveDownloadUrl(downloadUrl);
  const token = getAccessToken();
  const headers: Record<string, string> = {
    Accept: 'application/pdf, */*',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, { method: 'GET', headers });
  } catch {
    throw new ApiError('Không thể tải tệp PDF. Vui lòng kiểm tra kết nối mạng.');
  }

  if (!response.ok) {
    const errPayload = await response.json().catch(() => null);
    throw new ApiError(
      errPayload?.message || `Không thể tải tệp PDF (${response.status})`,
      response.status,
      errPayload
    );
  }

  const blob = await response.blob();
  return blob.type === 'application/pdf'
    ? blob
    : new Blob([blob], { type: 'application/pdf' });
}

export async function previewAuthenticatedPdf(downloadUrl: string): Promise<void> {
  const blob = await fetchAuthenticatedPdfBlob(downloadUrl);
  const objectUrl = URL.createObjectURL(blob);
  const win = window.open(objectUrl, '_blank', 'noopener,noreferrer');
  if (!win) {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 120_000);
}

export async function downloadAuthenticatedPdf(
  downloadUrl: string,
  fileName?: string
): Promise<void> {
  const blob = await fetchAuthenticatedPdfBlob(downloadUrl);
  const objectUrl = URL.createObjectURL(blob);
  const safeName = (fileName || 'bien-ban-nghiem-thu.pdf').trim();
  const finalName = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`;
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = finalName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

/* ============================================================================
   TIER 1: STEP ACCEPTANCE SUBMISSIONS (API #1 - #5)
   ============================================================================ */

/** API #1: POST /api/v1/ticket-steps/{stepId}/acceptance-submissions (STAFF) */
export async function uploadStepAcceptanceSubmission(
  stepId: string,
  file: File,
  note?: string
): Promise<StepAcceptanceSubmissionItem> {
  const validationErr = await validateAcceptancePdfFile(file);
  if (validationErr) throw new ApiError(validationErr, 400);

  const formData = new FormData();
  formData.append('file', file);
  if (note && note.trim()) {
    formData.append('note', note.trim());
  }

  const res = await acceptanceRequest<any>(
    `/api/v1/ticket-steps/${encodeURIComponent(stepId)}/acceptance-submissions`,
    {
      method: 'POST',
      body: formData,
    }
  );
  return normalizeStepSubmission(res);
}

/** API #2: GET /api/v1/ticket-steps/{stepId}/acceptance-submissions (ADMIN, MANAGER, STAFF) */
export async function getStepAcceptanceSubmissions(
  stepId: string
): Promise<StepAcceptanceSubmissionItem[]> {
  if (!stepId || !stepId.trim()) return [];
  const res = await acceptanceRequest<any>(
    `/api/v1/ticket-steps/${encodeURIComponent(stepId)}/acceptance-submissions`,
    { method: 'GET' }
  );
  const list = Array.isArray(res)
    ? res
    : Array.isArray(res?.content)
    ? res.content
    : [];
  return list.map(normalizeStepSubmission);
}

/** API #4: PATCH /api/v1/ticket-steps/acceptance-submissions/{submissionId}/review (MANAGER) */
export async function reviewStepAcceptanceSubmission(
  submissionId: string,
  payload: { status: 'APPROVED' | 'REJECTED'; reviewNote?: string }
): Promise<StepAcceptanceSubmissionItem> {
  if (payload.status === 'REJECTED' && (!payload.reviewNote || !payload.reviewNote.trim())) {
    throw new ApiError('Vui lòng nhập lý do từ chối (reviewNote) khi từ chối biên bản bước.', 400);
  }
  const res = await acceptanceRequest<any>(
    `/api/v1/ticket-steps/acceptance-submissions/${encodeURIComponent(submissionId)}/review`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: payload.status,
        reviewNote: payload.reviewNote?.trim() || '',
      }),
    }
  );
  return normalizeStepSubmission(res);
}

/** API #5: DELETE /api/v1/ticket-steps/acceptance-submissions/{submissionId} (ADMIN, MANAGER, STAFF) */
export async function deleteStepAcceptanceSubmission(submissionId: string): Promise<void> {
  await acceptanceRequest<void>(
    `/api/v1/ticket-steps/acceptance-submissions/${encodeURIComponent(submissionId)}`,
    { method: 'DELETE' }
  );
}

/* ============================================================================
   TIER 2: TICKET ACCEPTANCE REPORTS (API #6 - #10)
   ============================================================================ */

/** API #6: POST /api/v1/tickets/{ticketId}/acceptance-reports (MANAGER) */
export async function uploadTicketAcceptanceReport(
  ticketId: string,
  file: File,
  note?: string
): Promise<TicketAcceptanceReportItem> {
  const validationErr = await validateAcceptancePdfFile(file);
  if (validationErr) throw new ApiError(validationErr, 400);

  const formData = new FormData();
  formData.append('file', file);
  if (note && note.trim()) {
    formData.append('note', note.trim());
  }

  const res = await acceptanceRequest<any>(
    `/api/v1/tickets/${encodeURIComponent(ticketId)}/acceptance-reports`,
    {
      method: 'POST',
      body: formData,
    }
  );
  return normalizeAcceptanceReport(res);
}

/** API #7: GET /api/v1/tickets/{ticketId}/acceptance-reports (ADMIN, MANAGER, STAFF) */
export async function getTicketAcceptanceReports(
  ticketId: string
): Promise<TicketAcceptanceReportItem[]> {
  if (!ticketId || !ticketId.trim()) return [];
  const res = await acceptanceRequest<any>(
    `/api/v1/tickets/${encodeURIComponent(ticketId)}/acceptance-reports`,
    { method: 'GET' }
  );
  const list = Array.isArray(res)
    ? res
    : Array.isArray(res?.content)
    ? res.content
    : [];
  return list
    .map(normalizeAcceptanceReport)
    .sort((a: TicketAcceptanceReportItem, b: TicketAcceptanceReportItem) => b.version - a.version);
}

/** API #9: PATCH /api/v1/tickets/acceptance-reports/{reportId}/confirmations (STAFF) */
export async function confirmTicketAcceptanceReport(
  reportId: string,
  payload: { status: 'CONFIRMED' | 'DISPUTED'; disputeReason?: string }
): Promise<TicketAcceptanceReportItem> {
  if (payload.status === 'DISPUTED' && (!payload.disputeReason || !payload.disputeReason.trim())) {
    throw new ApiError('Vui lòng nhập lý do khiếu nại (disputeReason) khi không đồng ý biên bản.', 400);
  }
  const res = await acceptanceRequest<any>(
    `/api/v1/tickets/acceptance-reports/${encodeURIComponent(reportId)}/confirmations`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: payload.status,
        disputeReason: payload.disputeReason?.trim() || '',
      }),
    }
  );
  return normalizeAcceptanceReport(res);
}

/** API #10: DELETE /api/v1/tickets/acceptance-reports/{reportId} (ADMIN, MANAGER) */
export async function deleteTicketAcceptanceReport(reportId: string): Promise<void> {
  await acceptanceRequest<void>(
    `/api/v1/tickets/acceptance-reports/${encodeURIComponent(reportId)}`,
    { method: 'DELETE' }
  );
}

/* ============================================================================
   V51: ADDITIONAL TICKET STEP (API #11 - #12)
   ============================================================================ */

/** API #11: POST /api/v1/tickets/{ticketId}/steps (MANAGER) */
export async function addAdditionalTicketStep(
  ticketId: string,
  payload: AdditionalStepPayload
): Promise<any> {
  const body: Record<string, any> = {
    stepId: payload.stepId.trim(),
    assigneeId: payload.assigneeId.trim(),
    dependsOnStepIds: Array.isArray(payload.dependsOnStepIds) ? payload.dependsOnStepIds : [],
  };
  if (Array.isArray(payload.dependentStepIds) && payload.dependentStepIds.length > 0) {
    body.dependentStepIds = payload.dependentStepIds;
  }
  if (payload.notes && payload.notes.trim()) {
    body.notes = payload.notes.trim();
  }

  return acceptanceRequest<any>(`/api/v1/tickets/${encodeURIComponent(ticketId)}/steps`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** API #12: PUT /api/v1/ticket-steps/{ticketStepId} (MANAGER) */
export async function updateAdditionalTicketStep(
  ticketStepId: string,
  payload: AdditionalStepPayload
): Promise<any> {
  const body: Record<string, any> = {
    stepId: payload.stepId.trim(),
    assigneeId: payload.assigneeId.trim(),
    dependsOnStepIds: Array.isArray(payload.dependsOnStepIds) ? payload.dependsOnStepIds : [],
    dependentStepIds: Array.isArray(payload.dependentStepIds) ? payload.dependentStepIds : [],
    notes: payload.notes?.trim() || '',
  };

  return acceptanceRequest<any>(`/api/v1/ticket-steps/${encodeURIComponent(ticketStepId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
