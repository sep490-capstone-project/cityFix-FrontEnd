import { useState, useEffect } from 'react';
import { User, getDept } from '../data';
import {
  getProfile,
  updateProfile,
  getDepartments,
  getDepartmentById,
  getStaffDispatchProfile,
  updateMyStaffLocation,
  DepartmentItem,
  UserProfile,
  StaffDispatchProfile,
  ApiError,
} from '../services';
import { DeptLevelBadge } from '../components/StatusBadges';
import { formatProvinceName, formatWardName, formatStandardAddress } from '../constants/vnProvinces2025';
import PageHeader, { PAGE_CONTAINER, SECTION_TITLE } from '../components/PageHeader';

interface Props {
  currentUser: User;
  onProfileUpdated?: (updated: UserProfile) => void;
}

export default function StaffProfile({ currentUser, onProfileUpdated }: Props) {
  const [profile, setProfile] = useState<UserProfile>({
    userId: currentUser.userId,
    email: currentUser.email,
    roleName: currentUser.role,
    departmentId: currentUser.departmentId,
    status: currentUser.status,
    fullName: currentUser.fullName,
    phoneNumber: currentUser.phoneNumber || '',
    address: currentUser.address || '',
    province: currentUser.province || '',
    ward: currentUser.ward || '',
  });

  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [dispatchProfile, setDispatchProfile] = useState<StaffDispatchProfile | null>(null);
  const [updatingLocation, setUpdatingLocation] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: '',
    email: '',
    phoneNumber: '',
    address: '',
    province: '',
    ward: '',
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Load Profile from GET /api/v1/profile
  useEffect(() => {
    let mounted = true;
    async function loadData() {
      setLoading(true);
      try {
        const [profileData, deptData] = await Promise.allSettled([
          getProfile(),
          getDepartments(),
        ]);

        let currentDeptId = currentUser.departmentId;
        let resolvedUid = currentUser.userId;
        let resolvedRole = String(currentUser.role || '').toUpperCase();

        if (profileData.status === 'fulfilled' && profileData.value && mounted) {
          const p = profileData.value;
          currentDeptId = p.departmentId || currentDeptId;
          resolvedUid = p.userId || resolvedUid;
          resolvedRole = String(p.roleName || resolvedRole).toUpperCase();
          setProfile(p);
        }

        if (resolvedRole.includes('STAFF') && resolvedUid && resolvedUid.length > 5) {
          try {
            const dp = await getStaffDispatchProfile(resolvedUid);
            if (dp && mounted) {
              setDispatchProfile(dp);
            }
          } catch (e) {
            console.warn('Không thể tải hồ sơ điều phối của Đội:', e);
          }
        }

        let list: DepartmentItem[] = [];
        if (deptData.status === 'fulfilled' && deptData.value && mounted) {
          list = Array.isArray(deptData.value) ? deptData.value : (deptData.value as any).content || [];
          setDepartments(list);
        }

        // Nếu cơ quan là UUID và chưa có trong list, gọi API chi tiết
        if (currentDeptId && currentDeptId.length > 5 && !list.some((d) => d.departmentId === currentDeptId)) {
          try {
            const detail = await getDepartmentById(currentDeptId);
            if (detail && mounted) {
              setDepartments((prev) => [...prev, detail]);
            }
          } catch (e) {
            console.warn('Không thể tải chi tiết cơ quan:', e);
          }
        }
      } catch (e) {
        console.warn('Không thể tải dữ liệu profile:', e);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadData();
    return () => {
      mounted = false;
    };
  }, []);

  function startEdit() {
    setEditForm({
      fullName: profile.fullName || currentUser.fullName || '',
      email: profile.email || currentUser.email || '',
      phoneNumber: profile.phoneNumber || currentUser.phoneNumber || '',
      address: profile.address || currentUser.address || '',
      province: profile.province || currentUser.province || '',
      ward: profile.ward || currentUser.ward || '',
    });
    setFeedback(null);
    setIsEditing(true);
  }

  function cancelEdit() {
    setIsEditing(false);
    setFeedback(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editForm.fullName.trim() || editForm.fullName.trim().length < 2) {
      setFeedback({ type: 'error', message: 'Vui lòng nhập họ và tên hợp lệ (tối thiểu 2 ký tự).' });
      return;
    }
    const cleanEmail = editForm.email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFeedback({ type: 'error', message: 'Vui lòng nhập địa chỉ email hợp lệ (không được để trống).' });
      return;
    }
    const cleanPhone = editForm.phoneNumber.replace(/\s/g, '').trim();
    if (!cleanPhone || !/^0\d{9,10}$/.test(cleanPhone)) {
      setFeedback({ type: 'error', message: 'Số điện thoại phải gồm 10–11 chữ số và bắt đầu bằng số 0.' });
      return;
    }
    if (!editForm.province.trim()) {
      setFeedback({ type: 'error', message: 'Tỉnh / Thành phố không được để trống.' });
      return;
    }
    if (!editForm.ward.trim()) {
      setFeedback({ type: 'error', message: 'Phường / Xã không được để trống.' });
      return;
    }
    if (!editForm.address.trim()) {
      setFeedback({ type: 'error', message: 'Địa chỉ liên hệ không được để trống.' });
      return;
    }

    setSaving(true);
    setFeedback(null);

    try {
      const updated = await updateProfile({
        email: cleanEmail,
        fullName: editForm.fullName.trim(),
        phoneNumber: cleanPhone,
        address: formatStandardAddress(editForm.address.trim()),
        province: formatProvinceName(editForm.province.trim()),
        ward: formatWardName(editForm.ward.trim()),
      });

      setProfile((prev) => ({
        ...prev,
        ...updated,
      }));
      setIsEditing(false);
      setFeedback({ type: 'success', message: 'Cập nhật thông tin thành công!' });
      if (onProfileUpdated) {
        onProfileUpdated(updated);
      }
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Không thể cập nhật thông tin hồ sơ.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setSaving(false);
    }
  }

  function handleUpdateStaffLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFeedback({
        type: 'error',
        message: 'Trình duyệt hiện tại không hỗ trợ định vị GPS.',
      });
      return;
    }
    setUpdatingLocation(true);
    setFeedback(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const updated = await updateMyStaffLocation(latitude, longitude);
          const nextLat = updated?.lastLoginLatitude ?? latitude;
          const nextLng = updated?.lastLoginLongitude ?? longitude;
          setDispatchProfile((prev) => ({
            staffId: prev?.staffId || profile.userId || currentUser.userId || '',
            fullName: prev?.fullName || profile.fullName,
            email: prev?.email || profile.email,
            isAvailable: prev?.isAvailable ?? profile.isAvailable ?? true,
            completedTasksCount:
              prev?.completedTasksCount ?? profile.completedTasksCount ?? 0,
            specialties: prev?.specialties ?? [],
            lastLoginLatitude: nextLat,
            lastLoginLongitude: nextLng,
          }));
          setProfile((prev) => ({
            ...prev,
            lastLoginLatitude: nextLat,
            lastLoginLongitude: nextLng,
          }));
          setFeedback({
            type: 'success',
            message: `Đã cập nhật vị trí hoạt động gần nhất (${latitude.toFixed(5)}, ${longitude.toFixed(5)})!`,
          });
        } catch (err: any) {
          setFeedback({
            type: 'error',
            message:
              err instanceof ApiError
                ? err.message
                : 'Không thể cập nhật vị trí hoạt động lên máy chủ.',
          });
        } finally {
          setUpdatingLocation(false);
        }
      },
      (geoErr) => {
        setUpdatingLocation(false);
        setFeedback({
          type: 'error',
          message:
            geoErr.code === 1
              ? 'Bạn đã từ chối quyền truy cập vị trí. Vui lòng bật quyền vị trí cho trình duyệt rồi thử lại.'
              : 'Không thể lấy tọa độ GPS hiện tại. Vui lòng thử lại.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  }

  const dept =
    departments.find((d) => d.departmentId === (profile.departmentId || currentUser.departmentId)) ||
    getDept(profile.departmentId || currentUser.departmentId || '');

  const displayFullName = profile.fullName || currentUser.fullName || 'Cán bộ kỹ thuật';
  const displayEmail = profile.email || currentUser.email || '—';
  const rawRole = (profile.roleName || currentUser.role || 'STAFF').toUpperCase();
  const isStaffAccount = rawRole.includes('STAFF');
  const effectiveAvailable = dispatchProfile?.isAvailable ?? profile.isAvailable ?? true;
  const effectiveCompletedTasks =
    dispatchProfile?.completedTasksCount ?? profile.completedTasksCount ?? 0;
  const effectiveSpecialties = dispatchProfile?.specialties ?? [];
  const effectiveLat = dispatchProfile?.lastLoginLatitude ?? profile.lastLoginLatitude;
  const effectiveLng = dispatchProfile?.lastLoginLongitude ?? profile.lastLoginLongitude;
  const displayRoleLabel = rawRole.includes('ADMIN')
    ? 'Quản trị viên'
    : rawRole.includes('MANAGER')
      ? 'Quản lý điều phối'
      : 'Cán bộ kỹ thuật';
  const displayStatus = profile.status || currentUser.status || 'ACTIVE';

  const fields: { label: string; val?: string; mono?: boolean }[] = [
    { label: 'Mã nhân sự', val: profile.userId || currentUser.userId, mono: true },
    { label: 'Họ và tên', val: displayFullName },
    { label: 'Email', val: displayEmail, mono: true },
    { label: 'Số điện thoại', val: profile.phoneNumber || currentUser.phoneNumber, mono: true },
    { label: 'Vai trò', val: displayRoleLabel },
    { label: 'Cơ quan phụ trách', val: dept?.name || profile.departmentId || currentUser.departmentId || '—' },
    { label: 'Trạng thái', val: displayStatus === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm khóa' },
    { label: 'Tỉnh / Thành phố', val: profile.province || currentUser.province },
    { label: 'Phường / Xã', val: profile.ward || currentUser.ward },
    { label: 'Địa chỉ', val: profile.address || currentUser.address },
  ];

  return (
    <div className={PAGE_CONTAINER}>
      {/* Tiêu đề trang: Avatar + Họ tên + Vai trò */}
      <PageHeader
        leading={
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-orange-500 to-[#b94b00] flex items-center justify-center flex-shrink-0 shadow-sm">
            <span className="font-display text-white font-extrabold text-lg">
              {displayFullName.charAt(0).toUpperCase()}
            </span>
          </div>
        }
        title="Hồ sơ cá nhân"
        badges={
          <>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
              {displayFullName}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
              {displayRoleLabel}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                displayStatus === 'ACTIVE'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border-slate-300'
              }`}
            >
              {displayStatus === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm khóa'}
            </span>
            {loading && <span className="text-[11px] text-slate-400 italic">Đang tải...</span>}
          </>
        }
        subtitle="Xem và cập nhật thông tin tài khoản công vụ của bạn"
        actions={
          !isEditing && (
            <button
              onClick={startEdit}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 hover:border-orange-300 text-[12px] font-semibold transition-all active:scale-[0.97] cursor-pointer"
            >
              <EditIcon />
              <span>Chỉnh sửa</span>
            </button>
          )
        }
      />

      {/* Feedback banner */}
      {feedback && (
        <div
          className={`p-4 rounded-xl text-[13px] flex items-center justify-between border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-600 text-xs font-bold px-2 py-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Edit Form OR View Details */}
      {isEditing ? (
        <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-2xl overflow-hidden card-depth">
          <div className="px-5 pt-3.5 pb-3 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex flex-col gap-0.5 opacity-70">
                <div className="h-0.5 w-3 rounded-full bg-orange-500 opacity-90" />
                <div className="h-0.5 w-3 rounded-full bg-orange-500 opacity-50" />
              </div>
              <h2 className={SECTION_TITLE}>
                Cập nhật thông tin cá nhân
              </h2>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-gray-500  mb-1">
                Họ và tên *
              </label>
              <input
                type="text"
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-[13px] text-gray-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                placeholder="Nhập họ và tên"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-500  mb-1">
                Email *
              </label>
              <input
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-[13px] text-gray-800 font-mono-cf focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                placeholder="example@gmail.com"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-500  mb-1">
                Số điện thoại
              </label>
              <input
                type="tel"
                value={editForm.phoneNumber}
                onChange={(e) => setEditForm({ ...editForm, phoneNumber: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-[13px] text-gray-800 font-mono-cf focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                placeholder="0901234567"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-500  mb-1">
                  Tỉnh / Thành phố
                </label>
                <input
                  type="text"
                  value={editForm.province}
                  onChange={(e) => setEditForm({ ...editForm, province: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-[13px] text-gray-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                  placeholder="TP. Hồ Chí Minh"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-500  mb-1">
                  Phường / Xã
                </label>
                <input
                  type="text"
                  value={editForm.ward}
                  onChange={(e) => setEditForm({ ...editForm, ward: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-[13px] text-gray-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                  placeholder="Phường 6, Quận 3"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-500  mb-1">
                Địa chỉ
              </label>
              <input
                type="text"
                value={editForm.address}
                onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-[13px] text-gray-800 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                placeholder="Số nhà, tên đường"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={cancelEdit}
                disabled={saving}
                className="px-4 py-2 rounded-xl border border-gray-200 text-[12px] font-semibold text-gray-600 hover:bg-gray-50 transition-all cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-orange-500 text-white hover:bg-orange-600 text-[12px] font-bold shadow-sm transition-all active:scale-[0.97] cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        /* Fields */
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden card-depth">
          <div className="px-5 pt-3.5 pb-3 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex flex-col gap-0.5 opacity-70">
                <div className="h-0.5 w-3 rounded-full bg-orange-500 opacity-90" />
                <div className="h-0.5 w-3 rounded-full bg-orange-500 opacity-50" />
              </div>
              <h2 className={SECTION_TITLE}>
                Thông tin cá nhân
              </h2>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {fields.map((f) => (
              <div key={f.label} className="flex flex-col sm:flex-row sm:items-start sm:justify-between px-4 sm:px-5 py-3 gap-1 sm:gap-4">
                <p className="text-[11px] font-semibold text-slate-500 flex-shrink-0 sm:mt-0.5 sm:w-36">
                  {f.label}
                </p>
                <p className={`text-[13px] text-slate-800 sm:text-right break-words min-w-0 ${f.mono ? 'font-mono-cf' : ''}`}>
                  {f.val ?? '—'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* V46: Hồ sơ điều phối Đội (chỉ hiển thị cho tài khoản STAFF — chỉ đọc + cập nhật GPS) */}
      {isStaffAccount && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden card-depth">
          <div className="px-4 sm:px-5 pt-3.5 pb-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex flex-col gap-0.5 opacity-70">
                <div className="h-0.5 w-3 rounded-full bg-purple-600 opacity-90" />
                <div className="h-0.5 w-3 rounded-full bg-purple-600 opacity-50" />
              </div>
              <h2 className={SECTION_TITLE}>Hồ sơ điều phối Đội</h2>
            </div>

            <button
              type="button"
              disabled={updatingLocation}
              onClick={handleUpdateStaffLocation}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 text-[12px] font-semibold transition-all cursor-pointer disabled:opacity-50"
            >
              <span>{updatingLocation ? 'Đang lấy GPS...' : '📍 Cập nhật vị trí hoạt động'}</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 sm:px-5 py-3 gap-1 sm:gap-4">
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Trạng thái điều phối</p>
                <p className="text-[10.5px] text-slate-400">
                  Tự động đồng bộ theo bước xử lý (chỉ Quản lý điều phối mới có quyền chỉnh tay)
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-bold border self-start sm:self-auto ${
                  effectiveAvailable
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    effectiveAvailable ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {effectiveAvailable ? 'Đang rảnh (Sẵn sàng nhận việc)' : 'Đang bận'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 sm:px-5 py-3 gap-1 sm:gap-4">
              <p className="text-[11px] font-semibold text-slate-500">Số công việc đã hoàn thành</p>
              <p className="text-[13px] font-mono-cf font-bold text-slate-900">
                {effectiveCompletedTasks} công việc
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between px-4 sm:px-5 py-3 gap-1.5 sm:gap-4">
              <p className="text-[11px] font-semibold text-slate-500 sm:mt-0.5 flex-shrink-0">
                Chuyên môn của Đội
              </p>
              <div className="flex flex-wrap sm:justify-end gap-1.5">
                {effectiveSpecialties.length === 0 ? (
                  <span className="text-[12px] text-slate-400 italic">Chưa được gán chuyên môn</span>
                ) : (
                  effectiveSpecialties.map((sp) => (
                    <span
                      key={sp.specialtyId}
                      className="px-2.5 py-0.5 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 text-[11.5px] font-semibold"
                    >
                      {sp.name}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 sm:px-5 py-3 gap-1 sm:gap-4">
              <p className="text-[11px] font-semibold text-slate-500">Vị trí hoạt động gần nhất</p>
              {effectiveLat != null && effectiveLng != null ? (
                <a
                  href={`https://www.google.com/maps?q=${effectiveLat},${effectiveLng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[12.5px] font-mono-cf font-semibold text-orange-600 hover:underline"
                >
                  {Number(effectiveLat).toFixed(5)}, {Number(effectiveLng).toFixed(5)} ↗
                </a>
              ) : (
                <span className="text-[12px] text-slate-400">Chưa ghi nhận tọa độ GPS</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Department detail card */}
      {dept && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden card-depth">
          <div className="px-4 sm:px-5 pt-3.5 pb-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex flex-col gap-0.5 opacity-70">
                <div className="h-0.5 w-3 rounded-full bg-orange-500 opacity-90" />
                <div className="h-0.5 w-3 rounded-full bg-orange-500 opacity-50" />
              </div>
              <h2 className={SECTION_TITLE}>
                Cơ quan phụ trách
              </h2>
            </div>
            {((dept as any).managementLevel || dept.level) && (
              <DeptLevelBadge level={(dept as any).managementLevel || dept.level} />
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {[
              { label: 'Mã cơ quan', val: dept.departmentId, mono: true },
              { label: 'Tên cơ quan', val: dept.name },
              { label: 'Điện thoại', val: dept.phoneNumber, mono: true },
              { label: 'Email', val: dept.contactEmail, mono: true },
            ].map((f) => (
              <div key={f.label} className="flex flex-col sm:flex-row sm:items-start sm:justify-between px-4 sm:px-5 py-3 gap-1 sm:gap-4">
                <p className="text-[11px] font-semibold text-slate-500 flex-shrink-0 sm:mt-0.5 sm:w-36">
                  {f.label}
                </p>
                <p className={`text-[13px] text-slate-800 sm:text-right break-words min-w-0 ${f.mono ? 'font-mono-cf' : ''}`}>
                  {f.val ?? '—'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EditIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  );
}

