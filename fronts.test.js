import test from 'node:test'
import assert from 'node:assert/strict'
import {handleFronts,parseFronts} from './fronts.js'

const at = Date.parse('2026-12-28T10:40:00Z')
const fixture = `ASUS02 KWBC 280900
CODSUS
CODED SURFACE FRONTAL POSITIONS
440 AM EST MON DEC 28 2026
VALID 122809Z
HIGHS 1023 3330921 1032
4391200
LOWS 998 3901050
COLD 3460959 3330962
3330962 3060966 WARM 3460959 3380925
OCFNT 3810963 3460959
STNRY 3060966 2910985
TROF 3041043 2671042
$$`

test('CODSUS preserves western longitude, wrapped rows and separate features',()=>{
  const a = parseFronts(fixture.replaceAll('\n','\r\r\n'),at)
  assert.equal(a.valid,'2026-12-28T09:00:00.000Z')
  assert.equal(a.resolutionDeg,0.1)
  assert.deepEqual(a.centers[1],{type:'high',pressure:1032,lon:-120,lat:43.9})
  assert.deepEqual(a.centers[2],{type:'low',pressure:998,lon:-105,lat:39})
  assert.deepEqual(a.fronts.map(f=>f.type),['cold','warm','occluded','stationary','trough'])
  assert.deepEqual(a.fronts[0].points,[[-95.9,34.6],[-96.2,33.3],[-96.6,30.6]])
})

test('standard-resolution NWS mirror handles whole degrees and intensity',()=>{
  const a = parseFronts(`<title>Forecasts</title><pre class="glossaryProduct">
    ASUS01 KWBC 281025
    VALID 122809Z
    HIGHS 1026 3456 LOWS 999 35104
    COLD WK 32103 3099 2997
    WARM MDT 3298 3289
    NNNN
    </pre>`, at)
  assert.equal(a.resolutionDeg,1)
  assert.deepEqual(a.fronts[0].points,[[-103,32],[-99,30],[-97,29]])
  assert.equal(a.centers[1].lon,-104)
})

test('invalid or missing points cannot connect unrelated sections',()=>{
  const a = parseFronts(fixture.replace('3330962 3060966','9999999 3060966 2950960 TEST 3550950 3640920'),at)
  assert.deepEqual(a.fronts[0].points,[[-95.9,34.6],[-96.2,33.3]])
  assert.deepEqual(a.fronts[1].points,[[-96.6,30.6],[-96,29.5]])
  assert.equal(a.fronts[2].type,'warm')
})

test('validity rejects old, future, forecast, missing and corrupt data, including year rollover',()=>{
  const jan = Date.parse('2027-01-01T01:10:00Z')
  assert.equal(parseFronts(fixture.replace('122809','123121'),jan).valid,'2026-12-31T21:00:00.000Z')
  assert.equal(parseFronts(fixture.replace('122809','010100'),jan).valid,'2027-01-01T00:00:00.000Z')
  for (const stamp of ['122803','122812','002809','122808','122832','123209'])
    assert.throws(()=>parseFronts(fixture.replace('122809',stamp),at))
  assert.throws(()=>parseFronts(fixture,Date.parse('2026-12-28T15:00:00Z')))
  assert.throws(()=>parseFronts(fixture.replace('2026','2025'),at))
  assert.throws(()=>parseFronts(fixture.replace('CODSUS','CODSRP'),at))
  assert.throws(()=>parseFronts('VALID 122809Z LOWS 1000 3321004',at))
  assert.throws(()=>parseFronts('503: unavailable',at))
})

async function request(method='GET',path='/api/fronts') {
  const res = {
    writeHead(status){this.status=status},
    end(bytes){this.data=bytes && JSON.parse(bytes)}
  }
  await handleFronts({method},res,new URL(path,'https://localhost'))
  return res
}

test('one bounded shared cache, failover, expiry, and explicit unavailable response', async t=>{
  const seen=[]
  let now=at
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'fetch',async url=>{
    seen.push(url)
    if(seen.length===1)return new Response('bad gateway',{status:502})
    if(seen.length===2)return new Response('X'.repeat(131073))
    return new Response(fixture)
  })
  assert.equal((await request('POST')).status,405)
  assert.equal((await request('GET','/api/fronts/else')).status,404)
  assert.equal(seen.length,0)
  const [a,b]=await Promise.all([request(),request('GET','/api/fronts?lat=50')])
  assert.equal(a.status,200)
  assert.deepEqual(a.data,b.data)
  assert.equal((await request('HEAD')).data,undefined)
  assert.equal(seen.length,3)
  now=Date.parse('2026-12-28T14:59:55Z')
  assert.equal((await request()).status,200)
  assert.equal(seen.length,4)
  now+=6000
  assert.equal((await request()).status,503)
  assert.equal((await request()).status,503)
  assert.equal(seen.length,7)
})
