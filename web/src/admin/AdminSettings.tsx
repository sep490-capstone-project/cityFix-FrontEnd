import React, { useState, useEffect, useMemo } from 'react';
import { FileTextIcon } from '../components/Icons';
import { SearchableSelect } from '../components';
import PageHeader, { PAGE_CONTAINER } from '../components/PageHeader';
import {
  PriorityBadge,
  ActiveStatusBadge,
  DeptLevelBadge,
  CategoryPill,
  ShortIdBadge,
} from '../components/StatusBadges';
import {
  VN_PROVINCES_2025,
  getWardsForProvince2025,
  findProvince2025ByName,
  formatProvinceName,
  formatWardName,
} from '../constants/vnProvinces2025';
import {
  getAdminCategories,
  createAdminCategory,
  updateAdminCategory,
  deleteAdminCategory,
  AdminCategory,
  getAllSubCategories,
  createSubCategory,
  updateSubCategory,
  deleteSubCategory,
  AdminSubCategory,
  SubCategoryPriority,
  getRoutingRules,
  getRoutingRuleById,
  createRoutingRule,
  updateRoutingRule,
  deleteRoutingRule,
  RoutingRuleItem,
  sanitizeAdminWard,
  getDepartments,
  getDepartmentById,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  DepartmentItem,
  ManagementLevel,
  normalizeManagementLevel,
  formatDepartmentLevel,
  getSpecialties,
  createSpecialty,
  updateSpecialty,
  deleteSpecialty,
  SpecialtyItem,
  getJurisdictionZones,
  JurisdictionZoneItem,
  matchesSearch,
  matchesLocation,
  normalizeLocationKey,
  ApiError,
} from '../services';

export type SettingsTab = 'categories' | 'subcategories' | 'specialties' | 'departments' | 'routing';

export interface RoutingPrefillProps {
  categoryId?: string;
  province?: string;
  ward?: string;
  zoneId?: string | null;
}

interface SettingsProps {
  initialTab?: SettingsTab;
  onTabChange?: (tab: SettingsTab) => void;
  routingPrefill?: RoutingPrefillProps | null;
  onConsumeRoutingPrefill?: () => void;
}

export default function Settings({
  initialTab = 'categories',
  onTabChange,
  routingPrefill,
  onConsumeRoutingPrefill,
}: SettingsProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [categoryFilterForSub, setCategoryFilterForSub] = useState<string>('');

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    }
  }, [initialTab]);

  function handleTabClick(newTab: SettingsTab) {
    setTab(newTab);
    if (onTabChange) {
      onTabChange(newTab);
    }
  }

  function handleNavigateToSubCategories(categoryId: string) {
    setCategoryFilterForSub(categoryId);
    handleTabClick('subcategories');
  }

  const activeTabMeta: Record<SettingsTab, { label: string; desc: string }> = {
    categories: {
      label: 'Danh mục sự cố',
      desc: 'Thiết lập và quản lý các nhóm danh mục sự cố hạ tầng đô thị trên hệ thống',
    },
    subcategories: {
      label: 'Danh mục con',
      desc: 'Quản lý danh mục con chi tiết, thời hạn xử lý (SLA), cấp xử lý mặc định và độ ưu tiên',
    },
    specialties: {
      label: 'Chuyên môn',
      desc: 'Thiết lập danh mục chuyên môn kỹ thuật để gán cho từng bước quy trình và từng Đội xử lý (Staff)',
    },
    departments: {
      label: 'Cơ quan phụ trách',
      desc: 'Quản lý thông tin các cơ quan phụ trách theo cấp quản lý (Phường/Xã, Thành phố, Bên thứ 3)',
    },
    routing: {
      label: 'Quy tắc định tuyến',
      desc: 'Cấu hình ánh xạ tự động danh mục sự cố và địa bàn hành chính về đúng cơ quan phụ trách',
    },
  };

  return (
    <div className={PAGE_CONTAINER}>
      <PageHeader
        title="Cài đặt hệ thống"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            {activeTabMeta[tab].label}
          </span>
        }
        subtitle={activeTabMeta[tab].desc}
      />

      {tab === 'categories' && <CategoryMgmt onGoToSubCategories={handleNavigateToSubCategories} />}
      {tab === 'subcategories' && (
        <SubCategoryMgmt
          initialCategoryId={categoryFilterForSub}
          onResetCategoryFilter={() => setCategoryFilterForSub('')}
        />
      )}
      {tab === 'specialties' && <SpecialtyMgmt />}
      {tab === 'departments' && <DepartmentMgmt />}
      {tab === 'routing' && (
        <RoutingMgmt
          routingPrefill={routingPrefill}
          onConsumeRoutingPrefill={onConsumeRoutingPrefill}
        />
      )}
    </div>
  );
}

// ── 1. Category Management ────────────────────────────────────────────────────
function CategoryMgmt({ onGoToSubCategories }: { onGoToSubCategories?: (categoryId: string) => void }) {
  const [cats, setCats] = useState<AdminCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<'create' | 'edit' | null>(null);
  const [sel, setSel] = useState<AdminCategory | null>(null);
  const [form, setForm] = useState({ name: '', description: '', isActive: true });
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState('');

  async function fetchCategories() {
    setLoading(true);
    setActionError('');
    try {
      const data = await getAdminCategories();
      setCats(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.warn('Lỗi khi tải danh mục từ API:', err);
      setCats([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCategories();
  }, []);

  const filteredCats = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return cats;
    return cats.filter((c) => {
      const catId = c.id || c.categoryId || '';
      return (
        matchesSearch(catId, q) ||
        matchesSearch(c.name, q) ||
        matchesSearch(c.description, q)
      );
    });
  }, [cats, searchQuery]);

  function openCreate() {
    setForm({ name: '', description: '', isActive: true });
    setSel(null);
    setActionError('');
    setModal('create');
  }

  function openEdit(c: AdminCategory) {
    setForm({
      name: c.name || '',
      description: c.description || '',
      isActive: c.isActive !== false,
    });
    setSel(c);
    setActionError('');
    setModal('edit');
  }

  async function save() {
    if (!form.name.trim() || form.name.trim().length < 2) {
      setActionError('Vui lòng nhập tên danh mục (tối thiểu 2 ký tự)');
      return;
    }
    if (form.name.trim().length > 150) {
      setActionError('Tên danh mục không được vượt quá 150 ký tự');
      return;
    }

    setSaving(true);
    setActionError('');

    try {
      if (modal === 'create') {
        const created = await createAdminCategory({
          name: form.name.trim(),
          description: form.description.trim(),
        });
        setCats((prev) => [created, ...prev]);
      } else if (sel) {
        const targetId = sel.id || sel.categoryId || '';
        const updated = await updateAdminCategory(targetId, {
          name: form.name.trim(),
          description: form.description.trim(),
        });
        setCats((prev) =>
          prev.map((x) =>
            (x.id || x.categoryId) === targetId ? { ...x, ...updated, ...form } : x,
          ),
        );
      }
      setModal(null);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Không thể lưu danh mục. Vui lòng thử lại.';
      setActionError(msg);
    } finally {
      setSaving(false);
    }
  }

  async function del(c: AdminCategory) {
    const targetId = c.id || c.categoryId || '';
    if (!targetId) return;

    if (
      !window.confirm(
        `Bạn có chắc muốn xóa danh mục "${c.name}" không?\n\nLưu ý: Các Quy trình xử lý mẫu đang kích hoạt có chứa danh mục con thuộc "${c.name}" sẽ tự động chuyển về trạng thái tạm tắt.`
      )
    ) {
      return;
    }

    try {
      await deleteAdminCategory(targetId);
      setCats((cs) => cs.filter((x) => (x.id || x.categoryId) !== targetId));
    } catch (err: any) {
      alert(err instanceof ApiError ? err.message : 'Xóa danh mục thất bại.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 border border-gray-200 rounded-2xl shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo mã, tên danh mục hoặc mô tả..."
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 focus:bg-white w-72"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="text-[11px] text-red-600 hover:text-red-700 font-semibold px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
        <div className="flex items-center gap-3">
          <p className="text-[12px] text-gray-500 font-medium">
            {filteredCats.length} / {cats.length} danh mục sự cố
          </p>
          <button
            onClick={fetchCategories}
            disabled={loading}
            className="text-[11px] text-orange-600 hover:text-orange-700 font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Đang tải...' : '↻ Làm mới'}
          </button>
          <CTA onClick={openCreate} label="+ Thêm danh mục mới" />
        </div>
      </div>

      <Table headers={['Mã', 'Tên danh mục', 'Mô tả', 'Danh mục con', 'Thao tác']}>
        {filteredCats.length === 0 ? (
          <tr>
            <td colSpan={5} className="px-4 py-8 text-center text-gray-400 text-[13px]">
              {loading ? 'Đang tải danh mục sự cố...' : 'Không tìm thấy danh mục sự cố nào phù hợp.'}
            </td>
          </tr>
        ) : (
          filteredCats.map((c) => {
            const catId = c.id || c.categoryId || '—';
            return (
              <tr key={catId} className="hover:bg-orange-50/50 transition-colors">
                <td className="px-4 py-3 whitespace-nowrap">
                  <ShortIdBadge id={catId} />
                </td>
                <td className="px-4 py-3 text-[13px] text-slate-900 font-semibold whitespace-nowrap">
                  {c.name}
                </td>
                <td className="px-4 py-3 text-[12px] text-slate-500 max-w-[300px] truncate" title={c.description || ''}>
                  {c.description || '—'}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onGoToSubCategories?.(catId)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    title="Chuyển sang xem danh mục con của danh mục này"
                  >
                    <FileTextIcon className="w-3.5 h-3.5 text-orange-600 flex-shrink-0" />
                    <span>Xem danh mục con →</span>
                  </button>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-1.5">
                    <SmBtn onClick={() => openEdit(c)}>Sửa</SmBtn>
                    <SmBtn onClick={() => del(c)} danger>
                      Xóa
                    </SmBtn>
                  </div>
                </td>
              </tr>
            );
          })
        )}
      </Table>

      {modal && (
        <StandardModal
          title={modal === 'create' ? 'Tạo danh mục sự cố mới' : 'Chỉnh sửa danh mục sự cố'}
          onClose={() => setModal(null)}
          onSave={save}
          saveLabel="Lưu danh mục"
          saving={saving}
          error={actionError}
        >
          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Tên danh mục sự cố <span className="text-red-500">*</span>
            </label>
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="VD: Ổ gà / Mặt đường"
              className={inpModal}
            />
          </div>

          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Mô tả chi tiết
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Mô tả phạm vi, phân loại của danh mục sự cố này..."
              className={inpModal}
            />
          </div>
        </StandardModal>
      )}
    </div>
  );
}

// ── 2. SubCategory Management ─────────────────────────────────────────────────
function SubCategoryMgmt({
  initialCategoryId = '',
  onResetCategoryFilter,
}: {
  initialCategoryId?: string;
  onResetCategoryFilter?: () => void;
}) {
  const [subs, setSubs] = useState<AdminSubCategory[]>([]);
  const [cats, setCats] = useState<AdminCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<'create' | 'edit' | null>(null);
  const [sel, setSel] = useState<AdminSubCategory | null>(null);

  // Filters
  const [selectedCatId, setSelectedCatId] = useState<string>(initialCategoryId);
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [actionError, setActionError] = useState('');

  // Form
  const [form, setForm] = useState<{
    categoryId: string;
    name: string;
    description: string;
    sla: number;
    priority: SubCategoryPriority;
    defaultLevel: ManagementLevel;
    isActive: boolean;
  }>({
    categoryId: '',
    name: '',
    description: '',
    sla: 24,
    priority: 'LOW',
    defaultLevel: 'WARD',
    isActive: true,
  });

  useEffect(() => {
    if (initialCategoryId) {
      setSelectedCatId(initialCategoryId);
    }
  }, [initialCategoryId]);

  async function fetchData() {
    setLoading(true);
    setActionError('');
    try {
      const [subsData, catsData] = await Promise.all([
        getAllSubCategories().catch((e) => {
          console.warn('Lỗi khi tải sub-categories:', e);
          return [] as AdminSubCategory[];
        }),
        getAdminCategories().catch((e) => {
          console.warn('Lỗi khi tải categories:', e);
          return [] as AdminCategory[];
        }),
      ]);

      setSubs(subsData || []);
      setCats(catsData || []);
    } catch (err: any) {
      console.warn('Lỗi khi tải dữ liệu SubCategory:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  const categoryMap = useMemo(() => {
    return cats.reduce<Record<string, string>>((acc, c) => {
      const id = c.id || c.categoryId || '';
      if (id) acc[id] = c.name;
      return acc;
    }, {});
  }, [cats]);

  function openCreate() {
    setForm({
      categoryId: selectedCatId || cats[0]?.id || cats[0]?.categoryId || '',
      name: '',
      description: '',
      sla: 0,
      priority: 'LOW',
      defaultLevel: 'WARD',
      isActive: true,
    });
    setSel(null);
    setActionError('');
    setModal('create');
  }

  function openEdit(s: AdminSubCategory) {
    setForm({
      categoryId: s.categoryId || '',
      name: s.name || '',
      description: s.description || '',
      sla: s.sla ?? 0,
      priority: (s.priority as SubCategoryPriority) || 'LOW',
      defaultLevel: normalizeManagementLevel(s.defaultLevel),
      isActive: (s.isActive ?? s.active) !== false,
    });
    setSel(s);
    setActionError('');
    setModal('edit');
  }

  async function save() {
    if (!form.categoryId) {
      setActionError('Vui lòng chọn danh mục chính');
      return;
    }
    if (!form.name.trim() || form.name.trim().length < 2) {
      setActionError('Vui lòng nhập tên danh mục con (tối thiểu 2 ký tự)');
      return;
    }
    if (form.name.trim().length > 150) {
      setActionError('Tên danh mục con không được vượt quá 150 ký tự');
      return;
    }

    setSaving(true);
    setActionError('');

    try {
      if (modal === 'create') {
        const created = await createSubCategory({
          categoryId: form.categoryId,
          name: form.name.trim(),
          description: form.description.trim(),
          sla: Number(form.sla) || 0,
          priority: form.priority || 'LOW',
          defaultLevel: form.defaultLevel || 'WARD',
          isActive: form.isActive,
        });
        setSubs((prev) => [created, ...prev]);
      } else if (sel) {
        const targetId = sel.subCategoryId;
        const updated = await updateSubCategory(targetId, {
          categoryId: form.categoryId,
          name: form.name.trim(),
          description: form.description.trim(),
          sla: Number(form.sla) || 0,
          priority: form.priority || 'LOW',
          defaultLevel: form.defaultLevel || 'WARD',
          isActive: form.isActive,
        });
        setSubs((prev) =>
          prev.map((x) =>
            x.subCategoryId === targetId
              ? { ...x, ...updated, ...form, active: form.isActive }
              : x,
          ),
        );
      }
      setModal(null);
    } catch (err: any) {
      const msg =
        err instanceof ApiError ? err.message : 'Không thể lưu danh mục con. Vui lòng thử lại.';
      setActionError(msg);
    } finally {
      setSaving(false);
    }
  }

  async function del(s: AdminSubCategory) {
    if (!s.subCategoryId) return;
    if (
      !window.confirm(
        `Bạn có chắc muốn xóa danh mục con "${s.name}" không?\n\nLưu ý: Các Quy trình xử lý mẫu đang kích hoạt có chứa "${s.name}" sẽ tự động chuyển về trạng thái tạm tắt.`
      )
    ) {
      return;
    }

    try {
      await deleteSubCategory(s.subCategoryId);
      setSubs((prev) => prev.filter((x) => x.subCategoryId !== s.subCategoryId));
    } catch (err: any) {
      alert(err instanceof ApiError ? err.message : 'Xóa danh mục con thất bại.');
    }
  }

  const filteredSubs = useMemo(() => {
    const q = searchQuery.trim();
    return subs.filter((s) => {
      if (selectedCatId && s.categoryId !== selectedCatId) return false;
      if (
        priorityFilter !== 'ALL' &&
        (s.priority || 'LOW').toUpperCase() !== priorityFilter.toUpperCase()
      ) {
        return false;
      }
      const isActive = (s.isActive ?? s.active) !== false;
      if (statusFilter === 'ACTIVE' && !isActive) return false;
      if (statusFilter === 'INACTIVE' && isActive) return false;

      if (q) {
        const catName = categoryMap[s.categoryId] || '';
        const match =
          matchesSearch(s.subCategoryId, q) ||
          matchesSearch(s.name, q) ||
          matchesSearch(s.description, q) ||
          matchesSearch(catName, q);
        if (!match) return false;
      }
      return true;
    });
  }, [subs, selectedCatId, priorityFilter, statusFilter, searchQuery, categoryMap]);

  return (
    <div className="space-y-4">
      {/* Filters and Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 border border-gray-200 rounded-2xl shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search box */}
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm mã, tên, mô tả hoặc danh mục..."
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 focus:bg-white w-60"
          />

          {/* Category Dropdown */}
          <select
            value={selectedCatId}
            onChange={(e) => setSelectedCatId(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="">Tất cả danh mục chính ({cats.length})</option>
            {cats.map((c) => {
              const cid = c.id || c.categoryId || '';
              return (
                <option key={cid} value={cid}>
                  {c.name}
                </option>
              );
            })}
          </select>

          {/* Priority Dropdown */}
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="ALL">Mọi độ ưu tiên</option>
            <option value="LOW">Thấp</option>
            <option value="MEDIUM">Trung bình</option>
            <option value="HIGH">Cao</option>
          </select>

          {/* Status Dropdown */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="ALL">Mọi trạng thái</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="INACTIVE">Tạm ngưng</option>
          </select>

          {(selectedCatId || priorityFilter !== 'ALL' || statusFilter !== 'ALL' || searchQuery) && (
            <button
              onClick={() => {
                setSelectedCatId('');
                setPriorityFilter('ALL');
                setStatusFilter('ALL');
                setSearchQuery('');
                if (onResetCategoryFilter) onResetCategoryFilter();
              }}
              className="text-[11px] text-red-600 hover:text-red-700 font-semibold px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <p className="text-[12px] text-gray-500 font-medium">
            {filteredSubs.length} / {subs.length} danh mục con
          </p>
          <button
            onClick={fetchData}
            disabled={loading}
            className="text-[11px] text-orange-600 hover:text-orange-700 font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Đang tải...' : '↻ Làm mới'}
          </button>
          <CTA onClick={openCreate} label="+ Thêm danh mục con" />
        </div>
      </div>

      {/* SubCategory Table */}
      <Table
        headers={[
          'Mã',
          'Tên danh mục con',
          'Danh mục sự cố',
          'Cấp mặc định',
          'SLA (giờ)',
          'Độ ưu tiên',
          'Trạng thái',
          'Thao tác',
        ]}
      >
        {filteredSubs.length === 0 ? (
          <tr>
            <td colSpan={8} className="px-4 py-8 text-center text-gray-400 text-[13px]">
              {loading
                ? 'Đang tải dữ liệu danh mục con...'
                : 'Không tìm thấy danh mục con nào phù hợp.'}
            </td>
          </tr>
        ) : (
          filteredSubs.map((s) => {
            const catName = categoryMap[s.categoryId] || s.categoryId || '—';
            const isActive = (s.isActive ?? s.active) !== false;
            const slaHours = s.sla ?? 0;

            return (
              <tr key={s.subCategoryId} className="hover:bg-orange-50/50 transition-colors">
                <td className="px-4 py-3 whitespace-nowrap">
                  <ShortIdBadge id={s.subCategoryId} />
                </td>
                <td className="px-4 py-3 min-w-[220px] max-w-[300px]">
                  <div className="text-[13px] text-slate-900 font-semibold truncate" title={s.name}>
                    {s.name}
                  </div>
                  {s.description && (
                    <div
                      className="text-[11px] text-slate-400 truncate mt-0.5"
                      title={s.description}
                    >
                      {s.description}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <CategoryPill name={catName} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <DeptLevelBadge level={s.defaultLevel || 'WARD'} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span
                    className={`inline-flex items-center whitespace-nowrap tabular-nums font-mono-cf px-2.5 py-0.5 rounded-full border text-[11px] font-bold leading-4 ${
                      slaHours > 0
                        ? 'bg-orange-50 text-orange-700 border-orange-200'
                        : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    {slaHours}h
                  </span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <PriorityBadge priority={s.priority || 'LOW'} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <ActiveStatusBadge active={isActive} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-1.5">
                    <SmBtn onClick={() => openEdit(s)}>Sửa</SmBtn>
                    <SmBtn onClick={() => del(s)} danger>
                      Xóa
                    </SmBtn>
                  </div>
                </td>
              </tr>
            );
          })
        )}
      </Table>

      {/* Modal Create/Edit SubCategory */}
      {modal && (
        <StandardModal
          title={modal === 'create' ? 'Tạo danh mục con mới' : 'Chỉnh sửa danh mục con'}
          onClose={() => setModal(null)}
          onSave={save}
          saveLabel="Lưu danh mục con"
          saving={saving}
          error={actionError}
        >
          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Thuộc danh mục sự cố <span className="text-red-500">*</span>
            </label>
            <select
              value={form.categoryId}
              onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
              className={inpModal}
            >
              <option value="">-- Chọn danh mục sự cố --</option>
              {cats.map((c) => {
                const cid = c.id || c.categoryId || '';
                return (
                  <option key={cid} value={cid}>
                    {c.name}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Tên danh mục con <span className="text-red-500">*</span>
            </label>
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="VD: Đèn đường không sáng, Hư hỏng nắp hố ga..."
              className={inpModal}
            />
          </div>

          {modal === 'edit' && (
            <div className="space-y-1.5">
              <label className="text-[12px] font-semibold text-slate-600  flex items-center justify-between">
                <span>Thời hạn SLA (giờ)</span>
                <span className="text-[10px] font-normal text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded">
                  Tự động tính từ các bước
                </span>
              </label>
              <div className="bg-gray-100 border border-gray-200 rounded-xl px-3 py-2 text-[12px] text-gray-700 font-semibold">
                {form.sla ?? 0} giờ
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Độ ưu tiên
            </label>
            <select
              value={form.priority}
              onChange={(e) =>
                setForm((f) => ({ ...f, priority: e.target.value as SubCategoryPriority }))
              }
              className={inpModal}
            >
              <option value="LOW">Thấp</option>
              <option value="MEDIUM">Trung bình</option>
              <option value="HIGH">Cao</option>
            </select>
          </div>

          <div className={`space-y-1.5 ${modal === 'edit' ? 'col-span-2' : ''}`}>
            <label className="text-[12px] font-semibold text-slate-600 ">
              Cấp xử lý mặc định <span className="text-red-500">*</span>
            </label>
            <select
              value={form.defaultLevel}
              onChange={(e) =>
                setForm((f) => ({ ...f, defaultLevel: e.target.value as ManagementLevel }))
              }
              className={inpModal}
            >
              <option value="WARD">Cấp Phường / Xã (WARD)</option>
              <option value="CITY">Cấp Thành phố (CITY)</option>
              <option value="THIRD_PARTY">Đơn vị bên thứ 3 (THIRD_PARTY)</option>
            </select>
          </div>

          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Mô tả chi tiết
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Mô tả cụ thể dạng sự cố thuộc danh mục con này..."
              className={inpModal}
            />
          </div>

          <div className="col-span-2 space-y-2 pt-1">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="subCatActive"
                checked={form.isActive}
                onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                className="w-4 h-4 text-orange-600 rounded border-gray-300 focus:ring-orange-500 cursor-pointer"
              />
              <label
                htmlFor="subCatActive"
                className="text-[12px] text-gray-700 font-medium cursor-pointer"
              >
                Đang hoạt động (Kích hoạt danh mục con này)
              </label>
            </div>
            {!form.isActive && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
                Lưu ý: Tắt danh mục con này sẽ tự động tạm tắt mọi Quy trình xử lý mẫu đang kích hoạt có chứa nó.
              </p>
            )}
          </div>
        </StandardModal>
      )}
    </div>
  );
}

// ── 2b. Specialty Management (Chuyên môn kỹ thuật — Giai đoạn 1 V46) ──────────
function SpecialtyMgmt() {
  const [items, setItems] = useState<SpecialtyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<'create' | 'edit' | null>(null);
  const [sel, setSel] = useState<SpecialtyItem | null>(null);
  const [form, setForm] = useState({
    name: '',
    description: '',
    isActive: true,
  });
  const [actionError, setActionError] = useState('');
  const [searchSpec, setSearchSpec] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive'>('all');

  async function fetchSpecialties() {
    setLoading(true);
    setActionError('');
    try {
      const data = await getSpecialties(false);
      setItems(data);
    } catch (err: any) {
      console.warn('Lỗi tải danh sách chuyên môn:', err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchSpecialties();
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchSpec.trim();
    return items.filter((sp) => {
      const isAct = sp.isActive !== false;
      if (filterStatus === 'active' && !isAct) return false;
      if (filterStatus === 'inactive' && isAct) return false;
      if (q) {
        return (
          matchesSearch(sp.specialtyId, q) ||
          matchesSearch(sp.name, q) ||
          matchesSearch(sp.description, q)
        );
      }
      return true;
    });
  }, [items, searchSpec, filterStatus]);

  function openCreate() {
    setForm({ name: '', description: '', isActive: true });
    setSel(null);
    setActionError('');
    setModal('create');
  }

  function openEdit(sp: SpecialtyItem) {
    setForm({
      name: sp.name || '',
      description: sp.description || '',
      isActive: sp.isActive !== false,
    });
    setSel(sp);
    setActionError('');
    setModal('edit');
  }

  async function save() {
    const cleanName = form.name.trim().replace(/\s+/g, ' ');
    if (!cleanName || cleanName.length < 2) {
      setActionError('Vui lòng nhập tên chuyên môn (tối thiểu 2 ký tự).');
      return;
    }

    setSaving(true);
    setActionError('');
    try {
      if (modal === 'create') {
        const created = await createSpecialty({
          name: cleanName,
          description: form.description.trim(),
          isActive: form.isActive,
        });
        setItems((prev) => [created, ...prev]);
      } else if (sel) {
        const updated = await updateSpecialty(sel.specialtyId, {
          name: cleanName,
          description: form.description.trim(),
          isActive: form.isActive,
        });
        setItems((prev) =>
          prev.map((x) => (x.specialtyId === sel.specialtyId ? { ...x, ...updated } : x))
        );
      }
      setModal(null);
    } catch (err: any) {
      setActionError(
        err instanceof ApiError ? err.message : 'Không thể lưu chuyên môn. Vui lòng thử lại.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function del(sp: SpecialtyItem) {
    if (!window.confirm(`Bạn có chắc muốn xóa mềm chuyên môn "${sp.name}" không?`)) return;
    try {
      await deleteSpecialty(sp.specialtyId);
      setItems((prev) => prev.filter((x) => x.specialtyId !== sp.specialtyId));
    } catch (err: any) {
      alert(err instanceof ApiError ? err.message : 'Xóa chuyên môn thất bại.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 border border-gray-200 rounded-2xl shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={searchSpec}
            onChange={(e) => setSearchSpec(e.target.value)}
            placeholder="Tìm theo mã, tên chuyên môn, mô tả..."
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 focus:bg-white w-64"
          />

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | 'active' | 'inactive')}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="inactive">Đã tắt</option>
          </select>

          {(searchSpec || filterStatus !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchSpec('');
                setFilterStatus('all');
              }}
              className="text-[11px] text-red-600 hover:text-red-700 font-semibold px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <p className="text-[12px] text-gray-500 font-medium">
            {filteredItems.length} / {items.length} chuyên môn
          </p>
          <button
            type="button"
            onClick={fetchSpecialties}
            disabled={loading}
            className="text-[11px] text-orange-600 hover:text-orange-700 font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Đang tải...' : '↻ Làm mới'}
          </button>
          <CTA onClick={openCreate} label="+ Thêm chuyên môn" />
        </div>
      </div>

      <Table headers={['Mã', 'Tên chuyên môn', 'Mô tả', 'Trạng thái', 'Thao tác']}>
        {filteredItems.length === 0 ? (
          <tr>
            <td colSpan={5} className="px-4 py-8 text-center text-gray-400 text-[13px]">
              {loading ? 'Đang tải danh sách chuyên môn...' : 'Chưa có chuyên môn nào phù hợp.'}
            </td>
          </tr>
        ) : (
          filteredItems.map((sp) => (
            <tr key={sp.specialtyId} className="hover:bg-orange-50/50 transition-colors">
              <td className="px-4 py-3 whitespace-nowrap">
                <ShortIdBadge id={sp.specialtyId} />
              </td>
              <td className="px-4 py-3 text-[13px] text-slate-900 font-semibold min-w-[200px]">
                {sp.name}
              </td>
              <td className="px-4 py-3 text-[12px] text-slate-500 max-w-[360px]">
                {sp.description || '—'}
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                <ActiveStatusBadge active={sp.isActive !== false} inactiveLabel="Đã tắt" />
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                <div className="flex items-center gap-1.5">
                  <SmBtn onClick={() => openEdit(sp)}>Sửa</SmBtn>
                  <SmBtn onClick={() => del(sp)} danger>
                    Xóa
                  </SmBtn>
                </div>
              </td>
            </tr>
          ))
        )}
      </Table>

      {modal && (
        <StandardModal
          title={modal === 'create' ? 'Tạo chuyên môn mới' : 'Chỉnh sửa chuyên môn'}
          onClose={() => setModal(null)}
          onSave={save}
          saveLabel="Lưu chuyên môn"
          saving={saving}
          error={actionError}
        >
          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600">
              Tên chuyên môn <span className="text-red-500">*</span>
            </label>
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="VD: Cưa cắt cây xanh, Xử lý điện trung thế, Thông cống thoát nước..."
              className={inpModal}
            />
          </div>

          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600">Mô tả chi tiết</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Mô tả phạm vi công việc của đội có chuyên môn này..."
              className={inpModal}
            />
          </div>

          <div className="col-span-2 flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="specialtyActive"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="w-4 h-4 text-orange-600 rounded border-gray-300 focus:ring-orange-500 cursor-pointer"
            />
            <label htmlFor="specialtyActive" className="text-[12px] text-gray-700 font-medium cursor-pointer">
              Đang hoạt động (cho phép gán vào Bước xử lý và Đội)
            </label>
          </div>
        </StandardModal>
      )}
    </div>
  );
}

// ── 3. Department Management ──────────────────────────────────────────────────
function DepartmentMgmt() {
  const [depts, setDepts] = useState<DepartmentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<'create' | 'edit' | null>(null);
  const [sel, setSel] = useState<DepartmentItem | null>(null);
  const [form, setForm] = useState<{
    name: string;
    managementLevel: ManagementLevel;
    contactEmail: string;
    phoneNumber: string;
    isActive: boolean;
  }>({
    name: '',
    managementLevel: 'WARD',
    contactEmail: '',
    phoneNumber: '',
    isActive: true,
  });
  const [actionError, setActionError] = useState('');

  // Bộ lọc
  const [searchDept, setSearchDept] = useState('');
  const [filterActive, setFilterActive] = useState<string>('all');
  const [filterLevel, setFilterLevel] = useState<'ALL' | ManagementLevel>('ALL');

  async function fetchDepts() {
    setLoading(true);
    setActionError('');
    try {
      const res = await getDepartments({
        activeOnly: filterActive === 'active' ? true : undefined,
        page: 0,
        size: 100,
      });

      if (Array.isArray(res)) {
        setDepts(res);
      } else if (res && Array.isArray(res.content)) {
        setDepts(res.content);
      } else {
        setDepts([]);
      }
    } catch (err: any) {
      console.warn('Lỗi khi tải danh sách cơ quan từ API:', err);
      setDepts([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDepts();
  }, [filterActive]);

  const filteredDepts = useMemo(() => {
    const q = searchDept.trim();
    return depts.filter((d) => {
      const isAct = d.isActive !== false;
      if (filterActive === 'active' && !isAct) return false;
      if (filterActive === 'inactive' && isAct) return false;
      const lvl = normalizeManagementLevel(d.managementLevel || d.level);
      if (filterLevel !== 'ALL' && lvl !== filterLevel) return false;

      if (q) {
        const match =
          matchesSearch(d.departmentId, q) ||
          matchesSearch(d.name, q) ||
          matchesSearch(d.contactEmail, q) ||
          matchesSearch(d.phoneNumber, q) ||
          matchesSearch(formatDepartmentLevel(lvl), q);
        if (!match) return false;
      }
      return true;
    });
  }, [depts, searchDept, filterActive, filterLevel]);

  function openCreate() {
    setForm({
      name: '',
      managementLevel: 'WARD',
      contactEmail: '',
      phoneNumber: '',
      isActive: true,
    });
    setSel(null);
    setActionError('');
    setModal('create');
  }

  async function openEdit(d: DepartmentItem) {
    const targetId = d.departmentId || '';
    setActionError('');
    setSel(d);
    const resolvedLevel = normalizeManagementLevel(d.managementLevel || d.level);
    setForm({
      name: d.name || '',
      managementLevel: resolvedLevel,
      contactEmail: d.contactEmail || '',
      phoneNumber: d.phoneNumber || '',
      isActive: d.isActive !== false,
    });
    setModal('edit');

    if (targetId) {
      try {
        const detail = await getDepartmentById(targetId);
        if (detail) {
          setForm({
            name: detail.name || d.name || '',
            managementLevel: normalizeManagementLevel(
              detail.managementLevel || detail.level || resolvedLevel
            ),
            contactEmail: detail.contactEmail || d.contactEmail || '',
            phoneNumber: detail.phoneNumber || d.phoneNumber || '',
            isActive: detail.isActive !== false,
          });
        }
      } catch (err) {
        console.warn('Lỗi khi tải chi tiết cơ quan:', err);
      }
    }
  }

  async function save() {
    if (!form.name.trim() || form.name.trim().length < 2) {
      setActionError('Vui lòng nhập tên cơ quan phụ trách (tối thiểu 2 ký tự)');
      return;
    }
    if (!form.contactEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
      setActionError('Email liên hệ không đúng định dạng');
      return;
    }
    const cleanPhone = form.phoneNumber.replace(/\s/g, '').trim();
    if (!cleanPhone || !/^0\d{9,10}$/.test(cleanPhone)) {
      setActionError('Số điện thoại cơ quan phải gồm 10–11 chữ số và bắt đầu bằng số 0');
      return;
    }

    setSaving(true);
    setActionError('');

    try {
      const targetLevel = form.managementLevel || 'WARD';
      if (modal === 'create') {
        const created = await createDepartment({
          name: form.name.trim(),
          managementLevel: targetLevel,
          contactEmail: form.contactEmail.trim(),
          phoneNumber: cleanPhone,
        });
        setDepts((prev) => [
          created || {
            ...form,
            name: form.name.trim(),
            managementLevel: targetLevel,
            level: targetLevel,
            contactEmail: form.contactEmail.trim(),
            phoneNumber: cleanPhone,
            departmentId: `D${Date.now()}`,
          },
          ...prev,
        ]);
      } else if (sel) {
        const targetId = sel.departmentId;
        const updated = await updateDepartment(targetId, {
          name: form.name.trim(),
          managementLevel: targetLevel,
          contactEmail: form.contactEmail.trim(),
          phoneNumber: cleanPhone,
          isActive: form.isActive,
        });
        setDepts((prev) =>
          prev.map((x) =>
            x.departmentId === targetId
              ? { ...x, ...updated, ...form, managementLevel: targetLevel, level: targetLevel }
              : x,
          ),
        );
      }
      setModal(null);
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Không thể lưu thông tin cơ quan. Vui lòng thử lại.';
      setActionError(msg);
    } finally {
      setSaving(false);
    }
  }

  async function del(d: DepartmentItem) {
    const targetId = d.departmentId;
    if (!targetId) return;

    if (!window.confirm(`Bạn có chắc muốn vô hiệu hóa cơ quan "${d.name}" không?`)) {
      return;
    }

    try {
      await deleteDepartment(targetId);
      setDepts((ds) =>
        ds.map((x) => (x.departmentId === targetId ? { ...x, isActive: false } : x)),
      );
    } catch (err: any) {
      alert(err instanceof ApiError ? err.message : 'Vô hiệu hóa cơ quan thất bại.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 border border-gray-200 rounded-2xl shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={searchDept}
            onChange={(e) => setSearchDept(e.target.value)}
            placeholder="Tìm theo mã, tên cơ quan, email, số điện thoại..."
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 focus:bg-white w-64"
          />

          <select
            value={filterLevel}
            onChange={(e) => setFilterLevel(e.target.value as 'ALL' | ManagementLevel)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="ALL">Mọi cấp quản lý</option>
            <option value="WARD">Cấp Phường / Xã</option>
            <option value="CITY">Cấp Thành phố</option>
            <option value="THIRD_PARTY">Đơn vị bên thứ 3</option>
          </select>

          <select
            value={filterActive}
            onChange={(e) => setFilterActive(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="active">Đang hoạt động</option>
            <option value="inactive">Tạm ngưng</option>
          </select>

          {(searchDept || filterActive !== 'all' || filterLevel !== 'ALL') && (
            <button
              onClick={() => {
                setSearchDept('');
                setFilterActive('all');
                setFilterLevel('ALL');
              }}
              className="text-[11px] text-red-600 hover:text-red-700 font-semibold px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <p className="text-[12px] text-gray-500 font-medium">
            {filteredDepts.length} / {depts.length} cơ quan phụ trách
          </p>
          <button
            onClick={fetchDepts}
            disabled={loading}
            className="text-[11px] text-orange-600 hover:text-orange-700 font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Đang tải...' : '↻ Làm mới'}
          </button>
          <CTA onClick={openCreate} label="+ Thêm cơ quan mới" />
        </div>
      </div>

      <Table
        headers={[
          'Mã',
          'Tên cơ quan phụ trách',
          'Cấp quản lý',
          'Email liên hệ',
          'Số điện thoại',
          'Cán bộ / Đội',
          'Trạng thái',
          'Thao tác',
        ]}
      >
        {filteredDepts.length === 0 ? (
          <tr>
            <td colSpan={8} className="px-4 py-8 text-center text-gray-400 text-[13px]">
              {loading ? 'Đang tải danh sách cơ quan...' : 'Không tìm thấy cơ quan nào phù hợp.'}
            </td>
          </tr>
        ) : (
          filteredDepts.map((d) => (
            <tr key={d.departmentId} className="hover:bg-orange-50/50 transition-colors">
              <td className="px-4 py-3 whitespace-nowrap">
                <ShortIdBadge id={d.departmentId} />
              </td>
              <td className="px-4 py-3 text-[13px] text-slate-900 font-semibold min-w-[200px] max-w-[260px] truncate" title={d.name}>
                {d.name}
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                <DeptLevelBadge level={d.managementLevel || d.level || 'WARD'} />
              </td>
              <td className="px-4 py-3 font-mono-cf text-[11px] text-slate-500 whitespace-nowrap">
                {d.contactEmail}
              </td>
              <td className="px-4 py-3 font-mono-cf text-[11px] text-slate-500 whitespace-nowrap">
                {d.phoneNumber}
              </td>
              <td className="px-4 py-3 text-[11px] text-slate-600 font-medium whitespace-nowrap">
                {d.officerCount ?? 0} cán bộ
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                <ActiveStatusBadge active={d.isActive !== false} inactiveDanger />
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                <div className="flex items-center gap-1.5">
                  <SmBtn onClick={() => openEdit(d)}>Sửa</SmBtn>
                  <SmBtn onClick={() => del(d)} danger>
                    Tạm ngưng
                  </SmBtn>
                </div>
              </td>
            </tr>
          ))
        )}
      </Table>

      {modal && (
        <StandardModal
          title={modal === 'create' ? 'Tạo cơ quan phụ trách mới' : 'Chỉnh sửa cơ quan phụ trách'}
          onClose={() => setModal(null)}
          onSave={save}
          saveLabel="Lưu cơ quan"
          saving={saving}
          error={actionError}
        >
          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Tên cơ quan phụ trách <span className="text-red-500">*</span>
            </label>
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="VD: UBND Phường Đức Nhuận hoặc Phòng Cây xanh"
              className={inpModal}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Cấp quản lý <span className="text-red-500">*</span>
            </label>
            <select
              value={form.managementLevel}
              onChange={(e) =>
                setForm((f) => ({ ...f, managementLevel: e.target.value as ManagementLevel }))
              }
              className={inpModal}
            >
              <option value="WARD">Cấp Phường / Xã (WARD)</option>
              <option value="CITY">Cấp Thành phố (CITY)</option>
              <option value="THIRD_PARTY">Đơn vị bên thứ 3 (THIRD_PARTY)</option>
            </select>
            {form.managementLevel === 'THIRD_PARTY' && (
              <p className="text-[10.5px] text-purple-700 leading-snug">
                Đơn vị bên thứ 3 chỉ được phép có tối đa 1 tài khoản Đội (STAFF) đang hoạt động.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Trạng thái
            </label>
            <select
              value={form.isActive ? 'ACTIVE' : 'INACTIVE'}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.value === 'ACTIVE' }))}
              className={inpModal}
            >
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="INACTIVE">Tạm ngưng</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Email liên hệ <span className="text-red-500">*</span>
            </label>
            <input
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))}
              placeholder="contact@quanlydothi.gov.vn"
              className={inpModal}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Số điện thoại <span className="text-red-500">*</span>
            </label>
            <input
              value={form.phoneNumber}
              onChange={(e) => setForm((f) => ({ ...f, phoneNumber: e.target.value }))}
              placeholder="028-3821-4567"
              className={inpModal}
            />
          </div>
        </StandardModal>
      )}
    </div>
  );
}

// ── 4. Routing Rule Management ────────────────────────────────────────────────
function RoutingMgmt({
  routingPrefill,
  onConsumeRoutingPrefill,
}: {
  routingPrefill?: RoutingPrefillProps | null;
  onConsumeRoutingPrefill?: () => void;
}) {
  const [allRules, setAllRules] = useState<RoutingRuleItem[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [zones, setZones] = useState<JurisdictionZoneItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<'create' | 'edit' | null>(null);
  const [sel, setSel] = useState<RoutingRuleItem | null>(null);
  const [form, setForm] = useState({
    categoryId: '',
    province: 'TP. Hồ Chí Minh',
    ward: '',
    departmentId: '',
    zoneId: '',
  });
  const [formWardList, setFormWardList] = useState<string[]>([]);
  const [loadingWards, setLoadingWards] = useState(false);
  const [actionError, setActionError] = useState('');

  // Tự động tải danh sách Phường/Xã theo Tỉnh/Thành phố được chọn trong Modal (chuẩn format TP. và P.)
  useEffect(() => {
    let active = true;
    const provObj = findProvince2025ByName(form.province) || VN_PROVINCES_2025[0];
    if (!provObj) {
      setFormWardList([]);
      return;
    }

    const defaultFormatted = provObj.defaultWards.map((w) => formatWardName(w));
    setFormWardList(defaultFormatted);
    setLoadingWards(true);

    getWardsForProvince2025(provObj)
      .then((wards) => {
        if (!active) return;
        const formatted = Array.from(new Set(wards.map((w) => formatWardName(w)).filter(Boolean)));
        setFormWardList(formatted);
      })
      .finally(() => {
        if (active) setLoadingWards(false);
      });

    return () => {
      active = false;
    };
  }, [form.province]);

  // Bộ lọc (100% lấy từ dữ liệu thực tế của API, không dùng mock)
  const [searchRule, setSearchRule] = useState('');
  const [filterDept, setFilterDept] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [filterProvince, setFilterProvince] = useState('ALL');
  const [filterWard, setFilterWard] = useState('ALL');
  const [filterScope, setFilterScope] = useState<'ALL' | 'GENERAL' | 'ZONE'>('ALL');

  // Load categories, departments & GIS jurisdiction zones on init
  useEffect(() => {
    async function loadDropdowns() {
      try {
        const cats = await getAdminCategories();
        setCategories(Array.isArray(cats) ? cats : []);
      } catch {
        setCategories([]);
      }

      try {
        const deptsRes = await getDepartments({ page: 0, size: 100 });
        if (Array.isArray(deptsRes)) {
          setDepartments(deptsRes);
        } else if (deptsRes && Array.isArray(deptsRes.content)) {
          setDepartments(deptsRes.content);
        } else {
          setDepartments([]);
        }
      } catch {
        setDepartments([]);
      }

      try {
        const zonesRes = await getJurisdictionZones({ page: 0, size: 200 });
        const list = Array.isArray(zonesRes?.content) ? zonesRes.content : [];
        setZones(list.filter((z) => z.active !== false));
      } catch {
        setZones([]);
      }
    }
    loadDropdowns();
  }, []);

  // Tự mở modal Tạo quy tắc định tuyến kèm sẵn Danh mục / Tỉnh-TP / Phường-Xã / Phân vùng GIS khi chuyển từ trang Hồ sơ Khác & Định tuyến
  useEffect(() => {
    if (!routingPrefill) return;
    const prov = routingPrefill.province
      ? formatProvinceName(routingPrefill.province)
      : 'TP. Hồ Chí Minh';
    const provObj = findProvince2025ByName(prov) || VN_PROVINCES_2025[0];
    const ward = routingPrefill.ward
      ? formatWardName(routingPrefill.ward)
      : provObj?.defaultWards?.[0]
      ? formatWardName(provObj.defaultWards[0])
      : '';
    setForm({
      categoryId: routingPrefill.categoryId || '',
      province: prov,
      ward,
      departmentId: '',
      zoneId: routingPrefill.zoneId || '',
    });
    setSel(null);
    setActionError('');
    setModal('create');
    onConsumeRoutingPrefill?.();
  }, [routingPrefill, onConsumeRoutingPrefill]);

  async function fetchRules() {
    setLoading(true);
    setActionError('');
    try {
      const res = await getRoutingRules({
        page: 0,
        size: 200,
      });

      if (Array.isArray(res)) {
        setAllRules(res);
      } else if (res && Array.isArray(res.content)) {
        setAllRules(res.content);
      } else {
        setAllRules([]);
      }
    } catch (err: any) {
      console.warn('Lỗi khi tải quy tắc định tuyến từ API:', err);
      setAllRules([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchRules();
  }, []);

  // Danh sách Tỉnh/Thành phố thực tế có trong Quy tắc định tuyến
  const provinceOptions = useMemo(() => {
    const map = new Map<string, string>();
    allRules.forEach((r) => {
      const p = (r.province || '').trim();
      if (!p) return;
      const key = normalizeLocationKey(p);
      if (key && !map.has(key)) map.set(key, p);
    });
    return Array.from(map.values());
  }, [allRules]);

  // Danh sách Phường/Xã hợp lệ có trong Quy tắc định tuyến (lọc theo Tỉnh/TP đã chọn, sắp xếp A→Z)
  const wardOptions = useMemo(() => {
    const map = new Map<string, string>();
    allRules.forEach((r) => {
      const p = (r.province || '').trim();
      const w = sanitizeAdminWard(r.ward);
      if (!w) return;
      if (filterProvince !== 'ALL' && !matchesLocation(p, filterProvince)) return;
      const key = normalizeLocationKey(w);
      if (key && !map.has(key)) map.set(key, w);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [allRules, filterProvince]);

  // Lọc danh sách quy tắc định tuyến chính xác theo Từ khóa + Cơ quan + Danh mục + Tỉnh/TP + Phường/Xã + Phạm vi phân vùng
  const rules = useMemo(() => {
    const q = searchRule.trim();
    return allRules.filter((r) => {
      if (filterDept && r.departmentId !== filterDept) return false;
      if (filterCat && r.categoryId !== filterCat) return false;
      if (filterProvince !== 'ALL' && !matchesLocation(r.province, filterProvince)) return false;
      if (filterWard !== 'ALL' && !matchesLocation(r.ward, filterWard)) return false;
      if (filterScope === 'GENERAL' && r.zoneId) return false;
      if (filterScope === 'ZONE' && !r.zoneId) return false;

      if (q) {
        const ruleId = r.ruleId || r.id || '';
        const cat = categories.find((c) => (c.id || c.categoryId) === r.categoryId);
        const dept = departments.find((d) => d.departmentId === r.departmentId);
        const catDisplay = r.categoryName || cat?.name || r.categoryId || '';
        const deptDisplay = r.departmentName || dept?.name || r.departmentId || '';
        const zoneDisplay =
          r.zoneName ||
          (r.zoneId ? zones.find((z) => z.zoneId === r.zoneId)?.name || r.zoneId : 'Toàn phường');

        const match =
          matchesSearch(ruleId, q) ||
          matchesSearch(catDisplay, q) ||
          matchesSearch(deptDisplay, q) ||
          matchesSearch(r.province, q) ||
          matchesSearch(r.ward, q) ||
          matchesSearch(zoneDisplay, q);
        if (!match) return false;
      }
      return true;
    });
  }, [allRules, searchRule, filterDept, filterCat, filterProvince, filterWard, filterScope, categories, departments, zones]);

  function openCreate() {
    const defaultCat = categories[0]?.id || categories[0]?.categoryId || '';
    const defaultDept = departments[0]?.departmentId || '';
    const defaultProv = VN_PROVINCES_2025[0];
    const firstWard = defaultProv?.defaultWards?.[0] ? formatWardName(defaultProv.defaultWards[0]) : '';
    setForm({
      categoryId: defaultCat,
      province: formatProvinceName(defaultProv?.name || 'TP. Hồ Chí Minh'),
      ward: firstWard,
      departmentId: defaultDept,
      zoneId: '',
    });
    setSel(null);
    setActionError('');
    setModal('create');
  }

  async function openEdit(r: RoutingRuleItem) {
    const ruleId = r.ruleId || r.id || '';
    setActionError('');
    setSel(r);
    setForm({
      categoryId: r.categoryId || '',
      province: formatProvinceName(r.province || 'TP. Hồ Chí Minh'),
      ward: formatWardName(r.ward || ''),
      departmentId: r.departmentId || '',
      zoneId: r.zoneId || '',
    });
    setModal('edit');

    if (ruleId) {
      try {
        const detail = await getRoutingRuleById(ruleId);
        if (detail) {
          setForm({
            categoryId: detail.categoryId || r.categoryId || '',
            province: formatProvinceName(detail.province || r.province || 'TP. Hồ Chí Minh'),
            ward: formatWardName(detail.ward || r.ward || ''),
            departmentId: detail.departmentId || r.departmentId || '',
            zoneId: detail.zoneId || '',
          });
        }
      } catch (err) {
        console.warn('Lỗi tải chi tiết rule:', err);
      }
    }
  }

  async function save() {
    if (!form.categoryId) {
      setActionError('Vui lòng chọn loại sự cố / danh mục');
      return;
    }
    if (!form.departmentId) {
      setActionError('Vui lòng chọn cơ quan phụ trách');
      return;
    }
    if (!form.province.trim()) {
      setActionError('Vui lòng chọn Tỉnh / Thành phố');
      return;
    }
    if (!form.ward.trim()) {
      setActionError('Vui lòng chọn Phường / Xã');
      return;
    }

    const finalProvince = formatProvinceName(form.province.trim());
    const finalWard = formatWardName(form.ward.trim());
    const finalZoneId = form.zoneId.trim() ? form.zoneId.trim() : null;
    const matchedZoneObj = finalZoneId
      ? zones.find((z) => z.zoneId === finalZoneId) || null
      : null;

    setSaving(true);
    setActionError('');

    try {
      if (modal === 'create') {
        const created = await createRoutingRule({
          departmentId: form.departmentId,
          categoryId: form.categoryId,
          province: finalProvince,
          ward: finalWard,
          zoneId: finalZoneId,
        });
        setAllRules((prev) => [
          created || {
            ...form,
            province: finalProvince,
            ward: finalWard,
            zoneId: finalZoneId,
            zoneName: matchedZoneObj?.name || null,
            ruleId: `RR${Date.now()}`,
          },
          ...prev,
        ]);
      } else if (sel) {
        const targetId = sel.ruleId || sel.id || '';
        const updated = await updateRoutingRule(targetId, {
          departmentId: form.departmentId,
          categoryId: form.categoryId,
          province: finalProvince,
          ward: finalWard,
          zoneId: finalZoneId,
        });

        setAllRules((prev) =>
          prev.map((x) =>
            (x.ruleId || x.id) === targetId
              ? {
                  ...x,
                  ...updated,
                  ...form,
                  province: finalProvince,
                  ward: finalWard,
                  zoneId: updated?.zoneId !== undefined ? updated.zoneId : finalZoneId,
                  zoneName:
                    updated?.zoneName !== undefined
                      ? updated.zoneName
                      : matchedZoneObj?.name || null,
                }
              : x,
          ),
        );
      }
      setModal(null);
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Không thể lưu quy tắc. Vui lòng kiểm tra lại.';
      setActionError(msg);
    } finally {
      setSaving(false);
    }
  }

  async function del(r: RoutingRuleItem) {
    const targetId = r.ruleId || r.id || '';
    if (!targetId) return;

    if (!window.confirm('Bạn có chắc chắn muốn xóa quy tắc định tuyến này không?')) {
      return;
    }

    try {
      await deleteRoutingRule(targetId);
      setAllRules((prev) => prev.filter((x) => (x.ruleId || x.id) !== targetId));
    } catch (err: any) {
      alert(err instanceof ApiError ? err.message : 'Xóa quy tắc thất bại.');
    }
  }

  const hasFilter =
    Boolean(searchRule) ||
    Boolean(filterDept) ||
    Boolean(filterCat) ||
    filterProvince !== 'ALL' ||
    filterWard !== 'ALL' ||
    filterScope !== 'ALL';

  const selectedZoneObj = useMemo(
    () => (form.zoneId ? zones.find((z) => z.zoneId === form.zoneId) || null : null),
    [zones, form.zoneId]
  );

  const selectedZoneCatMapping = useMemo(() => {
    if (!selectedZoneObj || !form.categoryId) return null;
    return (
      selectedZoneObj.jurisdictions.find(
        (j) => j.categoryId === form.categoryId && j.active !== false
      ) || null
    );
  }, [selectedZoneObj, form.categoryId]);

  const selectedDeptObj = useMemo(
    () => departments.find((d) => d.departmentId === form.departmentId) || null,
    [departments, form.departmentId]
  );

  const selectedDeptLevel: ManagementLevel | null = selectedDeptObj
    ? normalizeManagementLevel(selectedDeptObj.managementLevel || selectedDeptObj.level)
    : null;

  const isZoneDeptLevelMismatch = Boolean(
    selectedZoneObj &&
      selectedZoneCatMapping &&
      selectedDeptLevel &&
      selectedDeptLevel !== selectedZoneCatMapping.managementLevel
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 bg-orange-50/70 border border-orange-200 rounded-xl px-4 py-3">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#ea580c"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
        <p className="text-[12px] text-gray-700">
          Quy tắc phân tuyến (V54): Ưu tiên khớp <strong>Phân vùng GIS (zoneId)</strong> trước, nếu không có sẽ tự động lùi về quy tắc chung <strong>Toàn phường (Danh mục + Tỉnh/TP + Phường/Xã)</strong> → <strong>Cơ quan phụ trách</strong>.
        </p>
      </div>

      {/* Filter bar (100% dữ liệu thực tế từ hệ thống) */}
      <div className="bg-white border border-gray-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          {/* Ô tìm kiếm từ khóa */}
          <input
            type="text"
            value={searchRule}
            onChange={(e) => setSearchRule(e.target.value)}
            placeholder="Tìm mã quy tắc, danh mục, cơ quan, địa bàn..."
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 focus:bg-white w-60"
          />

          {/* Lọc Cơ quan */}
          <select
            value={filterDept}
            onChange={(e) => setFilterDept(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="">Tất cả cơ quan ({departments.length})</option>
            {departments.map((d) => (
              <option key={d.departmentId} value={d.departmentId}>
                {d.name}
              </option>
            ))}
          </select>

          {/* Lọc Danh mục */}
          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="">Tất cả danh mục ({categories.length})</option>
            {categories.map((c) => (
              <option key={c.id || c.categoryId} value={c.id || c.categoryId}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Lọc Tỉnh / Thành phố thực tế */}
          <select
            value={filterProvince}
            onChange={(e) => {
              setFilterProvince(e.target.value);
              setFilterWard('ALL');
            }}
            className="bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="ALL">Tất cả Tỉnh / Thành phố ({provinceOptions.length})</option>
            {provinceOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          {/* Lọc Phường / Xã thực tế */}
          <select
            value={filterWard}
            onChange={(e) => setFilterWard(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="ALL">
              {filterProvince === 'ALL'
                ? `Tất cả Phường / Xã (${wardOptions.length})`
                : `Phường / Xã (${filterProvince}) (${wardOptions.length})`}
            </option>
            {wardOptions.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>

          {/* Lọc Phạm vi Phân vùng GIS */}
          <select
            value={filterScope}
            onChange={(e) => setFilterScope(e.target.value as 'ALL' | 'GENERAL' | 'ZONE')}
            className="bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-[12px] text-gray-700 outline-none focus:border-orange-500 cursor-pointer"
          >
            <option value="ALL">Tất cả phạm vi</option>
            <option value="GENERAL">Toàn phường (Chung)</option>
            <option value="ZONE">Theo phân vùng GIS</option>
          </select>

          {hasFilter && (
            <button
              onClick={() => {
                setSearchRule('');
                setFilterDept('');
                setFilterCat('');
                setFilterProvince('ALL');
                setFilterWard('ALL');
                setFilterScope('ALL');
              }}
              className="text-[11px] text-red-600 hover:text-red-700 font-semibold px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <p className="text-[12px] text-gray-500 font-medium">
            {rules.length} / {allRules.length} quy tắc
          </p>
          <button
            onClick={fetchRules}
            disabled={loading}
            className="text-[11px] text-orange-600 hover:text-orange-700 font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Đang tải...' : '↻ Làm mới'}
          </button>
          <CTA onClick={openCreate} label="+ Thêm quy tắc mới" />
        </div>
      </div>

      <Table
        headers={[
          'Mã',
          'Danh mục sự cố',
          'Tỉnh / Thành phố',
          'Phường / Xã',
          'Phân vùng GIS',
          'Cơ quan phụ trách',
          'Thao tác',
        ]}
      >
        {rules.length === 0 ? (
          <tr>
            <td colSpan={7} className="px-4 py-8 text-center text-gray-400 text-[13px]">
              {loading
                ? 'Đang tải danh sách quy tắc...'
                : 'Không tìm thấy quy tắc định tuyến nào phù hợp.'}
            </td>
          </tr>
        ) : (
          rules.map((r) => {
            const ruleId = r.ruleId || r.id || '—';
            const cat = categories.find((c) => (c.id || c.categoryId) === r.categoryId);
            const dept = departments.find((d) => d.departmentId === r.departmentId);
            const catDisplay = r.categoryName || cat?.name || r.categoryId;
            const deptDisplay = r.departmentName || dept?.name || r.departmentId;
            const resolvedZoneName =
              r.zoneName ||
              (r.zoneId ? zones.find((z) => z.zoneId === r.zoneId)?.name || `#${r.zoneId.slice(0, 8)}` : null);

            return (
              <tr key={ruleId} className="hover:bg-orange-50/50 transition-colors">
                <td className="px-4 py-3 whitespace-nowrap">
                  <ShortIdBadge id={ruleId} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <CategoryPill name={catDisplay} />
                </td>
                <td className="px-4 py-3 text-[12px] text-slate-600 whitespace-nowrap">
                  {r.province || '—'}
                </td>
                <td className="px-4 py-3 text-[12px] text-slate-700 font-medium max-w-[180px] truncate whitespace-nowrap" title={r.ward || ''}>
                  {r.ward || '—'}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {r.zoneId ? (
                    <span
                      title={resolvedZoneName || r.zoneId}
                      className="inline-flex items-center gap-1 max-w-[200px] px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"
                    >
                      <span className="truncate">{resolvedZoneName}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                      Toàn phường
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-[12px] text-orange-700 font-semibold max-w-[220px] truncate whitespace-nowrap" title={deptDisplay}>
                  {deptDisplay}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-1.5">
                    <SmBtn onClick={() => openEdit(r)}>Sửa</SmBtn>
                    <SmBtn onClick={() => del(r)} danger>
                      Xóa
                    </SmBtn>
                  </div>
                </td>
              </tr>
            );
          })
        )}
      </Table>

      {modal && (
        <StandardModal
          title={
            modal === 'create' ? 'Tạo quy tắc định tuyến mới' : 'Chỉnh sửa quy tắc định tuyến'
          }
          onClose={() => setModal(null)}
          onSave={save}
          saveLabel="Lưu quy tắc"
          saving={saving}
          error={actionError}
        >
          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Danh mục sự cố <span className="text-red-500">*</span>
            </label>
            <select
              value={form.categoryId}
              onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
              className={inpModal}
            >
              <option value="">-- Chọn danh mục sự cố --</option>
              {categories.map((c) => {
                const id = c.id || c.categoryId || '';
                return (
                  <option key={id} value={id}>
                    {c.name}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="space-y-1.5 col-span-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-[12px] font-semibold text-slate-600">
                Phân vùng GIS (tùy chọn — để trống = Toàn phường)
              </label>
              {form.zoneId && (
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, zoneId: '' }))}
                  className="text-[11px] font-semibold text-orange-600 hover:text-orange-700 underline cursor-pointer"
                >
                  Gỡ về Toàn phường
                </button>
              )}
            </div>
            <SearchableSelect
              value={form.zoneId}
              placeholder="— Toàn phường (Quy tắc chung theo địa giới hành chính) —"
              searchPlaceholder="Tìm tên hoặc mã phân vùng GIS (VD: Xa lo Ha Noi, Khu Cong nghe cao)..."
              emptyText="Không tìm thấy phân vùng GIS phù hợp"
              options={[
                { value: '', label: 'Toàn phường (Quy tắc chung — zoneId = null)' },
                ...(form.zoneId && !zones.some((z) => z.zoneId === form.zoneId)
                  ? [{ value: form.zoneId, label: `Phân vùng #${form.zoneId.slice(0, 8)}` }]
                  : []),
                ...zones.map((z) => {
                  const matchedCat = form.categoryId
                    ? z.jurisdictions.find((j) => j.categoryId === form.categoryId && j.active !== false)
                    : null;
                  const levelHint = matchedCat
                    ? `Cấp yêu cầu: ${formatDepartmentLevel(matchedCat.managementLevel)}`
                    : z.code
                    ? `Mã: ${z.code}`
                    : undefined;
                  return {
                    value: z.zoneId,
                    label: z.name,
                    searchHint: levelHint,
                  };
                }),
              ]}
              onChange={(val) => setForm((f) => ({ ...f, zoneId: val }))}
            />

            {selectedZoneObj && form.categoryId && (
              selectedZoneCatMapping ? (
                <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200 text-[11px]">
                  <span className="text-indigo-900 font-medium">
                    Phân cấp của khu vực <strong>{selectedZoneObj.name}</strong> cho danh mục này:
                  </span>
                  <DeptLevelBadge level={selectedZoneCatMapping.managementLevel} />
                </div>
              ) : (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 font-medium">
                  ⚠ Khu vực <strong>{selectedZoneObj.name}</strong> chưa được cấu hình phân cấp quản lý cho danh mục sự cố này trong bảng GIS (nếu lưu, máy chủ sẽ báo lỗi <code>ZONE_CATEGORY_JURISDICTION_NOT_FOUND</code>).
                </div>
              )
            )}
          </div>

          <div className="space-y-1.5 col-span-2">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Cơ quan phụ trách <span className="text-red-500">*</span>
            </label>
            <select
              value={form.departmentId}
              onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}
              className={inpModal}
            >
              <option value="">-- Chọn cơ quan phụ trách --</option>
              {departments.map((d) => {
                const lv = normalizeManagementLevel(d.managementLevel || d.level);
                const matchesZoneReq =
                  !selectedZoneCatMapping || selectedZoneCatMapping.managementLevel === lv;
                return (
                  <option key={d.departmentId} value={d.departmentId}>
                    {matchesZoneReq ? '' : '⚠ '}
                    {d.name} ({formatDepartmentLevel(lv)})
                  </option>
                );
              })}
            </select>
            {isZoneDeptLevelMismatch && selectedZoneCatMapping && selectedDeptLevel && (
              <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-[11px] text-red-700 font-medium">
                ⚠ Lệch cấp phòng ban: Khu vực này yêu cầu cơ quan{' '}
                <strong>{formatDepartmentLevel(selectedZoneCatMapping.managementLevel)}</strong>, nhưng phòng ban đang chọn thuộc{' '}
                <strong>{formatDepartmentLevel(selectedDeptLevel)}</strong> (máy chủ sẽ chặn <code>403 ROUTING_RULE_LEVEL_MISMATCH</code>).
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Tỉnh / Thành phố <span className="text-red-500">*</span>
            </label>
            <SearchableSelect
              value={form.province}
              placeholder="— Chọn Tỉnh / Thành phố —"
              searchPlaceholder="Nhập tên Tỉnh / Thành phố (VD: ho chi minh)..."
              emptyText="Không tìm thấy Tỉnh / Thành phố phù hợp"
              options={[
                ...(form.province &&
                !VN_PROVINCES_2025.some(
                  (p) => formatProvinceName(p.name) === form.province
                )
                  ? [{ value: form.province, label: form.province }]
                  : []),
                ...VN_PROVINCES_2025.map((p) => {
                  const formattedProv = formatProvinceName(p.name);
                  return {
                    value: formattedProv,
                    label: formattedProv,
                    searchHint: p.mergedFrom ? `Gồm: ${p.mergedFrom}` : undefined,
                  };
                }),
              ]}
              onChange={(val) => {
                const selectedProvName = formatProvinceName(val);
                const provObj = findProvince2025ByName(selectedProvName);
                const firstWard = provObj?.defaultWards?.[0]
                  ? formatWardName(provObj.defaultWards[0])
                  : '';
                setForm((f) => ({
                  ...f,
                  province: selectedProvName,
                  ward: firstWard,
                }));
              }}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-slate-600 ">
              Phường / Xã {loadingWards ? '(Đang tải...)' : ''} <span className="text-red-500">*</span>
            </label>
            <SearchableSelect
              value={form.ward}
              disabled={!form.province}
              loading={loadingWards}
              placeholder={
                !form.province
                  ? '— Chọn Tỉnh / Thành phố trước —'
                  : `— Chọn Phường / Xã (${form.province}) —`
              }
              searchPlaceholder="Nhập tên Phường / Xã (VD: duc nhuan, ben thanh)..."
              emptyText="Không tìm thấy Phường / Xã phù hợp"
              options={[
                ...(form.ward && !formWardList.includes(form.ward)
                  ? [{ value: form.ward, label: form.ward }]
                  : []),
                ...formWardList.map((w) => ({
                  value: w,
                  label: w,
                })),
              ]}
              onChange={(val) =>
                setForm((f) => ({ ...f, ward: formatWardName(val) }))
              }
            />
          </div>
        </StandardModal>
      )}
    </div>
  );
}

// ── Shared Standard Modal Component ──────────────────────────────────────────
const inpModal =
  'w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-[12px] text-gray-900 outline-none focus:border-orange-500 transition-colors';

function StandardModal({
  title,
  onClose,
  onSave,
  saveLabel = 'Lưu dữ liệu',
  saving,
  error,
  children,
}: {
  title: string;
  onClose: () => void;
  onSave: () => void;
  saveLabel?: string;
  saving?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white border border-gray-200 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl my-auto relative">
        {/* Modal Header */}
        <div className="relative px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-white">
          <div className="absolute top-0 left-0 right-0 h-[3px] bg-orange-500" />
          <h3 className="font-display text-[16px] font-bold text-slate-900">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 p-3 bg-red-50 border border-red-200 rounded-xl">
            <p className="text-[12px] text-red-600">{error}</p>
          </div>
        )}

        {/* Modal Content */}
        <div className="px-5 py-5 grid grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto bg-white">
          {children}

          {/* Modal Footer */}
          <div className="col-span-2 flex gap-3 pt-3 border-t border-slate-100 mt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-9 rounded-xl border border-slate-300 text-slate-600 text-[12px] font-semibold hover:bg-slate-50 hover:text-slate-800 transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onSave}
              className="flex-1 h-9 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-[12px] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Đang lưu...' : saveLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Table({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              {headers.map((h) => (
                <th
                  key={h}
                  className="px-4 py-3 text-[11px] font-semibold text-slate-500  whitespace-nowrap"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">{children}</tbody>
        </table>
      </div>
    </div>
  );
}

function CTA({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className="h-9 px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-[12px] transition-colors shadow-2xs cursor-pointer"
    >
      {label}
    </button>
  );
}

function SmBtn({
  onClick,
  children,
  danger,
  warn,
}: {
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
  warn?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-2.5 py-1 rounded-lg border text-[10px] font-semibold transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
        danger
          ? 'border-red-500/30 text-red-600 hover:bg-red-50'
          : warn
          ? 'border-amber-500/30 text-amber-600 hover:bg-amber-50'
          : 'border-gray-300 text-gray-600 hover:text-gray-800 hover:border-gray-400'
      }`}
    >
      {children}
    </button>
  );
}
