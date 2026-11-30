import type { ReactNode } from 'react';

/**
 * Chuẩn khung, thang chữ (Type Scale) & tiêu đề trang dùng chung cho cả 3 cổng
 * Admin – Manager – Staff trên hệ thống Web CityFix.
 */
export const PAGE_CONTAINER = 'w-full max-w-7xl mx-auto p-6 space-y-5 screen-enter';

export const PAGE_HEADER_CARD = 'bg-white border border-slate-200 rounded-2xl p-5 shadow-xs';
export const PAGE_TITLE = 'font-display text-[20px] leading-7 font-bold text-slate-900 tracking-tight';
export const PAGE_SUBTITLE = 'text-[13px] leading-5 text-slate-500 mt-1';
export const SECTION_TITLE = 'font-display text-[15px] leading-6 font-bold text-slate-900';
export const KPI_LABEL = 'text-[12px] font-semibold text-slate-500';
export const KPI_VALUE = 'font-display text-[28px] leading-tight font-extrabold tabular-nums';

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
      ? 'px-2 py-0.5 text-[10px] gap-1'
      : 'px-2.5 py-0.5 text-[11px] gap-1.5';

  return (
    <span
      title="Sự cố khẩn cấp nguy hiểm đến an toàn / tính mạng (SOS)"
      className={`inline-flex items-center rounded-full font-semibold bg-red-50 text-red-700 border border-red-200 flex-shrink-0 ${sizeCls} ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full bg-red-600 flex-shrink-0 ${
          pulse ? 'animate-pulse' : ''
        }`}
      />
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
