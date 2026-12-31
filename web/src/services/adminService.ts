import { APP_CONFIG } from '../config';
import { getAccessToken } from './auth';
import { Ticket, TicketHistory, Department, Severity, DangerLevel, StatusKey } from '../data';
import { getDepartments, DepartmentItem, normalizeManagementLevel } from './departments';
import type { SubStepItem } from './workflows';
import type { TicketStepSubStepItem } from './staff';
import { getRoutingRules, RoutingRuleItem } from './routingRules';
import { formatVnDateTime } from '../utils/datetime';

const API_BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

export interface AdminStep {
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
}

export interface CreateAdminStepRequest {
  subCategoryId: string;
  stepName: string;
  description: string;
  duration: number;
  requiredSpecialtyId?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
}

// ── Admin Ticket & Detail DTOs (GET /api/v1/admin/tickets & /api/v1/admin/tickets/{id}) ──

export interface AdminTicketCategoryItem {
  categoryId: string;
  categoryName: string;
}

export interface AdminTicketSubCategoryItem {
  subCategoryId: string;
  name: string;
  priority?: string;
  sla?: number;
}

export interface AdminTicketStepItem {
  id: string;
  stepId: string;
  stepName: string;
  assigneeId?: string;
  assigneeName?: string;
  status: string;
  dependsOnStepIds?: string[];
  startedAt?: string;
  completedAt?: string;
  deadline?: string;
  queuedAt?: string | null;
  queuePosition?: number | null;
  createdByManager?: string | null;
  createdByManagerId?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
  notes?: string;
  subSteps?: TicketStepSubStepItem[];
  totalSubSteps?: number;
  completedSubSteps?: number;
  evidences?: Array<{
    id?: string;
    imageUrl?: string;
    url?: string;
    notes?: string;
    createdAt?: string;
  }>;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminTicketHistoryItem {
  historyId: string;
  ticketId: string;
  actorId?: string;
  actorName?: string;
  actionType: string;
  previousStatus?: string;
  currentStatus?: string;
  actionNote?: string;
  createdAt: string;
}

export interface AdminTicketRatingItem {
  id: string;
  ticketId: string;
  userId?: string;
  userName?: string;
  userAvatar?: string;
  rate: number;
  isAnonymous?: boolean;
  feedback?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminTicketItem {
  id: string;
  ticketId?: string;
  description: string;
  categories?: AdminTicketCategoryItem[];
  subCategories?: AdminTicketSubCategoryItem[];
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
  priorityReasoning?: string;
  locationMethod?: string;
  address?: string;
  province?: string;
  ward?: string;
  status: 'INITIATED' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | string;
  latitude?: number;
  longitude?: number;
  reviewNote?: string;
  isAnonymous?: boolean;
  isLifeThreatening?: boolean;
  lifeThreatening?: boolean;
  needsManualReview?: boolean;
  createdBy?: string;
  creatorFullName?: string;
  creatorPhoneNumber?: string;
  imageUrls?: string[];
  createdAt: string;
  updatedAt?: string;
  steps?: AdminTicketStepItem[];
  deadline?: string;
  departmentId?: string;
  departmentName?: string;
  assigneeId?: string;
  assigneeName?: string;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string;
  jurisdictionZoneId?: string | null;
}

export interface AdminTicketDetailResponse extends AdminTicketItem {
  creatorEmail?: string;
  upvoteCount?: number;
  histories?: AdminTicketHistoryItem[];
  ratings?: AdminTicketRatingItem[];
}

export interface AdminTicketFilterParams {
  keyword?: string;
  status?: string;
  priority?: string;
  categoryId?: string;
  subCategoryId?: string;
  departmentId?: string;
  unassigned?: boolean;
  province?: string;
  ward?: string;
  isLifeThreatening?: boolean;
  needsManualReview?: boolean;
  fromDate?: string;
  toDate?: string;
  page?: number;
  size?: number;
  sort?: string;
}

export interface AdminTicketPageResponse {
  content: AdminTicketItem[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

// ── Admin Dashboard Summary DTO (GET /api/v1/admin/dashboard/summary) ────────

export interface AdminDashboardSummaryResponse {
  ticketSummary: {
    totalTickets: number;
    initiatedTickets: number;
    assignedTickets: number;
    inProgressTickets: number;
    resolvedTickets: number;
    completedTickets: number;
    rejectedTickets: number;
    cancelledTickets: number;
    unassignedTickets: number;
    needsManualReviewTickets: number;
    lifeThreateningTickets: number;
    overdueTickets: number;
    overallResolutionRate: number;
    averageRating: number;
  };
  accountSummary: {
    totalUsers: number;
    activeUsers: number;
    blockedUsers: number;
    residentCount: number;
    staffCount: number;
    managerCount: number;
    adminCount: number;
  };
  configSummary: {
    totalDepartments: number;
    totalCategories: number;
    activeCategories: number;
    totalSubCategories: number;
    activeSubCategories: number;
    totalSteps: number;
    totalRoutingRules: number;
  };
  departmentSummaries: Array<{
    departmentId: string;
    departmentName: string;
    totalAssignedTickets: number;
    inProgressTickets: number;
    resolvedOrCompletedTickets: number;
    overdueTickets: number;
    resolutionRate: number;
  }>;
}

// ── Admin Analytics DTO (GET /api/v1/admin/analytics) ────────────────────────

export interface AdminAnalyticsParams {
  fromDate?: string;
  toDate?: string;
  groupBy?: 'DAY' | 'WEEK' | 'MONTH';
  province?: string;
  ward?: string;
  departmentId?: string;
  categoryId?: string;
}

export interface AdminAnalyticsResponse {
  overview: {
    totalTickets: number;
    resolvedOrCompletedTickets: number;
    inProgressTickets: number;
    overdueTickets: number;
    rejectedOrCancelledTickets: number;
    resolutionRate: number;
    onTimeResolutionRate: number;
    averageResolutionHours: number;
    averageRating: number;
  };
  timeSeries: Array<{
    period: string;
    totalCreated: number;
    resolvedOrCompleted: number;
    inProgress: number;
    rejectedOrCancelled: number;
  }>;
  geographicBreakdown: Array<{
    province: string;
    ward: string;
    totalTickets: number;
    resolvedOrCompletedTickets: number;
    inProgressTickets: number;
    overdueTickets: number;
    resolutionRate: number;
  }>;
  departmentBreakdown: Array<{
    departmentId: string;
    departmentName: string;
    totalTickets: number;
    resolvedOrCompletedTickets: number;
    inProgressTickets: number;
    overdueTickets: number;
    resolutionRate: number;
    onTimeRate: number;
    averageResolutionHours: number;
    averageRating: number;
  }>;
  categoryBreakdown: Array<{
    categoryId: string;
    categoryName: string;
    totalTickets: number;
    resolvedOrCompletedTickets: number;
    resolutionRate: number;
  }>;
  statusBreakdown: Record<string, number>;
  priorityBreakdown: Record<string, number>;
}

interface ApiResponse<T> {
  success?: boolean;
  message?: string;
  data: T;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const token = getAccessToken();

  if (!token) {
    throw new Error('Không tìm thấy access token. Vui lòng đăng nhập lại.');
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      errorText || `API thất bại với mã ${response.status}`,
    );
  }

  const text = await response.text();

  if (!text) {
    return { data: undefined as T };
  }

  return JSON.parse(text) as ApiResponse<T>;
}

function buildQueryString(params: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      sp.append(key, String(value));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

// ── 1. GET /api/v1/admin/tickets — Tra cứu & Lọc hồ sơ toàn hệ thống ─────────
export async function getAdminTickets(
  params: AdminTicketFilterParams = {},
): Promise<AdminTicketPageResponse> {
  const query = buildQueryString(params as Record<string, unknown>);
  const res = await request<AdminTicketPageResponse | AdminTicketItem[]>(
    `/api/v1/admin/tickets${query}`,
  );
  const data = res?.data;
  if (!data) {
    return { content: [], totalElements: 0, totalPages: 0, size: params.size ?? 20, number: params.page ?? 0 };
  }
  if (Array.isArray(data)) {
    return {
      content: data,
      totalElements: data.length,
      totalPages: 1,
      size: data.length,
      number: 0,
    };
  }
  return {
    content: Array.isArray(data.content) ? data.content : [],
    totalElements: Number((data as any).page?.totalElements ?? data.totalElements ?? 0),
    totalPages: Number((data as any).page?.totalPages ?? data.totalPages ?? 0),
    size: Number((data as any).page?.size ?? data.size ?? params.size ?? 20),
    number: Number((data as any).page?.number ?? data.number ?? params.page ?? 0),
  };
}

// ── 1b. GET /api/v1/admin/tickets/other — Hồ sơ phân loại 'Khác' hoặc chưa có quy tắc định tuyến ──
export interface AdminOtherTicketsParams {
  status?: string;
  page?: number;
  size?: number;
  sort?: string;
}

export type OtherTicketReason = 'OTHER_CATEGORY' | 'NO_ROUTING_RULE';

export interface AdminOtherTicketRecord {
  ticket: Ticket;
  raw: AdminTicketItem;
  reason: OtherTicketReason;
  categoryNames: string[];
  subCategoryNames: string[];
}

export function classifyOtherTicketReason(raw: AdminTicketItem): OtherTicketReason {
  const catNames = (raw.categories || [])
    .map((c) => normalizeSearchText(c?.categoryName || ''))
    .filter(Boolean);
  const subNames = (raw.subCategories || [])
    .map((sc) => normalizeSearchText(sc?.name || ''))
    .filter(Boolean);

  const isOtherLabel = (val: string) =>
    val === 'khac' ||
    val === 'other' ||
    val.startsWith('khac ') ||
    val.endsWith(' khac') ||
    val.includes('phan loai khac') ||
    val.includes('su co khac');

  if (
    (catNames.length === 0 && subNames.length === 0) ||
    catNames.some(isOtherLabel) ||
    subNames.some(isOtherLabel)
  ) {
    return 'OTHER_CATEGORY';
  }
  return 'NO_ROUTING_RULE';
}

export async function getAdminOtherTickets(
  params: AdminOtherTicketsParams = {},
): Promise<AdminTicketPageResponse> {
  const queryObj: Record<string, unknown> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
    sort: params.sort ?? 'createdAt,desc',
  };
  if (params.status && params.status !== 'ALL') {
    queryObj.status = params.status;
  }
  const query = buildQueryString(queryObj);
  const res = await request<AdminTicketPageResponse | AdminTicketItem[]>(
    `/api/v1/admin/tickets/other${query}`,
  );
  const data = res?.data;
  if (!data) {
    return {
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: params.size ?? 20,
      number: params.page ?? 0,
    };
  }
  if (Array.isArray(data)) {
    return {
      content: data,
      totalElements: data.length,
      totalPages: 1,
      size: data.length,
      number: 0,
    };
  }
  const pageMeta = (data as any).page || data;
  return {
    content: Array.isArray(data.content) ? data.content : [],
    totalElements: Number(pageMeta.totalElements ?? data.totalElements ?? 0),
    totalPages: Number(pageMeta.totalPages ?? data.totalPages ?? 0),
    size: Number(pageMeta.size ?? data.size ?? params.size ?? 20),
    number: Number(pageMeta.number ?? data.number ?? params.page ?? 0),
  };
}

export async function fetchAllAdminOtherTickets(
  status?: string,
  pageSize = 100,
  maxPages = 20,
): Promise<AdminOtherTicketRecord[]> {
  const firstPage = await getAdminOtherTickets({
    status,
    page: 0,
    size: pageSize,
    sort: 'createdAt,desc',
  });
  const rawItems: AdminTicketItem[] = Array.isArray(firstPage.content)
    ? [...firstPage.content]
    : [];
  const totalPages = Math.min(Number(firstPage.totalPages || 1), maxPages);

  if (totalPages > 1) {
    const promises: Promise<AdminTicketPageResponse>[] = [];
    for (let p = 1; p < totalPages; p += 1) {
      promises.push(
        getAdminOtherTickets({
          status,
          page: p,
          size: pageSize,
          sort: 'createdAt,desc',
        }),
      );
    }
    const settled = await Promise.allSettled(promises);
    settled.forEach((res) => {
      if (res.status === 'fulfilled' && Array.isArray(res.value?.content)) {
        rawItems.push(...res.value.content);
      }
    });
  }

  const seen = new Set<string>();
  const records: AdminOtherTicketRecord[] = [];

  for (const raw of rawItems) {
    const uiTicket = mapAdminTicketToUiTicket(raw);
    if (!uiTicket.ticketId || seen.has(uiTicket.ticketId)) continue;
    seen.add(uiTicket.ticketId);

    const categoryNames = (raw.categories || [])
      .map((c) => c?.categoryName)
      .filter((v): v is string => Boolean(v && v.trim()));
    const subCategoryNames = (raw.subCategories || [])
      .map((sc) => sc?.name)
      .filter((v): v is string => Boolean(v && v.trim()));

    records.push({
      ticket: uiTicket,
      raw,
      reason: classifyOtherTicketReason(raw),
      categoryNames,
      subCategoryNames,
    });
  }

  return records;
}

/**
 * Tải đầy đủ 100% hồ sơ toàn hệ thống qua phân trang từ GET /api/v1/admin/tickets,
 * tự động ánh xạ sang Ticket UI và ghim các hồ sơ SOS đang mở lên đầu danh sách.
 */
export async function fetchAllAdminTicketsComplete(
  departments: Department[] = [],
  pageSize = 100,
  maxPages = 25,
): Promise<Ticket[]> {
  const firstPage = await getAdminTickets({ page: 0, size: pageSize, sort: 'createdAt,desc' });
  const rawItems: AdminTicketItem[] = Array.isArray(firstPage.content) ? [...firstPage.content] : [];
  const totalPages = Math.min(Number(firstPage.totalPages || 1), maxPages);

  if (totalPages > 1) {
    const promises: Promise<AdminTicketPageResponse>[] = [];
    for (let p = 1; p < totalPages; p += 1) {
      promises.push(getAdminTickets({ page: p, size: pageSize, sort: 'createdAt,desc' }));
    }
    const settled = await Promise.allSettled(promises);
    settled.forEach((res) => {
      if (res.status === 'fulfilled' && Array.isArray(res.value?.content)) {
        rawItems.push(...res.value.content);
      }
    });
  }

  const deptNameMap = new Map(departments.map((d) => [d.departmentId, d.name]));
  const uniqueMap = new Map<string, Ticket>();

  rawItems.forEach((item) => {
    const uiTicket = mapAdminTicketToUiTicket(item);
    if (
      (!uiTicket.departmentName || uiTicket.departmentName === uiTicket.departmentId) &&
      uiTicket.departmentId &&
      deptNameMap.has(uiTicket.departmentId)
    ) {
      uiTicket.departmentName = deptNameMap.get(uiTicket.departmentId);
    }
    if (uiTicket.ticketId && !uniqueMap.has(uiTicket.ticketId)) {
      uniqueMap.set(uiTicket.ticketId, uiTicket);
    }
  });

  const all = Array.from(uniqueMap.values());
  all.sort((a, b) => {
    const aClosed = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(String(a.status || '').toUpperCase());
    const bClosed = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(String(b.status || '').toUpperCase());
    const aActiveSos = a.isLifeThreatening && !aClosed ? 1 : 0;
    const bActiveSos = b.isLifeThreatening && !bClosed ? 1 : 0;
    if (aActiveSos !== bActiveSos) return bActiveSos - aActiveSos;
    return 0;
  });

  return all;
}

// ── 2. GET /api/v1/admin/tickets/{id} — Xem chi tiết 1 hồ sơ (Read-only) ──────
export async function getAdminTicketDetail(
  ticketId: string,
): Promise<AdminTicketDetailResponse> {
  const res = await request<AdminTicketDetailResponse>(
    `/api/v1/admin/tickets/${encodeURIComponent(ticketId)}`,
  );
  return res.data;
}

// ── 3. GET /api/v1/admin/dashboard/summary — Tổng quan Quản trị Hệ thống ─────
export async function getAdminDashboardSummary(): Promise<AdminDashboardSummaryResponse> {
  const res = await request<AdminDashboardSummaryResponse>(
    '/api/v1/admin/dashboard/summary',
  );
  return res.data;
}

// ── 4. GET /api/v1/admin/analytics — Báo cáo & Thống kê Hệ thống ─────────────
export async function getAdminAnalytics(
  params: AdminAnalyticsParams = {},
): Promise<AdminAnalyticsResponse> {
  const query = buildQueryString(params as Record<string, unknown>);
  const res = await request<AdminAnalyticsResponse>(
    `/api/v1/admin/analytics${query}`,
  );
  return res.data;
}

// ── 5. GET /api/v1/admin/analytics/export — Xuất báo cáo CSV từ Backend ──────
export async function exportAdminAnalyticsCsv(
  params: AdminAnalyticsParams = {},
): Promise<string> {
  const token = getAccessToken();
  if (!token) {
    throw new Error('Không tìm thấy access token. Vui lòng đăng nhập lại.');
  }
  const query = buildQueryString({
    ...params,
    format: 'csv',
  });
  const response = await fetch(`${API_BASE_URL}/api/v1/admin/analytics/export${query}`, {
    method: 'GET',
    headers: {
      Accept: 'text/csv, application/json, */*',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || `Xuất báo cáo thất bại với mã ${response.status}`);
  }
  return response.text();
}

// ── Helper chuẩn hóa chuỗi tìm kiếm & địa bàn thực tế ────────────────────────
export function normalizeSearchText(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesSearch(target: string | undefined | null, query: string): boolean {
  const qRaw = query.trim().toLowerCase().replace(/^#/, '');
  if (!qRaw) return true;
  if (!target) return false;
  const tRaw = String(target).toLowerCase();
  if (tRaw.includes(qRaw)) return true;
  const qNorm = normalizeSearchText(qRaw);
  const tNorm = normalizeSearchText(target);
  return Boolean(qNorm && tNorm.includes(qNorm));
}

export function normalizeLocationKey(val?: string | null): string {
  if (!val || val === 'ALL' || val === 'Chưa xác định') return '';
  const stripped = String(val)
    .replace(/^(TP\.|Tỉnh|Thành phố|Tp|Phường|Xã|Thị trấn|Đặc khu|P\.|X\.|TT\.)\s*/i, '')
    .trim();
  return normalizeSearchText(stripped);
}

export function matchesLocation(actual?: string | null, selected?: string | null): boolean {
  if (!selected || selected === 'ALL') return true;
  if (!actual || actual === 'Chưa xác định') return false;
  if (actual.trim().toLowerCase() === selected.trim().toLowerCase()) return true;
  const actKey = normalizeLocationKey(actual);
  const selKey = normalizeLocationKey(selected);
  if (!actKey || !selKey) return false;
  return actKey === selKey || actKey.includes(selKey) || selKey.includes(actKey);
}

const ADMIN_WARD_PREFIX_RE = /^(Phường|Xã|Thị trấn|Đặc khu|P\.|X\.|TT\.)\s+/i;
const NON_WARD_PREFIX_RE = /^(Quận|Huyện|Thị xã|Thành phố|Tỉnh|TP\.|Q\.|H\.|TX\.)\s+/i;
// Chỉ các từ khóa chắc chắn là địa chỉ đường/hẻm (dùng để kiểm tra cả chuỗi có tiền tố P./X.)
const STRICT_STREET_RE = /(^|\s)(hẻm|hem|ngõ|ngo|ngách|ngach|kiệt|kiet|đường|duong|số\s+\d|so\s+\d|quốc lộ|quoc lo|tỉnh lộ|tinh lo)(\s|$|\d)/i;
// Từ khóa mở rộng khi chuỗi KHÔNG có tiền tố Phường/Xã/P./X.
const STREET_OR_LANDMARK_RE =
  /(^|\s)(hẻm|hem|ngõ|ngo|ngách|ngach|kiệt|kiet|đường|duong|số\s+\d|so\s+\d|trường\s+(tiểu|trung|thpt|thcs|mầm|đại|cao)|truong\s+(tieu|trung|thpt|thcs|mam|dai|cao)|bệnh viện|benh vien|chung cư|chung cu|tòa nhà|toa nha|khu phố|khu pho|tổ\s+\d|to\s+\d|ấp\s+\d|ap\s+\d|quốc lộ|quoc lo|tỉnh lộ|tinh lo|đại lộ|dai lo|công viên|cong vien|ngã tư|nga tu|ngã ba|nga ba|vòng xoay|vong xoay|siêu thị|sieu thi|nhà hàng|nha hang|khách sạn|khach san|công ty|cong ty|học viện|hoc vien|đại học|dai hoc)(\s|$|\d)/i;

/**
 * Làm sạch và kiểm tra một chuỗi có thực sự là tên Phường / Xã / Thị trấn / Đặc khu hợp lệ hay không.
 * Loại bỏ số nhà, tên hẻm, tên đường, tên trường học/địa điểm hoặc cấp Quận/Tỉnh bị lẫn vào dữ liệu ward.
 * Giữ đầy đủ các phường/xã hợp lệ (kể cả P. Cầu Kiệu, P. Cầu Ông Lãnh, P. Chợ Quán, P. Chợ Lớn, P. Trường Thọ, Phường 1...).
 */
export function sanitizeAdminWard(rawWard?: string | null): string {
  if (!rawWard) return '';
  let candidate = String(rawWard).trim().replace(/\s+/g, ' ');
  if (!candidate || candidate.toLowerCase() === 'chưa xác định' || candidate === '—' || candidate === '-') {
    return '';
  }

  // Nếu chuỗi có dấu phẩy (địa chỉ ghép), chỉ lấy đoạn có tiền tố hành chính cấp Phường/Xã
  if (candidate.includes(',')) {
    const parts = candidate
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const explicit = parts.find((p) => ADMIN_WARD_PREFIX_RE.test(p));
    if (!explicit) return '';
    candidate = explicit;
  }

  const hasExplicitWardPrefix = ADMIN_WARD_PREFIX_RE.test(candidate);
  if (hasExplicitWardPrefix) {
    // Vẫn chặn nếu bên trong đoạn có từ khóa hẻm/ngõ/đường/số nhà (dữ liệu bẩn)
    const stripped = candidate.replace(ADMIN_WARD_PREFIX_RE, '').trim();
    if (!stripped || stripped.length > 35 || STRICT_STREET_RE.test(stripped)) {
      return '';
    }
    return candidate;
  }

  // Không có tiền tố hành chính: loại bỏ số nhà (68 ..., 5J ..., 75 Hẻm ...), cấp Quận/Tỉnh, tên đường/địa điểm
  if (NON_WARD_PREFIX_RE.test(candidate)) return '';
  if (/^\d/.test(candidate)) return '';
  if (/^\d+[A-Za-zÀ-ỹ]?\b/.test(candidate)) return '';
  if (/\d/.test(candidate)) return '';
  if (STREET_OR_LANDMARK_RE.test(candidate)) return '';
  if (candidate.length > 32) return '';
  if (candidate.split(/\s+/).length > 5) return '';

  return candidate;
}

// ── Helper chuyển đổi AdminTicketItem / AdminTicketDetailResponse sang UI Ticket ──
export function extractProvinceAndWard(
  address?: string,
  explicitProvince?: string,
  explicitWard?: string,
): { province: string; ward: string } {
  let province = (explicitProvince || '').trim();
  let ward = sanitizeAdminWard(explicitWard);
  const addr = (address || '').trim();

  if ((!province || !ward) && addr) {
    let parts = addr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (parts.length > 1 && /^(việt nam|vietnam|vn)$/i.test(parts[parts.length - 1])) {
      parts = parts.slice(0, -1);
    }

    if (!province && parts.length >= 1) {
      province = parts[parts.length - 1];
    }

    if (!ward && parts.length >= 2) {
      const innerParts = parts.slice(0, -1);
      // Ưu tiên tìm đoạn có tiền tố Phường / Xã / Thị trấn / Đặc khu / P. / X. / TT.
      const explicitWardPart = innerParts.find((p) => ADMIN_WARD_PREFIX_RE.test(p));
      if (explicitWardPart) {
        ward = sanitizeAdminWard(explicitWardPart);
      } else if (parts.length >= 3) {
        // Chỉ lấy đoạn giữa (không bao giờ lấy parts[0] là số nhà / tên đường) nếu vượt qua kiểm tra tên phường
        const middleCandidates = innerParts.slice(1).reverse();
        for (const seg of middleCandidates) {
          const valid = sanitizeAdminWard(seg);
          if (valid) {
            ward = valid;
            break;
          }
        }
      }
    }
  }

  return {
    province: province || 'Chưa xác định',
    ward: ward || 'Chưa xác định',
  };
}

export function mapAdminTicketToUiTicket(t: AdminTicketItem | AdminTicketDetailResponse): Ticket {
  const rawId = String(t.id || t.ticketId || '');
  const anyTicket = t as any;
  const priorityStr = String(
    t.priority ||
      anyTicket.severity ||
      anyTicket.dangerLevel ||
      anyTicket.aiSeverity ||
      t.subCategories?.[0]?.priority ||
      'MEDIUM'
  ).toUpperCase();
  const severity: Severity =
    priorityStr === 'CRITICAL' ? 'CRITICAL' :
    priorityStr === 'HIGH' ? 'HIGH' :
    priorityStr === 'LOW' ? 'LOW' : 'MEDIUM';

  const rawLifeThreatening = Boolean(
    t.isLifeThreatening === true ||
      anyTicket.lifeThreatening === true ||
      anyTicket.isSos === true ||
      anyTicket.sos === true
  );
  const isSOS = rawLifeThreatening;
  const dangerLevel: DangerLevel =
    isSOS ? 'CRITICAL' :
    severity === 'HIGH' ? 'DANGEROUS' :
    severity === 'MEDIUM' ? 'CAUTION' : 'SAFE';

  const rawStatus = String(t.status || 'INITIATED').toUpperCase();
  const validStatuses: StatusKey[] = [
    'INITIATED', 'PENDING_REVIEW', 'OPEN', 'ASSIGNED',
    'IN_PROGRESS', 'RESOLVED', 'COMPLETED', 'REJECTED', 'CANCELLED',
  ];
  const status: StatusKey = (validStatuses.includes(rawStatus as StatusKey) ? rawStatus : 'INITIATED') as StatusKey;

  const firstCat = t.categories?.[0];
  const firstSubCat = t.subCategories?.[0];
  const categoryId = String(firstCat?.categoryId || firstSubCat?.subCategoryId || '');
  const categoryName = firstCat?.categoryName || firstSubCat?.name || 'Chưa phân loại';
  const subCategoryName = firstSubCat?.name;

  const { province, ward } = extractProvinceAndWard(t.address, t.province, t.ward);

  const images = Array.isArray(t.imageUrls) ? t.imageUrls.filter(Boolean) : [];
  const stepEvidenceUrls: string[] = [];
  if (Array.isArray(t.steps)) {
    for (const s of t.steps) {
      if (Array.isArray(s.evidences)) {
        for (const ev of s.evidences) {
          const u = ev?.imageUrl || ev?.url;
          if (u) stepEvidenceUrls.push(u);
        }
      }
    }
  }

  const detail = t as AdminTicketDetailResponse;
  const avgRate =
    Array.isArray(detail.ratings) && detail.ratings.length > 0
      ? Math.round((detail.ratings.reduce((sum, r) => sum + (Number(r.rate) || 0), 0) / detail.ratings.length) * 10) / 10
      : undefined;

  return {
    ticketId: rawId,
    rawId,
    userId: String(t.createdBy || ''),
    departmentId: String(t.departmentId || ''),
    departmentName: t.departmentName || (t.departmentId ? String(t.departmentId) : 'Chưa phân tuyến'),
    categoryId,
    categoryName,
    subCategoryName,
    assigneeId: t.assigneeId ? String(t.assigneeId) : undefined,
    assigneeName: t.assigneeName || undefined,
    description: t.description || '(Không có mô tả)',
    severity,
    dangerLevel,
    locationMethod: String(t.locationMethod || '').toUpperCase() === 'MANUAL_ENTRY' ? 'MANUAL_ENTRY' : 'AUTO_GPS',
    location: {
      lat: Number(t.latitude ?? 10.7769),
      lng: Number(t.longitude ?? 106.7009),
    },
    address: t.address || 'Chưa cập nhật địa chỉ',
    province,
    ward,
    status,
    createdAt: formatVnDateTime(t.createdAt, ''),
    updatedAt: formatVnDateTime(t.updatedAt || t.createdAt, ''),
    isLifeThreatening: isSOS,
    needsManualReview: Boolean(t.needsManualReview),
    managementLevel: t.managementLevel ? normalizeManagementLevel(t.managementLevel) : undefined,
    jurisdictionZoneId: t.jurisdictionZoneId ?? null,
    reporterName: t.isAnonymous ? 'Người dân ẩn danh' : (t.creatorFullName || 'Người dân'),
    reporterPhone: t.isAnonymous ? 'Ẩn danh' : (t.creatorPhoneNumber || '—'),
    reporterEmail: detail.creatorEmail || undefined,
    reportedVia: 'Ứng dụng CityFix',
    imageUrl: images[0],
    evidenceUrls: stepEvidenceUrls.length > 0 ? stepEvidenceUrls : images.slice(1),
    deadline: t.deadline ? formatVnDateTime(t.deadline, '') || undefined : undefined,
    feedbackRating: avgRate,
  };
}

export function mapAdminHistoryToUiHistory(
  histories: AdminTicketHistoryItem[] = [],
  fallbackTicketId = '',
): TicketHistory[] {
  return histories.map((h) => {
    const rawAction = String(h.actionType || '').toUpperCase();
    const validActions: TicketHistory['action'][] = [
      'CREATED', 'AI_REVIEWED', 'MANUAL_APPROVED', 'ROUTED',
      'ASSIGNED', 'REASSIGNED', 'REROUTED', 'WORK_STARTED',
      'EVIDENCE_SUBMITTED', 'CLOSED',
    ];
    let action: TicketHistory['action'] = 'MANUAL_APPROVED';
    if (validActions.includes(rawAction as TicketHistory['action'])) {
      action = rawAction as TicketHistory['action'];
    } else if (rawAction.includes('CREATE')) {
      action = 'CREATED';
    } else if (rawAction.includes('ASSIGN')) {
      action = 'ASSIGNED';
    } else if (rawAction.includes('START') || rawAction.includes('PROGRESS')) {
      action = 'WORK_STARTED';
    } else if (rawAction.includes('EVIDENCE') || rawAction.includes('RESOLVE')) {
      action = 'EVIDENCE_SUBMITTED';
    } else if (rawAction.includes('COMPLETE') || rawAction.includes('CLOSE') || rawAction.includes('REJECT')) {
      action = 'CLOSED';
    }

    const statusTransition =
      h.previousStatus || h.currentStatus
        ? ` (${h.previousStatus || '—'} → ${h.currentStatus || '—'})`
        : '';

    return {
      ticketId: String(h.ticketId || fallbackTicketId),
      action,
      actor: h.actorName || 'Hệ thống',
      note: (h.actionNote || `Cập nhật trạng thái${statusTransition}`).trim(),
      time: formatVnDateTime(h.createdAt, '—'),
    };
  });
}

// ── Quản lý Quy trình Xử lý (Steps) ──────────────────────────────────────────

export interface SystemLocationPair {
  province: string;
  ward: string;
}

export async function fetchSystemLocationsForAdmin(): Promise<SystemLocationPair[]> {
  try {
    const [analyticsRes, routingRes, ticketsRes] = await Promise.all([
      getAdminAnalytics({ groupBy: 'MONTH' }).catch(() => null),
      getRoutingRules({ page: 0, size: 200 }).catch(() => null),
      getAdminTickets({ page: 0, size: 100, sort: 'createdAt,desc' }).catch(() => null),
    ]);

    const rawPairs: SystemLocationPair[] = [];

    if (Array.isArray(analyticsRes?.geographicBreakdown)) {
      analyticsRes.geographicBreakdown.forEach((g) => {
        const p = (g.province || '').trim();
        const w = sanitizeAdminWard(g.ward);
        if (p && p !== 'Chưa xác định') {
          rawPairs.push({
            province: p,
            ward: w,
          });
        }
      });
    }

    const rulesList: RoutingRuleItem[] = Array.isArray(routingRes)
      ? routingRes
      : Array.isArray(routingRes?.content)
      ? routingRes.content
      : [];
    rulesList.forEach((r) => {
      const p = (r.province || '').trim();
      const w = sanitizeAdminWard(r.ward);
      if (p && p !== 'Chưa xác định') {
        rawPairs.push({
          province: p,
          ward: w,
        });
      }
    });

    if (Array.isArray(ticketsRes?.content)) {
      ticketsRes.content.forEach((t) => {
        const { province, ward } = extractProvinceAndWard(t.address, t.province, t.ward);
        const cleanWard = sanitizeAdminWard(ward);
        if (province && province !== 'Chưa xác định') {
          rawPairs.push({
            province,
            ward: cleanWard,
          });
        }
      });
    }

    // Chuẩn hóa & gộp các tên Tỉnh/TP hoặc Phường/Xã trùng nhau (ưu tiên bản có tiền tố hành chính & dấu tiếng Việt)
    const canonicalProvinceByKey = new Map<string, string>();
    const hasDiacritic = (s: string) => /[^\u0000-\u007f]/.test(s);

    rawPairs.forEach(({ province }) => {
      const pKey = normalizeLocationKey(province);
      if (!pKey) return;
      const existing = canonicalProvinceByKey.get(pKey);
      if (!existing || (!hasDiacritic(existing) && hasDiacritic(province))) {
        canonicalProvinceByKey.set(pKey, province);
      }
    });

    const canonicalWardByKey = new Map<string, string>();
    rawPairs.forEach(({ province, ward }) => {
      if (!ward) return;
      const pKey = normalizeLocationKey(province);
      const wKey = normalizeLocationKey(ward);
      if (!pKey || !wKey) return;
      const compKey = `${pKey}__${wKey}`;
      const existing = canonicalWardByKey.get(compKey);
      const existingHasPrefix = existing ? ADMIN_WARD_PREFIX_RE.test(existing) : false;
      const candidateHasPrefix = ADMIN_WARD_PREFIX_RE.test(ward);
      if (
        !existing ||
        (!existingHasPrefix && candidateHasPrefix) ||
        (existingHasPrefix === candidateHasPrefix && !hasDiacritic(existing) && hasDiacritic(ward))
      ) {
        canonicalWardByKey.set(compKey, ward);
      }
    });

    const uniqueMap = new Map<string, SystemLocationPair>();
    rawPairs.forEach(({ province, ward }) => {
      const pKey = normalizeLocationKey(province);
      if (!pKey) return;
      const canonProv = canonicalProvinceByKey.get(pKey) || province;
      const wKey = ward ? normalizeLocationKey(ward) : '';
      const canonWard = wKey ? canonicalWardByKey.get(`${pKey}__${wKey}`) || ward : '';
      const pairKey = `${pKey}__${wKey}`;
      if (!uniqueMap.has(pairKey)) {
        uniqueMap.set(pairKey, { province: canonProv, ward: canonWard });
      }
    });

    return Array.from(uniqueMap.values()).sort((a, b) => {
      const pCmp = a.province.localeCompare(b.province, 'vi');
      if (pCmp !== 0) return pCmp;
      return a.ward.localeCompare(b.ward, 'vi');
    });
  } catch {
    return [];
  }
}

export async function fetchAllDepartmentsForAdmin(): Promise<Department[]> {
  try {
    const res = await getDepartments({ page: 0, size: 100 });
    const list: DepartmentItem[] = Array.isArray(res)
      ? res
      : Array.isArray(res?.content)
      ? res.content
      : [];
    return list.map((d) => ({
      departmentId: String(d.departmentId || ''),
      name: d.name || '',
      level: normalizeManagementLevel(d.managementLevel ?? d.level),
      contactEmail: d.contactEmail || '',
      phoneNumber: d.phoneNumber || '',
    }));
  } catch {
    return [];
  }
}

// GET: Lấy tất cả Step
export async function getAdminSteps() {
  return request<AdminStep[]>('/api/v1/admin/steps');
}

// GET: Lấy Step theo SubCategory ID
export async function getAdminStepsBySubCategory(
  subCategoryId: string,
) {
  return request<AdminStep[]>(
    `/api/v1/admin/steps/sub-category/${encodeURIComponent(subCategoryId)}`,
  );
}

// POST: Tạo Step
export async function createAdminStep(
  data: CreateAdminStepRequest,
) {
  return request<AdminStep>('/api/v1/admin/steps', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// PUT: Cập nhật Step
export async function updateAdminStep(
  id: string,
  data: CreateAdminStepRequest,
) {
  return request<AdminStep>(`/api/v1/admin/steps/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

// DELETE: Xóa Step
export async function deleteAdminStep(id: string) {
  return request<unknown>(
    `/api/v1/admin/steps/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

// ── AI Prompt Management (POST/GET /api/v1/ai-prompts, GET /api/v1/ai-prompts/latest) ──

export interface AiPromptVersionItem {
  id: string;
  fileUrl: string;
  content?: string;
  createdAt: string;
}

export async function getLatestAiPrompt(): Promise<AiPromptVersionItem | null> {
  const res = await request<AiPromptVersionItem>('/api/v1/ai-prompts/latest');
  return res?.data ?? null;
}

export async function getAiPromptHistory(): Promise<AiPromptVersionItem[]> {
  const res = await request<AiPromptVersionItem[]>('/api/v1/ai-prompts');
  return Array.isArray(res?.data) ? res.data : Array.isArray(res) ? (res as unknown as AiPromptVersionItem[]) : [];
}

export async function uploadAiPromptFile(file: File): Promise<AiPromptVersionItem> {
  const token = getAccessToken();
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${API_BASE_URL}/api/v1/ai-prompts`, {
    method: 'POST',
    headers: {
      Accept: '*/*',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: formData,
  });

  const text = await response.text();
  let json: {
    success?: boolean;
    message?: string;
    data?: AiPromptVersionItem;
    errorCode?: string;
  } | null = null;

  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON response
  }

  if (!response.ok || (json && json.success === false)) {
    throw new Error(
      json?.message || `Tải lên tệp AI Prompt thất bại (${response.status})`
    );
  }

  if (!json?.data) {
    throw new Error('Máy chủ không trả về dữ liệu phiên bản AI Prompt.');
  }

  return json.data;
}
