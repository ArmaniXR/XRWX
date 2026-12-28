// WPC Coded Surface Frontal Positions (CODSUS). ASUS02 uses tenths of a
// degree, ASUS01 uses whole degrees. Both describe an analysis, not a forecast.
// https://www.wpc.ncep.noaa.gov/html/read_coded_bull_hrtxt.html
const sources = [
  'https://www.wpc.ncep.noaa.gov/discussions/codsus_hr',
  'https://tgftp.nws.noaa.gov/data/raw/as/asus02.kwbc.codsus.txt',
  'https://forecast.weather.gov/product.php?site=NWS&issuedby=SUS&product=COD&format=TXT&version=1&glossary=0'
]
const codes = {
  COLD: 'cold', WARM: 'warm', OCFNT: 'occluded', STNRY: 'stationary',
  // WPC also uses TROF for some drylines, squall lines and outflow boundaries.
  TROF: 'trough', DRYLINE: 'dryline', DRY: 'dryline'
}
const minute = 60_000, maxAge = 360 * minute, maxBytes = 128 * 1024

function analysisTime(stamp, now) {
  // VALID MMDDHHZ omits the year. A December cycle can arrive in January.
  const year = new Date(now).getUTCFullYear()
  const [month, day, hour] = stamp.match(/../g).map(Number)
  for (const y of [year, year - 1]) {
    const date = new Date(Date.UTC(y, month - 1, day, hour))
    const age = now - date.getTime()
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day &&
        date.getUTCHours() === hour && hour % 3 === 0 && age >= 0 && age < maxAge)
      return date.toISOString()
  }
  throw new Error('Analysis expired or invalid')
}

function position(token, highResolution) {
  if (!(highResolution ? /^\d{7}$/ : /^\d{4,5}$/).test(token)) return null
  const cut = highResolution ? 3 : 2
  const divisor = highResolution ? 10 : 1
  const lat = +token.slice(0, cut) / divisor
  const lon = -token.slice(cut) / divisor
  return lat <= 90 && lon >= -180 ? [lon, lat] : null
}

export function parseFronts(input, now = Date.now()) {
  if (!input || input.length > maxBytes) throw new Error('Invalid surface bulletin')
  const data = (input.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i)?.[1] ?? input)
    .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').toUpperCase()
  const stamp = /\bVALID\s+(\d{6})Z\b/.exec(data)
  if (!stamp || /\b(?:CODSRP|FORECAST|PROG)\b/.test(data.slice(0,stamp.index)))
    throw new Error('Missing analysis time')
  const valid = analysisTime(stamp[1], now)
  const year = data.slice(0,stamp.index).match(/\b[A-Z]{3}\s+\d{1,2}\s+(20\d\d)\b/)?.[1]
  // The printed local date can be December 31 for the Jan 1 00 UTC cycle.
  if (year && ![valid.slice(0,4),new Date(Date.parse(valid)-8*60*minute).toISOString().slice(0,4)].includes(year))
    throw new Error('Bulletin year mismatch')

  const content = data.slice(stamp.index + stamp[0].length).split(/\$\$|\bNNNN\b|\x03/)[0]
  const highResolution = /\b\d{7}\b/.test(content)
  const fronts = [], centers = []
  // Features wrap onto continuation lines and occasionally share a line.
  // Stop at each new keyword, including unknown ones, to avoid false joins.
  const tokens = content.trim().split(/\s+/)
  for (let i = 0; i < tokens.length;) {
    const code = tokens[i++]
    if (code === 'HIGHS' || code === 'LOWS') {
      while (/^\d{3,4}$/.test(tokens[i]) && /^\d+$/.test(tokens[i+1])) {
        const pressure = +tokens[i++]
        const point = position(tokens[i++], highResolution)
        if (point && pressure >= 800 && pressure <= 1100)
          centers.push({type:code === 'HIGHS' ? 'high' : 'low', pressure, lon:point[0], lat:point[1]})
      }
      continue
    }
    if (!Object.hasOwn(codes,code)) continue
    if (['WK','MDT','STG'].includes(tokens[i])) i++
    let points = []
    while (/^\d+$/.test(tokens[i])) {
      const p = position(tokens[i++], highResolution)
      if (!p) {
        if (points.length >= 2) fronts.push({type:codes[code],points})
        points = []
        continue
      }
      const prev = points.at(-1)
      if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) points.push(p)
    }
    if (points.length >= 2) fronts.push({type:codes[code],points})
  }
  if (!fronts.length || !centers.length) throw new Error('Incomplete surface analysis')
  return {valid, source:'NOAA WPC', resolutionDeg:highResolution ? 0.1 : 1, fronts, centers}
}

async function download(url) {
  const res = await fetch(url, {
    headers: {'User-Agent': process.env.WEATHER_USER_AGENT || 'XRWX/2 (https://github.com/ArmaniXR/XRWX)'},
    signal: AbortSignal.timeout(3800)
  })
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > maxBytes) {
    await res.body?.cancel()
    throw new Error('Invalid WPC response')
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of res.body) {
    bytes += chunk.length
    if (bytes > maxBytes) throw new Error('Oversized bulletin')
    chunks.push(chunk)
  }
  return parseFronts(Buffer.concat(chunks).toString('utf8'))
}

async function fetchAnalysis() {
  for (const url of sources) {
    try { return await download(url) }
    catch { /* Missing, stale and malformed products all trigger a fallback. */ }
  }
  return null
}

// All observers use the same analysis. Share a single in-flight lookup and
// retry failures slowly. Never keep a cached bulletin past its age limit.
let cache, pending
async function current() {
  if (cache?.until > Date.now()) return cache.data
  if (!pending) pending = fetchAnalysis().then(data => {
    const until = data ? Math.min(Date.now()+10*minute, Date.parse(data.valid)+maxAge) : Date.now()+minute
    cache = {data, until}
    return data
  }).finally(() => { pending = null })
  return pending
}

export async function handleFronts(req, res, url) {
  const send = (status, value) => {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(value))
  }
  if (url.pathname !== '/api/fronts') return send(404,{error:'Unknown surface analysis endpoint'})
  if (!['GET','HEAD'].includes(req.method)) return send(405,{error:'GET required'})
  const result = await current()
  return result ? send(200,result) : send(503,{error:'No recent WPC surface analysis available'})
}
