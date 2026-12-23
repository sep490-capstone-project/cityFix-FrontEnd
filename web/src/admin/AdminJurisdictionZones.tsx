import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Empty,
  Input,
  Modal,
  Pagination,
  Popconfirm,
  Select,
  Space,
  Tag,
  message,
} from 'antd';
import {
  UploadOutlined,
  ReloadOutlined,
  DeleteOutlined,
  SearchOutlined,
  AimOutlined,
  EnvironmentOutlined,
} from '@ant-design/icons';
import PageHeader, { PAGE_CONTAINER, SECTION_TITLE } from '../components/PageHeader';
import { DeptLevelBadge } from '../components/StatusBadges';
import { SearchableSelect } from '../components';
import JurisdictionZoneMap from '../components/JurisdictionZoneMap';
import {
  VN_PROVINCES_2025,
  findProvince2025ByName,
  getWardsForProvince2025,
  type Province2025,
} from '../constants/vnProvinces2025';
import {
  getAdminCategories,
  getJurisdictionZones,
  importJurisdictionZonesCsv,
  resolveJurisdictionZone,
  deleteJurisdictionZone,
  getDominantZoneLevel,
  formatDepartmentLevel,
  matchesSearch,
  type AdminCategory,
  type ImportJurisdictionZonesResult,
  type JurisdictionZoneItem,
  type ManagementLevel,
  type ResolveJurisdictionResult,
} from '../services';
import { parseWktToGeoJson } from '../utils/wktParser';

export default function AdminJurisdictionZones() {
  // Server data
  const [zones, setZones] = useState<JurisdictionZoneItem[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [page, setPage] = useState(1); // 1-based for AntD Pagination
  const [pageSize, setPageSize] = useState(50);
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState<AdminCategory[]>([]);

  // Server filters
  const [provinceFilter, setProvinceFilter] = useState('');
  const [wardFilter, setWardFilter] = useState('');
  const [boundaryIdFilter, setBoundaryIdFilter] = useState('');
  const [availableWards, setAvailableWards] = useState<string[]>([]);
  const [loadingWards, setLoadingWards] = useState(false);

  // Client filters
  const [searchText, setSearchText] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | ManagementLevel>('ALL');

  // Map selection
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [zoomTrigger, setZoomTrigger] = useState(0);

  // Import CSV modal
  const [importOpen, setImportOpen] = useState(false);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportJurisdictionZonesResult | null>(null);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Resolve GPS tool
  const [resolveOpen, setResolveOpen] = useState(false);
  const [pickMode, setPickMode] = useState(false);
  const [resolveLat, setResolveLat] = useState('');
  const [resolveLng, setResolveLng] = useState('');
  const [resolveCatId, setResolveCatId] = useState<string>('');
  const [resolving, setResolving] = useState(false);
  const [resolveResult, setResolveResult] = useState<ResolveJurisdictionResult | null>(null);
  const [pickedPoint, setPickedPoint] = useState<{ lat: number; lng: number } | null>(null);

  const selectedProvinceObj = useMemo<Province2025 | undefined>(
    () => findProvince2025ByName(provinceFilter),
    [provinceFilter]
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

  useEffect(() => {
    getAdminCategories()
      .then((res: any) => {
        const list: AdminCategory[] = Array.isArray(res)
          ? res
          : Array.isArray(res?.content)
          ? res.content
          : Array.isArray(res?.data)
          ? res.data
          : [];
        const activeCats = list.filter((c) => c.isActive !== false);
        setCategories(activeCats);
        if (activeCats.length > 0 && !resolveCatId) {
          setResolveCatId(activeCats[0].categoryId || '');
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadZones = useCallback(
    async (targetPage = page, targetSize = pageSize) => {
      setLoading(true);
      try {
        const res = await getJurisdictionZones({
          province: provinceFilter.trim() || undefined,
          ward: wardFilter.trim() || undefined,
          boundaryId: boundaryIdFilter.trim() || undefined,
          page: Math.max(0, targetPage - 1),
          size: targetSize,
        });
        setZones(res.content);
        setTotalElements(res.page.totalElements);
      } catch (err: any) {
        message.error(err?.message || 'Không thể tải danh sách phân vùng GIS.');
        setZones([]);
        setTotalElements(0);
      } finally {
        setLoading(false);
      }
    },
    [provinceFilter, wardFilter, boundaryIdFilter, page, pageSize]
  );

  useEffect(() => {
    void loadZones(page, pageSize);
  }, [loadZones, page, pageSize]);

  const filteredZones = useMemo(() => {
    const q = searchText.trim();
    return zones.filter((z) => {
      if (levelFilter !== 'ALL') {
        const hasLevel =
          z.jurisdictions.some((j) => j.managementLevel === levelFilter) ||
          (z.jurisdictions.length === 0 && levelFilter === 'WARD');
        if (!hasLevel) return false;
      }
      if (!q) return true;
      const catNames = z.jurisdictions.map((j) => j.categoryName).join(' ');
      return (
        matchesSearch(z.name, q) ||
        matchesSearch(z.code, q) ||
        matchesSearch(z.description, q) ||
        matchesSearch(z.zoneType, q) ||
        matchesSearch(catNames, q)
      );
    });
  }, [zones, levelFilter, searchText]);

  const stats = useMemo(() => {
    let city = 0;
    let ward = 0;
    let third = 0;
    zones.forEach((z) => {
      const dom = getDominantZoneLevel(z);
      if (dom === 'CITY') city++;
      else if (dom === 'THIRD_PARTY') third++;
      else ward++;
    });
    return { total: totalElements || zones.length, city, ward, third };
  }, [zones, totalElements]);

  // ==================== IMPORT CSV ====================

  const handleOpenImport = () => {
    setCsvFile(null);
    setImportResult(null);
    setImportError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setImportOpen(true);
  };

  const handleFileChange = (file?: File | null) => {
    setImportError('');
    setImportResult(null);
    if (!file) {
      setCsvFile(null);
      return;
    }
    const trimmedName = (file.name || '').trim();
    const lowerName = trimmedName.toLowerCase();
    const mime = (file.type || '').toLowerCase();
    const isCsvExtension = lowerName.endsWith('.csv');
    const isCsvMime =
      mime === 'text/csv' ||
      mime === 'application/csv' ||
      mime === 'text/comma-separated-values';

    if (!isCsvExtension && !isCsvMime) {
      if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
        setImportError(
          `Tệp "${trimmedName}" đang là tệp Excel (.xlsx/.xls), không phải .csv. Vui lòng mở bằng Excel → Save As → chọn "CSV UTF-8 (Comma delimited) (*.csv)" rồi tải lên lại.`
        );
      } else if (lowerName.endsWith('.txt')) {
        setImportError(
          `Tệp "${trimmedName}" đang có phần mở rộng thật là .txt (Windows thường ẩn đuôi .txt nên nhìn giống .csv). Vui lòng đổi tên tệp sang đuôi .csv (UTF-8) rồi thử lại.`
        );
      } else {
        setImportError(
          `Tệp "${trimmedName}" (${file.type || 'không rõ định dạng'}) không đúng định dạng .csv. Vui lòng chọn tệp có đuôi .csv mã hóa UTF-8.`
        );
      }
      setCsvFile(null);
      return;
    }
    setCsvFile(file);
  };

  const handleSubmitImport = async () => {
    if (!csvFile) {
      setImportError('Vui lòng chọn tệp CSV UTF-8 trước khi tải lên.');
      return;
    }
    setImporting(true);
    setImportError('');
    try {
      const res = await importJurisdictionZonesCsv(csvFile);
      setImportResult(res);
      message.success(
        `Đã import ${res.totalRowsProcessed} dòng CSV (${res.zonesCreated} vùng mới, ${res.zonesUpdated} vùng cập nhật).`
      );
      setPage(1);
      await loadZones(1, pageSize);
    } catch (err: any) {
      const msg = err?.message || 'Import CSV phân vùng GIS thất bại.';
      setImportError(msg);
      message.error(msg);
    } finally {
      setImporting(false);
    }
  };

  // ==================== RESOLVE GPS ====================

  const runResolve = async (latNum: number, lngNum: number, catId: string) => {
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      message.warning('Vui lòng nhập tọa độ latitude và longitude hợp lệ.');
      return;
    }
    if (!catId) {
      message.warning('Vui lòng chọn Danh mục sự cố để tra cứu.');
      return;
    }
    setResolving(true);
    setPickedPoint({ lat: latNum, lng: lngNum });
    try {
      const res = await resolveJurisdictionZone({
        latitude: latNum,
        longitude: lngNum,
        categoryId: catId,
      });
      setResolveResult(res);
      if (res.matched && res.zoneId) {
        setSelectedZoneId(res.zoneId);
      }
    } catch (err: any) {
      message.error(err?.message || 'Tra cứu phân vùng GPS thất bại.');
      setResolveResult(null);
    } finally {
      setResolving(false);
    }
  };

  const handlePickCoordinateOnMap = (lat: number, lng: number) => {
    setResolveLat(String(lat));
    setResolveLng(String(lng));
    setPickedPoint({ lat, lng });
    if (resolveCatId) {
      void runResolve(lat, lng, resolveCatId);
    } else {
      message.info('Đã lấy tọa độ từ bản đồ. Hãy chọn Danh mục sự cố rồi bấm Tra cứu.');
    }
  };

  const handleManualResolve = () => {
    const latNum = Number(resolveLat.trim());
    const lngNum = Number(resolveLng.trim());
    void runResolve(latNum, lngNum, resolveCatId);
  };

  // ==================== DELETE ZONE ====================

  const handleDeleteZone = async (zone: JurisdictionZoneItem) => {
    try {
      await deleteJurisdictionZone(zone.zoneId);
      message.success(`Đã xóa mềm phân vùng "${zone.name}".`);
      if (selectedZoneId === zone.zoneId) {
        setSelectedZoneId(null);
      }
      if (resolveResult?.zoneId === zone.zoneId) {
        setResolveResult(null);
      }
      await loadZones(page, pageSize);
    } catch (err: any) {
      message.error(err?.message || 'Không thể xóa phân vùng GIS.');
    }
  };

  const hasFilters = Boolean(
    provinceFilter || wardFilter || boundaryIdFilter.trim() || searchText.trim() || levelFilter !== 'ALL'
  );

  return (
    <div className={PAGE_CONTAINER}>
      <PageHeader
        title="Phân vùng GIS"
        subtitle="Bản đồ phân vùng địa lý PostGIS (WKT), import CSV và tra cứu tự động cấp thẩm quyền xử lý theo tọa độ GPS"
        actions={
          <Space wrap>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => void loadZones(page, pageSize)}
            >
              Làm mới
            </Button>
            <Button
              type={resolveOpen ? 'primary' : 'default'}
              ghost={resolveOpen}
              icon={<AimOutlined />}
              onClick={() => {
                setResolveOpen((prev) => {
                  const next = !prev;
                  if (!next) {
                    setPickMode(false);
                  }
                  return next;
                });
              }}
            >
              Kiểm tra GPS
            </Button>
            <Button
              type="primary"
              icon={<UploadOutlined />}
              onClick={handleOpenImport}
            >
              Import CSV
            </Button>
          </Space>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Tổng phân vùng GIS', val: stats.total, tone: 'text-slate-900' },
          { label: 'Cấp Thành phố (CITY)', val: stats.city, tone: 'text-orange-600' },
          { label: 'Cấp Phường / Xã (WARD)', val: stats.ward, tone: 'text-emerald-600' },
          { label: 'Đơn vị bên thứ 3', val: stats.third, tone: 'text-purple-600' },
        ].map((k) => (
          <div
            key={k.label}
            className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-2xs"
          >
            <p className="text-[11px] font-semibold text-slate-500 mb-0">{k.label}</p>
            <p className={`text-2xl font-extrabold font-mono-cf mt-1 mb-0 ${k.tone}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          <div className="md:col-span-3">
            <SearchableSelect
              value={provinceFilter}
              placeholder="Tất cả Tỉnh / Thành phố"
              searchPlaceholder="Tìm Tỉnh / Thành phố..."
              emptyText="Không tìm thấy"
              options={[
                { value: '', label: 'Tất cả Tỉnh / Thành phố' },
                ...VN_PROVINCES_2025.map((p) => ({
                  value: p.name,
                  label: p.name,
                  searchHint: p.mergedFrom,
                })),
              ]}
              onChange={(val) => {
                setProvinceFilter(val);
                setWardFilter('');
                setPage(1);
              }}
            />
          </div>

          <div className="md:col-span-3">
            <SearchableSelect
              value={wardFilter}
              disabled={!provinceFilter}
              loading={loadingWards}
              placeholder={provinceFilter ? 'Tất cả Phường / Xã' : 'Chọn Tỉnh/TP trước'}
              searchPlaceholder="Tìm Phường / Xã..."
              emptyText="Không tìm thấy"
              options={[
                { value: '', label: 'Tất cả Phường / Xã' },
                ...availableWards.map((w) => ({ value: w, label: w })),
              ]}
              onChange={(val) => {
                setWardFilter(val);
                setPage(1);
              }}
            />
          </div>

          <div className="md:col-span-2">
            <Input
              allowClear
              placeholder="Boundary ID..."
              value={boundaryIdFilter}
              onChange={(e) => {
                setBoundaryIdFilter(e.target.value.replace(/[^\d]/g, ''));
                setPage(1);
              }}
            />
          </div>

          <div className="md:col-span-2">
            <Select
              style={{ width: '100%' }}
              value={levelFilter}
              onChange={(v) => setLevelFilter(v)}
              options={[
                { value: 'ALL', label: 'Mọi cấp quản lý' },
                { value: 'CITY', label: 'Cấp Thành phố' },
                { value: 'WARD', label: 'Cấp Phường / Xã' },
                { value: 'THIRD_PARTY', label: 'Bên thứ 3' },
              ]}
            />
          </div>

          <div className="md:col-span-2">
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="Tìm tên / mã..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
        </div>

        {hasFilters && (
          <div className="flex items-center justify-between pt-1 text-xs">
            <span className="text-slate-500">
              Đang hiển thị <strong className="text-orange-600">{filteredZones.length}</strong> /{' '}
              {zones.length} phân vùng trên trang hiện tại
            </span>
            <Button
              size="small"
              danger
              type="text"
              onClick={() => {
                setProvinceFilter('');
                setWardFilter('');
                setBoundaryIdFilter('');
                setSearchText('');
                setLevelFilter('ALL');
                setPage(1);
              }}
            >
              Xóa bộ lọc
            </Button>
          </div>
        )}
      </div>

      {/* Main Split View: Left Zone List (4/12) + Right Interactive Map (8/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: ZONE LIST */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs flex flex-col">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <h3 className={SECTION_TITLE}>
              Danh sách phân vùng ({filteredZones.length})
            </h3>
            <span className="text-[11px] font-mono-cf text-slate-400">
              Tổng: {totalElements}
            </span>
          </div>

          <div className="p-3 space-y-2.5 max-h-[620px] overflow-y-auto scrollbar-thin">
            {loading ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Đang tải dữ liệu phân vùng GIS...
              </div>
            ) : filteredZones.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="Chưa có phân vùng GIS phù hợp. Nhấn Import CSV để nạp dữ liệu."
              />
            ) : (
              filteredZones.map((zone) => {
                const isSelected = zone.zoneId === selectedZoneId;
                const dominant = getDominantZoneLevel(zone);
                const hasValidWkt = Boolean(parseWktToGeoJson(zone.wkt));
                const barColor =
                  dominant === 'CITY'
                    ? 'bg-orange-500'
                    : dominant === 'THIRD_PARTY'
                    ? 'bg-purple-600'
                    : 'bg-emerald-500';

                return (
                  <div
                    key={zone.zoneId}
                    onClick={() => {
                      setSelectedZoneId(zone.zoneId);
                      setZoomTrigger((t) => t + 1);
                    }}
                    className={`relative rounded-xl border p-3 pl-4 transition-all cursor-pointer space-y-2 overflow-hidden ${
                      isSelected
                        ? 'border-orange-400 bg-orange-50/50 ring-1 ring-orange-200 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-orange-300'
                    }`}
                  >
                    <div className={`absolute left-0 top-0 bottom-0 w-1 ${barColor}`} />

                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Tag color="default" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                            {zone.zoneType}
                          </Tag>
                          <span className="font-mono-cf text-[10.5px] text-slate-400 font-semibold">
                            {zone.code}
                          </span>
                          {zone.bufferMeters > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                              ±{zone.bufferMeters}m
                            </span>
                          )}
                          {!hasValidWkt && (
                            <Tag color="warning" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                              Không có hình học
                            </Tag>
                          )}
                        </div>
                        <p className="text-[13px] font-bold text-slate-900 mt-1 mb-0 leading-snug">
                          {zone.name}
                        </p>
                        {zone.description && (
                          <p className="text-[11px] text-slate-500 mt-0.5 mb-0 line-clamp-2">
                            {zone.description}
                          </p>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-1 flex-shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="small"
                          icon={<EnvironmentOutlined />}
                          title="Zoom tới phân vùng trên bản đồ"
                          onClick={() => {
                            setSelectedZoneId(zone.zoneId);
                            setZoomTrigger((t) => t + 1);
                          }}
                        />
                        <Popconfirm
                          title="Xóa mềm phân vùng GIS này?"
                          description="Phân vùng và toàn bộ ánh xạ danh mục liên quan sẽ bị xóa mềm."
                          okText="Xóa"
                          cancelText="Hủy"
                          okButtonProps={{ danger: true }}
                          onConfirm={() => handleDeleteZone(zone)}
                        >
                          <Button size="small" danger icon={<DeleteOutlined />} />
                        </Popconfirm>
                      </div>
                    </div>

                    {/* Jurisdictions mapping tags */}
                    {zone.jurisdictions.length > 0 && (
                      <div className="pt-1.5 border-t border-slate-100 space-y-1">
                        {zone.jurisdictions.map((j) => (
                          <div
                            key={j.id || `${zone.zoneId}-${j.categoryId}`}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-semibold text-slate-700 truncate">
                              {j.categoryName || j.categoryId.slice(0, 8)}
                            </span>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <DeptLevelBadge level={j.managementLevel} />
                              <span className="font-mono-cf text-[10px] text-slate-400">
                                P{j.priority}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {totalElements > pageSize && (
            <div className="px-3 py-2.5 border-t border-slate-100 bg-slate-50/50 flex justify-center">
              <Pagination
                size="small"
                current={page}
                pageSize={pageSize}
                total={totalElements}
                showSizeChanger
                pageSizeOptions={['20', '50', '100']}
                onChange={(nextPage, nextSize) => {
                  setPage(nextPage);
                  setPageSize(nextSize);
                }}
              />
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: RESOLVE GPS PANEL + INTERACTIVE OVERPASS-STYLE MAP */}
        <div className="xl:col-span-8 space-y-3">
          {resolveOpen && (
            <div className="bg-white border border-orange-200 rounded-2xl p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h4 className={SECTION_TITLE}>
                    Tra cứu phân vùng theo tọa độ GPS (`/resolve`)
                  </h4>
                  <p className="text-[11px] text-slate-500 mb-0">
                    Chọn danh mục sự cố, nhập tọa độ hoặc bật chế độ chấm trực tiếp lên bản đồ để kiểm tra cấp thẩm quyền (mặc định WARD nếu ngoài vùng).
                  </p>
                </div>
                <Button
                  size="small"
                  type={pickMode ? 'primary' : 'default'}
                  icon={<AimOutlined />}
                  onClick={() => setPickMode((p) => !p)}
                >
                  {pickMode ? 'Đang bật: Chấm trên bản đồ' : 'Chấm trên bản đồ'}
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                <div className="md:col-span-4">
                  <Select
                    style={{ width: '100%' }}
                    placeholder="Chọn Danh mục sự cố *"
                    value={resolveCatId || undefined}
                    onChange={(v) => setResolveCatId(v)}
                    options={categories
                      .filter((c) => Boolean(c.categoryId))
                      .map((c) => ({
                        value: c.categoryId || '',
                        label: c.name,
                      }))}
                  />
                </div>
                <div className="md:col-span-3">
                  <Input
                    placeholder="Vĩ độ (Latitude)"
                    value={resolveLat}
                    onChange={(e) => setResolveLat(e.target.value)}
                  />
                </div>
                <div className="md:col-span-3">
                  <Input
                    placeholder="Kinh độ (Longitude)"
                    value={resolveLng}
                    onChange={(e) => setResolveLng(e.target.value)}
                  />
                </div>
                <div className="md:col-span-2">
                  <Button
                    type="primary"
                    block
                    loading={resolving}
                    onClick={handleManualResolve}
                  >
                    Tra cứu
                  </Button>
                </div>
              </div>

              {resolveResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    resolveResult.matched
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50/70 border-amber-200 text-amber-950'
                  }`}
                >
                  <div className="space-y-0.5">
                    {resolveResult.matched ? (
                      <>
                        <div className="font-bold">
                          ✓ Khớp phân vùng: {resolveResult.zoneName}{' '}
                          {resolveResult.zoneCode ? `(${resolveResult.zoneCode})` : ''}
                        </div>
                        <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                          {resolveResult.zoneType && <span>Loại: <strong>{resolveResult.zoneType}</strong></span>}
                          {resolveResult.bufferMeters != null && (
                            <span>Đệm: <strong>±{resolveResult.bufferMeters}m</strong></span>
                          )}
                          {resolveResult.priority != null && (
                            <span>Ưu tiên: <strong>P{resolveResult.priority}</strong></span>
                          )}
                          {resolveResult.distanceMeters != null && (
                            <span>
                              Khoảng cách: <strong>{resolveResult.distanceMeters.toFixed(1)} m</strong>
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="font-bold">
                          Tọa độ nằm ngoài tất cả phân vùng GIS — áp dụng cấp mặc định
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Hệ thống tự động trả về cấp thẩm quyền mặc định{' '}
                          <strong>{formatDepartmentLevel(resolveResult.resolvedManagementLevel)}</strong>.
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <DeptLevelBadge level={resolveResult.resolvedManagementLevel} />
                    <Button
                      size="small"
                      onClick={() => {
                        setResolveResult(null);
                        setPickedPoint(null);
                      }}
                    >
                      Xóa ghim
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          <JurisdictionZoneMap
            zones={filteredZones}
            selectedZoneId={selectedZoneId}
            highlightZoneId={resolveResult?.matched ? resolveResult.zoneId : null}
            zoomTrigger={zoomTrigger}
            pickMode={resolveOpen && pickMode}
            pickedPoint={pickedPoint}
            resolveResult={resolveResult}
            onSelectZone={(id) => setSelectedZoneId(id)}
            onPickCoordinate={handlePickCoordinateOnMap}
            heightClassName="h-[620px]"
          />
        </div>
      </div>

      {/* ==================== MODAL IMPORT CSV ==================== */}
      <Modal
        title="Import phân vùng địa lý GIS từ tệp CSV (UTF-8)"
        open={importOpen}
        onCancel={() => {
          if (importing) return;
          setImportOpen(false);
        }}
        onOk={handleSubmitImport}
        confirmLoading={importing}
        okText="Bắt đầu Import"
        cancelText="Đóng"
        okButtonProps={{ disabled: !csvFile }}
        width={560}
      >
        <div className="space-y-4 py-1">
          <Alert
            type="info"
            showIcon
            message="Định dạng tệp CSV UTF-8"
            description="Tệp CSV chứa hình học WKT cùng cấu hình category, management_level và priority. Máy chủ PostGIS sẽ tự động kiểm tra hình học hợp lệ và chống chồng lấn."
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) handleFileChange(dropped);
            }}
            className="p-6 rounded-2xl border-2 border-dashed border-slate-300 hover:border-orange-400 bg-slate-50/70 hover:bg-orange-50/30 transition-colors text-center cursor-pointer space-y-1.5 mt-5"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv,application/csv"
              className="hidden"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                handleFileChange(picked);
                e.target.value = '';
              }}
            />
            <UploadOutlined style={{ fontSize: 26, color: '#ea580c' }} />
            <p className="text-xs font-bold text-slate-800 mb-0">
              {csvFile
                ? `Đã chọn: ${csvFile.name} (${(csvFile.size / 1024).toFixed(1)} KB)`
                : 'Bấm để chọn tệp CSV hoặc kéo thả vào đây'}
            </p>
            <p className="text-[11px] text-slate-400 mb-0">
              Hỗ trợ tệp .csv mã hóa UTF-8 (multipart/form-data, trường file)
            </p>
          </div>

          {importError && (
            <Alert type="error" showIcon message="Lỗi Import CSV" description={importError} />
          )}

          {importResult && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2.5">
              <p className="text-xs font-bold text-emerald-800 mb-0">
                ✓ Import phân vùng GIS hoàn tất!
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center">
                {[
                  { label: 'Tổng dòng xử lý', val: importResult.totalRowsProcessed },
                  { label: 'Phân vùng mới', val: importResult.zonesCreated },
                  { label: 'Phân vùng cập nhật', val: importResult.zonesUpdated },
                  { label: 'Ánh xạ mới', val: importResult.mappingsCreated },
                  { label: 'Ánh xạ cập nhật', val: importResult.mappingsUpdated },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="bg-white rounded-xl border border-emerald-200/80 py-2 px-2"
                  >
                    <div className="font-mono-cf text-base font-extrabold text-emerald-700">
                      {m.val}
                    </div>
                    <div className="text-[10.5px] text-slate-500 font-medium">{m.label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
