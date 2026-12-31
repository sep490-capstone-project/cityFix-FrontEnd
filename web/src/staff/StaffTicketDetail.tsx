import { useState, useEffect, useRef } from 'react';
import { User, getCat, getDept, statusInfo, sevInfo, priorityInfo } from '../data';
import {
  MapPinIcon,
  CameraIcon,
  SendIcon,
  ZoomInIcon,
  PhoneIcon,
  AlertTriangleIcon,
  MessageSquareIcon,
  PaperclipIcon,
  InfoIcon,
  LockIcon,
  LinkIcon,
  CheckIcon,
  UserIcon,
  FilePdfIcon,
  ImageIcon,
} from './StaffIcons';
import PageHeader, { PageBackButton, PAGE_CONTAINER, SECTION_TITLE, SosBadge } from '../components/PageHeader';
import { DeptLevelBadge } from '../components/StatusBadges';
import {
  WorkflowDagGraph,
  StepAcceptancePanel,
  TicketAcceptanceReportPanel,
} from '../components';
import {
  StaffTicketItem,
  StaffTicketStepEvidence,
  StepAcceptanceSubmissionItem,
  createStaffRequest,
  updateStaffTicketStatus,
  submitStaffEvidence,
  getStaffTicketSteps,
  getStaffAssignedTickets,
  getStaffTicketQueue,
  startQueuedStaffTicket,
  extractTicketImages,
  getDepartments,
  DepartmentItem,
  getAdminCategories,
  AdminCategory,
  checkStepReadiness,
  getSubStepsByStep,
  toggleTicketStepSubStep,
  normalizeTicketStepSubStep,
  type StaffQueuedTicketItem,
  type SubStepItem,
  type TicketStepSubStepItem,
  ApiError,
  subscribeWebSocketNotification,
} from '../services';
import { formatVnDate, formatVnDateTime, parseBackendDate } from '../utils/datetime';
import {
  EvidenceStampLocation,
  isMobileWebBrowser,
  resolveWebEvidenceLocation,
  stampEvidenceImageFile,
} from '../utils/evidenceStamp';

interface Props {
  ticket: StaffTicketItem | any;
  currentUser: User;
  onBack: () => void;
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
  if (v === 'staff' || v === 'manager' || v === 'admin' || v === 'resident') return false;
  return true;
}

function isStepAssignedToCurrentUser(st: any, currentUser: User): boolean {
  if (!st || !currentUser) return false;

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

  const myIds = [currentUser.userId, (currentUser as any).id]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  // 1. Khớp trực tiếp theo ID
  if (stepAssigneeIds.length > 0 && myIds.length > 0) {
    if (stepAssigneeIds.some((id) => myIds.includes(id))) {
      return true;
    }
    // Chỉ kết luận khác người nếu CẢ HAI phía đều là ID thật (không phải email / placeholder 'STAFF')
    const stepRealIds = stepAssigneeIds.filter(isRealAccountId);
    const myRealIds = myIds.filter(isRealAccountId);
    if (stepRealIds.length > 0 && myRealIds.length > 0) {
      return false;
    }
  }

  // 2. Fallback theo email (hỗ trợ cả trường hợp userId tạm thời đang chứa email từ JWT sub)
  const stepEmail = normalizePersonText(
    st.assigneeEmail || st.assignee?.email || st.staff?.email || st.user?.email
  );
  const myEmails = [
    currentUser.email,
    currentUser.userId && currentUser.userId.includes('@') ? currentUser.userId : '',
  ]
    .map(normalizePersonText)
    .filter(Boolean);
  if (stepEmail && myEmails.length > 0) {
    return myEmails.includes(stepEmail);
  }

  // 3. Fallback theo họ tên (khi profile chưa trả userId UUID)
  const stepName = normalizePersonText(
    st.assigneeName ||
      st.assignee?.fullName ||
      st.assignee?.name ||
      st.staffName ||
      st.staff?.fullName ||
      st.user?.fullName ||
      st.handlerName
  );
  const myName = normalizePersonText(currentUser.fullName);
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

function getStepTitle(st: any, i: number = 0): string {
  if (!st) return `Bước ${i + 1}`;
  return (
    st.stepName ||
    st.name ||
    st.title ||
    st.stepTitle ||
    st.step?.stepName ||
    st.step?.name ||
    st.notes ||
    `Bước ${i + 1}`
  );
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

/**
 * Sắp xếp danh sách bước theo đúng thứ tự thực thi thống nhất cho mọi cán bộ:
 * 1. Nếu orderIndex đầy đủ, phân biệt và khớp toàn bộ ràng buộc dependsOn -> dùng orderIndex.
 * 2. Ngược lại -> sắp xếp topo theo độ sâu dependsOn (bước tiền đề luôn đứng trước bước phụ thuộc),
 *    sau đó tới orderIndex, thời điểm tạo (createdAt), thứ tự API gốc và ID.
 */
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
    createdMs: parseBackendDate(st?.createdAt)?.getTime() ?? 0,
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
  primarySteps?: any[],
  secondarySteps?: any[]
): any[] {
  const map = new Map<string, any>();

  // Ưu tiên thứ tự gốc từ primarySteps (danh sách đầy đủ từ getStaffTicketSteps)
  if (Array.isArray(primarySteps)) {
    primarySteps.forEach((st, idx) => {
      if (!st) return;
      const key = String(st.id || st.ticketStepId || st.stepId || `p-${idx}`);
      map.set(key, st);
    });
  }

  if (Array.isArray(secondarySteps)) {
    secondarySteps.forEach((st, idx) => {
      if (!st) return;
      const key = String(st.id || st.ticketStepId || st.stepId || `s-${idx}`);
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
            existing.completedSubSteps != null ? existing.completedSubSteps : st.completedSubSteps,
        });
      } else {
        map.set(key, st);
      }
    });
  }

  return sortStepsByWorkflowOrder(Array.from(map.values()));
}

export default function StaffTicketDetail({ ticket: initialTicket, currentUser, onBack }: Props) {
  const [ticket, setTicket] = useState<StaffTicketItem>(initialTicket);
  const ticketId = ticket.id || ticket.ticketId || '';

  // Lists for dropdowns
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);

  // Modals state
  const [modalType, setModalType] = useState<'request' | 'evidence' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Form tạo request gửi Manager (POST /api/v1/staff/requests)
  const [requestTitle, setRequestTitle] = useState('');
  const [requestContent, setRequestContent] = useState('');
  const [requestStepId, setRequestStepId] = useState('');

  // 5. Evidence Form
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [evidencePreviews, setEvidencePreviews] = useState<string[]>([]);
  const [evidenceMeta, setEvidenceMeta] = useState<
    Array<{ isVideo: boolean; stamped: boolean; timestamp: string }>
  >([]);
  const [resolutionNote, setResolutionNote] = useState('');
  const [selectedStepId, setSelectedStepId] = useState('');
  const [isMobileWeb, setIsMobileWeb] = useState<boolean>(() => isMobileWebBrowser());
  const [stampLocation, setStampLocation] = useState<EvidenceStampLocation | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [stampingFiles, setStampingFiles] = useState(false);
  const locationPromiseRef = useRef<Promise<EvidenceStampLocation> | null>(null);
  const previewUrlsRef = useRef<string[]>([]);

  // Zoom image & selected gallery index
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState<number>(0);

  // Timeline / Evidences list
  const [evidencesList, setEvidencesList] = useState<StaffTicketStepEvidence[]>([]);
  // V52: Trạng thái hàng chờ Priority FIFO của vé hiện tại
  const [queueEntry, setQueueEntry] = useState<StaffQueuedTicketItem | null>(null);
  // V50: Danh sách PDF Nghiệm thu Tầng 1 theo từng bước (ticketStepId)
  const [stepSubmissionsMap, setStepSubmissionsMap] = useState<
    Record<string, StepAcceptanceSubmissionItem[]>
  >({});
  // V49: Trạng thái loading khi Staff tick/bỏ tick 1 mục checklist
  const [togglingSubStepKey, setTogglingSubStepKey] = useState<string | null>(null);
  // V47: Checklist mẫu (SubStep) theo template stepId (chỉ dùng fallback cho vé cũ trước V49)
  const [subStepsByStepId, setSubStepsByStepId] = useState<Record<string, SubStepItem[]>>({});
  const fetchedSubStepIdsRef = useRef<Set<string>>(new Set());

  // V47 fallback: Chỉ tải checklist mẫu cho bước chưa có runtime subSteps (V49 trả sẵn subSteps trong step)
  useEffect(() => {
    const stepList: any[] = Array.isArray(ticket?.steps) ? ticket.steps : [];
    const templateIds: string[] = Array.from(
      new Set<string>(
        stepList
          .filter((s: any) => !Array.isArray(s?.subSteps) || s.subSteps.length === 0)
          .map((s: any) => String(s?.stepId || s?.templateStepId || s?.step?.stepId || '').trim())
          .filter((id: string) => Boolean(id) && !fetchedSubStepIdsRef.current.has(id)),
      ),
    );
    if (templateIds.length === 0) return;

    let cancelled = false;
    templateIds.forEach((id) => fetchedSubStepIdsRef.current.add(id));

    Promise.allSettled(
      templateIds.map(async (id) => ({ id, items: await getSubStepsByStep(id) })),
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
  }, [ticket?.steps]);

  useEffect(() => {
    setSelectedImageIdx(0);
    if (ticketId) {
      Promise.allSettled([
        getStaffAssignedTickets({ page: 0, size: 100 }),
        getStaffAssignedTickets({ status: 'COMPLETED', page: 0, size: 100 }),
      ])
        .then(([activeRes, completedRes]) => {
          const activeList: StaffTicketItem[] =
            activeRes.status === 'fulfilled'
              ? Array.isArray(activeRes.value)
                ? activeRes.value
                : activeRes.value?.content || (activeRes.value as any)?.data || []
              : [];
          const completedList: StaffTicketItem[] =
            completedRes.status === 'fulfilled'
              ? Array.isArray(completedRes.value)
                ? completedRes.value
                : completedRes.value?.content || (completedRes.value as any)?.data || []
              : [];
          const found = [...activeList, ...completedList].find(
            (t) => (t.id || t.ticketId) === ticketId
          );
          if (found) {
            setTicket((prev) => ({
              ...prev,
              ...found,
              id: found.id || prev.id || ticketId,
              // Giữ toàn bộ các bước của vé (không để found.steps chỉ có bước của staff hiện tại ghi đè mất bước của staff khác)
              steps: mergeTicketStepsList(prev.steps, found.steps),
            }));
          }
        })
        .catch((err) => {
          console.warn('Lỗi đồng bộ vé từ getStaffAssignedTickets:', err);
        });
    }
  }, [ticketId]);

  async function refreshAllTicketSteps() {
    if (!ticketId) return;
    try {
      const [fetched, queueList] = await Promise.all([
        getStaffTicketSteps(ticketId),
        getStaffTicketQueue().catch(() => [] as StaffQueuedTicketItem[]),
      ]);
      const matchedQueue = (Array.isArray(queueList) ? queueList : []).find(
        (item) => (item?.ticket?.id || item?.ticket?.ticketId) === ticketId
      );
      setQueueEntry(matchedQueue || null);
      if (fetched && fetched.length > 0) {
        setTicket((prev) => {
          const mergedSteps = mergeTicketStepsList(fetched, prev.steps);
          const allEv: StaffTicketStepEvidence[] = [];
          mergedSteps.forEach((st) => {
            if (st.evidences && st.evidences.length > 0) {
              allEv.push(...st.evidences);
            }
          });
          setEvidencesList(allEv);
          return { ...prev, steps: mergedSteps };
        });
      }
    } catch (e) {
      console.warn('Lỗi tải danh sách đầy đủ steps cho vé:', e);
    }
  }

  useEffect(() => {
    async function loadAuxData() {
      try {
        const [deptRes, catRes] = await Promise.allSettled([
          getDepartments(),
          getAdminCategories(),
        ]);

        if (deptRes.status === 'fulfilled' && deptRes.value) {
          const dList = Array.isArray(deptRes.value) ? deptRes.value : (deptRes.value as any).content || [];
          setDepartments(dList);
        }

        if (catRes.status === 'fulfilled' && catRes.value) {
          setCategories(catRes.value);
        }
      } catch (err) {
        console.warn('Lỗi tải dữ liệu phụ trợ cho StaffTicketDetail:', err);
      }
    }

    loadAuxData();
    refreshAllTicketSteps();
  }, [ticketId, currentUser.departmentId]);

  useEffect(() => {
    if (!ticketId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification((item) => {
      if (item.ticketId && item.ticketId !== ticketId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        refreshAllTicketSteps();
      }, 800);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [ticketId]);

  // Cập nhật nhận diện Mobile Web khi resize hoặc bật/tắt DevTools Device Toolbar
  useEffect(() => {
    const updateDeviceMode = () => setIsMobileWeb(isMobileWebBrowser());
    window.addEventListener('resize', updateDeviceMode);
    const pointerQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    if (pointerQuery?.addEventListener) {
      pointerQuery.addEventListener('change', updateDeviceMode);
    }
    return () => {
      window.removeEventListener('resize', updateDeviceMode);
      if (pointerQuery?.removeEventListener) {
        pointerQuery.removeEventListener('change', updateDeviceMode);
      }
    };
  }, []);

  // Giữ danh sách preview URLs hiện tại để chỉ thu hồi khi component unmount
  useEffect(() => {
    previewUrlsRef.current = evidencePreviews;
  }, [evidencePreviews]);

  useEffect(() => {
    return () => {
      previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  function refreshStampLocation(): Promise<EvidenceStampLocation> {
    setLocatingGps(true);
    const promise = resolveWebEvidenceLocation({
      address: ticket.address,
      latitude: (ticket as any).latitude ?? (ticket as any).lat,
      longitude: (ticket as any).longitude ?? (ticket as any).lng,
    })
      .then((loc) => {
        setStampLocation(loc);
        return loc;
      })
      .finally(() => {
        setLocatingGps(false);
      });
    locationPromiseRef.current = promise;
    return promise;
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files) return;
    const rawFiles = Array.from(e.target.files);
    e.target.value = '';
    if (rawFiles.length === 0) return;

    const remainingSlots = Math.max(0, 7 - evidenceFiles.length);
    if (remainingSlots === 0) {
      setFeedback({ type: 'error', message: 'Chỉ được đính kèm tối đa 7 tệp minh chứng.' });
      return;
    }

    const filesToProcess = rawFiles.slice(0, remainingSlots);
    setStampingFiles(true);

    try {
      const activeLocation =
        stampLocation ||
        (locationPromiseRef.current
          ? await locationPromiseRef.current
          : await refreshStampLocation());

      const staffDisplayName =
        currentUser.fullName || currentUser.email || '';

      const processedFiles: File[] = [];
      const processedPreviews: string[] = [];
      const processedMeta: Array<{ isVideo: boolean; stamped: boolean; timestamp: string }> = [];

      for (const file of filesToProcess) {
        const isVideo = file.type.startsWith('video/');
        if (isVideo) {
          processedFiles.push(file);
          processedPreviews.push(URL.createObjectURL(file));
          processedMeta.push({ isVideo: true, stamped: false, timestamp: '' });
        } else {
          const result = await stampEvidenceImageFile(file, {
            location: activeLocation,
            staffName: staffDisplayName,
          });
          processedFiles.push(result.file);
          processedPreviews.push(URL.createObjectURL(result.file));
          processedMeta.push({
            isVideo: false,
            stamped: result.stamped,
            timestamp: result.timestamp,
          });
        }
      }

      setEvidenceFiles((prev) => [...prev, ...processedFiles].slice(0, 7));
      setEvidencePreviews((prev) => [...prev, ...processedPreviews].slice(0, 7));
      setEvidenceMeta((prev) => [...prev, ...processedMeta].slice(0, 7));
    } finally {
      setStampingFiles(false);
    }
  }

  function handleRemoveFile(index: number) {
    setEvidenceFiles((prev) => prev.filter((_, i) => i !== index));
    if (evidencePreviews[index]) {
      URL.revokeObjectURL(evidencePreviews[index]);
    }
    setEvidencePreviews((prev) => prev.filter((_, i) => i !== index));
    setEvidenceMeta((prev) => prev.filter((_, i) => i !== index));
  }

  const isTicketCompleted = (ticket.status || '').toUpperCase() === 'COMPLETED';
  const allSteps = sortStepsByWorkflowOrder(ticket.steps || []);

  function getStepAccessState(st: any, stepIndex: number) {
    const stepInstanceId = getStepInstanceId(st);
    const readiness = checkStepReadiness(st, allSteps as any);
    const isMyStep = isStepAssignedToCurrentUser(st, currentUser);
    const statusUpper = (st?.status || 'PENDING').toUpperCase();
    const isDone = isStepDoneStatus(statusUpper);
    const isCompleted = statusUpper === 'COMPLETED';
    const hasEvidence = Array.isArray(st?.evidences) && st.evidences.length > 0;
    const runtimeSubSteps: TicketStepSubStepItem[] = Array.isArray(st?.subSteps)
      ? st.subSteps
          .map((sub: any, sIdx: number) => normalizeTicketStepSubStep(sub, sIdx))
          .sort((a: TicketStepSubStepItem, b: TicketStepSubStepItem) => a.orderIndex - b.orderIndex)
      : [];
    const totalSubSteps =
      runtimeSubSteps.length > 0
        ? runtimeSubSteps.length
        : Number(st?.totalSubSteps ?? 0);
    const completedSubSteps =
      runtimeSubSteps.length > 0
        ? runtimeSubSteps.filter((sub) => sub.completed).length
        : Number(st?.completedSubSteps ?? 0);
    const hasIncompleteSubSteps = totalSubSteps > 0 && completedSubSteps < totalSubSteps;

    // 1. Khóa theo ràng buộc dependsOn (bước tiền đề chưa RESOLVED/COMPLETED)
    const isLockedByDependency = !isDone && readiness.hasDependencies && !readiness.canDoNow;

    // 2. Khóa tuần tự khi chính cán bộ này đang làm dở 1 bước khác (IN_PROGRESS và chưa hoàn thành)
    const blockingActiveIndex = allSteps.findIndex((other) => {
      if (!other || other === st) return false;
      if (getStepInstanceId(other) === stepInstanceId) return false;
      if (!isStepAssignedToCurrentUser(other, currentUser)) return false;
      const otherStatus = (other.status || 'PENDING').toUpperCase();
      return otherStatus === 'IN_PROGRESS';
    });
    const blockingActiveStep = blockingActiveIndex >= 0 ? allSteps[blockingActiveIndex] : null;
    const isLockedByActiveStep =
      !isDone &&
      isMyStep &&
      !isLockedByDependency &&
      statusUpper !== 'IN_PROGRESS' &&
      Boolean(blockingActiveStep);

    // 3. V52: Khóa theo thứ tự Hàng chờ Priority FIFO (chỉ được bắt đầu vé ở vị trí #1)
    const rawStepQueuePos =
      st?.queuePosition !== null && st?.queuePosition !== undefined
        ? Number(st.queuePosition)
        : null;
    const effectiveQueuePosition =
      rawStepQueuePos != null && Number.isFinite(rawStepQueuePos)
        ? rawStepQueuePos
        : isMyStep && statusUpper === 'ASSIGNED' && !isLockedByDependency && queueEntry
        ? queueEntry.queuePosition
        : null;
    const isQueuedStep =
      statusUpper === 'ASSIGNED' &&
      Boolean(st?.queuedAt || effectiveQueuePosition != null);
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
      !isTicketCompleted &&
      !isCompleted &&
      !isLockedByDependency &&
      !isLockedByActiveStep &&
      !isLockedByQueuePosition;
    const stepSubs = stepSubmissionsMap[stepInstanceId] || [];
    const hasValidAcceptancePdf = stepSubs.some(
      (s) => s.status === 'PENDING' || s.status === 'APPROVED'
    );
    // V55: Kiểm tra động theo 2 cờ snapshot isPDF & isImage của từng TicketStep
    const requiresPdf = Boolean(st?.isPDF);
    const requiresImage = Boolean(st?.isImage);
    const missingRequiredPdf = requiresPdf && !hasValidAcceptancePdf;
    const missingRequiredImage = requiresImage && !hasEvidence;
    const canToggleSubStep = canOperate && !isDone && statusUpper === 'IN_PROGRESS';
    const canMarkResolved =
      canOperate && !hasIncompleteSubSteps && !missingRequiredPdf && !missingRequiredImage;

    let lockReason = '';
    if (!isMyStep) {
      lockReason =
        readiness.assigneeName && readiness.assigneeName !== 'Chưa phân công'
          ? `Bước này do ${readiness.assigneeName} phụ trách — bạn chỉ có quyền xem`
          : 'Bước này chưa được phân công cho bạn';
    } else if (isLockedByDependency) {
      lockReason = `Cần hoàn thành ${readiness.pendingDependencies.length} bước tiền đề trước để mở khóa thao tác`;
    } else if (isLockedByActiveStep && blockingActiveStep) {
      const blockingNo = blockingActiveIndex + 1;
      lockReason = `Đang thực hiện Bước ${blockingNo} ("${getStepTitle(blockingActiveStep, blockingActiveIndex)}") — vui lòng hoàn thành & nộp minh chứng bước hiện tại trước`;
    } else if (isLockedByQueuePosition) {
      lockReason = `Hồ sơ đang ở vị trí #${effectiveQueuePosition} trong hàng chờ Priority FIFO — vui lòng bắt đầu hồ sơ đầu hàng chờ (#1) trước`;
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
  }

  const eligibleStepsForEvidence = allSteps.filter((st, idx) => getStepAccessState(st, idx).canOperate);

  function openEvidenceModal(preselectedStepId?: string) {
    if (typeof preselectedStepId === 'string' && preselectedStepId) {
      const targetIdx = allSteps.findIndex((s) => getStepInstanceId(s) === preselectedStepId);
      if (targetIdx >= 0) {
        const access = getStepAccessState(allSteps[targetIdx], targetIdx);
        if (!access.canOperate) {
          setFeedback({
            type: 'error',
            message: access.lockReason || 'Bước này hiện đang bị khóa, chưa thể tải minh chứng.',
          });
          return;
        }
      }
      setSelectedStepId(preselectedStepId);
    } else {
      const defaultStep =
        eligibleStepsForEvidence.find((s) => (s.status || '').toUpperCase() === 'IN_PROGRESS') ||
        eligibleStepsForEvidence[0];
      if (!defaultStep) {
        setFeedback({
          type: 'error',
          message: 'Hiện không có bước xử lý nào của bạn đang mở khóa để tải minh chứng.',
        });
        return;
      }
      setSelectedStepId(getStepInstanceId(defaultStep));
    }
    setModalType('evidence');
    void refreshStampLocation();
  }

  function openEvidenceForStep(stepId: string) {
    openEvidenceModal(stepId);
  }

  // API: Staff tạo request gửi đến Manager (POST /api/v1/staff/requests)
  // Thay thế cho quyền forward/reject trực tiếp, gửi yêu cầu để Manager xem xét & điều chỉnh
  async function handleRequestSubmit() {
    if (!ticketId || !ticketId.trim()) {
      setFeedback({ type: 'error', message: 'Không tìm thấy mã hồ sơ để gửi yêu cầu.' });
      return;
    }
    if (!requestTitle.trim() || requestTitle.trim().length < 5) {
      setFeedback({ type: 'error', message: 'Vui lòng nhập tiêu đề yêu cầu (tối thiểu 5 ký tự).' });
      return;
    }
    if (!requestContent.trim() || requestContent.trim().length < 10) {
      setFeedback({ type: 'error', message: 'Vui lòng nhập nội dung chi tiết của yêu cầu (tối thiểu 10 ký tự).' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await createStaffRequest({
        ticketId: ticketId || undefined,
        stepId: requestStepId || undefined,
        title: requestTitle.trim(),
        content: requestContent.trim(),
      });
      const mgrNames = res.recipientManagerNames?.length
        ? ` (${res.recipientManagerNames.join(', ')})`
        : '';
      setFeedback({
        type: 'success',
        message: `Đã gửi yêu cầu tới Quản lý điều phối${mgrNames} thành công! Quản lý điều phối sẽ nhận được thông báo thời gian thực.`,
      });
      setModalType(null);
      setRequestTitle('');
      setRequestContent('');
      setRequestStepId('');
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Gửi yêu cầu tới Quản lý điều phối thất bại.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSubmitting(false);
    }
  }

  function openRequestModal(stepId?: string, defaultTitle?: string) {
    if (stepId) {
      const targetIdx = allSteps.findIndex((s) => getStepInstanceId(s) === stepId);
      if (targetIdx >= 0) {
        const access = getStepAccessState(allSteps[targetIdx], targetIdx);
        if (!access.canOperate) {
          setFeedback({
            type: 'error',
            message: access.lockReason || 'Bước này hiện đang bị khóa, chưa thể thao tác.',
          });
          return;
        }
      }
      setRequestStepId(stepId);
    } else {
      setRequestStepId('');
    }
    if (defaultTitle) setRequestTitle(defaultTitle);
    else setRequestTitle('');
    setRequestContent('');
    setModalType('request');
  }

  // Cập nhật trạng thái cho từng bước cụ thể
  async function handleStepStatusChange(stepInstanceId: string, targetStatus: string) {
    if (!stepInstanceId) return;
    const stepIdx = allSteps.findIndex((s) => getStepInstanceId(s) === stepInstanceId);
    if (stepIdx < 0) return;

    const activeStep = allSteps[stepIdx];
    const access = getStepAccessState(activeStep, stepIdx);

    if (!access.canOperate) {
      setFeedback({
        type: 'error',
        message: access.lockReason || 'Bạn không thể thao tác trên bước này lúc này.',
      });
      return;
    }

    if (targetStatus.toUpperCase() === 'RESOLVED' && access.hasIncompleteSubSteps) {
      setFeedback({
        type: 'error',
        message: `Còn ${access.totalSubSteps - access.completedSubSteps}/${access.totalSubSteps} mục checklist chưa hoàn thành. Vui lòng tick đầy đủ trước khi đánh dấu "Đã giải quyết".`,
      });
      return;
    }

    if (targetStatus.toUpperCase() === 'RESOLVED' && access.missingRequiredPdf) {
      setFeedback({
        type: 'error',
        message: 'Bước này bắt buộc nộp ít nhất 1 tệp PDF Nghiệm thu Tầng 1 (PENDING hoặc APPROVED) trước khi đánh dấu "Đã giải quyết".',
      });
      return;
    }

    if (targetStatus.toUpperCase() === 'RESOLVED' && access.missingRequiredImage) {
      setFeedback({
        type: 'error',
        message: 'Bước này bắt buộc tải lên ít nhất 1 ảnh bằng chứng hiện trường trước khi đánh dấu "Đã giải quyết".',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const note = `Cập nhật bước "${getStepTitle(activeStep, stepIdx)}" sang ${statusInfo(targetStatus).label}`;
      const isStartingQueueHead =
        targetStatus.toUpperCase() === 'IN_PROGRESS' &&
        Boolean(queueEntry?.canStart && queueEntry.queuePosition === 1);

      const updated = isStartingQueueHead
        ? await startQueuedStaffTicket(ticketId, note)
        : await updateStaffTicketStatus(ticketId, targetStatus, note, stepInstanceId);

      setTicket((prev) => {
        const updatedSteps = (prev.steps || []).map((st) => {
          const sId = getStepInstanceId(st);
          if (sId === stepInstanceId) {
            return { ...st, status: targetStatus, queuedAt: null, queuePosition: null };
          }
          return st;
        });

        const allStepsResolved =
          updatedSteps.length > 0 &&
          updatedSteps.every((s) => isStepDoneStatus(s.status));

        return {
          ...prev,
          ...updated,
          steps: mergeTicketStepsList(updatedSteps, updated?.steps),
          status: allStepsResolved
            ? 'RESOLVED'
            : prev.status === 'ASSIGNED'
            ? 'IN_PROGRESS'
            : prev.status,
        };
      });
      await refreshAllTicketSteps();

      setFeedback({
        type: 'success',
        message: isStartingQueueHead
          ? 'Đã bắt đầu xử lý hồ sơ từ đầu hàng chờ (#1). Thời hạn SLA các bước đã được tính lại.'
          : `Đã cập nhật trạng thái bước sang "${statusInfo(targetStatus).label}".`,
      });
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Cập nhật trạng thái bước thất bại.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSubmitting(false);
    }
  }

  // Giai đoạn 4 (V49): Tick / bỏ tick mục checklist của bước đang IN_PROGRESS
  async function handleToggleSubStep(
    stepInstanceId: string,
    subStep: TicketStepSubStepItem
  ) {
    if (!stepInstanceId || !subStep?.id) return;
    const key = `${stepInstanceId}:${subStep.id}`;
    if (togglingSubStepKey) return;

    setTogglingSubStepKey(key);
    setFeedback(null);
    try {
      const updatedItem = await toggleTicketStepSubStep(
        stepInstanceId,
        subStep.id,
        !subStep.completed
      );
      setTicket((prev) => {
        const updatedSteps = (prev.steps || []).map((st) => {
          if (getStepInstanceId(st) !== stepInstanceId) return st;
          const nextSubs = (Array.isArray(st.subSteps) ? st.subSteps : []).map((s) =>
            (s.id || s.subStepId) === subStep.id ? { ...s, ...updatedItem } : s
          );
          return {
            ...st,
            subSteps: nextSubs,
            totalSubSteps: nextSubs.length,
            completedSubSteps: nextSubs.filter((s) => s.completed).length,
          };
        });
        return { ...prev, steps: updatedSteps };
      });
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Không thể cập nhật trạng thái mục checklist. Vui lòng thử lại.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setTogglingSubStepKey(null);
    }
  }

  // API 5: Upload minh chứng xử lý
  async function handleEvidenceSubmit() {
    if (evidenceFiles.length === 0) {
      setFeedback({ type: 'error', message: 'Vui lòng chọn ít nhất 1 tệp hình ảnh hoặc video minh chứng.' });
      return;
    }
    const targetStepId =
      selectedStepId ||
      (eligibleStepsForEvidence.length > 0 ? getStepInstanceId(eligibleStepsForEvidence[0]) : undefined);

    if (!targetStepId) {
      setFeedback({
        type: 'error',
        message: 'Không tìm thấy bước xử lý hợp lệ để đính kèm minh chứng.',
      });
      return;
    }

    const targetIdx = allSteps.findIndex((s) => getStepInstanceId(s) === targetStepId);
    if (targetIdx >= 0) {
      const access = getStepAccessState(allSteps[targetIdx], targetIdx);
      if (!access.canOperate) {
        setFeedback({
          type: 'error',
          message: access.lockReason || 'Bước này hiện đang bị khóa, không thể tải minh chứng.',
        });
        return;
      }
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const uploaded = await submitStaffEvidence(
        targetStepId,
        evidenceFiles,
        resolutionNote.trim()
      );

      if (uploaded && uploaded.length > 0) {
        setEvidencesList((prev) => [...uploaded, ...prev]);
      }

      setTicket((prev) => {
        const updatedSteps = prev.steps?.map((st) => {
          const sId = getStepInstanceId(st);
          if (sId === targetStepId) {
            return {
              ...st,
              evidences: uploaded && uploaded.length > 0 ? [...(st.evidences || []), ...uploaded] : st.evidences,
            };
          }
          return st;
        });

        return {
          ...prev,
          steps: updatedSteps,
        };
      });

      await refreshAllTicketSteps();

      setFeedback({
        type: 'success',
        message: 'Đã tải lên minh chứng thành công! Bước kế tiếp sẽ tự động mở khóa khi bước hiện tại hoàn tất.',
      });
      evidencePreviews.forEach((url) => URL.revokeObjectURL(url));
      setEvidenceFiles([]);
      setEvidencePreviews([]);
      setEvidenceMeta([]);
      setResolutionNote('');
      setModalType(null);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Tải minh chứng thất bại.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSubmitting(false);
    }
  }

  const si = statusInfo(ticket.status);
  const sv = sevInfo(ticket.severity || 'LOW');
  const pi = priorityInfo(ticket.priority || ticket.subCategories?.[0]?.priority);
  const dept = departments.find((d) => d.departmentId === ticket.departmentId) || (ticket.departmentId ? getDept(ticket.departmentId) : undefined);
  const cat = categories.find((c) => c.categoryId === ticket.categoryId) || (ticket.categoryId ? getCat(ticket.categoryId) : undefined);

  return (
    <div className={PAGE_CONTAINER}>
      {/* Thanh Điều hướng Đầu trang */}
      <PageHeader
        leading={<PageBackButton onClick={onBack} label="Quay lại" />}
        title="Chi tiết hồ sơ"
        badges={
          <>
            <span className="font-mono-cf px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              #{ticketId.slice(0, 8)}
            </span>
            {ticket.managementLevel && <DeptLevelBadge level={ticket.managementLevel} />}
            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${si.cls}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${si.dot}`} />
              {si.label}
            </span>
            {ticket.isLifeThreatening &&
              !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(
                (ticket.status || '').toUpperCase()
              ) && <SosBadge />}
          </>
        }
        subtitle={
          <span className="inline-flex items-center gap-1 truncate max-w-full sm:max-w-xl">
            <MapPinIcon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" /> {ticket.address || 'Chưa xác định địa chỉ hiện trường'}
          </span>
        }
      />

      {/* Thông báo Feedback */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-[12px] flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span className="font-semibold">{feedback.message}</span>
          <button onClick={() => setFeedback(null)} className="cursor-pointer font-bold ml-2">
            ✕
          </button>
        </div>
      )}

      {/* Bố cục 2 Cột */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* CỘT TRÁI (5/12): THÔNG TIN PHẢN ÁNH TỪ NGƯỜI DÂN */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className={SECTION_TITLE}>
                Hiện trường phản ánh
              </h3>
              <span className="font-mono-cf text-[11px] text-slate-400">
                {formatVnDateTime(ticket.createdAt)}
              </span>
            </div>

            {/* Ảnh hiện trường */}
            {(() => {
              const ticketImages = extractTicketImages(ticket);
              const activeImg = ticketImages[selectedImageIdx] || ticketImages[0] || '';
              if (!activeImg) {
                return (
                  <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-gray-400 text-xs bg-gray-50/50">
                    Không có ảnh chụp hiện trường
                  </div>
                );
              }
              return (
                <div className="space-y-2">
                  <div
                    onClick={() => setZoomUrl(activeImg)}
                    className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-100 aspect-video group cursor-pointer shadow-2xs"
                  >
                    <img
                      src={activeImg}
                      alt="Hiện trường"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                      <span className="inline-flex items-center gap-1"><ZoomInIcon className="w-3.5 h-3.5 text-white" /> Bấm để phóng to</span>
                    </div>
                    <span className="absolute top-2.5 right-2.5 bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                      {Math.min(selectedImageIdx + 1, ticketImages.length)}/{ticketImages.length} tệp
                    </span>
                  </div>

                  {ticketImages.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                      {ticketImages.map((imgUrl, idx) => (
                        <button
                          key={`${imgUrl}-${idx}`}
                          type="button"
                          onClick={() => setSelectedImageIdx(idx)}
                          className={`relative w-14 h-14 rounded-lg overflow-hidden border-2 flex-shrink-0 transition-all cursor-pointer ${
                            idx === selectedImageIdx
                              ? 'border-orange-500 ring-2 ring-orange-500/25 scale-[1.02]'
                              : 'border-gray-200 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={imgUrl} alt={`Hiện trường ${idx + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Mô tả sự cố */}
            <div>
              <span className="text-[11px] font-bold text-gray-400 block mb-1">Mô tả sự cố:</span>
              <p className="text-[12px] text-gray-800 leading-relaxed bg-gray-50/70 border border-gray-200 rounded-xl p-3 font-medium">
                {ticket.description || 'Không có mô tả chi tiết'}
              </p>
            </div>

            {/* Địa chỉ */}
            <div>
              <span className="text-[11px] font-bold text-gray-400 block mb-1">Địa điểm:</span>
              <div className="flex items-start gap-2 text-[12px] text-gray-700 bg-gray-50/70 border border-gray-200 rounded-xl p-3">
                <MapPinIcon className="w-4 h-4 text-orange-500 flex-shrink-0 mt-0.5" />
                <span className="font-medium">{ticket.address || '—'}</span>
              </div>
            </div>

            {/* Phân loại & Mức độ */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="bg-gray-50/70 border border-gray-200 rounded-xl p-2.5">
                <span className="text-[11px] font-semibold text-slate-500 block mb-1">Danh mục</span>
                <span className="text-[11px] font-bold text-gray-800 truncate block">
                  {ticket.categoryName || cat?.name || (Array.isArray(ticket.subCategories) && (ticket.subCategories[0]?.name || (ticket.subCategories[0] as any)?.subCategoryName)) || '—'}
                </span>
              </div>
              <div className="bg-gray-50/70 border border-gray-200 rounded-xl p-2.5">
                <span className="text-[11px] font-semibold text-slate-500 block mb-1">Cơ quan phụ trách</span>
                <span className="text-[11px] font-bold text-gray-800 truncate block">
                  {ticket.departmentName || dept?.name || 'Chưa phân công'}
                </span>
              </div>
              <div className="bg-gray-50/70 border border-gray-200 rounded-xl p-2.5">
                <span className="text-[11px] font-semibold text-slate-500 block mb-1">Mức nghiêm trọng</span>
                <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${sv.cls}`}>
                  <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${sv.dot}`} />
                  {sv.label}
                </span>
              </div>
              <div className="bg-gray-50/70 border border-gray-200 rounded-xl p-2.5">
                <span className="text-[11px] font-semibold text-slate-500 block mb-1">Độ ưu tiên</span>
                <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${pi.cls}`}>
                  <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${pi.dot}`} />
                  {pi.label}
                </span>
              </div>
            </div>

            {/* Thông tin người báo cáo (Chỉ hiển thị cho Staff nếu KHÔNG phải báo cáo ẩn danh) */}
            {!ticket.isAnonymous &&
              (ticket.creatorFullName ||
                ticket.reporterName ||
                ticket.creatorPhoneNumber ||
                ticket.reporterPhone) && (
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs space-y-1">
                  <span className="font-bold text-gray-700 block mb-1">Người phản ánh:</span>
                  <p className="text-gray-800 font-semibold">
                    {ticket.creatorFullName || ticket.reporterName || 'Người dân'}
                  </p>
                  {(ticket.creatorPhoneNumber || ticket.reporterPhone) && (
                    <p className="font-mono-cf text-gray-500 flex items-center gap-1">
                      <PhoneIcon className="w-3 h-3 text-gray-400" />{' '}
                      {ticket.creatorPhoneNumber || ticket.reporterPhone}
                    </p>
                  )}
                </div>
              )}
          </div>
        </div>

        {/* CỘT PHẢI (7/12): QUY TRÌNH TỪNG BƯỚC & BẰNG CHỨNG XỬ LÝ */}
        <div className="lg:col-span-7 space-y-4">
          {/* 1. KHỐI QUY TRÌNH CÁC BƯỚC XỬ LÝ */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5 shadow-xs">
            {/* Header + Thanh tiến độ + Sơ đồ luồng tổng quan */}
            <div className="space-y-3.5 pb-4 border-b border-slate-100">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <h3 className={SECTION_TITLE}>Quy trình xử lý</h3>
                  <p className="text-[12px] text-slate-500 mt-0.5">
                    {allSteps.length > 0
                      ? `Bạn phụ trách ${
                          allSteps.filter((s) => isStepAssignedToCurrentUser(s, currentUser)).length
                        }/${allSteps.length} bước`
                      : 'Chưa có bước xử lý'}
                  </p>
                </div>
                {allSteps.length > 0 && (
                  <span className="text-[12px] font-semibold text-slate-600 tabular-nums">
                    <span className="text-orange-600 font-bold">
                      {allSteps.filter((s) => isStepDoneStatus(s.status)).length}
                    </span>
                    /{allSteps.length} xong
                  </span>
                )}
              </div>

              {allSteps.length > 0 && (
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-orange-500 transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (allSteps.filter((s) => isStepDoneStatus(s.status)).length / allSteps.length) * 100
                      )}%`,
                    }}
                  />
                </div>
              )}

              {/* Sơ đồ luồng tổng quan (giống nhau 100% giữa mọi cán bộ) */}
              {allSteps.length > 1 && (
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-2.5">
                  <WorkflowDagGraph
                    steps={allSteps}
                    currentUserId={currentUser.userId}
                    getStepTitle={getStepTitle}
                  />
                </div>
              )}
            </div>

            {allSteps.length === 0 ? (
              <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/50 space-y-1">
                <p className="text-[13px] font-semibold text-slate-700">Hồ sơ chưa có danh sách bước xử lý</p>
                <p className="text-[12px] text-slate-400">
                  Vui lòng liên hệ Quản lý điều phối để thiết lập quy trình cho hồ sơ này.
                </p>
              </div>
            ) : (
              <div className="space-y-0">
                {allSteps.map((st, i) => {
                  const isLast = i === allSteps.length - 1;
                  const access = getStepAccessState(st, i);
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
                  } = access;
                  const stInfo = statusInfo(st.status || 'PENDING');
                  const isLockedForMe =
                    isMyStep &&
                    !isDone &&
                    !isCompleted &&
                    (isLockedByDependency || isLockedByActiveStep || isLockedByQueuePosition);
                  const needsPdfHint =
                    canOperate && !isDone && missingRequiredPdf && statusUpper === 'IN_PROGRESS';
                  const needsImageHint =
                    canOperate && !isDone && missingRequiredImage && statusUpper === 'IN_PROGRESS';
                  const needsChecklistHint =
                    canOperate && !isDone && hasIncompleteSubSteps && statusUpper === 'IN_PROGRESS';

                  const nodeClass = isDone
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : isMyStep && canOperate && statusUpper === 'IN_PROGRESS'
                    ? 'bg-orange-600 text-white border-orange-600 ring-4 ring-orange-100'
                    : isMyStep && canOperate
                    ? 'bg-orange-50 text-orange-700 border-orange-300'
                    : isLockedForMe
                    ? 'bg-white text-slate-400 border-slate-300'
                    : 'bg-slate-100 text-slate-500 border-slate-200';

                  const connectorClass = isDone
                    ? 'bg-emerald-300'
                    : statusUpper === 'IN_PROGRESS'
                    ? 'bg-orange-200'
                    : 'bg-slate-200';

                  const cardClass = !isMyStep
                    ? 'bg-slate-50/60 border-slate-200/80'
                    : isLockedForMe
                    ? 'bg-slate-50/80 border-slate-200'
                    : statusUpper === 'IN_PROGRESS'
                    ? 'bg-white border-orange-300 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300';

                  const shortLockMessage = isLockedByDependency
                    ? `Chờ ${readiness.pendingDependencies
                        .map((pd) => {
                          const depInfo = readiness.dependencies.find((d) => d.id === pd.id);
                          return typeof depInfo?.orderIndex === 'number'
                            ? `B${depInfo.orderIndex + 1}`
                            : pd.name;
                        })
                        .join(', ')}`
                    : isLockedByActiveStep && blockingActiveStep
                    ? `Chờ xong B${blockingActiveIndex + 1}`
                    : isLockedByQueuePosition
                    ? `Hàng chờ #${effectiveQueuePosition} — Cần bắt đầu hồ sơ #1 trước`
                    : '';

                  return (
                    <div key={stepInstanceId || i} className="flex gap-3.5">
                      {/* CỘT TRÁI: Trục timeline nối liên tục Bước 1 -> 2 -> 3 */}
                      <div className="flex flex-col items-center flex-shrink-0 w-7">
                        <span
                          className={`w-7 h-7 rounded-full border text-[11px] font-bold flex items-center justify-center flex-shrink-0 transition-all ${nodeClass}`}
                          title={isLockedForMe ? lockReason : `Bước ${stepNumber}`}
                        >
                          {isDone ? (
                            <CheckIcon className="w-3.5 h-3.5" />
                          ) : isLockedForMe ? (
                            <LockIcon className="w-3 h-3" />
                          ) : (
                            stepNumber
                          )}
                        </span>
                        {!isLast && (
                          <div className={`w-[2px] flex-1 my-1.5 rounded-full min-h-[20px] ${connectorClass}`} />
                        )}
                      </div>

                      {/* CỘT PHẢI: Thẻ bước */}
                      <div className={`flex-1 min-w-0 ${isLast ? '' : 'pb-4'}`}>
                        <div className={`rounded-xl border transition-colors p-3 sm:p-4 space-y-3 ${cardClass}`}>
                          {/* Hàng tiêu đề & trạng thái */}
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3">
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4
                                  className={`text-[14px] font-bold leading-snug ${
                                    !isMyStep || isLockedForMe ? 'text-slate-600' : 'text-slate-900'
                                  }`}
                                >
                                  Bước {stepNumber}: {getStepTitle(st, i)}
                                </h4>
                                {isMyStep && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                                    Của bạn
                                  </span>
                                )}
                                {requiresPdf && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    <FilePdfIcon className="w-3 h-3 text-indigo-600" />
                                    <span>Bắt buộc PDF</span>
                                  </span>
                                )}
                                {requiresImage && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                    <ImageIcon className="w-3 h-3 text-amber-600" />
                                    <span>Bắt buộc Ảnh</span>
                                  </span>
                                )}
                                {isQueuedStep && (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                      effectiveQueuePosition === 1
                                        ? 'bg-orange-600 text-white border-orange-600'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                    title="SLA chỉ bắt đầu tính khi bạn bấm Bắt đầu thực hiện"
                                  >
                                    {effectiveQueuePosition != null
                                      ? `⏳ Hàng chờ #${effectiveQueuePosition}`
                                      : '⏳ Đang xếp hàng chờ'}
                                    {' · SLA tính khi bắt đầu'}
                                  </span>
                                )}
                              </div>

                              {/* Hàng ngữ cảnh: Người phụ trách + Ràng buộc dependsOn trực quan bằng icon & chip */}
                              <div className="flex items-center gap-x-2.5 gap-y-1.5 text-[12px] text-slate-500 flex-wrap">
                                <span className="inline-flex items-center gap-1.5">
                                  <UserIcon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                                  <span className={isMyStep ? 'font-medium text-slate-700' : 'text-slate-500'}>
                                    {readiness.assigneeName}
                                  </span>
                                </span>

                                {!isMyStep && (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                    <span>·</span>
                                    <LockIcon className="w-3 h-3" />
                                    <span>Chỉ xem</span>
                                  </span>
                                )}

                                {readiness.hasDependencies && readiness.dependencies.length > 0 && (
                                  <div className="inline-flex items-center gap-1.5 flex-wrap">
                                    <span className="text-slate-300">|</span>
                                    <LinkIcon
                                      className={`w-3.5 h-3.5 flex-shrink-0 ${
                                        readiness.canDoNow ? 'text-emerald-500' : 'text-amber-500'
                                      }`}
                                    />
                                    {readiness.dependencies.map((dep, depIdx) => {
                                      const depNum =
                                        typeof dep.orderIndex === 'number' ? dep.orderIndex + 1 : null;
                                      const isDepInProgress = !dep.isDone && dep.status === 'IN_PROGRESS';
                                      return (
                                        <span
                                          key={dep.id || depIdx}
                                          title={
                                            dep.isDone
                                              ? `Bước tiền đề ${depNum ? `B${depNum} · ` : ''}${dep.name} đã xong`
                                              : `Cần hoàn thành ${depNum ? `B${depNum} · ` : ''}${dep.name} trước${
                                                  isDepInProgress && !dep.hasEvidence
                                                    ? ' (chưa nộp minh chứng)'
                                                    : ''
                                                }`
                                          }
                                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                                            dep.isDone
                                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-700'
                                              : 'bg-amber-50/80 border-amber-200 text-amber-900'
                                          }`}
                                        >
                                          {dep.isDone ? (
                                            <CheckIcon className="w-3 h-3 text-emerald-600 flex-shrink-0" />
                                          ) : (
                                            <LockIcon
                                              className={`w-3 h-3 flex-shrink-0 ${
                                                isDepInProgress ? 'text-orange-500' : 'text-amber-600'
                                              }`}
                                            />
                                          )}
                                          {depNum !== null && (
                                            <span className="font-mono-cf text-[10px] font-bold opacity-80">
                                              B{depNum}
                                            </span>
                                          )}
                                          <span className="truncate max-w-[140px]">{dep.name}</span>
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {st.notes && st.notes.trim() && (
                                <p className="text-[12px] text-slate-500 leading-relaxed pt-0.5">
                                  {st.notes}
                                </p>
                              )}
                            </div>

                            <span
                              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap flex-shrink-0 ${stInfo.cls}`}
                            >
                              {stInfo.label}
                            </span>
                          </div>

                          {/* V49: Checklist thực thi tương tác (tick/bỏ tick) — fallback V47 chỉ đọc cho vé cũ */}
                          {(() => {
                            if (runtimeSubSteps.length > 0) {
                              const allChecked =
                                totalSubSteps > 0 && completedSubSteps >= totalSubSteps;
                              return (
                                <div
                                  className={`rounded-xl border px-3.5 py-3 space-y-2 ${
                                    allChecked
                                      ? 'bg-emerald-50/60 border-emerald-200/80'
                                      : 'bg-sky-50/70 border-sky-200/80'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <p
                                      className={`text-[11.5px] font-bold ${
                                        allChecked ? 'text-emerald-900' : 'text-sky-900'
                                      }`}
                                    >
                                      Checklist thực thi
                                    </p>
                                    <span
                                      className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full border ${
                                        allChecked
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                          : 'bg-white text-sky-800 border-sky-200'
                                      }`}
                                    >
                                      {completedSubSteps}/{totalSubSteps} hoàn thành
                                    </span>
                                  </div>

                                  {isMyStep &&
                                    !isDone &&
                                    !isLockedForMe &&
                                    statusUpper !== 'IN_PROGRESS' && (
                                      <p className="text-[11px] text-sky-700 font-medium">
                                        Bấm <strong>«Bắt đầu thực hiện»</strong> để mở khóa tick hoàn thành từng mục checklist.
                                      </p>
                                    )}

                                  <div className="space-y-1.5">
                                    {runtimeSubSteps.map((sub, subIdx) => {
                                      const toggleKey = `${stepInstanceId}:${sub.id}`;
                                      const isBusy = togglingSubStepKey === toggleKey;
                                      return (
                                        <button
                                          key={sub.id || subIdx}
                                          type="button"
                                          disabled={!canToggleSubStep || Boolean(togglingSubStepKey)}
                                          onClick={() => handleToggleSubStep(stepInstanceId, sub)}
                                          className={`w-full text-left rounded-lg border px-2.5 py-2 flex items-start gap-2.5 transition-colors ${
                                            sub.completed
                                              ? 'bg-white/90 border-emerald-200/80'
                                              : 'bg-white border-slate-200/90'
                                          } ${
                                            canToggleSubStep
                                              ? 'cursor-pointer hover:border-orange-300'
                                              : 'cursor-default opacity-85'
                                          }`}
                                          title={
                                            canToggleSubStep
                                              ? sub.completed
                                                ? 'Bấm để bỏ đánh dấu hoàn thành'
                                                : 'Bấm để đánh dấu đã hoàn thành'
                                              : undefined
                                          }
                                        >
                                          <span
                                            className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center flex-shrink-0 border transition-colors ${
                                              isBusy
                                                ? 'border-orange-400 bg-orange-50'
                                                : sub.completed
                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                : canToggleSubStep
                                                ? 'border-slate-300 bg-white'
                                                : 'border-slate-200 bg-slate-100'
                                            }`}
                                          >
                                            {isBusy ? (
                                              <span className="w-2.5 h-2.5 rounded-full border-2 border-orange-500 border-t-transparent animate-spin" />
                                            ) : sub.completed ? (
                                              <CheckIcon className="w-3 h-3 text-white" />
                                            ) : null}
                                          </span>

                                          <div className="min-w-0 flex-1">
                                            <div className="text-[12px] leading-snug">
                                              <span className="font-mono-cf text-[11px] font-bold text-slate-400 mr-1.5">
                                                {sub.orderIndex || subIdx + 1}.
                                              </span>
                                              <span
                                                className={`font-semibold ${
                                                  sub.completed
                                                    ? 'line-through text-slate-400'
                                                    : 'text-slate-800'
                                                }`}
                                              >
                                                {sub.title}
                                              </span>
                                              {sub.description ? (
                                                <span className="text-slate-500">
                                                  {' '}
                                                  — {sub.description}
                                                </span>
                                              ) : null}
                                            </div>

                                            {sub.completed &&
                                              (sub.completedAt || sub.completedByName) && (
                                                <p className="text-[10.5px] text-emerald-700 mt-0.5">
                                                  ✓ Đã hoàn thành
                                                  {sub.completedAt
                                                    ? ` lúc ${formatVnDateTime(sub.completedAt)}`
                                                    : ''}
                                                  {sub.completedByName
                                                    ? ` · ${sub.completedByName}`
                                                    : ''}
                                                </p>
                                              )}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            }

                            const tplId = String(
                              (st as any).stepId ||
                                (st as any).templateStepId ||
                                (st as any).step?.stepId ||
                                '',
                            ).trim();
                            const stepChecklist: SubStepItem[] =
                              tplId && Array.isArray(subStepsByStepId[tplId])
                                ? subStepsByStepId[tplId]
                                : [];
                            if (stepChecklist.length === 0) return null;
                            return (
                              <div className="rounded-lg bg-sky-50/70 border border-sky-200/80 px-3 py-2.5 space-y-1.5">
                                <p className="text-[11px] font-bold text-sky-900">
                                  Checklist hướng dẫn thực hiện ({stepChecklist.length} mục)
                                </p>
                                <ol className="space-y-1">
                                  {stepChecklist.map((sub, subIdx) => (
                                    <li
                                      key={sub.subStepId || subIdx}
                                      className="text-[12px] text-slate-700 leading-snug flex items-start gap-2"
                                    >
                                      <span className="font-mono-cf text-[11px] font-bold text-sky-700 mt-0.5 flex-shrink-0">
                                        {subIdx + 1}.
                                      </span>
                                      <div className="min-w-0">
                                        <span className="font-semibold text-slate-800">{sub.title}</span>
                                        {sub.description ? (
                                          <span className="text-slate-500"> — {sub.description}</span>
                                        ) : null}
                                      </div>
                                    </li>
                                  ))}
                                </ol>
                              </div>
                            );
                          })()}

                          {/* Minh chứng đã nộp của riêng bước này */}
                          {st.evidences && st.evidences.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              <p className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
                                <PaperclipIcon className="w-3 h-3 text-slate-400" />
                                <span>Minh chứng ({st.evidences.length})</span>
                              </p>
                              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                                {st.evidences.map((ev, evIdx) => (
                                  <div
                                    key={ev.evidenceId || evIdx}
                                    onClick={() => setZoomUrl(ev.imageUrl)}
                                    className="group relative aspect-video rounded-lg overflow-hidden border border-slate-200 bg-slate-100 cursor-pointer"
                                    title="Nhấn để phóng to ảnh minh chứng"
                                  >
                                    <img
                                      src={ev.imageUrl}
                                      alt="Minh chứng bước"
                                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                    />
                                    <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-semibold">
                                      <ZoomInIcon className="w-3.5 h-3.5 text-white" />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* V50/V55: Khu vực Nghiệm thu Tầng 1 (PDF theo bước) */}
                          {stepInstanceId && (
                            <StepAcceptancePanel
                              stepId={stepInstanceId}
                              stepName={getStepTitle(st, i)}
                              stepStatus={st.status}
                              role="STAFF"
                              currentUserId={currentUser.userId}
                              isMyStep={isMyStep}
                              isChecklistComplete={!hasIncompleteSubSteps}
                              isPdfRequired={requiresPdf}
                              onSubmissionsLoaded={(sid, list) =>
                                setStepSubmissionsMap((prev) => ({ ...prev, [sid]: list }))
                              }
                              onChanged={refreshAllTicketSteps}
                            />
                          )}

                          {/* Thanh thao tác — chỉ hiện trên bước thuộc bạn khi đã mở khóa (hoặc đã duyệt hoàn thành) */}
                          {isMyStep && (
                            isCompleted ? (
                              <div className="pt-3 border-t border-slate-100 inline-flex items-center gap-1.5 text-[12px] font-medium text-emerald-700 w-full">
                                <CheckIcon className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                                <span>Đã duyệt hoàn thành</span>
                              </div>
                            ) : isLockedForMe ? (
                              /* Bước chưa mở khóa: hiển thị 1 dòng gọn nếu khóa do bước đang làm khác hoặc thứ tự hàng chờ FIFO */
                              (isLockedByActiveStep || isLockedByQueuePosition) && shortLockMessage ? (
                                <div
                                  className={`pt-2.5 border-t border-slate-100 inline-flex items-center gap-1.5 text-[11.5px] font-medium w-full ${
                                    isLockedByQueuePosition ? 'text-amber-700' : 'text-slate-500'
                                  }`}
                                  title={lockReason}
                                >
                                  <LockIcon
                                    className={`w-3.5 h-3.5 flex-shrink-0 ${
                                      isLockedByQueuePosition ? 'text-amber-600' : 'text-slate-400'
                                    }`}
                                  />
                                  <span>{shortLockMessage}</span>
                                </div>
                              ) : null
                            ) : (
                              <div className="pt-3 border-t border-slate-100 space-y-2.5">
                                {(needsChecklistHint || needsPdfHint || needsImageHint) && (
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {needsChecklistHint && (
                                      <span
                                        className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200"
                                        title="Hoàn thành toàn bộ checklist trước khi nhấn Đã giải quyết"
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" />
                                        <span>
                                          Còn {totalSubSteps - completedSubSteps}/{totalSubSteps} checklist
                                        </span>
                                      </span>
                                    )}

                                    {needsPdfHint && (
                                      <span
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200"
                                        title="Bước này yêu cầu nộp ít nhất 1 PDF Nghiệm thu Tầng 1 trước khi nhấn Đã giải quyết"
                                      >
                                        <FilePdfIcon className="w-3 h-3 text-indigo-600 flex-shrink-0" />
                                        <span>Thiếu PDF Tầng 1</span>
                                      </span>
                                    )}

                                    {needsImageHint && (
                                      <span
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200"
                                        title="Bước này yêu cầu tải lên ít nhất 1 ảnh bằng chứng hiện trường trước khi nhấn Đã giải quyết"
                                      >
                                        <ImageIcon className="w-3 h-3 text-orange-600 flex-shrink-0" />
                                        <span>Thiếu ảnh bằng chứng</span>
                                      </span>
                                    )}
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {statusUpper === 'RESOLVED' ? (
                                      <span className="h-9 sm:h-8 inline-flex items-center gap-1.5 rounded-lg px-3 border border-emerald-200 bg-emerald-50 text-emerald-700 text-[12px] font-semibold whitespace-nowrap">
                                        <CheckIcon className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                                        <span>Đã giải quyết · Chờ quản lý duyệt</span>
                                      </span>
                                    ) : statusUpper !== 'IN_PROGRESS' ? (
                                      <button
                                        type="button"
                                        disabled={submitting || !canOperate}
                                        onClick={() => handleStepStatusChange(stepInstanceId, 'IN_PROGRESS')}
                                        className="h-9 sm:h-8 px-3 rounded-lg text-[12px] font-semibold bg-slate-900 hover:bg-slate-800 text-white shadow-2xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                                        title="Chuyển bước này sang Đang xử lý"
                                      >
                                        <span>▶</span>
                                        <span>Bắt đầu thực hiện</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={submitting || !canOperate || !canMarkResolved}
                                        onClick={() => handleStepStatusChange(stepInstanceId, 'RESOLVED')}
                                        className="h-9 sm:h-8 px-3 rounded-lg text-[12px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                                        title={
                                          canMarkResolved
                                            ? 'Đánh dấu bước này đã giải quyết để gửi quản lý duyệt'
                                            : [
                                                hasIncompleteSubSteps
                                                  ? `còn ${totalSubSteps - completedSubSteps}/${totalSubSteps} mục checklist`
                                                  : null,
                                                missingRequiredPdf ? 'thiếu PDF Nghiệm thu Tầng 1' : null,
                                                missingRequiredImage ? 'thiếu ảnh bằng chứng hiện trường' : null,
                                              ]
                                                .filter(Boolean)
                                                .join(', ')
                                                .replace(/^./, (c) => `Chưa thể hoàn tất: ${c}`)
                                        }
                                      >
                                        <CheckIcon className="w-3.5 h-3.5 text-white flex-shrink-0" />
                                        <span>Đã giải quyết</span>
                                      </button>
                                    )}
                                  </div>

                                  {!isTicketCompleted && statusUpper !== 'RESOLVED' && (
                                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                                      <button
                                        type="button"
                                        disabled={submitting || !canOperate}
                                        onClick={() =>
                                          openRequestModal(
                                            stepInstanceId,
                                            `Yêu cầu hỗ trợ bước: ${getStepTitle(st, i)}`
                                          )
                                        }
                                        className="h-9 sm:h-8 px-3 rounded-lg text-[12px] font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex-1 sm:flex-none whitespace-nowrap"
                                        title="Báo vướng mắc cho Quản lý điều phối"
                                      >
                                        <MessageSquareIcon className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                                        <span>Báo vướng mắc</span>
                                      </button>

                                      <button
                                        type="button"
                                        disabled={submitting || !canOperate}
                                        onClick={() => openEvidenceForStep(stepInstanceId)}
                                        className="h-9 sm:h-8 px-3 rounded-lg text-[12px] font-semibold bg-orange-600 hover:bg-orange-700 text-white shadow-2xs transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex-1 sm:flex-none whitespace-nowrap"
                                        title={
                                          requiresImage
                                            ? 'Bước này bắt buộc tải ảnh bằng chứng hiện trường'
                                            : 'Tải ảnh/video minh chứng (tùy chọn) cho bước này'
                                        }
                                      >
                                        <CameraIcon className="w-3.5 h-3.5 text-white flex-shrink-0" />
                                        <span>{needsImageHint ? 'Tải ảnh (Bắt buộc)' : 'Tải minh chứng'}</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* V50: NGHỊEM THU TẦNG 2 — BIÊN BẢN TỔNG HỒ SƠ (STAFF XÁC NHẬN / KHIẾU NẠI) */}
          {ticketId && (
            <TicketAcceptanceReportPanel
              ticketId={ticketId}
              ticketStatus={ticket.status}
              allStepsCompleted={
                allSteps.length > 0 &&
                allSteps.every((s) => String(s.status || '').toUpperCase() === 'COMPLETED')
              }
              completedStepsCount={
                allSteps.filter((s) => String(s.status || '').toUpperCase() === 'COMPLETED').length
              }
              totalStepsCount={allSteps.length}
              role="STAFF"
              currentUserId={currentUser.userId}
              onChanged={refreshAllTicketSteps}
            />
          )}

          {/* 2. TỔNG HỢP TOÀN BỘ MINH CHỨNG HIỆN TRƯỜNG */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
              <div>
                <h3 className={SECTION_TITLE}>
                  Kho minh chứng tổng hợp ({evidencesList.length})
                </h3>
                <p className="text-[12px] text-slate-500 mt-0.5">
                  Toàn bộ hình ảnh, video nghiệm thu đã tải lên của hồ sơ
                </p>
              </div>
              {!isTicketCompleted && eligibleStepsForEvidence.length > 0 && (
                <button
                  type="button"
                  onClick={() => openEvidenceModal()}
                  className="h-8 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-semibold text-[12px] transition-colors shadow-2xs cursor-pointer"
                >
                  + Tải thêm minh chứng
                </button>
              )}
            </div>

            {evidencesList.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-gray-200 rounded-2xl bg-gray-50/50 space-y-2">
                <p className="text-[13px] font-bold text-gray-500">Chưa có minh chứng xử lý nào được tải lên</p>
                <p className="text-[11px] text-gray-400">
                  Tải minh chứng tại từng bước ở trên hoặc nhấn "Tải thêm minh chứng" để nộp kết quả nghiệm thu
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {evidencesList.map((ev, idx) => (
                  <div
                    key={ev.evidenceId || idx}
                    onClick={() => setZoomUrl(ev.imageUrl)}
                    className="border border-gray-200 rounded-xl overflow-hidden bg-gray-50 group cursor-pointer shadow-2xs hover:shadow-xs transition-shadow"
                  >
                    <div className="aspect-video relative overflow-hidden bg-gray-200">
                      <img
                        src={ev.imageUrl}
                        alt="Minh chứng xử lý"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold">
                        <span className="inline-flex items-center gap-1"><ZoomInIcon className="w-3.5 h-3.5 text-white" /> Phóng to</span>
                      </div>
                    </div>
                    <div className="p-2 space-y-0.5">
                      <p className="text-[11px] text-gray-800 font-semibold line-clamp-2">
                        {ev.resolutionNote || 'Minh chứng xử lý'}
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-gray-400 font-mono-cf pt-1">
                        <span>{ev.staffName || 'Cán bộ kỹ thuật'}</span>
                        <span>{formatVnDate(ev.createdAt, '')}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ================= MODAL: GỬI YÊU CẦU TỚI QUẢN LÝ (POST /api/v1/staff/requests) ================= */}
      {modalType === 'request' && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-lg w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600 text-sm">
                  <SendIcon className="w-4 h-4 text-orange-600" />
                </span>
                <div>
                  <h3 className="text-[15px] font-bold text-gray-900">Gửi yêu cầu tới Quản lý điều phối</h3>
                  <p className="text-[11px] text-gray-500">
                    Tạo thông báo thời gian thực gửi Quản lý điều phối để xem xét & điều chỉnh hồ sơ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer p-1 rounded-lg hover:bg-gray-100"
              >
                ✕
              </button>
            </div>

            {/* Gợi ý mẫu yêu cầu nhanh */}
            <div>
              <label className="text-[11px] font-bold text-gray-500 block mb-1.5">Gợi ý yêu cầu nhanh:</label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: 'Đề xuất từ chối hồ sơ',
                    title: 'Đề xuất từ chối tiếp nhận hồ sơ do không hợp lệ',
                    content: 'Kính gửi Quản lý điều phối: Qua khảo sát thực tế, sự cố không tồn tại hoặc phản ánh không đúng sự thật. Đề xuất Quản lý điều phối xem xét từ chối hồ sơ.',
                  },
                  {
                    label: 'Đề xuất gia hạn thời hạn xử lý',
                    title: 'Đề xuất gia hạn thời hạn xử lý sự cố',
                    content: 'Kính gửi Quản lý điều phối: Do điều kiện khách quan (thời tiết / vật tư chưa về kịp), bước xử lý cần thêm thời gian để hoàn thành đúng tiêu chuẩn. Đề xuất gia hạn thời hạn xử lý.',
                  },
                  {
                    label: 'Xin hỗ trợ nhân lực/vật tư',
                    title: 'Đề xuất xin hỗ trợ thêm thiết bị và nhân lực',
                    content: 'Kính gửi Quản lý điều phối: Quy mô sự cố phức tạp hơn dự kiến, kính đề nghị Quản lý điều phối thêm nhân lực và thiết bị hỗ trợ xử lý hiện trường.',
                  },
                ].map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setRequestTitle(preset.title);
                      setRequestContent(preset.content);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-gray-50 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-200 border border-gray-200 text-gray-700 transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Bước liên quan (tùy chọn) */}
            {allSteps.length > 0 && (
              <div>
                <label className="text-[11px] font-bold text-gray-600 block mb-1">
                  Bước xử lý liên quan (tùy chọn):
                </label>
                <select
                  value={requestStepId}
                  onChange={(e) => setRequestStepId(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-xs text-gray-800 font-medium outline-none focus:border-orange-500"
                >
                  <option value="">-- Toàn bộ hồ sơ (Không gắn riêng bước cụ thể) --</option>
                  {allSteps.map((st, i) => {
                    const access = getStepAccessState(st, i);
                    return (
                      <option
                        key={access.stepInstanceId || i}
                        value={access.stepInstanceId}
                        disabled={!access.canOperate}
                      >
                        Bước {access.stepNumber}: {getStepTitle(st, i)} ({statusInfo(st.status || 'PENDING').label})
                        {!access.isMyStep
                          ? ' — Cán bộ khác'
                          : !access.canOperate
                          ? ' — Đang khóa'
                          : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Tiêu đề yêu cầu */}
            <div>
              <label className="text-[11px] font-bold text-gray-600 block mb-1">
                Tiêu đề yêu cầu <span className="text-red-500">*</span>:
              </label>
              <input
                type="text"
                value={requestTitle}
                onChange={(e) => setRequestTitle(e.target.value)}
                maxLength={255}
                placeholder="Ví dụ: Đề xuất gia hạn thời gian / Chuyển giao phòng ban..."
                className="w-full bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-xs text-gray-800 outline-none focus:border-orange-500 font-semibold"
              />
            </div>

            {/* Nội dung chi tiết */}
            <div>
              <label className="text-[11px] font-bold text-gray-600 block mb-1">
                Nội dung chi tiết yêu cầu <span className="text-red-500">*</span>:
              </label>
              <textarea
                value={requestContent}
                onChange={(e) => setRequestContent(e.target.value)}
                rows={4}
                placeholder="Nhập chi tiết lý do, nguyên nhân thực tế tại hiện trường và đề xuất cụ thể..."
                className="w-full bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-xs text-gray-800 outline-none focus:border-orange-500 resize-none font-medium"
              />
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-semibold text-xs hover:bg-gray-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleRequestSubmit}
                disabled={submitting || !requestTitle.trim() || !requestContent.trim()}
                className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {submitting ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeLinecap="round" />
                    </svg>
                    <span>Đang gửi yêu cầu...</span>
                  </>
                ) : (
                  <>
                    <SendIcon className="w-3.5 h-3.5 text-white" />
                    <span>Gửi yêu cầu tới Quản lý điều phối</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: GỬI MINH CHỨNG XỬ LÝ (API 5) ================= */}
      {modalType === 'evidence' && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-lg w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-1.5"><CameraIcon className="w-4 h-4 text-gray-700" /> Tải lên minh chứng xử lý</h3>
              <button onClick={() => setModalType(null)} className="text-gray-400 hover:text-gray-700 cursor-pointer">✕</button>
            </div>

            {/* Chọn bước nếu hồ sơ có nhiều bước */}
            {allSteps.length > 0 ? (
              <div>
                <label className="text-[11px] font-bold text-gray-500 block mb-1.5">
                  Bước xử lý áp dụng:
                </label>
                <select
                  value={selectedStepId}
                  onChange={(e) => setSelectedStepId(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-xs text-gray-800 font-semibold outline-none focus:border-orange-500 cursor-pointer"
                >
                  {allSteps.map((st, i) => {
                    const access = getStepAccessState(st, i);
                    return (
                      <option
                        key={access.stepInstanceId || i}
                        value={access.stepInstanceId}
                        disabled={!access.canOperate}
                      >
                        Bước {access.stepNumber}: {getStepTitle(st, i)} ({statusInfo(st.status || 'PENDING').label})
                        {!access.isMyStep
                          ? ' — Cán bộ khác phụ trách'
                          : !access.canOperate
                          ? ' — Đang khóa'
                          : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            ) : (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[12px] text-amber-800 flex items-start gap-2">
                <AlertTriangleIcon className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Hồ sơ chưa có bước xử lý</p>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    Hệ thống yêu cầu gắn minh chứng với một bước xử lý cụ thể. Vui lòng kiểm tra lại quy trình xử lý.
                  </p>
                </div>
              </div>
            )}

            {/* Thông tin vị trí đóng dấu tự động */}
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2">
              <div className="min-w-0 flex items-start gap-2">
                <MapPinIcon className="w-4 h-4 text-orange-600 flex-shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-700">Dấu đóng trên ảnh:</span>
                    {locatingGps ? (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700">
                        Đang lấy GPS...
                      </span>
                    ) : stampLocation?.source === 'gps' ? (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                        GPS trực tiếp
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">
                        Theo vị trí hồ sơ
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 truncate mt-0.5">
                    {stampLocation?.address || ticket.address || 'Đang xác định địa chỉ hiện trường...'}
                  </p>
                  {stampLocation?.coordsText && (
                    <p className="text-[10px] font-mono-cf text-slate-400">
                      GPS: {stampLocation.coordsText}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshStampLocation()}
                disabled={locatingGps || stampingFiles}
                className="flex-shrink-0 text-[11px] font-semibold px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer disabled:opacity-50"
              >
                Lấy lại GPS
              </button>
            </div>

            {/* Chọn tệp: Mobile Web chỉ hiện Camera; Desktop Web hiện Choose Files chuẩn */}
            <div className="space-y-2">
              <label className="text-[11px] font-bold text-gray-500 block">
                {isMobileWeb
                  ? `Chụp ảnh minh chứng hiện trường (tối đa 7 ảnh — hiện có ${evidenceFiles.length}/7):`
                  : `Chọn tệp minh chứng (ảnh/video, tối đa 7 tệp — hiện có ${evidenceFiles.length}/7):`}
              </label>

              {isMobileWeb ? (
                <div className="space-y-1.5">
                  <label
                    className={`w-full h-11 px-4 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-700 text-[12px] font-bold flex items-center justify-center gap-2 transition-colors ${
                      stampingFiles || evidenceFiles.length >= 7
                        ? 'opacity-50 pointer-events-none'
                        : 'cursor-pointer'
                    }`}
                  >
                    <CameraIcon className="w-4 h-4 text-orange-600" />
                    <span>
                      {stampingFiles
                        ? 'Đang đóng dấu ngày giờ & vị trí...'
                        : evidenceFiles.length > 0
                        ? 'Chụp thêm ảnh (Camera)'
                        : 'Chụp ảnh ngay (Camera)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFileSelect}
                      disabled={stampingFiles || evidenceFiles.length >= 7}
                      className="hidden"
                    />
                  </label>
                  <p className="text-[10.5px] text-slate-500">
                    Ảnh chụp trực tiếp từ Camera sẽ tự động gắn logo CityFix, thời gian & tọa độ hiện trường.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/*"
                    onChange={handleFileSelect}
                    disabled={stampingFiles || evidenceFiles.length >= 7}
                    className="block w-full text-xs text-slate-600 bg-gray-50 border border-gray-300 rounded-xl p-1.5 cursor-pointer file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-orange-50 file:text-orange-700 hover:file:bg-orange-100 disabled:opacity-50"
                  />
                  <p className="text-[10.5px] text-slate-500">
                    Ảnh tải lên sẽ tự động đóng dấu ngày giờ, địa chỉ & GPS hiện trường; tệp video giữ nguyên bản.
                  </p>
                </div>
              )}

              {stampingFiles && (
                <div className="px-3 py-2 rounded-xl bg-orange-50 border border-orange-200 text-[11px] font-semibold text-orange-700 flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-orange-500 border-t-transparent animate-spin inline-block flex-shrink-0" />
                  <span>Đang đóng dấu ngày giờ & vị trí hiện trường lên ảnh...</span>
                </div>
              )}
            </div>

            {/* Previews */}
            {evidencePreviews.length > 0 && (
              <div className="grid grid-cols-3 gap-2 max-h-44 overflow-y-auto p-1.5 bg-gray-50 rounded-xl border border-gray-200">
                {evidencePreviews.map((preview, i) => {
                  const meta = evidenceMeta[i];
                  const isVideo = meta?.isVideo ?? evidenceFiles[i]?.type?.startsWith('video/');
                  return (
                    <div
                      key={preview}
                      className="relative aspect-video rounded-lg overflow-hidden border border-gray-200 bg-slate-900 group"
                    >
                      {isVideo ? (
                        <video
                          src={preview}
                          className="w-full h-full object-cover"
                          muted
                          playsInline
                        />
                      ) : (
                        <img
                          src={preview}
                          alt="Preview"
                          onClick={() => setZoomUrl(preview)}
                          title="Nhấn để phóng to kiểm tra dấu đóng trên ảnh"
                          className="w-full h-full object-cover cursor-zoom-in"
                        />
                      )}
                      <span
                        className={`absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          isVideo
                            ? 'bg-slate-900/80 text-white'
                            : meta?.stamped
                            ? 'bg-emerald-600/90 text-white'
                            : 'bg-slate-800/80 text-white'
                        }`}
                      >
                        {isVideo ? 'Video' : meta?.stamped ? 'Đã đóng dấu' : 'Ảnh'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(i)}
                        className="absolute top-1 right-1 w-5 h-5 bg-black/70 hover:bg-red-600 text-white rounded-full flex items-center justify-center text-[10px] font-bold cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Ghi chú */}
            <div>
              <label className="text-[11px] font-bold text-gray-500 block mb-1.5">Ghi chú kết quả xử lý:</label>
              <textarea
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                rows={3}
                placeholder="Mô tả công việc đã hoàn thành tại hiện trường..."
                className="w-full bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-xs text-gray-800 outline-none focus:border-orange-500 resize-none font-medium"
              />
            </div>

            {/* Hướng dẫn quy trình xử lý */}
            <div className="p-3 bg-orange-50/70 border border-orange-200 rounded-xl text-[12px] text-slate-800 flex items-start gap-2.5">
              <InfoIcon className="w-4 h-4 text-orange-600 flex-shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-[12px] text-orange-800">Quy trình nghiệm thu:</p>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  Gửi minh chứng sẽ chuyển bước này sang trạng thái <strong>"Đã giải quyết"</strong>. Khi <strong>tất cả các bước</strong> của hồ sơ đều được giải quyết, hồ sơ sẽ chuyển sang <strong>"Đã giải quyết"</strong> để Quản lý điều phối thẩm định và phê duyệt hoàn thành.
                </p>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-semibold text-xs hover:bg-gray-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleEvidenceSubmit}
                disabled={submitting || stampingFiles || evidenceFiles.length === 0}
                className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-xs cursor-pointer disabled:opacity-50"
              >
                {stampingFiles
                  ? 'Đang đóng dấu...'
                  : submitting
                  ? 'Đang tải lên...'
                  : `Tải lên (${evidenceFiles.length} tệp)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL PHÓNG TO ẢNH ================= */}
      {zoomUrl && (
        <div
          onClick={() => setZoomUrl(null)}
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
        >
          <div className="relative max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <img src={zoomUrl} alt="Phóng to" className="w-full h-full object-contain max-h-[85vh]" />
            <button
              onClick={() => setZoomUrl(null)}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center font-bold text-sm hover:bg-red-600 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
