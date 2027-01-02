import test from 'node:test'
import assert from 'node:assert/strict'
import {windVector,phonePose,bearing,groundRange,rangeLabel,wrap,drawSky} from './public/instruments.js'
import {demoWeather} from './public/weather.js'
import {server} from './server.js'
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' != '+y)
test('phone optical axis faces north, east, up and down',()=>{
  const p=(a,b,g=0,screen=0)=>phonePose({alpha:a,beta:b,gamma:g,absolute:true},screen)
  near(p(0,90).heading,0)
  near(p(270,90).heading,90)
  near(p(90,120).pitch,30)
  near(p(90,60).pitch,-30)
  near(p(0,0,90,-90).roll,0)
  near(p(0,0,-90,90).roll,0)
  near(p(0,180).pitch,90)
  near(phonePose({alpha:0,beta:90,gamma:0,webkitCompassHeading:215}).heading,215)
  assert.equal(phonePose({beta:null,gamma:0}),null)
  assert.equal(bearing(359.9),'N')
  near(wrap(-10),350)
})
test('southerly wind goes north and rotates correctly with yaw and tilt',()=>{
  const flow=(heading,pitch=0)=>windVector({heading,pitch,roll:0},180)
  near(flow(0).z,1)
  near(flow(90).x,-1)
  near(flow(270).x,1)
  near(flow(180).z,-1)
  near(flow(0,90).y,1)
})
test('horizontal distance has physical units and hides invalid rays',()=>{
  near(groundRange(5280,45),1609.344)
  assert.equal(rangeLabel(groundRange(5280,45),false),'1.00 mi')
  assert.equal(rangeLabel(groundRange(5280,45),true),'1.61 km')
  assert.equal(groundRange(null,20),null)
  assert.equal(groundRange(1000,0),null)
  near(groundRange(5000,90),0)
})
test('selected cloud base and wind overlay render with finite coordinates',()=>{
  for(const [w,h] of [[390,844],[812,375],[1440,900],[1024,1024]]){
    const texts=[]
    const c=new Proxy({clip:()=>{},fillText:t=>texts.push(t),createLinearGradient:()=>({addColorStop(){}})},{
      get:(o,k)=>o[k]||((...args)=>args.forEach(a=>assert.ok(Number.isFinite(a))))
    })
    drawSky(c,w,h,{heading:120,pitch:32,roll:0,hfov:72*Math.min(1,w/h)},
      {data:demoWeather,layers:{wind:true,cloud:true},selected:0},w===1024)
    assert.equal(texts.includes('2,400 ft'),w!==1024) // XR has its own stereo readout.
    assert.ok(!texts.includes('4,200 ft'))
  }
})
const app=server()
const call=(url,method='GET')=>new Promise(resolve=>{
  app.emit('request',{url,method},{setHeader(){},writeHead(status,headers){this.status=status;this.headers=headers},end(bytes){resolve({status:this.status,headers:this.headers,bytes})}})
})
test('entry point and every browser import are served with the expected MIME types',async()=>{
  const front=await call('/')
  assert.equal(front.status,200)
  const targets=new Set([...String(front.bytes).matchAll(/(?:href|src)="(\/[^"]+)"/g)].map(m=>m[1]))
  for(const path of targets){
    const r=await call(path)
    assert.equal(r.status,200,path)
    if(path.endsWith('.js')){
      assert.match(r.headers['Content-Type'],/^text\/javascript/)
      for(const m of String(r.bytes).matchAll(/from '\.(\/[^']+)'/g))targets.add(m[1])
    }
  }
  assert.ok(targets.has('/xr.js'))
  assert.equal((await call('/api/health')).status,200)
  assert.equal((await call('/api/weather?station=BAD')).status,400)
  assert.equal((await call('/api/goes?lat=bad')).status,400)
  assert.equal((await call('/../package.json')).status,404)
  assert.equal((await call('/','POST')).status,405)
})
