/**
 * Chuẩn hóa ngày giờ & múi giờ Việt Nam (UTC+7 / Asia/Ho_Chi_Minh) dùng chung cho toàn bộ Web.
 *
 * Quy ước Backend (Spring Boot chạy UTC):
 * - Chuỗi LocalDateTime trả về không có hậu tố 'Z' (ví dụ "2026-12-04T09:05:12.123456") là giờ UTC.
 * - Khi hiển thị: luôn chuyển sang UTC+7 cố định (không phụ thuộc múi giờ máy/trình duyệt).
 * - Khi gửi LocalDateTime (deadline, bộ lọc ngày): chuyển giờ VN người dùng chọn về chuỗi UTC naive
 *   `YYYY-MM-DDTHH:mm:ss` (không kèm 'Z' để tương thích Jackson LocalDateTime).
 */

export const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

const pad2 = (n: number): string => String(n).padStart(2, '0');

export interface VnDateParts {
  day: string;
  month: string;
  year: string;
  hours: string;
  minutes: string;
  seconds: string;
}

/**
 * Parse an toàn thời gian trả về từ Backend (hỗ trợ ISO có/không có Z, dấu cách, >3 chữ số microsecond).
 * Trả về null nếu chuỗi trống hoặc không hợp lệ (không tự fallback về Date.now()).
 */
export function parseBackendDate(
  dateInput?: string | number | Date | null
): Date | null {
  if (dateInput === null || dateInput === undefined || dateInput === '') {
    return null;
  }
  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  let str = String(dateInput).trim();
  if (!str) return null;

  const isIsoDateTime = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(str);
  if (isIsoDateTime) {
    // Chuẩn hóa dấu cách thành 'T' (kể cả khi có sẵn offset như "2026-12-04 09:00:00+07:00")
    str = str.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
    // Cắt gọn phần thập phân > 3 chữ số (microsecond/nanosecond từ Java LocalDateTime)
    str = str.replace(/(\.\d{3})\d+/, '$1');
    // Chuẩn hóa offset dạng +0700 -> +07:00
    str = str.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');

    const hasTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(str);
    if (!hasTimezone) {
      str = `${str}Z`;
    }
  }

  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Tách thành phần ngày giờ theo đúng múi giờ Việt Nam (UTC+7 cố định).
 */
export function getVnDateParts(
  dateInput?: string | number | Date | null
): VnDateParts | null {
  const date = parseBackendDate(dateInput);
  if (!date) return null;
  const vnDate = new Date(date.getTime() + VN_OFFSET_MS);
  return {
    day: pad2(vnDate.getUTCDate()),
    month: pad2(vnDate.getUTCMonth() + 1),
    year: String(vnDate.getUTCFullYear()),
    hours: pad2(vnDate.getUTCHours()),
    minutes: pad2(vnDate.getUTCMinutes()),
    seconds: pad2(vnDate.getUTCSeconds()),
  };
}

/**
 * Định dạng chuẩn toàn hệ thống: "HH:mm · DD/MM/YYYY" (đồng bộ với Mobile).
 */
export function formatVnDateTime(
  dateInput?: string | number | Date | null,
  fallback: string = '—'
): string {
  const parts = getVnDateParts(dateInput);
  if (!parts) return fallback;
  return `${parts.hours}:${parts.minutes} · ${parts.day}/${parts.month}/${parts.year}`;
}

/**
 * Định dạng đầy đủ tới giây: "HH:mm:ss · DD/MM/YYYY".
 */
export function formatVnDateTimeWithSeconds(
  dateInput?: string | number | Date | null,
  fallback: string = '—'
): string {
  const parts = getVnDateParts(dateInput);
  if (!parts) return fallback;
  return `${parts.hours}:${parts.minutes}:${parts.seconds} · ${parts.day}/${parts.month}/${parts.year}`;
}

/**
 * Định dạng ngày chuẩn: "DD/MM/YYYY" (hoặc "DD/MM" nếu includeYear = false).
 */
export function formatVnDate(
  dateInput?: string | number | Date | null,
  fallback: string = '—',
  includeYear: boolean = true
): string {
  const parts = getVnDateParts(dateInput);
  if (!parts) return fallback;
  return includeYear
    ? `${parts.day}/${parts.month}/${parts.year}`
    : `${parts.day}/${parts.month}`;
}

/**
 * Định dạng giờ chuẩn: "HH:mm".
 */
export function formatVnTime(
  dateInput?: string | number | Date | null,
  fallback: string = '—'
): string {
  const parts = getVnDateParts(dateInput);
  if (!parts) return fallback;
  return `${parts.hours}:${parts.minutes}`;
}

/**
 * Thời gian tương đối cho thông báo ("Vừa xong", "5 phút trước", "2 giờ trước", ...).
 * Khắc phục triệt để lỗi chênh 7 tiếng khi so với Date.now().
 */
export function formatVnRelativeTime(dateInput?: string | null): string {
  const date = parseBackendDate(dateInput);
  if (!date) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return formatVnDateTime(date, '');
}

/**
 * Trả về khóa ngày "YYYY-MM-DD" theo giờ Việt Nam (dùng cho tên file xuất CSV/Excel).
 */
export function toVnDateInputKey(date: Date = new Date()): string {
  const parts = getVnDateParts(date);
  if (!parts) return '';
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Trả về chuỗi timestamp an toàn cho tên file theo giờ Việt Nam: "YYYY-MM-DD_HH-mm-ss".
 */
export function toVnFilenameTimestamp(date: Date = new Date()): string {
  const parts = getVnDateParts(date);
  if (!parts) return '';
  return `${parts.year}-${parts.month}-${parts.day}_${parts.hours}-${parts.minutes}-${parts.seconds}`;
}

/**
 * Lấy năm & tháng hiện tại (1..12) theo múi giờ Việt Nam.
 */
export function getVnNowYearMonth(date: Date = new Date()): {
  year: number;
  month: number;
} {
  const vnDate = new Date(date.getTime() + VN_OFFSET_MS);
  return {
    year: vnDate.getUTCFullYear(),
    month: vnDate.getUTCMonth() + 1,
  };
}

/**
 * Chuyển timestamp từ Backend (hoặc Date) sang chuỗi "YYYY-MM-DDTHH:mm" theo giờ Việt Nam
 * để gán vào value của <input type="datetime-local">.
 */
export function toVnDateTimeLocalInput(
  dateInput?: string | number | Date | null
): string {
  const parts = getVnDateParts(dateInput);
  if (!parts) return '';
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hours}:${parts.minutes}`;
}

/**
 * Parse giá trị từ <input type="datetime-local"> ("YYYY-MM-DDTHH:mm" hoặc có giây)
 * theo đúng giờ Việt Nam (+07:00) bất kể múi giờ hệ điều hành.
 */
export function parseVnDateTimeLocal(localVal?: string | null): Date | null {
  if (!localVal) return null;
  const trimmed = localVal.trim();
  if (!trimmed) return null;
  // Nếu chuỗi đã có sẵn timezone (Z / +HH:mm), parse bình thường
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    return parseBackendDate(trimmed);
  }
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}:00+07:00`
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(/(\.\d{3})\d+/, '$1')}+07:00`
    : trimmed;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Chuyển 1 đối tượng Date sang chuỗi UTC naive "YYYY-MM-DDTHH:mm:ss" (không có 'Z')
 * để gửi lên Spring Boot LocalDateTime (deadline, fromDate, toDate).
 */
export function dateToBackendUtcNaive(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate()
  )}T${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(
    date.getUTCSeconds()
  )}`;
}

/**
 * Chuyển giá trị từ <input type="datetime-local"> (giờ Việt Nam UTC+7)
 * sang chuỗi UTC naive "YYYY-MM-DDTHH:mm:ss" để gửi lên Backend.
 */
export function vnDateTimeLocalToBackendUtc(
  localVal?: string | null
): string | null {
  const parsed = parseVnDateTimeLocal(localVal);
  if (!parsed) return null;
  return dateToBackendUtcNaive(parsed);
}

/**
 * Tạo Date tương ứng mốc 00:00:00 (hoặc giờ chỉ định) theo giờ Việt Nam (+07:00).
 */
export function createVnDate(
  year: number,
  month1Based: number,
  day: number,
  hours: number = 0,
  minutes: number = 0,
  seconds: number = 0
): Date {
  return new Date(
    Date.UTC(year, month1Based - 1, day, hours, minutes, seconds) - VN_OFFSET_MS
  );
}
