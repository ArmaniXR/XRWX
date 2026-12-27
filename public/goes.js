// GOES GeoColor is an overhead composite containing surface detail as well as
// clouds. This is an illustrative reprojection onto one assumed horizontal
// plane, with no compensation for cloud-top parallax or motion between scans.
const DEG = Math.PI / 180;
const R = 6378137;
const MINUTE = 60_000;

export function observer(lat, lon, bounds) {
  const [west, south, east, north] = bounds;
  const pixels = 256 / (east - west);
  return {
    x: (R * lon * DEG - west) * pixels,
    y: (north - R * Math.asinh(Math.tan(lat * DEG))) * 256 / (north - south),
    perMeter: pixels / Math.cos(lat * DEG)
  };
}

// Each screen ray is forward + x * right + y * up. Rotate from the camera
// into east/north/up with the roll of the horizon positive clockwise.
export function cameraAxes({ heading = 0, pitch = 0, roll = 0 }) {
  const sh = Math.sin(heading * DEG), ch = Math.cos(heading * DEG);
  const sp = Math.sin(pitch * DEG), cp = Math.cos(pitch * DEG);
  const sr = Math.sin(roll * DEG), cr = Math.cos(roll * DEG);
  return {
    forward: [sh * cp, ch * cp, sp],
    right: [ch * cr - sh * sp * sr, -sh * cr - ch * sp * sr, cp * sr],
    up: [-ch * sr - sh * sp * cr, sh * sr - ch * sp * cr, cp * cr]
  };
}

// Inverse mapping avoids seams between projected tiles. A small bilinear
// buffer suffices for ~1 km source pixels. Skip regeneration on still views.
export function project(image, view, pose, height) {
  const { width: w, height: h, data: dst } = view;
  const { data: src, x: x0, y: y0, perMeter } = image;
  const { forward: f, right: r, up: u } = cameraAxes(pose);
  const step = 2 * Math.tan((pose.hfov || 65) * DEG / 2) / w;
  const altitude = (height > 0 ? height : 5000) * perMeter;
  dst.fill(0);
  for (let j = 0; j < h; j++) {
    const y = (h / 2 - j - 0.5) * step;
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5 - w / 2) * step;
      const z = f[2] + r[2] * x + u[2] * y;
      if (z <= 0) continue;
      const scale = altitude / z;
      const sx = x0 + (f[0] + r[0] * x + u[0] * y) * scale - 0.5;
      const sy = y0 - (f[1] + r[1] * x + u[1] * y) * scale - 0.5;
      const edge = Math.min(sx, sy, 255 - sx, 255 - sy);
      if (edge <= 0) continue;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      const tx = sx - ix, ty = sy - iy;
      const index = (iy * 256 + ix) * 4, dest = (j * w + i) * 4;
      for (let c = 0; c < 4; c++) {
        const a = index + c, b = a + 1024;
        dst[dest + c] = (src[a] * (1 - tx) + src[a + 4] * tx) * (1 - ty)
          + (src[b] * (1 - tx) + src[b + 4] * tx) * ty;
      }
      const sine = z / Math.sqrt(1 + x * x + y * y);
      dst[dest + 3] *= Math.min(1, edge / 12, sine / 0.18);
    }
  }
}

async function decode(response, lat, lon) {
  const bounds = response.headers.get('X-GOES-Bounds')?.split(',').map(Number);
  if (bounds?.length !== 4 || !bounds.every(Number.isFinite)) throw new Error();
  const start = Date.parse(response.headers.get('X-GOES-Start'));
  const bitmap = await createImageBitmap(await response.blob());
  const map = document.createElement('canvas');
  map.width = map.height = 256;
  const ctx = map.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, 256, 256);
  const origin = observer(lat, lon, bounds);
  const center = Math.floor(origin.y) * 256 + Math.floor(origin.x);
  if (!data[center * 4 + 3]) throw new Error('No GeoColor coverage');
  return { map, start, data, ...origin };
}

export function createGoes(onChange = () => {}) {
  let controller, refresh, image, surface, view, lastKey;
  const api = {
    opacity: 0.6, status: 'Off', time: '',
    get loaded() { return !!image; },

    async load(lat, lon) {
      controller?.abort();
      clearTimeout(refresh);
      const request = controller = new AbortController();
      const timeout = setTimeout(() => request.abort(), 16_000);
      if (image?.lat !== lat || image?.lon !== lon) {
        image = null;
        api.time = '';
      }
      api.status = 'Getting GeoColor…';
      onChange();
      try {
        const params = new URLSearchParams({ lat: lat.toFixed(4), lon: lon.toFixed(4) });
        const response = await fetch('/api/goes?' + params, { signal: request.signal });
        if (!response.ok) {
          const reason = (await response.json()).error;
          throw new Error(reason);
        }
        const frame = await decode(response, lat, lon);
        if (controller !== request) return;
        image = { ...frame, lat, lon };
        lastKey = '';
        const dated = Number.isFinite(image.start);
        api.status = dated && Date.now() - image.start > 35 * MINUTE ? 'GeoColor · delayed' : 'GOES GeoColor';
        api.time = dated ? new Date(image.start).toISOString().slice(11, 16) + ' UTC' : 'Scan time unknown';
      } catch (error) {
        if (controller !== request) return;
        image = null;
        api.time = '';
        api.status = ['Outside GOES coverage', 'No GeoColor coverage', 'No recent GOES scan'].includes(error.message)
          ? error.message : 'GOES unavailable';
      } finally {
        clearTimeout(timeout);
      }
      refresh = setTimeout(() => api.load(lat, lon), 10 * MINUTE);
      onChange();
    },

    clear() {
      controller?.abort();
      controller = null;
      clearTimeout(refresh);
      image = surface = view = lastKey = null;
      api.status = 'Off';
      api.time = '';
      onChange();
    },

    draw(ctx, width, height, pose, baseMeters) {
      if (!image || width <= 0 || height <= 0) return false;
      const factor = Math.min(1, 288 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * factor));
      const h = Math.max(1, Math.round(height * factor));
      surface ??= document.createElement('canvas');
      const buffer = surface.getContext('2d');
      if (!view || view.width !== w || view.height !== h) {
        surface.width = w;
        surface.height = h;
        view = buffer.createImageData(w, h);
      }
      const key = [w, h, pose.heading, pose.pitch, pose.roll, pose.hfov, baseMeters].join(',');
      if (key !== lastKey) {
        project(image, view, pose, baseMeters);
        buffer.putImageData(view, 0, 0);
        lastKey = key;
      }
      ctx.save();
      ctx.globalAlpha *= Math.min(1, Math.max(0, api.opacity));
      ctx.drawImage(surface, 0, 0, width, height);
      ctx.restore();
      return true;
    },

    drawMap(ctx, x, y, size, pose = {}) {
      if (!image || !(size > 0)) return false;
      const scale = size / 256;
      const cx = image.x * scale, cy = image.y * scale;
      const a = ((pose.heading || 0) - 90) * DEG;
      const half = (pose.hfov || 65) * DEG / 2;
      ctx.save();
      ctx.translate(x, y);
      ctx.drawImage(image.map, 0, 0, size, size);
      ctx.fillStyle = 'rgba(0, 12, 27, 0.17)';
      ctx.fillRect(0, 0, size, size);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#9dfaff';
      ctx.fillStyle = 'rgba(88, 240, 255, 0.21)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, size * 0.39, a - half, a + half);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'white';
      ctx.strokeStyle = '#09283b';
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'black';
      ctx.shadowBlur = 4;
      ctx.fillText('N ↑', 9, 18);
      ctx.fillText('50 km', 9, size - 15);
      ctx.fillRect(9, size - 10, 50_000 * image.perMeter * scale, 2);
      ctx.restore();
      return true;
    }
  };
  return api;
}
