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
    // A fast observation request and the full refresh can arrive just apart.
    // Briefly coalesce failures too, without hiding a recovery on the next poll.
    const entry = cache.get(url)
    if (entry?.promise === promise) entry.until = Date.now() + 3000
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
  // GPS movement can change the distance order without changing the sites.
  // Sort only the cache key. Selection below always uses the current distances.
  const data = await read(AWC + '?ids=' + ids.toSorted().join(',') + '&format=json', 60)
  if (data == null) return []
  if (!Array.isArray(data)) throw new Error('Invalid station response')
  return data
}

function selectReports(ids, reports, now = Date.now(), distances = new Map()) {
  const latest = new Map()
  for (const r of reports) {
    if (!r || !ids.includes(r.icaoId) || /\bNIL\b/.test(r.rawOb || '')) continue
    const t = observationTime(r)
    if (!Number.isFinite(t) || t > now + 10 * 60000 || now - t > 3 * 3600000) continue
    if (!latest.has(r.icaoId) || t > observationTime(latest.get(r.icaoId))) latest.set(r.icaoId, r)
  }
  const byDistance = ids.map(id => latest.get(id)).filter(Boolean)
  const recent = byDistance.filter(r => now - observationTime(r) <= 90 * 60000)
  // Keep a lone stale report for presentation only. It can never enter a blend.
  if (!recent.length) return byDistance.slice(0, 1)
  const firstTime = observationTime(recent[0])
  // Avoid hanging on to a late report when another nearby site has updated.
  // Never promote a distant station solely because it issued a newer METAR.
  const limitKm = (distances.get(recent[0].icaoId) ?? 0) + 25
  if (now - firstTime > 60 * 60000 && recent.some(r =>
    (distances.get(r.icaoId) ?? 0) <= limitKm && observationTime(r) - firstTime >= 30 * 60000)) {
    return recent.filter(r => now - observationTime(r) <= 60 * 60000)
  }
  return recent
}

export function selectReport(ids, reports, now = Date.now()) {
  return selectReports(ids, reports, now)[0]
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

const localKm = 25
const maxEstimateKm = 100

async function getReports(candidates) {
  const ids = candidates.map(s => s.icaoId)
  const distances = new Map(candidates.map(s => [s.icaoId, s.distanceKm]))
  const select = values => selectReports(ids, values, Date.now(), distances)
  try {
    const reports = select(await metars(ids))
    if (reports.length) return { reports, source: 'AWC' }
  } catch { /* The domestic fallback below uses a separate provider. */ }
  // Bound fallback traffic. Explicit airport queries still ask for one site.
  const us = candidates.filter(s => s.country === 'US')
  const fallback = us[0]?.distanceKm > localKm
    ? us.slice(0, 3).filter((s,i) => !i || s.distanceKm <= maxEstimateKm) : us.slice(0, 1)
  const values = await Promise.all(fallback.map(s => usObservation(s).catch(() => null)))
  const reports = select(values)
  return { reports, source: reports.length ? 'NWS' : null }
}

function mean(sites, value) {
  let sum = 0, weights = 0
  for (const site of sites) {
    const weight = 1 / site.distanceKm ** 2
    sum += value(site) * weight
    weights += weight
  }
  return sum / weights
}

function spread(values) {
  return Math.max(...values) - Math.min(...values)
}

function comparableDeck(site) {
  return Number.isFinite(site.elevationM) && site.elevationM > -500 && site.elevationM < 9000 &&
    ['BKN','OVC'].includes(site.clouds[0]?.cover) &&
    site.clouds.every(c => c.baseFt > 0 && c.baseFt <= 60000 && !c.type) &&
    !/\b(?:VC)?TS|\b(?:TCU|CB)\b/.test(site.raw) && !/thunder/i.test(site.weather)
}

// The nearest METAR and all categorical fields remain intact. Each estimate
// uses its own subset of observations and lists exactly which sites contributed.
function estimateAtPoint(lat, lon, reports) {
  if (reports.length < 2) return null
  const sites = []
  for (const report of reports) {
    const station = report.icaoId
    const catalog = stations.get(station)
    const position = { lat: report.lat ?? catalog.lat, lon: report.lon ?? catalog.lon }
    const distanceKm = distance(lat, lon, position)
    if (distanceKm <= localKm) return null
    if (!(distanceKm <= maxEstimateKm) || sites.some(s => distance(s.lat, s.lon, position) < 1)) continue
    const obs = observation(report)
    if (obs.stale) continue
    sites.push({ ...obs, station, ...position, distanceKm, elevationM: report.elev ?? catalog.elev, fields: [] })
    if (sites.length === 4) break
  }
  if (sites.length < 2 || sites[0].station !== reports[0].icaoId) return null
  const estimate = {}
  function include(samples, values) {
    Object.assign(estimate, values)
    for (const sample of samples) sample.fields.push(...Object.keys(values))
  }
  const temps = sites.filter(s => Number.isFinite(s.tempC) && s.tempC >= -100 && s.tempC <= 65)
  if (temps.length >= 2) include(temps, { tempC: Math.round(mean(temps, s => s.tempC) * 10) / 10 })
  const dew = temps.filter(s => Number.isFinite(s.dewpointC) && s.dewpointC >= -120 && s.dewpointC <= s.tempC)
  if (dew.length >= 2) {
    const dewpointC = Math.round(mean(dew, s => s.dewpointC) * 10) / 10
    if (dewpointC <= estimate.tempC) include(dew, { dewpointC })
  }
  // Average wind vectors using the meteorological "from" direction. Allow
  // calm reports with no heading, never treat variable wind as north.
  const winds = sites.filter(s => s.windKt === 0 || (s.windKt > 0 && s.windKt <= 250 &&
    Number.isFinite(s.windDir) && s.windDir >= 0 && s.windDir <= 360))
  if (winds.length >= 2) {
    const east = mean(winds, s => s.windKt * Math.sin(s.windDir * rad))
    const north = mean(winds, s => s.windKt * Math.cos(s.windDir * rad))
    const windKt = Math.round(Math.hypot(east, north))
    const windDir = windKt ? (Math.round(Math.atan2(east, north) / rad) + 360) % 360 : null
    include(winds, { windKt, windDir })
  }
  // An approximate lowest deck is only defensible when nearby sites agree
  // on an extensive layer at similar heights above similarly elevated ground.
  // No terrain correction is available at the phone. Do not infer broken
  // cloud from a clear, scattered, obscured or convective observation.
  const deck = sites.filter(s => s.distanceKm <= 60)
  if (deck.length >= 2 && deck[0] === sites[0] && deck.every(comparableDeck) &&
      spread(deck.map(s => s.elevationM)) <= 75 &&
      spread(deck.map(s => Date.parse(s.observed))) <= 30 * 60000) {
    const bases = deck.map(s => s.clouds[0].baseFt)
    const baseFt = Math.round(mean(deck, s => s.clouds[0].baseFt) / 100) * 100
    if (spread(bases) <= Math.min(500, Math.min(...bases) * 0.25) &&
        deck.every(s => baseFt < (s.clouds[1]?.baseFt ?? Infinity))) include(deck, { baseFt })
  }
  const contributors = sites.filter(s => s.fields.length).map(({station,distanceKm,observed,raw,fields}) =>
    ({ station, distanceKm, observed, raw, fields }))
  return contributors.length ? { method: 'IDW²', stations: contributors, ...estimate } : null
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
  const partial = q.get('fast') === '1'
  const pointData = partial || lat == null ? null : nws(lat,lon)
  const { reports, source } = await getReports(candidates)
  const [report = {}] = reports
  const catalog = stations.get(report.icaoId || station)
  const stationLat = report.lat ?? catalog?.lat ?? null
  const stationLon = report.lon ?? catalog?.lon ?? null
  if (lat == null) {
    if (stationLat == null || stationLon == null) return send(res, 404, { error: 'Station unknown or offline' })
    lat = stationLat
    lon = stationLon
  }
  // Never let an empty early result replace the previous observation or
  // imply an all-clear while the independent point feeds are still loading.
  const data = partial ? {
    office: null, location: null, timeZone: null, hourly: [], alerts: [],
    errors: { alerts: 'Alerts pending', forecast: 'Forecast pending' }
  } : await (pointData || nws(lat,lon))
  const measured = observation(report)
  if (partial && (!source || measured.stale)) return send(res, 503, { error: 'No early observation available' })
  if (!source) data.errors.metar = candidates.length ? 'No recent observation available' : 'No station within 150 km'
  return send(res, 200, {
    ...data, ...measured, demo: false, fetchedAt: new Date().toISOString(), source, partial,
    estimate: station ? null : estimateAtPoint(lat,lon,reports),
    lat, lon, station: report.icaoId || station || null,
    site: catalog?.site || report.name || null, stationLat, stationLon, stationCountry: catalog?.country || null,
    elevationM: report.elev ?? catalog?.elev ?? null,
    distanceKm: stationLat == null || stationLon == null ? null : distance(lat,lon,{lat:stationLat,lon:stationLon})
  })
}
