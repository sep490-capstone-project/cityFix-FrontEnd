import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  getDominantZoneLevel,
  formatDepartmentLevel,
  type JurisdictionZoneItem,
  type ManagementLevel,
  type ResolveJurisdictionResult,
} from '../services';
import {
  extractAllLatLngsFromGeometry,
  parseWktToGeoJson,
} from '../utils/wktParser';

export type MapBaseLayerKey = 'osm' | 'voyager' | 'satellite';

interface Props {
  zones: JurisdictionZoneItem[];
  selectedZoneId: string | null;
  highlightZoneId?: string | null;
  zoomTrigger?: number;
  pickMode?: boolean;
  pickedPoint?: { lat: number; lng: number } | null;
  resolveResult?: ResolveJurisdictionResult | null;
  onSelectZone?: (zoneId: string) => void;
  onPickCoordinate?: (lat: number, lng: number) => void;
  heightClassName?: string;
}

const DEFAULT_CENTER: [number, number] = [10.7769, 106.7009];
const DEFAULT_ZOOM = 11;

const TILE_LAYERS: Record<
  MapBaseLayerKey,
  { label: string; url: string; attribution: string; maxZoom: number; className?: string }
> = {
  osm: {
    label: 'OSM Tiêu chuẩn',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  voyager: {
    label: 'Bản đồ sáng',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
    className: 'cf-light-map-tiles',
  },
  satellite: {
    label: 'Vệ tinh',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri World Imagery',
    maxZoom: 19,
  },
};

const LEVEL_COLORS: Record<
  ManagementLevel,
  { stroke: string; halo: string; fill: string; badgeBg: string; badgeText: string }
> = {
  CITY: {
    stroke: '#ea580c',
    halo: '#fdba74',
    fill: '#f97316',
    badgeBg: '#fff7ed',
    badgeText: '#c2410c',
  },
  THIRD_PARTY: {
    stroke: '#9333ea',
    halo: '#d8b4fe',
    fill: '#a855f7',
    badgeBg: '#faf5ff',
    badgeText: '#7e22ce',
  },
  WARD: {
    stroke: '#059669',
    halo: '#6ee7b7',
    fill: '#10b981',
    badgeBg: '#ecfdf5',
    badgeText: '#047857',
  },
};

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildZonePopupHtml(zone: JurisdictionZoneItem): string {
  const dominant = getDominantZoneLevel(zone);
  const colors = LEVEL_COLORS[dominant] || LEVEL_COLORS.WARD;
  const mappingsHtml =
    zone.jurisdictions.length > 0
      ? zone.jurisdictions
          .map((j) => {
            const c = LEVEL_COLORS[j.managementLevel] || LEVEL_COLORS.WARD;
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid #f1f5f9;font-size:11.5px;">
              <span style="font-weight:600;color:#1e293b;">${escapeHtml(j.categoryName || j.categoryId)}</span>
              <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0;">
                <span style="padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;background:${c.badgeBg};color:${c.badgeText};border:1px solid ${c.halo};">${escapeHtml(formatDepartmentLevel(j.managementLevel))}</span>
                <span style="font-family:monospace;font-size:10px;color:#64748b;">P${j.priority}</span>
              </span>
            </div>`;
          })
          .join('')
      : `<div style="font-size:11px;color:#94a3b8;font-style:italic;padding-top:4px;">Chưa có ánh xạ danh mục</div>`;

  return `
    <div style="min-width:240px;max-width:310px;font-family:system-ui,-apple-system,sans-serif;">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
        <span style="padding:1px 7px;border-radius:6px;font-size:10px;font-weight:800;background:${colors.badgeBg};color:${colors.badgeText};border:1px solid ${colors.halo};">${escapeHtml(zone.zoneType)}</span>
        <span style="font-family:monospace;font-size:10.5px;color:#64748b;font-weight:600;">${escapeHtml(zone.code)}</span>
        ${zone.bufferMeters > 0 ? `<span style="font-size:10px;color:#475569;background:#f1f5f9;padding:1px 6px;border-radius:6px;">Đệm ±${zone.bufferMeters}m</span>` : ''}
      </div>
      <div style="font-size:13.5px;font-weight:800;color:#0f172a;line-height:1.3;margin-bottom:3px;">${escapeHtml(zone.name)}</div>
      ${zone.description ? `<div style="font-size:11.5px;color:#64748b;margin-bottom:6px;line-height:1.35;">${escapeHtml(zone.description)}</div>` : ''}
      <div style="margin-top:6px;">
        <div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:2px;">Ánh xạ thẩm quyền (${zone.jurisdictions.length})</div>
        ${mappingsHtml}
      </div>
    </div>
  `;
}

export default function JurisdictionZoneMap({
  zones,
  selectedZoneId,
  highlightZoneId,
  zoomTrigger = 0,
  pickMode = false,
  pickedPoint = null,
  resolveResult = null,
  onSelectZone,
  onPickCoordinate,
  heightClassName = 'h-[620px]',
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const zonesGroupRef = useRef<L.FeatureGroup | null>(null);
  const zoneLayersByIdRef = useRef<Map<string, L.GeoJSON>>(new Map());
  const pickMarkerGroupRef = useRef<L.LayerGroup | null>(null);

  const pickModeRef = useRef(pickMode);
  const onPickRef = useRef(onPickCoordinate);
  const onSelectRef = useRef(onSelectZone);

  pickModeRef.current = pickMode;
  onPickRef.current = onPickCoordinate;
  onSelectRef.current = onSelectZone;

  const [baseLayer, setBaseLayer] = useState<MapBaseLayerKey>('osm');

  const parsedZones = useMemo(() => {
    return zones
      .map((zone) => ({
        zone,
        geometry: parseWktToGeoJson(zone.wkt),
      }))
      .filter((item) => item.geometry !== null);
  }, [zones]);

  // 1. Initialize Leaflet Map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
    });

    const initialTile = TILE_LAYERS.osm;
    tileLayerRef.current = L.tileLayer(initialTile.url, {
      attribution: initialTile.attribution,
      maxZoom: initialTile.maxZoom,
    }).addTo(map);

    zonesGroupRef.current = L.featureGroup().addTo(map);
    pickMarkerGroupRef.current = L.layerGroup().addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (pickModeRef.current && onPickRef.current) {
        onPickRef.current(
          Number(ev.latlng.lat.toFixed(6)),
          Number(ev.latlng.lng.toFixed(6))
        );
      }
    });

    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      zonesGroupRef.current = null;
      pickMarkerGroupRef.current = null;
      zoneLayersByIdRef.current.clear();
    };
  }, []);

  // 2. Switch base tile layer (OSM / Light / Satellite)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = TILE_LAYERS[baseLayer];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      className: cfg.className || '',
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [baseLayer]);

  // 3. Render WKT GeoJSON overlays + auto fitBounds when zones load
  useEffect(() => {
    const map = mapRef.current;
    const group = zonesGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    zoneLayersByIdRef.current.clear();

    const allLatLngs: Array<[number, number]> = [];

    parsedZones.forEach(({ zone, geometry }) => {
      if (!geometry) return;
      const dominant = getDominantZoneLevel(zone);
      const colors = LEVEL_COLORS[dominant] || LEVEL_COLORS.WARD;
      const isSelected =
        zone.zoneId === selectedZoneId || zone.zoneId === highlightZoneId;
      const isLine =
        geometry.type === 'LineString' || geometry.type === 'MultiLineString';

      const feature: GeoJSON.Feature = {
        type: 'Feature',
        properties: { zoneId: zone.zoneId },
        geometry: geometry as unknown as GeoJSON.Geometry,
      };

      // Subtle outer halo like overpass-turbo.eu for roads/lines
      if (isLine) {
        L.geoJSON(feature, {
          style: {
            color: isSelected ? '#0284c7' : colors.halo,
            weight: isSelected ? 13 : 10,
            opacity: isSelected ? 0.55 : 0.35,
            lineCap: 'round',
            lineJoin: 'round',
          },
          interactive: false,
        }).addTo(group);
      }

      const layer = L.geoJSON(feature, {
        style: () => ({
          color: isSelected ? '#0369a1' : colors.stroke,
          weight: isLine ? (isSelected ? 7 : 5) : isSelected ? 4 : 2.5,
          opacity: 0.95,
          fillColor: isSelected ? '#0ea5e9' : colors.fill,
          fillOpacity: isLine ? 0 : isSelected ? 0.35 : 0.2,
          lineCap: 'round',
          lineJoin: 'round',
        }),
        pointToLayer: (_f, latlng) =>
          L.circleMarker(latlng, {
            radius: isSelected ? 9 : 7,
            color: '#ffffff',
            weight: 2,
            fillColor: isSelected ? '#0284c7' : colors.stroke,
            fillOpacity: 0.95,
          }),
        onEachFeature: (_f, lyr) => {
          lyr.bindTooltip(
            `<div style="font-size:11.5px;font-weight:700;">${escapeHtml(zone.name)}</div><div style="font-size:10px;color:#64748b;">${escapeHtml(zone.code)} · ${escapeHtml(formatDepartmentLevel(dominant))}</div>`,
            { sticky: true, direction: 'top' }
          );
          lyr.bindPopup(buildZonePopupHtml(zone), { maxWidth: 330 });
          lyr.on('click', (ev: L.LeafletMouseEvent) => {
            if (pickModeRef.current && onPickRef.current) {
              L.DomEvent.stopPropagation(ev);
              onPickRef.current(
                Number(ev.latlng.lat.toFixed(6)),
                Number(ev.latlng.lng.toFixed(6))
              );
              return;
            }
            if (onSelectRef.current) {
              onSelectRef.current(zone.zoneId);
            }
          });
        },
      });

      layer.addTo(group);
      zoneLayersByIdRef.current.set(zone.zoneId, layer);
      if (isSelected) {
        layer.bringToFront();
      }

      allLatLngs.push(...extractAllLatLngsFromGeometry(geometry));
    });

    // Auto fitBounds only when zones exist (if empty, leave neutral overview map)
    if (allLatLngs.length > 0 && !selectedZoneId && !highlightZoneId) {
      const bounds = L.latLngBounds(allLatLngs);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      }
    }
  }, [parsedZones, selectedZoneId, highlightZoneId]);

  // 4. Auto fitBounds once whenever the zones list identity changes and has geometries
  const zoneIdsSignature = useMemo(
    () => parsedZones.map((p) => p.zone.zoneId).join(','),
    [parsedZones]
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map || parsedZones.length === 0) return;
    const allPts: Array<[number, number]> = [];
    parsedZones.forEach((p) => {
      allPts.push(...extractAllLatLngsFromGeometry(p.geometry));
    });
    if (allPts.length > 0) {
      const bounds = L.latLngBounds(allPts);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneIdsSignature]);

  // 5. Zoom to selected zone when explicitly triggered from list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedZoneId || zoomTrigger === 0) return;
    const targetLayer = zoneLayersByIdRef.current.get(selectedZoneId);
    if (!targetLayer) return;
    const bounds = targetLayer.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [55, 55], maxZoom: 17 });
    }
    targetLayer.eachLayer((sub: any) => {
      if (typeof sub.openPopup === 'function') {
        sub.openPopup();
      }
    });
  }, [selectedZoneId, zoomTrigger]);

  // 6. Render picked GPS pin for Resolve testing
  useEffect(() => {
    const map = mapRef.current;
    const group = pickMarkerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (!pickedPoint) return;

    const { lat, lng } = pickedPoint;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    // Outer pulse ring
    L.circleMarker([lat, lng], {
      radius: 14,
      color: '#dc2626',
      weight: 2,
      fillColor: '#ef4444',
      fillOpacity: 0.2,
    }).addTo(group);

    // Core red pin
    const marker = L.circleMarker([lat, lng], {
      radius: 6,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#dc2626',
      fillOpacity: 1,
    }).addTo(group);

    const popupHtml = resolveResult
      ? resolveResult.matched
        ? `<div style="min-width:210px;font-family:system-ui,-apple-system,sans-serif;">
            <div style="font-size:11px;font-weight:800;color:#059669;margin-bottom:3px;">✓ KHỚP PHÂN VÙNG GIS</div>
            <div style="font-size:13px;font-weight:800;color:#0f172a;">${escapeHtml(resolveResult.zoneName || '')}</div>
            <div style="font-size:11px;color:#475569;margin-top:2px;">Cấp xử lý: <strong>${escapeHtml(formatDepartmentLevel(resolveResult.resolvedManagementLevel))}</strong></div>
            ${resolveResult.distanceMeters != null ? `<div style="font-size:11px;color:#64748b;">Khoảng cách: <strong>${resolveResult.distanceMeters.toFixed(1)} m</strong></div>` : ''}
            <div style="font-family:monospace;font-size:10px;color:#94a3b8;margin-top:4px;">${lat.toFixed(6)}, ${lng.toFixed(6)}</div>
          </div>`
        : `<div style="min-width:200px;font-family:system-ui,-apple-system,sans-serif;">
            <div style="font-size:11px;font-weight:800;color:#d97706;margin-bottom:3px;">NGOÀI PHÂN VÙNG GIS</div>
            <div style="font-size:12px;color:#334155;">Áp dụng mặc định: <strong>${escapeHtml(formatDepartmentLevel(resolveResult.resolvedManagementLevel))}</strong></div>
            <div style="font-family:monospace;font-size:10px;color:#94a3b8;margin-top:4px;">${lat.toFixed(6)}, ${lng.toFixed(6)}</div>
          </div>`
      : `<div style="font-family:monospace;font-size:11px;">Điểm đã chấm: ${lat.toFixed(6)}, ${lng.toFixed(6)}</div>`;

    marker.bindPopup(popupHtml).openPopup();
    map.panTo([lat, lng], { animate: true });
  }, [pickedPoint, resolveResult]);

  const handleFitAllZones = () => {
    const map = mapRef.current;
    if (!map) return;
    if (parsedZones.length === 0) {
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM);
      return;
    }
    const allPts: Array<[number, number]> = [];
    parsedZones.forEach((p) => {
      allPts.push(...extractAllLatLngsFromGeometry(p.geometry));
    });
    if (allPts.length > 0) {
      const bounds = L.latLngBounds(allPts);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      }
    }
  };

  return (
    <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
      <style>{`.cf-light-map-tiles { filter: grayscale(80%) brightness(1.07) contrast(0.92); }`}</style>
      <div
        ref={containerRef}
        className={`w-full ${heightClassName} z-0 ${pickMode ? 'cursor-crosshair' : ''}`}
      />

      {/* Top-right floating toolbar (overpass-turbo style) */}
      <div className="absolute top-3 right-3 z-[400] flex flex-wrap items-center gap-1.5 justify-end max-w-[80%]">
        <div className="inline-flex items-center bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl p-0.5 shadow-sm">
          {(['osm', 'voyager', 'satellite'] as MapBaseLayerKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setBaseLayer(key)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                baseLayer === key
                  ? 'bg-orange-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {TILE_LAYERS[key].label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleFitAllZones}
          title="Thu gọn vừa toàn bộ phân vùng trên bản đồ"
          className="px-2.5 py-1.5 rounded-xl bg-white/95 hover:bg-orange-50 border border-slate-200 hover:border-orange-300 text-[11px] font-bold text-slate-700 hover:text-orange-700 shadow-sm transition-colors cursor-pointer"
        >
          ⌖ Vừa khung ({parsedZones.length})
        </button>
      </div>

      {/* Pick-mode banner */}
      {pickMode && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-[400] px-3.5 py-1.5 rounded-full bg-orange-600 text-white text-[11.5px] font-bold shadow-md pointer-events-none whitespace-nowrap">
          📍 Click vào bất kỳ vị trí nào trên bản đồ để kiểm tra phân vùng GPS
        </div>
      )}

      {/* Bottom-left Legend */}
      <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl px-3 py-2 shadow-sm text-[11px] space-y-1">
        <div className="font-bold text-slate-700 text-[10.5px]">Chú giải phân vùng</div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-3 h-1.5 rounded-full bg-[#ea580c]" />
            Cấp Thành phố
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-3 h-1.5 rounded-full bg-[#059669]" />
            Cấp Phường / Xã
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-3 h-1.5 rounded-full bg-[#9333ea]" />
            Bên thứ 3
          </span>
          {pickedPoint && (
            <span className="inline-flex items-center gap-1.5 text-red-700 font-semibold">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 border border-white" />
              Điểm GPS
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
