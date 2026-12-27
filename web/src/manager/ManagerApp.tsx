import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { TICKETS, getUser, User } from '../data';
import ManagerDashboard from './ManagerDashboard';
import ManagerTickets from './ManagerTickets';
import ManagerTicketDetail from './ManagerTicketDetail';
import ManagerDispatch from './ManagerDispatch';
import ManagerStaff from './ManagerStaff';
import ManagerProfile from './ManagerProfile';
import cityfixLogo from '../assets/cityfix-logo.png';
import { getProfile, UserProfile } from '../services';
import { NotificationBell } from '../components';
import { setDocumentTitle } from '../components/PageHeader';
import { DeptLevelBadge } from '../components/StatusBadges';
import { formatVnDate } from '../utils/datetime';
import { buildManagerPath, ManagerPage, parseManagerPath } from '../utils/routes';

interface Props {
  userId: string;
  onLogout: () => void;
}

export default function ManagerApp({ userId, onLogout }: Props) {
  const location = useLocation();
  const routerNavigate = useNavigate();
  const { page, ticketId: selectedId } = parseManagerPath(location.pathname);
  const [collapsed, setCollapsed] = useState(false);
  const ticketCacheRef = useRef<Map<string, any>>(new Map());

  // Khởi tạo user cho MANAGER, ưu tiên thông tin thực tế từ backend
  const initialUser: User = getUser(userId) ?? {
    userId: userId || 'MANAGER',
    fullName: 'Quản lý điều phối',
    email: '',
    phoneNumber: '',
    province: '',
    ward: '',
    address: '',
    role: 'MANAGER',
    status: 'ACTIVE',
    createdAt: '',
    updatedAt: '',
  };
  const [currentUser, setCurrentUser] = useState<User>(initialUser);

  useEffect(() => {
    let mounted = true;

    async function fetchUserData() {
      try {
        const p = await getProfile();
        if (p && mounted) {
          const rawLvl = String(p.managementLevel || '').trim().toUpperCase();
          const resolvedMgmtLevel =
            rawLvl === 'CITY' || rawLvl === 'WARD' || rawLvl === 'THIRD_PARTY'
              ? (rawLvl as User['managementLevel'])
              : undefined;
          setCurrentUser((prev) => ({
            ...prev,
            userId: p.userId || prev.userId,
            fullName: p.fullName || prev.fullName,
            phoneNumber: p.phoneNumber || prev.phoneNumber,
            address: p.address || prev.address,
            province: p.province || prev.province,
            ward: p.ward || prev.ward,
            departmentId: p.departmentId || prev.departmentId,
            email: p.email || prev.email,
            managementLevel: resolvedMgmtLevel ?? prev.managementLevel,
            role: 'MANAGER',
          }));
        }
      } catch (err) {
        console.warn('Lỗi khi tải thông tin ManagerApp:', err);
      }
    }

    fetchUserData();

    return () => {
      mounted = false;
    };
  }, [userId]);

  function goToPage(target: ManagerPage) {
    const targetPath = buildManagerPath(target);
    if (location.pathname !== targetPath) {
      routerNavigate(targetPath);
    }
  }

  function openTicket(ticketOrId: any) {
    let id = '';
    if (typeof ticketOrId === 'object' && ticketOrId !== null) {
      id = String(ticketOrId.id || ticketOrId.ticketId || '');
      if (id) {
        ticketCacheRef.current.set(id, ticketOrId);
      }
    } else if (typeof ticketOrId === 'string') {
      id = ticketOrId;
      const found = TICKETS.find((t) => t.ticketId === id);
      if (found) {
        ticketCacheRef.current.set(id, found);
      }
    }
    if (!id) return;
    const targetPath = buildManagerPath('ticket-detail', id);
    if (location.pathname !== targetPath) {
      routerNavigate(targetPath, { state: { from: location.pathname } });
    }
  }

  function handleBackFromTicket() {
    const state = location.state as { from?: string } | null;
    if (state?.from) {
      routerNavigate(-1);
    } else {
      routerNavigate(buildManagerPath('tickets'), { replace: true });
    }
  }

  const selectedTicketData = selectedId
    ? (ticketCacheRef.current.get(selectedId) ?? TICKETS.find((t) => t.ticketId === selectedId) ?? null)
    : null;

  function handleProfileUpdated(updated: UserProfile) {
    const rawLvl = String(updated.managementLevel || '').trim().toUpperCase();
    const resolvedMgmtLevel =
      rawLvl === 'CITY' || rawLvl === 'WARD' || rawLvl === 'THIRD_PARTY'
        ? (rawLvl as User['managementLevel'])
        : undefined;
    setCurrentUser((prev) => ({
      ...prev,
      fullName: updated.fullName || prev.fullName,
      email: updated.email || prev.email,
      phoneNumber: updated.phoneNumber || prev.phoneNumber,
      address: updated.address || prev.address,
      province: updated.province || prev.province,
      ward: updated.ward || prev.ward,
      departmentId: updated.departmentId || prev.departmentId,
      managementLevel: resolvedMgmtLevel ?? prev.managementLevel,
    }));
  }

  const managerTopTitle =
    page === 'dashboard' ? 'Tổng quan' :
    page === 'tickets' ? 'Quản lý hồ sơ' :
    page === 'ticket-detail' ? 'Chi tiết hồ sơ' :
    page === 'dispatch' ? 'Điều phối & duyệt hồ sơ' :
    page === 'staff' ? 'Cán bộ kỹ thuật & cơ quan' :
    'Hồ sơ cá nhân';

  useEffect(() => {
    setDocumentTitle(managerTopTitle);
  }, [managerTopTitle]);

  const NAV = [
    { key: 'dashboard', label: 'Tổng quan', icon: <GridIcon /> },
    { key: 'tickets', label: 'Quản lý hồ sơ', icon: <TicketIcon /> },
    { key: 'dispatch', label: 'Điều phối & duyệt hồ sơ', icon: <DispatchIcon /> },
    { key: 'staff', label: 'Cán bộ kỹ thuật & cơ quan', icon: <StaffIcon /> },
    { key: 'profile', label: 'Hồ sơ cá nhân', icon: <UserIcon /> },
  ] as const;

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden">
      {/* Sidebar */}
      <aside
        className={`${
          collapsed ? 'w-16' : 'w-[264px]'
        } h-screen bg-white border-r border-slate-200 flex flex-col flex-shrink-0 transition-all duration-200`}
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
                  Quản lý điều phối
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
          {NAV.map(item => {
            const active = page === item.key || (page === 'ticket-detail' && item.key === 'tickets');
            return (
              <button
                key={item.key}
                type="button"
                title={collapsed ? item.label : undefined}
                onClick={() => goToPage(item.key as ManagerPage)}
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

        {/* User Footer */}
        <div className="px-3 py-3 border-t border-gray-100 bg-gray-50/50">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
            <div
              title={collapsed ? `${currentUser.fullName} — Quản lý điều phối` : undefined}
              className="w-8 h-8 rounded-xl bg-orange-600 flex items-center justify-center flex-shrink-0 text-white font-bold text-xs"
            >
              {currentUser.fullName ? currentUser.fullName.charAt(0).toUpperCase() : 'M'}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-gray-900 truncate">{currentUser.fullName}</p>
                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                  <p className="text-[10px] font-semibold text-orange-600 whitespace-nowrap">
                    Quản lý điều phối
                  </p>
                  {currentUser.managementLevel && (
                    <span
                      className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${
                        currentUser.managementLevel === 'CITY'
                          ? 'bg-orange-50 text-orange-700 border-orange-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {currentUser.managementLevel === 'CITY' ? 'Cấp TP' : 'Cấp Phường'}
                    </span>
                  )}
                </div>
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

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Header */}
        <header className="h-14 bg-white border-b border-slate-200 flex items-center px-6 gap-3 flex-shrink-0">
          <div className="flex-1 min-w-0 flex items-center gap-2.5">
            <h1 className="font-display text-[15px] font-bold text-slate-900 tracking-tight truncate">
              {managerTopTitle}
            </h1>
            {currentUser.managementLevel && (
              <DeptLevelBadge level={currentUser.managementLevel} />
            )}
          </div>
          <NotificationBell onOpenTicket={(ticketId) => openTicket(ticketId)} />
          <div className="w-px h-4 bg-slate-200 hidden sm:block" />
          <p className="font-mono-cf text-[12px] text-slate-500">
            {formatVnDate(new Date())}
          </p>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-y-auto scrollbar-thin workspace-bg">
          {page === 'dashboard' && (
            <ManagerDashboard
              currentUser={currentUser}
              onOpenTicket={openTicket}
              onViewAll={() => goToPage('tickets')}
              onGoDispatch={() => goToPage('dispatch')}
              onGoStaff={() => goToPage('staff')}
            />
          )}
          {page === 'tickets' && <ManagerTickets currentUser={currentUser} onOpenTicket={openTicket} />}
          {page === 'dispatch' && <ManagerDispatch currentUser={currentUser} onOpenTicket={openTicket} />}
          {page === 'staff' && <ManagerStaff currentUser={currentUser} onOpenTicket={openTicket} />}
          {page === 'ticket-detail' && (
            <ManagerTicketDetail
              key={selectedId || 'empty'}
              ticketId={selectedId || ''}
              ticket={selectedTicketData}
              currentUser={currentUser}
              onBack={handleBackFromTicket}
            />
          )}
          {page === 'profile' && (
            <ManagerProfile currentUser={currentUser} onProfileUpdated={handleProfileUpdated} />
          )}
        </main>
      </div>
    </div>
  );
}

function GridIcon()     { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>; }
function TicketIcon()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5v2M15 11v2M15 17v2M5 5h14a2 2 0 012 2v3a2 2 0 000 4v3a2 2 0 01-2 2H5a2 2 0 01-2-2v-3a2 2 0 000-4V7a2 2 0 012-2z"/></svg>; }
function DispatchIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>; }
function StaffIcon()    { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>; }
function UserIcon()     { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>; }
function LogoutIcon()   { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>; }
function ChevLIcon()    { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function ChevRIcon()    { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>; }
