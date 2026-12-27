import { APP_CONFIG } from '../config';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly data?: any,
    public readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'ApiError';
  }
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
  const header = response.headers.get('Retry-After');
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

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
  errorCode?: string;
  timestamp?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
  latitude?: number;
  longitude?: number;
}

export interface LoginData {
  accessToken: string;
  refreshToken?: string;
  role?: string;
}

export type WebAllowedRole = 'ADMIN' | 'MANAGER' | 'STAFF';

export const WEB_ROLE_DENIED_MESSAGE =
  'Tài khoản Cư dân không được phép đăng nhập vào cổng Web. Hệ thống Web chỉ dành cho Quản trị viên, Quản lý điều phối và Cán bộ kỹ thuật — vui lòng sử dụng ứng dụng di động CityFix.';

/**
 * Chuẩn hóa vai trò được phép truy cập Web (chỉ 3 role: ADMIN, MANAGER, STAFF).
 * Trả về null đối với RESIDENT / CITIZEN hoặc vai trò không hợp lệ.
 */
export function resolveAllowedWebRole(rawRole?: string | null): WebAllowedRole | null {
  const normalized = String(rawRole || '').trim().toUpperCase();
  if (!normalized) return null;
  if (normalized.includes('ADMIN')) return 'ADMIN';
  if (normalized.includes('MANAGER')) return 'MANAGER';
  if (normalized.includes('STAFF')) return 'STAFF';
  return null;
}

export interface RegisterPayload {
  email: string;
  password: string;
  fullName: string;
  phoneNumber: string;
  province: string;
  ward: string;
  address: string;
}

export interface ResendOtpPayload {
  email: string;
}

export interface VerifyEmailPayload {
  email: string;
  otp: string;
}

export interface UserProfile {
  userId?: string;
  email?: string;
  roleName?: string;
  managementLevel?: 'WARD' | 'CITY' | 'THIRD_PARTY' | string | null;
  departmentId?: string;
  status?: string;
  fullName: string;
  phoneNumber: string;
  address: string;
  province: string;
  ward: string;
  isAvailable?: boolean;
  completedTasksCount?: number;
  lastLoginLatitude?: number | null;
  lastLoginLongitude?: number | null;
}

export interface UpdateProfilePayload {
  email?: string;
  fullName: string;
  phoneNumber: string;
  address: string;
  province: string;
  ward: string;
}

/* =========================================================
   TOKEN STORAGE HELPERS (PER-TAB SESSION ISOLATION)
   Dùng sessionStorage để mỗi tab trình duyệt chạy độc lập hoàn toàn
   (có thể mở song song Admin, Manager, Staff mà không ghi đè token của nhau)
   ========================================================= */

const ACCESS_TOKEN_KEY = 'cityfix_access_token';
const REFRESH_TOKEN_KEY = 'cityfix_refresh_token';
export const SESSION_EXPIRED_EVENT = 'cityfix:session-expired';

function clearLegacyLocalStorageTokens(): void {
  try {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('token');
  } catch {
    // Ignore storage access errors
  }
}

export function getAccessToken(): string | null {
  try {
    return (
      sessionStorage.getItem(ACCESS_TOKEN_KEY) ||
      sessionStorage.getItem('accessToken') ||
      sessionStorage.getItem('token')
    );
  } catch {
    return null;
  }
}

export function setAccessToken(token: string): void {
  isLoggingOut = false;
  suppressSessionExpiredUntil = 0;
  try {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
    sessionStorage.setItem('accessToken', token);
    clearLegacyLocalStorageTokens();
  } catch {
    // Ignore storage quota errors
  }
}

export function getRefreshToken(): string | null {
  try {
    return (
      sessionStorage.getItem(REFRESH_TOKEN_KEY) ||
      sessionStorage.getItem('refreshToken')
    );
  } catch {
    return null;
  }
}

export function setRefreshToken(token: string): void {
  try {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, token);
    sessionStorage.setItem('refreshToken', token);
  } catch {
    // Ignore storage quota errors
  }
}

export function clearTokens(): void {
  try {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    sessionStorage.removeItem('accessToken');
    sessionStorage.removeItem('refreshToken');
    sessionStorage.removeItem('token');
  } catch {
    // Ignore
  }
  clearLegacyLocalStorageTokens();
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
    const jsonPayload = decodeURIComponent(
      window
        .atob(base64)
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
    // Chủ động coi là hết hạn trước 30 giây để refresh kịp thời trước khi dính 401
    return decoded.exp - 30 <= nowSec;
  }
  return false;
}

/* =========================================================
   REFRESH TOKEN & GLOBAL FETCH INTERCEPTOR (AUTO-REFRESH)
   POST /api/v1/auth/refresh
   ========================================================= */

const rawFetch = window.fetch.bind(window);
const DEFAULT_FETCH_TIMEOUT_MS = 25000;
let activeRefreshPromise: Promise<LoginData | null> | null = null;
let lastSessionExpiredAt = 0;
let isLoggingOut = false;
let suppressSessionExpiredUntil = 0;

function notifySessionExpired(): void {
  const now = Date.now();
  if (isLoggingOut || now < suppressSessionExpiredUntil) return;
  if (now - lastSessionExpiredAt < 1500) return;
  lastSessionExpiredAt = now;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
  }
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  // Bỏ qua timeout mặc định nếu caller đã tự truyền AbortSignal hoặc đang upload FormData
  if (init?.signal || init?.body instanceof FormData || timeoutMs <= 0) {
    return rawFetch(input, init);
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await rawFetch(input, {
      ...(init || {}),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

function getAuthTokenFromInit(init?: RequestInit): string | null {
  if (!init?.headers) return null;
  let authHeader = '';
  if (init.headers instanceof Headers) {
    authHeader = init.headers.get('Authorization') || '';
  } else if (Array.isArray(init.headers)) {
    const entry = init.headers.find(([k]) => k.toLowerCase() === 'authorization');
    authHeader = entry ? entry[1] : '';
  } else {
    const record = init.headers as Record<string, string>;
    authHeader = record.Authorization || record.authorization || '';
  }
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function cloneInitWithBearerToken(init: RequestInit | undefined, token: string): RequestInit {
  const nextInit: RequestInit = { ...(init || {}) };
  const nextHeaders = new Headers(init?.headers || {});
  nextHeaders.set('Authorization', `Bearer ${token}`);
  nextInit.headers = nextHeaders;
  return nextInit;
}

async function runWithRefreshLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as any).locks : null;
  if (locks && typeof locks.request === 'function') {
    return locks.request(lockKey, task);
  }
  return task();
}

/**
 * Làm mới Access Token bằng Refresh Token
 * POST /api/v1/auth/refresh
 */
export async function refreshAccessToken(
  customRefreshToken?: string | null,
  staleAccessToken?: string | null
): Promise<LoginData | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  const refreshTok = (customRefreshToken || getRefreshToken() || '').trim();
  if (!refreshTok) {
    return null;
  }

  const lockKey = `cityfix_refresh_${refreshTok.slice(-16)}`;

  activeRefreshPromise = runWithRefreshLock(lockKey, async () => {
    try {
      // Nếu một lệnh khác (hoặc tab nhân bản) đã kịp cập nhật accessToken mới còn hạn, tái sử dụng ngay
      const latestAccess = getAccessToken();
      if (
        latestAccess &&
        staleAccessToken &&
        latestAccess !== staleAccessToken &&
        !isTokenExpired(latestAccess)
      ) {
        return {
          accessToken: latestAccess,
          refreshToken: getRefreshToken() || undefined,
        };
      }

      const latestRefresh = (customRefreshToken || getRefreshToken() || '').trim();
      if (!latestRefresh) {
        return null;
      }

      const response = await fetchWithTimeout(
        `${BASE_URL}/api/v1/auth/refresh`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            refreshToken: latestRefresh,
          }),
        },
        20000
      );

      const payload = (await response.json().catch(() => null)) as ApiResponse<LoginData> | null;
      if (!response.ok || !payload?.success || !payload.data?.accessToken) {
        // Refresh token không còn hợp lệ (hết hạn / đã bị thu hồi) -> dọn sạch phiên của tab này và báo về Login
        if (response.status === 400 || response.status === 401 || response.status === 403) {
          clearTokens();
          notifySessionExpired();
        }
        return null;
      }

      setAccessToken(payload.data.accessToken);
      if (payload.data.refreshToken) {
        setRefreshToken(payload.data.refreshToken);
      }
      return payload.data;
    } catch (err) {
      console.warn('⚠️ Refresh token failed:', err);
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  });

  return activeRefreshPromise;
}

// Bọc window.fetch để tự động refresh token, áp dụng timeout và retry an toàn cho toàn bộ service trên Web
if (typeof window !== 'undefined' && !(window as any).__cityfixFetchWrapped) {
  (window as any).__cityfixFetchWrapped = true;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isApiRequest = Boolean(BASE_URL && urlStr.startsWith(BASE_URL));
    const isAuthEndpoint =
      urlStr.includes('/api/v1/auth/login') ||
      urlStr.includes('/api/v1/auth/logout') ||
      urlStr.includes('/api/v1/auth/register') ||
      urlStr.includes('/api/v1/auth/refresh') ||
      urlStr.includes('/api/v1/auth/verify-phone-firebase') ||
      urlStr.includes('/api/v1/auth/reset-password');

    let effectiveInit = init;
    let sentToken = getAuthTokenFromInit(init) || getAccessToken();

    // 1. Nếu token hiện tại sắp/đã hết hạn và còn refreshToken, chủ động refresh trước khi gửi request
    if (isApiRequest && !isAuthEndpoint && !isLoggingOut && Date.now() >= suppressSessionExpiredUntil) {
      const currentToken = getAccessToken();
      if (currentToken && isTokenExpired(currentToken) && getRefreshToken()) {
        const refreshed = await refreshAccessToken(undefined, currentToken);
        if (refreshed?.accessToken) {
          sentToken = refreshed.accessToken;
          effectiveInit = cloneInitWithBearerToken(init, refreshed.accessToken);
        }
      }
    }

    const response = isApiRequest
      ? await fetchWithTimeout(input, effectiveInit, DEFAULT_FETCH_TIMEOUT_MS)
      : await rawFetch(input, effectiveInit);

    // 2. Nếu nhận 401 từ API được bảo vệ, kiểm tra token mới hoặc refresh đúng 1 lần rồi retry
    if (
      response.status === 401 &&
      isApiRequest &&
      !isAuthEndpoint &&
      !isLoggingOut &&
      Date.now() >= suppressSessionExpiredUntil
    ) {
      const latestToken = getAccessToken();
      if (latestToken && sentToken && latestToken !== sentToken && !isTokenExpired(latestToken)) {
        return fetchWithTimeout(
          input,
          cloneInitWithBearerToken(init, latestToken),
          DEFAULT_FETCH_TIMEOUT_MS
        );
      }

      if (getRefreshToken()) {
        const refreshed = await refreshAccessToken(undefined, sentToken);
        if (refreshed?.accessToken) {
          return fetchWithTimeout(
            input,
            cloneInitWithBearerToken(init, refreshed.accessToken),
            DEFAULT_FETCH_TIMEOUT_MS
          );
        }
      } else {
        clearTokens();
        notifySessionExpired();
      }
    }

    return response;
  };
}

/* =========================================================
   GENERIC REQUEST HANDLER
   ========================================================= */

async function request<T>(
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
  const isRateLimited = response.status === 429;
  const retryAfterSeconds = isRateLimited
    ? extractRetryAfterSeconds(response, payload?.message)
    : undefined;
  const message =
    payload?.message ||
    (isRateLimited
      ? 'Bạn đã nhập sai mật khẩu quá 5 lần. Tài khoản tạm khóa đăng nhập trong 2 phút, vui lòng thử lại sau.'
      : `Yêu cầu thất bại (${response.status})`);

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(message, response.status, payload, retryAfterSeconds);
  }

  return payload || { success: true };
}

/* =========================================================
   AUTH APIS
   ========================================================= */

/**
 * 1. Đăng nhập
 * POST /api/v1/auth/login
 */
export async function login(payload: LoginPayload): Promise<LoginData> {
  const reqBody: Record<string, any> = {
    email: payload.email.trim().toLowerCase(),
    password: payload.password,
  };
  if (
    typeof payload.latitude === 'number' &&
    typeof payload.longitude === 'number' &&
    Number.isFinite(payload.latitude) &&
    Number.isFinite(payload.longitude)
  ) {
    reqBody.latitude = payload.latitude;
    reqBody.longitude = payload.longitude;
  }
  const res = await request<LoginData>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(reqBody),
  });

  if (!res.data?.accessToken) {
    throw new ApiError(res.message || 'Không nhận được access token từ máy chủ.');
  }

  setAccessToken(res.data.accessToken);
  if (res.data.refreshToken) {
    setRefreshToken(res.data.refreshToken);
  }

  return res.data;
}

/**
 * 2. Đăng xuất
 * POST /api/v1/auth/logout
 */
export async function logout(): Promise<void> {
  isLoggingOut = true;
  suppressSessionExpiredUntil = Date.now() + 4000;
  const token = getAccessToken();
  clearTokens();
  try {
    if (token) {
      await fetchWithTimeout(
        `${BASE_URL}/api/v1/auth/logout`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        },
        8000
      );
    }
  } catch (err) {
    console.warn('Logout API warning:', err);
  } finally {
    clearTokens();
    suppressSessionExpiredUntil = Date.now() + 4000;
    isLoggingOut = false;
  }
}

/**
 * 3. Đăng ký tài khoản
 * POST /api/v1/auth/register
 */
export async function register(payload: RegisterPayload): Promise<void> {
  await request<void>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      fullName: payload.fullName.trim(),
      phoneNumber: payload.phoneNumber.replace(/\s/g, ''),
      province: payload.province.trim(),
      ward: payload.ward.trim(),
      address: payload.address.trim(),
    }),
  });
}

/**
 * 4. Xác thực Số điện thoại qua Firebase ID Token
 * POST /api/v1/auth/verify-phone-firebase
 */
export async function verifyPhoneFirebase(
  firebaseIdToken: string
): Promise<LoginData> {
  if (!firebaseIdToken || !firebaseIdToken.trim()) {
    throw new ApiError('Thiếu mã xác thực Firebase ID Token.');
  }
  const res = await request<LoginData>('/api/v1/auth/verify-phone-firebase', {
    method: 'POST',
    body: JSON.stringify({
      firebaseIdToken: firebaseIdToken.trim(),
    }),
  });

  if (res.data?.accessToken) {
    setAccessToken(res.data.accessToken);
  }
  if (res.data?.refreshToken) {
    setRefreshToken(res.data.refreshToken);
  }

  return res.data || { accessToken: '' };
}

/**
 * 5. Khôi phục / Đặt lại mật khẩu qua Firebase ID Token
 * POST /api/v1/auth/reset-password
 */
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
  await request<void>('/api/v1/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({
      firebaseIdToken: firebaseIdToken.trim(),
      newPassword,
    }),
  });
}

/**
 * 6. Gửi lại mã OTP (Legacy)
 * POST /api/v1/auth/resend-otp
 */
export async function resendOtp(payload: ResendOtpPayload): Promise<void> {
  await request<void>('/api/v1/auth/resend-otp', {
    method: 'POST',
    body: JSON.stringify({
      email: payload.email.trim().toLowerCase(),
    }),
  });
}

/**
 * 7. Xác thực Email bằng mã OTP (Legacy)
 * POST /api/v1/auth/verify-email
 */
export async function verifyEmail(payload: VerifyEmailPayload): Promise<void> {
  await request<void>('/api/v1/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({
      email: payload.email.trim().toLowerCase(),
      otp: payload.otp.trim(),
    }),
  });
}

/**
 * Lấy thông tin profile người dùng hiện tại
 * GET /api/v1/profile
 */
export async function getProfile(token?: string): Promise<UserProfile> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await request<UserProfile>('/api/v1/profile', {
    method: 'GET',
    headers,
  });

  if (!res.data) {
    throw new ApiError(res.message || 'Không thể lấy thông tin profile.');
  }

  return res.data;
}

/**
 * Cập nhật thông tin profile người dùng hiện tại
 * PUT /api/v1/profile
 */
export async function updateProfile(payload: UpdateProfilePayload, token?: string): Promise<UserProfile> {
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const bodyPayload: UpdateProfilePayload = {
    ...payload,
    ...(payload.email !== undefined ? { email: payload.email.trim().toLowerCase() } : {}),
  };

  const res = await request<UserProfile>('/api/v1/profile', {
    method: 'PUT',
    headers,
    body: JSON.stringify(bodyPayload),
  });

  if (!res.data) {
    throw new ApiError(res.message || 'Không thể cập nhật thông tin profile.');
  }

  return res.data;
}
