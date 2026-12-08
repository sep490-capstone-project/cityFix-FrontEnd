import * as Location from 'expo-location';
import {
  TemporaryLocationData,
  updateTemporaryLocation,
} from '../api';
import {
  detectProvinceFromCoords,
  formatWardName,
} from '../constants/vnProvinces2025';

const MIN_DISTANCE_METERS = 100;
const MIN_INTERVAL_MS = 5 * 60 * 1000; // 5 phút — đồng bộ với quy tắc bỏ qua ghi DB của BE

interface CachedCoords {
  latitude: number;
  longitude: number;
  timestamp: number;
}

type TemporaryLocationListener = (data: TemporaryLocationData) => void;

let lastSyncedCoords: CachedCoords | null = null;
let lastTemporaryLocation: TemporaryLocationData | null = null;
let permissionDeniedInSession = false;
let inFlightSync: Promise<TemporaryLocationData | null> | null = null;
let locationWatcher: Location.LocationSubscription | null = null;
let watcherStarting = false;
const listeners = new Set<TemporaryLocationListener>();

/**
 * Công thức Haversine tính khoảng cách (mét) giữa 2 tọa độ GPS
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000; // bán kính Trái Đất (m)
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Reverse geocode tọa độ sang Tỉnh/TP và Phường/Xã chuẩn Việt Nam
 */
async function resolveProvinceAndWard(
  latitude: number,
  longitude: number
): Promise<{ province?: string; ward?: string }> {
  try {
    const results = await Location.reverseGeocodeAsync({ latitude, longitude });
    if (results && results.length > 0) {
      const addr = results[0];
      const province = detectProvinceFromCoords(latitude, longitude, addr);

      const candidates = [addr.district, addr.subregion]
        .filter(Boolean)
        .map((s) => String(s).trim());

      let wardStr = '';
      for (const item of candidates) {
        if (/^(phường|p\.)\s+/i.test(item) || /^phường\b/i.test(item)) {
          wardStr = formatWardName(item);
          break;
        }
        if (/^(xã|x\.|thị trấn|tt\.)\s+/i.test(item)) {
          wardStr = item;
          break;
        }
      }
      if (!wardStr) {
        const nonDistrict = candidates.find(
          (item) => !/^(quận|q\.|huyện|h\.|thị xã|tx\.)\s+/i.test(item)
        );
        if (nonDistrict) {
          wardStr = formatWardName(nonDistrict);
        }
      }

      return {
        province: province || undefined,
        ward: wardStr || undefined,
      };
    }
  } catch {
    // Bỏ qua lỗi reverse geocode, vẫn gửi latitude/longitude về BE
  }

  return {
    province: detectProvinceFromCoords(latitude, longitude) || undefined,
    ward: undefined,
  };
}

function notifyListeners(data: TemporaryLocationData) {
  listeners.forEach((cb) => {
    try {
      cb(data);
    } catch {
      // ignore subscriber errors
    }
  });
}

async function pushCoordinatesToServer(
  latitude: number,
  longitude: number,
  force: boolean
): Promise<TemporaryLocationData | null> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    (latitude === 0 && longitude === 0)
  ) {
    return lastTemporaryLocation;
  }

  // Client-side throttle khớp quy tắc BE: bỏ qua nếu di chuyển < 100m và chưa quá 5 phút
  if (!force && lastSyncedCoords) {
    const distance = calculateDistanceMeters(
      lastSyncedCoords.latitude,
      lastSyncedCoords.longitude,
      latitude,
      longitude
    );
    const elapsed = Date.now() - lastSyncedCoords.timestamp;
    if (distance < MIN_DISTANCE_METERS && elapsed < MIN_INTERVAL_MS) {
      return lastTemporaryLocation;
    }
  }

  const { province, ward } = await resolveProvinceAndWard(latitude, longitude);
  const result = await updateTemporaryLocation({
    latitude,
    longitude,
    province,
    ward,
  });

  if (result) {
    lastSyncedCoords = {
      latitude: Number.isFinite(result.latitude) ? result.latitude : latitude,
      longitude: Number.isFinite(result.longitude) ? result.longitude : longitude,
      timestamp: Date.now(),
    };
    lastTemporaryLocation = result;
    console.log(
      '📍 TEMPORARY LOCATION SYNCED:',
      result.updated ? 'UPDATED' : 'SKIPPED_BY_SERVER',
      result.ward || ward || '',
      result.province || province || ''
    );
    notifyListeners(result);
    return result;
  }

  return lastTemporaryLocation;
}

export interface SyncTemporaryLocationOptions {
  requestPermission?: boolean;
  force?: boolean;
}

/**
 * Lấy GPS hiện tại và đồng bộ lên PUT /api/v1/profile/temporary-location.
 * Tự chống gọi trùng song song và không bao giờ throw lỗi ra UI.
 */
export async function syncTemporaryLocation(
  options: SyncTemporaryLocationOptions = {}
): Promise<TemporaryLocationData | null> {
  if (inFlightSync) {
    return inFlightSync;
  }

  const { requestPermission = false, force = false } = options;

  inFlightSync = (async () => {
    try {
      let { status } = await Location.getForegroundPermissionsAsync();

      if (status !== 'granted') {
        if (requestPermission && !permissionDeniedInSession) {
          const req = await Location.requestForegroundPermissionsAsync();
          status = req.status;
          if (status !== 'granted') {
            permissionDeniedInSession = true;
            return null;
          }
        } else {
          return null;
        }
      }

      let position: Location.LocationObject | null = null;
      try {
        position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
      } catch {
        position = await Location.getLastKnownPositionAsync({
          maxAge: 2 * 60 * 1000,
        });
      }

      if (!position?.coords) {
        return lastTemporaryLocation;
      }

      return await pushCoordinatesToServer(
        position.coords.latitude,
        position.coords.longitude,
        force
      );
    } catch (err: any) {
      console.warn('⚠️ Không thể lấy GPS tạm thời:', err?.message || err);
      return lastTemporaryLocation;
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

/**
 * Bật theo dõi di chuyển ở foreground (chỉ kích hoạt khi di chuyển >= 100m hoặc mỗi 5 phút).
 * Chỉ chạy nếu người dùng đã cấp quyền định vị.
 */
export async function startTemporaryLocationWatcher(): Promise<void> {
  if (locationWatcher || watcherStarting) return;
  watcherStarting = true;

  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') {
      return;
    }

    locationWatcher = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        distanceInterval: MIN_DISTANCE_METERS,
        timeInterval: MIN_INTERVAL_MS,
      },
      (loc) => {
        if (!loc?.coords) return;
        void pushCoordinatesToServer(loc.coords.latitude, loc.coords.longitude, false);
      }
    );
  } catch (err: any) {
    console.warn('⚠️ Không thể bật watcher vị trí tạm thời:', err?.message || err);
  } finally {
    watcherStarting = false;
  }
}

/**
 * Dừng watcher định vị (gọi khi app vào nền hoặc đăng xuất để tiết kiệm pin)
 */
export function stopTemporaryLocationWatcher(): void {
  if (locationWatcher) {
    try {
      locationWatcher.remove();
    } catch {
      // ignore
    }
    locationWatcher = null;
  }
}

/**
 * Xóa toàn bộ trạng thái định vị tạm thời khi đăng xuất
 */
export function resetTemporaryLocationState(): void {
  stopTemporaryLocationWatcher();
  lastSyncedCoords = null;
  lastTemporaryLocation = null;
  permissionDeniedInSession = false;
  inFlightSync = null;
}

/**
 * Đăng ký lắng nghe khi vị trí tạm thời được cập nhật thành công từ BE
 */
export function subscribeTemporaryLocation(
  listener: TemporaryLocationListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Trả về vị trí tạm thời gần nhất đã đồng bộ trong phiên hiện tại
 */
export function getLastTemporaryLocation(): TemporaryLocationData | null {
  return lastTemporaryLocation;
}
