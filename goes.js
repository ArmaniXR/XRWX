// NOAA/NESDIS merged GOES-East and GOES-West GeoColor. An image covers about
// 256 km. Request small, reusable georeferenced cutouts, never a full disk.
const base = 'https://satellitemaps.nesdis.noaa.gov/arcgis/rest/services/MERGEDGC_';
const archive = base + 'Last_24hr/ImageServer';
const current = base + 'current/ImageServer';
const query = new URLSearchParams({
  f: 'json', where: 'category=1', outFields: 'start_time',
  orderByFields: 'start_time DESC', resultRecordCount: '1', returnGeometry: 'false'
});
const minute = 60_000;
const images = new Map();
let latest, pending = 0;

async function noaa(url, timeout) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'XRWX/2 GOES GeoColor viewer' },
    signal: AbortSignal.timeout(timeout),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('NOAA request failed');
  return response;
}

async function latestTime() {
  if (!latest || latest.expires < Date.now()) {
    // If the catalog is offline, the current service still provides a useful
    // image. Its scan time must remain unknown, never substituted with "now".
    const promise = noaa(archive + '/query?' + query, 4500)
      .then(response => response.json())
      .then(data => {
        const attributes = data.features?.[0]?.attributes;
        const start = attributes?.start_time ?? attributes?.Start_Time ?? attributes?.START_TIME;
        return Number.isSafeInteger(start) ? start : null;
      }).catch(() => null);
    latest = { promise, expires: Date.now() + 3 * minute };
  }
  return latest.promise;
}

async function exportFrame(bounds, start) {
  const params = new URLSearchParams({
    f: 'image', bbox: bounds, bboxSR: '3857', imageSR: '3857',
    size: '256,256', format: 'png32'
  });
  // Select an instant within the reported scan interval.
  if (start != null) params.set('time', String(start + minute));
  const response = await noaa((start == null ? current : archive) + '/exportImage?' + params, 8500);
  if (!response.headers.get('content-type')?.startsWith('image/png')) throw new Error('Invalid image');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 24 || bytes.length > 512 * 1024 || bytes.readUInt32BE(0) !== 0x89504e47 ||
      bytes.readUInt32BE(16) !== 256 || bytes.readUInt32BE(20) !== 256) throw new Error('Invalid PNG');
  return { bytes, start };
}

async function loadFrame(bounds, start) {
  try {
    return await exportFrame(bounds, start);
  } catch (error) {
    // The rolling archive and current map are separate NOAA services. If the
    // archive rejects a time selection, never transfer its timestamp to the
    // undated map. Avoid stacking two full image timeouts on slow links.
    if (start == null || error.name === 'TimeoutError') throw error;
    return exportFrame(bounds, null);
  }
}

// EPSG:3857 with the local Mercator scale factor. Quantizing the center lets
// nearby observers reuse the same PNG without displacing their viewing rays.
export function goesBounds(lat, lon) {
  const rad = Math.PI / 180;
  const phi = Math.round(lat * 10) / 10 * rad;
  const x = 6378137 * Math.round(lon * 10) / 10 * rad;
  const y = 6378137 * Math.asinh(Math.tan(phi));
  const half = 128000 / Math.cos(phi);
  return [x - half, y - half, x + half, y + half].map(Math.round).join(',');
}

export async function handleGoes(req, res, url) {
  const fail = (status, error) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error }));
  };
  if (url.pathname !== '/api/goes') return fail(404, 'Unknown GOES endpoint');
  if (!['GET', 'HEAD'].includes(req.method)) return fail(405, 'GET required');
  const [lat, lon] = ['lat', 'lon'].map(k => Number(url.searchParams.get(k)?.trim() || NaN));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return fail(400, 'Invalid coordinates');
  // Exclude points beyond the visible limb of both satellites.
  const rad = Math.PI / 180;
  if (Math.abs(lat) > 76 || ![-75.2, -137.2].some(sub =>
    Math.cos(lat * rad) * Math.cos((lon - sub) * rad) > 6378137 / 42164137
  )) return fail(422, 'Outside GOES coverage');

  const bounds = goesBounds(lat, lon);
  const start = await latestTime();
  if (start != null && (start < Date.now() - 90 * minute || start > Date.now() + minute)) {
    return fail(503, 'No recent GOES scan');
  }
  const key = start + ':' + bounds;
  let entry = images.get(key);
  if (!entry || entry.expires <= Date.now()) {
    if (pending >= 6) return fail(503, 'GOES busy');
    pending++;
    const promise = loadFrame(bounds, start).finally(() => { pending--; });
    entry = { promise, expires: Date.now() + 4 * minute };
    images.set(key, entry);
    if (images.size > 24) images.delete(images.keys().next().value);
  }
  try {
    const { bytes: image, start: scan } = await entry.promise;
    res.writeHead(200, {
      'Content-Type': 'image/png', 'Content-Length': image.length,
      'Cache-Control': 'private, max-age=120',
      'X-GOES-Bounds': bounds, 'X-GOES-Start': scan == null ? '' : new Date(scan).toISOString()
    });
    res.end(req.method === 'HEAD' ? undefined : image);
  } catch {
    images.delete(key);
    fail(502, 'NOAA imagery unavailable');
  }
}
