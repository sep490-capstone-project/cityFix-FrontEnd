import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  StatusBar,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { AuthUser } from '../LoginScreen';
import {
  getStaffAssignedTickets,
  getStaffTicketQueue,
  startQueuedStaffTicket,
  StaffQueuedTicketItem,
  getLifeThreateningTickets,
  ReportedTicket,
  mapBackendStatus,
  getUnreadNotificationCount,
  getMediaThumbnailUrl,
  formatVietnamDate,
  formatVietnamDateTime,
  formatShortTicketCode,
  getVietnamDateParts,
} from '../../api';
import { subscribeMobileNotifications } from '../../services/websocket';

interface Props {
  navigate: (screen: string, params?: any) => void;
  authUser: AuthUser | null;
  openTicket?: (id: string, ticketObj?: ReportedTicket) => void;
  isActive?: boolean;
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
        <TouchableOpacity onPress={onAction} style={styles.actionBtn}>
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

function getCategoryIcon(catName?: string): any {
  const lower = (catName || '').toLowerCase();
  if (lower.includes('đèn') || lower.includes('chiếu sáng')) return 'lightbulb-outline';
  if (lower.includes('cống') || lower.includes('nước') || lower.includes('ngập')) return 'water-outline';
  if (lower.includes('ổ gà') || lower.includes('đường') || lower.includes('mặt đường')) return 'road-variant';
  if (lower.includes('cây') || lower.includes('gãy')) return 'tree';
  if (lower.includes('vỉa hè') || lower.includes('lối đi')) return 'walk';
  if (lower.includes('rác') || lower.includes('vệ sinh')) return 'trash-can-outline';
  return 'alert-circle-outline';
}

export default function StaffHomeScreen({
  navigate,
  authUser,
  openTicket,
  isActive = true,
}: Props) {
  const [assignedTickets, setAssignedTickets] = useState<ReportedTicket[]>([]);
  const [queueItems, setQueueItems] = useState<StaffQueuedTicketItem[]>([]);
  const [startingQueueId, setStartingQueueId] = useState<string | null>(null);
  const [lifeThreateningTickets, setLifeThreateningTickets] = useState<ReportedTicket[]>([]);
  const [alertDismissed, setAlertDismissed] = useState<boolean>(false);
  const [totalElements, setTotalElements] = useState<number>(0);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const prevActiveRef = useRef<boolean>(isActive);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [assignedRes, queueRes, sosRes, unreadRes] = await Promise.allSettled([
        getStaffAssignedTickets(null, 'all', 0, 50),
        getStaffTicketQueue(),
        getLifeThreateningTickets(null, 0, 20),
        getUnreadNotificationCount(),
      ]);

      if (queueRes.status === 'fulfilled' && Array.isArray(queueRes.value)) {
        setQueueItems(queueRes.value);
      }

      if (
        assignedRes.status === 'fulfilled' &&
        assignedRes.value &&
        Array.isArray(assignedRes.value.content)
      ) {
        setAssignedTickets(assignedRes.value.content);
        setTotalElements(
          assignedRes.value.totalElements ?? assignedRes.value.content.length
        );
      }

      if (
        sosRes.status === 'fulfilled' &&
        sosRes.value &&
        Array.isArray(sosRes.value.content)
      ) {
        const activeSos = sosRes.value.content.filter((t) => {
          const st = (t.status || '').toUpperCase();
          return st !== 'COMPLETED' && st !== 'CANCELLED' && st !== 'REJECTED';
        });
        setLifeThreateningTickets(activeSos);
      }

      if (unreadRes.status === 'fulfilled') {
        setUnreadCount(unreadRes.value);
      }
    } catch (e: any) {
      console.log('StaffHomeScreen loadData note:', e?.message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeMobileNotifications((incoming) => {
      if (!incoming.read) {
        setUnreadCount((prev) => prev + 1);
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadData(false);
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [loadData]);

  useEffect(() => {
    if (isActive && !prevActiveRef.current) {
      loadData(false);
    }
    prevActiveRef.current = isActive;
  }, [isActive, loadData]);

  const handleStartQueuedTicket = async (item: StaffQueuedTicketItem) => {
    const tid = item?.ticket?.id;
    if (!tid || startingQueueId) return;
    setStartingQueueId(tid);
    try {
      await startQueuedStaffTicket(tid);
      Alert.alert(
        'Đã bắt đầu xử lý',
        `Hồ sơ ${formatShortTicketCode(tid)} (vị trí #1) đã chuyển sang Đang xử lý. Thời hạn SLA được tính từ lúc này.`
      );
      await loadData(false);
    } catch (err: any) {
      Alert.alert(
        'Không thể bắt đầu',
        err?.message || 'Chỉ có thể bắt đầu xử lý hồ sơ ở vị trí đầu hàng chờ (#1).'
      );
    } finally {
      setStartingQueueId(null);
    }
  };

  const initials = (authUser?.fullName?.trim() || 'CB')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(-2)
    .join('')
    .toUpperCase();

  const totalCount = totalElements || assignedTickets.length;
  const receivedCount = assignedTickets.filter((t) => {
    const st = (t.status || '').trim().toUpperCase();
    return st === 'INITIATED' || st === 'OPEN' || st === 'ASSIGNED';
  }).length;
  const processingCount = assignedTickets.filter((t) => {
    const st = (t.status || '').trim().toUpperCase();
    return st === 'IN_PROGRESS' || st === 'RESOLVED';
  }).length;
  const doneCount = assignedTickets.filter(
    (t) => (t.status || '').trim().toUpperCase() === 'COMPLETED'
  ).length;

  // Tổng hợp danh sách Cảnh báo nguy hiểm (SOS / Khẩn cấp / Ưu tiên cao / Đang cần xử lý) cho Staff
  const urgentTickets = useMemo(() => {
    const sosIdSet = new Set(lifeThreateningTickets.map((t) => t.id));
    const isTicketActive = (t: ReportedTicket) => {
      const stKey = mapBackendStatus(t.status).statusKey;
      return stKey !== 'done' && stKey !== 'cancelled' && stKey !== 'rejected';
    };

    const isTicketHighOrSos = (t: ReportedTicket) => {
      const sev = (t.priority || t.severity || '').toUpperCase();
      const danger = ((t as any).dangerLevel || '').toUpperCase();
      const subPrio = Array.isArray(t.subCategories)
        ? t.subCategories.some((sc: any) =>
            ['HIGH', 'CRITICAL', 'URGENT'].includes((sc?.priority || '').toUpperCase())
          )
        : false;
      return (
        Boolean(t.isLifeThreatening) ||
        sosIdSet.has(t.id) ||
        sev === 'HIGH' ||
        sev === 'CRITICAL' ||
        sev === 'URGENT' ||
        danger === 'CRITICAL' ||
        danger === 'DANGEROUS' ||
        subPrio
      );
    };

    const combinedMap = new Map<string, ReportedTicket>();

    // 1. Các vé được phân công cho Staff đang mở và có mức độ Nguy hiểm / SOS / Cao
    assignedTickets.forEach((t) => {
      if (t.id && isTicketActive(t) && isTicketHighOrSos(t)) {
        combinedMap.set(t.id, {
          ...t,
          isLifeThreatening: Boolean(t.isLifeThreatening || sosIdSet.has(t.id)),
        });
      }
    });

    // 2. Các vé từ API life-threatening đang mở
    lifeThreateningTickets.forEach((t) => {
      if (t.id && isTicketActive(t) && !combinedMap.has(t.id)) {
        combinedMap.set(t.id, { ...t, isLifeThreatening: true });
      }
    });

    // 3. Nếu chưa có vé SOS/High nào nhưng Staff đang có hồ sơ được giao cần xử lý -> hiển thị hồ sơ ưu tiên gần nhất
    if (combinedMap.size === 0) {
      assignedTickets.forEach((t) => {
        if (t.id && isTicketActive(t)) {
          combinedMap.set(t.id, t);
        }
      });
    }

    return Array.from(combinedMap.values());
  }, [assignedTickets, lifeThreateningTickets]);

  const completionPct =
    totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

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

          {/* Tên cán bộ kỹ thuật to rõ ở trên */}
          <Text style={styles.userName} numberOfLines={1}>
            {authUser?.fullName ?? 'Cán bộ kỹ thuật'}
          </Text>

          {/* Vai trò định danh ở dưới */}
          <View style={styles.locationRow}>
            <Ionicons name="shield-checkmark" size={11} color="#ea580c" />
            <Text style={styles.locationText} numberOfLines={1}>
              Cán bộ kỹ thuật
            </Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => navigate('notifications')}
            activeOpacity={0.7}
          >
            <Ionicons name="notifications-outline" size={20} color="#475569" />
            {unreadCount > 0 && (
              <View style={styles.notificationBadge}>
                <Text style={styles.notificationBadgeText}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.avatarBtn} onPress={() => navigate('profile')}>
            <Text style={styles.avatarText}>{initials}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Scrollable Body */}
      <ScrollView
        style={styles.scrollArea}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadData(true)}
            colors={['#ea580c']}
            tintColor="#ea580c"
          />
        }
      >
        {/* Stats Grid */}
        <View style={styles.paddingHorizontal}>
          <View style={styles.statsGrid}>
            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigate('staff-tickets', { filter: 'all' })}
              activeOpacity={0.75}
            >
              <Ionicons name="briefcase-outline" size={18} color="#f97316" />
              <Text style={styles.statValue}>{totalCount}</Text>
              <Text style={styles.statLabel}>Hồ sơ tiếp nhận</Text>
              <Text style={styles.statSub}>{receivedCount} chờ bắt đầu</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigate('staff-tickets', { filter: 'processing' })}
              activeOpacity={0.75}
            >
              <Ionicons name="construct-outline" size={18} color="#f97316" />
              <Text style={styles.statValue}>{processingCount}</Text>
              <Text style={styles.statLabel}>Đang xử lý</Text>
              <Text style={styles.statSub}>cần nộp minh chứng</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigate('staff-tickets', { filter: 'done' })}
              activeOpacity={0.75}
            >
              <Ionicons name="checkmark-circle-outline" size={18} color="#16a34a" />
              <Text style={[styles.statValue, { color: '#16a34a' }]}>{doneCount}</Text>
              <Text style={styles.statLabel}>Hoàn thành</Text>
              <Text style={[styles.statSub, { color: '#16a34a' }]}>Tỷ lệ {completionPct}%</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* V52: Priority FIFO Queue Section */}
        {queueItems.length > 0 ? (
          <View style={[styles.paddingHorizontal, { marginTop: 14 }]}>
            <SectionLabel
              title={`HÀNG CHỜ PRIORITY FIFO (${queueItems.length})`}
              action="Xem hàng chờ"
              onAction={() => navigate('staff-tickets', { filter: 'queue' })}
            />
            <View
              style={{
                backgroundColor: '#ffffff',
                borderRadius: 16,
                borderWidth: 1,
                borderColor: '#fed7aa',
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  backgroundColor: '#fff7ed',
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: '#ffedd5',
                }}
              >
                <Text style={{ fontSize: 11, color: '#9a3412', fontWeight: '600', lineHeight: 16 }}>
                  Vé SOS ưu tiên lên đầu. Chỉ được bắt đầu hồ sơ #1 — SLA chỉ tính từ lúc bắt đầu.
                </Text>
              </View>

              {queueItems.slice(0, 4).map((item, idx) => {
                const t = item.ticket;
                const tid = t?.id || '';
                const isSos = Boolean(item.isLifeThreatening || t?.isLifeThreatening);
                const isHead = Boolean(item.canStart && item.queuePosition === 1);
                const isStartingThis = startingQueueId === tid;
                const catName =
                  t?.categories?.[0]?.categoryName ||
                  t?.subCategories?.[0]?.name ||
                  t?.categoryName ||
                  'Sự cố hạ tầng';

                return (
                  <View
                    key={`q-${tid}-${item.queuePosition}`}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 11,
                      borderTopWidth: idx === 0 ? 0 : 1,
                      borderTopColor: '#f1f5f9',
                      backgroundColor: isSos ? '#fef2f2' : '#ffffff',
                      gap: 8,
                    }}
                  >
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => openTicket?.(tid, t)}
                      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}
                    >
                      <View
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 10,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: isHead
                            ? isSos
                              ? '#dc2626'
                              : '#ea580c'
                            : '#f1f5f9',
                          borderWidth: 1,
                          borderColor: isHead
                            ? isSos
                              ? '#dc2626'
                              : '#ea580c'
                            : '#cbd5e1',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '800',
                            color: isHead ? '#ffffff' : '#475569',
                          }}
                        >
                          #{item.queuePosition}
                        </Text>
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#475569' }}>
                            {formatShortTicketCode(tid)}
                          </Text>
                          {isSos ? (
                            <View
                              style={{
                                backgroundColor: '#dc2626',
                                paddingHorizontal: 6,
                                paddingVertical: 1.5,
                                borderRadius: 5,
                              }}
                            >
                              <Text style={{ fontSize: 9, fontWeight: '800', color: '#ffffff' }}>
                                SOS KHẨN CẤP
                              </Text>
                            </View>
                          ) : null}
                          <Text style={{ fontSize: 11, fontWeight: '600', color: '#64748b' }} numberOfLines={1}>
                            · {catName}
                          </Text>
                        </View>
                        <Text
                          style={{ fontSize: 12.5, fontWeight: '700', color: '#0f172a' }}
                          numberOfLines={1}
                        >
                          {t?.description || t?.address || 'Sự cố cần xử lý'}
                        </Text>
                        {item.queuedAt ? (
                          <Text style={{ fontSize: 10, color: '#94a3b8' }}>
                            Vào hàng chờ: {formatVietnamDateTime(item.queuedAt)}
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>

                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
                      {isHead ? (
                        <TouchableOpacity
                          disabled={Boolean(startingQueueId)}
                          onPress={() => handleStartQueuedTicket(item)}
                          activeOpacity={0.85}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 10,
                            backgroundColor: isSos ? '#dc2626' : '#0f172a',
                            opacity: startingQueueId ? 0.6 : 1,
                          }}
                        >
                          {isStartingThis ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                          ) : (
                            <Ionicons name="play" size={12} color="#ffffff" />
                          )}
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#ffffff' }}>
                            {isStartingThis ? 'Đang bắt đầu...' : 'Bắt đầu ngay (#1)'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 8,
                            backgroundColor: '#fffbeb',
                            borderWidth: 1,
                            borderColor: '#fde68a',
                          }}
                        >
                          <Ionicons name="lock-closed" size={11} color="#b45309" />
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#92400e' }}>
                            Chờ đến lượt (#{item.queuePosition})
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Priority Alert - Cảnh báo sự cố nguy hiểm / Hồ sơ ưu tiên cao cần xử lý */}
        {!alertDismissed && urgentTickets.length > 0 ? (
          <View style={styles.paddingHorizontal}>
            <View style={styles.alertCard}>
              <View style={styles.alertIconBox}>
                <Ionicons name="warning" size={20} color="#dc2626" />
              </View>
              <TouchableOpacity
                style={styles.alertContent}
                activeOpacity={0.85}
                onPress={() => openTicket?.(urgentTickets[0].id, urgentTickets[0])}
              >
                <View style={styles.alertTagRow}>
                  <Text style={styles.alertTagText}>
                    {urgentTickets[0].isLifeThreatening
                      ? 'CẢNH BÁO NGUY HIỂM (SOS) · ƯU TIÊN XỬ LÝ'
                      : `CẢNH BÁO SỰ CỐ CẦN XỬ LÝ (${urgentTickets.length})`}
                  </Text>
                  <View style={styles.alertDot} />
                  {urgentTickets.length > 1 && (
                    <View
                      style={{
                        backgroundColor: '#fee2e2',
                        paddingHorizontal: 6,
                        paddingVertical: 1.5,
                        borderRadius: 6,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 9,
                          fontWeight: '800',
                          color: '#dc2626',
                        }}
                      >
                        +{urgentTickets.length - 1} hồ sơ khác
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={styles.alertTitle} numberOfLines={1}>
                  {urgentTickets[0].categories?.[0]?.categoryName ||
                    urgentTickets[0].subCategories?.[0]?.name ||
                    urgentTickets[0].categoryName ||
                    'Sự cố khẩn cấp'} ·{' '}
                  {urgentTickets[0].address || 'Khu vực phụ trách'}
                </Text>
                <Text style={styles.alertSub} numberOfLines={2}>
                  {urgentTickets[0].description || 'Chạm để mở chi tiết hiện trường và cập nhật tiến độ xử lý.'}
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 6,
                  }}
                >
                  <View
                    style={{
                      backgroundColor: '#dc2626',
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 6,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 9,
                        fontWeight: '800',
                        color: '#ffffff',
                      }}
                    >
                      {urgentTickets[0].status === 'IN_PROGRESS'
                        ? 'Đang xử lý hiện trường'
                        : 'Cần tiếp nhận xử lý'}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color: '#dc2626',
                    }}
                  >
                    Bấm để xử lý ngay →
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setAlertDismissed(true)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{ padding: 2, alignSelf: 'flex-start' }}
              >
                <Ionicons name="close" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {/* Decorative Tape Divider Accent */}
        <View style={[styles.paddingHorizontal, { marginVertical: 14 }]}>
          <View style={styles.tapeDivider} />
        </View>

        {/* Quick Staff Workflow Actions */}
        <View style={styles.paddingHorizontal}>
          <SectionLabel title="THAO TÁC NGHIỆP VỤ NHANH" />
          <View style={styles.catsGrid}>
            <TouchableOpacity
              style={styles.catCard}
              onPress={() => navigate('my-reports')}
              activeOpacity={0.75}
            >
              <View style={styles.catIconBox}>
                <Ionicons name="briefcase-outline" size={22} color="#f97316" />
              </View>
              <Text style={styles.catLabel}>Tất cả hồ sơ</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.catCard}
              onPress={() => navigate('my-reports')}
              activeOpacity={0.75}
            >
              <View style={styles.catIconBox}>
                <Ionicons name="camera-outline" size={22} color="#f97316" />
              </View>
              <Text style={styles.catLabel}>Nộp minh chứng</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.catCard}
              onPress={() => navigate('notifications')}
              activeOpacity={0.75}
            >
              <View style={styles.catIconBox}>
                <Ionicons name="notifications-outline" size={22} color="#f97316" />
              </View>
              <Text style={styles.catLabel}>Thông báo</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Staff Progress Summary */}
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
                pct: totalCount > 0 ? Math.round((processingCount / totalCount) * 100) : 0,
                count: `${processingCount}/${totalCount}`,
              },
              {
                label: 'Hồ sơ mới phân công chờ tiếp nhận',
                pct: totalCount > 0 ? Math.round((receivedCount / totalCount) * 100) : 0,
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
                  <View style={[styles.progressBarFill, { width: `${row.pct}%` }]} />
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Assigned Tickets List */}
        <View style={[styles.paddingHorizontal, { marginTop: 20, marginBottom: 24 }]}>
          <SectionLabel
            title="HỒ SƠ TIẾP NHẬN GẦN ĐÂY"
            action="Xem tất cả →"
            onAction={() => navigate('my-reports')}
          />
          <View style={styles.ticketsList}>
            {assignedTickets.length > 0 ? (
              assignedTickets.slice(0, 6).map((t) => {
                const st = mapBackendStatus(t.status);
                const catName =
                  t.categoryName ||
                  t.subCategories?.[0]?.name ||
                  t.description ||
                  'Hồ sơ sự cố';
                const timeStr = t.createdAt
                  ? formatVietnamDate(t.createdAt, true)
                  : '';
                const iconName = getCategoryIcon(catName);
                const photoUrl =
                  (t.imageUrls && t.imageUrls.length > 0 ? t.imageUrls[0] : null) ||
                  t.imageUrl ||
                  (t.images && t.images[0]);
                const isClosed =
                  st.statusKey === 'done' ||
                  st.statusKey === 'cancelled' ||
                  st.statusKey === 'rejected';
                const isSos =
                  !isClosed &&
                  (Boolean(t.isLifeThreatening ?? (t as any).lifeThreatening) ||
                    lifeThreateningTickets.some((s) => s.id === t.id));

                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[
                      styles.ticketCard,
                      isSos && {
                        backgroundColor: '#fef2f2',
                        borderColor: '#fca5a5',
                        borderWidth: 1.5,
                      },
                    ]}
                    onPress={() => openTicket?.(t.id, t)}
                    activeOpacity={0.75}
                  >
                    <View
                      style={[
                        styles.ticketAccentLine,
                        {
                          backgroundColor: isSos
                            ? '#dc2626'
                            : st.color || '#f97316',
                          width: isSos ? 4 : 3,
                        },
                      ]}
                    />
                    {photoUrl ? (
                      <Image source={{ uri: getMediaThumbnailUrl(photoUrl) }} style={styles.ticketThumbnail} />
                    ) : (
                      <View
                        style={[
                          styles.categoryIconBox,
                          isSos && {
                            backgroundColor: '#fee2e2',
                            borderColor: '#fca5a5',
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={isSos ? 'alert-octagon' : iconName}
                          size={20}
                          color={isSos ? '#dc2626' : '#f97316'}
                        />
                      </View>
                    )}
                    <View style={styles.ticketBody}>
                      {isSos && (
                        <View
                          style={{
                            alignSelf: 'flex-start',
                            backgroundColor: '#dc2626',
                            paddingHorizontal: 6,
                            paddingVertical: 1.5,
                            borderRadius: 5,
                            marginBottom: 3,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 8,
                              fontWeight: '800',
                              color: '#ffffff',
                              letterSpacing: 0.4,
                            }}
                          >
                            KHẨN CẤP (SOS)
                          </Text>
                        </View>
                      )}
                      <Text
                        style={[
                          styles.ticketCategory,
                          isSos && { color: '#991b1b' },
                        ]}
                        numberOfLines={1}
                      >
                        {catName}
                      </Text>
                      <Text style={styles.ticketAddress} numberOfLines={1}>
                        {t.address || 'Chưa xác định vị trí'}
                      </Text>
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
                      <Text style={styles.ticketTime}>{timeStr}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            ) : (
              <View style={styles.emptyCard}>
                <Ionicons name="briefcase-outline" size={32} color="#94a3b8" />
                <Text style={styles.emptyCardText}>
                  Hiện chưa có hồ sơ nào được phân công cho bạn
                </Text>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* Staff Bottom Navigation (No Create Report FAB) */}
      <View style={styles.footerContainer}>
        <View style={styles.bottomTabBar}>
          {[
            { id: 'home', label: 'Tổng quan', icon: 'home-outline' },
            { id: 'my-reports', label: 'Hồ sơ tiếp nhận', icon: 'briefcase-outline' },
            { id: 'profile', label: 'Hồ sơ cá nhân', icon: 'person-outline' },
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
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748b',
    letterSpacing: 0.1,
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
    letterSpacing: 1.2,
  },
  actionBtn: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  actionBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ea580c',
  },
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
    fontSize: 22,
    fontWeight: '800',
    color: '#f97316',
    marginTop: 4,
  },
  statLabel: {
    fontSize: 9,
    color: '#64748b',
    marginTop: 2,
  },
  statSub: {
    fontSize: 8,
    fontWeight: '700',
    color: '#ea580c',
    marginTop: 2,
  },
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
    width: 32,
    height: 32,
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
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 2,
  },
  alertSub: {
    fontSize: 10,
    color: '#7f1d1d',
    marginTop: 2,
  },
  tapeDivider: {
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(249, 115, 22, 0.12)',
  },
  catsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  catCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 6,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  catIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(249, 115, 22, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  catLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
    textAlign: 'center',
  },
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
  ticketsList: {
    gap: 8,
  },
  ticketCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 12,
    gap: 10,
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
    top: 8,
    bottom: 8,
    width: 3,
    backgroundColor: '#f97316',
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  ticketThumbnail: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  categoryIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(249, 115, 22, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(249, 115, 22, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  ticketBody: {
    flex: 1,
  },
  ticketCategory: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  ticketAddress: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 2,
  },
  ticketStatusCol: {
    alignItems: 'flex-end',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 8,
    fontWeight: '800',
  },
  ticketTime: {
    fontSize: 8,
    color: '#94a3b8',
    marginTop: 4,
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    paddingVertical: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyCardText: {
    fontSize: 12,
    color: '#64748b',
  },
  footerContainer: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  bottomTabBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    position: 'relative',
  },
  tabActiveBar: {
    position: 'absolute',
    top: 0,
    width: 32,
    height: 2,
    backgroundColor: '#f97316',
    borderRadius: 1,
  },
  tabLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: '#94a3b8',
    marginTop: 3,
  },
  tabLabelActive: {
    color: '#f97316',
    fontWeight: '700',
  },
});

