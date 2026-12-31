import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { TableProps } from 'antd';
import {
  PlusOutlined,
  ReloadOutlined,
  EditOutlined,
  DeleteOutlined,
  EyeOutlined,
  SearchOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  WarningOutlined,
  FilePdfOutlined,
  PictureOutlined,
} from '@ant-design/icons';
import PageHeader, { PAGE_CONTAINER, SECTION_TITLE } from '../components/PageHeader';
import { DeptLevelBadge } from '../components/StatusBadges';
import WorkflowDagGraph from '../components/WorkflowDagGraph';
import { formatVnTime } from '../utils/datetime';
import {
  getAllSubCategories,
  getWorkflows,
  getWorkflowById,
  suggestWorkflowSteps,
  createWorkflow,
  updateWorkflow,
  updateWorkflowStatus,
  deleteWorkflow,
  validateWorkflowDag,
  matchesSearch,
  type AdminSubCategory,
  type ManagementLevel,
  type WorkflowItem,
  type SuggestedWorkflowStepItem,
  type SubStepItem,
} from '../services';

const { Text } = Typography;

const MAX_SUBCATEGORIES = 27;

interface DraftWorkflowStep {
  stepId: string;
  subCategoryId: string;
  subCategoryName: string;
  stepName: string;
  description: string;
  duration: number;
  defaultLevel?: ManagementLevel;
  managementLevel?: ManagementLevel | null; // null/undefined = inherit defaultLevel
  requiredSpecialtyName?: string | null;
  isPDF?: boolean;
  isImage?: boolean;
  dependsOnStepIds: string[];
  subSteps: SubStepItem[];
}

export default function AdminWorkflows() {
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [subCategories, setSubCategories] = useState<AdminSubCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DRAFT'>('ALL');
  const [searchText, setSearchText] = useState('');

  // View detail modal
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [viewingWorkflow, setViewingWorkflow] = useState<WorkflowItem | null>(null);
  const [loadingViewDetail, setLoadingViewDetail] = useState(false);

  // Create / Edit modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingWorkflowId, setEditingWorkflowId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingEditorDetail, setLoadingEditorDetail] = useState(false);

  // Editor form state
  const [wfName, setWfName] = useState('');
  const [wfDesc, setWfDesc] = useState('');
  const [wfIsActive, setWfIsActive] = useState(true);
  const [selectedSubCatIds, setSelectedSubCatIds] = useState<string[]>([]);
  const [suggestedSteps, setSuggestedSteps] = useState<SuggestedWorkflowStepItem[]>([]);
  const [existingActiveWfId, setExistingActiveWfId] = useState<string | null>(null);
  const [loadingSuggest, setLoadingSuggest] = useState(false);
  const [draftSteps, setDraftSteps] = useState<DraftWorkflowStep[]>([]);

  const loadSubCategories = useCallback(async () => {
    try {
      const list = await getAllSubCategories();
      setSubCategories(Array.isArray(list) ? list : []);
    } catch {
      setSubCategories([]);
    }
  }, []);

  const loadWorkflows = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getWorkflows({
        activeOnly: statusFilter === 'ACTIVE' ? true : undefined,
      });
      setWorkflows(list);
    } catch (err: any) {
      message.error(err?.message || 'Không thể tải danh sách quy trình mẫu.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadSubCategories();
  }, [loadSubCategories]);

  useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows]);

  const subCatNameMap = useMemo(() => {
    const m = new Map<string, string>();
    subCategories.forEach((sc) => {
      if (sc.subCategoryId) m.set(sc.subCategoryId, sc.name);
    });
    return m;
  }, [subCategories]);

  const filteredWorkflows = useMemo(() => {
    const q = searchText.trim();
    return workflows.filter((wf) => {
      if (statusFilter === 'ACTIVE' && !wf.isActive) return false;
      if (statusFilter === 'DRAFT' && wf.isActive) return false;
      if (!q) return true;
      const subNames = wf.subCategories.map((sc) => sc.name).join(' ');
      return (
        matchesSearch(wf.name, q) ||
        matchesSearch(wf.description, q) ||
        matchesSearch(subNames, q) ||
        matchesSearch(wf.workflowId, q)
      );
    });
  }, [workflows, statusFilter, searchText]);

  const stats = useMemo(() => {
    const total = workflows.length;
    const active = workflows.filter((w) => w.isActive).length;
    const draft = total - active;
    const multi = workflows.filter(
      (w) => (w.subCategoryIds?.length || w.subCategories?.length || 0) > 1,
    ).length;
    return { total, active, draft, multi };
  }, [workflows]);

  // ==================== SUGGEST STEPS WHEN SUBCATEGORIES CHANGE ====================

  const fetchSuggestions = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setSuggestedSteps([]);
      setExistingActiveWfId(null);
      return;
    }
    setLoadingSuggest(true);
    try {
      const res = await suggestWorkflowSteps(ids);
      setSuggestedSteps(res.suggestedSteps);
      setExistingActiveWfId(res.existingActiveWorkflowId);
    } catch (err: any) {
      message.error(err?.message || 'Không thể tải danh sách bước gợi ý.');
      setSuggestedSteps([]);
      setExistingActiveWfId(null);
    } finally {
      setLoadingSuggest(false);
    }
  }, []);

  const handleSubCategoriesChange = (nextIds: string[]) => {
    if (nextIds.length > MAX_SUBCATEGORIES) {
      message.warning(`Mỗi quy trình chỉ hỗ trợ tối đa ${MAX_SUBCATEGORIES} danh mục con.`);
      return;
    }
    setSelectedSubCatIds(nextIds);

    // Gỡ các bước đã chọn nếu subCategoryId của nó không còn nằm trong nextIds
    setDraftSteps((prev) => {
      const kept = prev.filter((st) => nextIds.includes(st.subCategoryId));
      const keptIds = new Set(kept.map((st) => st.stepId));
      return kept.map((st) => ({
        ...st,
        dependsOnStepIds: st.dependsOnStepIds.filter((d) => keptIds.has(d)),
      }));
    });

    void fetchSuggestions(nextIds);
  };

  // ==================== OPEN MODALS ====================

  const openCreateModal = () => {
    setEditingWorkflowId(null);
    setWfName('');
    setWfDesc('');
    setWfIsActive(true);
    setSelectedSubCatIds([]);
    setSuggestedSteps([]);
    setExistingActiveWfId(null);
    setDraftSteps([]);
    setEditorOpen(true);
  };

  const openEditModal = async (wf: WorkflowItem) => {
    setEditingWorkflowId(wf.workflowId);
    setEditorOpen(true);
    setLoadingEditorDetail(true);
    try {
      const detail = await getWorkflowById(wf.workflowId);
      setWfName(detail.name || '');
      setWfDesc(detail.description || '');
      setWfIsActive(detail.isActive);
      const ids =
        detail.subCategoryIds.length > 0
          ? detail.subCategoryIds
          : detail.subCategories.map((sc) => sc.subCategoryId).filter(Boolean);
      setSelectedSubCatIds(ids);

      const initialDrafts: DraftWorkflowStep[] = detail.steps.map((st) => ({
        stepId: st.stepId,
        subCategoryId: st.subCategoryId || '',
        subCategoryName:
          st.subCategoryName || subCatNameMap.get(st.subCategoryId || '') || '',
        stepName: st.stepName,
        description: st.description || '',
        duration: st.duration,
        defaultLevel: st.defaultLevel,
        managementLevel: st.managementLevel ?? null,
        requiredSpecialtyName: st.requiredSpecialtyName,
        isPDF: Boolean(st.isPDF),
        isImage: Boolean(st.isImage),
        dependsOnStepIds: [...st.dependsOnStepIds],
        subSteps: st.subSteps || [],
      }));
      setDraftSteps(initialDrafts);
      await fetchSuggestions(ids);
    } catch (err: any) {
      message.error(err?.message || 'Không thể tải chi tiết quy trình mẫu.');
      setEditorOpen(false);
    } finally {
      setLoadingEditorDetail(false);
    }
  };

  const openViewModal = async (wf: WorkflowItem) => {
    setViewModalOpen(true);
    setViewingWorkflow(wf);
    setLoadingViewDetail(true);
    try {
      const detail = await getWorkflowById(wf.workflowId);
      setViewingWorkflow(detail);
    } catch (err: any) {
      message.error(err?.message || 'Không thể tải chi tiết quy trình mẫu.');
    } finally {
      setLoadingViewDetail(false);
    }
  };

  // ==================== DRAFT STEP MANIPULATION ====================

  const toggleSuggestedStep = (s: SuggestedWorkflowStepItem) => {
    setDraftSteps((prev) => {
      const exists = prev.some((d) => d.stepId === s.stepId);
      if (exists) {
        const remaining = prev.filter((d) => d.stepId !== s.stepId);
        return remaining.map((d) => ({
          ...d,
          dependsOnStepIds: d.dependsOnStepIds.filter((dep) => dep !== s.stepId),
        }));
      }
      return [
        ...prev,
        {
          stepId: s.stepId,
          subCategoryId: s.subCategoryId,
          subCategoryName:
            s.subCategoryName || subCatNameMap.get(s.subCategoryId) || '',
          stepName: s.stepName,
          description: s.description || '',
          duration: s.duration,
          defaultLevel: s.defaultLevel,
          managementLevel: null, // Mặc định kế thừa defaultLevel
          requiredSpecialtyName: s.requiredSpecialtyName,
          isPDF: Boolean(s.isPDF),
          isImage: Boolean(s.isImage),
          dependsOnStepIds: [],
          subSteps: s.subSteps || [],
        },
      ];
    });
  };

  const addAllUniqueSuggestedSteps = (autoChain = false) => {
    const existingIds = new Set(draftSteps.map((d) => d.stepId));
    const seenNormalizedTitles = new Set(
      draftSteps.map((d) => d.stepName.trim().toLowerCase().replace(/\s+/g, ' ')),
    );
    const toAdd: DraftWorkflowStep[] = [];
    suggestedSteps.forEach((s) => {
      if (existingIds.has(s.stepId)) return;
      const norm = s.stepName.trim().toLowerCase().replace(/\s+/g, ' ');
      if (s.potentialDuplicate && seenNormalizedTitles.has(norm)) return;
      seenNormalizedTitles.add(norm);
      toAdd.push({
        stepId: s.stepId,
        subCategoryId: s.subCategoryId,
        subCategoryName: s.subCategoryName || subCatNameMap.get(s.subCategoryId) || '',
        stepName: s.stepName,
        description: s.description || '',
        duration: s.duration,
        defaultLevel: s.defaultLevel,
        managementLevel: null,
        requiredSpecialtyName: s.requiredSpecialtyName,
        isPDF: Boolean(s.isPDF),
        isImage: Boolean(s.isImage),
        dependsOnStepIds: [],
        subSteps: s.subSteps || [],
      });
    });
    if (toAdd.length === 0) {
      if (autoChain && draftSteps.length > 1) {
        applySequentialChain();
        return;
      }
      message.info('Các bước gợi ý đều đã được thêm vào quy trình.');
      return;
    }
    setDraftSteps((prev) => {
      const combined = [...prev, ...toAdd];
      if (!autoChain) return combined;
      return combined.map((st, idx) => ({
        ...st,
        dependsOnStepIds: idx === 0 ? [] : [combined[idx - 1].stepId],
      }));
    });
  };

  const applySequentialChain = () => {
    setDraftSteps((prev) =>
      prev.map((st, idx) => ({
        ...st,
        dependsOnStepIds: idx === 0 ? [] : [prev[idx - 1].stepId],
      })),
    );
    message.success('Đã nối tuần tự các bước theo thứ tự 1 → 2 → 3...');
  };

  const applyAllParallel = () => {
    setDraftSteps((prev) =>
      prev.map((st) => ({
        ...st,
        dependsOnStepIds: [],
      })),
    );
    message.success('Đã đặt tất cả các bước chạy song song (bắt đầu ngay).');
  };

  const moveDraftStep = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draftSteps.length) return;
    setDraftSteps((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeDraftStep = (stepId: string) => {
    setDraftSteps((prev) =>
      prev
        .filter((d) => d.stepId !== stepId)
        .map((d) => ({
          ...d,
          dependsOnStepIds: d.dependsOnStepIds.filter((dep) => dep !== stepId),
        })),
    );
  };

  const updateDraftStepDeps = (stepId: string, dependsOnStepIds: string[]) => {
    setDraftSteps((prev) =>
      prev.map((d) => (d.stepId === stepId ? { ...d, dependsOnStepIds } : d)),
    );
  };

  const updateDraftStepLevel = (stepId: string, level: ManagementLevel | 'INHERIT') => {
    setDraftSteps((prev) =>
      prev.map((d) =>
        d.stepId === stepId
          ? { ...d, managementLevel: level === 'INHERIT' ? null : level }
          : d,
      ),
    );
  };

  const dagValidation = useMemo(() => {
    if (draftSteps.length === 0) return { valid: true };
    return validateWorkflowDag(draftSteps);
  }, [draftSteps]);

  // ==================== SAVE / STATUS / DELETE ====================

  const handleSaveWorkflow = async () => {
    if (!wfName.trim()) {
      message.error('Vui lòng nhập tên quy trình mẫu.');
      return;
    }
    if (selectedSubCatIds.length === 0) {
      message.error('Vui lòng chọn ít nhất 1 danh mục con.');
      return;
    }
    if (selectedSubCatIds.length > MAX_SUBCATEGORIES) {
      message.error(`Tối đa ${MAX_SUBCATEGORIES} danh mục con cho một quy trình.`);
      return;
    }
    if (draftSteps.length === 0) {
      message.error('Vui lòng chọn ít nhất 1 bước xử lý vào quy trình.');
      return;
    }
    const dagCheck = validateWorkflowDag(draftSteps);
    if (!dagCheck.valid) {
      message.error(dagCheck.message || 'Đồ thị phụ thuộc DAG chưa hợp lệ.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: wfName.trim(),
        description: wfDesc.trim(),
        isActive: wfIsActive,
        subCategoryIds: selectedSubCatIds,
        steps: draftSteps.map((st, idx) => ({
          stepId: st.stepId,
          orderIndex: idx + 1,
          managementLevel: st.managementLevel || undefined,
          dependsOnStepIds: st.dependsOnStepIds,
        })),
      };

      if (editingWorkflowId) {
        await updateWorkflow(editingWorkflowId, payload);
        message.success('Cập nhật quy trình mẫu thành công.');
      } else {
        await createWorkflow(payload);
        message.success(
          wfIsActive
            ? 'Tạo và kích hoạt quy trình mẫu thành công.'
            : 'Đã lưu bản nháp quy trình mẫu.',
        );
      }

      setEditorOpen(false);
      await loadWorkflows();
    } catch (err: any) {
      message.error(err?.message || 'Không thể lưu quy trình mẫu.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (wf: WorkflowItem, nextActive: boolean) => {
    setTogglingId(wf.workflowId);
    try {
      await updateWorkflowStatus(wf.workflowId, nextActive);
      message.success(
        nextActive
          ? `Đã kích hoạt quy trình "${wf.name}".`
          : `Đã tạm tắt quy trình "${wf.name}" (chuyển về bản nháp).`,
      );
      await loadWorkflows();
    } catch (err: any) {
      message.error(err?.message || 'Không thể thay đổi trạng thái quy trình.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteWorkflow = async (wf: WorkflowItem) => {
    try {
      await deleteWorkflow(wf.workflowId);
      message.success(`Đã xóa quy trình "${wf.name}".`);
      await loadWorkflows();
    } catch (err: any) {
      message.error(err?.message || 'Không thể xóa quy trình mẫu.');
    }
  };

  // ==================== OPTIONS & COLUMNS ====================

  const subCategoryOptions = useMemo(() => {
    const activeOnes = subCategories.filter(
      (sc) => (sc.isActive ?? sc.active) !== false || selectedSubCatIds.includes(sc.subCategoryId),
    );
    return activeOnes.map((sc) => ({
      value: sc.subCategoryId,
      label:
        (sc.isActive ?? sc.active) === false ? `${sc.name} (đã tắt)` : sc.name,
    }));
  }, [subCategories, selectedSubCatIds]);

  const columns: TableProps<WorkflowItem>['columns'] = [
    {
      title: 'Tên quy trình mẫu',
      dataIndex: 'name',
      key: 'name',
      width: 260,
      render: (_val, record) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Text strong>{record.name}</Text>
            {(record.subCategoryIds?.length || record.subCategories?.length || 0) > 1 && (
              <Tag color="orange" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                Đa sự cố ({record.subCategoryIds?.length || record.subCategories?.length})
              </Tag>
            )}
          </div>
          {record.description && (
            <p className="text-[11.5px] text-slate-500 line-clamp-2 mt-0.5 mb-0">
              {record.description}
            </p>
          )}
        </div>
      ),
    },
    {
      title: 'Tổ hợp Danh mục con',
      key: 'subCategories',
      render: (_val, record) => {
        const list =
          record.subCategories.length > 0
            ? record.subCategories.map((sc) => ({ id: sc.subCategoryId, name: sc.name }))
            : record.subCategoryIds.map((id) => ({
                id,
                name: subCatNameMap.get(id) || id.slice(0, 8),
              }));
        return (
          <div className="flex flex-wrap gap-1">
            {list.slice(0, 4).map((sc) => (
              <Tag key={sc.id} color="blue" style={{ marginInlineEnd: 0 }}>
                {sc.name}
              </Tag>
            ))}
            {list.length > 4 && (
              <Tag style={{ marginInlineEnd: 0 }}>+{list.length - 4} khác</Tag>
            )}
          </div>
        );
      },
    },
    {
      title: 'Quy mô & SLA',
      key: 'scale',
      width: 150,
      render: (_val, record) => (
        <div className="space-y-0.5 text-xs">
          <div className="font-semibold text-slate-800">
            {record.stepCount ?? record.steps.length} bước xử lý
          </div>
          <div className="text-[11px] text-orange-600 font-mono-cf font-semibold">
            Tổng: {record.totalDuration ?? 0} giờ
          </div>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'isActive',
      width: 155,
      render: (_val, record) => (
        <Space size={6}>
          <Switch
            size="small"
            checked={record.isActive}
            loading={togglingId === record.workflowId}
            onChange={(checked) => handleToggleStatus(record, checked)}
          />
          <Tag color={record.isActive ? 'green' : 'default'}>
            {record.isActive ? 'Đang áp dụng' : 'Bản nháp'}
          </Tag>
        </Space>
      ),
    },
    {
      title: 'Cập nhật',
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 140,
      render: (val: string) => (
        <span className="font-mono-cf text-[11px] text-slate-500">
          {formatVnTime(val, '—')}
        </span>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 190,
      fixed: 'right',
      render: (_val, record) => (
        <Space size={6}>
          <Button
            size="small"
            icon={<EyeOutlined />}
            onClick={() => openViewModal(record)}
          >
            DAG
          </Button>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => openEditModal(record)}
          >
            Sửa
          </Button>
          <Popconfirm
            title="Xóa quy trình mẫu này?"
            description="Quy trình sẽ bị xóa mềm khỏi danh sách quản trị."
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleDeleteWorkflow(record)}
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const hasConflictWithAnotherActive =
    Boolean(existingActiveWfId) && existingActiveWfId !== editingWorkflowId;

  return (
    <div className={PAGE_CONTAINER}>
      <PageHeader
        title="Quy trình xử lý"
        subtitle="Thiết kế quy trình mẫu (Workflow DAG) cho đơn hoặc đa danh mục con, hỗ trợ phân nhánh song song, cấp quản lý và checklist mẫu"
        actions={
          <Space wrap>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => {
                void loadSubCategories();
                void loadWorkflows();
              }}
            >
              Làm mới
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={openCreateModal}
            >
              Tạo quy trình mẫu
            </Button>
          </Space>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Tổng quy trình mẫu', val: stats.total, tone: 'text-slate-900' },
          { label: 'Đang kích hoạt áp dụng', val: stats.active, tone: 'text-emerald-600' },
          { label: 'Bản nháp / Tạm tắt', val: stats.draft, tone: 'text-slate-500' },
          { label: 'Quy trình đa sự cố', val: stats.multi, tone: 'text-orange-600' },
        ].map((k) => (
          <div
            key={k.label}
            className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-2xs"
          >
            <p className="text-[11px] font-semibold text-slate-500">{k.label}</p>
            <p className={`text-2xl font-extrabold font-mono-cf mt-1 ${k.tone}`}>
              {k.val}
            </p>
          </div>
        ))}
      </div>

      {/* Main Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
        <Alert
          type="info"
          showIcon
          message="Quy tắc tổ hợp & đồ thị phụ thuộc DAG"
          description="Mỗi tổ hợp danh mục con (tối đa 27 mục, không phụ thuộc thứ tự) chỉ được kích hoạt tối đa 1 Quy trình mẫu tại cùng một thời điểm, nhưng có thể lưu nhiều bản nháp. Mỗi quy trình bắt buộc có ít nhất 1 bước mở đầu và không có vòng lặp."
        />

        <div className="flex flex-wrap items-center gap-3 mt-5">
          <Select
            value={statusFilter}
            onChange={(v) => setStatusFilter(v)}
            style={{ width: 200 }}
            options={[
              { value: 'ALL', label: 'Tất cả trạng thái' },
              { value: 'ACTIVE', label: 'Đang áp dụng' },
              { value: 'DRAFT', label: 'Bản nháp / Tạm tắt' },
            ]}
          />

          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Tìm theo tên quy trình, mô tả, danh mục con..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 340, maxWidth: '100%' }}
          />
        </div>

        <Table<WorkflowItem>
          rowKey="workflowId"
          columns={columns}
          dataSource={filteredWorkflows}
          loading={loading}
          scroll={{ x: 1000 }}
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} quy trình mẫu`,
          }}
          locale={{
            emptyText: 'Chưa có quy trình mẫu nào. Nhấn "Tạo quy trình mẫu" để thiết lập.',
          }}
        />
      </div>

      {/* ==================== MODAL XEM CHI TIẾT & SƠ ĐỒ DAG ==================== */}
      <Modal
        title={
          viewingWorkflow ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span>{viewingWorkflow.name}</span>
              <Tag color={viewingWorkflow.isActive ? 'green' : 'default'}>
                {viewingWorkflow.isActive ? 'Đang áp dụng' : 'Bản nháp'}
              </Tag>
            </div>
          ) : (
            'Chi tiết quy trình mẫu'
          )
        }
        open={viewModalOpen}
        onCancel={() => {
          setViewModalOpen(false);
          setViewingWorkflow(null);
        }}
        footer={[
          <Button
            key="edit"
            onClick={() => {
              if (viewingWorkflow) {
                const target = viewingWorkflow;
                setViewModalOpen(false);
                void openEditModal(target);
              }
            }}
          >
            Chỉnh sửa quy trình
          </Button>,
          <Button
            key="close"
            type="primary"
            onClick={() => {
              setViewModalOpen(false);
              setViewingWorkflow(null);
            }}
          >
            Đóng
          </Button>,
        ]}
        width={920}
      >
        {loadingViewDetail && !viewingWorkflow?.steps?.length ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Đang tải chi tiết quy trình...
          </div>
        ) : viewingWorkflow ? (
          <div className="space-y-4">
            {viewingWorkflow.description && (
              <p className="text-xs text-slate-600 mb-0">{viewingWorkflow.description}</p>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 mr-1">
                Tổ hợp danh mục con:
              </span>
              {viewingWorkflow.subCategories.map((sc) => (
                <Tag key={sc.subCategoryId} color="blue" style={{ marginInlineEnd: 0 }}>
                  {sc.name}
                </Tag>
              ))}
            </div>

            {/* Sơ đồ DAG trực quan */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className={SECTION_TITLE}>Sơ đồ phụ thuộc thực thi (DAG)</h4>
                <span className="text-[11px] font-mono-cf text-slate-500">
                  {viewingWorkflow.steps.length} bước · Tổng {viewingWorkflow.totalDuration ?? 0}h
                </span>
              </div>
              {viewingWorkflow.steps.length > 0 ? (
                <WorkflowDagGraph
                  steps={viewingWorkflow.steps.map((s) => ({
                    id: s.stepId,
                    stepId: s.stepId,
                    stepName: s.stepName,
                    orderIndex: s.orderIndex,
                    dependsOnStepIds: s.dependsOnStepIds,
                    status: s.dependsOnStepIds.length === 0 ? 'ASSIGNED' : 'PENDING',
                  }))}
                />
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có bước nào" />
              )}
            </div>

            {/* Chi tiết từng bước & checklist */}
            <div className="space-y-2.5">
              <h4 className={SECTION_TITLE}>Chi tiết các bước & Checklist mẫu</h4>
              {viewingWorkflow.steps.map((st, idx) => {
                const parentNames = st.dependsOnStepIds
                  .map((pid) => {
                    const pIdx = viewingWorkflow.steps.findIndex((x) => x.stepId === pid);
                    return pIdx >= 0 ? `#${pIdx + 1} ${viewingWorkflow.steps[pIdx].stepName}` : null;
                  })
                  .filter(Boolean);

                return (
                  <div
                    key={st.stepId}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="w-6 h-6 rounded-lg bg-orange-600 text-white font-mono-cf text-xs font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span className="text-[13px] font-bold text-slate-900">{st.stepName}</span>
                        <Tag color="orange" style={{ marginInlineEnd: 0 }}>
                          {st.duration}h
                        </Tag>
                        {st.managementLevel && <DeptLevelBadge level={st.managementLevel} />}
                        {st.requiredSpecialtyName && (
                          <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                            CM: {st.requiredSpecialtyName}
                          </Tag>
                        )}
                        {st.isPDF && (
                          <Tag color="geekblue" icon={<FilePdfOutlined />} style={{ marginInlineEnd: 0 }}>
                            Bắt buộc PDF
                          </Tag>
                        )}
                        {st.isImage && (
                          <Tag color="gold" icon={<PictureOutlined />} style={{ marginInlineEnd: 0 }}>
                            Bắt buộc Ảnh
                          </Tag>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {parentNames.length === 0
                          ? '● Bước mở đầu (chạy ngay)'
                          : `Chờ: ${parentNames.join(', ')}`}
                      </span>
                    </div>

                    {st.subSteps.length > 0 && (
                      <div className="pl-8 pt-1.5 border-t border-slate-100 space-y-1">
                        <p className="text-[11px] font-bold text-slate-500 mb-1">
                          Checklist hướng dẫn ({st.subSteps.length} mục):
                        </p>
                        {st.subSteps.map((sub, sIdx) => (
                          <div key={sub.subStepId} className="text-xs text-slate-700 flex gap-2">
                            <span className="font-mono-cf text-orange-600 font-bold">
                              {sIdx + 1}.
                            </span>
                            <div>
                              <span className="font-semibold">{sub.title}</span>
                              {sub.description ? (
                                <span className="text-slate-500"> — {sub.description}</span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* ==================== MODAL TẠO / SỬA QUY TRÌNH MẪU (BỐ CỤC 2 CỘT TRỰC QUAN) ==================== */}
      <Modal
        title={
          <div>
            <div className="text-[15px] font-bold text-slate-900">
              {editingWorkflowId ? 'Chỉnh sửa Quy trình xử lý' : 'Tạo Quy trình xử lý mới'}
            </div>
            <div className="text-[11.5px] font-normal text-slate-500 mt-0.5">
              Chọn loại sự cố → chọn các bước xử lý → đặt thứ tự làm trước / làm sau (hoặc song song)
            </div>
          </div>
        }
        open={editorOpen}
        onCancel={() => {
          if (saving) return;
          setEditorOpen(false);
        }}
        onOk={handleSaveWorkflow}
        confirmLoading={saving}
        okText={editingWorkflowId ? 'Lưu thay đổi' : 'Lưu quy trình'}
        cancelText="Hủy"
        width={1100}
        destroyOnClose
      >
        {loadingEditorDetail ? (
          <div className="py-12 text-center text-xs text-slate-400">
            Đang tải dữ liệu quy trình...
          </div>
        ) : (
          <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1 pt-1">
            {/* BƯỚC 1: THÔNG TIN CƠ BẢN & CHỌN LOẠI SỰ CỐ */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-orange-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">
                  1
                </span>
                <h4 className={SECTION_TITLE}>Thông tin quy trình & Loại sự cố áp dụng</h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-5 space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Tên quy trình <span className="text-red-500">*</span>
                  </label>
                  <Input
                    value={wfName}
                    onChange={(e) => setWfName(e.target.value)}
                    placeholder="VD: Quy trình xử lý Cây ngã đổ chắn đường"
                  />
                </div>

                <div className="md:col-span-5 space-y-1">
                  <label className="text-xs font-bold text-slate-700">Mô tả ngắn</label>
                  <Input
                    value={wfDesc}
                    onChange={(e) => setWfDesc(e.target.value)}
                    placeholder="VD: Phối hợp rào chắn, cưa cây và thu gom mặt bằng"
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-slate-700 block">Chế độ lưu</label>
                  <div className="flex items-center gap-2 h-8">
                    <Switch checked={wfIsActive} onChange={setWfIsActive} />
                    <span className="text-xs font-semibold text-slate-700">
                      {wfIsActive ? 'Áp dụng' : 'Lưu nháp'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Áp dụng cho Loại sự cố (Danh mục con) <span className="text-red-500">*</span>{' '}
                  <span className="font-normal text-slate-500">
                    — Đã chọn {selectedSubCatIds.length}/{MAX_SUBCATEGORIES} (chọn 1 cho quy trình đơn, chọn nhiều cho quy trình phối hợp)
                  </span>
                </label>
                <Select
                  mode="multiple"
                  showSearch
                  optionFilterProp="label"
                  maxCount={MAX_SUBCATEGORIES}
                  style={{ width: '100%' }}
                  placeholder="Bấm để chọn 1 hoặc nhiều Danh mục con (VD: Cây ngã đổ chắn đường)..."
                  value={selectedSubCatIds}
                  onChange={handleSubCategoriesChange}
                  options={subCategoryOptions}
                />
              </div>

              {hasConflictWithAnotherActive && (
                <Alert
                  type="warning"
                  showIcon
                  message="Loại sự cố này đã có một quy trình đang áp dụng"
                  description="Mỗi tổ hợp sự cố chỉ bật được 1 quy trình tại một thời điểm. Hãy gạt 'Chế độ lưu' sang Lưu nháp nếu muốn tạo thêm phiên bản khác, hoặc tắt quy trình cũ trước."
                />
              )}
            </div>

            {/* BƯỚC 2: CHỌN BƯỚC & SẮP XẾP THỨ TỰ (CHIA 2 CỘT TRÁI - PHẢI GỌN GÀNG) */}
            {selectedSubCatIds.length === 0 ? (
              <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-orange-200 bg-orange-50/30 space-y-1">
                <p className="text-sm font-bold text-slate-700">
                  Hãy chọn ít nhất 1 Loại sự cố (Danh mục con) ở Bước 1
                </p>
                <p className="text-xs text-slate-500 mb-0">
                  Ngay sau khi chọn, danh sách các bước xử lý tương ứng sẽ tự động hiện ra để bạn tích chọn và nối thứ tự.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* CỘT TRÁI (5/12): KHO BƯỚC GỢI Ý */}
                <div className="lg:col-span-5 p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-orange-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">
                        2
                      </span>
                      <div>
                        <h4 className="text-[13px] font-bold text-slate-900 mb-0">
                          Kho bước gợi ý ({suggestedSteps.length})
                        </h4>
                        <p className="text-[11px] text-slate-500 mb-0">
                          Bấm vào từng bước để thêm/bỏ khỏi quy trình
                        </p>
                      </div>
                    </div>
                  </div>

                  {suggestedSteps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="small"
                        type="primary"
                        ghost
                        onClick={() => addAllUniqueSuggestedSteps(true)}
                      >
                        ⚡ Chọn tất cả & nối 1→2→3
                      </Button>
                      <Button
                        size="small"
                        onClick={() => addAllUniqueSuggestedSteps(false)}
                      >
                        + Chọn tất cả (không nối)
                      </Button>
                    </div>
                  )}

                  {loadingSuggest ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Đang tải các bước của sự cố đã chọn...
                    </div>
                  ) : suggestedSteps.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="Loại sự cố này chưa có bước nào. Hãy tạo bước ở trang Bước xử lý trước."
                    />
                  ) : (
                    <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                      {suggestedSteps.map((s) => {
                        const isPicked = draftSteps.some((d) => d.stepId === s.stepId);
                        return (
                          <button
                            key={s.stepId}
                            type="button"
                            onClick={() => toggleSuggestedStep(s)}
                            className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                              isPicked
                                ? 'bg-orange-50 border-orange-400 ring-1 ring-orange-200'
                                : s.potentialDuplicate
                                ? 'bg-amber-50/40 border-amber-200 hover:border-amber-400'
                                : 'bg-slate-50/60 border-slate-200 hover:border-orange-300 hover:bg-white'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900 leading-snug">
                                <span
                                  className={`inline-block mr-1.5 font-extrabold ${
                                    isPicked ? 'text-orange-600' : 'text-slate-400'
                                  }`}
                                >
                                  {isPicked ? '✓' : '+'}
                                </span>
                                {s.stepName}
                              </span>
                              <span className="text-[10.5px] font-mono-cf font-bold text-orange-600 flex-shrink-0">
                                {s.duration}h
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                {s.subCategoryName || subCatNameMap.get(s.subCategoryId) || 'Sự cố'}
                              </Tag>
                              {s.defaultLevel && <DeptLevelBadge level={s.defaultLevel} />}
                              {s.requiredSpecialtyName && (
                                <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                  {s.requiredSpecialtyName}
                                </Tag>
                              )}
                              {s.subSteps.length > 0 && (
                                <Tag color="cyan" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                  {s.subSteps.length} checklist
                                </Tag>
                              )}
                              {s.isPDF && (
                                <Tag
                                  color="geekblue"
                                  icon={<FilePdfOutlined />}
                                  style={{ marginInlineEnd: 0, fontSize: 10 }}
                                >
                                  PDF
                                </Tag>
                              )}
                              {s.isImage && (
                                <Tag
                                  color="gold"
                                  icon={<PictureOutlined />}
                                  style={{ marginInlineEnd: 0, fontSize: 10 }}
                                >
                                  Ảnh
                                </Tag>
                              )}
                              {s.potentialDuplicate && (
                                <Tag
                                  color="warning"
                                  icon={<WarningOutlined />}
                                  style={{ marginInlineEnd: 0, fontSize: 10 }}
                                >
                                  Trùng tên
                                </Tag>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* CỘT PHẢI (7/12): CÁC BƯỚC TRONG QUY TRÌNH & THỨ TỰ CHỜ */}
                <div className="lg:col-span-7 p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-orange-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">
                        3
                      </span>
                      <div>
                        <h4 className="text-[13px] font-bold text-slate-900 mb-0">
                          Thứ tự thực hiện trong quy trình ({draftSteps.length} bước)
                        </h4>
                        <p className="text-[11px] text-slate-500 mb-0">
                          Chọn bước nào chạy ngay, bước nào phải chờ bước trước làm xong
                        </p>
                      </div>
                    </div>

                    {draftSteps.length > 1 && (
                      <Space size={6}>
                        <Button size="small" onClick={applySequentialChain}>
                          Nối tuần tự (1→2→3)
                        </Button>
                        <Button size="small" onClick={applyAllParallel}>
                          Chạy song song hết
                        </Button>
                      </Space>
                    )}
                  </div>

                  {!dagValidation.valid && (
                    <Alert
                      type="error"
                      showIcon
                      message="Thứ tự phụ thuộc chưa hợp lệ"
                      description={dagValidation.message}
                    />
                  )}

                  {draftSteps.length === 0 ? (
                    <div className="py-12 px-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      Chưa chọn bước nào. Bấm các bước ở cột <strong>Kho bước gợi ý</strong> bên trái (hoặc bấm <strong>⚡ Chọn tất cả & nối 1→2→3</strong>).
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                      {draftSteps.map((st, idx) => {
                        const otherSteps = draftSteps
                          .map((o, oIdx) => ({
                            value: o.stepId,
                            label: `Bước #${oIdx + 1}: ${o.stepName}`,
                          }))
                          .filter((o) => o.value !== st.stepId);

                        return (
                          <div
                            key={st.stepId}
                            className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                <span className="w-6 h-6 rounded-lg bg-orange-600 text-white font-mono-cf text-xs font-bold flex items-center justify-center flex-shrink-0">
                                  {idx + 1}
                                </span>
                                <span className="text-xs font-bold text-slate-900">
                                  {st.stepName}
                                </span>
                                <Tag color="orange" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                  {st.duration}h
                                </Tag>
                                {st.dependsOnStepIds.length === 0 ? (
                                  <Tag color="green" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                    Làm ngay
                                  </Tag>
                                ) : (
                                  <Tag color="default" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                    Chờ {st.dependsOnStepIds.length} bước
                                  </Tag>
                                )}
                                {st.isPDF && (
                                  <Tag
                                    color="geekblue"
                                    icon={<FilePdfOutlined />}
                                    style={{ marginInlineEnd: 0, fontSize: 10 }}
                                  >
                                    PDF
                                  </Tag>
                                )}
                                {st.isImage && (
                                  <Tag
                                    color="gold"
                                    icon={<PictureOutlined />}
                                    style={{ marginInlineEnd: 0, fontSize: 10 }}
                                  >
                                    Ảnh
                                  </Tag>
                                )}
                              </div>

                              <Space size={4} className="flex-shrink-0">
                                <Button
                                  size="small"
                                  icon={<ArrowUpOutlined />}
                                  disabled={idx === 0}
                                  onClick={() => moveDraftStep(idx, -1)}
                                  title="Đẩy lên"
                                />
                                <Button
                                  size="small"
                                  icon={<ArrowDownOutlined />}
                                  disabled={idx === draftSteps.length - 1}
                                  onClick={() => moveDraftStep(idx, 1)}
                                  title="Đẩy xuống"
                                />
                                <Button
                                  size="small"
                                  danger
                                  icon={<DeleteOutlined />}
                                  onClick={() => removeDraftStep(st.stepId)}
                                  title="Bỏ bước này"
                                />
                              </Space>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <div className="sm:col-span-5">
                                <span className="text-[10.5px] font-semibold text-slate-500 block mb-1">
                                  Cấp đơn vị phụ trách
                                </span>
                                <Select
                                  size="small"
                                  style={{ width: '100%' }}
                                  value={st.managementLevel || 'INHERIT'}
                                  onChange={(val) =>
                                    updateDraftStepLevel(
                                      st.stepId,
                                      val as ManagementLevel | 'INHERIT',
                                    )
                                  }
                                  options={[
                                    {
                                      value: 'INHERIT',
                                      label: `Mặc định (${st.defaultLevel || 'WARD'})`,
                                    },
                                    { value: 'WARD', label: 'Cấp Phường (WARD)' },
                                    { value: 'CITY', label: 'Cấp Thành phố (CITY)' },
                                    { value: 'THIRD_PARTY', label: 'Bên thứ 3 (THIRD_PARTY)' },
                                  ]}
                                />
                              </div>

                              <div className="sm:col-span-7">
                                <span className="text-[10.5px] font-semibold text-slate-500 block mb-1">
                                  Làm sau khi hoàn thành bước nào?
                                </span>
                                <Select
                                  mode="multiple"
                                  size="small"
                                  allowClear
                                  style={{ width: '100%' }}
                                  placeholder="Để trống = Bắt đầu làm ngay"
                                  value={st.dependsOnStepIds}
                                  onChange={(vals) => updateDraftStepDeps(st.stepId, vals)}
                                  options={otherSteps}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* XEM TRƯỚC SƠ ĐỒ TRỰC QUAN (CHỈ HIỆN KHI ĐÃ CÓ ÍT NHẤT 1 BƯỚC) */}
            {draftSteps.length > 0 && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Xem trước sơ đồ đường chạy quy trình
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {draftSteps.filter((d) => d.dependsOnStepIds.length === 0).length} bước bắt đầu ngay ·{' '}
                    Tổng thời lượng:{' '}
                    <strong className="text-orange-600">
                      {draftSteps.reduce((acc, s) => acc + (Number(s.duration) || 0), 0)} giờ
                    </strong>
                  </span>
                </div>
                <WorkflowDagGraph
                  steps={draftSteps.map((s, idx) => ({
                    id: s.stepId,
                    stepId: s.stepId,
                    stepName: s.stepName,
                    orderIndex: idx + 1,
                    dependsOnStepIds: s.dependsOnStepIds,
                    status: s.dependsOnStepIds.length === 0 ? 'ASSIGNED' : 'PENDING',
                  }))}
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
