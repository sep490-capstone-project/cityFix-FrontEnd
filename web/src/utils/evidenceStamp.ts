/**
 * Utility đóng dấu (Watermark Stamp) cho ảnh minh chứng hiện trường trên Web Staff.
 * - Dùng hoàn toàn Web Standard API (Browser Geolocation API + HTML5 Canvas 2D API), 0 dependency ngoài.
 * - Đồng bộ thiết kế dấu với Mobile (EvidenceStampModal.tsx):
 *   Logo CityFix + Thời gian (HH:mm:ss - dd/MM/yyyy) + Địa chỉ + Tọa độ GPS + Tên cán bộ.
 * - Tệp video sẽ được giữ nguyên bản (không đóng dấu).
 */

export interface EvidenceStampLocation {
  address: string;
  coordsText: string;
  latitude?: number;
  longitude?: number;
  source: 'gps' | 'ticket' | 'unknown';
}

export interface EvidenceLocationFallback {
  address?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
}

export interface StampEvidenceOptions {
  location: EvidenceStampLocation;
  staffName?: string;
  timestamp?: string;
  maxDimension?: number;
  quality?: number;
}

export interface StampEvidenceResult {
  file: File;
  stamped: boolean;
  timestamp: string;
}

/**
 * Nhận diện trình duyệt điện thoại / thiết bị cảm ứng di động (bao gồm Chrome DevTools Device Toolbar).
 * Trả về false trên trình duyệt máy tính (Desktop Web) để hiển thị input Choose Files chuẩn.
 */
export function isMobileWebBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  const uaDataMobile = (navigator as Navigator & { userAgentData?: { mobile?: boolean } })
    .userAgentData?.mobile;
  if (typeof uaDataMobile === 'boolean') {
    if (uaDataMobile) return true;
  }

  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }

  // Hỗ trợ thiết bị cảm ứng màn hình nhỏ hoặc iPadOS desktop-mode
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  if (isCoarsePointer && window.innerWidth < 1024) {
    return true;
  }

  return false;
}

/**
 * Định dạng thời gian đóng dấu theo múi giờ Việt Nam: HH:mm:ss - dd/MM/yyyy
 */
export function formatEvidenceTimestamp(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const hh = getPart('hour') === '24' ? '00' : getPart('hour');
    const mm = getPart('minute');
    const ss = getPart('second');
    const dd = getPart('day');
    const mo = getPart('month');
    const yyyy = getPart('year');
    return `${hh}:${mm}:${ss} - ${dd}/${mo}/${yyyy}`;
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())} - ${pad(
      date.getDate()
    )}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  }
}

function parseFiniteCoord(value?: number | string | null): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function buildFallbackLocation(fallback?: EvidenceLocationFallback): EvidenceStampLocation {
  const lat = parseFiniteCoord(fallback?.latitude);
  const lng = parseFiniteCoord(fallback?.longitude);
  const cleanAddr = (fallback?.address || '').trim();
  const hasCoords = lat !== undefined && lng !== undefined && (lat !== 0 || lng !== 0);

  if (cleanAddr || hasCoords) {
    return {
      address: cleanAddr || 'Vị trí theo hồ sơ sự cố',
      coordsText: hasCoords ? `${lat!.toFixed(6)}, ${lng!.toFixed(6)}` : 'Theo vị trí hồ sơ',
      latitude: hasCoords ? lat : undefined,
      longitude: hasCoords ? lng : undefined,
      source: 'ticket',
    };
  }

  return {
    address: 'Chưa xác định địa chỉ',
    coordsText: 'Không có tọa độ GPS',
    source: 'unknown',
  };
}

function getBrowserPosition(timeoutMs = 7000): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Trình duyệt không hỗ trợ Geolocation API'));
      return;
    }

    let settled = false;
    const hardTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Hết thời gian chờ lấy vị trí GPS'));
      }
    }, timeoutMs + 1000);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(hardTimer);
        resolve(pos);
      },
      (err) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(hardTimer);
        reject(err);
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 30000,
      }
    );
  });
}

async function reverseGeocodeNominatim(lat: number, lng: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&accept-language=vi&addressdetails=1`;

    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;

    const data = await res.json();
    const addr = data?.address;
    if (addr && typeof addr === 'object') {
      const streetLine = [addr.house_number, addr.road || addr.pedestrian || addr.residential]
        .filter(Boolean)
        .join(' ')
        .trim();
      const ward =
        addr.suburb || addr.quarter || addr.neighbourhood || addr.village || addr.town || '';
      const district = addr.city_district || addr.district || addr.county || '';
      const city = addr.city || addr.state || addr.province || '';

      const uniqueParts: string[] = [];
      for (const raw of [streetLine, ward, district, city]) {
        const part = String(raw || '').trim();
        if (
          part &&
          !uniqueParts.some((existing) => existing.toLowerCase() === part.toLowerCase())
        ) {
          uniqueParts.push(part);
        }
      }

      if (uniqueParts.length > 0) {
        return uniqueParts.join(', ');
      }
    }

    if (typeof data?.display_name === 'string' && data.display_name.trim()) {
      const parts = data.display_name
        .split(',')
        .map((p: string) => p.trim())
        .filter((p: string) => p && !/^\d{4,6}$/.test(p) && p.toLowerCase() !== 'việt nam');
      if (parts.length > 0) {
        return parts.slice(0, 4).join(', ');
      }
    }

    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Lấy tọa độ GPS hiện trường + reverse geocode tiếng Việt.
 * Tự động fallback sang địa chỉ/tọa độ hồ sơ nếu người dùng từ chối GPS hoặc chạy HTTP không hỗ trợ.
 */
export async function resolveWebEvidenceLocation(
  fallback?: EvidenceLocationFallback
): Promise<EvidenceStampLocation> {
  const fallbackLoc = buildFallbackLocation(fallback);

  try {
    const pos = await getBrowserPosition(7000);
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const coordsText = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

    const geocodedAddress = await reverseGeocodeNominatim(lat, lng);
    const resolvedAddress =
      geocodedAddress ||
      (fallback?.address || '').trim() ||
      `Tọa độ hiện trường (${coordsText})`;

    return {
      address: resolvedAddress,
      coordsText,
      latitude: lat,
      longitude: lng,
      source: 'gps',
    };
  } catch {
    return fallbackLoc;
  }
}

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;

function loadCityFixLogo(): Promise<HTMLImageElement | null> {
  if (cachedLogoPromise) return cachedLogoPromise;

  cachedLogoPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/cityfix-logo.png';
  });

  return cachedLogoPromise;
}

interface LoadedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function loadImageFromFile(file: File): Promise<LoadedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fallback sang HTMLImageElement bên dưới
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Không thể đọc tệp ảnh "${file.name}"`));
    };
    img.src = objectUrl;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: { tl: number; tr: number; br: number; bl: number }
) {
  ctx.beginPath();
  ctx.moveTo(x + radii.tl, y);
  ctx.lineTo(x + w - radii.tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radii.tr);
  ctx.lineTo(x + w, y + h - radii.br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radii.br, y + h);
  ctx.lineTo(x + radii.bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radii.bl);
  ctx.lineTo(x, y + radii.tl);
  ctx.quadraticCurveTo(x, y, x + radii.tl, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        // Từ quá dài hơn maxWidth → cắt bớt
        lines.push(word);
        current = '';
      }

      if (lines.length >= maxLines) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Nếu vẫn còn nội dung bị cắt ở dòng cuối, gắn dấu "..."
  const joinedWords = lines.join(' ');
  if (joinedWords.length < clean.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 3 && ctx.measureText(`${last}...`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}...`;
  }

  return lines.slice(0, maxLines);
}

/**
 * Đóng dấu ngày giờ, địa chỉ, GPS, tên cán bộ và Logo CityFix trực tiếp lên tệp ảnh bằng HTML5 Canvas 2D.
 * Tệp không phải ảnh (ví dụ video) được trả về nguyên bản.
 */
export async function stampEvidenceImageFile(
  file: File,
  options: StampEvidenceOptions
): Promise<StampEvidenceResult> {
  const timestamp = options.timestamp || formatEvidenceTimestamp(new Date());

  if (!file.type || !file.type.startsWith('image/')) {
    return { file, stamped: false, timestamp };
  }

  const maxDimension = options.maxDimension ?? 1920;
  const quality = options.quality ?? 0.9;

  let loaded: LoadedImageSource | null = null;
  try {
    loaded = await loadImageFromFile(file);
    const { width: srcW, height: srcH } = loaded;
    if (!srcW || !srcH) {
      return { file, stamped: false, timestamp };
    }

    // Giới hạn cạnh lớn nhất tối đa maxDimension (mặc định 1920px) để nén gọn nhẹ
    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const canvasW = Math.max(1, Math.round(srcW * scale));
    const canvasH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, stamped: false, timestamp };
    }

    // 1. Vẽ ảnh gốc
    ctx.drawImage(loaded.source, 0, 0, canvasW, canvasH);

    // 2. Tính kích thước tỷ lệ theo độ phân giải ảnh (tương thích cả ảnh dọc & ngang)
    const refSize = Math.min(canvasW, canvasH);
    const unit = Math.max(10, Math.min(28, refSize * 0.024));

    const margin = Math.round(unit * 1.15);
    const accentW = Math.max(4, Math.round(unit * 0.28));
    const padX = Math.round(unit * 0.95);
    const padY = Math.round(unit * 0.78);
    const gap = Math.round(unit * 0.85);
    const logoSize = Math.round(unit * 3.1);
    const cornerR = Math.round(unit * 0.75);

    const fontFamily =
      'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const timeFontSize = Math.round(unit * 1.05);
    const addrFontSize = Math.round(unit * 0.92);
    const metaFontSize = Math.round(unit * 0.8);

    const timeLineH = Math.round(timeFontSize * 1.32);
    const addrLineH = Math.round(addrFontSize * 1.35);
    const metaLineH = Math.round(metaFontSize * 1.35);
    const rowGap = Math.round(unit * 0.22);

    const maxBoxW = Math.round(canvasW - margin * 2);
    const maxTextW = Math.max(120, maxBoxW - accentW - padX * 2 - logoSize - gap);

    const timeText = timestamp;
    const addrText = options.location.address || 'Chưa xác định địa chỉ';
    const staffSuffix = options.staffName?.trim()
      ? `  ·  Cán bộ: ${options.staffName.trim()}`
      : '';
    const metaText = `GPS: ${options.location.coordsText}${staffSuffix}`;

    // Đo chiều rộng & chia dòng từng phần
    ctx.font = `800 ${timeFontSize}px ${fontFamily}`;
    const timeLines = wrapTextLines(ctx, timeText, maxTextW, 1);
    const timeMaxW = timeLines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);

    ctx.font = `700 ${addrFontSize}px ${fontFamily}`;
    const addrLines = wrapTextLines(ctx, addrText, maxTextW, 2);
    const addrMaxW = addrLines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);

    ctx.font = `500 ${metaFontSize}px ${fontFamily}`;
    const metaLines = wrapTextLines(ctx, metaText, maxTextW, 2);
    const metaMaxW = metaLines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);

    const actualTextW = Math.min(maxTextW, Math.max(timeMaxW, addrMaxW, metaMaxW));
    const textBlockH =
      timeLines.length * timeLineH +
      (addrLines.length > 0 ? rowGap + addrLines.length * addrLineH : 0) +
      (metaLines.length > 0 ? rowGap + metaLines.length * metaLineH : 0);

    const contentH = Math.max(logoSize, textBlockH);
    const boxW = Math.min(maxBoxW, Math.round(accentW + padX * 2 + logoSize + gap + actualTextW));
    const boxH = Math.round(contentH + padY * 2);
    const boxX = margin;
    const boxY = Math.max(margin, canvasH - margin - boxH);

    // 3. Vẽ nền Navy bán trong suốt + viền cam bên trái (đồng bộ Mobile)
    ctx.save();
    drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, {
      tl: 0,
      tr: cornerR,
      br: cornerR,
      bl: 0,
    });
    ctx.fillStyle = 'rgba(11, 27, 47, 0.86)';
    ctx.fill();

    // Thanh nhấn cam bên trái (#f97316)
    ctx.fillStyle = '#f97316';
    ctx.fillRect(boxX, boxY, accentW, boxH);

    // 4. Vẽ ô logo CityFix nền trắng bo góc (căn giữa theo chiều dọc khối dấu)
    const logoX = boxX + accentW + padX;
    const logoY = boxY + Math.round((boxH - logoSize) / 2);
    const logoRadius = Math.round(unit * 0.55);

    drawRoundedRectPath(ctx, logoX, logoY, logoSize, logoSize, {
      tl: logoRadius,
      tr: logoRadius,
      br: logoRadius,
      bl: logoRadius,
    });
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    const logoImg = await loadCityFixLogo();
    if (logoImg) {
      const innerPad = Math.round(logoSize * 0.08);
      ctx.drawImage(
        logoImg,
        logoX + innerPad,
        logoY + innerPad,
        logoSize - innerPad * 2,
        logoSize - innerPad * 2
      );
    } else {
      ctx.fillStyle = '#ea580c';
      ctx.font = `800 ${Math.round(logoSize * 0.42)}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CF', logoX + logoSize / 2, logoY + logoSize / 2);
    }

    // 5. Vẽ chữ 3 lớp (Thời gian, Địa chỉ, GPS + Cán bộ)
    const textX = logoX + logoSize + gap;
    let cursorY = boxY + Math.round((boxH - textBlockH) / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.font = `800 ${timeFontSize}px ${fontFamily}`;
    ctx.fillStyle = '#ffffff';
    for (const line of timeLines) {
      ctx.fillText(line, textX, cursorY);
      cursorY += timeLineH;
    }

    if (addrLines.length > 0) {
      cursorY += rowGap;
      ctx.font = `700 ${addrFontSize}px ${fontFamily}`;
      ctx.fillStyle = '#f8fafc';
      for (const line of addrLines) {
        ctx.fillText(line, textX, cursorY);
        cursorY += addrLineH;
      }
    }

    if (metaLines.length > 0) {
      cursorY += rowGap;
      ctx.font = `500 ${metaFontSize}px ${fontFamily}`;
      ctx.fillStyle = '#cbd5e1';
      for (const line of metaLines) {
        ctx.fillText(line, textX, cursorY);
        cursorY += metaLineH;
      }
    }
    ctx.restore();

    // 6. Xuất thành File JPEG mới
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );

    if (!blob) {
      return { file, stamped: false, timestamp };
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const stampedFileName = `${baseName || 'evidence'}_stamped_${Date.now()}.jpg`;
    const stampedFile = new File([blob], stampedFileName, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });

    return {
      file: stampedFile,
      stamped: true,
      timestamp,
    };
  } catch (err) {
    console.warn('Không thể đóng dấu ảnh minh chứng, giữ lại ảnh gốc:', err);
    return { file, stamped: false, timestamp };
  } finally {
    loaded?.cleanup();
  }
}
