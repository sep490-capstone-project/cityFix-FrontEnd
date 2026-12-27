import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { message } from 'antd';
import { BuildingIcon } from '../components/Icons';
import { downloadCsvFile } from '../utils/exportFile';
import { formatVnDate } from '../utils/datetime';
import PageHeader, { PAGE_CONTAINER } from '../components/PageHeader';
import { ActiveStatusBadge, DeptLevelBadge } from '../components/StatusBadges';
import { SearchableSelect } from '../components';
import {
  getAdminUsers,
  createAdminUser,
  updateAdminUser,
  deleteAdminUser,
  AdminUser,
  getDepartments,
  DepartmentItem,
  formatDepartmentLevel,
  getSpecialties,
  SpecialtyItem,
  matchesSearch,
  ApiError,
  validateStrongPassword,
  PASSWORD_REQUIREMENT_TEXT,
} from '../services';
import {
  VN_PROVINCES_2025,
  Province2025,
  getWardsForProvince2025,
  findProvince2025ByName,
  formatWardName,
  formatProvinceName,
  formatStandardAddress,
} from '../constants/vnProvinces2025';

type ModalMode = 'view' | 'create' | 'edit' | null;

const ROLE_MAP: Record<string, { label: string; cls: string }> = {
  ADMIN: {
    label: 'Quản trị viên',
    cls: 'text-orange-700 bg-orange-50 border-orange-200',
  },
  MANAGER: {
    label: 'Quản lý điều phối',
    cls: 'text-orange-700 bg-orange-50 border-orange-200',
  },
  STAFF: {
    label: 'Cán bộ kỹ thuật',
    cls: 'text-slate-700 bg-slate-100 border-slate-200',
  },
  RESIDENT: {
    label: 'Người dân',
    cls: 'text-gray-600 bg-gray-50 border-gray-200',
  },
  CITIZEN: {
    label: 'Người dân',
    cls: 'text-gray-600 bg-gray-50 border-gray-200',
  },
  USER: {
    label: 'Người dân',
    cls: 'text-gray-600 bg-gray-50 border-gray-200',
  },
};

function extractUserRole(u: any): 'ADMIN' | 'MANAGER' | 'STAFF' | 'RESIDENT' {
  if (!u) return 'RESIDENT';
  let raw = '';
  if (typeof u.role === 'string' && u.role.trim()) {
    raw = u.role.trim();
  } else if (typeof u.roleName === 'string' && u.roleName.trim()) {
    raw = u.roleName.trim();
  } else if (u.role && typeof u.role === 'object') {
    raw = u.role.name || u.role.roleName || u.role.code || '';
  } else if (Array.isArray(u.roles) && u.roles.length > 0) {
    const firstRole = u.roles[0];
    raw =
      typeof firstRole === 'string'
        ? firstRole
        : firstRole?.name || firstRole?.roleName || firstRole?.code || '';
  }

  const upper = raw.toUpperCase();
  if (upper.includes('ADMIN')) return 'ADMIN';
  if (upper.includes('MANAGER')) return 'MANAGER';
  if (upper.includes('STAFF')) return 'STAFF';
  return 'RESIDENT';
}

function extractUserDepartmentIds(u: any): string[] {
  if (!u) return [];
  if (Array.isArray(u.departmentIds) && u.departmentIds.length > 0) {
    return u.departmentIds
      .map((d: any) => (typeof d === 'string' ? d : d?.departmentId || d?.id || ''))
      .filter(Boolean);
  }
  if (Array.isArray(u.departments) && u.departments.length > 0) {
    return u.departments
      .map((d: any) => (typeof d === 'string' ? d : d?.departmentId || d?.id || ''))
      .filter(Boolean);
  }
  if (u.departmentId && typeof u.departmentId === 'string' && u.departmentId.trim()) {
    return [u.departmentId.trim()];
  }
  return [];
}

function extractUserSpecialtyIds(u: any): string[] {
  if (!u) return [];
  if (Array.isArray(u.specialties) && u.specialties.length > 0) {
    return u.specialties
      .map((s: any) => (typeof s === 'string' ? s : s?.specialtyId || s?.id || ''))
      .filter(Boolean);
  }
  if (Array.isArray(u.specialtyIds) && u.specialtyIds.length > 0) {
    return u.specialtyIds.filter((x: any) => typeof x === 'string' && x.trim());
  }
  return [];
}

function extractUserSpecialties(
  u: any,
  allSpecialties: SpecialtyItem[],
): Array<{ specialtyId: string; name: string }> {
  if (!u) return [];
  if (Array.isArray(u.specialties) && u.specialties.length > 0) {
    return u.specialties
      .map((s: any) => {
        if (typeof s === 'string') {
          const found = allSpecialties.find((sp) => sp.specialtyId === s);
          return { specialtyId: s, name: found?.name || s };
        }
        const id = s?.specialtyId || s?.id || '';
        const name = s?.name || allSpecialties.find((sp) => sp.specialtyId === id)?.name || '';
        return id && name ? { specialtyId: id, name } : null;
      })
      .filter(Boolean) as Array<{ specialtyId: string; name: string }>;
  }
  if (Array.isArray(u.specialtyIds) && u.specialtyIds.length > 0) {
    return u.specialtyIds
      .map((id: string) => {
        const found = allSpecialties.find((sp) => sp.specialtyId === id);
        return found ? { specialtyId: id, name: found.name } : null;
      })
      .filter(Boolean) as Array<{ specialtyId: string; name: string }>;
  }
  return [];
}

function extractUserManagementLevel(u: any): 'WARD' | 'CITY' | null {
  const upper = String(u?.managementLevel || '').trim().toUpperCase();
  if (upper === 'CITY') return 'CITY';
  if (upper === 'WARD') return 'WARD';
  return null;
}

function getDeptLevel(d?: DepartmentItem): 'WARD' | 'CITY' | 'THIRD_PARTY' {
  const upper = String(d?.managementLevel || d?.level || '').trim().toUpperCase();
  if (upper === 'CITY') return 'CITY';
  if (upper === 'THIRD_PARTY') return 'THIRD_PARTY';
  return 'WARD';
}

const EMPTY_FORM = {
  fullName: '',
  email: '',
  password: '',
  phoneNumber: '',
  province: 'TP. Hồ Chí Minh',
  ward: '',
  address: '',
  role: 'STAFF',
  roleId: '',
  managementLevel: '' as '' | 'WARD' | 'CITY',
  status: 'ACTIVE',
  departmentId: '',
  departmentIds: [] as string[],
  specialtyIds: [] as string[],
  isAvailable: true,
};

export default function UserManagement() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [specialties, setSpecialties] = useState<SpecialtyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  // Bộ lọc (100% dữ liệu thực tế từ API)
  const [search, setSearch] = useState('');
  const [roleF, setRoleF] = useState<string>('all');
  const [deptF, setDeptF] = useState<string>('all');
  const [statusF, setStatusF] = useState<string>('all');

  const [deptSearch, setDeptSearch] = useState('');
  const [formError, setFormError] = useState('');
  const [availableWards, setAvailableWards] = useState<string[]>([]);
  const [loadingWards, setLoadingWards] = useState(false);

  const selectedProvinceObj = useMemo<Province2025 | undefined>(
    () => findProvince2025ByName(form.province),
    [form.province],
  );

  useEffect(() => {
    let active = true;
    if (!selectedProvinceObj) {
      setAvailableWards([]);
      return;
    }
    setAvailableWards(selectedProvinceObj.defaultWards);
    setLoadingWards(true);
    getWardsForProvince2025(selectedProvinceObj)
      .then((wards) => {
        if (active) setAvailableWards(wards);
      })
      .finally(() => {
        if (active) setLoadingWards(false);
      });
    return () => {
      active = false;
    };
  }, [selectedProvinceObj]);

  async function fetchUsers() {
    setLoading(true);
    try {
      const data = await getAdminUsers();
      setUsers(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('Lỗi khi tải users từ API:', err);
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }

  async function fetchDepartmentsList() {
    try {
      const res = await getDepartments({ page: 0, size: 100 });
      let list: DepartmentItem[] = [];
      if (Array.isArray(res)) {
        list = res;
      } else if (res && Array.isArray((res as any).content)) {
        list = (res as any).content;
      }
      setDepartments(list);
    } catch (err) {
      console.warn('Lỗi khi tải danh sách cơ quan:', err);
      setDepartments([]);
    }
  }

  async function fetchSpecialtiesList() {
    try {
      const list = await getSpecialties(true);
      setSpecialties(Array.isArray(list) ? list : []);
    } catch (err) {
      console.warn('Lỗi khi tải danh mục chuyên môn:', err);
      setSpecialties([]);
    }
  }

  useEffect(() => {
    fetchUsers();
    fetchDepartmentsList();
    fetchSpecialtiesList();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim();
    return users.filter((u) => {
      const userRole = extractUserRole(u).toUpperCase();
      if (roleF !== 'all') {
        if (roleF === 'CITIZEN' || roleF === 'RESIDENT') {
          if (userRole !== 'CITIZEN' && userRole !== 'RESIDENT' && userRole !== 'USER') {
            return false;
          }
        } else if (userRole !== roleF) {
          return false;
        }
      }

      const deptIds = extractUserDepartmentIds(u);
      if (deptF !== 'all') {
        if (deptF === 'UNASSIGNED') {
          if (deptIds.length > 0) return false;
        } else if (!deptIds.includes(deptF)) {
          return false;
        }
      }

      const userStatus = (u.status || 'ACTIVE').toUpperCase();
      if (statusF !== 'all') {
        if (statusF === 'ACTIVE' && userStatus !== 'ACTIVE') return false;
        if (statusF === 'BLOCKED' && userStatus === 'ACTIVE') return false;
      }

      if (q) {
        const userDeptNames = deptIds
          .map((id) => departments.find((d) => d.departmentId === id)?.name || '')
          .filter(Boolean)
          .join(' ');
        const uid = String(u.id || u.userId || '');
        const phone = u.phoneNumber || u.phone || '';

        const match =
          matchesSearch(u.fullName, q) ||
          matchesSearch(u.email, q) ||
          matchesSearch(phone, q) ||
          matchesSearch(userDeptNames, q) ||
          matchesSearch(u.province, q) ||
          matchesSearch(u.ward, q) ||
          matchesSearch(u.address, q) ||
          matchesSearch(uid, q);
        if (!match) return false;
      }
      return true;
    });
  }, [users, roleF, deptF, statusF, search, departments]);

  function toggleDept(deptId: string) {
    setForm((f) => {
      const exists = f.departmentIds.includes(deptId);
      const nextList = exists
        ? f.departmentIds.filter((id) => id !== deptId)
        : [...f.departmentIds, deptId];
      return {
        ...f,
        departmentIds: nextList,
        departmentId: nextList.length === 1 ? nextList[0] : nextList[0] || '',
      };
    });
    setFormError('');
  }

  function toggleSpecialty(specId: string) {
    setForm((f) => {
      const exists = f.specialtyIds.includes(specId);
      return {
        ...f,
        specialtyIds: exists
          ? f.specialtyIds.filter((id) => id !== specId)
          : [...f.specialtyIds, specId],
      };
    });
    setFormError('');
  }

  function openCreate() {
    setForm({
      ...EMPTY_FORM,
      managementLevel: '',
      departmentIds: [],
      specialtyIds: [],
      isAvailable: true,
    });
    setDeptSearch('');
    setSelected(null);
    setFormError('');
    setModal('create');
  }

  function openEdit(u: AdminUser) {
    const userRole = extractUserRole(u).toUpperCase();
    const deptIds = extractUserDepartmentIds(u);
    const matchedProvince = findProvince2025ByName(u.province);
    const mgrLevel =
      userRole === 'MANAGER' ? extractUserManagementLevel(u) || 'WARD' : '';
    setForm({
      fullName: u.fullName || '',
      email: u.email || '',
      password: '',
      phoneNumber: u.phoneNumber || u.phone || '',
      province: matchedProvince ? matchedProvince.name : u.province || 'TP. Hồ Chí Minh',
      ward: u.ward || '',
      address: u.address || '',
      role: userRole,
      roleId: u.roleId || '',
      managementLevel: mgrLevel,
      status: u.status || 'ACTIVE',
      departmentId: deptIds[0] || u.departmentId || '',
      departmentIds: deptIds,
      specialtyIds: extractUserSpecialtyIds(u),
      isAvailable: u.isAvailable !== false,
    });
    setDeptSearch('');
    setSelected(u);
    setFormError('');
    setModal('edit');
  }

  function openView(u: AdminUser) {
    setSelected(u);
    setModal('view');
  }

  async function saveUser() {
    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      setFormError('Vui lòng nhập họ và tên hợp lệ (tối thiểu 2 ký tự)');
      return;
    }
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFormError('Địa chỉ email không đúng định dạng');
      return;
    }
    if (modal === 'create') {
      const pwErr = validateStrongPassword(form.password);
      if (pwErr) {
        setFormError(pwErr);
        return;
      }
    } else if (form.password.trim()) {
      const pwErr = validateStrongPassword(form.password);
      if (pwErr) {
        setFormError(pwErr);
        return;
      }
    }
    const cleanPhone = form.phoneNumber.replace(/\s/g, '').trim();
    if (!cleanPhone || !/^0\d{9,10}$/.test(cleanPhone)) {
      setFormError('Số điện thoại phải gồm 10–11 chữ số và bắt đầu bằng số 0');
      return;
    }
    if (!form.province.trim()) {
      setFormError('Vui lòng chọn Tỉnh / Thành phố');
      return;
    }
    if (!form.ward.trim()) {
      setFormError('Vui lòng chọn Phường / Xã');
      return;
    }
    if (!form.address.trim()) {
      setFormError('Vui lòng nhập địa chỉ liên hệ (số nhà, tên đường)');
      return;
    }

    const isManagerRole = form.role === 'MANAGER';
    if (isManagerRole) {
      if (form.managementLevel !== 'WARD' && form.managementLevel !== 'CITY') {
        setFormError(
          'Tài khoản Quản lý điều phối (MANAGER) bắt buộc phải chọn Cấp quản lý: Cấp Phường/Xã (WARD) hoặc Cấp Thành phố (CITY).'
        );
        return;
      }
      if (form.managementLevel === 'WARD') {
        const hasCityDept = form.departmentIds.some((id) => {
          const dept = departments.find((d) => d.departmentId === id);
          return dept && getDeptLevel(dept) === 'CITY';
        });
        if (hasCityDept) {
          setFormError(
            'Quản lý điều phối Cấp Phường/Xã (WARD) chỉ được phụ trách cơ quan Cấp Phường/Xã hoặc Đơn vị bên thứ 3.'
          );
          return;
        }
      }
    }

    setSaving(true);
    setFormError('');

    try {
      const selectedDeptIds =
        form.role === 'MANAGER'
          ? form.departmentIds.filter(Boolean)
          : form.departmentId
          ? [form.departmentId]
          : [];

      const payloadDepartmentId = selectedDeptIds.length === 1 ? selectedDeptIds[0] : undefined;
      const payloadDepartmentIds = selectedDeptIds.length > 1 ? selectedDeptIds : undefined;
      const payloadManagementLevel: 'WARD' | 'CITY' | null = isManagerRole
        ? (form.managementLevel as 'WARD' | 'CITY')
        : null;

      const formattedProvince = formatProvinceName(form.province);
      const formattedWard = formatWardName(form.ward);
      const formattedAddress = formatStandardAddress(form.address);

      const normalizedEmail = form.email.trim().toLowerCase();
      const isStaffRole = form.role === 'STAFF';
      const resolvedSpecialties = isStaffRole
        ? form.specialtyIds
            .map((id) => specialties.find((sp) => sp.specialtyId === id))
            .filter(Boolean)
            .map((sp) => ({
              specialtyId: sp!.specialtyId,
              name: sp!.name,
              description: sp!.description,
              isActive: sp!.isActive,
            }))
        : [];

      if (modal === 'create') {
        const created = await createAdminUser({
          email: normalizedEmail,
          password: form.password,
          fullName: form.fullName,
          phoneNumber: form.phoneNumber,
          province: formattedProvince,
          ward: formattedWard,
          address: formattedAddress,
          roleId: form.roleId || undefined,
          role: form.role,
          managementLevel: payloadManagementLevel,
          departmentId: payloadDepartmentId,
          departmentIds: payloadDepartmentIds,
          status: form.status,
          ...(isStaffRole
            ? {
                specialtyIds: form.specialtyIds,
                isAvailable: form.isAvailable,
              }
            : {}),
        });

        setUsers((prev) => [
          {
            ...created,
            role: form.role,
            managementLevel: payloadManagementLevel,
            province: formattedProvince,
            ward: formattedWard,
            address: formattedAddress,
            departmentId: payloadDepartmentId,
            departmentIds: selectedDeptIds,
            ...(isStaffRole
              ? {
                  specialtyIds: form.specialtyIds,
                  specialties: created.specialties || resolvedSpecialties,
                  isAvailable: created.isAvailable ?? form.isAvailable,
                  completedTasksCount: created.completedTasksCount ?? 0,
                }
              : {}),
            createdAt: created.createdAt || new Date().toISOString(),
          },
          ...prev,
        ]);
      } else if (modal === 'edit' && selected) {
        const targetId = selected.id || selected.userId || '';
        const updated = await updateAdminUser(targetId, {
          email: normalizedEmail,
          fullName: form.fullName,
          phoneNumber: form.phoneNumber,
          province: formattedProvince,
          ward: formattedWard,
          address: formattedAddress,
          roleId: form.roleId || undefined,
          role: form.role,
          managementLevel: payloadManagementLevel,
          departmentId: payloadDepartmentId,
          departmentIds: payloadDepartmentIds,
          status: form.status,
          ...(isStaffRole
            ? {
                specialtyIds: form.specialtyIds,
                isAvailable: form.isAvailable,
              }
            : {}),
        });

        setUsers((prev) =>
          prev.map((x) =>
            (x.id || x.userId) === targetId
              ? {
                  ...x,
                  ...updated,
                  ...form,
                  managementLevel: payloadManagementLevel,
                  province: formattedProvince,
                  ward: formattedWard,
                  address: formattedAddress,
                  departmentId: payloadDepartmentId,
                  departmentIds: selectedDeptIds,
                  ...(isStaffRole
                    ? {
                        specialtyIds: form.specialtyIds,
                        specialties: updated.specialties || resolvedSpecialties,
                        isAvailable: updated.isAvailable ?? form.isAvailable,
                      }
                    : { specialtyIds: [], specialties: [] }),
                  updatedAt: updated.updatedAt || new Date().toISOString(),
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
          : 'Không thể lưu người dùng. Vui lòng thử lại.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  }

  async function toggleBlock(u: AdminUser) {
    const targetId = u.id || u.userId || '';
    if (!targetId) return;

    const nextStatus = u.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE';
    try {
      const userDeptIds = extractUserDepartmentIds(u);
      const userRole = extractUserRole(u);
      const mgrLevel =
        userRole === 'MANAGER' ? extractUserManagementLevel(u) || 'WARD' : null;
      await updateAdminUser(targetId, {
        email: u.email,
        fullName: (u.fullName || 'Người dùng').trim(),
        phoneNumber: (u.phoneNumber || u.phone || '0900000000').replace(/\s/g, '').trim(),
        province: formatProvinceName(u.province || 'TP. Hồ Chí Minh'),
        ward: formatWardName(u.ward || 'P. Bến Thành'),
        address: formatStandardAddress(u.address || 'TP. Hồ Chí Minh'),
        status: nextStatus,
        roleId: u.roleId,
        role: userRole,
        managementLevel: mgrLevel,
        departmentId: userDeptIds.length === 1 ? userDeptIds[0] : undefined,
        departmentIds: userDeptIds.length > 1 ? userDeptIds : undefined,
        isDispatcher: u.isDispatcher,
      });

      setUsers((prev) =>
        prev.map((x) =>
          (x.id || x.userId) === targetId ? { ...x, status: nextStatus } : x,
        ),
      );
    } catch (err: any) {
      alert(
        err instanceof ApiError
          ? err.message
          : 'Không thể cập nhật trạng thái người dùng.',
      );
    }
  }

  async function handleDelete(u: AdminUser) {
    const targetId = u.id || u.userId || '';
    if (!targetId) return;

    if (
      !window.confirm(
        `Bạn có chắc chắn muốn xóa tài khoản "${u.fullName || u.email}" không?`,
      )
    ) {
      return;
    }

    try {
      await deleteAdminUser(targetId);
      setUsers((prev) =>
        prev.filter((x) => (x.id || x.userId) !== targetId),
      );
    } catch (err: any) {
      alert(
        err instanceof ApiError ? err.message : 'Xóa người dùng thất bại.',
      );
    }
  }

  function setField(k: string, v: any) {
    setForm((f) => ({ ...f, [k]: v }));
    setFormError('');
  }

  function handleExportUsers() {
    if (filtered.length === 0) {
      message.warning('Không có dữ liệu người dùng để xuất file.');
      return;
    }

    const headers = [
      'Họ và tên',
      'Email',
      'Số điện thoại',
      'Vai trò',
      'Cấp quản lý',
      'Cơ quan phụ trách',
      'Tỉnh/Thành phố',
      'Phường/Xã',
      'Địa chỉ',
      'Trạng thái',
      'Ngày tạo',
    ];

    const rows = filtered.map((u) => {
      const deptIds = extractUserDepartmentIds(u);
      const userDeptNames = deptIds
        .map((id) => departments.find((d) => d.departmentId === id)?.name)
        .filter(Boolean)
        .join('; ');
      const roleKey = extractUserRole(u).toUpperCase();
      const roleLabel = ROLE_MAP[roleKey]?.label || roleKey;
      const mgrLevel = roleKey === 'MANAGER' ? extractUserManagementLevel(u) : null;

      return [
        u.fullName || '',
        u.email || '',
        u.phoneNumber || u.phone || '',
        roleLabel,
        mgrLevel ? formatDepartmentLevel(mgrLevel) : '—',
        userDeptNames || '—',
        u.province || '',
        u.ward || '',
        u.address || '',
        u.status === 'ACTIVE' ? 'Hoạt động' : 'Bị khóa',
        formatVnDate(u.createdAt, ''),
      ];
    });

    downloadCsvFile('CityFix_Danh_Sach_Nguoi_Dung', headers, rows);
    message.success(`Đã xuất ${filtered.length} người dùng ra file CSV!`);
  }

  const hasFilter =
    Boolean(search.trim()) ||
    roleF !== 'all' ||
    deptF !== 'all' ||
    statusF !== 'all';

  return (
    <div className={PAGE_CONTAINER}>
      {/* 1. Header Card */}
      <PageHeader
        title="Quản lý người dùng"
        badges={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            {filtered.length} / {users.length} người dùng
          </span>
        }
        subtitle="Quản lý danh sách quản trị viên, quản lý điều phối, cán bộ kỹ thuật và cư dân trên hệ thống CityFix"
        actions={
          <>
            <button
              onClick={() => {
                fetchUsers();
                fetchDepartmentsList();
              }}
              disabled={loading}
              className="h-9 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Đang tải...' : '↻ Làm mới'}
            </button>

            <button
              onClick={handleExportUsers}
              className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Xuất CSV
            </button>

            <button
              onClick={openCreate}
              className="h-9 px-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[12px] font-semibold transition-colors shadow-2xs cursor-pointer"
            >
              + Tạo tài khoản
            </button>
          </>
        }
      >

        {/* Search & Filter Bar */}
        <div className="pt-3 border-t border-gray-100 flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2 w-full sm:w-80 focus-within:bg-white focus-within:border-orange-500 transition-colors">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#64748b"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, email, SĐT, cơ quan, địa bàn..."
              className="bg-transparent text-xs text-gray-800 placeholder-gray-400 outline-none flex-1 font-medium"
            />
          </div>

          <select
            value={roleF}
            onChange={(e) => setRoleF(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-700 font-semibold outline-none cursor-pointer focus:border-orange-500"
          >
            <option value="all">Tất cả vai trò</option>
            <option value="ADMIN">Quản trị viên</option>
            <option value="MANAGER">Quản lý điều phối</option>
            <option value="STAFF">Cán bộ kỹ thuật</option>
            <option value="RESIDENT">Cư dân</option>
          </select>

          <select
            value={deptF}
            onChange={(e) => setDeptF(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-700 font-semibold outline-none cursor-pointer focus:border-orange-500 max-w-[220px]"
          >
            <option value="all">Tất cả cơ quan ({departments.length})</option>
            <option value="UNASSIGNED">Chưa gán cơ quan</option>
            {departments.map((d) => (
              <option key={d.departmentId} value={d.departmentId}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={statusF}
            onChange={(e) => setStatusF(e.target.value)}
            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-700 font-semibold outline-none cursor-pointer focus:border-orange-500"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="BLOCKED">Bị khóa</option>
          </select>

          {hasFilter && (
            <button
              onClick={() => {
                setSearch('');
                setRoleF('all');
                setDeptF('all');
                setStatusF('all');
              }}
              className="text-xs font-semibold text-red-600 hover:text-red-700 px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 transition-colors cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </PageHeader>

      {/* 2. Table */}
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left min-w-[900px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/80">
                {[
                  'Người dùng',
                  'Số điện thoại',
                  'Vai trò',
                  'Cơ quan phụ trách',
                  'Trạng thái',
                  'Ngày tạo',
                  'Thao tác',
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-[11px] font-semibold text-slate-500 whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-gray-400 text-xs">
                    {loading
                      ? 'Đang tải danh sách tài khoản từ máy chủ...'
                      : 'Không tìm thấy tài khoản nào phù hợp với điều kiện lọc.'}
                  </td>
                </tr>
              ) : (
                filtered.map((u) => {
                  const uid = u.id || u.userId || u.email;
                  const deptIds = extractUserDepartmentIds(u);
                  const userDeptNames = deptIds
                    .map((id) => departments.find((d) => d.departmentId === id)?.name)
                    .filter(Boolean);

                  const roleKey = extractUserRole(u).toUpperCase();
                  const roleBadge = ROLE_MAP[roleKey] || {
                    label: roleKey,
                    cls: 'text-gray-600 bg-gray-50 border-gray-200',
                  };
                  const userSpecs =
                    roleKey === 'STAFF'
                      ? extractUserSpecialties(u, specialties)
                      : [];
                  const staffAvail = u.isAvailable !== false;
                  const staffDoneCount = Number(u.completedTasksCount ?? 0);

                  return (
                    <tr
                      key={uid}
                      className="hover:bg-orange-50/40 transition-colors cursor-pointer"
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest('td:last-child')) {
                          setSelected(u);
                          setModal('view');
                        }
                      }}
                    >
                      <td className="px-4 py-3 min-w-[230px] max-w-[290px]">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-orange-50 border border-orange-200 text-orange-600 flex items-center justify-center flex-shrink-0 font-bold text-xs">
                            {(u.fullName || 'U').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className="text-[13px] text-slate-900 font-semibold whitespace-nowrap truncate leading-snug"
                              title={u.fullName || '—'}
                            >
                              {u.fullName || '—'}
                            </p>
                            <p
                              className="font-mono-cf text-[11px] text-slate-400 whitespace-nowrap truncate mt-0.5"
                              title={u.email}
                            >
                              {u.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono-cf text-xs text-slate-600 whitespace-nowrap">
                        {u.phoneNumber || u.phone || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center whitespace-nowrap text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${roleBadge.cls}`}
                          >
                            {roleBadge.label}
                          </span>
                          {roleKey === 'MANAGER' && extractUserManagementLevel(u) && (
                            <DeptLevelBadge level={extractUserManagementLevel(u)} />
                          )}
                          {roleKey === 'STAFF' && userSpecs.length > 0 && (
                            <div className="flex flex-wrap gap-1 max-w-[200px]">
                              {userSpecs.slice(0, 2).map((sp) => (
                                <span
                                  key={sp.specialtyId}
                                  className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-medium truncate max-w-[140px]"
                                  title={sp.name}
                                >
                                  {sp.name}
                                </span>
                              ))}
                              {userSpecs.length > 2 && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-semibold"
                                  title={userSpecs.map((s) => s.name).join(', ')}
                                >
                                  +{userSpecs.length - 2}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 max-w-[180px]">
                        {userDeptNames.length === 0 ? (
                          '—'
                        ) : userDeptNames.length === 1 ? (
                          <span className="truncate block" title={userDeptNames[0]}>
                            {userDeptNames[0]}
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 text-[11px] font-semibold cursor-help"
                            title={userDeptNames.join(', ')}
                          >
                            <BuildingIcon className="w-3 h-3 text-orange-600 flex-shrink-0" />
                            <span>{userDeptNames.length} cơ quan</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <ActiveStatusBadge
                            active={u.status === 'ACTIVE'}
                            activeLabel="Hoạt động"
                            inactiveLabel="Bị khóa"
                            inactiveDanger
                          />
                          {roleKey === 'STAFF' && (
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                  staffAvail
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    staffAvail ? 'bg-emerald-500' : 'bg-amber-500'
                                  }`}
                                />
                                {staffAvail ? 'Rảnh' : 'Đang bận'}
                              </span>
                              <span className="text-[10px] font-mono-cf text-slate-400">
                                {staffDoneCount} xong
                              </span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono-cf text-[11px] text-slate-400 whitespace-nowrap">
                        {formatVnDate(u.createdAt, '—')}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <ActionBtn onClick={() => openView(u)} label="Xem" />
                          <ActionBtn onClick={() => openEdit(u)} label="Sửa" />
                          <ActionBtn
                            onClick={() => toggleBlock(u)}
                            label={u.status === 'ACTIVE' ? 'Khóa' : 'Mở'}
                            danger={u.status === 'ACTIVE'}
                          />
                          <ActionBtn
                            onClick={() => handleDelete(u)}
                            label="Xóa"
                            danger
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Popup (Fixed Viewport Center via Portal) */}
      {modal &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white border border-gray-200 rounded-2xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden shadow-2xl relative">
              {/* Modal Header */}
              <div className="relative px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50/80 flex-shrink-0">
                <div className="absolute top-0 left-0 right-0 h-[3px] bg-orange-500" />
                <h3 className="font-display text-base font-bold text-gray-900 tracking-tight">
                  {modal === 'create'
                    ? 'Tạo tài khoản mới'
                    : modal === 'edit'
                    ? 'Chỉnh sửa tài khoản'
                    : 'Thông tin người dùng'}
                </h3>
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-200/60 transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {formError && (
                <div className="mx-5 mt-3 p-3 bg-red-50 border border-red-200 rounded-xl flex-shrink-0">
                  <p className="text-xs text-red-600">{formError}</p>
                </div>
              )}

              {/* View Mode */}
              {modal === 'view' && selected ? (() => {
                const selDeptIds = extractUserDepartmentIds(selected);
                const selDeptList = selDeptIds
                  .map((id) => departments.find((d) => d.departmentId === id))
                  .filter(Boolean) as DepartmentItem[];

                return (
                  <div className="flex flex-col flex-1 min-h-0">
                    <div className="divide-y divide-gray-100 flex-1 overflow-y-auto bg-white">
                      {[
                        { label: 'Họ và tên', val: selected.fullName },
                        { label: 'Email', val: selected.email, mono: true },
                        {
                          label: 'Số điện thoại',
                          val: selected.phoneNumber || selected.phone || '—',
                          mono: true,
                        },
                        { label: 'Tỉnh / Thành phố', val: selected.province || '—' },
                        { label: 'Phường / Xã', val: selected.ward || '—' },
                        { label: 'Địa chỉ', val: selected.address || '—' },
                        {
                          label: 'Vai trò',
                          val:
                            ROLE_MAP[extractUserRole(selected).toUpperCase()]
                              ?.label || extractUserRole(selected),
                        },
                      ].map((r) => (
                        <div
                          key={r.label}
                          className="flex items-center gap-4 px-5 py-3"
                        >
                          <p className="text-[11px] font-bold text-gray-400  w-32 flex-shrink-0">
                            {r.label}
                          </p>
                          <p
                            className={`text-xs text-gray-800 font-semibold ${
                              r.mono ? 'font-mono-cf' : ''
                            }`}
                          >
                            {r.val || '—'}
                          </p>
                        </div>
                      ))}

                      {/* Cấp quản lý (chỉ MANAGER) */}
                      {extractUserRole(selected) === 'MANAGER' && (() => {
                        const mgrLv = extractUserManagementLevel(selected);
                        return (
                          <div className="flex items-start gap-4 px-5 py-3">
                            <p className="text-[11px] font-bold text-gray-400 w-32 flex-shrink-0 pt-0.5">
                              Cấp quản lý
                            </p>
                            <div className="flex-1 space-y-1">
                              {mgrLv ? (
                                <DeptLevelBadge level={mgrLv} />
                              ) : (
                                <span className="text-xs text-amber-600 font-semibold">
                                  Chưa cấu hình cấp quản lý
                                </span>
                              )}
                              <p className="text-[11px] text-slate-500">
                                {mgrLv === 'CITY'
                                  ? 'Điều phối hồ sơ Cấp Thành phố (bao gồm các bước phối hợp liên ngành với Phường/Bên thứ 3).'
                                  : 'Điều phối hồ sơ Cấp Phường / Xã & Đơn vị bên thứ 3 trong địa bàn.'}
                              </p>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Cơ quan phụ trách */}
                      <div className="flex items-start gap-4 px-5 py-3">
                        <p className="text-[11px] font-bold text-gray-400  w-32 flex-shrink-0 pt-1">
                          {selDeptList.length > 1
                            ? `Cơ quan phụ trách (${selDeptList.length})`
                            : 'Cơ quan phụ trách'}
                        </p>
                        <div className="flex-1">
                          {selDeptList.length === 0 ? (
                            <p className="text-xs text-gray-500">—</p>
                          ) : selDeptList.length === 1 ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs text-gray-800 font-semibold">
                                {selDeptList[0].name}
                              </p>
                              {(selDeptList[0].managementLevel || selDeptList[0].level) && (
                                <DeptLevelBadge
                                  level={selDeptList[0].managementLevel || selDeptList[0].level}
                                />
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {selDeptList.map((d) => {
                                const lv = d.managementLevel || d.level;
                                return (
                                  <span
                                    key={d.departmentId}
                                    className="px-2.5 py-1 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 text-[11px] font-semibold"
                                  >
                                    {d.name} {lv ? `(${formatDepartmentLevel(lv)})` : ''}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {extractUserRole(selected) === 'STAFF' && (() => {
                        const selSpecs = extractUserSpecialties(selected, specialties);
                        const selAvail = selected.isAvailable !== false;
                        return (
                          <>
                            <div className="flex items-center gap-4 px-5 py-3">
                              <p className="text-[11px] font-bold text-gray-400 w-32 flex-shrink-0">
                                Hồ sơ Đội
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-lg border inline-flex items-center gap-1.5 ${
                                    selAvail
                                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                      : 'text-amber-700 bg-amber-50 border-amber-200'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      selAvail ? 'bg-emerald-500' : 'bg-amber-500'
                                    }`}
                                  />
                                  {selAvail ? 'Đang rảnh (Sẵn sàng)' : 'Đang bận'}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-lg">
                                  Hoàn thành: {Number(selected.completedTasksCount ?? 0)} việc
                                </span>
                              </div>
                            </div>

                            <div className="flex items-start gap-4 px-5 py-3">
                              <p className="text-[11px] font-bold text-gray-400 w-32 flex-shrink-0 pt-0.5">
                                Chuyên môn
                              </p>
                              <div className="flex-1 flex flex-wrap gap-1.5">
                                {selSpecs.length === 0 ? (
                                  <span className="text-xs text-gray-400">Chưa gắn chuyên môn</span>
                                ) : (
                                  selSpecs.map((sp) => (
                                    <span
                                      key={sp.specialtyId}
                                      className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-semibold"
                                    >
                                      {sp.name}
                                    </span>
                                  ))
                                )}
                              </div>
                            </div>

                            {selected.lastLoginLatitude != null &&
                              selected.lastLoginLongitude != null && (
                                <div className="flex items-center gap-4 px-5 py-3">
                                  <p className="text-[11px] font-bold text-gray-400 w-32 flex-shrink-0">
                                    Vị trí gần nhất
                                  </p>
                                  <p className="text-xs text-gray-800 font-mono-cf">
                                    {Number(selected.lastLoginLatitude).toFixed(5)},{' '}
                                    {Number(selected.lastLoginLongitude).toFixed(5)}
                                  </p>
                                </div>
                              )}
                          </>
                        );
                      })()}

                      <div className="flex items-center gap-4 px-5 py-3">
                        <p className="text-[11px] font-bold text-gray-400  w-32 flex-shrink-0">
                          Trạng thái
                        </p>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-lg border inline-flex items-center gap-1.5 ${
                            selected.status === 'ACTIVE'
                              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              : 'text-red-700 bg-red-50 border-red-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              selected.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-red-500'
                            }`}
                          />
                          {selected.status === 'ACTIVE' ? 'Đang hoạt động' : 'Bị khóa'}
                        </span>
                      </div>

                      <div className="flex items-center gap-4 px-5 py-3">
                        <p className="text-[11px] font-bold text-gray-400  w-32 flex-shrink-0">
                          Ngày tạo
                        </p>
                        <p className="text-xs text-gray-800 font-medium font-mono-cf">
                          {formatVnDate(selected.createdAt, '—')}
                        </p>
                      </div>
                    </div>
                    <div className="p-4 bg-gray-50 border-t border-gray-100 flex justify-end flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => setModal(null)}
                        className="px-5 py-2 rounded-xl bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                );
              })() : (
                /* Create / Edit Mode */
                <div className="px-5 py-5 grid grid-cols-2 gap-3 flex-1 overflow-y-auto bg-white">
                  <div className="space-y-1.5 col-span-2">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Họ và tên <span className="text-red-500">*</span>
                    </label>
                    <input
                      value={form.fullName}
                      onChange={(e) => setField('fullName', e.target.value)}
                      placeholder="Nguyễn Văn A"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Email <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="email"
                      disabled={modal === 'edit'}
                      value={form.email}
                      onChange={(e) => setField('email', e.target.value)}
                      placeholder="user@cityfix.vn"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 transition-colors disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      {modal === 'create' ? 'Mật khẩu *' : 'Mật khẩu mới (tùy chọn)'}
                    </label>
                    <input
                      type="password"
                      value={form.password}
                      onChange={(e) => setField('password', e.target.value)}
                      placeholder={modal === 'create' ? 'Tối thiểu 10 ký tự (Hoa, thường, số, đặc biệt)' : 'Để trống nếu không đổi'}
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 transition-colors"
                    />
                    <p className="text-[10.5px] text-slate-400 mt-1">{PASSWORD_REQUIREMENT_TEXT}</p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Số điện thoại
                    </label>
                    <input
                      value={form.phoneNumber}
                      onChange={(e) => setField('phoneNumber', e.target.value)}
                      placeholder="0901234567"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Tỉnh / Thành phố
                    </label>
                    <SearchableSelect
                      value={form.province}
                      placeholder="— Chọn Tỉnh / Thành phố —"
                      searchPlaceholder="Nhập tên Tỉnh / Thành phố (VD: ho chi minh)..."
                      emptyText="Không tìm thấy Tỉnh / Thành phố phù hợp"
                      options={[
                        ...(form.province &&
                        !VN_PROVINCES_2025.some((p) => p.name === form.province)
                          ? [{ value: form.province, label: form.province }]
                          : []),
                        ...VN_PROVINCES_2025.map((p) => ({
                          value: p.name,
                          label: p.name,
                          searchHint: p.mergedFrom ? `Gồm: ${p.mergedFrom}` : undefined,
                        })),
                      ]}
                      onChange={(nextProv) => {
                        setForm((f) => ({
                          ...f,
                          province: nextProv,
                          ward: f.province !== nextProv ? '' : f.ward,
                        }));
                        setFormError('');
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Phường / Xã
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
                        ...(form.ward && !availableWards.includes(form.ward)
                          ? [{ value: form.ward, label: form.ward }]
                          : []),
                        ...availableWards.map((w) => ({
                          value: w,
                          label: w,
                        })),
                      ]}
                      onChange={(nextWard) => setField('ward', nextWard)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Địa chỉ
                    </label>
                    <input
                      value={form.address}
                      onChange={(e) => setField('address', e.target.value)}
                      placeholder="Số nhà, đường"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Vai trò
                    </label>
                    <select
                      value={form.role}
                      onChange={(e) => {
                        const newRole = e.target.value;
                        setForm((prev) => {
                          let nextDeptIds = [...prev.departmentIds];
                          let nextDeptId = prev.departmentId;
                          let nextLevel: '' | 'WARD' | 'CITY' = '';

                          if (newRole === 'MANAGER') {
                            nextLevel =
                              prev.managementLevel === 'CITY' || prev.managementLevel === 'WARD'
                                ? prev.managementLevel
                                : 'WARD';
                            if (nextDeptIds.length === 0 && nextDeptId) {
                              nextDeptIds = [nextDeptId];
                            }
                            if (nextLevel === 'WARD') {
                              nextDeptIds = nextDeptIds.filter((id) => {
                                const dept = departments.find((d) => d.departmentId === id);
                                return !dept || getDeptLevel(dept) !== 'CITY';
                              });
                              nextDeptId = nextDeptIds[0] || '';
                            }
                          } else {
                            // Bắt buộc reset managementLevel về rỗng (gửi null lên BE) khi đổi sang role khác MANAGER
                            nextLevel = '';
                            if (nextDeptIds.length > 0 && !nextDeptId) {
                              nextDeptId = nextDeptIds[0];
                            }
                          }

                          return {
                            ...prev,
                            role: newRole,
                            managementLevel: nextLevel,
                            departmentId: nextDeptId,
                            departmentIds: nextDeptIds,
                          };
                        });
                        setFormError('');
                      }}
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 cursor-pointer"
                    >
                      <option value="ADMIN">Quản trị viên</option>
                      <option value="MANAGER">Quản lý điều phối</option>
                      <option value="STAFF">Cán bộ kỹ thuật</option>
                      <option value="RESIDENT">Cư dân</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-gray-500 ">
                      Trạng thái
                    </label>
                    <select
                      value={form.status}
                      onChange={(e) => setField('status', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 cursor-pointer"
                    >
                      <option value="ACTIVE">Đang hoạt động</option>
                      <option value="BLOCKED">Bị khóa</option>
                    </select>
                  </div>

                  {form.role === 'MANAGER' ? (() => {
                    const isWardManager = form.managementLevel === 'WARD';
                    const eligibleDepartments = departments.filter((d) =>
                      isWardManager ? getDeptLevel(d) !== 'CITY' : true
                    );
                    const hiddenCityCount = departments.length - eligibleDepartments.length;

                    const handleSelectManagerLevel = (nextLevel: 'WARD' | 'CITY') => {
                      setForm((prev) => {
                        let nextDeptIds = prev.departmentIds;
                        if (nextLevel === 'WARD') {
                          const pruned = prev.departmentIds.filter((id) => {
                            const dept = departments.find((d) => d.departmentId === id);
                            return !dept || getDeptLevel(dept) !== 'CITY';
                          });
                          if (pruned.length < prev.departmentIds.length) {
                            message.info(
                              `Đã tự động bỏ chọn ${
                                prev.departmentIds.length - pruned.length
                              } cơ quan Cấp Thành phố vì Manager Cấp Phường không được phụ trách phòng ban Cấp Thành phố.`
                            );
                          }
                          nextDeptIds = pruned;
                        }
                        return {
                          ...prev,
                          managementLevel: nextLevel,
                          departmentIds: nextDeptIds,
                          departmentId: nextDeptIds[0] || '',
                        };
                      });
                      setFormError('');
                    };

                    return (
                    <>
                      {/* Cấp quản lý bắt buộc cho MANAGER (chỉ WARD hoặc CITY) */}
                      <div className="space-y-2 col-span-2 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <label className="text-[11px] font-bold text-slate-700">
                            Cấp quản lý điều phối <span className="text-red-500">*</span>
                          </label>
                          <span className="text-[10px] font-semibold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                            Bắt buộc (chỉ WARD hoặc CITY)
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectManagerLevel('WARD')}
                            className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                              form.managementLevel === 'WARD'
                                ? 'bg-white border-orange-500 ring-2 ring-orange-100 shadow-2xs'
                                : 'bg-white/70 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                Cấp Phường / Xã (WARD)
                              </span>
                              <span
                                className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center ${
                                  form.managementLevel === 'WARD'
                                    ? 'border-orange-600'
                                    : 'border-slate-300'
                                }`}
                              >
                                {form.managementLevel === 'WARD' && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-orange-600" />
                                )}
                              </span>
                            </div>
                            <p className="text-[10.5px] text-slate-500 mt-1 leading-snug">
                              Phụ trách cơ quan <strong>Cấp Phường/Xã</strong> &amp; <strong>Bên thứ 3</strong>. Chỉ thấy hồ sơ WARD &amp; THIRD_PARTY.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSelectManagerLevel('CITY')}
                            className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                              form.managementLevel === 'CITY'
                                ? 'bg-orange-50/70 border-orange-500 ring-2 ring-orange-100 shadow-2xs'
                                : 'bg-white/70 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                Cấp Thành phố (CITY)
                              </span>
                              <span
                                className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center ${
                                  form.managementLevel === 'CITY'
                                    ? 'border-orange-600'
                                    : 'border-slate-300'
                                }`}
                              >
                                {form.managementLevel === 'CITY' && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-orange-600" />
                                )}
                              </span>
                            </div>
                            <p className="text-[10.5px] text-slate-500 mt-1 leading-snug">
                              Phụ trách cơ quan <strong>cả 3 cấp</strong> (CITY, WARD, THIRD_PARTY). Chỉ thấy hồ sơ Cấp Thành phố.
                            </p>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2 col-span-2 bg-orange-50/40 border border-orange-200/80 rounded-2xl p-3.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <label className="text-[11px] font-bold text-gray-700 ">
                              Cơ quan phụ trách ({form.departmentIds.length} đã chọn)
                            </label>
                          </div>
                          <div className="flex items-center gap-2">
                            {form.departmentIds.length > 0 && (
                              <span className="text-[10px] text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-md font-semibold">
                                {form.departmentIds.length} cơ quan
                              </span>
                            )}
                            {form.departmentIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setField('departmentIds', [])}
                                className="text-[10px] text-red-500 hover:text-red-700 font-semibold cursor-pointer underline"
                              >
                                Bỏ chọn tất cả
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-[11px] text-gray-500">
                          {isWardManager
                            ? `Đang lọc hiển thị cơ quan Cấp Phường/Xã & Bên thứ 3${
                                hiddenCityCount > 0
                                  ? ` (đã ẩn ${hiddenCityCount} cơ quan Cấp Thành phố)`
                                  : ''
                              }.`
                            : 'Quản lý Cấp Thành phố được chọn cơ quan thuộc cả 3 cấp (Thành phố, Phường/Xã, Bên thứ 3).'}
                        </p>

                        {/* Filter search */}
                        <input
                          type="text"
                          placeholder="Tìm cơ quan..."
                          value={deptSearch}
                          onChange={(e) => setDeptSearch(e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-gray-700 outline-none focus:border-orange-500 transition-colors"
                        />

                        {/* Scrollable Checkbox list */}
                        <div className="max-h-44 overflow-y-auto space-y-1 bg-white border border-gray-200 rounded-xl p-2 scrollbar-thin">
                          {eligibleDepartments
                            .filter(
                              (d) =>
                                !deptSearch.trim() ||
                                matchesSearch(d.name, deptSearch) ||
                                matchesSearch(d.departmentId, deptSearch),
                            )
                            .map((d) => {
                              const isChecked = form.departmentIds.includes(d.departmentId);
                              return (
                                <label
                                  key={d.departmentId}
                                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer text-xs transition-all select-none ${
                                    isChecked
                                      ? 'bg-orange-50 border border-orange-300 text-orange-950 font-semibold shadow-2xs'
                                      : 'hover:bg-gray-50 border border-transparent text-gray-700'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleDept(d.departmentId)}
                                    className="w-4 h-4 rounded text-orange-600 focus:ring-orange-500 border-gray-300 cursor-pointer"
                                  />
                                  <span className="flex-1 truncate">{d.name}</span>
                                  {(d.managementLevel || d.level) && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-normal">
                                      {formatDepartmentLevel(d.managementLevel || d.level)}
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          {eligibleDepartments.length === 0 && (
                            <p className="text-xs text-gray-400 text-center py-2">
                              Không có cơ quan phù hợp với cấp quản lý này
                            </p>
                          )}
                        </div>
                      </div>
                    </>
                    );
                  })() : (
                    <div className="space-y-1.5 col-span-2">
                      <label className="text-[11px] font-bold text-gray-500 ">
                        Cơ quan phụ trách
                      </label>
                      <select
                        value={form.departmentId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((f) => ({
                            ...f,
                            departmentId: val,
                            departmentIds: val ? [val] : [],
                          }));
                        }}
                        className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-xs text-gray-900 outline-none focus:border-orange-500 cursor-pointer"
                      >
                        <option value="">— Không có —</option>
                        {departments.map((d) => {
                          const lv = d.managementLevel || d.level;
                          return (
                            <option key={d.departmentId} value={d.departmentId}>
                              {d.name} {lv ? `(${formatDepartmentLevel(lv)})` : ''}
                            </option>
                          );
                        })}
                      </select>
                      {form.role === 'STAFF' &&
                        (() => {
                          const picked = departments.find(
                            (d) => d.departmentId === form.departmentId,
                          );
                          const lv = picked?.managementLevel || picked?.level;
                          if (lv !== 'THIRD_PARTY') return null;
                          return (
                            <p className="text-[11px] text-purple-700 bg-purple-50 border border-purple-200 rounded-xl px-3 py-1.5 mt-1">
                              Cơ quan cấp <strong>Đơn vị bên thứ 3</strong> chỉ cho phép tối đa{' '}
                              <strong>1 Đội (STAFF) đang hoạt động</strong>.
                            </p>
                          );
                        })()}
                    </div>
                  )}

                  {form.role === 'STAFF' && (
                    <div className="space-y-3 col-span-2 bg-purple-50/40 border border-purple-200/80 rounded-2xl p-3.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="text-[11px] font-bold text-slate-700">
                          Chuyên môn của Đội ({form.specialtyIds.length} đã chọn)
                        </label>
                        {form.specialtyIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setField('specialtyIds', [])}
                            className="text-[10px] text-red-500 hover:text-red-700 font-semibold cursor-pointer underline"
                          >
                            Bỏ chọn tất cả
                          </button>
                        )}
                      </div>

                      {specialties.length === 0 ? (
                        <p className="text-[11px] text-gray-400">
                          Chưa có danh mục chuyên môn hoạt động. Vui lòng tạo tại Cài đặt hệ thống → Chuyên môn.
                        </p>
                      ) : (
                        <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 bg-white border border-purple-100 rounded-xl p-2 scrollbar-thin">
                          {specialties.map((sp) => {
                            const checked = form.specialtyIds.includes(sp.specialtyId);
                            return (
                              <button
                                key={sp.specialtyId}
                                type="button"
                                onClick={() => toggleSpecialty(sp.specialtyId)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                                  checked
                                    ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                                    : 'bg-white text-slate-700 border-gray-200 hover:border-purple-300 hover:bg-purple-50'
                                }`}
                              >
                                {checked ? '✓ ' : '+ '}
                                {sp.name}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-2 border-t border-purple-100">
                        <div>
                          <p className="text-[11px] font-bold text-slate-700">
                            Trạng thái sẵn sàng nhận việc
                          </p>
                          <p className="text-[10.5px] text-slate-500">
                            Hệ thống tự động cập nhật khi giao/hoàn thành bước xử lý; Admin có thể bật/tắt thủ công.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setField('isAvailable', !form.isAvailable)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer flex-shrink-0 ${
                            form.isAvailable
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                              : 'bg-amber-50 text-amber-700 border-amber-300'
                          }`}
                        >
                          {form.isAvailable ? '● Đang rảnh' : '● Đang bận'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="col-span-2 flex gap-3 pt-3 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => setModal(null)}
                      className="flex-1 py-2.5 rounded-xl border border-gray-300 text-gray-600 text-xs font-semibold hover:text-gray-800 transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={saveUser}
                      className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {saving ? 'Đang lưu...' : 'Lưu tài khoản'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function ActionBtn({
  onClick,
  label,
  danger,
}: {
  onClick: () => void;
  label: string;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${
        danger
          ? 'border-red-200 text-red-600 hover:bg-red-50'
          : 'border-gray-200 text-gray-700 hover:text-orange-600 hover:border-orange-200 hover:bg-orange-50'
      }`}
    >
      {label}
    </button>
  );
}
