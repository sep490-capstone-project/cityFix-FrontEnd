import { APP_CONFIG } from '../config';
import { getAccessToken } from './auth';

export interface PageableParams {
  page?: number;
  size?: number;
  sort?: string[];
}

export interface TicketResponse {
  id: string;
  description: string;
  imageUrl?: string;
  categoryId: string;
  categoryName?: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  dangerLevel: 'SAFE' | 'CAUTION' | 'DANGEROUS' | 'CRITICAL';
  locationMethod: 'AUTO_GPS' | 'MANUAL_ENTRY';
  address: string;
  status: 'INITIATED' | 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';
  latitude: number;
  longitude: number;
  reviewNote?: string;
  createdBy: string;
  createdAt: string;
  deadline: string | null;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string;
  jurisdictionZoneId?: string | null;
}

export interface PageTicketResponse {
  content: TicketResponse[];
  totalPages: number;
  totalElements: number;
  size: number;
  number: number;
}

export interface TicketHistoryItemResponse {
  historyId?: string;
  id?: string;
  ticketId?: string;
  actionType?: string;
  action?: string;
  actorId?: string;
  actorName?: string;
  actor?: string;
  note?: string;
  description?: string;
  createdAt?: string;
  timestamp?: string;
}

const API_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

async function ticketRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(payload?.message || `Lỗi gọi API: ${response.status}`);
  }

  return (payload?.data !== undefined ? payload.data : payload) as T;
}

// API: Lấy danh sách ticket chờ duyệt (INITIATED)
export async function getInitiatedTickets(params?: PageableParams): Promise<PageTicketResponse> {
  const query = new URLSearchParams();
  if (params?.page !== undefined) query.append('page', params.page.toString());
  if (params?.size !== undefined) query.append('size', params.size.toString());
  
  const qString = query.toString() ? `?${query.toString()}` : '';
  return ticketRequest<PageTicketResponse>(`/api/v1/admin/tickets/initiated${qString}`);
}

// API: Lấy lịch sử xử lý hồ sơ (GET /api/v1/tickets/{id}/history)
export async function getTicketHistory(ticketId: string): Promise<TicketHistoryItemResponse[]> {
  const res = await ticketRequest<any>(`/api/v1/tickets/${encodeURIComponent(ticketId)}/history`);
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.content)) return res.content;
  if (Array.isArray(res?.data)) return res.data;
  return [];
}
