import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ConfigProvider, App as AntdApp } from 'antd';
import { cityFixTheme } from './theme/antdTheme';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './admin/AdminDashboard';
import TicketList from './admin/AdminTickets';
import AdminOtherTickets, { RoutingPrefillData } from './admin/AdminOtherTickets';
import TicketDetail from './admin/AdminTicketDetail';
import Analytics from './admin/AdminAnalytics';
import UserManagement from './admin/AdminUserManagement';
import AdminSteps from './admin/AdminSteps';
import AdminWorkflows from './admin/AdminWorkflows';
import AdminJurisdictionZones from './admin/AdminJurisdictionZones';
import AdminAiPrompts from './admin/AdminAiPrompts';
import Settings, { SettingsTab } from './admin/AdminSettings';
import StaffApp from './staff/StaffApp';
import ManagerApp from './manager/ManagerApp';
import { Ticket } from './data';
import cityfixLogo from './assets/cityfix-logo.png';
import {
  logout,
  getAccessToken,
  getRefreshToken,
  refreshAccessToken,
  decodeJwt,
  getProfile,
  resolveAllowedWebRole,
  WEB_ROLE_DENIED_MESSAGE,
  getAdminOtherTickets,
  SESSION_EXPIRED_EVENT,
  connectWebSocket,
  disconnectWebSocket,
  subscribeWebSocketNotification,
} from './services';
import { NotificationBell } from './components';
import { setDocumentTitle } from './components/PageHeader';
import { formatVnDate } from './utils/datetime';
import {
  AdminPage,
  buildAdminPath,
  getDefaultPathForRole,
  parseAdminPath,
} from './utils/routes';

import { useAppDispatch, useAppSelector } from './store';
import { setCurrentPage, setSettingsTab, setUserInfo, resetUser } from './store/appSlice';
import RouteSync from './components/RouteSync';

const NAV: { key: string; label: string; icon: () => React.ReactElement; hasSubmenu?: boolean }[] = [
  { key: 'dashboard',     label: 'Tổng quan',               icon: GridIcon       },
  { key: 'tickets',       label: 'Tra cứu hồ sơ',           icon: TicketIcon     },
  { key: 'other-tickets', label: 'Hồ sơ Khác & Định tuyến', icon: RouteAlertIcon },
  { key: 'analytics',     label: 'Thống kê & báo cáo',      icon: ChartIcon      },
  { key: 'users',         label: 'Quản lý người dùng',      icon: UsersIcon      },
  { key: 'settings',      label: 'Cài đặt hệ thống',        icon: GearIcon,      hasSubmenu: true },
  { key: 'steps',              label: 'Bước xử lý',              icon: ReviewIcon     },
  { key: 'workflows',          label: 'Quy trình xử lý',         icon: WorkflowIcon   },
  { key: 'jurisdiction-zones', label: 'Phân vùng GIS',           icon: GisMapIcon     },
  { key: 'ai-prompts',         label: 'Cấu hình AI Prompt',      icon: SparklesIcon   },
];

function hasValidStoredToken(): boolean {
  const token = getAccessToken();
  if (!token) return Boolean(getRefreshToken());
  const decoded = decodeJwt(token);
  if (!decoded) return Boolean(getRefreshToken());
  const now = Date.now() / 1000;
  if (decoded.exp && decoded.exp < now) {
    return Boolean(getRefreshToken());
  }
  return true;
}

function MainApp() {
  const dispatch = useAppDispatch();
  const reduxState = useAppSelector((s) => s.app);
  const location = useLocation();
  const routerNavigate = useNavigate();

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => hasValidStoredToken());
  const [verifyEmailTarget, setVerifyEmailTarget] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [otherTicketsCount, setOtherTicketsCount] = useState<number>(0);
  const [routingPrefill, setRoutingPrefill] = useState<RoutingPrefillData | null>(null);

  const adminRoute = parseAdminPath(location.pathname);
  const page: AdminPage = adminRoute.page;
  const selectedId = adminRoute.ticketId;
  const settingsTab: SettingsTab = adminRoute.settingsTab;

  const [settingsOpen, setSettingsOpen] = useState<boolean>(() => page === 'settings');
  const ticketCacheRef = useRef<Map<string, Ticket>>(new Map());
  const { message: messageApi, modal, notification: notificationApi } = AntdApp.useApp();
  const isAuthenticatedRef = useRef<boolean>(isAuthenticated);
  const isManualLogoutRef = useRef<boolean>(false);

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  const userEmail = reduxState.userEmail;
  const userRole = reduxState.userRole;
  const userId = reduxState.userId;

  // Đồng bộ thụ động state Redux từ URL (để các thành phần đọc Redux luôn khớp URL hiện tại)
  useEffect(() => {
    if (isAuthenticated && userRole === 'ADMIN' && adminRoute.isValid) {
      dispatch(setCurrentPage({ page, id: selectedId || undefined }));
      if (page === 'settings') {
        dispatch(setSettingsTab(settingsTab));
      }
    }
  }, [isAuthenticated, userRole, adminRoute.isValid, page, selectedId, settingsTab, dispatch]);

  // Tự động phục hồi phiên đăng nhập nếu đã có token hợp lệ (hoặc tự động làm mới bằng refreshToken qua POST /api/v1/auth/refresh)
  useEffect(() => {
    let active = true;
    async function verifyOrRefreshSession() {
      let token = getAccessToken();
      const refreshTok = getRefreshToken();

      // 1. Không có cả accessToken lẫn refreshToken
      if (!token && !refreshTok) {
        if (reduxState.userEmail) {
          dispatch(resetUser());
        }
        setIsAuthenticated(false);
        return;
      }

      // 2. Có token: giải mã và kiểm tra hạn sử dụng; nếu hết hạn mà còn refreshToken thì gọi refreshAccessToken()
      try {
        let decoded = token ? decodeJwt(token) : null;
        const now = Date.now() / 1000;
        const isExpired = !decoded || (decoded.exp && decoded.exp < now);

        if (isExpired && refreshTok) {
          const refreshed = await refreshAccessToken(refreshTok);
          if (!active) return;
          if (refreshed?.accessToken) {
            token = refreshed.accessToken;
            decoded = decodeJwt(token);
          } else {
            logout();
            dispatch(resetUser());
            setIsAuthenticated(false);
            return;
          }
        }

        if (!decoded || (decoded.exp && decoded.exp < now)) {
          logout();
          dispatch(resetUser());
          setIsAuthenticated(false);
          return;
        }

        const email = decoded.sub || decoded.email || '';
        const roleCandidate =
          decoded.role ||
          (Array.isArray(decoded.roles) ? decoded.roles[0] : decoded.roles) ||
          decoded.roleName ||
          (Array.isArray(decoded.authorities) ? decoded.authorities[0] : decoded.authorities) ||
          decoded['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ||
          decoded.scope ||
          '';
        const rawRole = String(roleCandidate).toUpperCase();
        let role = resolveAllowedWebRole(rawRole);
        let resolvedEmail = email;
        let uid = decoded.userId || decoded.sub || '';

        // Nếu JWT có role nhưng không thuộc 3 role Web (VD: RESIDENT/CITIZEN) -> chặn ngay lập tức
        if (rawRole && !role) {
          await logout();
          if (!active) return;
          dispatch(resetUser());
          setIsAuthenticated(false);
          routerNavigate('/login', { replace: true });
          messageApi.error(WEB_ROLE_DENIED_MESSAGE);
          return;
        }

        // Nếu JWT chưa có claim role -> chờ xác minh qua getProfile trước khi cho vào hệ thống
        if (!role) {
          const p = await getProfile(token || undefined).catch(() => null);
          if (!active) return;
          role = resolveAllowedWebRole(p?.roleName);
          if (!role) {
            await logout();
            if (!active) return;
            dispatch(resetUser());
            setIsAuthenticated(false);
            routerNavigate('/login', { replace: true });
            messageApi.error(WEB_ROLE_DENIED_MESSAGE);
            return;
          }
          resolvedEmail = p?.email || resolvedEmail;
          uid = p?.userId || uid;
        }

        dispatch(setUserInfo({ email: resolvedEmail, role, userId: uid }));
        setIsAuthenticated(true);

        getProfile(token || undefined)
          .then(async (p) => {
            if (!active || !p?.roleName) return;
            const resolvedRole = resolveAllowedWebRole(p.roleName);
            if (!resolvedRole) {
              disconnectWebSocket();
              await logout();
              if (!active) return;
              dispatch(resetUser());
              setIsAuthenticated(false);
              routerNavigate('/login', { replace: true });
              messageApi.error(WEB_ROLE_DENIED_MESSAGE);
              return;
            }
            dispatch(
              setUserInfo({
                email: p.email || resolvedEmail,
                role: resolvedRole,
                userId: p.userId || uid,
              })
            );
          })
          .catch(() => {});
      } catch {
        logout();
        dispatch(resetUser());
        setIsAuthenticated(false);
      }
    }

    verifyOrRefreshSession();
    return () => {
      active = false;
    };
  }, [dispatch]);

  // Lắng nghe sự kiện phiên đăng nhập của tab hiện tại hết hạn (refresh token không còn hợp lệ)
  useEffect(() => {
    function handleSessionExpired() {
      if (isManualLogoutRef.current || !isAuthenticatedRef.current) {
        return;
      }
      disconnectWebSocket();
      dispatch(resetUser());
      setIsAuthenticated(false);
      routerNavigate('/login', { replace: true });
      messageApi.warning('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
    }

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    };
  }, [dispatch, messageApi, routerNavigate]);

  // Quản lý kết nối STOMP WebSocket real-time theo phiên đăng nhập của từng tab
  useEffect(() => {
    if (!isAuthenticated) {
      disconnectWebSocket();
      return;
    }

    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let active = true;

    if (userId && UUID_REGEX.test(userId)) {
      connectWebSocket(userId);
    } else if (getAccessToken()) {
      getProfile()
        .then((p) => {
          if (active && p?.userId && UUID_REGEX.test(p.userId)) {
            connectWebSocket(p.userId);
          }
        })
        .catch(() => {});
    }

    const unsubscribe = subscribeWebSocketNotification((item) => {
      notificationApi.info({
        message: item.title || 'Thông báo mới',
        description: item.content || 'Bạn có cập nhật mới từ hệ thống CityFix.',
        placement: 'topRight',
        duration: 5,
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [isAuthenticated, userId, notificationApi]);

  function handleLogin(email: string, role: 'STAFF' | 'MANAGER' | 'ADMIN', uid: string) {
    isManualLogoutRef.current = false;
    dispatch(setUserInfo({ email, role, userId: uid }));
    setIsAuthenticated(true);
    routerNavigate(getDefaultPathForRole(role), { replace: true });
    messageApi.success('Đăng nhập thành công');
  }

  function handleLogout() {
    modal.confirm({
      title: 'Xác nhận đăng xuất',
      content: 'Bạn có chắc chắn muốn đăng xuất khỏi hệ thống?',
      okText: 'Đăng xuất',
      cancelText: 'Hủy',
      okButtonProps: { danger: true },
      onOk: async () => {
        isManualLogoutRef.current = true;
        disconnectWebSocket();
        try {
          await logout();
        } catch (e) {
          console.warn('Lỗi khi đăng xuất:', e);
        }
        ticketCacheRef.current.clear();
        dispatch(resetUser());
        setIsAuthenticated(false);
        routerNavigate('/login', { replace: true });
        messageApi.info('Đã đăng xuất');
        window.setTimeout(() => {
          isManualLogoutRef.current = false;
        }, 3000);
      },
    });
  }

  function handleRegisterSuccess() {
    routerNavigate('/login', { replace: true });
    messageApi.success('Đăng ký và xác thực tài khoản thành công! Bạn có thể đăng nhập ngay.');
  }

  function navigate(p: AdminPage, id?: string, ticketObj?: Ticket, tab?: SettingsTab) {
    if (p === 'ticket-detail' && id && ticketObj) {
      ticketCacheRef.current.set(id, ticketObj);
    }
    const targetPath = buildAdminPath(p, {
      ticketId: id,
      settingsTab: tab ?? (p === 'settings' ? settingsTab : undefined),
    });
    if (location.pathname !== targetPath) {
      routerNavigate(
        targetPath,
        p === 'ticket-detail' ? { state: { from: location.pathname } } : undefined
      );
    }
  }

  function handleBackFromTicket() {
    const state = location.state as { from?: string } | null;
    if (state?.from) {
      routerNavigate(-1);
    } else {
      routerNavigate('/tickets', { replace: true });
    }
  }

  const adminTopTitle =
    page === 'dashboard' ? 'Tổng quan' :
    page === 'tickets' ? 'Tra cứu hồ sơ' :
    page === 'other-tickets' ? 'Hồ sơ Khác & Định tuyến' :
    page === 'ticket-detail' ? 'Chi tiết hồ sơ' :
    page === 'analytics' ? 'Thống kê & báo cáo' :
    page === 'users' ? 'Quản lý người dùng' :
    page === 'steps' ? 'Bước xử lý' :
    page === 'workflows' ? 'Quy trình xử lý' :
    page === 'jurisdiction-zones' ? 'Phân vùng GIS' :
    page === 'ai-prompts' ? 'Cấu hình AI Prompt' :
    'Cài đặt hệ thống';

  // Tải số lượng hồ sơ Khác & Chưa định tuyến để gắn badge nhỏ trên Sidebar Admin
  useEffect(() => {
    if (!isAuthenticated || userRole !== 'ADMIN') {
      setOtherTicketsCount(0);
      return;
    }
    let active = true;
    const refreshOtherCount = () => {
      getAdminOtherTickets({ page: 0, size: 1 })
        .then((res) => {
          if (active) setOtherTicketsCount(Number(res.totalElements ?? 0));
        })
        .catch(() => {});
    };
    refreshOtherCount();
    const unsub = subscribeWebSocketNotification(() => {
      refreshOtherCount();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [isAuthenticated, userRole]);

  useEffect(() => {
    if (!isAuthenticated) {
      setDocumentTitle(location.pathname === '/register' ? 'Đăng ký tài khoản' : 'Đăng nhập');
    } else if (userRole !== 'MANAGER' && userRole !== 'STAFF') {
      setDocumentTitle(adminTopTitle);
    }
  }, [isAuthenticated, location.pathname, userRole, adminTopTitle]);

  useEffect(() => {
    setSettingsOpen(page === 'settings');
  }, [page]);

  if (!isAuthenticated) {
    const isRegisterRoute = location.pathname === '/register';
    return (
      <>
        <RouteSync isAuthenticated={false} userRole={userRole} />
        {isRegisterRoute ? (
          <Register
            initialEmail={verifyEmailTarget}
            initialStep={verifyEmailTarget ? 3 : 1}
            onGoLogin={() => routerNavigate('/login')}
            onRegisterSuccess={handleRegisterSuccess}
          />
        ) : (
          <Login
            onLogin={handleLogin}
            onGoRegister={() => {
              setVerifyEmailTarget('');
              routerNavigate('/register');
            }}
          />
        )}
      </>
    );
  }

  if (userRole === 'MANAGER') {
    return (
      <>
        <RouteSync isAuthenticated={true} userRole="MANAGER" />
        <ManagerApp userId={userId} onLogout={handleLogout} />
      </>
    );
  }

  if (userRole === 'STAFF') {
    return (
      <>
        <RouteSync isAuthenticated={true} userRole="STAFF" />
        <StaffApp userId={userId} onLogout={handleLogout} />
      </>
    );
  }

  const ticket = selectedId ? (ticketCacheRef.current.get(selectedId) ?? null) : null;

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden">
      <RouteSync isAuthenticated={true} userRole="ADMIN" />
      {/* Sidebar */}
      <aside className={`${collapsed ? 'w-16' : 'w-[264px]'} h-screen bg-white border-r border-gray-200 flex flex-col flex-shrink-0 transition-all duration-200`}>
        {/* Logo */}
        <div className={`relative border-b border-gray-100 ${collapsed ? 'px-2 py-3' : 'px-3.5 py-3'}`}>
          <div className="absolute top-0 left-0 right-0 h-[3px] hazard-stripe-thin" />
          {collapsed ? (
            <div className="flex flex-col items-center gap-1.5">
              <img src={cityfixLogo} alt="CityFix" className="h-9 w-9 object-contain" />
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                title="Mở rộng thanh bên"
                className="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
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
                  Quản trị viên
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                title="Thu gọn thanh bên"
                className="w-6 h-6 flex items-center justify-center flex-shrink-0 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <ChevLIcon />
              </button>
            </div>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto scrollbar-hide">
          {NAV.map(item => {
            const active = page === item.key || (item.key === 'tickets' && page === 'ticket-detail');
            const Icon = item.icon;
            const isSettings = item.key === 'settings';

            return (
              <div key={item.key}>
                <button
                  onClick={() => {
                    if (isSettings) {
                      if (page !== 'settings') {
                        setSettingsOpen(true);
                        navigate('settings', undefined, undefined, settingsTab);
                      } else {
                        setSettingsOpen((prev) => !prev);
                      }
                    } else {
                      setSettingsOpen(false);
                      navigate(item.key as AdminPage);
                    }
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-orange-50 border border-orange-200 text-orange-600 font-bold'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 border border-transparent font-medium'
                  }`}
                >
                  <span className={`flex-shrink-0 ${active ? 'text-orange-600' : 'text-gray-400'}`}>
                    <Icon />
                  </span>
                  {!collapsed && (
                    <>
                      <span className="text-[13px] flex-1 truncate">{item.label}</span>
                      {item.key === 'other-tickets' && otherTicketsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex-shrink-0">
                          {otherTicketsCount > 99 ? '99+' : otherTicketsCount}
                        </span>
                      )}
                      {item.hasSubmenu && (
                        <svg
                          className={`w-3.5 h-3.5 transition-transform duration-200 flex-shrink-0 ${
                            active ? 'text-orange-600' : 'text-gray-400'
                          } ${settingsOpen ? 'rotate-180' : ''}`}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      )}
                    </>
                  )}
                </button>

                {/* Submenu for Settings */}
                {isSettings && settingsOpen && !collapsed && (
                  <div className="ml-7 mt-1 space-y-1 border-l-2 border-orange-100 pl-2">
                    {[
                      { sub: 'categories' as SettingsTab,    label: 'Danh mục sự cố' },
                      { sub: 'subcategories' as SettingsTab, label: 'Danh mục con' },
                      { sub: 'specialties' as SettingsTab,   label: 'Chuyên môn' },
                      { sub: 'departments' as SettingsTab,   label: 'Cơ quan phụ trách' },
                      { sub: 'routing' as SettingsTab,       label: 'Quy tắc định tuyến' },
                    ].map(s => {
                      const isSubActive = page === 'settings' && settingsTab === s.sub;
                      return (
                        <button key={s.sub}
                          onClick={() => {
                            setSettingsOpen(true);
                            navigate('settings', undefined, undefined, s.sub);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-all cursor-pointer ${
                            isSubActive
                              ? 'bg-orange-50 text-orange-600 font-bold'
                              : 'text-gray-500 hover:bg-gray-50 hover:text-gray-800 font-medium'
                          }`}>
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="px-3 py-3 border-t border-gray-100 bg-gray-50/50">
          <div className={`flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
            <div className="w-8 h-8 rounded-xl bg-orange-600 flex items-center justify-center flex-shrink-0 text-white font-bold text-xs">
              {userEmail ? userEmail.charAt(0).toUpperCase() : 'A'}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-gray-900 truncate">{userEmail || 'admin@cityfix.vn'}</p>
                <p className="text-[10px] font-semibold text-orange-600 ">Quản trị viên</p>
              </div>
            )}
            {!collapsed && (
              <button
                onClick={handleLogout}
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
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-[15px] font-bold text-slate-900 tracking-tight truncate">
              {adminTopTitle}
            </h1>
          </div>
          {/* <span className="px-2.5 py-1 rounded-lg bg-orange-50 text-orange-700 border border-orange-200 text-[12px] font-semibold hidden sm:inline-block">
            Quản trị viên
          </span> */}
          <NotificationBell onOpenTicket={(ticketId) => navigate('ticket-detail', ticketId)} />
          <div className="w-px h-4 bg-slate-200 hidden sm:block" />
          <p className="font-mono-cf text-[12px] text-slate-500">
            {formatVnDate(new Date())}
          </p>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-y-auto scrollbar-thin workspace-bg">
          {page === 'dashboard' && <Dashboard onOpenTicket={(id, tObj) => navigate('ticket-detail', id, tObj)} onViewAll={() => navigate('tickets')} />}
          {page === 'tickets' && <TicketList onOpenTicket={(id, tObj) => navigate('ticket-detail', id, tObj)} />}
          {page === 'other-tickets' && (
            <AdminOtherTickets
              onOpenTicket={(id, tObj) => navigate('ticket-detail', id, tObj)}
              onCreateRoutingForTicket={(prefill) => {
                setRoutingPrefill(prefill);
                setSettingsOpen(true);
                navigate('settings', undefined, undefined, 'routing');
              }}
              onGoCreateCategory={() => {
                setSettingsOpen(true);
                navigate('settings', undefined, undefined, 'categories');
              }}
              onCountChange={setOtherTicketsCount}
            />
          )}
          {page === 'ticket-detail' && (
            <TicketDetail
              key={selectedId || 'empty'}
              ticket={ticket}
              ticketId={selectedId || undefined}
              onBack={handleBackFromTicket}
            />
          )}
          {page === 'analytics' && <Analytics onOpenTicket={(id) => navigate('ticket-detail', id)} />}
          {page === 'users' && <UserManagement />}
          {page === 'steps' && <AdminSteps />}
          {page === 'workflows' && <AdminWorkflows />}
          {page === 'jurisdiction-zones' && <AdminJurisdictionZones />}
          {page === 'ai-prompts' && <AdminAiPrompts />}
          {page === 'settings' && (
            <Settings
              initialTab={settingsTab}
              onTabChange={(t) => navigate('settings', undefined, undefined, t)}
              routingPrefill={routingPrefill}
              onConsumeRoutingPrefill={() => setRoutingPrefill(null)}
            />
          )}
        </main>
      </div>
    </div>
  );
}


export default function App() {
  return (
    <ConfigProvider theme={cityFixTheme}>
      <AntdApp>
        <MainApp />
      </AntdApp>
    </ConfigProvider>
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────────
function GridIcon()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>; }
function TicketIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5v2M15 11v2M15 17v2M5 5h14a2 2 0 012 2v3a2 2 0 000 4v3a2 2 0 01-2 2H5a2 2 0 01-2-2v-3a2 2 0 000-4V7a2 2 0 012-2z"/></svg>; }
function RouteAlertIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>; }
function ReviewIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>; }
function WorkflowIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="3" width="6" height="6" rx="1.5"/><rect x="9" y="15" width="6" height="6" rx="1.5"/><path d="M6 9v2a2 2 0 002 2h8a2 2 0 002-2V9"/><path d="M12 13v2"/></svg>; }
function GisMapIcon()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>; }
function SparklesIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.9 5.8a2 2 0 001.3 1.3L21 12l-5.8 1.9a2 2 0 00-1.3 1.3L12 21l-1.9-5.8a2 2 0 00-1.3-1.3L3 12l5.8-1.9a2 2 0 001.3-1.3L12 3z"/></svg>; }
function ChartIcon()  { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>; }
function UsersIcon()  { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>; }
function GearIcon()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>; }
function SearchIcon() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>; }
function BellIcon()   { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0"/></svg>; }
function ChevLIcon()  { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function ChevRIcon()  { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>; }
function LogoutIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>; }
