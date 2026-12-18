import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  AppState,
  StyleSheet,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import LoginScreen, { AuthUser } from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import VerifyPhoneScreen from '../screens/VerifyPhoneScreen';
import ResetPasswordScreen from '../screens/ResetPasswordScreen';
import SplashScreen from '../screens/SplashScreen';
import NotificationScreen from '../screens/NotificationScreen';

// Resident Screens
import HomeScreen from '../screens/resident/HomeScreen';
import ProfileScreen from '../screens/resident/ProfileScreen';
import TicketDetailScreen from '../screens/resident/TicketDetailScreen';
import MyReportsScreen from '../screens/resident/MyReportsScreen';
import LocationScreen from '../screens/resident/LocationScreen';
import PhotoScreen from '../screens/resident/PhotoScreen';
import AIAnalysisScreen from '../screens/resident/AIAnalysisScreen';
import ReviewDraftScreen from '../screens/resident/ReviewDraftScreen';
import DuplicateScreen from '../screens/resident/DuplicateScreen';
import SuccessScreen from '../screens/resident/SuccessScreen';

// Staff Screens
import StaffHomeScreen from '../screens/staff/StaffHomeScreen';
import StaffTicketsScreen from '../screens/staff/StaffTicketsScreen';
import StaffTicketDetailScreen from '../screens/staff/StaffTicketDetailScreen';
import StaffProfileScreen from '../screens/staff/StaffProfileScreen';

import { ReportDraft } from '../types';
import {
  ReportedTicket,
  NotificationItem,
  getProfile,
  updateStaffLocation,
  decodeJwt,
  isTokenExpired,
  refreshAccessToken,
  setOnUnauthorizedHandler,
  setSuppressUnauthorized,
} from '../api';
import {
  connectMobileWebSocket,
  disconnectMobileWebSocket,
  subscribeMobileNotifications,
} from '../services/websocket';
import {
  syncTemporaryLocation,
  startTemporaryLocationWatcher,
  stopTemporaryLocationWatcher,
  resetTemporaryLocationState,
} from '../services/temporaryLocation';

const INITIAL_DRAFT: ReportDraft = {
  location: null,
  address: '',
  locationMethod: null,
  imageUrls: [],
  aiAnalysis: null,
  userCategoryId: null,
  userDescription: '',
};

export type TicketFilterKey = 'all' | 'processing' | 'received' | 'done' | 'cancelled';

export interface FilterRequestConfig {
  filter: TicketFilterKey;
  timestamp: number;
}

export default function AppNavigator() {
  const [initializing, setInitializing] = useState<boolean>(true);
  const [currentScreen, setCurrentScreen] = useState<string>('login');
  const [previousScreen, setPreviousScreen] = useState<string>('home');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<ReportedTicket | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [verificationPhone, setVerificationPhone] = useState('');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [draft, setDraft] = useState<ReportDraft>(INITIAL_DRAFT);
  const [duplicateTickets, setDuplicateTickets] = useState<any[]>([]);
  const [createdTicket, setCreatedTicket] = useState<any | null>(null);
  const [visitedTabs, setVisitedTabs] = useState<Record<string, boolean>>({ home: true });
  const [residentReportsFilter, setResidentReportsFilter] = useState<FilterRequestConfig>({
    filter: 'all',
    timestamp: Date.now(),
  });
  const [staffTicketsFilter, setStaffTicketsFilter] = useState<FilterRequestConfig>({
    filter: 'all',
    timestamp: Date.now(),
  });
  const lastLoginTimestampRef = React.useRef<number>(0);
  const isLoggingOutRef = React.useRef<boolean>(false);
  const userRef = React.useRef<AuthUser | null>(user);
  const [wsBanner, setWsBanner] = useState<NotificationItem | null>(null);
  const wsBannerTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Kết nối STOMP WebSocket real-time theo userId UUID của người dùng hiện tại
  useEffect(() => {
    if (!user?.userId) {
      disconnectMobileWebSocket();
      setWsBanner(null);
      return;
    }

    connectMobileWebSocket(user.userId);

    const unsubscribe = subscribeMobileNotifications((incoming) => {
      setWsBanner(incoming);
      if (wsBannerTimerRef.current) {
        clearTimeout(wsBannerTimerRef.current);
      }
      wsBannerTimerRef.current = setTimeout(() => {
        setWsBanner(null);
      }, 5000);
    });

    return () => {
      unsubscribe();
      if (wsBannerTimerRef.current) {
        clearTimeout(wsBannerTimerRef.current);
      }
    };
  }, [user?.userId]);

  // V46: Đồng bộ vị trí hoạt động gần nhất cho Đội (STAFF) lên PATCH /api/v1/staffs/location
  const syncStaffLocationIfApplicable = useCallback(async (role?: string) => {
    if (!String(role || '').toUpperCase().includes('STAFF')) return;
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      let pos: Location.LocationObject | null = null;
      try {
        pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
      } catch {
        pos = await Location.getLastKnownPositionAsync({
          maxAge: 5 * 60 * 1000,
        });
      }
      if (pos?.coords) {
        await updateStaffLocation(pos.coords.latitude, pos.coords.longitude);
      }
    } catch {
      // Không chặn luồng chính nếu GPS lỗi
    }
  }, []);

  // Tự động đồng bộ vị trí GPS tạm thời (PUT /api/v1/profile/temporary-location) để nhận cảnh báo SOS cùng phường / bán kính 1km
  useEffect(() => {
    if (!user?.userId) {
      resetTemporaryLocationState();
      return;
    }

    let cancelled = false;
    syncTemporaryLocation({ requestPermission: true, force: true }).then(() => {
      if (!cancelled && userRef.current && !isLoggingOutRef.current) {
        void startTemporaryLocationWatcher();
        void syncStaffLocationIfApplicable(userRef.current.role);
      }
    });

    return () => {
      cancelled = true;
      stopTemporaryLocationWatcher();
    };
  }, [user?.userId, syncStaffLocationIfApplicable]);

  const handleLogout = useCallback(async (showExpiredAlert = false) => {
    const shouldShowAlert = showExpiredAlert === true;

    // Tránh hiện thông báo hết hạn khi người dùng đang tự đăng xuất hoặc đã đăng xuất rồi
    if (shouldShowAlert && (isLoggingOutRef.current || !userRef.current)) {
      return;
    }

    // Nếu vừa mới đăng nhập trong vòng 5 giây, kiểm tra xem token hiện tại có thực sự hết hạn không
    if (shouldShowAlert && Date.now() - lastLoginTimestampRef.current < 5000) {
      const currentToken = await AsyncStorage.getItem('accessToken').catch(() => null);
      if (currentToken && !isTokenExpired(currentToken)) {
        return;
      }
    }

    isLoggingOutRef.current = true;
    disconnectMobileWebSocket();
    resetTemporaryLocationState();
    setWsBanner(null);
    setSuppressUnauthorized(4000);
    setOnUnauthorizedHandler(null);
    userRef.current = null;

    setUser(null);
    setDraft(INITIAL_DRAFT);
    setDuplicateTickets([]);
    setCreatedTicket(null);
    setVisitedTabs({ home: true });
    setCurrentScreen('login');

    try {
      await Promise.all([
        AsyncStorage.removeItem('accessToken'),
        AsyncStorage.removeItem('refreshToken'),
        AsyncStorage.removeItem('@cityfix_auth_user'),
      ]);
    } catch (e) {
      console.warn('Lỗi khi xóa token:', e);
    }

    if (shouldShowAlert) {
      Alert.alert(
        'Phiên đăng nhập hết hạn',
        'Phiên đăng nhập của bạn đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.'
      );
    }

    setTimeout(() => {
      isLoggingOutRef.current = false;
    }, 3000);
  }, []);

  // Tự động khôi phục phiên đăng nhập khi khởi động ứng dụng & làm mới token nếu hết hạn
  useEffect(() => {
    let isMounted = true;
    async function restoreSession() {
      try {
        const [token, refreshTok, savedUserStr] = await Promise.all([
          AsyncStorage.getItem('accessToken'),
          AsyncStorage.getItem('refreshToken'),
          AsyncStorage.getItem('@cityfix_auth_user'),
        ]);

        if (isMounted && savedUserStr && (token || refreshTok)) {
          let activeToken = token;
          if (!activeToken || isTokenExpired(activeToken)) {
            if (refreshTok) {
              const refreshed = await refreshAccessToken(refreshTok);
              activeToken = refreshed?.accessToken || null;
            } else {
              activeToken = null;
            }
          }

          if (!activeToken || isTokenExpired(activeToken)) {
            await Promise.all([
              AsyncStorage.removeItem('accessToken'),
              AsyncStorage.removeItem('refreshToken'),
              AsyncStorage.removeItem('@cityfix_auth_user'),
            ]);
            setUser(null);
            setCurrentScreen('login');
          } else {
            const parsedUser = JSON.parse(savedUserStr);
            setUser(parsedUser);
            setCurrentScreen('splash');
          }
        }
      } catch (err) {
        console.warn('Lỗi kiểm tra phiên đăng nhập:', err);
      } finally {
        if (isMounted) {
          setInitializing(false);
        }
      }
    }
    restoreSession();
    return () => {
      isMounted = false;
    };
  }, []);

  // Lắng nghe sự kiện hết hạn token từ mọi API và khi mở lại app từ nền
  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      if (userRef.current && !isLoggingOutRef.current) {
        handleLogout(true);
      }
    });

    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        stopTemporaryLocationWatcher();
        return;
      }

      if (nextState === 'active' && userRef.current && !isLoggingOutRef.current) {
        const token = await AsyncStorage.getItem('accessToken');
        if (!userRef.current || isLoggingOutRef.current) return;
        if (!token || isTokenExpired(token)) {
          const refreshed = await refreshAccessToken();
          if (!refreshed?.accessToken && userRef.current && !isLoggingOutRef.current) {
            handleLogout(true);
            return;
          }
        }
        // Đồng bộ lại vị trí GPS tạm thời khi quay lại app (client tự bỏ qua nếu < 100m và < 5 phút)
        syncTemporaryLocation({ requestPermission: false, force: false }).then(() => {
          if (userRef.current && !isLoggingOutRef.current) {
            void startTemporaryLocationWatcher();
            void syncStaffLocationIfApplicable(userRef.current.role);
          }
        });
      }
    });

    return () => {
      setOnUnauthorizedHandler(null);
      sub.remove();
    };
  }, [user, handleLogout]);

  const handleLoginSuccess = async (authUser: AuthUser, token: string) => {
    isLoggingOutRef.current = false;
    setSuppressUnauthorized(0);
    lastLoginTimestampRef.current = Date.now();
    userRef.current = authUser;
    setUser(authUser);
    try {
      await Promise.all([
        AsyncStorage.setItem('accessToken', token),
        AsyncStorage.setItem('@cityfix_auth_user', JSON.stringify(authUser)),
      ]);
    } catch (e) {
      console.warn('Lỗi lưu thông tin user:', e);
    }
    setVisitedTabs({ home: true });
    setCurrentScreen('splash');
  };

  const handleUpdateUser = (updatedUser: AuthUser) => {
    setUser(updatedUser);
    AsyncStorage.setItem('@cityfix_auth_user', JSON.stringify(updatedUser)).catch(() => {});
  };

  const handleOpenTicket = (ticketId: string, ticketObj?: ReportedTicket) => {
    setPreviousScreen(currentScreen === 'success' || currentScreen === 'success-upvote' ? 'home' : currentScreen);
    setSelectedTicketId(ticketId);
    setSelectedTicket(ticketObj || null);
    setCurrentScreen('ticket-detail');
  };

  const resetReport = () => {
    setDraft(INITIAL_DRAFT);
    setDuplicateTickets([]);
    setCreatedTicket(null);
    setCurrentScreen('home');
  };

  const handleNavigate = (
    screen: string,
    params?: { filter?: TicketFilterKey; [key: string]: any }
  ) => {
    if (['home', 'my-reports', 'profile', 'staff-tickets'].includes(screen)) {
      setVisitedTabs((prev) => ({ ...prev, [screen]: true }));
    }
    if (params?.filter) {
      if (screen === 'my-reports') {
        setResidentReportsFilter({ filter: params.filter, timestamp: Date.now() });
      } else if (screen === 'staff-tickets') {
        setStaffTicketsFilter({ filter: params.filter, timestamp: Date.now() });
      }
    }
    setCurrentScreen(screen);
  };

  // Màn hình khởi động nhanh khi kiểm tra phiên đăng nhập
  if (initializing) {
    return (
      <View style={{ flex: 1, backgroundColor: '#f8fafc', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color="#f97316" />
      </View>
    );
  }

  if (currentScreen === 'register') {
    return (
      <RegisterScreen
        navigate={handleNavigate}
        goBack={() => setCurrentScreen('login')}
        onRegistered={(phone, email) => {
          setVerificationPhone(phone);
          setVerificationEmail(email || '');
          setCurrentScreen('verify-phone');
        }}
      />
    );
  }

  if (currentScreen === 'verify-phone' || currentScreen === 'verify-email') {
    return (
      <VerifyPhoneScreen
        phoneNumber={verificationPhone}
        email={verificationEmail}
        goBack={() => setCurrentScreen('register')}
        onVerified={async (tokenData) => {
          if (tokenData?.accessToken) {
            try {
              await AsyncStorage.setItem('accessToken', tokenData.accessToken);
              const profile = await getProfile(tokenData.accessToken).catch(() => null);
              const decoded = decodeJwt(tokenData.accessToken);
              const authUser: AuthUser = {
                userId: profile?.userId || decoded?.userId || decoded?.sub || verificationEmail || verificationPhone,
                fullName: profile?.fullName?.trim() || 'Người dân',
                phone: profile?.phoneNumber?.trim() || verificationPhone,
                email: profile?.email?.trim() || verificationEmail,
                ward: profile?.ward?.trim() || '',
                address: profile?.address?.trim() || '',
                province: profile?.province?.trim() || '',
                role: 'CITIZEN',
              };
              await handleLoginSuccess(authUser, tokenData.accessToken);
              return;
            } catch {
              // fallback to login screen
            }
          }
          setCurrentScreen('login');
        }}
      />
    );
  }

  if (currentScreen === 'reset-password') {
    return (
      <ResetPasswordScreen
        goBack={() => setCurrentScreen('login')}
        onSuccess={() => setCurrentScreen('login')}
      />
    );
  }

  if (currentScreen === 'login' || !user) {
    return (
      <LoginScreen
        navigate={handleNavigate}
        onLogin={handleLoginSuccess}
      />
    );
  }

  const renderAuthenticatedContent = () => {
  if (currentScreen === 'splash') {
    return (
      <SplashScreen
        user={user}
        onFinish={() => setCurrentScreen('home')}
      />
    );
  }

  if (currentScreen === 'notifications') {
    return (
      <NotificationScreen
        navigate={handleNavigate}
        goBack={() => setCurrentScreen('home')}
        openTicket={handleOpenTicket}
      />
    );
  }

  const isStaff = (user.role || '').toUpperCase() === 'STAFF';

  // ==============================================================
  // STAFF FLOW (Tách biệt hoàn toàn khỏi Resident, không có đánh giá)
  // ==============================================================
  if (isStaff) {
    if (currentScreen === 'ticket-detail') {
      return (
        <StaffTicketDetailScreen
          ticketId={selectedTicketId}
          ticketData={selectedTicket}
          authUser={user}
          goBack={() => setCurrentScreen(previousScreen)}
          navigate={handleNavigate}
        />
      );
    }

    const isStaffTab = ['home', 'my-reports', 'staff-tickets', 'profile'].includes(currentScreen);
    if (isStaffTab) {
      return (
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, display: currentScreen === 'home' ? 'flex' : 'none' }}>
            <StaffHomeScreen
              navigate={handleNavigate}
              authUser={user}
              openTicket={handleOpenTicket}
              isActive={currentScreen === 'home'}
            />
          </View>

          {(visitedTabs['my-reports'] || visitedTabs['staff-tickets'] || currentScreen === 'my-reports' || currentScreen === 'staff-tickets') && (
            <View style={{ flex: 1, display: (currentScreen === 'my-reports' || currentScreen === 'staff-tickets') ? 'flex' : 'none' }}>
              <StaffTicketsScreen
                navigate={handleNavigate}
                authUser={user}
                openTicket={handleOpenTicket}
                filterRequest={staffTicketsFilter}
              />
            </View>
          )}

          {(visitedTabs['profile'] || currentScreen === 'profile') && (
            <View style={{ flex: 1, display: currentScreen === 'profile' ? 'flex' : 'none' }}>
              <StaffProfileScreen
                navigate={handleNavigate}
                authUser={user}
                onLogout={() => handleLogout(false)}
                onUpdateUser={handleUpdateUser}
                openTicket={handleOpenTicket}
              />
            </View>
          )}
        </View>
      );
    }

    return (
      <StaffHomeScreen
        navigate={handleNavigate}
        authUser={user}
        openTicket={handleOpenTicket}
      />
    );
  }

  // ==============================================================
  // RESIDENT FLOW (Dành riêng cho Người dân)
  // ==============================================================
  if (currentScreen === 'location') {
    return (
      <LocationScreen
        navigate={handleNavigate}
        goBack={() => setCurrentScreen('home')}
        draft={draft}
        setDraft={setDraft}
      />
    );
  }

  if (currentScreen === 'photo') {
    return (
      <PhotoScreen
        navigate={handleNavigate}
        goBack={() => setCurrentScreen('location')}
        draft={draft}
        setDraft={setDraft}
      />
    );
  }

  if (currentScreen === 'ai-analysis') {
    return (
      <AIAnalysisScreen
        navigate={handleNavigate}
        goBack={() => setCurrentScreen('photo')}
        draft={draft}
        setDraft={setDraft}
      />
    );
  }

  if (currentScreen === 'review-draft') {
    return (
      <ReviewDraftScreen
        navigate={handleNavigate}
        goBack={() => setCurrentScreen('ai-analysis')}
        draft={draft}
        setDraft={setDraft}
        authUser={user}
        onDuplicatesFound={(dupes) => {
          setDuplicateTickets(dupes);
          setCurrentScreen('duplicate');
        }}
        onTicketCreated={(ticket) => {
          setCreatedTicket(ticket);
          setCurrentScreen('success');
        }}
      />
    );
  }

  if (currentScreen === 'duplicate') {
    return (
      <DuplicateScreen
        navigate={handleNavigate}
        goBack={() => setCurrentScreen('review-draft')}
        draft={draft}
        duplicateTickets={duplicateTickets}
        resetReport={resetReport}
        onUpvoteSuccess={(ticket) => {
          setCreatedTicket(ticket);
          setCurrentScreen('success-upvote');
        }}
        onTicketCreated={(ticket) => {
          setCreatedTicket(ticket);
          setCurrentScreen('success');
        }}
      />
    );
  }

  if (currentScreen === 'success' || currentScreen === 'success-upvote') {
    return (
      <SuccessScreen
        ticket={createdTicket}
        draft={draft}
        resetReport={resetReport}
        isUpvote={currentScreen === 'success-upvote'}
        onViewDetail={(tId, tObj) => {
          setDraft(INITIAL_DRAFT);
          setDuplicateTickets([]);
          setCreatedTicket(null);
          setPreviousScreen('home');
          setSelectedTicketId(tId);
          setSelectedTicket(tObj || null);
          setCurrentScreen('ticket-detail');
        }}
      />
    );
  }

  if (currentScreen === 'ticket-detail') {
    return (
      <TicketDetailScreen
        ticketId={selectedTicketId}
        ticketData={selectedTicket}
        authUser={user}
        goBack={() => setCurrentScreen(previousScreen)}
        navigate={handleNavigate}
        onTicketCancelled={(updated) => {
          setSelectedTicket(updated);
        }}
      />
    );
  }

  // Resident main tabs (Home, MyReports, Profile) giữ trạng thái mượt mà 0ms
  const isResidentTab = ['home', 'my-reports', 'profile'].includes(currentScreen);
  if (isResidentTab) {
    return (
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1, display: currentScreen === 'home' ? 'flex' : 'none' }}>
          <HomeScreen
            navigate={handleNavigate}
            authUser={user}
            openTicket={handleOpenTicket}
            isActive={currentScreen === 'home'}
          />
        </View>

        {(visitedTabs['my-reports'] || currentScreen === 'my-reports') && (
          <View style={{ flex: 1, display: currentScreen === 'my-reports' ? 'flex' : 'none' }}>
            <MyReportsScreen
              navigate={handleNavigate}
              authUser={user}
              openTicket={handleOpenTicket}
              filterRequest={residentReportsFilter}
            />
          </View>
        )}

        {(visitedTabs['profile'] || currentScreen === 'profile') && (
          <View style={{ flex: 1, display: currentScreen === 'profile' ? 'flex' : 'none' }}>
            <ProfileScreen
              navigate={handleNavigate}
              authUser={user}
              onLogout={() => handleLogout(false)}
              onUpdateUser={handleUpdateUser}
              openTicket={handleOpenTicket}
            />
          </View>
        )}
      </View>
    );
  }

  return (
    <HomeScreen
      navigate={handleNavigate}
      authUser={user}
      openTicket={handleOpenTicket}
    />
  );
  };

  return (
    <View style={{ flex: 1 }}>
      {renderAuthenticatedContent()}

      {/* Real-time STOMP WebSocket In-App Notification Banner */}
      {wsBanner ? (
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => {
            const targetId = wsBanner.ticketId;
            setWsBanner(null);
            if (targetId) {
              handleOpenTicket(targetId);
            } else {
              handleNavigate('notifications');
            }
          }}
          style={navStyles.wsBanner}
        >
          <View style={navStyles.wsBannerIcon}>
            <Ionicons name="notifications" size={18} color="#ea580c" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={navStyles.wsBannerTitle} numberOfLines={1}>
              {wsBanner.title || 'Thông báo mới'}
            </Text>
            <Text style={navStyles.wsBannerContent} numberOfLines={2}>
              {wsBanner.content || 'Bạn có cập nhật mới từ CityFix.'}
            </Text>
          </View>
          <TouchableOpacity
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => setWsBanner(null)}
          >
            <Ionicons name="close" size={18} color="#64748b" />
          </TouchableOpacity>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const navStyles = StyleSheet.create({
  wsBanner: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 12 : 16,
    left: 14,
    right: 14,
    zIndex: 9999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 10,
  },
  wsBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#fff7ed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  wsBannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  wsBannerContent: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
    lineHeight: 16,
  },
});
