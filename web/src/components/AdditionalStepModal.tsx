import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { statusInfo } from '../data';
import {
  AdminStep,
  AdminSubCategory,
  DepartmentStaffUser,
  TicketStep,
  SmartDispatchRecommendation,
  getAdminSteps,
  getStepsBySubCategories,
  getAllSubCategories,
  getManagerDepartments,
  getDepartmentUsers,
  recommendStaffForDispatch,
  addAdditionalTicketStep,
  updateAdditionalTicketStep,
  ApiError,
} from '../services';
import { FilePdfIcon, ImageIcon, CheckIcon } from './Icons';

interface Props {
  open: boolean;
  mode: 'create' | 'edit';
  ticketId: string;
  ticketLatitude?: number | null;
  ticketLongitude?: number | null;
  isLifeThreatening?: boolean;
  existingSteps: TicketStep[];
  editingStep?: TicketStep | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

type PlacementMode = 'after' | 'parallel' | 'between';

function getStepInstanceId(st: any): string {
  return String(st?.id || st?.ticketStepId || st?.stepInstanceId || '').trim();
}

function getStrategyLabel(strategy?: string): string {
  switch (String(strategy || '').toUpperCase()) {
    case 'THIRD_PARTY_DIRECT':
      return 'Đầu mối duy nhất của Đơn vị bên thứ 3';
    case 'SMART_SCORING_3_TIER':
      return 'Đội đang rảnh • Khớp chuyên môn • Ít việc & gần hiện trường nhất';
    case 'QUEUE_WAIT_FALLBACK':
      return 'Tất cả Đội đang bận — chọn Đội có hàng chờ ngắn nhất';
    case 'SOS_QUEUE_WAIT_FALLBACK':
      return 'Ưu tiên khẩn cấp (SOS) — chọn Đội ít việc SOS & gần hiện trường nhất';
    default:
      return 'Gợi ý điều phối thông minh';
  }
}

export default function AdditionalStepModal({
  open,
  mode,
  ticketId,
  ticketLatitude,
  ticketLongitude,
  isLifeThreatening = false,
  existingSteps,
  editingStep,
  onClose,
  onSaved,
}: Props) {
  const [catalogSteps, setCatalogSteps] = useState<AdminStep[]>([]);
  const [subCategories, setSubCategories] = useState<AdminSubCategory[]>([]);
  const [managedDepts, setManagedDepts] = useState<
    Array<{ departmentId: string; name: string; staffs: DepartmentStaffUser[] }>
  >([]);
  const [loadingInit, setLoadingInit] = useState(false);

  const [selectedSubCatFilter, setSelectedSubCatFilter] = useState('');
  const [selectedStepId, setSelectedStepId] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedAssigneeId, setSelectedAssigneeId] = useState('');
  const [placementMode, setPlacementMode] = useState<PlacementMode>('after');
  const [dependsOnStepIds, setDependsOnStepIds] = useState<string[]>([]);
  const [dependentStepIds, setDependentStepIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  const [smartLoading, setSmartLoading] = useState(false);
  const [smartRec, setSmartRec] = useState<SmartDispatchRecommendation | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const editingInstanceId = editingStep ? getStepInstanceId(editingStep) : '';
  const editingStatusUpper = String(editingStep?.status || 'ASSIGNED').toUpperCase();
  const canChangeTemplateStep = mode === 'create' || editingStatusUpper === 'ASSIGNED';

  const otherTicketSteps = useMemo(
    () =>
      existingSteps.filter((s) => {
        const sid = getStepInstanceId(s);
        return Boolean(sid) && sid !== editingInstanceId;
      }),
    [existingSteps, editingInstanceId]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingInit(true);
    setErrorMsg(null);
    setSmartRec(null);

    const initAssigneeId = mode === 'edit' && editingStep ? String(editingStep.assigneeId || '') : '';

    Promise.allSettled([getAdminSteps(), getAllSubCategories(), getManagerDepartments()]).then(
      async ([stepsRes, subCatsRes, deptsRes]) => {
        if (!active) return;

        let loadedSubCats: AdminSubCategory[] = [];
        if (subCatsRes.status === 'fulfilled') {
          const scRaw: any = subCatsRes.value;
          loadedSubCats = Array.isArray(scRaw)
            ? scRaw
            : Array.isArray(scRaw?.data)
            ? scRaw.data
            : Array.isArray(scRaw?.content)
            ? scRaw.content
            : [];
          setSubCategories(loadedSubCats);
        }

        // Unwrap ApiResponse<{ data: AdminStep[] }> từ getAdminSteps()
        let loadedSteps: AdminStep[] = [];
        if (stepsRes.status === 'fulfilled') {
          const stRaw: any = stepsRes.value;
          loadedSteps = Array.isArray(stRaw)
            ? stRaw
            : Array.isArray(stRaw?.data)
            ? stRaw.data
            : Array.isArray(stRaw?.content)
            ? stRaw.content
            : [];
        }

        // Fallback cho Manager nếu GET /api/v1/admin/steps trả rỗng hoặc 403 Forbidden:
        // dùng GET /api/v1/admin/steps/sub-category?subCategoryIds=...
        if (loadedSteps.length === 0 && loadedSubCats.length > 0) {
          try {
            const subCatIds = loadedSubCats
              .map((sc) => sc.subCategoryId)
              .filter(Boolean);
            if (subCatIds.length > 0) {
              const fallbackSteps = await getStepsBySubCategories(subCatIds);
              const uniqMap = new Map<string, AdminStep>();
              fallbackSteps.forEach((st) => {
                if (st && st.stepId && !uniqMap.has(st.stepId)) {
                  uniqMap.set(st.stepId, st as AdminStep);
                }
              });
              loadedSteps = Array.from(uniqMap.values());
            }
          } catch {
            // Bỏ qua lỗi phụ
          }
        }

        if (active) {
          setCatalogSteps(loadedSteps);
        }

        if (deptsRes.status === 'fulfilled' && Array.isArray(deptsRes.value)) {
          const parsed = await Promise.all(
            deptsRes.value.map(async (d: any) => {
              const deptId = String(d.departmentId || d.id || '');
              const deptName = String(d.departmentName || d.name || 'Cơ quan phụ trách');
              let rawUsers: any[] = Array.isArray(d.staffs)
                ? d.staffs
                : Array.isArray(d.users)
                ? d.users
                : [];

              // Fallback gọi GET /api/v1/departments/{id}/users nếu danh sách phòng ban chưa đính kèm nhân sự
              if (rawUsers.length === 0 && deptId) {
                try {
                  const fetched = await getDepartmentUsers(deptId);
                  if (Array.isArray(fetched) && fetched.length > 0) {
                    rawUsers = fetched;
                  }
                } catch {
                  // Bỏ qua lỗi phụ
                }
              }

              const activeStaffs: DepartmentStaffUser[] = rawUsers
                .filter((u: any) => {
                  const roleStr = String(u.roleName || u.role || 'STAFF').toUpperCase();
                  const statusStr = String(u.status || 'ACTIVE').toUpperCase();
                  return roleStr.includes('STAFF') && statusStr === 'ACTIVE';
                })
                .map((u: any) => ({
                  userId: String(u.userId || u.id || ''),
                  id: String(u.userId || u.id || ''),
                  email: u.email || '',
                  fullName: u.fullName || u.name || 'Đội hiện trường',
                  departmentId: deptId,
                  departmentName: deptName,
                  isAvailable: u.isAvailable !== false,
                  completedTasksCount: Number(u.completedTasksCount ?? 0),
                  specialties: Array.isArray(u.specialties) ? u.specialties : [],
                }))
                .filter((u: DepartmentStaffUser) => Boolean(u.userId));

              return {
                departmentId: deptId,
                name: deptName,
                staffs: activeStaffs,
              };
            })
          );

          if (!active) return;
          setManagedDepts(parsed);

          // Tự động chọn đúng phòng ban chứa nhân sự đang sửa (hoặc phòng ban đầu tiên có Đội)
          if (initAssigneeId) {
            const ownerDept = parsed.find((d) =>
              d.staffs.some((s) => s.userId === initAssigneeId)
            );
            setSelectedDeptId(ownerDept ? ownerDept.departmentId : '');
          } else {
            const firstWithStaff = parsed.find((d) => d.staffs.length > 0) || parsed[0];
            setSelectedDeptId(firstWithStaff ? firstWithStaff.departmentId : '');
          }
        }
        if (active) setLoadingInit(false);
      }
    );

    if (mode === 'edit' && editingStep) {
      setSelectedStepId(String(editingStep.stepId || ''));
      setSelectedAssigneeId(initAssigneeId);
      const initDeps = Array.isArray(editingStep.dependsOnStepIds)
        ? [...editingStep.dependsOnStepIds]
        : [];
      const currentDependents = existingSteps
        .filter((s) => {
          const sid = getStepInstanceId(s);
          if (!sid || sid === editingInstanceId) return false;
          const deps = Array.isArray(s.dependsOnStepIds) ? s.dependsOnStepIds : [];
          return deps.includes(editingInstanceId);
        })
        .map(getStepInstanceId);

      setDependsOnStepIds(initDeps);
      setDependentStepIds(currentDependents);
      if (currentDependents.length > 0) {
        setPlacementMode('between');
      } else if (initDeps.length > 0) {
        setPlacementMode('after');
      } else {
        setPlacementMode('parallel');
      }
      setNotes(editingStep.notes || '');
    } else {
      setSelectedStepId('');
      setSelectedAssigneeId('');
      setDependentStepIds([]);
      setNotes('');
      // Mặc định ở chế độ tạo mới: nếu hồ sơ đã có bước thì chọn chế độ "Nối tiếp sau bước khác"
      if (otherTicketSteps.length > 0) {
        setPlacementMode('after');
        const lastStepId = getStepInstanceId(otherTicketSteps[otherTicketSteps.length - 1]);
        setDependsOnStepIds(lastStepId ? [lastStepId] : []);
      } else {
        setPlacementMode('parallel');
        setDependsOnStepIds([]);
      }
    }
    setSelectedSubCatFilter('');

    return () => {
      active = false;
    };
  }, [open, mode, editingStep]);

  const subCatNameById = useMemo(() => {
    const map = new Map<string, string>();
    subCategories.forEach((sc) => {
      if (sc.subCategoryId) map.set(sc.subCategoryId, sc.name);
    });
    return map;
  }, [subCategories]);

  // Gom nhóm danh mục bước xử lý theo Loại sự cố (Danh mục con)
  const groupedCatalogSteps = useMemo(() => {
    const groups = new Map<string, { label: string; steps: AdminStep[] }>();
    const filtered = selectedSubCatFilter
      ? catalogSteps.filter((s) => s.subCategoryId === selectedSubCatFilter)
      : catalogSteps;

    filtered.forEach((s) => {
      const key = s.subCategoryId || '_other';
      const label = subCatNameById.get(key) || 'Danh mục chung';
      if (!groups.has(key)) {
        groups.set(key, { label, steps: [] });
      }
      groups.get(key)!.steps.push(s);
    });
    return Array.from(groups.values());
  }, [catalogSteps, selectedSubCatFilter, subCatNameById]);

  const selectedCatalogObj = useMemo(
    () => catalogSteps.find((s) => s.stepId === selectedStepId) || null,
    [catalogSteps, selectedStepId]
  );

  const allManagedStaffs = useMemo(() => {
    const map = new Map<string, DepartmentStaffUser>();
    managedDepts.forEach((d) => {
      d.staffs.forEach((s) => {
        if (s.userId && !map.has(s.userId)) {
          map.set(s.userId, s);
        }
      });
    });
    return Array.from(map.values());
  }, [managedDepts]);

  const filteredStaffs = useMemo(() => {
    const base = !selectedDeptId
      ? allManagedStaffs
      : managedDepts.find((d) => d.departmentId === selectedDeptId)?.staffs || allManagedStaffs;

    const reqSpecId = selectedCatalogObj?.requiredSpecialtyId;
    if (!reqSpecId) return base;

    // Đưa các Đội khớp chuyên môn lên đầu danh sách để Manager dễ chọn
    return [...base].sort((a, b) => {
      const aMatch = (a.specialties || []).some((sp: any) => sp.specialtyId === reqSpecId) ? 1 : 0;
      const bMatch = (b.specialties || []).some((sp: any) => sp.specialtyId === reqSpecId) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      const aAvail = a.isAvailable !== false ? 1 : 0;
      const bAvail = b.isAvailable !== false ? 1 : 0;
      return bAvail - aAvail;
    });
  }, [managedDepts, selectedDeptId, allManagedStaffs, selectedCatalogObj]);

  function handleChangePlacementMode(next: PlacementMode) {
    setPlacementMode(next);
    if (next === 'parallel') {
      setDependsOnStepIds([]);
      setDependentStepIds([]);
    } else if (next === 'after') {
      setDependentStepIds([]);
      if (dependsOnStepIds.length === 0 && otherTicketSteps.length > 0) {
        const lastId = getStepInstanceId(otherTicketSteps[otherTicketSteps.length - 1]);
        if (lastId) setDependsOnStepIds([lastId]);
      }
    }
  }

  function toggleDep(id: string) {
    setDependsOnStepIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      if (!exists) {
        setDependentStepIds((deps) => deps.filter((x) => x !== id));
      }
      return next;
    });
  }

  function toggleDependent(id: string) {
    setDependentStepIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleSmartRecommend() {
    const deptId = selectedDeptId || managedDepts[0]?.departmentId;
    if (!deptId) {
      setErrorMsg('Vui lòng chọn một Cơ quan phụ trách cụ thể để chạy Gợi ý Đội.');
      return;
    }
    setSmartLoading(true);
    setErrorMsg(null);
    try {
      const rec = await recommendStaffForDispatch({
        departmentId: deptId,
        stepId: selectedStepId || undefined,
        latitude: ticketLatitude ?? null,
        longitude: ticketLongitude ?? null,
        isLifeThreatening,
        limit: 5,
      });
      setSmartRec(rec);
      if (rec.matched && rec.selectedCandidate?.userId) {
        setSelectedAssigneeId(rec.selectedCandidate.userId);
      } else if (rec.candidates.length === 0) {
        setErrorMsg(
          'Không tìm thấy Đội phù hợp chuyên môn trong cơ quan này. Bạn có thể chọn cơ quan khác hoặc chọn Đội thủ công.'
        );
      }
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể lấy gợi ý Đội phù hợp.');
    } finally {
      setSmartLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStepId) {
      setErrorMsg('Vui lòng chọn công việc (bước xử lý) cần thêm.');
      return;
    }
    if (!selectedAssigneeId) {
      setErrorMsg('Vui lòng chọn Đội thực hiện phụ trách bước này.');
      return;
    }
    if (placementMode === 'after' && otherTicketSteps.length > 0 && dependsOnStepIds.length === 0) {
      setErrorMsg(
        'Vui lòng chọn ít nhất 1 bước cần chờ xong trước, hoặc chuyển sang chế độ "Làm ngay (Song song)".'
      );
      return;
    }

    const finalDependsOn = placementMode === 'parallel' ? [] : dependsOnStepIds;
    const finalDependents = placementMode === 'between' ? dependentStepIds : [];

    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        stepId: selectedStepId,
        assigneeId: selectedAssigneeId,
        dependsOnStepIds: finalDependsOn,
        dependentStepIds: finalDependents,
        notes: notes.trim(),
      };
      if (mode === 'create') {
        await addAdditionalTicketStep(ticketId, payload);
      } else if (editingInstanceId) {
        await updateAdditionalTicketStep(editingInstanceId, payload);
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Lưu bước bổ sung thất bại.');
    } finally {
      setSaving(false);
    }
  }

  const prevStepLabels = useMemo(
    () =>
      otherTicketSteps
        .map((s, idx) => ({ id: getStepInstanceId(s), num: idx + 1, name: s.stepName || `Bước ${idx + 1}` }))
        .filter((s) => (placementMode === 'parallel' ? false : dependsOnStepIds.includes(s.id))),
    [otherTicketSteps, dependsOnStepIds, placementMode]
  );

  const nextStepLabels = useMemo(
    () =>
      otherTicketSteps
        .map((s, idx) => ({ id: getStepInstanceId(s), num: idx + 1, name: s.stepName || `Bước ${idx + 1}` }))
        .filter((s) => (placementMode === 'between' ? dependentStepIds.includes(s.id) : false)),
    [otherTicketSteps, dependentStepIds, placementMode]
  );

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="relative px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between flex-shrink-0">
          <div className="absolute top-0 left-0 right-0 h-[3px] bg-orange-500" />
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              {mode === 'create'
                ? 'Thêm bước xử lý phát sinh'
                : 'Chỉnh sửa bước xử lý bổ sung'}
            </h3>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              Chọn công việc phát sinh, giao cho Đội phụ trách và đặt vị trí trong quy trình hiện tại.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {errorMsg}
            </div>
          )}

          {loadingInit && (
            <p className="text-xs text-orange-600 font-semibold">
              Đang tải danh sách công việc và các Đội phụ trách...
            </p>
          )}

          {/* BƯỚC 1: CHỌN CÔNG VIỆC */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[11px] font-bold flex items-center justify-center">
                  1
                </span>
                <span className="text-xs font-bold text-slate-900">
                  Chọn công việc cần thêm <span className="text-red-500">*</span>
                </span>
              </div>
              {!canChangeTemplateStep && (
                <span className="text-[10.5px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  Bước đang thực hiện — không đổi được tên công việc
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              {canChangeTemplateStep && (
                <div className="sm:col-span-5">
                  <label className="text-[10.5px] font-semibold text-slate-500 block mb-1">
                    Lọc theo loại sự cố
                  </label>
                  <select
                    value={selectedSubCatFilter}
                    onChange={(e) => setSelectedSubCatFilter(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-orange-500"
                  >
                    <option value="">Tất cả loại sự cố ({catalogSteps.length} bước)</option>
                    {subCategories.map((sc) => (
                      <option key={sc.subCategoryId} value={sc.subCategoryId}>
                        {sc.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={canChangeTemplateStep ? 'sm:col-span-7' : 'sm:col-span-12'}>
                <label className="text-[10.5px] font-semibold text-slate-500 block mb-1">
                  Tên bước xử lý mẫu
                </label>
                <select
                  disabled={!canChangeTemplateStep}
                  value={selectedStepId}
                  onChange={(e) => {
                    setSelectedStepId(e.target.value);
                    setSmartRec(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-orange-500 disabled:bg-slate-100 disabled:text-slate-500"
                >
                  <option value="">— Chọn bước xử lý —</option>
                  {groupedCatalogSteps.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.steps.map((s) => (
                        <option key={s.stepId} value={s.stepId}>
                          {s.stepName} ({s.duration} giờ)
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>

            {selectedCatalogObj && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 space-y-1.5">
                {selectedCatalogObj.description && (
                  <p className="text-[11.5px] text-slate-600 leading-relaxed">
                    {selectedCatalogObj.description}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-orange-700">
                    Thời hạn tự động: {selectedCatalogObj.duration} giờ
                  </span>
                  {selectedCatalogObj.requiredSpecialtyName && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-50 border border-purple-200 font-semibold text-purple-700">
                      Chuyên môn: {selectedCatalogObj.requiredSpecialtyName}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-medium text-slate-700">
                    Checklist: {selectedCatalogObj.subSteps?.length || 0} mục
                  </span>
                  {selectedCatalogObj.isPDF && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                      <FilePdfIcon className="w-3 h-3" />
                      Bắt buộc PDF
                    </span>
                  )}
                  {selectedCatalogObj.isImage && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      <ImageIcon className="w-3 h-3" />
                      Bắt buộc Ảnh
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* BƯỚC 2: CHỌN CƠ QUAN & ĐỘI THỰC HIỆN */}
          <div className="rounded-2xl border border-orange-200/80 bg-orange-50/35 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[11px] font-bold flex items-center justify-center">
                  2
                </span>
                <span className="text-xs font-bold text-slate-900">
                  Giao cho Cơ quan & Đội thực hiện <span className="text-red-500">*</span>
                </span>
              </div>
              <button
                type="button"
                disabled={smartLoading || managedDepts.length === 0}
                onClick={handleSmartRecommend}
                className="h-7 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 transition-colors"
                title="Tự động chấm điểm theo chuyên môn, số việc đang làm và khoảng cách hiện trường"
              >
                {smartLoading ? 'Đang tìm Đội...' : 'Gợi ý Đội phù hợp nhất'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
                  Cơ quan phụ trách
                </label>
                <select
                  value={selectedDeptId}
                  onChange={(e) => {
                    setSelectedDeptId(e.target.value);
                    setSelectedAssigneeId('');
                    setSmartRec(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-orange-500"
                >
                  <option value="">Tất cả cơ quan quản lý ({allManagedStaffs.length} Đội)</option>
                  {managedDepts.map((d) => (
                    <option key={d.departmentId} value={d.departmentId}>
                      {d.name} ({d.staffs.length} Đội)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10.5px] font-semibold text-slate-600 block mb-1">
                  Đội thực hiện
                </label>
                <select
                  value={selectedAssigneeId}
                  onChange={(e) => setSelectedAssigneeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-orange-500"
                >
                  <option value="">— Chọn Đội thực hiện —</option>
                  {filteredStaffs.map((u) => {
                    const reqSpecId = selectedCatalogObj?.requiredSpecialtyId;
                    const matchSpec =
                      Boolean(reqSpecId) &&
                      (u.specialties || []).some((sp: any) => sp.specialtyId === reqSpecId);
                    return (
                      <option key={u.userId} value={u.userId}>
                        {u.fullName} ({u.isAvailable !== false ? 'Đang rảnh' : 'Đang bận'}
                        {matchSpec ? ' • ✓ Khớp chuyên môn' : ''})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {smartRec && smartRec.candidates.length > 0 && (
              <div className="rounded-xl bg-white/90 border border-orange-200 p-2.5 space-y-1.5">
                <p className="text-[11px] font-semibold text-orange-900">
                  {getStrategyLabel(smartRec.dispatchStrategy)}:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {smartRec.candidates.slice(0, 3).map((c) => (
                    <button
                      key={c.userId}
                      type="button"
                      onClick={() => setSelectedAssigneeId(c.userId)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1 transition-colors ${
                        selectedAssigneeId === c.userId
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white text-slate-700 border-orange-200 hover:bg-orange-50'
                      }`}
                    >
                      {selectedAssigneeId === c.userId && <CheckIcon className="w-3 h-3" />}
                      <span>
                        #{c.rank} {c.fullName}
                        {c.willQueueOnAssign ? ' (Xếp hàng chờ)' : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* BƯỚC 3: ĐẶT VỊ TRÍ TRONG QUY TRÌNH */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[11px] font-bold flex items-center justify-center">
                3
              </span>
              <span className="text-xs font-bold text-slate-900">
                Đặt vị trí trong quy trình hiện tại
              </span>
            </div>

            {otherTicketSteps.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                Hồ sơ chưa có bước nào khác — bước mới sẽ bắt đầu thực hiện ngay.
              </p>
            ) : (
              <>
                {/* 3 nút chọn kiểu chèn trực quan */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleChangePlacementMode('after')}
                    className={`text-left rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                      placementMode === 'after'
                        ? 'bg-orange-50 border-orange-400 text-orange-950'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-bold">Nối tiếp sau bước khác</p>
                    <p className="text-[10.5px] opacity-80 mt-0.5">
                      Chờ 1 hoặc nhiều bước xong rồi mới chạy
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleChangePlacementMode('parallel')}
                    className={`text-left rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                      placementMode === 'parallel'
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-bold">Làm ngay (Song song)</p>
                    <p className="text-[10.5px] opacity-80 mt-0.5">
                      Không chờ bước nào, giao Đội làm ngay
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleChangePlacementMode('between')}
                    className={`text-left rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                      placementMode === 'between'
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-bold">Chèn vào giữa 2 bước</p>
                    <p className="text-[10.5px] opacity-80 mt-0.5">
                      Chọn cả bước làm trước và bước chờ sau
                    </p>
                  </button>
                </div>

                {/* Danh sách chọn bước theo chế độ */}
                {placementMode !== 'parallel' && (
                  <div
                    className={`grid grid-cols-1 ${
                      placementMode === 'between' ? 'sm:grid-cols-2' : ''
                    } gap-3`}
                  >
                    {/* Cột Chờ bước nào xong trước */}
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold text-slate-700">
                        Thực hiện SAU khi bước nào xong?
                      </p>
                      <div className="max-h-36 overflow-y-auto space-y-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                        {otherTicketSteps.map((s, idx) => {
                          const sid = getStepInstanceId(s);
                          const checked = dependsOnStepIds.includes(sid);
                          const stBadge = statusInfo(s.status || 'ASSIGNED');
                          return (
                            <label
                              key={`dep-${sid}`}
                              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-orange-50 border border-orange-300 font-semibold text-orange-950'
                                  : 'hover:bg-white text-slate-700 border border-transparent'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDep(sid)}
                                className="rounded text-orange-600 cursor-pointer"
                              />
                              <span className="flex-1 truncate">
                                Bước {idx + 1}: {s.stepName || `Bước ${idx + 1}`}
                              </span>
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${stBadge.cls}`}
                              >
                                {stBadge.label}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Cột Bước nào phải chờ bước mới này xong (chỉ hiện khi chọn "Chèn vào giữa") */}
                    {placementMode === 'between' && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold text-slate-700">
                          Bước nào phải CHỜ bước mới này xong?
                        </p>
                        <div className="max-h-36 overflow-y-auto space-y-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                          {otherTicketSteps.filter(
                            (s) => !dependsOnStepIds.includes(getStepInstanceId(s))
                          ).length === 0 ? (
                            <p className="text-[11px] italic text-slate-400 px-2 py-1">
                              Tất cả các bước còn lại đã được chọn làm bước làm trước.
                            </p>
                          ) : (
                            otherTicketSteps
                              .filter((s) => !dependsOnStepIds.includes(getStepInstanceId(s)))
                              .map((s) => {
                                const sid = getStepInstanceId(s);
                                const origIdx = otherTicketSteps.findIndex(
                                  (x) => getStepInstanceId(x) === sid
                                );
                                const checked = dependentStepIds.includes(sid);
                                const stUpper = String(s.status || '').toUpperCase();
                                const isAlreadyFinished =
                                  stUpper === 'RESOLVED' || stUpper === 'COMPLETED';
                                const stBadge = statusInfo(s.status || 'ASSIGNED');
                                return (
                                  <label
                                    key={`post-${sid}`}
                                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                                      isAlreadyFinished
                                        ? 'opacity-50 cursor-not-allowed text-slate-400'
                                        : checked
                                        ? 'bg-indigo-50 border border-indigo-300 font-semibold text-indigo-950 cursor-pointer'
                                        : 'hover:bg-white text-slate-700 border border-transparent cursor-pointer'
                                    }`}
                                    title={
                                      isAlreadyFinished
                                        ? 'Bước này đã hoàn thành nên không thể đặt làm bước chờ sau'
                                        : undefined
                                    }
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isAlreadyFinished}
                                      checked={checked}
                                      onChange={() => toggleDependent(sid)}
                                      className="rounded text-indigo-600 cursor-pointer disabled:cursor-not-allowed"
                                    />
                                    <span className="flex-1 truncate">
                                      Bước {origIdx + 1}: {s.stepName || `Bước ${origIdx + 1}`}
                                    </span>
                                    <span
                                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${stBadge.cls}`}
                                    >
                                      {stBadge.label}
                                    </span>
                                  </label>
                                );
                              })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Xem trước thứ tự chạy (Mini Flow Preview) */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5">
                  <p className="text-[10.5px] font-bold text-slate-500 mb-1.5">
                    Xem trước thứ tự thực hiện:
                  </p>
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                    {prevStepLabels.length > 0 ? (
                      prevStepLabels.map((p) => (
                        <span
                          key={`pv-prev-${p.id}`}
                          className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-medium"
                        >
                          B{p.num}: {p.name}
                        </span>
                      ))
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
                        Bắt đầu ngay
                      </span>
                    )}

                    <span className="text-slate-400 font-bold">→</span>

                    <span className="px-2.5 py-0.5 rounded-md bg-orange-600 text-white font-bold shadow-2xs">
                      Bước bổ sung: {selectedCatalogObj?.stepName || '(Chưa chọn)'}
                    </span>

                    {nextStepLabels.length > 0 && (
                      <>
                        <span className="text-slate-400 font-bold">→</span>
                        {nextStepLabels.map((n) => (
                          <span
                            key={`pv-next-${n.id}`}
                            className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 font-medium"
                          >
                            B{n.num}: {n.name}
                          </span>
                        ))}
                      </>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* GHI CHÚ */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700 block">
              Ghi chú chỉ đạo cho Đội thực hiện (tùy chọn)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ví dụ: Phát sinh kiểm tra trụ điện nghiêng cần gia cố trước khi thông xe..."
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs text-slate-900 outline-none focus:border-orange-500"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
            >
              {saving
                ? 'Đang lưu...'
                : mode === 'create'
                ? '+ Thêm bước bổ sung'
                : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
