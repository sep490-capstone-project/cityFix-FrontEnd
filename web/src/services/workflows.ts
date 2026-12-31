import { APP_CONFIG } from '../config';
import { getAccessToken, ApiError, ApiResponse } from './auth';
import { ManagementLevel, normalizeManagementLevel } from './departments';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

// ==================== TYPES: SUB-STEP (CHECKLIST MẪU) ====================

export interface SubStepItem {
  subStepId: string;
  id?: string;
  stepId: string;
  title: string;
  description?: string;
  orderIndex: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateSubStepPayload {
  stepId: string;
  title: string;
  description?: string;
  orderIndex?: number | null;
}

export interface UpdateSubStepPayload {
  stepId?: string;
  title: string;
  description?: string;
  orderIndex?: number | null;
}

// ==================== TYPES: WORKFLOW (QUY TRÌNH MẪU DAG) ====================

export interface WorkflowSubCategorySummary {
  subCategoryId: string;
  categoryId?: string;
  name: string;
  description?: string;
  defaultLevel?: ManagementLevel;
  priority?: string;
  isActive?: boolean;
}

export interface WorkflowStepItem {
  workflowStepId?: string;
  id?: string;
  stepId: string;
  subCategoryId?: string;
  subCategoryName?: string;
  stepName: string;
  description?: string;
  duration: number;
  orderIndex: number;
  managementLevel?: ManagementLevel;
  defaultLevel?: ManagementLevel;
  requiredSpecialtyId?: string | null;
  requiredSpecialtyName?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
  dependsOnStepIds: string[];
  subSteps: SubStepItem[];
}

export interface WorkflowItem {
  workflowId: string;
  id?: string;
  name: string;
  description?: string;
  isActive: boolean;
  active?: boolean;
  subCategorySignature?: string;
  subcategorySignature?: string;
  subCategoryIds: string[];
  subCategories: WorkflowSubCategorySummary[];
  steps: WorkflowStepItem[];
  stepCount?: number;
  totalDuration?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface SuggestedWorkflowStepItem {
  stepId: string;
  subCategoryId: string;
  subCategoryName?: string;
  stepName: string;
  description?: string;
  duration: number;
  defaultLevel?: ManagementLevel;
  managementLevel?: ManagementLevel;
  requiredSpecialtyId?: string | null;
  requiredSpecialtyName?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
  potentialDuplicate: boolean;
  subSteps: SubStepItem[];
}

export interface SuggestWorkflowStepsResponse {
  subCategorySignature: string;
  existingActiveWorkflowId: string | null;
  existingActiveWorkflowName?: string | null;
  suggestedSteps: SuggestedWorkflowStepItem[];
}

export interface WorkflowStepInput {
  stepId: string;
  orderIndex: number;
  managementLevel?: ManagementLevel | null;
  dependsOnStepIds: string[];
}

export interface SaveWorkflowPayload {
  name: string;
  description?: string;
  isActive: boolean;
  subCategoryIds: string[];
  steps: WorkflowStepInput[];
}

// ==================== ERROR MAPPING ====================

const V47_ERROR_MESSAGES: Record<string, string> = {
  WORKFLOW_NAME_EXISTS: 'Tên quy trình đã tồn tại trên hệ thống. Vui lòng chọn tên khác.',
  WORKFLOW_SIGNATURE_EXISTS:
    'Đã có một quy trình đang kích hoạt cho tổ hợp danh mục con này. Hãy tắt quy trình cũ trước hoặc lưu dưới dạng bản nháp.',
  WORKFLOW_STEP_SUBCATEGORY_MISMATCH:
    'Có bước xử lý không thuộc danh sách danh mục con đã chọn trong quy trình.',
  WORKFLOW_DUPLICATE_STEP: 'Không thể chọn trùng cùng một bước xử lý trong quy trình.',
  ANCHOR_STEP_REQUIRED:
    'Quy trình bắt buộc phải có ít nhất 1 bước mở đầu (không phụ thuộc bước nào).',
  STEP_CYCLE_DETECTED:
    'Phát hiện vòng lặp phụ thuộc giữa các bước xử lý (đồ thị DAG không hợp lệ).',
  INVALID_STEP_DEPENDENCY:
    'Phụ thuộc bước không hợp lệ (bước tự phụ thuộc chính mình hoặc trỏ ra ngoài quy trình).',
  STEP_IN_USE_BY_WORKFLOW:
    'Bước xử lý này đang được sử dụng trong một Quy trình mẫu. Hãy gỡ bước khỏi quy trình trước khi đổi danh mục con hoặc xóa.',
  SUBCATEGORY_NOT_FOUND:
    'Không tìm thấy danh mục con hoặc có danh mục con trong quy trình đã bị tắt/xóa nên không thể kích hoạt.',
  SUB_STEP_NOT_FOUND: 'Không tìm thấy mục checklist mẫu này (hoặc đã bị xóa).',
  WORKFLOW_NOT_FOUND: 'Không tìm thấy quy trình mẫu phù hợp.',
};

export function mapWorkflowErrorMessage(errorCode?: string, fallback?: string, status?: number): string {
  const code = String(errorCode || '').trim().toUpperCase();
  if (code && V47_ERROR_MESSAGES[code]) {
    return fallback && fallback.trim().length > 0 && !fallback.includes(code)
      ? fallback
      : V47_ERROR_MESSAGES[code];
  }
  if (status === 403) {
    return fallback || 'Bạn không có quyền thực hiện thao tác này.';
  }
  return fallback || `Yêu cầu thất bại (${status ?? 'Lỗi'})`;
}

// ==================== NORMALIZERS ====================

export function normalizeSubStep(raw: any): SubStepItem {
  const id = String(raw?.subStepId || raw?.id || '');
  return {
    ...raw,
    subStepId: id,
    id,
    stepId: String(raw?.stepId || ''),
    title: String(raw?.title || '').trim(),
    description: raw?.description ?? '',
    orderIndex: Number(raw?.orderIndex ?? 1),
    createdAt: raw?.createdAt,
    updatedAt: raw?.updatedAt,
  };
}

function normalizeWorkflowStep(raw: any, idx: number): WorkflowStepItem {
  const stepId = String(raw?.stepId || raw?.step?.stepId || raw?.id || '');
  const rawLevel = raw?.managementLevel || raw?.defaultLevel || raw?.step?.defaultLevel;
  const subSteps = Array.isArray(raw?.subSteps)
    ? raw.subSteps.map(normalizeSubStep).sort((a: SubStepItem, b: SubStepItem) => a.orderIndex - b.orderIndex)
    : [];
  const dependsOnStepIds = Array.isArray(raw?.dependsOnStepIds)
    ? raw.dependsOnStepIds
        .map((d: any) => (typeof d === 'string' ? d.trim() : String(d?.stepId || d?.id || '').trim()))
        .filter(Boolean)
    : [];

  return {
    ...raw,
    workflowStepId: raw?.workflowStepId || raw?.id,
    id: raw?.workflowStepId || raw?.id || stepId,
    stepId,
    subCategoryId: raw?.subCategoryId || raw?.step?.subCategoryId || '',
    subCategoryName: raw?.subCategoryName || raw?.step?.subCategoryName || '',
    stepName: String(raw?.stepName || raw?.step?.stepName || raw?.name || `Bước ${idx + 1}`).trim(),
    description: raw?.description ?? raw?.step?.description ?? '',
    duration: Number(raw?.duration ?? raw?.step?.duration ?? 0),
    orderIndex: Number(raw?.orderIndex ?? idx + 1),
    managementLevel: rawLevel ? normalizeManagementLevel(rawLevel) : undefined,
    defaultLevel: raw?.defaultLevel ? normalizeManagementLevel(raw.defaultLevel) : undefined,
    requiredSpecialtyId: raw?.requiredSpecialtyId ?? null,
    requiredSpecialtyName: raw?.requiredSpecialtyName ?? null,
    isPDF: Boolean(raw?.isPDF ?? raw?.step?.isPDF),
    isImage: Boolean(raw?.isImage ?? raw?.step?.isImage),
    dependsOnStepIds,
    subSteps,
  };
}

function normalizeWorkflow(raw: any): WorkflowItem {
  const id = String(raw?.workflowId || raw?.id || '');
  const isAct =
    typeof raw?.isActive === 'boolean'
      ? raw.isActive
      : typeof raw?.active === 'boolean'
      ? raw.active
      : true;

  const subCategories: WorkflowSubCategorySummary[] = Array.isArray(raw?.subCategories)
    ? raw.subCategories.map((sc: any) => ({
        subCategoryId: String(sc?.subCategoryId || sc?.id || ''),
        categoryId: sc?.categoryId,
        name: String(sc?.name || sc?.subCategoryName || '').trim(),
        description: sc?.description,
        defaultLevel: sc?.defaultLevel ? normalizeManagementLevel(sc.defaultLevel) : undefined,
        priority: sc?.priority,
        isActive: sc?.isActive ?? sc?.active ?? true,
      }))
    : [];

  const subCategoryIds: string[] = Array.isArray(raw?.subCategoryIds)
    ? raw.subCategoryIds.map((x: any) => String(x || '').trim()).filter(Boolean)
    : subCategories.map((sc) => sc.subCategoryId).filter(Boolean);

  const steps: WorkflowStepItem[] = Array.isArray(raw?.steps)
    ? raw.steps
        .map((st: any, i: number) => normalizeWorkflowStep(st, i))
        .sort((a: WorkflowStepItem, b: WorkflowStepItem) => a.orderIndex - b.orderIndex)
    : [];

  const totalDuration =
    raw?.totalDuration != null
      ? Number(raw.totalDuration)
      : steps.reduce((sum, s) => sum + (Number(s.duration) || 0), 0);

  return {
    ...raw,
    workflowId: id,
    id,
    name: String(raw?.name || '').trim(),
    description: raw?.description ?? '',
    isActive: isAct,
    active: isAct,
    subCategorySignature: raw?.subCategorySignature || raw?.subcategorySignature || '',
    subcategorySignature: raw?.subcategorySignature || raw?.subCategorySignature || '',
    subCategoryIds,
    subCategories,
    steps,
    stepCount: raw?.stepCount != null ? Number(raw.stepCount) : steps.length,
    totalDuration,
    createdAt: raw?.createdAt,
    updatedAt: raw?.updatedAt,
  };
}

// ==================== HTTP HELPER ====================

async function workflowRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const url = `${BASE_URL}${path}`;
  const token = getAccessToken();

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng.');
  }

  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  const errorCode = (payload as any)?.errorCode || '';
  const message = mapWorkflowErrorMessage(errorCode, payload?.message, response.status);

  if (!response.ok || (payload && payload.success === false)) {
    throw new ApiError(message, response.status, payload);
  }

  return payload || { success: true };
}

// ==================== CLIENT DAG VALIDATOR ====================

export interface DagValidationResult {
  valid: boolean;
  errorCode?:
    | 'EMPTY_STEPS'
    | 'WORKFLOW_DUPLICATE_STEP'
    | 'ANCHOR_STEP_REQUIRED'
    | 'INVALID_STEP_DEPENDENCY'
    | 'STEP_CYCLE_DETECTED';
  message?: string;
}

export function validateWorkflowDag(steps: Array<{ stepId: string; dependsOnStepIds: string[] }>): DagValidationResult {
  if (!Array.isArray(steps) || steps.length === 0) {
    return { valid: false, errorCode: 'EMPTY_STEPS', message: 'Quy trình phải có ít nhất 1 bước xử lý.' };
  }

  const stepIds = new Set<string>();
  for (const st of steps) {
    const id = (st.stepId || '').trim();
    if (!id) {
      return { valid: false, errorCode: 'INVALID_STEP_DEPENDENCY', message: 'Có bước xử lý thiếu mã bước.' };
    }
    if (stepIds.has(id)) {
      return {
        valid: false,
        errorCode: 'WORKFLOW_DUPLICATE_STEP',
        message: V47_ERROR_MESSAGES.WORKFLOW_DUPLICATE_STEP,
      };
    }
    stepIds.add(id);
  }

  let anchorCount = 0;
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  stepIds.forEach((id) => {
    inDegree.set(id, 0);
    adjacency.set(id, []);
  });

  for (const st of steps) {
    const id = st.stepId.trim();
    const deps = Array.from(new Set((st.dependsOnStepIds || []).map((d) => (d || '').trim()).filter(Boolean)));
    if (deps.length === 0) {
      anchorCount++;
    }
    for (const dep of deps) {
      if (dep === id || !stepIds.has(dep)) {
        return {
          valid: false,
          errorCode: 'INVALID_STEP_DEPENDENCY',
          message: V47_ERROR_MESSAGES.INVALID_STEP_DEPENDENCY,
        };
      }
      adjacency.get(dep)!.push(id);
      inDegree.set(id, (inDegree.get(id) || 0) + 1);
    }
  }

  if (anchorCount === 0) {
    return {
      valid: false,
      errorCode: 'ANCHOR_STEP_REQUIRED',
      message: V47_ERROR_MESSAGES.ANCHOR_STEP_REQUIRED,
    };
  }

  // Kahn's topological sort for cycle detection
  const queue: string[] = [];
  inDegree.forEach((deg, id) => {
    if (deg === 0) queue.push(id);
  });

  let visited = 0;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    visited++;
    for (const nxt of adjacency.get(cur) || []) {
      const nextDeg = (inDegree.get(nxt) || 0) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  if (visited < stepIds.size) {
    return {
      valid: false,
      errorCode: 'STEP_CYCLE_DETECTED',
      message: V47_ERROR_MESSAGES.STEP_CYCLE_DETECTED,
    };
  }

  return { valid: true };
}

// ==================== SUB-STEP APIs (1–6) ====================

/** 6. GET /api/v1/admin/sub-steps/step/{stepId} (ADMIN, MANAGER, STAFF) */
export async function getSubStepsByStep(stepId: string): Promise<SubStepItem[]> {
  const cleanId = (stepId || '').trim();
  if (!cleanId) return [];
  const res = await workflowRequest<any>(
    `/api/v1/admin/sub-steps/step/${encodeURIComponent(cleanId)}`,
    { method: 'GET' }
  );
  const raw = res.data;
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.content) ? raw.content : [];
  return list.map(normalizeSubStep).sort((a: SubStepItem, b: SubStepItem) => a.orderIndex - b.orderIndex);
}

/** 5. GET /api/v1/admin/sub-steps/{id} (ADMIN, MANAGER, STAFF) */
export async function getSubStepById(id: string): Promise<SubStepItem> {
  const res = await workflowRequest<any>(`/api/v1/admin/sub-steps/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
  return normalizeSubStep(res.data);
}

/** 1. POST /api/v1/admin/sub-steps (ADMIN) */
export async function createSubStep(payload: CreateSubStepPayload): Promise<SubStepItem> {
  const body: Record<string, any> = {
    stepId: payload.stepId.trim(),
    title: payload.title.trim(),
    description: payload.description?.trim() ?? '',
  };
  if (payload.orderIndex != null) {
    body.orderIndex = payload.orderIndex;
  }
  const res = await workflowRequest<any>('/api/v1/admin/sub-steps', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return normalizeSubStep(res.data);
}

/** 2. PUT /api/v1/admin/sub-steps/{id} (ADMIN) */
export async function updateSubStep(id: string, payload: UpdateSubStepPayload): Promise<SubStepItem> {
  const body: Record<string, any> = {
    title: payload.title.trim(),
    description: payload.description?.trim() ?? '',
  };
  if (payload.stepId) {
    body.stepId = payload.stepId.trim();
  }
  if (payload.orderIndex !== undefined) {
    body.orderIndex = payload.orderIndex;
  }
  const res = await workflowRequest<any>(`/api/v1/admin/sub-steps/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return normalizeSubStep(res.data);
}

/** 3. PUT /api/v1/admin/sub-steps/step/{stepId}/reorder (ADMIN) */
export async function reorderSubSteps(
  stepId: string,
  orderedSubStepIds: string[]
): Promise<SubStepItem[]> {
  const res = await workflowRequest<any>(
    `/api/v1/admin/sub-steps/step/${encodeURIComponent(stepId)}/reorder`,
    {
      method: 'PUT',
      body: JSON.stringify({ orderedSubStepIds }),
    }
  );
  const raw = res.data;
  const list = Array.isArray(raw) ? raw : [];
  return list.map(normalizeSubStep).sort((a: SubStepItem, b: SubStepItem) => a.orderIndex - b.orderIndex);
}

/** 4. DELETE /api/v1/admin/sub-steps/{id} (ADMIN) */
export async function deleteSubStep(id: string): Promise<void> {
  await workflowRequest<void>(`/api/v1/admin/sub-steps/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ==================== WORKFLOW APIs (7–14) ====================

/** 11. GET /api/v1/admin/workflows (ADMIN, MANAGER) */
export async function getWorkflows(params?: {
  activeOnly?: boolean;
  search?: string;
}): Promise<WorkflowItem[]> {
  const qs = new URLSearchParams();
  if (params?.activeOnly === true) {
    qs.append('activeOnly', 'true');
  }
  if (params?.search && params.search.trim()) {
    qs.append('search', params.search.trim());
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await workflowRequest<any>(`/api/v1/admin/workflows${suffix}`, {
    method: 'GET',
  });
  const raw = res.data;
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.content) ? raw.content : [];
  return list.map(normalizeWorkflow);
}

/** 12. GET /api/v1/admin/workflows/{id} (ADMIN, MANAGER) */
export async function getWorkflowById(id: string): Promise<WorkflowItem> {
  const res = await workflowRequest<any>(`/api/v1/admin/workflows/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
  return normalizeWorkflow(res.data);
}

/** 13. GET /api/v1/admin/workflows/match?subCategoryIds=... (ADMIN, MANAGER) */
export async function matchWorkflow(subCategoryIds: string[]): Promise<WorkflowItem | null> {
  const cleanIds = Array.from(
    new Set((subCategoryIds || []).map((id) => (id || '').trim()).filter(Boolean))
  );
  if (cleanIds.length === 0) return null;

  const qs = new URLSearchParams();
  cleanIds.forEach((id) => qs.append('subCategoryIds', id));

  try {
    const res = await workflowRequest<any>(`/api/v1/admin/workflows/match?${qs.toString()}`, {
      method: 'GET',
    });
    return res.data ? normalizeWorkflow(res.data) : null;
  } catch (err: any) {
    if (err instanceof ApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

/** 14. GET /api/v1/admin/workflows/suggest-steps?subCategoryIds=... (ADMIN) */
export async function suggestWorkflowSteps(
  subCategoryIds: string[]
): Promise<SuggestWorkflowStepsResponse> {
  const cleanIds = Array.from(
    new Set((subCategoryIds || []).map((id) => (id || '').trim()).filter(Boolean))
  );
  if (cleanIds.length === 0) {
    return {
      subCategorySignature: '',
      existingActiveWorkflowId: null,
      suggestedSteps: [],
    };
  }

  const qs = new URLSearchParams();
  cleanIds.forEach((id) => qs.append('subCategoryIds', id));

  const res = await workflowRequest<any>(
    `/api/v1/admin/workflows/suggest-steps?${qs.toString()}`,
    { method: 'GET' }
  );
  const raw = res.data || {};
  const suggestedSteps: SuggestedWorkflowStepItem[] = Array.isArray(raw.suggestedSteps)
    ? raw.suggestedSteps.map((s: any) => ({
        stepId: String(s?.stepId || s?.id || ''),
        subCategoryId: String(s?.subCategoryId || ''),
        subCategoryName: s?.subCategoryName || '',
        stepName: String(s?.stepName || '').trim(),
        description: s?.description ?? '',
        duration: Number(s?.duration ?? 0),
        defaultLevel: s?.defaultLevel ? normalizeManagementLevel(s.defaultLevel) : undefined,
        managementLevel: s?.managementLevel
          ? normalizeManagementLevel(s.managementLevel)
          : s?.defaultLevel
          ? normalizeManagementLevel(s.defaultLevel)
          : undefined,
        requiredSpecialtyId: s?.requiredSpecialtyId ?? null,
        requiredSpecialtyName: s?.requiredSpecialtyName ?? null,
        isPDF: Boolean(s?.isPDF),
        isImage: Boolean(s?.isImage),
        potentialDuplicate: Boolean(s?.potentialDuplicate),
        subSteps: Array.isArray(s?.subSteps)
          ? s.subSteps
              .map(normalizeSubStep)
              .sort((a: SubStepItem, b: SubStepItem) => a.orderIndex - b.orderIndex)
          : [],
      }))
    : [];

  return {
    subCategorySignature: String(raw.subCategorySignature || raw.subcategorySignature || ''),
    existingActiveWorkflowId: raw.existingActiveWorkflowId || null,
    existingActiveWorkflowName: raw.existingActiveWorkflowName || null,
    suggestedSteps,
  };
}

/** 7. POST /api/v1/admin/workflows (ADMIN) */
export async function createWorkflow(payload: SaveWorkflowPayload): Promise<WorkflowItem> {
  const body = {
    name: payload.name.trim(),
    description: payload.description?.trim() ?? '',
    isActive: payload.isActive,
    subCategoryIds: Array.from(new Set(payload.subCategoryIds.map((x) => x.trim()).filter(Boolean))),
    steps: payload.steps.map((st, idx) => ({
      stepId: st.stepId.trim(),
      orderIndex: st.orderIndex || idx + 1,
      ...(st.managementLevel ? { managementLevel: st.managementLevel } : {}),
      dependsOnStepIds: Array.from(
        new Set((st.dependsOnStepIds || []).map((d) => d.trim()).filter(Boolean))
      ),
    })),
  };

  const res = await workflowRequest<any>('/api/v1/admin/workflows', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return normalizeWorkflow(res.data);
}

/** 8. PUT /api/v1/admin/workflows/{id} (ADMIN) */
export async function updateWorkflow(
  id: string,
  payload: SaveWorkflowPayload
): Promise<WorkflowItem> {
  const body = {
    name: payload.name.trim(),
    description: payload.description?.trim() ?? '',
    isActive: payload.isActive,
    subCategoryIds: Array.from(new Set(payload.subCategoryIds.map((x) => x.trim()).filter(Boolean))),
    steps: payload.steps.map((st, idx) => ({
      stepId: st.stepId.trim(),
      orderIndex: st.orderIndex || idx + 1,
      ...(st.managementLevel ? { managementLevel: st.managementLevel } : {}),
      dependsOnStepIds: Array.from(
        new Set((st.dependsOnStepIds || []).map((d) => d.trim()).filter(Boolean))
      ),
    })),
  };

  const res = await workflowRequest<any>(`/api/v1/admin/workflows/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  return normalizeWorkflow(res.data);
}

/** 9. PATCH /api/v1/admin/workflows/{id}/status (ADMIN) */
export async function updateWorkflowStatus(id: string, isActive: boolean): Promise<WorkflowItem> {
  const res = await workflowRequest<any>(
    `/api/v1/admin/workflows/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }
  );
  return normalizeWorkflow(res.data);
}

/** 10. DELETE /api/v1/admin/workflows/{id} (ADMIN) */
export async function deleteWorkflow(id: string): Promise<void> {
  await workflowRequest<void>(`/api/v1/admin/workflows/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
