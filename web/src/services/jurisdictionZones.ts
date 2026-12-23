import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError, ApiResponse } from './auth';
import { ManagementLevel, normalizeManagementLevel } from './departments';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

// ==================== TYPES ====================

export interface JurisdictionMappingItem {
  id: string;
  categoryId: string;
  categoryName: string;
  managementLevel: ManagementLevel;
  priority: number;
  active: boolean;
}

export interface JurisdictionZoneItem {
  zoneId: string;
  code: string;
  name: string;
  zoneType: string;
  wkt: string;
  bufferMeters: number;
  description: string;
  createdAt?: string;
  updatedAt?: string;
  jurisdictions: JurisdictionMappingItem[];
  active: boolean;
}

export interface JurisdictionZonePageMeta {
  size: number;
  number: number;
  totalElements: number;
  totalPages: number;
}

export interface JurisdictionZonePageResponse {
  content: JurisdictionZoneItem[];
  page: JurisdictionZonePageMeta;
}

export interface JurisdictionZonesFilter {
  boundaryId?: number | string;
  province?: string;
  ward?: string;
  page?: number;
  size?: number;
}

export interface ImportJurisdictionZonesResult {
  totalRowsProcessed: number;
  zonesCreated: number;
  zonesUpdated: number;
  mappingsCreated: number;
  mappingsUpdated: number;
}

export interface ResolveJurisdictionParams {
  latitude: number;
  longitude: number;
  categoryId: string;
}

export interface ResolveJurisdictionResult {
  matched: boolean;
  zoneId?: string | null;
  zoneCode?: string | null;
  zoneName?: string | null;
  zoneType?: string | null;
  bufferMeters?: number | null;
  categoryId?: string | null;
  categoryName?: string | null;
  resolvedManagementLevel: ManagementLevel;
  priority?: number | null;
  distanceMeters?: number | null;
}

// ==================== NORMALIZERS ====================

function normalizeMapping(raw: any): JurisdictionMappingItem {
  return {
    id: String(raw?.id || ''),
    categoryId: String(raw?.categoryId || ''),
    categoryName: String(raw?.categoryName || '').trim(),
    managementLevel: normalizeManagementLevel(raw?.managementLevel),
    priority: Number(raw?.priority ?? 0),
    active: raw?.active !== false && raw?.isActive !== false,
  };
}

function normalizeZone(raw: any): JurisdictionZoneItem {
  return {
    zoneId: String(raw?.zoneId || raw?.id || ''),
    code: String(raw?.code || '').trim(),
    name: String(raw?.name || '').trim(),
    zoneType: String(raw?.zoneType || 'ZONE').trim().toUpperCase(),
    wkt: String(raw?.wkt || '').trim(),
    bufferMeters: Number(raw?.bufferMeters ?? 0),
    description: String(raw?.description || '').trim(),
    createdAt: raw?.createdAt,
    updatedAt: raw?.updatedAt,
    jurisdictions: Array.isArray(raw?.jurisdictions)
      ? raw.jurisdictions.map(normalizeMapping)
      : [],
    active: raw?.active !== false && raw?.isActive !== false,
  };
}

/**
 * Determine the dominant management level of a zone for color-coding on the map.
 * Priority: highest priority mapping (or CITY > THIRD_PARTY > WARD if tied).
 */
export function getDominantZoneLevel(zone: JurisdictionZoneItem): ManagementLevel {
  const activeMappings = (zone.jurisdictions || []).filter((j) => j.active !== false);
  const list = activeMappings.length > 0 ? activeMappings : zone.jurisdictions || [];
  if (list.length === 0) return 'WARD';

  const rank: Record<ManagementLevel, number> = {
    CITY: 3,
    THIRD_PARTY: 2,
    WARD: 1,
  };

  const sorted = [...list].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return (rank[b.managementLevel] || 0) - (rank[a.managementLevel] || 0);
  });

  return sorted[0].managementLevel || 'WARD';
}

// ==================== HTTP HELPER ====================

async function gisRequest<T>(
  path: string,
  options: RequestInit = {},
  isMultipart = false
): Promise<ApiResponse<T>> {
  const url = `${BASE_URL}${path}`;
  const token = getAccessToken();

  const headers: Record<string, string> = {
    Accept: 'application/json, */*',
    ...(!isMultipart ? { 'Content-Type': 'application/json' } : {}),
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
  const message =
    payload?.message ||
    (response.status === 403
      ? 'Bạn không có quyền truy cập chức năng Phân vùng GIS.'
      : `Yêu cầu thất bại (${response.status})`);

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(message, response.status, payload);
  }

  return payload || { success: true };
}

// ==================== 4 ADMIN GIS APIs ====================

/**
 * 1. POST /api/v1/admin/jurisdiction-zones/import
 * Import phân vùng địa lý GIS từ tệp CSV UTF-8 (multipart/form-data, trường "file").
 */
export async function importJurisdictionZonesCsv(
  file: File
): Promise<ImportJurisdictionZonesResult> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await gisRequest<any>(
    '/api/v1/admin/jurisdiction-zones/import',
    {
      method: 'POST',
      body: formData,
    },
    true
  );

  const d = res.data || {};
  return {
    totalRowsProcessed: Number(d.totalRowsProcessed ?? 0),
    zonesCreated: Number(d.zonesCreated ?? 0),
    zonesUpdated: Number(d.zonesUpdated ?? 0),
    mappingsCreated: Number(d.mappingsCreated ?? 0),
    mappingsUpdated: Number(d.mappingsUpdated ?? 0),
  };
}

/**
 * 2. GET /api/v1/admin/jurisdiction-zones/resolve
 * Tra cứu phân vùng xử lý theo tọa độ GPS và loại sự cố (mặc định WARD nếu ngoài vùng).
 */
export async function resolveJurisdictionZone(
  params: ResolveJurisdictionParams
): Promise<ResolveJurisdictionResult> {
  const qs = new URLSearchParams({
    latitude: String(params.latitude),
    longitude: String(params.longitude),
    categoryId: params.categoryId.trim(),
  });

  const res = await gisRequest<any>(
    `/api/v1/admin/jurisdiction-zones/resolve?${qs.toString()}`,
    { method: 'GET' }
  );

  const d = res.data || {};
  return {
    matched: Boolean(d.matched),
    zoneId: d.zoneId ?? null,
    zoneCode: d.zoneCode ?? null,
    zoneName: d.zoneName ?? null,
    zoneType: d.zoneType ?? null,
    bufferMeters: d.bufferMeters != null ? Number(d.bufferMeters) : null,
    categoryId: d.categoryId ?? params.categoryId,
    categoryName: d.categoryName ?? null,
    resolvedManagementLevel: normalizeManagementLevel(d.resolvedManagementLevel),
    priority: d.priority != null ? Number(d.priority) : null,
    distanceMeters: d.distanceMeters != null ? Number(d.distanceMeters) : null,
  };
}

/**
 * 3. GET /api/v1/admin/jurisdiction-zones
 * Lấy danh sách phân trang các phân vùng GIS (hỗ trợ boundaryId, province, ward, page, size).
 */
export async function getJurisdictionZones(
  filter: JurisdictionZonesFilter = {}
): Promise<JurisdictionZonePageResponse> {
  const qs = new URLSearchParams();
  if (filter.boundaryId !== undefined && String(filter.boundaryId).trim() !== '') {
    qs.append('boundaryId', String(filter.boundaryId).trim());
  }
  if (filter.province && filter.province.trim()) {
    qs.append('province', filter.province.trim());
  }
  if (filter.ward && filter.ward.trim()) {
    qs.append('ward', filter.ward.trim());
  }
  qs.append('page', String(filter.page ?? 0));
  qs.append('size', String(filter.size ?? 50));

  const res = await gisRequest<any>(
    `/api/v1/admin/jurisdiction-zones?${qs.toString()}`,
    { method: 'GET' }
  );

  const raw = res.data;
  const rawList = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.content)
    ? raw.content
    : [];
  const content = rawList.map(normalizeZone);

  const pageMeta: JurisdictionZonePageMeta = raw?.page
    ? {
        size: Number(raw.page.size ?? filter.size ?? 50),
        number: Number(raw.page.number ?? filter.page ?? 0),
        totalElements: Number(raw.page.totalElements ?? content.length),
        totalPages: Number(raw.page.totalPages ?? 1),
      }
    : {
        size: Number(raw?.size ?? filter.size ?? 50),
        number: Number(raw?.number ?? filter.page ?? 0),
        totalElements: Number(raw?.totalElements ?? content.length),
        totalPages: Number(raw?.totalPages ?? 1),
      };

  return { content, page: pageMeta };
}

/**
 * 4. DELETE /api/v1/admin/jurisdiction-zones/{zoneId}
 * Xóa mềm phân vùng GIS và toàn bộ ánh xạ danh mục liên quan.
 */
export async function deleteJurisdictionZone(zoneId: string): Promise<string> {
  const res = await gisRequest<string>(
    `/api/v1/admin/jurisdiction-zones/${encodeURIComponent(zoneId)}`,
    { method: 'DELETE' }
  );
  return String(res.data || res.message || 'Đã xóa mềm phân vùng GIS thành công.');
}
