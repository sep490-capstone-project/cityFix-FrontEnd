import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError } from './auth';
import { parseBackendDate } from '../utils/datetime';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

export interface StaffTicketStepEvidence {
  evidenceId: string;
  ticketStepId?: string;
  imageUrl: string;
  resolutionNote?: string;
  staffName?: string;
  createdAt: string;
}

export interface TicketStepSubStepItem {
  id: string;
  subStepId?: string;
  ticketStepId?: string;
  templateSubStepId?: string | null;
  title: string;
  description?: string;
  orderIndex: number;
  completed: boolean;
  completedAt?: string | null;
  completedById?: string | null;
  completedByName?: string | null;
}

export interface StaffTicketStep {
  id?: string;
  stepId?: string;
  stepName?: string;
  assigneeId?: string;
  assigneeName?: string;
  status?: string;
  orderIndex?: number;
  dependsOnStepIds?: string[];
  dependsOn?: string[];
  startedAt?: string;
  completedAt?: string;
  deadline?: string | null;
  queuedAt?: string | null;
  queuePosition?: number | null;
  createdByManager?: string | null;
  createdByManagerId?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
  notes?: string;
  evidences?: StaffTicketStepEvidence[];
  subSteps?: TicketStepSubStepItem[];
  totalSubSteps?: number;
  completedSubSteps?: number;
  createdAt?: string;
  updatedAt?: string;
}

export function normalizeTicketStepSubStep(raw: any, idx = 0): TicketStepSubStepItem {
  const id = String(raw?.id || raw?.ticketStepSubStepId || raw?.subStepId || '');
  const completed =
    typeof raw?.completed === 'boolean'
      ? raw.completed
      : typeof raw?.isCompleted === 'boolean'
      ? raw.isCompleted
      : false;
  return {
    id,
    subStepId: id,
    ticketStepId: raw?.ticketStepId ? String(raw.ticketStepId) : undefined,
    templateSubStepId: raw?.templateSubStepId ?? raw?.subStepTemplateId ?? null,
    title: String(raw?.title || '').trim(),
    description: raw?.description ?? '',
    orderIndex: Number(raw?.orderIndex ?? idx + 1),
    completed,
    completedAt: raw?.completedAt ?? null,
    completedById: raw?.completedById ?? null,
    completedByName: raw?.completedByName ?? null,
  };
}

export interface StaffTicketItem {
  id: string;
  ticketId?: string;
  description: string;
  imageUrl?: string;
  images?: string[];
  evidenceUrls?: string[];
  categoryId?: string;
  categoryName?: string;
  categories?: Array<{ categoryId: string; categoryName: string }>;
  subCategories?: Array<{
    id?: string;
    subCategoryId?: string;
    name?: string;
    subCategoryName?: string;
    description?: string;
    sla?: number;
    priority?: string;
  }>;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  priority?: string;
  dangerLevel?: 'SAFE' | 'CAUTION' | 'DANGEROUS' | 'CRITICAL';
  locationMethod?: 'AUTO_GPS' | 'MANUAL_ENTRY' | string;
  address?: string;
  province?: string;
  ward?: string;
  subCategoryName?: string;
  district?: string;
  latitude?: number;
  longitude?: number;
  status: string;
  reviewNote?: string;
  createdBy?: string;
  creatorFullName?: string;
  creatorPhoneNumber?: string;
  reporterName?: string;
  reporterPhone?: string;
  reporterEmail?: string;
  reportedVia?: string;
  isAnonymous?: boolean;
  createdAt?: string;
  updatedAt?: string;
  steps?: StaffTicketStep[];
  deadline?: string | null;
  departmentId?: string;
  departmentName?: string;
  assigneeId?: string;
  assigneeName?: string;
  isLifeThreatening?: boolean;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string;
  jurisdictionZoneId?: string | null;
  aiVerificationScore?: number;
  needsManualReview?: boolean;
  aiSeverity?: string;
  aiDangerLevel?: string;
}

export interface StaffQueuedTicketItem {
  queuePosition: number;
  canStart: boolean;
  isLifeThreatening: boolean;
  queuedAt?: string | null;
  readyStepIds: string[];
  ticket: StaffTicketItem;
}

export interface PageStaffTickets {
  totalPages: number;
  totalElements: number;
  size: number;
  content: StaffTicketItem[];
  number: number;
  first?: boolean;
  last?: boolean;
  empty?: boolean;
}

export interface CreateStaffRequestPayload {
  ticketId?: string;
  stepId?: string;
  title: string;
  content: string;
}

export interface StaffRequestResponse {
  notificationId: string;
  ticketId?: string;
  stepId?: string;
  stepName?: string;
  title: string;
  content: string;
  recipientManagerIds?: string[];
  recipientManagerNames?: string[];
  createdAt: string;
}

export interface AssignStaffTicketPayload {
  assigneeId: string;
}

export interface UpdateStaffTicketStatusPayload {
  note?: string;
}

async function staffRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${BASE_URL}${path}`;
  const token = getAccessToken();

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (options.body instanceof FormData) {
    delete headers['Content-Type'];
  }

  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, { ...options, headers });
  } catch (err: any) {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.');
  }

  const payload = (await response.json().catch(() => null)) as any;
  const errorCode = String(payload?.errorCode || '').trim().toUpperCase();
  let message = payload?.message || payload?.error || `Yêu cầu thất bại (${response.status})`;

  if (errorCode === 'SUB_STEPS_INCOMPLETE') {
    message =
      payload?.message ||
      'Vui lòng tick hoàn thành toàn bộ các mục checklist của bước này trước khi đánh dấu Đã giải quyết.';
  } else if (errorCode === 'INVALID_TICKET_STEP_TRANSITION') {
    message =
      payload?.message ||
      'Chỉ có thể tick checklist khi bước xử lý đang ở trạng thái Đang xử lý (IN_PROGRESS).';
  } else if (errorCode === 'TICKET_STEP_PREREQUISITE_NOT_COMPLETED') {
    message =
      payload?.message ||
      'Cần hoàn tất các bước tiên quyết trước khi thao tác trên bước này.';
  } else if (errorCode === 'TICKET_STEP_SUB_STEP_NOT_FOUND') {
    message = payload?.message || 'Không tìm thấy mục checklist trong bước xử lý này.';
  } else if (errorCode === 'TICKET_NOT_AT_QUEUE_HEAD') {
    message =
      payload?.message ||
      'Chỉ có thể chuyển sang Đang xử lý (IN_PROGRESS) đối với hồ sơ đang ở vị trí đầu hàng chờ (#1) của bạn.';
  } else if (errorCode === 'STEP_ACCEPTANCE_PDF_REQUIRED') {
    message =
      payload?.message ||
      'Vui lòng nộp ít nhất 1 tệp PDF Nghiệm thu Tầng 1 (PENDING hoặc APPROVED) trước khi đánh dấu bước Đã giải quyết.';
  } else if (errorCode === 'EVIDENCE_REQUIRED') {
    message =
      payload?.message ||
      'Bước này yêu cầu nộp ít nhất 1 ảnh bằng chứng hiện trường trước khi đánh dấu Đã giải quyết.';
  }

  if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
    const errorDetails = payload.errors
      .map((e: any) => (e.field ? `${e.field}: ${e.defaultMessage || e.message}` : e.defaultMessage || e.message || JSON.stringify(e)))
      .join(', ');
    message = `${message} [Chi tiết: ${errorDetails}]`;
  } else if (payload?.data && typeof payload.data === 'string') {
    message = `${message} (${payload.data})`;
  }

  if (!response.ok || (payload && payload.success === false)) {
    console.error(`[staffRequest Error] ${options.method || 'GET'} ${url} status=${response.status}`, {
      payload,
      message,
    });
    throw new ApiError(message, response.status, payload);
  }

  return (payload?.data !== undefined ? payload.data : (payload as any)) as T;
}

/**
 * 1. PUT /api/v1/staff/tickets/{id}/assign
 * Cán bộ xác nhận vé đúng chuyên môn và phân công cho nhân viên cụ thể
 */
export async function assignStaffTicket(
  ticketId: string,
  payload: AssignStaffTicketPayload
): Promise<StaffTicketItem> {
  if (!ticketId || !ticketId.trim()) {
    throw new ApiError('Thiếu mã hồ sơ (ticketId).');
  }
  if (!payload?.assigneeId || !payload.assigneeId.trim()) {
    throw new ApiError('Vui lòng chọn cán bộ xử lý (assigneeId).');
  }
  return staffRequest<StaffTicketItem>(
    `/api/v1/staff/tickets/${encodeURIComponent(ticketId)}/assign`,
    {
      method: 'PUT',
      body: JSON.stringify({ assigneeId: payload.assigneeId.trim() }),
    }
  );
}

/**
 * 2. POST /api/v1/staff/requests
 * Staff tạo request gửi đến Manager quản lý (thay thế chức năng forward và reject trực tiếp)
 * Yêu cầu này trở thành thông báo hiển thị trong danh sách thông báo của Manager và đẩy qua WebSocket real-time.
 */
export async function createStaffRequest(
  payload: CreateStaffRequestPayload
): Promise<StaffRequestResponse> {
  if (!payload?.title || !payload.title.trim()) {
    throw new ApiError('Vui lòng nhập tiêu đề yêu cầu.');
  }
  if (!payload?.content || !payload.content.trim()) {
    throw new ApiError('Vui lòng nhập nội dung chi tiết yêu cầu.');
  }
  return staffRequest<StaffRequestResponse>(
    '/api/v1/staff/requests',
    {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        title: payload.title.trim(),
        content: payload.content.trim(),
      }),
    }
  );
}

/**
 * 4. PUT /api/v1/staff/tickets/{id}/status?targetStatus=...
 * Cập nhật trạng thái Ticket.
 * Path param {id}: ID của ticket (lấy từ ticket.id).
 * Query param targetStatus: INITIATED, OPEN, ASSIGNED, IN_PROGRESS, RESOLVED, COMPLETED, REJECTED, CANCELLED.
 * Body (JSON): { stepId?: string, note?: string }
 * Lưu ý: trường "stepId" trong schema body là ID của bước xử lý trong vé (step.id).
 */
export async function updateStaffTicketStatus(
  ticketId: string,
  targetStatus: string,
  note?: string,
  stepId?: string
): Promise<StaffTicketItem> {
  if (!ticketId || !ticketId.trim()) {
    throw new ApiError('Thiếu mã hồ sơ (ticketId).');
  }
  if (!targetStatus || !targetStatus.trim()) {
    throw new ApiError('Thiếu trạng thái đích cần cập nhật (targetStatus).');
  }
  const bodyPayload: Record<string, any> = {
    note: note || '',
  };
  if (stepId) {
    bodyPayload.stepId = stepId;
  }

  return staffRequest<StaffTicketItem>(
    `/api/v1/staff/tickets/${encodeURIComponent(ticketId)}/status?targetStatus=${encodeURIComponent(targetStatus)}`,
    {
      method: 'PUT',
      body: JSON.stringify(bodyPayload),
    }
  );
}

/**
 * 5. POST /api/v1/ticket-steps/{stepId}/evidences?resolutionNote=...
 * Đính kèm bằng chứng xử lý cho bước.
 * Upload nhiều files bằng chứng và kèm ghi chú cho một bước cụ thể.
 * Bước sẽ tự động chuyển sang RESOLVED khi upload thành công.
 */
export async function submitStaffEvidence(
  stepId: string,
  files: File[],
  resolutionNote?: string
): Promise<StaffTicketStepEvidence[]> {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('files', file);
  });

  const query = resolutionNote ? `?resolutionNote=${encodeURIComponent(resolutionNote)}` : '';
  const res = await staffRequest<any>(
    `/api/v1/ticket-steps/${encodeURIComponent(stepId)}/evidences${query}`,
    {
      method: 'POST',
      body: formData,
    }
  );

  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  return [];
}

/**
 * Lấy danh sách các bước xử lý của một vé dành cho cán bộ
 * GET /api/v1/ticket-steps/ticket/{ticketId}
 */
export async function getStaffTicketSteps(ticketId: string): Promise<StaffTicketStep[]> {
  const normalizeStepList = (raw: any): StaffTicketStep[] => {
    const arr = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.content)
      ? raw.content
      : Array.isArray(raw?.data)
      ? raw.data
      : [];
    return arr.map((st: any) => {
      const subSteps = Array.isArray(st?.subSteps)
        ? st.subSteps
            .map((sub: any, idx: number) => normalizeTicketStepSubStep(sub, idx))
            .sort((a: TicketStepSubStepItem, b: TicketStepSubStepItem) => a.orderIndex - b.orderIndex)
        : undefined;
      return {
        ...st,
        isPDF: Boolean(st?.isPDF),
        isImage: Boolean(st?.isImage),
        subSteps,
        totalSubSteps:
          st?.totalSubSteps != null
            ? Number(st.totalSubSteps)
            : subSteps
            ? subSteps.length
            : undefined,
        completedSubSteps:
          st?.completedSubSteps != null
            ? Number(st.completedSubSteps)
            : subSteps
            ? subSteps.filter((x: TicketStepSubStepItem) => x.completed).length
            : undefined,
      };
    });
  };

  try {
    const res = await staffRequest<any>(
      `/api/v1/ticket-steps/ticket/${encodeURIComponent(ticketId)}`,
      { method: 'GET' }
    );
    return normalizeStepList(res);
  } catch (err: any) {
    if (err?.status === 404) {
      try {
        const fallback = await staffRequest<any>(
          `/api/v1/tickets/${encodeURIComponent(ticketId)}/steps`,
          { method: 'GET' }
        );
        return normalizeStepList(fallback);
      } catch {
        // Fallback failed
      }
    }
    return [];
  }
}

/**
 * Giai đoạn 4 (V49): Lấy danh sách checklist thực thi của một TicketStep
 * GET /api/v1/ticket-steps/{stepId}/sub-steps (ADMIN, MANAGER, STAFF)
 */
export async function getTicketStepSubSteps(
  ticketStepId: string
): Promise<TicketStepSubStepItem[]> {
  const cleanId = (ticketStepId || '').trim();
  if (!cleanId) return [];
  const res = await staffRequest<any>(
    `/api/v1/ticket-steps/${encodeURIComponent(cleanId)}/sub-steps`,
    { method: 'GET' }
  );
  const arr = Array.isArray(res)
    ? res
    : Array.isArray(res?.content)
    ? res.content
    : Array.isArray(res?.data)
    ? res.data
    : [];
  return arr
    .map((item: any, idx: number) => normalizeTicketStepSubStep(item, idx))
    .sort((a: TicketStepSubStepItem, b: TicketStepSubStepItem) => a.orderIndex - b.orderIndex);
}

/**
 * Giai đoạn 4 (V49): Tick hoặc bỏ tick hoàn thành một mục checklist trên TicketStep (chỉ STAFF assignee)
 * PATCH /api/v1/ticket-steps/{stepId}/sub-steps/{subStepId}
 * Request body: { isCompleted: boolean } -> Response trả về key "completed"
 */
export async function toggleTicketStepSubStep(
  ticketStepId: string,
  subStepId: string,
  isCompleted: boolean
): Promise<TicketStepSubStepItem> {
  const cleanStepId = (ticketStepId || '').trim();
  const cleanSubId = (subStepId || '').trim();
  if (!cleanStepId || !cleanSubId) {
    throw new ApiError('Thiếu mã bước xử lý hoặc mã mục checklist.');
  }
  const res = await staffRequest<any>(
    `/api/v1/ticket-steps/${encodeURIComponent(cleanStepId)}/sub-steps/${encodeURIComponent(cleanSubId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isCompleted }),
    }
  );
  return normalizeTicketStepSubStep(res);
}

/**
 * V52: Lấy danh sách hàng chờ Priority FIFO của cán bộ hiện tại (ASSIGNED đã đủ điều kiện tiên quyết)
 * GET /api/v1/staff/tickets/queue
 */
export async function getStaffTicketQueue(): Promise<StaffQueuedTicketItem[]> {
  const res = await staffRequest<any>('/api/v1/staff/tickets/queue', {
    method: 'GET',
  });
  const arr = Array.isArray(res)
    ? res
    : Array.isArray(res?.content)
    ? res.content
    : Array.isArray(res?.data)
    ? res.data
    : [];

  return arr
    .map((raw: any, idx: number): StaffQueuedTicketItem => {
      const queuePosition = Number(raw?.queuePosition ?? idx + 1);
      const rawTicket = raw?.ticket || {};
      const normalizedTicket = normalizeStaffTicket(rawTicket);
      const isSos = Boolean(raw?.isLifeThreatening ?? normalizedTicket?.isLifeThreatening);
      return {
        queuePosition,
        canStart:
          typeof raw?.canStart === 'boolean' ? raw.canStart : queuePosition === 1,
        isLifeThreatening: isSos,
        queuedAt: raw?.queuedAt ?? null,
        readyStepIds: Array.isArray(raw?.readyStepIds)
          ? raw.readyStepIds.map((x: any) => String(x)).filter(Boolean)
          : [],
        ticket: {
          ...normalizedTicket,
          isLifeThreatening: isSos,
        },
      };
    })
    .sort((a: StaffQueuedTicketItem, b: StaffQueuedTicketItem) => a.queuePosition - b.queuePosition);
}

/**
 * V52: Bắt đầu xử lý vé ở vị trí đầu hàng chờ (#1)
 * PATCH /api/v1/staff/tickets/{id}/start
 */
export async function startQueuedStaffTicket(
  ticketId: string,
  notes?: string
): Promise<StaffTicketItem> {
  const cleanId = (ticketId || '').trim();
  if (!cleanId) {
    throw new ApiError('Thiếu mã hồ sơ (ticketId) để bắt đầu xử lý.');
  }
  const bodyObj = notes && notes.trim() ? { notes: notes.trim() } : {};
  const res = await staffRequest<any>(
    `/api/v1/staff/tickets/${encodeURIComponent(cleanId)}/start`,
    {
      method: 'PATCH',
      body: JSON.stringify(bodyObj),
    }
  );
  return normalizeStaffTicket(res);
}

/**
 * 6. GET /api/v1/staff/tickets/assigned
 * Lấy danh sách vé được phân công cho phòng ban của cán bộ đang đăng nhập
 */
export async function getStaffAssignedTickets(params?: {
  status?: string;
  page?: number;
  size?: number;
  sort?: string[];
}): Promise<PageStaffTickets> {
  const query = new URLSearchParams();
  if (params?.status && params.status !== 'all') {
    query.append('status', params.status);
  }
  if (params?.page !== undefined) query.append('page', params.page.toString());
  if (params?.size !== undefined) query.append('size', params.size.toString());
  if (params?.sort && params.sort.length > 0) {
    params.sort.forEach((s) => query.append('sort', s));
  }

  const qs = query.toString() ? `?${query.toString()}` : '';
  const res = await staffRequest<any>(`/api/v1/staff/tickets/assigned${qs}`, {
    method: 'GET',
  });

  if (Array.isArray(res)) {
    const normalized = res.map(normalizeStaffTicket);
    return {
      content: normalized,
      totalPages: 1,
      totalElements: normalized.length,
      size: normalized.length,
      number: 0,
    };
  }

  if (res && Array.isArray(res.content)) {
    return {
      ...res,
      content: res.content.map(normalizeStaffTicket),
    } as PageStaffTickets;
  }

  return res as PageStaffTickets;
}

/**
 * Chuẩn hóa StaffTicketItem (hỗ trợ cả lifeThreatening / isLifeThreatening, CRITICAL và danh mục)
 */
export function normalizeStaffTicket(ticket: any): StaffTicketItem {
  if (!ticket || typeof ticket !== 'object') return ticket;
  const rawPrio = String(
    ticket.priority ||
      ticket.severity ||
      ticket.dangerLevel ||
      ticket.aiSeverity ||
      ticket.aiDangerLevel ||
      ticket.subCategories?.[0]?.priority ||
      ''
  )
    .trim()
    .toUpperCase();
  const isSos =
    Boolean(ticket.isLifeThreatening ?? ticket.lifeThreatening ?? ticket.isSos ?? ticket.sos) ||
    rawPrio === 'CRITICAL';

  const firstCat = Array.isArray(ticket.categories) ? ticket.categories[0] : undefined;
  const firstSub = Array.isArray(ticket.subCategories) ? ticket.subCategories[0] : undefined;

  const rawLevel = String(ticket.managementLevel || '').trim().toUpperCase();
  const normalizedLevel =
    rawLevel === 'CITY' || rawLevel === 'WARD' || rawLevel === 'THIRD_PARTY'
      ? rawLevel
      : undefined;

  return {
    ...ticket,
    isLifeThreatening: isSos,
    managementLevel: normalizedLevel,
    jurisdictionZoneId: ticket.jurisdictionZoneId ?? null,
    categoryName:
      ticket.categoryName ||
      firstCat?.categoryName ||
      firstSub?.name ||
      firstSub?.subCategoryName ||
      undefined,
    subCategoryName:
      ticket.subCategoryName ||
      firstSub?.name ||
      firstSub?.subCategoryName ||
      undefined,
  };
}

/**
 * Tải đầy đủ 100% hồ sơ được phân công cho Cán bộ kỹ thuật trên mọi trạng thái
 * (ASSIGNED, IN_PROGRESS, RESOLVED, COMPLETED, CANCELLED/REJECTED) qua phân trang,
 * khử trùng lặp và tự động ghim hồ sơ SOS đang mở lên đầu danh sách.
 */
export async function fetchAllStaffTicketsComplete(): Promise<StaffTicketItem[]> {
  const fetchStatusPages = async (status?: string) => {
    const first = await getStaffAssignedTickets({ status, page: 0, size: 100 });
    const items: StaffTicketItem[] = Array.isArray(first?.content) ? [...first.content] : [];
    const totalPages = Math.min(Number(first?.totalPages || 1), 15);
    if (totalPages > 1) {
      const more = await Promise.allSettled(
        Array.from({ length: totalPages - 1 }, (_, i) =>
          getStaffAssignedTickets({ status, page: i + 1, size: 100 })
        )
      );
      more.forEach((r) => {
        if (r.status === 'fulfilled' && Array.isArray(r.value?.content)) {
          items.push(...r.value.content);
        }
      });
    }
    return items.map(normalizeStaffTicket);
  };

  const [allRes, resolvedRes, completedRes, cancelledRes] = await Promise.allSettled([
    fetchStatusPages(undefined),
    fetchStatusPages('RESOLVED'),
    fetchStatusPages('COMPLETED'),
    fetchStatusPages('CANCELLED'),
  ]);

  const map = new Map<string, StaffTicketItem>();
  const addList = (list: StaffTicketItem[]) => {
    list.forEach((t) => {
      const key = String(t.id || t.ticketId || '').trim();
      if (!key) return;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, t);
      } else {
        map.set(
          key,
          normalizeStaffTicket({
            ...existing,
            ...t,
            steps: Array.isArray(t.steps) && t.steps.length > 0 ? t.steps : existing.steps,
            isLifeThreatening: Boolean(existing.isLifeThreatening || t.isLifeThreatening),
          })
        );
      }
    });
  };

  if (allRes.status === 'fulfilled') addList(allRes.value);
  if (resolvedRes.status === 'fulfilled') addList(resolvedRes.value);
  if (completedRes.status === 'fulfilled') addList(completedRes.value);
  if (cancelledRes.status === 'fulfilled') addList(cancelledRes.value);

  const list = Array.from(map.values());
  list.sort((a, b) => {
    const aClosed = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(String(a.status || '').toUpperCase());
    const bClosed = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(String(b.status || '').toUpperCase());
    const aSos = a.isLifeThreatening && !aClosed ? 1 : 0;
    const bSos = b.isLifeThreatening && !bClosed ? 1 : 0;
    if (aSos !== bSos) return bSos - aSos;
    const aTime = parseBackendDate(a.createdAt)?.getTime() ?? 0;
    const bTime = parseBackendDate(b.createdAt)?.getTime() ?? 0;
    return bTime - aTime;
  });

  return list;
}
