import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError, ApiResponse } from './auth';
import { parseBackendDate } from '../utils/datetime';
import type { SpecialtyItem } from './specialties';
import type { SubStepItem } from './workflows';
import type { ManagementLevel } from './departments';
import { normalizeTicketStepSubStep, type TicketStepSubStepItem } from './staff';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

export interface TicketStepEvidence {
  evidenceId: string;
  ticketStepId: string;
  imageUrl: string;
  resolutionNote?: string;
  staffName?: string;
  createdAt: string;
}

export interface TicketStep {
  id?: string;
  stepId?: string;
  stepName?: string;
  requiredSpecialtyId?: string | null;
  requiredSpecialtyName?: string | null;
  assigneeId?: string;
  assigneeName?: string;
  status?: string;
  orderIndex?: number;
  dependsOnStepIds?: string[];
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
  evidences?: TicketStepEvidence[];
  subSteps?: TicketStepSubStepItem[];
  totalSubSteps?: number;
  completedSubSteps?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface StepDependencyInfo {
  id: string;
  name: string;
  status: string;
  orderIndex?: number;
  isDone: boolean;
  hasEvidence: boolean;
  assigneeName?: string;
}

export interface StepReadiness {
  assigneeName: string;
  canDoNow: boolean;
  hasDependencies: boolean;
  isAllDependenciesDone: boolean;
  dependencies: StepDependencyInfo[];
  pendingDependencies: Array<{
    id: string;
    name: string;
    status: string;
  }>;
  totalDependenciesCount: number;
}

const templateStepNameCache = new Map<string, string>();

export function registerTemplateStepsCache(
  steps?: Array<{ stepId?: string; id?: string; stepName?: string; name?: string }>
): void {
  if (!Array.isArray(steps)) return;
  steps.forEach((s) => {
    const id = (s?.stepId || s?.id || '').trim();
    const name = (s?.stepName || s?.name || '').trim();
    if (id && name) {
      templateStepNameCache.set(id, name);
    }
  });
}

function extractStepDisplayName(stepObj: any): string {
  if (!stepObj) return '';
  return (
    stepObj.stepName ||
    stepObj.name ||
    stepObj.title ||
    stepObj.stepTitle ||
    stepObj.step?.stepName ||
    stepObj.step?.name ||
    stepObj.notes ||
    ''
  ).trim();
}

/**
 * Kiểm tra xem bước có thể làm ngay tức thì hay phải chờ bước phụ thuộc
 */
export function checkStepReadiness(
  st: TicketStep | any,
  allSteps: any[] = []
): StepReadiness {
  const anySt = st as any;
  const assigneeName =
    st.assigneeName ||
    anySt.assignee?.fullName ||
    anySt.assignee?.name ||
    anySt.staffName ||
    anySt.staff?.fullName ||
    anySt.user?.fullName ||
    anySt.handlerName ||
    'Chưa phân công';

  const rawDeps = Array.isArray(st.dependsOnStepIds)
    ? st.dependsOnStepIds
    : Array.isArray(anySt.dependsOn)
    ? anySt.dependsOn
    : Array.isArray(anySt.dependsOnIds)
    ? anySt.dependsOnIds
    : Array.isArray(anySt.dependencies)
    ? anySt.dependencies
    : [];

  const selfIds = new Set(
    [st?.id, st?.stepId, anySt?.ticketStepId]
      .filter((v) => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );

  const depIds: string[] = rawDeps
    .map((d: any) =>
      typeof d === 'string'
        ? d.trim()
        : String(d?.id || d?.ticketStepId || d?.stepId || '').trim()
    )
    .filter((id: string) => Boolean(id) && !selfIds.has(id));

  if (depIds.length === 0) {
    return {
      assigneeName,
      canDoNow: true,
      hasDependencies: false,
      isAllDependenciesDone: true,
      dependencies: [],
      pendingDependencies: [],
      totalDependenciesCount: 0,
    };
  }

  const dependencies: StepDependencyInfo[] = [];
  const pendingDependencies: Array<{ id: string; name: string; status: string }> = [];

  for (let dIdx = 0; dIdx < depIds.length; dIdx++) {
    const depId = depIds[dIdx];
    let parent = allSteps.find(
      (s) =>
        (s?.id && s.id === depId) ||
        (s?.stepId && s.stepId === depId) ||
        ((s as any)?.ticketStepId && (s as any).ticketStepId === depId) ||
        ((s as any)?.templateStepId && (s as any).templateStepId === depId) ||
        ((s as any)?.step?.id && (s as any).step.id === depId) ||
        ((s as any)?.step?.stepId && (s as any).step.stepId === depId)
    );

    // Nếu depId là template stepId đã lưu trong cache, tìm bước tương ứng trong allSteps theo tên bước
    const cachedTemplateName = templateStepNameCache.get(depId);
    if (!parent && cachedTemplateName) {
      parent = allSteps.find(
        (s) =>
          s !== st &&
          extractStepDisplayName(s).toLowerCase() === cachedTemplateName.toLowerCase()
      );
    }

    const parentIdx = parent ? allSteps.indexOf(parent) : -1;
    const resolvedName =
      extractStepDisplayName(parent) ||
      cachedTemplateName ||
      (parentIdx >= 0
        ? `Bước ${parentIdx + 1}`
        : `Bước [${String(depId).slice(0, 8)}]`);

    const parentStatus = (parent?.status || 'PENDING').toUpperCase();
    const isFinished = parent
      ? parentStatus === 'COMPLETED' || parentStatus === 'RESOLVED'
      : false;
    const hasEvidence = Array.isArray(parent?.evidences) && parent.evidences.length > 0;
    const parentAssigneeName =
      parent?.assigneeName ||
      parent?.assignee?.fullName ||
      parent?.assignee?.name ||
      parent?.staffName ||
      parent?.staff?.fullName ||
      parent?.user?.fullName ||
      undefined;

    dependencies.push({
      id: depId,
      name: resolvedName,
      status: parentStatus,
      orderIndex: parentIdx >= 0 ? parentIdx : typeof parent?.orderIndex === 'number' ? parent.orderIndex : undefined,
      isDone: isFinished,
      hasEvidence,
      assigneeName: parentAssigneeName,
    });

    if (!isFinished) {
      pendingDependencies.push({
        id: depId,
        name: resolvedName,
        status: parentStatus,
      });
    }
  }

  const isAllDependenciesDone = pendingDependencies.length === 0;

  return {
    assigneeName,
    canDoNow: isAllDependenciesDone,
    hasDependencies: true,
    isAllDependenciesDone,
    dependencies,
    pendingDependencies,
    totalDependenciesCount: depIds.length,
  };
}

export interface ManagerTicketRoute {
  subCategoryId: string;
  departmentId: string;
}

export interface ReviewStepItemPayload {
  stepId: string;
  subCategoryId?: string;
  assigneeId: string;
  dependsOnStepIds?: string[];
  notes?: string;
  stepName?: string;
  name?: string;
  title?: string;
  stepTitle?: string;
  duration?: number;
  deadline?: string | null;
  requiredSpecialtyId?: string | null;
  requiredSpecialtyName?: string | null;
  managementLevel?: ManagementLevel;
  subSteps?: SubStepItem[];
}

export interface ReviewTicketPayload {
  isLifeThreatening?: boolean;
  reviewNote?: string;
  subCategoryIds?: string[];
  steps?: ReviewStepItemPayload[];
  categoryId?: string;
  targetDepartmentId?: string;
  departmentIds?: string[];
  routes?: ManagerTicketRoute[];
}

export interface DepartmentStaffUser {
  userId?: string;
  id?: string;
  email: string;
  fullName: string;
  phoneNumber?: string;
  phone?: string;
  province?: string;
  ward?: string;
  address?: string;
  roleId?: string;
  role?: string;
  roleName?: string;
  departmentId?: string;
  departmentName?: string;
  status?: string;
  isAvailable?: boolean;
  completedTasksCount?: number;
  specialties?: SpecialtyItem[];
  lastLoginLatitude?: number | null;
  lastLoginLongitude?: number | null;
  joinedAt?: string;
  createdAt?: string;
}

export interface ManagerDepartment {
  departmentId: string;
  id?: string;
  name: string;
  managementLevel?: string;
  level?: string;
  contactEmail?: string;
  phoneNumber?: string;
  officerCount?: number;
  isActive?: boolean;
  users?: DepartmentStaffUser[];
  staffs?: DepartmentStaffUser[];
  officers?: DepartmentStaffUser[];
  members?: DepartmentStaffUser[];
  employees?: DepartmentStaffUser[];
}

export interface RejectTicketPayload {
  suggestedCategoryId?: string;
  suggestedDepartmentId?: string;
  reason: string;
}

export interface StepDeadlineItem {
  ticketStepId: string;
  deadline: string;
}

export interface UpdateStepDeadlinesPayload {
  stepDeadlines: StepDeadlineItem[];
}

export interface UpdateStepDependenciesPayload {
  dependsOnStepIds: string[];
}

export interface SuggestedDepartment {
  departmentId: string;
  name: string;
  managementLevel?: string;
  level?: string;
  contactEmail?: string;
  phoneNumber?: string;
  officerCount?: number;
  isActive?: boolean;
}

export interface ManagerTicketItem {
  id: string;
  ticketId?: string;
  description: string;
  imageUrl?: string;
  imageUrls?: string[];
  images?: Array<string | { url?: string; imageUrl?: string; secureUrl?: string; mediaUrl?: string; fileUrl?: string }>;
  evidenceUrls?: string[];
  mediaUrls?: string[];
  mediaUrl?: string;
  photoUrl?: string;
  thumbnailUrl?: string;
  categoryId?: string;
  categoryName?: string;
  subCategoryId?: string;
  subCategoryName?: string;
  subCategories?: Array<{ id?: string; subCategoryId?: string; name?: string; subCategoryName?: string; description?: string; sla?: number; priority?: string; active?: boolean }>;
  subCategoryIds?: string[];
  subCategoryNames?: string[];
  categories?: Array<{ categoryId: string; categoryName: string }>;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  priority?: string;
  dangerLevel?: 'SAFE' | 'CAUTION' | 'DANGEROUS' | 'CRITICAL';
  locationMethod?: 'AUTO_GPS' | 'MANUAL_ENTRY';
  address: string;
  province?: string;
  ward?: string;
  status: string;
  latitude?: number;
  longitude?: number;
  reviewNote?: string;
  isLifeThreatening?: boolean;
  isAnonymous?: boolean;
  createdBy?: string;
  creatorFullName?: string;
  creatorPhoneNumber?: string;
  createdAt?: string;
  steps?: TicketStep[];
  deadline?: string | null;
  departmentId?: string;
  departmentName?: string;
  assigneeId?: string;
  assigneeName?: string;
  managementLevel?: ManagementLevel | string;
  jurisdictionZoneId?: string | null;
}

/**
 * Trích xuất toàn bộ danh sách URL ảnh phản ánh hiện trường của người dân từ mọi định dạng DTO Backend
 */
export function extractTicketImages(ticket: any): string[] {
  if (!ticket || typeof ticket !== 'object') return [];

  const result: string[] = [];
  const addUrl = (raw: any) => {
    if (!raw) return;
    if (typeof raw === 'object' && !Array.isArray(raw)) {
      const candidate =
        raw.imageUrl ||
        raw.url ||
        raw.secureUrl ||
        raw.mediaUrl ||
        raw.fileUrl ||
        raw.photoUrl ||
        raw.thumbnailUrl ||
        raw.path ||
        raw.src;
      if (candidate) addUrl(candidate);
      return;
    }
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'string' || trimmed === 'null' || trimmed === 'undefined') return;

    // Trường hợp chuỗi JSON mảng: '["https://..."]'
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          parsed.forEach(addUrl);
          return;
        }
      } catch {
        // Không phải JSON hợp lệ, xử lý tiếp bên dưới
      }
    }

    // Trường hợp nhiều URL phân tách bằng dấu phẩy (không phải data URI)
    if (!trimmed.startsWith('data:') && trimmed.includes(',') && /https?:\/\//i.test(trimmed)) {
      const parts = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length > 1 && parts.every((p) => /^https?:\/\//i.test(p) || p.startsWith('/'))) {
        parts.forEach(addUrl);
        return;
      }
    }

    const normalized =
      trimmed.startsWith('/') && !trimmed.startsWith('//')
        ? `${BASE_URL}${trimmed}`
        : trimmed;

    if (!result.includes(normalized)) {
      result.push(normalized);
    }
  };

  const arrayFields = [
    ticket.imageUrls,
    ticket.images,
    ticket.mediaUrls,
    ticket.evidenceUrls,
    ticket.photoUrls,
    ticket.photos,
    ticket.attachments,
    ticket.files,
    ticket.medias,
    ticket.reportImages,
  ];
  for (const arr of arrayFields) {
    if (Array.isArray(arr)) {
      arr.forEach(addUrl);
    } else if (typeof arr === 'string') {
      addUrl(arr);
    }
  }

  const singleFields = [
    ticket.imageUrl,
    ticket.mediaUrl,
    ticket.photoUrl,
    ticket.thumbnailUrl,
    ticket.evidenceUrl,
    ticket.reportImageUrl,
    ticket.fileUrl,
    ticket.image,
    ticket.photo,
  ];
  for (const val of singleFields) {
    addUrl(val);
  }

  return result;
}

export function normalizeManagerTicket(ticket: any): ManagerTicketItem {
  if (!ticket || typeof ticket !== 'object') return ticket;
  const imgs = extractTicketImages(ticket);
  // Chỉ coi là SOS khi BE trả đúng cờ isLifeThreatening === true (không tự ép từ priority CRITICAL)
  const isSos = Boolean(
    ticket.isLifeThreatening === true ||
      ticket.lifeThreatening === true ||
      ticket.isSos === true ||
      ticket.sos === true
  );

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
    imageUrl: imgs[0] || ticket.imageUrl || undefined,
    imageUrls: imgs.length > 0 ? imgs : ticket.imageUrls,
  };
}

export interface PageManagerTickets {
  content: ManagerTicketItem[];
  totalPages: number;
  totalElements: number;
  size: number;
  number: number;
  numberOfElements?: number;
  first?: boolean;
  last?: boolean;
  empty?: boolean;
}

async function managerRequest<T>(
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

  // Tránh ghi đè Content-Type khi gửi FormData để trình duyệt tự thêm boundary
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
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng.');
  }

  const payload = (await response.json().catch(() => null)) as any;
  const errorCode = String(payload?.errorCode || '').trim().toUpperCase();
  let message = payload?.message || payload?.error || `Yêu cầu thất bại (${response.status})`;

  if (errorCode === 'SUB_STEPS_INCOMPLETE') {
    message =
      payload?.message ||
      'Không thể duyệt/hoàn tất bước này vì vẫn còn mục checklist chưa được cán bộ tick hoàn thành.';
  } else if (errorCode === 'TICKET_STEP_PREREQUISITE_NOT_COMPLETED') {
    message =
      payload?.message ||
      'Bước tiên quyết chưa hoàn thành nên chưa thể thực hiện chuyển trạng thái này.';
  } else if (response.status === 403 && !payload?.message) {
    message =
      'Bạn không có quyền xem hoặc thao tác hồ sơ thuộc cấp quản lý khác phạm vi được phân quyền.';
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
    console.error(`[managerRequest Error] ${options.method || 'GET'} ${url} status=${response.status}`, {
      payload,
      message,
    });
    throw new ApiError(message, response.status, payload);
  }

  return (payload?.data !== undefined ? payload.data : (payload as any)) as T;
}

/**
 * 1. Cập nhật deadline cho một bước xử lý
 * PUT /api/v1/manager/tickets/steps/{stepId}/deadline
 */
export async function updateStepDeadline(
  stepId: string,
  deadline: string | { deadline: string },
  altStepId?: string
): Promise<TicketStep> {
  if (!stepId || !stepId.trim()) {
    throw new ApiError('Thiếu mã bước xử lý.');
  }
  let deadlineStr = typeof deadline === 'string' ? deadline : deadline.deadline;
  if (!deadlineStr || !deadlineStr.trim()) {
    throw new ApiError('Vui lòng chọn thời hạn xử lý.');
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(deadlineStr.trim())) {
    deadlineStr = `${deadlineStr.trim()}:00`;
  }
  const bodyData = { deadline: deadlineStr.trim() };
  try {
    return await managerRequest<TicketStep>(
      `/api/v1/manager/tickets/steps/${encodeURIComponent(stepId)}/deadline`,
      {
        method: 'PUT',
        body: JSON.stringify(bodyData),
      }
    );
  } catch (err: any) {
    if (err?.status === 404 && altStepId && altStepId !== stepId) {
      return await managerRequest<TicketStep>(
        `/api/v1/manager/tickets/steps/${encodeURIComponent(altStepId)}/deadline`,
        {
          method: 'PUT',
          body: JSON.stringify(bodyData),
        }
      );
    }
    throw err;
  }
}

/**
 * 2. Cập nhật danh sách bước phụ thuộc (DAG dependencies) cho bước xử lý
 * PUT /api/v1/manager/tickets/steps/{stepId}/dependencies
 */
export async function updateStepDependencies(
  stepId: string,
  payload: UpdateStepDependenciesPayload
): Promise<TicketStep> {
  if (!stepId || !stepId.trim()) {
    throw new ApiError('Thiếu mã bước xử lý.');
  }
  const cleanDeps = Array.isArray(payload?.dependsOnStepIds)
    ? payload.dependsOnStepIds.filter((id) => id && id.trim() && id.trim() !== stepId.trim())
    : [];
  return managerRequest<TicketStep>(
    `/api/v1/manager/tickets/steps/${encodeURIComponent(stepId)}/dependencies`,
    {
      method: 'PUT',
      body: JSON.stringify({ dependsOnStepIds: cleanDeps }),
    }
  );
}

/**
 * 3. Từ chối vé (Manual Review)
 * PUT /api/v1/manager/tickets/{id}/reject
 */
export async function rejectManagerTicket(
  ticketId: string,
  payload: RejectTicketPayload
): Promise<ManagerTicketItem> {
  if (!ticketId || !ticketId.trim()) {
    throw new ApiError('Thiếu mã hồ sơ.');
  }
  if (!payload?.reason || !payload.reason.trim()) {
    throw new ApiError('Vui lòng nhập lý do từ chối tiếp nhận hồ sơ.');
  }
  try {
    return await managerRequest<ManagerTicketItem>(
      `/api/v1/manager/tickets/${encodeURIComponent(ticketId)}/reject`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  } catch (err: any) {
    if (err?.status === 404) {
      return await managerRequest<ManagerTicketItem>(
        `/api/v1/admin/tickets/${encodeURIComponent(ticketId)}/reject`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      );
    }
    throw err;
  }
}

/**
 * 4. Duyệt vé và định tuyến
 * PUT /api/v1/manager/tickets/{id}/review hoặc PUT /api/v1/admin/tickets/{id}/review
 */
export async function reviewManagerTicket(
  ticketId: string,
  payload: ReviewTicketPayload
): Promise<ManagerTicketItem> {
  const cleanBody = {
    isLifeThreatening: Boolean(payload.isLifeThreatening),
    reviewNote: payload.reviewNote?.trim() || 'Đã tiếp nhận và giao các cán bộ phụ trách xử lý khẩn cấp',
    subCategoryIds: payload.subCategoryIds || [],
    steps: (payload.steps || []).map((s) => {
      const sName = s.stepName?.trim() || (s as any).name?.trim() || (s as any).title?.trim() || undefined;
      return {
        stepId: s.stepId,
        assigneeId: s.assigneeId,
        dependsOnStepIds: Array.isArray(s.dependsOnStepIds) ? s.dependsOnStepIds : [],
        deadline: s.deadline
          ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s.deadline.trim())
            ? `${s.deadline.trim()}:00`
            : s.deadline.trim()
          : null,
        notes: s.notes?.trim() || sName || 'Tiến hành xử lý theo quy trình',
      };
    }),
  };

  console.log(`[reviewManagerTicket] PUT /api/v1/manager/tickets/${ticketId}/review:`, cleanBody);

  try {
    return await managerRequest<ManagerTicketItem>(
      `/api/v1/manager/tickets/${encodeURIComponent(ticketId)}/review`,
      {
        method: 'PUT',
        body: JSON.stringify(cleanBody),
      }
    );
  } catch (err: any) {
    if (err?.status === 404) {
      return await managerRequest<ManagerTicketItem>(
        `/api/v1/admin/tickets/${encodeURIComponent(ticketId)}/review`,
        {
          method: 'PUT',
          body: JSON.stringify(cleanBody),
        }
      );
    }
    throw err;
  }
}

/**
 * 5. Cập nhật deadline cho nhiều bước của một vé
 * PUT /api/v1/manager/tickets/{ticketId}/steps/deadlines
 */
export async function updateTicketStepDeadlines(
  ticketId: string,
  payload: UpdateStepDeadlinesPayload
): Promise<TicketStep[]> {
  if (!ticketId || !ticketId.trim()) {
    throw new ApiError('Thiếu mã hồ sơ.');
  }
  if (!payload?.stepDeadlines || !Array.isArray(payload.stepDeadlines) || payload.stepDeadlines.length === 0) {
    throw new ApiError('Danh sách thời hạn các bước không được để trống.');
  }
  return managerRequest<TicketStep[]>(
    `/api/v1/manager/tickets/${encodeURIComponent(ticketId)}/steps/deadlines`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
}

/**
 * 7. Lấy danh sách vé chờ duyệt (INITIATED)
 * GET /api/v1/manager/tickets/initiated
 */
export async function getManagerInitiatedTickets(params?: {
  page?: number;
  size?: number;
  sort?: string[];
}): Promise<PageManagerTickets> {
  const query = new URLSearchParams();
  if (params?.page !== undefined) query.append('page', params.page.toString());
  if (params?.size !== undefined) query.append('size', params.size.toString());
  if (params?.sort && params.sort.length > 0) {
    params.sort.forEach((s) => query.append('sort', s));
  }

  const qs = query.toString() ? `?${query.toString()}` : '';
  let res: any;
  try {
    res = await managerRequest<any>(`/api/v1/manager/tickets/initiated${qs}`, {
      method: 'GET',
    });
  } catch (err: any) {
    if (err?.status === 404) {
      res = await managerRequest<any>(`/api/v1/admin/tickets/initiated${qs}`, {
        method: 'GET',
      });
    } else {
      throw err;
    }
  }

  if (Array.isArray(res)) {
    const content = res.map(normalizeManagerTicket);
    return {
      content,
      totalPages: 1,
      totalElements: content.length,
      size: content.length,
      number: 0,
    };
  }
  if (Array.isArray(res?.content)) {
    res = { ...res, content: res.content.map(normalizeManagerTicket) };
  }
  return res as PageManagerTickets;
}

/**
 * 8. Gợi ý phòng ban cho vé
 * GET /api/v1/manager/tickets/{id}/suggested-departments hoặc GET /api/v1/admin/tickets/{id}/suggested-departments
 */
export async function getSuggestedDepartments(
  ticketId: string,
  categoryId?: string
): Promise<SuggestedDepartment[]> {
  const query = new URLSearchParams();
  if (categoryId) query.append('categoryId', categoryId);
  const qs = query.toString() ? `?${query.toString()}` : '';

  try {
    return await managerRequest<SuggestedDepartment[]>(
      `/api/v1/manager/tickets/${encodeURIComponent(ticketId)}/suggested-departments${qs}`,
      {
        method: 'GET',
      }
    );
  } catch (err: any) {
    if (err?.status === 404) {
      return await managerRequest<SuggestedDepartment[]>(
        `/api/v1/admin/tickets/${encodeURIComponent(ticketId)}/suggested-departments${qs}`,
        {
          method: 'GET',
        }
      );
    }
    throw err;
  }
}

/**
 * 9. Lấy danh sách toàn bộ phòng ban và nhân sự cho Manager
 * GET /api/v1/manager/tickets/departments
 */
export async function getManagerDepartments(): Promise<ManagerDepartment[]> {
  try {
    const res = await managerRequest<any>('/api/v1/manager/tickets/departments', {
      method: 'GET',
    });
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.content)) return res.content;
    if (Array.isArray(res?.data)) return res.data;
    return [];
  } catch (err: any) {
    if (err?.status === 404) {
      // Fallback nếu môi trường cũ dùng /api/v1/manager/departments hoặc /api/v1/departments
      try {
        const fallback = await managerRequest<any>('/api/v1/manager/departments', { method: 'GET' });
        if (Array.isArray(fallback)) return fallback;
        if (Array.isArray(fallback?.content)) return fallback.content;
        if (Array.isArray(fallback?.data)) return fallback.data;
      } catch {
        const res = await managerRequest<any>('/api/v1/departments', {
          method: 'GET',
        });
        if (Array.isArray(res)) return res;
        if (Array.isArray(res?.content)) return res.content;
        if (Array.isArray(res?.data)) return res.data;
      }
      return [];
    }
    throw err;
  }
}

/**
 * 10. Xem danh sách nhân sự của một phòng ban
 * GET /api/v1/departments/{id}/users (Quyền ADMIN, MANAGER)
 */
export async function getDepartmentUsers(departmentId: string): Promise<DepartmentStaffUser[]> {
  try {
    const res = await managerRequest<any>(
      `/api/v1/departments/${encodeURIComponent(departmentId)}/users`,
      {
        method: 'GET',
      }
    );
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.content)) return res.content;
    if (Array.isArray(res?.data)) return res.data;
    return [];
  } catch (err) {
    console.warn(`Lỗi khi tải users của phòng ban ${departmentId}:`, err);
    return [];
  }
}

/**
 * 11. Gán danh sách nhân sự vào phòng ban
 * POST /api/v1/departments/{id}/users (Quyền ADMIN)
 */
export async function addDepartmentUsers(
  departmentId: string,
  userIds: string[]
): Promise<any> {
  if (!departmentId || !departmentId.trim()) {
    throw new ApiError('Thiếu mã cơ quan phụ trách.');
  }
  const cleanUserIds = Array.isArray(userIds) ? userIds.map((u) => (u || '').trim()).filter(Boolean) : [];
  if (cleanUserIds.length === 0) {
    throw new ApiError('Vui lòng chọn ít nhất 1 cán bộ để gán vào cơ quan phụ trách.');
  }
  return managerRequest<any>(
    `/api/v1/departments/${encodeURIComponent(departmentId)}/users`,
    {
      method: 'POST',
      body: JSON.stringify({ userIds: cleanUserIds }),
    }
  );
}

/**
 * 12. Xóa nhân sự khỏi phòng ban
 * DELETE /api/v1/departments/{id}/users/{userId} (Quyền ADMIN)
 */
export async function removeDepartmentUser(
  departmentId: string,
  userId: string
): Promise<void> {
  await managerRequest<void>(
    `/api/v1/departments/${encodeURIComponent(departmentId)}/users/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
    }
  );
}

/**
 * 13. Lấy danh sách quy trình các bước theo danh sách subCategoryIds
 * GET /api/v1/admin/steps/sub-category?subCategoryIds=...
 */
export async function getStepsBySubCategories(
  subCategoryIds: string[]
): Promise<Array<{
  stepId: string;
  subCategoryId: string;
  stepName: string;
  description: string;
  duration: number;
  requiredSpecialtyId?: string | null;
  requiredSpecialtyName?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
  subSteps?: SubStepItem[];
}>> {
  const validIds = Array.from(new Set((subCategoryIds || []).map((id) => (id || '').trim()).filter(Boolean)));
  if (validIds.length === 0) return [];

  const query = new URLSearchParams();
  validIds.forEach((id) => query.append('subCategoryIds', id));

  try {
    const res = await managerRequest<any>(
      `/api/v1/admin/steps/sub-category?${query.toString()}`,
      {
        method: 'GET',
      }
    );
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res?.content)
      ? res.content
      : Array.isArray(res?.data)
      ? res.data
      : [];
    registerTemplateStepsCache(list);
    return list;
  } catch (err: any) {
    try {
      const fallback = await managerRequest<any>(
        `/api/v1/steps/sub-category?${query.toString()}`,
        { method: 'GET' }
      );
      const list = Array.isArray(fallback)
        ? fallback
        : Array.isArray(fallback?.content)
        ? fallback.content
        : Array.isArray(fallback?.data)
        ? fallback.data
        : [];
      if (list.length > 0) {
        registerTemplateStepsCache(list);
        return list;
      }
    } catch {
      // Ignored
    }
    console.warn(`Lỗi khi tải quy trình của danh sách subCategoryIds (${validIds.join(', ')}):`, err);
    return [];
  }
}

export async function getStepsBySubCategory(
  subCategoryId: string
): Promise<Array<{
  stepId: string;
  subCategoryId: string;
  stepName: string;
  description: string;
  duration: number;
  requiredSpecialtyId?: string | null;
  requiredSpecialtyName?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
  subSteps?: SubStepItem[];
}>> {
  if (!subCategoryId || !subCategoryId.trim()) return [];
  return getStepsBySubCategories([subCategoryId.trim()]);
}

/**
 * 13.1. Lấy danh sách nhân viên (STAFF) của phòng ban theo danh sách SubCategory và địa bàn (tùy chọn)
 * GET /api/v1/departments/staffs/by-sub-category?subCategoryIds=...&province=...&ward=...
 */
export async function getDepartmentStaffsBySubCategories(params: {
  subCategoryIds?: string[];
  subCategoryId?: string;
  province?: string;
  ward?: string;
}): Promise<DepartmentStaffUser[]> {
  const rawIds: string[] = [];
  if (Array.isArray(params.subCategoryIds)) {
    rawIds.push(...params.subCategoryIds);
  }
  if (params.subCategoryId) {
    rawIds.push(params.subCategoryId);
  }
  const validIds = Array.from(new Set(rawIds.map((id) => (id || '').trim()).filter(Boolean)));
  if (validIds.length === 0) return [];

  const query = new URLSearchParams();
  validIds.forEach((id) => query.append('subCategoryIds', id));

  if (params.province && params.province.trim()) {
    query.append('province', params.province.trim());
  }
  if (params.ward && params.ward.trim()) {
    query.append('ward', params.ward.trim());
  }

  try {
    const res = await managerRequest<any>(
      `/api/v1/departments/staffs/by-sub-category?${query.toString()}`,
      {
        method: 'GET',
      }
    );
    const rawList: any[] = Array.isArray(res)
      ? res
      : Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.content)
          ? res.content
          : [];

    return rawList
      .map((u: any) => ({
        userId: u.userId || u.id,
        id: u.userId || u.id,
        email: u.email || '',
        fullName: u.fullName || u.name || 'Cán bộ',
        phoneNumber: u.phoneNumber || u.phone || '',
        role: u.roleName || u.role || 'STAFF',
        roleName: u.roleName || u.role || 'STAFF',
        status: u.status || 'ACTIVE',
        joinedAt: u.joinedAt,
        departmentId: u.departmentId,
        departmentName: u.departmentName,
        isAvailable: u.isAvailable,
        completedTasksCount: u.completedTasksCount,
        specialties: Array.isArray(u.specialties) ? u.specialties : undefined,
        lastLoginLatitude: u.lastLoginLatitude,
        lastLoginLongitude: u.lastLoginLongitude,
      }))
      .filter((u) => Boolean(u.userId));
  } catch (err) {
    console.warn(
      `Lỗi khi tải danh sách cán bộ theo subCategoryIds=[${validIds.join(', ')}], province=${params.province || ''}, ward=${params.ward || ''}:`,
      err
    );
    return [];
  }
}

export async function getDepartmentStaffsBySubCategory(params: {
  subCategoryId: string;
  province?: string;
  ward?: string;
}): Promise<DepartmentStaffUser[]> {
  return getDepartmentStaffsBySubCategories({
    subCategoryIds: [params.subCategoryId],
    province: params.province,
    ward: params.ward,
  });
}

/**
 * 14. Cập nhật trạng thái một bước xử lý (Manager duyệt hoặc yêu cầu xử lý lại)
 * PUT /api/v1/manager/tickets/steps/{stepId}/status?status=COMPLETED|IN_PROGRESS&note=...
 * Lưu ý: stepId trong path là id của bước trong ticket (st.id), KHÔNG dùng stepId (template)
 * Khi yêu cầu làm lại (IN_PROGRESS), BE yêu cầu truyền ghi chú `note`.
 */
export async function updateTicketStepStatus(
  stepId: string,
  status: string,
  note?: string
): Promise<TicketStep> {
  const qs = new URLSearchParams({ status });
  const cleanNote = note?.trim();
  if (cleanNote) {
    qs.set('note', cleanNote);
  }
  return managerRequest<TicketStep>(
    `/api/v1/manager/tickets/steps/${encodeURIComponent(stepId)}/status?${qs.toString()}`,
    {
      method: 'PUT',
      ...(cleanNote ? { body: JSON.stringify({ note: cleanNote }) } : {}),
    }
  );
}

/**
 * 15. Xóa mềm một bước xử lý
 * DELETE /api/v1/ticket-steps/{id}
 */
export async function deleteTicketStep(
  id: string
): Promise<void> {
  await managerRequest<void>(
    `/api/v1/ticket-steps/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    }
  );
}

/**
 * 16. Lấy danh sách các bước xử lý của một vé
 * GET /api/v1/ticket-steps/ticket/{ticketId} (hoặc fallback GET /api/v1/tickets/{ticketId}/steps)
 */
export async function getTicketSteps(ticketId: string): Promise<TicketStep[]> {
  const normalizeList = (raw: any): TicketStep[] => {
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
    const res = await managerRequest<any>(
      `/api/v1/ticket-steps/ticket/${encodeURIComponent(ticketId)}`,
      { method: 'GET' }
    );
    return normalizeList(res);
  } catch (err: any) {
    if (err?.status === 404) {
      try {
        const fallback = await managerRequest<any>(
          `/api/v1/tickets/${encodeURIComponent(ticketId)}/steps`,
          { method: 'GET' }
        );
        return normalizeList(fallback);
      } catch {
        // Fallback failed
      }
    }
    console.warn(`Lỗi khi tải danh sách bước xử lý của vé ${ticketId}:`, err);
    return [];
  }
}

/**
 * 17. Lấy thông tin chi tiết một vé theo ID từ các API danh sách của Manager
 * (GET /api/v1/manager/tickets & GET /api/v1/manager/tickets/initiated)
 */
export async function getTicketById(ticketId: string): Promise<ManagerTicketItem> {
  try {
    const page = await getManagerTickets({ size: 100 });
    const found = page.content?.find((t) => (t.id || t.ticketId) === ticketId);
    if (found) return normalizeManagerTicket(found);
  } catch {
    // ignore
  }

  try {
    const initRes = await getManagerInitiatedTickets({ page: 0, size: 100 });
    const initList: any[] = Array.isArray(initRes)
      ? initRes
      : Array.isArray((initRes as any)?.content)
        ? (initRes as any).content
        : Array.isArray((initRes as any)?.data)
          ? (initRes as any).data
          : [];
    const foundInit = initList.find((t) => (t.id || t.ticketId) === ticketId);
    if (foundInit) return normalizeManagerTicket(foundInit);
  } catch {
    // ignore
  }

  throw new Error('Không tìm thấy thông tin hồ sơ.');
}

/**
 * 18. Upload bằng chứng xử lý cho bước
 * POST /api/v1/ticket-steps/{stepId}/evidences?resolutionNote=...
 * Body: FormData (files)
 * Tự động chuyển bước sang RESOLVED theo mô tả backend
 */
export async function uploadStepEvidence(
  stepId: string,
  files: File[],
  resolutionNote?: string
): Promise<TicketStepEvidence[]> {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('files', file);
  });

  const query = resolutionNote ? `?resolutionNote=${encodeURIComponent(resolutionNote)}` : '';
  const res = await managerRequest<any>(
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
 * 19. Lấy toàn bộ vé có người xử lý thuộc phòng ban của Manager
 * GET /api/v1/manager/tickets
 * Trả về danh sách phân trang toàn bộ thông tin vé và tất cả các bước xử lý (ticket steps)
 */
export async function getManagerTickets(params?: {
  departmentId?: string;
  page?: number;
  size?: number;
  sort?: string[];
}): Promise<PageManagerTickets> {
  const query = new URLSearchParams();
  if (params?.departmentId) query.append('departmentId', params.departmentId);
  if (params?.page !== undefined) query.append('page', params.page.toString());
  if (params?.size !== undefined) query.append('size', params.size.toString());
  if (params?.sort && params.sort.length > 0) {
    params.sort.forEach((s) => query.append('sort', s));
  }

  const qs = query.toString() ? `?${query.toString()}` : '';
  let res = await managerRequest<any>(`/api/v1/manager/tickets${qs}`, {
    method: 'GET',
  });

  if (Array.isArray(res)) {
    const content = res.map(normalizeManagerTicket);
    return {
      content,
      totalPages: 1,
      totalElements: content.length,
      size: content.length,
      number: 0,
    };
  }
  if (Array.isArray(res?.content)) {
    res = { ...res, content: res.content.map(normalizeManagerTicket) };
  }
  return res as PageManagerTickets;
}

/**
 * 20. Lấy danh sách vé đang ở trạng thái RESOLVED kèm toàn bộ Ticket Step
 * GET /api/v1/manager/tickets/resolved
 */
export async function getManagerResolvedTickets(params?: {
  page?: number;
  size?: number;
}): Promise<PageManagerTickets> {
  const query = new URLSearchParams();
  if (params?.page !== undefined) query.append('page', params.page.toString());
  if (params?.size !== undefined) query.append('size', params.size.toString());

  const qs = query.toString() ? `?${query.toString()}` : '';
  let res = await managerRequest<any>(`/api/v1/manager/tickets/resolved${qs}`, {
    method: 'GET',
  });

  if (Array.isArray(res)) {
    const content = res.map(normalizeManagerTicket);
    return {
      content,
      totalPages: 1,
      totalElements: content.length,
      size: content.length,
      number: 0,
    };
  }
  if (Array.isArray(res?.content)) {
    res = { ...res, content: res.content.map(normalizeManagerTicket) };
  }
  return res as PageManagerTickets;
}


/**
 * Kiểm tra hồ sơ có đang ở trạng thái SOS khẩn cấp chưa đóng hay không
 */
export function isManagerTicketSosActive(ticket?: Partial<ManagerTicketItem> | null): boolean {
  if (!ticket) return false;
  const st = (ticket.status || '').trim().toUpperCase();
  if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(st)) return false;
  const anyTicket = ticket as any;
  return Boolean(
    ticket.isLifeThreatening === true ||
      anyTicket.lifeThreatening === true ||
      anyTicket.isSos === true ||
      anyTicket.sos === true
  );
}

/**
 * Tải toàn bộ các trang từ một endpoint phân trang của Manager
 */
export async function fetchAllManagerTicketPages(
  fetcher: (page: number, size: number) => Promise<PageManagerTickets>,
  pageSize = 100,
  maxPages = 20
): Promise<ManagerTicketItem[]> {
  const firstPage = await fetcher(0, pageSize);
  const firstList = Array.isArray(firstPage?.content)
    ? firstPage.content
    : Array.isArray(firstPage as any)
    ? (firstPage as any)
    : [];

  const totalPages = Math.min(Number(firstPage?.totalPages || 1), maxPages);
  if (totalPages <= 1) {
    return firstList.map(normalizeManagerTicket);
  }

  const pagePromises: Promise<PageManagerTickets>[] = [];
  for (let p = 1; p < totalPages; p += 1) {
    pagePromises.push(fetcher(p, pageSize));
  }

  const settled = await Promise.allSettled(pagePromises);
  const combined: ManagerTicketItem[] = [...firstList];
  settled.forEach((res) => {
    if (res.status === 'fulfilled' && res.value) {
      const items = Array.isArray(res.value.content)
        ? res.value.content
        : Array.isArray(res.value as any)
        ? (res.value as any)
        : [];
      combined.push(...items);
    }
  });

  return combined.map(normalizeManagerTicket);
}

/**
 * Tải đầy đủ 100% hồ sơ thuộc phạm vi quản lý của Manager từ cả 4 nguồn:
 * - GET /api/v1/manager/tickets/department (toàn bộ hồ sơ thuộc phòng ban, gồm cả REJECTED / CANCELLED chưa có bước xử lý)
 * - GET /api/v1/manager/tickets (hồ sơ đã có bước xử lý thuộc cơ quan kèm chi tiết steps)
 * - GET /api/v1/manager/tickets/initiated (hồ sơ mới khởi tạo chờ duyệt & điều phối)
 * - GET /api/v1/manager/tickets/resolved (hồ sơ đã giải quyết chờ nghiệm thu)
 * Tự động gộp trùng lặp theo ID và ưu tiên đưa hồ sơ đang SOS lên đầu.
 */
export async function fetchAllManagerTicketsComplete(options?: {
  departmentId?: string;
  includeInitiated?: boolean;
  includeResolved?: boolean;
}): Promise<ManagerTicketItem[]> {
  const includeInitiated = options?.includeInitiated !== false;
  const includeResolved = options?.includeResolved !== false;

  const [deptAllRes, deptStepsRes, initRes, resolvedRes] = await Promise.allSettled([
    fetchAllManagerTicketPages((page, size) =>
      getManagerDepartmentTickets({
        departmentId: options?.departmentId || undefined,
        page,
        size,
      })
    ),
    fetchAllManagerTicketPages((page, size) =>
      getManagerTickets({
        departmentId: options?.departmentId || undefined,
        page,
        size,
      })
    ),
    includeInitiated
      ? fetchAllManagerTicketPages((page, size) => getManagerInitiatedTickets({ page, size }))
      : Promise.resolve([] as ManagerTicketItem[]),
    includeResolved
      ? fetchAllManagerTicketPages((page, size) => getManagerResolvedTickets({ page, size }))
      : Promise.resolve([] as ManagerTicketItem[]),
  ]);

  const map = new Map<string, ManagerTicketItem>();
  const mergeTicket = (item: ManagerTicketItem) => {
    const normalized = normalizeManagerTicket(item);
    const key = (normalized.id || normalized.ticketId || '').trim();
    if (!key) return;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, normalized);
      return;
    }
    const mergedSteps =
      Array.isArray(normalized.steps) && normalized.steps.length > 0
        ? normalized.steps
        : existing.steps;
    const mergedImages =
      Array.isArray(normalized.imageUrls) && normalized.imageUrls.length > 0
        ? normalized.imageUrls
        : existing.imageUrls;

    map.set(
      key,
      normalizeManagerTicket({
        ...existing,
        ...normalized,
        status: normalized.status || existing.status,
        reviewNote: normalized.reviewNote || existing.reviewNote,
        isLifeThreatening: Boolean(existing.isLifeThreatening || normalized.isLifeThreatening),
        steps: mergedSteps,
        imageUrls: mergedImages,
        imageUrl: normalized.imageUrl || existing.imageUrl,
        assigneeId: normalized.assigneeId || existing.assigneeId,
        assigneeName: normalized.assigneeName || existing.assigneeName,
        departmentId: normalized.departmentId || existing.departmentId,
        departmentName: normalized.departmentName || existing.departmentName,
      })
    );
  };

  // Gộp /tickets/department trước để phủ đủ 100% vé phòng ban (gồm REJECTED / CANCELLED),
  // sau đó bồi đắp chi tiết steps từ initiated, resolved và /manager/tickets
  if (deptAllRes.status === 'fulfilled') deptAllRes.value.forEach(mergeTicket);
  if (initRes.status === 'fulfilled') initRes.value.forEach(mergeTicket);
  if (resolvedRes.status === 'fulfilled') resolvedRes.value.forEach(mergeTicket);
  if (deptStepsRes.status === 'fulfilled') deptStepsRes.value.forEach(mergeTicket);

  const all = Array.from(map.values());
  all.sort((a, b) => {
    const aSos = isManagerTicketSosActive(a) ? 1 : 0;
    const bSos = isManagerTicketSosActive(b) ? 1 : 0;
    if (aSos !== bSos) return bSos - aSos;
    const aTime = parseBackendDate(a.createdAt)?.getTime() ?? 0;
    const bTime = parseBackendDate(b.createdAt)?.getTime() ?? 0;
    return bTime - aTime;
  });

  return all;
}

/**
 * 21. Lấy toàn bộ danh sách vé theo phòng ban (Dành cho Manager và Admin)
 * GET /api/v1/manager/tickets/department (departmentId tùy chọn với Manager)
 */
export async function getManagerDepartmentTickets(params?: {
  departmentId?: string;
  priority?: string;
  status?: string;
  page?: number;
  size?: number;
}): Promise<PageManagerTickets> {
  const query = new URLSearchParams();
  if (params?.departmentId) query.append('departmentId', params.departmentId);
  if (params?.priority) query.append('priority', params.priority);
  if (params?.status) query.append('status', params.status);
  if (params?.page !== undefined) query.append('page', params.page.toString());
  if (params?.size !== undefined) query.append('size', params.size.toString());

  const qs = query.toString() ? `?${query.toString()}` : '';
  const res = await managerRequest<any>(`/api/v1/manager/tickets/department${qs}`, {
    method: 'GET',
  });

  if (Array.isArray(res)) {
    const content = res.map(normalizeManagerTicket);
    return {
      content,
      totalPages: 1,
      totalElements: content.length,
      size: content.length,
      number: 0,
    };
  }
  if (res?.content && Array.isArray(res.content)) {
    return {
      ...res,
      content: res.content.map(normalizeManagerTicket),
    } as PageManagerTickets;
  }
  if (Array.isArray(res?.data)) {
    const content = res.data.map(normalizeManagerTicket);
    return {
      content,
      totalPages: 1,
      totalElements: content.length,
      size: content.length,
      number: 0,
    };
  }
  return {
    content: [],
    totalPages: 0,
    totalElements: 0,
    size: 0,
    number: 0,
  };
}

/**
 * Alias tương thích ngược cho Admin/Manager khi lọc theo 1 departmentId cụ thể
 */
export async function getDepartmentTicketsForAdmin(params: {
  departmentId: string;
  priority?: string;
  status?: string;
  page?: number;
  size?: number;
}): Promise<PageManagerTickets> {
  return getManagerDepartmentTickets(params);
}
