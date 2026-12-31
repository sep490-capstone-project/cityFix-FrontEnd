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
  StaffQueuedTicketItem,
  StepAcceptanceSubmissionItem,
  TicketAcceptanceReportItem,
  getStaffTicketSteps,
  getStaffTicketQueue,
  startQueuedStaffTicket,
  getStepAcceptanceSubmissions,
  deleteStepAcceptanceSubmission,
  getTicketAcceptanceReports,
  confirmTicketAcceptanceReport,
  getSubStepsByStep,
  SubStepItem,
  TicketStepSubStepItem,
  normalizeTicketStepSubStep,
  toggleTicketStepSubStep,
  updateStaffTicketStatus,
  createStaffRequest,
  checkStepReadiness,
  getMediaThumbnailUrl,
  formatVietnamDateTime,
  formatShortTicketCode,
  formatManagementLevel,
  tryParseBackendDate,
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
  LOW: { label: 'Thấp', color: '#475569', bg: '#f1f5f9', border: '#e2e8f0' },
  MEDIUM: { label: 'Trung bình', color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  HIGH: { label: 'Cao', color: '#c2410c', bg: '#fff7ed', border: '#fed7aa' },
  CRITICAL: { label: 'Khẩn cấp', color: '#b91c1c', bg: '#fef2f2', border: '#fecaca' },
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

function getStepInstanceId(st: any): string {
  if (!st) return '';
  return String(st.id || st.ticketStepId || st.stepId || '');
}

function isStepDoneStatus(status?: string): boolean {
  const s = (status || '').toUpperCase();
  return s === 'RESOLVED' || s === 'COMPLETED';
}

function normalizePersonText(value?: string): string {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isRealAccountId(value: string): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return false;
  if (v.includes('@')) return false;
  if (v === 'staff' || v === 'manager' || v === 'admin' || v === 'resident' || v === 'citizen') {
    return false;
  }
  return true;
}

function isStepAssignedToCurrentUser(st: any, authUser?: AuthUser | null): boolean {
  if (!st || !authUser) return false;

  const stepAssigneeIds = [
    st.assigneeId,
    st.assignee?.userId,
    st.assignee?.id,
    st.staffId,
    st.staff?.userId,
    st.staff?.id,
    st.userId,
    st.user?.userId,
    st.user?.id,
    st.handlerId,
  ]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  const myIds = [authUser.userId, (authUser as any).id]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  if (stepAssigneeIds.length > 0 && myIds.length > 0) {
    if (stepAssigneeIds.some((id) => myIds.includes(id))) {
      return true;
    }
    const stepRealIds = stepAssigneeIds.filter(isRealAccountId);
    const myRealIds = myIds.filter(isRealAccountId);
    if (stepRealIds.length > 0 && myRealIds.length > 0) {
      return false;
    }
  }

  const stepEmail = normalizePersonText(
    st.assigneeEmail || st.assignee?.email || st.staff?.email || st.user?.email
  );
  const myEmails = [
    authUser.email,
    authUser.userId && authUser.userId.includes('@') ? authUser.userId : '',
  ]
    .map(normalizePersonText)
    .filter(Boolean);
  if (stepEmail && myEmails.length > 0) {
    return myEmails.includes(stepEmail);
  }

  const stepName = normalizePersonText(
    st.assigneeName ||
      st.assignee?.fullName ||
      st.assignee?.name ||
      st.staffName ||
      st.staff?.fullName ||
      st.user?.fullName ||
      st.handlerName
  );
  const myName = normalizePersonText(authUser.fullName);
  if (
    stepName &&
    myName &&
    stepName !== 'chưa phân công' &&
    myName !== 'cán bộ kỹ thuật'
  ) {
    return stepName === myName;
  }

  return false;
}

function getStepLabelText(st: any, idx: number = 0): string {
  const raw = String(
    st?.stepName || st?.name || st?.title || st?.notes || `Bước ${idx + 1}`
  ).trim();
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : `Bước ${idx + 1}`;
}

function extractRawDepIds(st: any): string[] {
  const raw = Array.isArray(st?.dependsOnStepIds)
    ? st.dependsOnStepIds
    : Array.isArray(st?.dependsOn)
    ? st.dependsOn
    : Array.isArray(st?.dependsOnIds)
    ? st.dependsOnIds
    : Array.isArray(st?.dependencies)
    ? st.dependencies
    : [];
  return raw
    .map((d: any) =>
      typeof d === 'string'
        ? d.trim()
        : String(d?.id || d?.ticketStepId || d?.stepId || '').trim()
    )
    .filter(Boolean);
}

function getAllStepIdentifiers(st: any): string[] {
  return [
    st?.id,
    st?.ticketStepId,
    st?.stepId,
    st?.templateStepId,
    st?.step?.id,
    st?.step?.stepId,
  ]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());
}

function sortStepsByWorkflowOrder<T extends Record<string, any>>(steps: T[]): T[] {
  if (!Array.isArray(steps) || steps.length <= 1) return steps || [];

  const idToIndex = new Map<string, number>();
  steps.forEach((st, idx) => {
    getAllStepIdentifiers(st).forEach((id) => {
      if (!idToIndex.has(id)) idToIndex.set(id, idx);
    });
  });

  const depthMemo = new Map<number, number>();
  const visiting = new Set<number>();

  function getDepth(idx: number): number {
    if (depthMemo.has(idx)) return depthMemo.get(idx)!;
    if (visiting.has(idx)) return 0;
    visiting.add(idx);

    const depIds = extractRawDepIds(steps[idx]);
    let maxParentDepth = -1;
    depIds.forEach((depId) => {
      const parentIdx = idToIndex.get(depId);
      if (parentIdx !== undefined && parentIdx !== idx) {
        maxParentDepth = Math.max(maxParentDepth, getDepth(parentIdx));
      }
    });

    visiting.delete(idx);
    const depth = maxParentDepth + 1;
    depthMemo.set(idx, depth);
    return depth;
  }

  const orderValues = steps.map((s) =>
    typeof s?.orderIndex === 'number' && Number.isFinite(s.orderIndex) ? s.orderIndex : null
  );
  const allHaveDistinctOrderIndex =
    orderValues.every((v) => v !== null) && new Set(orderValues).size === steps.length;

  let orderIndexRespectsDeps = allHaveDistinctOrderIndex;
  if (orderIndexRespectsDeps) {
    for (let i = 0; i < steps.length; i++) {
      const myOrder = orderValues[i]!;
      for (const depId of extractRawDepIds(steps[i])) {
        const parentIdx = idToIndex.get(depId);
        if (parentIdx !== undefined && parentIdx !== i && orderValues[parentIdx]! >= myOrder) {
          orderIndexRespectsDeps = false;
          break;
        }
      }
      if (!orderIndexRespectsDeps) break;
    }
  }

  const indexed = steps.map((st, idx) => ({
    st,
    idx,
    depth: getDepth(idx),
    order:
      typeof st?.orderIndex === 'number' && Number.isFinite(st.orderIndex)
        ? st.orderIndex
        : Number.MAX_SAFE_INTEGER,
    createdMs: tryParseBackendDate(st?.createdAt)?.getTime() ?? 0,
    id: getStepInstanceId(st),
  }));

  indexed.sort((a, b) => {
    if (orderIndexRespectsDeps) {
      return a.order - b.order;
    }
    if (a.depth !== b.depth) return a.depth - b.depth;
    if (a.order !== b.order) return a.order - b.order;
    if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
    if (a.idx !== b.idx) return a.idx - b.idx;
    return a.id.localeCompare(b.id);
  });

  return indexed.map((item) => item.st);
}

function mergeTicketStepsList(
  primarySteps?: StaffTicketStep[],
  secondarySteps?: StaffTicketStep[]
): StaffTicketStep[] {
  const map = new Map<string, StaffTicketStep>();

  if (Array.isArray(primarySteps)) {
    primarySteps.forEach((st, idx) => {
      if (!st) return;
      const key = getStepInstanceId(st) || `p-${idx}`;
      map.set(key, st);
    });
  }

  if (Array.isArray(secondarySteps)) {
    secondarySteps.forEach((st, idx) => {
      if (!st) return;
      const key = getStepInstanceId(st) || `s-${idx}`;
      const existing = map.get(key);
      if (existing) {
        map.set(key, {
          ...st,
          ...existing,
          evidences:
            Array.isArray(existing.evidences) && existing.evidences.length > 0
              ? existing.evidences
              : st.evidences,
          dependsOnStepIds:
            Array.isArray(existing.dependsOnStepIds) && existing.dependsOnStepIds.length > 0
              ? existing.dependsOnStepIds
              : st.dependsOnStepIds,
          subSteps:
            Array.isArray(existing.subSteps) && existing.subSteps.length > 0
              ? existing.subSteps
              : st.subSteps,
          totalSubSteps:
            existing.totalSubSteps != null ? existing.totalSubSteps : st.totalSubSteps,
          completedSubSteps:
            existing.completedSubSteps != null
              ? existing.completedSubSteps
              : st.completedSubSteps,
        });
      } else {
        map.set(key, st);
      }
    });
  }

  return sortStepsByWorkflowOrder(Array.from(map.values()));
}

function getStepStatusPillConfig(status?: string) {
  const s = (status || 'PENDING').toUpperCase();
  if (s === 'COMPLETED') {
    return {
      label: 'Hoàn thành',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      color: '#047857',
    };
  }
  if (s === 'RESOLVED') {
    return {
      label: 'Đã giải quyết',
      bg: '#fff7ed',
      border: '#fed7aa',
      color: '#c2410c',
    };
  }
  if (s === 'IN_PROGRESS') {
    return {
      label: 'Đang xử lý',
      bg: '#fff7ed',
      border: '#fdba74',
      color: '#ea580c',
    };
  }
  if (s === 'ASSIGNED') {
    return {
      label: 'Đã phân công',
      bg: '#fff7ed',
      border: '#fed7aa',
      color: '#c2410c',
    };
  }
  return {
    label: 'Chờ xử lý',
    bg: '#f8fafc',
    border: '#e2e8f0',
    color: '#64748b',
  };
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
  const [staffSteps, setStaffSteps] = useState<StaffTicketStep[]>(() =>
    sortStepsByWorkflowOrder((initialTicketData?.steps as StaffTicketStep[]) || [])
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

  const [subStepsByStepId, setSubStepsByStepId] = useState<Record<string, SubStepItem[]>>({});
  const [togglingSubStepKey, setTogglingSubStepKey] = useState<string | null>(null);
  const fetchedSubStepIdsRef = React.useRef<Set<string>>(new Set());

  // V47 fallback: Chỉ tải checklist mẫu cho bước cũ chưa có runtime subSteps (V49 trả sẵn)
  useEffect(() => {
    const mergedSteps: any[] = [
      ...(Array.isArray(staffSteps) ? staffSteps : []),
      ...(Array.isArray(ticketData?.steps) ? ticketData.steps : []),
    ];
    const templateIds = Array.from(
      new Set(
        mergedSteps
          .filter((s: any) => !Array.isArray(s?.subSteps) || s.subSteps.length === 0)
          .map((s: any) =>
            String(s?.stepId || s?.templateStepId || s?.step?.stepId || '').trim()
          )
          .filter((id) => id && !fetchedSubStepIdsRef.current.has(id))
      )
    );
    if (templateIds.length === 0) return;

    let cancelled = false;
    templateIds.forEach((id) => fetchedSubStepIdsRef.current.add(id));

    Promise.allSettled(
      templateIds.map(async (id) => ({ id, items: await getSubStepsByStep(id) }))
    ).then((results) => {
      if (cancelled) return;
      const patch: Record<string, SubStepItem[]> = {};
      results.forEach((r) => {
        if (r.status === 'fulfilled') {
          patch[r.value.id] = r.value.items;
        }
      });
      if (Object.keys(patch).length > 0) {
        setSubStepsByStepId((prev) => ({ ...prev, ...patch }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [staffSteps, ticketData?.steps]);

  // Tải danh sách steps mới nhất cho vé + trạng thái hàng chờ Priority FIFO (V52) + Nghiệm thu 2 tầng (V50)
  const [queueEntry, setQueueEntry] = useState<StaffQueuedTicketItem | null>(null);
  const [stepSubmissionsMap, setStepSubmissionsMap] = useState<
    Record<string, StepAcceptanceSubmissionItem[]>
  >({});
  const [acceptanceReports, setAcceptanceReports] = useState<TicketAcceptanceReportItem[]>([]);
  const [respondingReportId, setRespondingReportId] = useState<string | null>(null);
  const [disputingReportId, setDisputingReportId] = useState<string | null>(null);
  const [disputeReasonText, setDisputeReasonText] = useState<string>('');

  const loadAcceptanceForStepsAndTicket = async (
    targetId: string,
    stepsList: StaffTicketStep[]
  ) => {
    const stepIds = Array.from(
      new Set(stepsList.map((s) => getStepInstanceId(s)).filter(Boolean))
    );
    const [reportsRes, ...subsRes] = await Promise.allSettled([
      getTicketAcceptanceReports(targetId),
      ...stepIds.map(async (sid) => ({
        sid,
        items: await getStepAcceptanceSubmissions(sid),
      })),
    ]);
    if (reportsRes.status === 'fulfilled' && Array.isArray(reportsRes.value)) {
      setAcceptanceReports(reportsRes.value);
    }
    const nextMap: Record<string, StepAcceptanceSubmissionItem[]> = {};
    subsRes.forEach((r) => {
      if (r.status === 'fulfilled') {
        nextMap[r.value.sid] = r.value.items;
      }
    });
    if (Object.keys(nextMap).length > 0) {
      setStepSubmissionsMap((prev) => ({ ...prev, ...nextMap }));
    }
  };

  const refreshAllTicketSteps = async (targetOverride?: string) => {
    const targetId = targetOverride || ticketData?.id || ticketId;
    if (!targetId || targetId.startsWith('CF-')) return;
    try {
      const [fetchedSteps, queueList] = await Promise.all([
        getStaffTicketSteps(targetId),
        getStaffTicketQueue().catch(() => [] as StaffQueuedTicketItem[]),
      ]);
      const matched = (Array.isArray(queueList) ? queueList : []).find(
        (q) => q?.ticket?.id === targetId
      );
      setQueueEntry(matched || null);
      if (Array.isArray(fetchedSteps) && fetchedSteps.length > 0) {
        setStaffSteps((prev) => mergeTicketStepsList(fetchedSteps, prev));
        setTicketData((prev) =>
          prev
            ? {
                ...prev,
                steps: mergeTicketStepsList(
                  fetchedSteps,
                  (prev.steps as StaffTicketStep[]) || []
                ) as any,
              }
            : prev
        );
        await loadAcceptanceForStepsAndTicket(targetId, fetchedSteps);
      } else {
        await loadAcceptanceForStepsAndTicket(targetId, staffSteps);
      }
    } catch (e: any) {
      console.log('Fetch staff ticket steps note:', e?.message);
    }
  };

  useEffect(() => {
    const targetId = ticketData?.id || ticketId;
    if (!targetId || targetId.startsWith('CF-')) return;

    let mounted = true;
    Promise.all([
      getStaffTicketSteps(targetId),
      getStaffTicketQueue().catch(() => [] as StaffQueuedTicketItem[]),
    ])
      .then(([fetchedSteps, queueList]) => {
        if (!mounted) return;
        const matched = (Array.isArray(queueList) ? queueList : []).find(
          (q) => q?.ticket?.id === targetId
        );
        setQueueEntry(matched || null);
        if (Array.isArray(fetchedSteps) && fetchedSteps.length > 0) {
          setStaffSteps((prev) => mergeTicketStepsList(fetchedSteps, prev));
          setTicketData((prev) =>
            prev
              ? {
                  ...prev,
                  steps: mergeTicketStepsList(
                    fetchedSteps,
                    (prev.steps as StaffTicketStep[]) || []
                  ) as any,
                }
              : prev
          );
          loadAcceptanceForStepsAndTicket(targetId, fetchedSteps);
        } else {
          loadAcceptanceForStepsAndTicket(targetId, []);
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
        refreshAllTicketSteps(activeId);
        getTicketById(activeId)
          .then((fetched) => {
            if (fetched) {
              setTicketData((prev) => {
                if (!prev) return fetched;
                const prevSteps = (Array.isArray(prev.steps) ? prev.steps : []) as StaffTicketStep[];
                const fetchedSteps = (Array.isArray(fetched.steps) ? fetched.steps : []) as StaffTicketStep[];
                const merged = mergeTicketStepsList(
                  prevSteps.length >= fetchedSteps.length ? prevSteps : fetchedSteps,
                  prevSteps.length >= fetchedSteps.length ? fetchedSteps : prevSteps
                );
                return {
                  ...prev,
                  ...fetched,
                  steps: merged as any,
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

  const isTicketCompletedEarly =
    (ticketData?.status || '').toUpperCase() === 'COMPLETED' ||
    ticket.statusKey === 'done';

  // Luôn sắp xếp chuẩn theo thứ tự thực thi chung (dependsOn / orderIndex) cho mọi cán bộ
  const allSteps = sortStepsByWorkflowOrder(staffSteps);

  const getStepAccessState = (stItem: StaffTicketStep, stepIndex: number) => {
    const stepInstanceId = getStepInstanceId(stItem);
    const readiness = checkStepReadiness(stItem, allSteps);
    const isMyStep = isStepAssignedToCurrentUser(stItem, authUser);
    const statusUpper = (stItem?.status || 'PENDING').toUpperCase();
    const isDone = isStepDoneStatus(statusUpper);
    const isCompleted = statusUpper === 'COMPLETED';
    const hasEvidence =
      Array.isArray(stItem?.evidences) && stItem.evidences.length > 0;
    const runtimeSubSteps: TicketStepSubStepItem[] = Array.isArray(stItem?.subSteps)
      ? stItem.subSteps
          .map((sub: any, sIdx: number) => normalizeTicketStepSubStep(sub, sIdx))
          .sort((a: TicketStepSubStepItem, b: TicketStepSubStepItem) => a.orderIndex - b.orderIndex)
      : [];
    const totalSubSteps =
      runtimeSubSteps.length > 0
        ? runtimeSubSteps.length
        : Number(stItem?.totalSubSteps ?? 0);
    const completedSubSteps =
      runtimeSubSteps.length > 0
        ? runtimeSubSteps.filter((sub) => sub.completed).length
        : Number(stItem?.completedSubSteps ?? 0);
    const hasIncompleteSubSteps = totalSubSteps > 0 && completedSubSteps < totalSubSteps;

    // 1. Khóa theo ràng buộc dependsOn
    const isLockedByDependency =
      !isDone && readiness.hasDependencies && !readiness.canDoNow;

    // 2. Khóa tuần tự khi chính cán bộ này đang thực hiện dở 1 bước khác
    const blockingActiveIndex = allSteps.findIndex((other) => {
      if (!other || other === stItem) return false;
      if (getStepInstanceId(other) === stepInstanceId) return false;
      if (!isStepAssignedToCurrentUser(other, authUser)) return false;
      return (other.status || 'PENDING').toUpperCase() === 'IN_PROGRESS';
    });
    const blockingActiveStep =
      blockingActiveIndex >= 0 ? allSteps[blockingActiveIndex] : null;
    const isLockedByActiveStep =
      !isDone &&
      isMyStep &&
      !isLockedByDependency &&
      statusUpper !== 'IN_PROGRESS' &&
      Boolean(blockingActiveStep);

    // 3. V52: Khóa theo vị trí Hàng chờ Priority FIFO (chỉ cho bắt đầu vé ở #1)
    const rawQueuePos =
      stItem?.queuePosition !== null && stItem?.queuePosition !== undefined
        ? Number(stItem.queuePosition)
        : null;
    const effectiveQueuePosition =
      rawQueuePos != null && Number.isFinite(rawQueuePos)
        ? rawQueuePos
        : isMyStep && statusUpper === 'ASSIGNED' && !isLockedByDependency && queueEntry
        ? queueEntry.queuePosition
        : null;
    const isQueuedStep =
      statusUpper === 'ASSIGNED' &&
      Boolean(stItem?.queuedAt || effectiveQueuePosition != null);
    const isLockedByQueuePosition =
      !isDone &&
      isMyStep &&
      !isLockedByDependency &&
      !isLockedByActiveStep &&
      statusUpper !== 'IN_PROGRESS' &&
      effectiveQueuePosition != null &&
      effectiveQueuePosition > 1;

    const canOperate =
      isMyStep &&
      !isTicketCompletedEarly &&
      !isCompleted &&
      !isLockedByDependency &&
      !isLockedByActiveStep &&
      !isLockedByQueuePosition;
    const stepSubs = stepSubmissionsMap[stepInstanceId] || [];
    const hasValidAcceptancePdf = stepSubs.some(
      (s) => s.status === 'PENDING' || s.status === 'APPROVED'
    );
    // V55: Kiểm tra động theo 2 cờ snapshot isPDF & isImage của TicketStep
    const requiresPdf = Boolean(stItem?.isPDF);
    const requiresImage = Boolean(stItem?.isImage);
    const missingRequiredPdf = requiresPdf && !hasValidAcceptancePdf;
    const missingRequiredImage = requiresImage && !hasEvidence;
    const canToggleSubStep = canOperate && !isDone && statusUpper === 'IN_PROGRESS';
    const canMarkResolved =
      canOperate && !hasIncompleteSubSteps && !missingRequiredPdf && !missingRequiredImage;

    let lockReason = '';
    if (!isMyStep) {
      lockReason =
        readiness.assigneeName && readiness.assigneeName !== 'Chưa phân công'
          ? `Bước này do ${readiness.assigneeName} phụ trách — bạn chỉ có quyền xem.`
          : 'Bước này chưa được phân công cho bạn.';
    } else if (isLockedByDependency) {
      lockReason = `Cần hoàn thành ${readiness.pendingDependencies.length} bước tiền đề trước để mở khóa.`;
    } else if (isLockedByActiveStep && blockingActiveStep) {
      lockReason = `Vui lòng hoàn thành và nộp minh chứng Bước ${
        blockingActiveIndex + 1
      } trước khi thao tác bước này.`;
    } else if (isLockedByQueuePosition) {
      lockReason = `Hồ sơ đang ở vị trí #${effectiveQueuePosition} trong hàng chờ Priority FIFO — vui lòng bắt đầu hồ sơ đầu hàng chờ (#1) trước.`;
    }

    return {
      stepInstanceId,
      stepNumber: stepIndex + 1,
      readiness,
      isMyStep,
      statusUpper,
      isDone,
      isCompleted,
      hasEvidence,
      hasValidAcceptancePdf,
      requiresPdf,
      requiresImage,
      missingRequiredPdf,
      missingRequiredImage,
      stepSubs,
      runtimeSubSteps,
      totalSubSteps,
      completedSubSteps,
      hasIncompleteSubSteps,
      canToggleSubStep,
      isLockedByDependency,
      isLockedByActiveStep,
      isLockedByQueuePosition,
      isQueuedStep,
      effectiveQueuePosition,
      blockingActiveStep,
      blockingActiveIndex,
      canOperate,
      canMarkResolved,
      lockReason,
    };
  };

  const eligibleStepsForEvidence = allSteps.filter(
    (stItem, idx) => getStepAccessState(stItem, idx).canOperate
  );

  const handleStaffStepStatusChange = async (
    stepInstanceId: string,
    targetStatus: string,
    stepLabel?: string
  ) => {
    const targetId = ticketData?.id || ticket.id;
    if (!targetId || !stepInstanceId) return;

    const stepIdx = allSteps.findIndex(
      (s) => getStepInstanceId(s) === stepInstanceId
    );
    if (stepIdx >= 0) {
      const access = getStepAccessState(allSteps[stepIdx], stepIdx);
      if (!access.canOperate) {
        Alert.alert(
          'Chưa thể thao tác',
          access.lockReason || 'Bước này hiện đang bị khóa.'
        );
        return;
      }
      if (targetStatus.toUpperCase() === 'RESOLVED' && access.hasIncompleteSubSteps) {
        Alert.alert(
          'Chưa hoàn thành checklist',
          `Còn ${access.totalSubSteps - access.completedSubSteps}/${access.totalSubSteps} mục checklist chưa được tick. Vui lòng hoàn thành toàn bộ checklist trước khi đánh dấu Đã giải quyết.`
        );
        return;
      }
      if (targetStatus.toUpperCase() === 'RESOLVED' && access.missingRequiredPdf) {
        Alert.alert(
          'Thiếu PDF Nghiệm thu Tầng 1',
          'Bước này bắt buộc nộp ít nhất 1 tệp PDF Nghiệm thu Tầng 1 trên cổng Web Staff trước khi đánh dấu Đã giải quyết.'
        );
        return;
      }
      if (targetStatus.toUpperCase() === 'RESOLVED' && access.missingRequiredImage) {
        Alert.alert(
          'Thiếu ảnh bằng chứng hiện trường',
          'Bước này bắt buộc tải lên ít nhất 1 ảnh bằng chứng hiện trường trước khi đánh dấu Đã giải quyết.'
        );
        return;
      }
    }

    try {
      setUpdatingStepId(stepInstanceId);
      const note = `Cập nhật bước "${stepLabel || 'Xử lý hiện trường'}" sang ${targetStatus}`;
      const isStartingQueueHead =
        targetStatus.toUpperCase() === 'IN_PROGRESS' &&
        Boolean(queueEntry?.canStart && queueEntry.queuePosition === 1);

      const updated = isStartingQueueHead
        ? await startQueuedStaffTicket(targetId, note)
        : await updateStaffTicketStatus(
            targetId,
            targetStatus,
            note,
            stepInstanceId
          );

      const nextSteps = sortStepsByWorkflowOrder(
        allSteps.map((stItem) => {
          const sId = getStepInstanceId(stItem);
          if (sId === stepInstanceId) {
            return { ...stItem, status: targetStatus, queuedAt: null, queuePosition: null };
          }
          return stItem;
        })
      );
      setStaffSteps(nextSteps);

      const allDone =
        nextSteps.length > 0 &&
        nextSteps.every((s) => isStepDoneStatus(s.status));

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

      await refreshAllTicketSteps(targetId);

      Alert.alert(
        'Đã cập nhật',
        isStartingQueueHead
          ? 'Đã bắt đầu xử lý hồ sơ từ đầu hàng chờ (#1). Thời hạn SLA các bước đã được tính lại.'
          : `Trạng thái bước đã chuyển sang "${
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

  // V50: Xác nhận / Khiếu nại Biên bản nghiệm thu tổng Tầng 2 (Mobile Staff)
  const handleConfirmTier2Report = async (
    report: TicketAcceptanceReportItem,
    status: 'CONFIRMED' | 'DISPUTED',
    reason?: string
  ) => {
    if (respondingReportId) return;
    if (status === 'DISPUTED' && (!reason || !reason.trim())) {
      Alert.alert('Thiếu lý do', 'Vui lòng nhập lý do khiếu nại biên bản tổng.');
      return;
    }
    setRespondingReportId(report.id);
    try {
      const updated = await confirmTicketAcceptanceReport(report.id, {
        status,
        disputeReason: reason?.trim(),
      });
      setDisputingReportId(null);
      setDisputeReasonText('');
      Alert.alert(
        status === 'CONFIRMED' ? 'Đã xác nhận' : 'Đã gửi khiếu nại',
        status === 'CONFIRMED'
          ? updated?.status === 'COMPLETED'
            ? 'Toàn bộ các Đội đã xác nhận — Hồ sơ đã chốt Hoàn thành!'
            : `Đã xác nhận đồng ý Biên bản tổng phiên bản v${report.version}.`
          : `Đã gửi khiếu nại cho phiên bản v${report.version}. Quản lý sẽ lập phiên bản mới.`
      );
      await refreshAllTicketSteps();
    } catch (err: any) {
      Alert.alert('Lỗi', err?.message || 'Không thể gửi phản hồi biên bản tổng.');
    } finally {
      setRespondingReportId(null);
    }
  };

  const handleDeletePendingPdf = (sub: StepAcceptanceSubmissionItem) => {
    Alert.alert(
      'Xóa bản nộp PDF?',
      `Bạn có chắc muốn xóa bản nộp "${sub.fileName}" đang chờ duyệt không?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteStepAcceptanceSubmission(sub.id);
              await refreshAllTicketSteps();
            } catch (err: any) {
              Alert.alert('Lỗi', err?.message || 'Không thể xóa bản nộp PDF.');
            }
          },
        },
      ]
    );
  };

  // Giai đoạn 4 (V49): Tick / bỏ tick mục checklist trên TicketStep (chỉ khi IN_PROGRESS)
  const handleToggleSubStep = async (
    stepInstanceId: string,
    subStep: TicketStepSubStepItem
  ) => {
    if (!stepInstanceId || !subStep?.id || togglingSubStepKey) return;
    const key = `${stepInstanceId}:${subStep.id}`;
    try {
      setTogglingSubStepKey(key);
      const updatedItem = await toggleTicketStepSubStep(
        stepInstanceId,
        subStep.id,
        !subStep.completed
      );
      const applyUpdate = (list: StaffTicketStep[]) =>
        list.map((stItem) => {
          if (getStepInstanceId(stItem) !== stepInstanceId) return stItem;
          const nextSubs = (Array.isArray(stItem.subSteps) ? stItem.subSteps : []).map((s) =>
            (s.id || s.subStepId) === subStep.id ? { ...s, ...updatedItem } : s
          );
          return {
            ...stItem,
            subSteps: nextSubs,
            totalSubSteps: nextSubs.length,
            completedSubSteps: nextSubs.filter((s) => s.completed).length,
          };
        });
      setStaffSteps((prev) => applyUpdate(prev));
      setTicketData((prev) =>
        prev && Array.isArray(prev.steps)
          ? { ...prev, steps: applyUpdate(prev.steps as StaffTicketStep[]) as any }
          : prev
      );
    } catch (err: any) {
      Alert.alert(
        'Không thể cập nhật checklist',
        err?.message || 'Đã có lỗi xảy ra khi cập nhật mục checklist.'
      );
    } finally {
      setTogglingSubStepKey(null);
    }
  };

  const handleOpenEvidenceModal = (stepId?: string) => {
    if (stepId) {
      const idx = allSteps.findIndex((s) => getStepInstanceId(s) === stepId);
      if (idx >= 0) {
        const access = getStepAccessState(allSteps[idx], idx);
        if (!access.canOperate) {
          Alert.alert(
            'Chưa thể thao tác',
            access.lockReason || 'Bước này hiện đang bị khóa.'
          );
          return;
        }
      }
      setEvidenceTargetStepId(stepId);
    } else if (eligibleStepsForEvidence.length > 0) {
      const def =
        eligibleStepsForEvidence.find(
          (s) => (s.status || '').toUpperCase() === 'IN_PROGRESS'
        ) || eligibleStepsForEvidence[0];
      setEvidenceTargetStepId(getStepInstanceId(def));
    } else {
      Alert.alert(
        'Chưa có bước mở khóa',
        'Hiện không có bước xử lý nào thuộc bạn đang mở khóa để nộp minh chứng.'
      );
      return;
    }
    setEvidenceModalVisible(true);
  };

  const handleEvidenceUploaded = (
    stepId: string,
    uploadedEvidences: StaffTicketStepEvidence[]
  ) => {
    const nextSteps = sortStepsByWorkflowOrder(
      allSteps.map((stItem) => {
        const sId = getStepInstanceId(stItem);
        if (sId === stepId) {
          return {
            ...stItem,
            evidences:
              uploadedEvidences && uploadedEvidences.length > 0
                ? [...(stItem.evidences || []), ...uploadedEvidences]
                : stItem.evidences,
          };
        }
        return stItem;
      })
    );
    setStaffSteps(nextSteps);
    setTicketData((prev) => (prev ? { ...prev, steps: nextSteps as any } : prev));
    refreshAllTicketSteps(ticketData?.id || ticket.id);
  };

  const handleOpenRequestModal = (stepId?: string, defaultTitle?: string) => {
    if (stepId) {
      const idx = allSteps.findIndex((s) => getStepInstanceId(s) === stepId);
      if (idx >= 0) {
        const access = getStepAccessState(allSteps[idx], idx);
        if (!access.canOperate) {
          Alert.alert(
            'Chưa thể thao tác',
            access.lockReason || 'Bước này hiện đang bị khóa.'
          );
          return;
        }
      }
    }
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
                ...(ticketData?.managementLevel
                  ? [
                      {
                        label: 'Cấp quản lý',
                        value: formatManagementLevel(ticketData.managementLevel),
                      },
                    ]
                  : []),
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

          {/* KHỐI QUY TRÌNH XỬ LÝ (MOBILE-NATIVE WORKFLOW UI) */}
          {(() => {
            const completedStepsCount = allSteps.filter((s) =>
              isStepDoneStatus(s.status)
            ).length;
            const myStepsCount = allSteps.filter((s) =>
              isStepAssignedToCurrentUser(s, authUser)
            ).length;

            return (
              <View style={styles.card}>
                {/* Header khối gọn gàng */}
                <View style={[styles.cardHeader, { justifyContent: 'space-between' }]}>
                  <View style={styles.cardHeaderTitleWrap}>
                    <View style={styles.orangeIndicator} />
                    <View>
                      <Text style={styles.cardTitle}>QUY TRÌNH XỬ LÝ</Text>
                      {allSteps.length > 0 ? (
                        <Text style={styles.workflowHeaderSub}>
                          Bạn phụ trách {myStepsCount}/{allSteps.length} bước
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  {allSteps.length > 0 ? (
                    <View style={styles.workflowCountPill}>
                      <Text style={styles.workflowCountText}>
                        <Text style={styles.workflowCountHighlight}>
                          {completedStepsCount}
                        </Text>
                        /{allSteps.length} xong
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.workflowCardBody}>
                  {/* Thanh tiến độ phân đoạn theo từng bước (Native Mobile Segmented Progress) */}
                  {allSteps.length > 0 ? (
                    <View style={styles.segmentedProgressRow}>
                      {allSteps.map((stSeg, segIdx) => {
                        const segStatus = (stSeg.status || 'PENDING').toUpperCase();
                        const segDone = isStepDoneStatus(segStatus);
                        const segActive = segStatus === 'IN_PROGRESS';
                        return (
                          <View
                            key={getStepInstanceId(stSeg) || segIdx}
                            style={[
                              styles.segmentedBarItem,
                              segDone
                                ? styles.segmentedBarDone
                                : segActive
                                ? styles.segmentedBarActive
                                : styles.segmentedBarPending,
                            ]}
                          />
                        );
                      })}
                    </View>
                  ) : null}

                  {allSteps.length === 0 ? (
                    <View style={styles.staffEmptyStepsBox}>
                      <View style={styles.staffEmptyIconWrap}>
                        <Ionicons
                          name="clipboard-outline"
                          size={24}
                          color="#ea580c"
                        />
                      </View>
                      <Text style={styles.staffEmptyStepsText}>
                        Hồ sơ chưa có bước quy trình xử lý nào được thiết lập.
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.mobileStepStack}>
                      {allSteps.map((stItem, idx) => {
                        const access = getStepAccessState(stItem, idx);
                        const {
                          stepInstanceId,
                          stepNumber,
                          readiness,
                          isMyStep,
                          statusUpper,
                          isDone,
                          isCompleted,
                          hasEvidence,
                          hasValidAcceptancePdf,
                          requiresPdf,
                          requiresImage,
                          missingRequiredPdf,
                          missingRequiredImage,
                          stepSubs,
                          runtimeSubSteps,
                          totalSubSteps,
                          completedSubSteps,
                          hasIncompleteSubSteps,
                          canToggleSubStep,
                          isLockedByDependency,
                          isLockedByActiveStep,
                          isLockedByQueuePosition,
                          isQueuedStep,
                          effectiveQueuePosition,
                          blockingActiveIndex,
                          canOperate,
                          canMarkResolved,
                        } = access;
                        const stepLabel = getStepLabelText(stItem, idx);
                        const statusPill = getStepStatusPillConfig(stItem.status);
                        const isStepInProgress = statusUpper === 'IN_PROGRESS';
                        const isLockedForMe =
                          isMyStep &&
                          !isDone &&
                          !isCompleted &&
                          (isLockedByDependency || isLockedByActiveStep || isLockedByQueuePosition);
                        const needsPdfHint =
                          canOperate &&
                          !isDone &&
                          missingRequiredPdf &&
                          isStepInProgress;
                        const needsImageHint =
                          canOperate &&
                          !isDone &&
                          missingRequiredImage &&
                          isStepInProgress;
                        const needsChecklistHint =
                          canOperate &&
                          !isDone &&
                          hasIncompleteSubSteps &&
                          isStepInProgress;
                        const isUpdatingThis = updatingStepId === stepInstanceId;
                        const cleanNotes =
                          stItem.notes &&
                          stItem.notes.trim() &&
                          stItem.notes.trim().toLowerCase() !==
                            stepLabel.trim().toLowerCase()
                            ? stItem.notes.trim()
                            : '';

                        return (
                          <View key={stepInstanceId || idx}>
                            {/* Nối luồng dọc gọn giữa các bước có ràng buộc */}
                            {idx > 0 ? (
                              <View style={styles.mobileStepConnectorWrap}>
                                <View
                                  style={[
                                    styles.mobileStepConnectorLine,
                                    readiness.hasDependencies &&
                                      (readiness.canDoNow
                                        ? styles.mobileStepConnectorLineDone
                                        : styles.mobileStepConnectorLineDep),
                                  ]}
                                />
                                {readiness.hasDependencies ? (
                                  <View
                                    style={[
                                      styles.mobileStepConnectorDot,
                                      readiness.canDoNow
                                        ? styles.mobileStepConnectorDotDone
                                        : styles.mobileStepConnectorDotDep,
                                    ]}
                                  >
                                    <Ionicons
                                      name="arrow-down"
                                      size={10}
                                      color={
                                        readiness.canDoNow
                                          ? '#059669'
                                          : '#d97706'
                                      }
                                    />
                                  </View>
                                ) : null}
                                <View
                                  style={[
                                    styles.mobileStepConnectorLine,
                                    readiness.hasDependencies &&
                                      (readiness.canDoNow
                                        ? styles.mobileStepConnectorLineDone
                                        : styles.mobileStepConnectorLineDep),
                                  ]}
                                />
                              </View>
                            ) : null}

                            {/* Thẻ bước full-width tối ưu cho màn hình Mobile */}
                            <View
                              style={[
                                styles.mobileStepCard,
                                !isMyStep || isLockedForMe
                                  ? styles.mobileStepCardMuted
                                  : isStepInProgress
                                  ? styles.mobileStepCardActive
                                  : styles.mobileStepCardDefault,
                              ]}
                            >
                              {/* Hàng 1: Badge số bước + Vai trò (trái) | Trạng thái (phải) */}
                              <View style={styles.mobileStepTopBar}>
                                <View style={styles.mobileStepTopLeft}>
                                  <View
                                    style={[
                                      styles.mobileStepNumPill,
                                      isDone
                                        ? styles.mobileStepNumPillDone
                                        : isMyStep && canOperate && isStepInProgress
                                        ? styles.mobileStepNumPillActive
                                        : isMyStep && canOperate
                                        ? styles.mobileStepNumPillReady
                                        : styles.mobileStepNumPillMuted,
                                    ]}
                                  >
                                    {isDone ? (
                                      <Ionicons
                                        name="checkmark"
                                        size={11}
                                        color="#ffffff"
                                      />
                                    ) : isLockedForMe ? (
                                      <Ionicons
                                        name="lock-closed"
                                        size={10}
                                        color="#64748b"
                                      />
                                    ) : null}
                                    <Text
                                      style={[
                                        styles.mobileStepNumPillText,
                                        isDone ||
                                        (isMyStep && canOperate && isStepInProgress)
                                          ? { color: '#ffffff' }
                                          : isMyStep && canOperate
                                          ? { color: '#ea580c' }
                                          : { color: '#64748b' },
                                      ]}
                                    >
                                      Bước {stepNumber}
                                    </Text>
                                  </View>

                                  {isMyStep ? (
                                    <Text style={styles.mobileOwnerMineText}>
                                      Của bạn
                                    </Text>
                                  ) : (
                                    <View style={styles.readOnlyTag}>
                                      <Ionicons
                                        name="lock-closed-outline"
                                        size={11}
                                        color="#94a3b8"
                                      />
                                      <Text style={styles.readOnlyText}>
                                        Chỉ xem
                                      </Text>
                                    </View>
                                  )}

                                  {requiresPdf ? (
                                    <View
                                      style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: 3,
                                        paddingHorizontal: 6,
                                        paddingVertical: 2,
                                        borderRadius: 6,
                                        backgroundColor: '#eef2ff',
                                        borderWidth: 1,
                                        borderColor: '#c7d2fe',
                                      }}
                                    >
                                      <Ionicons
                                        name="document-text-outline"
                                        size={10}
                                        color="#4338ca"
                                      />
                                      <Text
                                        style={{
                                          fontSize: 9.5,
                                          fontWeight: '700',
                                          color: '#3730a3',
                                        }}
                                      >
                                        Bắt buộc PDF
                                      </Text>
                                    </View>
                                  ) : null}

                                  {requiresImage ? (
                                    <View
                                      style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: 3,
                                        paddingHorizontal: 6,
                                        paddingVertical: 2,
                                        borderRadius: 6,
                                        backgroundColor: '#fffbeb',
                                        borderWidth: 1,
                                        borderColor: '#fde68a',
                                      }}
                                    >
                                      <Ionicons
                                        name="image-outline"
                                        size={10}
                                        color="#b45309"
                                      />
                                      <Text
                                        style={{
                                          fontSize: 9.5,
                                          fontWeight: '700',
                                          color: '#92400e',
                                        }}
                                      >
                                        Bắt buộc Ảnh
                                      </Text>
                                    </View>
                                  ) : null}

                                  {isQueuedStep ? (
                                    <View
                                      style={{
                                        paddingHorizontal: 7,
                                        paddingVertical: 2,
                                        borderRadius: 6,
                                        backgroundColor:
                                          effectiveQueuePosition === 1 ? '#ea580c' : '#fffbeb',
                                        borderWidth: 1,
                                        borderColor:
                                          effectiveQueuePosition === 1 ? '#ea580c' : '#fde68a',
                                      }}
                                    >
                                      <Text
                                        style={{
                                          fontSize: 9.5,
                                          fontWeight: '800',
                                          color:
                                            effectiveQueuePosition === 1 ? '#ffffff' : '#92400e',
                                        }}
                                      >
                                        {effectiveQueuePosition != null
                                          ? `⏳ Hàng chờ #${effectiveQueuePosition}`
                                          : '⏳ Hàng chờ'}
                                      </Text>
                                    </View>
                                  ) : null}
                                </View>

                                <View
                                  style={[
                                    styles.staffStepStatusPill,
                                    {
                                      backgroundColor: statusPill.bg,
                                      borderColor: statusPill.border,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.staffStepStatusPillText,
                                      { color: statusPill.color },
                                    ]}
                                  >
                                    {statusPill.label}
                                  </Text>
                                </View>
                              </View>

                              {/* Hàng 2: Tiêu đề bước full-width rõ ràng */}
                              <Text
                                style={[
                                  styles.mobileStepTitle,
                                  (!isMyStep || isLockedForMe) &&
                                    styles.mobileStepTitleMuted,
                                ]}
                              >
                                {stepLabel}
                              </Text>

                              {/* Ghi chú thực của bước (nếu có) */}
                              {cleanNotes ? (
                                <Text style={styles.stepNoteText}>
                                  {cleanNotes}
                                </Text>
                              ) : null}

                              {/* V49: Checklist thực thi tương tác (tick/bỏ tick) — fallback V47 chỉ đọc */}
                              {(() => {
                                if (runtimeSubSteps.length > 0) {
                                  const allChecked =
                                    totalSubSteps > 0 && completedSubSteps >= totalSubSteps;
                                  return (
                                    <View
                                      style={[
                                        styles.checklistBox,
                                        allChecked && styles.checklistBoxDone,
                                      ]}
                                    >
                                      <View style={styles.checklistHeaderRow}>
                                        <View style={styles.checklistHeader}>
                                          <Ionicons
                                            name={allChecked ? 'checkmark-done-circle' : 'list-outline'}
                                            size={14}
                                            color={allChecked ? '#047857' : '#0369a1'}
                                          />
                                          <Text
                                            style={[
                                              styles.checklistHeaderText,
                                              allChecked && { color: '#047857' },
                                            ]}
                                          >
                                            Checklist thực thi
                                          </Text>
                                        </View>
                                        <View
                                          style={[
                                            styles.checklistProgressPill,
                                            allChecked && styles.checklistProgressPillDone,
                                          ]}
                                        >
                                          <Text
                                            style={[
                                              styles.checklistProgressText,
                                              allChecked && { color: '#047857' },
                                            ]}
                                          >
                                            {completedSubSteps}/{totalSubSteps} xong
                                          </Text>
                                        </View>
                                      </View>

                                      {isMyStep &&
                                      !isDone &&
                                      !isLockedForMe &&
                                      !isStepInProgress ? (
                                        <Text style={styles.checklistLockHint}>
                                          Bấm "Bắt đầu thực hiện" để tick hoàn thành các mục checklist.
                                        </Text>
                                      ) : null}

                                      {runtimeSubSteps.map((sub, subIdx) => {
                                        const toggleKey = `${stepInstanceId}:${sub.id}`;
                                        const isBusy = togglingSubStepKey === toggleKey;
                                        return (
                                          <TouchableOpacity
                                            key={sub.id || subIdx}
                                            activeOpacity={canToggleSubStep ? 0.7 : 1}
                                            disabled={!canToggleSubStep || Boolean(togglingSubStepKey)}
                                            onPress={() => handleToggleSubStep(stepInstanceId, sub)}
                                            style={[
                                              styles.checklistItemCard,
                                              sub.completed && styles.checklistItemCardDone,
                                            ]}
                                          >
                                            <View style={styles.checklistCheckIconWrap}>
                                              {isBusy ? (
                                                <ActivityIndicator size="small" color="#ea580c" />
                                              ) : (
                                                <Ionicons
                                                  name={
                                                    sub.completed
                                                      ? 'checkbox'
                                                      : 'square-outline'
                                                  }
                                                  size={19}
                                                  color={
                                                    sub.completed
                                                      ? '#16a34a'
                                                      : canToggleSubStep
                                                      ? '#64748b'
                                                      : '#cbd5e1'
                                                  }
                                                />
                                              )}
                                            </View>
                                            <View style={{ flex: 1 }}>
                                              <Text style={styles.checklistText}>
                                                <Text style={styles.checklistNum}>
                                                  {sub.orderIndex || subIdx + 1}.{' '}
                                                </Text>
                                                <Text
                                                  style={[
                                                    styles.checklistTitle,
                                                    sub.completed && styles.checklistTitleDone,
                                                  ]}
                                                >
                                                  {sub.title}
                                                </Text>
                                                {sub.description
                                                  ? ` — ${sub.description}`
                                                  : ''}
                                              </Text>
                                              {sub.completed &&
                                              (sub.completedAt || sub.completedByName) ? (
                                                <Text style={styles.checklistDoneMeta}>
                                                  ✓ Đã xong
                                                  {sub.completedAt
                                                    ? ` lúc ${formatVietnamDateTime(sub.completedAt)}`
                                                    : ''}
                                                  {sub.completedByName
                                                    ? ` · ${sub.completedByName}`
                                                    : ''}
                                                </Text>
                                              ) : null}
                                            </View>
                                          </TouchableOpacity>
                                        );
                                      })}
                                    </View>
                                  );
                                }

                                const tplId = String(
                                  (stItem as any).stepId ||
                                    (stItem as any).templateStepId ||
                                    (stItem as any).step?.stepId ||
                                    ''
                                ).trim();
                                const items: SubStepItem[] =
                                  tplId && Array.isArray(subStepsByStepId[tplId])
                                    ? subStepsByStepId[tplId]
                                    : [];
                                if (items.length === 0) return null;
                                return (
                                  <View style={styles.checklistBox}>
                                    <View style={styles.checklistHeader}>
                                      <Ionicons
                                        name="list-outline"
                                        size={13}
                                        color="#0369a1"
                                      />
                                      <Text style={styles.checklistHeaderText}>
                                        Checklist hướng dẫn ({items.length} mục)
                                      </Text>
                                    </View>
                                    {items.map((sub, subIdx) => (
                                      <View
                                        key={sub.subStepId || subIdx}
                                        style={styles.checklistRow}
                                      >
                                        <Text style={styles.checklistNum}>
                                          {subIdx + 1}.
                                        </Text>
                                        <Text style={styles.checklistText}>
                                          <Text style={styles.checklistTitle}>
                                            {sub.title}
                                          </Text>
                                          {sub.description
                                            ? ` — ${sub.description}`
                                            : ''}
                                        </Text>
                                      </View>
                                    ))}
                                  </View>
                                );
                              })()}

                              {/* Hàng 3: Cán bộ phụ trách + Chip ràng buộc dependsOn */}
                              <View style={styles.mobileStepMetaBlock}>
                                <View style={styles.stepAssigneeInline}>
                                  <Ionicons
                                    name="person-circle-outline"
                                    size={15}
                                    color={isMyStep ? '#ea580c' : '#94a3b8'}
                                  />
                                  <Text
                                    style={[
                                      styles.stepAssigneeNameText,
                                      isMyStep && {
                                        color: '#1e293b',
                                        fontWeight: '600',
                                      },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {readiness.assigneeName}
                                  </Text>
                                </View>

                                {readiness.hasDependencies &&
                                readiness.dependencies.length > 0 ? (
                                  <View style={styles.depRowInline}>
                                    <Ionicons
                                      name="link-outline"
                                      size={13}
                                      color={
                                        readiness.canDoNow
                                          ? '#059669'
                                          : '#d97706'
                                      }
                                    />
                                    {readiness.dependencies.map(
                                      (dep, depIdx) => {
                                        const depNum =
                                          typeof dep.orderIndex === 'number'
                                            ? dep.orderIndex + 1
                                            : null;
                                        return (
                                          <View
                                            key={dep.id || depIdx}
                                            style={[
                                              styles.depChip,
                                              dep.isDone
                                                ? styles.depChipDone
                                                : styles.depChipPending,
                                            ]}
                                          >
                                            <Ionicons
                                              name={
                                                dep.isDone
                                                  ? 'checkmark'
                                                  : 'lock-closed'
                                              }
                                              size={11}
                                              color={
                                                dep.isDone
                                                  ? '#059669'
                                                  : '#d97706'
                                              }
                                            />
                                            {depNum !== null ? (
                                              <Text
                                                style={[
                                                  styles.depChipNum,
                                                  dep.isDone
                                                    ? { color: '#047857' }
                                                    : { color: '#92400e' },
                                                ]}
                                              >
                                                B{depNum}
                                              </Text>
                                            ) : null}
                                            <Text
                                              style={[
                                                styles.depChipName,
                                                dep.isDone
                                                  ? { color: '#047857' }
                                                  : { color: '#78350f' },
                                              ]}
                                              numberOfLines={1}
                                            >
                                              {dep.name}
                                            </Text>
                                          </View>
                                        );
                                      }
                                    )}
                                  </View>
                                ) : null}

                                {isLockedForMe && isLockedByActiveStep ? (
                                  <View style={styles.activeLockInlinePill}>
                                    <Ionicons
                                      name="lock-closed-outline"
                                      size={11}
                                      color="#64748b"
                                    />
                                    <Text style={styles.activeLockInlineText}>
                                      Chờ xong B{blockingActiveIndex + 1}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>

                              {/* Ảnh minh chứng đã nộp của bước */}
                              {stItem.evidences &&
                              stItem.evidences.length > 0 ? (
                                <View style={styles.staffStepEvidenceBox}>
                                  <View style={styles.staffStepEvidenceHeader}>
                                    <Ionicons
                                      name="images-outline"
                                      size={13}
                                      color="#64748b"
                                    />
                                    <Text style={styles.staffStepEvidenceLabel}>
                                      Minh chứng ({stItem.evidences.length})
                                    </Text>
                                  </View>
                                  <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    contentContainerStyle={{
                                      gap: 8,
                                      marginTop: 6,
                                    }}
                                  >
                                    {stItem.evidences.map((ev, evIdx) => (
                                      <TouchableOpacity
                                        key={ev.evidenceId || evIdx}
                                        style={styles.staffEvidenceThumbWrap}
                                        onPress={() =>
                                          setFullscreenImage(ev.imageUrl)
                                        }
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

                              {/* V50/V55: Trạng thái PDF Nghiệm thu Tầng 1 của bước (chỉ hiện khi bước yêu cầu PDF hoặc đã có bản nộp) */}
                              {(stepSubs.length > 0 || (requiresPdf && isMyStep && isStepInProgress)) ? (
                                <View
                                  style={{
                                    marginTop: 8,
                                    padding: 10,
                                    borderRadius: 10,
                                    backgroundColor: '#eef2ff',
                                    borderWidth: 1,
                                    borderColor: '#c7d2fe',
                                    gap: 6,
                                  }}
                                >
                                  <View
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: 6,
                                    }}
                                  >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                                      <Ionicons name="document-text-outline" size={13} color="#3730a3" />
                                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#312e81' }}>
                                        PDF Nghiệm thu Tầng 1 ({stepSubs.length})
                                      </Text>
                                    </View>
                                    <Text
                                      style={{
                                        fontSize: 10,
                                        fontWeight: '700',
                                        color: hasValidAcceptancePdf
                                          ? '#15803d'
                                          : requiresPdf
                                          ? '#b45309'
                                          : '#64748b',
                                      }}
                                    >
                                      {hasValidAcceptancePdf
                                        ? 'Đã nộp PDF'
                                        : requiresPdf
                                        ? 'Nộp PDF trên Web'
                                        : 'Tùy chọn'}
                                    </Text>
                                  </View>

                                  {stepSubs.length === 0 ? (
                                    <Text style={{ fontSize: 11, color: '#4338ca', lineHeight: 16 }}>
                                      Chưa có tệp PDF Tầng 1. Vui lòng nộp biên bản PDF trên cổng Web Staff để mở khóa nút Đánh dấu đã giải quyết.
                                    </Text>
                                  ) : (
                                    stepSubs.map((sub) => (
                                      <View
                                        key={sub.id}
                                        style={{
                                          backgroundColor: '#ffffff',
                                          borderRadius: 8,
                                          borderWidth: 1,
                                          borderColor: '#e2e8f0',
                                          padding: 8,
                                          gap: 3,
                                        }}
                                      >
                                        <View
                                          style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 6,
                                          }}
                                        >
                                          <Text
                                            style={{ fontSize: 11.5, fontWeight: '700', color: '#0f172a', flex: 1 }}
                                            numberOfLines={1}
                                          >
                                            {sub.fileName}
                                          </Text>
                                          <Text
                                            style={{
                                              fontSize: 9.5,
                                              fontWeight: '800',
                                              color:
                                                sub.status === 'APPROVED'
                                                  ? '#15803d'
                                                  : sub.status === 'REJECTED'
                                                  ? '#dc2626'
                                                  : '#b45309',
                                            }}
                                          >
                                            {sub.status === 'APPROVED'
                                              ? 'ĐÃ DUYỆT'
                                              : sub.status === 'REJECTED'
                                              ? 'TỪ CHỐI'
                                              : 'CHỜ DUYỆT'}
                                          </Text>
                                        </View>
                                        {sub.reviewNote ? (
                                          <Text style={{ fontSize: 10.5, color: '#dc2626' }}>
                                            Phản hồi: {sub.reviewNote}
                                          </Text>
                                        ) : null}
                                        {isMyStep && sub.status === 'PENDING' ? (
                                          <TouchableOpacity
                                            onPress={() => handleDeletePendingPdf(sub)}
                                            style={{ alignSelf: 'flex-end', marginTop: 2 }}
                                          >
                                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#dc2626' }}>
                                              Xóa bản chờ duyệt
                                            </Text>
                                          </TouchableOpacity>
                                        ) : null}
                                      </View>
                                    ))
                                  )}
                                </View>
                              ) : null}

                              {/* Vùng thao tác cảm ứng tối ưu Mobile — chỉ hiện trên bước của bạn đã mở khóa */}
                              {isMyStep ? (
                                isCompleted ? (
                                  <View style={styles.stepFooterDoneRow}>
                                    <Ionicons
                                      name="checkmark-circle"
                                      size={15}
                                      color="#16a34a"
                                    />
                                    <Text style={styles.stepFooterDoneText}>
                                      Đã duyệt hoàn thành
                                    </Text>
                                  </View>
                                ) : isLockedForMe ? (
                                  isLockedByQueuePosition ? (
                                    <View
                                      style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: 6,
                                        marginTop: 8,
                                        paddingHorizontal: 10,
                                        paddingVertical: 8,
                                        borderRadius: 10,
                                        backgroundColor: '#fffbeb',
                                        borderWidth: 1,
                                        borderColor: '#fde68a',
                                      }}
                                    >
                                      <Ionicons name="lock-closed" size={14} color="#b45309" />
                                      <Text
                                        style={{
                                          flex: 1,
                                          fontSize: 11.5,
                                          fontWeight: '600',
                                          color: '#92400e',
                                          lineHeight: 16,
                                        }}
                                      >
                                        Đang ở vị trí #{effectiveQueuePosition} trong hàng chờ Priority FIFO — vui lòng bắt đầu hồ sơ đầu hàng chờ (#1) trước.
                                      </Text>
                                    </View>
                                  ) : null
                                ) : !isTicketCompleted ? (
                                  <View style={styles.stepFooterActionBlock}>
                                    {needsPdfHint ? (
                                      <View style={styles.missingEvidencePill}>
                                        <Ionicons name="document-text-outline" size={13} color="#4338ca" />
                                        <Text style={styles.missingEvidenceText}>
                                          Bước này yêu cầu nộp PDF Tầng 1 trên cổng Web Staff để đánh dấu Đã giải quyết
                                        </Text>
                                      </View>
                                    ) : null}

                                    {needsImageHint ? (
                                      <View style={styles.missingEvidencePill}>
                                        <Ionicons name="image-outline" size={13} color="#ea580c" />
                                        <Text style={styles.missingEvidenceText}>
                                          Bước này yêu cầu tải lên ít nhất 1 ảnh bằng chứng hiện trường
                                        </Text>
                                      </View>
                                    ) : null}

                                    {needsChecklistHint ? (
                                      <View style={styles.missingEvidencePill}>
                                        <View style={[styles.missingEvidenceDot, { backgroundColor: '#d97706' }]} />
                                        <Text style={styles.missingEvidenceText}>
                                          Còn {totalSubSteps - completedSubSteps}/{totalSubSteps} mục checklist chưa tick hoàn thành
                                        </Text>
                                      </View>
                                    ) : null}

                                    {/* 1. Chưa bắt đầu (PENDING / ASSIGNED) -> CTA chính: Bắt đầu xử lý */}
                                    {!isDone && !isStepInProgress ? (
                                      <>
                                        <TouchableOpacity
                                          style={styles.mobilePrimaryCtaBtn}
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
                                              color="#ffffff"
                                            />
                                          ) : (
                                            <>
                                              <Ionicons
                                                name="play-circle"
                                                size={18}
                                                color="#ffffff"
                                              />
                                              <Text
                                                style={
                                                  styles.mobilePrimaryCtaText
                                                }
                                              >
                                                Bắt đầu thực hiện
                                              </Text>
                                            </>
                                          )}
                                        </TouchableOpacity>

                                        <View
                                          style={styles.staffStepActionRowGrid}
                                        >
                                          <TouchableOpacity
                                            style={styles.mobileSecondaryBtn}
                                            activeOpacity={0.85}
                                            onPress={() =>
                                              handleOpenEvidenceModal(
                                                stepInstanceId
                                              )
                                            }
                                          >
                                            <Ionicons
                                              name="camera-outline"
                                              size={16}
                                              color="#ea580c"
                                            />
                                            <Text
                                              style={
                                                styles.mobileSecondaryBtnOrangeText
                                              }
                                              numberOfLines={1}
                                            >
                                              Tải minh chứng
                                            </Text>
                                          </TouchableOpacity>

                                          <TouchableOpacity
                                            style={styles.mobileSecondaryBtn}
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
                                              size={15}
                                              color="#475569"
                                            />
                                            <Text
                                              style={
                                                styles.mobileSecondaryBtnText
                                              }
                                              numberOfLines={1}
                                            >
                                              Báo vướng mắc
                                            </Text>
                                          </TouchableOpacity>
                                        </View>
                                      </>
                                    ) : isStepInProgress ? (
                                      /* 2. Đang xử lý -> CTA chính: Đánh dấu đã giải quyết (V55: mở/khóa động theo checklist + isPDF + isImage) */
                                      <>
                                        <TouchableOpacity
                                          style={[
                                            styles.mobilePrimaryCtaBtn,
                                            !canMarkResolved && {
                                              backgroundColor: '#94a3b8',
                                              opacity: 0.85,
                                            },
                                          ]}
                                          disabled={isUpdatingThis || !canMarkResolved}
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
                                                size={18}
                                                color="#ffffff"
                                              />
                                              <Text
                                                style={
                                                  styles.mobilePrimaryCtaText
                                                }
                                              >
                                                Đánh dấu đã giải quyết
                                              </Text>
                                            </>
                                          )}
                                        </TouchableOpacity>

                                        <View
                                          style={styles.staffStepActionRowGrid}
                                        >
                                          <TouchableOpacity
                                            style={styles.mobileSecondaryBtn}
                                            activeOpacity={0.85}
                                            onPress={() =>
                                              handleOpenEvidenceModal(
                                                stepInstanceId
                                              )
                                            }
                                          >
                                            <Ionicons
                                              name="camera-outline"
                                              size={16}
                                              color="#ea580c"
                                            />
                                            <Text
                                              style={
                                                styles.mobileSecondaryBtnOrangeText
                                              }
                                              numberOfLines={1}
                                            >
                                              {needsImageHint
                                                ? 'Chụp ảnh (Bắt buộc)'
                                                : hasEvidence
                                                ? 'Thêm minh chứng'
                                                : 'Chụp minh chứng'}
                                            </Text>
                                          </TouchableOpacity>

                                          <TouchableOpacity
                                            style={styles.mobileSecondaryBtn}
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
                                              size={15}
                                              color="#475569"
                                            />
                                            <Text
                                              style={
                                                styles.mobileSecondaryBtnText
                                              }
                                              numberOfLines={1}
                                            >
                                              Báo vướng mắc
                                            </Text>
                                          </TouchableOpacity>
                                        </View>
                                      </>
                                    ) : (
                                      /* 4. Đã giải quyết (chờ quản lý duyệt) -> Ẩn Báo vướng mắc & Bổ sung minh chứng */
                                      <View style={styles.stepFooterDoneRow}>
                                        <Ionicons
                                          name="checkmark-circle"
                                          size={15}
                                          color="#059669"
                                        />
                                        <Text style={styles.stepFooterDoneText}>
                                          Đã giải quyết · Chờ quản lý duyệt
                                        </Text>
                                      </View>
                                    )}
                                  </View>
                                ) : null
                              ) : null}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              </View>
            );
          })()}

          {/* V50: NGHIỆM THU TẦNG 2 — BIÊN BẢN TỔNG HỒ SƠ (STAFF XÁC NHẬN / KHIẾU NẠI) */}
          {acceptanceReports.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.orangeIndicator} />
                <Text style={styles.cardTitle}>
                  NGHIỆM THU TẦNG 2 — BIÊN BẢN TỔNG ({acceptanceReports.length})
                </Text>
              </View>
              <View style={{ padding: 14, gap: 10 }}>
                {acceptanceReports.map((r) => {
                  const myUserId = authUser?.userId || (authUser as any)?.id || '';
                  const myConf = myUserId
                    ? r.confirmations.find((c) => c.staffId === myUserId)
                    : undefined;
                  const canRespond =
                    !r.isLocked &&
                    r.status !== 'COMPLETED' &&
                    r.status !== 'SUPERSEDED' &&
                    r.status !== 'DISPUTED' &&
                    myConf?.status === 'PENDING';
                  const isBusyThis = respondingReportId === r.id;

                  return (
                    <View
                      key={r.id}
                      style={{
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor:
                          r.status === 'COMPLETED'
                            ? '#bbf7d0'
                            : r.status === 'DISPUTED'
                            ? '#fecaca'
                            : '#fed7aa',
                        backgroundColor:
                          r.status === 'COMPLETED'
                            ? '#f0fdf4'
                            : r.status === 'DISPUTED'
                            ? '#fef2f2'
                            : '#fff7ed',
                        padding: 12,
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0f172a', flex: 1 }}>
                          Phiên bản v{r.version} · {r.fileName}
                        </Text>
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '800',
                            color:
                              r.status === 'COMPLETED'
                                ? '#15803d'
                                : r.status === 'DISPUTED'
                                ? '#dc2626'
                                : '#c2410c',
                          }}
                        >
                          {r.status === 'COMPLETED'
                            ? 'HOÀN THÀNH'
                            : r.status === 'DISPUTED'
                            ? 'KHIẾU NẠI'
                            : r.status === 'SUPERSEDED'
                            ? 'ĐÃ THAY THẾ'
                            : 'CHỜ XÁC NHẬN'}
                        </Text>
                      </View>

                      <Text style={{ fontSize: 11, color: '#475569' }}>
                        Xác nhận: {r.confirmedCount}/{r.totalConfirmations} Đội
                        {r.disputedCount > 0 ? ` · ${r.disputedCount} khiếu nại` : ''}
                      </Text>

                      {r.note ? (
                        <Text style={{ fontSize: 11.5, color: '#334155' }}>
                          Ghi chú: {r.note}
                        </Text>
                      ) : null}

                      {canRespond ? (
                        <View style={{ gap: 8, marginTop: 2 }}>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity
                              disabled={Boolean(respondingReportId)}
                              onPress={() =>
                                Alert.alert(
                                  'Xác nhận biên bản tổng?',
                                  `Đồng ý Biên bản nghiệm thu tổng v${r.version}?`,
                                  [
                                    { text: 'Hủy', style: 'cancel' },
                                    {
                                      text: 'Xác nhận',
                                      onPress: () =>
                                        handleConfirmTier2Report(r, 'CONFIRMED'),
                                    },
                                  ]
                                )
                              }
                              style={{
                                flex: 1,
                                paddingVertical: 9,
                                borderRadius: 10,
                                backgroundColor: '#16a34a',
                                alignItems: 'center',
                                opacity: respondingReportId ? 0.6 : 1,
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: '800', color: '#ffffff' }}>
                                {isBusyThis ? 'Đang gửi...' : '✓ Xác nhận đồng ý'}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              disabled={Boolean(respondingReportId)}
                              onPress={() => {
                                setDisputingReportId(
                                  disputingReportId === r.id ? null : r.id
                                );
                                setDisputeReasonText('');
                              }}
                              style={{
                                paddingHorizontal: 14,
                                paddingVertical: 9,
                                borderRadius: 10,
                                backgroundColor: '#ffffff',
                                borderWidth: 1,
                                borderColor: '#fca5a5',
                                alignItems: 'center',
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: '800', color: '#dc2626' }}>
                                ⚠ Khiếu nại
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {disputingReportId === r.id ? (
                            <View style={{ gap: 6 }}>
                              <TextInput
                                value={disputeReasonText}
                                onChangeText={setDisputeReasonText}
                                placeholder="Nhập lý do khiếu nại bắt buộc..."
                                placeholderTextColor="#94a3b8"
                                multiline
                                style={{
                                  backgroundColor: '#ffffff',
                                  borderWidth: 1,
                                  borderColor: '#fca5a5',
                                  borderRadius: 10,
                                  padding: 10,
                                  fontSize: 12,
                                  color: '#0f172a',
                                  minHeight: 60,
                                  textAlignVertical: 'top',
                                }}
                              />
                              <TouchableOpacity
                                disabled={isBusyThis || !disputeReasonText.trim()}
                                onPress={() =>
                                  handleConfirmTier2Report(r, 'DISPUTED', disputeReasonText)
                                }
                                style={{
                                  paddingVertical: 8,
                                  borderRadius: 10,
                                  backgroundColor: '#dc2626',
                                  alignItems: 'center',
                                  opacity:
                                    isBusyThis || !disputeReasonText.trim() ? 0.5 : 1,
                                }}
                              >
                                <Text style={{ fontSize: 12, fontWeight: '800', color: '#ffffff' }}>
                                  Gửi khiếu nại
                                </Text>
                              </TouchableOpacity>
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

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
        steps={eligibleStepsForEvidence}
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
  workflowHeaderSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  workflowCountPill: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  workflowCountText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748b',
  },
  workflowCountHighlight: {
    color: '#ea580c',
    fontWeight: '800',
  },
  segmentedProgressRow: {
    flexDirection: 'row',
    gap: 5,
    marginBottom: 4,
  },
  segmentedBarItem: {
    flex: 1,
    height: 6,
    borderRadius: 999,
  },
  segmentedBarDone: {
    backgroundColor: '#16a34a',
  },
  segmentedBarActive: {
    backgroundColor: '#f97316',
  },
  segmentedBarPending: {
    backgroundColor: '#e2e8f0',
  },
  staffEmptyStepsBox: {
    alignItems: 'center',
    paddingVertical: 22,
    paddingHorizontal: 16,
    gap: 8,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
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
  mobileStepStack: {
    marginTop: 2,
  },
  mobileStepConnectorWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 22,
  },
  mobileStepConnectorLine: {
    width: 2,
    flex: 1,
    backgroundColor: '#e2e8f0',
  },
  mobileStepConnectorLineDep: {
    backgroundColor: '#fde68a',
  },
  mobileStepConnectorLineDone: {
    backgroundColor: '#a7f3d0',
  },
  mobileStepConnectorDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileStepConnectorDotDep: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  mobileStepConnectorDotDone: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  mobileStepCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  mobileStepCardDefault: {
    backgroundColor: '#ffffff',
    borderColor: '#e2e8f0',
  },
  mobileStepCardActive: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#fb923c',
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 2,
  },
  mobileStepCardMuted: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  mobileStepTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mobileStepTopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  mobileStepNumPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  mobileStepNumPillDone: {
    backgroundColor: '#16a34a',
    borderColor: '#16a34a',
  },
  mobileStepNumPillActive: {
    backgroundColor: '#ea580c',
    borderColor: '#ea580c',
  },
  mobileStepNumPillReady: {
    backgroundColor: '#fff7ed',
    borderColor: '#fed7aa',
  },
  mobileStepNumPillMuted: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
  },
  mobileStepNumPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  mobileOwnerMineText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#ea580c',
  },
  mobileStepTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    lineHeight: 21,
  },
  mobileStepTitleMuted: {
    color: '#475569',
  },
  staffStepStatusPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  staffStepStatusPillText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  mobileStepMetaBlock: {
    gap: 7,
  },
  stepAssigneeInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepAssigneeNameText: {
    fontSize: 12.5,
    color: '#64748b',
    flex: 1,
  },
  readOnlyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  readOnlyText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '500',
  },
  depRowInline: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  depChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: '92%',
  },
  depChipDone: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  depChipPending: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  depChipNum: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  depChipName: {
    fontSize: 11.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  activeLockInlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  activeLockInlineText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  stepNoteText: {
    fontSize: 12.5,
    color: '#64748b',
    lineHeight: 18,
  },
  stepFooterDoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  stepFooterDoneText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#15803d',
  },
  stepFooterActionBlock: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  missingEvidencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  missingEvidenceDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#f97316',
  },
  missingEvidenceText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#c2410c',
  },
  mobilePrimaryCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#ea580c',
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    shadowColor: '#ea580c',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 2,
  },
  mobilePrimaryCtaText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#ffffff',
  },
  staffStepActionRowGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  mobileSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    height: 40,
    paddingHorizontal: 10,
    borderRadius: 11,
  },
  mobileSecondaryFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 11,
  },
  mobileSecondaryBtnOrangeText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#ea580c',
  },
  mobileSecondaryBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#475569',
  },
  staffStepEvidenceBox: {
    paddingTop: 4,
  },
  staffStepEvidenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  staffStepEvidenceLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748b',
  },
  staffEvidenceThumbWrap: {
    width: 84,
    height: 62,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  staffEvidenceThumb: {
    width: '100%',
    height: '100%',
  },
  checklistBox: {
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 6,
    gap: 6,
  },
  checklistBoxDone: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  checklistHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  checklistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  checklistHeaderText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0369a1',
  },
  checklistProgressPill: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  checklistProgressPillDone: {
    backgroundColor: '#d1fae5',
    borderColor: '#a7f3d0',
  },
  checklistProgressText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0369a1',
  },
  checklistLockHint: {
    fontSize: 11,
    color: '#0369a1',
    fontStyle: 'italic',
  },
  checklistItemCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  checklistItemCardDone: {
    borderColor: '#bbf7d0',
    backgroundColor: '#f8fffb',
  },
  checklistCheckIconWrap: {
    marginTop: 1,
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
  },
  checklistNum: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0284c7',
    minWidth: 16,
  },
  checklistText: {
    flex: 1,
    fontSize: 11.5,
    color: '#475569',
    lineHeight: 16,
  },
  checklistTitle: {
    fontWeight: '700',
    color: '#1e293b',
  },
  checklistTitleDone: {
    textDecorationLine: 'line-through',
    color: '#94a3b8',
  },
  checklistDoneMeta: {
    fontSize: 10.5,
    color: '#059669',
    marginTop: 3,
    fontWeight: '600',
  },
});

