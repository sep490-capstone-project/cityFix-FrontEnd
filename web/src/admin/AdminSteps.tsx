import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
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
  SearchOutlined,
  OrderedListOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  SaveOutlined,
} from '@ant-design/icons';

import { APP_CONFIG } from '../config';
import {
  getAccessToken,
  getSpecialties,
  matchesSearch,
  getSubStepsByStep,
  createSubStep,
  updateSubStep,
  reorderSubSteps,
  deleteSubStep,
  mapWorkflowErrorMessage,
  type SpecialtyItem,
  type SubStepItem,
} from '../services';
import { getAllSubCategories } from '../services/subCategories';
import PageHeader, { PAGE_CONTAINER } from '../components/PageHeader';

const { Text } = Typography;
const { TextArea } = Input;

const API_BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');

// ==================== TYPES ====================

interface AdminStep {
  stepId: string;
  subCategoryId: string;
  stepName: string;
  description: string;
  duration: number;
  requiredSpecialtyId?: string | null;
  requiredSpecialtyName?: string | null;
  subSteps?: SubStepItem[];
}

interface AdminSubCategory {
  subCategoryId: string;
  categoryId: string;
  name: string;
  description?: string;
  active?: boolean;
  isActive?: boolean;
}

interface ApiResponse<T> {
  success?: boolean;
  message?: string;
  data?: T;
}

interface StepFormValues {
  subCategoryId: string;
  stepName: string;
  description: string;
  duration: number;
  requiredSpecialtyId?: string | null;
}

// ==================== API STEP ====================

async function requestApi<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const token = getAccessToken();

  if (!token) {
    throw new Error('Không tìm thấy access token. Vui lòng đăng nhập lại.');
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  const text = await response.text();

  let payload: ApiResponse<T> | null = null;

  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.success === false) {
    const errorCode = (payload as any)?.errorCode;
    throw new Error(
      mapWorkflowErrorMessage(
        errorCode,
        payload?.message || text || `Yêu cầu thất bại (${response.status})`,
        response.status,
      ),
    );
  }

  return payload ?? { data: undefined };
}

const adminStepApi = {
  getAll: () => requestApi<AdminStep[]>('/api/v1/admin/steps'),

  getBySubCategory: (subCategoryId: string) =>
    requestApi<AdminStep[]>(
      `/api/v1/admin/steps/sub-category/${encodeURIComponent(subCategoryId)}`,
    ),

  create: (values: StepFormValues) =>
    requestApi<AdminStep>('/api/v1/admin/steps', {
      method: 'POST',
      body: JSON.stringify(values),
    }),

  update: (id: string, values: StepFormValues) =>
    requestApi<AdminStep>(`/api/v1/admin/steps/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(values),
    }),

  delete: (id: string) =>
    requestApi<unknown>(`/api/v1/admin/steps/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};

// ==================== PAGE ====================

export default function AdminSteps() {
  const [steps, setSteps] = useState<AdminStep[]>([]);
  const [subCategories, setSubCategories] = useState<AdminSubCategory[]>([]);
  const [specialties, setSpecialties] = useState<SpecialtyItem[]>([]);

  const [loading, setLoading] = useState(false);
  const [loadingSubCategories, setLoadingSubCategories] = useState(false);
  const [loadingSpecialties, setLoadingSpecialties] = useState(false);
  const [saving, setSaving] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStep, setEditingStep] = useState<AdminStep | null>(null);

  // V47: Quản lý Checklist mẫu (SubStep) trong Drawer
  const [checklistStep, setChecklistStep] = useState<AdminStep | null>(null);
  const [subStepsList, setSubStepsList] = useState<SubStepItem[]>([]);
  const [loadingSubSteps, setLoadingSubSteps] = useState(false);
  const [savingSubStep, setSavingSubStep] = useState(false);
  const [orderDirty, setOrderDirty] = useState(false);
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubDesc, setNewSubDesc] = useState('');
  const [editingSubStep, setEditingSubStep] = useState<SubStepItem | null>(null);
  const [editSubTitle, setEditSubTitle] = useState('');
  const [editSubDesc, setEditSubDesc] = useState('');
  const [editSubTargetStepId, setEditSubTargetStepId] = useState('');

  const [filterSubCategoryId, setFilterSubCategoryId] = useState<
    string | undefined
  >(undefined);
  const [searchText, setSearchText] = useState('');

  const [form] = Form.useForm<StepFormValues>();

  const loadSubCategories = useCallback(async () => {
    setLoadingSubCategories(true);

    try {
      const result = await getAllSubCategories();
      const response = result as unknown;
      let items: AdminSubCategory[] = [];

      if (Array.isArray(response)) {
        items = response as AdminSubCategory[];
      } else if (
        response &&
        typeof response === 'object' &&
        'data' in response &&
        Array.isArray((response as { data?: unknown }).data)
      ) {
        items = (response as { data: AdminSubCategory[] }).data;
      }

      setSubCategories(items);
    } catch (error) {
      message.error(
        error instanceof Error
          ? error.message
          : 'Không thể tải danh sách danh mục con.',
      );
    } finally {
      setLoadingSubCategories(false);
    }
  }, []);

  const loadSteps = useCallback(async (subCategoryId?: string) => {
    setLoading(true);

    try {
      const result = subCategoryId
        ? await adminStepApi.getBySubCategory(subCategoryId)
        : await adminStepApi.getAll();

      setSteps(Array.isArray(result.data) ? result.data : []);
    } catch (error) {
      message.error(
        error instanceof Error
          ? error.message
          : 'Không thể tải danh sách bước xử lý.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSpecialties = useCallback(async () => {
    setLoadingSpecialties(true);
    try {
      const items = await getSpecialties(true);
      setSpecialties(Array.isArray(items) ? items : []);
    } catch (error) {
      message.error(
        error instanceof Error
          ? error.message
          : 'Không thể tải danh sách chuyên môn.',
      );
    } finally {
      setLoadingSpecialties(false);
    }
  }, []);

  useEffect(() => {
    void loadSubCategories();
    void loadSpecialties();
    void loadSteps();
  }, [loadSubCategories, loadSpecialties, loadSteps]);

  const filterSubCategoryOptions = subCategories.map((item) => ({
    value: item.subCategoryId,
    label: item.name,
  }));

  const subCategoryOptions = subCategories
    .filter((item) => (item.isActive ?? item.active) !== false)
    .map((item) => ({
      value: item.subCategoryId,
      label: item.name,
    }));

  const specialtyOptions = React.useMemo(() => {
    const base = specialties.map((sp) => ({
      value: sp.specialtyId,
      label: sp.name,
    }));
    if (
      editingStep?.requiredSpecialtyId &&
      !base.some((o) => o.value === editingStep.requiredSpecialtyId)
    ) {
      base.unshift({
        value: editingStep.requiredSpecialtyId,
        label: `${editingStep.requiredSpecialtyName || editingStep.requiredSpecialtyId} (đã tắt)`,
      });
    }
    return base;
  }, [specialties, editingStep]);

  const openCreateModal = () => {
    setEditingStep(null);
    form.resetFields();

    form.setFieldsValue({
      subCategoryId: filterSubCategoryId,
      duration: 1,
      stepName: '',
      description: '',
      requiredSpecialtyId: undefined,
    });

    setModalOpen(true);
  };

  const openEditModal = (step: AdminStep) => {
    setEditingStep(step);

    form.setFieldsValue({
      subCategoryId: step.subCategoryId,
      stepName: step.stepName,
      description: step.description,
      duration: Math.max(1, Number(step.duration) || 1),
      requiredSpecialtyId: step.requiredSpecialtyId || undefined,
    });

    if (subCategories.length === 0) {
      void loadSubCategories();
    }
    if (specialties.length === 0) {
      void loadSpecialties();
    }

    setModalOpen(true);
  };

  const handleSave = async (values: StepFormValues) => {
    if (!values.subCategoryId) {
      message.error('Vui lòng chọn danh mục con.');
      return;
    }
    if (!values.stepName || !values.stepName.trim()) {
      message.error('Vui lòng nhập tên bước xử lý.');
      return;
    }
    if (Number(values.duration) < 1) {
      message.error('Thời lượng thực hiện bước phải tối thiểu từ 1 giờ trở lên.');
      return;
    }

    setSaving(true);

    try {
      const payload: StepFormValues = {
        subCategoryId: values.subCategoryId,
        stepName: values.stepName.trim(),
        description: values.description?.trim() ?? '',
        duration: Math.max(1, Number(values.duration) || 1),
        requiredSpecialtyId: values.requiredSpecialtyId || null,
      };

      if (editingStep) {
        await adminStepApi.update(editingStep.stepId, payload);
        message.success('Cập nhật bước xử lý thành công.');
      } else {
        await adminStepApi.create(payload);
        message.success('Tạo bước xử lý thành công.');
      }

      setModalOpen(false);
      setEditingStep(null);
      form.resetFields();

      await Promise.all([
        loadSteps(filterSubCategoryId),
        loadSubCategories(),
      ]);
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : 'Không thể lưu bước xử lý.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (stepId: string) => {
    try {
      await adminStepApi.delete(stepId);

      message.success('Xóa bước xử lý thành công.');
      await Promise.all([
        loadSteps(filterSubCategoryId),
        loadSubCategories(),
      ]);
    } catch (error) {
      message.error(
        error instanceof Error ? error.message : 'Không thể xóa bước xử lý.',
      );
    }
  };

  // ==================== CHECKLIST MẪU (SUB-STEP) HANDLERS ====================

  const openChecklistDrawer = async (step: AdminStep) => {
    setChecklistStep(step);
    setSubStepsList(Array.isArray(step.subSteps) ? step.subSteps : []);
    setOrderDirty(false);
    setNewSubTitle('');
    setNewSubDesc('');
    setEditingSubStep(null);
    setLoadingSubSteps(true);
    try {
      const items = await getSubStepsByStep(step.stepId);
      setSubStepsList(items);
    } catch (err: any) {
      message.error(err?.message || 'Không thể tải danh sách checklist mẫu.');
    } finally {
      setLoadingSubSteps(false);
    }
  };

  const refreshChecklistAndSteps = async (stepId: string) => {
    try {
      const items = await getSubStepsByStep(stepId);
      setSubStepsList(items);
      setOrderDirty(false);
    } catch {
      // ignore
    }
    void loadSteps(filterSubCategoryId);
  };

  const handleAddSubStep = async () => {
    if (!checklistStep) return;
    if (!newSubTitle.trim()) {
      message.warning('Vui lòng nhập tiêu đề mục checklist.');
      return;
    }
    setSavingSubStep(true);
    try {
      await createSubStep({
        stepId: checklistStep.stepId,
        title: newSubTitle.trim(),
        description: newSubDesc.trim(),
      });
      setNewSubTitle('');
      setNewSubDesc('');
      message.success('Đã thêm mục checklist mẫu.');
      await refreshChecklistAndSteps(checklistStep.stepId);
    } catch (err: any) {
      message.error(err?.message || 'Không thể thêm mục checklist.');
    } finally {
      setSavingSubStep(false);
    }
  };

  const startEditSubStep = (item: SubStepItem) => {
    setEditingSubStep(item);
    setEditSubTitle(item.title);
    setEditSubDesc(item.description || '');
    setEditSubTargetStepId(item.stepId || checklistStep?.stepId || '');
  };

  const handleSaveEditSubStep = async () => {
    if (!editingSubStep || !checklistStep) return;
    if (!editSubTitle.trim()) {
      message.warning('Tiêu đề checklist không được để trống.');
      return;
    }
    setSavingSubStep(true);
    try {
      const movedToOtherStep =
        Boolean(editSubTargetStepId) && editSubTargetStepId !== checklistStep.stepId;
      await updateSubStep(editingSubStep.subStepId, {
        stepId: editSubTargetStepId || checklistStep.stepId,
        title: editSubTitle.trim(),
        description: editSubDesc.trim(),
        orderIndex: movedToOtherStep ? null : editingSubStep.orderIndex,
      });
      setEditingSubStep(null);
      message.success(
        movedToOtherStep
          ? 'Đã chuyển mục checklist sang bước xử lý mới.'
          : 'Đã cập nhật mục checklist.',
      );
      await refreshChecklistAndSteps(checklistStep.stepId);
    } catch (err: any) {
      message.error(err?.message || 'Không thể cập nhật mục checklist.');
    } finally {
      setSavingSubStep(false);
    }
  };

  const handleDeleteSubStep = async (subStepId: string) => {
    if (!checklistStep) return;
    setSavingSubStep(true);
    try {
      await deleteSubStep(subStepId);
      message.success('Đã xóa mục checklist.');
      await refreshChecklistAndSteps(checklistStep.stepId);
    } catch (err: any) {
      message.error(err?.message || 'Không thể xóa mục checklist.');
    } finally {
      setSavingSubStep(false);
    }
  };

  const moveSubStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= subStepsList.length) return;
    setSubStepsList((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next.map((x, i) => ({ ...x, orderIndex: i + 1 }));
    });
    setOrderDirty(true);
  };

  const handleSaveSubStepOrder = async () => {
    if (!checklistStep || subStepsList.length === 0) return;
    setSavingSubStep(true);
    try {
      const orderedIds = subStepsList.map((s) => s.subStepId);
      const updated = await reorderSubSteps(checklistStep.stepId, orderedIds);
      setSubStepsList(updated);
      setOrderDirty(false);
      message.success('Đã lưu thứ tự checklist mẫu.');
      void loadSteps(filterSubCategoryId);
    } catch (err: any) {
      message.error(err?.message || 'Không thể sắp xếp lại thứ tự checklist.');
    } finally {
      setSavingSubStep(false);
    }
  };

  const getSubCategoryName = (id: string) => {
    return (
      subCategories.find((item) => item.subCategoryId === id)?.name ?? id
    );
  };

  const getSpecialtyName = (step: AdminStep): string => {
    if (step.requiredSpecialtyName) return step.requiredSpecialtyName;
    if (!step.requiredSpecialtyId) return '';
    return (
      specialties.find((sp) => sp.specialtyId === step.requiredSpecialtyId)
        ?.name ?? ''
    );
  };

  const filteredSteps = steps.filter((step) => {
    if (filterSubCategoryId && step.subCategoryId !== filterSubCategoryId) {
      return false;
    }

    const keyword = searchText.trim();
    if (!keyword) return true;

    const subCategoryName = getSubCategoryName(step.subCategoryId);
    const specialtyName = getSpecialtyName(step);

    return (
      matchesSearch(step.stepId, keyword) ||
      matchesSearch(step.stepName, keyword) ||
      matchesSearch(step.description, keyword) ||
      matchesSearch(subCategoryName, keyword) ||
      matchesSearch(specialtyName, keyword)
    );
  });

  const columns: TableProps<AdminStep>['columns'] = [
    {
      title: 'STT',
      key: 'index',
      width: 65,
      render: (_value, _record, index) => index + 1,
    },
    {
      title: 'Tên bước xử lý',
      dataIndex: 'stepName',
      key: 'stepName',
      render: (value: string) => (
        <Text strong>{value || 'Chưa có tên'}</Text>
      ),
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      render: (value: string) => value || '—',
    },
    {
      title: 'Danh mục con',
      dataIndex: 'subCategoryId',
      key: 'subCategoryId',
      render: (id: string) => <Text>{getSubCategoryName(id)}</Text>,
    },
    {
      title: 'Chuyên môn yêu cầu',
      dataIndex: 'requiredSpecialtyId',
      key: 'requiredSpecialtyId',
      width: 210,
      render: (_val: string | null | undefined, record: AdminStep) => {
        const spName = getSpecialtyName(record);
        return spName ? (
          <Tag
            color="purple"
            style={{
              whiteSpace: 'normal',
              lineHeight: '1.35',
              paddingBlock: 3,
              marginInlineEnd: 0,
              maxWidth: '100%',
              wordBreak: 'break-word',
            }}
          >
            {spName}
          </Tag>
        ) : (
          <Text type="secondary" style={{ fontSize: 12 }}>
            Không ràng buộc
          </Text>
        );
      },
    },
    {
      title: 'Checklist',
      key: 'subSteps',
      width: 135,
      render: (_value: unknown, record: AdminStep) => {
        const count = Array.isArray(record.subSteps) ? record.subSteps.length : 0;
        return (
          <Button
            size="small"
            icon={<OrderedListOutlined />}
            onClick={() => openChecklistDrawer(record)}
          >
            {count > 0 ? `${count} mục` : 'Thêm'}
          </Button>
        );
      },
    },
    {
      title: 'Thời lượng',
      dataIndex: 'duration',
      key: 'duration',
      width: 120,
      render: (value: number) => (
        <Tag color="orange">{value ?? 0} giờ</Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 150,
      fixed: 'right',
      render: (_value, record) => (
        <Space>
          <Button
            icon={<EditOutlined />}
            onClick={() => openEditModal(record)}
          >
            Sửa
          </Button>

          <Popconfirm
            title="Xóa bước xử lý này?"
            description="Bạn có chắc chắn muốn xóa bước xử lý này?"
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleDelete(record.stepId)}
          >
            <Button danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  // ==================== RENDER ====================

  return (
    <div className={PAGE_CONTAINER}>
      {/* Header Card */}
      <PageHeader
        title="Bước xử lý"
        subtitle="Thiết lập các bước xử lý sự cố, chuyên môn yêu cầu và thời lượng thực hiện chuẩn theo từng danh mục con"
        actions={
          <Space wrap>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => {
                void loadSubCategories();
                void loadSpecialties();
                void loadSteps(filterSubCategoryId);
              }}
            >
              Làm mới
            </Button>

            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={openCreateModal}
            >
              Thêm bước xử lý
            </Button>
          </Space>
        }
      />

      {/* Main Content Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
        <Alert
          type="warning"
          showIcon
          message="Quy tắc tính thời lượng bước xử lý"
          description="Thời lượng của mỗi bước được tính bằng đơn vị giờ (h). Tổng thời lượng của các bước đang hoạt động sẽ được hệ thống tự động tính cho danh mục con tương ứng."
        />

        <div className="flex flex-wrap items-center gap-3 mt-5">
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Lọc theo danh mục con"
            value={filterSubCategoryId}
            loading={loadingSubCategories}
            options={filterSubCategoryOptions}
            onChange={(value: string | undefined) => {
              setFilterSubCategoryId(value);
              void loadSteps(value);
            }}
            style={{ width: 300, maxWidth: '100%' }}
          />

          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Tìm mã bước, tên bước, mô tả, danh mục con..."
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            style={{ width: 320, maxWidth: '100%' }}
          />

          {(filterSubCategoryId || searchText.trim()) && (
            <Button
              danger
              type="text"
              onClick={() => {
                setFilterSubCategoryId(undefined);
                setSearchText('');
                void loadSteps(undefined);
              }}
            >
              Xóa bộ lọc
            </Button>
          )}
        </div>

        <Table<AdminStep>
          rowKey="stepId"
          columns={columns}
          dataSource={filteredSteps}
          loading={loading}
          scroll={{ x: 1120 }}
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} bước xử lý`,
          }}
          locale={{
            emptyText: 'Chưa có dữ liệu bước xử lý phù hợp.',
          }}
        />
      </div>

      <Modal
        title={editingStep ? 'Cập nhật bước xử lý' : 'Tạo bước xử lý mới'}
        open={modalOpen}
        onCancel={() => {
          if (saving) return;

          setModalOpen(false);
          setEditingStep(null);
          form.resetFields();
        }}
        onOk={() => form.submit()}
        confirmLoading={saving}
        okText="Lưu"
        cancelText="Hủy"
        destroyOnClose
      >
        <Form<StepFormValues>
          form={form}
          layout="vertical"
          onFinish={handleSave}
          requiredMark="optional"
        >
          <Form.Item
            name="subCategoryId"
            label="Danh mục con"
            rules={[
              {
                required: true,
                message: 'Vui lòng chọn danh mục con.',
              },
            ]}
          >
            <Select
              showSearch
              loading={loadingSubCategories}
              placeholder="Chọn danh mục con"
              optionFilterProp="label"
              options={subCategoryOptions}
              notFoundContent={
                loadingSubCategories
                  ? 'Đang tải danh mục con...'
                  : 'Không tìm thấy danh mục con'
              }
            />
          </Form.Item>

          <Form.Item
            name="stepName"
            label="Tên bước xử lý"
            rules={[
              {
                required: true,
                whitespace: true,
                message: 'Vui lòng nhập tên bước.',
              },
            ]}
          >
            <Input placeholder="Ví dụ: Tiếp nhận phản ánh" />
          </Form.Item>

          <Form.Item name="description" label="Mô tả">
            <TextArea
              rows={3}
              placeholder="Mô tả nội dung thực hiện bước này"
            />
          </Form.Item>

          <Form.Item
            name="duration"
            label="Thời lượng (giờ)"
            rules={[
              {
                required: true,
                message: 'Vui lòng nhập thời lượng.',
              },
              {
                type: 'number',
                min: 1,
                message: 'Thời lượng phải tối thiểu từ 1 giờ trở lên.',
              },
            ]}
          >
            <InputNumber
              min={1}
              precision={0}
              style={{ width: '100%' }}
              addonAfter="giờ"
              placeholder="Nhập thời lượng thực hiện (tối thiểu 1 giờ)"
            />
          </Form.Item>

          <Form.Item
            name="requiredSpecialtyId"
            label="Chuyên môn yêu cầu (tùy chọn)"
            extra="Để trống nếu bất kỳ Đội nào trong cơ quan đều có thể thực hiện bước này."
          >
            <Select
              allowClear
              showSearch
              loading={loadingSpecialties}
              placeholder="Không ràng buộc chuyên môn"
              optionFilterProp="label"
              options={specialtyOptions}
              notFoundContent={
                loadingSpecialties
                  ? 'Đang tải chuyên môn...'
                  : 'Chưa có danh mục chuyên môn nào'
              }
            />
          </Form.Item>
        </Form>
      </Modal>
      {/* Drawer Quản lý Checklist mẫu (SubStep) cho từng Bước xử lý */}
      <Drawer
        title={
          checklistStep ? (
            <div>
              <div className="text-sm font-bold text-slate-900">
                Checklist mẫu: {checklistStep.stepName}
              </div>
              <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                Danh mục con: {getSubCategoryName(checklistStep.subCategoryId)} · Thứ tự thực hiện 1..N
              </div>
            </div>
          ) : (
            'Checklist mẫu'
          )
        }
        open={Boolean(checklistStep)}
        onClose={() => {
          setChecklistStep(null);
          setEditingSubStep(null);
          setOrderDirty(false);
        }}
        width={540}
        extra={
          orderDirty ? (
            <Button
              type="primary"
              size="small"
              icon={<SaveOutlined />}
              loading={savingSubStep}
              onClick={handleSaveSubStepOrder}
            >
              Lưu thứ tự
            </Button>
          ) : null
        }
      >
        <div className="space-y-4">
          {/* Form thêm mục checklist mới */}
          <div className="p-3.5 rounded-xl bg-orange-50/50 border border-orange-200/80 space-y-2.5">
            <p className="text-xs font-bold text-slate-800">Thêm mục checklist mới</p>
            <Input
              value={newSubTitle}
              onChange={(e) => setNewSubTitle(e.target.value)}
              placeholder="Ví dụ: Đặt rào chắn phản quang cách hiện trường 15m"
              onPressEnter={handleAddSubStep}
            />
            <TextArea
              rows={2}
              value={newSubDesc}
              onChange={(e) => setNewSubDesc(e.target.value)}
              placeholder="Mô tả chi tiết thao tác (tùy chọn)..."
            />
            <div className="flex justify-end">
              <Button
                type="primary"
                size="small"
                icon={<PlusOutlined />}
                loading={savingSubStep}
                onClick={handleAddSubStep}
              >
                Thêm mục
              </Button>
            </div>
          </div>

          {orderDirty && (
            <Alert
              type="info"
              showIcon
              message="Bạn vừa thay đổi thứ tự checklist. Nhấn Lưu thứ tự ở góc trên để đồng bộ máy chủ."
            />
          )}

          {/* Danh sách checklist hiện có */}
          {loadingSubSteps ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Đang tải danh sách checklist mẫu...
            </div>
          ) : subStepsList.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="Bước này chưa có mục checklist mẫu nào."
            />
          ) : (
            <div className="space-y-2.5">
              {subStepsList.map((item, idx) => {
                const isEditingItem = editingSubStep?.subStepId === item.subStepId;
                return (
                  <div
                    key={item.subStepId}
                    className="p-3 rounded-xl border border-slate-200 bg-white hover:border-orange-300 transition-colors space-y-2"
                  >
                    {isEditingItem ? (
                      <div className="space-y-2">
                        <Input
                          value={editSubTitle}
                          onChange={(e) => setEditSubTitle(e.target.value)}
                          placeholder="Tiêu đề mục checklist"
                        />
                        <TextArea
                          rows={2}
                          value={editSubDesc}
                          onChange={(e) => setEditSubDesc(e.target.value)}
                          placeholder="Mô tả chi tiết..."
                        />
                        <div>
                          <span className="text-[11px] font-semibold text-slate-500 block mb-1">
                            Thuộc bước xử lý (đổi nếu muốn chuyển sang bước khác):
                          </span>
                          <Select
                            showSearch
                            optionFilterProp="label"
                            style={{ width: '100%' }}
                            value={editSubTargetStepId}
                            onChange={(val) => setEditSubTargetStepId(val)}
                            options={steps.map((s) => ({
                              value: s.stepId,
                              label: `${s.stepName} (${getSubCategoryName(s.subCategoryId)})`,
                            }))}
                          />
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <Button size="small" onClick={() => setEditingSubStep(null)}>
                            Hủy
                          </Button>
                          <Button
                            type="primary"
                            size="small"
                            loading={savingSubStep}
                            onClick={handleSaveEditSubStep}
                          >
                            Lưu
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span className="w-6 h-6 rounded-lg bg-orange-100 text-orange-700 font-mono-cf text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold text-slate-900 leading-snug">
                              {item.title}
                            </p>
                            {item.description ? (
                              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                {item.description}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <Space size={4} className="flex-shrink-0">
                          <Button
                            size="small"
                            icon={<ArrowUpOutlined />}
                            disabled={idx === 0 || savingSubStep}
                            onClick={() => moveSubStep(idx, -1)}
                            title="Đẩy lên"
                          />
                          <Button
                            size="small"
                            icon={<ArrowDownOutlined />}
                            disabled={idx === subStepsList.length - 1 || savingSubStep}
                            onClick={() => moveSubStep(idx, 1)}
                            title="Đẩy xuống"
                          />
                          <Button
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() => startEditSubStep(item)}
                            title="Sửa / chuyển bước"
                          />
                          <Popconfirm
                            title="Xóa mục checklist này?"
                            okText="Xóa"
                            cancelText="Hủy"
                            okButtonProps={{ danger: true }}
                            onConfirm={() => handleDeleteSubStep(item.subStepId)}
                          >
                            <Button size="small" danger icon={<DeleteOutlined />} />
                          </Popconfirm>
                        </Space>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Drawer>
    </div>
  );
}
