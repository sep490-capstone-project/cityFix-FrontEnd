import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  StatusBar,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
  TextInput,
  Keyboard,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  ReportedTicket,
  mapBackendStatus,
  getTicketById,
  StaffTicketStep,
  StaffTicketStepEvidence,
  getStaffTicketSteps,
  updateStaffTicketStatus,
  createStaffRequest,
  checkStepReadiness,
  getMediaThumbnailUrl,
  formatVietnamDateTime,
  formatShortTicketCode,
} from '../../api';
import { AuthUser } from '../LoginScreen';
import EvidenceStampModal from './EvidenceStampModal';
import { subscribeMobileNotifications } from '../../services/websocket';

interface Props {
  ticketId: string | null;
  ticketData?: ReportedTicket | null;
  authUser?: AuthUser | null;
  goBack: () => void;
  navigate: (s: string) => void;
}

interface StaffTicketView {
  id: string;
  category: string;
  address: string;
  submittedAt: string;
  locationMethod: 'AUTO_GPS' | 'MANUAL_PIN';
  agency: string;
  deadline: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: string;
  statusKey: 'processing' | 'received' | 'done' | 'rejected' | 'cancelled';
  description: string;
  imageUrl: string;
  imageUrls: string[];
  rawStatus?: string;
}

const STATUS_MAP = {
  processing: {
    label: 'Đang xử lý',
    color: '#ea580c',
    bg: 'rgba(249, 115, 22, 0.08)',
    border: 'rgba(249, 115, 22, 0.25)',
  },
  received: {
    label: 'Đã tiếp nhận',
    color: '#64748b',
    bg: '#f8fafc',
    border: '#e2e8f0',
  },
  done: {
    label: 'Hoàn thành',
    color: '#16a34a',
    bg: '#f0fdf4',
    border: '#bbf7d0',
  },
  rejected: {
    label: 'Từ chối',
    color: '#dc2626',
    bg: '#fef2f2',
    border: '#fca5a5',
  },
  cancelled: {
    label: 'Đã hủy',
    color: '#64748b',
    bg: '#f1f5f9',
    border: '#cbd5e1',
  },
};

const SEVERITY_MAP = {
  LOW: { label: 'Thấp', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  MEDIUM: {
    label: 'Trung bình',
    color: '#ea580c',
    bg: 'rgba(249, 115, 22, 0.08)',
    border: 'rgba(249, 115, 22, 0.25)',
  },
  HIGH: { label: 'Cao', color: '#dc2626', bg: '#fef2f2', border: '#fca5a5' },
  CRITICAL: {
    label: 'Khẩn cấp',
    color: '#991b1b',
    bg: '#fee2e2',
    border: '#f87171',
  },
};

function getTimeline(statusKey: string) {
  if (statusKey === 'cancelled') {
    return [
      {
        key: 'received',
        label: 'Đã tiếp nhận',
        desc: 'Hệ thống đã ghi nhận hồ sơ sự cố',
        done: true,
        active: false,
      },
      {
        key: 'cancelled',
        label: 'Đã hủy',
        desc: 'Hồ sơ xử lý đã bị hủy',
        done: true,
        active: true,
      },
    ];
  }
  if (statusKey === 'rejected') {
    return [
      {
        key: 'received',
        label: 'Đã tiếp nhận',
        desc: 'Hệ thống đã ghi nhận hồ sơ sự cố',
        done: true,
        active: false,
      },
      {
        key: 'rejected',
        label: 'Từ chối',
        desc: 'Sự cố không thuộc diện xử lý',
        done: true,
        active: true,
      },
    ];
  }
  const steps = [
    {
      key: 'received',
      label: 'Đã tiếp nhận',
      desc: 'Hồ sơ đã được phân công xử lý',
    },
    {
      key: 'processing',
      label: 'Đang xử lý hiện trường',
      desc: 'Cán bộ kỹ thuật đang thực hiện các bước xử lý & nộp minh chứng',
    },
    {
      key: 'done',
      label: 'Hoàn thành',
      desc: 'Sự cố đã được khắc phục hoàn tất',
    },
  ];
  const activeIdx = statusKey === 'done' ? 2 : statusKey === 'processing' ? 1 : 0;
  return steps.map((s, i) => ({
    ...s,
    done: i <= activeIdx,
    active: i === activeIdx,
  }));
}

export default function StaffTicketDetailScreen({
  ticketId,
  ticketData: initialTicketData,
  authUser,
  goBack,
}: Props) {
  const [ticketData, setTicketData] = useState<ReportedTicket | null>(
    initialTicketData || null
  );
  const [loading, setLoading] = useState<boolean>(
    !initialTicketData && Boolean(ticketId) && !ticketId?.startsWith('CF-')
  );

  // Staff workflow states
  const [staffSteps, setStaffSteps] = useState<StaffTicketStep[]>(
    (initialTicketData?.steps as StaffTicketStep[]) || []
  );
  const [updatingStepId, setUpdatingStepId] = useState<string | null>(null);
  const [evidenceModalVisible, setEvidenceModalVisible] = useState(false);
  const [evidenceTargetStepId, setEvidenceTargetStepId] = useState<string>('');
  const [requestModalVisible, setRequestModalVisible] = useState(false);
  const [requestStepId, setRequestStepId] = useState<string>('');
  const [requestTitle, setRequestTitle] = useState<string>('');
  const [requestContent, setRequestContent] = useState<string>('');
  const [submittingRequest, setSubmittingRequest] = useState<boolean>(false);

  // Image gallery states
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);

  useEffect(() => {
    setSelectedImageIndex(0);
  }, [ticketData?.id, ticketId]);

  useEffect(() => {
    if (initialTicketData) {
      setTicketData(initialTicketData);
      setLoading(false);
    }

    const targetId = initialTicketData?.id || (initialTicketData as any)?.ticketId || ticketId;
    if (targetId && !String(targetId).startsWith('CF-')) {
      let isMounted = true;
      if (!initialTicketData) {
        setLoading(true);
      }
      getTicketById(String(targetId))
        .then((fetched) => {
          if (isMounted && fetched) {
            setTicketData((prev) => {
              if (!prev) return fetched;
              const prevSteps = Array.isArray(prev.steps) ? prev.steps : [];
              const fetchedSteps = Array.isArray(fetched.steps) ? fetched.steps : [];
              return {
                ...prev,
                ...fetched,
                steps: prevSteps.length >= fetchedSteps.length ? prev.steps : fetched.steps,
              };
            });
          }
        })
        .catch((err) => {
          console.warn('Lỗi tải chi tiết hồ sơ từ server:', err);
        })
        .finally(() => {
          if (isMounted) setLoading(false);
        });

      return () => {
        isMounted = false;
      };
    }
  }, [ticketId, initialTicketData]);

  // Tải danh sách steps mới nhất cho vé
  useEffect(() => {
    const targetId = ticketData?.id || ticketId;
    if (!targetId || targetId.startsWith('CF-')) return;

    let mounted = true;
    getStaffTicketSteps(targetId)
      .then((fetchedSteps) => {
        if (mounted && Array.isArray(fetchedSteps) && fetchedSteps.length > 0) {
          setStaffSteps(fetchedSteps);
          setTicketData((prev) =>
            prev ? { ...prev, steps: fetchedSteps as any } : prev
          );
        }
      })
      .catch((e) => console.log('Fetch staff ticket steps note:', e?.message));

    return () => {
      mounted = false;
    };
  }, [ticketData?.id, ticketId]);

  // Tự động đồng bộ bước xử lý và trạng thái hồ sơ khi nhận thông báo STOMP mới
  useEffect(() => {
    const activeId = ticketData?.id || ticketId;
    if (!activeId || activeId.startsWith('CF-')) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeMobileNotifications((incoming) => {
      if (incoming.ticketId && incoming.ticketId !== activeId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        getStaffTicketSteps(activeId)
          .then((fetchedSteps) => {
            if (Array.isArray(fetchedSteps) && fetchedSteps.length > 0) {
              setStaffSteps(fetchedSteps);
              setTicketData((prev) =>
                prev ? { ...prev, steps: fetchedSteps as any } : prev
              );
            }
          })
          .catch(() => {});
        getTicketById(activeId)
          .then((fetched) => {
            if (fetched) {
              setTicketData((prev) => {
                if (!prev) return fetched;
                const prevSteps = Array.isArray(prev.steps) ? prev.steps : [];
                const fetchedSteps = Array.isArray(fetched.steps) ? fetched.steps : [];
                return {
                  ...prev,
                  ...fetched,
                  steps: prevSteps.length >= fetchedSteps.length ? prev.steps : fetched.steps,
                };
              });
            }
          })
          .catch(() => {});
      }, 800);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [ticketData?.id, ticketId]);

  const stInfo = mapBackendStatus(ticketData?.status);
  const resolvedImages: string[] = (
    (ticketData?.imageUrls &&
    Array.isArray(ticketData.imageUrls) &&
    ticketData.imageUrls.length > 0
      ? ticketData.imageUrls
      : null) ||
    (ticketData?.images &&
    Array.isArray(ticketData.images) &&
    ticketData.images.length > 0
      ? ticketData.images
      : null) ||
    (ticketData?.imageUrl ? [ticketData.imageUrl] : [])
  ).filter(Boolean);

  const ticket: StaffTicketView = {
    id: ticketData?.id || ticketId || '',
    category:
      ticketData?.categoryName ||
      ticketData?.subCategories?.[0]?.name ||
      ticketData?.description ||
      'Hồ sơ sự cố đô thị',
    address: ticketData?.address || 'Chưa xác định vị trí',
    submittedAt: ticketData?.createdAt
      ? formatVietnamDateTime(ticketData.createdAt)
      : 'Vừa xong',
    locationMethod:
      ticketData?.locationMethod === 'MANUAL_ENTRY' ? 'MANUAL_PIN' : 'AUTO_GPS',
    agency: ticketData?.departmentName || 'Cơ quan phụ trách kỹ thuật',
    deadline: ticketData?.deadline
      ? formatVietnamDateTime(ticketData.deadline)
      : 'Theo quy trình SLA',
    severity: ((
      ticketData?.priority ||
      ticketData?.severity ||
      'MEDIUM'
    ).toUpperCase() as any),
    status: stInfo.statusText,
    statusKey: stInfo.statusKey,
    description: ticketData?.description || 'Không có mô tả chi tiết.',
    imageUrl: resolvedImages[0] || '',
    imageUrls: resolvedImages,
    rawStatus: ticketData?.status,
  };

  // Hiển thị toàn bộ tất cả các bước của hồ sơ (không ẩn các bước do cán bộ khác phụ trách)
  const myStaffSteps = staffSteps;

  const handleStaffStepStatusChange = async (
    stepInstanceId: string,
    targetStatus: string,
    stepLabel?: string
  ) => {
    const targetId = ticketData?.id || ticket.id;
    if (!targetId || !stepInstanceId) return;

    try {
      setUpdatingStepId(stepInstanceId);
      const note = `Cập nhật bước "${stepLabel || 'Xử lý hiện trường'}" sang ${targetStatus}`;
      const updated = await updateStaffTicketStatus(
        targetId,
        targetStatus,
        note,
        stepInstanceId
      );

      const nextSteps = staffSteps.map((st) => {
        const sId = st.id || st.ticketStepId || st.stepId;
        if (sId === stepInstanceId) {
          return { ...st, status: targetStatus };
        }
        return st;
      });
      setStaffSteps(nextSteps);

      const allDone =
        nextSteps.length > 0 &&
        nextSteps.every((s) => s.status === 'RESOLVED' || s.status === 'COMPLETED');

      setTicketData((prev) =>
        prev
          ? {
              ...prev,
              ...updated,
              steps: nextSteps as any,
              status: allDone
                ? 'RESOLVED'
                : prev.status === 'ASSIGNED' && targetStatus === 'IN_PROGRESS'
                ? 'IN_PROGRESS'
                : updated?.status || prev.status,
            }
          : prev
      );

      Alert.alert(
        'Đã cập nhật',
        `Trạng thái bước đã chuyển sang "${
          targetStatus === 'IN_PROGRESS'
            ? 'Đang xử lý'
            : targetStatus === 'RESOLVED'
            ? 'Đã giải quyết'
            : targetStatus === 'COMPLETED'
            ? 'Hoàn thành'
            : 'Đã cập nhật'
        }".`
      );
    } catch (err: any) {
      Alert.alert('Lỗi cập nhật', err?.message || 'Đã có lỗi xảy ra khi cập nhật trạng thái bước xử lý.');
    } finally {
      setUpdatingStepId(null);
    }
  };

  const handleOpenEvidenceModal = (stepId?: string) => {
    if (stepId) {
      setEvidenceTargetStepId(stepId);
    } else if (myStaffSteps.length > 0) {
      const def =
        myStaffSteps.find(
          (s) =>
            s.status === 'IN_PROGRESS' ||
            s.status === 'ASSIGNED' ||
            s.status === 'PENDING'
        ) || myStaffSteps[0];
      setEvidenceTargetStepId(def.id || def.ticketStepId || def.stepId || '');
    } else if (staffSteps.length > 0) {
      const def =
        staffSteps.find(
          (s) =>
            s.status === 'IN_PROGRESS' ||
            s.status === 'ASSIGNED' ||
            s.status === 'PENDING'
        ) || staffSteps[0];
      setEvidenceTargetStepId(def.id || def.ticketStepId || def.stepId || '');
    }
    setEvidenceModalVisible(true);
  };

  const handleEvidenceUploaded = (
    stepId: string,
    uploadedEvidences: StaffTicketStepEvidence[]
  ) => {
    const nextSteps = staffSteps.map((st) => {
      const sId = st.id || st.ticketStepId || st.stepId;
      if (sId === stepId) {
        return {
          ...st,
          evidences:
            uploadedEvidences && uploadedEvidences.length > 0
              ? [...(st.evidences || []), ...uploadedEvidences]
              : st.evidences,
        };
      }
      return st;
    });
    setStaffSteps(nextSteps);
    setTicketData((prev) => (prev ? { ...prev, steps: nextSteps as any } : prev));
  };

  const handleOpenRequestModal = (stepId?: string, defaultTitle?: string) => {
    setRequestStepId(stepId || '');
    setRequestTitle(defaultTitle || '');
    setRequestContent('');
    setRequestModalVisible(true);
  };

  const handleSubmitStaffRequest = async () => {
    const targetTicketId = ticketData?.id || ticket.id;
    if (!targetTicketId) {
      Alert.alert('Lỗi hồ sơ', 'Không tìm thấy mã hồ sơ để gửi yêu cầu.');
      return;
    }
    if (!requestTitle.trim() || requestTitle.trim().length < 5) {
      Alert.alert('Tiêu đề chưa hợp lệ', 'Vui lòng nhập tóm tắt nội dung vướng mắc cần hỗ trợ (tối thiểu 5 ký tự).');
      return;
    }
    if (!requestContent.trim() || requestContent.trim().length < 10) {
      Alert.alert('Nội dung chưa hợp lệ', 'Vui lòng mô tả chi tiết lý do hoặc vướng mắc thực tế gửi đến Quản lý (tối thiểu 10 ký tự).');
      return;
    }

    try {
      setSubmittingRequest(true);
      await createStaffRequest({
        ticketId: ticketData?.id || ticket.id,
        stepId: requestStepId || undefined,
        title: requestTitle.trim(),
        content: requestContent.trim(),
      });
      setRequestModalVisible(false);
      Alert.alert(
        'Đã gửi yêu cầu',
        'Yêu cầu của bạn đã được gửi tới Quản lý phụ trách thành công!'
      );
    } catch (err: any) {
      Alert.alert('Gửi yêu cầu thất bại', err?.message || 'Không thể chuyển yêu cầu tới Quản lý lúc này. Vui lòng thử lại sau.');
    } finally {
      setSubmittingRequest(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.notFoundContainer}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="large" color="#f97316" />
        <Text style={[styles.notFoundText, { marginTop: 16 }]}>
          Đang tải hồ sơ tiếp nhận...
        </Text>
      </View>
    );
  }

  if (!ticketId && !ticketData) {
    return (
      <View style={styles.notFoundContainer}>
        <StatusBar barStyle="dark-content" />
        <Ionicons name="briefcase-outline" size={48} color="#94a3b8" />
        <Text style={styles.notFoundText}>Không tìm thấy thông tin hồ sơ</Text>
        <TouchableOpacity style={styles.goBackBtn} onPress={goBack}>
          <Text style={styles.goBackBtnText}>← Quay lại danh sách</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isTicketCompleted =
    (ticketData?.status || '').toUpperCase() === 'COMPLETED' ||
    ticket.statusKey === 'done';
  const st = STATUS_MAP[ticket.statusKey] || STATUS_MAP.received;
  const sev = SEVERITY_MAP[ticket.severity] || SEVERITY_MAP.MEDIUM;
  const timeline = getTimeline(ticket.statusKey);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topAccentBar} />

      {/* Top Header Bar */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={goBack}>
          <Ionicons name="arrow-back" size={20} color="#ea580c" />
        </TouchableOpacity>
        <View style={styles.headerTitleCol}>
          <Text style={styles.headerTitleText}>Chi tiết hồ sơ</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {ticket.category || 'Thông tin hồ sơ'}
          </Text>
        </View>
        <View
          style={[
            styles.statusBadgeHeader,
            { backgroundColor: st.bg, borderColor: st.border },
          ]}
        >
          <View style={[styles.statusDot, { backgroundColor: st.color }]} />
          <Text style={[styles.statusBadgeText, { color: st.color }]}>
            {ticket.status || st.label}
          </Text>
        </View>
      </View>

      {/* Scrollable Content */}
      <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
        <View style={styles.contentPadding}>
          {/* Hero Image Card / Gallery */}
          {ticket.imageUrls && ticket.imageUrls.length > 0 ? (
            <View style={styles.heroSection}>
              <TouchableOpacity
                style={styles.heroCard}
                activeOpacity={0.9}
                onPress={() =>
                  setFullscreenImage(
                    getMediaThumbnailUrl(
                      ticket.imageUrls?.[selectedImageIndex] || ticket.imageUrl
                    )
                  )
                }
              >
                <Image
                  source={{
                    uri: getMediaThumbnailUrl(
                      ticket.imageUrls[selectedImageIndex] || ticket.imageUrl
                    ),
                  }}
                  style={styles.heroImage}
                  resizeMode="cover"
                />
                <View style={styles.imageOverlay} />

                {ticket.imageUrls.length > 1 && (
                  <View style={styles.imageCounterBadge}>
                    <Ionicons name="images-outline" size={13} color="#ffffff" />
                    <Text style={styles.imageCounterText}>
                      {selectedImageIndex + 1}/{ticket.imageUrls.length}
                    </Text>
                  </View>
                )}

                <View style={styles.expandHintBadge}>
                  <Ionicons name="scan-outline" size={14} color="#ffffff" />
                </View>

                <View
                  style={[
                    styles.severityBadge,
                    { backgroundColor: sev.bg, borderColor: sev.border },
                  ]}
                >
                  <Text style={[styles.severityText, { color: sev.color }]}>
                    ĐỘ ƯU TIÊN: {sev.label.toUpperCase()}
                  </Text>
                </View>
              </TouchableOpacity>

              {ticket.imageUrls.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.thumbnailStrip}
                >
                  {ticket.imageUrls.map((url, idx) => {
                    const isSelected = idx === selectedImageIndex;
                    return (
                      <TouchableOpacity
                        key={idx}
                        style={[
                          styles.thumbnailItem,
                          isSelected && styles.thumbnailItemActive,
                        ]}
                        onPress={() => setSelectedImageIndex(idx)}
                        activeOpacity={0.8}
                      >
                        <Image
                          source={{ uri: getMediaThumbnailUrl(url) }}
                          style={styles.thumbnailImg}
                          resizeMode="cover"
                        />
                        {isSelected && <View style={styles.thumbnailActiveBorder} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          ) : (
            <View style={styles.noImageCard}>
              <View style={styles.noImageIconBox}>
                <Ionicons name="image-outline" size={32} color="#94a3b8" />
              </View>
              <Text style={styles.noImageTitle}>Không có hình ảnh hiện trường ban đầu</Text>
              <Text style={styles.noImageSub}>
                Hồ sơ không đính kèm ảnh khi tiếp nhận
              </Text>
              <View style={styles.noImageMetaRow}>
                <View
                  style={[
                    styles.severityBadgeInline,
                    { backgroundColor: sev.bg, borderColor: sev.border },
                  ]}
                >
                  <Text style={[styles.severityText, { color: sev.color }]}>
                    ĐỘ ƯU TIÊN: {sev.label.toUpperCase()}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* General Information Card */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.orangeIndicator} />
              <Text style={styles.cardTitle}>THÔNG TIN CHUNG</Text>
            </View>
            <View style={styles.infoList}>
              {[
                { label: 'Mã hồ sơ', value: formatShortTicketCode(ticket.id) },
                { label: 'Danh mục sự cố', value: ticket.category },
                { label: 'Địa chỉ hiện trường', value: ticket.address },
                { label: 'Thời gian gửi', value: ticket.submittedAt },
                {
                  label: 'Định vị',
                  value:
                    ticketData?.latitude && ticketData?.longitude
                      ? `${Number(ticketData.latitude).toFixed(5)}, ${Number(
                          ticketData.longitude
                        ).toFixed(5)}`
                      : ticket.locationMethod === 'AUTO_GPS'
                      ? 'GPS tự động'
                      : 'Ghim thủ công',
                },
                { label: 'Cơ quan phụ trách', value: ticket.agency },
                { label: 'Thời hạn xử lý', value: ticket.deadline },
                ...(!ticketData?.isAnonymous &&
                (ticketData?.creatorFullName || (ticketData as any)?.reporterName)
                  ? [
                      {
                        label: 'Người phản ánh',
                        value:
                          ticketData?.creatorFullName ||
                          (ticketData as any)?.reporterName ||
                          'Người dân',
                      },
                      ...(ticketData?.creatorPhoneNumber ||
                      (ticketData as any)?.reporterPhone
                        ? [
                            {
                              label: 'Số điện thoại',
                              value:
                                ticketData?.creatorPhoneNumber ||
                                (ticketData as any)?.reporterPhone ||
                                '',
                            },
                          ]
                        : []),
                    ]
                  : []),
              ].map((row, idx) => (
                <View key={idx} style={styles.infoRow}>
                  <Text style={styles.infoLabel}>{row.label}</Text>
                  <Text style={styles.infoValue}>{row.value}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Incident Description */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.orangeIndicator} />
              <Text style={styles.cardTitle}>MÔ TẢ SỰ CỐ</Text>
            </View>
            <View style={styles.cardBody}>
              <Text style={styles.descriptionText}>{ticket.description}</Text>
            </View>
          </View>

          {/* KHỐI XỬ LÝ BƯỚC CỦA CHỦ TÀI KHOẢN STAFF */}
          {(() => {
            const completedStepsCount = myStaffSteps.filter(
              (s) => s.status === 'RESOLVED' || s.status === 'COMPLETED'
            ).length;
            const progressPercent =
              myStaffSteps.length > 0
                ? Math.round((completedStepsCount / myStaffSteps.length) * 100)
                : 0;

            return (
              <View style={styles.card}>
                <View style={[styles.cardHeader, { justifyContent: 'space-between' }]}>
                  <View style={styles.cardHeaderTitleWrap}>
                    <View style={styles.orangeIndicator} />
                    <Text style={styles.cardTitle}>
                      QUY TRÌNH XỬ LÝ ({myStaffSteps.length} BƯỚC)
                    </Text>
                  </View>
                  {myStaffSteps.length > 0 ? (
                    <View style={styles.staffProgressBadge}>
                      <Ionicons
                        name="checkmark-done-outline"
                        size={12}
                        color="#ea580c"
                      />
                      <Text style={styles.staffProgressBadgeText}>
                        {completedStepsCount}/{myStaffSteps.length} xong
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.workflowCardBody}>
                  {/* Thanh tiến độ tổng thể màu cam */}
                  {myStaffSteps.length > 0 ? (
                    <View style={styles.workflowProgressTrack}>
                      <View
                        style={[
                          styles.workflowProgressFill,
                          { width: `${progressPercent}%` },
                        ]}
                      />
                    </View>
                  ) : null}

                  {/* Thanh nút thao tác nhanh cho Staff */}
                  {!isTicketCompleted ? (
                    <View style={styles.staffTopActionRow}>
                      <TouchableOpacity
                        style={styles.staffPrimaryBtn}
                        onPress={() => handleOpenEvidenceModal()}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="camera" size={16} color="#ffffff" />
                        <Text style={styles.staffPrimaryBtnText} numberOfLines={1}>
                          Chụp & Nộp minh chứng
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.staffSecondaryBtn}
                        onPress={() =>
                          handleOpenRequestModal(
                            undefined,
                            `Hỗ trợ xử lý hồ sơ #${String(ticket.id).slice(0, 8)}`
                          )
                        }
                        activeOpacity={0.85}
                      >
                        <Ionicons
                          name="paper-plane-outline"
                          size={15}
                          color="#ea580c"
                        />
                        <Text style={styles.staffSecondaryBtnText} numberOfLines={1}>
                          Báo Quản lý
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {myStaffSteps.length === 0 ? (
                    <View style={styles.staffEmptyStepsBox}>
                      <View style={styles.staffEmptyIconWrap}>
                        <Ionicons
                          name="clipboard-outline"
                          size={24}
                          color="#ea580c"
                        />
                      </View>
                      <Text style={styles.staffEmptyStepsText}>
                        Hồ sơ chưa có bước quy trình nào được phân công cho tài khoản của bạn.
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.staffStepList}>
                      {myStaffSteps.map((stItem, idx) => {
                        const stepInstanceId =
                          stItem.id || stItem.ticketStepId || stItem.stepId || '';
                        const rawStepLabel = (
                          stItem.stepName ||
                          stItem.name ||
                          stItem.title ||
                          stItem.notes ||
                          `Bước ${idx + 1}`
                        ).trim();
                        const stepLabel = rawStepLabel
                          ? rawStepLabel.charAt(0).toUpperCase() + rawStepLabel.slice(1)
                          : `Bước ${idx + 1}`;
                        const stepStatus = (stItem.status || 'PENDING').toUpperCase();
                        const isStepDone =
                          stepStatus === 'RESOLVED' || stepStatus === 'COMPLETED';
                        const isStepInProgress = stepStatus === 'IN_PROGRESS';
                        const readiness = checkStepReadiness(stItem, staffSteps);
                        const isUpdatingThis = updatingStepId === stepInstanceId;

                        return (
                          <View
                            key={stepInstanceId || idx}
                            style={[
                              styles.staffStepItemCard,
                              isStepDone && styles.staffStepItemDone,
                              isStepInProgress && styles.staffStepItemActive,
                            ]}
                          >
                            {/* Dòng tiêu đề bước */}
                            <View style={styles.staffStepHeaderRow}>
                              <View
                                style={[
                                  styles.staffStepNumBox,
                                  isStepDone
                                    ? styles.staffStepNumBoxDone
                                    : isStepInProgress
                                    ? styles.staffStepNumBoxActive
                                    : styles.staffStepNumBoxPending,
                                ]}
                              >
                                {isStepDone ? (
                                  <Ionicons
                                    name="checkmark"
                                    size={15}
                                    color="#ffffff"
                                  />
                                ) : (
                                  <Text
                                    style={[
                                      styles.staffStepNumText,
                                      !isStepInProgress &&
                                        styles.staffStepNumTextPending,
                                    ]}
                                  >
                                    {idx + 1}
                                  </Text>
                                )}
                              </View>

                              <View style={{ flex: 1 }}>
                                <Text style={styles.staffStepTitleText}>
                                  {stepLabel}
                                </Text>
                              </View>

                              <View
                                style={[
                                  styles.staffStepStatusPill,
                                  isStepDone
                                    ? styles.staffStepStatusPillDone
                                    : isStepInProgress
                                    ? styles.staffStepStatusPillActive
                                    : styles.staffStepStatusPillPending,
                                ]}
                              >
                                {isStepInProgress ? (
                                  <View style={styles.staffStepStatusDot} />
                                ) : null}
                                <Text
                                  style={[
                                    styles.staffStepStatusPillText,
                                    isStepDone
                                      ? styles.staffStepStatusTextDone
                                      : isStepInProgress
                                      ? styles.staffStepStatusTextActive
                                      : styles.staffStepStatusTextPending,
                                  ]}
                                >
                                  {isStepDone
                                    ? 'ĐÃ XONG'
                                    : isStepInProgress
                                    ? 'ĐANG XỬ LÝ'
                                    : 'CHỜ XỬ LÝ'}
                                </Text>
                              </View>
                            </View>

                            {/* Khối thông tin người phụ trách & điều kiện sẵn sàng */}
                            <View
                              style={[
                                styles.staffStepMetaBox,
                                isStepInProgress && styles.staffStepMetaBoxActive,
                              ]}
                            >
                              <View style={styles.staffStepMetaRow}>
                                <Ionicons
                                  name="person-outline"
                                  size={13}
                                  color={isStepInProgress ? '#ea580c' : '#64748b'}
                                />
                                <Text style={styles.staffStepAssigneeText} numberOfLines={1}>
                                  Phụ trách:{' '}
                                  <Text style={styles.staffStepAssigneeName}>
                                    {readiness.assigneeName}
                                  </Text>
                                </Text>
                              </View>

                              {!isStepDone ? (
                                <View style={styles.staffStepMetaRow}>
                                  <Ionicons
                                    name={
                                      readiness.canDoNow
                                        ? 'flash-outline'
                                        : 'time-outline'
                                    }
                                    size={13}
                                    color={readiness.canDoNow ? '#f97316' : '#64748b'}
                                  />
                                  <Text
                                    style={[
                                      styles.staffReadinessText,
                                      readiness.canDoNow
                                        ? styles.staffReadinessTextReady
                                        : styles.staffReadinessTextWait,
                                    ]}
                                  >
                                    {readiness.canDoNow
                                      ? 'Sẵn sàng thực hiện ngay'
                                      : `Chờ hoàn tất: ${readiness.pendingDependencies
                                          .map((d) => d.name)
                                          .join(', ')}`}
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            {/* Các nút thao tác giải quyết bước (bố cục lưới 2 cột cân đối, đồng bộ màu cam) */}
                            {!isTicketCompleted && stepStatus !== 'COMPLETED' ? (
                              <View style={styles.staffStepActionsContainer}>
                                {/* Hàng thao tác chính chuyển trạng thái bước */}
                                {isStepInProgress ? (
                                  <TouchableOpacity
                                    style={styles.staffStepPrimaryFullBtn}
                                    disabled={isUpdatingThis}
                                    activeOpacity={0.85}
                                    onPress={() =>
                                      handleStaffStepStatusChange(
                                        stepInstanceId,
                                        'RESOLVED',
                                        stepLabel
                                      )
                                    }
                                  >
                                    {isUpdatingThis ? (
                                      <ActivityIndicator
                                        size="small"
                                        color="#ffffff"
                                      />
                                    ) : (
                                      <>
                                        <Ionicons
                                          name="checkmark-circle"
                                          size={16}
                                          color="#ffffff"
                                        />
                                        <Text
                                          style={styles.staffStepPrimaryFullBtnText}
                                          numberOfLines={1}
                                        >
                                          Hoàn thành bước này
                                        </Text>
                                      </>
                                    )}
                                  </TouchableOpacity>
                                ) : !isStepDone ? (
                                  <View style={styles.staffStepActionRowGrid}>
                                    <TouchableOpacity
                                      style={styles.staffStepBtnStart}
                                      disabled={isUpdatingThis}
                                      activeOpacity={0.85}
                                      onPress={() =>
                                        handleStaffStepStatusChange(
                                          stepInstanceId,
                                          'IN_PROGRESS',
                                          stepLabel
                                        )
                                      }
                                    >
                                      {isUpdatingThis ? (
                                        <ActivityIndicator
                                          size="small"
                                          color="#ea580c"
                                        />
                                      ) : (
                                        <>
                                          <Ionicons
                                            name="play-circle-outline"
                                            size={15}
                                            color="#ea580c"
                                          />
                                          <Text
                                            style={styles.staffStepBtnStartText}
                                            numberOfLines={1}
                                          >
                                            Bắt đầu bước
                                          </Text>
                                        </>
                                      )}
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                      style={styles.staffStepBtnResolveOutline}
                                      disabled={isUpdatingThis}
                                      activeOpacity={0.85}
                                      onPress={() =>
                                        handleStaffStepStatusChange(
                                          stepInstanceId,
                                          'RESOLVED',
                                          stepLabel
                                        )
                                      }
                                    >
                                      {isUpdatingThis ? (
                                        <ActivityIndicator
                                          size="small"
                                          color="#c2410c"
                                        />
                                      ) : (
                                        <>
                                          <Ionicons
                                            name="checkmark-circle-outline"
                                            size={15}
                                            color="#c2410c"
                                          />
                                          <Text
                                            style={
                                              styles.staffStepBtnResolveOutlineText
                                            }
                                            numberOfLines={1}
                                          >
                                            Hoàn thành
                                          </Text>
                                        </>
                                      )}
                                    </TouchableOpacity>
                                  </View>
                                ) : null}

                                {/* Hàng thao tác phụ: Chụp hiện trường & Báo vướng mắc (2 cột đều nhau) */}
                                <View style={styles.staffStepActionRowGrid}>
                                  <TouchableOpacity
                                    style={[
                                      styles.staffStepSubBtnCamera,
                                      isStepInProgress &&
                                        styles.staffStepSubBtnCameraActive,
                                    ]}
                                    activeOpacity={0.85}
                                    onPress={() =>
                                      handleOpenEvidenceModal(stepInstanceId)
                                    }
                                  >
                                    <Ionicons
                                      name="camera-outline"
                                      size={15}
                                      color="#ea580c"
                                    />
                                    <Text
                                      style={styles.staffStepSubBtnCameraText}
                                      numberOfLines={1}
                                    >
                                      {isStepDone
                                        ? 'Bổ sung ảnh'
                                        : 'Chụp hiện trường'}
                                    </Text>
                                  </TouchableOpacity>

                                  <TouchableOpacity
                                    style={styles.staffStepSubBtnReport}
                                    activeOpacity={0.85}
                                    onPress={() =>
                                      handleOpenRequestModal(
                                        stepInstanceId,
                                        `Yêu cầu hỗ trợ bước: ${stepLabel}`
                                      )
                                    }
                                  >
                                    <Ionicons
                                      name="chatbubble-ellipses-outline"
                                      size={14}
                                      color="#475569"
                                    />
                                    <Text
                                      style={styles.staffStepSubBtnReportText}
                                      numberOfLines={1}
                                    >
                                      Báo vướng mắc
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              </View>
                            ) : null}

                            {/* Danh sách ảnh bằng chứng đã nộp của bước này */}
                            {stItem.evidences && stItem.evidences.length > 0 ? (
                              <View style={styles.staffStepEvidenceBox}>
                                <View style={styles.staffStepEvidenceHeader}>
                                  <Ionicons
                                    name="images-outline"
                                    size={13}
                                    color="#ea580c"
                                  />
                                  <Text style={styles.staffStepEvidenceLabel}>
                                    Minh chứng đã nộp ({stItem.evidences.length} ảnh)
                                  </Text>
                                </View>
                                <ScrollView
                                  horizontal
                                  showsHorizontalScrollIndicator={false}
                                  contentContainerStyle={{ gap: 8, marginTop: 6 }}
                                >
                                  {stItem.evidences.map((ev, evIdx) => (
                                    <TouchableOpacity
                                      key={ev.evidenceId || evIdx}
                                      style={styles.staffEvidenceThumbWrap}
                                      onPress={() => setFullscreenImage(ev.imageUrl)}
                                      activeOpacity={0.85}
                                    >
                                      <Image
                                        source={{ uri: ev.imageUrl }}
                                        style={styles.staffEvidenceThumb}
                                        resizeMode="cover"
                                      />
                                    </TouchableOpacity>
                                  ))}
                                </ScrollView>
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              </View>
            );
          })()}

          {/* Processing Timeline */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.orangeIndicator} />
              <Text style={styles.cardTitle}>TIẾN TRÌNH XỬ LÝ HỒ SƠ</Text>
            </View>
            <View style={styles.timelineBody}>
              {timeline.map((step, i) => (
                <View key={step.key} style={styles.timelineRow}>
                  <View style={styles.connectorCol}>
                    <View
                      style={[
                        styles.timelineCircle,
                        step.done
                          ? styles.timelineCircleDone
                          : styles.timelineCirclePending,
                      ]}
                    >
                      {step.done ? (
                        <Ionicons name="checkmark" size={14} color="#ffffff" />
                      ) : (
                        <View style={styles.pendingDot} />
                      )}
                    </View>
                    {i < timeline.length - 1 ? (
                      <View
                        style={[
                          styles.timelineLine,
                          step.done
                            ? styles.timelineLineDone
                            : styles.timelineLinePending,
                        ]}
                      />
                    ) : null}
                  </View>
                  <View style={styles.timelineContent}>
                    <Text
                      style={[
                        styles.timelineStepLabel,
                        step.active
                          ? { color: '#ea580c' }
                          : step.done
                          ? { color: '#0f172a' }
                          : { color: '#94a3b8' },
                      ]}
                    >
                      {step.label}
                    </Text>
                    <Text
                      style={[
                        styles.timelineStepDesc,
                        step.done ? { color: '#64748b' } : { color: '#94a3b8' },
                      ]}
                    >
                      {step.desc}
                    </Text>
                    {step.active ? (
                      <View style={styles.activeTag}>
                        <View style={styles.activePulseDot} />
                        <Text style={styles.activeTagText}>Đang tiến hành</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>

      {/* FULLSCREEN IMAGE MODAL */}
      <Modal
        visible={Boolean(fullscreenImage)}
        transparent
        animationType="fade"
        onRequestClose={() => setFullscreenImage(null)}
      >
        <View style={styles.fullscreenModalBackdrop}>
          <TouchableOpacity
            style={styles.fullscreenCloseBtn}
            onPress={() => setFullscreenImage(null)}
            activeOpacity={0.8}
          >
            <Ionicons name="close" size={24} color="#ffffff" />
          </TouchableOpacity>
          {fullscreenImage && (
            <Image
              source={{ uri: fullscreenImage }}
              style={styles.fullscreenImage}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>

      {/* MODAL CHỤP ẢNH BẰNG CHỨNG ĐÓNG DẤU NGÀY GIỜ & ĐỊA CHỈ (DÀNH CHO STAFF) */}
      <EvidenceStampModal
        visible={evidenceModalVisible}
        onClose={() => setEvidenceModalVisible(false)}
        ticketId={ticketData?.id || ticket.id}
        ticketAddress={ticketData?.address || ticket.address}
        ticketLat={ticketData?.latitude}
        ticketLng={ticketData?.longitude}
        staffName={authUser?.fullName}
        steps={myStaffSteps.length > 0 ? myStaffSteps : staffSteps}
        initialStepId={evidenceTargetStepId}
        onSuccess={handleEvidenceUploaded}
      />

      {/* MODAL GỬI YÊU CẦU / BÁO CÁO TỚI QUẢN LÝ */}
      <Modal
        visible={requestModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setRequestModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={styles.modalBackdrop}>
              <View style={styles.requestModalCard}>
                <View style={styles.requestModalAccentBar} />
                <View style={styles.requestModalInner}>
                  <View style={styles.requestModalHeader}>
                    <View style={styles.requestModalHeaderLeft}>
                      <View style={styles.requestModalIconBadge}>
                        <Ionicons name="paper-plane" size={17} color="#f97316" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.requestModalTitle}>
                          Yêu cầu hỗ trợ tới Quản lý
                        </Text>
                        <Text style={styles.requestModalSub}>
                          Gửi thông tin hỗ trợ hoặc vướng mắc hiện trường
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      onPress={() => setRequestModalVisible(false)}
                      style={styles.modalCloseBtn}
                    >
                      <Ionicons name="close" size={19} color="#64748b" />
                    </TouchableOpacity>
                  </View>

                  <View style={{ gap: 12 }}>
                    <View>
                      <Text style={styles.modalFieldLabel}>TIÊU ĐỀ YÊU CẦU</Text>
                      <TextInput
                        style={[styles.feedbackInput, { minHeight: 46 }]}
                        value={requestTitle}
                        onChangeText={setRequestTitle}
                        placeholder="Nhập tiêu đề yêu cầu..."
                        placeholderTextColor="#94a3b8"
                      />
                    </View>

                    <View>
                      <Text style={styles.modalFieldLabel}>NỘI DUNG CHI TIẾT</Text>
                      <TextInput
                        style={[
                          styles.feedbackInput,
                          { minHeight: 96, textAlignVertical: 'top' },
                        ]}
                        multiline
                        numberOfLines={4}
                        value={requestContent}
                        onChangeText={setRequestContent}
                        placeholder="Mô tả vướng mắc hoặc yêu cầu hỗ trợ tại hiện trường..."
                        placeholderTextColor="#94a3b8"
                      />
                    </View>
                  </View>

                  <View style={styles.modalActionsRow}>
                    <TouchableOpacity
                      style={styles.modalCancelBtn}
                      onPress={() => setRequestModalVisible(false)}
                      disabled={submittingRequest}
                    >
                      <Text style={styles.modalCancelBtnText}>Đóng</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.modalSubmitBtn}
                      onPress={handleSubmitStaffRequest}
                      disabled={submittingRequest}
                      activeOpacity={0.85}
                    >
                      {submittingRequest ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <>
                          <Ionicons
                            name="send"
                            size={15}
                            color="#ffffff"
                          />
                          <Text style={styles.modalSubmitBtnText}>
                            GỬI QUẢN LÝ
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>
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
  notFoundContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },
  notFoundText: {
    fontSize: 15,
    color: '#64748b',
  },
  goBackBtn: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  goBackBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ea580c',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitleText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  headerSub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  statusBadgeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  scrollArea: {
    flex: 1,
  },
  contentPadding: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 14,
  },
  heroSection: {
    gap: 10,
  },
  heroCard: {
    height: 205,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#fed7aa',
    position: 'relative',
    backgroundColor: '#0f172a',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  imageOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.18)',
  },
  imageCounterBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  imageCounterText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ffffff',
  },
  expandHintBadge: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    borderRadius: 8,
    padding: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  thumbnailStrip: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  thumbnailItem: {
    width: 60,
    height: 60,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    position: 'relative',
  },
  thumbnailItemActive: {
    borderColor: '#f97316',
  },
  thumbnailImg: {
    width: '100%',
    height: '100%',
  },
  thumbnailActiveBorder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(249, 115, 22, 0.15)',
  },
  noImageCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noImageIconBox: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  noImageTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  noImageSub: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
    marginBottom: 16,
  },
  noImageMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  severityBadgeInline: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  fullscreenModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullscreenCloseBtn: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 50 : 25,
    right: 20,
    zIndex: 10,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullscreenImage: {
    width: '100%',
    height: '80%',
  },
  severityBadge: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  severityText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 18,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  cardHeaderTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  orangeIndicator: {
    width: 4,
    height: 15,
    backgroundColor: '#f97316',
    borderRadius: 2,
  },
  cardTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
    letterSpacing: 0.8,
  },
  cardBody: {
    padding: 16,
  },
  workflowCardBody: {
    padding: 14,
    gap: 12,
  },
  workflowProgressTrack: {
    height: 6,
    backgroundColor: '#ffedd5',
    borderRadius: 999,
    overflow: 'hidden',
  },
  workflowProgressFill: {
    height: '100%',
    backgroundColor: '#f97316',
    borderRadius: 999,
  },
  infoList: {},
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 12,
  },
  infoLabel: {
    fontSize: 12,
    color: '#64748b',
    width: 110,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'right',
    flex: 1,
  },
  descriptionText: {
    fontSize: 14,
    color: '#334155',
    lineHeight: 22,
  },
  timelineBody: {
    padding: 16,
  },
  timelineRow: {
    flexDirection: 'row',
    gap: 12,
  },
  connectorCol: {
    alignItems: 'center',
  },
  timelineCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timelineCircleDone: {
    backgroundColor: '#f97316',
  },
  timelineCirclePending: {
    backgroundColor: '#f1f5f9',
    borderWidth: 2,
    borderColor: '#e2e8f0',
  },
  pendingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#cbd5e1',
  },
  timelineLine: {
    width: 2,
    flex: 1,
    minHeight: 28,
    marginVertical: 4,
  },
  timelineLineDone: {
    backgroundColor: '#fdba74',
  },
  timelineLinePending: {
    backgroundColor: '#e2e8f0',
  },
  timelineContent: {
    flex: 1,
    paddingBottom: 20,
  },
  timelineStepLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  timelineStepDesc: {
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },
  activeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 7,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  activePulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#f97316',
  },
  activeTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ea580c',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  requestModalCard: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#fed7aa',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 8,
  },
  requestModalAccentBar: {
    height: 4,
    backgroundColor: '#f97316',
  },
  requestModalInner: {
    padding: 18,
    gap: 16,
  },
  requestModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  requestModalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  requestModalIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    justifyContent: 'center',
    alignItems: 'center',
  },
  requestModalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  requestModalSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  modalFieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  feedbackInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 13,
    color: '#0f172a',
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  modalSubmitBtn: {
    flex: 1.8,
    flexDirection: 'row',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#f97316',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  modalSubmitBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.4,
  },
  staffProgressBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  staffProgressBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ea580c',
  },
  staffTopActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  staffPrimaryBtn: {
    flex: 1.45,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#f97316',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
  },
  staffPrimaryBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  staffSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  staffSecondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ea580c',
  },
  staffEmptyStepsBox: {
    alignItems: 'center',
    paddingVertical: 22,
    paddingHorizontal: 16,
    gap: 8,
    backgroundColor: '#fffaf5',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ffedd5',
  },
  staffEmptyIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffedd5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  staffEmptyStepsText: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
  staffStepList: {
    gap: 12,
  },
  staffStepItemCard: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  staffStepItemActive: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#fb923c',
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  staffStepItemDone: {
    backgroundColor: '#fffaf5',
    borderColor: '#fed7aa',
  },
  staffStepHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  staffStepNumBox: {
    width: 28,
    height: 28,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  staffStepNumBoxActive: {
    backgroundColor: '#f97316',
  },
  staffStepNumBoxDone: {
    backgroundColor: '#f97316',
  },
  staffStepNumBoxPending: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  staffStepNumText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ffffff',
  },
  staffStepNumTextPending: {
    color: '#64748b',
  },
  staffStepTitleText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    lineHeight: 19,
  },
  staffStepStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  staffStepStatusPillActive: {
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
  },
  staffStepStatusPillDone: {
    backgroundColor: '#ffedd5',
    borderColor: '#fed7aa',
  },
  staffStepStatusPillPending: {
    backgroundColor: '#ffffff',
    borderColor: '#e2e8f0',
  },
  staffStepStatusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#f97316',
  },
  staffStepStatusPillText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  staffStepStatusTextActive: {
    color: '#ea580c',
  },
  staffStepStatusTextDone: {
    color: '#c2410c',
  },
  staffStepStatusTextPending: {
    color: '#64748b',
  },
  staffStepMetaBox: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 8,
    gap: 5,
  },
  staffStepMetaBoxActive: {
    backgroundColor: '#fffaf5',
    borderColor: '#ffedd5',
  },
  staffStepMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  staffStepAssigneeText: {
    fontSize: 12,
    color: '#64748b',
    flex: 1,
  },
  staffStepAssigneeName: {
    fontWeight: '700',
    color: '#334155',
  },
  staffReadinessText: {
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
    lineHeight: 16,
  },
  staffReadinessTextReady: {
    color: '#ea580c',
    fontWeight: '700',
  },
  staffReadinessTextWait: {
    color: '#64748b',
  },
  staffStepActionsContainer: {
    gap: 8,
    marginTop: 2,
  },
  staffStepPrimaryFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#f97316',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 11,
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 2,
  },
  staffStepPrimaryFullBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  staffStepActionRowGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  staffStepBtnStart: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#f97316',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 11,
  },
  staffStepBtnStartText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ea580c',
  },
  staffStepBtnResolveOutline: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 11,
  },
  staffStepBtnResolveOutlineText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#c2410c',
  },
  staffStepSubBtnCamera: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 11,
  },
  staffStepSubBtnCameraActive: {
    backgroundColor: '#fff7ed',
    borderColor: '#fed7aa',
  },
  staffStepSubBtnCameraText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ea580c',
  },
  staffStepSubBtnReport: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 11,
  },
  staffStepSubBtnReportText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  staffStepEvidenceBox: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 10,
    marginTop: 2,
  },
  staffStepEvidenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  staffStepEvidenceLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  staffEvidenceThumbWrap: {
    width: 88,
    height: 66,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  staffEvidenceThumb: {
    width: '100%',
    height: '100%',
  },
});

