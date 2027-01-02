import test from 'node:test'
import assert from 'node:assert/strict'
import {horizonPlane,drawSky} from './public/instruments.js'
import {demoWeather} from './public/weather.js'
import {createBoundaries} from './public/boundaries.js'

const context=extra=>new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:()=>({width:90}),...extra},
  {get:(o,k)=>o[k]??(()=>{})})

test('north wraps across zero on the correct side of the camera',()=>{
  const p=horizonPlane(1000,600,{heading:350,pitch:0,roll:0,hfov:90})
  assert.ok(Math.abs(p.x(35)-500)<1e-6)
  assert.equal(p.x(160),null)
  assert.ok(p.x(0)>0&&p.x(330)<0)
  assert.equal(p.sky(22,300),0)
  const rolled=horizonPlane(1000,600,{heading:0,pitch:0,roll:90,hfov:90})
  assert.ok(rolled.sky(480,300)<0&&rolled.sky(520,300)>0)
})
test('both ends of every wind particle remain clear of the rolled horizon',()=>{
  const w=1024,h=768
  for(const roll of [-90,-33,0,18,90,180]){
    for(const pitch of [-90,-20,0,14,90]){
      const pose={roll,pitch,heading:275,hfov:90}
      const plane=horizonPlane(w,h,pose)
      let count=0
      const check=(x,y)=>{assert.ok(plane.sky(x,y)>15.99);count++}
      drawSky(context({moveTo:check,lineTo:check}),w,h,pose,{data:demoWeather,layers:{wind:true}},true)
      if(pitch===90)assert.ok(count>0)
      if(pitch===-90)assert.equal(count,0)
    }
  }
})
test('rose and front labels stay finite and respect heading, tilt and display size',()=>{
  for(const [w,h] of [[390,844],[812,375],[1700,900],[1024,1024]]){
    const texts=[]
    const c=context({fillText(t,x,y){assert.ok([x,y].every(Number.isFinite));texts.push(t)}})
    const state={data:demoWeather,selected:0,layers:{horizon:true,cloud:true,fronts:true},
      front:{points:[[-5,20],[5,20]],bearing:0,label:'Cold front',color:'#fff'}}
    const pose={pitch:14,heading:359,roll:0,hfov:360/Math.PI*Math.atan(w/(2*Math.max(w*.316,h*.66)))}
    drawSky(c,w,h,pose,state,w===1024)
    for(const word of ['N','Cold front'])assert.ok(texts.includes(word),word+' missing on '+w)
    assert.equal(texts.includes('2,400 ft'),w!==1024)
    assert.ok(!texts.includes('4,200 ft'))
    texts.length=0
    drawSky(c,w,h,{...pose,pitch:89},state,true)
    assert.ok(!texts.includes('N')&&!texts.includes('Cold front'))
  }
})
test('surface client switches point and units, and refuses a stale response',async t=>{
  const state={data:{lat:31,lon:-93},layers:{fronts:true}}
  const a={valid:new Date().toISOString(),fronts:[{type:'cold',points:[[-94,32],[-92,32]]}],centers:[]}
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>a}))
  const client=createBoundaries(state,{},()=>client.sync())
  await client.refresh()
  assert.match(client.summary(),/Cold front · ~69 mi 000° N/)
  state.metric=true;state.data.lat=33
  client.sync()
  assert.match(client.summary(),/111 km 180° S/)
  a.valid=new Date(Date.now()-6.1*3600000).toISOString()
  await client.refresh(true)
  assert.equal(state.front,null)
  assert.match(client.summary(),/unavailable/)
})
