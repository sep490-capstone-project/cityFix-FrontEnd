import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { removeVietnameseTones } from '../constants/vnProvinces2025';

export interface SearchableOption {
  value: string;
  label: string;
  searchHint?: string;
}

interface SearchableSelectProps {
  value: string;
  options: SearchableOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}

export default function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = '— Chọn —',
  searchPlaceholder = 'Nhập để tìm kiếm...',
  emptyText = 'Không tìm thấy kết quả phù hợp',
  disabled = false,
  loading = false,
  className = '',
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; openUp: boolean }>({
    top: 0,
    left: 0,
    width: 240,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = removeVietnameseTones(query.trim());
    if (!q) return options;
    return options.filter((opt) => {
      const hay = removeVietnameseTones(`${opt.label} ${opt.searchHint || ''}`);
      return hay.includes(q);
    });
  }, [options, query]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = 270;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    setCoords({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      left: rect.left,
      width: rect.width,
      openUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 10);

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery('');
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setQuery('');
          setOpen((prev) => !prev);
        }}
        className={`w-full flex items-center justify-between gap-2 bg-gray-50 border rounded-xl px-3.5 py-2 text-xs text-left transition-colors outline-none ${
          open
            ? 'border-orange-500 bg-white ring-2 ring-orange-500/15'
            : 'border-gray-300 hover:border-gray-400'
        } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'} ${className}`}
      >
        <span className={`truncate ${selectedOption ? 'text-gray-900 font-medium' : 'text-gray-400'}`}>
          {loading ? 'Đang tải danh sách...' : selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="flex items-center gap-1 flex-shrink-0 text-gray-400">
          {value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              title="Xóa lựa chọn"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setQuery('');
              }}
              className="w-4 h-4 rounded-full hover:bg-gray-200 hover:text-gray-700 flex items-center justify-center text-[10px] font-bold"
            >
              ✕
            </span>
          )}
          <svg
            className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180 text-orange-500' : ''}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${Math.max(coords.width, 220)}px`,
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
            }}
            className="z-[9999] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col"
          >
            {/* Ô nhập tìm kiếm nhanh */}
            <div className="p-2 border-b border-slate-100 bg-slate-50/80">
              <div className="relative flex items-center">
                <svg
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (filteredOptions.length > 0) {
                        handleSelect(filteredOptions[0].value);
                      }
                    }
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full h-8 pl-8 pr-7 bg-white border border-slate-200 rounded-lg text-[12px] text-slate-800 placeholder:text-slate-400 outline-none focus:border-orange-500"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 text-[11px] font-bold cursor-pointer"
                    title="Xóa từ khóa"
                  >
                    ✕
                  </button>
                )}
              </div>
              <div className="mt-1 px-0.5 flex items-center justify-between text-[10px] text-slate-400">
                <span>Tìm không dấu (VD: duc nhuan, sai gon)</span>
                <span className="font-semibold text-slate-500">{filteredOptions.length} mục</span>
              </div>
            </div>

            {/* Danh sách kết quả */}
            <div className="max-h-56 overflow-y-auto py-1 scrollbar-thin">
              {loading ? (
                <div className="px-3 py-5 text-center text-[12px] text-slate-400">
                  Đang tải dữ liệu...
                </div>
              ) : filteredOptions.length === 0 ? (
                <div className="px-3 py-5 text-center text-[12px] text-slate-400">
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelect(opt.value)}
                      className={`w-full px-3 py-2 text-left text-[12px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-orange-50 text-orange-700 font-bold'
                          : 'text-slate-700 hover:bg-slate-50 font-medium'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{opt.label}</p>
                        {opt.searchHint && (
                          <p className="text-[10px] text-slate-400 truncate font-normal">
                            {opt.searchHint}
                          </p>
                        )}
                      </div>
                      {isSelected && (
                        <span className="text-orange-600 font-bold text-[12px] flex-shrink-0">✓</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
