import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError, ApiResponse } from './auth';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

export interface SpecialtyItem {
  specialtyId: string;
  id?: string;
  name: string;
  description?: string;
  isActive?: boolean;
  active?: boolean;
  isDeleted?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateSpecialtyPayload {
  name: string;
  description?: string;
  isActive?: boolean;
}

export interface UpdateSpecialtyPayload {
  name?: string;
  description?: string;
  isActive?: boolean;
}

export interface StaffDispatchProfile {
  staffId?: string;
  userId?: string;
  fullName?: string;
  email?: string;
  phoneNumber?: string;
  status?: string;
  isAvailable: boolean;
  completedTasksCount: number;
  lastLoginLatitude?: number | null;
  lastLoginLongitude?: number | null;
  departmentId?: string;
  departmentName?: string;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string;
  specialties: SpecialtyItem[];
}

export interface StaffLocationResponse {
  lastLoginLatitude?: number | null;
  lastLoginLongitude?: number | null;
  latitude?: number | null;
  longitude?: number | null;
}

// ==================== GIAI ĐOẠN 3: SMART DISPATCH ====================

export type SmartDispatchStrategy =
  | 'THIRD_PARTY_DIRECT'
  | 'SMART_SCORING_3_TIER'
  | 'QUEUE_WAIT_FALLBACK'
  | 'SOS_QUEUE_WAIT_FALLBACK'
  | string;

export interface SmartDispatchCandidate {
  rank: number;
  userId: string;
  staffId?: string;
  fullName: string;
  email?: string;
  phoneNumber?: string;
  departmentId?: string;
  departmentName?: string;
  isAvailable: boolean;
  activeStepsCount: number;
  monthlyCompletedStepsCount: number;
  completedTasksCount?: number;
  distanceMeters?: number | null;
  specialties?: SpecialtyItem[];
  // V52 Phase 2 Fallback fields
  inProgressTicketsCount?: number;
  queuedTicketsCount?: number;
  activeSosTicketsCount?: number;
  estimatedInProgressRemainingMinutes?: number | null;
  estimatedQueuedMinutes?: number | null;
  estimatedTotalWaitMinutes?: number | null;
  referenceTicketDistanceMeters?: number | null;
  referenceTicketId?: string | null;
  willQueueOnAssign?: boolean;
}

export interface SmartDispatchRecommendation {
  dispatchStrategy: SmartDispatchStrategy;
  matched: boolean;
  isLifeThreatening?: boolean;
  workloadMonth?: string | null;
  departmentId?: string;
  departmentName?: string;
  stepId?: string | null;
  selectedCandidate: SmartDispatchCandidate | null;
  candidates: SmartDispatchCandidate[];
}

export interface SmartDispatchRecommendParams {
  departmentId: string;
  stepId?: string;
  latitude?: number | null;
  longitude?: number | null;
  excludedStaffIds?: string[];
  isLifeThreatening?: boolean;
  limit?: number;
}

function toFiniteNumberOrNull(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeSmartDispatchCandidate(raw: any, idx: number): SmartDispatchCandidate {
  const uid = String(raw?.userId || raw?.staffId || raw?.id || '');
  return {
    rank: Number(raw?.rank ?? idx + 1),
    userId: uid,
    staffId: String(raw?.staffId || uid),
    fullName: String(raw?.fullName || raw?.staffName || raw?.name || 'Đội hiện trường').trim(),
    email: raw?.email ?? '',
    phoneNumber: raw?.phoneNumber ?? raw?.phone ?? '',
    departmentId: raw?.departmentId ?? undefined,
    departmentName: raw?.departmentName ?? undefined,
    isAvailable: raw?.isAvailable !== false,
    activeStepsCount: Number(raw?.activeStepsCount ?? 0),
    monthlyCompletedStepsCount: Number(raw?.monthlyCompletedStepsCount ?? 0),
    completedTasksCount:
      raw?.completedTasksCount != null ? Number(raw.completedTasksCount) : undefined,
    distanceMeters: toFiniteNumberOrNull(raw?.distanceMeters),
    specialties: Array.isArray(raw?.specialties)
      ? raw.specialties.map(normalizeSpecialty)
      : undefined,
    inProgressTicketsCount:
      raw?.inProgressTicketsCount != null ? Number(raw.inProgressTicketsCount) : undefined,
    queuedTicketsCount:
      raw?.queuedTicketsCount != null ? Number(raw.queuedTicketsCount) : undefined,
    activeSosTicketsCount:
      raw?.activeSosTicketsCount != null ? Number(raw.activeSosTicketsCount) : undefined,
    estimatedInProgressRemainingMinutes: toFiniteNumberOrNull(
      raw?.estimatedInProgressRemainingMinutes
    ),
    estimatedQueuedMinutes: toFiniteNumberOrNull(raw?.estimatedQueuedMinutes),
    estimatedTotalWaitMinutes: toFiniteNumberOrNull(raw?.estimatedTotalWaitMinutes),
    referenceTicketDistanceMeters: toFiniteNumberOrNull(raw?.referenceTicketDistanceMeters),
    referenceTicketId: raw?.referenceTicketId ? String(raw.referenceTicketId) : null,
    willQueueOnAssign:
      typeof raw?.willQueueOnAssign === 'boolean' ? raw.willQueueOnAssign : undefined,
  };
}

function normalizeSpecialty(raw: any): SpecialtyItem {
  const id = String(raw?.specialtyId || raw?.id || '');
  const isAct =
    typeof raw?.isActive === 'boolean'
      ? raw.isActive
      : typeof raw?.active === 'boolean'
      ? raw.active
      : true;
  return {
    ...raw,
    specialtyId: id,
    id,
    name: String(raw?.name || '').trim(),
    description: raw?.description ?? '',
    isActive: isAct,
    active: isAct,
  };
}

async function specialtyRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const url = `${BASE_URL}${path}`;
  const token = getAccessToken();

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng.');
  }

  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  let message = payload?.message || `Yêu cầu thất bại (${response.status})`;
  const errorCode = (payload as any)?.errorCode || '';

  if (errorCode === 'SPECIALTY_NAME_EXISTS' || response.status === 409) {
    message = payload?.message || 'Tên chuyên môn đã tồn tại trong hệ thống.';
  } else if (errorCode === 'SPECIALTY_NOT_FOUND') {
    message = payload?.message || 'Không tìm thấy chuyên môn hoặc chuyên môn đã bị vô hiệu hóa.';
  } else if (response.status === 403) {
    message = payload?.message || 'Bạn không có quyền thực hiện thao tác này trên phòng ban/đội này.';
  }

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(message, response.status, payload);
  }

  return payload || { success: true };
}

/**
 * 1. Lấy danh sách chuyên môn (ADMIN, MANAGER, STAFF)
 * GET /api/v1/admin/specialties?activeOnly=true|false
 */
export async function getSpecialties(activeOnly?: boolean): Promise<SpecialtyItem[]> {
  const qs = activeOnly !== undefined ? `?activeOnly=${activeOnly ? 'true' : 'false'}` : '';
  const res = await specialtyRequest<SpecialtyItem[] | { content?: SpecialtyItem[] }>(
    `/api/v1/admin/specialties${qs}`,
    { method: 'GET' }
  );
  const raw = res.data;
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as any)?.content) ? (raw as any).content : [];
  return list.map(normalizeSpecialty);
}

/**
 * 2. Lấy chi tiết một chuyên môn theo ID
 * GET /api/v1/admin/specialties/{id}
 */
export async function getSpecialtyById(id: string): Promise<SpecialtyItem> {
  const res = await specialtyRequest<SpecialtyItem>(
    `/api/v1/admin/specialties/${encodeURIComponent(id)}`,
    { method: 'GET' }
  );
  return normalizeSpecialty(res.data);
}

/**
 * 3. Tạo mới danh mục chuyên môn (ADMIN)
 * POST /api/v1/admin/specialties
 */
export async function createSpecialty(payload: CreateSpecialtyPayload): Promise<SpecialtyItem> {
  const res = await specialtyRequest<SpecialtyItem>('/api/v1/admin/specialties', {
    method: 'POST',
    body: JSON.stringify({
      name: payload.name.trim(),
      description: payload.description?.trim() || '',
      isActive: payload.isActive ?? true,
    }),
  });
  return normalizeSpecialty(res.data);
}

/**
 * 4. Cập nhật chuyên môn (ADMIN)
 * PUT /api/v1/admin/specialties/{id}
 */
export async function updateSpecialty(
  id: string,
  payload: UpdateSpecialtyPayload
): Promise<SpecialtyItem> {
  const body: Record<string, any> = {};
  if (payload.name !== undefined) body.name = payload.name.trim();
  if (payload.description !== undefined) body.description = payload.description.trim();
  if (payload.isActive !== undefined) body.isActive = payload.isActive;

  const res = await specialtyRequest<SpecialtyItem>(
    `/api/v1/admin/specialties/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(body),
    }
  );
  return normalizeSpecialty(res.data);
}

/**
 * 5. Xóa mềm chuyên môn (ADMIN)
 * DELETE /api/v1/admin/specialties/{id}
 */
export async function deleteSpecialty(id: string): Promise<void> {
  await specialtyRequest<void>(`/api/v1/admin/specialties/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * 6. Xem hồ sơ điều phối của Đội (ADMIN, MANAGER cùng phòng ban, STAFF chính mình)
 * GET /api/v1/staffs/{staffId}/dispatch-profile
 */
export async function getStaffDispatchProfile(staffId: string): Promise<StaffDispatchProfile> {
  const res = await specialtyRequest<StaffDispatchProfile>(
    `/api/v1/staffs/${encodeURIComponent(staffId)}/dispatch-profile`,
    { method: 'GET' }
  );
  const d = (res.data || {}) as any;
  return {
    ...d,
    staffId: d.staffId || d.userId || staffId,
    userId: d.userId || d.staffId || staffId,
    isAvailable: d.isAvailable !== false,
    completedTasksCount: Number(d.completedTasksCount ?? 0),
    lastLoginLatitude: d.lastLoginLatitude ?? null,
    lastLoginLongitude: d.lastLoginLongitude ?? null,
    specialties: Array.isArray(d.specialties) ? d.specialties.map(normalizeSpecialty) : [],
  };
}

/**
 * 7. Gán hoặc thay thế toàn bộ danh sách chuyên môn của Đội (ADMIN, MANAGER cùng phòng ban)
 * PUT /api/v1/staffs/{staffId}/specialties
 */
export async function updateStaffSpecialties(
  staffId: string,
  specialtyIds: string[]
): Promise<StaffDispatchProfile> {
  const res = await specialtyRequest<StaffDispatchProfile>(
    `/api/v1/staffs/${encodeURIComponent(staffId)}/specialties`,
    {
      method: 'PUT',
      body: JSON.stringify({ specialtyIds }),
    }
  );
  const d = (res.data || {}) as any;
  return {
    ...d,
    staffId: d.staffId || d.userId || staffId,
    isAvailable: d.isAvailable !== false,
    completedTasksCount: Number(d.completedTasksCount ?? 0),
    specialties: Array.isArray(d.specialties) ? d.specialties.map(normalizeSpecialty) : [],
  };
}

/**
 * 8. Bật/tắt thủ công trạng thái rảnh/bận (isAvailable) của Đội (ADMIN, MANAGER cùng phòng ban)
 * PATCH /api/v1/staffs/{staffId}/availability
 */
export async function updateStaffAvailability(
  staffId: string,
  isAvailable: boolean
): Promise<StaffDispatchProfile> {
  const res = await specialtyRequest<StaffDispatchProfile>(
    `/api/v1/staffs/${encodeURIComponent(staffId)}/availability`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isAvailable }),
    }
  );
  const d = (res.data || {}) as any;
  return {
    ...d,
    staffId: d.staffId || d.userId || staffId,
    isAvailable: typeof d.isAvailable === 'boolean' ? d.isAvailable : isAvailable,
    completedTasksCount: Number(d.completedTasksCount ?? 0),
    specialties: Array.isArray(d.specialties) ? d.specialties.map(normalizeSpecialty) : [],
  };
}

/**
 * 9. Đội tự cập nhật tọa độ hoạt động gần nhất (STAFF)
 * PATCH /api/v1/staffs/location
 */
export async function updateMyStaffLocation(
  latitude: number,
  longitude: number
): Promise<StaffLocationResponse> {
  const res = await specialtyRequest<StaffLocationResponse>('/api/v1/staffs/location', {
    method: 'PATCH',
    body: JSON.stringify({ latitude, longitude }),
  });
  return res.data || { lastLoginLatitude: latitude, lastLoginLongitude: longitude };
}

/**
 * 10. Giai đoạn 3 — Gợi ý điều phối Đội thi công thông minh (ADMIN, MANAGER)
 * GET /api/v1/staffs/dispatch/recommend
 */
export async function recommendStaffForDispatch(
  params: SmartDispatchRecommendParams
): Promise<SmartDispatchRecommendation> {
  const deptId = (params?.departmentId || '').trim();
  if (!deptId) {
    throw new ApiError('Thiếu mã phòng ban (departmentId) để gợi ý điều phối.');
  }

  const qs = new URLSearchParams();
  qs.append('departmentId', deptId);

  if (params.stepId && params.stepId.trim()) {
    qs.append('stepId', params.stepId.trim());
  }

  // BE yêu cầu latitude và longitude phải truyền theo cặp hợp lệ
  const latNum =
    params.latitude !== null && params.latitude !== undefined ? Number(params.latitude) : NaN;
  const lngNum =
    params.longitude !== null && params.longitude !== undefined ? Number(params.longitude) : NaN;
  if (
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lngNum >= -180 &&
    lngNum <= 180
  ) {
    qs.append('latitude', String(latNum));
    qs.append('longitude', String(lngNum));
  }

  if (Array.isArray(params.excludedStaffIds) && params.excludedStaffIds.length > 0) {
    const cleanExcluded = Array.from(
      new Set(params.excludedStaffIds.map((x) => (x || '').trim()).filter(Boolean))
    );
    cleanExcluded.forEach((id) => qs.append('excludedStaffIds', id));
  }

  if (typeof params.isLifeThreatening === 'boolean') {
    qs.append('isLifeThreatening', params.isLifeThreatening ? 'true' : 'false');
  }

  const limitNum = params.limit != null ? Math.min(50, Math.max(1, Math.round(params.limit))) : 5;
  qs.append('limit', String(limitNum));

  const res = await specialtyRequest<any>(`/api/v1/staffs/dispatch/recommend?${qs.toString()}`, {
    method: 'GET',
  });
  const d = res.data || {};
  const rawCandidates = Array.isArray(d.candidates) ? d.candidates : [];
  const candidates = rawCandidates.map(normalizeSmartDispatchCandidate);
  const selectedCandidate = d.selectedCandidate
    ? normalizeSmartDispatchCandidate(d.selectedCandidate, 0)
    : candidates[0] || null;

  return {
    dispatchStrategy: String(d.dispatchStrategy || 'SMART_SCORING_3_TIER'),
    matched: typeof d.matched === 'boolean' ? d.matched : candidates.length > 0,
    isLifeThreatening:
      typeof d.isLifeThreatening === 'boolean'
        ? d.isLifeThreatening
        : Boolean(params.isLifeThreatening),
    workloadMonth: d.workloadMonth ?? null,
    departmentId: d.departmentId || deptId,
    departmentName: d.departmentName ?? undefined,
    stepId: d.stepId ?? params.stepId ?? null,
    selectedCandidate,
    candidates,
  };
}
