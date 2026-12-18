import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError, ApiResponse } from './auth';
import { PageableResponse } from './routingRules';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

export type ManagementLevel = 'WARD' | 'CITY' | 'THIRD_PARTY';

export interface DepartmentItem {
  departmentId: string;
  name: string;
  managementLevel?: ManagementLevel | string;
  level?: ManagementLevel | string;
  contactEmail: string;
  phoneNumber: string;
  officerCount?: number;
  isActive?: boolean;
}

export function normalizeManagementLevel(
  level?: string | null
): ManagementLevel {
  const upper = (level || '').trim().toUpperCase();
  if (upper === 'CITY') return 'CITY';
  if (upper === 'THIRD_PARTY') return 'THIRD_PARTY';
  return 'WARD';
}

export function formatDepartmentLevel(level?: string | null): string {
  const upper = (level || '').trim().toUpperCase();
  if (upper === 'CITY') return 'Cấp Thành phố';
  if (upper === 'THIRD_PARTY') return 'Đơn vị bên thứ 3';
  if (upper === 'WARD') return 'Cấp Phường / Xã';
  return level || 'Cấp Phường / Xã';
}

export interface CreateDepartmentPayload {
  name: string;
  managementLevel?: ManagementLevel | string;
  level?: string;
  contactEmail: string;
  phoneNumber: string;
}

export interface UpdateDepartmentPayload {
  name?: string;
  managementLevel?: ManagementLevel | string;
  level?: string;
  contactEmail?: string;
  phoneNumber?: string;
  isActive?: boolean;
}

export interface DepartmentFilter {
  activeOnly?: boolean;
  page?: number;
  size?: number;
  sort?: string[];
}

async function departmentRequest<T>(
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
  } catch (err: any) {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng.');
  }

  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  const errorCode = (payload as any)?.errorCode || '';
  let message = payload?.message || `Yêu cầu thất bại (${response.status})`;

  if (errorCode === 'DEPARTMENT_NAME_EXISTS') {
    message = payload?.message || 'Tên cơ quan phụ trách đã tồn tại trong hệ thống.';
  } else if (errorCode === 'THIRD_PARTY_SINGLE_STAFF_LIMIT') {
    message =
      payload?.message ||
      'Đơn vị bên thứ 3 (THIRD_PARTY) chỉ được phép có tối đa 1 tài khoản Đội (STAFF) đang hoạt động.';
  }

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(message, response.status, payload);
  }

  return payload || { success: true };
}

/**
 * 1. Cập nhật thông tin cơ quan phụ trách
 * PUT /api/v1/departments/{id}
 */
export async function updateDepartment(
  id: string,
  payload: UpdateDepartmentPayload
): Promise<DepartmentItem> {
  const res = await departmentRequest<DepartmentItem>(
    `/api/v1/departments/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  return res.data as DepartmentItem;
}

/**
 * 2. Tạo mới cơ quan phụ trách
 * POST /api/v1/departments
 */
export async function createDepartment(
  payload: CreateDepartmentPayload
): Promise<DepartmentItem> {
  const resolvedLevel = payload.managementLevel || payload.level || 'WARD';
  const body: Record<string, any> = {
    name: payload.name.trim(),
    contactEmail: payload.contactEmail.trim(),
    phoneNumber: payload.phoneNumber.trim(),
    managementLevel: resolvedLevel,
  };
  const res = await departmentRequest<DepartmentItem>('/api/v1/departments', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return res.data as DepartmentItem;
}

/**
 * 3. Lấy danh sách cơ quan phụ trách
 * GET /api/v1/departments
 */
export async function getDepartments(
  filter: DepartmentFilter = {}
): Promise<PageableResponse<DepartmentItem> | DepartmentItem[]> {
  const params = new URLSearchParams();
  if (filter.activeOnly !== undefined) {
    params.append('activeOnly', String(filter.activeOnly));
  }
  if (filter.page !== undefined) {
    params.append('page', String(filter.page));
  }
  if (filter.size !== undefined) {
    params.append('size', String(filter.size));
  }

  const queryStr = params.toString() ? `?${params.toString()}` : '';
  try {
    const res = await departmentRequest<PageableResponse<DepartmentItem> | DepartmentItem[]>(
      `/api/v1/departments${queryStr}`,
      {
        method: 'GET',
      }
    );
    return res.data as PageableResponse<DepartmentItem> | DepartmentItem[];
  } catch (err: any) {
    if (err?.status === 404) {
      const res = await departmentRequest<PageableResponse<DepartmentItem> | DepartmentItem[]>(
        `/api/v1/admin/departments${queryStr}`,
        {
          method: 'GET',
        }
      );
      return res.data as PageableResponse<DepartmentItem> | DepartmentItem[];
    }
    throw err;
  }
}

/**
 * 4. Lấy chi tiết cơ quan phụ trách
 * GET /api/v1/departments/{id}
 */
export async function getDepartmentById(id: string): Promise<DepartmentItem> {
  const res = await departmentRequest<DepartmentItem>(
    `/api/v1/departments/${encodeURIComponent(id)}`,
    {
      method: 'GET',
    }
  );
  return res.data as DepartmentItem;
}

/**
 * 5. Vô hiệu hóa cơ quan phụ trách (hoặc xóa)
 * DELETE /api/v1/departments/{id}
 */
export async function deleteDepartment(id: string): Promise<void> {
  await departmentRequest<void>(`/api/v1/departments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
