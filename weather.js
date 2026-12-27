import { readFileSync } from 'node:fs'
import { observation, observationTime } from './public/weather.js'

const NWS = 'https://api.weather.gov'
const AWC = 'https://aviationweather.gov/api/data/metar'
const agent = process.env.WEATHER_USER_AGENT || 'XRWX/2.0 (WebXR sky observer)'
const stationData = JSON.parse(readFileSync(new URL('./public/data/stations.cache.json', import.meta.url), 'utf8'))
const stations = new Map(stationData.filter(s => /^[A-Z][A-Z0-9]{3}$/.test(s.icaoId))
  .map(s => [s.icaoId, s]))
const cache = new Map()

// Coalesce matching in-flight lookups. Cache by upstream URL so two nearby users
// can share a forecast grid without sharing their point-specific warning results.
async function read(url, seconds, timeout = 4000, prepare = data => data) {
  const hit = cache.get(url)
  if (hit && hit.until > Date.now()) return hit.promise
  const promise = (async () => {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': agent, Accept: url.startsWith(NWS) ? 'application/geo+json' : 'application/json' }
    })
    if (!res.ok) throw Object.assign(new Error('Weather provider unavailable'), { status: res.status })
    return prepare(res.status === 204 ? null : await res.json())
  })()
  if (cache.size >= 180) cache.delete(cache.keys().next().value)
  cache.set(url, { promise, until: Date.now() + seconds * 1000 })
  try { return await promise } catch (err) {
    if (cache.get(url)?.promise === promise) cache.delete(url)
    throw err
  }
}

const rad = Math.PI / 180
function distance(lat, lon, station) {
  const a = Math.sin((lat - station.lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(station.lat * rad) * Math.sin((lon - station.lon) * rad / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)))
}

export function nearby(lat, lon) {
  return [...stations.values()].filter(s => Math.abs(s.lat - lat) < 1.36)
    .map(s => ({ ...s, distanceKm: distance(lat, lon, s) }))
    .filter(s => s.distanceKm <= 150)
    .sort((a,b) => a.distanceKm - b.distanceKm).slice(0, 12)
}

async function metars(ids) {
  if (!ids.length) return []
  const data = await read(AWC + '?ids=' + ids.join(',') + '&format=json', 60)
  if (data == null) return []
  if (!Array.isArray(data)) throw new Error('Invalid station response')
  return data
}

export function selectReport(ids, reports, now = Date.now()) {
  const latest = new Map()
  for (const r of reports) {
    const t = observationTime(r)
    if (!ids.includes(r.icaoId) || !Number.isFinite(t) || /\bNIL\b/.test(r.rawOb || '')) continue
    if (t > now + 10 * 60000 || now - t > 3 * 3600000) continue
    if (!latest.has(r.icaoId) || t > observationTime(latest.get(r.icaoId))) latest.set(r.icaoId, r)
  }
  const byDistance = ids.map(id => latest.get(id)).filter(Boolean)
  return byDistance.find(r => now - observationTime(r) <= 90 * 60000) || byDistance[0]
}

// NWS observations can still be available when AviationWeather is down.
async function usObservation(station) {
  const data = await read(NWS + '/stations/' + station.icaoId + '/observations/latest', 60, 3000)
  const p = data.properties
  const knots = q => {
    if (q?.value == null) return null
    const factor = { 'wmoUnit:km_h-1': 1 / 1.852, 'wmoUnit:m_s-1': 1.94384, 'wmoUnit:kt': 1 }[q.unitCode]
    return factor ? Math.round(q.value * factor) : null
  }
  return {
    icaoId: station.icaoId, rawOb: p.rawMessage, reportTime: p.timestamp, description: p.textDescription,
    temp: p.temperature?.value, dewp: p.dewpoint?.value, wdir: p.windDirection?.value,
    wspd: knots(p.windSpeed), wgst: knots(p.windGust),
    visib: p.visibility?.value == null ? null : Math.round(p.visibility.value / 160.9344) / 10,
    clouds: p.cloudLayers?.map(c => ({
      cover: c.amount, base: c.base?.value == null ? null : Math.round(c.base.value / 30.48) * 100
    }))
  }
}

async function getReport(candidates) {
  const ids = candidates.map(s => s.icaoId)
  try {
    const report = selectReport(ids, await metars(ids))
    if (report) return { report, source: 'AWC' }
  } catch { /* The domestic fallback below uses a separate provider. */ }
  const us = candidates.find(s => s.country === 'US')
  if (us) {
    try {
      const report = selectReport(ids, [await usObservation(us)])
      if (report) return { report, source: 'NWS' }
    } catch { /* Keep the point forecast and warning feeds independent. */ }
  }
  return { report: {}, source: null }
}

function parseSky(grid) {
  // NDFD compresses consecutive identical values into ISO 8601 intervals.
  return (grid?.properties?.skyCover?.values || []).flatMap(({ validTime, value }) => {
    const [start, duration] = validTime.split('/')
    const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration)
    if (!match) return []
    const [,d=0,h=0,m=0,s=0] = match
    const from = Date.parse(start)
    return [{ from, to: from + (d * 86400 + h * 3600 + m * 60 + Number(s)) * 1000, value }]
  })
}

export function hours(periods, sky, now = Date.now()) {
  return periods.filter(p => Date.parse(p.endTime) > now).slice(0, 24).map(p => {
    const t = Date.parse(p.startTime)
    const value = typeof p.temperature === 'object' ? p.temperature?.value : p.temperature
    const fahrenheit = p.temperatureUnit === 'F' || p.temperature?.unitCode === 'wmoUnit:degF'
    const speed = typeof p.windSpeed === 'string' ? p.windSpeed :
      (p.windSpeed?.value == null ? '' : p.windSpeed.value + ' ' + p.windSpeed.unitCode.split(':').at(-1))
    return {
      time: p.startTime, tempC: value == null ? null : fahrenheit ? (value - 32) * 5 / 9 : value,
      precipPct: p.probabilityOfPrecipitation?.value ?? null,
      skyPct: sky.find(row => row.from <= t && row.to > t)?.value ?? null,
      wind: [speed, p.windDirection].filter(Boolean).join(' '), summary: p.shortForecast || ''
    }
  })
}

async function forecast(point) {
  const { properties: p } = await read(NWS + '/points/' + point, 1800, 3500)
  if (!/^[A-Z]{3}$/.test(p.gridId) || !Number.isInteger(p.gridX) || !Number.isInteger(p.gridY))
    throw new Error('Invalid forecast grid')
  const rel = p.relativeLocation?.properties
  const location = [rel?.city, rel?.state].filter(Boolean).join(', ') || null
  const path = NWS + '/gridpoints/' + p.gridId + '/' + p.gridX + ',' + p.gridY
  const [hourly, sky] = await Promise.all([
    read(path + '/forecast/hourly', 300, 4500, d => d.properties.periods).catch(() => []),
    read(path, 300, 4500, parseSky).catch(() => [])
  ])
  return { office: p.gridId, location, timeZone: p.timeZone || null, hourly: hours(hourly || [], sky) }
}

const severityOrder = ['Extreme','Severe','Moderate','Minor','Unknown']
async function warnings(point) {
  const result = await read(NWS + '/alerts/active?point=' + point, 30)
  if (!Array.isArray(result?.features)) throw new Error('Warning feed unavailable')
  const now = Date.now()
  return result.features.flatMap(({ id, properties: p, geometry }) => {
    if (!p.event || !p.expires || !Number.isFinite(Date.parse(p.expires))) throw new Error('Incomplete alert')
    if (p.status !== 'Actual' || p.messageType === 'Cancel' || Date.parse(p.expires) <= now || Date.parse(p.ends) <= now) return []
    return [{
      id: p.id || id, event: p.event, severity: p.severity || 'Unknown', headline: p.headline || p.event,
      description: p.description || '', instruction: p.instruction || '', area: p.areaDesc || '',
      effective: p.effective, expires: p.expires, ends: p.ends || null, geometry: geometry || null
    }]
  }).sort((a,b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity))
}

async function nws(lat,lon) {
  const point = lat.toFixed(4) + ',' + lon.toFixed(4)
  const [alertData, fc] = await Promise.allSettled([warnings(point), forecast(point)])
  const errors = {}
  const unsupported = fc.status === 'rejected' && fc.reason.status === 404
  if (unsupported || alertData.status === 'rejected') errors.alerts = 'NWS alerts unavailable for this point'
  if (!fc.value?.hourly?.length) errors.forecast = 'NWS hourly forecast unavailable for this point'
  return { office: null, location: null, timeZone: null, hourly: [], ...fc.value, alerts: alertData.value || [], errors }
}

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(value))
}

export async function handleWeather(req, res, url) {
  const q = url.searchParams
  const legacy = url.pathname === '/api/metar'
  if (!legacy && url.pathname !== '/api/weather') return send(res, 404, { error: 'Unknown API path' })
  if (req.method !== 'GET') return send(res, 405, { error: 'GET required' })
  const station = q.get(legacy ? 'stationId' : 'station')?.trim().toUpperCase()
  if ((station != null || legacy) && !/^[A-Z][A-Z0-9]{3}$/.test(station || ''))
    return send(res, 400, { error: 'Enter a four-character ICAO station code' })
  if (legacy) {
    try { return send(res, 200, await metars([station])) }
    catch { return send(res, 502, { error: 'METAR provider unavailable' }) }
  }
  const byPoint = q.has('lat') || q.has('lon')
  const known = stations.get(station)
  let lat = byPoint ? Number(q.get('lat')) : known?.lat
  let lon = byPoint ? Number(q.get('lon')) : known?.lon
  if (byPoint || !station) {
    if (!q.get('lat')?.trim() || !q.get('lon')?.trim() || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180))
      return send(res, 400, { error: 'Provide latitude and longitude or an ICAO station' })
  }
  const candidates = station ? [known ?? { icaoId: station }] : nearby(lat, lon)
  const pointData = lat == null ? null : nws(lat,lon)
  const { report, source } = await getReport(candidates)
  const catalog = stations.get(report.icaoId || station)
  const stationLat = report.lat ?? catalog?.lat ?? null
  const stationLon = report.lon ?? catalog?.lon ?? null
  if (!pointData) {
    if (stationLat == null || stationLon == null) return send(res, 404, { error: 'Station unknown or offline' })
    lat = stationLat
    lon = stationLon
  }
  const data = await (pointData || nws(lat,lon))
  if (!source) data.errors.metar = candidates.length ? 'No recent observation available' : 'No station within 150 km'
  return send(res, 200, {
    ...data, ...observation(report), demo: false, fetchedAt: new Date().toISOString(), source,
    lat, lon, station: report.icaoId || station || null,
    site: catalog?.site || report.name || null, stationLat, stationLon, stationCountry: catalog?.country || null,
    elevationM: report.elev ?? catalog?.elev ?? null,
    distanceKm: stationLat == null || stationLon == null ? null : distance(lat,lon,{lat:stationLat,lon:stationLon})
  })
}
