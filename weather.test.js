import test from 'node:test'
import assert from 'node:assert/strict'
import { cloudLayers, decodeWeather, demoWeather, observation } from './public/weather.js'
import { handleWeather, nearby, selectReport } from './weather.js'

async function request(path) {
  const res = {
    writeHead(status) { this.status = status },
    end(json) { this.data = JSON.parse(json) }
  }
  await handleWeather({ method: 'GET' }, res, new URL(path, 'http://localhost'))
  return res
}

test('cloud genus is reported only for the matching encoded layer', () => {
  const clouds = cloudLayers({
    rawOb: 'KSHV 112300Z SCT025TCU BKN045CB BKN230 15/09 A3000 RMK TCU NE',
    clouds: [{cover:'SCT',base:2500}, {cover:'BKN',base:4500}, {cover:'BKN',base:23000}]
  })
  assert.deepEqual(clouds.map(c => c.type), ['TCU','CB',null])
  assert.deepEqual(clouds.map(c => c.inferred), [false,false,true])
  assert.deepEqual(clouds.map(c => c.symbol), ['◑','◕','◕'])
  assert.equal(clouds[2].name, 'High cloud')
  assert.equal(cloudLayers({rawOb:'BKN025 TEMPO BKN025CB RMK TCU SE'})[0].type, null)
  assert.equal(demoWeather.clouds[1].baseFt, 4200)
  assert.equal(demoWeather.demo, true)
})

test('obscured, clear, missing and variable conditions are distinguished', () => {
  const [obscured] = cloudLayers({ rawOb: 'VV002' })
  assert.equal(obscured.baseFt, null)
  assert.equal(obscured.visibilityFt, 200)
  assert.equal(cloudLayers({rawOb:'VV///'})[0].visibilityFt, null)
  assert.equal(observation({rawOb:'CLR'}).clouds.length, 0)
  assert.equal(observation({rawOb:'CAVOK'}).skyCondition, 'Ceiling and visibility OK')
  assert.equal(observation({rawOb:'VRB04KT',wdir:0}).windDir, null)
  assert.equal(observation({wdir:0,wspd:0}).windKt, 0)
  assert.equal(observation({wdir:null,wspd:null}).windKt, null)
  assert.equal(observation({visib:'10+'}).visibilityPlus, true)
  assert.equal(decodeWeather('-FZRA BR'), 'Light freezing rain · Mist')
  assert.equal(decodeWeather('+TSRA'), 'Thunderstorm with heavy rain')
  assert.equal(decodeWeather('VCTS'), 'Thunderstorm nearby')
})

test('nearest recent report wins, with stale and missing station fallback', () => {
  const now = Date.now()
  const obs = (icaoId, minutes) => ({ icaoId, obsTime: now / 1000 - minutes * 60 })
  const ids = ['KSHV','KDTN','KBAD']
  assert.equal(nearby(32.4473,-93.8244)[0].icaoId, 'KSHV')
  const reports = [obs('KBAD',5),obs('KDTN',30),obs('KSHV',95),obs('KDTN',20)]
  assert.equal(selectReport(ids, reports, now), reports[3])
  assert.equal(selectReport(ids, reports.slice(0,1), now), reports[0])
  assert.equal(selectReport(ids, [obs('KSHV',181)], now), undefined)
  assert.equal(selectReport(ids, [obs('KSHV',85), obs('KDTN',10)], now).icaoId, 'KDTN')
  assert.equal(selectReport(ids, [obs('KSHV',50), obs('KDTN',10)], now).icaoId, 'KSHV')
})

test('validation rejects invalid coordinates, station codes and provider URL injection', async t => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('No upstream expected'))
  for (const q of ['?lat=91&lon=0','?lat=0','?lat=x&lon=123','?station=KSHV%26other=1','?station=','']) {
    assert.equal((await request('/api/weather' + q)).status, 400)
  }
  assert.equal((await request('/api/metar?stationId=KSHV,KDFW')).status, 400)
  assert.equal((await request('/api/unknown')).status, 404)
  assert.equal(fetch.mock.callCount(), 0)
})

test('point alerts, forecast sky intervals, nearest METAR and request coalescing', async t => {
  const now = Date.now()
  const iso = h => new Date(now + 3600000 * h).toISOString()
  const feature = (event, severity, expires = iso(1), geometry = null) => ({
    geometry, properties: {event, severity, status:'Actual', expires, instruction:'Test only'}
  })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    assert.ok(options.headers['User-Agent'])
    if (url.includes('aviationweather.gov/')) return Response.json([{
      icaoId:'KDTN', obsTime:Math.floor(now/1000), temp:17, wdir:360, wspd:10, wxString:'BR'
    }])
    if (url.includes('/points/')) return Response.json({properties:{
      gridId:'SHV',gridX:45,gridY:77,timeZone:'America/Chicago',
      relativeLocation:{properties:{city:'Shreveport',state:'LA'}}
    }})
    if (url.includes('/alerts/active')) return Response.json({ features:[
      feature('Advisory','Minor'), feature('Expired','Extreme',iso(-1)),
      feature('Warning','Severe',iso(1),{type:'Polygon',coordinates:[]})
    ]})
    if (url.endsWith('/forecast/hourly')) return Response.json({properties:{
      periods:[0,1,2].map(i => ({startTime:iso(i),endTime:iso(i+1),
        temperature:68,temperatureUnit:'F',probabilityOfPrecipitation:{value:0}}))
    }})
    if (url.endsWith('/gridpoints/SHV/45,77')) return Response.json({properties:{
      skyCover:{values:[{validTime:iso(0)+'/PT2H',value:0},{validTime:iso(2)+'/P1D',value:85}]}
    }})
    throw new Error('Unexpected upstream')
  })
  const url = '/api/weather?lat=32.4473&lon=-93.8244'
  const [{data:w}] = await Promise.all([request(url),request(url)])
  assert.equal(calls.length, 5)
  assert.ok(calls.some(u => u.endsWith('point=32.4473,-93.8244')))
  assert.equal(w.station, 'KDTN')
  assert.ok(w.distanceKm > 1)
  assert.equal(w.weather, 'Mist')
  assert.deepEqual(w.errors, {})
  assert.equal(w.location, 'Shreveport, LA')
  assert.equal(w.hourly[0].tempC, 20)
  assert.equal(w.hourly[0].precipPct, 0)
  assert.deepEqual(w.hourly.map(h=>h.skyPct), [0,0,85])
  assert.deepEqual(w.alerts.map(a=>a.event), ['Warning','Advisory'])
  assert.equal(w.alerts[0].geometry.type, 'Polygon')
  assert.equal(w.alerts[1].geometry, null)
})

test('AWC 204 and NWS warning outage preserve station fallback and never imply all clear', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.startsWith('https://aviationweather.gov/')) return new Response(null,{status:204})
    if (url.endsWith('/stations/KIAH/observations/latest')) return Response.json({properties:{
      timestamp:new Date().toISOString(), windSpeed:{value:18.52,unitCode:'wmoUnit:km_h-1'},
      cloudLayers:[{amount:'BKN',base:{value:304.8}}]
    }})
    return new Response(null,{status:503})
  })
  const {data:w} = await request('/api/weather?station=kiah')
  assert.equal(w.station,'KIAH')
  assert.equal(w.source,'NWS')
  assert.equal(w.windKt,10)
  assert.equal(w.clouds[0].baseFt,1000)
  assert.equal(w.errors.metar,undefined)
  assert.ok(w.errors.alerts)
  assert.ok(w.errors.forecast)
  assert.deepEqual((await request('/api/metar?stationId=KIAH')).data, [])
})

test('total outage never substitutes sample data for live readings', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Offline') })
  const {data:w} = await request('/api/weather?station=KDFW')
  assert.equal(w.demo,false)
  assert.deepEqual(Object.keys(w.errors).sort(), ['alerts','forecast','metar'])
  assert.equal(w.tempC,null)
  assert.equal(w.observed,null)
})

test('early GPS response shares one METAR lookup and keeps the estimate separate from the station', async t => {
  const now = Math.floor(Date.now() / 1000)
  const raw = 'KSEP 021200Z 35010KT BKN020'
  const pending = Promise.withResolvers()
  let awc = 0
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('aviationweather.gov/')) {
      awc++
      return Response.json([
        { icaoId:'KMNZ', obsTime:now, temp:24, dewp:14, wdir:10, wspd:10, rawOb:'KMNZ OVC024' },
        { icaoId:'KSEP', obsTime:now, temp:18, dewp:8, wdir:350, wspd:10, rawOb:raw, fltCat:'MVFR' },
        { icaoId:'KSEP', obsTime:now-60, temp:41 },
        { icaoId:'KGDJ', obsTime:now-91*60, temp:40, rawOb:'KGDJ CLR' },
        { icaoId:'KMKN', obsTime:now, temp:50, rawOb:'KMKN NIL' }
      ])
    }
    await pending.promise
    return new Response(null, {status:503})
  })
  const url = '/api/weather?lat=32&lon=-98'
  const full = request(url)
  const {data:w} = await request(url + '&fast=1')
  pending.resolve()
  assert.equal(w.partial,true)
  assert.match(w.errors.alerts, /pending/)
  assert.equal(w.lat,32)
  assert.equal(w.lon,-98)
  assert.equal(w.raw,raw)
  assert.equal(w.station,'KSEP')
  assert.equal(w.tempC,18)
  assert.equal(w.clouds[0].baseFt,2000)
  assert.equal(w.flightCategory,'MVFR')
  const e = w.estimate
  assert.equal(e.method,'IDW²')
  assert.deepEqual(e.stations.map(s => s.station),['KSEP','KMNZ'])
  assert.equal(e.stations[0].raw,raw)
  assert.equal(e.stations[0].distanceKm,w.distanceKm)
  assert.equal(e.stations[0].observed,w.observed)
  assert.deepEqual(e.stations[1].fields,['tempC','dewpointC','windKt','windDir','baseFt'])
  assert.equal(e.tempC,20.1)
  assert.equal(e.dewpointC,10.1)
  assert.equal(e.windDir,357)
  assert.equal(e.windKt,10)
  assert.equal(e.baseFt,2100)
  assert.equal(e.flightCategory,undefined)
  const {data:final} = await full
  assert.equal(awc,1)
  assert.equal(final.partial,false)
  assert.ok(final.errors.alerts)
  assert.deepEqual(final.estimate,e)
  const explicit = await request(url + '&station=KSEP&fast=1')
  assert.equal(explicit.data.estimate,null)
  assert.equal(explicit.data.station,'KSEP')
})

test('GPS movement reuses measurements for at most 60s but recomputes distances on each request', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async () => Response.json([
    { icaoId:'KCVN', obsTime:now/1000, temp:11, wspd:10, wdir:'VRB', rawOb:'KCVN BKN015' },
    { icaoId:'KCVS', obsTime:now/1000, temp:3, wspd:20, wdir:30, rawOb:'KCVS CLR' }
  ]))
  const url = '/api/weather?fast=1&lon=-102.77&lat='
  const {data:first} = await request(url + '34.45')
  assert.ok(first.estimate.tempC > 3 && first.estimate.tempC < 11)
  assert.equal(first.estimate.windKt,undefined)
  assert.equal(first.estimate.baseFt,undefined)
  now += 59000
  const {data:second} = await request(url + '34.4501')
  assert.notEqual(first.distanceKm,second.distanceKm)
  assert.equal(fetch.mock.callCount(),1)
  now += 1001
  const {data:third} = await request(url + '34.45')
  assert.notEqual(first.observed,third.observed)
  assert.equal(fetch.mock.callCount(),2)
})

test('no estimate for nearby, duplicate, stale, isolated or non-independent readings', async t => {
  const now = Date.now()/1000
  const obs = (icaoId, other) => ({icaoId, obsTime:now, temp:20, ...other})
  const sets = [
    [obs('KSEP'),obs('KGDJ')],
    [obs('KPEQ'),obs('KPEQ',{temp:42}),obs('KCNM',{obsTime:now-7200}),obs('KVHN')],
    [obs('KJCT'),obs('KERV',{lat:nearby(30.1,-99.6)[0].lat,lon:nearby(30.1,-99.6)[0].lon})]
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(sets.shift()))
  for (const [lat,lon] of [[32.1,-98],[31.7,-104],[30.1,-99.6]]) {
    const {data:w} = await request('/api/weather?fast=1&lat=' + lat + '&lon=' + lon)
    assert.equal(w.tempC,20)
    assert.equal(w.estimate,null)
  }
})

test('base estimates are withheld across terrain, mismatched layers, time offsets and convective reports', async t => {
  let now = Date.now()
  t.mock.method(Date,'now',() => now)
  let second
  t.mock.method(globalThis, 'fetch', async () => Response.json([
    { icaoId:'KBBD', obsTime:now/1000, temp:12, rawOb:'KBBD BKN020 OVC021' },
    { icaoId:'K81R', obsTime:now/1000, temp:15, rawOb:'K81R OVC020', elev:554, ...second }
  ]))
  for (second of [
    {elev:381}, {rawOb:'VV002'}, {rawOb:'BKN055'}, {rawOb:'FEW020 BKN045'},
    {rawOb:'BKN020CB'}, {rawOb:'BKN///'}, {obsTime:now/1000-45*60},
    {rawOb:'OVC025'}, {rawOb:'VCTS BKN020'}, {wxString:'TSRA'}
  ]) {
    const {data:w} = await request('/api/weather?fast=1&lat=31&lon=-99')
    assert.ok(w.estimate.tempC > 12)
    assert.equal(w.estimate.baseFt,undefined)
    now += 61000
  }
})

test('NWS fallback handles a remote site outage without duplicating failures or fabricating a wind direction', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url)
    if (/\/stations\/(KDYS|KABI)\//.test(url)) return Response.json({properties:{
      timestamp:new Date().toISOString(), windSpeed:{value:0,unitCode:'wmoUnit:kt'}
    }})
    throw new Error('offline')
  })
  const url = '/api/weather?lat=33&lon=-100'
  const {data:early} = await request(url + '&fast=1')
  assert.equal(calls.length,4)
  assert.equal(early.source,'NWS')
  assert.equal(early.estimate.windKt,0)
  assert.equal(early.estimate.windDir,null)
  const {data:full} = await request(url)
  assert.equal(calls.length,6)
  assert.equal(new Set(calls).size,6)
  assert.deepEqual(full.estimate,early.estimate)
  assert.ok(full.errors.alerts)
  const empty = await request('/api/weather?station=KBOS&fast=1')
  assert.equal(empty.status,503)
  assert.ok(empty.data.error)
})

test('a stale fallback is available on the full response only', async t => {
  const late = {icaoId:'KSEA', obsTime:Date.now()/1000-95*60, temp:9}
  t.mock.method(globalThis, 'fetch', async url =>
    url.includes('aviationweather.gov/') ? Response.json([late]) : new Response(null,{status:503}))
  const url = '/api/weather?station=KSEA'
  assert.equal((await request(url + '&fast=1')).status,503)
  const {data:w} = await request(url)
  assert.equal(w.stale,true)
  assert.equal(w.tempC,9)
  assert.equal(w.estimate,null)
})
