import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { TICKETS, DEPARTMENTS, getUser, User } from '../data';
import StaffDashboard from './StaffDashboard';
import StaffTickets from './StaffTickets';
import StaffTicketDetail from './StaffTicketDetail';
import StaffProfile from './StaffProfile';
import cityfixLogo from '../assets/cityfix-logo.png';
import {
  getProfile,
  getDepartments,
  getDepartmentById,
  updateMyStaffLocation,
  DepartmentItem,
  UserProfile,
} from '../services';
import { NotificationBell } from '../components';
import { setDocumentTitle } from '../components/PageHeader';
import { formatVnDate } from '../utils/datetime';
import { buildStaffPath, parseStaffPath, StaffPage } from '../utils/routes';

interface Props {
  userId: string;
  onLogout: () => void;
}

export default function StaffApp({ userId, onLogout }: Props) {
  const location = useLocation();
  const routerNavigate = useNavigate();
  const { page, ticketId: selectedId } = parseStaffPath(location.pathname);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const ticketCacheRef = useRef<Map<string, any>>(new Map());

  const initialUser: User = getUser(userId) ?? {
    userId: userId || 'STAFF',
    fullName: 'Cán bộ kỹ thuật',
    email: '',
    phoneNumber: '',
    province: '',
    ward: '',
    address: '',
    role: 'STAFF',
    status: 'ACTIVE',
    createdAt: '',
    updatedAt: '',
  };
  const [currentUser, setCurrentUser] = useState<User>(initialUser);
  const [departmentName, setDepartmentName] = useState<string>('');

  useEffect(() => {
    if (userId && userId !== 'STAFF') {
      setCurrentUser((prev) =>
        prev.userId === userId ? prev : { ...prev, userId }
      );
    }
  }, [userId]);

  useEffect(() => {
    let mounted = true;

    async function fetchUserData() {
      try {
        const [profileRes, deptListRes] = await Promise.allSettled([
          getProfile(),
          getDepartments(),
        ]);

        let currentDeptId = currentUser?.departmentId;

        if (profileRes.status === 'fulfilled' && profileRes.value && mounted) {
          const p = profileRes.value;
          const resolvedUid = p.userId || (p as any).id;
          currentDeptId = p.departmentId || currentDeptId;
          setCurrentUser((prev) => ({
            ...prev,
            userId: resolvedUid || prev.userId,
            fullName: p.fullName || prev.fullName,
            phoneNumber: p.phoneNumber || prev.phoneNumber,
            address: p.address || prev.address,
            province: p.province || prev.province,
            ward: p.ward || prev.ward,
            departmentId: p.departmentId || prev.departmentId,
            email: p.email || prev.email,
          }));
        }

        if (currentDeptId) {
          let foundName = '';
          if (deptListRes.status === 'fulfilled' && deptListRes.value) {
            const list: DepartmentItem[] = Array.isArray(deptListRes.value)
              ? deptListRes.value
              : (deptListRes.value as any).content || [];
            const d = list.find((item) => item.departmentId === currentDeptId);
            if (d?.name) foundName = d.name;
          }

          if (!foundName) {
            const mockD = DEPARTMENTS.find((d) => d.departmentId === currentDeptId);
            if (mockD?.name) foundName = mockD.name;
          }

          if (!foundName && currentDeptId.length > 5) {
            try {
              const dDetail = await getDepartmentById(currentDeptId);
              if (dDetail?.name) foundName = dDetail.name;
            } catch (e) {
              console.warn('Không thể lấy chi tiết cơ quan:', e);
            }
          }

          if (mounted && foundName) {
            setDepartmentName(foundName);
          }
        }
      } catch (err) {
        console.warn('Lỗi khi tải thông tin StaffApp:', err);
      }
    }

    fetchUserData();

    // V46: Nếu trình duyệt đã cấp quyền vị trí, đồng bộ nhẹ tọa độ hoạt động gần nhất của Đội (PATCH /api/v1/staffs/location)
    if (
      typeof navigator !== 'undefined' &&
      navigator.geolocation &&
      navigator.permissions?.query
    ) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((perm) => {
          if (perm.state !== 'granted' || !mounted) return;
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (!mounted) return;
              const { latitude, longitude } = pos.coords;
              if (
                Number.isFinite(latitude) &&
                Number.isFinite(longitude) &&
                !(latitude === 0 && longitude === 0)
              ) {
                updateMyStaffLocation(latitude, longitude).catch(() => {});
              }
            },
            () => {},
            { enableHighAccuracy: false, timeout: 4000, maximumAge: 180000 },
          );
        })
        .catch(() => {});
    }

    return () => {
      mounted = false;
    };
  }, [userId]);

  const selectedTicket = selectedId
    ? (ticketCacheRef.current.get(selectedId) ||
        TICKETS.find((t) => t.ticketId === selectedId) || {
          id: selectedId,
          ticketId: selectedId,
          status: 'ASSIGNED',
          description: 'Đang tải thông tin hồ sơ...',
        })
    : null;

  function openTicket(ticketOrId: any) {
    let id = '';
    if (typeof ticketOrId === 'object' && ticketOrId !== null) {
      id = String(ticketOrId.id || ticketOrId.ticketId || '');
      if (id) {
        ticketCacheRef.current.set(id, ticketOrId);
      }
    } else if (typeof ticketOrId === 'string' && ticketOrId) {
      id = ticketOrId;
    }
    if (!id) return;
    setMobileMenuOpen(false);
    const targetPath = buildStaffPath('ticket-detail', id);
    if (location.pathname !== targetPath) {
      routerNavigate(targetPath, { state: { from: location.pathname } });
    }
  }

  function handleBackFromTicket() {
    const state = location.state as { from?: string } | null;
    if (state?.from) {
      routerNavigate(-1);
    } else {
      routerNavigate(buildStaffPath('tickets'), { replace: true });
    }
  }

  function handleProfileUpdated(updated: UserProfile) {
    setCurrentUser(prev => ({
      ...prev,
      fullName: updated.fullName || prev.fullName,
      phoneNumber: updated.phoneNumber || prev.phoneNumber,
      address: updated.address || prev.address,
      province: updated.province || prev.province,
      ward: updated.ward || prev.ward,
      email: updated.email || prev.email,
    }));
  }

  const resolvedDeptLabel =
    departmentName ||
    (currentUser?.departmentId
      ? DEPARTMENTS.find((d) => d.departmentId === currentUser.departmentId)?.name ?? 'Đang tải...'
      : 'Đơn vị hiện trường');

  const staffTopTitle =
    page === 'dashboard' ? 'Tổng quan' :
    page === 'tickets' ? 'Hồ sơ tiếp nhận' :
    page === 'ticket-detail' ? 'Chi tiết hồ sơ' :
    'Hồ sơ cá nhân';

  useEffect(() => {
    setDocumentTitle(staffTopTitle);
  }, [staffTopTitle]);

  const NAV = [
    { key: 'dashboard', label: 'Tổng quan', shortLabel: 'Tổng quan', icon: <GridIcon /> },
    { key: 'tickets', label: 'Hồ sơ tiếp nhận', shortLabel: 'Hồ sơ', icon: <TicketIcon /> },
    { key: 'profile', label: 'Hồ sơ cá nhân', shortLabel: 'Cá nhân', icon: <UserIcon /> },
  ] as const;

  const handleSelectNav = (target: StaffPage) => {
    setMobileMenuOpen(false);
    const targetPath = buildStaffPath(target);
    if (location.pathname !== targetPath) {
      routerNavigate(targetPath);
    }
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const showMobileBottomNav = page !== 'ticket-detail';

  return (
    <div className="flex h-[100dvh] bg-slate-50 overflow-hidden">
      {/* Desktop Sidebar (giữ nguyên 100% trên laptop / desktop >= 1024px) */}
      <aside
        className={`hidden lg:flex ${
          collapsed ? 'w-16' : 'w-[264px]'
        } h-full bg-white border-r border-slate-200 flex-col flex-shrink-0 transition-all duration-200`}
      >
        {/* Logo */}
        <div className={`relative border-b border-slate-100 ${collapsed ? 'px-2 py-3' : 'px-3.5 py-3'}`}>
          <div className="absolute top-0 left-0 right-0 h-[3px] hazard-stripe-thin" />
          {collapsed ? (
            <div className="flex flex-col items-center gap-1.5">
              <img src={cityfixLogo} alt="CityFix" className="h-9 w-9 object-contain" />
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                title="Mở rộng thanh bên"
                className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <ChevRIcon />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={cityfixLogo}
                  alt="CityFix"
                  className="h-10 w-[72px] object-contain object-left flex-shrink-0"
                />
                <span className="inline-flex items-center whitespace-nowrap flex-shrink-0 px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-[11px] font-semibold">
                  Cán bộ kỹ thuật
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                title="Thu gọn thanh bên"
                className="w-6 h-6 flex items-center justify-center flex-shrink-0 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <ChevLIcon />
              </button>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto scrollbar-hide">
          {NAV.map((item) => {
            const active = page === item.key || (page === 'ticket-detail' && item.key === 'tickets');
            return (
              <button
                key={item.key}
                type="button"
                title={collapsed ? item.label : undefined}
                onClick={() => handleSelectNav(item.key as StaffPage)}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-orange-50 border border-orange-200 text-orange-600 font-bold'
                    : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 border border-transparent font-medium'
                }`}
              >
                <span className={`flex-shrink-0 ${active ? 'text-orange-600' : 'text-gray-400'}`}>
                  {item.icon}
                </span>
                {!collapsed && (
                  <span className="text-[13px] whitespace-nowrap truncate flex-1">{item.label}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Dept info */}
        {!collapsed && (
          <div className="mx-3 mb-2.5 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5">
            <p className="text-[11px] font-semibold text-slate-500 mb-0.5">
              Cơ quan phụ trách
            </p>
            <p className="text-xs text-gray-800 font-semibold leading-snug line-clamp-2">
              {resolvedDeptLabel}
            </p>
          </div>
        )}

        {/* User Footer */}
        <div className="px-3 py-3 border-t border-gray-100 bg-gray-50/50">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
            <div
              title={collapsed ? `${currentUser?.fullName || 'Cán bộ kỹ thuật'} — ${resolvedDeptLabel}` : undefined}
              className="w-8 h-8 rounded-xl bg-orange-600 flex items-center justify-center flex-shrink-0 text-white font-bold text-xs"
            >
              {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : 'S'}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-gray-900 truncate">{currentUser?.fullName || 'Cán bộ kỹ thuật'}</p>
                <p className="text-[10px] font-semibold text-orange-600 whitespace-nowrap">
                  Cán bộ kỹ thuật
                </p>
              </div>
            )}
            {!collapsed && (
              <button
                type="button"
                onClick={onLogout}
                title="Đăng xuất"
                className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors flex-shrink-0 cursor-pointer"
              >
                <LogoutIcon />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Slide-over Drawer (< 1024px) */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[84vw] h-full bg-white border-r border-slate-200 flex flex-col shadow-2xl">
            <div className="relative px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="absolute top-0 left-0 right-0 h-[3px] hazard-stripe-thin" />
              <div className="flex items-center gap-2 min-w-0">
                <img src={cityfixLogo} alt="CityFix" className="h-10 w-20 object-contain object-left flex-shrink-0" />
                <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-[10.5px] font-semibold truncate">
                  Cán bộ kỹ thuật
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer flex-shrink-0"
                aria-label="Đóng menu"
              >
                <CloseIcon />
              </button>
            </div>

            <nav className="flex-1 px-3 py-3 space-y-1.5 overflow-y-auto">
              {NAV.map((item) => {
                const active = page === item.key || (page === 'ticket-detail' && item.key === 'tickets');
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectNav(item.key as StaffPage)}
                    className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-orange-50 border border-orange-200 text-orange-600 font-bold'
                        : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 border border-transparent font-medium'
                    }`}
                  >
                    <span className={`flex-shrink-0 ${active ? 'text-orange-600' : 'text-gray-400'}`}>
                      {item.icon}
                    </span>
                    <span className="text-[14px] flex-1">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="mx-3 mb-2.5 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
              <p className="text-[11px] font-semibold text-slate-500 mb-0.5">
                Cơ quan phụ trách
              </p>
              <p className="text-[12px] text-slate-800 font-semibold leading-snug">
                {resolvedDeptLabel}
              </p>
            </div>

            <div className="px-3.5 py-3 border-t border-slate-100 bg-slate-50/70 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <div className="flex items-center gap-2.5 mb-2.5">
                <div className="w-9 h-9 rounded-xl bg-orange-600 flex items-center justify-center flex-shrink-0 text-white font-bold text-xs">
                  {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : 'S'}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-slate-900 truncate">
                    {currentUser?.fullName || 'Cán bộ kỹ thuật'}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">{currentUser?.email || 'Cán bộ kỹ thuật'}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout();
                }}
                className="w-full h-10 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogoutIcon />
                <span>Đăng xuất</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Container */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Header trên cùng */}
        <header className="relative z-30 h-14 bg-white border-b border-slate-200 flex items-center px-3 sm:px-6 gap-2 sm:gap-3 flex-shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 active:scale-95 transition-all flex-shrink-0 cursor-pointer"
            aria-label="Mở menu điều hướng"
          >
            <MenuIcon />
          </button>

          <div className="flex-1 min-w-0">
            <h1 className="font-display text-[15px] font-bold text-slate-900 tracking-tight truncate">
              {staffTopTitle}
            </h1>
            <p className="lg:hidden text-[11px] text-slate-500 truncate leading-tight">
              {resolvedDeptLabel}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-orange-50 text-orange-700 border border-orange-200 text-[12px] font-semibold hidden md:inline-block truncate max-w-[260px]">
            {resolvedDeptLabel}
          </span>
          <NotificationBell onOpenTicket={(ticketId) => openTicket(ticketId)} />
          <div className="w-px h-4 bg-slate-200 hidden sm:block" />
          <p className="hidden sm:block font-mono-cf text-[12px] text-slate-500 flex-shrink-0">
            {formatVnDate(new Date())}
          </p>
        </header>

        {/* Content */}
        <main
          className={`flex-1 overflow-y-auto scrollbar-thin workspace-bg ${
            showMobileBottomNav ? 'pb-20 lg:pb-0' : 'pb-6 lg:pb-0'
          }`}
        >
          {page === 'dashboard' && <StaffDashboard currentUser={currentUser} onOpenTicket={openTicket} onViewAll={() => handleSelectNav('tickets')} />}
          {page === 'tickets' && <StaffTickets currentUser={currentUser} onOpenTicket={openTicket} />}
          {page === 'ticket-detail' && selectedTicket && (
            <StaffTicketDetail key={selectedId || 'empty'} ticket={selectedTicket} currentUser={currentUser} onBack={handleBackFromTicket} />
          )}
          {page === 'ticket-detail' && !selectedTicket && (
            <div className="flex flex-col items-center justify-center gap-2 h-full">
              <p className="text-gray-400 text-sm">Không tìm thấy hồ sơ</p>
              <button
                type="button"
                onClick={handleBackFromTicket}
                className="text-orange-600 font-semibold text-xs hover:underline cursor-pointer"
              >
                Quay lại danh sách hồ sơ
              </button>
            </div>
          )}
          {page === 'profile' && (
            <StaffProfile currentUser={currentUser} onProfileUpdated={handleProfileUpdated} />
          )}
        </main>

        {/* Mobile Bottom Navigation Bar (< 1024px) */}
        {showMobileBottomNav && (
          <nav
            aria-label="Điều hướng nhanh cán bộ"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
          >
            <div className="grid grid-cols-3 h-16 px-2">
              {NAV.map((item) => {
                const active = page === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectNav(item.key as StaffPage)}
                    className={`relative flex flex-col items-center justify-center gap-1 rounded-xl my-1 transition-colors cursor-pointer ${
                      active
                        ? 'text-orange-600 font-bold bg-orange-50/80'
                        : 'text-slate-500 hover:text-slate-800 font-medium'
                    }`}
                  >
                    {active && (
                      <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-orange-600" />
                    )}
                    <span className={active ? 'text-orange-600' : 'text-slate-400'}>
                      {item.icon}
                    </span>
                    <span className="text-[11px] leading-none">{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </div>
    </div>
  );
}

function MenuIcon()   { return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>; }
function CloseIcon()  { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>; }
function GridIcon()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>; }
function TicketIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5v2M15 11v2M15 17v2M5 5h14a2 2 0 012 2v3a2 2 0 000 4v3a2 2 0 01-2 2H5a2 2 0 01-2-2v-3a2 2 0 000-4V7a2 2 0 012-2z"/></svg>; }
function UserIcon()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>; }
function LogoutIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>; }
function ChevLIcon()  { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function ChevRIcon()  { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>; }
