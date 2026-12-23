/**
 * Pure TypeScript WKT (Well-Known Text) -> GeoJSON Geometry converter.
 * Supports PostGIS SRID prefix (e.g. "SRID=4326;LINESTRING(...)"), 2D/3D/4D coords (Z/M/ZM),
 * and POINT, LINESTRING, POLYGON, MULTIPOINT, MULTILINESTRING, MULTIPOLYGON, GEOMETRYCOLLECTION.
 */

export type GeoJsonPosition = [number, number];

export type GeoJsonGeometry =
  | { type: 'Point'; coordinates: GeoJsonPosition }
  | { type: 'MultiPoint'; coordinates: GeoJsonPosition[] }
  | { type: 'LineString'; coordinates: GeoJsonPosition[] }
  | { type: 'MultiLineString'; coordinates: GeoJsonPosition[][] }
  | { type: 'Polygon'; coordinates: GeoJsonPosition[][] }
  | { type: 'MultiPolygon'; coordinates: GeoJsonPosition[][][] }
  | { type: 'GeometryCollection'; geometries: GeoJsonGeometry[] };

function stripSridPrefix(raw: string): string {
  return raw.trim().replace(/^SRID\s*=\s*\d+\s*;\s*/i, '').trim();
}

function parseCoordinateTuple(token: string): GeoJsonPosition | null {
  const parts = token
    .trim()
    .replace(/^\(+|\)+$/g, '')
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  if (parts.length < 2) return null;
  // WKT order is X Y (longitude latitude), matching GeoJSON [lng, lat]
  return [parts[0], parts[1]];
}

function parseCoordinateList(str: string): GeoJsonPosition[] {
  return str
    .split(',')
    .map((part) => parseCoordinateTuple(part))
    .filter((c): c is GeoJsonPosition => c !== null);
}

/**
 * Splits a top-level comma-separated list of parenthesized groups:
 * e.g. "(1 2, 3 4), (5 6, 7 8)" -> ["1 2, 3 4", "5 6, 7 8"]
 */
function splitTopLevelGroups(body: string): string[] {
  const groups: string[] = [];
  let depth = 0;
  let start = -1;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '(') {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0 && start >= 0) {
        groups.push(body.slice(start, i).trim());
        start = -1;
      }
    }
  }
  return groups;
}

/**
 * Splits top-level comma-separated WKT geometries inside GEOMETRYCOLLECTION(...)
 */
function splitTopLevelComma(body: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      const piece = body.slice(start, i).trim();
      if (piece) items.push(piece);
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) items.push(tail);
  return items;
}

function extractBody(wkt: string): { type: string; body: string } | null {
  const clean = stripSridPrefix(wkt);
  if (!clean) return null;

  const openIdx = clean.indexOf('(');
  if (openIdx === -1) return null;
  const closeIdx = clean.lastIndexOf(')');
  if (closeIdx <= openIdx) return null;

  const header = clean
    .slice(0, openIdx)
    .trim()
    .toUpperCase()
    .replace(/\s+(Z|M|ZM)$/i, '')
    .trim();
  const body = clean.slice(openIdx + 1, closeIdx).trim();
  return { type: header, body };
}

export function parseWktToGeoJson(wkt?: string | null): GeoJsonGeometry | null {
  if (!wkt || typeof wkt !== 'string') return null;
  const clean = stripSridPrefix(wkt);
  if (!clean || /\bEMPTY\b/i.test(clean)) return null;

  const extracted = extractBody(clean);
  if (!extracted) return null;
  const { type, body } = extracted;

  try {
    switch (type) {
      case 'POINT': {
        const coord = parseCoordinateTuple(body);
        return coord ? { type: 'Point', coordinates: coord } : null;
      }

      case 'MULTIPOINT': {
        const groups = splitTopLevelGroups(body);
        const coords =
          groups.length > 0
            ? groups
                .map((g) => parseCoordinateTuple(g))
                .filter((c): c is GeoJsonPosition => c !== null)
            : parseCoordinateList(body);
        return coords.length > 0 ? { type: 'MultiPoint', coordinates: coords } : null;
      }

      case 'LINESTRING': {
        const coords = parseCoordinateList(body);
        return coords.length >= 2 ? { type: 'LineString', coordinates: coords } : null;
      }

      case 'MULTILINESTRING': {
        const lines = splitTopLevelGroups(body)
          .map((g) => parseCoordinateList(g))
          .filter((line) => line.length >= 2);
        return lines.length > 0 ? { type: 'MultiLineString', coordinates: lines } : null;
      }

      case 'POLYGON': {
        const rings = splitTopLevelGroups(body)
          .map((g) => parseCoordinateList(g))
          .filter((ring) => ring.length >= 3);
        return rings.length > 0 ? { type: 'Polygon', coordinates: rings } : null;
      }

      case 'MULTIPOLYGON': {
        const polys = splitTopLevelGroups(body)
          .map((polyStr) =>
            splitTopLevelGroups(polyStr)
              .map((ringStr) => parseCoordinateList(ringStr))
              .filter((ring) => ring.length >= 3)
          )
          .filter((rings) => rings.length > 0);
        return polys.length > 0 ? { type: 'MultiPolygon', coordinates: polys } : null;
      }

      case 'GEOMETRYCOLLECTION': {
        const geometries = splitTopLevelComma(body)
          .map((part) => parseWktToGeoJson(part))
          .filter((g): g is GeoJsonGeometry => g !== null);
        return geometries.length > 0 ? { type: 'GeometryCollection', geometries } : null;
      }

      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function extractAllLatLngsFromGeometry(
  geom: GeoJsonGeometry | null
): Array<[number, number]> {
  if (!geom) return [];
  const out: Array<[number, number]> = [];

  const pushPos = (pos: GeoJsonPosition) => {
    out.push([pos[1], pos[0]]);
  };

  switch (geom.type) {
    case 'Point':
      pushPos(geom.coordinates);
      break;
    case 'MultiPoint':
    case 'LineString':
      geom.coordinates.forEach(pushPos);
      break;
    case 'MultiLineString':
    case 'Polygon':
      geom.coordinates.forEach((arr) => arr.forEach(pushPos));
      break;
    case 'MultiPolygon':
      geom.coordinates.forEach((poly) =>
        poly.forEach((ring) => ring.forEach(pushPos))
      );
      break;
    case 'GeometryCollection':
      geom.geometries.forEach((g) => {
        out.push(...extractAllLatLngsFromGeometry(g));
      });
      break;
  }

  return out;
}
