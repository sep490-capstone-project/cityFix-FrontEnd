

import { fetch as expoFetch } from 'expo/fetch';
import { File } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL;

console.log('🌐 API BASE URL:', API_BASE_URL);

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
}

interface LoginData {
  accessToken: string;
  refreshToken?: string;
  role?: string;
}

export interface LoginResult {
  accessToken: string;
  refreshToken?: string;
  role?: string;
}

export interface UpdateProfilePayload {
  email?: string;
  fullName: string;
  phoneNumber: string;
  address?: string;
  province?: string;
  ward?: string;
}

export interface UserProfile {
  userId?: string;
  email?: string;
  fullName: string;
  phoneNumber: string;
  address: string;
  province: string;
  ward: string;
  roleName?: string;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string | null;
  departmentId?: string;
  status?: string;
  isAvailable?: boolean;
  completedTasksCount?: number;
  lastLoginLatitude?: number | null;
  lastLoginLongitude?: number | null;
}

export function formatManagementLevel(level?: string | null): string {
  const norm = String(level || '').trim().toUpperCase();
  if (norm === 'CITY') return 'Cấp Thành phố';
  if (norm === 'THIRD_PARTY') return 'Bên thứ 3';
  if (norm === 'WARD') return 'Cấp Phường / Xã';
  return '';
}

export interface StaffSpecialtyItem {
  specialtyId: string;
  name: string;
  description?: string;
  isActive?: boolean;
}

export interface StaffDispatchProfile {
  staffId: string;
  fullName?: string;
  email?: string;
  isAvailable: boolean;
  completedTasksCount: number;
  lastLoginLatitude?: number | null;
  lastLoginLongitude?: number | null;
  specialties: StaffSpecialtyItem[];
}

export interface SubStepItem {
  subStepId: string;
  id?: string;
  stepId: string;
  title: string;
  description?: string;
  orderIndex: number;
}

export interface UpdateTemporaryLocationPayload {
  latitude: number;
  longitude: number;
  province?: string;
  ward?: string;
}

export interface TemporaryLocationData {
  latitude: number;
  longitude: number;
  province?: string;
  ward?: string;
  updatedAt?: string;
  updated: boolean;
}

export function decodeJwt(token: string): Record<string, any> | null {
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return null;
    let base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
    const padLen = (4 - (base64.length % 4)) % 4;
    if (padLen > 0) {
      base64 = base64.padEnd(base64.length + padLen, '=');
    }

    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    let str = '';
    let i = 0;
    while (i < base64.length) {
      const enc1 = chars.indexOf(base64.charAt(i++));
      const enc2 = chars.indexOf(base64.charAt(i++));
      const enc3 = chars.indexOf(base64.charAt(i++));
      const enc4 = chars.indexOf(base64.charAt(i++));
      const chr1 = (enc1 << 2) | (enc2 >> 4);
      const chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
      const chr3 = ((enc3 & 3) << 6) | enc4;
      str += String.fromCharCode(chr1);
      if (enc3 !== 64 && enc3 !== -1) str += String.fromCharCode(chr2);
      if (enc4 !== 64 && enc4 !== -1) str += String.fromCharCode(chr3);
    }
    const jsonPayload = decodeURIComponent(
      str
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    ).replace(/\0+$/g, '');
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
}

export function isTokenExpired(token?: string | null): boolean {
  if (!token) return true;
  const decoded = decodeJwt(token);
  if (!decoded) return false;
  if (typeof decoded.exp === 'number') {
    const nowSec = Date.now() / 1000;
    // Cho phép dung sai lệch đồng hồ (clock skew) 60 giây giữa thiết bị và máy chủ
    return decoded.exp + 60 <= nowSec;
  }
  return false;
}

let onUnauthorizedCallback: (() => void) | null = null;
let lastUnauthorizedTriggerTs = 0;
let suppressUnauthorizedUntil = 0;
let activeMobileRefreshPromise: Promise<LoginResult | null> | null = null;

export function setOnUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorizedCallback = handler;
}

export function setSuppressUnauthorized(durationMs: number = 4000) {
  suppressUnauthorizedUntil = durationMs > 0 ? Date.now() + durationMs : 0;
}

export function notifyUnauthorized() {
  if (Date.now() < suppressUnauthorizedUntil || !onUnauthorizedCallback) {
    return;
  }

  // Nếu vẫn còn refreshToken trong AsyncStorage, thử làm mới token ngầm trước khi buộc đăng xuất
  AsyncStorage.getItem('refreshToken')
    .then(async (refreshTok) => {
      if (Date.now() < suppressUnauthorizedUntil || !onUnauthorizedCallback) {
        return;
      }
      if (refreshTok) {
        const refreshed = await refreshAccessToken(refreshTok);
        if (refreshed?.accessToken) {
          return;
        }
      }
      if (Date.now() < suppressUnauthorizedUntil || !onUnauthorizedCallback) {
        return;
      }
      const now = Date.now();
      if (now - lastUnauthorizedTriggerTs < 2000) return;
      lastUnauthorizedTriggerTs = now;
      if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
    })
    .catch(() => {
      if (Date.now() < suppressUnauthorizedUntil || !onUnauthorizedCallback) {
        return;
      }
      const now = Date.now();
      if (now - lastUnauthorizedTriggerTs < 2000) return;
      lastUnauthorizedTriggerTs = now;
      if (onUnauthorizedCallback) {
        onUnauthorizedCallback();
      }
    });
}

/**
 * Làm mới Access Token bằng Refresh Token trên Mobile
 * POST /api/v1/auth/refresh
 */
export async function refreshAccessToken(
  customRefreshToken?: string | null
): Promise<LoginResult | null> {
  if (activeMobileRefreshPromise) {
    return activeMobileRefreshPromise;
  }

  activeMobileRefreshPromise = (async () => {
    try {
      const refreshTok =
        customRefreshToken || (await AsyncStorage.getItem('refreshToken'));
      if (!refreshTok) {
        return null;
      }

      const response = await rawGlobalFetch(
        `${API_BASE_URL}/api/v1/auth/refresh`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            refreshToken: refreshTok,
          }),
        }
      );

      const payload = (await response.json().catch(() => null)) as
        | ApiResponse<LoginData>
        | null;

      if (!response.ok || !payload?.success || !payload.data?.accessToken) {
        return null;
      }

      await AsyncStorage.setItem('accessToken', payload.data.accessToken);
      if (payload.data.refreshToken) {
        await AsyncStorage.setItem('refreshToken', payload.data.refreshToken);
      }

      console.log('🔄 [Mobile] Access token refreshed via /api/v1/auth/refresh');
      return payload.data;
    } catch (err) {
      console.warn('⚠️ [Mobile] Refresh token error:', err);
      return null;
    } finally {
      activeMobileRefreshPromise = null;
    }
  })();

  return activeMobileRefreshPromise;
}

/**
 * Helper lấy Access Token hợp lệ (tự động gọi POST /api/v1/auth/refresh nếu token hiện tại đã hết hạn)
 */
export async function getValidAccessToken(
  providedToken?: string | null
): Promise<string | null> {
  let token = providedToken || (await AsyncStorage.getItem('accessToken'));
  if (token && !isTokenExpired(token)) {
    return token;
  }
  const refreshed = await refreshAccessToken();
  if (refreshed?.accessToken) {
    return refreshed.accessToken;
  }
  return token;
}

const rawGlobalFetch: typeof fetch = globalThis.fetch.bind(globalThis);

if (!(globalThis as any).__cityfixMobileFetchWrapped) {
  (globalThis as any).__cityfixMobileFetchWrapped = true;
  globalThis.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const urlStr =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.toString()
        : (input as Request).url || '';

    const isAuthEndpoint =
      urlStr.includes('/api/v1/auth/login') ||
      urlStr.includes('/api/v1/auth/logout') ||
      urlStr.includes('/api/v1/auth/register') ||
      urlStr.includes('/api/v1/auth/refresh') ||
      urlStr.includes('/api/v1/auth/verify-phone-firebase') ||
      urlStr.includes('/api/v1/auth/reset-password');

    // 1. Nếu token hiện tại đã hết hạn, tự động refresh trước khi gửi request
    if (
      API_BASE_URL &&
      urlStr.startsWith(API_BASE_URL) &&
      !isAuthEndpoint &&
      Date.now() >= suppressUnauthorizedUntil
    ) {
      const currentToken = await AsyncStorage.getItem('accessToken');
      if (currentToken && isTokenExpired(currentToken)) {
        const refreshed = await refreshAccessToken();
        if (refreshed?.accessToken && init?.headers) {
          if (init.headers instanceof Headers) {
            init.headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
          } else if (Array.isArray(init.headers)) {
            const idx = init.headers.findIndex(
              ([k]) => k.toLowerCase() === 'authorization'
            );
            if (idx >= 0) init.headers[idx][1] = `Bearer ${refreshed.accessToken}`;
          } else {
            (init.headers as Record<string, string>)['Authorization'] =
              `Bearer ${refreshed.accessToken}`;
          }
        }
      }
    }

    const response = await rawGlobalFetch(input, init);

    // 2. Nếu Backend trả về 401, tự động gọi POST /api/v1/auth/refresh và retry request đúng 1 lần
    if (
      response.status === 401 &&
      API_BASE_URL &&
      urlStr.startsWith(API_BASE_URL) &&
      !isAuthEndpoint &&
      Date.now() >= suppressUnauthorizedUntil
    ) {
      const refreshed = await refreshAccessToken();
      if (refreshed?.accessToken) {
        const retryInit: RequestInit = { ...(init || {}) };
        const nextHeaders: Record<string, string> = {};
        if (init?.headers) {
          if (init.headers instanceof Headers) {
            init.headers.forEach((v, k) => {
              nextHeaders[k] = v;
            });
          } else if (Array.isArray(init.headers)) {
            init.headers.forEach(([k, v]) => {
              nextHeaders[k] = v;
            });
          } else {
            Object.assign(nextHeaders, init.headers);
          }
        }
        nextHeaders['Authorization'] = `Bearer ${refreshed.accessToken}`;
        retryInit.headers = nextHeaders;
        return rawGlobalFetch(input, retryInit);
      }
    }

    return response;
  };
}

export interface RegisterPayload {
  email: string;
  password: string;
  fullName: string;
  phoneNumber: string;
  province: string;
  ward: string;
  roleName?: string;
  departmentId?: string;
  status?: string;
  address: string;
}

/* =========================================================
   VIETNAM TIMEZONE DATE/TIME HELPERS (UTC+7 / Asia/Ho_Chi_Minh)
   Backend trả về chuỗi ISO LocalDateTime theo giờ UTC nhưng không có hậu tố 'Z'
   (ví dụ: "2026-11-26T05:50:12.123456"), khiến new Date() hiểu nhầm là giờ local
   và bị lệch 7 tiếng. Các hàm dưới đây tự động chuẩn hóa chuỗi UTC và hiển thị
   đúng múi giờ Việt Nam (UTC+7).
   ========================================================= */

export function tryParseBackendDate(
  dateInput?: string | number | Date | null
): Date | null {
  if (dateInput === null || dateInput === undefined || dateInput === '') {
    return null;
  }
  if (dateInput instanceof Date) {
    return isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return isNaN(d.getTime()) ? null : d;
  }

  let str = String(dateInput).trim();
  if (!str) return null;

  const isIsoDateTime = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(str);
  if (isIsoDateTime) {
    // Luôn chuẩn hóa dấu cách thành 'T' (kể cả khi đã có offset +07:00)
    str = str.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
    // Cắt gọn phần thập phân > 3 chữ số (microsecond/nanosecond từ Java LocalDateTime để Hermes parse an toàn)
    str = str.replace(/(\.\d{3})\d+/, '$1');
    // Chuẩn hóa offset dạng +0700 -> +07:00
    str = str.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');

    const hasTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(str);
    if (!hasTimezone) {
      str = `${str}Z`;
    }
  }

  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function parseBackendDate(dateInput?: string | number | Date | null): Date {
  return tryParseBackendDate(dateInput) || new Date();
}

export function getVietnamDateParts(dateInput?: string | number | Date | null): {
  day: string;
  month: string;
  year: string;
  hours: string;
  minutes: string;
  seconds: string;
} {
  const date = parseBackendDate(dateInput);
  const utcMs = date.getTime();
  const validMs = isNaN(utcMs) ? Date.now() : utcMs;
  // Cộng 7 tiếng (UTC+7) rồi đọc qua getUTC* để luôn cố định giờ Việt Nam bất kể múi giờ cài đặt trên máy
  const vnDate = new Date(validMs + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');

  return {
    day: pad(vnDate.getUTCDate()),
    month: pad(vnDate.getUTCMonth() + 1),
    year: String(vnDate.getUTCFullYear()),
    hours: pad(vnDate.getUTCHours()),
    minutes: pad(vnDate.getUTCMinutes()),
    seconds: pad(vnDate.getUTCSeconds()),
  };
}

export function formatVietnamDate(
  dateInput?: string | number | Date | null,
  includeYear: boolean = true
): string {
  const parsed = tryParseBackendDate(dateInput);
  if (!parsed) return '';
  const { day, month, year } = getVietnamDateParts(parsed);
  return includeYear ? `${day}/${month}/${year}` : `${day}/${month}`;
}

export function formatVietnamTime(dateInput?: string | number | Date | null): string {
  const parsed = tryParseBackendDate(dateInput);
  if (!parsed) return '';
  const { hours, minutes } = getVietnamDateParts(parsed);
  return `${hours}:${minutes}`;
}

export function formatVietnamDateTime(dateInput?: string | number | Date | null): string {
  const parsed = tryParseBackendDate(dateInput);
  if (!parsed) return 'Vừa xong';
  const { hours, minutes, day, month, year } = getVietnamDateParts(parsed);
  return `${hours}:${minutes} · ${day}/${month}/${year}`;
}

export function formatShortTicketCode(rawId?: string | null): string {
  const clean = String(rawId || '').trim();
  if (!clean) return 'CHỜ CẤP MÃ';
  // Loại bỏ tiền tố CF- hoặc # nếu có để đồng bộ với cổng Web (#8ký_tự_đầu)
  const stripped = clean.replace(/^(CF-|#)/i, '');
  const shortHex = stripped.includes('-')
    ? stripped.split('-')[0]
    : stripped.slice(0, 8);
  return `#${shortHex.toLowerCase()}`;
}

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 100;
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{10,100}$/;
export const PASSWORD_REQUIREMENT_TEXT =
  'Mật khẩu cần ít nhất 10 ký tự, bao gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt.';

export interface PasswordRuleChecks {
  hasMinLen: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasDigit: boolean;
  hasSpecial: boolean;
  hasNoSpaces: boolean;
}

export function getPasswordRuleChecks(password: string): PasswordRuleChecks {
  const pw = password || '';
  return {
    hasMinLen: pw.length >= PASSWORD_MIN_LENGTH,
    hasUpper: /[A-Z]/.test(pw),
    hasLower: /[a-z]/.test(pw),
    hasDigit: /\d/.test(pw),
    hasSpecial: /[^A-Za-z0-9\s]/.test(pw),
    hasNoSpaces: !/\s/.test(pw),
  };
}

export function validateStrongPassword(password: string): string | null {
  if (!password) {
    return 'Vui lòng nhập mật khẩu.';
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Mật khẩu phải có tối thiểu ${PASSWORD_MIN_LENGTH} ký tự.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Mật khẩu không được vượt quá ${PASSWORD_MAX_LENGTH} ký tự.`;
  }
  if (/\s/.test(password)) {
    return 'Mật khẩu không được chứa khoảng trắng.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 chữ cái viết hoa (A-Z).';
  }
  if (!/[a-z]/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 chữ cái viết thường (a-z).';
  }
  if (!/\d/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 chữ số (0-9).';
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 ký tự đặc biệt (VD: @, #, $, !, %, ...).';
  }
  return null;
}

function extractRetryAfterSeconds(response: Response, message?: string): number {
  const header = response.headers?.get?.('Retry-After');
  if (header) {
    const asNum = Number(header.trim());
    if (Number.isFinite(asNum) && asNum > 0) {
      return Math.ceil(asNum);
    }
    const asDate = Date.parse(header);
    if (!Number.isNaN(asDate)) {
      const diffSec = Math.ceil((asDate - Date.now()) / 1000);
      if (diffSec > 0) return diffSec;
    }
  }
  if (message) {
    const secMatch = message.match(/(\d+)\s*(giây|s\b|sec)/i);
    if (secMatch) {
      const s = Number(secMatch[1]);
      if (s > 0) return s;
    }
    const minMatch = message.match(/(\d+)\s*(phút|p\b|min)/i);
    if (minMatch) {
      const m = Number(minMatch[1]);
      if (m > 0) return m * 60;
    }
  }
  return 120;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    skipUnauthorizedNotify: boolean = false,
    public readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'ApiError';
    if (
      !skipUnauthorizedNotify &&
      (status === 401 ||
        message.includes('Phiên đăng nhập đã hết') ||
        message.toLowerCase().includes('token expired') ||
        message.toLowerCase().includes('jwt expired'))
    ) {
      notifyUnauthorized();
    }
  }
}

/* =========================================================
   AUTH
   ========================================================= */

export async function login(
  email: string,
  password: string,
  coords?: { latitude?: number; longitude?: number }
): Promise<LoginResult> {
  let response: Response;

  const loginBody: Record<string, any> = {
    email: email.trim().toLowerCase(),
    password,
  };
  if (
    coords &&
    typeof coords.latitude === 'number' &&
    typeof coords.longitude === 'number' &&
    Number.isFinite(coords.latitude) &&
    Number.isFinite(coords.longitude) &&
    !(coords.latitude === 0 && coords.longitude === 0)
  ) {
    loginBody.latitude = coords.latitude;
    loginBody.longitude = coords.longitude;
  }

  try {
    response = await fetch(
      `${API_BASE_URL}/api/v1/auth/login`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(loginBody),
      }
    );
  } catch {
    throw new ApiError(
      'Không thể kết nối đến máy chủ. Vui lòng thử lại.',
      undefined,
      true
    );
  }

  const payload =
    (await response.json().catch(() => null)) as
    | ApiResponse<LoginData>
    | null;

  const isRateLimited = response.status === 429;
  const retryAfterSeconds = isRateLimited
    ? extractRetryAfterSeconds(response, payload?.message)
    : undefined;
  const message =
    payload?.message ||
    (isRateLimited
      ? 'Bạn đã nhập sai mật khẩu quá 5 lần. Tài khoản tạm khóa đăng nhập trong 2 phút, vui lòng thử lại sau.'
      : 'Đăng nhập không thành công. Vui lòng thử lại.');

  if (
    !response.ok ||
    !payload?.success ||
    !payload.data?.accessToken
  ) {
    throw new ApiError(message, response.status, true, retryAfterSeconds);
  }

  // Lưu đồng bộ accessToken và refreshToken ngay khi login thành công
  try {
    await AsyncStorage.setItem('accessToken', payload.data.accessToken);
    if (payload.data.refreshToken) {
      await AsyncStorage.setItem('refreshToken', payload.data.refreshToken);
    }
  } catch {}

  return payload.data;
}

/* =========================================================
   USER PROFILE
   ========================================================= */

export async function getProfile(accessToken?: string | null): Promise<UserProfile> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }
  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}/api/v1/profile`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
  }

  const payload = (await response.json().catch(() => null)) as
    | ApiResponse<UserProfile>
    | null;

  const message =
    payload?.message || 'Không thể lấy thông tin profile người dùng.';

  if (!response.ok || !payload?.success || !payload.data) {
    throw new ApiError(message, response.status);
  }

  return payload.data;
}

/* =========================================================
/* =========================================================
   UPDATE USER PROFILE
   PUT /api/v1/profile
   ========================================================= */

export async function updateProfile(
  data: UpdateProfilePayload,
  accessToken?: string | null
): Promise<UserProfile> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}/api/v1/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ...data,
        ...(data.email !== undefined ? { email: data.email.trim().toLowerCase() } : {}),
      }),
    });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
  }

  const payload = (await response.json().catch(() => null)) as
    | ApiResponse<UserProfile>
    | null;

  const message =
    payload?.message || `Cập nhật thông tin thất bại (${response.status})`;

  if (!response.ok || !payload?.success || !payload.data) {
    throw new ApiError(message, response.status);
  }

  return payload.data;
}

/* =========================================================
   UPDATE MY PHONE NUMBER (VIA FIREBASE PHONE AUTH)
   PUT /api/v1/profile/phone
   ========================================================= */

export async function updateMyPhoneNumber(
  firebaseIdToken: string,
  newPhoneNumber?: string,
  accessToken?: string | null
): Promise<UserProfile> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const cleanPhone = (newPhoneNumber || '').replace(/\s+/g, '');
  const bodyPayload: Record<string, any> = {
    firebaseIdToken: firebaseIdToken.trim(),
  };
  if (cleanPhone) {
    bodyPayload.phoneNumber = cleanPhone;
    bodyPayload.newPhoneNumber = cleanPhone;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/profile/phone`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(bodyPayload),
    });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
  }

  const payload = (await response.json().catch(() => null)) as
    | ApiResponse<UserProfile>
    | null;

  const message =
    payload?.message || `Cập nhật số điện thoại thất bại (${response.status})`;

  if (!response.ok || !payload?.success || !payload.data) {
    throw new ApiError(message, response.status);
  }

  return payload.data;
}

/* =========================================================
   UPDATE TEMPORARY GPS LOCATION (FOR NEARBY / SAME-WARD SOS ALERTS)
   PUT /api/v1/profile/temporary-location
   ========================================================= */

export async function updateTemporaryLocation(
  data: UpdateTemporaryLocationPayload,
  accessToken?: string | null
): Promise<TemporaryLocationData | null> {
  if (
    !Number.isFinite(data.latitude) ||
    !Number.isFinite(data.longitude) ||
    (data.latitude === 0 && data.longitude === 0)
  ) {
    return null;
  }

  const token = await getValidAccessToken(accessToken);
  if (!token) {
    return null;
  }

  const fullBody: Record<string, any> = {
    latitude: data.latitude,
    longitude: data.longitude,
  };
  if (data.province && data.province.trim()) {
    fullBody.province = data.province.trim();
  }
  if (data.ward && data.ward.trim()) {
    fullBody.ward = data.ward.trim();
  }

  const sendRequest = async (bodyObj: Record<string, any>) => {
    const res = await fetch(`${API_BASE_URL}/api/v1/profile/temporary-location`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: '*/*',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(bodyObj),
    });
    const parsed = (await res.json().catch(() => null)) as
      | ApiResponse<TemporaryLocationData>
      | null;
    return { res, parsed };
  };

  try {
    let { res, parsed } = await sendRequest(fullBody);

    // Phòng trường hợp BE chỉ khai báo đúng 2 trường latitude/longitude và bật strict deserialization
    if (!res.ok && res.status === 400 && (fullBody.province || fullBody.ward)) {
      const retry = await sendRequest({
        latitude: data.latitude,
        longitude: data.longitude,
      });
      res = retry.res;
      parsed = retry.parsed;
    }

    if (!res.ok || !parsed?.success || !parsed.data) {
      console.warn(
        '⚠️ Cập nhật vị trí tạm thời không thành công:',
        parsed?.message || res.status
      );
      return null;
    }

    return parsed.data;
  } catch (err: any) {
    console.warn('⚠️ Lỗi mạng khi cập nhật vị trí tạm thời:', err?.message || err);
    return null;
  }
}

/**
 * V46: Lấy hồ sơ điều phối của Đội (trạng thái rảnh/bận, số việc xong, vị trí gần nhất, chuyên môn)
 * GET /api/v1/staffs/{staffId}/dispatch-profile
 */
export async function getStaffDispatchProfile(
  staffId: string,
  accessToken?: string | null
): Promise<StaffDispatchProfile | null> {
  const cleanId = (staffId || '').trim();
  if (!cleanId) return null;

  const token = await getValidAccessToken(accessToken);
  if (!token) return null;

  try {
    const res = await fetch(
      `${API_BASE_URL}/api/v1/staffs/${encodeURIComponent(cleanId)}/dispatch-profile`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const parsed = (await res.json().catch(() => null)) as
      | ApiResponse<any>
      | null;
    if (!res.ok || !parsed?.success || !parsed.data) {
      return null;
    }
    const raw = parsed.data;
    const specialties: StaffSpecialtyItem[] = Array.isArray(raw.specialties)
      ? raw.specialties
          .map((s: any) => ({
            specialtyId: String(s?.specialtyId || s?.id || ''),
            name: String(s?.name || ''),
            description: s?.description,
            isActive: s?.isActive ?? s?.active ?? true,
          }))
          .filter((s: StaffSpecialtyItem) => Boolean(s.specialtyId && s.name))
      : [];

    return {
      staffId: String(raw.staffId || raw.userId || raw.id || cleanId),
      fullName: raw.fullName,
      email: raw.email,
      isAvailable: raw.isAvailable !== false,
      completedTasksCount: Number(raw.completedTasksCount ?? 0),
      lastLoginLatitude:
        typeof raw.lastLoginLatitude === 'number' ? raw.lastLoginLatitude : null,
      lastLoginLongitude:
        typeof raw.lastLoginLongitude === 'number' ? raw.lastLoginLongitude : null,
      specialties,
    };
  } catch (err: any) {
    console.warn('⚠️ Không thể tải hồ sơ điều phối của Đội:', err?.message || err);
    return null;
  }
}

/**
 * V46: Đội (STAFF) tự cập nhật tọa độ hoạt động gần nhất (last_login_location)
 * PATCH /api/v1/staffs/location
 */
export async function updateStaffLocation(
  latitude: number,
  longitude: number,
  accessToken?: string | null
): Promise<StaffDispatchProfile | null> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    (latitude === 0 && longitude === 0)
  ) {
    return null;
  }

  const token = await getValidAccessToken(accessToken);
  if (!token) return null;

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/staffs/location`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ latitude, longitude }),
    });
    const parsed = (await res.json().catch(() => null)) as
      | ApiResponse<any>
      | null;
    if (!res.ok || !parsed?.success) {
      console.warn(
        '⚠️ Cập nhật vị trí Đội không thành công:',
        parsed?.message || res.status
      );
      return null;
    }
    const raw = parsed.data || {};
    return {
      staffId: String(raw.staffId || raw.userId || raw.id || ''),
      fullName: raw.fullName,
      email: raw.email,
      isAvailable: raw.isAvailable !== false,
      completedTasksCount: Number(raw.completedTasksCount ?? 0),
      lastLoginLatitude:
        typeof raw.lastLoginLatitude === 'number' ? raw.lastLoginLatitude : latitude,
      lastLoginLongitude:
        typeof raw.lastLoginLongitude === 'number' ? raw.lastLoginLongitude : longitude,
      specialties: Array.isArray(raw.specialties)
        ? raw.specialties
            .map((s: any) => ({
              specialtyId: String(s?.specialtyId || s?.id || ''),
              name: String(s?.name || ''),
              description: s?.description,
              isActive: s?.isActive ?? s?.active ?? true,
            }))
            .filter((s: StaffSpecialtyItem) => Boolean(s.specialtyId && s.name))
        : [],
    };
  } catch (err: any) {
    console.warn('⚠️ Lỗi mạng khi cập nhật vị trí Đội:', err?.message || err);
    return null;
  }
}

/**
 * V47: Lấy danh sách checklist mẫu (SubStep) của một Step theo thứ tự orderIndex
 * GET /api/v1/admin/sub-steps/step/{stepId} (ADMIN, MANAGER, STAFF)
 */
export async function getSubStepsByStep(
  stepId: string,
  accessToken?: string | null
): Promise<SubStepItem[]> {
  const cleanId = (stepId || '').trim();
  if (!cleanId) return [];

  const token = await getValidAccessToken(accessToken);
  if (!token) return [];

  try {
    const res = await fetch(
      `${API_BASE_URL}/api/v1/admin/sub-steps/step/${encodeURIComponent(cleanId)}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const parsed = (await res.json().catch(() => null)) as ApiResponse<any> | null;
    if (!res.ok || !parsed?.success) return [];
    const list = Array.isArray(parsed.data) ? parsed.data : [];
    return list
      .map((s: any) => ({
        subStepId: String(s?.subStepId || s?.id || ''),
        id: String(s?.subStepId || s?.id || ''),
        stepId: String(s?.stepId || cleanId),
        title: String(s?.title || '').trim(),
        description: s?.description ?? '',
        orderIndex: Number(s?.orderIndex ?? 1),
      }))
      .filter((s: SubStepItem) => Boolean(s.subStepId && s.title))
      .sort((a: SubStepItem, b: SubStepItem) => a.orderIndex - b.orderIndex);
  } catch {
    return [];
  }
}

/* =========================================================
   GENERIC POST
   ========================================================= */

async function post<T>(
  path: string,
  body: unknown
): Promise<ApiResponse<T>> {
  let response: Response;

  try {
    response = await fetch(
      `${API_BASE_URL}${path}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
      }
    );
  } catch {
    throw new ApiError(
      'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
    );
  }

  const payload =
    (await response.json().catch(() => null)) as
    | ApiResponse<T>
    | null;

  const message =
    payload?.message ||
    'Yêu cầu không thành công. Vui lòng thử lại.';

  if (!response.ok || !payload?.success) {
    throw new ApiError(message, response.status);
  }

  return payload;
}

/* =========================================================
   REGISTER
   ========================================================= */

export async function register(
  payload: RegisterPayload
): Promise<void> {
  await post('/api/v1/auth/register', {
    ...payload,
    email: payload.email.trim().toLowerCase(),
    fullName: payload.fullName.trim(),
    phoneNumber: payload.phoneNumber.replace(/\s/g, ''),
    province: payload.province.trim(),
    ward: payload.ward.trim(),
    address: payload.address.trim(),
  });
}

/* =========================================================
   VERIFY PHONE FIREBASE
   POST /api/v1/auth/verify-phone-firebase
   ========================================================= */

export interface VerifyPhoneFirebaseData {
  accessToken: string;
  refreshToken: string;
}

export async function verifyPhoneFirebase(
  firebaseIdToken: string
): Promise<VerifyPhoneFirebaseData> {
  if (!firebaseIdToken || !firebaseIdToken.trim()) {
    throw new ApiError('Thiếu mã xác thực Firebase ID Token.');
  }
  const payload = await post<VerifyPhoneFirebaseData>(
    '/api/v1/auth/verify-phone-firebase',
    {
      firebaseIdToken: firebaseIdToken.trim(),
    }
  );
  if (payload.data?.accessToken) {
    try {
      await AsyncStorage.setItem('accessToken', payload.data.accessToken);
      if (payload.data.refreshToken) {
        await AsyncStorage.setItem('refreshToken', payload.data.refreshToken);
      }
    } catch {}
  }
  return payload.data || { accessToken: '', refreshToken: '' };
}

/* =========================================================
   RESET PASSWORD (VIA FIREBASE PHONE AUTH)
   POST /api/v1/auth/reset-password
   ========================================================= */

export async function resetPassword(
  firebaseIdToken: string,
  newPassword: string
): Promise<void> {
  if (!firebaseIdToken || !firebaseIdToken.trim()) {
    throw new ApiError('Thiếu mã xác thực Firebase ID Token.');
  }
  const pwErr = validateStrongPassword(newPassword);
  if (pwErr) {
    throw new ApiError(pwErr);
  }
  await post('/api/v1/auth/reset-password', {
    firebaseIdToken: firebaseIdToken.trim(),
    newPassword,
  });
}

/* =========================================================
   VERIFY EMAIL (Legacy Fallback)
   ========================================================= */

export async function verifyEmail(
  email: string,
  otp: string
): Promise<void> {
  await post('/api/v1/auth/verify-email', {
    email: email.trim(),
    otp: otp.trim(),
  });
}

/* =========================================================
   UPLOAD REPORT IMAGE
   STEP 2
   POST /api/v1/tickets/upload-image
   ========================================================= */

export const MAX_UPLOAD_FILES = 7;
export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50MB

export function isAllowedMediaType(
  mimeType?: string | null,
  fileNameOrUri?: string | null
): { allowed: boolean; isVideo: boolean } {
  const mime = (mimeType || '').toLowerCase().trim();
  const uri = (fileNameOrUri || '').toLowerCase().trim();

  const isVideoMime = mime.startsWith('video/');
  const isImageMime = mime.startsWith('image/');
  const isVideoExt = /\.(mp4|mov|m4v|avi|mkv|webm|3gp)(\?.*)?$/i.test(uri);
  const isImageExt = /\.(jpg|jpeg|png|webp|heic|heif|gif|bmp)(\?.*)?$/i.test(uri);

  const isVideo = isVideoMime || (!isImageMime && isVideoExt);
  const isImage = isImageMime || (!isVideoMime && isImageExt);

  return {
    allowed: isImage || isVideo,
    isVideo,
  };
}

/**
 * Kiểm tra xem URL có phải là tệp Video (trên Cloudinary hoặc local URI) hay không.
 */
export function isVideoUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.split('?')[0].toLowerCase();
  return (
    clean.includes('/video/upload/') ||
    /\.(mp4|mov|webm|avi|3gp|mkv|m4v)$/i.test(clean)
  );
}

/**
 * Chuyển đổi URL video Cloudinary (/video/upload/.../*.mp4|.mov) sang URL ảnh frame thumbnail (.jpg)
 * để component <Image> của React Native hiển thị được ảnh xem trước của video.
 */
export function getMediaThumbnailUrl(url?: string | null): string {
  if (!url) return '';
  if (!isVideoUrl(url)) return url;
  if (url.includes('res.cloudinary.com') || url.includes('/video/upload/')) {
    if (/\.(mp4|mov|webm|avi|3gp|mkv|m4v)(\?.*)?$/i.test(url)) {
      return url.replace(/\.(mp4|mov|webm|avi|3gp|mkv|m4v)(\?.*)?$/i, '.jpg$2');
    }
    return `${url}.jpg`;
  }
  return url;
}

interface UploadImageItem {
  publicId: string;
  secureUrl: string;
  format?: string;
  width?: number;
  height?: number;
  bytes?: number;
  createdAt?: string;
}

interface UploadImageResponse {
  success: boolean;
  message?: string;
  data?: UploadImageItem[];
}

// export async function uploadReportImage(
//   uri: string,
//   accessToken?: string | null
// ): Promise<string> {
//   const formData = new FormData();

//   formData.append(
//     'files',
//     {
//       uri,
//       name: `report-${Date.now()}.jpg`,
//       type: 'image/jpeg',
//     } as any
//   );

//   let response: Response;

//   try {
//     response = await fetch(
//       `${API_BASE_URL}/api/v1/tickets/upload-image?folder=cityfix%2Freports`,
//       {
//         method: 'POST',
//         headers: {
//           Accept: 'application/json',
//           Authorization: `Bearer ${token}`,
//         },
//         body: formData,
//       }
//     );
//   } catch {
//     throw new ApiError(
//       'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
//     );
//   }

//   const payload =
//     (await response.json().catch(() => null)) as
//       | UploadImageResponse
//       | null;

//   const message =
//     payload?.message ||
//     'Tải ảnh lên thất bại. Vui lòng thử lại.';

//   if (
//     !response.ok ||
//     !payload?.success ||
//     !payload.data?.length
//   ) {
//     throw new ApiError(message, response.status);
//   }

//   const secureUrl = payload.data[0]?.secureUrl;

//   if (!secureUrl) {
//     throw new ApiError(
//       'Upload thành công nhưng server không trả về secureUrl.'
//     );
//   }

//   return secureUrl;
// }


export async function uploadReportImage(
  uri: string,
  accessToken?: string | null
): Promise<string> {
  const url =
    `${API_BASE_URL}/api/v1/tickets/upload-image?folder=cityfix%2Freports`;

  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  console.log('==============================');
  console.log('📤 START UPLOAD');
  console.log('🌐 URL:', url);
  console.log('📱 URI:', uri);
  console.log('🔑 TOKEN:', accessToken ? 'EXISTS' : 'NULL');
  console.log('==============================');

  try {
    // Convert local URI thành Expo File
    const file = new File(uri);

    console.log('📄 File created:', file.name);
    console.log('📏 File size:', file.size);

    const mediaCheck = isAllowedMediaType((file as any).type, file.name || uri);
    if (!mediaCheck.allowed) {
      throw new ApiError(
        `Định dạng tệp không hợp lệ (${file.name || 'unknown'}). Hệ thống chỉ chấp nhận Ảnh hoặc Video.`
      );
    }

    if (typeof file.size === 'number' && file.size > 0) {
      if (mediaCheck.isVideo && file.size > MAX_VIDEO_SIZE_BYTES) {
        throw new ApiError(
          `Dung lượng video (${(file.size / (1024 * 1024)).toFixed(1)}MB) vượt quá giới hạn cho phép (Tối đa 50MB).`
        );
      }
      if (!mediaCheck.isVideo && file.size > MAX_IMAGE_SIZE_BYTES) {
        throw new ApiError(
          `Dung lượng ảnh (${(file.size / (1024 * 1024)).toFixed(1)}MB) vượt quá giới hạn cho phép (Tối đa 10MB).`
        );
      }
    }

    const formData = new FormData();

    formData.append('files', file as any);

    console.log('🚀 Sending request...');

    const response = await expoFetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    });

    console.log('✅ RESPONSE RECEIVED');
    console.log('📡 STATUS:', response.status);
    console.log('📡 OK:', response.ok);

    const text = await response.text();

    console.log('📦 RESPONSE BODY:', text);

    if (!response.ok) {
      throw new ApiError(
        'Tải ảnh lên thất bại. Vui lòng thử lại.',
        response.status
      );
    }

    const payload = JSON.parse(text);

    console.log('📦 PARSED DATA:', payload);

    const secureUrl = payload?.data?.[0]?.secureUrl;

    if (!secureUrl) {
      throw new ApiError(
        'Hệ thống không trả về đường dẫn ảnh. Vui lòng thử lại.'
      );
    }

    console.log('☁️ CLOUDINARY URL:', secureUrl);

    return secureUrl;
  } catch (error) {
    console.error('==============================');
    console.error('❌ UPLOAD ERROR');
    console.error('❌ ERROR:', error);
    console.error(
      '❌ MESSAGE:',
      error instanceof Error
        ? error.message
        : 'unknown'
    );
    console.error('==============================');

    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(
      error instanceof Error
        ? error.message
        : 'Không thể tải ảnh lên. Vui lòng thử lại.'
    );
  }
}


/* =========================================================
   AI ANALYSIS
   STEP 3
   POST /api/v1/tickets/analyze
   ========================================================= */

export interface MatchedJurisdictionItem {
  zoneId?: string;
  zoneName?: string;
  categoryId?: string;
  categoryName?: string;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string;
  [key: string]: any;
}

export interface AIAnalysisResponse {
  analysisId?: string;
  subCategoryIds?: string[];
  subCategoryNames?: string[];
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
  confidenceScore: number;
  description: string;
  isValidIssue?: boolean;
  urgency?: number;
  impact?: number;
  severityScore?: number;
  context?: number;
  baseScore?: number;
  finalPriorityScore?: number;
  priorityReasoning?: string;
  // V52: Ngữ cảnh địa giới & phân vùng PostGIS
  resolvedProvince?: string | null;
  resolvedWard?: string | null;
  matchedJurisdictions?: MatchedJurisdictionItem[];
  // Fallbacks / legacy
  categoryId?: string;
  categoryName?: string | null;
  subCategoryId?: string;
  subCategoryName?: string | null;
  severity?: string;
  dangerLevel?: string;
}

export async function analyzeReportImage(
  imageUrl: string,
  accessToken?: string | null,
  coords?: { latitude?: number | null; longitude?: number | null } | null
): Promise<AIAnalysisResponse> {
  const url = `${API_BASE_URL}/api/v1/tickets/analyze`;

  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  const latNum =
    coords?.latitude !== null && coords?.latitude !== undefined
      ? Number(coords.latitude)
      : NaN;
  const lngNum =
    coords?.longitude !== null && coords?.longitude !== undefined
      ? Number(coords.longitude)
      : NaN;
  const hasValidPair =
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lngNum >= -180 &&
    lngNum <= 180;

  const requestBody: Record<string, any> = {
    mediaUrl: imageUrl,
    mediaUrls: [imageUrl],
  };
  if (hasValidPair) {
    requestBody.latitude = latNum;
    requestBody.longitude = lngNum;
  }

  console.log('==============================');
  console.log('🤖 START ANALYZE API');
  console.log('🌐 URL:', url);
  console.log('🖼️ IMAGE:', imageUrl);
  if (hasValidPair) {
    console.log('📍 GPS COORDS:', latNum, lngNum);
  }
  console.log('🔑 TOKEN:', accessToken ? 'EXISTS' : 'NULL');
  console.log('==============================');

  let response: Response;

  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    console.error('❌ FETCH ERROR:', error);

    throw new ApiError(
      error instanceof Error
        ? error.message
        : 'Không thể kết nối đến máy chủ.'
    );
  }

  console.log('📡 ANALYZE STATUS:', response.status);
  console.log('📡 ANALYZE OK:', response.ok);

  const text = await response.text();

  console.log('📦 ANALYZE RESPONSE:', text);

  let payload: any = null;

  try {
    payload = JSON.parse(text);
  } catch {
    console.log('⚠️ Response không phải JSON');
  }

  console.log('🤖 AI PAYLOAD:', payload);

  if (!response.ok) {
    throw new ApiError(
      payload?.message ||
      'Không thể phân tích hình ảnh lúc này. Vui lòng thử lại.',
      response.status
    );
  }

  if (!payload?.success || !payload?.data) {
    throw new ApiError(
      payload?.message ||
      'Hệ thống chưa trả về kết quả phân tích. Vui lòng thử lại.',
      response.status
    );
  }

  return payload.data;
}





export interface CreateTicketRequest {
  description: string;
  imageUrl: string;
  imageUrls?: string[];
  images?: string[];
  subCategoryIds: string[];
  priority: string;
  priorityReasoning?: string;
  locationMethod: 'AUTO_GPS' | 'MANUAL_ENTRY' | string;
  address: string;
  latitude: number;
  longitude: number;
  confidenceScore?: number;
  isAnonymous?: boolean;
  // Optional / legacy fields (omitted from outgoing payload)
  categoryId?: string;
  severity?: string;
  dangerLevel?: string;
  aiCategoryId?: string;
  aiSeverity?: string;
  aiDangerLevel?: string;
  aiDescription?: string;
  aiConfidenceScore?: number;
  isAiAccepted?: boolean;
}

export interface DuplicateTicketItem {
  id?: string;
  ticketId?: string;
  categoryId?: string;
  categoryName?: string;
  subCategoryId?: string;
  subCategoryName?: string;
  subCategories?: Array<{
    subCategoryId?: string;
    categoryId?: string;
    name?: string;
    subCategoryName?: string;
  }>;
  categories?: Array<{
    categoryId?: string;
    categoryName?: string;
    name?: string;
  }>;
  description?: string;
  address?: string;
  imageUrl?: string;
  imageUrls?: string[];
  latitude?: number;
  longitude?: number;
  distance?: number | string;
  distanceMeters?: number;
  upvotes?: number;
  upvoteCount?: number;
  status?: string;
  createdAt?: string;
  similarity?: number;
}

/* =========================================================
   CREATE TICKET
   POST /api/v1/tickets
   ========================================================= */

export async function createTicket(
  data: CreateTicketRequest,
  accessToken?: string | null
) {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  const resolvedImageUrls =
    Array.isArray(data.imageUrls) && data.imageUrls.length > 0
      ? data.imageUrls.filter(Boolean)
      : Array.isArray(data.images) && data.images.length > 0
        ? data.images.filter(Boolean)
        : data.imageUrl
          ? [data.imageUrl]
          : [];

  const payloadBody = {
    description: data.description,
    imageUrl: data.imageUrl || resolvedImageUrls[0] || '',
    imageUrls: resolvedImageUrls,
    images: resolvedImageUrls,
    categoryId: data.categoryId || (Array.isArray(data.subCategoryIds) && data.subCategoryIds[0]) || '',
    subCategoryIds: Array.isArray(data.subCategoryIds) && data.subCategoryIds.length > 0
      ? data.subCategoryIds
      : (data as any).subCategoryId
        ? [(data as any).subCategoryId]
        : [],
    severity: (data.severity || data.priority || 'LOW').toUpperCase(),
    priority: (data.priority || data.severity || 'LOW').toUpperCase(),
    dangerLevel: (data.dangerLevel || 'CAUTION').toUpperCase(),
    priorityReasoning: data.priorityReasoning || '',
    locationMethod: data.locationMethod || 'AUTO_GPS',
    address: data.address,
    latitude: data.latitude,
    longitude: data.longitude,
    confidenceScore: data.confidenceScore ?? data.aiConfidenceScore ?? 0,
    isAnonymous: data.isAnonymous ?? false,
  };

  console.log('🎫 PAYLOAD SENT TO BACKEND:', JSON.stringify(payloadBody, null, 2));

  const response = await fetch(
    `${API_BASE_URL}/api/v1/tickets`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payloadBody),
    }
  );

  const text = await response.text();

  console.log('🎫 CREATE TICKET STATUS:', response.status);
  console.log('🎫 CREATE TICKET RESPONSE:', text);

  let payload: any = null;

  try {
    payload = JSON.parse(text);
  } catch {
    // Response không phải JSON
  }

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message ||
      `Tạo báo cáo thất bại (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

/* =========================================================
   CHECK DUPLICATES
   GET /api/v1/tickets/check-duplicates
   Backend hiện tại chỉ nhận 1 subCategoryId mỗi lần gọi.
   Hàm này hỗ trợ truyền 1 hoặc nhiều subCategoryIds, tự động
   gọi song song cho từng subCategoryId và gộp kết quả khử trùng.
   ========================================================= */

export interface CheckDuplicatesParams {
  subCategoryId?: string;
  subCategoryIds?: string[];
  categoryId?: string;
  latitude?: number;
  longitude?: number;
  location?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchSingleSubCategoryDuplicates(
  subCatId: string,
  params: { latitude?: number; longitude?: number; location?: string },
  token: string | null | undefined
): Promise<DuplicateTicketItem[]> {
  const query = new URLSearchParams();
  query.append('subCategoryId', subCatId);
  query.append('categoryId', subCatId);
  if (params.latitude !== undefined && params.latitude !== null) {
    query.append('latitude', params.latitude.toString());
  }
  if (params.longitude !== undefined && params.longitude !== null) {
    query.append('longitude', params.longitude.toString());
  }
  if (params.location) {
    query.append('location', params.location);
  }

  const url = `${API_BASE_URL}/api/v1/tickets/check-duplicates?${query.toString()}`;
  console.log('🔍 CHECK DUPLICATES URL:', url);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  console.log('🔍 CHECK DUPLICATES RESPONSE:', text);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {
    // ignore non-json
  }

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Kiểm tra trùng lặp thất bại (${response.status})`,
      response.status
    );
  }

  const list: DuplicateTicketItem[] = Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.data?.content)
      ? payload.data.content
      : [];

  return list;
}

export async function checkDuplicates(
  params: CheckDuplicatesParams,
  accessToken?: string | null
): Promise<DuplicateTicketItem[]> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  // Gom danh sách tất cả subCategoryId hợp lệ (UUID)
  const rawIds: string[] = [];
  if (Array.isArray(params.subCategoryIds)) {
    rawIds.push(...params.subCategoryIds.filter(Boolean));
  }
  if (params.subCategoryId) {
    rawIds.push(params.subCategoryId);
  }
  if (params.categoryId) {
    rawIds.push(params.categoryId);
  }

  const validSubCatIds = Array.from(
    new Set(rawIds.map((id) => id.trim()).filter((id) => UUID_REGEX.test(id)))
  );

  // Fallback nếu không khớp regex UUID nhưng vẫn có ID truyền vào
  const targetSubCatIds =
    validSubCatIds.length > 0
      ? validSubCatIds
      : Array.from(new Set(rawIds.filter(Boolean)));

  if (targetSubCatIds.length === 0) {
    console.warn('⚠️ checkDuplicates: Không có subCategoryId hợp lệ để kiểm tra trùng lặp.');
    return [];
  }

  // 1. Gọi song song cho từng subCategoryId (vì BE chỉ nhận 1 subCategoryId mỗi request)
  const results = await Promise.allSettled(
    targetSubCatIds.map((subCatId) =>
      fetchSingleSubCategoryDuplicates(
        subCatId,
        {
          latitude: params.latitude,
          longitude: params.longitude,
          location: params.location,
        },
        token
      )
    )
  );

  const mergedMap = new Map<string, DuplicateTicketItem>();

  results.forEach((res) => {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      res.value.forEach((item, idx) => {
        const key = item.ticketId || item.id || `${item.latitude}-${item.longitude}-${idx}`;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, item);
        }
      });
    }
  });

  // 2. Nếu có truyền location mà chưa tìm thấy vé trùng, thử quét lại chỉ theo tọa độ GPS + subCategoryId
  //    (phòng trường hợp chuỗi địa chỉ lưu trong DB khác định dạng viết tắt như TP.HCM vs Thành phố Hồ Chí Minh)
  if (
    mergedMap.size === 0 &&
    params.location &&
    params.latitude !== undefined &&
    params.longitude !== undefined
  ) {
    const coordOnlyResults = await Promise.allSettled(
      targetSubCatIds.map((subCatId) =>
        fetchSingleSubCategoryDuplicates(
          subCatId,
          {
            latitude: params.latitude,
            longitude: params.longitude,
          },
          token
        )
      )
    );

    coordOnlyResults.forEach((res) => {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        res.value.forEach((item, idx) => {
          const key = item.ticketId || item.id || `${item.latitude}-${item.longitude}-${idx}`;
          if (!mergedMap.has(key)) {
            mergedMap.set(key, item);
          }
        });
      }
    });
  }

  // Sắp xếp vé trùng theo khoảng cách gần nhất lên đầu
  return Array.from(mergedMap.values()).sort((a, b) => {
    const distA = typeof a.distanceMeters === 'number' ? a.distanceMeters : 999999;
    const distB = typeof b.distanceMeters === 'number' ? b.distanceMeters : 999999;
    return distA - distB;
  });
}

/* =========================================================
   UPVOTE TICKET
   POST /api/v1/tickets/{id}/upvote
   ========================================================= */

export async function upvoteTicket(
  ticketId: string,
  accessToken?: string | null
): Promise<void> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  const url = `${API_BASE_URL}/api/v1/tickets/${encodeURIComponent(ticketId)}/upvote`;
  console.log('👍 UPVOTE TICKET URL:', url);

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  console.log('👍 UPVOTE TICKET RESPONSE:', text);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {
    //
  }

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(
      payload?.message ||
      `Theo dõi sự cố thất bại (${response.status})`,
      response.status
    );
  }
}

/* =========================================================
   MY REPORTED TICKETS
   GET /api/v1/tickets/my-reports
   ========================================================= */

export interface SubCategoryItem {
  subCategoryId: string;
  categoryId: string;
  name: string;
  description?: string;
  sla?: number;
  priority?: string;
  active?: boolean;
}

export interface ReportedTicket {
  id: string;
  description: string;
  imageUrl?: string;
  imageUrls?: string[];
  categoryId?: string;
  categoryName?: string;
  categories?: Array<{ categoryId: string; categoryName: string }>;
  subCategories?: SubCategoryItem[];
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
  priorityReasoning?: string;
  locationMethod?: 'AUTO_GPS' | 'MANUAL_ENTRY' | string;
  address?: string;
  status: 'INITIATED' | 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | string;
  latitude?: number;
  longitude?: number;
  reviewNote?: string;
  isAnonymous?: boolean;
  createdBy?: string;
  creatorFullName?: string;
  creatorPhoneNumber?: string;
  images?: string[];
  createdAt: string;
  deadline: string | null;
  departmentId?: string;
  departmentName?: string;
  assigneeId?: string;
  assigneeName?: string;
  isLifeThreatening?: boolean;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string;
  jurisdictionZoneId?: string | null;
  upvoteCount?: number;
  steps?: Array<{
    id?: string;
    stepId?: string;
    stepName?: string;
    assigneeId?: string;
    assigneeName?: string;
    status?: string;
    dependsOnStepIds?: string[];
    deadline?: string;
    notes?: string;
    startedAt?: string | null;
    completedAt?: string | null;
    evidences?: Array<{
      evidenceId?: string;
      imageUrl?: string;
      resolutionNote?: string;
      staffName?: string;
      createdAt?: string;
    }>;
  }>;
}

export interface PageResponse<T> {
  totalPages: number;
  totalElements: number;
  size: number;
  content: T[];
  number: number;
  numberOfElements: number;
  first: boolean;
  last: boolean;
  empty: boolean;
}

export async function getMyReportedTickets(
  accessToken?: string | null,
  page: number = 0,
  size: number = 20,
  sort: string = 'createdAt,desc'
): Promise<PageResponse<ReportedTicket>> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const queryParams = new URLSearchParams({
    page: String(page),
    size: String(size),
    sort,
  });

  const url = `${API_BASE_URL}/api/v1/tickets/my-reports?${queryParams.toString()}`;
  console.log('📋 GET MY REPORTED TICKETS URL:', url);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  console.log('📋 GET MY REPORTED TICKETS STATUS:', response.status);
  console.log('📋 GET MY REPORTED TICKETS RESPONSE:', text);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {
    // Response không phải JSON
  }

  if (!response.ok || !payload?.success) {
    const defaultMsg = response.status >= 500
      ? 'Máy chủ backend đang gặp sự cố tạm thời (500). Vui lòng thử lại sau.'
      : `Không thể tải danh sách báo cáo (${response.status})`;
    throw new ApiError(
      payload?.message && payload?.message !== 'An unexpected error occurred'
        ? payload.message
        : defaultMsg,
      response.status
    );
  }

  return payload.data;
}

/* =========================================================
   LIFE-THREATENING TICKETS IN SAME WARD
   GET /api/v1/tickets/life-threatening
   Lấy danh sách sự cố nguy hiểm đến tính mạng (SOS) cùng Phường với người dùng hiện tại
   ========================================================= */

export async function getLifeThreateningTickets(
  accessToken?: string | null,
  page: number = 0,
  size: number = 10
): Promise<PageResponse<ReportedTicket>> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  if (!token) {
    return {
      totalPages: 0,
      totalElements: 0,
      size,
      content: [],
      number: 0,
      numberOfElements: 0,
      first: true,
      last: true,
      empty: true,
    };
  }

  const queryParams = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  const url = `${API_BASE_URL}/api/v1/tickets/life-threatening?${queryParams.toString()}`;
  console.log('🚨 GET LIFE THREATENING TICKETS URL:', url);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${token}`,
      },
    });

    const text = await response.text();
    console.log('🚨 GET LIFE THREATENING STATUS:', response.status);

    let payload: any = null;
    try {
      payload = JSON.parse(text);
    } catch {
      // not json
    }

    if (!response.ok || !payload?.success) {
      console.warn('⚠️ Lỗi lấy danh sách sự cố khẩn cấp:', payload?.message || response.status);
      return {
        totalPages: 0,
        totalElements: 0,
        size,
        content: [],
        number: 0,
        numberOfElements: 0,
        first: true,
        last: true,
        empty: true,
      };
    }

    const data = payload.data || {};
    return {
      totalPages: data.page?.totalPages ?? data.totalPages ?? 0,
      totalElements: data.page?.totalElements ?? data.totalElements ?? 0,
      size: data.page?.size ?? data.size ?? size,
      content: Array.isArray(data.content) ? data.content : [],
      number: data.page?.number ?? data.number ?? page,
      numberOfElements: Array.isArray(data.content) ? data.content.length : 0,
      first: (data.page?.number ?? 0) === 0,
      last: true,
      empty: !Array.isArray(data.content) || data.content.length === 0,
    };
  } catch (err) {
    console.error('❌ Error fetching life threatening tickets:', err);
    return {
      totalPages: 0,
      totalElements: 0,
      size,
      content: [],
      number: 0,
      numberOfElements: 0,
      first: true,
      last: true,
      empty: true,
    };
  }
}

/* =========================================================
   IN-PROGRESS TICKETS (COMMUNITY / AREA MONITORING)
   GET /api/v1/tickets/in-progress
   Dành cho Resident: trả về danh sách phân trang toàn bộ các vé đang xử lý (IN_PROGRESS)
   ========================================================= */

export async function getInProgressTickets(
  accessToken?: string | null,
  page: number = 0,
  size: number = 50
): Promise<PageResponse<ReportedTicket>> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  if (!token) {
    return {
      totalPages: 0,
      totalElements: 0,
      size,
      content: [],
      number: 0,
      numberOfElements: 0,
      first: true,
      last: true,
      empty: true,
    };
  }

  const queryParams = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  const url = `${API_BASE_URL}/api/v1/tickets/in-progress?${queryParams.toString()}`;
  console.log('🛠️ GET IN-PROGRESS TICKETS URL:', url);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${token}`,
      },
    });

    const text = await response.text();
    console.log('🛠️ GET IN-PROGRESS TICKETS STATUS:', response.status);

    let payload: any = null;
    try {
      payload = JSON.parse(text);
    } catch {
      // not json
    }

    if (response.status === 401 || (response.status === 403 && isTokenExpired(token))) {
      notifyUnauthorized();
    }

    if (!response.ok || !payload?.success) {
      console.warn('⚠️ Lỗi lấy danh sách sự cố đang xử lý:', payload?.message || response.status);
      return {
        totalPages: 0,
        totalElements: 0,
        size,
        content: [],
        number: 0,
        numberOfElements: 0,
        first: true,
        last: true,
        empty: true,
      };
    }

    const data = payload.data || {};
    return {
      totalPages: data.page?.totalPages ?? data.totalPages ?? 0,
      totalElements: data.page?.totalElements ?? data.totalElements ?? 0,
      size: data.page?.size ?? data.size ?? size,
      content: Array.isArray(data.content) ? data.content : [],
      number: data.page?.number ?? data.number ?? page,
      numberOfElements: Array.isArray(data.content) ? data.content.length : 0,
      first: (data.page?.number ?? 0) === 0,
      last: true,
      empty: !Array.isArray(data.content) || data.content.length === 0,
    };
  } catch (err) {
    console.error('❌ Error fetching in-progress tickets:', err);
    return {
      totalPages: 0,
      totalElements: 0,
      size,
      content: [],
      number: 0,
      numberOfElements: 0,
      first: true,
      last: true,
      empty: true,
    };
  }
}

/* =========================================================
   TOP UPVOTED TICKETS IN SAME WARD
   GET /api/v1/tickets/top-upvoted
   Lấy Top 3 vé có lượt Upvote cao nhất cùng Phường (ASSIGNED hoặc IN_PROGRESS)
   ========================================================= */

export async function getTopUpvotedTickets(
  accessToken?: string | null
): Promise<ReportedTicket[]> {
  let token = await getValidAccessToken(accessToken);

  if (!token) {
    return [];
  }

  const url = `${API_BASE_URL}/api/v1/tickets/top-upvoted`;
  console.log('🔥 GET TOP UPVOTED TICKETS URL:', url);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${token}`,
      },
    });

    if (response.status === 401 || (response.status === 403 && isTokenExpired(token))) {
      notifyUnauthorized();
      return [];
    }

    const text = await response.text();
    console.log('🔥 GET TOP UPVOTED TICKETS STATUS:', response.status);

    let payload: any = null;
    try {
      payload = JSON.parse(text);
    } catch {
      // not json
    }

    if (!response.ok || !payload?.success) {
      console.warn('⚠️ Lỗi lấy danh sách top-upvoted:', payload?.message || response.status);
      return [];
    }

    if (Array.isArray(payload.data)) {
      return payload.data;
    }
    if (Array.isArray(payload.data?.content)) {
      return payload.data.content;
    }
    return [];
  } catch (err) {
    console.error('❌ Error fetching top-upvoted tickets:', err);
    return [];
  }
}

/* =========================================================
   CANCEL TICKET
   PUT /api/v1/tickets/{id}/cancel
   Người dân hủy hồ sơ báo cáo do chính mình tạo (khi ở trạng thái INITIATED)
   ========================================================= */

export async function cancelTicket(
  ticketId: string,
  accessToken?: string | null
): Promise<ReportedTicket> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const url = `${API_BASE_URL}/api/v1/tickets/${ticketId}/cancel`;
  console.log('🚫 CANCEL TICKET URL:', url);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
  }

  const text = await response.text();
  console.log('🚫 CANCEL TICKET STATUS:', response.status);
  console.log('🚫 CANCEL TICKET RESPONSE:', text);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {
    // Response không phải JSON
  }

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Hủy hồ sơ báo cáo thất bại (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

/* =========================================================
   GET TICKET BY ID (Từ các API danh sách hiện có của Resident & Staff)
   ========================================================= */

export async function getTicketById(
  ticketId: string,
  accessToken?: string | null
): Promise<ReportedTicket> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  // 1. Tìm trong danh sách hồ sơ được phân công cho Staff (GET /api/v1/staff/tickets/assigned)
  try {
    const staffPage = await getStaffAssignedTickets(token, 'all', 0, 100);
    const foundStaff = staffPage.content?.find(
      (t) => (t.id || (t as any).ticketId) === ticketId
    );
    if (foundStaff) return foundStaff;
  } catch {
    // Không phải role Staff hoặc không tìm thấy trong assigned
  }

  // 2. Tìm trong danh sách hồ sơ báo cáo của Resident (GET /api/v1/tickets/my-reports)
  try {
    const page = await getMyReportedTickets(token, 0, 100);
    const found = page.content?.find(
      (t) => (t.id || (t as any).ticketId) === ticketId
    );
    if (found) return found;
  } catch (e) {
    console.warn('Tìm hồ sơ báo cáo trong my-reports thất bại:', e);
  }

  // 3. Tìm trong danh sách hồ sơ đã đồng tình của Resident (GET /api/v1/tickets/my-upvoted)
  try {
    const upvotedPage = await getMyUpvotedTickets(token, 0, 50);
    const foundUpvoted = upvotedPage.content?.find(
      (t) => (t.id || (t as any).ticketId) === ticketId
    );
    if (foundUpvoted) return foundUpvoted;
  } catch {
    // ignore
  }

  throw new ApiError('Không tìm thấy thông tin sự cố.', 404);
}

export function mapBackendStatus(status?: string): {
  statusText: string;
  statusKey: 'received' | 'processing' | 'done' | 'rejected' | 'cancelled';
  color: string;
  bgColor: string;
  borderColor: string;
} {
  const upper = (status || '').toUpperCase();
  switch (upper) {
    case 'INITIATED':
      return {
        statusText: 'ĐÃ TIẾP NHẬN',
        statusKey: 'received',
        color: '#64748b',
        bgColor: '#f8fafc',
        borderColor: '#e2e8f0',
      };
    case 'OPEN':
    case 'ASSIGNED':
    case 'IN_PROGRESS':
      return {
        statusText: upper === 'ASSIGNED' ? 'ĐÃ PHÂN CÔNG' : 'ĐANG XỬ LÝ',
        statusKey: 'processing',
        color: '#ea580c',
        bgColor: 'rgba(249, 115, 22, 0.08)',
        borderColor: 'rgba(249, 115, 22, 0.25)',
      };
    case 'RESOLVED':
      return {
        statusText: 'CHỜ NGHIỆM THU',
        statusKey: 'processing',
        color: '#ea580c',
        bgColor: 'rgba(249, 115, 22, 0.08)',
        borderColor: 'rgba(249, 115, 22, 0.25)',
      };
    case 'COMPLETED':
      return {
        statusText: 'HOÀN THÀNH',
        statusKey: 'done',
        color: '#16a34a',
        bgColor: '#f0fdf4',
        borderColor: '#bbf7d0',
      };
    case 'REJECTED':
      return {
        statusText: 'TỪ CHỐI',
        statusKey: 'rejected',
        color: '#dc2626',
        bgColor: '#fef2f2',
        borderColor: '#fca5a5',
      };
    case 'CANCELLED':
      return {
        statusText: 'ĐÃ HỦY',
        statusKey: 'cancelled',
        color: '#64748b',
        bgColor: '#f1f5f9',
        borderColor: '#cbd5e1',
      };
    default:
      return {
        statusText: status || 'CHỜ XỬ LÝ',
        statusKey: 'received',
        color: '#64748b',
        bgColor: '#f8fafc',
        borderColor: '#e2e8f0',
      };
  }
}

/* =========================================================
   NOTIFICATIONS
   ========================================================= */

export interface NotificationItem {
  notificationId: string;
  userId?: string;
  ticketId?: string;
  title: string;
  content: string;
  readAt?: string | null;
  createdAt: string;
  read: boolean;
}

export interface PageNotificationResponse {
  totalPages: number;
  totalElements: number;
  size: number;
  number: number;
  numberOfElements: number;
  first: boolean;
  last: boolean;
  empty: boolean;
  content: NotificationItem[];
}

export async function getNotifications(
  isRead?: boolean,
  page: number = 0,
  size: number = 20,
  sort: string = 'createdAt,desc'
): Promise<PageNotificationResponse> {
  const token = await AsyncStorage.getItem('accessToken');
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const queryParams = new URLSearchParams({
    page: String(page),
    size: String(size),
    sort,
  });

  if (isRead !== undefined) {
    queryParams.append('isRead', String(isRead));
  }

  const url = `${API_BASE_URL}/api/v1/notifications?${queryParams.toString()}`;
  console.log('🔔 GET NOTIFICATIONS URL:', url);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {
    // not json
  }

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Không thể tải thông báo (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

export async function getUnreadNotificationCount(): Promise<number> {
  const token = await AsyncStorage.getItem('accessToken');
  if (!token) return 0;

  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/notifications/unread-count`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });

    const payload = await response.json().catch(() => null);
    if (payload?.success && typeof payload.data === 'number') {
      return payload.data;
    }
    if (typeof payload?.data?.count === 'number') {
      return payload.data.count;
    }
    return 0;
  } catch (err) {
    console.warn('Lỗi lấy số thông báo chưa đọc:', err);
    return 0;
  }
}

export async function markNotificationAsRead(id: string): Promise<NotificationItem> {
  const token = await AsyncStorage.getItem('accessToken');
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const response = await fetch(
    `${API_BASE_URL}/api/v1/notifications/${encodeURIComponent(id)}/read`,
    {
      method: 'PATCH',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    }
  );

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Không thể đánh dấu đã đọc (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

export async function markAllNotificationsAsRead(): Promise<any> {
  const token = await AsyncStorage.getItem('accessToken');
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const response = await fetch(`${API_BASE_URL}/api/v1/notifications/read-all`, {
    method: 'PATCH',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Không thể đánh dấu tất cả đã đọc (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

/* =========================================================
   MY UPVOTED TICKETS
   GET /api/v1/tickets/my-upvoted
   ========================================================= */

export async function getMyUpvotedTickets(
  accessToken?: string | null,
  page: number = 0,
  size: number = 20,
  sort: string = 'createdAt,desc'
): Promise<PageResponse<ReportedTicket>> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }

  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const queryParams = new URLSearchParams({
    page: String(page),
    size: String(size),
    sort,
  });

  const url = `${API_BASE_URL}/api/v1/tickets/my-upvoted?${queryParams.toString()}`;
  console.log('👍 GET MY UPVOTED TICKETS URL:', url);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  console.log('👍 GET MY UPVOTED TICKETS STATUS:', response.status);
  console.log('👍 GET MY UPVOTED TICKETS RESPONSE:', text);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {
    // Response không phải JSON
  }

  if (!response.ok || !payload?.success) {
    const defaultMsg = response.status >= 500
      ? 'Máy chủ backend đang gặp sự cố tạm thời (500). Vui lòng thử lại sau.'
      : `Không thể tải danh sách hồ sơ đang theo dõi (${response.status})`;
    throw new ApiError(
      payload?.message && payload?.message !== 'An unexpected error occurred'
        ? payload.message
        : defaultMsg,
      response.status
    );
  }

  return payload.data;
}

/* =========================================================
   RATING MANAGEMENT
   /api/v1/user/tickets/...
   ========================================================= */

export interface TicketRating {
  id: string;
  ticketId: string;
  userId: string;
  userName?: string;
  userAvatar?: string;
  rate: number;
  isAnonymous?: boolean;
  feedback?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateRatingRequest {
  rate: number;
  feedback?: string;
  isAnonymous?: boolean;
}

export interface UpdateRatingRequest {
  rate: number;
  feedback?: string;
  isAnonymous?: boolean;
}

// 1. Tạo đánh giá cho hồ sơ báo cáo
// POST /api/v1/user/tickets/{ticketId}/ratings
export async function createRating(
  ticketId: string,
  data: CreateRatingRequest,
  accessToken?: string | null
): Promise<TicketRating> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const url = `${API_BASE_URL}/api/v1/user/tickets/${ticketId}/ratings`;
  console.log('⭐ CREATE RATING URL:', url, 'DATA:', data);

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  });

  const text = await response.text();
  console.log('⭐ CREATE RATING STATUS:', response.status);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Đánh giá hồ sơ báo cáo thất bại (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

// 2. Chỉnh sửa đánh giá
// PUT /api/v1/user/tickets/{ticketId}/ratings/{ratingId}
export async function updateRating(
  ticketId: string,
  ratingId: string,
  data: UpdateRatingRequest,
  accessToken?: string | null
): Promise<TicketRating> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const url = `${API_BASE_URL}/api/v1/user/tickets/${ticketId}/ratings/${ratingId}`;
  console.log('⭐ UPDATE RATING URL:', url, 'DATA:', data);

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  });

  const text = await response.text();
  console.log('⭐ UPDATE RATING STATUS:', response.status);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Cập nhật đánh giá thất bại (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

// 3. Lấy đánh giá của người dùng hiện tại trên một hồ sơ báo cáo
// GET /api/v1/user/tickets/{ticketId}/ratings/my-rating
export async function getMyRating(
  ticketId: string,
  accessToken?: string | null
): Promise<TicketRating | null> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const url = `${API_BASE_URL}/api/v1/user/tickets/${ticketId}/ratings/my-rating`;
  console.log('⭐ GET MY RATING URL:', url);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  console.log('⭐ GET MY RATING STATUS:', response.status);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || !payload?.success) {
    if (response.status === 404) return null;
    throw new ApiError(
      payload?.message || `Không thể tải đánh giá của bạn (${response.status})`,
      response.status
    );
  }

  return payload.data || null;
}

// 4. Lấy danh sách đánh giá của một hồ sơ báo cáo
// GET /api/v1/user/tickets/{ticketId}/ratings
export async function getTicketRatings(
  ticketId: string,
  page: number = 0,
  size: number = 10,
  accessToken?: string | null
): Promise<PageResponse<TicketRating>> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const queryParams = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  const url = `${API_BASE_URL}/api/v1/user/tickets/${ticketId}/ratings?${queryParams.toString()}`;
  console.log('⭐ GET TICKET RATINGS URL:', url);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  console.log('⭐ GET TICKET RATINGS STATUS:', response.status);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Không thể tải danh sách đánh giá (${response.status})`,
      response.status
    );
  }

  return payload.data;
}

/* =========================================================
   STAFF WORKFLOW APIS (HỒ SƠ TIẾP NHẬN & GIẢI QUYẾT STEP)
   ========================================================= */

export interface StaffTicketStepEvidence {
  evidenceId?: string;
  ticketStepId?: string;
  imageUrl: string;
  resolutionNote?: string;
  staffName?: string;
  createdAt?: string;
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

export interface StaffTicketStep {
  id?: string;
  stepId?: string;
  ticketStepId?: string;
  stepName?: string;
  name?: string;
  title?: string;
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

export function checkStepReadiness(
  st: StaffTicketStep | any,
  allSteps: any[] = []
): StepReadiness {
  const anySt = st as any;
  const assigneeName =
    st?.assigneeName ||
    anySt?.assignee?.fullName ||
    anySt?.assignee?.name ||
    anySt?.staffName ||
    anySt?.staff?.fullName ||
    anySt?.user?.fullName ||
    anySt?.handlerName ||
    'Chưa phân công';

  const rawDeps = Array.isArray(st?.dependsOnStepIds)
    ? st.dependsOnStepIds
    : Array.isArray(anySt?.dependsOn)
    ? anySt.dependsOn
    : Array.isArray(anySt?.dependsOnIds)
    ? anySt.dependsOnIds
    : Array.isArray(anySt?.dependencies)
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
    const parent = allSteps.find(
      (s) =>
        (s?.id && s.id === depId) ||
        (s?.stepId && s.stepId === depId) ||
        (s?.ticketStepId && s.ticketStepId === depId) ||
        (s?.templateStepId && s.templateStepId === depId) ||
        (s?.step?.id && s.step.id === depId) ||
        (s?.step?.stepId && s.step.stepId === depId)
    );

    const parentIdx = parent ? allSteps.indexOf(parent) : -1;
    const resolvedName = (
      parent?.stepName ||
      parent?.name ||
      parent?.title ||
      parent?.notes ||
      (parentIdx >= 0
        ? `Bước ${parentIdx + 1}`
        : `Bước [${String(depId).slice(0, 6)}]`)
    ).trim();

    const parentStatus = (parent?.status || 'PENDING').toUpperCase();
    const isFinished = parent
      ? parentStatus === 'COMPLETED' || parentStatus === 'RESOLVED'
      : false;
    const hasEvidence =
      Array.isArray(parent?.evidences) && parent.evidences.length > 0;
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
      orderIndex:
        parentIdx >= 0
          ? parentIdx
          : typeof parent?.orderIndex === 'number'
          ? parent.orderIndex
          : undefined,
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

// 1. Lấy danh sách Hồ sơ tiếp nhận (Staff Assigned Tickets)
// GET /api/v1/staff/tickets/assigned
export async function getStaffAssignedTickets(
  accessToken?: string | null,
  status?: string,
  page: number = 0,
  size: number = 50
): Promise<PageResponse<ReportedTicket>> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const fetchWithStatus = async (statusParam?: string): Promise<ReportedTicket[]> => {
    const query = new URLSearchParams({
      page: String(page),
      size: String(size),
    });
    if (statusParam && statusParam !== 'all') {
      query.append('status', statusParam);
    }
    const url = `${API_BASE_URL}/api/v1/staff/tickets/assigned?${query.toString()}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    const text = await response.text();
    let payload: any = null;
    try {
      payload = JSON.parse(text);
    } catch {}

    if (!response.ok || (payload && payload.success === false)) {
      throw new ApiError(
        payload?.message || `Không thể tải danh sách hồ sơ tiếp nhận (${response.status})`,
        response.status
      );
    }
    const data = payload?.data !== undefined ? payload.data : payload;
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.content)) return data.content;
    return [];
  };

  if (!status || status === 'all') {
    const [activeRes, completedRes] = await Promise.allSettled([
      fetchWithStatus(undefined),
      fetchWithStatus('COMPLETED'),
    ]);

    const activeList = activeRes.status === 'fulfilled' ? activeRes.value : [];
    const completedList = completedRes.status === 'fulfilled' ? completedRes.value : [];

    if (activeRes.status === 'rejected' && completedRes.status === 'rejected') {
      throw activeRes.reason;
    }

    const map = new Map<string, ReportedTicket>();
    activeList.forEach((t) => {
      const key = t.id || (t as any).ticketId || '';
      if (key) map.set(key, { ...t, id: key });
    });
    completedList.forEach((t) => {
      const key = t.id || (t as any).ticketId || '';
      if (key) map.set(key, { ...t, id: key });
    });

    const combined = Array.from(map.values());
    return {
      content: combined,
      totalPages: 1,
      totalElements: combined.length,
      size: combined.length,
      number: 0,
      numberOfElements: combined.length,
      first: true,
      last: true,
      empty: combined.length === 0,
    };
  }

  const list = await fetchWithStatus(status);
  const normalized = list.map((t) => ({
    ...t,
    id: t.id || (t as any).ticketId || '',
  }));
  return {
    content: normalized,
    totalPages: 1,
    totalElements: normalized.length,
    size: normalized.length,
    number: 0,
    numberOfElements: normalized.length,
    first: true,
    last: true,
    empty: normalized.length === 0,
  };
}

// 2. Lấy danh sách các bước xử lý của một vé dành cho Staff
// GET /api/v1/ticket-steps/ticket/{ticketId}
export async function getStaffTicketSteps(
  ticketId: string,
  accessToken?: string | null
): Promise<StaffTicketStep[]> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) return [];

  const normalizeStepList = (arr: any[]): StaffTicketStep[] =>
    arr.map((st: any) => {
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

  const tryFetch = async (path: string): Promise<StaffTicketStep[] | null> => {
    try {
      const response = await fetch(`${API_BASE_URL}${path}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) return null;
      const payload = await response.json().catch(() => null);
      const data = payload?.data !== undefined ? payload.data : payload;
      if (Array.isArray(data)) return normalizeStepList(data);
      if (Array.isArray(data?.content)) return normalizeStepList(data.content);
      return null;
    } catch {
      return null;
    }
  };

  const steps = await tryFetch(`/api/v1/ticket-steps/ticket/${encodeURIComponent(ticketId)}`);
  if (steps) return steps;

  const fallback = await tryFetch(`/api/v1/tickets/${encodeURIComponent(ticketId)}/steps`);
  return fallback || [];
}

// 3. Cập nhật trạng thái Step hoặc Ticket dành cho Staff
// PUT /api/v1/staff/tickets/{id}/status?targetStatus=...
export async function updateStaffTicketStatus(
  ticketId: string,
  targetStatus: string,
  note?: string,
  stepId?: string,
  accessToken?: string | null
): Promise<ReportedTicket> {
  if (!ticketId || !ticketId.trim()) {
    throw new ApiError('Thiếu mã hồ sơ.');
  }
  if (!targetStatus || !targetStatus.trim()) {
    throw new ApiError('Thiếu trạng thái cần cập nhật.');
  }
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const bodyPayload: Record<string, any> = {
    note: note || '',
  };
  if (stepId) {
    bodyPayload.stepId = stepId;
  }

  const url = `${API_BASE_URL}/api/v1/staff/tickets/${encodeURIComponent(ticketId)}/status?targetStatus=${encodeURIComponent(targetStatus)}`;
  console.log('🔧 UPDATE STAFF TICKET STATUS URL:', url, 'BODY:', bodyPayload);

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(bodyPayload),
  });

  const text = await response.text();
  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || (payload && payload.success === false)) {
    const errorCode = String(payload?.errorCode || '').trim().toUpperCase();
    let msg = payload?.message || `Cập nhật trạng thái thất bại (${response.status})`;
    if (errorCode === 'SUB_STEPS_INCOMPLETE') {
      msg =
        payload?.message ||
        'Vui lòng tick hoàn thành toàn bộ các mục checklist trước khi đánh dấu Đã giải quyết.';
    } else if (errorCode === 'TICKET_STEP_PREREQUISITE_NOT_COMPLETED') {
      msg =
        payload?.message ||
        'Cần hoàn tất các bước tiên quyết trước khi cập nhật bước này.';
    } else if (errorCode === 'INVALID_TICKET_STEP_TRANSITION') {
      msg = payload?.message || 'Trạng thái bước hiện tại không cho phép thực hiện thao tác này.';
    } else if (errorCode === 'TICKET_NOT_AT_QUEUE_HEAD') {
      msg =
        payload?.message ||
        'Chỉ có thể chuyển sang Đang xử lý (IN_PROGRESS) đối với hồ sơ đang ở vị trí đầu hàng chờ (#1) của bạn.';
    } else if (errorCode === 'STEP_ACCEPTANCE_PDF_REQUIRED') {
      msg =
        payload?.message ||
        'Bước này yêu cầu nộp ít nhất 1 tệp PDF Nghiệm thu Tầng 1 trên cổng Web Staff trước khi đánh dấu Đã giải quyết.';
    } else if (errorCode === 'EVIDENCE_REQUIRED') {
      msg =
        payload?.message ||
        'Bước này yêu cầu tải lên ít nhất 1 ảnh bằng chứng hiện trường trước khi đánh dấu Đã giải quyết.';
    }
    throw new ApiError(msg, response.status);
  }

  return payload?.data || payload;
}

/* =========================================================
   V52: STAFF PRIORITY FIFO QUEUE
   GET /api/v1/staff/tickets/queue
   PATCH /api/v1/staff/tickets/{id}/start
   ========================================================= */

export interface StaffQueuedTicketItem {
  queuePosition: number;
  canStart: boolean;
  isLifeThreatening: boolean;
  queuedAt?: string | null;
  readyStepIds: string[];
  ticket: ReportedTicket;
}

export async function getStaffTicketQueue(
  accessToken?: string | null
): Promise<StaffQueuedTicketItem[]> {
  const token = await getValidAccessToken(accessToken);
  if (!token) return [];

  const url = `${API_BASE_URL}/api/v1/staff/tickets/queue`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(
      payload?.message || `Không thể tải hàng chờ xử lý (${response.status})`,
      response.status
    );
  }

  const raw = payload?.data ?? payload;
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.content)
    ? raw.content
    : [];

  return arr
    .map((item: any, idx: number): StaffQueuedTicketItem => {
      const queuePosition = Number(item?.queuePosition ?? idx + 1);
      const rawTicket = item?.ticket || {};
      const isSos = Boolean(item?.isLifeThreatening ?? rawTicket?.isLifeThreatening);
      return {
        queuePosition,
        canStart:
          typeof item?.canStart === 'boolean' ? item.canStart : queuePosition === 1,
        isLifeThreatening: isSos,
        queuedAt: item?.queuedAt ?? null,
        readyStepIds: Array.isArray(item?.readyStepIds)
          ? item.readyStepIds.map((x: any) => String(x)).filter(Boolean)
          : [],
        ticket: {
          ...rawTicket,
          isLifeThreatening: isSos,
        },
      };
    })
    .sort((a: StaffQueuedTicketItem, b: StaffQueuedTicketItem) => a.queuePosition - b.queuePosition);
}

export async function startQueuedStaffTicket(
  ticketId: string,
  notes?: string,
  accessToken?: string | null
): Promise<ReportedTicket> {
  const cleanId = (ticketId || '').trim();
  if (!cleanId) {
    throw new ApiError('Thiếu mã hồ sơ để bắt đầu xử lý.');
  }
  const token = await getValidAccessToken(accessToken);
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const bodyObj = notes && notes.trim() ? { notes: notes.trim() } : {};
  const url = `${API_BASE_URL}/api/v1/staff/tickets/${encodeURIComponent(cleanId)}/start`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(bodyObj),
  });

  const text = await response.text();
  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || (payload && payload.success === false)) {
    const errorCode = String(payload?.errorCode || '').trim().toUpperCase();
    let msg = payload?.message || `Không thể bắt đầu xử lý hồ sơ (${response.status})`;
    if (errorCode === 'TICKET_NOT_AT_QUEUE_HEAD') {
      msg =
        payload?.message ||
        'Chỉ có thể bắt đầu xử lý (IN_PROGRESS) đối với hồ sơ đang ở vị trí đầu hàng chờ (#1) của bạn.';
    }
    throw new ApiError(msg, response.status);
  }

  return payload?.data || payload;
}

/**
 * Giai đoạn 4 (V49): Lấy danh sách checklist thực thi của một TicketStep
 * GET /api/v1/ticket-steps/{stepId}/sub-steps (ADMIN, MANAGER, STAFF)
 */
export async function getTicketStepSubSteps(
  ticketStepId: string,
  accessToken?: string | null
): Promise<TicketStepSubStepItem[]> {
  const cleanId = (ticketStepId || '').trim();
  if (!cleanId) return [];

  const token = await getValidAccessToken(accessToken);
  if (!token) return [];

  try {
    const res = await fetch(
      `${API_BASE_URL}/api/v1/ticket-steps/${encodeURIComponent(cleanId)}/sub-steps`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const parsed = (await res.json().catch(() => null)) as ApiResponse<any> | null;
    if (!res.ok || !parsed?.success) return [];
    const list = Array.isArray(parsed.data) ? parsed.data : [];
    return list
      .map((s: any, idx: number) => normalizeTicketStepSubStep(s, idx))
      .sort((a: TicketStepSubStepItem, b: TicketStepSubStepItem) => a.orderIndex - b.orderIndex);
  } catch {
    return [];
  }
}

/**
 * Giai đoạn 4 (V49): Tick hoặc bỏ tick hoàn thành một mục checklist trên TicketStep (STAFF assignee)
 * PATCH /api/v1/ticket-steps/{stepId}/sub-steps/{subStepId}
 * Body: { isCompleted: boolean } -> Response trả về key "completed"
 */
export async function toggleTicketStepSubStep(
  ticketStepId: string,
  subStepId: string,
  isCompleted: boolean,
  accessToken?: string | null
): Promise<TicketStepSubStepItem> {
  const cleanStepId = (ticketStepId || '').trim();
  const cleanSubId = (subStepId || '').trim();
  if (!cleanStepId || !cleanSubId) {
    throw new ApiError('Thiếu mã bước xử lý hoặc mã mục checklist.');
  }

  const token = await getValidAccessToken(accessToken);
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const res = await fetch(
    `${API_BASE_URL}/api/v1/ticket-steps/${encodeURIComponent(cleanStepId)}/sub-steps/${encodeURIComponent(cleanSubId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isCompleted }),
    }
  );

  const text = await res.text();
  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!res.ok || (payload && payload.success === false)) {
    const errorCode = String(payload?.errorCode || '').trim().toUpperCase();
    let msg = payload?.message || `Cập nhật checklist thất bại (${res.status})`;
    if (errorCode === 'INVALID_TICKET_STEP_TRANSITION') {
      msg =
        payload?.message ||
        'Chỉ được tick checklist khi bước đang ở trạng thái Đang xử lý (IN_PROGRESS).';
    } else if (errorCode === 'TICKET_STEP_PREREQUISITE_NOT_COMPLETED') {
      msg =
        payload?.message ||
        'Cần hoàn tất các bước tiên quyết trước khi tick checklist bước này.';
    } else if (errorCode === 'TICKET_STEP_SUB_STEP_NOT_FOUND') {
      msg = payload?.message || 'Không tìm thấy mục checklist trong bước xử lý này.';
    }
    throw new ApiError(msg, res.status);
  }

  return normalizeTicketStepSubStep(payload?.data || payload);
}

// 4. Upload ảnh bằng chứng (Evidence) cho một bước xử lý (Step)
// POST /api/v1/ticket-steps/{stepId}/evidences?resolutionNote=...
export async function submitStaffEvidence(
  stepId: string,
  fileUris: string[],
  resolutionNote?: string,
  accessToken?: string | null
): Promise<StaffTicketStepEvidence[]> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const query = resolutionNote ? `?resolutionNote=${encodeURIComponent(resolutionNote)}` : '';
  const url = `${API_BASE_URL}/api/v1/ticket-steps/${encodeURIComponent(stepId)}/evidences${query}`;

  console.log('📸 SUBMIT STAFF EVIDENCE URL:', url, 'FILES:', fileUris.length);

  const formData = new FormData();
  for (const uri of fileUris) {
    const file = new File(uri);
    formData.append('files', file as any);
  }

  const response = await expoFetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  const text = await response.text();
  console.log('📸 SUBMIT STAFF EVIDENCE STATUS:', response.status, 'BODY:', text);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(
      payload?.message || `Tải minh chứng lên thất bại (${response.status})`,
      response.status
    );
  }

  const data = payload?.data !== undefined ? payload.data : payload;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

// 5. Staff gửi yêu cầu / báo cáo vướng mắc tới Quản lý (Manager)
// POST /api/v1/staff/requests
export interface CreateStaffRequestPayload {
  ticketId?: string;
  stepId?: string;
  title: string;
  content: string;
}

export async function createStaffRequest(
  data: CreateStaffRequestPayload,
  accessToken?: string | null
): Promise<any> {
  if (!data?.title || !data.title.trim()) {
    throw new ApiError('Vui lòng nhập tiêu đề yêu cầu.');
  }
  if (!data?.content || !data.content.trim()) {
    throw new ApiError('Vui lòng nhập nội dung chi tiết yêu cầu.');
  }
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const url = `${API_BASE_URL}/api/v1/staff/requests`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  });

  const text = await response.text();
  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(
      payload?.message || `Gửi yêu cầu tới Quản lý thất bại (${response.status})`,
      response.status
    );
  }

  return payload?.data || payload;
}

// 5. Xóa mềm đánh giá
// DELETE /api/v1/user/tickets/{ticketId}/ratings/{ratingId}
export async function deleteRating(
  ticketId: string,
  ratingId: string,
  accessToken?: string | null
): Promise<string> {
  let token = accessToken;
  if (!token) {
    token = await AsyncStorage.getItem('accessToken');
  }
  if (!token) {
    throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  }

  const url = `${API_BASE_URL}/api/v1/user/tickets/${ticketId}/ratings/${ratingId}`;
  console.log('⭐ DELETE RATING URL:', url);

  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  const text = await response.text();
  console.log('⭐ DELETE RATING STATUS:', response.status);

  let payload: any = null;
  try {
    payload = JSON.parse(text);
  } catch {}

  if (!response.ok || !payload?.success) {
    throw new ApiError(
      payload?.message || `Không thể xóa đánh giá (${response.status})`,
      response.status
    );
  }

  return payload.data;
}


/* =========================================================
   V50: 2-TIER ACCEPTANCE WORKFLOW (MOBILE STAFF)
   ========================================================= */

export interface StepAcceptanceSubmissionItem {
  id: string;
  ticketStepId: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  fileName: string;
  note?: string | null;
  reviewNote?: string | null;
  downloadUrl: string;
  submittedById?: string | null;
  submittedByName?: string | null;
  createdAt?: string | null;
}

export interface TicketAcceptanceConfirmationItem {
  id: string;
  staffId: string;
  staffName: string;
  status: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | string;
  disputeReason?: string | null;
  respondedAt?: string | null;
}

export interface TicketAcceptanceReportItem {
  id: string;
  ticketId: string;
  version: number;
  status: 'PENDING' | 'PENDING_CONFIRMATION' | 'COMPLETED' | 'DISPUTED' | 'SUPERSEDED' | string;
  fileName: string;
  note?: string | null;
  downloadUrl: string;
  createdByName?: string | null;
  createdAt?: string | null;
  isLocked: boolean;
  totalConfirmations: number;
  confirmedCount: number;
  disputedCount: number;
  confirmations: TicketAcceptanceConfirmationItem[];
}

export async function getStepAcceptanceSubmissions(
  stepId: string,
  accessToken?: string | null
): Promise<StepAcceptanceSubmissionItem[]> {
  const cleanId = (stepId || '').trim();
  if (!cleanId) return [];
  const token = await getValidAccessToken(accessToken);
  if (!token) return [];

  try {
    const res = await fetch(
      `${API_BASE_URL}/api/v1/ticket-steps/${encodeURIComponent(cleanId)}/acceptance-submissions`,
      {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      }
    );
    const payload = await res.json().catch(() => null);
    if (!res.ok || (payload && payload.success === false)) return [];
    const raw = payload?.data ?? payload;
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.content) ? raw.content : [];
    return arr.map((item: any): StepAcceptanceSubmissionItem => {
      const id = String(item?.id || item?.submissionId || '');
      return {
        id,
        ticketStepId: String(item?.ticketStepId || cleanId),
        status: String(item?.status || 'PENDING').trim().toUpperCase(),
        fileName: String(item?.fileName || item?.originalFileName || `pdf-${id.slice(0, 8)}.pdf`),
        note: item?.note ?? null,
        reviewNote: item?.reviewNote ?? null,
        downloadUrl: String(
          item?.downloadUrl || `/api/v1/ticket-steps/acceptance-submissions/${encodeURIComponent(id)}/download`
        ),
        submittedById: item?.submittedById || item?.submittedBy || null,
        submittedByName: item?.submittedByName || item?.staffName || null,
        createdAt: item?.createdAt ?? null,
      };
    });
  } catch {
    return [];
  }
}

export async function deleteStepAcceptanceSubmission(
  submissionId: string,
  accessToken?: string | null
): Promise<void> {
  const token = await getValidAccessToken(accessToken);
  if (!token) throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);
  const res = await fetch(
    `${API_BASE_URL}/api/v1/ticket-steps/acceptance-submissions/${encodeURIComponent(submissionId)}`,
    {
      method: 'DELETE',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    }
  );
  const payload = await res.json().catch(() => null);
  if (!res.ok || (payload && payload.success === false)) {
    throw new ApiError(payload?.message || `Không thể xóa bản nộp PDF (${res.status})`, res.status);
  }
}

export async function getTicketAcceptanceReports(
  ticketId: string,
  accessToken?: string | null
): Promise<TicketAcceptanceReportItem[]> {
  const cleanId = (ticketId || '').trim();
  if (!cleanId) return [];
  const token = await getValidAccessToken(accessToken);
  if (!token) return [];

  try {
    const res = await fetch(
      `${API_BASE_URL}/api/v1/tickets/${encodeURIComponent(cleanId)}/acceptance-reports`,
      {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      }
    );
    const payload = await res.json().catch(() => null);
    if (!res.ok || (payload && payload.success === false)) return [];
    const raw = payload?.data ?? payload;
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.content) ? raw.content : [];
    return arr
      .map((r: any): TicketAcceptanceReportItem => {
        const id = String(r?.id || r?.reportId || '');
        const status = String(r?.status || 'PENDING_CONFIRMATION').trim().toUpperCase();
        const confirmations: TicketAcceptanceConfirmationItem[] = Array.isArray(r?.confirmations)
          ? r.confirmations.map((c: any) => ({
              id: String(c?.id || c?.confirmationId || c?.staffId || ''),
              staffId: String(c?.staffId || c?.userId || ''),
              staffName: String(c?.staffName || c?.fullName || 'Cán bộ kỹ thuật'),
              status: String(c?.status || 'PENDING').trim().toUpperCase(),
              disputeReason: c?.disputeReason ?? null,
              respondedAt: c?.respondedAt ?? c?.confirmedAt ?? null,
            }))
          : [];
        return {
          id,
          ticketId: String(r?.ticketId || cleanId),
          version: Number(r?.version ?? 1),
          status,
          fileName: String(r?.fileName || r?.originalFileName || `bien-ban-v${r?.version ?? 1}.pdf`),
          note: r?.note ?? null,
          downloadUrl: String(
            r?.downloadUrl || `/api/v1/tickets/acceptance-reports/${encodeURIComponent(id)}/download`
          ),
          createdByName: r?.createdByName || r?.managerName || null,
          createdAt: r?.createdAt ?? null,
          isLocked: Boolean(
            r?.isLocked ??
              r?.locked ??
              (status === 'COMPLETED' || status === 'SUPERSEDED' || status === 'DISPUTED')
          ),
          totalConfirmations:
            r?.totalConfirmations != null ? Number(r.totalConfirmations) : confirmations.length,
          confirmedCount:
            r?.confirmedCount != null
              ? Number(r.confirmedCount)
              : confirmations.filter((c) => c.status === 'CONFIRMED').length,
          disputedCount:
            r?.disputedCount != null
              ? Number(r.disputedCount)
              : confirmations.filter((c) => c.status === 'DISPUTED').length,
          confirmations,
        };
      })
      .sort((a: TicketAcceptanceReportItem, b: TicketAcceptanceReportItem) => b.version - a.version);
  } catch {
    return [];
  }
}

export async function confirmTicketAcceptanceReport(
  reportId: string,
  payload: { status: 'CONFIRMED' | 'DISPUTED'; disputeReason?: string },
  accessToken?: string | null
): Promise<TicketAcceptanceReportItem> {
  if (payload.status === 'DISPUTED' && (!payload.disputeReason || !payload.disputeReason.trim())) {
    throw new ApiError('Vui lòng nhập lý do khiếu nại.', 400);
  }
  const token = await getValidAccessToken(accessToken);
  if (!token) throw new ApiError('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.', 401);

  const res = await fetch(
    `${API_BASE_URL}/api/v1/tickets/acceptance-reports/${encodeURIComponent(reportId)}/confirmations`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        status: payload.status,
        disputeReason: payload.disputeReason?.trim() || '',
      }),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || (data && data.success === false)) {
    throw new ApiError(
      data?.message || `Không thể gửi phản hồi biên bản tổng (${res.status})`,
      res.status
    );
  }
  return data?.data || data;
}
