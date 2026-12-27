import { useState, useEffect } from 'react';
import { BuildingIcon, MapPinIcon, TagIcon, TrashIcon, AlertTriangleIcon, InfoIcon, CheckIcon, XIcon, PaperclipIcon, SlidersIcon, ClockIcon, CameraIcon, ZoomInIcon } from '../components/Icons';
import PageHeader, { PAGE_CONTAINER, SOS_ROW_CLASS, SosBadge, SosLeftAccentBar, TicketIdBadge } from '../components/PageHeader';
import { PriorityBadge, DeptLevelBadge } from '../components/StatusBadges';
import { WorkflowDagGraph } from '../components';
import {
  priorityInfo,
  type User,
} from '../data';
import {
  formatVnDateTime,
  parseBackendDate,
  parseVnDateTimeLocal,
  toVnDateTimeLocalInput,
  vnDateTimeLocalToBackendUtc,
} from '../utils/datetime';
import {
  getManagerInitiatedTickets,
  getManagerTickets,
  fetchAllManagerTicketPages,
  isManagerTicketSosActive,
  matchesSearch,
  reviewManagerTicket,
  rejectManagerTicket,
  getSuggestedDepartments,
  updateStepDeadline,
  updateTicketStepDeadlines,
  updateTicketStepStatus,
  deleteTicketStep,
  getTicketSteps,
  getTicketById,
  extractTicketImages,
  normalizeManagerTicket,
  updateStepDependencies,
  ManagerTicketItem,
  SuggestedDepartment,
  TicketStep,
  getAdminCategories,
  AdminCategory,
  getDepartments,
  DepartmentItem,
  getAllSubCategories,
  AdminSubCategory,
  ApiError,
  getManagerDepartments,
  getStepsBySubCategories,
  getDepartmentStaffsBySubCategories,
  DepartmentStaffUser,
  ReviewStepItemPayload,
  ReviewTicketPayload,
  getAdminSteps,
  AdminStep,
  matchWorkflow,
  recommendStaffForDispatch,
  type WorkflowItem,
  type SmartDispatchRecommendation,
  subscribeWebSocketNotification,
} from '../services';
import {
  formatProvinceName,
  formatWardName,
  detectProvinceFromCoords,
} from '../constants/vnProvinces2025';

interface Props {
  currentUser?: User;
  onOpenTicket: (ticketOrId: any) => void;
}

type ModalView = 'dispatch' | 'reject' | 'steps';

function staffMatchesSpecialty(
  staff: DepartmentStaffUser,
  requiredSpecialtyId?: string | null,
): boolean {
  if (!requiredSpecialtyId) return false;
  return Boolean(
    staff.specialties?.some((sp) => sp.specialtyId === requiredSpecialtyId),
  );
}

function sortStaffsForStep(
  staffs: DepartmentStaffUser[],
  requiredSpecialtyId?: string | null,
): DepartmentStaffUser[] {
  return [...staffs].sort((a, b) => {
    const aSpec = staffMatchesSpecialty(a, requiredSpecialtyId) ? 1 : 0;
    const bSpec = staffMatchesSpecialty(b, requiredSpecialtyId) ? 1 : 0;
    const aAvail = a.isAvailable !== false ? 1 : 0;
    const bAvail = b.isAvailable !== false ? 1 : 0;
    const aScore = aSpec * 2 + aAvail;
    const bScore = bSpec * 2 + bAvail;
    if (bScore !== aScore) return bScore - aScore;
    const aDone = Number(a.completedTasksCount ?? 0);
    const bDone = Number(b.completedTasksCount ?? 0);
    if (aDone !== bDone) return aDone - bDone;
    return (a.fullName || '').localeCompare(b.fullName || '', 'vi');
  });
}

function formatDispatchDistance(meters?: number | null): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) {
    return 'Chưa có GPS';
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatEtaMinutes(minutes?: number | null): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return '—';
  }
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}g ${rem}p` : `${h} giờ`;
}

/**
 * Xác định các STAFF đang được gán ở các bước CHẠY SONG SONG với targetIdx
 * (2 bước không phụ thuộc lẫn nhau trong DAG) để loại trừ qua excludedStaffIds.
 */
function getParallelAssignedStaffIds(
  steps: ReviewStepItemPayload[],
  targetIdx: number
): string[] {
  const n = steps.length;
  if (n <= 1 || targetIdx < 0 || targetIdx >= n) return [];

  const stepIdToIdx = new Map<string, number>();
  steps.forEach((s, idx) => {
    if (s.stepId) stepIdToIdx.set(s.stepId, idx);
  });

  // adj[parent] -> children (steps that depend on parent)
  const adj: number[][] = Array.from({ length: n }, () => []);
  steps.forEach((s, idx) => {
    (s.dependsOnStepIds || []).forEach((depId) => {
      const parentIdx = stepIdToIdx.get(depId);
      if (parentIdx !== undefined && parentIdx !== idx) {
        adj[parentIdx].push(idx);
      }
    });
  });

  const canReach = (from: number, to: number): boolean => {
    const visited = new Set<number>();
    const stack = [...adj[from]];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === to) return true;
      if (visited.has(cur)) continue;
      visited.add(cur);
      adj[cur].forEach((nxt) => stack.push(nxt));
    }
    return false;
  };

  const excluded: string[] = [];
  for (let j = 0; j < n; j++) {
    if (j === targetIdx) continue;
    const isSequential = canReach(targetIdx, j) || canReach(j, targetIdx);
    if (!isSequential && steps[j]?.assigneeId) {
      excluded.push(steps[j].assigneeId);
    }
  }
  return Array.from(new Set(excluded));
}

export default function ManagerDispatch({ currentUser, onOpenTicket }: Props) {
  // 1. Danh sách vé chờ điều phối
  const [tickets, setTickets] = useState<ManagerTicketItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [allSubCategories, setAllSubCategories] = useState<AdminSubCategory[]>([]);
  const [, setSubCategories] = useState<AdminSubCategory[]>([]);
  const [allSystemSteps, setAllSystemSteps] = useState<AdminStep[]>([]);

  // Danh sách cán bộ lấy từ GET /api/v1/manager/tickets/departments (fallback chung)
  const [staffList, setStaffList] = useState<DepartmentStaffUser[]>([]);
  // Danh sách phòng ban mà Manager đang trực tiếp quản lý (dùng cho Smart Dispatch để tránh 403)
  const [managerManagedDepts, setManagerManagedDepts] = useState<
    Array<{ departmentId: string; name: string; managementLevel?: string }>
  >([]);
  // Danh sách cán bộ theo từng subCategoryId từ GET /api/v1/departments/staffs/by-sub-category
  const [staffBySubCategoryMap, setStaffBySubCategoryMap] = useState<Record<string, DepartmentStaffUser[]>>({});

  // Giai đoạn 3: Trạng thái Smart Dispatch theo từng bước trong Modal Duyệt
  const [smartRecByStep, setSmartRecByStep] = useState<
    Record<
      number,
      {
        loading: boolean;
        deptId?: string;
        data?: SmartDispatchRecommendation;
        error?: string;
      }
    >
  >({});
  const [autoRecommendingAll, setAutoRecommendingAll] = useState(false);

  // 2. Vé đang chọn thao tác
  const [selectedTicket, setSelectedTicket] = useState<ManagerTicketItem | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState<number>(0);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [loadingTicketDetail, setLoadingTicketDetail] = useState<boolean>(false);
  const [modalView, setModalView] = useState<ModalView>('dispatch');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // 3. Form Duyệt & Điều phối theo chuẩn BE mới
  const [reviewCatId, setReviewCatId] = useState('');
  const [selectedSubCategoryIds, setSelectedSubCategoryIds] = useState<string[]>([]);
  const [primarySubCategoryCount, setPrimarySubCategoryCount] = useState<number>(1);
  const [reviewSteps, setReviewSteps] = useState<ReviewStepItemPayload[]>([]);
  const [matchedWorkflow, setMatchedWorkflow] = useState<WorkflowItem | null>(null);
  const [loadingSteps, setLoadingSteps] = useState(false);
  const [targetDeptId, setTargetDeptId] = useState('');
  const [selectedDeptIds, setSelectedDeptIds] = useState<string[]>([]);
  const [routes, setRoutes] = useState<Array<{ subCategoryId: string; departmentId: string }>>([]);
  const [isLifeThreatening, setIsLifeThreatening] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [suggestedDepts, setSuggestedDepts] = useState<SuggestedDepartment[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  // 4. Form Từ chối
  const [rejectReason, setRejectReason] = useState('');

  // 5. Steps management
  const [steps, setSteps] = useState<TicketStep[]>([]);
  const [editingStepDeadline, setEditingStepDeadline] = useState<{ stepId: string; deadline: string } | null>(null);
  const [editingStepDeps, setEditingStepDeps] = useState<{
    stepId: string;
    stepName: string;
    dependsOnStepIds: string[];
  } | null>(null);

  // 6. Kết quả routing sau khi duyệt thành công
  const [routingResult, setRoutingResult] = useState<{
    ticketId: string;
    deptName: string;
    note?: string;
  } | null>(null);

  // Search & Filter
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [onlySosFilter, setOnlySosFilter] = useState<boolean>(false);

  // Load danh mục, phòng ban, cán bộ, và danh sách vé chờ duyệt
  async function fetchInitialData() {
    setLoading(true);
    try {
      const [ticketsRes, catsRes, deptsRes, subCatsRes, managerDeptsRes, stepsRes] = await Promise.allSettled([
        fetchAllManagerTicketPages((page, size) => getManagerInitiatedTickets({ page, size })),
        getAdminCategories(),
        getDepartments({ page: 0, size: 100 }),
        getAllSubCategories(),
        getManagerDepartments(),
        getAdminSteps(),
      ]);

      // 1. Tickets (hỗ trợ cả Array trực tiếp và cấu trúc phân trang PageManagerTickets)
      if (ticketsRes.status === 'fulfilled' && ticketsRes.value) {
        const val = ticketsRes.value as any;
        const rawList = Array.isArray(val)
          ? val
          : Array.isArray(val.content)
            ? val.content
            : Array.isArray(val.data)
              ? val.data
              : [];
        const list: ManagerTicketItem[] = rawList
          .map(normalizeManagerTicket)
          .sort((a: ManagerTicketItem, b: ManagerTicketItem) => {
            const aSos = isManagerTicketSosActive(a) ? 1 : 0;
            const bSos = isManagerTicketSosActive(b) ? 1 : 0;
            if (aSos !== bSos) return bSos - aSos;
            const aTime = parseBackendDate(a.createdAt)?.getTime() ?? 0;
            const bTime = parseBackendDate(b.createdAt)?.getTime() ?? 0;
            return bTime - aTime;
          });
        setTickets(list);

        // Nếu API danh sách (initiated) lược bỏ trường ảnh, chỉ gọi 1 lần duy nhất getManagerTickets thay vì lặp 25 lần getTicketById
        const missingImgTickets = list.filter(
          (t) => extractTicketImages(t).length === 0 && (t.id || t.ticketId)
        );
        if (missingImgTickets.length > 0) {
          getManagerTickets({ page: 0, size: 100 })
            .then((pageRes) => {
              const allItems = Array.isArray(pageRes?.content) ? pageRes.content : [];
              const detailMap = new Map<string, ManagerTicketItem>();
              allItems.forEach((item) => {
                const detailId = item?.id || item?.ticketId;
                if (detailId) detailMap.set(detailId, normalizeManagerTicket(item));
              });
              if (detailMap.size > 0) {
                setTickets((prev) =>
                  prev.map((item) => {
                    const id = item.id || item.ticketId || '';
                    const detail = detailMap.get(id);
                    return detail ? normalizeManagerTicket({ ...item, ...detail }) : item;
                  })
                );
                setSelectedTicket((prev) => {
                  if (!prev) return prev;
                  const id = prev.id || prev.ticketId || '';
                  const detail = detailMap.get(id);
                  return detail ? normalizeManagerTicket({ ...prev, ...detail }) : prev;
                });
              }
            })
            .catch(() => {
              // Bỏ qua lỗi phụ khi tải ảnh bổ sung
            });
        }
      } else {
        setTickets([]);
      }

      // 2. Categories
      let loadedCats: AdminCategory[] = [];
      if (catsRes.status === 'fulfilled' && catsRes.value) {
        const val = catsRes.value as any;
        const list = Array.isArray(val)
          ? val
          : Array.isArray(val.content)
            ? val.content
            : Array.isArray(val.data)
              ? val.data
              : [];
        if (list.length > 0) {
          loadedCats = list;
        }
      }
      setCategories(loadedCats);

      // 3. Departments
      let loadedDepts: DepartmentItem[] = [];
      if (deptsRes.status === 'fulfilled' && deptsRes.value) {
        const val = deptsRes.value as any;
        const list = Array.isArray(val)
          ? val
          : Array.isArray(val.content)
            ? val.content
            : Array.isArray(val.data)
              ? val.data
              : [];
        if (list.length > 0) {
          loadedDepts = list.filter((d: any) => d && d.departmentId);
        }
      }
      setDepartments(loadedDepts);

      // 4. Subcategories
      if (subCatsRes.status === 'fulfilled' && Array.isArray(subCatsRes.value)) {
        setAllSubCategories(subCatsRes.value);
        setSubCategories(subCatsRes.value);
      }

      // 5. Cán bộ nhân sự từ GET /api/v1/manager/tickets/departments
      let loadedStaff: DepartmentStaffUser[] = [];
      const managedDeptsCollected: Array<{
        departmentId: string;
        name: string;
        managementLevel?: string;
      }> = [];
      if (managerDeptsRes.status === 'fulfilled' && managerDeptsRes.value) {
        const val: any = managerDeptsRes.value;
        const deptsList = Array.isArray(val)
          ? val
          : Array.isArray(val.data)
            ? val.data
            : Array.isArray(val.content)
              ? val.content
              : [];
        deptsList.forEach((dept: any) => {
          const dId = dept.departmentId || dept.id;
          if (dId) {
            managedDeptsCollected.push({
              departmentId: String(dId),
              name: String(dept.name || 'Phòng ban'),
              managementLevel: dept.managementLevel || dept.level,
            });
          }
          const rawUsers =
            dept.users ||
            dept.staffs ||
            dept.officers ||
            dept.members ||
            dept.employees ||
            [];
          rawUsers.forEach((u: any) => {
            const uid = u.userId || u.id;
            if (uid) {
              loadedStaff.push({
                userId: uid,
                fullName: u.fullName || u.name || 'Cán bộ kỹ thuật',
                email: u.email || '',
                phoneNumber: u.phoneNumber || u.phone || '',
                role: u.role || 'STAFF',
                departmentId: dept.departmentId || dept.id,
                departmentName: dept.name,
                isAvailable: u.isAvailable,
                completedTasksCount: u.completedTasksCount,
                specialties: Array.isArray(u.specialties) ? u.specialties : undefined,
                lastLoginLatitude: u.lastLoginLatitude,
                lastLoginLongitude: u.lastLoginLongitude,
              });
            }
          });
        });
      }
      if (managedDeptsCollected.length > 0) {
        setManagerManagedDepts(managedDeptsCollected);
      }
      if (loadedStaff.length > 0) {
        setStaffList(loadedStaff);
      }

      // 6. Quy trình tất cả các bước (Steps) trong hệ thống
      let stepsList: any[] = [];
      if (stepsRes.status === 'fulfilled' && stepsRes.value) {
        const val: any = stepsRes.value;
        stepsList = Array.isArray(val)
          ? val
          : Array.isArray(val.data)
            ? val.data
            : Array.isArray(val.content)
              ? val.content
              : [];
      }

      // Fallback cho Manager nếu /api/v1/admin/steps bị 403 Forbidden:
      if (stepsList.length === 0 && subCatsRes.status === 'fulfilled' && Array.isArray(subCatsRes.value)) {
        try {
          const sampleSubCatIds = subCatsRes.value
            .map((sc: any) => sc?.subCategoryId)
            .filter(Boolean)
            .slice(0, 20);
          if (sampleSubCatIds.length > 0) {
            const fetchedSteps = await getStepsBySubCategories(sampleSubCatIds).catch(() => []);
            const stepMap = new Map();
            fetchedSteps.forEach((st: any) => {
              if (st && st.stepId) stepMap.set(st.stepId, st);
            });
            stepsList = Array.from(stepMap.values());
          }
        } catch (e) {
          console.warn('Lỗi tải fallback steps cho Manager:', e);
        }
      }

      if (stepsList.length > 0) {
        setAllSystemSteps(stepsList);
      }
    } catch (err) {
      console.warn('Lỗi khi tải dữ liệu trang điều phối:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchInitialData();
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWebSocketNotification(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        fetchInitialData();
      }, 1200);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  // Helper trích xuất Province (TP. ...) và Ward (P. ...) từ thông tin vé để gọi API /api/v1/departments/staffs/by-sub-category
  function extractTicketProvinceAndWard(t?: ManagerTicketItem | null): { province: string; ward: string } {
    if (!t) return { province: 'TP. Hồ Chí Minh', ward: '' };

    let rawProv = (t.province || '').trim();
    let rawWard = (t.ward || '').trim();
    const addr = (t.address || '').trim();

    if (addr) {
      const parts = addr.split(',').map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        if (!rawWard && /^(P\.|Phường|phường|PHƯỜNG|Xã|xã|XÃ|Đặc khu)\s+/i.test(part)) {
          rawWard = part;
        }
        if (!rawProv && /^(TP\.|TP\s|Thành phố|thành phố|Tỉnh|tỉnh)\s*/i.test(part)) {
          rawProv = part;
        }
      }
      // Nếu phần cuối cùng của địa chỉ là tên thành phố (ví dụ "Hồ Chí Minh", "Hà Nội", "Đà Nẵng")
      if (!rawProv && parts.length > 0) {
        const lastPart = parts[parts.length - 1];
        const formattedLast = formatProvinceName(lastPart);
        if (formattedLast.startsWith('TP.') || formattedLast.startsWith('Tỉnh')) {
          rawProv = formattedLast;
        }
      }
      // Nếu phần kế cuối là tên phường
      if (!rawWard && parts.length >= 2) {
        const secondLast = parts[parts.length - 2];
        if (/^(P\.|Phường|phường|Xã|xã)\s*/i.test(secondLast)) {
          rawWard = secondLast;
        }
      }
    }

    const province = rawProv
      ? formatProvinceName(rawProv)
      : detectProvinceFromCoords(t.latitude, t.longitude, { city: addr });
    const ward = rawWard ? formatWardName(rawWard) : '';

    return {
      province: province || 'TP. Hồ Chí Minh',
      ward,
    };
  }

  // Helper tải danh sách cán bộ phụ trách cho danh sách subCategoryIds theo địa bàn của vé
  // Dùng API mới: GET /api/v1/departments/staffs/by-sub-category?subCategoryIds=...&province=...&ward=...
  async function fetchStaffMapForSubCategories(
    subCatIds: string[],
    ticket?: ManagerTicketItem | null
  ): Promise<Record<string, DepartmentStaffUser[]>> {
    const validIds = Array.from(new Set(subCatIds.filter((id) => isValidUuid(id))));
    if (validIds.length === 0) return {};

    const { province, ward } = extractTicketProvinceAndWard(ticket || selectedTicket);

    // Gọi gộp toàn bộ danh sách subCategoryIds (1 lần) hoặc theo từng subCategoryId để map chính xác
    const fetchForIds = async (idsToQuery: string[]) => {
      let list = await getDepartmentStaffsBySubCategories({
        subCategoryIds: idsToQuery,
        province,
        ward,
      });
      // Nếu lọc kèm ward chưa có kết quả, thử lọc chỉ với province
      if (list.length === 0 && ward) {
        list = await getDepartmentStaffsBySubCategories({
          subCategoryIds: idsToQuery,
          province,
        });
      }
      // Nếu vẫn chưa có kết quả, thử gọi không truyền province/ward (vì province, ward đều tùy chọn)
      if (list.length === 0) {
        list = await getDepartmentStaffsBySubCategories({
          subCategoryIds: idsToQuery,
        });
      }
      return list;
    };

    const [combinedList, ...perSubLists] = await Promise.all([
      fetchForIds(validIds),
      ...(validIds.length > 1 ? validIds.map((id) => fetchForIds([id])) : []),
    ]);

    const nextMap: Record<string, DepartmentStaffUser[]> = {
      __ALL__: combinedList,
    };

    if (validIds.length === 1) {
      nextMap[validIds[0]] = combinedList;
    } else {
      validIds.forEach((subCatId, idx) => {
        const singleList = perSubLists[idx] || [];
        nextMap[subCatId] = singleList.length > 0 ? singleList : combinedList;
      });
    }

    setStaffBySubCategoryMap((prev) => ({ ...prev, ...nextMap }));
    return nextMap;
  }

  // Helper tải các bước của danh sách SubCategoryIds cho modal Review
  // Dùng: GET /api/v1/admin/steps/sub-category?subCategoryIds=...
  // Và:   GET /api/v1/departments/staffs/by-sub-category?subCategoryId=...&province=...&ward=...
  async function loadStepsForReview(subCatIdsInput: string[] | string, ticket?: ManagerTicketItem) {
    const ids = Array.isArray(subCatIdsInput) ? subCatIdsInput : [subCatIdsInput];
    const validIds = Array.from(new Set(ids.filter((id) => isValidUuid(id))));
    const activeTicket = ticket || selectedTicket;
    setLoadingSteps(true);
    try {
      const [matchedWf, stepsFromApiRaw, fetchedStaffMap] = await Promise.all([
        validIds.length > 0 ? matchWorkflow(validIds).catch(() => null) : Promise.resolve(null),
        validIds.length > 0 ? getStepsBySubCategories(validIds) : Promise.resolve([]),
        validIds.length > 0 ? fetchStaffMapForSubCategories(validIds, activeTicket) : Promise.resolve({} as Record<string, DepartmentStaffUser[]>),
      ]);

      // V47: Nếu tìm thấy Quy trình mẫu đang kích hoạt (GET /api/v1/admin/workflows/match) → ưu tiên nạp nguyên DAG + cấp quản lý + checklist mẫu
      if (matchedWf && Array.isArray(matchedWf.steps) && matchedWf.steps.length > 0) {
        setMatchedWorkflow(matchedWf);
        setAllSystemSteps((prev) => {
          const map = new Map(prev.map((s) => [s.stepId, s]));
          matchedWf.steps.forEach((s) => {
            if (s.stepId) {
              map.set(s.stepId, {
                stepId: s.stepId,
                subCategoryId: s.subCategoryId || validIds[0] || '',
                stepName: s.stepName,
                description: s.description || '',
                duration: s.duration || 24,
                requiredSpecialtyId: s.requiredSpecialtyId ?? null,
                requiredSpecialtyName: s.requiredSpecialtyName ?? null,
                subSteps: s.subSteps || [],
              });
            }
          });
          return Array.from(map.values());
        });

        const formattedFromWorkflow: ReviewStepItemPayload[] = matchedWf.steps.map((st) => {
          const stepSubCatId = st.subCategoryId || validIds[0] || '';
          const rawCandidates =
            (stepSubCatId && fetchedStaffMap[stepSubCatId]?.length > 0
              ? fetchedStaffMap[stepSubCatId]
              : null) ||
            (validIds[0] && fetchedStaffMap[validIds[0]]?.length > 0
              ? fetchedStaffMap[validIds[0]]
              : null) ||
            staffList;
          const candidateStaffs = sortStaffsForStep(
            rawCandidates,
            st.requiredSpecialtyId,
          );
          return {
            stepId: st.stepId,
            subCategoryId: stepSubCatId,
            stepName: st.stepName,
            duration: st.duration || 24,
            assigneeId: candidateStaffs[0]?.userId || '',
            dependsOnStepIds: Array.isArray(st.dependsOnStepIds) ? [...st.dependsOnStepIds] : [],
            deadline: null,
            notes: st.description || st.stepName || '',
            requiredSpecialtyId: st.requiredSpecialtyId ?? null,
            requiredSpecialtyName: st.requiredSpecialtyName ?? null,
            managementLevel: st.managementLevel,
            subSteps: st.subSteps || [],
          };
        });
        setReviewSteps(formattedFromWorkflow);
        return;
      }

      setMatchedWorkflow(null);
      let stepsFromApi: any[] = Array.isArray(stepsFromApiRaw) ? stepsFromApiRaw : [];

      // Nếu API chưa trả về bước, thử lọc từ allSystemSteps theo subCategoryIds
      if (stepsFromApi.length === 0 && validIds.length > 0) {
        stepsFromApi = allSystemSteps.filter((st) => validIds.includes(st.subCategoryId || ''));
      }

      // Đồng bộ các bước này vào allSystemSteps
      if (stepsFromApi && stepsFromApi.length > 0) {
        setAllSystemSteps((prev) => {
          const map = new Map(prev.map((s) => [s.stepId, s]));
          stepsFromApi.forEach((s) => {
            if (s && s.stepId) map.set(s.stepId, s);
          });
          return Array.from(map.values());
        });

        const formatted: ReviewStepItemPayload[] = stepsFromApi.map((st, idx) => {
          const stepSubCatId = st.subCategoryId || validIds[0] || '';
          const rawCandidates =
            (stepSubCatId && fetchedStaffMap[stepSubCatId]?.length > 0
              ? fetchedStaffMap[stepSubCatId]
              : null) ||
            (validIds[0] && fetchedStaffMap[validIds[0]]?.length > 0
              ? fetchedStaffMap[validIds[0]]
              : null) ||
            staffList;
          const candidateStaffs = sortStaffsForStep(
            rawCandidates,
            st.requiredSpecialtyId,
          );

          const defaultAssigneeId =
            candidateStaffs.length > 0
              ? candidateStaffs[0]?.userId || ''
              : '';

          return {
            stepId: st.stepId,
            subCategoryId: stepSubCatId,
            stepName: st.stepName,
            duration: st.duration || 24,
            assigneeId: defaultAssigneeId,
            dependsOnStepIds: idx === 0 ? [] : (stepsFromApi[idx - 1]?.stepId ? [stepsFromApi[idx - 1].stepId] : []),
            deadline: null,
            notes: st.description || st.stepName || '',
            requiredSpecialtyId: st.requiredSpecialtyId ?? null,
            requiredSpecialtyName: st.requiredSpecialtyName ?? null,
            subSteps: Array.isArray(st.subSteps) ? st.subSteps : [],
          };
        });
        setReviewSteps(formatted);
      } else if (activeTicket?.steps && activeTicket.steps.length > 0) {
        // Đồng bộ các bước từ vé vào allSystemSteps
        setAllSystemSteps((prev) => {
          const map = new Map(prev.map((s) => [s.stepId, s]));
          activeTicket.steps?.forEach((s: any) => {
            const sId = s.stepId || s.id;
            if (sId && isValidUuid(sId)) {
              map.set(sId, {
                stepId: sId,
                subCategoryId: s.subCategoryId || validIds[0] || '',
                stepName: s.stepName,
                duration: s.duration || 24,
                description: s.notes || s.stepName,
              } as any);
            }
          });
          return Array.from(map.values());
        });

        const tSteps = activeTicket.steps;
        setReviewSteps(
          tSteps.map((st, idx) => {
            const stepSubCatId = (st as any).subCategoryId || validIds[0] || '';
            const candidateStaffs =
              (stepSubCatId && fetchedStaffMap[stepSubCatId]?.length > 0
                ? fetchedStaffMap[stepSubCatId]
                : null) || staffList;
            return {
              stepId: st.stepId || st.id || '',
              subCategoryId: stepSubCatId,
              stepName: st.stepName || `Bước ${idx + 1}`,
              duration: (st as any).duration || 24,
              assigneeId:
                st.assigneeId ||
                (candidateStaffs.length > 0
                  ? candidateStaffs[idx % candidateStaffs.length]?.userId || ''
                  : ''),
              dependsOnStepIds: st.dependsOnStepIds || (idx === 0 ? [] : [tSteps[idx - 1]?.stepId || tSteps[idx - 1]?.id || '']),
              deadline: st.deadline ? toVnDateTimeLocalInput(st.deadline) || null : null,
              notes: st.notes || '',
              requiredSpecialtyId: st.requiredSpecialtyId ?? null,
              requiredSpecialtyName: st.requiredSpecialtyName ?? null,
            };
          })
        );
      } else {
        setReviewSteps([]);
      }
    } catch (err) {
      console.warn('Lỗi khi tải các bước cho review:', err);
    } finally {
      setLoadingSteps(false);
    }
  }

  // Thêm một SubCategory phối hợp hỗ trợ giải quyết từ phòng ban khác
  async function handleAddSupportingSubCategory(subCatId: string) {
    if (!subCatId || !isValidUuid(subCatId)) return;
    if (selectedSubCategoryIds.includes(subCatId)) return;
    const newSelected = [...selectedSubCategoryIds, subCatId];
    setSelectedSubCategoryIds(newSelected);
    await loadStepsForReview(newSelected, selectedTicket || undefined);
  }

  // Xóa bớt một SubCategory phối hợp
  async function handleRemoveSupportingSubCategory(subCatId: string) {
    const nextSelected = selectedSubCategoryIds.filter((id) => id !== subCatId);
    setSelectedSubCategoryIds(nextSelected);
    await loadStepsForReview(nextSelected, selectedTicket || undefined);
  }

  // Trích xuất danh sách subCategories đầy đủ (gồm ID và Name) từ vé
  function getTicketSubCategories(t: ManagerTicketItem | null | undefined): Array<{ id: string; name: string }> {
    if (!t) return [];
    const result: Array<{ id: string; name: string }> = [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    const add = (id: string | undefined | null, name: string | undefined | null) => {
      const cleanId = (id || '').trim();
      const cleanName = (name || '').trim();
      if (!cleanId && !cleanName) return;

      // Nếu có ID nhưng chưa có Name, tra cứu trong allSubCategories
      let finalName = cleanName;
      if (!finalName && cleanId) {
        const found = allSubCategories.find((s) => s.subCategoryId === cleanId || (s as any).id === cleanId);
        if (found?.name) finalName = found.name;
      }
      // Nếu có Name nhưng chưa có ID, tra cứu trong allSubCategories
      let finalId = cleanId;
      if (!finalId && cleanName) {
        const found = allSubCategories.find((s) => s.name?.toLowerCase() === cleanName.toLowerCase());
        if (found?.subCategoryId) finalId = found.subCategoryId;
      }

      if (finalId && seenIds.has(finalId)) return;
      if (finalName && seenNames.has(finalName.toLowerCase())) return;

      if (finalId) seenIds.add(finalId);
      if (finalName) seenNames.add(finalName.toLowerCase());

      result.push({
        id: finalId || cleanId,
        name: finalName || cleanName || finalId || 'Sự cố liên quan',
      });
    };

    // 1. subCategories dạng array object
    if (Array.isArray(t.subCategories)) {
      t.subCategories.forEach((sc: any) => {
        add(sc.subCategoryId || sc.id, sc.name || sc.subCategoryName);
      });
    }

    // 2. subCategoryNames dạng array string
    if (Array.isArray((t as any).subCategoryNames)) {
      (t as any).subCategoryNames.forEach((n: string) => add('', n));
    }

    // 3. subCategoryIds dạng array string
    if (Array.isArray((t as any).subCategoryIds)) {
      (t as any).subCategoryIds.forEach((id: string) => add(id, ''));
    }

    // 4. subCategory đơn lẻ
    if (t.subCategoryId || t.subCategoryName) {
      add(t.subCategoryId, t.subCategoryName);
    }
    if ((t as any).subCategory) {
      const sc = (t as any).subCategory;
      add(sc.subCategoryId || sc.id, sc.name || sc.subCategoryName);
    }

    return result;
  }

  // Lấy tên danh mục chính (tự động suy luận từ subCategory nếu ticket.categoryName rỗng)
  function getCategoryDisplayName(t: ManagerTicketItem | null | undefined): string {
    if (!t) return '';
    if (t.categoryName && t.categoryName.trim() && t.categoryName !== 'Chưa phân loại') {
      return t.categoryName.trim();
    }
    if (t.categoryId) {
      const foundCat = categories.find((c) => (c.id || c.categoryId) === t.categoryId);
      if (foundCat?.name) return foundCat.name;
    }
    const subs = getTicketSubCategories(t);
    for (const sc of subs) {
      const foundSub = allSubCategories.find((s) => s.subCategoryId === sc.id || (s as any).id === sc.id);
      if (foundSub?.categoryId) {
        const foundCat = categories.find((c) => (c.id || c.categoryId) === foundSub.categoryId);
        if (foundCat?.name) return foundCat.name;
      }
    }
    return '';
  }

  // Khi chọn một vé để điều phối / duyệt
  async function selectTicketForAction(ticket: ManagerTicketItem) {
    const normalizedTicket = normalizeManagerTicket(ticket);
    setSelectedTicket(normalizedTicket);
    setSelectedImageIdx(0);
    setZoomImageUrl(null);
    setModalView('dispatch');
    setFeedback(null);
    setSmartRecByStep({});

    const targetTicketId = normalizedTicket.id || normalizedTicket.ticketId || '';
    if (targetTicketId) {
      setLoadingTicketDetail(true);
      getTicketById(targetTicketId)
        .then((fullTicket) => {
          if (fullTicket) {
            const merged = normalizeManagerTicket({ ...normalizedTicket, ...fullTicket });
            setSelectedTicket((prev) => {
              if (!prev) return prev;
              const prevId = prev.id || prev.ticketId || '';
              return prevId === targetTicketId ? normalizeManagerTicket({ ...prev, ...merged }) : prev;
            });
            setTickets((prev) =>
              prev.map((item) => {
                const itemId = item.id || item.ticketId || '';
                return itemId === targetTicketId ? normalizeManagerTicket({ ...item, ...merged }) : item;
              })
            );
          }
        })
        .catch(() => {
          // Ignore detail fetch error if list item already has info
        })
        .finally(() => {
          setLoadingTicketDetail(false);
        });
    }

    // 1. Danh mục sự cố
    let currentCatId = ticket.categoryId || '';
    if (currentCatId) {
      setCategories((prev) => {
        const exists = prev.some((c) => (c.id || c.categoryId) === currentCatId);
        if (!exists && ticket.categoryName) {
          return [
            {
              id: currentCatId,
              categoryId: currentCatId,
              name: ticket.categoryName,
              description: '',
              isActive: true,
            },
            ...prev,
          ];
        }
        return prev;
      });
    } else {
      currentCatId = categories[0]?.id || categories[0]?.categoryId || '';
    }

    const defaultDept = departments[0]?.departmentId || '';

    setReviewCatId(currentCatId);
    setTargetDeptId(defaultDept);
    setSelectedDeptIds(defaultDept ? [defaultDept] : []);
    setIsLifeThreatening(Boolean(ticket.isLifeThreatening));
    setReviewNote('');
    setRejectReason('');
    setSteps(ticket.steps || []);

    // 2. Trích xuất SubCategory ID từ vé (hỗ trợ cả 1 hoặc nhiều subcategories)
    const ticketSubs = getTicketSubCategories(ticket);
    const foundSubCatIds: string[] = [];
    ticketSubs.forEach((sc) => {
      if (isValidUuid(sc.id) && !foundSubCatIds.includes(sc.id)) {
        foundSubCatIds.push(sc.id);
      }
    });

    if (ticket.subCategoryId && !foundSubCatIds.includes(ticket.subCategoryId)) {
      foundSubCatIds.push(ticket.subCategoryId);
    }
    if ((ticket as any).subCategory?.subCategoryId && !foundSubCatIds.includes((ticket as any).subCategory.subCategoryId)) {
      foundSubCatIds.push((ticket as any).subCategory.subCategoryId);
    }
    if ((ticket as any).subCategory?.id && !foundSubCatIds.includes((ticket as any).subCategory.id)) {
      foundSubCatIds.push((ticket as any).subCategory.id);
    }
    if (Array.isArray(ticket.subCategories)) {
      ticket.subCategories.forEach((sc: any) => {
        const id = sc.subCategoryId || sc.id;
        if (id && !foundSubCatIds.includes(id)) foundSubCatIds.push(id);
      });
    }
    if (Array.isArray((ticket as any).subCategoryIds)) {
      (ticket as any).subCategoryIds.forEach((id: string) => {
        if (id && !foundSubCatIds.includes(id)) foundSubCatIds.push(id);
      });
    }

    setSelectedSubCategoryIds(foundSubCatIds);
    setPrimarySubCategoryCount(Math.max(1, foundSubCatIds.length));

    // 3. Tải quy trình các bước của SubCategory (cả primary và secondary nếu có)
    await loadStepsForReview(foundSubCatIds.length > 0 ? foundSubCatIds : [''], ticket);

    // 4. Tải gợi ý phòng ban tự động
    await loadSuggestedDepartments(ticket.id || ticket.ticketId || '', currentCatId);
  }

  async function loadSuggestedDepartments(ticketId: string, catId?: string) {
    if (!ticketId) return;
    setLoadingSuggestions(true);
    try {
      const suggestions = await getSuggestedDepartments(ticketId, catId);
      if (suggestions && suggestions.length > 0) {
        setSuggestedDepts(suggestions);
        if (suggestions[0]?.departmentId) {
          setTargetDeptId(suggestions[0].departmentId);
          setSelectedDeptIds([suggestions[0].departmentId]);
        }
      } else {
        setSuggestedDepts([]);
      }
    } catch (e) {
      console.warn('Lỗi khi tải phòng ban gợi ý:', e);
      setSuggestedDepts([]);
    } finally {
      setLoadingSuggestions(false);
    }
  }

  // Giai đoạn 3: Suy ra phòng ban phù hợp nhất cho 1 bước để gọi Smart Dispatch
  function resolveDepartmentIdForStep(
    st: ReviewStepItemPayload,
    stepIdx: number,
    candidatePool: DepartmentStaffUser[]
  ): string {
    const manualDept = smartRecByStep[stepIdx]?.deptId;
    if (manualDept && isValidUuid(manualDept)) return manualDept;

    if (st.assigneeId) {
      const picked = candidatePool.find((u) => u.userId === st.assigneeId);
      if (picked?.departmentId && isValidUuid(picked.departmentId)) {
        return picked.departmentId;
      }
    }

    const managedIds = new Set(managerManagedDepts.map((d) => d.departmentId));
    const managedLevelMap = new Map(
      managerManagedDepts.map((d) => [d.departmentId, (d.managementLevel || '').toUpperCase()])
    );

    if (st.managementLevel) {
      const targetLevel = st.managementLevel.toUpperCase();
      const fromPoolMatchLevel = candidatePool.find(
        (u) =>
          u.departmentId &&
          isValidUuid(u.departmentId) &&
          (managedIds.size === 0 || managedIds.has(u.departmentId)) &&
          managedLevelMap.get(u.departmentId) === targetLevel
      );
      if (fromPoolMatchLevel?.departmentId) return fromPoolMatchLevel.departmentId;

      const fromManagedLevel = managerManagedDepts.find(
        (d) => (d.managementLevel || '').toUpperCase() === targetLevel
      );
      if (fromManagedLevel?.departmentId) return fromManagedLevel.departmentId;
    }

    const firstManagedInPool = candidatePool.find(
      (u) =>
        u.departmentId &&
        isValidUuid(u.departmentId) &&
        (managedIds.size === 0 || managedIds.has(u.departmentId))
    );
    if (firstManagedInPool?.departmentId) return firstManagedInPool.departmentId;

    return managerManagedDepts[0]?.departmentId || targetDeptId || departments[0]?.departmentId || '';
  }

  // Giai đoạn 3: Gọi GET /api/v1/staffs/dispatch/recommend cho một bước cụ thể
  async function handleRecommendForStep(
    stepIdx: number,
    deptIdOverride?: string,
    stepsSnapshot?: ReviewStepItemPayload[],
    applyTopCandidate = true
  ): Promise<SmartDispatchRecommendation | null> {
    const activeSteps = stepsSnapshot || reviewSteps;
    const st = activeSteps[stepIdx];
    if (!st) return null;

    const stepSubCatId = st.subCategoryId || selectedSubCategoryIds[0] || '';
    const pool: DepartmentStaffUser[] =
      (stepSubCatId && staffBySubCategoryMap[stepSubCatId]?.length > 0
        ? staffBySubCategoryMap[stepSubCatId]
        : null) ||
      (staffBySubCategoryMap.__ALL__?.length > 0 ? staffBySubCategoryMap.__ALL__ : null) ||
      staffList;

    const deptId = deptIdOverride || resolveDepartmentIdForStep(st, stepIdx, pool);
    if (!deptId || !isValidUuid(deptId)) {
      setSmartRecByStep((prev) => ({
        ...prev,
        [stepIdx]: {
          loading: false,
          error: 'Chưa xác định được phòng ban thuộc phạm vi quản lý để gợi ý Đội.',
        },
      }));
      return null;
    }

    const excludedStaffIds = getParallelAssignedStaffIds(activeSteps, stepIdx).filter(isValidUuid);

    setSmartRecByStep((prev) => ({
      ...prev,
      [stepIdx]: { ...prev[stepIdx], loading: true, deptId, error: undefined },
    }));

    try {
      const rec = await recommendStaffForDispatch({
        departmentId: deptId,
        stepId: isValidUuid(st.stepId) ? st.stepId : undefined,
        latitude: selectedTicket?.latitude ?? null,
        longitude: selectedTicket?.longitude ?? null,
        excludedStaffIds,
        isLifeThreatening: Boolean(isLifeThreatening || selectedTicket?.isLifeThreatening),
        limit: 5,
      });

      setSmartRecByStep((prev) => ({
        ...prev,
        [stepIdx]: { loading: false, deptId, data: rec },
      }));

      if (applyTopCandidate && rec.matched && rec.selectedCandidate?.userId) {
        const chosenId = rec.selectedCandidate.userId;
        setReviewSteps((prev) =>
          prev.map((item, idx) =>
            idx === stepIdx ? { ...item, assigneeId: chosenId } : item
          )
        );
      }
      return rec;
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Không thể tải gợi ý điều phối thông minh cho bước này.';
      setSmartRecByStep((prev) => ({
        ...prev,
        [stepIdx]: { loading: false, deptId, error: msg },
      }));
      return null;
    }
  }

  // Giai đoạn 3: Gợi ý tự động cho toàn bộ các bước (tuần tự để tránh trùng Đội ở các nhánh song song)
  async function handleAutoRecommendAllSteps() {
    if (reviewSteps.length === 0 || autoRecommendingAll) return;
    setAutoRecommendingAll(true);
    setFeedback(null);
    try {
      const workingSteps: ReviewStepItemPayload[] = reviewSteps.map((s) => ({
        ...s,
        assigneeId: '',
      }));
      let matchedCount = 0;

      for (let i = 0; i < workingSteps.length; i++) {
        const rec = await handleRecommendForStep(i, undefined, workingSteps, false);
        if (rec?.matched && rec.selectedCandidate?.userId) {
          workingSteps[i] = {
            ...workingSteps[i],
            assigneeId: rec.selectedCandidate.userId,
          };
          matchedCount++;
        } else {
          // Giữ lại assignee cũ nếu bước không tìm thấy ứng viên mới
          workingSteps[i] = {
            ...workingSteps[i],
            assigneeId: reviewSteps[i]?.assigneeId || '',
          };
        }
      }

      setReviewSteps(workingSteps);
      setFeedback({
        type: matchedCount > 0 ? 'success' : 'error',
        message:
          matchedCount === workingSteps.length
            ? `Smart Dispatch đã tự động đề xuất Đội tối ưu cho toàn bộ ${matchedCount}/${workingSteps.length} bước (đã tự động tránh xung đột nhánh song song).`
            : matchedCount > 0
            ? `Smart Dispatch đã gợi ý cho ${matchedCount}/${workingSteps.length} bước. Vui lòng kiểm tra các bước còn lại không có Đội rảnh/khớp chuyên môn.`
            : 'Không tìm thấy Đội rảnh phù hợp từ Smart Dispatch cho các bước hiện tại.',
      });
    } finally {
      setAutoRecommendingAll(false);
    }
  }

  // Helper kiểm tra chuỗi UUID chuẩn 36 ký tự
  function isValidUuid(val?: string | null): boolean {
    if (!val || typeof val !== 'string') return false;
    return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(val.trim());
  }

  // Thay đổi danh mục sự cố
  async function handleCategoryChange(newCatId: string) {
    setReviewCatId(newCatId);
    if (selectedTicket) {
      await loadSuggestedDepartments(selectedTicket.id || selectedTicket.ticketId || '', newCatId);
    }
  }

  // Thao tác chỉnh sửa các bước trong Modal Duyệt vé
  function handleRemoveReviewStep(index: number) {
    const removedStep = reviewSteps[index];
    setReviewSteps((prev) => {
      const remaining = prev.filter((_, i) => i !== index);
      if (removedStep?.stepId) {
        return remaining.map((s) => ({
          ...s,
          dependsOnStepIds: (s.dependsOnStepIds || []).filter((id) => id !== removedStep.stepId),
        }));
      }
      return remaining;
    });
  }

  function handleToggleReviewStepDependency(stepIndex: number, dependsOnStepId: string) {
    setReviewSteps((prev) =>
      prev.map((s, i) => {
        if (i !== stepIndex) return s;
        const currentDeps = s.dependsOnStepIds || [];
        const exists = currentDeps.includes(dependsOnStepId);
        const newDeps = exists
          ? currentDeps.filter((id) => id !== dependsOnStepId)
          : [...currentDeps, dependsOnStepId];
        return { ...s, dependsOnStepIds: newDeps };
      })
    );
  }

  function handleSetReviewStepDependencyMode(stepIndex: number, mode: 'parallel' | 'sequential') {
    setReviewSteps((prev) =>
      prev.map((s, i) => {
        if (i !== stepIndex) return s;
        if (mode === 'parallel') {
          return { ...s, dependsOnStepIds: [] };
        } else {
          // Tuần tự: phụ thuộc vào bước liền trước
          const prevStep = i > 0 ? prev[i - 1] : null;
          const prevId = prevStep?.stepId || '';
          return { ...s, dependsOnStepIds: prevId && isValidUuid(prevId) ? [prevId] : [] };
        }
      })
    );
  }

  function handleReviewStepFieldChange(
    index: number,
    field: keyof ReviewStepItemPayload,
    value: any
  ) {
    setReviewSteps((prev) =>
      prev.map((s, i) => {
        if (i !== index) return s;
        if (field === 'stepName') {
          return { ...s, stepName: value, name: value, title: value, stepTitle: value };
        }
        return { ...s, [field]: value };
      })
    );
  }

  // 1. Phê duyệt & Điều phối hồ sơ theo API PUT /api/v1/manager/tickets/{id}/review
  async function handleReviewSubmit() {
    if (!selectedTicket) return;
    const ticketId = selectedTicket.id || selectedTicket.ticketId || '';

    // 1. Kiểm tra danh mục con
    const validSubCatIds: string[] = selectedSubCategoryIds.filter((id) => isValidUuid(id));
    if (validSubCatIds.length === 0) {
      const found = allSubCategories.find((s) => isValidUuid(s.subCategoryId));
      if (found) {
        validSubCatIds.push(found.subCategoryId);
      } else {
        setFeedback({
          type: 'error',
          message: 'Vui lòng chọn lĩnh vực xử lý sự cố hợp lệ từ danh mục.',
        });
        return;
      }
    }

    // 2. Kiểm tra các bước xử lý
    if (reviewSteps.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Vui lòng thiết lập ít nhất 1 bước xử lý cho hồ sơ.',
      });
      return;
    }

    for (let i = 0; i < reviewSteps.length; i++) {
      const st = reviewSteps[i];
      if (!st.stepId || !isValidUuid(st.stepId)) {
        setFeedback({
          type: 'error',
          message: `Bước ${i + 1} (${st.stepName || ''}) chưa được chọn từ quy trình mẫu. Vui lòng chọn bước xử lý chuẩn.`,
        });
        return;
      }
      if (!st.assigneeId || !isValidUuid(st.assigneeId)) {
        setFeedback({
          type: 'error',
          message: `Vui lòng chỉ định Cán bộ kỹ thuật cho Bước ${i + 1} (${st.stepName || 'Xử lý'}).`,
        });
        return;
      }
    }

    // Chuẩn bị payload chuẩn theo mô tả backend:
    // {
    //   "isLifeThreatening": false,
    //   "reviewNote": "Đã tiếp nhận và giao các cán bộ phụ trách xử lý khẩn cấp",
    //   "subCategoryIds": [ "<subCategoryId>" ],
    //   "steps": [
    //     { "stepId": "...", "assigneeId": "...", "dependsOnStepIds": [...], "notes": "..." }
    //   ]
    // }
    const payload: ReviewTicketPayload = {
      isLifeThreatening: Boolean(isLifeThreatening),
      reviewNote: reviewNote.trim() || 'Đã tiếp nhận và giao các cán bộ phụ trách xử lý khẩn cấp',
      subCategoryIds: validSubCatIds,
      steps: reviewSteps.map((s, idx) => {
        const sName = s.stepName?.trim() || (s as any).name?.trim() || `Bước ${idx + 1}`;
        return {
          stepId: s.stepId.trim(),
          stepName: sName,
          name: sName,
          title: sName,
          stepTitle: sName,
          assigneeId: s.assigneeId.trim(),
          dependsOnStepIds: Array.isArray(s.dependsOnStepIds)
            ? s.dependsOnStepIds.filter((id) => isValidUuid(id))
            : [],
          deadline: s.deadline?.trim() ? vnDateTimeLocalToBackendUtc(s.deadline) : null,
          notes: (s.notes?.trim() || sName || 'Tiến hành xử lý theo quy trình'),
        };
      }),
    };

    setSubmitting(true);
    setFeedback(null);

    try {
      await reviewManagerTicket(ticketId, payload);

      setFeedback({
        type: 'success',
        message: `Đã phê duyệt thành công! Hồ sơ đã được giao cho ${reviewSteps.length} bước xử lý.`,
      });

      // Cập nhật lại danh sách vé chờ duyệt
      setTickets((prev) => prev.filter((t) => (t.id || t.ticketId) !== ticketId));
      setTimeout(() => {
        setSelectedTicket(null);
      }, 1200);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : (err?.message || 'Duyệt hồ sơ thất bại. Vui lòng thử lại.');
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSubmitting(false);
    }
  }

  // 2. Từ chối hồ sơ
  async function handleRejectSubmit() {
    if (!selectedTicket) return;
    if (!rejectReason.trim() || rejectReason.trim().length < 5) {
      setFeedback({
        type: 'error',
        message: 'Vui lòng nhập lý do từ chối tiếp nhận hồ sơ (tối thiểu 5 ký tự).',
      });
      return;
    }
    if (rejectReason.trim().length > 500) {
      setFeedback({
        type: 'error',
        message: 'Lý do từ chối không được vượt quá 500 ký tự.',
      });
      return;
    }

    const ticketId = selectedTicket.id || selectedTicket.ticketId || '';
    setSubmitting(true);
    setFeedback(null);

    try {
      await rejectManagerTicket(ticketId, {
        reason: rejectReason.trim(),
      });

      setFeedback({
        type: 'success',
        message: `Đã từ chối tiếp nhận hồ sơ #${ticketId.slice(0, 8)}.`,
      });

      setTickets((prev) => prev.filter((t) => (t.id || t.ticketId) !== ticketId));
      setSelectedTicket(null);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Từ chối hồ sơ thất bại. Vui lòng thử lại.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSubmitting(false);
    }
  }

  // Fetch lại steps và ticket sau khi cập nhật để đồng bộ dữ liệu Backend mới nhất (không tự tính cascade ở FE)
  async function refreshTicketAndSteps(ticketId: string) {
    if (!ticketId) return;
    try {
      const [updatedSteps, updatedTicket] = await Promise.all([
        getTicketSteps(ticketId).catch(() => null),
        getTicketById(ticketId).catch(() => null),
      ]);
      if (updatedSteps && updatedSteps.length > 0) {
        setSteps(updatedSteps);
      }
      if (updatedTicket) {
        setSelectedTicket((prev) => (prev ? { ...prev, ...updatedTicket } : updatedTicket));
        setTickets((prev) =>
          prev.map((t) => ((t.id || t.ticketId) === ticketId ? { ...t, ...updatedTicket } : t))
        );
      }
    } catch (fetchErr) {
      console.warn('Lỗi khi fetch lại ticket và steps:', fetchErr);
    }
  }

  // 3. Cập nhật deadline cho bước
  async function handleUpdateStepDeadline(stepId: string, deadlineStr: string) {
    if (!selectedTicket || !stepId) return;
    if (!deadlineStr || !deadlineStr.trim()) {
      setFeedback({
        type: 'error',
        message: 'Vui lòng chọn ngày và giờ hạn chót cho bước xử lý.',
      });
      return;
    }
    const parsedDate = parseVnDateTimeLocal(deadlineStr);
    if (!parsedDate || parsedDate.getTime() <= Date.now()) {
      setFeedback({
        type: 'error',
        message: 'Thời hạn hoàn thành mới phải lớn hơn thời điểm hiện tại.',
      });
      return;
    }
    const utcDeadline = vnDateTimeLocalToBackendUtc(deadlineStr);
    if (!utcDeadline) {
      setFeedback({
        type: 'error',
        message: 'Định dạng thời hạn hoàn thành không hợp lệ.',
      });
      return;
    }
    const ticketId = selectedTicket.id || selectedTicket.ticketId || '';
    try {
      await updateStepDeadline(stepId, { deadline: utcDeadline });
      setEditingStepDeadline(null);
      setFeedback({ type: 'success', message: 'Đã cập nhật thời hạn hoàn thành cho bước xử lý.' });
      await refreshTicketAndSteps(ticketId);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Cập nhật thời hạn thất bại.' });
    }
  }

  // 3.1. Cập nhật trạng thái cho bước
  async function handleUpdateStepStatus(stepId: string, newStatus: string) {
    if (!selectedTicket || !stepId) return;
    const ticketId = selectedTicket.id || selectedTicket.ticketId || '';
    const statusLabels: Record<string, string> = {
      PENDING: 'Chờ xử lý',
      IN_PROGRESS: 'Đang xử lý',
      RESOLVED: 'Đã giải quyết',
      COMPLETED: 'Hoàn thành',
      TRANSFERRED: 'Chuyển tiếp',
      CANCELLED: 'Đã hủy',
    };
    try {
      await updateTicketStepStatus(stepId, newStatus);
      setFeedback({ type: 'success', message: `Đã cập nhật trạng thái bước xử lý thành "${statusLabels[newStatus] || newStatus}".` });
      await refreshTicketAndSteps(ticketId);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Cập nhật trạng thái bước thất bại.' });
    }
  }

  // 3.2. Xóa mềm bước
  async function handleDeleteStep(stepId: string) {
    if (!selectedTicket || !stepId) return;
    if (!window.confirm('Bạn có chắc chắn muốn xóa bước xử lý này? Hệ thống sẽ tự động cập nhật lại thời hạn toàn bộ hồ sơ.')) return;
    const ticketId = selectedTicket.id || selectedTicket.ticketId || '';
    try {
      await deleteTicketStep(stepId);
      setFeedback({ type: 'success', message: 'Đã xóa bước xử lý thành công.' });
      await refreshTicketAndSteps(ticketId);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Xóa bước xử lý thất bại.' });
    }
  }

  // 4. Cập nhật thứ tự thực hiện các bước cho hồ sơ đã điều phối
  async function handleSaveStepDependencies(stepId: string, dependsOnStepIds: string[]) {
    if (!selectedTicket || !stepId) return;
    const ticketId = selectedTicket.id || selectedTicket.ticketId || '';
    try {
      await updateStepDependencies(stepId, { dependsOnStepIds });
      setEditingStepDeps(null);
      setFeedback({ type: 'success', message: 'Đã cập nhật thứ tự thực hiện các bước thành công.' });
      await refreshTicketAndSteps(ticketId);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Cập nhật thứ tự bước thất bại.' });
    }
  }

  const sosTicketsInDispatch = tickets.filter((t) => isManagerTicketSosActive(t));

  // Lọc vé
  const filteredTickets = tickets.filter((t) => {
    if (onlySosFilter && !isManagerTicketSosActive(t)) return false;
    if (priorityFilter !== 'all') {
      const p = (t.priority || t.subCategories?.[0]?.priority || '').toUpperCase();
      if (p !== priorityFilter.toUpperCase()) return false;
    }
    if (search.trim()) {
      const q = search.trim();
      const shortId = (t.id || t.ticketId || '').slice(0, 8);
      const match =
        matchesSearch(t.id, q) ||
        matchesSearch(t.ticketId, q) ||
        matchesSearch(shortId, q) ||
        matchesSearch(t.description, q) ||
        matchesSearch(t.address, q) ||
        matchesSearch(t.ward, q) ||
        matchesSearch(t.province, q) ||
        matchesSearch(t.categoryName, q) ||
        matchesSearch(t.subCategoryName, q);
      if (!match) return false;
    }
    return true;
  });

  return (
    <div className={PAGE_CONTAINER}>
      {/* Header Trang */}
      <PageHeader
        title="Điều phối & duyệt hồ sơ"
        subtitle={
          currentUser?.managementLevel === 'CITY'
            ? 'Phạm vi Cấp Thành phố • Xem xét hồ sơ sự cố cấp Thành phố, kiểm tra tính xác thực và điều động phối hợp xử lý'
            : currentUser?.managementLevel === 'WARD'
            ? 'Phạm vi Cấp Phường / Xã & Bên thứ 3 • Xem xét hồ sơ sự cố trong địa bàn và điều động đơn vị xử lý'
            : 'Xem xét phản ánh từ người dân, kiểm tra tính xác thực và điều động cơ quan chức năng tiếp nhận xử lý'
        }
        badges={
          <>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
              Chờ điều phối: {tickets.length}
            </span>
            {currentUser?.managementLevel && (
              <DeptLevelBadge level={currentUser.managementLevel} />
            )}
            {sosTicketsInDispatch.length > 0 && <SosBadge size="sm" />}
          </>
        }
        actions={
          <button
            onClick={fetchInitialData}
            disabled={loading}
            className="h-9 px-3 text-[12px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            title="Làm mới danh sách"
          >
            <svg
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-orange-500' : 'text-gray-500'}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
            <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
          </button>
        }
      />

      {/* Cảnh báo nổi bật cho hồ sơ SOS đang chờ điều phối */}
      {sosTicketsInDispatch.length > 0 && (
        <div className="relative overflow-hidden rounded-2xl border-2 border-red-400 bg-gradient-to-r from-red-50 via-red-50/95 to-white p-4 sm:px-5 shadow-sm">
          <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-red-600" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pl-1">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <SosBadge size="md" />
                <span className="text-[13px] font-bold text-red-950">
                  Có {sosTicketsInDispatch.length} hồ sơ đang SOS chờ điều phối khẩn cấp!
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {sosTicketsInDispatch.slice(0, 4).map((t) => {
                  const tid = t.id || t.ticketId || '';
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => selectTicketForAction(t)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-red-600 text-red-800 hover:text-white border border-red-300 hover:border-red-600 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      <span className="font-mono-cf font-bold">#{tid.slice(0, 8)}</span>
                      <span className="truncate max-w-[180px]">{t.address || 'Điều phối ngay'}</span>
                      <span>→</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOnlySosFilter((v) => !v)}
              className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[12px] font-bold transition-colors cursor-pointer self-start sm:self-center shadow-xs"
            >
              {onlySosFilter ? 'Hiện lại tất cả hồ sơ' : `Chỉ hiện SOS (${sosTicketsInDispatch.length})`}
            </button>
          </div>
        </div>
      )}

      {/* Thông báo kết quả routing thành công */}
      {routingResult && (
        <div className="relative rounded-2xl border border-orange-200 bg-orange-50/80 p-4 shadow-sm animate-in fade-in">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-orange-600 text-white flex items-center justify-center font-bold flex-shrink-0 text-sm">
              ✓
            </div>
            <div className="flex-1">
              <p className="text-[13px] font-bold text-slate-900">
                Đã điều phối thành công hồ sơ <span className="font-mono-cf font-extrabold text-orange-700">#{routingResult.ticketId.slice(0, 8)}</span>
              </p>
              <div className="flex items-center gap-4 mt-1 flex-wrap text-[12px]">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">Đơn vị chủ trì:</span>
                  <span className="font-bold text-orange-700">{routingResult.deptName}</span>
                </div>
                {routingResult.note && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-600">Ý kiến chỉ đạo:</span>
                    <span className="italic text-slate-800">"{routingResult.note}"</span>
                  </div>
                )}
              </div>
            </div>
            <button
              onClick={() => setRoutingResult(null)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer p-1"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Bộ lọc & Tìm kiếm */}
      <div className="flex items-center gap-3 flex-wrap bg-white border border-gray-200 rounded-2xl p-3.5 shadow-xs">
        <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2 w-72">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã, nội dung, địa chỉ..."
            className="bg-transparent text-[12px] text-gray-800 placeholder-gray-400 outline-none flex-1 font-medium"
          />
        </div>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-[12px] text-gray-700 font-semibold outline-none cursor-pointer hover:bg-gray-100 transition-colors"
        >
          <option value="all">Tất cả độ ưu tiên</option>
          <option value="CRITICAL">Khẩn cấp</option>
          <option value="HIGH">Cao</option>
          <option value="MEDIUM">Trung bình</option>
          <option value="LOW">Thấp</option>
        </select>

        <button
          type="button"
          onClick={() => setOnlySosFilter((v) => !v)}
          className={`px-3 py-2 rounded-xl text-[12px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
            onlySosFilter
              ? 'bg-red-600 text-white border-red-700 shadow-xs ring-2 ring-red-500/20'
              : sosTicketsInDispatch.length > 0
              ? 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100'
              : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              onlySosFilter ? 'bg-white animate-ping' : sosTicketsInDispatch.length > 0 ? 'bg-red-600 animate-pulse' : 'bg-gray-400'
            }`}
          />
          <span>Khẩn cấp · SOS ({sosTicketsInDispatch.length})</span>
        </button>
      </div>

      {/* Bảng hồ sơ chờ duyệt */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left min-w-[850px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80">
                {['Mã hồ sơ', 'Danh mục', 'Địa chỉ hiện trường', 'Độ ưu tiên', 'Thời gian tiếp nhận', 'Thao tác'].map((h) => (
                  <th key={h} className="px-4 py-3.5 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTickets.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-gray-400">
                    {loading ? (
                      <div className="flex items-center justify-center gap-2 text-orange-600 font-medium">
                        <svg className="w-5 h-5 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeLinecap="round" />
                        </svg>
                        Đang đồng bộ danh sách hồ sơ...
                      </div>
                    ) : (
                      'Hiện không có hồ sơ nào cần điều phối.'
                    )}
                  </td>
                </tr>
              )}
              {filteredTickets.map((t) => {
                const ticketId = t.id || t.ticketId || '';
                const rowImages = extractTicketImages(t);
                const rowThumb = rowImages[0] || '';
                const isSos = isManagerTicketSosActive(t);
                return (
                  <tr
                    key={ticketId}
                    className={`transition-colors ${
                      isSos ? SOS_ROW_CLASS : 'hover:bg-orange-50/40'
                    }`}
                  >
                    <td className="relative px-4 py-3.5 font-mono-cf text-[12px] font-bold text-gray-700 whitespace-nowrap">
                      {isSos && <SosLeftAccentBar />}
                      <div className="flex items-center gap-2.5">
                        {rowThumb ? (
                          <button
                            type="button"
                            onClick={() => setZoomImageUrl(rowThumb)}
                            title="Bấm để xem ảnh phản ánh của người dân"
                            className={`relative w-10 h-10 rounded-lg overflow-hidden border bg-gray-100 flex-shrink-0 group cursor-pointer shadow-2xs ${
                              isSos ? 'border-red-400 ring-2 ring-red-500/30' : 'border-gray-200'
                            }`}
                          >
                            <img
                              src={rowThumb}
                              alt="Ảnh phản ánh"
                              className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                            />
                            {rowImages.length > 1 && (
                              <span className="absolute bottom-0 right-0 bg-black/70 text-white text-[8px] font-bold px-1 rounded-tl">
                                +{rowImages.length - 1}
                              </span>
                            )}
                          </button>
                        ) : (
                          <div
                            className="w-10 h-10 rounded-lg border border-dashed border-gray-200 bg-gray-50 flex items-center justify-center text-gray-300 text-xs flex-shrink-0"
                            title="Chưa có ảnh đính kèm"
                          >
                            <CameraIcon className="w-4 h-4 text-gray-300" />
                          </div>
                        )}
                        <div className="flex flex-col items-start gap-1">
                          <TicketIdBadge id={ticketId} isSos={isSos} />
                          {t.managementLevel && <DeptLevelBadge level={t.managementLevel} />}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 max-w-[220px]">
                      {(() => {
                        const catName = getCategoryDisplayName(t);
                        const subs = getTicketSubCategories(t);

                        return (
                          <div>
                            {catName ? (
                              <div className="text-[12px] text-gray-900 font-semibold truncate mb-1">
                                {catName}
                              </div>
                            ) : null}

                            {subs.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1">
                                {subs.slice(0, 2).map((sc, idx) => (
                                  <span
                                    key={sc.id || idx}
                                    className="inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-full max-w-[180px]"
                                    title={sc.name}
                                  >
                                    <TagIcon className="w-2.5 h-2.5 text-orange-500 flex-shrink-0" />
                                    <span className="truncate">{sc.name}</span>
                                  </span>
                                ))}
                                {subs.length > 2 && (
                                  <span
                                    className="inline-flex items-center whitespace-nowrap text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full"
                                    title={subs.slice(2).map((s) => s.name).join(', ')}
                                  >
                                    +{subs.length - 2}
                                  </span>
                                )}
                              </div>
                            ) : !catName ? (
                              <span className="text-gray-400 text-[11px]">—</span>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3.5 text-[12px] text-slate-600 max-w-[220px] truncate" title={t.address || ''}>
                      {t.address || '—'}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {isSos ? (
                        <SosBadge size="sm" />
                      ) : (
                        <PriorityBadge priority={t.priority || t.subCategories?.[0]?.priority} />
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-mono-cf text-[11px] text-slate-400 whitespace-nowrap">
                      {formatVnDateTime(t.createdAt)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => selectTicketForAction(t)}
                          className={`px-3.5 py-1.5 rounded-xl text-white font-bold text-[11px] whitespace-nowrap transition-all shadow-xs active:scale-[0.97] cursor-pointer ${
                            isSos
                              ? 'bg-red-600 hover:bg-red-700 shadow-red-600/20'
                              : 'bg-orange-600 hover:bg-orange-700'
                          }`}
                        >
                          {isSos ? 'Điều phối khẩn' : 'Điều phối'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenTicket(t)}
                          className="px-3 py-1.5 rounded-xl border border-gray-300 hover:border-gray-400 text-gray-700 text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          Chi tiết
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* =========================================================================
          MODAL ĐIỀU PHỐI & PHÂN CÔNG CHUYÊN NGHIỆP
         ========================================================================= */}
      {selectedTicket && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm overflow-hidden">
  <div className="bg-white border border-slate-200 rounded-2xl w-[calc(100vw-2rem)] max-w-7xl h-[calc(100dvh-2rem)] shadow-2xl flex flex-col overflow-hidden">

            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-white flex-shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-orange-600 text-white flex items-center justify-center shadow-sm shadow-orange-500/20 flex-shrink-0">
                  <SlidersIcon className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono-cf text-[14px] font-extrabold text-gray-900">
                      Hồ sơ #{ (selectedTicket.id || selectedTicket.ticketId || '').slice(0, 8) }
                    </span>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border text-orange-700 bg-orange-50 border-orange-200">
                      Chờ quản lý điều phối
                    </span>
                    {isLifeThreatening && <SosBadge />}
                  </div>
                  <p className="text-[12px] text-gray-500 mt-0.5 truncate max-w-xl">
                    <span className="inline-flex items-center gap-1"><MapPinIcon className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" /> {selectedTicket.address || 'Chưa xác định địa chỉ hiện trường'}</span>
                  </p>
                </div>
              </div>

              {/* View Switcher / Close */}
              <div className="flex items-center gap-2 flex-shrink-0">
                <div className="flex bg-gray-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setModalView('dispatch')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${modalView === 'dispatch'
                        ? 'bg-white text-orange-600 shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                      }`}
                  >
                    <span className="inline-flex items-center gap-1"><CheckIcon className="w-3.5 h-3.5" /> Phân công & Tiếp nhận</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalView('reject')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${modalView === 'reject'
                        ? 'bg-white text-red-600 shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                      }`}
                  >
                    <span className="inline-flex items-center gap-1"><XIcon className="w-3.5 h-3.5" /> Từ chối</span>
                  </button>
                  {steps.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setModalView('steps')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${modalView === 'steps'
                          ? 'bg-white text-orange-600 shadow-xs'
                          : 'text-gray-600 hover:text-gray-900'
                        }`}
                    >
                      Tiến độ ({steps.length})
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedTicket(null)}
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer text-base"
                  title="Đóng modal"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Thông báo feedback */}
            {feedback && (
              <div
                className={`mx-6 mt-4 p-3.5 rounded-2xl border text-[12px] flex items-center justify-between flex-shrink-0 ${feedback.type === 'success'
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

            {/* Modal Body - 2 Cột Chuyên Nghiệp */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6">

              {/* CHẾ ĐỘ 1: PHÂN CÔNG & ĐIỀU PHỐI CHÍNH */}
              {modalView === 'dispatch' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

                  {/* CỘT TRÁI (5/12): THÔNG TIN HIỆN TRƯỜNG & PHẢN ÁNH */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-4.5 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[14px] font-bold text-slate-900 flex items-center gap-1.5">
                          Thông tin phản ánh từ người dân
                        </h4>
                        <span className="text-[11px] font-mono font-semibold text-slate-400">
                          {selectedTicket.createdAt ? formatVnDateTime(selectedTicket.createdAt) : 'Mới tiếp nhận'}
                        </span>
                      </div>

                      {/* Ảnh hiện trường do người dân báo cáo */}
                      {(() => {
                        const ticketImages = extractTicketImages(selectedTicket);
                        const activeImg = ticketImages[selectedImageIdx] || ticketImages[0] || '';

                        if (activeImg) {
                          return (
                            <div className="space-y-2">
                              <div
                                onClick={() => setZoomImageUrl(activeImg)}
                                className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-video group cursor-pointer shadow-xs"
                              >
                                <img
                                  src={activeImg}
                                  alt="Hiện trường sự cố do người dân báo cáo"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                                <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1.5">
                                  <ZoomInIcon className="w-4 h-4 text-white" />
                                  <span>Bấm để phóng to ảnh hiện trường</span>
                                </div>
                                <span className="absolute top-2.5 right-2.5 bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                                  <CameraIcon className="w-3 h-3 text-white" />
                                  <span>{Math.min(selectedImageIdx + 1, ticketImages.length)}/{ticketImages.length} tệp</span>
                                </span>
                              </div>

                              {ticketImages.length > 1 && (
                                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                                  {ticketImages.map((imgUrl, idx) => {
                                    const isCurrent = idx === selectedImageIdx;
                                    return (
                                      <button
                                        key={`${imgUrl}-${idx}`}
                                        type="button"
                                        onClick={() => setSelectedImageIdx(idx)}
                                        className={`relative w-14 h-14 rounded-lg overflow-hidden border-2 flex-shrink-0 transition-all cursor-pointer ${
                                          isCurrent
                                            ? 'border-orange-500 ring-2 ring-orange-500/25 scale-[1.02]'
                                            : 'border-slate-200 opacity-70 hover:opacity-100'
                                        }`}
                                      >
                                        <img
                                          src={imgUrl}
                                          alt={`Ảnh hiện trường ${idx + 1}`}
                                          className="w-full h-full object-cover"
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        }

                        if (loadingTicketDetail) {
                          return (
                            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-500 text-[12px] bg-white flex flex-col items-center justify-center gap-2 aspect-video">
                              <svg className="w-5 h-5 animate-spin text-orange-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeLinecap="round" />
                              </svg>
                              <span>Đang tải ảnh hiện trường từ báo cáo...</span>
                            </div>
                          );
                        }

                        return (
                          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-400 text-[12px] bg-white">
                            Không có ảnh đính kèm hiện trường
                          </div>
                        );
                      })()}

                      {/* Mô tả sự cố */}
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 block mb-1">Mô tả phản ánh:</span>
                        <p className="text-[12px] text-slate-800 leading-relaxed bg-white border border-slate-200 rounded-xl p-3 font-medium shadow-2xs">
                          {selectedTicket.description || 'Không có mô tả chi tiết'}
                        </p>
                      </div>

                      {/* Địa chỉ hiện trường */}
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 block mb-1">Địa điểm:</span>
                        <div className="flex items-start gap-2 text-[12px] text-slate-700 bg-white border border-slate-200 rounded-xl p-3 shadow-2xs">
                          <MapPinIcon className="w-4 h-4 text-orange-500 flex-shrink-0 mt-0.5" />
                          <span className="font-medium">{selectedTicket.address || '—'}</span>
                        </div>
                      </div>

                      {/* Phân loại & Chi tiết sự cố từ phản ánh / AI */}
                      <div>
                        <span className="text-[11px] font-bold text-slate-400 block mb-1">
                          Phân loại & Chi tiết sự cố (Người dân báo / AI nhận diện):
                        </span>
                        <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-2">
                          {(() => {
                            const catName = getCategoryDisplayName(selectedTicket);
                            if (!catName) return null;
                            return (
                              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                                <span className="text-[11px] text-slate-500 font-medium">Danh mục chính:</span>
                                <span className="text-[12px] font-bold text-slate-900">
                                  {catName}
                                </span>
                              </div>
                            );
                          })()}
                          {(() => {
                            const subs = getTicketSubCategories(selectedTicket);
                            if (subs.length === 0) return null;
                            return (
                              <div className="pt-2 border-t border-slate-100">
                                <div className="flex items-center justify-between mb-1.5">
                                  <span className="text-[11px] text-slate-500 font-medium">
                                    Chi tiết sự cố ({subs.length}):
                                  </span>
                                  {subs.length > 1 && (
                                    <span className="text-[10px] font-extrabold text-orange-700 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded">
                                      Đa sự cố ({subs.length})
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {subs.map((sc, idx) => (
                                    <span
                                      key={sc.id || idx}
                                      className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-800 bg-orange-50 border border-orange-200 px-2 py-1 rounded-lg"
                                      title={sc.name}
                                    >
                                      <TagIcon className="w-3 h-3 text-orange-500 inline mr-1" />
                                      {sc.name}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Đánh giá độ ưu tiên & Người phản ánh */}
                      <div className="pt-0.5 space-y-2.5">
                        <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400">Người phản ánh</span>
                            {selectedTicket.isAnonymous ? (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">
                                Ẩn danh (Chỉ Quản lý điều phối xem)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
                                Công khai
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Họ và tên:</span>
                            <span className="font-bold text-slate-900">
                              {selectedTicket.creatorFullName || (selectedTicket as any).reporterName || 'Cư dân CityFix'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Số điện thoại:</span>
                            <span className="font-mono-cf font-semibold text-slate-700">
                              {selectedTicket.creatorPhoneNumber || (selectedTicket as any).reporterPhone || '—'}
                            </span>
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-2xs">
                          <span className="text-[10px] font-bold text-slate-400 block mb-1">Độ ưu tiên</span>
                          <PriorityBadge
                            priority={selectedTicket.priority || selectedTicket.subCategories?.[0]?.priority}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* CỘT PHẢI (7/12): THIẾT LẬP ĐIỀU PHỐI VÀ QUY TRÌNH THỰC HIỆN */}
                  <div className="lg:col-span-7 space-y-4">
                    {/* 1. Lựa chọn Phân loại danh mục sự cố & Đơn vị phụ trách */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4.5 space-y-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-extrabold text-slate-700  flex items-center gap-1.5">
                          <TagIcon className="w-3 h-3 text-orange-500 inline mr-1" /> Phân loại sự cố & Đơn vị phụ trách <span className="text-red-500">*</span>
                        </label>
                        {loadingSteps && (
                          <span className="text-[11px] text-orange-600 font-semibold animate-pulse flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-orange-600 animate-ping" />
                            Đang nạp quy trình các bước...
                          </span>
                        )}
                      </div>

                      {/* Thông báo nếu hồ sơ gồm nhiều sự cố đồng thời */}
                      {(() => {
                        const subs = getTicketSubCategories(selectedTicket);
                        if (subs.length <= 1) return null;
                        return (
                          <div className="bg-orange-50/70 border border-orange-200 rounded-xl p-3 flex items-start gap-2.5 text-slate-800 shadow-2xs">
                            <InfoIcon className="w-4 h-4 text-orange-600 flex-shrink-0 mt-0.5" />
                            <div className="text-[11px] leading-relaxed">
                              <span className="font-bold text-slate-900">Hồ sơ gồm {subs.length} danh mục con đồng thời:</span>{' '}
                              <span className="font-semibold text-orange-700">{subs.map((s) => s.name).join(', ')}</span>.
                              <p className="text-[10px] text-slate-500 mt-0.5">
                                Tất cả danh mục sự cố của hồ sơ đã được giữ nguyên tại mục Cơ quan chủ trì bên dưới.
                              </p>
                            </div>
                          </div>
                        );
                      })()}

                      {/* 1.1. Cơ quan chủ trì (Danh mục con gốc của hồ sơ) */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] font-bold text-slate-500 ">
                            Cơ quan chủ trì (Danh mục gốc) <span className="text-red-500">*</span>
                          </label>
                          <span className="text-[10px] text-slate-400">Cơ quan phụ trách chính</span>
                        </div>

                        {selectedSubCategoryIds.slice(0, primarySubCategoryCount).map((primaryId, pIdx) => {
                          const scInfo = allSubCategories.find(
                            (s) => s.subCategoryId === primaryId || (s as any).id === primaryId
                          );
                          const ticketSub = getTicketSubCategories(selectedTicket).find((s) => s.id === primaryId);
                          const displayName = scInfo?.name || ticketSub?.name || primaryId || 'Chưa xác định danh mục';
                          const catName = scInfo
                            ? categories.find((c) => (c.id || c.categoryId) === scInfo.categoryId)?.name
                            : getCategoryDisplayName(selectedTicket);

                          return (
                            <div
                              key={primaryId || `primary-${pIdx}`}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-[12px] font-bold text-slate-800 flex items-center justify-between gap-2 shadow-2xs"
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span className="w-2 h-2 rounded-full bg-orange-500 flex-shrink-0" />
                                <span className="truncate">{displayName}</span>
                              </div>
                              {catName && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 flex-shrink-0">
                                  {catName}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* 1.2. Cơ quan phối hợp (Danh mục con bổ sung do Quản lý chọn thêm) */}
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-extrabold text-slate-700 flex items-center gap-1">
                            Cơ quan phối hợp ({Math.max(0, selectedSubCategoryIds.length - primarySubCategoryCount)})
                          </label>
                          <span className="text-[10px] text-slate-400">Điều phối liên cơ quan</span>
                        </div>

                        {/* Danh sách danh mục phối hợp đã thêm */}
                        {selectedSubCategoryIds.slice(primarySubCategoryCount).map((subId) => {
                          const scInfo = allSubCategories.find((s) => s.subCategoryId === subId || (s as any).id === subId);
                          const ticketSub = getTicketSubCategories(selectedTicket).find((s) => s.id === subId);
                          const displayName = scInfo?.name || ticketSub?.name || subId;
                          const catName = scInfo ? categories.find((c) => (c.id || c.categoryId) === scInfo.categoryId)?.name : '';
                          return (
                            <div
                              key={subId}
                              className="flex items-center justify-between bg-orange-50/50 border border-orange-200 rounded-xl px-3 py-1.5 text-xs text-slate-900"
                            >
                              <div className="flex items-center gap-1.5 font-bold truncate pr-2">
                                <CheckIcon className="w-3.5 h-3.5 text-orange-600 flex-shrink-0" />
                                <span className="truncate">{displayName}</span>
                                {catName && (
                                  <span className="text-[10px] bg-white border border-orange-200 text-orange-700 font-normal px-1.5 py-0.5 rounded">
                                    {catName}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveSupportingSubCategory(subId)}
                                className="text-red-500 hover:text-red-700 text-xs font-bold px-1.5 py-0.5 rounded hover:bg-red-50 cursor-pointer flex-shrink-0"
                                title="Bỏ đơn vị phối hợp này"
                              >
                                <span className="inline-flex items-center gap-1"><TrashIcon className="w-3 h-3 text-red-500" /> Bỏ chọn</span>
                              </button>
                            </div>
                          );
                        })}

                        {/* Select thêm danh mục phối hợp mới */}
                        <div className="relative">
                          <select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                handleAddSupportingSubCategory(e.target.value);
                              }
                            }}
                            className="w-full bg-white hover:bg-orange-50/30 border border-dashed border-orange-300 focus:border-orange-500 rounded-xl px-3 py-2 text-[11px] font-semibold text-orange-700 outline-none transition-all cursor-pointer appearance-none pr-8"
                          >
                            <option value="">+ Thêm danh mục phối hợp (Chọn để cơ quan khác cùng tham gia giải quyết)...</option>
                            {allSubCategories
                              .filter((sc) => !selectedSubCategoryIds.includes(sc.subCategoryId))
                              .map((sc) => {
                                const catName = categories.find((c) => (c.id || c.categoryId) === sc.categoryId)?.name;
                                return (
                                  <option key={sc.subCategoryId} value={sc.subCategoryId}>
                                    + {sc.name} {catName ? `(${catName})` : ''}
                                  </option>
                                );
                              })}
                          </select>
                          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-orange-400 text-[10px]">
                            ▼
                          </div>
                        </div>
                      </div>

                      {/* Hiển thị tổng kết các danh mục đang chọn */}
                      {selectedSubCategoryIds.length > 0 && (
                        <div className="flex items-center justify-between text-[11px] bg-orange-50/60 border border-orange-200/80 rounded-xl px-3 py-2 text-orange-900">
                          <div className="flex items-center gap-1.5 font-bold truncate pr-2">
                            <span className="text-orange-600">Tổng {selectedSubCategoryIds.length} lĩnh vực:</span>
                            <span className="truncate">
                              {selectedSubCategoryIds.map((id) => {
                                const found = allSubCategories.find((s) => s.subCategoryId === id || (s as any).id === id);
                                const ticketSub = getTicketSubCategories(selectedTicket).find((s) => s.id === id);
                                return found?.name || ticketSub?.name || id.slice(0, 8);
                              }).join(', ')}
                            </span>
                          </div>
                          <span className="text-[10px] text-orange-700 bg-orange-100 px-2 py-0.5 rounded-md font-semibold flex-shrink-0">
                            {selectedSubCategoryIds.length} cơ quan cùng xử lý
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 2. Đánh dấu tình huống khẩn cấp - Thẻ chọn trực quan */}
                    <div
                      onClick={() => {
                        setIsLifeThreatening((prev) => !prev);
                        setSmartRecByStep({});
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between select-none ${isLifeThreatening
                          ? 'bg-red-50/90 border-red-300 ring-1 ring-red-300'
                          : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
                        }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold ${isLifeThreatening ? 'bg-red-600 text-white shadow-xs' : 'bg-slate-100 text-slate-400'
                          }`}>
                          <AlertTriangleIcon className={`w-4 h-4 ${isLifeThreatening ? 'text-white' : 'text-slate-400'}`} />
                        </div>
                        <div>
                          <span className={`text-[12px] font-bold block ${isLifeThreatening ? 'text-red-900' : 'text-slate-800'}`}>
                            Đánh dấu sự cố khẩn cấp (SOS) — Nguy hiểm an toàn / tính mạng
                          </span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">
                            Ưu tiên phân công khẩn cấp, điều động lực lượng xử lý trong thời gian ngắn nhất
                          </span>
                        </div>
                      </div>

                      <div className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors flex-shrink-0 ${isLifeThreatening ? 'bg-red-600' : 'bg-slate-200'}`}>
                        <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${isLifeThreatening ? 'translate-x-5' : 'translate-x-0'}`} />
                      </div>
                    </div>

                    {/* 3. Ý kiến chỉ đạo & Ghi chú tiếp nhận */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4.5 space-y-2 shadow-xs">
                      <label className="text-[11px] font-extrabold text-slate-700  block">
                        Ý kiến chỉ đạo & Ghi chú tiếp nhận
                      </label>
                      <textarea
                        rows={2}
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                        placeholder="Ví dụ: Đã tiếp nhận và giao các cán bộ phụ trách xử lý khẩn cấp..."
                        className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl p-3 text-[12px] font-medium text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition-all"
                      />
                    </div>

                    {/* 4. Quy trình xử lý & Phân công cán bộ */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4.5 space-y-3.5 shadow-xs">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <h4 className="text-[14px] font-bold text-slate-900 flex items-center gap-1.5">
                            Quy trình xử lý & phân công cán bộ ({reviewSteps.length} bước)
                          </h4>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Các bước quy trình được tải tự động theo danh mục sự cố của hồ sơ. Dùng Smart Dispatch để chọn Đội tối ưu theo chuyên môn, tải việc và khoảng cách GPS.
                          </p>
                        </div>
                        {reviewSteps.length > 0 && (
                          <button
                            type="button"
                            disabled={autoRecommendingAll || loadingSteps}
                            onClick={handleAutoRecommendAllSteps}
                            className="px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 flex-shrink-0"
                            title="Gọi Smart Dispatch 3 tầng tự động gợi ý Đội tối ưu cho tất cả bước và tránh trùng nhánh song song"
                          >
                            <span>⚡</span>
                            <span>
                              {autoRecommendingAll
                                ? 'Đang tính Smart Dispatch...'
                                : 'Gợi ý tất cả bước'}
                            </span>
                          </button>
                        )}
                      </div>

                      {/* V47: Banner thông báo Quy trình mẫu khớp tự động (/workflows/match) */}
                      {matchedWorkflow ? (
                        <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                          <div className="text-[11.5px] leading-snug">
                            <span className="font-extrabold">✓ Đã áp dụng Quy trình mẫu: </span>
                            <span className="font-bold">{matchedWorkflow.name}</span>
                            <span className="text-emerald-700">
                              {' '}
                              ({matchedWorkflow.steps.length} bước · đồ thị DAG phân nhánh tự động)
                            </span>
                          </div>
                        </div>
                      ) : selectedSubCategoryIds.length > 0 && !loadingSteps ? (
                        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-500">
                          Chưa có quy trình mẫu đang kích hoạt cho tổ hợp này — đang nạp danh sách bước mặc định theo danh mục con.
                        </div>
                      ) : null}

                      {/* SƠ ĐỒ TRỰC QUAN TÓM TẮT TRÌNH TỰ CÁC BƯỚC (DAG) */}
                      {reviewSteps.length > 1 && (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-extrabold text-slate-700 flex items-center gap-1">
                              Sơ đồ trình tự phụ thuộc (DAG):
                            </span>
                            <span className="text-[10px] text-slate-500 font-medium">
                              {reviewSteps.filter((s) => !s.dependsOnStepIds || s.dependsOnStepIds.length === 0).length} bước khởi đầu ngay
                            </span>
                          </div>
                          <WorkflowDagGraph
                            steps={reviewSteps.map((st, i) => ({
                              id: st.stepId || `draft-${i}`,
                              stepId: st.stepId || `draft-${i}`,
                              stepName: st.stepName || `Bước ${i + 1}`,
                              orderIndex: i + 1,
                              dependsOnStepIds: st.dependsOnStepIds || [],
                              status:
                                !st.dependsOnStepIds || st.dependsOnStepIds.length === 0
                                  ? 'ASSIGNED'
                                  : 'PENDING',
                            }))}
                          />
                        </div>
                      )}

                      {/* Danh sách các bước */}
                      {reviewSteps.length === 0 ? (
                        <div className="py-8 text-center text-slate-400 text-xs border border-dashed border-slate-300 rounded-xl bg-slate-50/50">
                          {loadingSteps
                            ? 'Đang tải quy trình các bước theo danh mục sự cố...'
                            : 'Danh mục sự cố này hiện chưa có bước xử lý mẫu nào trên hệ thống.'}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {reviewSteps.map((st, idx) => {
                            const isParallel = !st.dependsOnStepIds || st.dependsOnStepIds.length === 0;
                            const stepSubCatId = st.subCategoryId || selectedSubCategoryIds[0] || '';
                            const stepSubCatObj = allSubCategories.find(
                              (s) => s.subCategoryId === stepSubCatId || (s as any).id === stepSubCatId
                            );
                            // Chỉ hiển thị các bước mẫu thuộc các subCategoryIds của vé
                            const availableStepsForSelect = allSystemSteps.filter((s) =>
                              selectedSubCategoryIds.length > 0 && s.subCategoryId
                                ? selectedSubCategoryIds.includes(s.subCategoryId)
                                : true
                            );
                            // Lấy danh sách cán bộ từ API GET /api/v1/departments/staffs/by-sub-category?subCategoryIds=...
                            const rawStaffsForCurrentStep: DepartmentStaffUser[] =
                              (stepSubCatId &&
                              Array.isArray(staffBySubCategoryMap[stepSubCatId]) &&
                              staffBySubCategoryMap[stepSubCatId].length > 0
                                ? staffBySubCategoryMap[stepSubCatId]
                                : null) ||
                              (Array.isArray(staffBySubCategoryMap.__ALL__) &&
                              staffBySubCategoryMap.__ALL__.length > 0
                                ? staffBySubCategoryMap.__ALL__
                                : null) ||
                              (selectedSubCategoryIds[0] &&
                              Array.isArray(staffBySubCategoryMap[selectedSubCategoryIds[0]]) &&
                              staffBySubCategoryMap[selectedSubCategoryIds[0]].length > 0
                                ? staffBySubCategoryMap[selectedSubCategoryIds[0]]
                                : null) ||
                              staffList;
                            const stepReqSpecId =
                              st.requiredSpecialtyId ||
                              allSystemSteps.find((s) => s.stepId === st.stepId)
                                ?.requiredSpecialtyId ||
                              null;
                            const stepReqSpecName =
                              st.requiredSpecialtyName ||
                              allSystemSteps.find((s) => s.stepId === st.stepId)
                                ?.requiredSpecialtyName ||
                              null;
                            const staffsForCurrentStep = sortStaffsForStep(
                              rawStaffsForCurrentStep,
                              stepReqSpecId,
                            );
                            const pickedStaffObj = staffsForCurrentStep.find(
                              (u) => u.userId === st.assigneeId,
                            );

                            return (
                              <div
                                key={st.stepId || idx}
                                className="bg-slate-50/80 border border-slate-200/90 rounded-xl p-3.5 space-y-3 shadow-2xs hover:border-orange-300 transition-all"
                              >
                                {/* Header của từng bước */}
                                <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="w-5 h-5 rounded-full bg-orange-600 text-white font-mono text-[11px] font-bold flex items-center justify-center shadow-xs">
                                      {idx + 1}
                                    </span>
                                    <span className="text-xs font-bold text-slate-900">
                                      {st.stepName || `Bước ${idx + 1}`}
                                    </span>
                                    {st.duration && (
                                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                                        Dự kiến: {st.duration} giờ
                                      </span>
                                    )}
                                    {stepSubCatObj?.name && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200">
                                        {stepSubCatObj.name}
                                      </span>
                                    )}
                                    {st.managementLevel && (
                                      <DeptLevelBadge level={st.managementLevel} />
                                    )}
                                    {stepReqSpecName && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                                        Yêu cầu CM: {stepReqSpecName}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1">
                                    {reviewSteps.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveReviewStep(idx)}
                                        className="p-1 px-2 rounded-lg hover:bg-red-50 text-red-500 hover:text-red-700 cursor-pointer text-xs font-bold transition-colors"
                                        title="Xóa bước này khỏi quy trình"
                                      >
                                        <span className="inline-flex items-center gap-1"><TrashIcon className="w-3 h-3" /> Xóa bước</span>
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Lựa chọn bước quy trình mẫu */}
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="text-[10px] font-extrabold text-slate-500 ">
                                      Chọn mẫu quy trình chuẩn <span className="text-red-500">*</span>
                                    </label>
                                    {!isValidUuid(st.stepId) && (
                                      <span className="text-[10px] font-bold text-red-600">
                                        <span className="inline-flex items-center gap-1"><AlertTriangleIcon className="w-3 h-3 text-red-600" /> Cần chọn bước</span>
                                      </span>
                                    )}
                                  </div>
                                  <select
                                    value={st.stepId || ''}
                                    onChange={(e) => {
                                      const chosen = allSystemSteps.find((s) => s.stepId === e.target.value);
                                      if (chosen) {
                                        const nextSubCatId = chosen.subCategoryId || st.subCategoryId || selectedSubCategoryIds[0] || '';
                                        const nextStaffs =
                                          (nextSubCatId && staffBySubCategoryMap[nextSubCatId]?.length > 0
                                            ? staffBySubCategoryMap[nextSubCatId]
                                            : null) || staffsForCurrentStep;
                                        handleReviewStepFieldChange(idx, 'stepId', chosen.stepId);
                                        handleReviewStepFieldChange(idx, 'subCategoryId', nextSubCatId);
                                        handleReviewStepFieldChange(idx, 'stepName', chosen.stepName);
                                        handleReviewStepFieldChange(idx, 'duration', chosen.duration || 24);
                                        handleReviewStepFieldChange(idx, 'notes', chosen.description || chosen.stepName);
                                        handleReviewStepFieldChange(
                                          idx,
                                          'requiredSpecialtyId',
                                          chosen.requiredSpecialtyId ?? null,
                                        );
                                        handleReviewStepFieldChange(
                                          idx,
                                          'requiredSpecialtyName',
                                          chosen.requiredSpecialtyName ?? null,
                                        );
                                        const sortedNext = sortStaffsForStep(
                                          nextStaffs,
                                          chosen.requiredSpecialtyId,
                                        );
                                        if (sortedNext.length > 0 && !sortedNext.some((u) => u.userId === st.assigneeId)) {
                                          handleReviewStepFieldChange(idx, 'assigneeId', sortedNext[0]?.userId || '');
                                        }
                                      } else {
                                        handleReviewStepFieldChange(idx, 'stepId', e.target.value);
                                      }
                                    }}
                                    className={`w-full bg-white border rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 outline-none transition-colors cursor-pointer ${
                                      !isValidUuid(st.stepId)
                                        ? 'border-red-400 bg-red-50/20 focus:border-red-500 ring-1 ring-red-200'
                                        : 'border-slate-300 focus:border-orange-500'
                                    }`}
                                  >
                                    <option value="">-- Chọn bước có sẵn trong quy trình (*) --</option>
                                    {(availableStepsForSelect.length > 0 ? availableStepsForSelect : allSystemSteps).map((s) => (
                                      <option key={s.stepId} value={s.stepId}>
                                        {s.stepName} ({s.duration || 24} giờ)
                                      </option>
                                    ))}
                                  </select>
                                  {allSystemSteps.length === 0 && (
                                    <p className="text-[10px] text-amber-600 mt-1">
                                      <span className="inline-flex items-center gap-1"><InfoIcon className="w-3.5 h-3.5 text-amber-600" /> Chưa có bước mẫu được tải từ hệ thống.</span>
                                    </p>
                                  )}
                                </div>

                                {/* Form cấu hình bước: Cán bộ phụ trách & Nội dung chi tiết */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  {/* Dropdown chọn cán bộ phụ trách + Gợi ý Smart Dispatch 3 tầng */}
                                  <div>
                                    <div className="flex items-center justify-between gap-1.5 mb-1 flex-wrap">
                                      <label className="text-[10px] font-extrabold text-slate-500">
                                        Cán bộ kỹ thuật phụ trách thực hiện <span className="text-red-500">*</span>
                                      </label>
                                      <button
                                        type="button"
                                        disabled={Boolean(smartRecByStep[idx]?.loading) || autoRecommendingAll}
                                        onClick={() => void handleRecommendForStep(idx)}
                                        className="px-2 py-0.5 rounded-md bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                        title="Gọi GET /api/v1/staffs/dispatch/recommend chọn Đội tối ưu 3 tầng"
                                      >
                                        {smartRecByStep[idx]?.loading
                                          ? '⏳ Đang gợi ý...'
                                          : '⚡ Gợi ý Đội tối ưu'}
                                      </button>
                                    </div>

                                    {managerManagedDepts.length > 1 && (
                                      <div className="mb-1.5 flex items-center gap-1.5">
                                        <span className="text-[10px] text-slate-400 font-semibold flex-shrink-0">
                                          Đơn vị gợi ý:
                                        </span>
                                        <select
                                          value={resolveDepartmentIdForStep(st, idx, staffsForCurrentStep)}
                                          onChange={(e) => {
                                            const nextDeptId = e.target.value;
                                            setSmartRecByStep((prev) => ({
                                              ...prev,
                                              [idx]: { ...prev[idx], loading: false, deptId: nextDeptId },
                                            }));
                                            if (nextDeptId) {
                                              void handleRecommendForStep(idx, nextDeptId);
                                            }
                                          }}
                                          className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-[10.5px] font-semibold text-slate-700 outline-none focus:border-orange-400"
                                        >
                                          {managerManagedDepts.map((d) => (
                                            <option key={d.departmentId} value={d.departmentId}>
                                              {d.name}
                                              {d.managementLevel ? ` (${d.managementLevel})` : ''}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    )}
                                    <select
                                      value={st.assigneeId}
                                      onChange={(e) =>
                                        handleReviewStepFieldChange(idx, 'assigneeId', e.target.value)
                                      }
                                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-[11px] font-semibold text-slate-800 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-200"
                                    >
                                      <option value="">-- Chọn cán bộ tiếp nhận công việc --</option>
                                      {staffsForCurrentStep.map((staff) => {
                                        const availText =
                                          staff.isAvailable === false ? 'Đang bận' : 'Rảnh';
                                        const matchSpec = staffMatchesSpecialty(
                                          staff,
                                          stepReqSpecId,
                                        );
                                        const doneCount =
                                          staff.completedTasksCount != null
                                            ? `${staff.completedTasksCount} việc xong`
                                            : '';
                                        const statusBits = [
                                          matchSpec ? '✓ Khớp chuyên môn' : '',
                                          availText,
                                          doneCount,
                                        ]
                                          .filter(Boolean)
                                          .join(' • ');
                                        return (
                                          <option key={staff.userId || staff.email} value={staff.userId}>
                                            {staff.fullName}
                                            {statusBits ? ` [${statusBits}]` : ''}
                                            {staff.departmentName ? ` — ${staff.departmentName}` : ''}
                                          </option>
                                        );
                                      })}
                                      {/* Bổ sung ứng viên từ Smart Dispatch nếu chưa có trong danh sách fallback */}
                                      {(smartRecByStep[idx]?.data?.candidates || [])
                                        .filter(
                                          (cand) =>
                                            cand.userId &&
                                            !staffsForCurrentStep.some((u) => u.userId === cand.userId)
                                        )
                                        .map((cand) => (
                                          <option key={`rec-${cand.userId}`} value={cand.userId}>
                                            ★ #{cand.rank} {cand.fullName} [Smart Dispatch]
                                          </option>
                                        ))}
                                    </select>

                                    {/* Hộp hiển thị kết quả Smart Dispatch (Giai đoạn 3) */}
                                    {smartRecByStep[idx]?.error && (
                                      <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-[10.5px] text-red-700 font-medium">
                                        {smartRecByStep[idx].error}
                                      </div>
                                    )}
                                    {smartRecByStep[idx]?.data && (() => {
                                      const recData = smartRecByStep[idx].data!;
                                      const strategy = String(recData.dispatchStrategy || 'SMART_SCORING_3_TIER').toUpperCase();
                                      const isSosFallback = strategy === 'SOS_QUEUE_WAIT_FALLBACK';
                                      const isNormalFallback = strategy === 'QUEUE_WAIT_FALLBACK';
                                      const isFallback = isSosFallback || isNormalFallback;
                                      const boxToneCls = isSosFallback
                                        ? 'bg-gradient-to-br from-red-50/90 to-orange-50/50 border-red-300'
                                        : isNormalFallback
                                        ? 'bg-gradient-to-br from-amber-50/90 to-orange-50/40 border-amber-300'
                                        : 'bg-gradient-to-br from-orange-50/80 to-amber-50/50 border-orange-200/90';
                                      const strategyTitle =
                                        strategy === 'THIRD_PARTY_DIRECT'
                                          ? '🏢 Đầu mối Bên thứ 3 (THIRD_PARTY_DIRECT)'
                                          : isSosFallback
                                          ? '🚨 Fallback Hàng chờ — Ưu tiên SOS (SOS_QUEUE_WAIT_FALLBACK)'
                                          : isNormalFallback
                                          ? '⏳ Fallback Hàng chờ — Vé Thường (QUEUE_WAIT_FALLBACK)'
                                          : '🎯 Smart Dispatch 3 tầng (Đội đang rảnh)';

                                      return (
                                      <div className={`mt-2 p-2.5 rounded-xl border space-y-1.5 ${boxToneCls}`}>
                                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                          <span
                                            className={`text-[10.5px] font-extrabold ${
                                              isSosFallback
                                                ? 'text-red-900'
                                                : isNormalFallback
                                                ? 'text-amber-900'
                                                : 'text-orange-900'
                                            }`}
                                          >
                                            {strategyTitle}
                                          </span>
                                          <div className="flex items-center gap-1">
                                            {isFallback && (
                                              <span
                                                className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${
                                                  isSosFallback
                                                    ? 'bg-red-100 text-red-700 border-red-200'
                                                    : 'bg-amber-100 text-amber-800 border-amber-200'
                                                }`}
                                              >
                                                Tất cả đội đang bận · Xếp hàng chờ
                                              </span>
                                            )}
                                            {recData.workloadMonth && (
                                              <span className="text-[10px] font-mono-cf font-semibold text-orange-700 bg-white px-1.5 py-0.5 rounded border border-orange-200">
                                                Kỳ {recData.workloadMonth}
                                              </span>
                                            )}
                                          </div>
                                        </div>

                                        {!recData.matched || recData.candidates.length === 0 ? (
                                          <p className="text-[10.5px] text-amber-800 font-medium">
                                            ⚠ Không có Đội phù hợp chuyên môn trong phòng ban này (hoặc đã bị loại do trùng nhánh song song / nghỉ phép).
                                          </p>
                                        ) : (
                                          <div className="space-y-1">
                                            {recData.candidates
                                              .slice(0, 3)
                                              .map((cand) => {
                                                const isChosen = st.assigneeId === cand.userId;
                                                const refDist =
                                                  cand.referenceTicketDistanceMeters !== null &&
                                                  cand.referenceTicketDistanceMeters !== undefined
                                                    ? cand.referenceTicketDistanceMeters
                                                    : cand.distanceMeters;
                                                return (
                                                  <button
                                                    key={cand.userId}
                                                    type="button"
                                                    onClick={() =>
                                                      handleReviewStepFieldChange(
                                                        idx,
                                                        'assigneeId',
                                                        cand.userId
                                                      )
                                                    }
                                                    className={`w-full text-left px-2 py-1.5 rounded-lg border text-[10.5px] transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                                                      isChosen
                                                        ? 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                                                        : 'bg-white hover:bg-orange-50 text-slate-800 border-orange-200/80'
                                                    }`}
                                                  >
                                                    <div className="min-w-0">
                                                      <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="font-bold truncate">
                                                          #{cand.rank} {cand.fullName}
                                                        </span>
                                                        {cand.willQueueOnAssign && (
                                                          <span
                                                            className={`text-[9.5px] font-bold px-1.5 py-0.2 rounded border ${
                                                              isChosen
                                                                ? 'bg-white/20 text-white border-white/30'
                                                                : isSosFallback
                                                                ? 'bg-red-50 text-red-700 border-red-200'
                                                                : 'bg-amber-50 text-amber-800 border-amber-200'
                                                            }`}
                                                          >
                                                            {isSosFallback
                                                              ? 'Vào đầu hàng chờ SOS'
                                                              : 'Sẽ vào hàng chờ'}
                                                          </span>
                                                        )}
                                                      </div>

                                                      {isSosFallback ? (
                                                        <div
                                                          className={`text-[10px] mt-0.5 ${
                                                            isChosen ? 'text-orange-100' : 'text-slate-600'
                                                          }`}
                                                        >
                                                          SOS mở: <strong>{cand.activeSosTicketsCount ?? 0}</strong> · Đang xử lý:{' '}
                                                          <strong>{cand.inProgressTicketsCount ?? 0}</strong> vé · KC vé đang làm:{' '}
                                                          <strong>{formatDispatchDistance(refDist)}</strong>
                                                        </div>
                                                      ) : isNormalFallback ? (
                                                        <div
                                                          className={`text-[10px] mt-0.5 ${
                                                            isChosen ? 'text-orange-100' : 'text-slate-600'
                                                          }`}
                                                          title={
                                                            cand.estimatedInProgressRemainingMinutes != null ||
                                                            cand.estimatedQueuedMinutes != null
                                                              ? `Đang làm còn: ${formatEtaMinutes(
                                                                  cand.estimatedInProgressRemainingMinutes
                                                                )} + Hàng chờ: ${formatEtaMinutes(
                                                                  cand.estimatedQueuedMinutes
                                                                )}`
                                                              : undefined
                                                          }
                                                        >
                                                          Hàng chờ: <strong>{cand.queuedTicketsCount ?? 0}</strong> vé · Chờ dự kiến:{' '}
                                                          <strong>{formatEtaMinutes(cand.estimatedTotalWaitMinutes)}</strong> · KC tham chiếu:{' '}
                                                          <strong>{formatDispatchDistance(refDist)}</strong>
                                                        </div>
                                                      ) : (
                                                        <div
                                                          className={`text-[10px] mt-0.5 ${
                                                            isChosen
                                                              ? 'text-orange-100'
                                                              : 'text-slate-500'
                                                          }`}
                                                        >
                                                          Đang mở: <strong>{cand.activeStepsCount}</strong> · Tháng này:{' '}
                                                          <strong>{cand.monthlyCompletedStepsCount}</strong> ·{' '}
                                                          <strong>{formatDispatchDistance(cand.distanceMeters)}</strong>
                                                        </div>
                                                      )}
                                                    </div>
                                                    <span
                                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0 ${
                                                        isChosen
                                                          ? 'bg-white/20 text-white'
                                                          : 'bg-orange-100 text-orange-700'
                                                      }`}
                                                    >
                                                      {isChosen ? 'Đã chọn' : 'Chọn'}
                                                    </span>
                                                  </button>
                                                );
                                              })}
                                          </div>
                                        )}
                                      </div>
                                      );
                                    })()}

                                    {pickedStaffObj && (
                                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                        <span
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                            pickedStaffObj.isAvailable !== false
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : 'bg-amber-50 text-amber-700 border-amber-200'
                                          }`}
                                        >
                                          <span
                                            className={`w-1.5 h-1.5 rounded-full ${
                                              pickedStaffObj.isAvailable !== false
                                                ? 'bg-emerald-500'
                                                : 'bg-amber-500'
                                            }`}
                                          />
                                          {pickedStaffObj.isAvailable !== false ? 'Đang rảnh' : 'Đang bận'}
                                        </span>

                                        {pickedStaffObj.completedTasksCount != null && (
                                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                                            {pickedStaffObj.completedTasksCount} việc xong
                                          </span>
                                        )}

                                        {stepReqSpecId &&
                                          (staffMatchesSpecialty(pickedStaffObj, stepReqSpecId) ? (
                                            <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-semibold">
                                              ✓ Khớp chuyên môn
                                            </span>
                                          ) : (
                                            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                                              ⚠ Chưa có chuyên môn yêu cầu
                                            </span>
                                          ))}

                                        {pickedStaffObj.specialties?.slice(0, 3).map((sp) => (
                                          <span
                                            key={sp.specialtyId}
                                            className="px-1.5 py-0.5 rounded bg-white text-purple-700 border border-purple-200 text-[10px] font-medium"
                                          >
                                            {sp.name}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                      {Array.isArray(st.subSteps) && st.subSteps.length > 0 && (
                                        <div className="mt-2 p-2.5 rounded-lg bg-sky-50/70 border border-sky-200/80 space-y-1">
                                          <p className="text-[10.5px] font-bold text-sky-900">
                                            Checklist hướng dẫn ({st.subSteps.length} mục):
                                          </p>
                                          {st.subSteps.map((sub, subIdx) => (
                                            <p
                                              key={sub.subStepId || subIdx}
                                              className="text-[11px] text-slate-700 leading-snug"
                                            >
                                              <span className="font-mono-cf font-bold text-sky-700 mr-1">
                                                {subIdx + 1}.
                                              </span>
                                              <span className="font-semibold">{sub.title}</span>
                                              {sub.description ? (
                                                <span className="text-slate-500"> — {sub.description}</span>
                                              ) : null}
                                            </p>
                                          ))}
                                        </div>
                                      )}
                                  </div>

                                  {/* Ghi chú nội dung công việc */}
                                  <div>
                                    <label className="text-[10px] font-extrabold text-slate-500  block mb-1">
                                      Nội dung yêu cầu công việc
                                    </label>
                                    <input
                                      type="text"
                                      value={st.notes || ''}
                                      onChange={(e) =>
                                        handleReviewStepFieldChange(idx, 'notes', e.target.value)
                                      }
                                      placeholder="Ví dụ: Tiến hành kiểm tra và khảo sát hiện trường..."
                                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-[11px] font-medium text-slate-800 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-200"
                                    />
                                  </div>

                                  {/* Hạn chót bước tùy chọn (Hệ thống tự tính nếu để trống) */}
                                  <div className="col-span-1 md:col-span-2">
                                    <div className="flex items-center justify-between mb-1">
                                      <label className="text-[10px] font-extrabold text-slate-500 ">
                                        Thời hạn hoàn thành riêng cho bước này (Tùy chọn)
                                      </label>
                                      <span className="text-[10px] text-slate-400">
                                        Để trống: Hệ thống tự động tính theo thời lượng ({st.duration || 24} giờ)
                                      </span>
                                    </div>
                                    <input
                                      type="datetime-local"
                                      value={st.deadline || ''}
                                      onChange={(e) =>
                                        handleReviewStepFieldChange(idx, 'deadline', e.target.value || null)
                                      }
                                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-800 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-200"
                                    />
                                  </div>
                                </div>

                                {/* LOGIC ĐIỀU PHỐI BƯỚC: BẮT ĐẦU KHI NÀO? (CỰC KỲ DỄ HIỂU, 100% TIẾNG VIỆT) */}
                                <div className="p-3 bg-white border border-slate-200/90 rounded-xl space-y-2.5">
                                  <div className="flex items-center justify-between">
                                    <label className="text-[11px] font-extrabold text-slate-800  flex items-center gap-1.5">
                                      <span className="inline-flex items-center gap-1"><SlidersIcon className="w-3.5 h-3.5 text-slate-700" /> Thời điểm kích hoạt bước này:</span>
                                    </label>
                                    <span className="text-[10px] text-slate-400">
                                      {isParallel ? 'Chạy song song ngay' : `Chờ hoàn tất ${st.dependsOnStepIds?.length || 0} bước`}
                                    </span>
                                  </div>

                                  {/* 2 Thẻ chọn chế độ thực hiện to, rõ */}
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {/* Lựa chọn 1: Bắt đầu ngay từ đầu */}
                                    <div
                                      onClick={() => handleSetReviewStepDependencyMode(idx, 'parallel')}
                                      className={`p-2.5 rounded-xl border-2 transition-all cursor-pointer flex items-start gap-2.5 select-none ${
                                        isParallel
                                          ? 'border-orange-500 bg-orange-50/70 ring-2 ring-orange-100 shadow-2xs'
                                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                                      }`}
                                    >
                                      <input
                                        type="radio"
                                        name={`step-mode-${idx}`}
                                        checked={isParallel}
                                        onChange={() => handleSetReviewStepDependencyMode(idx, 'parallel')}
                                        className="mt-0.5 text-orange-600 focus:ring-orange-500 cursor-pointer"
                                      />
                                      <div>
                                        <span className="text-[11px] font-bold text-slate-900 block">
                                          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-orange-500" /> Bắt đầu ngay từ đầu</span>
                                        </span>
                                        <span className="text-[10px] text-slate-500 block mt-0.5 leading-snug">
                                          Chạy song song, cán bộ có thể bắt đầu làm việc ngay khi hồ sơ được tiếp nhận.
                                        </span>
                                      </div>
                                    </div>

                                    {/* Lựa chọn 2: Chờ bước khác hoàn thành trước */}
                                    <div
                                      onClick={() => {
                                        if (isParallel) {
                                          handleSetReviewStepDependencyMode(idx, 'sequential');
                                        }
                                      }}
                                      className={`p-2.5 rounded-xl border-2 transition-all cursor-pointer flex items-start gap-2.5 select-none ${
                                        !isParallel
                                          ? 'border-orange-500 bg-orange-50/70 ring-2 ring-orange-100 shadow-2xs'
                                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                                      }`}
                                    >
                                      <input
                                        type="radio"
                                        name={`step-mode-${idx}`}
                                        checked={!isParallel}
                                        onChange={() => {
                                          if (isParallel) {
                                            handleSetReviewStepDependencyMode(idx, 'sequential');
                                          }
                                        }}
                                        className="mt-0.5 text-orange-600 focus:ring-orange-500 cursor-pointer"
                                      />
                                      <div>
                                        <span className="text-[11px] font-bold text-slate-900 block">
                                          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-slate-500" /> Chờ bước khác làm xong trước</span>
                                        </span>
                                        <span className="text-[10px] text-slate-500 block mt-0.5 leading-snug">
                                          Chỉ bắt đầu khi các bước được chỉ định dưới đây đã hoàn thành xong.
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Khi chọn Chờ bước khác: Cho tích chọn các bước tiên quyết */}
                                  {!isParallel && (
                                    <div className="pt-2 border-t border-orange-100 bg-orange-50/40 -mx-3 -mb-3 p-3 rounded-b-xl space-y-1.5">
                                      <span className="text-[10px] font-bold text-slate-800 block">
                                        Tích chọn các bước bắt buộc phải hoàn thành xong trước khi bắt đầu bước này:
                                      </span>
                                      <div className="flex flex-wrap gap-1.5">
                                        {reviewSteps.map((otherStep, otherIdx) => {
                                          if (otherIdx === idx) return null;
                                          const otherId = otherStep.stepId;
                                          const isChecked = Boolean(otherId && st.dependsOnStepIds?.includes(otherId));
                                          return (
                                            <label
                                              key={otherId || otherIdx}
                                              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                                                isChecked
                                                  ? 'bg-orange-100 border-orange-400 text-orange-950 font-bold shadow-2xs'
                                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                              }`}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={isChecked}
                                                disabled={!otherId || !isValidUuid(otherId)}
                                                onChange={() => {
                                                  if (otherId && isValidUuid(otherId)) {
                                                    handleToggleReviewStepDependency(idx, otherId);
                                                  }
                                                }}
                                                className="rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
                                              />
                                              <span>Bước {otherIdx + 1}: {otherStep.stepName || 'Xử lý'}</span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </div>

                                {/* Tóm tắt trạng thái bước bằng tiếng Việt thân thiện */}
                                <div className="flex items-center justify-between text-[11px] pt-0.5">
                                  <span className="text-slate-500 font-medium">
                                    Thứ tự hiển thị: Bước {idx + 1}
                                  </span>
                                  <span className={`font-bold px-2 py-0.5 rounded-md text-[10px] ${
                                    isParallel
                                      ? 'bg-orange-50 text-orange-700 border border-orange-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                                  }`}>
                                    {isParallel ? (
                                      <span className="inline-flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-orange-500" /> Bắt đầu ngay từ đầu
                                      </span>
                                    ) : (
                                      `Chờ hoàn tất: ${st.dependsOnStepIds?.map(dId => {
                                        const foundIdx = reviewSteps.findIndex(r => r.stepId === dId);
                                        return foundIdx >= 0 ? `Bước ${foundIdx + 1}` : 'Bước trước';
                                      }).join(', ')}`
                                    )}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* CHẾ ĐỘ 2: TỪ CHỐI TIẾP NHẬN HỒ SƠ */}
              {modalView === 'reject' && (
                <div className="max-w-2xl mx-auto space-y-4 py-4">
                  <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-[13px] text-red-800 font-medium leading-relaxed flex items-start gap-3">
                    <AlertTriangleIcon className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Lưu ý khi từ chối hồ sơ phản ánh:</p>
                      <p className="text-[12px] text-red-700 mt-0.5">
                        Hồ sơ sẽ chuyển sang trạng thái <strong>TỪ CHỐI TIẾP NHẬN</strong>. Hệ thống sẽ tự động gửi thông báo kèm lý do từ chối cụ thể đến ứng dụng của người dân.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5 bg-white border border-slate-200 rounded-2xl p-4.5">
                    <label className="text-[11px] font-extrabold text-slate-700  block">
                      Lý do từ chối tiếp nhận <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      rows={4}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Nêu rõ lý do (ví dụ: Hình ảnh không rõ ràng, sự cố không thuộc phạm vi xử lý của cơ quan công cộng, phản ánh trùng lặp...)"
                      className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl p-3 text-[12px] text-slate-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100 font-medium"
                    />
                  </div>
                </div>
              )}

              {/* CHẾ ĐỘ 3: QUY TRÌNH XỬ LÝ (STEPS) */}
              {modalView === 'steps' && (
                <div className="space-y-4 max-w-3xl mx-auto py-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-[13px] font-bold text-slate-900">
                        Quy trình các bước thực hiện hiện tại
                      </h4>
                      <p className="text-[12px] text-slate-500 mt-0.5">
                        Theo dõi tiến độ, phân bổ thứ tự và thiết lập hạn chót hoàn thành cho từng bước
                      </p>
                    </div>
                  </div>

                  {/* Hiển thị hạn chót hoàn thành toàn bộ hồ sơ */}
                  <div className="flex items-center justify-between p-3.5 bg-orange-50/80 border border-orange-200 rounded-xl text-xs">
                    <div>
                      <span className="font-bold text-orange-950">Thời hạn hoàn thành toàn bộ hồ sơ: </span>
                      <span className="font-mono-cf font-extrabold text-orange-700 ml-1">
                        {selectedTicket.deadline ? formatVnDateTime(selectedTicket.deadline) : 'Chưa thiết lập (tính theo các bước)'}
                      </span>
                    </div>
                    <span className="text-[11px] text-orange-600">
                      Hệ thống tự động cập nhật lại thời hạn khi các bước thay đổi hoặc được điều chỉnh
                    </span>
                  </div>

                  {steps.length === 0 ? (
                    <div className="p-12 text-center bg-slate-50 border border-dashed border-slate-300 rounded-2xl text-slate-500 text-[13px] space-y-1">
                      <p className="font-bold text-slate-700">Chưa có các bước xử lý nào được kích hoạt</p>
                      <p className="text-[12px] text-slate-400">
                        Hệ thống sẽ kích hoạt các bước xử lý ngay sau khi bạn bấm "Phê duyệt & Điều phối hồ sơ".
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {steps.map((st, idx) => {
                        const stepInstanceId = st.id || (st as any).ticketStepId || (st as any).stepInstanceId || st.stepId || '';
                        const stepId = stepInstanceId || `step-${idx}`;
                        const isEditingDeadline = editingStepDeadline?.stepId === stepInstanceId;
                        return (
                          <div
                            key={stepId}
                            className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl hover:border-slate-300 transition-colors space-y-2.5"
                          >
                            <div className="flex flex-col md:flex-row md:items-center gap-3">
                              <div className="flex items-center gap-2.5">
                                <div className="w-6 h-6 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center font-bold text-xs flex-shrink-0">
                                  {idx + 1}
                                </div>

                                <div className="flex-1 min-w-0">
                                  <p className="text-[13px] font-bold text-slate-900 truncate">
                                    {st.stepName || `Bước ${idx + 1}`}
                                  </p>
                                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                    <span className="text-[11px] text-slate-500">
                                      Cán bộ kỹ thuật: <span className="font-semibold text-slate-700">{st.assigneeName || 'Chưa phân công'}</span>
                                    </span>
                                    {st.dependsOnStepIds && st.dependsOnStepIds.length > 0 ? (
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                        <span className="inline-flex items-center gap-1"><ClockIcon className="w-3 h-3" /> Phụ thuộc ({st.dependsOnStepIds.length} bước)</span>
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200">
                                        <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-orange-500" /> Chạy song song</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 flex-wrap ml-auto">
                                {/* Trạng thái step (PUT /api/v1/manager/tickets/steps/{stepId}/status?status=...) */}
                                <select
                                  value={st.status || 'PENDING'}
                                  onChange={(e) => handleUpdateStepStatus(stepInstanceId, e.target.value)}
                                  disabled={!stepInstanceId}
                                  className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 outline-none hover:border-orange-500 cursor-pointer disabled:opacity-50"
                                  title="Cập nhật trạng thái bước"
                                >
                                  <option value="PENDING">Chờ xử lý</option>
                                  <option value="IN_PROGRESS">Đang xử lý (Yêu cầu làm lại)</option>
                                  <option value="RESOLVED">Đã giải quyết (Chờ nghiệm thu)</option>
                                  <option value="COMPLETED">Hoàn thành (Duyệt bước)</option>
                                  <option value="TRANSFERRED">Đã chuyển giao</option>
                                  <option value="CANCELLED">Đã hủy</option>
                                </select>

                                {/* Cập nhật bước phụ thuộc DAG (PUT /api/v1/manager/tickets/steps/{stepId}/dependencies) */}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingStepDeps({
                                      stepId: stepInstanceId,
                                      stepName: st.stepName || `Bước ${idx + 1}`,
                                      dependsOnStepIds: st.dependsOnStepIds || [],
                                    })
                                  }
                                  className="px-2.5 py-1 text-[11px] font-semibold border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 rounded-lg cursor-pointer transition-colors"
                                  title="Thiết lập thứ tự thực hiện"
                                >
                                  Thứ tự
                                </button>

                                {/* Chỉnh sửa deadline */}
                                {isEditingDeadline && editingStepDeadline ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="datetime-local"
                                      value={editingStepDeadline.deadline}
                                      onChange={(e) =>
                                        setEditingStepDeadline({
                                          stepId: editingStepDeadline.stepId,
                                          deadline: e.target.value,
                                        })
                                      }
                                      className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateStepDeadline(stepInstanceId, editingStepDeadline.deadline)}
                                      className="px-2.5 py-1 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                    >
                                      Lưu
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingStepDeadline(null)}
                                      className="px-2.5 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-[11px] font-bold cursor-pointer"
                                    >
                                      Hủy
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono-cf text-[11px] text-slate-600 bg-white border border-slate-200 px-2 py-1 rounded-lg">
                                      {st.deadline ? formatVnDateTime(st.deadline) : 'Chưa có hạn chót'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingStepDeadline({
                                          stepId: stepInstanceId,
                                          deadline: st.deadline
                                            ? toVnDateTimeLocalInput(st.deadline)
                                            : toVnDateTimeLocalInput(Date.now() + 24 * 3600 * 1000),
                                        })
                                      }
                                      className="px-2.5 py-1 text-[11px] font-semibold border border-slate-300 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
                                    >
                                      Đổi hạn
                                    </button>
                                  </div>
                                )}

                                {/* Xóa bước */}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStep(stepInstanceId)}
                                  disabled={!stepInstanceId}
                                  className="px-2 py-1 text-[11px] font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer disabled:opacity-50"
                                  title="Xóa bước này (Hệ thống sẽ tự động cập nhật lại thời hạn)"
                                >
                                  Xóa
                                </button>
                              </div>
                            </div>

                            {/* Cửa sổ sửa thứ tự thực hiện cho bước này */}
                            {editingStepDeps && editingStepDeps.stepId === stepInstanceId && (
                              <div className="p-3 bg-orange-50/50 border border-orange-200 rounded-xl space-y-2 mt-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-bold text-slate-900">
                                    Cập nhật bước tiên quyết cho: <span className="underline text-orange-700">{editingStepDeps.stepName}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingStepDeps({
                                        ...editingStepDeps,
                                        dependsOnStepIds: [],
                                      })
                                    }
                                    className="px-2 py-0.5 text-[10px] font-bold rounded bg-white hover:bg-orange-50 text-orange-700 border border-orange-200 cursor-pointer"
                                  >
                                    <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-orange-500" /> Bắt đầu ngay (Không chờ bước nào)</span>
                                  </button>
                                </div>

                                <div className="space-y-1">
                                  <span className="text-[10px] text-slate-500 block">
                                    Tích chọn các bước phải hoàn thành trước khi bước này có thể bắt đầu:
                                  </span>
                                  <div className="flex flex-wrap gap-1.5">
                                    {steps
                                      .filter((other) => (other.id || other.stepId) !== stepInstanceId)
                                      .map((other, oIdx) => {
                                        const otherId = other.id || other.stepId || '';
                                        const isChecked = editingStepDeps.dependsOnStepIds.includes(otherId);
                                        return (
                                          <label
                                            key={otherId || oIdx}
                                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                                              isChecked
                                                ? 'bg-orange-100 border-orange-400 text-orange-950 font-bold'
                                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={isChecked}
                                              onChange={() => {
                                                const nextDeps = isChecked
                                                  ? editingStepDeps.dependsOnStepIds.filter((id) => id !== otherId)
                                                  : [...editingStepDeps.dependsOnStepIds, otherId];
                                                setEditingStepDeps({
                                                  ...editingStepDeps,
                                                  dependsOnStepIds: nextDeps,
                                                });
                                              }}
                                              className="rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
                                            />
                                            <span>{other.stepName || `Bước ${oIdx + 1}`}</span>
                                          </label>
                                        );
                                      })}
                                  </div>
                                </div>

                                <div className="flex items-center justify-end gap-2 pt-1 border-t border-orange-200/60">
                                  <button
                                    type="button"
                                    onClick={() => setEditingStepDeps(null)}
                                    className="px-3 py-1 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-[11px] font-bold border border-slate-200 cursor-pointer"
                                  >
                                    Hủy
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveStepDependencies(stepInstanceId, editingStepDeps.dependsOnStepIds)}
                                    className="px-3 py-1 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-[11px] font-bold cursor-pointer shadow-xs"
                                  >
                                    Lưu thứ tự thực hiện
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Bằng chứng đã có của bước */}
                            {st.evidences && st.evidences.length > 0 && (
                              <div className="pt-2 border-t border-slate-200/60">
                                <span className="text-[10px] font-bold text-slate-500  block mb-1.5">
                                  <span className="inline-flex items-center gap-1"><PaperclipIcon className="w-3.5 h-3.5 text-gray-500" /> Bằng chứng nghiệm thu</span> ({st.evidences.length} ảnh):
                                </span>
                                <div className="flex gap-2 flex-wrap">
                                  {st.evidences.map((ev, i) => (
                                    <div
                                      key={ev.evidenceId || i}
                                      className="group relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 bg-white shadow-2xs"
                                    >
                                      <img src={ev.imageUrl} alt="Bằng chứng" className="w-full h-full object-cover" />
                                      {ev.resolutionNote && (
                                        <div className="absolute inset-0 bg-black/70 opacity-0 group-hover:opacity-100 transition-opacity p-1 text-[8px] text-white overflow-hidden leading-tight flex items-center justify-center text-center">
                                          {ev.resolutionNote}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer Hành Động - Sticky Liền Mạch */}
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/90 backdrop-blur flex items-center justify-between flex-shrink-0">
              {modalView === 'dispatch' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setModalView('reject')}
                    className="px-4 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-600 text-[12px] font-bold transition-all cursor-pointer shadow-2xs hover:border-red-300 inline-flex items-center gap-1.5"
                  >
                    <XIcon className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>Từ chối tiếp nhận</span>
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedTicket(null)}
                      className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-bold transition-all cursor-pointer shadow-2xs"
                    >
                      Đóng
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleReviewSubmit}
                      className="h-9 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-[12px] transition-all shadow-sm disabled:opacity-60 cursor-pointer active:scale-95 flex items-center gap-1.5"
                    >
                      <span>{submitting ? 'Đang điều phối...' : 'Phê duyệt & điều phối hồ sơ'}</span>
                    </button>
                  </div>
                </>
              ) : modalView === 'reject' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setModalView('dispatch')}
                    className="h-9 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-semibold transition-all cursor-pointer shadow-2xs"
                  >
                    ← Quay lại điều phối
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleRejectSubmit}
                    className="h-9 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-[12px] transition-all shadow-sm disabled:opacity-60 cursor-pointer active:scale-95"
                  >
                    {submitting ? 'Đang từ chối...' : 'Xác nhận từ chối hồ sơ'}
                  </button>
                </>
              ) : (
                <div className="w-full flex justify-end">
                  <button
                    type="button"
                    onClick={() => setModalView('dispatch')}
                    className="px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[12px] font-bold cursor-pointer shadow-2xs"
                  >
                    Quay lại điều phối
                  </button>
                </div>
              )}
            </div>

          </div>
        </div>
      )}

      {/* Modal phóng to ảnh hiện trường */}
      {zoomImageUrl && (
        <div
          onClick={() => setZoomImageUrl(null)}
          className="fixed inset-0 z-[10000] bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 cursor-zoom-out"
        >
          <div className="relative max-w-5xl max-h-[90vh] flex flex-col items-center">
            <button
              type="button"
              onClick={() => setZoomImageUrl(null)}
              className="absolute -top-10 right-0 text-white hover:text-orange-400 text-sm font-bold flex items-center gap-1.5 cursor-pointer bg-white/10 px-3 py-1.5 rounded-xl border border-white/15"
            >
              <span>✕</span> Đóng ảnh
            </button>
            <img
              src={zoomImageUrl}
              alt="Ảnh hiện trường phóng to"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl border border-white/15 cursor-default"
            />
          </div>
        </div>
      )}
    </div>
  );
}

