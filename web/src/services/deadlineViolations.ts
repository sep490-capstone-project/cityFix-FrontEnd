import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError, ApiResponse } from './auth';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

export interface DeadlineViolationItem {
  id: string;
  ticketId: string;
  ticketStepId: string;
  stepName: string;
  stepStatus: string;
  deadline: string | null;
  missedAt: string | null;
  completedAt: string | null;
}

export interface StaffDeadlineViolationSummary {
  staffId: string;
  staffName: string;
  staffEmail: string;
  month: number;
  year: number;
  totalViolations: number;
  violations: DeadlineViolationItem[];
}

export interface DeadlineViolationsListParams {
  departmentId?: string;
  month?: number;
  year?: number;
}

export interface StaffDeadlineViolationParams {
  month?: number;
  year?: number;
}

async function deadlineViolationRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const payload: ApiResponse<T> | null = await response.json().catch(() => null);

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(
      payload?.message || `Lỗi tải thống kê trễ deadline (${response.status})`,
      response.status,
      payload
    );
  }

  return (payload?.data !== undefined ? payload.data : payload) as T;
}

function normalizeViolationItem(raw: any): DeadlineViolationItem {
  return {
    id: String(raw?.id || raw?.ticketStepId || `${raw?.ticketId || ''}-${raw?.missedAt || ''}`),
    ticketId: String(raw?.ticketId || ''),
    ticketStepId: String(raw?.ticketStepId || ''),
    stepName: String(raw?.stepName || 'Bước xử lý'),
    stepStatus: String(raw?.stepStatus || 'ASSIGNED'),
    deadline: raw?.deadline ?? null,
    missedAt: raw?.missedAt ?? null,
    completedAt: raw?.completedAt ?? null,
  };
}

function normalizeSummary(raw: any): StaffDeadlineViolationSummary {
  const now = new Date();
  const violations = Array.isArray(raw?.violations)
    ? raw.violations.map(normalizeViolationItem)
    : [];
  const total =
    typeof raw?.totalViolations === 'number'
      ? raw.totalViolations
      : violations.length;

  return {
    staffId: String(raw?.staffId || ''),
    staffName: String(raw?.staffName || ''),
    staffEmail: String(raw?.staffEmail || ''),
    month: typeof raw?.month === 'number' && raw.month >= 1 ? raw.month : now.getMonth() + 1,
    year: typeof raw?.year === 'number' && raw.year >= 2000 ? raw.year : now.getFullYear(),
    totalViolations: total,
    violations,
  };
}

/**
 * Manager & Admin: Xem thống kê trễ deadline trong tháng của danh sách nhân viên
 * GET /api/v1/staff/deadline-violations
 */
export async function getStaffDeadlineViolations(
  params?: DeadlineViolationsListParams
): Promise<StaffDeadlineViolationSummary[]> {
  const query = new URLSearchParams();
  if (params?.departmentId && params.departmentId !== 'all' && params.departmentId !== 'ALL') {
    query.append('departmentId', params.departmentId);
  }
  if (typeof params?.month === 'number' && params.month >= 1 && params.month <= 12) {
    query.append('month', String(params.month));
  }
  if (typeof params?.year === 'number' && params.year >= 2000 && params.year <= 2100) {
    query.append('year', String(params.year));
  }

  const qs = query.toString();
  const data = await deadlineViolationRequest<any>(
    `/api/v1/staff/deadline-violations${qs ? `?${qs}` : ''}`,
    { method: 'GET' }
  );

  const list = Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : [];
  return list.map(normalizeSummary);
}

/**
 * Manager & Admin: Xem thống kê trễ deadline trong tháng của một nhân viên cụ thể
 * GET /api/v1/staff/deadline-violations/{staffId}
 */
export async function getStaffDeadlineViolationByStaffId(
  staffId: string,
  params?: StaffDeadlineViolationParams
): Promise<StaffDeadlineViolationSummary> {
  const query = new URLSearchParams();
  if (typeof params?.month === 'number' && params.month >= 1 && params.month <= 12) {
    query.append('month', String(params.month));
  }
  if (typeof params?.year === 'number' && params.year >= 2000 && params.year <= 2100) {
    query.append('year', String(params.year));
  }

  const qs = query.toString();
  const data = await deadlineViolationRequest<any>(
    `/api/v1/staff/deadline-violations/${encodeURIComponent(staffId)}${qs ? `?${qs}` : ''}`,
    { method: 'GET' }
  );

  return normalizeSummary(data);
}

/**
 * Staff: Xem thống kê trễ deadline của bản thân trong tháng
 * GET /api/v1/staff/deadline-violations/me
 */
export async function getMyDeadlineViolations(
  params?: StaffDeadlineViolationParams
): Promise<StaffDeadlineViolationSummary> {
  const query = new URLSearchParams();
  if (typeof params?.month === 'number' && params.month >= 1 && params.month <= 12) {
    query.append('month', String(params.month));
  }
  if (typeof params?.year === 'number' && params.year >= 2000 && params.year <= 2100) {
    query.append('year', String(params.year));
  }

  const qs = query.toString();
  const data = await deadlineViolationRequest<any>(
    `/api/v1/staff/deadline-violations/me${qs ? `?${qs}` : ''}`,
    { method: 'GET' }
  );

  return normalizeSummary(data);
}

/**
 * Định dạng mốc thời gian ISO thành dd/MM/yyyy HH:mm theo giờ địa phương
 */
export function formatViolationDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return String(iso).replace('T', ' ').slice(0, 16);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Tính độ trễ so với deadline (dựa theo completedAt nếu đã xong, ngược lại missedAt)
 */
export function formatOverdueDuration(
  deadline?: string | null,
  referenceTime?: string | null
): string | null {
  if (!deadline || !referenceTime) return null;
  const dl = new Date(deadline).getTime();
  const ref = new Date(referenceTime).getTime();
  if (Number.isNaN(dl) || Number.isNaN(ref)) return null;
  const diffMin = Math.floor((ref - dl) / 60000);
  if (diffMin <= 0) return null;
  if (diffMin < 60) return `Trễ ${diffMin} phút`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) {
    return mins > 0 ? `Trễ ${hours}g ${mins}p` : `Trễ ${hours} giờ`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `Trễ ${days} ngày ${remHours}g` : `Trễ ${days} ngày`;
}

/**
 * Chuẩn hóa hiển thị trạng thái / mốc hoàn thành bước đồng nhất giữa Admin, Manager và Staff.
 * Xử lý trường hợp Backend trả stepStatus = COMPLETED/RESOLVED nhưng completedAt = null.
 */
export function getViolationCompletionDisplay(
  v: Pick<DeadlineViolationItem, 'completedAt' | 'stepStatus'>
): { text: string; toneClass: string } {
  if (v.completedAt) {
    return {
      text: formatViolationDateTime(v.completedAt),
      toneClass: 'text-emerald-700',
    };
  }
  const st = (v.stepStatus || '').trim().toUpperCase();
  if (st === 'COMPLETED' || st === 'RESOLVED') {
    return {
      text: 'Đã hoàn thành',
      toneClass: 'text-emerald-700',
    };
  }
  if (st === 'CANCELLED' || st === 'REJECTED') {
    return {
      text: 'Đã hủy',
      toneClass: 'text-slate-500',
    };
  }
  return {
    text: 'Chưa hoàn thành',
    toneClass: 'text-amber-600',
  };
}
