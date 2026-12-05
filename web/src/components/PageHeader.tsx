import type { ReactNode } from 'react';

/**
 * Chuẩn khung, thang chữ (Type Scale) & tiêu đề trang dùng chung cho cả 3 cổng
 * Admin – Manager – Staff trên hệ thống Web CityFix.
 */
export const PAGE_CONTAINER = 'w-full max-w-7xl mx-auto p-3 sm:p-5 lg:p-6 space-y-4 sm:space-y-5 screen-enter';

export const PAGE_HEADER_CARD = 'bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 shadow-xs';
export const PAGE_TITLE = 'font-display text-[18px] sm:text-[20px] leading-6 sm:leading-7 font-bold text-slate-900 tracking-tight';
export const PAGE_SUBTITLE = 'text-[13px] leading-5 text-slate-500 mt-1';
export const SECTION_TITLE = 'font-display text-[15px] leading-6 font-bold text-slate-900';
export const KPI_LABEL = 'text-[11px] leading-4 font-semibold text-slate-600';
export const KPI_VALUE = 'font-display text-[19px] xl:text-[21px] leading-none font-extrabold tabular-nums';

/**
 * Class chuẩn cho các thẻ trạng thái / bộ lọc KPI nằm gọn trên 1 hàng ngang:
 * - Scale vừa vặn, tinh gọn (không quá lớn, không chiếm chiều cao màn hình)
 * - Không dùng tag "Đang lọc" / "Lọc nhanh" và không dùng scale-* gây biến dạng khung thẻ
 * - Hiệu ứng hover sắc nét (viền cam + nền cam nhạt + đổ bóng nhẹ) và trạng thái đang chọn rõ ràng
 */
export const STATUS_CARD_BASE =
  'group text-left rounded-xl px-2.5 xl:px-3 py-2.5 border transition-[background-color,border-color,box-shadow] duration-150 flex flex-col justify-between cursor-pointer select-none min-w-0';
export const STATUS_CARD_READONLY =
  'group text-left rounded-xl px-2.5 xl:px-3 py-2.5 border transition-[background-color,border-color,box-shadow] duration-150 flex flex-col justify-between select-none min-w-0 bg-white border-slate-200 shadow-2xs hover:border-orange-400 hover:bg-orange-50/40 hover:shadow-sm';
export const STATUS_CARD_INACTIVE =
  'bg-white border-slate-200 shadow-2xs hover:border-orange-400 hover:bg-orange-50/40 hover:shadow-sm';
export const STATUS_CARD_ACTIVE =
  'bg-orange-50/65 border-orange-500 ring-1 ring-orange-500/25 shadow-xs hover:border-orange-600';

/** Tiêu đề mặc định của thẻ <title> trình duyệt */
export const DEFAULT_APP_TITLE = 'CityFix — Hệ thống quản lý sự cố hạ tầng đô thị';

/** Đồng bộ document.title (<title> tag) theo chuẩn "<Tên trang> · CityFix" */
export function setDocumentTitle(pageTitle?: string) {
  if (typeof document === 'undefined') return;
  const clean = (pageTitle || '').trim();
  document.title = clean ? `${clean} · CityFix` : DEFAULT_APP_TITLE;
}

/**
 * Nhãn / Huy hiệu chuẩn duy nhất cho sự cố khẩn cấp nguy hiểm đến an toàn / tính mạng (isLifeThreatening = true).
 * Quy ước hiển thị thống nhất trên toàn bộ Web: "Khẩn cấp · SOS"
 */
export const SOS_BADGE_LABEL = 'Khẩn cấp · SOS';
export const SOS_SECTION_LABEL = 'Sự cố khẩn cấp (SOS)';

/**
 * Class tô nổi bật dòng hồ sơ đang SOS mà KHÔNG làm dịch chuyển cột (#ID / Cơ quan) dù chỉ 1px.
 * - Dùng cho <tr> trong bảng (kết hợp <SosLeftAccentBar /> bên trong <td className="relative ..."> đầu tiên)
 * - Dùng cho <div> trong danh sách thẻ (SOS_CARD_ROW_CLASS)
 */
export const SOS_ROW_CLASS =
  'bg-red-50/95 hover:bg-red-100/85';

export const SOS_CARD_ROW_CLASS =
  'relative overflow-hidden bg-gradient-to-r from-red-50 via-red-50/90 to-red-50/45 hover:from-red-100/95 hover:to-red-50/80 ring-1 ring-inset ring-red-300';

/** Thanh nhấn dọc màu đỏ 6px tuyệt đối (position: absolute -> 0px xô lệch bố cục, hiển thị 100% trên mọi trình duyệt & bảng border-collapse) */
export function SosLeftAccentBar() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0 bottom-0 w-1.5 bg-red-600"
    />
  );
}

/**
 * Kiểm tra hồ sơ có gắn cờ SOS / Khẩn cấp từ Backend hay không
 * (Tương thích cả isLifeThreatening, lifeThreatening từ Jackson Lombok, và mức độ CRITICAL)
 */
export function hasTicketSosFlag(ticket?: any): boolean {
  if (!ticket || typeof ticket !== 'object') return false;
  if (Boolean(ticket.isLifeThreatening ?? ticket.lifeThreatening ?? ticket.isSos ?? ticket.sos)) {
    return true;
  }
  const prio = String(
    ticket.priority ||
      ticket.severity ||
      ticket.dangerLevel ||
      ticket.aiSeverity ||
      ticket.aiDangerLevel ||
      ticket.subCategories?.[0]?.priority ||
      ''
  )
    .trim()
    .toUpperCase();
  return prio === 'CRITICAL';
}

/** Kiểm tra hồ sơ có đang ở trạng thái SOS khẩn cấp chưa đóng hay không */
export function isTicketActiveSos(ticket?: any): boolean {
  if (!hasTicketSosFlag(ticket)) return false;
  const st = String(ticket?.status || '').trim().toUpperCase();
  return !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(st);
}

/**
 * Huy hiệu mã hồ sơ (#xxxxxxxx) có độ rộng cố định tuyệt đối (w-[96px]) giúp cột Mã hồ sơ
 * và cột Cơ quan phụ trách kế bên luôn thẳng hàng 100% giữa dòng SOS và dòng thường.
 */
export function TicketIdBadge({
  id,
  isSos = false,
  isClosedSos = false,
  className = '',
}: {
  id?: string;
  isSos?: boolean;
  isClosedSos?: boolean;
  className?: string;
}) {
  const raw = String(id || '').trim();
  const clean = raw.startsWith('#') ? raw.slice(1) : raw;
  const short = clean ? `#${clean.slice(0, 8)}` : '—';

  return (
    <span
      title={raw || undefined}
      className={`inline-flex items-center justify-center gap-1.5 w-[96px] py-1 rounded-lg font-mono-cf text-[11px] font-extrabold border transition-all flex-shrink-0 ${
        isSos
          ? 'bg-red-600 text-white border-red-700 shadow-xs shadow-red-600/30 ring-2 ring-red-500/25'
          : isClosedSos
          ? 'bg-red-50 text-red-700 border-red-200'
          : 'bg-slate-100 text-slate-700 border-slate-200 group-hover:bg-orange-50 group-hover:text-orange-700 group-hover:border-orange-200'
      } ${className}`}
    >
      {isSos && (
        <span className="relative flex h-2 w-2 flex-shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-90" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
        </span>
      )}
      {!isSos && isClosedSos && (
        <span className="inline-flex rounded-full h-1.5 w-1.5 bg-red-500 flex-shrink-0" />
      )}
      <span>{short}</span>
    </span>
  );
}

export function SosBadge({
  size = 'md',
  pulse = true,
  className = '',
}: {
  size?: 'sm' | 'md';
  pulse?: boolean;
  className?: string;
}) {
  const sizeCls =
    size === 'sm'
      ? 'px-2.5 py-0.5 text-[10px] gap-1.5'
      : 'px-3 py-1 text-[11px] gap-1.5';

  return (
    <span
      title="Sự cố khẩn cấp nguy hiểm đến an toàn / tính mạng (SOS)"
      className={`inline-flex items-center rounded-full font-bold bg-red-600 text-white border border-red-700 shadow-xs shadow-red-600/20 ring-2 ring-red-500/20 flex-shrink-0 ${sizeCls} ${className}`}
    >
      <span className="relative flex h-2 w-2 flex-shrink-0">
        {pulse && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-85" />
        )}
        <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
      </span>
      <svg
        className={size === 'sm' ? 'w-3 h-3 text-white flex-shrink-0' : 'w-3.5 h-3.5 text-white flex-shrink-0'}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
      <span>{SOS_BADGE_LABEL}</span>
    </span>
  );
}

/** Nút "Quay lại" chuẩn dùng trong tiêu đề trang chi tiết */
export function PageBackButton({ onClick, label = 'Quay lại' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex-shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer active:scale-95"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="15 18 9 12 15 6" />
      </svg>
      {label}
    </button>
  );
}

interface PageHeaderProps {
  /** Tiêu đề chính của trang (Sentence case chuẩn tiếng Việt) */
  title: ReactNode;
  /** Mô tả ngắn bên dưới tiêu đề */
  subtitle?: ReactNode;
  /** Các huy hiệu hiển thị cạnh tiêu đề */
  badges?: ReactNode;
  /** Thành phần đứng trước khối tiêu đề (vd: nút Quay lại, Avatar) */
  leading?: ReactNode;
  /** Nhóm nút thao tác bên phải */
  actions?: ReactNode;
  /** Nội dung phụ bên dưới hàng tiêu đề (vd: tab, bộ lọc nhanh) */
  children?: ReactNode;
}

export default function PageHeader({ title, subtitle, badges, leading, actions, children }: PageHeaderProps) {
  return (
    <div className={`${PAGE_HEADER_CARD} ${children ? 'space-y-4' : ''}`}>
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {leading}
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className={PAGE_TITLE}>{title}</h1>
              {badges}
            </div>
            {subtitle && <div className={PAGE_SUBTITLE}>{subtitle}</div>}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">{actions}</div>
        )}
      </div>
      {children}
    </div>
  );
}
