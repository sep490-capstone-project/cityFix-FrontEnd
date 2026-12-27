import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
  Image,
  TextInput,
  Animated,
  Alert,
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
  getMediaThumbnailUrl,
  formatVietnamDate,
  formatShortTicketCode,
} from '../../api';
import { subscribeMobileNotifications } from '../../services/websocket';

interface Props {
  navigate: (screen: string, params?: any) => void;
  authUser: AuthUser | null;
  openTicket: (id: string, ticketObj?: ReportedTicket) => void;
  filterRequest?: {
    filter: FilterKey;
    timestamp: number;
  };
}

type FilterKey = 'all' | 'queue' | 'processing' | 'received' | 'done' | 'cancelled';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'queue', label: 'Hàng chờ' },
  { key: 'received', label: 'Đã phân công' },
  { key: 'processing', label: 'Đang xử lý' },
  { key: 'done', label: 'Hoàn thành' },
  { key: 'cancelled', label: 'Đã hủy' },
];


function ReportCardSkeleton() {
  const pulseAnim = React.useRef(new Animated.Value(0.4)).current;

  React.useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.4,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    pulseLoop.start();
    return () => pulseLoop.stop();
  }, [pulseAnim]);

  return (
    <Animated.View style={[styles.skeletonContainer, { opacity: pulseAnim }]}>
      {[1, 2, 3, 4].map((key) => (
        <View key={key} style={styles.skeletonCard}>
          <View style={styles.skeletonAccent} />
          <View style={styles.skeletonThumb} />
          <View style={styles.skeletonBody}>
            <View style={styles.skeletonTitle} />
            <View style={styles.skeletonAddress} />
            <View style={styles.skeletonFooterRow}>
              <View style={styles.skeletonBadge} />
              <View style={styles.skeletonDate} />
            </View>
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

function formatDate(dateString?: string): string {
  if (!dateString) return '';
  return formatVietnamDate(dateString, true);
}

function getCategoryIcon(catName?: string): any {
  const lower = (catName || '').toLowerCase();
  if (lower.includes('đèn') || lower.includes('chiếu sáng')) return 'lightbulb-outline';
  if (lower.includes('cống') || lower.includes('nước') || lower.includes('ngập')) return 'water-outline';
  if (lower.includes('ổ gà') || lower.includes('đường') || lower.includes('mặt đường')) return 'car-wash';
  if (lower.includes('cây') || lower.includes('gãy')) return 'tree';
  if (lower.includes('vỉa hè') || lower.includes('lối đi')) return 'walk';
  if (lower.includes('rác') || lower.includes('vệ sinh')) return 'trash-can-outline';
  return 'alert-circle-outline';
}

function matchesStaffFilter(status: string | undefined, key: FilterKey): boolean {
  if (key === 'all' || key === 'queue') return true;
  const upper = (status || '').trim().toUpperCase();
  if (key === 'received') {
    return upper === 'INITIATED' || upper === 'OPEN' || upper === 'ASSIGNED';
  }
  if (key === 'processing') {
    return upper === 'IN_PROGRESS' || upper === 'RESOLVED';
  }
  if (key === 'done') {
    return upper === 'COMPLETED';
  }
  if (key === 'cancelled') {
    return upper === 'CANCELLED' || upper === 'REJECTED';
  }
  return mapBackendStatus(status).statusKey === key;
}

export default function StaffTicketsScreen({ navigate, authUser, openTicket, filterRequest }: Props) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [tickets, setTickets] = useState<ReportedTicket[]>([]);
  const [queueItems, setQueueItems] = useState<StaffQueuedTicketItem[]>([]);
  const [startingQueueId, setStartingQueueId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTickets = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const [res, queueRes, sosRes] = await Promise.allSettled([
        getStaffAssignedTickets(null, 'all', 0, 50),
        getStaffTicketQueue(),
        getLifeThreateningTickets(null, 0, 20),
      ]);

      if (queueRes.status === 'fulfilled' && Array.isArray(queueRes.value)) {
        setQueueItems(queueRes.value);
      }

      const sosIdSet = new Set<string>();
      if (
        sosRes.status === 'fulfilled' &&
        sosRes.value &&
        Array.isArray(sosRes.value.content)
      ) {
        sosRes.value.content.forEach((s) => {
          const st = (s.status || '').toUpperCase();
          if (s.id && st !== 'COMPLETED' && st !== 'CANCELLED' && st !== 'REJECTED') {
            sosIdSet.add(s.id);
          }
        });
      }

      if (
        res.status === 'fulfilled' &&
        res.value &&
        Array.isArray(res.value.content)
      ) {
        setTickets(
          res.value.content.map((t) => ({
            ...t,
            isLifeThreatening: Boolean(t.isLifeThreatening || sosIdSet.has(t.id)),
          }))
        );
      } else if (res.status === 'rejected') {
        throw res.reason;
      } else {
        setTickets([]);
      }
    } catch (err: any) {
      console.warn('⚠️ Lỗi tải danh sách hồ sơ tiếp nhận:', err);
      setTickets([]);
      setError(err?.message || 'Không thể tải danh sách hồ sơ tiếp nhận từ máy chủ.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeMobileNotifications(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        fetchTickets(false);
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [fetchTickets]);

  useEffect(() => {
    if (filterRequest?.filter) {
      setFilter(filterRequest.filter);
    }
  }, [filterRequest]);

  const queueMapByTicketId = useMemo(() => {
    const map = new Map<string, StaffQueuedTicketItem>();
    queueItems.forEach((item) => {
      if (item?.ticket?.id) map.set(item.ticket.id, item);
    });
    return map;
  }, [queueItems]);

  const handleStartQueueHead = async (ticketId: string) => {
    if (!ticketId || startingQueueId) return;
    setStartingQueueId(ticketId);
    try {
      await startQueuedStaffTicket(ticketId);
      Alert.alert(
        'Đã bắt đầu xử lý',
        `Hồ sơ ${formatShortTicketCode(ticketId)} (#1) đã chuyển sang Đang xử lý.`
      );
      await fetchTickets(false);
    } catch (err: any) {
      Alert.alert(
        'Không thể bắt đầu',
        err?.message || 'Chỉ có thể bắt đầu hồ sơ ở vị trí đầu hàng chờ (#1).'
      );
    } finally {
      setStartingQueueId(null);
    }
  };

  const filtered = useMemo(() => {
    let list =
      filter === 'queue'
        ? queueItems.map((q) => q.ticket)
        : tickets;
    if (filter !== 'all' && filter !== 'queue') {
      list = list.filter((t) => matchesStaffFilter(t.status, filter));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((t) => {
        const cat = (
          t.categoryName ||
          t.subCategories?.[0]?.name ||
          t.description ||
          ''
        ).toLowerCase();
        const addr = (t.address || '').toLowerCase();
        const idStr = (t.id || '').toLowerCase();
        return cat.includes(q) || addr.includes(q) || idStr.includes(q);
      });
    }
    return list;
  }, [tickets, queueItems, filter, searchQuery]);

  function countFor(key: FilterKey) {
    if (key === 'all') return tickets.length;
    if (key === 'queue') return queueItems.length;
    return tickets.filter((t) => matchesStaffFilter(t.status, key)).length;
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topAccentBar} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <View style={styles.orangeIndicator} />
          <Text style={styles.headerTitle}>HỒ SƠ TIẾP NHẬN</Text>
        </View>
        <Text style={styles.headerSub}>
          {authUser?.fullName ?? 'Cán bộ kỹ thuật'} · {tickets.length} hồ sơ được phân công
        </Text>

        {/* Search Input */}
        <View style={styles.searchBar}>
          <Ionicons name="search-outline" size={16} color="#94a3b8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm theo danh mục sự cố, địa chỉ, mã hồ sơ..."
            placeholderTextColor="#94a3b8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color="#94a3b8" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Filter Chips Bar */}
      <View style={styles.filterContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScrollContent}
        >
          {FILTERS.map((f) => {
            const count = countFor(f.key);
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterChip, active ? styles.filterChipActive : null]}
                onPress={() => setFilter(f.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterText, active ? styles.filterTextActive : null]}>
                  {f.label}
                </Text>
                <View style={[styles.countBadge, active ? styles.countBadgeActive : null]}>
                  <Text style={[styles.countText, active ? styles.countTextActive : null]}>
                    {count}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Ticket List Area */}
      <ScrollView
        style={styles.scrollArea}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchTickets(true)}
            colors={['#ea580c']}
            tintColor="#ea580c"
          />
        }
      >
        <View style={styles.contentPadding}>
          {loading && !refreshing ? (
            <ReportCardSkeleton />
          ) : null}

          {error && !loading ? (
            <View style={styles.serverErrorCard}>
              <View style={styles.serverErrorIconBox}>
                <Ionicons name="cloud-offline-outline" size={44} color="#ea580c" />
              </View>
              <Text style={styles.serverErrorTitle}>Hệ thống tạm thời gián đoạn</Text>
              <View style={styles.serverErrorActions}>
                <TouchableOpacity
                  style={styles.serverErrorRetryBtn}
                  onPress={() => fetchTickets(false)}
                  activeOpacity={0.85}
                >
                  <Ionicons name="reload-outline" size={16} color="#ffffff" />
                  <Text style={styles.serverErrorRetryText}>Thử tải lại</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.serverErrorHomeBtn}
                  onPress={() => navigate('home')}
                  activeOpacity={0.8}
                >
                  <Ionicons name="home-outline" size={16} color="#475569" />
                  <Text style={styles.serverErrorHomeText}>Về tổng quan</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {!loading && !error && filtered.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconBox}>
                <Ionicons name="briefcase-outline" size={32} color="#94a3b8" />
              </View>
              <Text style={styles.emptyText}>
                {filter === 'all' && !searchQuery
                  ? 'Hiện chưa có hồ sơ nào được phân công cho bạn'
                  : 'Không tìm thấy hồ sơ phù hợp với bộ lọc'}
              </Text>
            </View>
          ) : null}

          {!loading &&
            filtered.map((t) => {
              const stInfo = mapBackendStatus(t.status);
              const catName =
                t.categoryName ||
                t.subCategories?.[0]?.name ||
                t.description ||
                'Sự cố đô thị';
              const iconName = getCategoryIcon(catName);
              const photoUrl =
                (t.imageUrls && t.imageUrls.length > 0 ? t.imageUrls[0] : null) ||
                t.imageUrl ||
                (t.images && t.images[0]);
              const isResolved = stInfo.statusKey === 'done';
              const isClosed =
                isResolved ||
                stInfo.statusKey === 'cancelled' ||
                stInfo.statusKey === 'rejected';
              const isSos =
                !isClosed &&
                Boolean(t.isLifeThreatening ?? (t as any).lifeThreatening);
              const qEntry = queueMapByTicketId.get(t.id);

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
                  onPress={() => openTicket(t.id, t)}
                  activeOpacity={0.75}
                >
                  <View
                    style={[
                      styles.ticketAccentLine,
                      {
                        backgroundColor: isSos
                          ? '#dc2626'
                          : stInfo.color || '#f97316',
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
                    {qEntry ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          marginBottom: 4,
                        }}
                      >
                        <View
                          style={{
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                            backgroundColor: qEntry.canStart ? '#ea580c' : '#fffbeb',
                            borderWidth: 1,
                            borderColor: qEntry.canStart ? '#ea580c' : '#fde68a',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 9.5,
                              fontWeight: '800',
                              color: qEntry.canStart ? '#ffffff' : '#92400e',
                            }}
                          >
                            {qEntry.canStart
                              ? '▶ ĐẦU HÀNG CHỜ #1'
                              : `⏳ HÀNG CHỜ #${qEntry.queuePosition}`}
                          </Text>
                        </View>
                        {qEntry.canStart ? (
                          <TouchableOpacity
                            disabled={Boolean(startingQueueId)}
                            onPress={() => handleStartQueueHead(t.id)}
                            activeOpacity={0.8}
                            style={{
                              paddingHorizontal: 9,
                              paddingVertical: 3,
                              borderRadius: 7,
                              backgroundColor: '#0f172a',
                              opacity: startingQueueId ? 0.6 : 1,
                            }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '800', color: '#ffffff' }}>
                              {startingQueueId === t.id ? 'Đang mở...' : 'Bắt đầu (#1)'}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ) : null}
                    {isSos && (
                      <View
                        style={{
                          alignSelf: 'flex-start',
                          backgroundColor: '#dc2626',
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: 5,
                          marginBottom: 4,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 8.5,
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
                    <Text style={styles.ticketTime}>{formatDate(t.createdAt)}</Text>
                  </View>

                  <View style={styles.ticketRight}>
                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor: stInfo.bgColor,
                          borderColor: stInfo.borderColor,
                        },
                      ]}
                    >
                      <Text style={[styles.statusText, { color: stInfo.color }]}>
                        {stInfo.statusText}
                      </Text>
                    </View>

                    {!isResolved ? (
                      <View style={styles.processHighlightBadge}>
                        <Ionicons name="camera" size={12} color="#ea580c" />
                        <Text style={styles.processHighlightBadgeText}>Xử lý bước</Text>
                      </View>
                    ) : null}

                    <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                  </View>
                </TouchableOpacity>
              );
            })}
        </View>
      </ScrollView>

      {/* Staff Bottom Navigation */}
      <View style={styles.footerContainer}>
        <View style={styles.bottomTabBar}>
          {[
            { id: 'home', label: 'Tổng quan', icon: 'home-outline' },
            { id: 'my-reports', label: 'Hồ sơ tiếp nhận', icon: 'briefcase-outline' },
            { id: 'profile', label: 'Hồ sơ cá nhân', icon: 'person-outline' },
          ].map((tab) => {
            const active = tab.id === 'my-reports';
            return (
              <TouchableOpacity
                key={tab.id}
                style={styles.tabItem}
                onPress={() => navigate(tab.id)}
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
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 14,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orangeIndicator: {
    width: 4,
    height: 18,
    backgroundColor: '#f97316',
    borderRadius: 2,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: 0.5,
  },
  headerSub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 4,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    color: '#0f172a',
    paddingVertical: 0,
  },
  filterContainer: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingVertical: 10,
  },
  filterScrollContent: {
    paddingHorizontal: 20,
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  filterChipActive: {
    backgroundColor: '#f97316',
    borderColor: '#f97316',
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
  },
  filterTextActive: {
    color: '#ffffff',
  },
  countBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
  },
  countBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  countText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#475569',
  },
  countTextActive: {
    color: '#ffffff',
  },
  scrollArea: {
    flex: 1,
  },
  contentPadding: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 10,
  },
  /* Skeleton Shimmer Loading Bars đồng bộ 100% với Resident */
  skeletonContainer: {
    gap: 12,
    paddingTop: 4,
  },
  skeletonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    gap: 12,
  },
  skeletonAccent: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: '#E2E8F0',
  },
  skeletonThumb: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    marginLeft: 4,
  },
  skeletonBody: {
    flex: 1,
    gap: 8,
  },
  skeletonTitle: {
    width: '70%',
    height: 14,
    borderRadius: 4,
    backgroundColor: '#E2E8F0',
  },
  skeletonAddress: {
    width: '90%',
    height: 11,
    borderRadius: 4,
    backgroundColor: '#F1F5F9',
  },
  skeletonFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  skeletonBadge: {
    width: 65,
    height: 14,
    borderRadius: 4,
    backgroundColor: '#F1F5F9',
  },
  skeletonDate: {
    width: 75,
    height: 10,
    borderRadius: 4,
    backgroundColor: '#F1F5F9',
  },

  loadingContainer: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: '#64748b',
  },
  serverErrorCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  serverErrorIconBox: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#fff7ed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  serverErrorTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
  },
  serverErrorActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  serverErrorRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ea580c',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  serverErrorRetryText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ffffff',
  },
  serverErrorHomeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  serverErrorHomeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  emptyContainer: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyIconBox: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
  },
  ticketCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 12,
    gap: 12,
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
    width: 48,
    height: 48,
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
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 2,
  },
  ticketAddress: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  ticketTime: {
    fontSize: 10,
    color: '#94a3b8',
    marginTop: 4,
  },
  ticketRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 9,
    fontWeight: '800',
  },
  processHighlightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  processHighlightBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ea580c',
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

