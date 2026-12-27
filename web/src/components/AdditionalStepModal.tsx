import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  AdminStep,
  DepartmentStaffUser,
  TicketStep,
  SmartDispatchRecommendation,
  getAdminSteps,
  getManagerDepartments,
  recommendStaffForDispatch,
  addAdditionalTicketStep,
  updateAdditionalTicketStep,
  ApiError,
} from '../services';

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

function getStepInstanceId(st: any): string {
  return String(st?.id || st?.ticketStepId || st?.stepInstanceId || '').trim();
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
  const [managedDepts, setManagedDepts] = useState<
    Array<{ departmentId: string; name: string; staffs: DepartmentStaffUser[] }>
  >([]);
  const [loadingInit, setLoadingInit] = useState(false);

  const [stepSearch, setStepSearch] = useState('');
  const [selectedStepId, setSelectedStepId] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedAssigneeId, setSelectedAssigneeId] = useState('');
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

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingInit(true);
    setErrorMsg(null);
    setSmartRec(null);

    Promise.allSettled([getAdminSteps(), getManagerDepartments()]).then(
      ([stepsRes, deptsRes]) => {
        if (!active) return;
        if (stepsRes.status === 'fulfilled' && Array.isArray(stepsRes.value)) {
          setCatalogSteps(stepsRes.value);
        }
        if (deptsRes.status === 'fulfilled' && Array.isArray(deptsRes.value)) {
          const parsed = deptsRes.value.map((d: any) => {
            const rawUsers = Array.isArray(d.staffs)
              ? d.staffs
              : Array.isArray(d.users)
              ? d.users
              : [];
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
                fullName: u.fullName || u.name || 'Cán bộ kỹ thuật',
                departmentId: d.departmentId,
                departmentName: d.departmentName || d.name || '',
                isAvailable: u.isAvailable !== false,
                completedTasksCount: Number(u.completedTasksCount ?? 0),
                specialties: Array.isArray(u.specialties) ? u.specialties : [],
              }))
              .filter((u: DepartmentStaffUser) => Boolean(u.userId));
            return {
              departmentId: String(d.departmentId || d.id || ''),
              name: String(d.departmentName || d.name || 'Phòng ban'),
              staffs: activeStaffs,
            };
          });
          setManagedDepts(parsed);
          if (parsed.length > 0 && !selectedDeptId) {
            setSelectedDeptId(parsed[0].departmentId);
          }
        }
        setLoadingInit(false);
      }
    );

    if (mode === 'edit' && editingStep) {
      setSelectedStepId(String(editingStep.stepId || ''));
      setSelectedAssigneeId(String(editingStep.assigneeId || ''));
      setDependsOnStepIds(
        Array.isArray(editingStep.dependsOnStepIds) ? [...editingStep.dependsOnStepIds] : []
      );
      // Tính danh sách bước hiện có đang phụ thuộc vào editingInstanceId
      const currentDependents = existingSteps
        .filter((s) => {
          const sid = getStepInstanceId(s);
          if (!sid || sid === editingInstanceId) return false;
          const deps = Array.isArray(s.dependsOnStepIds) ? s.dependsOnStepIds : [];
          return deps.includes(editingInstanceId);
        })
        .map(getStepInstanceId);
      setDependentStepIds(currentDependents);
      setNotes(editingStep.notes || '');
    } else {
      setSelectedStepId('');
      setSelectedAssigneeId('');
      setDependsOnStepIds([]);
      setDependentStepIds([]);
      setNotes('');
    }
    setStepSearch('');

    return () => {
      active = false;
    };
  }, [open, mode, editingStep]);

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
    if (!selectedDeptId) return allManagedStaffs;
    const dept = managedDepts.find((d) => d.departmentId === selectedDeptId);
    return dept ? dept.staffs : allManagedStaffs;
  }, [managedDepts, selectedDeptId, allManagedStaffs]);

  const filteredCatalogSteps = useMemo(() => {
    const q = stepSearch.trim().toLowerCase();
    if (!q) return catalogSteps;
    return catalogSteps.filter(
      (s) =>
        s.stepName.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        (s.requiredSpecialtyName || '').toLowerCase().includes(q)
    );
  }, [catalogSteps, stepSearch]);

  const selectedCatalogObj = useMemo(
    () => catalogSteps.find((s) => s.stepId === selectedStepId) || null,
    [catalogSteps, selectedStepId]
  );

  const otherTicketSteps = useMemo(
    () =>
      existingSteps.filter((s) => {
        const sid = getStepInstanceId(s);
        return Boolean(sid) && sid !== editingInstanceId;
      }),
    [existingSteps, editingInstanceId]
  );

  function toggleDep(id: string) {
    setDependsOnStepIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      // Không cho chọn 1 bước vừa là tiền đề vừa là hậu đề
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
      setErrorMsg('Vui lòng chọn phòng ban để chạy Smart Dispatch.');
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
      }
    } catch (err: any) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể lấy gợi ý Smart Dispatch.');
    } finally {
      setSmartLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStepId) {
      setErrorMsg('Vui lòng chọn Bước xử lý từ danh mục.');
      return;
    }
    if (!selectedAssigneeId) {
      setErrorMsg('Vui lòng chọn Cán bộ / Đội thực hiện (STAFF đang hoạt động).');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        stepId: selectedStepId,
        assigneeId: selectedAssigneeId,
        dependsOnStepIds,
        dependentStepIds,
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
                ? 'Thêm bước xử lý bổ sung (V51)'
                : 'Chỉnh sửa bước xử lý bổ sung'}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Thời hạn xử lý (SLA) và checklist mẫu sẽ được hệ thống tự động thiết lập theo bước được chọn.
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {errorMsg}
            </div>
          )}

          {loadingInit && (
            <p className="text-xs text-orange-600 font-semibold">
              Đang tải danh mục bước xử lý và nhân sự phòng ban...
            </p>
          )}

          {/* 1. Chọn bước từ danh mục */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-bold text-slate-700">
                Bước xử lý (từ danh mục hệ thống) <span className="text-red-500">*</span>
              </label>
              {!canChangeTemplateStep && (
                <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  Chỉ được đổi bước mẫu khi đang ASSIGNED
                </span>
              )}
            </div>
            {canChangeTemplateStep && (
              <input
                type="text"
                value={stepSearch}
                onChange={(e) => setStepSearch(e.target.value)}
                placeholder="Tìm nhanh tên bước hoặc chuyên môn..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3 py-1.5 text-xs outline-none focus:border-orange-500"
              />
            )}
            <select
              disabled={!canChangeTemplateStep}
              value={selectedStepId}
              onChange={(e) => {
                setSelectedStepId(e.target.value);
                setSmartRec(null);
              }}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-orange-500 disabled:opacity-60"
            >
              <option value="">— Chọn bước xử lý —</option>
              {filteredCatalogSteps.map((s) => (
                <option key={s.stepId} value={s.stepId}>
                  {s.stepName} ({s.duration}h
                  {s.requiredSpecialtyName ? ` · CM: ${s.requiredSpecialtyName}` : ''})
                </option>
              ))}
            </select>
            {selectedCatalogObj && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span>
                  SLA tự động: <strong className="text-orange-700">{selectedCatalogObj.duration} giờ</strong>
                </span>
                {selectedCatalogObj.requiredSpecialtyName && (
                  <span>
                    · Chuyên môn: <strong className="text-purple-700">{selectedCatalogObj.requiredSpecialtyName}</strong>
                  </span>
                )}
                <span>
                  · Checklist mẫu: <strong>{selectedCatalogObj.subSteps?.length || 0} mục</strong>
                </span>
              </div>
            )}
          </div>

          {/* 2. Chọn phòng ban & Đội (STAFF) + Smart Dispatch */}
          <div className="rounded-2xl border border-orange-200/80 bg-orange-50/35 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-[11px] font-bold text-slate-800">
                Phân công Đội / Cán bộ xử lý <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                disabled={smartLoading || managedDepts.length === 0}
                onClick={handleSmartRecommend}
                className="h-7 px-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                {smartLoading ? 'Đang gợi ý...' : '🎯 Gợi ý Đội (Smart Dispatch)'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={selectedDeptId}
                onChange={(e) => {
                  setSelectedDeptId(e.target.value);
                  setSmartRec(null);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-orange-500"
              >
                <option value="">Tất cả phòng ban quản lý ({allManagedStaffs.length} Đội)</option>
                {managedDepts.map((d) => (
                  <option key={d.departmentId} value={d.departmentId}>
                    {d.name} ({d.staffs.length} Đội)
                  </option>
                ))}
              </select>

              <select
                value={selectedAssigneeId}
                onChange={(e) => setSelectedAssigneeId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 font-semibold outline-none focus:border-orange-500"
              >
                <option value="">— Chọn Đội / Cán bộ thực hiện —</option>
                {filteredStaffs.map((u) => (
                  <option key={u.userId} value={u.userId}>
                    {u.fullName} [{u.isAvailable !== false ? 'Rảnh' : 'Đang bận'}]
                  </option>
                ))}
              </select>
            </div>

            {smartRec && smartRec.candidates.length > 0 && (
              <div className="space-y-1 pt-1">
                <p className="text-[10.5px] font-bold text-orange-900">
                  Gợi ý ({smartRec.dispatchStrategy}):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {smartRec.candidates.slice(0, 3).map((c) => (
                    <button
                      key={c.userId}
                      type="button"
                      onClick={() => setSelectedAssigneeId(c.userId)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        selectedAssigneeId === c.userId
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white text-slate-700 border-orange-200 hover:bg-orange-50'
                      }`}
                    >
                      #{c.rank} {c.fullName}
                      {c.willQueueOnAssign ? ' (Sẽ xếp hàng chờ)' : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 3. Bước tiền đề (dependsOnStepIds - bắt buộc gửi mảng) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700 block">
              Bước tiền đề cần chờ xong trước (dependsOnStepIds) — để trống nếu là bước mở đầu
            </label>
            {otherTicketSteps.length === 0 ? (
              <p className="text-[11px] italic text-slate-400">Chưa có bước nào khác trong hồ sơ.</p>
            ) : (
              <div className="max-h-32 overflow-y-auto space-y-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                {otherTicketSteps.map((s, idx) => {
                  const sid = getStepInstanceId(s);
                  const checked = dependsOnStepIds.includes(sid);
                  return (
                    <label
                      key={`dep-${sid}`}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                        checked
                          ? 'bg-orange-50 border border-orange-300 font-semibold text-orange-950'
                          : 'hover:bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDep(sid)}
                        className="rounded text-orange-600 cursor-pointer"
                      />
                      <span className="flex-1 truncate">
                        #{idx + 1} {s.stepName || `Bước ${idx + 1}`}
                      </span>
                      <span className="text-[10px] font-mono-cf text-slate-400">
                        {s.status}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Chèn trước bước hậu đề (dependentStepIds - tùy chọn) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700 block">
              Chèn trước các bước hậu đề (dependentStepIds — tùy chọn)
            </label>
            {otherTicketSteps.filter((s) => !dependsOnStepIds.includes(getStepInstanceId(s))).length ===
            0 ? (
              <p className="text-[11px] italic text-slate-400">
                Không có bước hậu đề khả dụng.
              </p>
            ) : (
              <div className="max-h-28 overflow-y-auto space-y-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
                {otherTicketSteps
                  .filter((s) => !dependsOnStepIds.includes(getStepInstanceId(s)))
                  .map((s, idx) => {
                    const sid = getStepInstanceId(s);
                    const checked = dependentStepIds.includes(sid);
                    return (
                      <label
                        key={`post-${sid}`}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                          checked
                            ? 'bg-indigo-50 border border-indigo-300 font-semibold text-indigo-950'
                            : 'hover:bg-white text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDependent(sid)}
                          className="rounded text-indigo-600 cursor-pointer"
                        />
                        <span className="flex-1 truncate">
                          {s.stepName || `Bước ${idx + 1}`}
                        </span>
                        <span className="text-[10px] font-mono-cf text-slate-400">
                          {s.status}
                        </span>
                      </label>
                    );
                  })}
              </div>
            )}
          </div>

          {/* 5. Ghi chú */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700 block">
              Ghi chú / Yêu cầu thực hiện (tùy chọn)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ví dụ: Phát sinh kiểm tra trụ điện nghiêng cần gia cố trước khi thông xe..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white p-2.5 text-xs text-slate-900 outline-none focus:border-orange-500"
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
