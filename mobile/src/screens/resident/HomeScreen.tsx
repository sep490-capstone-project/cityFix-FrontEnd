import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  StatusBar,
  Dimensions,
  Platform,
  Alert,
  Animated,
  Easing,
  RefreshControl,
} from 'react-native';
import { Ionicons, Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import MapView, { Marker } from 'react-native-maps';
import { AuthUser } from '../LoginScreen';
import {
  getMyReportedTickets,
  getLifeThreateningTickets,
  getInProgressTickets,
  getTopUpvotedTickets,
  getMyUpvotedTickets,
  upvoteTicket,
  ReportedTicket,
  mapBackendStatus,
  getUnreadNotificationCount,
  getMediaThumbnailUrl,
  parseBackendDate,
  formatVietnamDate,
  getVietnamDateParts,
  TemporaryLocationData,
} from '../../api';
import ResidentChatModal from './ResidentChatModal';
import SOSTicketDetailModal from './SOSTicketDetailModal';
import { subscribeMobileNotifications } from '../../services/websocket';
import {
  syncTemporaryLocation,
  subscribeTemporaryLocation,
  getLastTemporaryLocation,
} from '../../services/temporaryLocation';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface Props {
  navigate: (screen: string, params?: any) => void;
  authUser: AuthUser | null;
  openTicket?: (id: string, ticketObj?: any) => void;
  isActive?: boolean;
}

const QUICK_CATS = [
  {
    label: 'Ổ gà',
    sub: 'Hư hỏng mặt đường',
    icon: 'road-variant' as const,
  },
  {
    label: 'Đèn đường',
    sub: 'Mất điện, chập chờn',
    icon: 'lightbulb-outline' as const,
  },
  {
    label: 'Cây đổ',
    sub: 'Gãy cành, chắn lối',
    icon: 'tree' as const,
  },
  {
    label: 'Ngập úng',
    sub: 'Tắc cống, ngập nước',
    icon: 'water-outline' as const,
  },
  {
    label: 'Vỉa hè',
    sub: 'Sụt lún, lấn chiếm',
    icon: 'walk' as const,
  },
  {
    label: 'Khác',
    sub: 'Sự cố hạ tầng khác',
    icon: 'dots-horizontal-circle-outline' as const,
  },
];

function formatSeverity(sev?: string): string {
  const upper = (sev || '').toUpperCase();
  if (upper === 'CRITICAL' || upper === 'URGENT') return 'KHẨN CẤP';
  if (upper === 'HIGH' || upper === 'CAO') return 'CAO';
  if (upper === 'MEDIUM' || upper === 'NORMAL' || upper === 'TRUNG BÌNH') return 'TRUNG BÌNH';
  if (upper === 'LOW' || upper === 'THẤP') return 'THẤP';
  return upper || 'TRUNG BÌNH';
}

function getSeverityBadgeColors(sev?: string): { bg: string; border: string; text: string } {
  const upper = (sev || '').toUpperCase();
  if (upper === 'CRITICAL' || upper === 'URGENT') {
    return { bg: '#fef2f2', border: '#fecaca', text: '#b91c1c' };
  }
  if (upper === 'HIGH' || upper === 'CAO') {
    return { bg: '#fff7ed', border: '#fed7aa', text: '#c2410c' };
  }
  if (upper === 'MEDIUM' || upper === 'NORMAL' || upper === 'TRUNG BÌNH') {
    return { bg: '#fffbeb', border: '#fde68a', text: '#b45309' };
  }
  return { bg: '#f1f5f9', border: '#e2e8f0', text: '#475569' };
}

function SectionLabel({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleRow}>
        <View style={styles.orangeIndicator} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {action ? (
        <TouchableOpacity onPress={onAction} style={styles.actionBtn} activeOpacity={0.75}>
          <Text style={styles.actionBtnText}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function getGreeting() {
  const h = Number(getVietnamDateParts(new Date()).hours);
  if (h < 12) return 'Chào buổi sáng';
  if (h < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

function formatLocation(ward?: string, province?: string): string {
  let w = (ward || '').trim();
  let p = (province || '').trim();

  // Bỏ chữ "Phường" / "Phuong" / "P." / "Xã" theo yêu cầu người dùng
  if (w) {
    w = w.replace(/^(phường|phuong|p\.|xã|xa|thị trấn|thi tran)\s*/i, '').trim();
    const lowerW = w.toLowerCase();
    if (lowerW === 'ben nghe' || lowerW === 'bến nghé') {
      w = 'Bến Nghé';
    }
  }

  // Chuẩn hóa Tỉnh / TP (bắt được cả 'Ho Chi Min.' từ API cũ)
  const lowerP = p.toLowerCase();
  if (
    lowerP.includes('ho chi min') ||
    lowerP.includes('ho chi minh') ||
    lowerP.includes('hồ chí minh') ||
    lowerP === 'hcm' ||
    lowerP === 'tp hcm' ||
    lowerP === 'tp. hcm'
  ) {
    p = 'TP. Hồ Chí Minh';
  } else if (lowerP.includes('ha noi') || lowerP === 'hà nội') {
    p = 'Hà Nội';
  } else if (lowerP.includes('da nang') || lowerP === 'đà nẵng') {
    p = 'Đà Nẵng';
  } else if (lowerP.includes('can tho') || lowerP === 'cần thơ') {
    p = 'Cần Thơ';
  } else if (lowerP.includes('hai phong') || lowerP === 'hải phòng') {
    p = 'Hải Phòng';
  }

  if (w && p) {
    return `${w}, ${p}`;
  }
  if (w) return w;
  if (p) return p;
  return 'Bến Nghé, TP. Hồ Chí Minh';
}

function formatRelativeTime(isoString?: string | null): string {
  if (!isoString) return 'Vừa xong';
  const time = parseBackendDate(isoString).getTime();
  if (isNaN(time)) return 'Vừa xong';
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} ngày`;
}

function getInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'CD';
  return clean
    .split(/\s+/)
    .map((w) => w[0])
    .slice(-2)
    .join('')
    .toUpperCase();
}

export default function HomeScreen({ navigate, authUser, openTicket, isActive = true }: Props) {
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [mapRenderKey, setMapRenderKey] = useState(0);
  const prevActiveRef = useRef<boolean>(isActive);
  const [lifeThreateningTickets, setLifeThreateningTickets] = useState<ReportedTicket[]>([]);
  const [inProgressTickets, setInProgressTickets] = useState<ReportedTicket[]>([]);
  const [topUpvotedTickets, setTopUpvotedTickets] = useState<ReportedTicket[]>([]);
  const [upvotedTickets, setUpvotedTickets] = useState<ReportedTicket[]>([]);
  const [upvotedIds, setUpvotedIds] = useState<Record<string, boolean>>({});
  const [upvotingId, setUpvotingId] = useState<string | null>(null);
  const [mapFilter, setMapFilter] = useState<'all' | 'sos' | 'in_progress'>('all');
  const [selectedMapPin, setSelectedMapPin] = useState<{
    ticket: ReportedTicket;
    isSos: boolean;
  } | null>(null);
  const [selectedSosTicket, setSelectedSosTicket] = useState<ReportedTicket | null>(null);
  const [selectedDetailIsSos, setSelectedDetailIsSos] = useState<boolean>(true);
  const [sosDetailVisible, setSosDetailVisible] = useState<boolean>(false);
  const [allMyTickets, setAllMyTickets] = useState<ReportedTicket[]>([]);
  const [realTickets, setRealTickets] = useState<ReportedTicket[]>([]);
  const [totalMyReports, setTotalMyReports] = useState<number>(0);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [refreshing, setRefreshing] = useState(false);
  const [chatModalVisible, setChatModalVisible] = useState(false);
  const [tempLocation, setTempLocation] = useState<TemporaryLocationData | null>(() =>
    getLastTemporaryLocation()
  );

  // Animations
  const pinPulseAnim = useRef(new Animated.Value(1)).current;
  const heroScaleAnim = useRef(new Animated.Value(1)).current;
  const progressBarAnim = useRef(new Animated.Value(0)).current;
  const entranceAnim = useRef(new Animated.Value(0)).current;

  const loadHomeData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      if (isRefresh) {
        // Cập nhật vị trí GPS tạm thời trước khi tải lại SOS cùng phường / bán kính 1km
        const syncedLoc = await syncTemporaryLocation({
          requestPermission: false,
          force: false,
        });
        if (syncedLoc) {
          setTempLocation(syncedLoc);
        }
      }

      const [ticketsRes, unread, sosRes, inProgRes, topUpvotedRes, upvotedRes] = await Promise.allSettled([
        getMyReportedTickets(null, 0, 100),
        getUnreadNotificationCount(),
        getLifeThreateningTickets(null, 0, 20),
        getInProgressTickets(null, 0, 50),
        getTopUpvotedTickets(null),
        getMyUpvotedTickets(null, 0, 30),
      ]);

      if (
        ticketsRes.status === 'fulfilled' &&
        ticketsRes.value &&
        Array.isArray(ticketsRes.value.content)
      ) {
        setAllMyTickets(ticketsRes.value.content);
        setRealTickets(ticketsRes.value.content.slice(0, 3));
        setTotalMyReports(
          ticketsRes.value.totalElements ?? ticketsRes.value.content.length
        );
      }

      if (unread.status === 'fulfilled') {
        setUnreadCount(unread.value);
      }

      if (
        sosRes.status === 'fulfilled' &&
        sosRes.value &&
        Array.isArray(sosRes.value.content)
      ) {
        const activeSosList = sosRes.value.content.filter((t) => {
          const st = (t.status || '').toUpperCase();
          const isExplicitSos =
            t.isLifeThreatening === true || (t as any).lifeThreatening === true;
          return (
            isExplicitSos &&
            st !== 'INITIATED' &&
            st !== 'COMPLETED' &&
            st !== 'CANCELLED' &&
            st !== 'REJECTED'
          );
        });
        console.log('🚨 ACTIVE SOS TICKETS FOUND:', activeSosList.length);
        setLifeThreateningTickets(activeSosList);
        if (activeSosList.length > 0) {
          setAlertDismissed(false);
        }
      }

      if (
        inProgRes.status === 'fulfilled' &&
        inProgRes.value &&
        Array.isArray(inProgRes.value.content)
      ) {
        console.log('🛠️ IN-PROGRESS TICKETS FOUND:', inProgRes.value.content.length);
        setInProgressTickets(inProgRes.value.content);
      }

      if (
        topUpvotedRes.status === 'fulfilled' &&
        Array.isArray(topUpvotedRes.value)
      ) {
        console.log('🔥 TOP UPVOTED TICKETS FOUND:', topUpvotedRes.value.length);
        setTopUpvotedTickets(topUpvotedRes.value);
      }

      if (
        upvotedRes.status === 'fulfilled' &&
        upvotedRes.value &&
        Array.isArray(upvotedRes.value.content)
      ) {
        setUpvotedTickets(upvotedRes.value.content);
        const idMap: Record<string, boolean> = {};
        upvotedRes.value.content.forEach((t) => {
          const tid = t.id || (t as any).ticketId;
          if (tid) idMap[tid] = true;
        });
        setUpvotedIds((prev) => ({ ...prev, ...idMap }));
      }
    } catch (e: any) {
      console.log('HomeScreen data load note:', e?.message);
    } finally {
      if (isRefresh) setRefreshing(false);
    }
  }, []);

  const openCommunityTicketDetail = useCallback((ticket: ReportedTicket, isSos: boolean) => {
    setSelectedSosTicket(ticket);
    setSelectedDetailIsSos(isSos);
    setSosDetailVisible(true);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeMobileNotifications((incoming) => {
      if (!incoming.read) {
        setUnreadCount((prev) => prev + 1);
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadHomeData(false);
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [loadHomeData]);

  // Lắng nghe cập nhật vị trí GPS tạm thời để làm mới danh sách cảnh báo SOS kịp thời
  useEffect(() => {
    let sosTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeTemporaryLocation((loc) => {
      setTempLocation(loc);
      if (loc.updated) {
        if (sosTimer) clearTimeout(sosTimer);
        sosTimer = setTimeout(() => {
          loadHomeData(false);
        }, 400);
      }
    });
    return () => {
      if (sosTimer) clearTimeout(sosTimer);
      unsubscribe();
    };
  }, [loadHomeData]);

  const handleUpvoteCommunityTicket = useCallback(
    async (ticketId: string) => {
      if (!ticketId || upvotedIds[ticketId] || upvotingId === ticketId) return;
      setUpvotingId(ticketId);
      try {
        await upvoteTicket(ticketId);
        setUpvotedIds((prev) => ({ ...prev, [ticketId]: true }));
        setTopUpvotedTickets((prev) =>
          prev.map((t) =>
            t.id === ticketId
              ? { ...t, upvoteCount: (t.upvoteCount ?? 0) + 1 }
              : t
          )
        );
        Alert.alert(
          'Đã theo dõi sự cố',
          'Bạn sẽ nhận được cập nhật tiến độ và giúp sự cố sớm được ưu tiên xử lý.'
        );
      } catch (err: any) {
        const msg = err?.message || '';
        if (msg.toLowerCase().includes('đã') || msg.toLowerCase().includes('already')) {
          setUpvotedIds((prev) => ({ ...prev, [ticketId]: true }));
        }
        Alert.alert('Thông báo', msg || 'Không thể theo dõi sự cố này.');
      } finally {
        setUpvotingId(null);
      }
    },
    [upvotedIds, upvotingId]
  );

  // 1. Hợp nhất danh sách vé trên Bản đồ giám sát khu vực (SOS + IN_PROGRESS)
  const allMapPins = useMemo(() => {
    const sosSet = new Set<string>();
    const items: Array<{ ticket: ReportedTicket; isSos: boolean; lat: number; lng: number }> = [];

    lifeThreateningTickets.forEach((t) => {
      if (t.id) sosSet.add(t.id);
      if (
        typeof t.latitude === 'number' &&
        typeof t.longitude === 'number' &&
        t.latitude !== 0 &&
        t.longitude !== 0
      ) {
        items.push({ ticket: t, isSos: true, lat: t.latitude, lng: t.longitude });
      }
    });

    inProgressTickets.forEach((t) => {
      if (t.id && sosSet.has(t.id)) return;
      const isSosFlag =
        t.isLifeThreatening === true || (t as any).lifeThreatening === true;
      if (
        typeof t.latitude === 'number' &&
        typeof t.longitude === 'number' &&
        t.latitude !== 0 &&
        t.longitude !== 0
      ) {
        items.push({ ticket: t, isSos: isSosFlag, lat: t.latitude, lng: t.longitude });
      }
    });

    return items;
  }, [lifeThreateningTickets, inProgressTickets]);

  const filteredMapPins = useMemo(() => {
    if (mapFilter === 'sos') return allMapPins.filter((p) => p.isSos);
    if (mapFilter === 'in_progress') return allMapPins.filter((p) => !p.isSos);
    return allMapPins;
  }, [allMapPins, mapFilter]);

  const sosPinCount = useMemo(
    () => allMapPins.filter((p) => p.isSos).length,
    [allMapPins]
  );
  const inProgressPinCount = useMemo(
    () => allMapPins.filter((p) => !p.isSos).length,
    [allMapPins]
  );

  const initialMapRegion = useMemo(() => {
    const first = filteredMapPins[0] || allMapPins[0];
    if (first) {
      return {
        latitude: first.lat,
        longitude: first.lng,
        latitudeDelta: 0.035,
        longitudeDelta: 0.035,
      };
    }
    return {
      latitude: 10.7769,
      longitude: 106.7009,
      latitudeDelta: 0.045,
      longitudeDelta: 0.045,
    };
  }, [filteredMapPins, allMapPins]);

  // 2. Danh sách Sự cố đang được quan tâm (Từ API GET /api/v1/tickets/top-upvoted)
  const communityTrendingList = useMemo(() => {
    const sosIds = new Set(lifeThreateningTickets.map((t) => t.id));
    return topUpvotedTickets.map((t) => {
      const isClosed = ['COMPLETED', 'CANCELLED', 'REJECTED'].includes(
        (t.status || '').toUpperCase()
      );
      return {
        ticket: t,
        isSos:
          !isClosed &&
          (sosIds.has(t.id) ||
            t.isLifeThreatening === true ||
            (t as any).lifeThreatening === true),
      };
    });
  }, [topUpvotedTickets, lifeThreateningTickets]);

  // 3. Dòng thời gian Hoạt động Cộng đồng (tổng hợp từ in-progress, life-threatening, my-upvoted)
  const communityFeedList = useMemo(() => {
    const feed: Array<{
      id: string;
      user: string;
      avatar: string;
      action: string;
      loc: string;
      time: string;
      timestamp: number;
      type: 'sos' | 'progress' | 'report' | 'upvote';
      ticket: ReportedTicket;
      isSos: boolean;
    }> = [];

    const sosIds = new Set(lifeThreateningTickets.map((t) => t.id));

    // A. Sự cố SOS khẩn cấp cùng Phường
    lifeThreateningTickets.forEach((t) => {
      const cat =
        t.categories?.[0]?.categoryName ||
        t.subCategories?.[0]?.name ||
        'Sự cố khẩn cấp';
      const reporter = t.isAnonymous
        ? 'Cư dân ẩn danh'
        : t.creatorFullName || 'Cư dân cùng Phường';
      const ts = parseBackendDate(t.createdAt).getTime();
      feed.push({
        id: `sos-${t.id}`,
        user: reporter,
        avatar: t.isAnonymous ? 'SOS' : getInitials(reporter),
        action: `cảnh báo khẩn cấp (SOS): ${cat.toLowerCase()}`,
        loc: t.address || 'Cùng khu vực Phường',
        time: formatRelativeTime(t.createdAt),
        timestamp: ts + 1000,
        type: 'sos',
        ticket: t,
        isSos: true,
      });
    });

    // B. Sự cố Đang xử lý (IN_PROGRESS) của cộng đồng
    inProgressTickets.forEach((t) => {
      const cat =
        t.categories?.[0]?.categoryName ||
        t.subCategories?.[0]?.name ||
        'hạ tầng đô thị';
      const isSos = sosIds.has(t.id) || Boolean(t.isLifeThreatening);
      const createdTs = parseBackendDate(t.createdAt).getTime();

      // Hoạt động 1: Đơn vị / Cán bộ đang triển khai xử lý tại hiện trường
      const activeStep = t.steps?.find(
        (s) => s.status === 'IN_PROGRESS' || s.status === 'RESOLVED'
      );
      if (activeStep || t.departmentName || t.assigneeName) {
        const handlerName =
          activeStep?.assigneeName ||
          t.departmentName ||
          t.assigneeName ||
          'Đội xử lý đô thị';
        const stepTime = activeStep?.startedAt || activeStep?.completedAt || t.createdAt;
        const stepTs = stepTime ? parseBackendDate(stepTime).getTime() : createdTs;
        feed.push({
          id: `prog-${t.id}`,
          user: handlerName,
          avatar: getInitials(handlerName),
          action: activeStep?.stepName
            ? `đang thực hiện "${activeStep.stepName}" (${cat.toLowerCase()})`
            : `đang triển khai khắc phục ${cat.toLowerCase()}`,
          loc: t.address || 'Hiện trường khu vực',
          time: formatRelativeTime(stepTime),
          timestamp: stepTs + 500,
          type: 'progress',
          ticket: t,
          isSos,
        });
      }

      // Hoạt động 2: Cư dân gửi báo cáo sự cố
      if (!sosIds.has(t.id)) {
        const reporter = t.isAnonymous
          ? 'Cư dân ẩn danh'
          : t.creatorFullName || 'Cư dân CityFix';
        feed.push({
          id: `rep-${t.id}`,
          user: reporter,
          avatar: t.isAnonymous ? 'CĐ' : getInitials(reporter),
          action: `đã báo cáo ${cat.toLowerCase()}`,
          loc: t.address || 'Khu vực đô thị',
          time: formatRelativeTime(t.createdAt),
          timestamp: createdTs,
          type: 'report',
          ticket: t,
          isSos,
        });
      }
    });

    // C. Sự cố người dùng đang theo dõi (GET /api/v1/tickets/my-upvoted)
    upvotedTickets.forEach((t) => {
      const cat =
        t.categories?.[0]?.categoryName ||
        t.subCategories?.[0]?.name ||
        'sự cố đô thị';
      const ts = parseBackendDate(t.createdAt).getTime();
      feed.push({
        id: `upv-${t.id}`,
        user: 'Bạn',
        avatar: getInitials(authUser?.fullName || 'Bạn'),
        action: `đang theo dõi sự cố ${cat.toLowerCase()}`,
        loc: t.address || 'Khu vực lân cận',
        time: formatRelativeTime(t.createdAt),
        timestamp: ts,
        type: 'upvote',
        ticket: t,
        isSos: sosIds.has(t.id) || Boolean(t.isLifeThreatening),
      });
    });

    return feed.sort((a, b) => b.timestamp - a.timestamp).slice(0, 6);
  }, [lifeThreateningTickets, inProgressTickets, upvotedTickets, authUser?.fullName]);

  useEffect(() => {
    loadHomeData(false);

    // Entrance & Fluid Progress Bar animation
    Animated.parallel([
      Animated.timing(entranceAnim, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(progressBarAnim, {
        toValue: 1,
        duration: 950,
        delay: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]).start();

    // Map Radar Pin Pulse Loop
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pinPulseAnim, {
          toValue: 1.45,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pinPulseAnim, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    pulseLoop.start();

    return () => pulseLoop.stop();
  }, [loadHomeData]);

  // Khi quay lại tab Trang chủ từ tab Báo cáo hoặc Tài khoản: remount MapView để không bị mất ghim do display: 'none'
  useEffect(() => {
    if (isActive && !prevActiveRef.current) {
      setMapRenderKey((k) => k + 1);
      loadHomeData(false);
    }
    prevActiveRef.current = isActive;
  }, [isActive, loadHomeData]);

  const initials = (authUser?.fullName?.trim() || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(-2)
    .join('')
    .toUpperCase();

  const totalCount = totalMyReports || allMyTickets.length;
  const receivedCount = allMyTickets.filter(
    (t) => mapBackendStatus(t.status).statusKey === 'received'
  ).length;
  const processingCount = allMyTickets.filter(
    (t) => mapBackendStatus(t.status).statusKey === 'processing'
  ).length;
  const doneCount = allMyTickets.filter(
    (t) => mapBackendStatus(t.status).statusKey === 'done'
  ).length;
  const completionPct =
    totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const processingPct =
    totalCount > 0 ? Math.round((processingCount / totalCount) * 100) : 0;
  const receivedPct =
    totalCount > 0 ? Math.round((receivedCount / totalCount) * 100) : 0;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topAccentBar} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.userInfoContainer}>
          {/* Lời chào thời gian */}
          <View style={styles.greetingRow}>
            <View style={styles.pingDot} />
            <Text style={styles.greetingText}>{getGreeting()}</Text>
          </View>

          {/* Tên cư dân to rõ ở trên */}
          <Text style={styles.userName} numberOfLines={1}>
            {authUser?.fullName ?? 'Cư dân CityFix'}
          </Text>

          {/* Địa chỉ hành chính (ưu tiên hiển thị vị trí GPS tạm thời nếu đang di chuyển sang khu vực khác) */}
          {(() => {
            const registeredLoc = formatLocation(authUser?.ward, authUser?.province);
            const gpsLoc =
              tempLocation?.ward || tempLocation?.province
                ? formatLocation(
                    tempLocation.ward || authUser?.ward,
                    tempLocation.province || authUser?.province
                  )
                : null;
            const isUsingDifferentGps = Boolean(
              gpsLoc && gpsLoc.toLowerCase() !== registeredLoc.toLowerCase()
            );
            const displayLoc = isUsingDifferentGps && gpsLoc ? gpsLoc : registeredLoc;
            return (
              <View style={styles.locationRow}>
                <Ionicons name="location-sharp" size={11} color="#ea580c" />
                <Text style={styles.locationText} numberOfLines={1}>
                  {displayLoc}
                </Text>
                {isUsingDifferentGps && (
                  <View style={styles.gpsTempBadge}>
                    <Text style={styles.gpsTempBadgeText}>GPS</Text>
                  </View>
                )}
              </View>
            );
          })()}
        </View>

        <View style={styles.headerRight}>
          {/* <TouchableOpacity
            style={styles.aiChatHeaderBtn}
            onPress={() => setChatModalVisible(true)}
            activeOpacity={0.75}
          >
            <Ionicons name="sparkles" size={16} color="#ea580c" />
            <Text style={styles.aiChatHeaderBtnText}>Hỏi AI</Text>
          </TouchableOpacity> */}
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => navigate('notifications')}
            activeOpacity={0.7}
          >
            <Ionicons name="notifications-outline" size={20} color="#475569" />
            {unreadCount > 0 && (
              <View style={styles.notificationBadge}>
                <Text style={styles.notificationBadgeText}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.avatarBtn}
            onPress={() => navigate('profile')}
            activeOpacity={0.8}
          >
            <Text style={styles.avatarText}>{initials}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Scrollable Body with Pull-to-Refresh */}
      <ScrollView
        style={styles.scrollArea}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadHomeData(true)}
            colors={['#ea580c']}
            tintColor="#ea580c"
          />
        }
      >
        {/* 1. AI Smart Report Hero Banner */}
        <Animated.View
          style={[
            styles.paddingHorizontal,
            {
              opacity: entranceAnim,
              transform: [
                {
                  translateY: entranceAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [14, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <Animated.View style={{ transform: [{ scale: heroScaleAnim }] }}>
            <TouchableOpacity
              style={styles.aiHeroCard}
              onPress={() => navigate('location')}
              onPressIn={() =>
                Animated.spring(heroScaleAnim, {
                  toValue: 0.97,
                  useNativeDriver: true,
                }).start()
              }
              onPressOut={() =>
                Animated.spring(heroScaleAnim, {
                  toValue: 1,
                  useNativeDriver: true,
                }).start()
              }
              activeOpacity={0.92}
            >
              <View style={styles.aiHeroOrb1} />
              <View style={styles.aiHeroOrb2} />

              <View style={styles.aiHeroLeft}>
                <View style={styles.aiBadgePill}>
                  <Ionicons name="sparkles" size={11} color="#ea580c" />
                  <Text style={styles.aiBadgePillText}>AI NHẬN DIỆN TỰ ĐỘNG</Text>
                </View>
                <Text style={styles.aiHeroTitle}>Phát hiện sự cố quanh bạn?</Text>
                <Text style={styles.aiHeroSub}>
                  Chụp ảnh hiện trường để AI tự động phân loại & định vị GPS trong 30 giây.
                </Text>

                <View style={styles.aiHeroCtaBtn}>
                  <Ionicons name="camera" size={14} color="#ffffff" />
                  <Text style={styles.aiHeroCtaText}>Báo cáo sự cố ngay</Text>
                </View>
              </View>

              <View style={styles.aiHeroIconBox}>
                <View style={styles.aiHeroIconInner}>
                  <Ionicons name="scan-circle" size={44} color="#ea580c" />
                </View>
              </View>
            </TouchableOpacity>
          </Animated.View>
        </Animated.View>

        {/* 2. Stats Grid chuẩn style Staff: 3 thẻ Hồ sơ tiếp nhận, Đang xử lý, Đã hoàn thành */}
        <View style={styles.paddingHorizontal}>
          <View style={styles.statsGrid}>
            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigate('my-reports', { filter: 'all' })}
              activeOpacity={0.75}
            >
              <Ionicons name="briefcase-outline" size={18} color="#f97316" />
              <Text style={styles.statValue}>{totalCount}</Text>
              <Text style={styles.statLabel}>Phản ánh đã gửi</Text>
              <Text style={styles.statSub}>
                {receivedCount > 0 ? `${receivedCount} chờ xử lý` : 'Đã tiếp nhận'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigate('my-reports', { filter: 'processing' })}
              activeOpacity={0.75}
            >
              <Ionicons name="construct-outline" size={18} color="#f97316" />
              <Text style={styles.statValue}>{processingCount}</Text>
              <Text style={styles.statLabel}>Đang xử lý</Text>
              <Text style={styles.statSub}>Tại hiện trường</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigate('my-reports', { filter: 'done' })}
              activeOpacity={0.75}
            >
              <Ionicons name="checkmark-circle-outline" size={18} color="#16a34a" />
              <Text style={[styles.statValue, { color: '#16a34a' }]}>{doneCount}</Text>
              <Text style={styles.statLabel}>Hoàn thành</Text>
              <Text style={[styles.statSub, { color: '#16a34a' }]}>Tỷ lệ {completionPct}%</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Priority Alert - Sự cố nguy hiểm đến tính mạng (SOS) cùng Phường */}
        {!alertDismissed && lifeThreateningTickets.length > 0 ? (
          <View style={styles.paddingHorizontal}>
            <View style={styles.alertCard}>
              <View style={styles.alertIconBox}>
                <Ionicons name="warning" size={20} color="#dc2626" />
              </View>
              <TouchableOpacity
                style={styles.alertContent}
                activeOpacity={0.85}
                onPress={() => {
                  openCommunityTicketDetail(lifeThreateningTickets[0], true);
                }}
              >
                <View style={styles.alertTagRow}>
                  <Text style={styles.alertTagText}>CẢNH BÁO NGUY HIỂM (SOS) · CÙNG PHƯỜNG</Text>
                  <View style={styles.alertDot} />
                  {lifeThreateningTickets.length > 1 && (
                    <View style={styles.alertCountBadgeWrap}>
                      <Text style={styles.alertCountBadgeText}>
                        +{lifeThreateningTickets.length - 1} sự cố khác
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={styles.alertTitle} numberOfLines={1}>
                  {lifeThreateningTickets[0].categories?.[0]?.categoryName ||
                    lifeThreateningTickets[0].subCategories?.[0]?.name ||
                    'Sự cố nguy hiểm tính mạng'} · {lifeThreateningTickets[0].address || 'Cùng khu vực Phường'}
                </Text>
                <Text style={styles.alertSub} numberOfLines={2}>
                  {lifeThreateningTickets[0].description}
                </Text>
                <View style={styles.alertActionRow}>
                  <View style={styles.alertStatusPill}>
                    <Text style={styles.alertStatusPillText}>
                      {lifeThreateningTickets[0].status === 'IN_PROGRESS'
                        ? 'Đang xử lý khẩn cấp'
                        : lifeThreateningTickets[0].status === 'ASSIGNED'
                        ? 'Đã điều phối nhân lực'
                        : 'Đang khắc phục'}
                    </Text>
                  </View>
                  <Text style={styles.alertActionLink}>
                    Xem chi tiết & Bản đồ vị trí →
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setAlertDismissed(true)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.alertCloseBtn}
              >
                <Ionicons name="close" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {/* 3. Quick Categories (Unified Brand Style like Staff) */}
        <View style={[styles.paddingHorizontal, { marginTop: 20 }]}>
          <SectionLabel title="DANH MỤC BÁO CÁO NHANH" />
          <View style={styles.catsGrid}>
            {QUICK_CATS.map((cat, idx) => (
              <TouchableOpacity
                key={idx}
                style={styles.catCard}
                onPress={() => navigate('location')}
                activeOpacity={0.75}
              >
                <View style={styles.catIconBox}>
                  <MaterialCommunityIcons name={cat.icon as any} size={22} color="#f97316" />
                </View>
                <Text style={styles.catLabel}>{cat.label}</Text>
                <Text style={styles.catSub} numberOfLines={1}>
                  {cat.sub}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* 4. Area Map Preview with Real-time SOS & IN_PROGRESS Markers */}
        <View style={[styles.paddingHorizontal, { marginTop: 22 }]}>
          <SectionLabel title="BẢN ĐỒ GIÁM SÁT KHU VỰC" />

          {/* Filter Pills for Map */}
          <View style={styles.mapFilterRow}>
            {[
              { key: 'all' as const, label: `Tất cả (${allMapPins.length})` },
              { key: 'sos' as const, label: `Khẩn cấp SOS (${sosPinCount})` },
              { key: 'in_progress' as const, label: `Đang xử lý (${inProgressPinCount})` },
            ].map((f) => {
              const active = mapFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  onPress={() => {
                    setMapFilter(f.key);
                    setSelectedMapPin(null);
                  }}
                  style={[
                    styles.mapFilterPill,
                    active && styles.mapFilterPillActive,
                    active && f.key === 'sos' && { backgroundColor: '#dc2626', borderColor: '#dc2626' },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.mapFilterPillText,
                      active && styles.mapFilterPillTextActive,
                    ]}
                  >
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.mapContainer}>
            {isActive ? (
              <MapView
                key={`home-map-${mapRenderKey}-${mapFilter}-${filteredMapPins.length}`}
                style={styles.mapImage}
                initialRegion={initialMapRegion}
                showsUserLocation={false}
                pitchEnabled={false}
                rotateEnabled={false}
              >
                {filteredMapPins.map((pin) => {
                  const catName =
                    pin.ticket.categories?.[0]?.categoryName ||
                    pin.ticket.subCategories?.[0]?.name ||
                    (pin.isSos ? 'Sự cố khẩn cấp SOS' : 'Sự cố đang xử lý');
                  return (
                    <Marker
                      key={`pin-${mapRenderKey}-${pin.ticket.id}-${pin.isSos ? 'sos' : 'ip'}`}
                      coordinate={{ latitude: pin.lat, longitude: pin.lng }}
                      title={catName}
                      description={pin.ticket.address || 'Chạm để xem chi tiết'}
                      pinColor={pin.isSos ? '#dc2626' : '#ea580c'}
                      onPress={() => setSelectedMapPin({ ticket: pin.ticket, isSos: pin.isSos })}
                      onCalloutPress={() => openCommunityTicketDetail(pin.ticket, pin.isSos)}
                    />
                  );
                })}
              </MapView>
            ) : (
              <View style={styles.mapImage} />
            )}

            {/* Map Legend */}
            <View style={styles.mapLegend} pointerEvents="none">
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#ef4444' }]} />
                <Text style={styles.legendText}>Khẩn cấp ({sosPinCount})</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#f97316' }]} />
                <Text style={styles.legendText}>Đang xử lý ({inProgressPinCount})</Text>
              </View>
            </View>

            {/* Live Total Counter */}
            <View style={styles.mapTotalBadge} pointerEvents="none">
              <Text style={styles.totalNumber}>{filteredMapPins.length}</Text>
              <Text style={styles.totalSub}>sự cố trên bản đồ</Text>
            </View>
          </View>

          {/* Selected Pin Quick Preview Card */}
          {selectedMapPin ? (
            <TouchableOpacity
              style={[
                styles.mapSelectedPinCard,
                selectedMapPin.isSos && {
                  borderColor: '#fca5a5',
                  backgroundColor: '#fef2f2',
                },
              ]}
              activeOpacity={0.85}
              onPress={() =>
                openCommunityTicketDetail(selectedMapPin.ticket, selectedMapPin.isSos)
              }
            >
              <View
                style={[
                  styles.mapSelectedIconWrap,
                  {
                    backgroundColor: selectedMapPin.isSos ? '#fee2e2' : '#ffedd5',
                  },
                ]}
              >
                <Ionicons
                  name={selectedMapPin.isSos ? 'warning' : 'construct'}
                  size={18}
                  color={selectedMapPin.isSos ? '#dc2626' : '#ea580c'}
                />
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text
                    style={{
                      fontSize: 9,
                      fontWeight: '800',
                      color: selectedMapPin.isSos ? '#dc2626' : '#ea580c',
                    }}
                  >
                    {selectedMapPin.isSos ? 'KHẨN CẤP (SOS)' : 'SỰ CỐ ĐANG XỬ LÝ'}
                  </Text>
                  {selectedMapPin.ticket.departmentName ? (
                    <Text style={{ fontSize: 10, color: '#64748b' }} numberOfLines={1}>
                      · {selectedMapPin.ticket.departmentName}
                    </Text>
                  ) : null}
                </View>
                <Text
                  style={{ fontSize: 13, fontWeight: '700', color: '#0f172a', marginTop: 2 }}
                  numberOfLines={1}
                >
                  {selectedMapPin.ticket.categories?.[0]?.categoryName ||
                    selectedMapPin.ticket.subCategories?.[0]?.name ||
                    'Sự cố hạ tầng đô thị'}
                </Text>
                <Text style={{ fontSize: 11, color: '#475569', marginTop: 1 }} numberOfLines={1}>
                  {selectedMapPin.ticket.address || 'Chưa cập nhật địa chỉ'}
                </Text>
              </View>
              <View style={styles.mapSelectedCtaWrap}>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '800',
                    color: selectedMapPin.isSos ? '#dc2626' : '#ea580c',
                  }}
                >
                  Chi tiết →
                </Text>
              </View>
            </TouchableOpacity>
          ) : (
            <Text style={styles.mapHintSubText}>
              Chạm vào các ghim đỏ (SOS) hoặc ghim cam (Đang xử lý) trên bản đồ để xem chi tiết hiện trường.
            </Text>
          )}
        </View>

        {/* Trending Horizontal Scroll (Chỉ hiển thị khi có vé thật từ API) */}
        {communityTrendingList.length > 0 ? (
          <View style={{ marginTop: 22 }}>
            <View style={styles.paddingHorizontal}>
              <SectionLabel
                title="SỰ CỐ ĐANG ĐƯỢC QUAN TÂM"
                action="Tất cả →"
                onAction={() => navigate('my-reports')}
              />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.trendingScrollContent}
            >
              {communityTrendingList.map(({ ticket: t, isSos }) => {
                const rawImgUri =
                  t.imageUrls?.[0] ||
                  t.imageUrl ||
                  t.images?.[0] ||
                  'https://images.unsplash.com/photo-1515162816999-a0c47dc192f7?w=400&h=260&fit=crop&auto=format';
                const imgUri = getMediaThumbnailUrl(rawImgUri);
                const catName =
                  t.categories?.[0]?.categoryName ||
                  t.subCategories?.[0]?.name ||
                  t.categoryName ||
                  'Sự cố đô thị';
                const isUpvoted = Boolean(t.id && upvotedIds[t.id]);
                const isUpvoting = upvotingId === t.id;
                const badgeLabel = isSos
                  ? 'KHẨN CẤP (SOS)'
                  : formatSeverity(t.priority || t.severity);
                const sevStyle = getSeverityBadgeColors(t.priority || t.severity);

                return (
                  <TouchableOpacity
                    key={t.id}
                    style={styles.trendingCard}
                    activeOpacity={0.88}
                    onPress={() => openCommunityTicketDetail(t, isSos)}
                  >
                    <Image source={{ uri: imgUri }} style={styles.trendingImg} />
                    <View
                      style={[
                        styles.trendingBadge,
                        !isSos && {
                          backgroundColor: sevStyle.bg,
                          borderColor: sevStyle.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.trendingBadgeText,
                          !isSos && { color: sevStyle.text },
                        ]}
                      >
                        {badgeLabel}
                      </Text>
                    </View>
                    <View style={styles.upvoteBadge}>
                      <Feather
                        name="bookmark"
                        size={10}
                        color={isUpvoted ? '#16a34a' : '#f97316'}
                      />
                      <Text
                        style={[
                          styles.upvoteText,
                          isUpvoted && { color: '#16a34a' },
                        ]}
                      >
                        {`${t.upvoteCount ?? 0} theo dõi`}
                      </Text>
                    </View>

                    <View style={styles.trendingBody}>
                      <Text style={styles.trendingCategory} numberOfLines={1}>
                        {catName}
                      </Text>
                      <Text style={styles.trendingAddress} numberOfLines={1}>
                        {t.address || 'Khu vực đô thị'}
                      </Text>
                      <View style={styles.trendingFooter}>
                        <Text style={styles.trendingDelta} numberOfLines={1}>
                          {t.departmentName || 'Đang xử lý'}
                        </Text>
                        <TouchableOpacity
                          style={[
                            styles.upvoteBtn,
                            isUpvoted && {
                              backgroundColor: '#f0fdf4',
                              borderColor: '#bbf7d0',
                            },
                          ]}
                          disabled={isUpvoted || isUpvoting}
                          onPress={(e) => {
                            e.stopPropagation();
                            handleUpvoteCommunityTicket(t.id);
                          }}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[
                              styles.upvoteBtnText,
                              isUpvoted && { color: '#16a34a' },
                            ]}
                          >
                            {isUpvoting
                              ? 'Đang gửi...'
                              : isUpvoted
                              ? '✓ Đang theo dõi'
                              : 'Theo dõi'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* 5. Tiến độ giải quyết hồ sơ (Thanh tiến độ màu cam đồng bộ 100% với style Staff) */}
        <View style={[styles.paddingHorizontal, { marginTop: 20 }]}>
          <SectionLabel title="TIẾN ĐỘ GIẢI QUYẾT HỒ SƠ" />
          <View style={styles.progressBox}>
            {[
              {
                label: 'Hồ sơ đã hoàn tất xử lý',
                pct: completionPct,
                count: `${doneCount}/${totalCount}`,
              },
              {
                label: 'Hồ sơ đang triển khai tại hiện trường',
                pct: processingPct,
                count: `${processingCount}/${totalCount}`,
              },
              {
                label: 'Hồ sơ mới gửi chờ tiếp nhận',
                pct: receivedPct,
                count: `${receivedCount}/${totalCount}`,
              },
            ].map((row, idx) => (
              <View key={idx} style={styles.progressRow}>
                <View style={styles.progressHeader}>
                  <Text style={styles.progressLabel}>{row.label}</Text>
                  <View style={styles.progressRight}>
                    <Text style={styles.progressCount}>{row.count}</Text>
                    <Text style={styles.progressPct}>{row.pct}%</Text>
                  </View>
                </View>
                <View style={styles.progressBarTrack}>
                  <Animated.View
                    style={[
                      styles.progressBarFill,
                      {
                        width: progressBarAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0%', `${row.pct}%`],
                        }),
                      },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* My Recent Tickets */}
        <View style={[styles.paddingHorizontal, { marginTop: 22 }]}>
          <SectionLabel
            title="HỒ SƠ BÁO CÁO GẦN ĐÂY CỦA TÔI"
            action="Xem tất cả →"
            onAction={() => navigate('my-reports')}
          />
          <View style={styles.ticketsList}>
            {realTickets.length > 0 ? (
              realTickets.slice(0, 3).map((t) => {
                const st = mapBackendStatus(t.status);
                const catName =
                  t.categoryName ||
                  t.subCategories?.[0]?.name ||
                  t.description ||
                  'Sự cố đô thị';
                const timeStr = t.createdAt
                  ? formatVietnamDate(t.createdAt, true)
                  : '';
                const isDone = st.statusKey === 'done';
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={styles.ticketCard}
                    onPress={() => openTicket?.(t.id, t)}
                    activeOpacity={0.75}
                  >
                    <View
                      style={[
                        styles.ticketAccentLine,
                        { backgroundColor: st.color || '#f97316' },
                      ]}
                    />
                    <View style={styles.ticketBody}>
                      <Text style={styles.ticketCategory} numberOfLines={1}>
                        {catName}
                      </Text>
                      <Text style={styles.ticketAddress} numberOfLines={1}>
                        {t.address || 'Chưa xác định vị trí'}
                      </Text>
                      <Text style={styles.ticketTime}>{timeStr}</Text>
                    </View>
                    <View style={styles.ticketStatusCol}>
                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: st.bgColor,
                            borderColor: st.borderColor,
                          },
                        ]}
                      >
                        <Text style={[styles.statusText, { color: st.color }]}>
                          {st.statusText}
                        </Text>
                      </View>
                      {isDone ? (
                        <View style={styles.homeRateBadge}>
                          <Ionicons name="star" size={10} color="#f59e0b" />
                          <Text style={styles.homeRateBadgeText}>Chi tiết & Đánh giá</Text>
                        </View>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })
            ) : (
              <View style={styles.emptyReportsBox}>
                <Ionicons name="document-text-outline" size={36} color="#94a3b8" />
                <Text style={styles.emptyReportsTitle}>Chưa có hồ sơ báo cáo nào</Text>
                <Text style={styles.emptyReportsSub}>
                  Bạn chưa tạo hồ sơ sự cố nào. Hãy bấm "TẠO BÁO CÁO MỚI" bên dưới khi phát hiện sự cố hạ tầng đô thị.
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Community Feed (Chỉ hiển thị khi có hoạt động thật từ API) */}
        {communityFeedList.length > 0 ? (
          <View style={[styles.paddingHorizontal, { marginTop: 22, marginBottom: 24 }]}>
            <SectionLabel title="HOẠT ĐỘNG CỘNG ĐỒNG" />
            <View style={styles.feedCard}>
              {communityFeedList.map((item, i) => {
                const dotColor =
                  item.type === 'sos'
                    ? '#ef4444'
                    : item.type === 'progress'
                    ? '#f97316'
                    : item.type === 'upvote'
                    ? '#16a34a'
                    : '#0284c7';
                const avatarBg =
                  item.type === 'sos'
                    ? '#fee2e2'
                    : item.type === 'progress'
                    ? '#ffedd5'
                    : item.type === 'upvote'
                    ? '#dcfce7'
                    : '#f1f5f9';
                const avatarTextCol =
                  item.type === 'sos'
                    ? '#dc2626'
                    : item.type === 'progress'
                    ? '#ea580c'
                    : item.type === 'upvote'
                    ? '#16a34a'
                    : '#475569';

                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.feedItem, i > 0 && styles.feedItemBorder]}
                    activeOpacity={0.75}
                    onPress={() => openCommunityTicketDetail(item.ticket, item.isSos)}
                  >
                    <View style={[styles.feedAvatar, { backgroundColor: avatarBg }]}>
                      <Text style={[styles.feedAvatarText, { color: avatarTextCol }]}>
                        {item.avatar}
                      </Text>
                    </View>
                    <View style={styles.feedContent}>
                      <Text style={styles.feedUserText} numberOfLines={2}>
                        <Text style={{ fontWeight: '700', color: '#0f172a' }}>
                          {item.user}
                        </Text>{' '}
                        <Text style={{ color: '#475569' }}>{item.action}</Text>
                      </Text>
                      <Text style={styles.feedLoc} numberOfLines={1}>
                        {item.loc}
                      </Text>
                    </View>
                    <View style={styles.feedRight}>
                      <View
                        style={[
                          styles.feedDot,
                          { backgroundColor: dotColor },
                        ]}
                      />
                      <Text style={styles.feedTime}>
                        {item.time === 'Vừa xong' ? 'Vừa xong' : `${item.time} trước`}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : (
          <View style={{ height: 24 }} />
        )}
      </ScrollView>

      {/* Floating AI Assistant Button + FAB + Bottom Navigation */}
      <TouchableOpacity
        style={styles.floatingAiBtn}
        onPress={() => setChatModalVisible(true)}
        activeOpacity={0.88}
      >
        <View style={styles.floatingAiIconCircle}>
          <Ionicons name="chatbubble-ellipses" size={18} color="#ffffff" />
        </View>
        {/* <View>
          <Text style={styles.floatingAiTitle}>Trợ lý</Text>
        </View> */}
      </TouchableOpacity>

      <View style={styles.footerContainer}>
        <View style={styles.paddingHorizontal}>
          <TouchableOpacity
            style={styles.fabBtn}
            onPress={() => navigate('location')}
            activeOpacity={0.85}
          >
            <View style={styles.fabIconBox}>
              <Ionicons name="add" size={20} color="#ffffff" />
            </View>
            <Text style={styles.fabText}>TẠO BÁO CÁO MỚI</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.bottomTabBar}>
          {[
            { id: 'home', label: 'Trang chủ', icon: 'home-outline' },
            { id: 'my-reports', label: 'Báo cáo', icon: 'document-text-outline' },
            { id: 'profile', label: 'Tài khoản', icon: 'person-outline' },
          ].map((tab) => {
            const active = tab.id === 'home';
            return (
              <TouchableOpacity
                key={tab.id}
                style={styles.tabItem}
                onPress={() => {
                  if (tab.id !== 'home') navigate(tab.id);
                }}
              >
                {active ? <View style={styles.tabActiveBar} /> : null}
                <Ionicons
                  name={tab.icon as any}
                  size={20}
                  color={active ? '#f97316' : '#94a3b8'}
                />
                <Text style={[styles.tabLabel, active ? styles.tabLabelActive : null]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <ResidentChatModal
        visible={chatModalVisible}
        onClose={() => setChatModalVisible(false)}
        navigate={navigate}
        userName={authUser?.fullName}
      />

      <SOSTicketDetailModal
        visible={sosDetailVisible}
        ticket={selectedSosTicket}
        isSos={selectedDetailIsSos}
        isUpvoted={Boolean(selectedSosTicket?.id && upvotedIds[selectedSosTicket.id])}
        upvoting={Boolean(selectedSosTicket?.id && upvotingId === selectedSosTicket.id)}
        onUpvote={handleUpvoteCommunityTicket}
        onClose={() => setSosDetailVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  topAccentBar: {
    height: 3,
    backgroundColor: '#f97316',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  userInfoContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingRight: 8,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 2,
  },
  pingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#f97316',
  },
  greetingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ea580c',
    letterSpacing: 0.2,
  },
  userName: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
    marginBottom: 3,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
    letterSpacing: 0.1,
    flexShrink: 1,
  },
  gpsTempBadge: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 999,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  gpsTempBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#ea580c',
    letterSpacing: 0.3,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  notificationBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  notificationBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
  avatarBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: '#f97316',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 3,
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
  },
  scrollArea: {
    flex: 1,
  },
  paddingHorizontal: {
    paddingHorizontal: 20,
  },

  /* AI Smart Report Hero Banner */
  aiHeroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 16,
    marginTop: 14,
    borderWidth: 1.2,
    borderColor: '#fed7aa',
    position: 'relative',
    overflow: 'hidden',
    shadowColor: '#ea580c',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 3,
  },
  aiHeroOrb1: {
    position: 'absolute',
    top: -30,
    right: -25,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: 'rgba(249, 115, 22, 0.08)',
  },
  aiHeroOrb2: {
    position: 'absolute',
    bottom: -35,
    right: 40,
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(251, 146, 60, 0.06)',
  },
  aiHeroLeft: {
    flex: 1,
    paddingRight: 10,
  },
  aiBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: '#fff7ed',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fed7aa',
    marginBottom: 6,
  },
  aiBadgePillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#ea580c',
    letterSpacing: 0.6,
  },
  aiHeroTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  aiHeroSub: {
    fontSize: 11,
    color: '#64748b',
    lineHeight: 16.5,
    marginTop: 3,
  },
  aiHeroCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#f97316',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    marginTop: 10,
  },
  aiHeroCtaText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  aiHeroIconBox: {
    width: 68,
    height: 68,
    borderRadius: 20,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#ffedd5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiHeroIconInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Section Header */
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orangeIndicator: {
    width: 4,
    height: 14,
    backgroundColor: '#f97316',
    borderRadius: 2,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: 1,
  },
  actionBtn: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ea580c',
  },

  /* Stats Grid */
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    color: '#f97316',
    marginTop: 4,
  },
  statLabel: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 2,
  },
  statSub: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#ea580c',
    marginTop: 2,
  },

  /* Priority Alert */
  alertCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 16,
    padding: 14,
    gap: 10,
    marginTop: 14,
  },
  alertIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  alertContent: {
    flex: 1,
    minWidth: 0,
  },
  alertTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 2,
  },
  alertTagText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#dc2626',
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  alertDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#dc2626',
  },
  alertTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 2,
  },
  alertSub: {
    fontSize: 11,
    color: '#7f1d1d',
    marginTop: 2,
    lineHeight: 16,
  },
  alertCountBadgeWrap: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  alertCountBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#dc2626',
  },
  alertActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    gap: 8,
  },
  alertStatusPill: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  alertStatusPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#ea580c',
  },
  alertActionLink: {
    fontSize: 11,
    fontWeight: '800',
    color: '#dc2626',
  },
  alertCloseBtn: {
    padding: 4,
    alignSelf: 'flex-start',
  },

  /* Quick Categories Grid */
  catsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catCard: {
    width: (SCREEN_WIDTH - 40 - 16) / 3,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: 'center',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  catIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(249, 115, 22, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 7,
  },
  catLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  catSub: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 2,
    textAlign: 'center',
  },

  /* Area Map */
  mapFilterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  mapFilterPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  mapFilterPillActive: {
    backgroundColor: '#ea580c',
    borderColor: '#ea580c',
  },
  mapFilterPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  mapFilterPillTextActive: {
    color: '#ffffff',
  },
  mapContainer: {
    height: 215,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    position: 'relative',
  },
  mapSelectedPinCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 14,
    padding: 12,
    gap: 10,
    marginTop: 10,
  },
  mapSelectedIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapSelectedCtaWrap: {
    paddingLeft: 6,
  },
  mapHintSubText: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 8,
  },
  mapImage: {
    width: '100%',
    height: '100%',
  },
  mapOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.25)',
  },
  mapPin: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinPulseRing: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  pinBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  pinText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ffffff',
  },
  mapLegend: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    gap: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
  },
  legendDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  legendText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0f172a',
  },
  mapTotalBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  totalNumber: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ea580c',
  },
  totalSub: {
    fontSize: 9,
    color: '#64748b',
    fontWeight: '600',
  },

  /* Trending Horizontal Scroll */
  trendingScrollContent: {
    paddingLeft: 20,
    paddingRight: 10,
    gap: 12,
  },
  trendingCard: {
    width: 232,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  trendingImg: {
    width: '100%',
    height: 112,
  },
  trendingBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  trendingBadgeText: {
    fontSize: 8,
    fontWeight: '800',
    color: '#dc2626',
  },
  upvoteBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  upvoteText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#ea580c',
  },
  trendingBody: {
    padding: 12,
  },
  trendingCategory: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 2,
  },
  trendingAddress: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  trendingFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  trendingDelta: {
    flex: 1,
    fontSize: 10,
    fontWeight: '700',
    color: '#16a34a',
  },
  upvoteBtn: {
    flexShrink: 0,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
  },
  upvoteBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ea580c',
  },

  /* Progress Summary chuẩn style Staff với thanh tiến độ màu cam */
  progressBox: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  progressRow: {
    gap: 6,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  progressRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressCount: {
    fontSize: 9,
    color: '#64748b',
  },
  progressPct: {
    fontSize: 11,
    fontWeight: '800',
    color: '#f97316',
  },
  progressBarTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#f97316',
  },

  /* My Recent Tickets */
  ticketsList: {
    gap: 10,
  },
  ticketCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 13,
    position: 'relative',
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  ticketAccentLine: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3.5,
    backgroundColor: '#f97316',
  },
  ticketBody: {
    flex: 1,
    paddingLeft: 8,
    paddingRight: 8,
  },
  ticketCategory: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  ticketAddress: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  ticketTime: {
    fontSize: 10,
    color: '#94a3b8',
    marginTop: 3,
  },
  ticketStatusCol: {
    alignItems: 'flex-end',
    gap: 5,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 9,
    fontWeight: '800',
  },
  homeRateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  homeRateBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ea580c',
  },

  /* Community Feed */
  feedCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  feedItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 12,
  },
  feedItemBorder: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  feedAvatar: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  feedAvatarText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
  },
  feedContent: {
    flex: 1,
  },
  feedUserText: {
    fontSize: 12,
  },
  feedLoc: {
    fontSize: 10,
    color: '#94a3b8',
    marginTop: 2,
  },
  feedRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  emptyReportsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderStyle: 'dashed',
    marginVertical: 4,
  },
  emptyReportsTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    marginTop: 10,
    marginBottom: 4,
  },
  emptyReportsSub: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 12,
  },
  feedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  feedTime: {
    fontSize: 9,
    color: '#94a3b8',
  },

  /* Footer & FAB */
  footerContainer: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 8,
  },
  fabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f97316',
    borderRadius: 16,
    paddingVertical: 14,
    gap: 8,
    marginBottom: 8,
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  fabIconBox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fabText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.8,
  },

  /* Bottom Tab Bar */
  bottomTabBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    backgroundColor: '#ffffff',
    paddingTop: 8,
    paddingBottom: 20,
  },
  tabItem: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    position: 'relative',
  },
  tabActiveBar: {
    position: 'absolute',
    top: -8,
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#f97316',
  },
  tabLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: '#94a3b8',
  },
  tabLabelActive: {
    color: '#ea580c',
    fontWeight: '700',
  },
  aiChatHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 40,
    paddingHorizontal: 11,
    borderRadius: 14,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  aiChatHeaderBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ea580c',
  },
  floatingAiBtn: {
    position: 'absolute',
    right: 20,
    bottom: 146,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#fdba74',
    borderRadius: 24,
    paddingVertical: 8,
    paddingHorizontal: 12,
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 6,
    zIndex: 20,
  },
  floatingAiIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f97316',
    justifyContent: 'center',
    alignItems: 'center',
  },
  floatingAiTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0f172a',
  },
  floatingAiSub: {
    fontSize: 9,
    fontWeight: '600',
    color: '#ea580c',
  },
});
