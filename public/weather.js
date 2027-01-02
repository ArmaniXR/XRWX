// Shared by the weather endpoint and the offline example. Heights are feet AGL
// at the reporting airport. A METAR seldom identifies a specific cloud genus.
const symbols = { FEW: '◔', SCT: '◑', BKN: '◕', OVC: '●', VV: '⊗' }
const names = { CB: 'Cumulonimbus', TCU: 'Towering cumulus' }
const sky = {
  SKC: 'Clear sky', CLR: 'Clear below 12,000 ft', NSC: 'No significant cloud',
  NCD: 'No cloud detected', CAVOK: 'Ceiling and visibility OK',
  FEW: 'Few clouds', SCT: 'Scattered clouds', BKN: 'Broken clouds',
  OVC: 'Overcast', VV: 'Obscured sky', OVX: 'Obscured sky'
}
const num = x => (x == null || x === '' || !Number.isFinite(+x)) ? null : +x

export function cloudLayers(report) {
  // Stop before trends / remarks. E.g. "RMK TCU NE" doesn't identify a layer.
  const body = (report.rawOb || '').split(/\b(?:RMK|TEMPO|BECMG|NOSIG)\b/)[0]
  const raw = [...body.matchAll(/\b(FEW|SCT|BKN|OVC|VV)(\d{3}|\/{3})(CB|TCU)?(?=\s|=|\/|$)/g)]
    .map(([,cover,h,type]) => ({ cover, base: h === '///' ? null : +h * 100, type }))
  const layers = report.clouds?.length ? report.clouds : raw
  return layers.flatMap(layer => {
    const cover = layer.cover === 'OVX' ? 'VV' : layer.cover
    if (!Object.hasOwn(symbols, cover)) return []
    const height = num(layer.base)
    if (cover === 'VV') {
      return [{ cover, symbol: symbols.VV, type: null, name: 'Vertical visibility',
        baseFt: null, visibilityFt: height ?? num(report.vertVis), inferred: false }]
    }
    const code = layer.type || raw.find(c => c.cover === cover && c.base === height)?.type
    const type = Object.hasOwn(names, code) ? code : null
    const name = names[type] ?? (height == null ? 'Unspecified cloud' :
      height < 6500 ? 'Low cloud' : height < 20000 ? 'Mid-level cloud' : 'High cloud')
    return [{ cover, symbol: symbols[cover], baseFt: height, type, name, inferred: !type && height != null }]
  }).sort((a,b) => (a.baseFt ?? Infinity) - (b.baseFt ?? Infinity))
}

const phenomena = {
  MI: 'shallow', PR: 'partial', BC: 'patchy', DR: 'low drifting', BL: 'blowing',
  SH: 'showers', TS: 'thunderstorm', FZ: 'freezing', DZ: 'drizzle', RA: 'rain',
  SN: 'snow', SG: 'snow grains', IC: 'ice crystals', PL: 'ice pellets', GR: 'hail',
  GS: 'small hail or snow pellets', UP: 'unknown precipitation', BR: 'mist', FG: 'fog',
  FU: 'smoke', VA: 'volcanic ash', DU: 'dust', SA: 'sand', HZ: 'haze', PY: 'spray',
  PO: 'dust whirls', SQ: 'squalls', FC: 'funnel cloud', SS: 'sandstorm', DS: 'duststorm'
}
export function decodeWeather(text) {
  return (text || '').trim().split(/\s+/).filter(Boolean).map(group => {
    if (group === '+FC') return 'Tornado or waterspout'
    const [,prefix,code] = group.match(/^([+-]|VC)?(.*)$/)
    const tokens = code.match(/.{1,2}/g) || []
    if (!tokens.length || tokens.some(token => !Object.hasOwn(phenomena, token))) return group
    const descriptor = tokens[0] === 'TS' || tokens[0] === 'SH' ? tokens.shift() : null
    let label = tokens.map(token => phenomena[token]).join(' ')
    if (descriptor === 'SH') label = label ? label + ' showers' : 'showers'
    if (prefix === '+') label = 'heavy ' + label
    if (prefix === '-') label = 'light ' + label
    if (descriptor === 'TS') label = label ? 'thunderstorm with ' + label : 'thunderstorm'
    if (prefix === 'VC') label += ' nearby'
    return label[0].toUpperCase() + label.slice(1)
  }).join(' · ')
}

export function observationTime(report) {
  const t = report.obsTime ?? report.reportTime
  return num(t) == null ? Date.parse(t) : +t * 1000
}

export function observation(report = {}) {
  const raw = report.rawOb || ''
  const clouds = cloudLayers(report)
  const cover = report.cover || clouds.at(-1)?.cover || raw.match(/\b(CLR|SKC|NSC|NCD|CAVOK)\b/)?.[0]
  const observed = observationTime(report)
  const windVariable = report.wdir === 'VRB' || /\bVRB\d/.test(raw)
  const visibility = String(report.visib ?? '')
  const skyCondition = sky[cover] || 'Sky condition unknown'
  return {
    raw, observed: Number.isFinite(observed) ? new Date(observed).toISOString() : null,
    stale: Number.isFinite(observed) && Date.now() - observed > 90 * 60000,
    flightCategory: report.fltCat || null, clouds, skyCondition,
    weather: report.description || decodeWeather(report.wxString) || skyCondition,
    tempC: num(report.temp), dewpointC: num(report.dewp),
    visibilityMi: num(visibility.replace(/\+$/, '')), visibilityPlus: visibility.endsWith('+'),
    altimeterHpa: num(report.altim), windVariable,
    windDir: windVariable ? null : num(report.wdir), windKt: num(report.wspd), gustKt: num(report.wgst)
  }
}

export async function getWeather({ lat, lon, station, signal, fast = false }) {
  const params = new URLSearchParams()
  if (fast) params.set('fast','1')
  if (station) params.set('station', station.trim().toUpperCase())
  if (lat != null && lon != null) {
    params.set('lat', Number(lat).toFixed(4))
    params.set('lon', Number(lon).toFixed(4))
  }
  const res = await fetch('/api/weather?' + params, {
    signal: signal ?? AbortSignal.timeout(15000), cache: 'no-store'
  })
  const result = await res.json()
  if (!res.ok) throw new Error(result.error || 'Weather service unavailable')
  return result
}

// Fixed illustrative data. Never used as a substitute for a failed request.
export const demoWeather = {
  ...observation({
    rawOb: 'METAR KSHV 171753Z 18012G19KT 10SM SCT024 BKN042 BKN180 26/18 A2992',
    reportTime: '2024-05-17T17:53:00Z', fltCat: 'VFR',
    temp: 26, dewp: 18, wdir: 180, wspd: 12, wgst: 19, visib: '10+', altim: 1013.2
  }),
  demo: true, source: 'Sample', stale: false, fetchedAt: null,
  lat: 32.4473, lon: -93.8244, station: 'KSHV', site: 'Shreveport Regional Airport',
  stationLat: 32.4473, stationLon: -93.8244, stationCountry: 'US', elevationM: 70, distanceKm: 0,
  office: 'SHV', location: 'Shreveport, LA', timeZone: 'America/Chicago',
  alerts: [], errors: {},
  hourly: [72, 68, 66, 59, 52, 43, 38, 45, 53, 61, 62, 65].map((skyPct, i) => ({
    time: new Date(Date.UTC(2024, 4, 17, 18 + i)).toISOString(),
    tempC: [26,27,28,28,28,27,26,24,23,22,21,20][i], skyPct,
    precipPct: [20,20,20,15,10,10,5,5,5,10,10,10][i],
    wind: i < 6 ? '14 mph S' : '9 mph S', summary: skyPct > 60 ? 'Mostly cloudy' : 'Partly cloudy'
  }))
}
