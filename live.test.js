import test from 'node:test'
import assert from 'node:assert/strict'
import {displayWeather,weatherFeed,foregroundGPS,movedKm} from './public/live.js'
import {getWeather} from './public/weather.js'
import {locationCountdown} from './public/location.js'

const point={lat:32,lon:-94}
const tick=()=>new Promise(r=>setImmediate(r))
function harness(){
  let now=0
  const jobs=[],received=[],errors=[]
  const feed=weatherFeed({
    now:()=>now,
    fetchWeather:args=>new Promise((resolve,reject)=>jobs.push({args,resolve,reject})),
    receive:(data,point,auto)=>received.push({data,point,auto}),
    error:(message,failed)=>errors.push({message,failed}),busy(){}
  })
  return {jobs,received,errors,feed,advance:n=>{now+=n}}
}
const early={source:'AWC',partial:true}
const full={source:'AWC',partial:false}

test('live startup renders the early observation then the full response, polling only the full feed',async()=>{
  const {feed,jobs,received}=harness()
  const first=feed.load(point)
  assert.equal(jobs[0].args.fast,true)
  jobs[0].resolve(early);await tick()
  assert.equal(received[0].data,early)
  feed.refresh()
  assert.equal(jobs.length,2)
  jobs[1].resolve(full);await first
  assert.equal(received[1].data,full)
  const refresh=feed.refresh()
  assert.equal(jobs.length,3)
  assert.equal(jobs[2].args.fast,undefined)
  jobs[2].resolve(full);await refresh
  assert.equal(received[2].auto,true)
})

test('late observations cannot downgrade a complete result or overwrite a new airport',async()=>{
  const {feed,jobs,received}=harness()
  const a=feed.load(point)
  const b=feed.load({station:'KDWH'})
  assert.equal(jobs[1].args.signal.aborted,true)
  jobs[3].resolve(full);await b
  jobs[0].resolve(early);jobs[1].resolve(full);jobs[2].resolve(early)
  await a;await tick()
  assert.deepEqual(received,[{data:full,point:{station:'KDWH'},auto:false}])
})

test('a lost connection retries GPS, a stopped feed does not send the old coordinates',async()=>{
  const {feed,jobs,received,errors}=harness()
  const a=feed.load(point)
  jobs[0].reject(Error('offline'));jobs[1].reject(Error('offline'));await a
  assert.equal(errors.length,1)
  const b=feed.refresh()
  jobs[3].resolve(full);await b
  assert.equal(received[0].point,point)
  feed.cancel();feed.refresh()
  assert.equal(jobs.length,4)
})

test('suppress GPS jitter and replace an in-flight resume check after significant travel',async()=>{
  const {feed,jobs,received,advance}=harness()
  const a=feed.load(point)
  jobs[1].resolve(full);await a
  const move=(latitude,accuracy=20)=>feed.position({coords:{latitude,longitude:-94,accuracy}})
  move(32.02)
  advance(16000)
  move(32.0005);move(34,10000)
  assert.equal(jobs.length,2)
  const b=move(32.025)
  assert.equal(jobs[3].args.lat,32.025)
  jobs[3].resolve(full);await b
  feed.resume()
  const c=feed.refresh()
  const d=move(29.5)
  assert.equal(jobs[4].args.signal.aborted,true)
  jobs[4].resolve(full);jobs[6].resolve(full)
  await Promise.all([c,d])
  assert.equal(received.length,3)
  assert.equal(received.at(-1).point.lat,29.5)
  assert.ok(movedKm({lat:0,lon:179.999},{lat:0,lon:-179.999})<.3)
})

test('one visible GPS watch at a time, stale callbacks cannot follow a manual station',()=>{
  const positions=[],cleared=[],listeners=[]
  let denied=0
  const gps=foregroundGPS({
    watchPosition(success,failure){listeners.push({success,failure});return listeners.length-1},
    clearWatch(id){cleared.push(id)}
  },p=>positions.push(p),()=>denied++)
  gps.start();gps.start()
  listeners[0].success('first')
  gps.stop()
  listeners[0].success('late')
  gps.start()
  listeners[1].failure({code:1})
  listeners[1].success('denied')
  assert.deepEqual(positions,['first'])
  assert.deepEqual(cleared,[0,1])
  assert.equal(denied,1)
})

test('the HUD uses only supported estimates and preserves the entire station report',()=>{
  const raw={station:'KGLS',windKt:9,windDir:90,tempC:24,dewpointC:15,gustKt:20,clouds:[{cover:'BKN',baseFt:2200},{cover:'OVC',baseFt:5000}]}
  assert.equal(displayWeather(raw),raw)
  const report={...raw,estimate:{tempC:23,windKt:0,windDir:null,baseFt:2100}}
  const d=displayWeather(report)
  assert.equal(d.windKt,0);assert.equal(d.windDir,null);assert.equal(d.gustKt,null)
  assert.equal(d.tempC,23);assert.equal(d.dewpointC,15)
  assert.equal(d.clouds[0].estimated,true)
  assert.equal(d.clouds[1],raw.clouds[1])
  assert.equal(d.report,report);assert.equal(d.report.gustKt,20)
  assert.equal(raw.clouds[0].baseFt,2200)
  assert.deepEqual(displayWeather({...report,clouds:[]}).clouds,[])
})

test('granted permission skips the countdown, late permission checks respect cancellation',async()=>{
  let count=0
  const make=()=>locationCountdown({visible:()=>true,display:()=>{},locate:()=>count++})
  const granted={query:async()=>({state:'granted'})}
  const a=make()
  const pending=a.resumeGranted(granted)
  a.cancel();await pending
  await make().resumeGranted({query:async()=>({state:'prompt'})})
  assert.equal(count,0)
  const b=make()
  await b.resumeGranted(granted);b.sync()
  assert.equal(count,1)
})

test('weather queries round coordinates, bypass browser caching and request fast data explicitly',async t=>{
  const urls=[]
  t.mock.method(globalThis,'fetch',async (path,opts)=>{
    urls.push(path)
    assert.equal(opts.cache,'no-store')
    return {ok:true,json:async()=>full}
  })
  await getWeather({lat:31.123456,lon:-93.123456,fast:true})
  await getWeather({station:'kdwh'})
  assert.deepEqual(urls,['/api/weather?fast=1&lat=31.1235&lon=-93.1235','/api/weather?station=KDWH'])
})
