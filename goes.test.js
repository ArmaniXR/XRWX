import test from 'node:test';
import assert from 'node:assert/strict';
import { goesBounds, handleGoes } from './goes.js';
import { observer, project, createGoes } from './public/goes.js';

function request(query, method = 'GET') {
  const url = new URL('http://localhost/api/goes?' + query);
  const res = {
    writeHead(status, headers) { Object.assign(this, { status, headers }); },
    end(data) { this.data = data; }
  };
  return handleGoes({ method }, res, url).then(() => res);
}

test('GOES validates location, method and visible hemisphere before fetching', async () => {
  assert.equal((await request('lat=32&lon=')).status, 400);
  assert.equal((await request('lon=-90')).status, 400);
  assert.equal((await request('lat=32&lon=-90', 'POST')).status, 405);
  assert.equal((await request('lat=90&lon=-90')).status, 422);
  assert.equal((await request('lat=20&lon=90')).status, 422);
});

test('dated NOAA exports share a cache, pin their time and bound the geographic extent', async t => {
  const start = Date.now() - 900000;
  const seen = [];
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(256, 16);
  png.writeUInt32BE(256, 20);
  t.mock.method(globalThis, 'fetch', async href => {
    const url = new URL(href);
    seen.push(url);
    if (url.pathname.endsWith('/query')) {
      return Response.json({ features: [{ attributes: { start_time: start } }] });
    }
    if (seen.length === 3) return Response.json({ error: 'Archive offline' }, { status: 503 });
    return new Response(png, { headers: { 'Content-Type': 'image/png' } });
  });
  const [first, second] = await Promise.all([
    request('lat=32.446&lon=-93.83'), request('lat=32.441&lon=-93.832')
  ]);
  assert.equal(first.status, 200);
  assert.deepEqual(second.data, first.data);
  assert.equal(first.headers['X-GOES-Start'], new Date(start).toISOString());
  assert.equal(seen.length, 2);
  assert.equal(seen[1].host, 'satellitemaps.nesdis.noaa.gov');
  assert.equal(seen[1].searchParams.get('time'), String(start + 60000));
  assert.equal(seen[1].searchParams.get('bbox'), first.headers['X-GOES-Bounds']);
  assert.equal(seen[1].searchParams.get('imageSR'), '3857');
  const fallback = await request('lat=34&lon=-118');
  assert.equal(fallback.status, 200);
  assert.equal(fallback.headers['X-GOES-Start'], '');
  assert.match(seen[3].pathname, /MERGEDGC_current/);
  assert.equal(seen[3].searchParams.has('time'), false);
});

test('a rounded area is corrected to the actual viewer, with a local metric scale', () => {
  const bounds = goesBounds(32.4, -93.8).split(',').map(Number);
  const center = observer(32.4, -93.8, bounds);
  const northEast = observer(32.43, -93.79, bounds);
  assert.ok(Math.abs(center.x - 128) < 0.001 && Math.abs(center.y - 128) < 0.001);
  assert.ok(Math.abs(center.perMeter * 1000 - 1) < 0.001);
  assert.ok(northEast.x > center.x && northEast.y < center.y);
});

test('sky projection intersects the correct compass sector, respects roll and clips below horizon', () => {
  // Color codes the sampled pixel coordinates. A 45° ray should reach
  // horizontally by exactly the specified height.
  const data = new Uint8ClampedArray(256 * 256 * 4);
  for (let k = 0; k < data.length; k += 4) {
    data[k] = (k / 4) % 256;
    data[k + 1] = Math.floor(k / 1024);
    data[k + 3] = 255;
  }
  const image = { data, x: 128.5, y: 128.5, perMeter: .001 };
  function pixel(heading, pitch, roll = 0, index = 1, height = 10000) {
    const view = { width: 3, height: 1, data: new Uint8ClampedArray(12) };
    project(image, view, { heading, pitch, roll, hfov: 90 }, height);
    return Array.from(view.data.slice(4 * index, 4 * index + 4));
  }
  assert.deepEqual(pixel(0, 45), [128, 118, 0, 255]);
  assert.deepEqual(pixel(90, 45), [138, 128, 0, 255]);
  assert.deepEqual(pixel(270, 45, 0, 1, null), [123, 128, 0, 255]);
  assert.deepEqual(pixel(180, 90), [128, 128, 0, 255]);
  assert.equal(pixel(180, -10)[3], 0);
  assert.ok(pixel(90, 5)[3] < 255);
  assert.equal(pixel(0, 0, 90, 0)[3], 0);
  assert.equal(pixel(0, 0, 90, 2)[3], 255);
});

test('a cancelled refresh cannot re-enable the satellite layer', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'unavailable' }, { status: 503 }));
  const satellite = createGoes();
  const loading = satellite.load(32, -93);
  satellite.clear();
  await loading;
  assert.equal(satellite.status, 'Off');
  assert.equal(satellite.loaded, false);
  assert.equal(satellite.drawMap({}, 0, 0, 200), false);
});
