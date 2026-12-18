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
