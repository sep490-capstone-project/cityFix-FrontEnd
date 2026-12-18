import React from 'react';
import { priorityInfo } from '../data';
import { formatDepartmentLevel } from '../services/departments';

/**
 * Shared single-line pill badges for CityFix Web.
 * Every badge enforces `inline-flex items-center whitespace-nowrap flex-shrink-0`
 * so pills NEVER wrap awkwardly onto multiple lines at >=100% browser zoom.
 */

export function PriorityBadge({
  priority,
  size = 'sm',
  showDot = true,
}: {
  priority?: string;
  size?: 'xs' | 'sm';
  showDot?: boolean;
}) {
  const pi = priorityInfo(priority);
  const sizeCls =
    size === 'xs'
      ? 'px-2 py-0.5 text-[10px] leading-4 gap-1'
      : 'px-2.5 py-0.5 text-[11px] leading-4 gap-1.5';

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap flex-shrink-0 rounded-full border font-semibold ${sizeCls} ${pi.cls}`}
    >
      {showDot && <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${pi.dot}`} />}
      <span>{pi.label}</span>
    </span>
  );
}

export function ActiveStatusBadge({
  active,
  activeLabel = 'Đang hoạt động',
  inactiveLabel = 'Tạm ngưng',
  inactiveDanger = false,
}: {
  active: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
  inactiveDanger?: boolean;
}) {
  const cls = active
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : inactiveDanger
    ? 'bg-red-50 text-red-700 border-red-200'
    : 'bg-slate-100 text-slate-500 border-slate-200';
  const dotCls = active
    ? 'bg-emerald-500'
    : inactiveDanger
    ? 'bg-red-500'
    : 'bg-slate-400';

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 ${cls}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotCls}`} />
      <span>{active ? activeLabel : inactiveLabel}</span>
    </span>
  );
}

export function DeptLevelBadge({ level }: { level?: string | null }) {
  const upper = (level || '').trim().toUpperCase();
  const label = formatDepartmentLevel(level);

  const toneCls =
    upper === 'CITY'
      ? 'bg-orange-50 text-orange-700 border-orange-200'
      : upper === 'THIRD_PARTY'
      ? 'bg-purple-50 text-purple-700 border-purple-200'
      : 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap flex-shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 ${toneCls}`}
    >
      {label}
    </span>
  );
}

export function CategoryPill({
  name,
  maxWidthClass = 'max-w-[210px]',
}: {
  name?: string;
  maxWidthClass?: string;
}) {
  const label = name || '—';
  return (
    <span
      title={label}
      className={`inline-flex items-center whitespace-nowrap rounded-full bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium leading-4 ${maxWidthClass}`}
    >
      <span className="truncate">{label}</span>
    </span>
  );
}

export function ShortIdBadge({ id }: { id?: string }) {
  if (!id || id === '—') {
    return <span className="font-mono-cf text-[11px] text-slate-400 whitespace-nowrap">—</span>;
  }
  const shortId = id.length > 12 ? `#${id.slice(0, 8)}` : id;
  return (
    <span
      title={id}
      className="inline-flex items-center whitespace-nowrap font-mono-cf text-[11px] font-medium text-slate-600 bg-slate-100/90 border border-slate-200/80 rounded-md px-2 py-0.5"
    >
      {shortId}
    </span>
  );
}
